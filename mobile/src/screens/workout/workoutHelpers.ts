/**
 * HAKI Phase 5 Core Gym Loop — 100% Pure TypeScript Helpers
 *
 * Zero React Native / Expo / Skia / DOM imports so both the Phase 5 native
 * screens and the Node Phase 5 verification suite share identical business rules.
 */

import { computeWorkoutVolumeKg, getWorkingSetsCount } from '../../domain/analytics';
import { isTrapTargetedExercise } from '../../domain/exercises/extendedPack';
import { kgToUnit } from '../../domain/formatters';
import type {
  ExerciseDefinition,
  GymSetup,
  WeightUnit,
  WorkoutRecord,
} from '../../domain/types';
import type { AnatomyRegionId } from '../../graphics/anatomy/anatomyVectors';

export type ReadinessTier = 'rested' | 'ready' | 'recovering';

export interface ReadinessBadgeSpec {
  readonly tier: ReadinessTier;
  readonly label: 'Rested' | 'Ready' | 'Recovering';
  readonly pct: number;
}

/**
 * Honest readiness classifier matching HAKI Train Home copy rules:
 * - `>= 85%` -> Rested
 * - `60%–84%` -> Ready
 * - `< 60%` -> Recovering
 */
export function resolveReadinessBadge(readinessPct: number): ReadinessBadgeSpec {
  const pct = Number.isFinite(readinessPct)
    ? Math.max(0, Math.min(100, Math.round(readinessPct)))
    : 100;
  if (pct >= 85) {
    return { tier: 'rested', label: 'Rested', pct };
  }
  if (pct >= 60) {
    return { tier: 'ready', label: 'Ready', pct };
  }
  return { tier: 'recovering', label: 'Recovering', pct };
}

/**
 * Returns the physical minimum load in kg for an exercise when swapping loads:
 * - Standard Olympic barbell -> `20 kg`
 * - EZ-bar / skull crusher / preacher curl barbell -> `10 kg`
 * - Bodyweight / dumbbell / cable / machine -> `0 kg`
 */
export function getBarMinimumKg(
  def: Pick<ExerciseDefinition, 'id' | 'name' | 'equipment' | 'bodyweight'> | null | undefined
): number {
  if (!def || def.bodyweight || def.equipment !== 'barbell') return 0;
  const lower = `${def.id} ${def.name}`.toLowerCase();
  if (/\bez\b|ez[-_\s]?bar|skull|preacher/.test(lower)) {
    return 10;
  }
  return 20;
}

/**
 * Clamps a converted swap weight against physical bar minimums (`>= 20 kg` barbell / `>= 10 kg` EZ-bar).
 */
export function clampSwapWeightToBarMinimumKg(
  def: Pick<ExerciseDefinition, 'id' | 'name' | 'equipment' | 'bodyweight'> | null | undefined,
  proposedKg: number | null | undefined
): number | null {
  if (proposedKg === null || proposedKg === undefined || !Number.isFinite(proposedKg)) {
    return null;
  }
  if (!def) return Math.max(0, proposedKg);
  if (def.bodyweight || def.equipment === 'bodyweight') {
    return Math.max(0, Math.round(proposedKg * 4) / 4);
  }
  const minBar = getBarMinimumKg(def);
  const clamped = Math.max(minBar, proposedKg);
  return Math.round(clamped * 4) / 4;
}

/**
 * Clamps Finish Workout session duration strictly into `1..360` minutes.
 */
export function clampFinishDurationMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return 1;
  return Math.max(1, Math.min(360, Math.round(minutes)));
}

/**
 * Clamps Finish Workout completion timestamp strictly at or before `nowMs`
 * (and no earlier than 48 hours before `nowMs`).
 */
export function clampCompletionTimestampMs(candidateMs: number, nowMs: number): number {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (!Number.isFinite(candidateMs)) return safeNow;
  const earliest = safeNow - 48 * 60 * 60 * 1000;
  return Math.max(earliest, Math.min(safeNow, Math.round(candidateMs)));
}

/**
 * Plain-English exercise + duration summary (strictly uses "exercise/exercises", never "lifts").
 */
export function formatExerciseDurationSummary(
  exerciseCount: number,
  durationMinutes: number
): string {
  const count = Math.max(0, Math.round(Number.isFinite(exerciseCount) ? exerciseCount : 0));
  const mins = Math.max(0, Math.round(Number.isFinite(durationMinutes) ? durationMinutes : 0));
  const noun = count === 1 ? 'exercise' : 'exercises';
  if (count === 0) return '0 exercises';
  return `${count} ${noun} · ~${mins} min`;
}

/**
 * Formats a compact `·`-delimited exercise preview line with `+N more` overflow indicator.
 */
