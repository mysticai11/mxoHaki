import type { DomainIssue, LoadMode } from '../core/types';
import type { ExerciseMatchResult } from '../matching';
import type { SetType, WeightUnit } from '../types';

export const CSV_PARSER_VERSIONS = { strong: 1, hevy: 1, fitnotes: 1, haki: 1 } as const;
export type CsvFormat = keyof typeof CSV_PARSER_VERSIONS;

/** One logged set, normalized across every source app. Weights are always kilograms. */
export interface NormalizedSetRow {
  readonly dateKey: string;
  /** Local wall-clock `YYYY-MM-DDTHH:mm:ss` when the source has one. Never converted between timezones. */
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly workoutName: string;
  readonly durationMinutes: number | null;
  readonly exerciseName: string;
  readonly setIndex: number;
  readonly setType: SetType;
  readonly weightKg: number | null;
  readonly reps: number;
  readonly rir: number | null;
  readonly loadMode: LoadMode | null;
  readonly notes: string;
  readonly sourceLine: number;
}

export interface ParsedCsv {
  readonly format: CsvFormat;
  readonly parserVersion: number;
  readonly rows: readonly NormalizedSetRow[];
  readonly issues: readonly DomainIssue[];
}

export interface CsvParseOptions {
  /** Strong / FitNotes lbs exports don't always say so in the data; default 'kg'. */
  readonly weightUnit?: WeightUnit;
}

export interface ExerciseMappingPreview {
  readonly sourceName: string;
  readonly setCount: number;
  readonly match: ExerciseMatchResult;
  readonly autoAccepted: boolean;
  readonly exerciseId: string | null;
}

export interface ImportPreview {
  readonly format: CsvFormat;
  readonly parserVersion: number;
  readonly counts: {
    readonly workouts: number;
    readonly newWorkouts: number;
    readonly duplicateWorkouts: number;
    readonly exercises: number;
    readonly sets: number;
    readonly unmatchedExercises: number;
    readonly needsReview: number;
  };
  readonly dateRange: { readonly from: string; readonly to: string } | null;
  readonly mappings: readonly ExerciseMappingPreview[];
  readonly issues: readonly DomainIssue[];
}
