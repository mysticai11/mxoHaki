/**
 * HAKIV2 Pure Strength Insights Engine — 100% Pure TypeScript
 *
 * Fixes Phase 0 Defects:
 * - Reads `activeProgram?.targets` via `getActiveProgramTargets` (never `muscleTargets`).
 * - Strictly strength-only (zero nutrition, calories, or gamification copy).
 */

import { computePeriodAnalytics, computeWeeklySplitStreak, getExerciseHistorySeries } from '../analytics';
import { CANONICAL_MUSCLE_ORDER } from '../exercises/catalog';
import { getActiveProgramTargets, getProgramTrainingDaysCount } from '../program';
import type {
  CanonicalMuscleId,
  ExerciseDefinition,
  MuscleTargetMap,
  SplitSchedule,
  TrainingProgram,
  WorkoutRecord,
} from '../types';

export interface MuscleBalanceRow {
  readonly muscleId: CanonicalMuscleId;
  readonly completedSets: number;
  readonly targetSets: number;
  readonly status: 'on_target' | 'under' | 'over' | 'unscheduled';
}

export interface PlateauNotice {
  readonly exerciseId: string;
  readonly exerciseName: string;
  readonly stalledSessions: number;
  readonly bestE1rmKg: number;
}

export interface TrainingInsightsSummary {
  readonly weeklyStreak: ReturnType<typeof computeWeeklySplitStreak>;
  readonly muscleBalance: readonly MuscleBalanceRow[];
  readonly plateaus: readonly PlateauNotice[];
}

export function summarizeWeeklyMuscleBalance(
  workouts: readonly WorkoutRecord[],
  anchorDateKey: string,
  program: TrainingProgram | null,
  fallbackTargets: MuscleTargetMap = {},
  customExercises: readonly ExerciseDefinition[] = []
): MuscleBalanceRow[] {
  const analytics7d = computePeriodAnalytics(workouts, 7, anchorDateKey, customExercises);
  const targets = getActiveProgramTargets(program, fallbackTargets, customExercises);

  return CANONICAL_MUSCLE_ORDER.map((muscleId) => {
    const completedSets = analytics7d.muscleSets[muscleId] ?? 0;
    const targetSets = targets[muscleId] ?? 0;
    let status: MuscleBalanceRow['status'] = 'on_target';
    if (targetSets === 0) {
      status = completedSets > 0 ? 'on_target' : 'unscheduled';
    } else if (completedSets < targetSets) {
      status = 'under';
    } else if (completedSets > Math.ceil(targetSets * 1.35)) {
      status = 'over';
    }
    return {
      muscleId,
      completedSets,
      targetSets,
      status,
    };
  });
}

export function detectThreeSessionPlateaus(
  workouts: readonly WorkoutRecord[],
  customExercises: readonly ExerciseDefinition[] = []
): PlateauNotice[] {
  const exerciseIds = new Map<string, string>();
  for (const w of workouts) {
    for (const ex of w.exercises) {
      if (!exerciseIds.has(ex.exerciseId)) {
        exerciseIds.set(ex.exerciseId, ex.name);
      }
    }
  }

  const plateaus: PlateauNotice[] = [];
  for (const [exerciseId, exerciseName] of exerciseIds.entries()) {
    const series = getExerciseHistorySeries(workouts, exerciseId, customExercises).filter(
      (p) => p.bestE1rmKg !== null
    );
    if (series.length < 3) continue;
    const recent3 = series.slice(-3);
    const first = recent3[0]!.bestE1rmKg!;
    const second = recent3[1]!.bestE1rmKg!;
    const third = recent3[2]!.bestE1rmKg!;
    if (second <= first && third <= first) {
      plateaus.push({
        exerciseId,
        exerciseName,
        stalledSessions: 3,
        bestE1rmKg: first,
      });
    }
  }

  return plateaus;
}

export function buildTrainingInsights(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly anchorDateKey: string;
  readonly activeProgram: TrainingProgram | null;
  readonly split?: SplitSchedule | null;
  readonly fallbackTargets?: MuscleTargetMap;
  readonly customExercises?: readonly ExerciseDefinition[];
}): TrainingInsightsSummary {
  const targetDaysPerWeek = getProgramTrainingDaysCount(params.activeProgram, params.split ?? null);
  return {
    weeklyStreak: computeWeeklySplitStreak(params.workouts, targetDaysPerWeek, params.anchorDateKey),
    muscleBalance: summarizeWeeklyMuscleBalance(
      params.workouts,
      params.anchorDateKey,
      params.activeProgram,
      params.fallbackTargets ?? {},
      params.customExercises ?? []
    ),
    plateaus: detectThreeSessionPlateaus(params.workouts, params.customExercises ?? []),
  };
}
