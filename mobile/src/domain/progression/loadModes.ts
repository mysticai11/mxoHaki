/**
 * Explicit load modes: external, per-side, BW, BW+ (weighted bodyweight) and assisted.
 *
 * "Comparable load" is the single number used to compare sessions (e1RM curves, PRs, progression):
 *   - external  -> entered weight
 *   - per_side  -> entered weight (per hand / limb, so a 30 kg DB press is comparable to itself)
 *   - bw        -> bodyweight * factor
 *   - bw_plus   -> bodyweight * factor + added weight
 *   - assisted  -> max(0, bodyweight * factor - assistance)
 * "Total load" is what was actually moved (used for tonnage): per-side bilateral lifts count both hands.
 */

import { computeEffortE1RM } from '../core/e1rm';
import { resolveBodyweightKgAt } from '../core/bodyweight';
import type { LoadMode } from '../core/types';
import { getExerciseById } from '../exercises/catalog';
import { deriveLoadMode, getBodyweightFactor } from '../exercises/meta';
import { isWorkingSet } from '../analytics';
import type {
  ExerciseDefinition,
  WeightEntry,
  WorkoutExercise,
  WorkoutRecord,
  WorkoutSet,
} from '../types';

export interface EffectiveLoad {
  readonly mode: LoadMode;
  /** Number used for comparisons (e1RM, PRs, progression). */
  readonly comparableKg: number;
  /** Total mass moved per rep (used for tonnage). */
  readonly totalKg: number;
  readonly perSideKg: number | null;
  readonly bodyweightKgUsed: number | null;
  /** True when the mode needs bodyweight but none was available (result is a conservative floor). */
  readonly needsBodyweight: boolean;
}

export function computeEffectiveLoad(params: {
  readonly mode: LoadMode;
  readonly enteredKg: number | null | undefined;
  readonly bodyweightKg?: number | null;
  readonly bodyweightFactor?: number;
  /** For per_side: number of implements moved at once (2 = pair of dumbbells, 1 = one side at a time). */
  readonly implements?: 1 | 2;
}): EffectiveLoad {
  const { mode } = params;
  const entered = Number.isFinite(params.enteredKg as number) && (params.enteredKg as number) > 0 ? (params.enteredKg as number) : 0;
  const bw = Number.isFinite(params.bodyweightKg as number) && (params.bodyweightKg as number) > 0 ? (params.bodyweightKg as number) : null;
  const factor = Number.isFinite(params.bodyweightFactor as number) ? Math.max(0, params.bodyweightFactor as number) : 1;

  switch (mode) {
    case 'external':
      return { mode, comparableKg: entered, totalKg: entered, perSideKg: null, bodyweightKgUsed: null, needsBodyweight: false };
    case 'per_side': {
      const n = params.implements ?? 2;
      return { mode, comparableKg: entered, totalKg: entered * n, perSideKg: entered, bodyweightKgUsed: null, needsBodyweight: false };
    }
    case 'bw': {
      const eff = bw === null ? 0 : bw * factor;
      return { mode, comparableKg: eff, totalKg: eff, perSideKg: null, bodyweightKgUsed: bw, needsBodyweight: bw === null };
    }
    case 'bw_plus': {
      const eff = (bw === null ? 0 : bw * factor) + entered;
      return { mode, comparableKg: eff, totalKg: eff, perSideKg: null, bodyweightKgUsed: bw, needsBodyweight: bw === null };
    }
    case 'assisted': {
      const eff = bw === null ? 0 : Math.max(0, bw * factor - entered);
      return { mode, comparableKg: eff, totalKg: eff, perSideKg: null, bodyweightKgUsed: bw, needsBodyweight: bw === null };
    }
  }
}

