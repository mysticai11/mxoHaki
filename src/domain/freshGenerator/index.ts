/**
 * "Train What's Fresh" session generator for travel / disrupted weeks.
 *
 * Reads live 14-region recovery + weekly volume gaps, filters by an equipment profile, assembles a
 * balanced push / pull / legs / core session around the freshest muscles and attaches realistic
 * starting weights from past e1RM history (or from related lifts via the swap load converter).
 */

import { snapToStepKg } from '../core/load';
import { estimateWeightForReps } from '../core/e1rm';
import { clamp } from '../core/stats';
import type { EquipmentProfileId } from '../core/types';
import { CANONICAL_MUSCLE_ORDER, EXERCISE_CATALOG } from '../exercises/catalog';
import { deriveLoadMode } from '../exercises/meta';
import { computeAnatomy14Recovery, computeWeightedWeeklyVolume, type VolumeLandmarkPreset } from '../fatigue';
import { getLocalDateKey } from '../program';
import { resolveEquipmentStepKg } from '../progression';
import { EQUIPMENT_PROFILES, estimateSwapLoad, getRecentE1rmKg } from '../swap';
import type { CanonicalMuscleId, EquipmentType, ExerciseDefinition, GymSetup, ProgramDay, WorkoutRecord } from '../types';

export function resolveGymSetupForFreshGenerator(setup: GymSetup): {
  readonly profile: EquipmentProfileId;
  readonly equipment: readonly EquipmentType[];
} {
  if (setup === 'home_db') {
    return { profile: 'dumbbells_only', equipment: ['dumbbell', 'bodyweight'] };
  }
  if (setup === 'barbell_db') {
    return { profile: 'full_gym', equipment: ['barbell', 'dumbbell', 'bodyweight'] };
  }
  return {
    profile: 'full_gym',
    equipment: ['barbell', 'dumbbell', 'cable', 'machine', 'bodyweight'],
  };
}

export interface FreshGeneratorParams {
  readonly workouts: readonly WorkoutRecord[];
  readonly nowMs: number;
  readonly profile: EquipmentProfileId;
  /** Overrides the profile's equipment list. */
  readonly equipment?: readonly EquipmentType[];
  /** Target session length. Default 45 minutes. */
  readonly durationMinutes?: number;
  readonly preset?: VolumeLandmarkPreset;
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly availablePlatesKg?: readonly number[];
  readonly bodyweightKg?: number | null;
  /** Exercise ids the user wants excluded (injuries, dislikes). */
  readonly excludeIds?: readonly string[];
  /** Muscles at or above this freshness % are considered trainable. Default 70. */
  readonly freshThreshold?: number;
  /** Optional user-excluded muscles to never schedule in fresh workouts. */
  readonly excludedMuscles?: readonly CanonicalMuscleId[];
}

export type StartingLoadSource = 'history' | 'related_lift' | 'bodyweight' | 'none';

export interface FreshExercise {
  readonly exerciseId: string;
  readonly name: string;
  readonly primaryMuscle: CanonicalMuscleId;
  readonly sets: number;
  readonly repMin: number;
  readonly repMax: number;
  readonly restSec: number;
  readonly startingKg: number | null;
  readonly perSide: boolean;
  readonly loadSource: StartingLoadSource;
  readonly reason: string;
}

export interface FreshSession {
  readonly title: string;
  readonly profile: EquipmentProfileId;
  readonly exercises: readonly FreshExercise[];
  readonly freshMuscles: readonly { readonly muscle: CanonicalMuscleId; readonly freshnessPct: number }[];
  readonly restingMuscles: readonly { readonly muscle: CanonicalMuscleId; readonly freshnessPct: number }[];
  readonly estimatedMinutes: number;
  readonly warnings: readonly string[];
}

const GROUP_OF: Readonly<Record<CanonicalMuscleId, 'push' | 'pull' | 'legs' | 'core'>> = {
  chest: 'push', shoulders: 'push', triceps: 'push', back: 'pull', biceps: 'pull',
  quads: 'legs', hamstrings: 'legs', glutes: 'legs', calves: 'legs', core: 'core',
};
const COMPOUND_PATTERNS = new Set(['push_horizontal', 'push_vertical', 'pull_horizontal', 'pull_vertical', 'squat', 'hinge']);

export function parseRepRange(reps: string): { min: number; max: number; timed: boolean } {
  const timed = /s\s*$/i.test(reps.trim());
  const m = /(\d+)\s*[-–]\s*(\d+)/.exec(reps);
  if (m) return { min: Number(m[1]), max: Number(m[2]), timed };
  const single = /(\d+)/.exec(reps);
  if (single) return { min: Number(single[1]), max: Number(single[1]), timed };
  return { min: 8, max: 12, timed: false };
}

