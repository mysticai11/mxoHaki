/**
 * Live Split Radar & Volume Balance Simulator.
 * Pure + synchronous (sub-millisecond for a week of exercises) so the UI can recompute on every tap.
 */

import { classifyVolumeLandmark, getVolumeLandmarksForPreset, type VolumeLandmarkPreset } from '../fatigue';
import { CANONICAL_MUSCLE_ORDER, EXERCISE_CATALOG, getExerciseById } from '../exercises/catalog';
import { getCanonicalContributions, getMuscleContributions, RADAR_TO_CANONICAL } from '../exercises/meta';
import { RADAR_MUSCLE_ORDER, type RadarMuscleId } from '../core/types';
import type { CanonicalMuscleId, EquipmentType, ExerciseDefinition, SplitSchedule, TrainingProgram } from '../types';
import { programToSplitShape } from '../program';

export interface DraftExercise {
  readonly exerciseId: string;
  readonly sets: number;
}
export interface DraftDay {
  readonly key: string;
  readonly name: string;
  readonly isRest?: boolean;
  readonly exercises: readonly DraftExercise[];
}
export interface DraftSplit {
  readonly days: readonly DraftDay[];
  /** 7 for a weekly split; the loop length for rolling cycles (volume is scaled to 7 days). */
  readonly cycleLengthDays?: number;
}

/** How each canonical muscle's landmark is shared across radar axes (heuristic, tunable). */
export const AXIS_SHARE: Readonly<Record<RadarMuscleId, number>> = {
  chest: 1, lats: 0.55, upper_back: 0.45, shoulders: 0.6, rear_delts: 0.4, biceps: 1, triceps: 1,
  quads: 1, hamstrings: 1, glutes: 1, calves: 1, core: 1,
};

export type RadarStatus = 'missing' | 'low' | 'balanced' | 'high' | 'excluded';

export interface RadarAxis {
  readonly muscle: RadarMuscleId;
  readonly weeklySets: number;
  readonly targetSets: number;
  /** weeklySets / targetSets, clamped 0..1.5 (1 = at target share). */
  readonly score: number;
  readonly status: RadarStatus;
}

export interface MuscleBand {
  readonly muscle: CanonicalMuscleId;
  readonly weeklySets: number;
  readonly mev: number;
  readonly mav: number;
  readonly mrv: number;
  readonly status: ReturnType<typeof classifyVolumeLandmark>;
  /** Distinct training days that hit this muscle with >= 2 weighted sets. */
  readonly frequencyPerWeek: number;
  readonly isExcluded?: boolean;
}

export interface SplitSuggestion {
  readonly muscle: CanonicalMuscleId;
  readonly kind: 'add_volume' | 'reduce_volume' | 'raise_frequency';
  readonly setsDelta: number;
  readonly exerciseIds: readonly string[];
  readonly rationale?: string;
}

export interface SplitSimulation {
  readonly radar: readonly RadarAxis[];
  readonly bands: readonly MuscleBand[];
  readonly excludedMuscles: readonly CanonicalMuscleId[];
  readonly neglected: readonly CanonicalMuscleId[];
  readonly overreached: readonly CanonicalMuscleId[];
  readonly totalWeeklySets: number;
  readonly trainingDays: number;
  readonly pushPullRatio: number | null;
  readonly activeBalancedCount: number;
  readonly activeTotalCount: number;
  readonly suggestions: readonly SplitSuggestion[];
}

export interface SimulateOptions {
  readonly preset?: VolumeLandmarkPreset;
  readonly customExercises?: readonly ExerciseDefinition[];
  /** Used for suggestions only. */
  readonly availableEquipment?: readonly EquipmentType[];
  /** User-excluded muscles respected without penalties or warnings. */
  readonly excludedMuscles?: readonly CanonicalMuscleId[];
}

