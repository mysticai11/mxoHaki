/**
 * HAKIV2 Pure Workout Session Operations — 100% Pure TypeScript
 * Warmup ramps, duration snapping, session creation, set duplication, and finalization.
 */

import {
  computeE1RM,
  getExerciseHistorySeries,
  isWorkingSet,
  matchesExerciseKey,
} from '../analytics';
import { defaultLoad } from '../core/load';
import { getExerciseById, normalizeExerciseName } from '../exercises/catalog';
import { computeSessionDurationMinutes } from '../timers';
import { resolveExercisePrefill } from '../textImport';
import type { ExerciseBaseline } from '../textImport/types';
import type {
  ActiveSession,
  ExerciseDefinition,
  ProgramDay,
  TrainingProgram,
  WorkoutExercise,
  WorkoutRecord,
  WorkoutSet,
} from '../types';

/**
 * +5 minute snapping for Finish Workout sheet:
 * 1 -> 5 -> 10 -> 15 -> 20 ...
 */
export function snapDurationPlus5(currentMinutes: number): number {
  const safe = Math.max(1, Math.floor(Number.isFinite(currentMinutes) ? currentMinutes : 1));
  if (safe < 5) return 5;
  return Math.floor(safe / 5) * 5 + 5;
}

/**
 * -5 minute snapping clamped strictly at floor 1 min:
 * 15 -> 10 -> 5 -> 1 -> 1 ...
 */
export function snapDurationMinus5(currentMinutes: number): number {
  const safe = Math.max(1, Math.floor(Number.isFinite(currentMinutes) ? currentMinutes : 1));
  const next = safe % 5 === 0 ? safe - 5 : Math.floor(safe / 5) * 5;
  return Math.max(1, next);
}

export function isShortSessionDuration(durationMinutes: number): boolean {
  return durationMinutes < 10;
}

/**
 * Generates a 3-step warmup ramp (50% · 70% · 90% of working weight) snapped to `incrementKg`.
 */
export function buildWarmupRampSets(
  workingWeightKg: number,
  incrementKg = 2.5,
  idPrefix = 'wu'
): WorkoutSet[] {
  const safeWork = Math.max(0, workingWeightKg);
  const step = Math.max(0.5, incrementKg);
  const stages = [
    { pct: 0.5, reps: 8 },
    { pct: 0.7, reps: 5 },
    { pct: 0.9, reps: 2 },
  ] as const;

  return stages.map((stage, idx) => {
    const raw = safeWork * stage.pct;
    const snapped =
      safeWork > 0 ? Math.max(step, Math.round(raw / step) * step) : null;
    const exactSnapped = snapped !== null ? Math.round(snapped * 100) / 100 : null;
    return {
      id: `${idPrefix}_${idx + 1}`,
      setNumber: idx + 1,
      weightKg: exactSnapped,
      plannedWeightKg: exactSnapped,
      reps: stage.reps,
      plannedReps: stage.reps,
      setType: 'warmup',
      isCompleted: false,
      rir: null,
      effortSelected: false,
      isPR: false,
      completedAtMs: null,
    };
  });
}

export function renumberSets(sets: readonly WorkoutSet[]): WorkoutSet[] {
  return sets.map((s, idx) => ({ ...s, setNumber: idx + 1 }));
}

export function getPreviousExerciseSets(
  workouts: readonly WorkoutRecord[],
  exerciseId: string,
  customExercises: readonly ExerciseDefinition[] = []
): readonly WorkoutSet[] {
  const history = getExerciseHistorySeries(workouts, exerciseId, customExercises);
  if (history.length === 0) return [];
  return history[history.length - 1]!.sets;
}

