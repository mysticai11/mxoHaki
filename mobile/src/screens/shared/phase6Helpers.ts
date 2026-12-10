/**
 * HAKI Phase 6 — 100% Pure TypeScript Helpers & State Machines
 *
 * Zero React Native / Expo / Skia / DOM imports so both Phase 6 native screens
 * and `phase6RemainingScreens.test.ts` share identical deterministic logic.
 */

import {
  formatLoadNumber,
  formatTonnage,
  STANDARD_IMPERIAL_PLATES_LB,
  STANDARD_METRIC_PLATES_KG,
} from '../../domain';
import type {
  MonthlyHistoryBlock,
  QuarterHistoryBlock,
  WeeklyHistoryBlock,
} from '../../domain/selectors/historyHierarchy';
import type { ProgramDay, ProgramLift, WeightUnit, WorkoutRecord } from '../../domain/types';

/* ───────────────────────────────────────────────────────────────────────────
 * 1. Programs — Readable Weekday Chips & Non-Breaking Subtitles
 * ─────────────────────────────────────────────────────────────────────────── */

export function formatCompactRestLabel(sec: number): string {
  const s = Math.max(15, Math.round(Number.isFinite(sec) ? sec : 90));
  if (s >= 60) {
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}:${String(rem).padStart(2, '0')}`;
  }
  return `${s}s`;
}

/**
 * Returns a clean, human-readable 1-word weekday chip label (`Chest`, `Legs`, `Arms`, etc.)
 * and never emits cryptic abbreviations like `CB1` or `LS1`.
 */
export function shortDayCalendarLabel(day: Pick<ProgramDay, 'id' | 'title'>): string {
  const title = day.title.toLowerCase();
  if (title.includes('chest')) return 'Chest';
  if (title.includes('leg')) return 'Legs';
  if (title.includes('arm')) return 'Arms';
  if (title.includes('push')) return 'Push';
  if (title.includes('pull')) return 'Pull';
  if (title.includes('upper')) return 'Upper';
  if (title.includes('lower')) return 'Lower';
  if (title.includes('full')) return 'Full';
  if (title.includes('back')) return 'Back';
  if (title.includes('shoulder') || title.includes('delt')) return 'Delts';
  const cleaned = day.title.replace(/^day\s*\d+\s*[-:·]?\s*/i, '').trim();
  const firstWord = (cleaned || day.title).split(/[\s&/]+/)[0] ?? 'Train';
  return firstWord.slice(0, 6);
}

/**
 * Formats non-breaking program exercise metadata (`2 sets · 6–10 reps · 2:30\u00A0rest`).
 */
export function formatProgramExerciseSubtitle(
  lift: Pick<ProgramLift, 'sets' | 'repMin' | 'repMax' | 'restSec'>
): string {
  const sets = Math.max(1, Math.round(lift.sets));
  const setWord = sets === 1 ? 'set' : 'sets';
  const reps =
    lift.repMin === lift.repMax
      ? `${lift.repMin} reps`
      : `${lift.repMin}–${lift.repMax} reps`;
  return `${sets} ${setWord} · ${reps} · ${formatCompactRestLabel(lift.restSec)}\u00A0rest`;
}

/* ───────────────────────────────────────────────────────────────────────────
 * 2. Split Balance CalibrationPhase Finite State Machine (Zero Post-Commit Reflash)
 * ─────────────────────────────────────────────────────────────────────────── */

export type CalibrationPhase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'calibrating'; readonly step: 0 | 1 | 2 }
  | { readonly kind: 'reviewing_diff' }
  | { readonly kind: 'committing' };

export type CalibrationEvent =
  | { readonly type: 'OPEN_CALIBRATE'; readonly skipAnimation?: boolean }
  | { readonly type: 'ADVANCE_STEP'; readonly step: 1 | 2 }
  | { readonly type: 'READY_DIFF' }
  | { readonly type: 'OVERRIDE_STYLE' }
  | { readonly type: 'BEGIN_COMMIT' }
  | { readonly type: 'CLOSE' };

export function transitionCalibrationPhase(
  current: CalibrationPhase,
  event: CalibrationEvent
): CalibrationPhase {
  switch (event.type) {
    case 'CLOSE':
      return { kind: 'idle' };
    case 'BEGIN_COMMIT':
      return current.kind === 'reviewing_diff' ? { kind: 'committing' } : current;
    case 'OPEN_CALIBRATE':
      // Never re-enter calibrating while committing (prevents post-commit loader reflash)
      if (current.kind === 'committing') return current;
      return event.skipAnimation
        ? { kind: 'reviewing_diff' }
        : { kind: 'calibrating', step: 0 };
    case 'ADVANCE_STEP':
      return current.kind === 'calibrating'
        ? { kind: 'calibrating', step: event.step }
        : current;
    case 'READY_DIFF':
      if (current.kind === 'committing') return current;
      return { kind: 'reviewing_diff' };
    case 'OVERRIDE_STYLE':
      if (current.kind === 'committing') return current;
      return { kind: 'reviewing_diff' };
  }
}

/* ───────────────────────────────────────────────────────────────────────────
 * 3. History Calendar Grid (Monday-First, Inert Blank Cells)
 * ─────────────────────────────────────────────────────────────────────────── */

export interface MonthCalendarCell {
  readonly key: string;
  readonly dateKey: string | null;
  readonly dayNumber: number | null;
  readonly isBlank: boolean;
}

export function buildMonthCalendarCells(year: number, monthIndex0: number): MonthCalendarCell[] {
  const first = new Date(year, monthIndex0, 1, 12, 0, 0);
  const daysInMonth = new Date(year, monthIndex0 + 1, 0, 12, 0, 0).getDate();
  const jsDow = first.getDay(); // 0=Sun..6=Sat
  const leadingBlanks = jsDow === 0 ? 6 : jsDow - 1; // Monday = 0 blanks
  const cells: MonthCalendarCell[] = [];

  for (let i = 0; i < leadingBlanks; i += 1) {
    cells.push({
      key: `blank-lead-${year}-${monthIndex0}-${i}`,
      dateKey: null,
      dayNumber: null,
      isBlank: true,
    });
  }

  const mm = String(monthIndex0 + 1).padStart(2, '0');
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dd = String(day).padStart(2, '0');
    const dateKey = `${year}-${mm}-${dd}`;
    cells.push({
      key: dateKey,
      dateKey,
      dayNumber: day,
      isBlank: false,
    });
  }

  const rem = cells.length % 7;
  if (rem > 0) {
    for (let i = 0; i < 7 - rem; i += 1) {
      cells.push({
        key: `blank-tail-${year}-${monthIndex0}-${i}`,
        dateKey: null,
        dayNumber: null,
        isBlank: true,
      });
    }
  }

  return cells;
}

/* ───────────────────────────────────────────────────────────────────────────
 * 4. Poster Studio Types & Zero-Wrap / Plain-English Formatting
 * ─────────────────────────────────────────────────────────────────────────── */

export type PosterAspect = '4:5' | '9:16';
export type PosterPhotoFraming = 'full' | 'framed';
export type PosterFocalAnchor = 'top' | 'center' | 'bottom';
export type PosterScrimStrength = 'balanced' | 'deep';
export type PosterCardTheme = 'dark' | 'light';

export type PosterExportTarget =
  | { readonly scope: 'day'; readonly workout: WorkoutRecord }
  | { readonly scope: 'week'; readonly block: WeeklyHistoryBlock }
  | { readonly scope: 'month'; readonly block: MonthlyHistoryBlock }
  | { readonly scope: 'quarter'; readonly block: QuarterHistoryBlock };

/**
 * Formats tonnage with a non-breaking space (`80\u00A0kg` / `1.2t`) so unit never orphan-wraps.
 */
export function formatInlineTonnageNoBreak(kg: number, unit: WeightUnit): string {
  return formatTonnage(kg, unit, { compactTonnes: true }).compact.replace(
    / (?=(kg|lb|t)$)/i,
    '\u00A0'
  );
}

/**
 * Formats inline load with a non-breaking space (`30\u00A0kg`).
 */
export function formatInlineLoadNoBreak(kg: number | null | undefined, unit: WeightUnit): string {
  if (kg === null || kg === undefined || !Number.isFinite(kg) || kg <= 0) return 'BW';
  return `${formatLoadNumber(kg, unit)}\u00A0${unit}`;
}

/**
 * Plain-English exercise count (`1 exercise`, `3 exercises` — strictly never `"lifts"`).
 */
export function formatExerciseCountLabel(count: number): string {
  const n = Math.max(0, Math.round(Number.isFinite(count) ? count : 0));
  return `${n} ${n === 1 ? 'exercise' : 'exercises'}`;
}

/**
 * Plain-English session count (`1 session`, `4 sessions`).
 */
export function formatSessionCountLabel(count: number): string {
  const n = Math.max(0, Math.round(Number.isFinite(count) ? count : 0));
  return `${n} ${n === 1 ? 'session' : 'sessions'}`;
}

/* ───────────────────────────────────────────────────────────────────────────
 * 5. Authentic Metric / Imperial Plate Display (Zero 44.09 lb Artifacts)
 * ─────────────────────────────────────────────────────────────────────────── */

export function getAuthenticPlateDisplayLabels(unit: WeightUnit): readonly string[] {
  if (unit === 'lb') {
    return STANDARD_IMPERIAL_PLATES_LB.map((p) => `${p} lb`);
  }
  return STANDARD_METRIC_PLATES_KG.map((p) => `${p} kg`);
}

/* ───────────────────────────────────────────────────────────────────────────
 * 6. Real-World 8-Exercise / 15-Set Phone Note Fixture (Shared Test & Demo)
 * ─────────────────────────────────────────────────────────────────────────── */

export const REAL_WORLD_PHONE_NOTE_FIXTURE = `Upper A - 58m
Bench press 80kg x8, 82.5kg x6
Incline db press 30kg x10, x9
Lat pulldown 65kg x10, x10
Seated cable row 60kg x10, x10
Lateral raises 12kg x15, x14
Rear delt fly 40kg x14, x12
Barbell curl 35kg x10, x9
Tricep pushdown 30kg x12`;
