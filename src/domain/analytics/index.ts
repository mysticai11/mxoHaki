/**
 * HAKIV2 Pure Analytics Engine — 100% Pure TypeScript
 *
 * Fixes Every Phase 0 Audit Defect:
 * 1. `computeE1RM` strictly capped at 1 <= reps <= 10 (returns null above 10 reps).
 * 2. Warm-up sets (`setType === 'warmup'`) excluded from working sets, volume, PRs, E1RM, and `hasCompletedWorkingSets`.
 * 3. Single canonical `getTopMuscles(workout, limit)` across all surfaces (working sets -> tonnage -> CANONICAL_MUSCLE_ORDER).
 * 4. `getMonthlyTotals(workouts)` ALWAYS includes ALL completed workouts in each calendar month (never slices out latest).
 * 5. `getCalendarMonthRecap(workouts, monthPrefix)` enforces strict calendar month (`DEC-2`).
 * 6. `computeWeeklySplitStreak(workouts, targetDaysPerWeek, anchorDateKey)` implements `DEC-1`.
 * 7. Zero nutrition / calorie copy (`"150-200 kcal a day"` completely removed).
 */

import { CANONICAL_MUSCLE_ORDER, CANONICAL_MUSCLE_RANK, getExerciseById, normalizeExerciseName } from '../exercises/catalog';
import { formatMonthYear, parseDateKeyParts } from '../formatters';
import type {
  CanonicalMuscleId,
  ExerciseDefinition,
  MuscleId,
  WeightEntry,
  WeightGoal,
  WorkoutExercise,
  WorkoutRecord,
  WorkoutSet,
} from '../types';

export const MAX_E1RM_REPS = 10;

export function isWorkingSet(set: WorkoutSet | null | undefined): boolean {
  return Boolean(set && set.isCompleted && set.setType !== 'warmup');
}

export function hasCompletedWorkingSets(workout: WorkoutRecord | null | undefined): boolean {
  if (!workout || !Array.isArray(workout.exercises)) return false;
  return workout.exercises.some((ex) => (ex.sets ?? []).some(isWorkingSet));
}

export function getWorkingSetsCount(workout: WorkoutRecord | null | undefined): number {
  if (!workout || !Array.isArray(workout.exercises)) return 0;
  let total = 0;
  for (const ex of workout.exercises) {
    for (const s of ex.sets ?? []) {
      if (isWorkingSet(s)) total += 1;
    }
  }
  return total;
}

/**
 * Epley Estimated 1RM with strict 1 <= reps <= 10 guardrail.
 * Sets above 10 reps return `null` so high-rep isolation sets never distort strength trends or PRs.
 */
export function computeE1RM(weightKg: number | null | undefined, reps: number | null | undefined): number | null {
  if (weightKg === null || weightKg === undefined || reps === null || reps === undefined) return null;
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps)) return null;
  if (weightKg <= 0 || reps <= 0 || reps > MAX_E1RM_REPS) return null;
  if (reps === 1) return Math.round(weightKg * 100) / 100;
  return Math.round(weightKg * (1 + reps / 30) * 100) / 100;
}

/**
 * Exact set tonnage in kg. Warm-ups and incomplete sets always contribute 0.
 */
export function getSetTonnageKg(set: WorkoutSet): number {
  if (!isWorkingSet(set)) return 0;
  const w = set.weightKg ?? 0;
  const r = set.reps ?? 0;
  if (!Number.isFinite(w) || !Number.isFinite(r) || w <= 0 || r <= 0) return 0;
  return w * r;
}

/**
 * Exact unrounded workout tonnage in kg (summed cleanly before any presentation rounding).
 */
export function computeWorkoutVolumeKgRaw(workout: WorkoutRecord | null | undefined): number {
  if (!workout || !Array.isArray(workout.exercises)) return 0;
  let total = 0;
  for (const ex of workout.exercises) {
    for (const s of ex.sets ?? []) {
      total += getSetTonnageKg(s);
    }
  }
  return total;
}

export function computeWorkoutVolumeKg(workout: WorkoutRecord | null | undefined): number {
  return Math.round(computeWorkoutVolumeKgRaw(workout) * 100) / 100;
}

export interface RankedMuscle {
  readonly id: CanonicalMuscleId;
  readonly workingSets: number;
  readonly tonnageKg: number;
}

/**
 * Single canonical muscle ranking across Today, History, Detail, Share Poster, and Recap.
 * Sort priority:
 *   1. Completed primary working sets DESC
 *   2. Effective primary tonnage (kg) DESC
 *   3. CANONICAL_MUSCLE_ORDER ASC (deterministic tie-break)
 */