export function createActiveSessionFromProgramDay(params: {
  readonly sessionId: string;
  readonly profileId: string;
  readonly dateKey: string;
  readonly nowMs: number;
  readonly program: TrainingProgram | null;
  readonly day: ProgramDay;
  readonly workouts: readonly WorkoutRecord[];
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly baselines?: Readonly<Record<string, ExerciseBaseline>>;
  readonly isExtra?: boolean;
}): ActiveSession {
  const custom = params.customExercises ?? [];

  const exercises: WorkoutExercise[] = params.day.lifts.map((lift, exIdx) => {
    const cat = getExerciseById(lift.exerciseId, custom);
    const prevSets = getPreviousExerciseSets(params.workouts, lift.exerciseId, custom);
    const resolvedPrefill = resolveExercisePrefill({
      exerciseId: lift.exerciseId,
      workouts: params.workouts,
      baselines: params.baselines,
      customExercises: custom,
      setIndex: 0,
    });
    const setCount = Math.max(1, lift.sets || cat?.sets || 3);

    const sets: WorkoutSet[] = Array.from({ length: setCount }, (_, sIdx) => {
      const prev = prevSets[sIdx] ?? prevSets[prevSets.length - 1] ?? null;
      const useBaseline = resolvedPrefill.source === 'baseline';
      const initialLoadKg = useBaseline
        ? resolvedPrefill.weightKg
        : defaultLoad(cat ?? { bodyweight: false }, prev);
      const initialReps = useBaseline
        ? resolvedPrefill.reps ?? lift.repMin
        : prev?.reps ?? lift.repMin;
      const initialLoadMode = useBaseline
        ? resolvedPrefill.loadMode ?? undefined
        : prev?.loadMode ?? undefined;
      return {
        id: `${params.sessionId}_e${exIdx}_s${sIdx + 1}`,
        setNumber: sIdx + 1,
        weightKg: initialLoadKg,
        reps: initialReps,
        plannedWeightKg: initialLoadKg,
        plannedReps: initialReps,
        setType: 'working',
        ...(initialLoadMode ? { loadMode: initialLoadMode } : {}),
        isCompleted: false,
        rir: null,
        effortSelected: false,
        isPR: false,
        completedAtMs: null,
      };
    });

    return {
      id: `${params.sessionId}_e${exIdx}`,
      exerciseId: lift.exerciseId,
      name: cat?.name ?? lift.exerciseId,
      primaryMuscle: cat?.primaryMuscle ?? 'other',
      secondaryMuscle: cat?.secondaryMuscle ?? null,
      equipment: cat?.equipment ?? 'barbell',
      bodyweight: Boolean(cat?.bodyweight),
      targetSets: setCount,
      targetReps: `${lift.repMin}-${lift.repMax}`,
      restSeconds: lift.restSec || cat?.rest || 90,
      incrementKg: lift.increment ?? undefined,
      supersetGroupId: null,
      cue: lift.cue ?? cat?.cue,
      sets,
    };
  });

  return {
    id: params.sessionId,
    profileId: params.profileId,
    name: params.day.title,
    dateKey: params.dateKey,
    programId: params.program?.id ?? null,
    programDayId: params.day.id,
    isExtra: Boolean(params.isExtra),
    startedAtMs: params.nowMs,
    isPaused: false,
    pausedAtMs: null,
    accumulatedPausedMs: 0,
    exercises,
  };
}

export function createEmptyActiveSession(params: {
  readonly sessionId: string;
  readonly profileId: string;
  readonly dateKey: string;
  readonly nowMs: number;
  readonly name?: string;
}): ActiveSession {
  return {
    id: params.sessionId,
    profileId: params.profileId,
    name: params.name ?? 'Custom Workout',
    dateKey: params.dateKey,
    programId: null,
    programDayId: null,
    isExtra: true,
    startedAtMs: params.nowMs,
    isPaused: false,
    pausedAtMs: null,
    accumulatedPausedMs: 0,
    exercises: [],
  };
}

