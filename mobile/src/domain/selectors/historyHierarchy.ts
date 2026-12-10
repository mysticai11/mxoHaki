/**
 * HAKI 4-Tier History Hierarchy & Stats Overview Selectors
 * 100% Pure TypeScript — zero DOM/browser imports (React Native portable).
 *
 * Implements:
 * - Daily -> Weekly (ISO Mon-Sun) -> Monthly (Calendar) -> 3 Months (Calendar Quarter)
 * - Safe period-over-period delta math (previous === 0 => null -> "First period", never NaN/Infinity)
 * - Zero-data-loss full exercise row builder for share posters
 */

import {
  addDaysToDateKey,
  computePeriodAnalytics,
  computeWorkoutVolumeKg,
  getIsoWeekStartKey,
  getWorkingSetsCount,
  hasCompletedWorkingSets,
  isWorkingSet,
  rankWorkoutMuscles,
} from '../analytics';
import { CANONICAL_MUSCLE_ORDER, getExerciseById } from '../exercises/catalog';
import {
  formatDateShort,
  formatDuration,
  formatLoadNumber,
  formatMonthYear,
  formatMuscleLabel,
  formatSetSummary,
  formatTonnage,
} from '../formatters';
import type {
  CanonicalMuscleId,
  ExerciseDefinition,
  MuscleTargetMap,
  WeightUnit,
  WorkoutExercise,
  WorkoutRecord,
} from '../types';

export type HistoryPeriodTier = 'day' | 'week' | 'month' | 'quarter';
export type StatsRangeKey = '7d' | '30d' | '90d' | 'all';

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export interface SafeDeltaMetric {
  readonly pct: number | null;
  readonly label: string;
  readonly direction: 'up' | 'down' | 'flat' | 'baseline';
}

/**
 * Guardrail #7: Guard all period-over-period deltas against divide-by-zero.
 * When previous === 0, never emit NaN% or Infinity% — return "First period".
 */
export function computeSafeDelta(current: number, previous: number): SafeDeltaMetric {
  if (!Number.isFinite(previous) || previous <= 0) {
    return {
      pct: null,
      label: 'First period',
      direction: 'baseline',
    };
  }
  const raw = ((current - previous) / previous) * 100;
  if (!Number.isFinite(raw)) {
    return { pct: null, label: 'First period', direction: 'baseline' };
  }
  const rounded = Math.round(raw);
  if (rounded === 0) {
    return { pct: 0, label: '0% vs prev', direction: 'flat' };
  }
  return {
    pct: rounded,
    label: `${rounded > 0 ? '+' : ''}${rounded}% vs prev`,
    direction: rounded > 0 ? 'up' : 'down',
  };
}

export interface PeriodMuscleShare {
  readonly id: CanonicalMuscleId;
  readonly label: string;
  readonly sets: number;
  readonly pct: number;
}

export interface PeriodTopLift {
  readonly name: string;
  readonly bestWeightKg: number | null;
  readonly bestReps: number;
  readonly sessionsCount: number;
  readonly bodyweight: boolean;
}

export interface WeeklyDayCell {
  readonly dateKey: string;
  readonly weekday: string;
  readonly sets: number;
  readonly volumeKg: number;
  readonly ratio: number;
  readonly isActive: boolean;
}

export interface WeeklyHistoryBlock {
  readonly id: string;
  readonly weekStartKey: string;
  readonly weekEndKey: string;
  readonly rangeLabel: string;
  readonly sessions: readonly WorkoutRecord[];
  readonly sessionCount: number;
  readonly activeDays: number;
  readonly totalSets: number;
  readonly totalVolumeKg: number;
  readonly totalDurationMinutes: number;
  readonly totalPRs: number;
  readonly dayCells: readonly WeeklyDayCell[];
  readonly topMuscles: readonly PeriodMuscleShare[];
  readonly topLifts: readonly PeriodTopLift[];
  readonly delta: SafeDeltaMetric;
}

export interface MonthlyHistoryBlock {
  readonly id: string;
  readonly monthPrefix: string; // YYYY-MM
  readonly monthLabel: string;
  readonly daysInMonth: number;
  readonly sessions: readonly WorkoutRecord[];
  readonly sessionCount: number;
  readonly activeDays: number;
  readonly avgSessionsPerWeek: number;
  readonly totalSets: number;
  readonly totalVolumeKg: number;
  readonly totalDurationMinutes: number;
  readonly totalPRs: number;
  readonly weeklyBreakdown: readonly {
    readonly weekLabel: string;
    readonly sets: number;
    readonly volumeKg: number;
    readonly sessions: number;
    readonly ratio: number;
  }[];
  readonly topMuscles: readonly PeriodMuscleShare[];
  readonly topLifts: readonly PeriodTopLift[];
  readonly delta: SafeDeltaMetric;
}

