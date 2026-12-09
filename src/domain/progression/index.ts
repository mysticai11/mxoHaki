/**
 * HAKI 2026 Double-Progression, RIR Autoregulation & Plateau Engine
 *
 * 100% Pure TypeScript (zero React/RN/Expo/DOM/graphics imports).
 * - Exact quarter-kg integer arithmetic (`0.25 kg` units) so floating-point drift never happens.
 * - Equipment-aware progression increments (barbell plate inventory, dumbbell, cable/machine, bodyweight).
 * - RIR autoregulation (holds load at failure / RIR 0; progresses load or reps when effort has headroom).
 * - 3-session plateau detector across completed working sets (warm-ups always excluded).
 * - Canonical `formatters` used for all user-facing load/unit strings (`kg` & `lb` safe).
 */

import { computeE1RM, getExerciseHistorySeries, isWorkingSet, parseRepRange } from '../analytics';
import { getExerciseById } from '../exercises/catalog';
import {
  formatLoadDelta,
  formatPrescriptionSummary,
  formatRepDelta,
  formatSetSummary,
  KG_TO_LB,
  kgToUnit,
  unitToKg,
} from '../formatters';
import type {
  EquipmentType,
  ExerciseDefinition,
  WeightUnit,
  WorkoutExercise,
  WorkoutRecord,
  WorkoutSet,
} from '../types';

export type ProgressionStatus =
  | 'progress_load'
  | 'progress_reps'
  | 'hold'
  | 'deload'
  | 'baseline';

export interface LiftPrescription {
  readonly status: ProgressionStatus;
  readonly targetKg: number | null;
  readonly targetReps: number;
  readonly targetRir: number;
  readonly deltaLabel: string;
  readonly summaryText: string;
  readonly isPlateau: boolean;
  readonly reason: string;
}

export interface RepMaxHighlights {
  readonly rm1Kg: number | null;
  readonly rm3Kg: number | null;
  readonly rm5Kg: number | null;
  readonly rm8Kg: number | null;
  readonly rm10Kg: number | null;
}

export interface RecentLiftSession {
  readonly workoutId: string;
  readonly dateKey: string;
  readonly workoutName: string;
  readonly topSetSummary: string;
  readonly bestE1rmKg: number | null;
  readonly workingSetsCount: number;
  readonly totalVolumeKg: number;
  readonly sets: readonly WorkoutSet[];
}

export interface EvaluateProgressionParams {
  readonly exercise: Pick<
    WorkoutExercise,
    'exerciseId' | 'name' | 'equipment' | 'bodyweight' | 'targetReps' | 'incrementKg'
  >;
  readonly workouts: readonly WorkoutRecord[];
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly availablePlatesKg?: readonly number[];
  readonly unit?: WeightUnit;
  readonly targetRir?: number;
  readonly isDeloadWeek?: boolean;
}

const QUARTER_KG_SCALE = 4;

/**
 * Exact quarter-kg snapping (`0.25 kg` precision) using integer math.
 */
export function roundQuarterKg(kg: number): number {
  if (!Number.isFinite(kg) || kg <= 0) return 0;
  return Math.round(kg * QUARTER_KG_SCALE) / QUARTER_KG_SCALE;
}

export function kgToQuarterUnits(kg: number): number {
  if (!Number.isFinite(kg) || kg <= 0) return 0;
  return Math.round(kg * QUARTER_KG_SCALE);
}

export function quarterUnitsToKg(units: number): number {
  if (!Number.isFinite(units) || units <= 0) return 0;
  return Math.round(units) / QUARTER_KG_SCALE;
}

/**
 * Resolves the smallest realistic load step (in kg) for an exercise based on equipment,
 * current load, user's configured plate inventory, and optional per-lift override.
 */
