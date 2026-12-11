/**
 * HAKI Offline Multi-Date Session Splitter & Strong/Hevy/FitNotes CSV Parser — 100% Pure TypeScript
 */

import { addDaysToDateKey } from '../core/dateKey';
import { KG_TO_LB, parseDateKeyParts } from '../formatters';

const LB_TO_KG = 1 / KG_TO_LB;
import type { ExerciseDefinition, SetType, WeightUnit, WorkoutRecord } from '../types';
import { flagDuplicateSessions } from './duplicateDetector';
import { matchExerciseNameOffline } from './fuzzyMatcher';
import {
  parseCarriedLoadLine,
  parseRepOnlyLineWithCarriedLoad,
  parseSetLine,
  parseStandaloneSetCountLine,
  splitInlineExerciseAndSets,
  type CarriedLoadSpec,
} from './setGrammar';
import type { ParsedExerciseBlock, ParsedSession, ParsedSet, ParseResult } from './types';

const MONTH_MAP: Readonly<Record<string, number>> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const WEEKDAY_MAP: Readonly<Record<string, number>> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function formatYmd(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function stripLeadingNoise(raw: string): string {
  return raw
    .replace(/^\[?\d{1,4}[/-]\d{1,2}[/-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\]?\s*[-–]?\s*(?:[^:\n]{1,28}:\s*)?/i, '')
    .replace(/^[\s•◦▪︎‣*\-–—]+/, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDateHeading(
  line: string,
  anchorDateKey: string,
): { readonly dateKey: string; readonly titleRemainder: string } | null {
  const cleaned = stripLeadingNoise(line);
  if (!cleaned) return null;

  const anchorParts = parseDateKeyParts(anchorDateKey) ?? { year: 2026, month: 1, day: 1 };
  const anchorYear = anchorParts.year;

  // 1. ISO date: YYYY-MM-DD
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\b[\s:\-–—|]*(.*))?$/.exec(cleaned);
  if (isoMatch) {
    const dk = formatYmd(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (dk) return { dateKey: dk, titleRemainder: (isoMatch[4] ?? '').trim() };
  }

  // 2. US / Slash date: MM/DD/YYYY or MM/DD/YY
  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\b[\s:\-–—|]*(.*))?$/.exec(cleaned);
  if (slashMatch) {
    let year = Number(slashMatch[3]);
    if (year < 100) year += 2000;
    let m = Number(slashMatch[1]);
    let d = Number(slashMatch[2]);
    if (m > 12 && d <= 12) {
      const tmp = m;
      m = d;
      d = tmp;
    }
    const dk = formatYmd(year, m, d);
    if (dk) return { dateKey: dk, titleRemainder: (slashMatch[4] ?? '').trim() };
  }

  // 3. Relative: Today / Yesterday / Last Monday..Sunday
  const relMatch = /^(today|yesterday)(?:\b[\s:\-–—|]*(.*))?$/i.exec(cleaned);
  if (relMatch) {
    const dk =
      relMatch[1]!.toLowerCase() === 'yesterday'
        ? addDaysToDateKey(anchorDateKey, -1)
        : anchorDateKey;
    return { dateKey: dk, titleRemainder: (relMatch[2] ?? '').trim() };
  }

  const lastDayMatch = /^last\s+(sunday|sun|monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thurs|friday|fri|saturday|sat)(?:\b[\s:\-–—|]*(.*))?$/i.exec(
    cleaned,
  );
  if (lastDayMatch) {
    const targetDow = WEEKDAY_MAP[lastDayMatch[1]!.toLowerCase()];
    if (targetDow !== undefined) {
      const anchorDate = new Date(Date.UTC(anchorParts.year, anchorParts.month - 1, anchorParts.day));
      const anchorDow = anchorDate.getUTCDay();
      let delta = anchorDow - targetDow;
      if (delta <= 0) delta += 7;
      return {
        dateKey: addDaysToDateKey(anchorDateKey, -delta),
        titleRemainder: (lastDayMatch[2] ?? '').trim(),
      };
    }
  }

  // 4. "4 Dec", "4 Dec 2025", "Dec 4", "Dec 4, 2025"
  const dayMonMatch =
    /^(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s*(\d{4}))?(?:\b[\s:\-–—|]*(.*))?$/i.exec(
      cleaned,
    );
  if (dayMonMatch) {
    const day = Number(dayMonMatch[1]);
    const month = MONTH_MAP[dayMonMatch[2]!.toLowerCase()];
    const year = dayMonMatch[3] ? Number(dayMonMatch[3]) : anchorYear;
    if (month) {
      const dk = formatYmd(year, month, day);
      if (dk) return { dateKey: dk, titleRemainder: (dayMonMatch[4] ?? '').trim() };
    }
  }

  const monDayMatch =
    /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?(?:\b[\s:\-–—|]*(.*))?$/i.exec(
      cleaned,
    );
  if (monDayMatch) {
    const month = MONTH_MAP[monDayMatch[1]!.toLowerCase()];
    const day = Number(monDayMatch[2]);
    const year = monDayMatch[3] ? Number(monDayMatch[3]) : anchorYear;
    if (month) {
      const dk = formatYmd(year, month, day);
      if (dk) return { dateKey: dk, titleRemainder: (monDayMatch[4] ?? '').trim() };
    }
  }

  return null;
}

function splitCsvRow(line: string, delimiter = ','): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

function detectCsvFormat(headerLine: string): {
  readonly format: 'strong_csv' | 'hevy_csv' | 'fitnotes_csv';
  readonly delimiter: string;
} | null {
  const lower = headerLine.toLowerCase();
  const delimiter = lower.includes(';') && !lower.includes(',') ? ';' : ',';
  const cols = splitCsvRow(lower, delimiter).map((c) => c.replace(/^"|"$/g, '').trim());
  const has = (name: string) => cols.some((c) => c === name || c.includes(name));

  if (has('start_time') && has('exercise_title') && (has('weight_kg') || has('weight_lbs'))) {
    return { format: 'hevy_csv', delimiter };
  }
  if (has('date') && has('workout name') && has('exercise name') && has('set order')) {
    return { format: 'strong_csv', delimiter };
  }
  if (has('date') && has('exercise') && has('category') && (has('weight (kgs)') || has('weight (lbs)') || has('weight'))) {
    return { format: 'fitnotes_csv', delimiter };
  }
  return null;
}

function parseCsvDateAndTime(raw: string, fallbackDateKey: string): { dateKey: string; completedTime: string } {
  const cleaned = raw.trim();
  const iso = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2}))?/.exec(cleaned);
  if (iso) {
    const dk = formatYmd(Number(iso[1]), Number(iso[2]), Number(iso[3])) ?? fallbackDateKey;
    const hh = iso[4] ? pad2(Number(iso[4])) : '18';
    const mm = iso[5] ? pad2(Number(iso[5])) : '00';
    return { dateKey: dk, completedTime: `${hh}:${mm}` };
  }
  // Hevy format: "12 Dec 2025, 18:15"
  const hevy = /(\d{1,2})\s+([a-zA-Z]{3,9})\s+(\d{4})(?:,?\s*(\d{1,2}):(\d{2}))?/.exec(cleaned);
  if (hevy) {
    const m = MONTH_MAP[hevy[2]!.toLowerCase()];
    const dk = m ? formatYmd(Number(hevy[3]), m, Number(hevy[1])) ?? fallbackDateKey : fallbackDateKey;
    const hh = hevy[4] ? pad2(Number(hevy[4])) : '18';
    const mm = hevy[5] ? pad2(Number(hevy[5])) : '00';
    return { dateKey: dk, completedTime: `${hh}:${mm}` };
  }
  return { dateKey: fallbackDateKey, completedTime: '18:00' };
}

