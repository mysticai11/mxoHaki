import type { DomainIssue, LoadMode } from '../core/types';
import { dateKeyFromIsoTimestamp, makeDateKey, diffDateKeys } from '../core/dateKey';
import { unitToKg } from '../formatters';
import type { SetType, WeightUnit } from '../types';
import { parseCsv, parseLocaleNumber, type CsvTable } from './csv';
import { CSV_PARSER_VERSIONS, type CsvFormat, type CsvParseOptions, type NormalizedSetRow, type ParsedCsv } from './types';

const MONTHS: Readonly<Record<string, number>> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

export function detectCsvFormat(headers: readonly string[]): CsvFormat | null {
  const h = new Set(headers.map(norm));
  if (h.has('workoutname') && h.has('exercisename') && h.has('setorder')) return 'strong';
  if (h.has('exercisetitle') && h.has('starttime') && h.has('setindex')) return 'hevy';
  if (h.has('exercise') && (h.has('weightkgs') || h.has('weightlbs')) && h.has('category')) return 'fitnotes';
  if (h.has('exercise') && h.has('set') && h.has('settype') && (h.has('weightkg') || h.has('weightlb'))) return 'haki';
  return null;
}

function colIndex(table: CsvTable): (name: string) => number {
  const map = new Map(table.headers.map((h, i) => [norm(h), i] as const));
  return (name: string) => map.get(norm(name)) ?? -1;
}

function cell(row: readonly string[], idx: number): string {
  return idx >= 0 ? (row[idx] ?? '').trim() : '';
}

/** "1h 5m", "45m", "1h", "1:05:00", "3900" (seconds) -> minutes. */
export function parseDurationMinutes(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  let m = /^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?\s*(?:(\d+)\s*s)?$/.exec(s);
  if (m && (m[1] || m[2] || m[3])) {
    return Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) + Number(m[3] ?? 0) / 60);
  }
  m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (m) return Math.round(Number(m[1]) * 60 + Number(m[2]) + Number(m[3] ?? 0) / 60);
  if (/^\d+$/.test(s)) return Math.round(Number(s) / 60);
  return null;
}

interface WallClock {
  readonly dateKey: string;
  readonly iso: string;
  readonly minutesOfDay: number;
}

/** Reads "2024-03-05 18:30:12", ISO, and Hevy's "15 Mar 2024, 18:30" without any timezone conversion. */
export function parseWallClock(raw: string): WallClock | null {
  const s = raw.trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s);
  if (m) {
    const key = makeDateKey(Number(m[1]), Number(m[2]), Number(m[3]));
    if (!key) return null;
    const hh = m[4]!.padStart(2, '0');
    return { dateKey: key, iso: key + 'T' + hh + ':' + m[5] + ':' + (m[6] ?? '00'), minutesOfDay: Number(m[4]) * 60 + Number(m[5]) };
  }
  m = /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4}),?\s+(\d{1,2}):(\d{2})/.exec(s);
  if (m) {
    const month = MONTHS[m[2]!.slice(0, 3).toLowerCase()];
    if (!month) return null;
    const key = makeDateKey(Number(m[3]), month, Number(m[1]));
    if (!key) return null;
    return { dateKey: key, iso: key + 'T' + m[4]!.padStart(2, '0') + ':' + m[5] + ':00', minutesOfDay: Number(m[4]) * 60 + Number(m[5]) };
  }
  const d = dateKeyFromIsoTimestamp(s);
  return d ? { dateKey: d, iso: d + 'T00:00:00', minutesOfDay: 0 } : null;
}

function kg(value: number | null, unit: WeightUnit): number | null {
  if (value === null) return null;
  return unitToKg(value, unit);
}

function rpeToRir(rpe: number | null): number | null {
  if (rpe === null || rpe < 5 || rpe > 10) return null;
  return Math.max(0, 10 - rpe);
}

function setTypeFrom(raw: string): SetType {
  const t = raw.trim().toLowerCase();
  if (t === 'w' || t === 'warmup' || t === 'warm-up' || t === 'warm up') return 'warmup';
  if (t === 'd' || t === 'drop' || t === 'dropset' || t === 'drop set') return 'drop';
  if (t === 'f' || t === 'failure') return 'failure';
  return 'working';
}

function finalize(format: CsvFormat, rows: NormalizedSetRow[], issues: DomainIssue[]): ParsedCsv {
  return { format, parserVersion: CSV_PARSER_VERSIONS[format], rows, issues };
}