export interface QuarterMonthSlice {
  readonly monthPrefix: string;
  readonly shortMonth: string;
  readonly sessions: number;
  readonly sets: number;
  readonly volumeKg: number;
  readonly ratio: number;
}

export interface QuarterHistoryBlock {
  readonly id: string; // e.g. 2026-Q2
  readonly year: number;
  readonly quarterIndex: 1 | 2 | 3 | 4;
  readonly title: string; // e.g. "Q2 2026"
  readonly rangeLabel: string; // e.g. "Apr – Jun 2026"
  readonly sessions: readonly WorkoutRecord[];
  readonly sessionCount: number;
  readonly activeDays: number;
  readonly totalSets: number;
  readonly totalVolumeKg: number;
  readonly totalDurationMinutes: number;
  readonly totalPRs: number;
  readonly monthSlices: readonly QuarterMonthSlice[];
  readonly topMuscles: readonly PeriodMuscleShare[];
  readonly topLifts: readonly PeriodTopLift[];
  readonly delta: SafeDeltaMetric;
}

export interface ZeroLossPosterExerciseRow {
  readonly id: string;
  readonly name: string;
  readonly workingSetsCount: number;
  readonly topSetLabel: string;
  readonly setsRepsSummary: string;
  readonly hasPR: boolean;
}

const CANONICAL_MUSCLE_RANK_LOCAL: Readonly<Record<CanonicalMuscleId, number>> =
  CANONICAL_MUSCLE_ORDER.reduce((acc, m, idx) => {
    acc[m] = idx;
    return acc;
  }, {} as Record<CanonicalMuscleId, number>);

function compareIsoDesc(a: string, b: string): number {
  return a > b ? -1 : a < b ? 1 : 0;
}

interface PrecomputedExerciseSummary {
  readonly muscle: CanonicalMuscleId | 'other';
  readonly liftKey: string;
  readonly name: string;
  readonly bodyweight: boolean;
  readonly workingSets: number;
  readonly tonnageKg: number;
  readonly bestWeightKg: number | null;
  readonly bestReps: number;
}

interface PeriodWorkoutMetrics {
  readonly workout: WorkoutRecord;
  readonly workingSets: number;
  readonly volumeKg: number;
  readonly prCount: number;
  readonly durationMinutes: number;
  readonly exercises: readonly PrecomputedExerciseSummary[];
}

const DEFAULT_WORKOUT_METRICS_CACHE = new WeakMap<WorkoutRecord, PeriodWorkoutMetrics | null>();

function countPRs(sessions: readonly WorkoutRecord[]): number {
  let count = 0;
  for (let i = 0; i < sessions.length; i++) {
    const exs = sessions[i]!.exercises;
    for (let j = 0; j < exs.length; j++) {
      const sets = exs[j]!.sets;
      for (let k = 0; k < sets.length; k++) {
        const s = sets[k]!;
        if (isWorkingSet(s) && s.isPR) count += 1;
      }
    }
  }
  return count;
}

function computeSingleWorkoutMetrics(
  w: WorkoutRecord,
  customExercises: readonly ExerciseDefinition[]
): PeriodWorkoutMetrics | null {
  const useCache = customExercises.length === 0;
  if (useCache) {
    const cached = DEFAULT_WORKOUT_METRICS_CACHE.get(w);
    if (cached !== undefined) return cached;
  }

  let workingSets = 0;
  let volumeKg = 0;
  let prCount = 0;
  const exercises: PrecomputedExerciseSummary[] = [];

  for (let i = 0; i < w.exercises.length; i++) {
    const ex = w.exercises[i]!;
    const sets = ex.sets;
    let exWorkingSets = 0;
    let exTonnage = 0;
    let exBestWeightKg: number | null = null;
    let exBestReps = 0;

    for (let j = 0; j < sets.length; j++) {
      const s = sets[j]!;
      if (!isWorkingSet(s)) continue;
      exWorkingSets += 1;
      if (s.isPR) prCount += 1;
      const wKg = s.weightKg ?? 0;
      if (wKg > 0 && s.reps > 0) exTonnage += wKg * s.reps;
      const curBest = exBestWeightKg ?? 0;
      if (
        exBestWeightKg === null ||
        wKg > curBest ||
        (wKg === curBest && s.reps > exBestReps)
      ) {
        exBestWeightKg = s.weightKg;
        exBestReps = s.reps;
      }
    }

    if (exWorkingSets === 0) continue;

    workingSets += exWorkingSets;
    volumeKg += exTonnage;

    const muscle =
      ex.primaryMuscle ??
      getExerciseById(ex.exerciseId || ex.name, customExercises)?.primaryMuscle ??
      'other';

    exercises.push({
      muscle,
      liftKey: ex.name.trim().toLowerCase(),
      name: ex.name,
      bodyweight: Boolean(ex.bodyweight),
      workingSets: exWorkingSets,
      tonnageKg: exTonnage,
      bestWeightKg: exBestWeightKg,
      bestReps: exBestReps,
    });
  }

  const result: PeriodWorkoutMetrics | null =
    workingSets === 0
      ? null
      : {
          workout: w,
          workingSets,
          volumeKg,
          prCount,
          durationMinutes: Math.max(0, Number(w.durationMinutes) || 0),
          exercises,
        };

  if (useCache) {
    DEFAULT_WORKOUT_METRICS_CACHE.set(w, result);
  }
  return result;
}