export function rankWorkoutMuscles(
  exercises: readonly WorkoutExercise[],
  customExercises: readonly ExerciseDefinition[] = []
): RankedMuscle[] {
  const map = new Map<CanonicalMuscleId, { workingSets: number; tonnageKg: number }>();

  for (const ex of exercises) {
    const muscle: MuscleId =
      ex.primaryMuscle ??
      getExerciseById(ex.exerciseId || ex.name, customExercises)?.primaryMuscle ??
      'other';
    if (muscle === 'other') continue;

    let workingSets = 0;
    let tonnageKg = 0;
    for (const s of ex.sets ?? []) {
      if (!isWorkingSet(s)) continue;
      workingSets += 1;
      tonnageKg += getSetTonnageKg(s);
    }
    if (workingSets === 0) continue;

    const prev = map.get(muscle);
    if (prev) {
      prev.workingSets += workingSets;
      prev.tonnageKg += tonnageKg;
    } else {
      map.set(muscle, { workingSets, tonnageKg });
    }
  }

  return Array.from(map.entries())
    .map(([id, stats]) => ({
      id,
      workingSets: stats.workingSets,
      tonnageKg: Math.round(stats.tonnageKg * 100) / 100,
    }))
    .sort(
      (a, b) =>
        b.workingSets - a.workingSets ||
        b.tonnageKg - a.tonnageKg ||
        CANONICAL_MUSCLE_RANK[a.id] - CANONICAL_MUSCLE_RANK[b.id]
    );
}

export function getTopMuscles(
  workoutOrExercises: WorkoutRecord | readonly WorkoutExercise[],
  limit = 3,
  customExercises: readonly ExerciseDefinition[] = []
): CanonicalMuscleId[] {
  const exercises = Array.isArray(workoutOrExercises)
    ? workoutOrExercises
    : (workoutOrExercises as WorkoutRecord).exercises ?? [];
  return rankWorkoutMuscles(exercises, customExercises)
    .slice(0, Math.max(0, limit))
    .map((m) => m.id);
}

export interface MonthlyRollup {
  readonly monthKey: string; // YYYY-MM
  readonly label: string;
  readonly sessionCount: number;
  readonly workingSets: number;
  readonly totalVolumeKg: number;
  readonly workouts: readonly WorkoutRecord[];
}

/**
 * Canonical monthly rollup aggregation.
 * ALWAYS includes ALL completed workouts in each calendar month (including the latest session).
 * Sums exact raw float tonnage across all sessions before rounding once per month.
 */
export function getMonthlyTotals(workouts: readonly WorkoutRecord[]): MonthlyRollup[] {
  const completed = workouts
    .filter(hasCompletedWorkingSets)
    .slice()
    .sort(
      (a, b) =>
        b.dateKey.localeCompare(a.dateKey) ||
        (b.endTime ?? b.startTime ?? '').localeCompare(a.endTime ?? a.startTime ?? '')
    );

  const buckets = new Map<
    string,
    { label: string; workingSets: number; rawVolumeKg: number; workouts: WorkoutRecord[] }
  >();

  for (const w of completed) {
    const monthKey = /^\d{4}-\d{2}/.test(w.dateKey) ? w.dateKey.slice(0, 7) : 'other';
    let bucket = buckets.get(monthKey);
    if (!bucket) {
      bucket = {
        label: monthKey === 'other' ? 'Earlier' : formatMonthYear(monthKey),
        workingSets: 0,
        rawVolumeKg: 0,
        workouts: [],
      };
      buckets.set(monthKey, bucket);
    }
    bucket.workouts.push(w);
    bucket.workingSets += getWorkingSetsCount(w);
    bucket.rawVolumeKg += computeWorkoutVolumeKgRaw(w);
  }

  return Array.from(buckets.entries()).map(([monthKey, b]) => ({
    monthKey,
    label: b.label,
    sessionCount: b.workouts.length,
    workingSets: b.workingSets,
    totalVolumeKg: Math.round(b.rawVolumeKg * 100) / 100,
    workouts: b.workouts,
  }));
}

export interface CalendarMonthRecap {
  readonly monthPrefix: string; // YYYY-MM
  readonly label: string;
  readonly daysInMonth: number;
  readonly sessionCount: number;
  readonly activeDays: number;
  readonly totalWorkingSets: number;
  readonly totalVolumeKg: number;
  readonly totalDurationMinutes: number;
  readonly totalPRs: number;
  readonly topMuscles: readonly RankedMuscle[];
  readonly workouts: readonly WorkoutRecord[];
}