export function formatExercisePreviewLine(
  exerciseNames: readonly string[],
  maxVisible: number = 3
): string {
  const cleaned = exerciseNames.map((n) => n.trim()).filter((n) => n.length > 0);
  if (cleaned.length === 0) return 'Ready to customize';
  const safeMax = Math.max(1, maxVisible);
  const head = cleaned.slice(0, safeMax);
  const extra = cleaned.length - head.length;
  return extra > 0 ? `${head.join(' · ')} +${extra} more` : head.join(' · ');
}

export interface WeeklyProgressCopy {
  readonly headline: string;
  readonly detail: string;
}

/**
 * Honest weekly consistency wording — NEVER displays "0 weeks streak" when sessions are logged.
 */
export function formatWeeklyProgressCopy(params: {
  readonly completedThisWeek: number;
  readonly targetDaysPerWeek: number;
  readonly consecutiveWeeksStreak: number;
  readonly totalWorkoutsAllTime: number;
}): WeeklyProgressCopy {
  const completed = Math.max(0, Math.round(params.completedThisWeek));
  const target = Math.max(1, Math.round(params.targetDaysPerWeek));
  const streak = Math.max(0, Math.round(params.consecutiveWeeksStreak));
  const total = Math.max(0, Math.round(params.totalWorkoutsAllTime));

  const headline = `${completed} of ${target} ${target === 1 ? 'session' : 'sessions'} this week`;

  if (streak >= 2) {
    return {
      headline,
      detail: `${streak}-week active streak`,
    };
  }
  if (streak === 1) {
    return {
      headline,
      detail: 'Weekly target hit · 1 week active',
    };
  }
  if (completed >= target) {
    return {
      headline,
      detail: 'Weekly goal complete',
    };
  }
  if (completed > 0) {
    const remaining = target - completed;
    return {
      headline,
      detail: `${remaining} more ${remaining === 1 ? 'session' : 'sessions'} to close the week`,
    };
  }
  if (total > 0) {
    return {
      headline,
      detail: `${total} ${total === 1 ? 'workout' : 'workouts'} logged · Fresh week ahead`,
    };
  }
  return {
    headline,
    detail: 'Start your first session this week',
  };
}

/**
 * Extracts a crisp 1–2 letter monogram from the user's display name for the circular avatar badge.
 */
