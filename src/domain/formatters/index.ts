/**
 * HAKIV2 Canonical Formatters — Single Source of Truth
 *
 * Precision Policy:
 * - Loads: exact stored numeric kg, formatted with up to 2 meaningful decimals
 *   (`11.25 -> "11.25"`, `1.25 -> "1.25"`, `5.0 -> "5"`, `10.50 -> "10.5"`).
 * - Bodyweight: formatted to exactly 1 decimal (`54 -> "54.0 kg"`).
 * - Empty weighted loads: explicit `"—"`, never `"0 kg"`.
 * - Set counts: explicit `"1 set"` / `"10 sets"`, never `"10s"` or `"1 working sets"`.
 */

import type { MuscleId, WeightUnit, WorkoutSet } from '../types';

export const KG_TO_LB = 2.20462262185;
export const EMPTY_METRIC = '—';

const MUSCLE_LABELS: Readonly<Record<MuscleId, string>> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  biceps: 'Biceps',
  triceps: 'Triceps',
  calves: 'Calves',
  core: 'Core',
  other: 'Other',
};

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MONTH_LONG = [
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

export function kgToUnit(kg: number, unit: WeightUnit = 'kg'): number {
  if (!Number.isFinite(kg)) return 0;
  return unit === 'lb' ? kg * KG_TO_LB : kg;
}

export function unitToKg(value: number, unit: WeightUnit = 'kg'): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  if (unit === 'lb') {
    return Math.round((value / KG_TO_LB) * 10000) / 10000;
  }
  return Math.round(value * 10000) / 10000;
}

/**
 * Formats a load value with up to 2 meaningful decimal places, stripping trailing zeros.
 * Examples: 11.25 -> "11.25", 1.25 -> "1.25", 5.0 -> "5", 10.50 -> "10.5".
 */
export function formatLoadNumber(kg: number | null | undefined, unit: WeightUnit = 'kg'): string {
  if (kg === null || kg === undefined || !Number.isFinite(kg)) return EMPTY_METRIC;
  const val = kgToUnit(kg, unit);
  const rounded = Math.round(val * 100) / 100;
  if (Object.is(rounded, -0)) return '0';
  return rounded.toFixed(2).replace(/\.?0+$/, '');
}

export function formatLoadWithUnit(
  kg: number | null | undefined,
  unit: WeightUnit = 'kg',
  options: { allowZero?: boolean } = {}
): string {
  if (kg === null || kg === undefined || !Number.isFinite(kg)) return EMPTY_METRIC;
  if (!options.allowZero && kg <= 0) return EMPTY_METRIC;
  return `${formatLoadNumber(kg, unit)}\u00A0${unit}`;
}

/**
 * Formats bodyweight to exactly 1 decimal place (e.g., 54 -> "54.0 kg").
 */
export function formatBodyweightNumber(kg: number | null | undefined, unit: WeightUnit = 'kg'): string {
  if (kg === null || kg === undefined || !Number.isFinite(kg) || kg <= 0) return EMPTY_METRIC;
  const val = kgToUnit(kg, unit);
  return (Math.round(val * 10) / 10).toFixed(1);
}

export function formatBodyweight(kg: number | null | undefined, unit: WeightUnit = 'kg'): string {
  const num = formatBodyweightNumber(kg, unit);
  if (num === EMPTY_METRIC) return EMPTY_METRIC;
  return `${num}\u00A0${unit}`;
}

export function formatBodyweightDelta(
  deltaKg: number | null | undefined,
  unit: WeightUnit = 'kg'
): string {
  if (deltaKg === null || deltaKg === undefined || !Number.isFinite(deltaKg)) {
    return EMPTY_METRIC;
  }
  const val = kgToUnit(deltaKg, unit);
  const rounded = Math.round(val * 10) / 10;
  if (Math.abs(rounded) < 0.05) {
    return EMPTY_METRIC;
  }
  const sign = rounded > 0 ? '+' : '−';
  return `${sign}${Math.abs(rounded).toFixed(1)} ${unit}/wk`;
}