function summarizePeriodDetails(
  items: readonly PeriodWorkoutMetrics[],
  muscleLimit = 5,
  liftLimit = 6
): { topMuscles: PeriodMuscleShare[]; topLifts: PeriodTopLift[] } {
  const muscleMap = new Map<CanonicalMuscleId, { workingSets: number; tonnageKg: number }>();
  const liftMap = new Map<
    string,
    {
      name: string;
      bestWeightKg: number | null;
      bestReps: number;
      sessionsCount: number;
      lastWorkoutId: string;
      bodyweight: boolean;
    }
  >();

  let totalMuscleSets = 0;

  for (let wIdx = 0; wIdx < items.length; wIdx++) {
    const item = items[wIdx]!;
    const workoutId = item.workout.id;
    const exercises = item.exercises;
    for (let eIdx = 0; eIdx < exercises.length; eIdx++) {
      const ex = exercises[eIdx]!;

      if (ex.muscle !== 'other') {
        totalMuscleSets += ex.workingSets;
        const prevM = muscleMap.get(ex.muscle);
        if (prevM) {
          prevM.workingSets += ex.workingSets;
          prevM.tonnageKg += ex.tonnageKg;
        } else {
          muscleMap.set(ex.muscle, { workingSets: ex.workingSets, tonnageKg: ex.tonnageKg });
        }
      }

      const curL = liftMap.get(ex.liftKey);
      if (!curL) {
        liftMap.set(ex.liftKey, {
          name: ex.name,
          bestWeightKg: ex.bestWeightKg,
          bestReps: ex.bestReps,
          sessionsCount: 1,
          lastWorkoutId: workoutId,
          bodyweight: ex.bodyweight,
        });
      } else {
        if (curL.lastWorkoutId !== workoutId) {
          curL.sessionsCount += 1;
          curL.lastWorkoutId = workoutId;
        }
        const bestKg = curL.bestWeightKg ?? 0;
        const nextKg = ex.bestWeightKg ?? 0;
        if (
          curL.bestWeightKg === null ||
          nextKg > bestKg ||
          (nextKg === bestKg && ex.bestReps > curL.bestReps)
        ) {
          curL.bestWeightKg = ex.bestWeightKg;
          curL.bestReps = ex.bestReps;
        }
      }
    }
  }

  const topMuscles: PeriodMuscleShare[] =
    totalMuscleSets <= 0
      ? []
      : Array.from(muscleMap.entries())
          .sort(
            (a, b) =>
              b[1].workingSets - a[1].workingSets ||
              b[1].tonnageKg - a[1].tonnageKg ||
              CANONICAL_MUSCLE_RANK_LOCAL[a[0]] - CANONICAL_MUSCLE_RANK_LOCAL[b[0]]
          )
          .slice(0, muscleLimit)
          .map(([id, st]) => ({
            id,
            label: formatMuscleLabel(id),
            sets: Math.round(st.workingSets * 10) / 10,
            pct: Math.round((st.workingSets / totalMuscleSets) * 100),
          }));

  const topLifts: PeriodTopLift[] = Array.from(liftMap.values())
    .sort((a, b) => {
      if (b.sessionsCount !== a.sessionsCount) return b.sessionsCount - a.sessionsCount;
      return (b.bestWeightKg ?? 0) - (a.bestWeightKg ?? 0);
    })
    .slice(0, liftLimit)
    .map((item) => ({
      name: item.name,
      bestWeightKg: item.bestWeightKg,
      bestReps: item.bestReps,
      sessionsCount: item.sessionsCount,
      bodyweight: item.bodyweight,
    }));

  return { topMuscles, topLifts };
}