export function finalizeActiveSessionToWorkout(params: {
  readonly session: ActiveSession;
  readonly nowMs: number;
  readonly overrideDurationMinutes?: number;
  readonly overrideCompletedAtMs?: number;
  readonly notes?: string;
  readonly priorWorkouts: readonly WorkoutRecord[];
  readonly customExercises?: readonly ExerciseDefinition[];
}): { readonly workout: WorkoutRecord; readonly prCount: number } {
  const custom = params.customExercises ?? [];
  const rawDuration =
    params.overrideDurationMinutes ??
    computeSessionDurationMinutes(params.session, params.nowMs);
  // Guardrail #5: clamp edited durations strictly to 1..360 min
  const durationMinutes = Math.max(
    1,
    Math.min(360, Math.round(Number.isFinite(rawDuration) ? rawDuration : 1))
  );
  // Guardrail #5: clamp completion timestamp to <= nowMs and sync startTime = completedAt - duration
  const clampedCompletedAtMs =
    params.overrideCompletedAtMs !== undefined && Number.isFinite(params.overrideCompletedAtMs)
      ? Math.min(params.nowMs, params.overrideCompletedAtMs)
      : params.nowMs;
  const computedStartMs =
    params.overrideCompletedAtMs !== undefined || params.overrideDurationMinutes !== undefined
      ? clampedCompletedAtMs - durationMinutes * 60_000
      : params.session.startedAtMs;

  let prCount = 0;

  const finalizedExercises: WorkoutExercise[] = params.session.exercises
    .map((ex) => {
      const history = getExerciseHistorySeries(params.priorWorkouts, ex.exerciseId, custom);
      let priorBestE1rm = 0;
      for (const h of history) {
        if (h.bestE1rmKg !== null && h.bestE1rmKg > priorBestE1rm) {
          priorBestE1rm = h.bestE1rmKg;
        }
      }

      const completedSets = ex.sets
        .filter((s) => s.isCompleted)
        .map((s) => {
          let isPR = false;
          if (isWorkingSet(s)) {
            const e1rm = computeE1RM(s.weightKg, s.reps);
            if (e1rm !== null && priorBestE1rm > 0 && e1rm > priorBestE1rm) {
              isPR = true;
              priorBestE1rm = e1rm;
              prCount += 1;
            }
          }
          return { ...s, isPR };
        });

      return {
        ...ex,
        sets: renumberSets(completedSets),
      };
    })
    .filter((ex) => ex.sets.length > 0);

  const workout: WorkoutRecord = {
    id: params.session.id,
    profileId: params.session.profileId,
    dateKey: params.session.dateKey,
    name: params.session.name,
    programId: params.session.programId ?? null,
    programDayId: params.session.programDayId ?? null,
    startTime: new Date(computedStartMs).toISOString(),
    endTime: new Date(clampedCompletedAtMs).toISOString(),
    durationMinutes,
    notes: params.notes ?? params.session.notes,
    exercises: finalizedExercises,
  };

  return { workout, prCount };
}

export type PostSetAutoJumpDecision =
  | {
      readonly kind: 'next_set';
      readonly exerciseIndex: number;
      readonly setIndex: number;
    }
  | {
      readonly kind: 'advance_exercise';
      readonly completedExerciseIndex: number;
      readonly nextExerciseIndex: number;
    }
  | {
      readonly kind: 'workout_complete';
      readonly completedExerciseIndex: number;
    }
  | {
      readonly kind: 'none';
    };

/**
 * Returns true when an exercise has at least one working set and every working set is completed.
 */
export function isExerciseFullyCompleted(exercise: WorkoutExercise): boolean {
  const workingSets = exercise.sets.filter((s) => s.setType !== 'warmup');
  if (workingSets.length === 0) return false;
  return workingSets.every((s) => s.isCompleted);
}

/**
 * Finds the next unlogged set in an exercise, prioritizing working sets after `afterSetIndex`,
 * then wrapping to any earlier unlogged working set, then any unlogged warmup set.
 */
