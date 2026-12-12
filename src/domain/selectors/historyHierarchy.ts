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
  getIsoWeekStartKey,
  isWorkingSet,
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
const WEEKDAY_SUN_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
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

const CANONICAL_MUSCLE_LABELS: readonly string[] = CANONICAL_MUSCLE_ORDER.map((m) =>
  formatMuscleLabel(m)
);

function compareIsoDesc(a: string, b: string): number {
  return a > b ? -1 : a < b ? 1 : 0;
}

interface PrecomputedExerciseSummary {
  readonly muscleIdx: number; // -1 for 'other', 0..9 for CANONICAL_MUSCLE_ORDER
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
  readonly dayNum: number | null;
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly monthPrefix: string;
  readonly quarterKey: string;
  readonly weekStartKey: string;
  readonly weekStartDayNum: number | null;
  readonly exercises: readonly PrecomputedExerciseSummary[];
}

const DEFAULT_WORKOUT_METRICS_CACHE = new WeakMap<WorkoutRecord, PeriodWorkoutMetrics | null>();
const LIFT_KEY_CACHE = new Map<string, string>();
const MONTH_PREFIX_CACHE = new Map<number, string>();
const QUARTER_KEY_CACHE = new Map<number, string>();
const CIVIL_ISO_CACHE = new Map<number, string>();

function cachedLiftKey(name: string): string {
  const hit = LIFT_KEY_CACHE.get(name);
  if (hit !== undefined) return hit;
  const normalized = name.trim().toLowerCase();
  if (LIFT_KEY_CACHE.size > 1024) LIFT_KEY_CACHE.clear();
  LIFT_KEY_CACHE.set(name, normalized);
  return normalized;
}

function cachedMonthPrefix(year: number, month: number): string {
  const k = year * 16 + month;
  const hit = MONTH_PREFIX_CACHE.get(k);
  if (hit !== undefined) return hit;
  const s = `${year}-${month < 10 ? '0' : ''}${month}`;
  if (MONTH_PREFIX_CACHE.size > 512) MONTH_PREFIX_CACHE.clear();
  MONTH_PREFIX_CACHE.set(k, s);
  return s;
}

function cachedQuarterKey(year: number, q: number): string {
  const k = year * 8 + q;
  const hit = QUARTER_KEY_CACHE.get(k);
  if (hit !== undefined) return hit;
  const s = `${year}-Q${q}`;
  if (QUARTER_KEY_CACHE.size > 256) QUARTER_KEY_CACHE.clear();
  QUARTER_KEY_CACHE.set(k, s);
  return s;
}

