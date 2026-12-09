/**
 * Pure Active Workout Logger Focus, Completion & Single-Source View State (`src/domain/workout/loggerTransitions.ts`).
 *
 * Enforces locked HAKI Logger Invariants (`A2`, `A4`):
 * - Within an exercise: logging any unlogged set advances focus to the next incomplete set
 *   of the SAME exercise.
 * - Across exercises: NEVER auto-jumps when the final working set completes — returns
 *   `exercise_complete` with the suggested next exercise so the UI stays put and displays
 *   an explicit inline `"Next exercise ->"` CTA while keeping exercise-bound Undo truthful.
 * - Single source of truth: set pills, primary CTA label, and next-exercise card all derive
 *   strictly from `focusedExercise.sets[]`.
 */

import type { WorkoutExercise } from '../types';

export type LoggerAdvanceTransition =
  | {
      readonly action: 'focus_set';
      readonly exerciseIndex: number;
      readonly setIndex: number;
      readonly collapsedExerciseId?: string;
    }
  | {
      readonly action: 'exercise_complete';
      readonly exerciseIndex: number;
      readonly collapsedExerciseId?: string;
      readonly nextExerciseIndex: number;
      readonly nextExerciseId: string;
      readonly nextExerciseName: string;
      readonly nextSetIndex: number;
    }
  | {
      readonly action: 'clear_focus';
      readonly collapsedExerciseId?: string;
    };

export interface LoggerExerciseSetSummary {
  readonly id: string;
  readonly isCompleted: boolean;
  readonly setType: WorkoutExercise['sets'][number]['setType'];
}

export interface LoggerExerciseLike {
  readonly id: string;
  readonly name: string;
  readonly sets: readonly LoggerExerciseSetSummary[];
}

export interface LoggerNextExerciseTarget {
  readonly exerciseIndex: number;
  readonly exerciseId: string;
  readonly exerciseName: string;
  readonly setIndex: number;
}

export interface LoggerExerciseViewState {
  readonly activeExerciseIndex: number;
  readonly activeSetIndex: number;
  readonly activeSetOrdinal: number;
  readonly totalSetsCount: number;
  readonly completedWorkingSetsCount: number;
  readonly totalWorkingSetsCount: number;
  readonly allWorkingSetsComplete: boolean;
  readonly nextIncompleteSetIndex: number | null;
  readonly nextExerciseTarget: LoggerNextExerciseTarget | null;
  readonly primaryCtaLabel: string;
}

export function isExerciseCompleted(exercise: Pick<LoggerExerciseLike, 'sets'>): boolean {
  const workingSets = exercise.sets.filter((s) => s.setType !== 'warmup');
  if (workingSets.length === 0) return false;
  return workingSets.every((s) => s.isCompleted);
}

/**
 * Computes the IDs of exercises that should initialize collapsed when opening an active workout.
 */
export function getInitialCollapsedExerciseIds(
  exercises: readonly WorkoutExercise[]
): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const ex of exercises) {
    if (isExerciseCompleted(ex)) {
      map[ex.id] = true;
    }
  }
  return map;
}

/**
 * Finds the next exercise (scanning forward then wrapping) that still has an unlogged set.
 */
export function findNextIncompleteExercise(
  exercises: readonly LoggerExerciseLike[],
  currentExerciseIndex: number
): LoggerNextExerciseTarget | null {
  for (let offset = 1; offset < exercises.length; offset += 1) {
    const candidateExIdx = (currentExerciseIndex + offset) % exercises.length;
    const candidateEx = exercises[candidateExIdx];
    if (!candidateEx) continue;

    const firstUnloggedWorkingIdx = candidateEx.sets.findIndex(
      (s) => s.setType !== 'warmup' && !s.isCompleted
    );
    const firstUnloggedAnyIdx =
      firstUnloggedWorkingIdx >= 0
        ? firstUnloggedWorkingIdx
        : candidateEx.sets.findIndex((s) => !s.isCompleted);

    if (firstUnloggedAnyIdx >= 0) {
      return {
        exerciseIndex: candidateExIdx,
        exerciseId: candidateEx.id,
        exerciseName: candidateEx.name,
        setIndex: firstUnloggedAnyIdx,
      };
    }
  }
  return null;
}