export function findNextUnloggedSetIndex(
  exercise: WorkoutExercise,
  afterSetIndex = -1
): number | null {
  for (let i = afterSetIndex + 1; i < exercise.sets.length; i += 1) {
    const s = exercise.sets[i]!;
    if (!s.isCompleted && s.setType !== 'warmup') return i;
  }
  for (let i = 0; i <= afterSetIndex && i < exercise.sets.length; i += 1) {
    const s = exercise.sets[i]!;
    if (!s.isCompleted && s.setType !== 'warmup') return i;
  }
  for (let i = afterSetIndex + 1; i < exercise.sets.length; i += 1) {
    if (!exercise.sets[i]!.isCompleted) return i;
  }
  return null;
}

/**
 * Finds the next incomplete exercise after `currentExerciseIndex` (wrapping around if needed).
 */
export function findNextIncompleteExerciseIndex(
  exercises: readonly WorkoutExercise[],
  currentExerciseIndex: number
): number | null {
  for (let i = currentExerciseIndex + 1; i < exercises.length; i += 1) {
    if (!isExerciseFullyCompleted(exercises[i]!)) return i;
  }
  for (let i = 0; i < currentExerciseIndex; i += 1) {
    if (!isExerciseFullyCompleted(exercises[i]!)) return i;
  }
  return null;
}

/**
 * True when the session has exercises and every working set across every exercise is completed.
 */
export function areAllSessionWorkingSetsCompleted(
  exercises: readonly WorkoutExercise[]
): boolean {
  if (exercises.length === 0) return false;
  let totalWorking = 0;
  for (const ex of exercises) {
    for (const s of ex.sets) {
      if (s.setType !== 'warmup') {
        totalWorking += 1;
        if (!s.isCompleted) return false;
      }
    }
  }
  return totalWorking > 0;
}

/**
 * Deterministic post-set auto-jump decision after a set transitions from unlogged -> completed.
 * Never re-collapses or auto-advances when the lifter is editing a previously completed exercise
 * (`wasAlreadyCompletedBeforeLog === true`).
 */
export function computePostSetAutoJump(params: {
  readonly exercises: readonly WorkoutExercise[];
  readonly exerciseIndex: number;
  readonly completedSetIndex: number;
  readonly autoAdvanceEnabled: boolean;
  readonly wasAlreadyCompletedBeforeLog?: boolean;
}): PostSetAutoJumpDecision {
  const {
    exercises,
    exerciseIndex,
    completedSetIndex,
    autoAdvanceEnabled,
    wasAlreadyCompletedBeforeLog = false,
  } = params;
  const ex = exercises[exerciseIndex];
  if (!ex) return { kind: 'none' };

  const nextSetIndex = findNextUnloggedSetIndex(ex, completedSetIndex);
  if (nextSetIndex !== null) {
    return { kind: 'next_set', exerciseIndex, setIndex: nextSetIndex };
  }

  if (wasAlreadyCompletedBeforeLog) {
    return { kind: 'none' };
  }

  if (areAllSessionWorkingSetsCompleted(exercises)) {
    return { kind: 'workout_complete', completedExerciseIndex: exerciseIndex };
  }

  if (!autoAdvanceEnabled) {
    return { kind: 'none' };
  }

  const nextExerciseIndex = findNextIncompleteExerciseIndex(exercises, exerciseIndex);
  if (nextExerciseIndex !== null) {
    return {
      kind: 'advance_exercise',
      completedExerciseIndex: exerciseIndex,
      nextExerciseIndex,
    };
  }

  return { kind: 'none' };
}

function workoutChronologicalCompare(a: WorkoutRecord, b: WorkoutRecord): number {
  const dateCmp = a.dateKey.localeCompare(b.dateKey);
  if (dateCmp !== 0) return dateCmp;
  const timeA = a.endTime ?? a.startTime ?? '';
  const timeB = b.endTime ?? b.startTime ?? '';
  const timeCmp = timeA.localeCompare(timeB);
  if (timeCmp !== 0) return timeCmp;
  return a.id.localeCompare(b.id);
}