function getDaysInCalendarMonth(monthPrefix: string): number {
  const year = Number(monthPrefix.slice(0, 4)) || 2026;
  const month = Number(monthPrefix.slice(5, 7)) || 1;
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function formatIsoUtc(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + 1;
  const d = dt.getUTCDate();
  return `${y}-${m < 10 ? '0' : ''}${m}-${d < 10 ? '0' : ''}${d}`;
}

function fastIsoWeekStartKey(dk: string): string {
  if (dk.length < 10 || dk.charCodeAt(4) !== 45 || dk.charCodeAt(7) !== 45) {
    return getIsoWeekStartKey(dk);
  }
  const y = (dk.charCodeAt(0) - 48) * 1000 + (dk.charCodeAt(1) - 48) * 100 + (dk.charCodeAt(2) - 48) * 10 + (dk.charCodeAt(3) - 48);
  const m = (dk.charCodeAt(5) - 48) * 10 + (dk.charCodeAt(6) - 48);
  const d = (dk.charCodeAt(8) - 48) * 10 + (dk.charCodeAt(9) - 48);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dow = dt.getUTCDay();
  const offset = dow === 0 ? -6 : 1 - dow;
  if (offset !== 0) dt.setUTCDate(dt.getUTCDate() + offset);
  return formatIsoUtc(dt);
}

/**
 * Tier 2: ISO Mon-Sun Weekly Blocks (sorted newest week first).
 */
export function selectWeeklyHistoryBlocks(
  workouts: readonly WorkoutRecord[],
  customExercises: readonly ExerciseDefinition[] = []
): WeeklyHistoryBlock[] {
  if (workouts.length === 0) return [];

  const weekKeyCache = new Map<string, string>();
  const groups = new Map<string, { items: PeriodWorkoutMetrics[]; totalVolumeKg: number }>();

  for (let i = 0; i < workouts.length; i++) {
    const m = computeSingleWorkoutMetrics(workouts[i]!, customExercises);
    if (!m) continue;
    const dk = m.workout.dateKey;
    let startKey = weekKeyCache.get(dk);
    if (!startKey) {
      startKey = fastIsoWeekStartKey(dk);
      weekKeyCache.set(dk, startKey);
    }
    const g = groups.get(startKey);
    if (g) {
      g.items.push(m);
      g.totalVolumeKg += m.volumeKg;
    } else {
      groups.set(startKey, { items: [m], totalVolumeKg: m.volumeKg });
    }
  }

  if (groups.size === 0) return [];

  const sortedKeysDesc = Array.from(groups.keys()).sort(compareIsoDesc);

  return sortedKeysDesc.map((weekStartKey) => {
    const g = groups.get(weekStartKey)!;
    const items = g.items.slice().sort((a, b) => compareIsoDesc(a.workout.dateKey, b.workout.dateKey));
    const sessions = items.map((x) => x.workout);

    const wy = Number(weekStartKey.slice(0, 4)) || 2026;
    const wm = Number(weekStartKey.slice(5, 7)) || 1;
    const wd = Number(weekStartKey.slice(8, 10)) || 1;
    const baseMs = Date.UTC(wy, wm - 1, wd, 12, 0, 0);
    const prevWeekKey = formatIsoUtc(new Date(baseMs - 7 * 86_400_000));
    const prevVol = groups.get(prevWeekKey)?.totalVolumeKg ?? 0;

    const dayTotals = new Map<string, { sets: number; volumeKg: number }>();
    let totalSets = 0;
    let totalVolumeKg = 0;
    let totalDurationMinutes = 0;
    let totalPRs = 0;

    for (let i = 0; i < items.length; i++) {
      const m = items[i]!;
      totalSets += m.workingSets;
      totalVolumeKg += m.volumeKg;
      totalDurationMinutes += m.durationMinutes;
      totalPRs += m.prCount;
      const prev = dayTotals.get(m.workout.dateKey);
      if (prev) {
        prev.sets += m.workingSets;
        prev.volumeKg += m.volumeKg;
      } else {
        dayTotals.set(m.workout.dateKey, { sets: m.workingSets, volumeKg: m.volumeKg });
      }
    }

    let maxSets = 1;
    for (const d of dayTotals.values()) {
      if (d.sets > maxSets) maxSets = d.sets;
    }

    const dayCells: WeeklyDayCell[] = new Array(7);
    let weekEndKey = weekStartKey;
    const endDt = new Date(baseMs + 6 * 86_400_000);
    for (let i = 0; i < 7; i++) {
      const dateKey =
        i === 0
          ? weekStartKey
          : i === 6
            ? formatIsoUtc(endDt)
            : formatIsoUtc(new Date(baseMs + i * 86_400_000));
      if (i === 6) weekEndKey = dateKey;
      const agg = dayTotals.get(dateKey);
      const sets = agg ? agg.sets : 0;
      const vol = agg ? agg.volumeKg : 0;
      dayCells[i] = {
        dateKey,
        weekday: WEEKDAY_SHORT[i]!,
        sets,
        volumeKg: Math.round(vol),
        ratio: sets > 0 ? Math.max(0.18, sets / maxSets) : 0,
        isActive: sets > 0,
      };
    }

    const { topMuscles, topLifts } = summarizePeriodDetails(items, 5, 6);
    const startLabel = `Mon, ${MONTH_SHORT[wm - 1] ?? ''}\u00A0${wd}`;
    const endLabel = `Sun, ${MONTH_SHORT[endDt.getUTCMonth()] ?? ''}\u00A0${endDt.getUTCDate()}`;

    return {
      id: `week-${weekStartKey}`,
      weekStartKey,
      weekEndKey,
      rangeLabel: `${startLabel} – ${endLabel}`,
      sessions,
      sessionCount: sessions.length,
      activeDays: dayTotals.size,
      totalSets,
      totalVolumeKg: Math.round(totalVolumeKg),
      totalDurationMinutes: Math.round(totalDurationMinutes),
      totalPRs,
      dayCells,
      topMuscles,
      topLifts,
      delta: computeSafeDelta(totalVolumeKg, prevVol),
    };
  });
}

function getPreviousMonthPrefix(monthPrefix: string): string {
  const year = Number(monthPrefix.slice(0, 4)) || 2026;
  const month = Number(monthPrefix.slice(5, 7)) || 1;
  if (month === 1) return `${year - 1}-12`;
  return `${year}-${String(month - 1).padStart(2, '0')}`;
}

/**
 * Tier 3: Calendar Monthly Blocks (sorted newest month first).
 */
export function selectMonthlyHistoryBlocks(
  workouts: readonly WorkoutRecord[],
  customExercises: readonly ExerciseDefinition[] = []
): MonthlyHistoryBlock[] {
  if (workouts.length === 0) return [];

  const groups = new Map<string, { items: PeriodWorkoutMetrics[]; totalVolumeKg: number }>();
  for (let i = 0; i < workouts.length; i++) {
    const m = computeSingleWorkoutMetrics(workouts[i]!, customExercises);
    if (!m) continue;
    const prefix = m.workout.dateKey.slice(0, 7);
    const g = groups.get(prefix);
    if (g) {
      g.items.push(m);
      g.totalVolumeKg += m.volumeKg;
    } else {
      groups.set(prefix, { items: [m], totalVolumeKg: m.volumeKg });
    }
  }

  if (groups.size === 0) return [];

  const sortedPrefixesDesc = Array.from(groups.keys()).sort(compareIsoDesc);

  return sortedPrefixesDesc.map((monthPrefix) => {
    const g = groups.get(monthPrefix)!;
    const items = g.items.slice().sort((a, b) => compareIsoDesc(a.workout.dateKey, b.workout.dateKey));
    const sessions = items.map((x) => x.workout);
    const daysInMonth = getDaysInCalendarMonth(monthPrefix);
    const prevMonthPrefix = getPreviousMonthPrefix(monthPrefix);
    const prevVol = groups.get(prevMonthPrefix)?.totalVolumeKg ?? 0;

    const uniqueDays = new Set<string>();
    let totalSets = 0;
    let totalVolumeKg = 0;
    let totalDurationMinutes = 0;
    let totalPRs = 0;

    const weekBuckets = [
      { weekLabel: 'W1', sets: 0, volumeKg: 0, sessions: 0 },
      { weekLabel: 'W2', sets: 0, volumeKg: 0, sessions: 0 },
      { weekLabel: 'W3', sets: 0, volumeKg: 0, sessions: 0 },
      { weekLabel: 'W4', sets: 0, volumeKg: 0, sessions: 0 },
      { weekLabel: 'W5', sets: 0, volumeKg: 0, sessions: 0 },
    ];

    for (let i = 0; i < items.length; i++) {
      const m = items[i]!;
      uniqueDays.add(m.workout.dateKey);
      totalSets += m.workingSets;
      totalVolumeKg += m.volumeKg;
      totalDurationMinutes += m.durationMinutes;
      totalPRs += m.prCount;
      const dayNum = Number(m.workout.dateKey.slice(8, 10)) || 1;
      const bucketIdx = Math.min(4, Math.floor((dayNum - 1) / 7));
      const b = weekBuckets[bucketIdx]!;
      b.sets += m.workingSets;
      b.volumeKg += m.volumeKg;
      b.sessions += 1;
    }

    let maxWeekVol = 1;
    for (let i = 0; i < weekBuckets.length; i++) {
      if (weekBuckets[i]!.volumeKg > maxWeekVol) maxWeekVol = weekBuckets[i]!.volumeKg;
    }
    const weeklyBreakdown = weekBuckets
      .filter((b, idx) => idx < 4 || b.sessions > 0)
      .map((b) => ({
        weekLabel: b.weekLabel,
        sets: b.sets,
        volumeKg: Math.round(b.volumeKg),
        sessions: b.sessions,
        ratio: b.volumeKg > 0 ? Math.max(0.16, b.volumeKg / maxWeekVol) : 0,
      }));

    const { topMuscles, topLifts } = summarizePeriodDetails(items, 5, 6);

    return {
      id: `month-${monthPrefix}`,
      monthPrefix,
      monthLabel: formatMonthYear(monthPrefix),
      daysInMonth,
      sessions,
      sessionCount: sessions.length,
      activeDays: uniqueDays.size,
      avgSessionsPerWeek: Math.round((sessions.length / (daysInMonth / 7)) * 10) / 10,
      totalSets,
      totalVolumeKg: Math.round(totalVolumeKg),
      totalDurationMinutes: Math.round(totalDurationMinutes),
      totalPRs,
      weeklyBreakdown,
      topMuscles,
      topLifts,
      delta: computeSafeDelta(totalVolumeKg, prevVol),
    };
  });
}

/**
 * Tier 4: 3-Month Calendar Quarter Blocks (sorted newest quarter first).
 */
export function selectQuarterHistoryBlocks(
  workouts: readonly WorkoutRecord[],
  customExercises: readonly ExerciseDefinition[] = []
): QuarterHistoryBlock[] {
  if (workouts.length === 0) return [];

  const groups = new Map<string, { items: PeriodWorkoutMetrics[]; totalVolumeKg: number }>();
  for (let i = 0; i < workouts.length; i++) {
    const m = computeSingleWorkoutMetrics(workouts[i]!, customExercises);
    if (!m) continue;
    const year = Number(m.workout.dateKey.slice(0, 4)) || 2026;
    const month = Number(m.workout.dateKey.slice(5, 7)) || 1;
    const q = (Math.floor((month - 1) / 3) + 1) as 1 | 2 | 3 | 4;
    const key = `${year}-Q${q}`;
    const g = groups.get(key);
    if (g) {
      g.items.push(m);
      g.totalVolumeKg += m.volumeKg;
    } else {
      groups.set(key, { items: [m], totalVolumeKg: m.volumeKg });
    }
  }

  if (groups.size === 0) return [];

  const sortedKeysDesc = Array.from(groups.keys()).sort(compareIsoDesc);

  return sortedKeysDesc.map((key) => {
    const g = groups.get(key)!;
    const year = Number(key.slice(0, 4)) || 2026;
    const quarterIndex = (Number(key.slice(6, 7)) || 1) as 1 | 2 | 3 | 4;
    const prevKey =
      quarterIndex === 1 ? `${year - 1}-Q4` : `${year}-Q${quarterIndex - 1}`;
    const prevVol = groups.get(prevKey)?.totalVolumeKg ?? 0;

    const items = g.items.slice().sort((a, b) => compareIsoDesc(a.workout.dateKey, b.workout.dateKey));
    const sessions = items.map((x) => x.workout);

    const startMonth = (quarterIndex - 1) * 3 + 1;
    const monthIndices = [startMonth, startMonth + 1, startMonth + 2];
    const rangeLabel = `${MONTH_SHORT[startMonth - 1]} – ${MONTH_SHORT[startMonth + 1]} ${year}`;

    const uniqueDays = new Set<string>();
    let totalSets = 0;
    let totalVolumeKg = 0;
    let totalDurationMinutes = 0;
    let totalPRs = 0;

    const monthAgg = new Map<string, { sessions: number; sets: number; volumeKg: number }>();
    for (const m of monthIndices) {
      monthAgg.set(`${year}-${String(m).padStart(2, '0')}`, {
        sessions: 0,
        sets: 0,
        volumeKg: 0,
      });
    }

    for (let i = 0; i < items.length; i++) {
      const m = items[i]!;
      uniqueDays.add(m.workout.dateKey);
      totalSets += m.workingSets;
      totalVolumeKg += m.volumeKg;
      totalDurationMinutes += m.durationMinutes;
      totalPRs += m.prCount;
      const prefix = m.workout.dateKey.slice(0, 7);
      const cur = monthAgg.get(prefix);
      if (cur) {
        cur.sessions += 1;
        cur.sets += m.workingSets;
        cur.volumeKg += m.volumeKg;
      }
    }

    let maxMonthVol = 1;
    for (const m of monthAgg.values()) {
      if (m.volumeKg > maxMonthVol) maxMonthVol = m.volumeKg;
    }
    const monthSlices: QuarterMonthSlice[] = monthIndices.map((m) => {
      const prefix = `${year}-${String(m).padStart(2, '0')}`;
      const cur = monthAgg.get(prefix) ?? { sessions: 0, sets: 0, volumeKg: 0 };
      return {
        monthPrefix: prefix,
        shortMonth: MONTH_SHORT[m - 1]!,
        sessions: cur.sessions,
        sets: cur.sets,
        volumeKg: Math.round(cur.volumeKg),
        ratio: cur.volumeKg > 0 ? Math.max(0.16, cur.volumeKg / maxMonthVol) : 0,
      };
    });

    const { topMuscles, topLifts } = summarizePeriodDetails(items, 5, 6);

    return {
      id: key,
      year,
      quarterIndex,
      title: `Q${quarterIndex} ${year}`,
      rangeLabel,
      sessions,
      sessionCount: sessions.length,
      activeDays: uniqueDays.size,
      totalSets,
      totalVolumeKg: Math.round(totalVolumeKg),
      totalDurationMinutes: Math.round(totalDurationMinutes),
      totalPRs,
      monthSlices,
      topMuscles,
      topLifts,
      delta: computeSafeDelta(totalVolumeKg, prevVol),
    };
  });
}

export interface StatsMuscleRow {
  readonly id: CanonicalMuscleId;
  readonly label: string;
  readonly totalSets: number;
  readonly weeklyAvgSets: number;
  readonly targetSets: number;
  readonly status: 'Under target' | 'On track' | 'High load';
  readonly fillPct: number;
}

export interface StatsBarPoint {
  readonly id: string;
  readonly dateKey: string;
  readonly label: string;
  readonly volumeKg: number;
  readonly sets: number;
  readonly workoutName: string;
}

export interface StatsOverviewModel {
  readonly range: StatsRangeKey;
  readonly sessionCount: number;
  readonly totalSets: number;
  readonly totalVolumeKg: number;
  readonly totalDurationMinutes: number;
  readonly totalPRs: number;
  readonly avgDurationMinutes: number;
  readonly volumeDelta: SafeDeltaMetric;
  readonly bars: readonly StatsBarPoint[];
  readonly muscles: readonly StatsMuscleRow[];
  readonly activeDaysLast84: ReadonlySet<string>;
}

const CANONICAL_MUSCLES: readonly CanonicalMuscleId[] = [
  'chest',
  'back',
  'shoulders',
  'quads',
  'hamstrings',
  'glutes',
  'biceps',
  'triceps',
  'calves',
  'core',
];

export function selectStatsOverview(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly range: StatsRangeKey;
  readonly todayKey: string;
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly muscleTargets?: MuscleTargetMap;
}): StatsOverviewModel {
  const {
    workouts,
    range,
    todayKey,
    customExercises = [],
    muscleTargets = {},
  } = params;

  const valid = workouts.filter(hasCompletedWorkingSets);
  const windowDays =
    range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : null;

  const filtered = (
    windowDays
      ? valid.filter((w) => {
          const start = addDaysToDateKey(todayKey, -windowDays + 1);
          return w.dateKey >= start && w.dateKey <= todayKey;
        })
      : valid
  )
    .slice()
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  // Previous window volume for safe period-over-period delta
  let prevVolumeKg = 0;
  if (windowDays) {
    const prevEnd = addDaysToDateKey(todayKey, -windowDays);
    const prevStart = addDaysToDateKey(todayKey, -windowDays * 2 + 1);
    prevVolumeKg = valid
      .filter((w) => w.dateKey >= prevStart && w.dateKey <= prevEnd)
      .reduce((sum, w) => sum + computeWorkoutVolumeKg(w), 0);
  }

  let totalSets = 0;
  let totalVolumeKg = 0;
  let totalDurationMinutes = 0;

  const bars: StatsBarPoint[] = filtered.map((w) => {
    const sets = getWorkingSetsCount(w);
    const vol = computeWorkoutVolumeKg(w);
    totalSets += sets;
    totalVolumeKg += vol;
    totalDurationMinutes += Math.max(0, Number(w.durationMinutes) || 0);
    return {
      id: w.id,
      dateKey: w.dateKey,
      label: formatDateShort(w.dateKey),
      volumeKg: Math.round(vol),
      sets,
      workoutName: w.name,
    };
  });

  const periodAnalytics = computePeriodAnalytics(
    filtered,
    windowDays ?? 3650,
    todayKey,
    customExercises
  );

  // Divide by actual elapsed active weeks (clamped to [1, windowDays/7]) so Week-1 users
  // are never falsely penalized by empty weeks prior to their first logged workout.
  const weeksSpan = Math.max(1, periodAnalytics.activeSpanWeeks);

  const muscles: StatsMuscleRow[] = CANONICAL_MUSCLES.map((id) => {
    const rawTotal = Number(periodAnalytics.muscleSets[id] ?? 0);
    const weeklyAvg = Math.round((rawTotal / weeksSpan) * 10) / 10;
    const target = Number(muscleTargets[id] ?? 10);
    const fillPct = Math.min(100, Math.round((weeklyAvg / Math.max(1, target)) * 100));
    const status: StatsMuscleRow['status'] =
      weeklyAvg < target * 0.65
        ? 'Under target'
        : weeklyAvg <= target * 1.35
          ? 'On track'
          : 'High load';
    return {
      id,
      label: formatMuscleLabel(id),
      totalSets: Math.round(rawTotal * 10) / 10,
      weeklyAvgSets: weeklyAvg,
      targetSets: target,
      status,
      fillPct,
    };
  }).sort((a, b) => b.totalSets - a.totalSets);

  const activeDaysLast84 = new Set<string>();
  const cutoff84 = addDaysToDateKey(todayKey, -83);
  for (const w of valid) {
    if (w.dateKey >= cutoff84 && w.dateKey <= todayKey) {
      activeDaysLast84.add(w.dateKey);
    }
  }

  return {
    range,
    sessionCount: filtered.length,
    totalSets,
    totalVolumeKg: Math.round(totalVolumeKg),
    totalDurationMinutes: Math.round(totalDurationMinutes),
    totalPRs: countPRs(filtered),
    avgDurationMinutes:
      filtered.length > 0 ? Math.round(totalDurationMinutes / filtered.length) : 0,
    volumeDelta: windowDays
      ? computeSafeDelta(totalVolumeKg, prevVolumeKg)
      : { pct: null, label: 'All-time total', direction: 'baseline' },
    bars,
    muscles,
    activeDaysLast84,
  };
}