function parseDurationMinutesFromRaw(raw: string): number {
  const s = raw.trim().toLowerCase();
  if (!s) return 45;
  const hMatch = /(\d+)\s*h/.exec(s);
  const mMatch = /(\d+)\s*m/.exec(s);
  if (hMatch || mMatch) {
    const total = (hMatch ? Number(hMatch[1]) * 60 : 0) + (mMatch ? Number(mMatch[1]) : 0);
    return Math.max(1, Math.min(360, total || 45));
  }
  const num = Number(s);
  if (Number.isFinite(num) && num > 0) {
    // Strong sometimes exports seconds if > 360
    const mins = num > 360 ? Math.round(num / 60) : Math.round(num);
    return Math.max(1, Math.min(360, mins));
  }
  return 45;
}

function parseCsvSetType(raw: string): SetType {
  const lower = raw.trim().toLowerCase();
  if (lower === 'w' || lower.includes('warm')) return 'warmup';
  if (lower === 'd' || lower.includes('drop')) return 'drop';
  if (lower === 'f' || lower.includes('fail')) return 'failure';
  return 'working';
}

function parseCsvImport(params: {
  readonly lines: readonly string[];
  readonly format: 'strong_csv' | 'hevy_csv' | 'fitnotes_csv';
  readonly delimiter: string;
  readonly defaultUnit: WeightUnit;
  readonly anchorDateKey: string;
  readonly customExercises: readonly ExerciseDefinition[];
  readonly existingWorkouts: readonly WorkoutRecord[];
}): ParseResult {
  const headers = splitCsvRow(params.lines[0] ?? '', params.delimiter).map((h) => h.toLowerCase());
  const colIdx = (pred: (h: string) => boolean) => headers.findIndex(pred);

  const dateCol = colIdx((h) => h === 'date' || h === 'start_time');
  const titleCol = colIdx((h) => h === 'workout name' || h === 'title');
  const durationCol = colIdx((h) => h === 'duration');
  const exerciseCol = colIdx((h) => h === 'exercise name' || h === 'exercise_title' || h === 'exercise');
  const weightKgCol = colIdx((h) => h === 'weight_kg' || h === 'weight (kgs)');
  const weightLbCol = colIdx((h) => h === 'weight_lbs' || h === 'weight (lbs)');
  const weightGenericCol = colIdx((h) => h === 'weight');
  const repsCol = colIdx((h) => h === 'reps');
  const rpeCol = colIdx((h) => h === 'rpe');
  const setTypeCol = colIdx((h) => h === 'set_type' || h === 'set order');
  const notesCol = colIdx((h) => h === 'workout notes' || h === 'description' || h === 'notes' || h === 'comment');

  const csvUnit: WeightUnit =
    weightLbCol >= 0 && weightKgCol < 0 ? 'lb' : weightKgCol >= 0 ? 'kg' : params.defaultUnit;

  interface MutableSession {
    readonly key: string;
    title: string;
    dateKey: string;
    completedTime: string;
    durationMinutes: number;
    notes: string[];
    readonly exercises: Map<string, { rawName: string; sets: ParsedSet[] }>;
  }

  const sessionMap = new Map<string, MutableSession>();
  const warnings: string[] = [];
  let setSeq = 1;

  for (let i = 1; i < params.lines.length; i += 1) {
    const rawLine = params.lines[i]?.trim();
    if (!rawLine) continue;
    const cells = splitCsvRow(rawLine, params.delimiter);
    const exName = (exerciseCol >= 0 ? cells[exerciseCol] : '')?.trim() ?? '';
    if (!exName) continue;

    const rawDate = (dateCol >= 0 ? cells[dateCol] : '') ?? '';
    const { dateKey, completedTime } = parseCsvDateAndTime(rawDate, params.anchorDateKey);
    const title = ((titleCol >= 0 ? cells[titleCol] : '')?.trim() || 'Imported Session');
    const durationMinutes =
      durationCol >= 0 ? parseDurationMinutesFromRaw(cells[durationCol] ?? '') : 45;

    const rawWeight =
      (weightKgCol >= 0 ? cells[weightKgCol] : undefined) ??
      (weightLbCol >= 0 ? cells[weightLbCol] : undefined) ??
      (weightGenericCol >= 0 ? cells[weightGenericCol] : undefined) ??
      '';
    const rawReps = (repsCol >= 0 ? cells[repsCol] : '') ?? '';
    const repsNum = Math.round(Number(rawReps.replace(',', '.')));
    if (!Number.isFinite(repsNum) || repsNum <= 0) continue;

    const weightNum = rawWeight.trim() === '' ? null : Number(rawWeight.replace(',', '.'));
    const safeDisplay =
      weightNum !== null && Number.isFinite(weightNum) && weightNum >= 0
        ? Math.round(Math.min(csvUnit === 'lb' ? 2204 : 1000, weightNum) * 100) / 100
        : null;
    const weightKg =
      safeDisplay !== null
        ? Math.round(Math.min(1000, csvUnit === 'lb' ? safeDisplay * LB_TO_KG : safeDisplay) * 100) / 100
        : null;

    const rpeRaw = rpeCol >= 0 ? Number((cells[rpeCol] ?? '').replace(',', '.')) : NaN;
    const rir = Number.isFinite(rpeRaw) && rpeRaw > 0 ? Math.max(0, Math.min(4, Math.round(10 - rpeRaw))) : null;
    const setType = setTypeCol >= 0 ? parseCsvSetType(cells[setTypeCol] ?? '') : 'working';

    const sessKey = `${dateKey}|${title}`;
    let sess = sessionMap.get(sessKey);
    if (!sess) {
      sess = {
        key: sessKey,
        title,
        dateKey,
        completedTime,
        durationMinutes,
        notes: [],
        exercises: new Map(),
      };
      sessionMap.set(sessKey, sess);
    }

    const noteCell = notesCol >= 0 ? (cells[notesCol] ?? '').trim() : '';
    if (noteCell && !sess.notes.includes(noteCell)) {
      sess.notes.push(noteCell);
    }

    const exKey = exName.toLowerCase();
    let exBucket = sess.exercises.get(exKey);
    if (!exBucket) {
      exBucket = { rawName: exName, sets: [] };
      sess.exercises.set(exKey, exBucket);
    }

    exBucket.sets.push({
      id: `csv_set_${setSeq++}`,
      weightKg,
      displayWeight: safeDisplay,
      unit: csvUnit,
      reps: Math.max(1, Math.min(200, repsNum)),
      setType,
      loadMode: weightKg === 0 ? 'bw' : null,
      rir,
      rawText: rawLine,
    });
  }

  let sIdx = 1;
  const rawSessions: ParsedSession[] = [];
  for (const sess of sessionMap.values()) {
    let eIdx = 1;
    const exercises: ParsedExerciseBlock[] = [];
    for (const exBucket of sess.exercises.values()) {
      const match = matchExerciseNameOffline(exBucket.rawName, params.customExercises);
      exercises.push({
        id: `csv_ex_${sIdx}_${eIdx++}`,
        rawName: exBucket.rawName,
        match,
        isCustomFallback: match.exerciseId === null,
        customName: exBucket.rawName,
        dumbbellPairHalved: false,
        sets: exBucket.sets,
      });
    }
    if (exercises.length > 0) {
      rawSessions.push({
        id: `csv_sess_${sIdx++}`,
        title: sess.title,
        dateKey: sess.dateKey,
        completedTime: sess.completedTime,
        durationMinutes: sess.durationMinutes,
        notes: sess.notes.join(' · '),
        exercises,
        isDuplicate: false,
        duplicateReason: null,
        skipDuplicate: false,
      });
    }
  }

  if (rawSessions.length === 0) {
    warnings.push('No valid workout rows were found in the CSV.');
  }

  const flagged = flagDuplicateSessions(rawSessions, params.existingWorkouts, params.customExercises);
  return {
    detectedFormat: params.format,
    sessions: flagged,
    warnings,
    unparsedNotes: [],
  };
}

