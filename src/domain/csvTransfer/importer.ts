/**
 * CSV import preview / build / export. Preview is pure and cheap (run it before the user commits);
 * build is deterministic (stable ids) so importing the same file twice never duplicates history.
 */

import type { DomainIssue, IdFactory } from '../core/types';
import { kgToUnit } from '../formatters';
import { getExerciseById, normalizeExerciseName } from '../exercises/catalog';
import { isAutoAcceptable, matchExercise, type ExerciseMatchResult } from '../matching';
import type { ExerciseDefinition, WeightUnit, WorkoutExercise, WorkoutRecord, WorkoutSet } from '../types';
import { toCsv } from './csv';
import { HAKI_CSV_HEADERS, parseCsvText } from './formats';
import {
  CSV_PARSER_VERSIONS,
  type CsvFormat,
  type ExerciseMappingPreview,
  type ImportPreview,
  type NormalizedSetRow,
  type ParsedCsv,
} from './types';

function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Order-insensitive-to-ids signature used to detect "same workout" across apps and re-imports. */
export function workoutSignature(w: Pick<WorkoutRecord, 'dateKey' | 'exercises'>): string {
  const parts = w.exercises.map((e) => {
    const sets = e.sets
      .filter((s) => s.isCompleted !== false && s.setType !== 'warmup')
      .map((s) => String(round2(s.weightKg ?? 0)) + ':' + String(s.reps ?? 0))
      .join(',');
    return e.exerciseId + '=' + sets;
  });
  return w.dateKey + '|' + parts.sort().join(';');
}

interface Group {
  readonly key: string;
  readonly rows: NormalizedSetRow[];
}

function groupRows(parsed: ParsedCsv): Group[] {
  const groups = new Map<string, Group>();
  for (const r of parsed.rows) {
    const key = parsed.format === 'fitnotes' ? r.dateKey : (r.startedAt ?? r.dateKey) + '|' + r.workoutName;
    let g = groups.get(key);
    if (!g) {
      g = { key, rows: [] };
      groups.set(key, g);
    }
    g.rows.push(r);
  }
  return [...groups.values()];
}

function sourceNames(parsed: ParsedCsv): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of parsed.rows) out.set(r.exerciseName, (out.get(r.exerciseName) ?? 0) + 1);
  return out;
}

export interface PreviewOptions {
  readonly format?: CsvFormat;
  readonly weightUnit?: WeightUnit;
  readonly existingWorkouts?: readonly WorkoutRecord[];
  readonly customExercises?: readonly ExerciseDefinition[];
  readonly minConfidence?: number;
  /** Mapping the user already confirmed in a previous import: sourceName -> exerciseId. */
  readonly savedMappings?: Readonly<Record<string, string>>;
}

export interface PreviewResult {
  readonly parsed: ParsedCsv | null;
  readonly preview: ImportPreview | null;
  readonly error: string | null;
}

function mapName(
  name: string,
  opts: PreviewOptions
): { match: ExerciseMatchResult; exerciseId: string | null; auto: boolean } {
  const saved = opts.savedMappings?.[name];
  if (saved && getExerciseById(saved, opts.customExercises ?? [])) {
    const match = matchExercise(saved, { customExercises: opts.customExercises });
    return { match, exerciseId: saved, auto: true };
  }
  const match = matchExercise(name, { customExercises: opts.customExercises });
  const auto = isAutoAcceptable(match, opts.minConfidence ?? 0.82);
  return { match, exerciseId: auto && match.best ? match.best.exerciseId : null, auto };
}