export function resolveEquipmentStepKg(params: {
  readonly equipment: EquipmentType;
  readonly currentWeightKg?: number | null;
  readonly availablePlatesKg?: readonly number[];
  readonly explicitIncrementKg?: number | null;
}): number {
  const { equipment, currentWeightKg, availablePlatesKg, explicitIncrementKg } = params;

  if (explicitIncrementKg && Number.isFinite(explicitIncrementKg) && explicitIncrementKg > 0) {
    return Math.max(0.25, roundQuarterKg(explicitIncrementKg));
  }

  if (equipment === 'barbell') {
    const positivePlates = (availablePlatesKg ?? []).filter((p) => Number.isFinite(p) && p > 0);
    if (positivePlates.length > 0) {
      const smallestPlate = Math.min(...positivePlates);
      if (smallestPlate <= 0.625) {
        return 1.25;
      }
      if (smallestPlate <= 1.25) {
        return 2.5;
      }
      return roundQuarterKg(smallestPlate * 2);
    }
    return 2.5;
  }

  if (equipment === 'dumbbell') {
    const load = currentWeightKg ?? 0;
    return load >= 20 ? 2.5 : 2;
  }

  if (equipment === 'machine' || equipment === 'cable') {
    const load = currentWeightKg ?? 0;
    return load >= 80 ? 5 : 2.5;
  }

  // Bodyweight weighted progression step
  return 2.5;
}

function getAverageRir(sets: readonly WorkoutSet[]): number | null {
  let sum = 0;
  let count = 0;
  for (const s of sets) {
    if (typeof s.rir === 'number' && Number.isFinite(s.rir)) {
      sum += s.rir;
      count += 1;
    }
  }
  if (count === 0) return null;
  return sum / count;
}

function getBestWorkingSet(sets: readonly WorkoutSet[]): WorkoutSet | null {
  let best: WorkoutSet | null = null;
  for (const s of sets) {
    if (!isWorkingSet(s)) continue;
    if (!best) {
      best = s;
      continue;
    }
    const wA = s.weightKg ?? 0;
    const wB = best.weightKg ?? 0;
    if (wA > wB || (wA === wB && s.reps > best.reps)) {
      best = s;
    }
  }
  return best;
}

/**
 * Evaluates the live next-session prescription for a lift using:
 * - Double progression (reps first within target range, then load step)
 * - RIR autoregulation (holds when grinding at RIR 0, bumps cleanly at >= targetRir)
 * - 3-session plateau detector (zero load/rep gain across 3 consecutive sessions at RIR <= 1)
 */