export function getDaysInCalendarMonth(monthPrefix: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(monthPrefix);
  if (!match) return 30;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Strict calendar month recap (`DEC-2`).
 */
export function getCalendarMonthRecap(
  workouts: readonly WorkoutRecord[],
  monthPrefix: string,
  customExercises: readonly ExerciseDefinition[] = []
): CalendarMonthRecap {
  const inMonth = workouts
    .filter((w) => hasCompletedWorkingSets(w) && w.dateKey.startsWith(monthPrefix))
    .slice()
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || (a.startTime ?? '').localeCompare(b.startTime ?? ''));

  const activeDaySet = new Set<string>();
  const allExercises: WorkoutExercise[] = [];
  let totalWorkingSets = 0;
  let rawVolumeKg = 0;
  let totalDurationMinutes = 0;
  let totalPRs = 0;

  for (const w of inMonth) {
    activeDaySet.add(w.dateKey);
    totalDurationMinutes += Math.max(0, Number(w.durationMinutes) || 0);
    for (const ex of w.exercises) {
      allExercises.push(ex);
      for (const s of ex.sets) {
        if (!isWorkingSet(s)) continue;
        totalWorkingSets += 1;
        rawVolumeKg += getSetTonnageKg(s);
        if (s.isPR) totalPRs += 1;
      }
    }
  }

  return {
    monthPrefix,
    label: formatMonthYear(monthPrefix),
    daysInMonth: getDaysInCalendarMonth(monthPrefix),
    sessionCount: inMonth.length,
    activeDays: activeDaySet.size,
    totalWorkingSets,
    totalVolumeKg: Math.round(rawVolumeKg * 100) / 100,
    totalDurationMinutes,
    totalPRs,
    topMuscles: rankWorkoutMuscles(allExercises, customExercises).slice(0, 3),
    workouts: inMonth,
  };
}

/**
 * Returns the ISO week Monday dateKey (YYYY-MM-DD) for a given local dateKey.
 */
export function getIsoWeekStartKey(dateKey: string): string {
  const parts = parseDateKeyParts(dateKey);
  if (!parts) return dateKey;
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0));
  const dow = dt.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMonday = dow === 0 ? -6 : 1 - dow;
  dt.setUTCDate(dt.getUTCDate() + offsetToMonday);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const parts = parseDateKeyParts(dateKey);
  if (!parts) return dateKey;
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays, 12, 0, 0));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface WeeklySplitStreak {
  readonly currentStreakWeeks: number;
  readonly currentWeekCompletedDays: number;
  readonly targetDaysPerWeek: number;
  readonly currentWeekMet: boolean;
}

/**
 * Weekly split-target streak (`DEC-1`, e.g. 3/3/wk).
 * Counts consecutive completed ISO weeks (Mon–Sun) where distinct training days >= targetDaysPerWeek.
 * If the current in-progress week already meets the target, it is included in the streak;
 * otherwise, the streak counts back from the immediately preceding completed week (no mid-week false break).
 */
export function computeWeeklySplitStreak(
  workouts: readonly WorkoutRecord[],
  targetDaysPerWeek: number,
  anchorDateKey: string
): WeeklySplitStreak {
  const target = Math.max(1, Math.floor(targetDaysPerWeek || 3));
  const daysByWeek = new Map<string, Set<string>>();

  for (const w of workouts) {
    if (!hasCompletedWorkingSets(w) || !parseDateKeyParts(w.dateKey)) continue;
    const wkStart = getIsoWeekStartKey(w.dateKey);
    let set = daysByWeek.get(wkStart);
    if (!set) {
      set = new Set<string>();
      daysByWeek.set(wkStart, set);
    }
    set.add(w.dateKey);
  }

  const currentWeekStart = getIsoWeekStartKey(anchorDateKey);
  const currentWeekCompletedDays = daysByWeek.get(currentWeekStart)?.size ?? 0;
  const currentWeekMet = currentWeekCompletedDays >= target;

  let streak = currentWeekMet ? 1 : 0;
  let cursor = addDaysToDateKey(currentWeekStart, -7);

  // Walk backwards week by week (bounded at 520 weeks = 10 years)
  for (let i = 0; i < 520; i++) {
    const count = daysByWeek.get(cursor)?.size ?? 0;
    if (count >= target) {
      streak += 1;
      cursor = addDaysToDateKey(cursor, -7);
    } else {
      break;
    }
  }

  return {
    currentStreakWeeks: streak,
    currentWeekCompletedDays,
    targetDaysPerWeek: target,
    currentWeekMet,
  };
}

export interface ExerciseHistoryPoint {
  readonly workoutId: string;
  readonly workoutName: string;
  readonly dateKey: string;
  readonly bestE1rmKg: number | null;
  readonly topWeightKg: number;
  readonly topReps: number;
  readonly volumeKg: number;
  readonly workingSetsCount: number;
  readonly sets: readonly WorkoutSet[];
}

