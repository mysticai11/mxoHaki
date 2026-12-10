import {
  addDaysToDateKey,
  computeBodyWeightProgress,
  computePeriodAnalytics,
  getIsoWeekStartKey,
  getWorkingSetsCount,
  hasCompletedWorkingSets,
  type BodyWeightProgress,
} from '../analytics';
import { CANONICAL_MUSCLE_ORDER, getExerciseById } from '../exercises/catalog';
import {
  computeSystemicFatigueReport,
  computeWeightedWeeklyVolume,
  getSystemicReadiness,
  getWeeklyMuscleTargets,
  type FatigueRegionId,
  type RecoveryStatus,
  type RegionRecoveryState,
  type SystemicFatigueReport,
  type SystemicReadinessStatus,
  type VolumeLandmarkPreset,
  type VolumeLandmarkStatus,
} from '../fatigue';
import { formatTonnage, parseDateKeyParts } from '../formatters';
import { getActiveProgramTargets, getScheduledProgramDay } from '../program';
import type {
  ActiveSession,
  CanonicalMuscleId,
  ProgramDay,
  UserProfile,
  WeightUnit,
} from '../types';
import { buildConsistencyGridModel, type ConsistencyGridModel } from './consistency';

export interface TodayCadenceSlot {
  readonly dateKey: string;
  readonly letter: string;
  readonly isToday: boolean;
  readonly isCompleted: boolean;
  readonly isActive: boolean;
  readonly workingSets: number;
}

export interface TodayMuscleTile {
  readonly muscle: CanonicalMuscleId;
  readonly completed: number;
  readonly target: number;
  readonly landmarkStatus: VolumeLandmarkStatus;
}

export interface TodayReadinessChip {
  readonly muscle: CanonicalMuscleId;
  readonly freshnessPct: number;
  readonly status: RecoveryStatus;
}

export interface TodayActiveSessionProgress {
  readonly completed: number;
  readonly total: number;
  readonly pct: number;
  readonly preview: string;
}

export interface TodayDashboardModel {
  readonly cadenceDays: readonly TodayCadenceSlot[];
  readonly sevenDayTonnage: ReturnType<typeof formatTonnage>;
  readonly tonnageDelta: {
    readonly label: string;
    readonly isPositive: boolean;
  };
  readonly muscleTiles: readonly TodayMuscleTile[];
  readonly readinessChips: readonly TodayReadinessChip[];
  readonly fatigueReport: SystemicFatigueReport;
  readonly recoveryMap: Readonly<Record<FatigueRegionId, RegionRecoveryState>>;
  readonly hasConfiguredTargets: boolean;
  readonly nextDay: ProgramDay | null;
  readonly weightProgress: BodyWeightProgress;
  readonly weeklySessionCount: number;
  readonly weeklySessionTarget: number;
  readonly streakWeeks: number;
  readonly consistency: ConsistencyGridModel;
  readonly readinessPct: number;
  readonly readinessStatus: SystemicReadinessStatus;
  readonly programWeek: number;
  readonly activeSessionProgress: TodayActiveSessionProgress | null;
  readonly heroLiftPreviewNames: readonly string[];
  readonly heroLiftOverflow: number;
}

const CADENCE_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;
const MS_PER_DAY = 86_400_000;

function formatPercentDeltaLabel(
  currentKg: number,
  priorKg: number
): {
  readonly label: string;
  readonly isPositive: boolean;
} {
  if (!Number.isFinite(priorKg) || priorKg <= 0) {
    return {
      label: currentKg > 0 ? 'Baseline week' : 'No sets logged yet',
      isPositive: false,
    };
  }
  const rawPct = ((currentKg - priorKg) / priorKg) * 100;
  if (!Number.isFinite(rawPct)) {
    return { label: 'Baseline week', isPositive: false };
  }
  const rounded = Math.round(Math.abs(rawPct) * 10) / 10;
  const sign = rawPct >= 0 ? '+' : '−';
  return {
    label: `${sign}${rounded}% vs prev wk`,
    isPositive: rawPct > 0,
  };
}

