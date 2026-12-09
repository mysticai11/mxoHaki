/**
 * HAKI Progressive Day-1 Consistency Grid Engine — 100% Pure TypeScript
 *
 * Ensures brand-new users start from Day 1 on the Monday of their first active week
 * in a clean 4-week forward block (`Wk 1 -> Wk 4`), growing week-by-week (`5 -> 16 wks`)
 * into a rolling 16-week matrix as real training history accumulates.
 */

import {
  addDaysToDateKey,
  getIsoWeekStartKey,
  hasCompletedWorkingSets,
} from '../analytics';
import {
  formatChartDate,
  formatSessionCount,
  formatWeeklyFrequency,
  parseDateKeyParts,
} from '../formatters';
import type { WorkoutRecord } from '../types';

export type ConsistencyCellState = 'logged' | 'missed' | 'future' | 'pre_journey';

export interface ConsistencyCell {
  readonly dateKey: string;
  readonly count: number;
  readonly isToday: boolean;
  readonly isFuture: boolean;
  readonly isBeforeJourney: boolean;
  readonly state: ConsistencyCellState;
}

export interface ConsistencyWeekColumn {
  readonly weekIndex: number;
  readonly weekStartKey: string;
  readonly label: string;
  readonly cells: readonly ConsistencyCell[];
}

export interface ConsistencyGridModel {
  readonly journeyStartDate: string;
  readonly gridStartDate: string;
  readonly todayKey: string;
  readonly windowWeeks: number;
  readonly elapsedDays: number;
  readonly elapsedWeeks: number;
  readonly totalSessionsInWindow: number;
  readonly averageSessionsPerWeek: number;
  readonly subtitle: string;
  readonly accessibilityLabel: string;
  readonly weeks: readonly ConsistencyWeekColumn[];
  readonly cells: readonly ConsistencyCell[];
}

const MS_PER_DAY = 86_400_000;
const MIN_WINDOW_WEEKS = 4;
const MAX_WINDOW_WEEKS = 16;

function normalizeLocalDateKey(
  input: string | null | undefined,
  fallbackDateKey: string
): string {
  if (!input || typeof input !== 'string') return fallbackDateKey;
  const trimmed = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) && parseDateKeyParts(trimmed)) {
    return trimmed;
  }
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return fallbackDateKey;
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDateKeysDays(startKey: string, endKey: string): number {
  const s = parseDateKeyParts(startKey);
  const e = parseDateKeyParts(endKey);
  if (!s || !e) return 0;
  const startUtc = Date.UTC(s.year, s.month - 1, s.day);
  const endUtc = Date.UTC(e.year, e.month - 1, e.day);
  return Math.round((endUtc - startUtc) / MS_PER_DAY);
}

/**
 * Builds the Day-1-aware progressive Consistency Grid model for `Today`.
 */