/**
 * Zero-data-loss full exercise row list for session posters (NEVER drops lifts).
 * Uses compact `N×R · weight` only when every working set matches; otherwise formats honestly
 * as `N sets · Top weight × R` so ramped/pyramid sets are never misrepresented.
 */
export function buildZeroLossWorkoutRows(
  workout: WorkoutRecord,
  unit: WeightUnit
): ZeroLossPosterExerciseRow[] {
  const rows: ZeroLossPosterExerciseRow[] = [];
  for (const ex of workout.exercises) {
    const working = ex.sets.filter(isWorkingSet);
    if (working.length === 0) continue;
    let best = working[0]!;
    let hasPR = false;
    let isUniform = true;
    const refWeight = working[0]!.weightKg ?? 0;
    const refReps = working[0]!.reps;

    for (const s of working) {
      if (s.isPR) hasPR = true;
      const w = s.weightKg ?? 0;
      if (Math.abs(w - refWeight) > 0.01 || s.reps !== refReps) {
        isUniform = false;
      }
      const bw = best.weightKg ?? 0;
      if (w > bw || (w === bw && s.reps > best.reps)) {
        best = s;
      }
    }

    const loadLabel = ex.bodyweight
      ? best.weightKg !== null && best.weightKg > 0
        ? `+${formatLoadNumber(best.weightKg, unit)}\u00A0${unit}`
        : 'BW'
      : best.weightKg !== null && best.weightKg > 0
        ? `${formatLoadNumber(best.weightKg, unit)}\u00A0${unit}`
        : '—';

    let setsRepsSummary: string;
    if (isUniform || working.length === 1) {
      setsRepsSummary = `${working.length}×${best.reps} · ${loadLabel}`;
    } else {
      setsRepsSummary = `${working.length} sets · Top ${loadLabel} × ${best.reps}`;
    }

    rows.push({
      id: ex.id,
      name: ex.name,
      workingSetsCount: working.length,
      topSetLabel: formatSetSummary(best, Boolean(ex.bodyweight), unit),
      setsRepsSummary,
      hasPR,
    });
  }
  return rows;
}

export function formatPeriodSummaryLine(
  volumeKg: number,
  durationMinutes: number,
  unit: WeightUnit
): { readonly tonnage: string; readonly duration: string } {
  return {
    tonnage: formatTonnage(volumeKg, unit, { compactTonnes: true }).compact,
    duration: formatDuration(durationMinutes),
  };
}