function cachedCivilIso(dayNum: number): string {
  const hit = CIVIL_ISO_CACHE.get(dayNum);
  if (hit !== undefined) return hit;
  const s = formatCivilIso(dayNum);
  if (CIVIL_ISO_CACHE.size > 2048) CIVIL_ISO_CACHE.clear();
  CIVIL_ISO_CACHE.set(dayNum, s);
  return s;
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

  const exList = w.exercises;
  for (let i = 0; i < exList.length; i++) {
    const ex = exList[i]!;
    const sets = ex.sets;
    let exWorkingSets = 0;
    let exTonnage = 0;
    let exBestWeightKg: number | null = null;
    let exBestReps = 0;

    for (let j = 0; j < sets.length; j++) {
      const s = sets[j]!;
      if (!s.isCompleted || s.setType === 'warmup') continue;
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
    const muscleIdx = muscle === 'other' ? -1 : (CANONICAL_MUSCLE_RANK_LOCAL[muscle] ?? -1);

    exercises.push({
      muscleIdx,
      liftKey: cachedLiftKey(ex.name),
      name: ex.name,
      bodyweight: Boolean(ex.bodyweight),
      workingSets: exWorkingSets,
      tonnageKg: exTonnage,
      bestWeightKg: exBestWeightKg,
      bestReps: exBestReps,
    });
  }

  let result: PeriodWorkoutMetrics | null = null;
  if (workingSets > 0) {
    const dk = w.dateKey;
    let year = 2026;
    let month = 1;
    let day = 1;
    let dayNum: number | null = null;
    if (dk.length >= 10 && dk.charCodeAt(4) === 45 && dk.charCodeAt(7) === 45) {
      const y =
        (dk.charCodeAt(0) - 48) * 1000 +
        (dk.charCodeAt(1) - 48) * 100 +
        (dk.charCodeAt(2) - 48) * 10 +
        (dk.charCodeAt(3) - 48);
      const mo = (dk.charCodeAt(5) - 48) * 10 + (dk.charCodeAt(6) - 48);
      const d = (dk.charCodeAt(8) - 48) * 10 + (dk.charCodeAt(9) - 48);
      if (y >= 1900 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        year = y;
        month = mo;
        day = d;
        dayNum = daysFromCivil(y, mo, d);
      }
    }
    const q = Math.floor((month - 1) / 3) + 1;
    let weekStartKey: string;
    let weekStartDayNum: number | null;
    if (dayNum !== null) {
      const monBasedDow = (((dayNum + 3) % 7) + 7) % 7;
      weekStartDayNum = dayNum - monBasedDow;
      weekStartKey = cachedCivilIso(weekStartDayNum);
    } else {
      weekStartKey = getIsoWeekStartKey(dk);
      weekStartDayNum = parseIsoDayNumber(weekStartKey);
    }
    result = {
      workout: w,
      workingSets,
      volumeKg,
      prCount,
      durationMinutes: Math.max(0, Number(w.durationMinutes) || 0),
      dayNum,
      year,
      month,
      day,
      monthPrefix: dayNum !== null ? cachedMonthPrefix(year, month) : dk.slice(0, 7),
      quarterKey: cachedQuarterKey(year, q),
      weekStartKey,
      weekStartDayNum,
      exercises,
    };
  }

  if (useCache) {
    DEFAULT_WORKOUT_METRICS_CACHE.set(w, result);
  }
  return result;
}

const MUSCLE_COUNT = CANONICAL_MUSCLE_ORDER.length;
const SCRATCH_MUSCLE_SETS = new Float64Array(MUSCLE_COUNT);
const SCRATCH_MUSCLE_TONNAGE = new Float64Array(MUSCLE_COUNT);
const SCRATCH_LIFT_MAP = new Map<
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

function summarizePeriodDetails(
  items: readonly PeriodWorkoutMetrics[],
  muscleLimit = 5,
  liftLimit = 6
): { topMuscles: PeriodMuscleShare[]; topLifts: PeriodTopLift[] } {
  SCRATCH_MUSCLE_SETS.fill(0);
  SCRATCH_MUSCLE_TONNAGE.fill(0);
  SCRATCH_LIFT_MAP.clear();

  let totalMuscleSets = 0;

  for (let wIdx = 0; wIdx < items.length; wIdx++) {
    const item = items[wIdx]!;
    const workoutId = item.workout.id;
    const exercises = item.exercises;
    for (let eIdx = 0; eIdx < exercises.length; eIdx++) {
      const ex = exercises[eIdx]!;
      const mIdx = ex.muscleIdx;
      if (mIdx >= 0) {
        totalMuscleSets += ex.workingSets;
        SCRATCH_MUSCLE_SETS[mIdx] = (SCRATCH_MUSCLE_SETS[mIdx] ?? 0) + ex.workingSets;
        SCRATCH_MUSCLE_TONNAGE[mIdx] = (SCRATCH_MUSCLE_TONNAGE[mIdx] ?? 0) + ex.tonnageKg;
      }

      const curL = SCRATCH_LIFT_MAP.get(ex.liftKey);
      if (!curL) {
        SCRATCH_LIFT_MAP.set(ex.liftKey, {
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

  let topMuscles: PeriodMuscleShare[];
  if (totalMuscleSets <= 0) {
    topMuscles = [];
  } else {
    const activeIndices: number[] = [];
    for (let idx = 0; idx < MUSCLE_COUNT; idx++) {
      if ((SCRATCH_MUSCLE_SETS[idx] ?? 0) > 0) activeIndices.push(idx);
    }
    activeIndices.sort(
      (a, b) =>
        (SCRATCH_MUSCLE_SETS[b] ?? 0) - (SCRATCH_MUSCLE_SETS[a] ?? 0) ||
        (SCRATCH_MUSCLE_TONNAGE[b] ?? 0) - (SCRATCH_MUSCLE_TONNAGE[a] ?? 0) ||
        a - b
    );
    const take = Math.min(muscleLimit, activeIndices.length);
    topMuscles = new Array(take);
    for (let i = 0; i < take; i++) {
      const idx = activeIndices[i]!;
      const sets = SCRATCH_MUSCLE_SETS[idx]!;
      topMuscles[i] = {
        id: CANONICAL_MUSCLE_ORDER[idx]!,
        label: CANONICAL_MUSCLE_LABELS[idx]!,
        sets: Math.round(sets * 10) / 10,
        pct: Math.round((sets / totalMuscleSets) * 100),
      };
    }
  }

  const liftArr = Array.from(SCRATCH_LIFT_MAP.values());
  liftArr.sort((a, b) => {
    if (b.sessionsCount !== a.sessionsCount) return b.sessionsCount - a.sessionsCount;
    return (b.bestWeightKg ?? 0) - (a.bestWeightKg ?? 0);
  });
  const takeLifts = Math.min(liftLimit, liftArr.length);
  const topLifts: PeriodTopLift[] = new Array(takeLifts);
  for (let i = 0; i < takeLifts; i++) {
    const item = liftArr[i]!;
    topLifts[i] = {
      name: item.name,
      bestWeightKg: item.bestWeightKg,
      bestReps: item.bestReps,
      sessionsCount: item.sessionsCount,
      bodyweight: item.bodyweight,
    };
  }

  return { topMuscles, topLifts };
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function getDaysInCalendarMonth(monthPrefix: string): number {
  const year =
    (monthPrefix.charCodeAt(0) - 48) * 1000 +
    (monthPrefix.charCodeAt(1) - 48) * 100 +
    (monthPrefix.charCodeAt(2) - 48) * 10 +
    (monthPrefix.charCodeAt(3) - 48);
  const month = (monthPrefix.charCodeAt(5) - 48) * 10 + (monthPrefix.charCodeAt(6) - 48);
  if (month < 1 || month > 12 || !Number.isFinite(year)) return 30;
  if (month === 2) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeap ? 29 : 28;
  }
  return DAYS_IN_MONTH[month - 1] ?? 30;
}

/** Howard Hinnant O(1) civil date -> days since 1970-01-01 (zero Date allocations). */
function daysFromCivil(y: number, m: number, d: number): number {
  const yr = m <= 2 ? y - 1 : y;
  const era = Math.floor(yr >= 0 ? yr / 400 : (yr - 399) / 400);
  const yoe = yr - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** Inverse O(1) civil date parts from days since 1970-01-01. */
function civilPartsFromDays(z: number): { y: number; m: number; d: number } {
  const zz = z + 719468;
  const era = Math.floor(zz >= 0 ? zz / 146097 : (zz - 146096) / 146097);
  const doe = zz - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365
  );
  const yBase = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return { y: yBase + (m <= 2 ? 1 : 0), m, d };
}

function formatCivilIsoFromParts(y: number, m: number, d: number): string {
  return `${y}-${m < 10 ? '0' : ''}${m}-${d < 10 ? '0' : ''}${d}`;
}

function formatCivilIso(dayNum: number): string {
  const p = civilPartsFromDays(dayNum);
  return formatCivilIsoFromParts(p.y, p.m, p.d);
}

function parseIsoDayNumber(dk: string): number | null {
  if (dk.length < 10 || dk.charCodeAt(4) !== 45 || dk.charCodeAt(7) !== 45) {
    return null;
  }
  const y =
    (dk.charCodeAt(0) - 48) * 1000 +
    (dk.charCodeAt(1) - 48) * 100 +
    (dk.charCodeAt(2) - 48) * 10 +
    (dk.charCodeAt(3) - 48);
  const m = (dk.charCodeAt(5) - 48) * 10 + (dk.charCodeAt(6) - 48);
  const d = (dk.charCodeAt(8) - 48) * 10 + (dk.charCodeAt(9) - 48);
  if (y < 1900 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return daysFromCivil(y, m, d);
}

function daysInMonthParts(y: number, m: number): number {
  if (m === 2) {
    return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  }
  return DAYS_IN_MONTH[m - 1] ?? 30;
}

/**
 * Tier 2: ISO Mon-Sun Weekly Blocks (sorted newest week first).
 */
export function selectWeeklyHistoryBlocks(
  workouts: readonly WorkoutRecord[],
  customExercises: readonly ExerciseDefinition[] = []
): WeeklyHistoryBlock[] {
  if (workouts.length === 0) return [];

  const groups = new Map<
    string,
    {
      items: PeriodWorkoutMetrics[];
      totalVolumeKg: number;
      startDayNum: number | null;
      lastDateKey: string;
      isDescSorted: boolean;
    }
  >();

  for (let i = 0; i < workouts.length; i++) {
    const m = computeSingleWorkoutMetrics(workouts[i]!, customExercises);
    if (!m) continue;
    const dk = m.workout.dateKey;
    const g = groups.get(m.weekStartKey);
    if (g) {
      if (dk > g.lastDateKey) g.isDescSorted = false;
      g.lastDateKey = dk;
      g.items.push(m);
      g.totalVolumeKg += m.volumeKg;
    } else {
      groups.set(m.weekStartKey, {
        items: [m],
        totalVolumeKg: m.volumeKg,
        startDayNum: m.weekStartDayNum,
        lastDateKey: dk,
        isDescSorted: true,
      });
    }
  }

  if (groups.size === 0) return [];

  const sortedKeysDesc = Array.from(groups.keys()).sort(compareIsoDesc);

  return sortedKeysDesc.map((weekStartKey) => {
    const g = groups.get(weekStartKey)!;
    const items = g.isDescSorted
      ? g.items
      : g.items.slice().sort((a, b) => compareIsoDesc(a.workout.dateKey, b.workout.dateKey));
    const sessions = new Array<WorkoutRecord>(items.length);

    const startDayNum = g.startDayNum ?? parseIsoDayNumber(weekStartKey) ?? daysFromCivil(2026, 1, 1);
    const prevWeekKey = formatCivilIso(startDayNum - 7);
    const prevVol = groups.get(prevWeekKey)?.totalVolumeKg ?? 0;

    const daySets = [0, 0, 0, 0, 0, 0, 0];
    const dayVol = [0, 0, 0, 0, 0, 0, 0];
    let activeDays = 0;
    let totalSets = 0;
    let totalVolumeKg = 0;
    let totalDurationMinutes = 0;
    let totalPRs = 0;

    for (let i = 0; i < items.length; i++) {
      const m = items[i]!;
      sessions[i] = m.workout;
      totalSets += m.workingSets;
      totalVolumeKg += m.volumeKg;
      totalDurationMinutes += m.durationMinutes;
      totalPRs += m.prCount;
      const offset = m.dayNum !== null ? m.dayNum - startDayNum : -1;
      if (offset >= 0 && offset < 7) {
        if (daySets[offset] === 0) activeDays += 1;
        daySets[offset]! += m.workingSets;
        dayVol[offset]! += m.volumeKg;
      }
    }

    let maxSets = 1;
    for (let i = 0; i < 7; i++) {
      if (daySets[i]! > maxSets) maxSets = daySets[i]!;
    }

    const startParts = civilPartsFromDays(startDayNum);
    let cy = startParts.y;
    let cm = startParts.m;
    let cd = startParts.d;
    let dim = daysInMonthParts(cy, cm);

    const dayCells: WeeklyDayCell[] = new Array(7);
    let weekEndKey = weekStartKey;
    let endMonth = cm;
    let endDay = cd;

    for (let i = 0; i < 7; i++) {
      const dateKey = i === 0 ? weekStartKey : formatCivilIsoFromParts(cy, cm, cd);
      if (i === 6) {
        weekEndKey = dateKey;
        endMonth = cm;
        endDay = cd;
      }
      const sets = daySets[i]!;
      const vol = dayVol[i]!;
      dayCells[i] = {
        dateKey,
        weekday: WEEKDAY_SHORT[i]!,
        sets,
        volumeKg: Math.round(vol),
        ratio: sets > 0 ? Math.max(0.18, sets / maxSets) : 0,
        isActive: sets > 0,
      };
      if (i < 6) {
        cd += 1;
        if (cd > dim) {
          cd = 1;
          cm += 1;
          if (cm > 12) {
            cm = 1;
            cy += 1;
          }
          dim = daysInMonthParts(cy, cm);
        }
      }
    }

    const { topMuscles, topLifts } = summarizePeriodDetails(items, 5, 6);
    const startLabel = `Mon, ${MONTH_SHORT[startParts.m - 1] ?? ''}\u00A0${startParts.d}`;
    const endLabel = `Sun, ${MONTH_SHORT[endMonth - 1] ?? ''}\u00A0${endDay}`;

    return {
      id: `week-${weekStartKey}`,
      weekStartKey,
      weekEndKey,
      rangeLabel: `${startLabel} – ${endLabel}`,
      sessions,
      sessionCount: sessions.length,
      activeDays,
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
  const year =
    (monthPrefix.charCodeAt(0) - 48) * 1000 +
    (monthPrefix.charCodeAt(1) - 48) * 100 +
    (monthPrefix.charCodeAt(2) - 48) * 10 +
    (monthPrefix.charCodeAt(3) - 48);
  const month = (monthPrefix.charCodeAt(5) - 48) * 10 + (monthPrefix.charCodeAt(6) - 48);
  if (!Number.isFinite(year) || month < 1 || month > 12) return '2025-12';
  if (month === 1) return `${year - 1}-12`;
  const pm = month - 1;
  return `${year}-${pm < 10 ? '0' : ''}${pm}`;
}

/**
 * Tier 3: Calendar Monthly Blocks (sorted newest month first).
 */
export function selectMonthlyHistoryBlocks(
  workouts: readonly WorkoutRecord[],
  customExercises: readonly ExerciseDefinition[] = []
): MonthlyHistoryBlock[] {
  if (workouts.length === 0) return [];

  const groups = new Map<
    string,
    { items: PeriodWorkoutMetrics[]; totalVolumeKg: number; lastDateKey: string; isDescSorted: boolean }
  >();
  for (let i = 0; i < workouts.length; i++) {
    const m = computeSingleWorkoutMetrics(workouts[i]!, customExercises);
    if (!m) continue;
    const prefix = m.monthPrefix;
    const dk = m.workout.dateKey;
    const g = groups.get(prefix);
    if (g) {
      if (dk > g.lastDateKey) g.isDescSorted = false;
      g.lastDateKey = dk;
      g.items.push(m);
      g.totalVolumeKg += m.volumeKg;
    } else {
      groups.set(prefix, {
        items: [m],
        totalVolumeKg: m.volumeKg,
        lastDateKey: dk,
        isDescSorted: true,
      });
    }
  }

  if (groups.size === 0) return [];

  const sortedPrefixesDesc = Array.from(groups.keys()).sort(compareIsoDesc);

  return sortedPrefixesDesc.map((monthPrefix) => {
    const g = groups.get(monthPrefix)!;
    const items = g.isDescSorted
      ? g.items
      : g.items.slice().sort((a, b) => compareIsoDesc(a.workout.dateKey, b.workout.dateKey));
    const sessions = new Array<WorkoutRecord>(items.length);
    const daysInMonth = getDaysInCalendarMonth(monthPrefix);
    const prevMonthPrefix = getPreviousMonthPrefix(monthPrefix);
    const prevVol = groups.get(prevMonthPrefix)?.totalVolumeKg ?? 0;

    let dayMask = 0;
    let activeDays = 0;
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
      sessions[i] = m.workout;
      const bit = 1 << (m.day - 1);
      if ((dayMask & bit) === 0) {
        dayMask |= bit;
        activeDays += 1;
      }
      totalSets += m.workingSets;
      totalVolumeKg += m.volumeKg;
      totalDurationMinutes += m.durationMinutes;
      totalPRs += m.prCount;
      const bucketIdx = Math.min(4, Math.floor((m.day - 1) / 7));
      const b = weekBuckets[bucketIdx]!;
      b.sets += m.workingSets;
      b.volumeKg += m.volumeKg;
      b.sessions += 1;
    }

    let maxWeekVol = 1;
    for (let i = 0; i < 5; i++) {
      if (weekBuckets[i]!.volumeKg > maxWeekVol) maxWeekVol = weekBuckets[i]!.volumeKg;
    }
    const weeklyBreakdown: Array<{
      readonly weekLabel: string;
      readonly sets: number;
      readonly volumeKg: number;
      readonly sessions: number;
      readonly ratio: number;
    }> = [];
    for (let i = 0; i < 5; i++) {
      const b = weekBuckets[i]!;
      if (i === 4 && b.sessions === 0) continue;
      weeklyBreakdown.push({
        weekLabel: b.weekLabel,
        sets: b.sets,
        volumeKg: Math.round(b.volumeKg),
        sessions: b.sessions,
        ratio: b.volumeKg > 0 ? Math.max(0.16, b.volumeKg / maxWeekVol) : 0,
      });
    }

    const { topMuscles, topLifts } = summarizePeriodDetails(items, 5, 6);

    return {
      id: `month-${monthPrefix}`,
      monthPrefix,
      monthLabel: formatMonthYear(monthPrefix),
      daysInMonth,
      sessions,
      sessionCount: sessions.length,
      activeDays,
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

  const groups = new Map<
    string,
    { items: PeriodWorkoutMetrics[]; totalVolumeKg: number; lastDateKey: string; isDescSorted: boolean }
  >();
  for (let i = 0; i < workouts.length; i++) {
    const m = computeSingleWorkoutMetrics(workouts[i]!, customExercises);
    if (!m) continue;
    const key = m.quarterKey;
    const dk = m.workout.dateKey;
    const g = groups.get(key);
    if (g) {
      if (dk > g.lastDateKey) g.isDescSorted = false;
      g.lastDateKey = dk;
      g.items.push(m);
      g.totalVolumeKg += m.volumeKg;
    } else {
      groups.set(key, {
        items: [m],
        totalVolumeKg: m.volumeKg,
        lastDateKey: dk,
        isDescSorted: true,
      });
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

    const items = g.isDescSorted
      ? g.items
      : g.items.slice().sort((a, b) => compareIsoDesc(a.workout.dateKey, b.workout.dateKey));
    const sessions = new Array<WorkoutRecord>(items.length);

    const startMonth = (quarterIndex - 1) * 3 + 1;
    const rangeLabel = `${MONTH_SHORT[startMonth - 1]} – ${MONTH_SHORT[startMonth + 1]} ${year}`;

    const monthDayMasks = [0, 0, 0];
    let activeDays = 0;
    let totalSets = 0;
    let totalVolumeKg = 0;
    let totalDurationMinutes = 0;
    let totalPRs = 0;

    const mSessions = [0, 0, 0];
    const mSets = [0, 0, 0];
    const mVol = [0, 0, 0];

    for (let i = 0; i < items.length; i++) {
      const m = items[i]!;
      sessions[i] = m.workout;
      totalSets += m.workingSets;
      totalVolumeKg += m.volumeKg;
      totalDurationMinutes += m.durationMinutes;
      totalPRs += m.prCount;
      const slot = m.month - startMonth;
      if (slot >= 0 && slot < 3) {
        const bit = 1 << (m.day - 1);
        if ((monthDayMasks[slot]! & bit) === 0) {
          monthDayMasks[slot]! |= bit;
          activeDays += 1;
        }
        mSessions[slot]! += 1;
        mSets[slot]! += m.workingSets;
        mVol[slot]! += m.volumeKg;
      }
    }

    let maxMonthVol = 1;
    for (let s = 0; s < 3; s++) {
      if (mVol[s]! > maxMonthVol) maxMonthVol = mVol[s]!;
    }
    const monthSlices: QuarterMonthSlice[] = new Array(3);
    for (let s = 0; s < 3; s++) {
      const mo = startMonth + s;
      const vol = mVol[s]!;
      monthSlices[s] = {
        monthPrefix: `${year}-${mo < 10 ? '0' : ''}${mo}`,
        shortMonth: MONTH_SHORT[mo - 1]!,
        sessions: mSessions[s]!,
        sets: mSets[s]!,
        volumeKg: Math.round(vol),
        ratio: vol > 0 ? Math.max(0.16, vol / maxMonthVol) : 0,
      };
    }

    const { topMuscles, topLifts } = summarizePeriodDetails(items, 5, 6);

    return {
      id: key,
      year,
      quarterIndex,
      title: `Q${quarterIndex} ${year}`,
      rangeLabel,
      sessions,
      sessionCount: sessions.length,
      activeDays,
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

  const windowDays =
    range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : null;
  const startKey = windowDays ? addDaysToDateKey(todayKey, -windowDays + 1) : null;
  const prevEnd = windowDays ? addDaysToDateKey(todayKey, -windowDays) : null;
  const prevStart = windowDays ? addDaysToDateKey(todayKey, -windowDays * 2 + 1) : null;
  const cutoff84 = addDaysToDateKey(todayKey, -83);

  const filteredMetrics: PeriodWorkoutMetrics[] = [];
  const activeDaysLast84 = new Set<string>();
  let prevVolumeKg = 0;

  for (let i = 0; i < workouts.length; i++) {
    const m = computeSingleWorkoutMetrics(workouts[i]!, customExercises);
    if (!m) continue;
    const dk = m.workout.dateKey;
    if (dk >= cutoff84 && dk <= todayKey) {
      activeDaysLast84.add(dk);
    }
    if (startKey === null || (dk >= startKey && dk <= todayKey)) {
      filteredMetrics.push(m);
    } else if (prevStart !== null && prevEnd !== null && dk >= prevStart && dk <= prevEnd) {
      prevVolumeKg += m.volumeKg;
    }
  }

  filteredMetrics.sort((a, b) => {
    const da = a.workout.dateKey;
    const db = b.workout.dateKey;
    return da < db ? -1 : da > db ? 1 : 0;
  });

  let totalSets = 0;
  let totalVolumeKg = 0;
  let totalDurationMinutes = 0;
  let totalPRs = 0;
  const filtered: WorkoutRecord[] = new Array(filteredMetrics.length);
  const bars: StatsBarPoint[] = new Array(filteredMetrics.length);

  for (let i = 0; i < filteredMetrics.length; i++) {
    const m = filteredMetrics[i]!;
    const w = m.workout;
    filtered[i] = w;
    totalSets += m.workingSets;
    totalVolumeKg += m.volumeKg;
    totalDurationMinutes += m.durationMinutes;
    totalPRs += m.prCount;
    const label =
      m.dayNum !== null
        ? `${WEEKDAY_SUN_SHORT[(((m.dayNum + 4) % 7) + 7) % 7]}, ${MONTH_SHORT[m.month - 1]}\u00A0${m.day}`
        : formatDateShort(w.dateKey);
    bars[i] = {
      id: w.id,
      dateKey: w.dateKey,
      label,
      volumeKg: Math.round(m.volumeKg),
      sets: m.workingSets,
      workoutName: w.name,
    };
  }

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

  return {
    range,
    sessionCount: filtered.length,
    totalSets,
    totalVolumeKg: Math.round(totalVolumeKg),
    totalDurationMinutes: Math.round(totalDurationMinutes),
    totalPRs,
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
