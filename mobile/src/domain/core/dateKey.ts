/**
 * Date-key (`YYYY-MM-DD`) arithmetic. Pure, timezone-free: every function works on calendar dates
 * only (UTC noon internally), so DST can never shift a result.
 */

import { addDaysToDateKey } from '../analytics';
import { parseDateKeyParts } from '../formatters';

export { addDaysToDateKey };

export function isValidDateKey(dateKey: string | null | undefined): dateKey is string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const p = parseDateKeyParts(dateKey);
  if (!p) return false;
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day, 12));
  return d.getUTCFullYear() === p.year && d.getUTCMonth() === p.month - 1 && d.getUTCDate() === p.day;
}

export function makeDateKey(year: number, month: number, day: number): string | null {
  const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isValidDateKey(key) ? key : null;
}

export function dateKeyToUtcDay(dateKey: string): number | null {
  const p = parseDateKeyParts(dateKey);
  if (!p) return null;
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day, 12) / 86_400_000);
}

/** Whole days from `fromKey` to `toKey` (positive when `toKey` is later). `NaN` on invalid input. */
export function diffDateKeys(fromKey: string, toKey: string): number {
  const a = dateKeyToUtcDay(fromKey);
  const b = dateKeyToUtcDay(toKey);
  if (a === null || b === null) return Number.NaN;
  return b - a;
}

/** 0 = Sunday … 6 = Saturday (matches `TrainingProgram.weekSchedule` keys). */
export function getWeekdayIndex(dateKey: string): number {
  const day = dateKeyToUtcDay(dateKey);
  if (day === null) return Number.NaN;
  return (((day + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday (4)
}

export function compareDateKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function enumerateDateKeys(startKey: string, endKey: string): string[] {
  const span = diffDateKeys(startKey, endKey);
  if (!Number.isFinite(span) || span < 0) return [];
  const out: string[] = [];
  for (let i = 0; i <= span; i++) out.push(addDaysToDateKey(startKey, i));
  return out;
}

export function dateKeyFromIsoTimestamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return makeDateKey(Number(m[1]), Number(m[2]), Number(m[3]));
}