export function formatIntegerWithCommas(value: number): string {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  const sign = rounded < 0 ? '-' : '';
  const digits = String(Math.abs(rounded));
  return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export interface FormattedTonnage {
  readonly value: string;
  readonly unit: WeightUnit | 't';
  readonly compact: string;
  readonly rawRounded: number;
}

export function formatTonnage(
  kg: number,
  unit: WeightUnit = 'kg',
  options: { compactTonnes?: boolean } = {}
): FormattedTonnage {
  const safeKg = Number.isFinite(kg) && kg > 0 ? kg : 0;
  const disp = kgToUnit(safeKg, unit);
  const rounded = Math.round(disp);

  if (options.compactTonnes && unit === 'kg' && disp >= 10000) {
    const tonnes = (disp / 1000).toFixed(1);
    return { value: tonnes, unit: 't', compact: `${tonnes}\u00A0t`, rawRounded: rounded };
  }

  const formatted = formatIntegerWithCommas(rounded);
  return {
    value: formatted,
    unit,
    compact: `${formatted}\u00A0${unit}`,
    rawRounded: rounded,
  };
}

export function formatVolume(kg: number, unit: WeightUnit = 'kg'): string {
  return `${formatTonnage(kg, unit).compact} volume`;
}

export function plural(count: number, singular: string, pluralForm?: string): string {
  const n = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  const word = n === 1 ? singular : (pluralForm ?? `${singular}s`);
  return `${n}\u00A0${word}`;
}

export function formatSetCount(
  count: number,
  variant: 'sets' | 'working' = 'sets'
): string {
  if (variant === 'working') {
    return plural(count, 'working set', 'working sets');
  }
  return plural(count, 'set', 'sets');
}

export function formatSessionCount(count: number): string {
  return plural(count, 'session', 'sessions');
}

export function formatWeeklyFrequency(sessionsPerWeek: number): string {
  if (!Number.isFinite(sessionsPerWeek) || sessionsPerWeek <= 0) {
    return '0.0/wk';
  }
  const rounded = Math.round(sessionsPerWeek * 10) / 10;
  return `${rounded.toFixed(1)}/wk`;
}

export function formatSetSummary(
  setRow: Pick<WorkoutSet, 'weightKg' | 'reps'>,
  isBodyweight: boolean,
  unit: WeightUnit = 'kg'
): string {
  const wKg = setRow.weightKg ?? 0;
  const reps = Math.max(0, Math.floor(setRow.reps || 0));
  if (isBodyweight) {
    if (wKg > 0) {
      return `Bodyweight + ${formatLoadNumber(wKg, unit)} ${unit} × ${reps}`;
    }
    return `Bodyweight × ${reps}`;
  }
  if (wKg <= 0) {
    return reps > 0 ? `${reps} ${reps === 1 ? 'rep' : 'reps'}` : EMPTY_METRIC;
  }
  return `${formatLoadNumber(wKg, unit)} ${unit} × ${reps}`;
}

export function formatPrevSet(
  prevSet: Pick<WorkoutSet, 'weightKg' | 'reps'> | null | undefined,
  isBodyweight: boolean,
  unit: WeightUnit = 'kg'
): string {
  if (!prevSet) return EMPTY_METRIC;
  const wKg = prevSet.weightKg ?? 0;
  const reps = Math.max(0, Math.floor(prevSet.reps || 0));
  if (isBodyweight) {
    return wKg > 0 ? `+${formatLoadNumber(wKg, unit)} × ${reps}` : `Bodyweight × ${reps}`;
  }
  return wKg > 0 ? `${formatLoadNumber(wKg, unit)} × ${reps}` : EMPTY_METRIC;
}

/**
 * Rounds Estimated 1-Rep Max cleanly:
 * - Metric (`kg`): nearest 0.5 kg (e.g., 89.42 -> 89.5, 41.17 -> 41)
 * - Imperial (`lb`): nearest 1 lb (e.g., 197.13 -> 197)
 */
export function roundE1RMDisplayValue(e1rmKg: number, unit: WeightUnit = 'kg'): number {
  const disp = kgToUnit(e1rmKg, unit);
  if (!Number.isFinite(disp) || disp <= 0) return 0;
  return unit === 'lb' ? Math.round(disp) : Math.round(disp * 2) / 2;
}

export function formatE1RM(e1rmKg: number | null | undefined, unit: WeightUnit = 'kg'): string {
  if (e1rmKg === null || e1rmKg === undefined || !Number.isFinite(e1rmKg) || e1rmKg <= 0) {
    return EMPTY_METRIC;
  }
  const rounded = roundE1RMDisplayValue(e1rmKg, unit);
  const str = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${str}\u00A0${unit}`;
}

export function formatElapsedClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRest(seconds: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function formatDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes <= 0) {
    return EMPTY_METRIC;
  }
  const m = Math.round(minutes);
  if (m < 60) return `${m}\u00A0min`;
  const hrs = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${hrs}h\u00A0${rem}m` : `${hrs}h`;
}

export function parseDateKeyParts(dateKey: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function formatDateShort(dateKey: string): string {
  const parts = parseDateKeyParts(dateKey);
  if (!parts) return dateKey || EMPTY_METRIC;
  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0));
  const wd = WEEKDAY_SHORT[dt.getUTCDay()] ?? '';
  const mo = MONTH_SHORT[parts.month - 1] ?? '';
  return `${wd}, ${mo}\u00A0${parts.day}`;
}