export function buildConsistencyGridModel(params: {
  readonly workouts: readonly WorkoutRecord[];
  readonly todayKey: string;
  readonly installedOrCreatedAt?: string | null;
}): ConsistencyGridModel {
  const { workouts, todayKey, installedOrCreatedAt } = params;

  const workoutCountByDate = new Map<string, number>();
  let earliestWorkoutDate: string | null = null;

  for (const workout of workouts) {
    if (!hasCompletedWorkingSets(workout)) continue;
    if (!parseDateKeyParts(workout.dateKey)) continue;
    workoutCountByDate.set(
      workout.dateKey,
      (workoutCountByDate.get(workout.dateKey) ?? 0) + 1
    );
    if (!earliestWorkoutDate || workout.dateKey < earliestWorkoutDate) {
      earliestWorkoutDate = workout.dateKey;
    }
  }

  const anchorInstallDate = normalizeLocalDateKey(installedOrCreatedAt, todayKey);
  const rawStartDate =
    earliestWorkoutDate && earliestWorkoutDate < anchorInstallDate
      ? earliestWorkoutDate
      : anchorInstallDate;
  const journeyStartDate = rawStartDate > todayKey ? todayKey : rawStartDate;

  const firstWeekMonday = getIsoWeekStartKey(journeyStartDate);
  const todayWeekMonday = getIsoWeekStartKey(todayKey);

  const elapsedWeeks = Math.max(
    1,
    Math.floor(Math.max(0, diffDateKeysDays(firstWeekMonday, todayWeekMonday)) / 7) + 1
  );
  const isRollingMax = elapsedWeeks > MAX_WINDOW_WEEKS;
  const windowWeeks =
    elapsedWeeks <= MIN_WINDOW_WEEKS
      ? MIN_WINDOW_WEEKS
      : Math.min(MAX_WINDOW_WEEKS, elapsedWeeks);

  const gridStartDate = isRollingMax
    ? addDaysToDateKey(todayWeekMonday, -(MAX_WINDOW_WEEKS - 1) * 7)
    : firstWeekMonday;

  const weeks: ConsistencyWeekColumn[] = [];
  const allCells: ConsistencyCell[] = [];
  let totalSessionsInWindow = 0;

  for (let weekIndex = 0; weekIndex < windowWeeks; weekIndex += 1) {
    const weekStartKey = addDaysToDateKey(gridStartDate, weekIndex * 7);
    const weekCells: ConsistencyCell[] = [];

    for (let dayOffset = 0; dayOffset < 7; dayOffset += 1) {
      const dateKey = addDaysToDateKey(weekStartKey, dayOffset);
      const count = workoutCountByDate.get(dateKey) ?? 0;
      const isToday = dateKey === todayKey;
      const isFuture = dateKey > todayKey;
      const isBeforeJourney = dateKey < journeyStartDate;

      let state: ConsistencyCellState;
      if (count > 0) {
        state = 'logged';
      } else if (isFuture) {
        state = 'future';
      } else if (isBeforeJourney) {
        state = 'pre_journey';
      } else {
        state = 'missed';
      }

      if (!isFuture) {
        totalSessionsInWindow += count;
      }

      const cell: ConsistencyCell = {
        dateKey,
        count,
        isToday,
        isFuture,
        isBeforeJourney,
        state,
      };
      weekCells.push(cell);
      allCells.push(cell);
    }

    weeks.push({
      weekIndex,
      weekStartKey,
      label: isRollingMax ? formatChartDate(weekStartKey) : `Wk ${weekIndex + 1}`,
      cells: weekCells,
    });
  }

  const elapsedDays = Math.max(1, diffDateKeysDays(journeyStartDate, todayKey) + 1);
  const effectiveElapsedDays = isRollingMax
    ? Math.min(
        MAX_WINDOW_WEEKS * 7,
        Math.max(1, diffDateKeysDays(gridStartDate, todayKey) + 1)
      )
    : elapsedDays;

  const weeksSinceStart = Math.max(1, effectiveElapsedDays / 7);
  const averageSessionsPerWeek =
    Math.round((totalSessionsInWindow / weeksSinceStart) * 10) / 10;

  let subtitle: string;
  if (elapsedDays === 1) {
    subtitle = `${formatSessionCount(totalSessionsInWindow)} · Day 1`;
  } else if (elapsedDays < 7) {
    subtitle = `${formatSessionCount(totalSessionsInWindow)} · Week 1`;
  } else if (isRollingMax) {
    subtitle = `${formatSessionCount(totalSessionsInWindow)} · ${formatWeeklyFrequency(averageSessionsPerWeek)} · Last 16 wks`;
  } else {
    subtitle = `${formatSessionCount(totalSessionsInWindow)} · ${formatWeeklyFrequency(averageSessionsPerWeek)} · Since ${formatChartDate(journeyStartDate)}`;
  }

  const accessibilityLabel = isRollingMax
    ? `${formatSessionCount(totalSessionsInWindow)} completed in the last 16 weeks`
    : `${formatSessionCount(totalSessionsInWindow)} completed since ${formatChartDate(journeyStartDate)}`;

  return {
    journeyStartDate,
    gridStartDate,
    todayKey,
    windowWeeks,
    elapsedDays,
    elapsedWeeks,
    totalSessionsInWindow,
    averageSessionsPerWeek,
    subtitle,
    accessibilityLabel,
    weeks,
    cells: allCells,
  };
}