function formatLiftPreview(names: readonly string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} · ${names[1]}`;
  return `${names[0]} · ${names[1]} · +${names.length - 2} more`;
}

export function computeProgramWeekNumber(
  startDateKey: string | null | undefined,
  todayKey: string
): number {
  if (!startDateKey) return 1;
  const start = parseDateKeyParts(startDateKey);
  const today = parseDateKeyParts(todayKey);
  if (!start || !today) return 1;
  const startUtc = Date.UTC(start.year, start.month - 1, start.day, 12, 0, 0);
  const todayUtc = Date.UTC(today.year, today.month - 1, today.day, 12, 0, 0);
  const diffDays = Math.floor((todayUtc - startUtc) / MS_PER_DAY);
  return Math.max(1, Math.floor(diffDays / 7) + 1);
}

/**
 * Pure dashboard telemetry selector for the home / today surface (`B1`–`B5` compliant).
 */
export function selectTodayDashboardModel(params: {
  readonly profile: UserProfile;
  readonly activeSession: ActiveSession | null;
  readonly todayKey: string;
  readonly nowMs: number;
  readonly unit: WeightUnit;
  readonly volumeLandmarkPreset: VolumeLandmarkPreset;
  readonly availablePlatesKg: readonly number[];
}): TodayDashboardModel {
  const {
    profile,
    activeSession,
    todayKey,
    nowMs,
    unit,
    volumeLandmarkPreset,
    availablePlatesKg,
  } = params;

  const workouts = profile.workouts;
  const activeProgram = profile.program ?? null;

  const completedDateKeys = new Set(
    workouts.filter(hasCompletedWorkingSets).map((w) => w.dateKey)
  );
  const workoutCountByDate = new Map<string, number>();
  const setsByDate = new Map<string, number>();

  for (const workout of workouts) {
    if (!hasCompletedWorkingSets(workout)) continue;
    workoutCountByDate.set(
      workout.dateKey,
      (workoutCountByDate.get(workout.dateKey) ?? 0) + 1
    );
    setsByDate.set(
      workout.dateKey,
      (setsByDate.get(workout.dateKey) ?? 0) + getWorkingSetsCount(workout)
    );
  }

  if (activeSession) {
    let activeCompletedSets = 0;
    for (const ex of activeSession.exercises) {
      for (const s of ex.sets) {
        if (s.isCompleted && s.setType !== 'warmup') activeCompletedSets += 1;
      }
    }
    if (activeCompletedSets > 0) {
      setsByDate.set(
        activeSession.dateKey,
        (setsByDate.get(activeSession.dateKey) ?? 0) + activeCompletedSets
      );
    }
  }

  const weekStartKey = getIsoWeekStartKey(todayKey);
  const weeklySessionCount = Array.from({ length: 7 }, (_, index) =>
    addDaysToDateKey(weekStartKey, index)
  ).reduce((sum, dateKey) => sum + (workoutCountByDate.get(dateKey) ?? 0), 0);

  const weeklySessionTarget = Math.max(1, activeProgram?.days.length ?? 3);

  const consistency = buildConsistencyGridModel({
    workouts,
    todayKey,
    installedOrCreatedAt: profile.createdAt,
  });

  let streakWeeks = 0;
  const streakWeekOffset = weeklySessionCount >= weeklySessionTarget ? 0 : 1;
  for (let weekOffset = streakWeekOffset; weekOffset < 52; weekOffset += 1) {
    const start = addDaysToDateKey(weekStartKey, -weekOffset * 7);
    const count = Array.from({ length: 7 }, (_, index) =>
      addDaysToDateKey(start, index)
    ).reduce((sum, dateKey) => sum + (workoutCountByDate.get(dateKey) ?? 0), 0);
    if (count < weeklySessionTarget) break;
    streakWeeks += 1;
  }

  const cadenceDays: TodayCadenceSlot[] = CADENCE_LETTERS.map((letter, idx) => {
    const dateKey = addDaysToDateKey(weekStartKey, idx);
    const isToday = dateKey === todayKey;
    const isCompleted = completedDateKeys.has(dateKey);
    const isActive = Boolean(activeSession && activeSession.dateKey === dateKey);
    const workingSets = setsByDate.get(dateKey) ?? 0;
    return { dateKey, letter, isToday, isCompleted, isActive, workingSets };
  });

  const period7d = computePeriodAnalytics(workouts, 7, todayKey, profile.customExercises);
  const priorAnchorKey = addDaysToDateKey(todayKey, -7);
  const prior7d = computePeriodAnalytics(workouts, 7, priorAnchorKey, profile.customExercises);
  const tonnageDelta = formatPercentDeltaLabel(period7d.volumeKg, prior7d.volumeKg);

  const weeklyLandmarks = computeWeightedWeeklyVolume({
    workouts,
    anchorDateKey: todayKey,
    preset: volumeLandmarkPreset,
    customExercises: profile.customExercises,
  });

  const systemicReadiness = getSystemicReadiness(
    workouts,
    nowMs,
    volumeLandmarkPreset,
    profile.customExercises
  );
  const recoveryMap = systemicReadiness.recoveryMap;
  const fatigueReport = computeSystemicFatigueReport({
    workouts,
    nowMs,
    preset: volumeLandmarkPreset,
    customExercises: profile.customExercises,
    anchorDateKey: todayKey,
    availablePlatesKg,
    unit,
  });

  const freshnessByMuscle = new Map<
    CanonicalMuscleId,
    { freshnessPct: number; status: RecoveryStatus }
  >();
  for (const regionState of Object.values(recoveryMap)) {
    const prev = freshnessByMuscle.get(regionState.canonicalMuscle);
    if (!prev || regionState.freshnessPct < prev.freshnessPct) {
      freshnessByMuscle.set(regionState.canonicalMuscle, {
        freshnessPct: regionState.freshnessPct,
        status: regionState.status,
      });
    }
  }
  const readinessChips: TodayReadinessChip[] = CANONICAL_MUSCLE_ORDER.map((muscle) => {
    const rec = freshnessByMuscle.get(muscle) ?? { freshnessPct: 100, status: 'fresh' as const };
    return { muscle, freshnessPct: rec.freshnessPct, status: rec.status };
  }).sort((a, b) => a.freshnessPct - b.freshnessPct);

  const configuredTargets = getActiveProgramTargets(
    activeProgram,
    profile.muscleTargets,
    profile.customExercises
  );
  const weeklyTargets = getWeeklyMuscleTargets(configuredTargets, volumeLandmarkPreset);
  const configuredKeys = (Object.keys(configuredTargets) as CanonicalMuscleId[]).filter(
    (m) => (configuredTargets[m] ?? 0) > 0
  );
  const hasConfiguredTargets = configuredKeys.length > 0;

  let muscleTiles: TodayMuscleTile[];
  if (hasConfiguredTargets) {
    muscleTiles = configuredKeys
      .map((muscle) => ({
        muscle,
        completed: period7d.muscleSets[muscle] ?? 0,
        target: weeklyTargets[muscle],
        landmarkStatus: weeklyLandmarks[muscle].status,
      }))
      .sort((a, b) => {
        if ((b.completed > 0 ? 1 : 0) !== (a.completed > 0 ? 1 : 0)) {
          return (b.completed > 0 ? 1 : 0) - (a.completed > 0 ? 1 : 0);
        }
        if (b.completed !== a.completed) return b.completed - a.completed;
        return b.target - a.target;
      })
      .slice(0, 4);
  } else {
    const defaultOrder: readonly CanonicalMuscleId[] = ['chest', 'back', 'quads', 'shoulders'];
    const activeMuscles = (Object.keys(period7d.muscleSets) as CanonicalMuscleId[])
      .filter((m) => (period7d.muscleSets[m] ?? 0) > 0)
      .sort((a, b) => (period7d.muscleSets[b] ?? 0) - (period7d.muscleSets[a] ?? 0));

    const chosen: CanonicalMuscleId[] = [...activeMuscles];
    for (const fallback of defaultOrder) {
      if (chosen.length >= 4) break;
      if (!chosen.includes(fallback)) chosen.push(fallback);
    }
    muscleTiles = chosen.slice(0, 4).map((muscle) => ({
      muscle,
      completed: period7d.muscleSets[muscle] ?? 0,
      target: weeklyTargets[muscle],
      landmarkStatus: weeklyLandmarks[muscle].status,
    }));
  }

  const nextDay: ProgramDay | null =
    getScheduledProgramDay(activeProgram, todayKey) ??
    activeProgram?.days[0] ??
    null;

  const weightProgress = computeBodyWeightProgress(profile.weights, profile.weightGoal ?? null);
  const programWeek = computeProgramWeekNumber(activeProgram?.block.startDate, todayKey);

  let activeSessionProgress: TodayActiveSessionProgress | null = null;
  if (activeSession) {
    let completed = 0;
    let total = 0;
    for (const ex of activeSession.exercises) {
      for (const s of ex.sets) {
        if (s.setType === 'warmup') continue;
        total += 1;
        if (s.isCompleted) completed += 1;
      }
    }
    const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
    activeSessionProgress = {
      completed,
      total,
      pct,
      preview: formatLiftPreview(activeSession.exercises.map((e) => e.name)),
    };
  }

  const previewNames = activeSession
    ? activeSession.exercises.map((e) => e.name)
    : (nextDay?.lifts ?? []).map(
        (l) => getExerciseById(l.exerciseId, profile.customExercises)?.name ?? l.exerciseId
      );
  const heroLiftPreviewNames = previewNames.slice(0, 2);
  const heroLiftOverflow = Math.max(0, previewNames.length - heroLiftPreviewNames.length);

  return {
    cadenceDays,
    sevenDayTonnage: formatTonnage(period7d.volumeKg, unit),
    tonnageDelta,
    muscleTiles,
    readinessChips,
    fatigueReport,
    recoveryMap,
    hasConfiguredTargets,
    nextDay,
    weightProgress,
    weeklySessionCount,
    weeklySessionTarget,
    streakWeeks,
    consistency,
    readinessPct: systemicReadiness.percentage,
    readinessStatus: systemicReadiness.status,
    programWeek,
    activeSessionProgress,
    heroLiftPreviewNames,
    heroLiftOverflow,
  };
}