export function evaluateExerciseProgression(params: EvaluateProgressionParams): LiftPrescription {
  const {
    exercise,
    workouts,
    customExercises = [],
    availablePlatesKg,
    unit = 'kg',
    targetRir = 2,
    isDeloadWeek = false,
  } = params;

  const catalogDef = getExerciseById(exercise.exerciseId || exercise.name, customExercises);
  const equipment: EquipmentType = exercise.equipment ?? catalogDef?.equipment ?? 'barbell';
  const isBodyweight = Boolean(exercise.bodyweight ?? catalogDef?.bodyweight ?? equipment === 'bodyweight');
  const { min: minReps, max: maxReps } = parseRepRange(exercise.targetReps ?? catalogDef?.reps ?? '6-10');

  const history = getExerciseHistorySeries(
    workouts,
    exercise.exerciseId || exercise.name,
    customExercises
  );

  if (history.length === 0) {
    return {
      status: 'baseline',
      targetKg: null,
      targetReps: minReps,
      targetRir,
      deltaLabel: 'Baseline',
      summaryText: formatPrescriptionSummary({
        status: 'baseline',
        targetKg: null,
        targetReps: minReps,
        targetRir,
        isBodyweight,
        deltaLabel: 'Baseline',
        isPlateau: false,
        unit,
      }),
      isPlateau: false,
      reason: 'No prior working sessions logged yet.',
    };
  }

  const latest = history[history.length - 1]!;
  const latestWorking = latest.sets.filter(isWorkingSet);
  const latestTopSet = getBestWorkingSet(latestWorking);
  const rawLastWeightKg = Math.max(0, latestTopSet?.weightKg ?? latest.topWeightKg ?? 0);
  const lastWeightUnits = kgToQuarterUnits(rawLastWeightKg);
  const lastWeightKg =
    unit === 'lb'
      ? unitToKg(Math.round(kgToUnit(rawLastWeightKg, 'lb') * 2) / 2, 'lb')
      : quarterUnitsToKg(lastWeightUnits);
  const lastReps = Math.max(1, latestTopSet?.reps ?? latest.topReps ?? minReps);
  const latestAvgRir = getAverageRir(latestWorking);
  const latestTopRir =
    typeof latestTopSet?.rir === 'number' && Number.isFinite(latestTopSet.rir)
      ? latestTopSet.rir
      : latestAvgRir;

  // 3-Session Plateau Detection: last 3 sessions show zero load/rep increase while pushing near failure (RIR <= 1)
  let isPlateau = false;
  if (history.length >= 3) {
    const s3 = history[history.length - 1]!;
    const s2 = history[history.length - 2]!;
    const s1 = history[history.length - 3]!;
    const w3 = kgToQuarterUnits(s3.topWeightKg);
    const w2 = kgToQuarterUnits(s2.topWeightKg);
    const w1 = kgToQuarterUnits(s1.topWeightKg);
    const noLoadGain = w3 <= w2 && w2 <= w1;
    const noRepGain = s3.topReps <= s2.topReps && s2.topReps <= s1.topReps;
    const highEffort = latestTopRir !== null ? latestTopRir <= 1 : true;
    isPlateau = noLoadGain && noRepGain && highEffort;
  }

  // Deload week override: reduce load by 10% (snapped cleanly to unit step)
  if (isDeloadWeek) {
    const deloadUnits = Math.max(0, Math.round(lastWeightUnits * 0.9));
    const deloadKg =
      isBodyweight && lastWeightUnits === 0
        ? null
        : unit === 'lb'
          ? unitToKg(Math.round(kgToUnit(lastWeightKg, 'lb') * 0.9 * 2) / 2, 'lb')
          : quarterUnitsToKg(deloadUnits);
    const deloadReps = Math.max(minReps, Math.min(maxReps, lastReps));
    const deltaLabel = '−10%';
    return {
      status: 'deload',
      targetKg: deloadKg,
      targetReps: deloadReps,
      targetRir: 3,
      deltaLabel,
      summaryText: formatPrescriptionSummary({
        status: 'deload',
        targetKg: deloadKg,
        targetReps: deloadReps,
        targetRir: 3,
        isBodyweight,
        deltaLabel,
        isPlateau,
        unit,
      }),
      isPlateau,
      reason: 'Scheduled deload week — reduce load 10% and keep 3 reps in reserve.',
    };
  }

  const stepKg = resolveEquipmentStepKg({
    equipment,
    currentWeightKg: lastWeightKg,
    availablePlatesKg,
    explicitIncrementKg: exercise.incrementKg,
  });
  const stepUnits = kgToQuarterUnits(stepKg);
  const stepLb =
    stepKg <= 1.25
      ? 2.5
      : stepKg <= 2.5
        ? 5
        : Math.max(2.5, Math.round((stepKg * KG_TO_LB) / 2.5) * 2.5);

  const allClearedMax = latestWorking.length > 0 && latestWorking.every((s) => s.reps >= maxReps);
  const anyBelowMin = latestWorking.some((s) => s.reps < minReps);
  // In Recover mode (targetRir >= 3), unrated (null RIR) sets stay cautious instead of bumping load.
  const hasRirHeadroomForLoad =
    latestAvgRir !== null ? latestAvgRir >= targetRir : targetRir <= 2;
  const hitFailure = latestTopRir !== null && latestTopRir <= 0;

  // RIR 0 (failure) or 3-session plateau: hold weight & consolidate technique
  if (isPlateau) {
    const holdKg = isBodyweight && lastWeightUnits === 0 ? null : lastWeightKg;
    return {
      status: 'hold',
      targetKg: holdKg,
      targetReps: lastReps,
      targetRir,
      deltaLabel: '3-session plateau',
      summaryText: formatPrescriptionSummary({
        status: 'hold',
        targetKg: holdKg,
        targetReps: lastReps,
        targetRir,
        isBodyweight,
        deltaLabel: '3-session plateau',
        isPlateau: true,
        unit,
      }),
      isPlateau: true,
      reason: '3 consecutive sessions without load or rep progression at high effort — hold or consider a deload.',
    };
  }

  if (hitFailure && !allClearedMax) {
    const holdKg = isBodyweight && lastWeightUnits === 0 ? null : lastWeightKg;
    return {
      status: 'hold',
      targetKg: holdKg,
      targetReps: lastReps,
      targetRir,
      deltaLabel: 'Hold',
      summaryText: formatPrescriptionSummary({
        status: 'hold',
        targetKg: holdKg,
        targetReps: lastReps,
        targetRir,
        isBodyweight,
        deltaLabel: 'Hold',
        isPlateau: false,
        unit,
      }),
      isPlateau: false,
      reason: 'Last working set reached failure (RIR 0) — hold load until reps stabilize with RIR 1–2.',
    };
  }

  // Case 1: Double-progression load bump — cleared top of rep range with RIR headroom
  if (allClearedMax && hasRirHeadroomForLoad) {
    if (isBodyweight && lastWeightUnits === 0) {
      const nextKg = unit === 'lb' ? unitToKg(stepLb, 'lb') : quarterUnitsToKg(stepUnits);
      const deltaLabel = formatLoadDelta(nextKg, unit);
      return {
        status: 'progress_load',
        targetKg: nextKg,
        targetReps: minReps,
        targetRir,
        deltaLabel,
        summaryText: formatPrescriptionSummary({
          status: 'progress_load',
          targetKg: nextKg,
          targetReps: minReps,
          targetRir,
          isBodyweight: true,
          deltaLabel,
          isPlateau: false,
          unit,
        }),
        isPlateau: false,
        reason: 'Cleared top of rep range with bodyweight — add external load and reset to lower rep target.',
      };
    }

    if (lastWeightUnits > 0) {
      const currentLb = Math.round(kgToUnit(rawLastWeightKg, 'lb') * 2) / 2;
      const nextKg =
        unit === 'lb'
          ? unitToKg(currentLb + stepLb, 'lb')
          : quarterUnitsToKg(lastWeightUnits + stepUnits);
      const deltaLabel = formatLoadDelta(
        unit === 'lb' ? unitToKg(stepLb, 'lb') : stepKg,
        unit
      );
      return {
        status: 'progress_load',
        targetKg: nextKg,
        targetReps: minReps,
        targetRir,
        deltaLabel,
        summaryText: formatPrescriptionSummary({
          status: 'progress_load',
          targetKg: nextKg,
          targetReps: minReps,
          targetRir,
          isBodyweight,
          deltaLabel,
          isPlateau: false,
          unit,
        }),
        isPlateau: false,
        reason: 'All working sets cleared top rep target with solid RIR — add load and drop back to lower rep target.',
      };
    }
  }

  // Case 2: Rep progression within target band (or bodyweight rep climb)
  if (!anyBelowMin && !hitFailure) {
    const nextReps = lastReps < maxReps ? lastReps + 1 : isBodyweight ? lastReps + 1 : maxReps;
    const repGain = Math.max(0, nextReps - lastReps);
    if (repGain > 0) {
      const deltaLabel = formatRepDelta(repGain);
      const targetKg = isBodyweight && lastWeightUnits === 0 ? null : lastWeightKg;
      return {
        status: 'progress_reps',
        targetKg,
        targetReps: nextReps,
        targetRir,
        deltaLabel,
        summaryText: formatPrescriptionSummary({
          status: 'progress_reps',
          targetKg,
          targetReps: nextReps,
          targetRir,
          isBodyweight,
          deltaLabel,
          isPlateau: false,
          unit,
        }),
        isPlateau: false,
        reason: 'Hold current load and add 1 rep toward the top of your target rep range.',
      };
    }
  }

  // Case 3: Consolidate current load (e.g. sets dipped below minReps or all hit max at RIR 0–1)
  const holdKg = isBodyweight && lastWeightUnits === 0 ? null : lastWeightKg;
  return {
    status: 'hold',
    targetKg: holdKg,
    targetReps: Math.max(minReps, Math.min(maxReps, lastReps)),
    targetRir,
    deltaLabel: 'Hold',
    summaryText: formatPrescriptionSummary({
      status: 'hold',
      targetKg: holdKg,
      targetReps: Math.max(minReps, Math.min(maxReps, lastReps)),
      targetRir,
      isBodyweight,
      deltaLabel: 'Hold',
      isPlateau: false,
      unit,
    }),
    isPlateau: false,
    reason: 'Consolidate current load until all working sets hit the target rep range cleanly.',
  };
}