// ------------------------------- Strong -------------------------------------------------------
export function parseStrongCsv(table: CsvTable, opts: CsvParseOptions = {}): ParsedCsv {
  const unit = opts.weightUnit ?? 'kg';
  const c = colIndex(table);
  const ix = {
    date: c('Date'), wname: c('Workout Name'), dur: c('Duration'), ex: c('Exercise Name'), order: c('Set Order'),
    weight: c('Weight'), reps: c('Reps'), notes: c('Notes'), wnotes: c('Workout Notes'), rpe: c('RPE'),
    dist: c('Distance'), secs: c('Seconds'),
  };
  const rows: NormalizedSetRow[] = [];
  const issues: DomainIssue[] = [];
  const counters = new Map<string, number>();
  table.rows.forEach((r, i) => {
    const line = i + 2;
    const clock = parseWallClock(cell(r, ix.date));
    const exerciseName = cell(r, ix.ex);
    if (!clock || !exerciseName) {
      issues.push({ code: 'row_skipped', message: 'Row skipped: missing date or exercise.', severity: 'warning', line });
      return;
    }
    const reps = parseLocaleNumber(cell(r, ix.reps));
    const weight = parseLocaleNumber(cell(r, ix.weight));
    const secs = parseLocaleNumber(cell(r, ix.secs));
    if ((reps === null || reps <= 0) && (secs ?? 0) > 0) {
      issues.push({ code: 'timed_set_skipped', message: 'Timed/distance set skipped (reps are required).', severity: 'info', line });
      return;
    }
    if (reps === null) {
      issues.push({ code: 'row_skipped', message: 'Row skipped: reps are not a number.', severity: 'warning', line });
      return;
    }
    const orderRaw = cell(r, ix.order);
    const key = clock.iso + '|' + cell(r, ix.wname) + '|' + exerciseName;
    const idx = (counters.get(key) ?? 0) + 1;
    counters.set(key, idx);
    const noteParts = [cell(r, ix.notes), cell(r, ix.wnotes)].filter(Boolean);
    rows.push({
      dateKey: clock.dateKey,
      startedAt: clock.iso,
      endedAt: null,
      workoutName: cell(r, ix.wname) || 'Workout',
      durationMinutes: parseDurationMinutes(cell(r, ix.dur)),
      exerciseName,
      setIndex: idx,
      setType: setTypeFrom(orderRaw),
      weightKg: kg(weight, unit),
      reps: Math.max(0, Math.round(reps)),
      rir: rpeToRir(parseLocaleNumber(cell(r, ix.rpe))),
      loadMode: null,
      notes: noteParts.join(' · '),
      sourceLine: line,
    });
  });
  return finalize('strong', rows, issues);
}

// ------------------------------- Hevy ---------------------------------------------------------
export function parseHevyCsv(table: CsvTable, opts: CsvParseOptions = {}): ParsedCsv {
  const c = colIndex(table);
  const lbsCol = c('weight_lbs');
  const kgCol = c('weight_kg');
  const unit: WeightUnit = kgCol < 0 && lbsCol >= 0 ? 'lb' : opts.weightUnit === 'lb' && kgCol < 0 ? 'lb' : 'kg';
  const wcol = kgCol >= 0 ? kgCol : lbsCol;
  const ix = {
    title: c('title'), start: c('start_time'), end: c('end_time'), desc: c('description'), ex: c('exercise_title'),
    exNotes: c('exercise_notes'), setIdx: c('set_index'), setType: c('set_type'), reps: c('reps'), rpe: c('rpe'),
    secs: c('duration_seconds'),
  };
  const rows: NormalizedSetRow[] = [];
  const issues: DomainIssue[] = [];
  table.rows.forEach((r, i) => {
    const line = i + 2;
    const start = parseWallClock(cell(r, ix.start));
    const end = parseWallClock(cell(r, ix.end));
    const exerciseName = cell(r, ix.ex);
    if (!start || !exerciseName) {
      issues.push({ code: 'row_skipped', message: 'Row skipped: missing start time or exercise.', severity: 'warning', line });
      return;
    }
    const reps = parseLocaleNumber(cell(r, ix.reps));
    const secs = parseLocaleNumber(cell(r, ix.secs));
    if (reps === null || reps <= 0) {
      issues.push({ code: (secs ?? 0) > 0 ? 'timed_set_skipped' : 'row_skipped', message: 'Set skipped (no reps).', severity: 'info', line });
      return;
    }
    let duration: number | null = null;
    if (end && end.dateKey >= start.dateKey) {
      const dayDiff = diffDateKeys(start.dateKey, end.dateKey);
      duration = dayDiff * 1440 + end.minutesOfDay - start.minutesOfDay;
      if (duration < 0 || duration > 24 * 60) duration = null;
    }
    const idx = parseLocaleNumber(cell(r, ix.setIdx));
    rows.push({
      dateKey: start.dateKey,
      startedAt: start.iso,
      endedAt: end?.iso ?? null,
      workoutName: cell(r, ix.title) || 'Workout',
      durationMinutes: duration,
      exerciseName,
      setIndex: (idx ?? i) + 1,
      setType: setTypeFrom(cell(r, ix.setType)),
      weightKg: kg(parseLocaleNumber(cell(r, wcol)), unit),
      reps: Math.round(reps),
      rir: rpeToRir(parseLocaleNumber(cell(r, ix.rpe))),
      loadMode: null,
      notes: [cell(r, ix.exNotes), cell(r, ix.desc)].filter(Boolean).join(' · '),
      sourceLine: line,
    });
  });
  return finalize('hevy', rows, issues);
}