export function getProfileMonogram(displayName: string | null | undefined): string {
  const trimmed = (displayName ?? '').trim();
  if (!trimmed) return 'AT';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

/**
 * Formats a Unix epoch timestamp into a crisp local 12-hour clock (`4:15 PM`).
 */
export function formatClockTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs)) return 'Now';
  const d = new Date(timestampMs);
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const suffix = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${hours}:${minutes} ${suffix}`;
}

/**
 * Filters genuine targeted exercises for an anatomical region in `MuscleDetailSheet`.
 * Enforces strict `isTrapTargetedExercise` matching for `traps` so Lat Pulldowns never appear under Traps.
 */
export function filterTargetedExercisesForRegion(
  regionId: AnatomyRegionId,
  allExercises: readonly ExerciseDefinition[],
  gymSetup?: GymSetup,
  limit: number = 6
): ExerciseDefinition[] {
  const allowedEquipment =
    gymSetup === 'home_db'
      ? new Set(['dumbbell', 'bodyweight'])
      : gymSetup === 'barbell_db'
        ? new Set(['barbell', 'dumbbell', 'bodyweight'])
        : null;

  const matchesRegion = (ex: ExerciseDefinition): boolean => {
    const lower = `${ex.id} ${ex.name}`.toLowerCase();
    switch (regionId) {
      case 'traps':
        return isTrapTargetedExercise(ex);
      case 'rear_delts':
        return (
          ex.swapGroup === 'rear_delt' ||
          /\brear\s+delt|face\s+pull|reverse\s+pec|reverse\s+fly/.test(lower)
        );
      case 'front_delts':
        return (
          ex.primaryMuscle === 'shoulders' &&
          ex.swapGroup !== 'rear_delt' &&
          !isTrapTargetedExercise(ex) &&
          !/\brear\s+delt|face\s+pull/.test(lower)
        );
      case 'forearms':
        return (
          ex.primaryMuscle === 'biceps' &&
          /\bhammer|reverse|wrist|forearm|curl|farmer/.test(lower)
        );
      case 'lower_back':
        return (
          /\bdeadlift|rdl|romanian|back\s+extension|hyperextension|good\s+morning|barbell\s+row|pendlay/.test(
            lower
          )
        );
      case 'lats':
        return (
          ex.primaryMuscle === 'back' &&
          !isTrapTargetedExercise(ex)
        );
      case 'chest':
        return ex.primaryMuscle === 'chest';
      case 'biceps':
        return ex.primaryMuscle === 'biceps';
      case 'triceps':
        return ex.primaryMuscle === 'triceps';
      case 'abs':
        return ex.primaryMuscle === 'core';
      case 'quads':
        return ex.primaryMuscle === 'quads';
      case 'glutes':
        return ex.primaryMuscle === 'glutes';
      case 'hamstrings':
        return ex.primaryMuscle === 'hamstrings';
      case 'calves':
        return ex.primaryMuscle === 'calves';
    }
  };

  const matched = allExercises.filter(matchesRegion);
  const setupFiltered = allowedEquipment
    ? matched.filter((ex) => allowedEquipment.has(ex.equipment))
    : matched;
  const pool = setupFiltered.length > 0 ? setupFiltered : matched;
  return pool.slice(0, Math.max(1, limit));
}

/**
 * Immutable array reorder helper shared by drag-handle reorder and quick up/down buttons.
 */
export function reorderArray<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (moved !== undefined) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

export type PeakEndReceiptDeltaTone = 'positive' | 'negative' | 'even' | 'none';

export interface PeakEndReceiptStats {
  readonly totalVolumeKg: number;
  readonly workingSetsCount: number;
  readonly priorVolumeKg: number | null;
  readonly volumeDeltaKg: number | null;
  readonly deltaTone: PeakEndReceiptDeltaTone;
  readonly deltaLabel: string | null;
}

function getWorkoutSortMs(w: WorkoutRecord): number {
  const endMs = w.endTime ? Date.parse(w.endTime) : Number.NaN;
  if (Number.isFinite(endMs)) return endMs;
  const startMs = w.startTime ? Date.parse(w.startTime) : Number.NaN;
  if (Number.isFinite(startMs)) return startMs;
  return 0;
}

/**
 * Computes Peak-End Session Complete receipt stats strictly over completed working sets
 * (`isWorkingSet`), plus clean volume delta against the most recent earlier completed
 * session of the same `programDayId`.
 */
export function computePeakEndReceiptStats(
  workout: WorkoutRecord,
  allWorkouts: readonly WorkoutRecord[],
  unit: WeightUnit
): PeakEndReceiptStats {
  const totalVolumeKg = computeWorkoutVolumeKg(workout);
  const workingSetsCount = getWorkingSetsCount(workout);

  const dayId = workout.programDayId?.trim();
  if (!dayId) {
    return {
      totalVolumeKg,
      workingSetsCount,
      priorVolumeKg: null,
      volumeDeltaKg: null,
      deltaTone: 'none',
      deltaLabel: null,
    };
  }

  const currentSortMs = getWorkoutSortMs(workout);
  const priorCandidates = allWorkouts.filter((candidate) => {
    if (!candidate || candidate.id === workout.id) return false;
    if (candidate.programDayId !== dayId) return false;
    if (candidate.dateKey < workout.dateKey) return true;
    if (candidate.dateKey === workout.dateKey) {
      return getWorkoutSortMs(candidate) < currentSortMs;
    }
    return false;
  });

  if (priorCandidates.length === 0) {
    return {
      totalVolumeKg,
      workingSetsCount,
      priorVolumeKg: null,
      volumeDeltaKg: null,
      deltaTone: 'none',
      deltaLabel: null,
    };
  }

  priorCandidates.sort((a, b) => {
    if (a.dateKey !== b.dateKey) {
      return b.dateKey.localeCompare(a.dateKey);
    }
    return getWorkoutSortMs(b) - getWorkoutSortMs(a);
  });

  const priorVolumeKg = computeWorkoutVolumeKg(priorCandidates[0]!);
  const rawDeltaKg = totalVolumeKg - priorVolumeKg;
  const volumeDeltaKg = Number.isFinite(rawDeltaKg)
    ? Math.round(rawDeltaKg * 100) / 100
    : 0;
  const displayAbs = Math.round(kgToUnit(Math.abs(volumeDeltaKg), unit));

  if (!Number.isFinite(displayAbs) || volumeDeltaKg === 0 || displayAbs === 0) {
    return {
      totalVolumeKg,
      workingSetsCount,
      priorVolumeKg,
      volumeDeltaKg: 0,
      deltaTone: 'even',
      deltaLabel: 'Even vs prior',
    };
  }

  const formattedAbs = displayAbs.toLocaleString('en-US');
  if (volumeDeltaKg > 0) {
    return {
      totalVolumeKg,
      workingSetsCount,
      priorVolumeKg,
      volumeDeltaKg,
      deltaTone: 'positive',
      deltaLabel: `+${formattedAbs} ${unit}`,
    };
  }

  return {
    totalVolumeKg,
    workingSetsCount,
    priorVolumeKg,
    volumeDeltaKg,
    deltaTone: 'negative',
    deltaLabel: `−${formattedAbs} ${unit}`,
  };
}