function r1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function simulateSplit(split: DraftSplit, options: SimulateOptions = {}): SplitSimulation {
  const { preset = 'intermediate', customExercises = [], excludedMuscles = [] } = options;
  const excludedSet = new Set<CanonicalMuscleId>(excludedMuscles);
  const cycle = Math.max(1, split.cycleLengthDays ?? 7);
  const scale = 7 / cycle;
  const landmarks = getVolumeLandmarksForPreset(preset);

  const axisTotals = {} as Record<RadarMuscleId, number>;
  for (const m of RADAR_MUSCLE_ORDER) axisTotals[m] = 0;
  const canonicalTotals = {} as Record<CanonicalMuscleId, number>;
  const freq = {} as Record<CanonicalMuscleId, number>;
  for (const m of CANONICAL_MUSCLE_ORDER) {
    canonicalTotals[m] = 0;
    freq[m] = 0;
  }

  let trainingDays = 0;
  let totalSets = 0;
  for (const day of split.days) {
    if (day.isRest || day.exercises.length === 0) continue;
    trainingDays += 1;
    const dayCanonical = {} as Record<CanonicalMuscleId, number>;
    for (const m of CANONICAL_MUSCLE_ORDER) dayCanonical[m] = 0;
    for (const item of day.exercises) {
      const def = getExerciseById(item.exerciseId, customExercises);
      const sets = Math.max(0, Math.round(item.sets));
      if (!def || sets === 0) continue;
      totalSets += sets;
      for (const [axis, w] of Object.entries(getMuscleContributions(def)) as [RadarMuscleId, number][]) {
        axisTotals[axis] += sets * w * scale;
      }
      for (const [m, w] of Object.entries(getCanonicalContributions(def)) as [CanonicalMuscleId, number][]) {
        canonicalTotals[m] += sets * w * scale;
        dayCanonical[m] += sets * w;
      }
    }
    for (const m of CANONICAL_MUSCLE_ORDER) if (dayCanonical[m] >= 2) freq[m] += 1;
  }

  const radar: RadarAxis[] = RADAR_MUSCLE_ORDER.map((muscle) => {
    const canonical = RADAR_TO_CANONICAL[muscle];
    const target = Math.max(1, landmarks[canonical].mav * AXIS_SHARE[muscle]);
    const weekly = r1(axisTotals[muscle]);
    if (excludedSet.has(canonical)) {
      return { muscle, weeklySets: weekly, targetSets: Math.round(target * 10) / 10, score: 0, status: 'excluded' as const };
    }
    const score = Math.min(1.5, Math.round((weekly / target) * 100) / 100);
    const status: RadarStatus =
      weekly === 0 ? 'missing' : weekly < target * 0.55 ? 'low' : weekly > target * 1.25 ? 'high' : 'balanced';
    return { muscle, weeklySets: weekly, targetSets: Math.round(target * 10) / 10, score, status };
  });

  const bands: MuscleBand[] = CANONICAL_MUSCLE_ORDER.map((muscle) => {
    const band = landmarks[muscle];
    const weekly = r1(canonicalTotals[muscle]);
    return {
      muscle, weeklySets: weekly, mev: band.mev, mav: band.mav, mrv: band.mrv,
      status: classifyVolumeLandmark(weekly, band),
      frequencyPerWeek: Math.round(freq[muscle] * scale * 10) / 10,
      isExcluded: excludedSet.has(muscle),
    };
  });

  const activeBands = bands.filter((b) => !excludedSet.has(b.muscle));
  const neglected = activeBands.filter((b) => b.status === 'under_mev').map((b) => b.muscle);
  const overreached = activeBands.filter((b) => b.status === 'over_mrv').map((b) => b.muscle);
  const activeBalancedCount = activeBands.filter((b) => b.status !== 'under_mev' && b.status !== 'over_mrv').length;
  const pushSets = canonicalTotals.chest + canonicalTotals.shoulders + canonicalTotals.triceps;
  const pullSets = canonicalTotals.back + canonicalTotals.biceps;
  const pushPullRatio = pullSets > 0 ? Math.round((pushSets / pullSets) * 100) / 100 : null;
  const suggestions = buildSuggestions(activeBands, options);
  return {
    radar,
    bands,
    excludedMuscles: [...excludedSet],
    neglected,
    overreached,
    totalWeeklySets: r1(totalSets * scale),
    trainingDays,
    pushPullRatio,
    activeBalancedCount,
    activeTotalCount: activeBands.length,
    suggestions,
  };
}

