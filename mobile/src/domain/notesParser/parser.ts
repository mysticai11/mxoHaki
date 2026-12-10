/**
 * Offline Notes-to-Workout parser. Pipeline: split lines -> classify -> lex sets -> resolve names ->
 * validate. Never throws: every problem becomes a DomainIssue with a line number.
 */

import type { DomainIssue, IdFactory, LoadMode } from '../core/types';
import { deriveLoadMode } from '../exercises/meta';
import { getExerciseById } from '../exercises/catalog';
import { isAutoAcceptable, matchExercise } from '../matching';
import type { ExerciseDefinition, WorkoutExercise, WorkoutRecord, WorkoutSet } from '../types';
import { parseDateLine } from './dates';
import { lexSets } from './setLexer';
import {
  NOTES_PARSER_VERSION,
  type ParseNotesOptions,
  type ParsedExercise,
  type ParsedNotes,
  type ParsedSession,
  type ParsedSet,
} from './types';

interface MutableExercise {
  rawName: string;
  line: number;
  sets: ParsedSet[];
  notes: string[];
  issues: DomainIssue[];
  resolvedDef: ExerciseDefinition | null;
}

interface MutableSession {
  dateKey: string | null;
  dateRaw: string | null;
  title: string | null;
  startLine: number;
  exercises: MutableExercise[];
  notes: string[];
  issues: DomainIssue[];
}