export interface LoadContext {
  readonly customExercises?: readonly ExerciseDefinition[];
  /** Used when a set has no `bodyweightKgSnapshot`. */
  readonly fallbackBodyweightKg?: number | null;
  /** When provided, bodyweight is resolved per workout date from these weigh-ins before falling back. */
  readonly weights?: readonly WeightEntry[];
  readonly dateKey?: string;
  /** Pre-resolved workout-date bodyweight (skips repeated `weights` scans inside hot set loops). */
  readonly resolvedBodyweightKg?: number | null;
  /** Pre-resolved catalog definition for the current exercise (`O(1)` inside hot set loops). */
  readonly resolvedExerciseDef?: ExerciseDefinition | null;
  /** Optional shared definition cache across workouts to avoid repeated catalog scans. */
  readonly resolvedDefsCache?: Map<string, ExerciseDefinition | null>;
}

export function resolveSetLoadMode(
  set: Pick<WorkoutSet, 'loadMode'>,
  exercise: Pick<WorkoutExercise, 'exerciseId' | 'name' | 'bodyweight'>,
  customExercises: readonly ExerciseDefinition[] = [],
  preResolvedDef?: ExerciseDefinition | null
): LoadMode {
  if (set.loadMode) return set.loadMode;
  const cat = preResolvedDef !== undefined ? preResolvedDef : getExerciseById(exercise.exerciseId || exercise.name, customExercises);
  if (cat) return deriveLoadMode(cat);
  return exercise.bodyweight ? 'bw' : 'external';
}

export function getSetEffectiveLoad(
  set: WorkoutSet,
  exercise: WorkoutExercise,
  ctx: LoadContext = {}
): EffectiveLoad {
  const custom = ctx.customExercises ?? [];
  const cat =
    ctx.resolvedExerciseDef !== undefined
      ? ctx.resolvedExerciseDef
      : getExerciseById(exercise.exerciseId || exercise.name, custom);
  const mode = resolveSetLoadMode(set, exercise, custom, cat);
  const snapshot = typeof set.bodyweightKgSnapshot === 'number' && set.bodyweightKgSnapshot > 0 ? set.bodyweightKgSnapshot : null;
  const fromWeights =
    snapshot !== null
      ? null
      : ctx.resolvedBodyweightKg !== undefined
        ? ctx.resolvedBodyweightKg
        : ctx.weights && ctx.dateKey
          ? resolveBodyweightKgAt(ctx.weights, ctx.dateKey)
          : null;
  const bodyweightKg = snapshot ?? fromWeights ?? ctx.fallbackBodyweightKg ?? null;
  return computeEffectiveLoad({
    mode,
    enteredKg: set.weightKg,
    bodyweightKg,
    bodyweightFactor: cat ? getBodyweightFactor(cat) : 1,
    implements: cat?.bilateralDumbbell ? 2 : 1,
  });
}

/** Tonnage that understands load modes (warm-ups and incomplete sets contribute 0). */
export function getSetTonnageWithModes(set: WorkoutSet, exercise: WorkoutExercise, ctx: LoadContext = {}): number {
  if (!isWorkingSet(set)) return 0;
  const reps = set.reps ?? 0;
  if (!Number.isFinite(reps) || reps <= 0) return 0;
  const load = getSetEffectiveLoad(set, exercise, ctx);
  return Math.round(load.totalKg * reps * 100) / 100;
}