function buildSuggestions(bands: readonly MuscleBand[], options: SimulateOptions): SplitSuggestion[] {
  const out: SplitSuggestion[] = [];
  const equipment = options.availableEquipment;
  const pool = [...EXERCISE_CATALOG, ...(options.customExercises ?? [])];
  for (const b of bands) {
    if (b.isExcluded) continue;
    if (b.status === 'under_mev') {
      const picks = pool
        .filter((e) => e.primaryMuscle === b.muscle && (!equipment || equipment.includes(e.equipment)))
        .slice(0, 3)
        .map((e) => e.id);
      const delta = Math.max(1, Math.ceil(b.mev - b.weeklySets));
      out.push({
        muscle: b.muscle,
        kind: 'add_volume',
        setsDelta: delta,
        exerciseIds: picks,
        rationale: `Currently ${b.weeklySets} sets/wk vs ~${b.mev} set baseline for steady growth and balanced joint support.`,
      });
    } else if (b.status === 'over_mrv') {
      const delta = Math.ceil(b.weeklySets - b.mrv);
      out.push({
        muscle: b.muscle,
        kind: 'reduce_volume',
        setsDelta: -delta,
        exerciseIds: [],
        rationale: `At ${b.weeklySets} sets/wk (above ~${b.mrv} cap); trimming ${delta} sets improves recovery between sessions.`,
      });
    } else if (b.weeklySets >= b.mev && b.frequencyPerWeek < 1.5 && b.weeklySets >= 8) {
      out.push({
        muscle: b.muscle,
        kind: 'raise_frequency',
        setsDelta: 0,
        exerciseIds: [],
        rationale: 'Splitting those weekly sets across 2 days usually produces fresher set quality than 1 marathon session.',
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Draft editing (pure) + diffing, so the UI can show "what changed" for each tap.
// ---------------------------------------------------------------------------------------------

export type DraftEdit =
  | { readonly type: 'add'; readonly dayKey: string; readonly exerciseId: string; readonly sets: number }
  | { readonly type: 'remove'; readonly dayKey: string; readonly exerciseId: string }
  | { readonly type: 'set_sets'; readonly dayKey: string; readonly exerciseId: string; readonly sets: number }
  | { readonly type: 'swap'; readonly dayKey: string; readonly exerciseId: string; readonly toExerciseId: string };

export function applyDraftEdit(split: DraftSplit, edit: DraftEdit): DraftSplit {
  return {
    ...split,
    days: split.days.map((d) => {
      if (d.key !== edit.dayKey) return d;
      switch (edit.type) {
        case 'add':
          return { ...d, isRest: false, exercises: [...d.exercises, { exerciseId: edit.exerciseId, sets: Math.max(1, edit.sets) }] };
        case 'remove':
          return { ...d, exercises: d.exercises.filter((e) => e.exerciseId !== edit.exerciseId) };
        case 'set_sets':
          return { ...d, exercises: d.exercises.map((e) => (e.exerciseId === edit.exerciseId ? { ...e, sets: Math.max(0, edit.sets) } : e)) };
        case 'swap':
          return { ...d, exercises: d.exercises.map((e) => (e.exerciseId === edit.exerciseId ? { ...e, exerciseId: edit.toExerciseId } : e)) };
      }
    }),
  };
}

export interface SimulationDiff {
  readonly radar: readonly { readonly muscle: RadarMuscleId; readonly deltaSets: number; readonly deltaScore: number }[];
  readonly statusChanges: readonly {
    readonly muscle: CanonicalMuscleId;
    readonly from: MuscleBand['status'];
    readonly to: MuscleBand['status'];
  }[];
}

export function diffSimulations(before: SplitSimulation, after: SplitSimulation): SimulationDiff {
  const beforeAxis = new Map(before.radar.map((a) => [a.muscle, a] as const));
  const radar = after.radar.map((a) => {
    const b = beforeAxis.get(a.muscle)!;
    return { muscle: a.muscle, deltaSets: r1(a.weeklySets - b.weeklySets), deltaScore: Math.round((a.score - b.score) * 100) / 100 };
  });
  const beforeBand = new Map(before.bands.map((b) => [b.muscle, b] as const));
  const statusChanges = after.bands
    .filter((b) => beforeBand.get(b.muscle)!.status !== b.status)
    .map((b) => ({ muscle: b.muscle, from: beforeBand.get(b.muscle)!.status, to: b.status }));
  return { radar, statusChanges };
}

// ---------------------------------------------------------------------------------------------
// Converters
// ---------------------------------------------------------------------------------------------

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function draftFromSplitSchedule(split: SplitSchedule): DraftSplit {
  const days: DraftDay[] = ['1', '2', '3', '4', '5', '6', '0'].map((k) => {
    const day = split.days[k];
    return {
      key: k,
      name: day && !day.isRest ? day.name : WEEKDAY_NAMES[Number(k)]! + ' · Rest',
      isRest: !day || day.isRest,
      exercises: (day?.exercises ?? []).map((e) => ({ exerciseId: e.exerciseId, sets: e.sets })),
    };
  });
  return { days, cycleLengthDays: 7 };
}

export function draftFromProgram(program: TrainingProgram, customExercises: readonly ExerciseDefinition[] = []): DraftSplit {
  return draftFromSplitSchedule(programToSplitShape(program, customExercises));
}

/** Rolling cycle (e.g. Upper / Lower / Rest): one DraftDay per slot, volume scaled to 7 days. */
export function draftFromRollingPattern(
  pattern: readonly ({ readonly name: string; readonly exercises: readonly DraftExercise[] } | 'rest')[]
): DraftSplit {
  return {
    cycleLengthDays: pattern.length,
    days: pattern.map((p, i) =>
      p === 'rest'
        ? { key: 'slot' + String(i), name: 'Rest', isRest: true, exercises: [] }
        : { key: 'slot' + String(i), name: p.name, exercises: p.exercises }
    ),
  };
}