export function previewCsvImport(text: string, opts: PreviewOptions = {}): PreviewResult {
  const parsed = parseCsvText(text, { format: opts.format, weightUnit: opts.weightUnit });
  if (!parsed) {
    return { parsed: null, preview: null, error: 'Unrecognized CSV. Supported: Strong, Hevy, FitNotes and HAKI exports.' };
  }
  const mappings: ExerciseMappingPreview[] = [];
  const idByName = new Map<string, string | null>();
  for (const [name, count] of sourceNames(parsed)) {
    const m = mapName(name, opts);
    idByName.set(name, m.exerciseId);
    mappings.push({ sourceName: name, setCount: count, match: m.match, autoAccepted: m.auto, exerciseId: m.exerciseId });
  }
  mappings.sort((a, b) => b.setCount - a.setCount);

  const existing = opts.existingWorkouts ?? [];
  const existingSigs = new Set(existing.map(workoutSignature));
  const existingIds = new Set(existing.map((w) => w.id));
  const groups = groupRows(parsed);
  let dupes = 0;
  const dates: string[] = [];
  for (const g of groups) {
    const first = g.rows[0]!;
    dates.push(first.dateKey);
    const id = makeWorkoutId(parsed.format, g.key);
    const probe: Pick<WorkoutRecord, 'dateKey' | 'exercises'> = {
      dateKey: first.dateKey,
      exercises: exercisesForSignature(g.rows, idByName),
    };
    if (existingIds.has(id) || existingSigs.has(workoutSignature(probe))) dupes += 1;
  }
  dates.sort();
  const unmatched = mappings.filter((m) => m.exerciseId === null && m.match.status === 'unmatched').length;
  const review = mappings.filter((m) => m.exerciseId === null).length;
  const preview: ImportPreview = {
    format: parsed.format,
    parserVersion: CSV_PARSER_VERSIONS[parsed.format],
    counts: {
      workouts: groups.length,
      newWorkouts: groups.length - dupes,
      duplicateWorkouts: dupes,
      exercises: mappings.length,
      sets: parsed.rows.length,
      unmatchedExercises: unmatched,
      needsReview: review,
    },
    dateRange: dates.length ? { from: dates[0]!, to: dates[dates.length - 1]! } : null,
    mappings,
    issues: parsed.issues,
  };
  return { parsed, preview, error: null };
}

function makeWorkoutId(format: CsvFormat, key: string): string {
  return 'csv_' + format + '_' + fnv1a(key);
}

function exercisesForSignature(
  rows: readonly NormalizedSetRow[],
  idByName: ReadonlyMap<string, string | null>
): WorkoutExercise[] {
  const byEx = new Map<string, NormalizedSetRow[]>();
  for (const r of rows) {
    const id = idByName.get(r.exerciseName) ?? 'unmapped:' + normalizeExerciseName(r.exerciseName);
    byEx.set(id, [...(byEx.get(id) ?? []), r]);
  }
  return [...byEx.entries()].map(([exerciseId, rs]) => ({
    id: exerciseId,
    exerciseId,
    name: exerciseId,
    sets: rs.map(
      (r, i): WorkoutSet => ({
        id: String(i),
        setNumber: i + 1,
        weightKg: r.weightKg,
        reps: r.reps,
        setType: r.setType,
        isCompleted: true,
      })
    ),
  }));
}

export interface BuildOptions extends PreviewOptions {
  readonly profileId: string;
  readonly idFactory: IdFactory;
  /** User decisions for unmatched names: sourceName -> exerciseId. */
  readonly resolutions?: Readonly<Record<string, string>>;
  /** Create a custom exercise for names with no resolution instead of skipping their sets. */
  readonly createCustomForUnmatched?: boolean;
  readonly bodyweightKg?: number | null;
}

export interface BuildResult {
  readonly workouts: readonly WorkoutRecord[];
  readonly duplicateWorkouts: readonly WorkoutRecord[];
  readonly newCustomExercises: readonly ExerciseDefinition[];
  readonly skippedSets: number;
  readonly issues: readonly DomainIssue[];
}

function slug(name: string): string {
  return normalizeExerciseName(name).replace(/\s+/g, '_').slice(0, 40) || 'exercise';
}