export function matchesExerciseKey(
  ex: WorkoutExercise,
  targetIdOrName: string,
  customExercises: readonly ExerciseDefinition[]
): boolean {
  const targetCat = getExerciseById(targetIdOrName, customExercises);
  const exCat = getExerciseById(ex.exerciseId || ex.name, customExercises);
  if (targetCat && exCat && targetCat.id === exCat.id) return true;
  if (ex.exerciseId === targetIdOrName) return true;
  return normalizeExerciseName(ex.name) === normalizeExerciseName(targetIdOrName);
}

export function getExerciseHistorySeries(
  workouts: readonly WorkoutRecord[],
  exerciseIdOrName: string,
  customExercises: readonly ExerciseDefinition[] = []
): ExerciseHistoryPoint[] {
  const series: ExerciseHistoryPoint[] = [];

  for (const w of workouts) {
    for (const ex of w.exercises) {
      if (!matchesExerciseKey(ex, exerciseIdOrName, customExercises)) continue;
      const workingSets = ex.sets.filter(isWorkingSet);
      if (workingSets.length === 0) continue;

      let bestE1rmKg: number | null = null;
      let topWeightKg = 0;
      let topReps = 0;
      let volumeKg = 0;

      for (const s of workingSets) {
        const wKg = s.weightKg ?? 0;
        const reps = s.reps ?? 0;
        volumeKg += getSetTonnageKg(s);
        const e1rm = computeE1RM(wKg, reps);
        if (e1rm !== null && (bestE1rmKg === null || e1rm > bestE1rmKg)) {
          bestE1rmKg = e1rm;
        }
        if (wKg > topWeightKg || (wKg === topWeightKg && reps > topReps)) {
          topWeightKg = wKg;
          topReps = reps;
        }
      }

      series.push({
        workoutId: w.id,
        workoutName: w.name,
        dateKey: w.dateKey,
        bestE1rmKg,
        topWeightKg,
        topReps,
        volumeKg: Math.round(volumeKg * 100) / 100,
        workingSetsCount: workingSets.length,
        sets: workingSets,
      });
    }
  }

  return series.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

export interface ExercisePRRecords {
  readonly bestE1rm: { readonly e1rmKg: number; readonly weightKg: number; readonly reps: number; readonly dateKey: string } | null;
  readonly heaviest: { readonly weightKg: number; readonly reps: number; readonly dateKey: string } | null;
  readonly bestAtLeast5Reps: { readonly weightKg: number; readonly reps: number; readonly dateKey: string } | null;
  readonly bestAtLeast8Reps: { readonly weightKg: number; readonly reps: number; readonly dateKey: string } | null;
  readonly bestAtLeast10Reps: { readonly weightKg: number; readonly reps: number; readonly dateKey: string } | null;
  readonly bestRepsBW: { readonly reps: number; readonly dateKey: string } | null;
  readonly bestSessionVolume: { readonly volumeKg: number; readonly dateKey: string } | null;
}

export function computeExercisePRRecords(
  workouts: readonly WorkoutRecord[],
  exerciseIdOrName: string,
  customExercises: readonly ExerciseDefinition[] = []
): ExercisePRRecords {
  const history = getExerciseHistorySeries(workouts, exerciseIdOrName, customExercises);

  let bestE1rm: ExercisePRRecords['bestE1rm'] = null;
  let heaviest: ExercisePRRecords['heaviest'] = null;
  let bestAtLeast5Reps: ExercisePRRecords['bestAtLeast5Reps'] = null;
  let bestAtLeast8Reps: ExercisePRRecords['bestAtLeast8Reps'] = null;
  let bestAtLeast10Reps: ExercisePRRecords['bestAtLeast10Reps'] = null;
  let bestRepsBW: ExercisePRRecords['bestRepsBW'] = null;
  let bestSessionVolume: ExercisePRRecords['bestSessionVolume'] = null;

  for (const point of history) {
    if (point.volumeKg > 0 && (!bestSessionVolume || point.volumeKg > bestSessionVolume.volumeKg)) {
      bestSessionVolume = { volumeKg: point.volumeKg, dateKey: point.dateKey };
    }

    for (const s of point.sets) {
      const wKg = s.weightKg ?? 0;
      const reps = s.reps ?? 0;
      if (reps <= 0) continue;

      if (wKg <= 0) {
        if (!bestRepsBW || reps > bestRepsBW.reps) {
          bestRepsBW = { reps, dateKey: point.dateKey };
        }
        continue;
      }

      const e1rm = computeE1RM(wKg, reps);
      if (e1rm !== null && (!bestE1rm || e1rm > bestE1rm.e1rmKg)) {
        bestE1rm = { e1rmKg: e1rm, weightKg: wKg, reps, dateKey: point.dateKey };
      }
      if (!heaviest || wKg > heaviest.weightKg || (wKg === heaviest.weightKg && reps > heaviest.reps)) {
        heaviest = { weightKg: wKg, reps, dateKey: point.dateKey };
      }
      if (
        reps >= 5 &&
        (!bestAtLeast5Reps || wKg > bestAtLeast5Reps.weightKg || (wKg === bestAtLeast5Reps.weightKg && reps > bestAtLeast5Reps.reps))
      ) {
        bestAtLeast5Reps = { weightKg: wKg, reps, dateKey: point.dateKey };
      }
      if (
        reps >= 8 &&
        (!bestAtLeast8Reps || wKg > bestAtLeast8Reps.weightKg || (wKg === bestAtLeast8Reps.weightKg && reps > bestAtLeast8Reps.reps))
      ) {
        bestAtLeast8Reps = { weightKg: wKg, reps, dateKey: point.dateKey };
      }
      if (
        reps >= 10 &&
        (!bestAtLeast10Reps || wKg > bestAtLeast10Reps.weightKg || (wKg === bestAtLeast10Reps.weightKg && reps > bestAtLeast10Reps.reps))
      ) {
        bestAtLeast10Reps = { weightKg: wKg, reps, dateKey: point.dateKey };
      }
    }
  }

  return {
    bestE1rm,
    heaviest,
    bestAtLeast5Reps,
    bestAtLeast8Reps,
    bestAtLeast10Reps,
    bestRepsBW,
    bestSessionVolume,
  };
}

export function parseRepRange(repStr: string | null | undefined): { min: number; max: number } {
  const s = String(repStr ?? '').trim();
  const range = /^(\d+)\s*[-–]\s*(\d+)/.exec(s);
  if (range) {
    const min = Math.max(1, Number(range[1]));
    const max = Math.max(min, Number(range[2]));
    return { min, max };
  }
  const single = /^(\d+)/.exec(s);
  if (single) {
    const n = Math.max(1, Number(single[1]));
    return { min: n, max: n };
  }
  return { min: 8, max: 12 };
}

export interface ProgressionSuggestion {
  readonly action: 'add_weight' | 'add_reps' | 'hold';
  readonly weightKg: number;
  readonly reps: number;
  readonly rationale: string;
}

export function suggestNextProgression(
  lastWorkingSets: readonly WorkoutSet[],
  targetRepsStr: string,
  incrementKg = 2.5
): ProgressionSuggestion | null {
  const working = lastWorkingSets.filter(isWorkingSet);
  if (working.length === 0) return null;

  const { min, max } = parseRepRange(targetRepsStr);
  const topSet = working.reduce((best, cur) =>
    (cur.weightKg ?? 0) > (best.weightKg ?? 0) ||
    ((cur.weightKg ?? 0) === (best.weightKg ?? 0) && cur.reps > best.reps)
      ? cur
      : best
  );

  const baseWeight = topSet.weightKg ?? 0;
  const allHitMax = working.every((s) => s.reps >= max);
  const anyBelowMin = working.some((s) => s.reps < min);

  if (allHitMax && baseWeight > 0) {
    const nextWeight = Math.round((baseWeight + incrementKg) * 100) / 100;
    return {
      action: 'add_weight',
      weightKg: nextWeight,
      reps: min,
      rationale: 'Hit top of rep range across all working sets — add load and reset to lower rep target.',
    };
  }

  if (anyBelowMin) {
    return {
      action: 'hold',
      weightKg: baseWeight,
      reps: Math.min(max, topSet.reps + 1),
      rationale: 'Consolidate current load until all working sets clear the minimum rep target.',
    };
  }

  return {
    action: 'add_reps',
    weightKg: baseWeight,
    reps: Math.min(max, topSet.reps + 1),
    rationale: 'Keep current load and aim for +1 rep.',
  };
}

export interface PeriodAnalytics {
  readonly days: number;
  readonly activeSpanWeeks: number;
  readonly sessions: number;
  readonly workingSets: number;
  readonly volumeKg: number;
  readonly previousVolumeKg: number;
  readonly volumeDeltaPct: number | null;
  readonly muscleSets: Record<CanonicalMuscleId, number>;
}

export function computePeriodAnalytics(
  workouts: readonly WorkoutRecord[],
  days: number,
  anchorDateKey: string,
  customExercises: readonly ExerciseDefinition[] = []
): PeriodAnalytics {
  const safeDays = Math.max(1, Math.floor(days));
  const currentStart = addDaysToDateKey(anchorDateKey, -(safeDays - 1));
  const prevEnd = addDaysToDateKey(currentStart, -1);
  const prevStart = addDaysToDateKey(prevEnd, -(safeDays - 1));

  const muscleSets = {} as Record<CanonicalMuscleId, number>;
  for (const m of CANONICAL_MUSCLE_ORDER) {
    muscleSets[m] = 0;
  }

  let sessions = 0;
  let workingSets = 0;
  let currentRawVol = 0;
  let prevRawVol = 0;
  let earliestWindowDateKey: string | null = null;

  for (const w of workouts) {
    if (!hasCompletedWorkingSets(w)) continue;
    if (w.dateKey >= currentStart && w.dateKey <= anchorDateKey) {
      sessions += 1;
      if (earliestWindowDateKey === null || w.dateKey < earliestWindowDateKey) {
        earliestWindowDateKey = w.dateKey;
      }
      for (const ex of w.exercises) {
        const cat = getExerciseById(ex.exerciseId || ex.name, customExercises);
        const muscle = ex.primaryMuscle ?? cat?.primaryMuscle ?? 'other';
        for (const s of ex.sets) {
          if (!isWorkingSet(s)) continue;
          workingSets += 1;
          currentRawVol += getSetTonnageKg(s);
          if (muscle !== 'other') {
            muscleSets[muscle] += 1;
          }
        }
      }
    } else if (w.dateKey >= prevStart && w.dateKey <= prevEnd) {
      prevRawVol += computeWorkoutVolumeKgRaw(w);
    }
  }

  let activeSpanWeeks = Math.max(1, safeDays / 7);
  if (earliestWindowDateKey) {
    const pStart = parseDateKeyParts(earliestWindowDateKey);
    const pEnd = parseDateKeyParts(anchorDateKey);
    if (pStart && pEnd) {
      const spanDays = Math.max(
        1,
        Math.round(
          (Date.UTC(pEnd.year, pEnd.month - 1, pEnd.day) -
            Date.UTC(pStart.year, pStart.month - 1, pStart.day)) /
            86400000
        ) + 1
      );
      activeSpanWeeks = Math.max(1, Math.min(safeDays / 7, spanDays / 7));
    }
  } else {
    activeSpanWeeks = 1;
  }

  const volumeKg = Math.round(currentRawVol * 100) / 100;
  const previousVolumeKg = Math.round(prevRawVol * 100) / 100;
  const volumeDeltaPct =
    previousVolumeKg > 0
      ? Math.round(((volumeKg - previousVolumeKg) / previousVolumeKg) * 100)
      : null;

  return {
    days: safeDays,
    activeSpanWeeks: Math.round(activeSpanWeeks * 100) / 100,
    sessions,
    workingSets,
    volumeKg,
    previousVolumeKg,
    volumeDeltaPct,
    muscleSets,
  };
}

export interface PeriodDailyActivityBar {
  readonly dateKey: string;
  readonly workingSets: number;
  readonly volumeKg: number;
  readonly isActive: boolean;
}

export interface PeriodConsistencyReport {
  readonly windowDays: number;
  readonly activeDays: number;
  readonly expectedActiveDays: number;
  readonly consistencyPct: number;
  readonly dailyBars: readonly PeriodDailyActivityBar[];
}

/**
 * Computes window consistency % (active days vs expected target sessions) and exact per-day
 * activity bars anchored strictly to `anchorDateKey` (`7D / 30D / 90D`).
 */
export function computePeriodConsistencyAndDailyBars(
  workouts: readonly WorkoutRecord[],
  windowDays: number,
  anchorDateKey: string,
  targetDaysPerWeek = 3
): PeriodConsistencyReport {
  const safeDays = Math.max(1, Math.floor(windowDays));
  const safeTarget = Math.max(1, Math.min(7, targetDaysPerWeek || 3));
  const startKey = addDaysToDateKey(anchorDateKey, -(safeDays - 1));

  const dayMap = new Map<string, { workingSets: number; volumeKg: number }>();
  for (const w of workouts) {
    if (!hasCompletedWorkingSets(w) || w.dateKey < startKey || w.dateKey > anchorDateKey) continue;
    const prev = dayMap.get(w.dateKey) ?? { workingSets: 0, volumeKg: 0 };
    dayMap.set(w.dateKey, {
      workingSets: prev.workingSets + getWorkingSetsCount(w),
      volumeKg: prev.volumeKg + computeWorkoutVolumeKgRaw(w),
    });
  }

  const dailyBars: PeriodDailyActivityBar[] = [];
  for (let i = 0; i < safeDays; i++) {
    const dateKey = addDaysToDateKey(startKey, i);
    const agg = dayMap.get(dateKey);
    dailyBars.push({
      dateKey,
      workingSets: agg?.workingSets ?? 0,
      volumeKg: agg ? Math.round(agg.volumeKg * 100) / 100 : 0,
      isActive: Boolean(agg && agg.workingSets > 0),
    });
  }

  const activeDays = dayMap.size;
  const expectedActiveDays = Math.max(1, Math.round((safeDays / 7) * safeTarget));
  const consistencyPct = Math.min(100, Math.round((activeDays / expectedActiveDays) * 100));

  return {
    windowDays: safeDays,
    activeDays,
    expectedActiveDays,
    consistencyPct,
    dailyBars,
  };
}

export interface SmoothedWeightPoint {
  readonly dateKey: string;
  readonly rawKg: number;
  readonly smoothedKg: number;
}

export function compareWeightEntriesChrono(a: WeightEntry, b: WeightEntry): number {
  const dateCmp = a.dateKey.localeCompare(b.dateKey);
  if (dateCmp !== 0) return dateCmp;
  const createdCmp = (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
  if (createdCmp !== 0) return createdCmp;
  return a.id.localeCompare(b.id);
}

export function computeSmoothedWeightSeries(
  entries: readonly WeightEntry[],
  alpha = 0.25
): SmoothedWeightPoint[] {
  const sorted = entries
    .filter((e) => Number.isFinite(e.weightKg) && e.weightKg > 0 && Boolean(e.dateKey))
    .slice()
    .sort(compareWeightEntriesChrono);

  const result: SmoothedWeightPoint[] = [];
  let ema = 0;

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i]!;
    ema = i === 0 ? item.weightKg : alpha * item.weightKg + (1 - alpha) * ema;
    result.push({
      dateKey: item.dateKey,
      rawKg: Math.round(item.weightKg * 10) / 10,
      smoothedKg: Math.round(ema * 10) / 10,
    });
  }
  return result;
}