export function rankExercisesForMuscle(
  muscle: CanonicalMuscleId,
  allowed: readonly EquipmentType[],
  options: { readonly exclude?: ReadonlySet<string>; readonly customExercises?: readonly ExerciseDefinition[]; readonly preferCompound?: boolean } = {}
): ExerciseDefinition[] {
  const pool = [...EXERCISE_CATALOG, ...(options.customExercises ?? [])];
  return pool
    .filter((e) => e.primaryMuscle === muscle && allowed.includes(e.equipment) && !options.exclude?.has(e.id))
    .sort((a, b) => {
      const ca = COMPOUND_PATTERNS.has(a.movementPattern) ? 1 : 0;
      const cb = COMPOUND_PATTERNS.has(b.movementPattern) ? 1 : 0;
      const pref = options.preferCompound === false ? cb - ca : ca - cb;
      return pref !== 0 ? -pref : a.name.localeCompare(b.name);
    });
}

export function generateFreshSession(params: FreshGeneratorParams): FreshSession {
  const {
    workouts, nowMs, profile, durationMinutes = 45, preset = 'intermediate', customExercises = [],
    availablePlatesKg, bodyweightKg = null, excludeIds = [], freshThreshold = 70, excludedMuscles = [],
  } = params;
  const excludedMuscleSet = new Set<CanonicalMuscleId>(excludedMuscles);
  const allowed = params.equipment ?? EQUIPMENT_PROFILES[profile];
  const todayKey = getLocalDateKey(nowMs);
  const warnings: string[] = [];

  const recovery = computeAnatomy14Recovery({ workouts, nowMs, customExercises });
  const byMuscle = new Map<CanonicalMuscleId, number[]>();
  for (const r of Object.values(recovery)) {
    byMuscle.set(r.canonicalMuscle, [...(byMuscle.get(r.canonicalMuscle) ?? []), r.freshnessPct]);
  }
  const freshness = new Map<CanonicalMuscleId, number>();
  for (const m of CANONICAL_MUSCLE_ORDER) {
    const v = byMuscle.get(m) ?? [100];
    // A muscle is only as fresh as its most fatigued region.
    freshness.set(m, Math.round(Math.min(...v)));
  }
  const volume = computeWeightedWeeklyVolume({ workouts, anchorDateKey: todayKey, preset, customExercises });

  const score = (m: CanonicalMuscleId): number => {
    const status = volume[m].status;
    const deficit = status === 'under_mev' ? 25 : status === 'optimal' && volume[m].weightedSets < volume[m].mav ? 8 : 0;
    const overload = status === 'over_mrv' ? -60 : status === 'near_mrv' ? -20 : 0;
    return (freshness.get(m) ?? 100) * 0.6 + deficit + overload;
  };

  const fresh = CANONICAL_MUSCLE_ORDER.filter(
    (m) =>
      !excludedMuscleSet.has(m) &&
      (freshness.get(m) ?? 100) >= freshThreshold &&
      volume[m].status !== 'over_mrv'
  );
  const resting = CANONICAL_MUSCLE_ORDER.filter(
    (m) => !excludedMuscleSet.has(m) && !fresh.includes(m)
  );
  const ranked = [...fresh].sort((a, b) => score(b) - score(a));

  const targetCount = clamp(Math.round(durationMinutes / 11), 3, 8);
  const exclude = new Set<string>(excludeIds);
  const usedGroups = new Set<string>();
  const picks: { def: ExerciseDefinition; reason: string }[] = [];

  const take = (muscle: CanonicalMuscleId, preferCompound: boolean, reason: string): boolean => {
    const options = rankExercisesForMuscle(muscle, allowed, { exclude, customExercises, preferCompound });
    const def = options.find((o) => !usedGroups.has(o.swapGroup)) ?? null;
    if (!def) return false;
    picks.push({ def, reason });
    exclude.add(def.id);
    usedGroups.add(def.swapGroup);
    return true;
  };

  // Pass 1: one compound per body-region group, best muscle first, so the session stays balanced.
  const groupsInOrder = [...new Set(ranked.map((m) => GROUP_OF[m]))].filter((g) => g !== 'core');
  for (const g of groupsInOrder) {
    if (picks.length >= targetCount) break;
    const m = ranked.find((x) => GROUP_OF[x] === g && rankExercisesForMuscle(x, allowed, { exclude, customExercises }).length > 0);
    if (m) take(m, true, (freshness.get(m) ?? 100).toString() + '% fresh');
  }
  // Pass 2: remaining slots go to the freshest / most under-trained muscles (isolation allowed).
  let guard = 0;
  while (picks.length < targetCount && guard++ < 40) {
    const next = ranked.find((m) => rankExercisesForMuscle(m, allowed, { exclude, customExercises, preferCompound: false }).length > 0);
    if (!next) break;
    const had = picks.length;
    take(next, picks.length < 4, volume[next].status === 'under_mev' ? 'Below weekly minimum' : 'Fresh and trainable');
    if (picks.length === had) ranked.splice(ranked.indexOf(next), 1);
  }

  if (picks.length === 0) warnings.push('Everything looks fatigued. Consider a rest day or light mobility work.');
  if (allowed.length === 1 && allowed[0] === 'bodyweight') warnings.push('Bodyweight only: loads are bodyweight, progress with reps and tempo.');

  const exercises: FreshExercise[] = picks.map(({ def, reason }) => {
    const rr = parseRepRange(def.reps);
    const mode = deriveLoadMode(def);
    const compound = COMPOUND_PATTERNS.has(def.movementPattern);
    const sets = compound ? 3 : 2;
    const midReps = Math.round((rr.min + rr.max) / 2);
    let startingKg: number | null = null;
    let source: StartingLoadSource = 'none';
    if (mode === 'bw') {
      source = 'bodyweight';
    } else {
      const own = getRecentE1rmKg(workouts, def.id, todayKey, customExercises, 180, bodyweightKg);
      const step = (kg: number) => resolveEquipmentStepKg({ equipment: def.equipment, currentWeightKg: kg, availablePlatesKg });
      if (own !== null) {
        const raw = estimateWeightForReps(own, midReps) * 0.95;
        startingKg = snapToStepKg(raw, step(raw), 'down') || null;
        source = startingKg ? 'history' : 'none';
      } else {
        const related = findRelatedBest(workouts, def, todayKey, customExercises, bodyweightKg);
        if (related) {
          const est = estimateSwapLoad({
            fromExerciseId: related.exerciseId, toExerciseId: def.id, fromWorkingKg: related.workingKg, fromReps: midReps,
            nowDateKey: todayKey, workouts: [], customExercises, availablePlatesKg, bodyweightKg,
          });
          startingKg = est.startKg;
          source = est.startKg ? 'related_lift' : 'none';
        }
      }
    }
    return {
      exerciseId: def.id, name: def.name, primaryMuscle: def.primaryMuscle as CanonicalMuscleId, sets,
      repMin: rr.min, repMax: rr.max, restSec: def.rest, startingKg, perSide: mode === 'per_side', loadSource: source, reason: reason,
    };
  });

  const minutes = exercises.reduce((t, e) => t + e.sets * (e.restSec / 60 + 0.9), 5);
  return {
    title: 'Fresh Session',
    profile,
    exercises,
    freshMuscles: fresh.map((m) => ({ muscle: m, freshnessPct: freshness.get(m) ?? 100 })),
    restingMuscles: resting.map((m) => ({ muscle: m, freshnessPct: freshness.get(m) ?? 100 })),
    estimatedMinutes: Math.round(minutes),
    warnings,
  };
}

