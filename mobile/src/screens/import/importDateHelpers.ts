/**
 * HAKI Smart Text Import — Pure Date Selection & Per-Session Date Override Helpers
 *
 * 100% Pure TypeScript (zero React Native / DOM imports) so both `SmartTextImportScreen`
 * and Node unit tests share identical date clamping and duplicate re-evaluation logic.
 */

import { textImport } from '../../domain';
import type { ParsedSession } from '../../domain/textImport';
import type { ExerciseDefinition, WorkoutRecord } from '../../domain/types';

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const SHORT_MONTHS = [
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
const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function parseDateKeyParts(dateKey: string): {
  readonly year: number;
  readonly month0: number;
  readonly day: number;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) {
    const now = new Date();
    return { year: now.getFullYear(), month0: now.getMonth(), day: now.getDate() };
  }
  const year = Number(match[1]);
  const month0 = Math.max(0, Math.min(11, Number(match[2]) - 1));
  const day = Math.max(1, Math.min(31, Number(match[3])));
  return { year, month0, day };
}

export function formatDateKeyParts(year: number, month0: number, day: number): string {
  const d = new Date(year, month0, day, 12, 0, 0);
  const yyyy = String(d.getFullYear()).padStart(4, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function isDateKeyAfter(dateKey: string, maxDateKey: string): boolean {
  return dateKey.localeCompare(maxDateKey) > 0;
}

export function clampDateKey(dateKey: string, maxDateKey: string): string {
  return isDateKeyAfter(dateKey, maxDateKey) ? maxDateKey : dateKey;
}

export function shiftDateKey(
  dateKey: string,
  deltaDays: number,
  maxDateKey?: string
): string {
  const { year, month0, day } = parseDateKeyParts(dateKey);
  const shifted = formatDateKeyParts(year, month0, day + deltaDays);
  return maxDateKey ? clampDateKey(shifted, maxDateKey) : shifted;
}

export function formatImportDateLabel(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return 'Today';
  const yesterdayKey = shiftDateKey(todayKey, -1);
  if (dateKey === yesterdayKey) return 'Yesterday';
  const { year, month0, day } = parseDateKeyParts(dateKey);
  const todayYear = parseDateKeyParts(todayKey).year;
  const d = new Date(year, month0, day, 12, 0, 0);
  const dow = SHORT_WEEKDAYS[d.getDay()] ?? '';
  const mon = SHORT_MONTHS[d.getMonth()] ?? '';
  if (year !== todayYear) {
    return `${mon} ${day}, ${year}`;
  }
  return `${dow}, ${mon} ${day}`;
}

export function formatCalendarMonthHeading(year: number, month0: number): string {
  return `${LONG_MONTHS[month0] ?? 'Month'} ${year}`;
}

/**
 * Updates a single ParsedSession's `dateKey` (clamped to `<= todayKey`) and re-runs
 * duplicate detection for that session against existing profile workouts.
 */
export function overrideSessionDateAndRecheck(params: {
  readonly sessions: readonly ParsedSession[];
  readonly sessionId: string;
  readonly nextDateKey: string;
  readonly todayKey: string;
  readonly existingWorkouts: readonly WorkoutRecord[];
  readonly customExercises: readonly ExerciseDefinition[];
}): ParsedSession[] {
  const safeDateKey = clampDateKey(params.nextDateKey, params.todayKey);
  return params.sessions.map((session) => {
    if (session.id !== params.sessionId) return session;
    const updated: ParsedSession = { ...session, dateKey: safeDateKey };
    const [rechecked] = textImport.flagDuplicateSessions(
      [updated],
      params.existingWorkouts,
      params.customExercises
    );
    return rechecked ?? updated;
  });
}