/**
 * Single Source of Truth for current bodyweight across Train, Log Your Weight, History,
 * Weight Trend, and Settings. Always resolves to the latest logged weigh-in (with createdAt
 * tie-breaking for multiple weigh-ins on the same day), falling back cleanly to profileBodyweightKg.
 */
export function resolveCanonicalBodyweightKg(
  entries: readonly WeightEntry[] | null | undefined,
  profileBodyweightKg?: number | null
): number | null {
  if (entries && entries.length > 0) {
    const valid = entries
      .filter((e) => Number.isFinite(e.weightKg) && e.weightKg > 0 && Boolean(e.dateKey))
      .slice()
      .sort(compareWeightEntriesChrono);
    const latest = valid[valid.length - 1];
    if (latest) return Math.round(latest.weightKg * 10) / 10;
  }
  if (typeof profileBodyweightKg === 'number' && Number.isFinite(profileBodyweightKg) && profileBodyweightKg > 0) {
    return Math.round(profileBodyweightKg * 10) / 10;
  }
  return null;
}

export interface BodyWeightProgress {
  readonly latestKg: number | null;
  readonly smoothedKg: number | null;
  readonly weeklyDeltaKg: number | null;
  readonly status: 'on_track' | 'slow' | 'fast' | 'insufficient_data';
  readonly summary: string;
}