export function formatWeekRange(startDateKey: string, endDateKey: string): string {
  const start = parseDateKeyParts(startDateKey);
  const end = parseDateKeyParts(endDateKey);
  if (!start || !end) return `${startDateKey} to ${endDateKey}`;
  const sm = MONTH_SHORT[start.month - 1] ?? '';
  const em = MONTH_SHORT[end.month - 1] ?? '';
  const sdt = new Date(Date.UTC(start.year, start.month - 1, start.day, 12, 0, 0));
  const edt = new Date(Date.UTC(end.year, end.month - 1, end.day, 12, 0, 0));
  const swd = WEEKDAY_SHORT[sdt.getUTCDay()] ?? '';
  const ewd = WEEKDAY_SHORT[edt.getUTCDay()] ?? '';
  return `${swd}, ${sm}\u00A0${start.day} to ${ewd}, ${em}\u00A0${end.day}`;
}

export function formatChartDate(dateKey: string): string {
  const parts = parseDateKeyParts(dateKey);
  if (!parts) return dateKey || EMPTY_METRIC;
  const mo = MONTH_SHORT[parts.month - 1] ?? '';
  return `${mo}\u00A0${parts.day}`;
}

export function formatMonthYear(monthPrefix: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthPrefix);
  if (!match) return monthPrefix || 'Earlier';
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const mo = MONTH_LONG[monthIdx];
  if (!mo) return monthPrefix;
  return `${mo} ${year}`;
}

export function formatMuscleLabel(muscleId: MuscleId): string {
  return MUSCLE_LABELS[muscleId] ?? 'Other';
}

export function formatMuscleList(muscles: readonly MuscleId[]): string[] {
  return muscles.map((m) => formatMuscleLabel(m));
}

export function formatLoadDelta(
  deltaKg: number | null | undefined,
  unit: WeightUnit = 'kg'
): string {
  if (deltaKg === null || deltaKg === undefined || !Number.isFinite(deltaKg) || deltaKg === 0) {
    return EMPTY_METRIC;
  }
  const sign = deltaKg > 0 ? '+' : '−';
  return `${sign}${formatLoadNumber(Math.abs(deltaKg), unit)} ${unit}`;
}

export function formatRepDelta(deltaReps: number): string {
  const n = Math.round(Number.isFinite(deltaReps) ? deltaReps : 0);
  if (n === 0) return EMPTY_METRIC;
  const sign = n > 0 ? '+' : '−';
  const abs = Math.abs(n);
  return `${sign}${abs} ${abs === 1 ? 'rep' : 'reps'}`;
}

export function formatPrescriptionSummary(params: {
  readonly status: 'progress_load' | 'progress_reps' | 'hold' | 'deload' | 'baseline';
  readonly targetKg: number | null;
  readonly targetReps: number;
  readonly targetRir: number;
  readonly isBodyweight: boolean;
  readonly deltaLabel: string;
  readonly isPlateau: boolean;
  readonly unit: WeightUnit;
}): string {
  const { status, targetKg, targetReps, targetRir, isBodyweight, deltaLabel, isPlateau, unit } = params;

  if (status === 'baseline') {
    return 'BASELINE  Log working sets to unlock target';
  }

  const loadStr = isBodyweight
    ? targetKg && targetKg > 0
      ? `Bodyweight + ${formatLoadNumber(targetKg, unit)} ${unit}`
      : 'Bodyweight'
    : targetKg && targetKg > 0
      ? `${formatLoadNumber(targetKg, unit)} ${unit}`
      : EMPTY_METRIC;

  if (status === 'deload') {
    return `Deload · ${loadStr} × ${targetReps} (${deltaLabel})`;
  }

  if (status === 'hold') {
    if (isPlateau) {
      return `Plateau · Hold ${loadStr} × ${targetReps} (${targetRir} Reps in Reserve)`;
    }
    return `Hold · ${loadStr} × ${targetReps} (${targetRir} Reps in Reserve)`;
  }

  return `Target · ${loadStr} × ${targetReps} (${targetRir} Reps in Reserve, ${deltaLabel})`;
}

export function formatRecoveryHours(hoursRemaining: number): string {
  const h = Math.max(0, Math.round(Number.isFinite(hoursRemaining) ? hoursRemaining : 0));
  if (h <= 0) return 'Ready now';
  return `~${h}h left`;
}