/**
 * Deterministically computes the next focus target after logging a set at
 * `(loggedExerciseIndex, loggedSetIndex)`.
 *
 * Advances strictly within the SAME exercise. When all working sets of the current
 * exercise are complete, returns `exercise_complete` (if another exercise has unlogged sets)
 * or `clear_focus` (if every exercise in the session is done).
 */
export function findNextAutoAdvanceTarget(
  exercises: readonly LoggerExerciseLike[],
  loggedExerciseIndex: number,
  loggedSetIndex: number
): LoggerAdvanceTransition {
  const currentExercise = exercises[loggedExerciseIndex];
  if (!currentExercise) {
    return { action: 'clear_focus' };
  }

  // 1. Next unlogged set AFTER loggedSetIndex in the same exercise
  const nextInSameAfter = currentExercise.sets.findIndex(
    (s, idx) => idx > loggedSetIndex && !s.isCompleted
  );
  if (nextInSameAfter >= 0) {
    return {
      action: 'focus_set',
      exerciseIndex: loggedExerciseIndex,
      setIndex: nextInSameAfter,
    };
  }

  // 2. Any earlier unlogged working set in the same exercise (if user jumped ahead)
  const earlierUnloggedInSame = currentExercise.sets.findIndex(
    (s, idx) => idx < loggedSetIndex && s.setType !== 'warmup' && !s.isCompleted
  );
  if (earlierUnloggedInSame >= 0) {
    return {
      action: 'focus_set',
      exerciseIndex: loggedExerciseIndex,
      setIndex: earlierUnloggedInSame,
    };
  }

  // 3. Current exercise's working sets are complete -> stay on this exercise (NO cross-exercise jump)
  const completedId = isExerciseCompleted(currentExercise) ? currentExercise.id : undefined;
  const nextExercise = findNextIncompleteExercise(exercises, loggedExerciseIndex);
  if (nextExercise) {
    return {
      action: 'exercise_complete',
      exerciseIndex: loggedExerciseIndex,
      collapsedExerciseId: completedId,
      nextExerciseIndex: nextExercise.exerciseIndex,
      nextExerciseId: nextExercise.exerciseId,
      nextExerciseName: nextExercise.exerciseName,
      nextSetIndex: nextExercise.setIndex,
    };
  }

  // 4. Every set in the session is logged
  return {
    action: 'clear_focus',
    collapsedExerciseId: completedId,
  };
}

/**
 * Single source of truth (`A4`) deriving pill/CTA/completion state strictly from `focusedExercise.sets[]`.
 */
export function deriveLoggerExerciseViewState(
  exercises: readonly LoggerExerciseLike[],
  requestedExerciseIndex: number,
  requestedSetIndex: number
): LoggerExerciseViewState | null {
  if (exercises.length === 0) return null;
  const safeExIdx = Math.max(0, Math.min(exercises.length - 1, requestedExerciseIndex));
  const activeExercise = exercises[safeExIdx];
  if (!activeExercise || activeExercise.sets.length === 0) return null;

  const safeSetIdx = Math.max(0, Math.min(activeExercise.sets.length - 1, requestedSetIndex));
  const activeSet = activeExercise.sets[safeSetIdx];
  const workingSets = activeExercise.sets.filter((s) => s.setType !== 'warmup');
  const completedWorkingSetsCount = workingSets.filter((s) => s.isCompleted).length;
  const totalWorkingSetsCount = workingSets.length;
  const allWorkingSetsComplete =
    totalWorkingSetsCount > 0 && completedWorkingSetsCount === totalWorkingSetsCount;

  const nextIncompleteIdx = activeExercise.sets.findIndex((s) => !s.isCompleted);
  const nextExerciseTarget = findNextIncompleteExercise(exercises, safeExIdx);

  const activeSetOrdinal = safeSetIdx + 1;
  const primaryCtaLabel = activeSet?.isCompleted
    ? allWorkingSetsComplete
      ? `Update Set ${activeSetOrdinal}`
      : `Log Set ${activeSetOrdinal}`
    : `Log Set ${activeSetOrdinal}`;

  return {
    activeExerciseIndex: safeExIdx,
    activeSetIndex: safeSetIdx,
    activeSetOrdinal,
    totalSetsCount: activeExercise.sets.length,
    completedWorkingSetsCount,
    totalWorkingSetsCount,
    allWorkingSetsComplete,
    nextIncompleteSetIndex: nextIncompleteIdx >= 0 ? nextIncompleteIdx : null,
    nextExerciseTarget,
    primaryCtaLabel,
  };
}