/**
 * Strength-only bodyweight trend summary.
 * Strictly zero nutrition/calorie guidance (Phase 0 `"150-200 kcal a day"` completely stripped).
 */
export function computeBodyWeightProgress(
  entries: readonly WeightEntry[],
  goal: WeightGoal | null = null
): BodyWeightProgress {
  const series = computeSmoothedWeightSeries(entries);
  if (series.length === 0) {
    return {
      latestKg: null,
      smoothedKg: null,
      weeklyDeltaKg: null,
      status: 'insufficient_data',
      summary: 'Log weigh-ins to track your bodyweight trend.',
    };
  }

  const latest = series[series.length - 1]!;
  if (series.length < 2) {
    return {
      latestKg: latest.rawKg,
      smoothedKg: latest.smoothedKg,
      weeklyDeltaKg: null,
      status: 'insufficient_data',
      summary: 'Add more weigh-ins across the week to compute your trend rate.',
    };
  }

  const first = series[0]!;
  const p1 = parseDateKeyParts(first.dateKey);
  const p2 = parseDateKeyParts(latest.dateKey);
  const spanDays =
    p1 && p2
      ? Math.max(
          1,
          Math.round(
            (Date.UTC(p2.year, p2.month - 1, p2.day) - Date.UTC(p1.year, p1.month - 1, p1.day)) /
              86400000
          )
        )
      : 7;

  const weeklyDeltaKg = Math.round(((latest.smoothedKg - first.smoothedKg) / spanDays) * 7 * 100) / 100;

  if (!goal) {
    return {
      latestKg: latest.rawKg,
      smoothedKg: latest.smoothedKg,
      weeklyDeltaKg,
      status: 'on_track',
      summary: 'Trend steady based on smoothed weigh-in average.',
    };
  }

  if (goal.direction === 'gain') {
    if (weeklyDeltaKg < 0.05) {
      return {
        latestKg: latest.rawKg,
        smoothedKg: latest.smoothedKg,
        weeklyDeltaKg,
        status: 'slow',
        summary: 'Trend is flat relative to your target direction.',
      };
    }
    return {
      latestKg: latest.rawKg,
      smoothedKg: latest.smoothedKg,
      weeklyDeltaKg,
      status: 'on_track',
      summary: 'Bodyweight trend is moving steadily toward your target.',
    };
  }

  if (goal.direction === 'lose') {
    if (weeklyDeltaKg > -0.05) {
      return {
        latestKg: latest.rawKg,
        smoothedKg: latest.smoothedKg,
        weeklyDeltaKg,
        status: 'slow',
        summary: 'Trend is flat relative to your target direction.',
      };
    }
    return {
      latestKg: latest.rawKg,
      smoothedKg: latest.smoothedKg,
      weeklyDeltaKg,
      status: 'on_track',
      summary: 'Bodyweight trend is moving steadily toward your target.',
    };
  }

  return {
    latestKg: latest.rawKg,
    smoothedKg: latest.smoothedKg,
    weeklyDeltaKg,
    status: Math.abs(weeklyDeltaKg) <= 0.25 ? 'on_track' : 'fast',
    summary:
      Math.abs(weeklyDeltaKg) <= 0.25
        ? 'Bodyweight trend is holding steady near maintenance.'
        : 'Bodyweight trend shifted slightly from maintenance range.',
  };
}