function looksLikeSessionTitleHeading(cleaned: string): boolean {
  if (cleaned.length > 56 || cleaned.length < 3) return false;
  if (/\d/.test(cleaned) && !/\b(?:day\s*\d|week\s*\d|upper\s*[ab12]|lower\s*[ab12]|full\s*body\s*[ab12])\b/i.test(cleaned)) {
    return false;
  }
  return /\b(?:push|pull|legs|upper|lower|full\s*body|chest\s*(?:&|and)?\s*(?:tri|back)|back\s*(?:&|and)?\s*bi|arms|shoulders|hypertrophy|strength|workout|session|day\s*[a-d1-7])\b/i.test(
    cleaned,
  );
}

export const MAX_IMPORT_TEXT_BYTES = 512 * 1024;
export const MAX_IMPORT_LINES = 5_000;
export const MAX_EXERCISE_NAME_LENGTH = 80;

export function parseWorkoutTextOffline(params: {
  readonly rawText: string;
  readonly defaultUnit?: WeightUnit;
  readonly anchorDateKey: string;
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly existingWorkouts?: readonly WorkoutRecord[];
}): ParseResult {
  const defaultUnit = params.defaultUnit ?? 'kg';
  const customExercises = params.customExercises ?? [];
  const existingWorkouts = params.existingWorkouts ?? [];
  const rawInput = params.rawText ?? '';
  const warnings: string[] = [];

  let boundedInput = rawInput;
  if (boundedInput.length > MAX_IMPORT_TEXT_BYTES) {
    boundedInput = boundedInput.slice(0, MAX_IMPORT_TEXT_BYTES);
    warnings.push('Input exceeded 512 KB and was truncated for safety.');
  }

  const text = boundedInput.replace(/\r\n/g, '\n').trim();

  if (!text) {
    return {
      detectedFormat: 'freeform',
      sessions: [],
      warnings: ['Paste workout notes or upload a CSV to preview.'],
      unparsedNotes: [],
    };
  }

  let rawLines = text.split('\n');
  if (rawLines.length > MAX_IMPORT_LINES) {
    rawLines = rawLines.slice(0, MAX_IMPORT_LINES);
    warnings.push(`Input exceeded ${MAX_IMPORT_LINES} lines and was truncated for safety.`);
  }

  const firstNonEmpty = rawLines.find((l) => l.trim().length > 0) ?? '';
  const csvMeta = detectCsvFormat(firstNonEmpty);
  if (csvMeta) {
    const csvRes = parseCsvImport({
      lines: rawLines.filter((l) => l.trim().length > 0),
      format: csvMeta.format,
      delimiter: csvMeta.delimiter,
      defaultUnit,
      anchorDateKey: params.anchorDateKey,
      customExercises,
      existingWorkouts,
    });
    return warnings.length > 0
      ? { ...csvRes, warnings: [...warnings, ...csvRes.warnings] }
      : csvRes;
  }

  interface DraftSession {
    title: string;
    dateKey: string;
    completedTime: string;
    notes: string[];
    exercises: ParsedExerciseBlock[];
  }

  const drafts: DraftSession[] = [];
  const unparsedNotes: string[] = [];
  const matchCache = new Map<string, ReturnType<typeof matchExerciseNameOffline>>();

  const matchCached = (candidateName: string) => {
    const capped = candidateName.trim().slice(0, MAX_EXERCISE_NAME_LENGTH);
    const cached = matchCache.get(capped);
    if (cached) return cached;
    const res = matchExerciseNameOffline(capped, customExercises);
    matchCache.set(capped, res);
    return res;
  };

  let currentSession: DraftSession | null = null;
  let currentExercise: {
    readonly id: string;
    readonly rawName: string;
    readonly match: ReturnType<typeof matchExerciseNameOffline>;
    carriedLoad: CarriedLoadSpec | null;
    pendingSetCount: number | null;
    sets: ParsedSet[];
  } | null = null;
  let exCounter = 1;
  let setLineCounter = 1;

  const ensureSession = () => {
    if (!currentSession) {
      currentSession = {
        title: 'Imported Workout',
        dateKey: params.anchorDateKey,
        completedTime: '18:00',
        notes: [],
        exercises: [],
      };
      drafts.push(currentSession);
    }
    return currentSession;
  };

  const flushExercise = () => {
    if (!currentExercise) return;
    const sess = ensureSession();
    if (currentExercise.sets.length > 0) {
      sess.exercises.push({
        id: currentExercise.id,
        rawName: currentExercise.rawName,
        match: currentExercise.match,
        isCustomFallback: currentExercise.match.exerciseId === null,
        customName: currentExercise.rawName,
        dumbbellPairHalved: false,
        sets: currentExercise.sets,
      });
    } else {
      // Unattached heading with 0 parsed sets -> keep as note so nothing is silently lost
      sess.notes.push(currentExercise.rawName);
      unparsedNotes.push(currentExercise.rawName);
    }
    currentExercise = null;
  };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Guard against pathological ultra-long lines (> 1024 chars cannot be structured set/heading lines)
    if (trimmed.length > 1024) {
      const snippet = trimmed.slice(0, MAX_EXERCISE_NAME_LENGTH);
      const sess = ensureSession();
      sess.notes.push(snippet);
      unparsedNotes.push(snippet);
      continue;
    }

    // 1. Check if line is a date heading (starts a new session block)
    const dateHead = parseDateHeading(trimmed, params.anchorDateKey);
    if (dateHead) {
      flushExercise();
      const title = dateHead.titleRemainder || 'Imported Workout';
      currentSession = {
        title,
        dateKey: dateHead.dateKey,
        completedTime: '18:00',
        notes: [],
        exercises: [],
      };
      drafts.push(currentSession);
      continue;
    }

    // 2. Check if line belongs to the active exercise (full set line, carried load/rod math, standalone set count, or carried-load rep line)
    if (currentExercise) {
      const strippedLine = stripLeadingNoise(trimmed);
      const pureSets = parseSetLine(
        strippedLine,
        defaultUnit,
        `ps_${exCounter}_${setLineCounter++}`,
      );
      if (pureSets.length > 0) {
        currentExercise.sets.push(...pureSets);
        const lastWithWeight = [...pureSets]
          .reverse()
          .find((s) => s.displayWeight !== null && s.weightKg !== null);
        if (lastWithWeight && lastWithWeight.displayWeight !== null && lastWithWeight.weightKg !== null) {
          currentExercise.carriedLoad = {
            displayWeight: lastWithWeight.displayWeight,
            weightKg: lastWithWeight.weightKg,
            unit: lastWithWeight.unit,
          };
        }
        currentExercise.pendingSetCount = null;
        continue;
      }

      const carriedLoad = parseCarriedLoadLine(
        strippedLine,
        defaultUnit,
        `${currentExercise.rawName} ${currentExercise.match.exerciseName}`,
      );
      if (carriedLoad) {
        currentExercise.carriedLoad = carriedLoad;
        continue;
      }

      const standaloneSetCount = parseStandaloneSetCountLine(strippedLine);
      if (standaloneSetCount !== null) {
        currentExercise.pendingSetCount = standaloneSetCount;
        continue;
      }

      if (currentExercise.carriedLoad) {
        const carriedSets = parseRepOnlyLineWithCarriedLoad(
          strippedLine,
          currentExercise.carriedLoad,
          currentExercise.pendingSetCount,
          `ps_${exCounter}_${setLineCounter++}`,
        );
        if (carriedSets.length > 0) {
          currentExercise.sets.push(...carriedSets);
          // Consume pendingSetCount once while preserving carriedLoad for subsequent rep lines
          currentExercise.pendingSetCount = null;
          continue;
        }
      }
    }

    // 3. Check if line is an inline combined "Exercise 3x8 @ 80kg" line
    const inline = splitInlineExerciseAndSets(trimmed, defaultUnit);
    if (inline) {
      flushExercise();
      const sess = ensureSession();
      const cappedName = inline.exercisePart.trim().slice(0, MAX_EXERCISE_NAME_LENGTH);
      const match = matchCached(cappedName);
      sess.exercises.push({
        id: `ex_${exCounter++}`,
        rawName: cappedName,
        match,
        isCustomFallback: match.exerciseId === null,
        customName: cappedName,
        dumbbellPairHalved: false,
        sets: inline.sets,
      });
      continue;
    }

    const cleaned = stripLeadingNoise(trimmed).replace(/^\d{1,2}[.)]\s+/, '').replace(/[:\-–—]+$/, '').trim();
    if (!cleaned) continue;

    // Long prose lines (> 80 chars) bypass fuzzy matcher directly
    if (cleaned.length > MAX_EXERCISE_NAME_LENGTH) {
      const sess = ensureSession();
      sess.notes.push(cleaned);
      unparsedNotes.push(cleaned);
      continue;
    }

    // 4. Standalone session heading ("Push Day", "Upper A") when no exercises logged in current session yet or starting fresh
    if (looksLikeSessionTitleHeading(cleaned)) {
      const matchCheck = matchCached(cleaned);
      if (matchCheck.confidence !== 'high') {
        flushExercise();
        if (currentSession && currentSession.exercises.length === 0 && currentSession.title === 'Imported Workout') {
          currentSession.title = cleaned;
        } else {
          currentSession = {
            title: cleaned,
            dateKey: currentSession?.dateKey ?? params.anchorDateKey,
            completedTime: '18:00',
            notes: [],
            exercises: [],
          };
          drafts.push(currentSession);
        }
        continue;
      }
    }

    // 5. Reject obvious pure-prose sentences (>7 words and low catalog match) -> attach to notes
    const wordCount = cleaned.split(/\s+/).length;
    const match = matchCached(cleaned);
    const isLikelyProse =
      (wordCount >= 7 && match.confidence === 'low') ||
      /\b(?:felt|tired|sleep|slept|sore|pain|great\s+session|good\s+pump|notes?:|knee\s+felt|shoulder\s+felt)\b/i.test(
        cleaned,
      );

    if (isLikelyProse) {
      const sess = ensureSession();
      sess.notes.push(cleaned);
      unparsedNotes.push(cleaned);
      continue;
    }

    // 6. Exercise heading expecting set lines below
    if (/[a-zA-Z]{2,}/.test(cleaned)) {
      flushExercise();
      ensureSession();
      currentExercise = {
        id: `ex_${exCounter++}`,
        rawName: cleaned,
        match,
        carriedLoad: null,
        pendingSetCount: null,
        sets: [],
      };
    } else {
      unparsedNotes.push(cleaned);
    }
  }

  flushExercise();

  const nonEmptySessions: ParsedSession[] = drafts
    .filter((d) => d.exercises.length > 0)
    .map((d, idx) => {
      const totalSets = d.exercises.reduce((sum, ex) => sum + ex.sets.length, 0);
      const estMins = Math.max(15, Math.min(120, Math.round(totalSets * 2.8 + 8)));
      return {
        id: `imp_sess_${idx + 1}`,
        title: d.title,
        dateKey: d.dateKey,
        completedTime: d.completedTime,
        durationMinutes: estMins,
        notes: d.notes.join(' · '),
        exercises: d.exercises,
        isDuplicate: false,
        duplicateReason: null,
        skipDuplicate: false,
      };
    });

  if (nonEmptySessions.length === 0) {
    warnings.push('No exercise sets could be parsed. Try formats like "Bench Press 3x8 @ 80kg".');
  }

  const flagged = flagDuplicateSessions(nonEmptySessions, existingWorkouts, customExercises);
  return {
    detectedFormat: 'freeform',
    sessions: flagged,
    warnings,
    unparsedNotes,
  };
}