/**
 * Computes best recorded/estimated rep-max highlights (`1RM, 3RM, 5RM, 8RM, 10RM`)
 * across completed working sets (warm-ups strictly excluded).
 */
export function computeExerciseRepMaxTable(
  workouts: readonly WorkoutRecord[],
  exerciseIdOrName: string,
  customExercises: readonly ExerciseDefinition[] = []
): RepMaxHighlights {
  const history = getExerciseHistorySeries(workouts, exerciseIdOrName, customExercises);

  let rm1Kg: number | null = null;
  let rm3Kg: number | null = null;
  let rm5Kg: number | null = null;
  let rm8Kg: number | null = null;
  let rm10Kg: number | null = null;

  for (const point of history) {
    for (const s of point.sets) {
      if (!isWorkingSet(s)) continue;
      const w = s.weightKg ?? 0;
      const r = s.reps ?? 0;
      if (w <= 0 || r <= 0) continue;

      const e1rm = computeE1RM(w, r);
      if (e1rm !== null && (rm1Kg === null || e1rm > rm1Kg)) {
        rm1Kg = e1rm;
      }
      if (r >= 3 && (rm3Kg === null || w > rm3Kg)) rm3Kg = w;
      if (r >= 5 && (rm5Kg === null || w > rm5Kg)) rm5Kg = w;
      if (r >= 8 && (rm8Kg === null || w > rm8Kg)) rm8Kg = w;
      if (r >= 10 && (rm10Kg === null || w > rm10Kg)) rm10Kg = w;
    }
  }

  return { rm1Kg, rm3Kg, rm5Kg, rm8Kg, rm10Kg };
}

/**
 * Returns the most recent N completed sessions for an exercise, newest first,
 * ready for the in-workout Quick Lift History Peek sheet.
 */
export function getRecentLiftHistory(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly exerciseIdOrName: string;
  readonly limit?: number;
  readonly isBodyweight?: boolean;
  readonly unit?: WeightUnit;
  readonly customExercises?: readonly ExerciseDefinition[];
}): RecentLiftSession[] {
  const {
    workouts,
    exerciseIdOrName,
    limit = 4,
    isBodyweight = false,
    unit = 'kg',
    customExercises = [],
  } = params;

  const series = getExerciseHistorySeries(workouts, exerciseIdOrName, customExercises);
  const recent = series.slice(-Math.max(1, limit)).reverse();

  return recent.map((point) => ({
    workoutId: point.workoutId,
    dateKey: point.dateKey,
    workoutName: point.workoutName,
    topSetSummary: formatSetSummary(
      { weightKg: point.topWeightKg > 0 ? point.topWeightKg : null, reps: point.topReps },
      isBodyweight,
      unit
    ),
    bestE1rmKg: point.bestE1rmKg,
    workingSetsCount: point.workingSetsCount,
    totalVolumeKg: point.volumeKg,
    sets: point.sets,
  }));
}