export interface ExerciseSummaryIndexEntry {
  readonly exerciseKey: string;
  readonly bestE1rmKg: number | null;
  readonly sessionCount: number;
  readonly lastDateKey: string | null;
  readonly workingSetsCount: number;
}

/**
 * Single-pass O(total_sets) index over all workouts keyed by canonical catalog id (when
 * resolvable) and exact/normalized exercise key for instant lookup across large histories.
 */
export function buildExerciseSummaryIndex(
  workouts: readonly WorkoutRecord[],
  customExercises: readonly ExerciseDefinition[] = []
): ReadonlyMap<string, ExerciseSummaryIndexEntry> {
  const index = new Map<
    string,
    {
      bestE1rmKg: number | null;
      sessionCount: number;
      lastDateKey: string | null;
      workingSetsCount: number;
    }
  >();

  for (const w of workouts) {
    for (const ex of w.exercises) {
      let workingCount = 0;
      let sessionBestE1rm: number | null = null;
      for (const s of ex.sets) {
        if (!isWorkingSet(s)) continue;
        workingCount += 1;
        const e1rm = computeE1RM(s.weightKg ?? 0, s.reps ?? 0);
        if (e1rm !== null && (sessionBestE1rm === null || e1rm > sessionBestE1rm)) {
          sessionBestE1rm = e1rm;
        }
      }
      if (workingCount === 0) continue;

      const cat = getExerciseById(ex.exerciseId || ex.name, customExercises);
      const primaryKey = cat?.id ?? (ex.exerciseId || normalizeExerciseName(ex.name));
      const existing = index.get(primaryKey);
      if (existing) {
        existing.sessionCount += 1;
        existing.workingSetsCount += workingCount;
        if (sessionBestE1rm !== null && (existing.bestE1rmKg === null || sessionBestE1rm > existing.bestE1rmKg)) {
          existing.bestE1rmKg = sessionBestE1rm;
        }
        if (!existing.lastDateKey || w.dateKey > existing.lastDateKey) {
          existing.lastDateKey = w.dateKey;
        }
      } else {
        index.set(primaryKey, {
          bestE1rmKg: sessionBestE1rm,
          sessionCount: 1,
          lastDateKey: w.dateKey,
          workingSetsCount: workingCount,
        });
      }
    }
  }

  const out = new Map<string, ExerciseSummaryIndexEntry>();
  for (const [key, acc] of index.entries()) {
    out.set(key, {
      exerciseKey: key,
      bestE1rmKg: acc.bestE1rmKg,
      sessionCount: acc.sessionCount,
      lastDateKey: acc.lastDateKey,
      workingSetsCount: acc.workingSetsCount,
    });
  }
  return out;
}