export function buildCsvImport(parsed: ParsedCsv, opts: BuildOptions): BuildResult {
  const custom: ExerciseDefinition[] = [];
  const idByName = new Map<string, string | null>();
  const issues: DomainIssue[] = [];
  for (const name of sourceNames(parsed).keys()) {
    const resolved = opts.resolutions?.[name];
    if (resolved && getExerciseById(resolved, [...(opts.customExercises ?? []), ...custom])) {
      idByName.set(name, resolved);
      continue;
    }
    const m = mapName(name, opts);
    if (m.exerciseId) {
      idByName.set(name, m.exerciseId);
    } else if (opts.createCustomForUnmatched) {
      const def: ExerciseDefinition = {
        id: 'custom_' + slug(name),
        name,
        primaryMuscle: 'other',
        movementPattern: 'isolation',
        equipment: 'machine',
        swapGroup: 'custom',
        sets: 3,
        reps: '8-12',
        rest: 90,
        cue: '',
        isCustom: true,
      };
      if (!custom.some((c) => c.id === def.id)) custom.push(def);
      idByName.set(name, def.id);
      issues.push({ code: 'custom_created', message: 'Created custom exercise "' + name + '".', severity: 'info' });
    } else {
      idByName.set(name, null);
    }
  }

  const allCustom = [...(opts.customExercises ?? []), ...custom];
  const existing = opts.existingWorkouts ?? [];
  const existingSigs = new Set(existing.map(workoutSignature));
  const existingIds = new Set(existing.map((w) => w.id));
  const seenIds = new Set<string>();

  const workouts: WorkoutRecord[] = [];
  const duplicates: WorkoutRecord[] = [];
  let skipped = 0;

  for (const g of groupRows(parsed)) {
    const first = g.rows[0]!;
    const byEx = new Map<string, NormalizedSetRow[]>();
    for (const r of g.rows) {
      const id = idByName.get(r.exerciseName) ?? null;
      if (!id) {
        skipped += 1;
        continue;
      }
      byEx.set(id, [...(byEx.get(id) ?? []), r]);
    }
    if (byEx.size === 0) continue;

    const exercises: WorkoutExercise[] = [...byEx.entries()].map(([exerciseId, rs]) => {
      const def = getExerciseById(exerciseId, allCustom);
      return {
        id: opts.idFactory('csv_ex'),
        exerciseId,
        name: def?.name ?? rs[0]!.exerciseName,
        primaryMuscle: def?.primaryMuscle,
        secondaryMuscle: def?.secondaryMuscle ?? null,
        equipment: def?.equipment,
        bodyweight: def?.bodyweight,
        notes: [...new Set(rs.map((r) => r.notes).filter(Boolean))].join(' · ') || undefined,
        sets: rs.map(
          (r, i): WorkoutSet => ({
            id: opts.idFactory('csv_set'),
            setNumber: i + 1,
            weightKg: r.weightKg,
            reps: r.reps,
            setType: r.setType,
            isCompleted: true,
            rir: r.rir,
            effortSelected: r.rir !== null,
            loadMode: r.loadMode ?? null,
            bodyweightKgSnapshot: r.loadMode && r.loadMode !== 'external' && r.loadMode !== 'per_side' ? opts.bodyweightKg ?? null : null,
          })
        ),
      };
    });

    const id = makeWorkoutId(parsed.format, g.key);
    const record: WorkoutRecord = {
      id,
      profileId: opts.profileId,
      dateKey: first.dateKey,
      name: first.workoutName,
      startTime: first.startedAt,
      endTime: first.endedAt,
      durationMinutes: first.durationMinutes ?? 0,
      exercises,
    };
    const isDup = existingIds.has(id) || seenIds.has(id) || existingSigs.has(workoutSignature(record));
    seenIds.add(id);
    (isDup ? duplicates : workouts).push(record);
  }

  return { workouts, duplicateWorkouts: duplicates, newCustomExercises: custom, skippedSets: skipped, issues };
}

// ---------------------------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------------------------

export function exportWorkoutsToCsv(
  workouts: readonly WorkoutRecord[],
  options: { readonly weightUnit?: WeightUnit } = {}
): string {
  const unit = options.weightUnit ?? 'kg';
  const headers = HAKI_CSV_HEADERS.map((h) => (h === 'Weight (kg)' ? (unit === 'lb' ? 'Weight (lb)' : 'Weight (kg)') : h));
  const rows: (string | number | null)[][] = [headers as unknown as string[]];
  const sorted = [...workouts].sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.id.localeCompare(b.id));
  for (const w of sorted) {
    for (const ex of w.exercises) {
      ex.sets.forEach((s, i) => {
        if (s.isCompleted === false) return;
        rows.push([
          w.dateKey,
          w.name,
          w.startTime ?? '',
          w.durationMinutes,
          ex.name,
          ex.exerciseId,
          i + 1,
          s.setType,
          s.weightKg === null || s.weightKg === undefined ? '' : round2(kgToUnit(s.weightKg, unit)),
          s.reps ?? 0,
          s.rir ?? '',
          s.loadMode ?? '',
          ex.notes ?? '',
        ]);
      });
    }
  }
  return toCsv(rows);
}