export function resolveCanonicalExerciseKey(
  ex: Pick<WorkoutExercise, 'exerciseId' | 'name'>,
  customExercises: readonly ExerciseDefinition[] = []
): string {
  const cat = getExerciseById(ex.exerciseId || ex.name, customExercises);
  if (cat) return `cat:${cat.id}`;
  if (ex.exerciseId) return `id:${ex.exerciseId}`;
  return `name:${normalizeExerciseName(ex.name)}`;
}

/**
 * D2 (LOCKED): Returns true when an exercise has NO prior weighted <=10-rep e1RM history
 * (either first-ever session on this lift OR only unweighted bodyweight sets logged so far),
 * meaning today's first qualifying weighted set establishes the user's Baseline rather than a PR.
 */
export function isBaselineExerciseForSession(
  priorWorkouts: readonly WorkoutRecord[],
  exerciseIdOrName: string,
  customExercises: readonly ExerciseDefinition[] = []
): boolean {
  for (const w of priorWorkouts) {
    for (const ex of w.exercises) {
      if (!matchesExerciseKey(ex, exerciseIdOrName, customExercises)) continue;
      for (const s of ex.sets) {
        if (!isWorkingSet(s)) continue;
        if (computeE1RM(s.weightKg, s.reps) !== null) {
          return false;
        }
      }
    }
  }
  return true;
}

/**
 * Recomputes `isPR` flags deterministically for a single exercise (or across all exercises
 * when `exerciseIdOrName` is omitted) in chronological workout order (`1.5`).
 *
 * Returns workouts sorted newest-first (`dateKey DESC, endTime DESC`) plus the list of
 * workout IDs whose `isPR` flags changed so persistence can update only affected workouts.
 */
export function recomputePRsForWorkouts(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly exerciseIdOrName?: string;
}): {
  readonly workouts: WorkoutRecord[];
  readonly changedWorkoutIds: readonly string[];
} {
  const custom = params.customExercises ?? [];
  const chronological = [...params.workouts].sort(workoutChronologicalCompare);
  const bestByKey = new Map<string, number>();
  const changedIds = new Set<string>();

  const recomputedChrono = chronological.map((workout) => {
    let workoutChanged = false;
    const nextExercises = workout.exercises.map((ex) => {
      if (
        params.exerciseIdOrName &&
        !matchesExerciseKey(ex, params.exerciseIdOrName, custom)
      ) {
        return ex;
      }

      const key = resolveCanonicalExerciseKey(ex, custom);
      let priorBestE1rm = bestByKey.get(key) ?? 0;
      let exChanged = false;

      const nextSets = ex.sets.map((s) => {
        let nextIsPR = false;
        if (isWorkingSet(s)) {
          const e1rm = computeE1RM(s.weightKg, s.reps);
          if (e1rm !== null) {
            if (priorBestE1rm > 0 && e1rm > priorBestE1rm) {
              nextIsPR = true;
              priorBestE1rm = e1rm;
            } else if (priorBestE1rm === 0) {
              // First qualifying weighted <=10r set sets the Baseline (not a PR)
              priorBestE1rm = e1rm;
            }
          }
        }
        if (Boolean(s.isPR) !== nextIsPR) {
          exChanged = true;
          workoutChanged = true;
          return { ...s, isPR: nextIsPR };
        }
        return s;
      });

      bestByKey.set(key, priorBestE1rm);
      return exChanged ? { ...ex, sets: nextSets } : ex;
    });

    if (workoutChanged) {
      changedIds.add(workout.id);
      return { ...workout, exercises: nextExercises };
    }
    return workout;
  });

  const sortedNewestFirst = recomputedChrono.sort((a, b) => workoutChronologicalCompare(b, a));
  return {
    workouts: sortedNewestFirst,
    changedWorkoutIds: Array.from(changedIds),
  };
}