// ------------------------------- FitNotes -----------------------------------------------------
export function parseFitNotesCsv(table: CsvTable, opts: CsvParseOptions = {}): ParsedCsv {
  const c = colIndex(table);
  const lbsCol = c('Weight (lbs)');
  const kgCol = c('Weight (kgs)');
  const unit: WeightUnit = lbsCol >= 0 && kgCol < 0 ? 'lb' : opts.weightUnit ?? 'kg';
  const wcol = kgCol >= 0 ? kgCol : lbsCol;
  const ix = { date: c('Date'), ex: c('Exercise'), reps: c('Reps'), comment: c('Comment'), time: c('Time') };
  const rows: NormalizedSetRow[] = [];
  const issues: DomainIssue[] = [];
  const counters = new Map<string, number>();
  table.rows.forEach((r, i) => {
    const line = i + 2;
    const clock = parseWallClock(cell(r, ix.date));
    const exerciseName = cell(r, ix.ex);
    const reps = parseLocaleNumber(cell(r, ix.reps));
    if (!clock || !exerciseName) {
      issues.push({ code: 'row_skipped', message: 'Row skipped: missing date or exercise.', severity: 'warning', line });
      return;
    }
    if (reps === null || reps <= 0) {
      issues.push({ code: 'timed_set_skipped', message: 'Cardio / timed entry skipped.', severity: 'info', line });
      return;
    }
    const key = clock.dateKey + '|' + exerciseName;
    const idx = (counters.get(key) ?? 0) + 1;
    counters.set(key, idx);
    rows.push({
      dateKey: clock.dateKey,
      startedAt: null,
      endedAt: null,
      workoutName: 'Imported workout',
      durationMinutes: null,
      exerciseName,
      setIndex: idx,
      setType: 'working',
      weightKg: kg(parseLocaleNumber(cell(r, wcol)), unit),
      reps: Math.round(reps),
      rir: null,
      loadMode: null,
      notes: cell(r, ix.comment),
      sourceLine: line,
    });
  });
  return finalize('fitnotes', rows, issues);
}

// ------------------------------- HAKI (round trip) ---------------------------------------------
export const HAKI_CSV_HEADERS = [
  'Date', 'Workout', 'Start', 'Duration (min)', 'Exercise', 'Exercise Id', 'Set', 'Set Type',
  'Weight (kg)', 'Reps', 'RIR', 'Load Mode', 'Notes',
] as const;

const LOAD_MODES = new Set<string>(['external', 'per_side', 'bw', 'bw_plus', 'assisted']);

export function parseHakiCsv(table: CsvTable): ParsedCsv {
  const c = colIndex(table);
  const lbCol = c('Weight (lb)');
  const wcol = c('Weight (kg)') >= 0 ? c('Weight (kg)') : lbCol;
  const unit: WeightUnit = c('Weight (kg)') >= 0 ? 'kg' : 'lb';
  const rows: NormalizedSetRow[] = [];
  const issues: DomainIssue[] = [];
  table.rows.forEach((r, i) => {
    const line = i + 2;
    const clock = parseWallClock(cell(r, c('Date')));
    const exerciseName = cell(r, c('Exercise'));
    const reps = parseLocaleNumber(cell(r, c('Reps')));
    if (!clock || !exerciseName || reps === null) {
      issues.push({ code: 'row_skipped', message: 'Row skipped.', severity: 'warning', line });
      return;
    }
    const start = parseWallClock(cell(r, c('Start')));
    const mode = cell(r, c('Load Mode'));
    const rir = parseLocaleNumber(cell(r, c('RIR')));
    rows.push({
      dateKey: clock.dateKey,
      startedAt: start?.iso ?? null,
      endedAt: null,
      workoutName: cell(r, c('Workout')) || 'Workout',
      durationMinutes: parseLocaleNumber(cell(r, c('Duration (min)'))),
      exerciseName,
      setIndex: parseLocaleNumber(cell(r, c('Set'))) ?? i + 1,
      setType: setTypeFrom(cell(r, c('Set Type'))),
      weightKg: kg(parseLocaleNumber(cell(r, wcol)), unit),
      reps: Math.round(reps),
      rir,
      loadMode: LOAD_MODES.has(mode) ? (mode as LoadMode) : null,
      notes: cell(r, c('Notes')),
      sourceLine: line,
    });
  });
  return finalize('haki', rows, issues);
}

export function parseCsvText(text: string, opts: CsvParseOptions & { readonly format?: CsvFormat } = {}): ParsedCsv | null {
  const table = parseCsv(text);
  const format = opts.format ?? detectCsvFormat(table.headers);
  if (!format) return null;
  switch (format) {
    case 'strong':
      return parseStrongCsv(table, opts);
    case 'hevy':
      return parseHevyCsv(table, opts);
    case 'fitnotes':
      return parseFitNotesCsv(table, opts);
    case 'haki':
      return parseHakiCsv(table);
  }
}