export function getWorkoutTonnageWithModes(workout: WorkoutRecord, ctx: LoadContext = {}): number {
  let total = 0;
  const dateKey = ctx.dateKey ?? workout.dateKey;
  const resolvedBodyweightKg =
    ctx.resolvedBodyweightKg !== undefined
      ? ctx.resolvedBodyweightKg
      : ctx.weights
        ? resolveBodyweightKgAt(ctx.weights, dateKey)
        : undefined;
  const custom = ctx.customExercises ?? [];
  const defsCache = ctx.resolvedDefsCache;
  for (const ex of workout.exercises) {
    const cacheKey = ex.exerciseId || ex.name;
    let resolvedExerciseDef: ExerciseDefinition | null;
    if (defsCache) {
      const cached = defsCache.get(cacheKey);
      if (cached !== undefined) {
        resolvedExerciseDef = cached;
      } else {
        resolvedExerciseDef = getExerciseById(cacheKey, custom) ?? null;
        defsCache.set(cacheKey, resolvedExerciseDef);
      }
    } else {
      resolvedExerciseDef = getExerciseById(cacheKey, custom) ?? null;
    }
    const defaultMode: LoadMode = resolvedExerciseDef
      ? deriveLoadMode(resolvedExerciseDef)
      : ex.bodyweight
        ? 'bw'
        : 'external';
    const bwFactor = resolvedExerciseDef ? getBodyweightFactor(resolvedExerciseDef) : 1;
    const perSideCount = resolvedExerciseDef?.bilateralDumbbell ? 2 : 1;
    const fallbackBw =
      resolvedBodyweightKg !== undefined
        ? resolvedBodyweightKg
        : ctx.fallbackBodyweightKg ?? null;
    const bwTerm =
      typeof fallbackBw === 'number' && Number.isFinite(fallbackBw) && fallbackBw > 0
        ? fallbackBw
        : null;

    for (const s of ex.sets) {
      if (!isWorkingSet(s)) continue;
      const reps = s.reps ?? 0;
      if (!Number.isFinite(reps) || reps <= 0) continue;
      const mode = s.loadMode ?? defaultMode;
      const entered =
        Number.isFinite(s.weightKg as number) && (s.weightKg as number) > 0
          ? (s.weightKg as number)
          : 0;
      let totalKg: number;
      if (mode === 'external') {
        totalKg = entered;
      } else if (mode === 'per_side') {
        totalKg = entered * perSideCount;
      } else {
        const snapBw =
          typeof s.bodyweightKgSnapshot === 'number' && s.bodyweightKgSnapshot > 0
            ? s.bodyweightKgSnapshot
            : bwTerm;
        const bwLoad = snapBw === null ? 0 : snapBw * bwFactor;
        if (mode === 'bw') totalKg = bwLoad;
        else if (mode === 'bw_plus') totalKg = bwLoad + entered;
        else totalKg = snapBw === null ? 0 : Math.max(0, bwLoad - entered);
      }
      total += Math.round(totalKg * reps * 100) / 100;
    }
  }
  return Math.round(total * 100) / 100;
}

/** Effort-aware e1RM on the *comparable* load (so BW+ pull-ups and assisted pull-ups trend correctly). */
export function getSetE1rmWithModes(
  set: WorkoutSet,
  exercise: WorkoutExercise,
  ctx: LoadContext = {},
  options: { readonly useRir?: boolean } = {}
): number | null {
  if (!isWorkingSet(set)) return null;
  const load = getSetEffectiveLoad(set, exercise, ctx);
  if (load.comparableKg <= 0) return null;
  return computeEffortE1RM(load.comparableKg, set.reps, options.useRir ? set.rir : null);
}

/** Human label for a mode, e.g. for set-row chips. Pure strings, no units. */
export function getLoadModeLabel(mode: LoadMode): string {
  switch (mode) {
    case 'external':
      return 'Total';
    case 'per_side':
      return 'Per side';
    case 'bw':
      return 'Bodyweight';
    case 'bw_plus':
      return 'BW +';
    case 'assisted':
      return 'Assisted';
  }
}

/** The modes a user may switch an exercise to in the logger. */
export function getAllowedLoadModes(exercise: ExerciseDefinition): readonly LoadMode[] {
  const base = deriveLoadMode(exercise);
  if (base === 'bw' || base === 'bw_plus' || base === 'assisted') return ['bw', 'bw_plus', 'assisted'];
  if (base === 'per_side') return ['per_side', 'external'];
  return ['external', 'per_side'];
}

/** BW exercises that receive added weight automatically behave as BW+ (convenience for the logger). */
export function inferModeFromEntry(base: LoadMode, enteredKg: number | null | undefined): LoadMode {
  if (base === 'bw' && typeof enteredKg === 'number' && enteredKg > 0) return 'bw_plus';
  return base;
}