function findRelatedBest(
  workouts: readonly WorkoutRecord[],
  target: ExerciseDefinition,
  todayKey: string,
  custom: readonly ExerciseDefinition[],
  bodyweightKg: number | null
): { exerciseId: string; workingKg: number } | null {
  let best: { exerciseId: string; workingKg: number; e1rm: number } | null = null;
  const pool = [...EXERCISE_CATALOG, ...custom].filter(
    (e) => e.id !== target.id && e.primaryMuscle === target.primaryMuscle && deriveLoadMode(e) !== 'bw'
  );
  for (const e of pool) {
    const e1rm = getRecentE1rmKg(workouts, e.id, todayKey, custom, 120, bodyweightKg);
    if (e1rm !== null && (best === null || e1rm > best.e1rm)) best = { exerciseId: e.id, workingKg: estimateWeightForReps(e1rm, 8), e1rm };
  }
  return best ? { exerciseId: best.exerciseId, workingKg: best.workingKg } : null;
}

/** Converts a generated session into a ProgramDay so the existing session creator can launch it. */
export function freshSessionToProgramDay(session: FreshSession, id = 'fresh_session'): ProgramDay {
  return {
    id,
    title: session.title,
    lifts: session.exercises.map((e) => ({
      exerciseId: e.exerciseId, sets: e.sets, repMin: e.repMin, repMax: e.repMax, restSec: e.restSec, targetRir: 2,
    })),
  };
}