const BULLET = /^\s*(?:[-*•·]|\d+[.)])\s+(?=[^\d\s]|\d+\s*[x×*@]|\d+(?:\.\d+)?\s*(?:kg|lb))/;
const NOTE_LINE = /^\s*(?:\/\/|note[s]?\s*[:-]|>\s)/i;
const SET_START =
  /\(?\s*(?:warm[\s-]?up|w\/u|wu)\b|[+-]?\d+(?:\.\d+)?(?!\s*°)(?=\s*(?:kg|kgs|lbs?|#|[x×*@])|\s*[-–:]\s*\d)|\b(?:bw|bodyweight)\b|@/gi;

function cleanName(raw: string): string {
  return raw
    .replace(/[:\-–—|]+\s*$/g, '')
    .replace(/^[:\-–—|\s]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits "Bench Press (Barbell) 80x8, 82.5x6" into the name and the set text. */
function splitNameAndSets(line: string): { name: string; rest: string } {
  SET_START.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SET_START.exec(line)) !== null) {
    const idx = m.index;
    const prev = idx === 0 ? ' ' : line[idx - 1]!;
    if (/[\s:,(–—|-]/.test(prev)) {
      return { name: cleanName(line.slice(0, idx)), rest: line.slice(idx) };
    }
    if (m[0].length === 0) SET_START.lastIndex += 1;
  }
  return { name: cleanName(line), rest: '' };
}

export function parseNotes(text: string, options: ParseNotesOptions = {}): ParsedNotes {
  const {
    defaultUnit = 'kg',
    dateOrder = 'dmy',
    todayKey,
    defaultYear,
    customExercises = [],
    existingDateKeys = [],
    minConfidence = 0.82,
  } = options;

  const globalIssues: DomainIssue[] = [];
  const sessions: MutableSession[] = [];
  let current: MutableSession | null = null;
  let currentEx: MutableExercise | null = null;

  const ensureSession = (line: number): MutableSession => {
    if (!current) {
      current = {
        dateKey: todayKey ?? null,
        dateRaw: null,
        title: null,
        startLine: line,
        exercises: [],
        notes: [],
        issues: todayKey
          ? [{ code: 'missing_date', message: 'No date found before these exercises; used today.', severity: 'warning', line }]
          : [{ code: 'missing_date', message: 'No date found before these exercises.', severity: 'error', line }],
      };
      sessions.push(current);
    }
    return current;
  };

  const lines = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .split('\n');

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i] ?? '';
    if (!raw.trim()) continue;

    if (NOTE_LINE.test(raw)) {
      const note = raw.replace(NOTE_LINE, '').trim();
      if (note) (currentEx?.notes ?? current?.notes ?? []).push(note);
      continue;
    }

    // Date header?
    const dateRes = parseDateLine(raw, { dateOrder, todayKey, defaultYear });
    if (dateRes) {
      const issues: DomainIssue[] = [];
      if (dateRes.invalid) {
        issues.push({ code: 'invalid_date', message: 'Could not read the date "' + dateRes.raw + '".', severity: 'error', line: lineNo });
      }
      if (dateRes.ambiguous) {
        issues.push({
          code: 'ambiguous_date',
          message: '"' + dateRes.raw + '" could be day/month or month/day; read as ' + (dateOrder === 'dmy' ? 'day/month' : 'month/day') + '.',
          severity: 'warning',
          line: lineNo,
        });
      }
      if (dateRes.inferredYear && dateRes.dateKey) {
        issues.push({ code: 'year_inferred', message: 'No year written; used ' + dateRes.dateKey.slice(0, 4) + '.', severity: 'info', line: lineNo });
      }
      current = {
        dateKey: dateRes.dateKey,
        dateRaw: dateRes.raw,
        title: dateRes.title,
        startLine: lineNo,
        exercises: [],
        notes: [],
        issues,
      };
      sessions.push(current);
      currentEx = null;
      continue;
    }

    const body = raw.replace(BULLET, '').trim();
    const { name, rest } = splitNameAndSets(body);

    // Pure parenthetical remark, e.g. "(felt great)"
    if (!rest && /^\(.*\)$/.test(body) && !/warm|w\/u|\bwu\b/i.test(body)) {
      (currentEx?.notes ?? ensureSession(lineNo).notes).push(body.slice(1, -1).trim());
      continue;
    }

    const session = ensureSession(lineNo);

    if (name) {
      // Sentence-like text without sets (many words, no digits) is a session note, not an exercise.
      if (!rest && name.split(' ').length > 6) {
        session.notes.push(name);
        continue;
      }
      currentEx = { rawName: name, line: lineNo, sets: [], notes: [], issues: [], resolvedDef: null };
      session.exercises.push(currentEx);
    }

    if (!rest) continue;

    if (!currentEx) {
      currentEx = { rawName: '', line: lineNo, sets: [], notes: [], issues: [], resolvedDef: null };
      session.exercises.push(currentEx);
      currentEx.issues.push({ code: 'orphan_sets', message: 'Sets found before any exercise name.', severity: 'error', line: lineNo });
    }

    const def =
      currentEx.resolvedDef ??
      (currentEx.rawName ? matchBest(currentEx.rawName, customExercises) : null);
    currentEx.resolvedDef = def;
    const lastSet = currentEx.sets[currentEx.sets.length - 1] ?? null;
    const lex = lexSets(rest, {
      line: lineNo,
      defaultUnit,
      isBodyweight: Boolean(def && deriveLoadMode(def) !== 'external' && deriveLoadMode(def) !== 'per_side'),
      lastWeightKg: lastSet?.weightKg ?? null,
      lastLoadMode: lastSet?.loadMode ?? null,
      startInWarmup: false,
    });
    currentEx.sets.push(...lex.sets);
    currentEx.notes.push(...lex.notes);
    currentEx.issues.push(...lex.issues);
  }

  // Resolve names
  const parsedSessions: ParsedSession[] = sessions.map((s) => finalizeSession(s, customExercises, minConfidence));

  // Duplicate / existing dates
  const seen = new Map<string, number>();
  const duplicateDates: string[] = [];
  const existing = new Set(existingDateKeys);
  const existingDates: string[] = [];
  const sessionsOut = parsedSessions.map((s) => {
    if (!s.dateKey) return s;
    const extra: DomainIssue[] = [];
    const count = (seen.get(s.dateKey) ?? 0) + 1;
    seen.set(s.dateKey, count);
    if (count === 2) duplicateDates.push(s.dateKey);
    if (count >= 2) {
      extra.push({ code: 'duplicate_date', message: s.dateKey + ' appears more than once in this paste.', severity: 'warning', line: s.startLine });
    }
    if (existing.has(s.dateKey)) {
      if (!existingDates.includes(s.dateKey)) existingDates.push(s.dateKey);
      extra.push({ code: 'date_exists_in_history', message: 'You already have a workout on ' + s.dateKey + '.', severity: 'warning', line: s.startLine });
    }
    return extra.length ? { ...s, issues: [...s.issues, ...extra] } : s;
  });

  let exerciseCount = 0;
  let setCount = 0;
  let unmatched = 0;
  let review = 0;
  for (const s of sessionsOut) {
    for (const e of s.exercises) {
      exerciseCount += 1;
      setCount += e.sets.length;
      if (e.exerciseId === null) unmatched += 1;
      if (e.needsReview) review += 1;
    }
  }

  return {
    parserVersion: NOTES_PARSER_VERSION,
    sessions: sessionsOut,
    issues: globalIssues,
    duplicateDates,
    existingDates,
    stats: { sessions: sessionsOut.length, exercises: exerciseCount, sets: setCount, unmatchedExercises: unmatched, needsReview: review },
  };
}

function matchBest(name: string, custom: readonly ExerciseDefinition[]): ExerciseDefinition | null {
  const m = matchExercise(name, { customExercises: custom });
  if (m.best && (m.status === 'exact' || m.status === 'confident')) {
    return getExerciseById(m.best.exerciseId, custom);
  }
  return null;
}

function finalizeSession(
  s: MutableSession,
  custom: readonly ExerciseDefinition[],
  minConfidence: number
): ParsedSession {
  const exercises: ParsedExercise[] = [];
  let title = s.title;
  const sessionIssues = [...s.issues];

  s.exercises.forEach((e, idx) => {
    const match = matchExercise(e.rawName, { customExercises: custom });
    // A leading header with no sets that matches nothing is almost always the workout title ("Push Day").
    const accept = isAutoAcceptable(match, minConfidence);
    if (idx === 0 && e.sets.length === 0 && !accept && !title && e.rawName && s.exercises.length > 1) {
      title = e.rawName;
      return;
    }
    const issues = [...e.issues];
    if (!e.rawName) {
      // already flagged as orphan
    } else if (match.status === 'unmatched') {
      issues.push({ code: 'exercise_unmatched', message: 'No catalog match for "' + e.rawName + '".', severity: 'warning', line: e.line });
    } else if (!accept) {
      issues.push({
        code: 'exercise_low_confidence',
        message: '"' + e.rawName + '" needs confirmation (best guess: ' + (match.best?.name ?? 'none') + ').',
        severity: 'warning',
        line: e.line,
      });
    }
    if (e.sets.length === 0 && e.rawName) {
      issues.push({ code: 'exercise_without_sets', message: '"' + e.rawName + '" has no sets.', severity: 'warning', line: e.line });
    }
    exercises.push({
      rawName: e.rawName,
      line: e.line,
      match,
      exerciseId: accept && match.best ? match.best.exerciseId : null,
      needsReview: !accept,
      sets: e.sets,
      notes: e.notes,
      issues,
    });
  });

  return {
    dateKey: s.dateKey,
    dateRaw: s.dateRaw,
    title,
    startLine: s.startLine,
    exercises,
    notes: s.notes,
    issues: sessionIssues,
  };
}

// ---------------------------------------------------------------------------------------------
// Validation (the schema layer; hand-rolled so the domain stays dependency-free)
// ---------------------------------------------------------------------------------------------

export function validateParsedSession(session: ParsedSession): DomainIssue[] {
  const out: DomainIssue[] = [];
  if (!session.dateKey) out.push({ code: 'no_date', message: 'Session has no valid date.', severity: 'error', line: session.startLine });
  for (const ex of session.exercises) {
    for (const s of ex.sets) {
      if (s.weightKg !== null && (!Number.isFinite(s.weightKg) || s.weightKg < 0 || s.weightKg > 1500)) {
        out.push({ code: 'weight_out_of_range', message: 'Weight outside 0–1500 kg in "' + ex.rawName + '".', severity: 'error', line: ex.line });
      }
      if (s.reps !== null && (!Number.isInteger(s.reps) || s.reps < 0 || s.reps > 100)) {
        out.push({ code: 'reps_out_of_range', message: 'Reps outside 0–100 in "' + ex.rawName + '".', severity: 'error', line: ex.line });
      }
      if (s.rir !== null && (s.rir < 0 || s.rir > 10)) {
        out.push({ code: 'rir_out_of_range', message: 'RIR outside 0–10 in "' + ex.rawName + '".', severity: 'error', line: ex.line });
      }
    }
  }
  return out;
}

export interface NotesToWorkoutsOptions {
  readonly profileId: string;
  readonly idFactory: IdFactory;
  /** Resolution chosen by the user for exercises that needed review: rawName -> exerciseId. */
  readonly resolutions?: Readonly<Record<string, string>>;
  readonly customExercises?: readonly ExerciseDefinition[];
  /** Reps used for "to failure" sets whose reps were not written. Default 0 (counts as a logged failure). */
  readonly failureRepsFallback?: number;
  readonly bodyweightKg?: number | null;
}

export interface NotesToWorkoutsResult {
  readonly workouts: readonly WorkoutRecord[];
  readonly skipped: readonly { readonly reason: string; readonly line: number; readonly label: string }[];
}

/** Converts parsed notes into WorkoutRecords. Sessions without a valid date and unresolved exercises are skipped, not guessed. */
export function parsedNotesToWorkouts(parsed: ParsedNotes, opts: NotesToWorkoutsOptions): NotesToWorkoutsResult {
  const custom = opts.customExercises ?? [];
  const workouts: WorkoutRecord[] = [];
  const skipped: { reason: string; line: number; label: string }[] = [];

  for (const session of parsed.sessions) {
    const hardErrors = validateParsedSession(session).filter((i) => i.severity === 'error');
    if (!session.dateKey || hardErrors.length > 0) {
      skipped.push({ reason: hardErrors[0]?.message ?? 'No valid date', line: session.startLine, label: session.title ?? 'Session' });
      continue;
    }
    const workoutId = opts.idFactory('notes_workout');
    const exercises: WorkoutExercise[] = [];

    for (const pe of session.exercises) {
      const resolvedId = pe.exerciseId ?? opts.resolutions?.[pe.rawName] ?? null;
      const def = resolvedId ? getExerciseById(resolvedId, custom) : null;
      if (!def) {
        skipped.push({ reason: 'Exercise not resolved', line: pe.line, label: pe.rawName });
        continue;
      }
      if (pe.sets.length === 0) continue;
      const exId = opts.idFactory('notes_ex');
      const sets: WorkoutSet[] = pe.sets.map((s, idx) => {
        const mode: LoadMode = s.loadMode;
        const set: WorkoutSet = {
          id: opts.idFactory('notes_set'),
          setNumber: idx + 1,
          weightKg: s.weightKg,
          reps: s.reps ?? opts.failureRepsFallback ?? 0,
          setType: s.setType,
          isCompleted: true,
          rir: s.rir,
          effortSelected: s.rir !== null,
          loadMode: mode,
          bodyweightKgSnapshot: mode === 'external' || mode === 'per_side' ? null : opts.bodyweightKg ?? null,
        };
        return set;
      });
      exercises.push({
        id: exId,
        exerciseId: def.id,
        name: def.name,
        primaryMuscle: def.primaryMuscle,
        secondaryMuscle: def.secondaryMuscle ?? null,
        equipment: def.equipment,
        bodyweight: def.bodyweight,
        notes: pe.notes.length ? pe.notes.join('; ') : undefined,
        sets,
      });
    }

    if (exercises.length === 0) {
      skipped.push({ reason: 'No resolvable exercises', line: session.startLine, label: session.title ?? session.dateKey });
      continue;
    }
    workouts.push({
      id: workoutId,
      profileId: opts.profileId,
      dateKey: session.dateKey,
      name: session.title ?? 'Imported workout',
      durationMinutes: 0,
      notes: session.notes.length ? session.notes.join('; ') : undefined,
      exercises,
    });
  }
  return { workouts, skipped };
}
