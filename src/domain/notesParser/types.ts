import type { LoadMode, DomainIssue } from '../core/types';
import type { ExerciseMatchResult } from '../matching';
import type { SetType, WeightUnit } from '../types';

export const NOTES_PARSER_VERSION = 1;

export interface ParsedSet {
  readonly weightKg: number | null;
  /** null only for "to failure" sets whose reps weren't written (e.g. `2x F`). */
  readonly reps: number | null;
  readonly toFailure: boolean;
  readonly setType: SetType;
  readonly rir: number | null;
  readonly rirSource: 'rir' | 'rpe' | null;
  readonly loadMode: LoadMode;
  readonly sourceText: string;
}

export interface ParsedExercise {
  readonly rawName: string;
  readonly line: number;
  readonly match: ExerciseMatchResult;
  /** Resolved catalog id, or null when unmatched / needs the user's decision. */
  readonly exerciseId: string | null;
  /** True when the app must ask the user before importing this exercise. */
  readonly needsReview: boolean;
  readonly sets: readonly ParsedSet[];
  readonly notes: readonly string[];
  readonly issues: readonly DomainIssue[];
}

export interface ParsedSession {
  readonly dateKey: string | null;
  readonly dateRaw: string | null;
  readonly title: string | null;
  readonly startLine: number;
  readonly exercises: readonly ParsedExercise[];
  readonly notes: readonly string[];
  readonly issues: readonly DomainIssue[];
}

export interface ParsedNotes {
  readonly parserVersion: number;
  readonly sessions: readonly ParsedSession[];
  readonly issues: readonly DomainIssue[];
  /** Dates that appear more than once inside the pasted text. */
  readonly duplicateDates: readonly string[];
  /** Dates that already have a workout in the user's history. */
  readonly existingDates: readonly string[];
  readonly stats: {
    readonly sessions: number;
    readonly exercises: number;
    readonly sets: number;
    readonly unmatchedExercises: number;
    readonly needsReview: number;
  };
}

export interface ParseNotesOptions {
  /** Unit for numbers written without a unit. Default 'kg'. */
  readonly defaultUnit?: WeightUnit;
  /** How to read `06/12` style dates. Default 'dmy'. */
  readonly dateOrder?: 'dmy' | 'mdy';
  /** Local "today" (YYYY-MM-DD). Used to infer missing years and to date undated notes. */
  readonly todayKey?: string;
  /** Used when a date has no year and `todayKey` is absent. */
  readonly defaultYear?: number;
  readonly customExercises?: readonly import('../types').ExerciseDefinition[];
  /** Date keys that already have workouts (flags `date_exists_in_history`). */
  readonly existingDateKeys?: readonly string[];
  /** Matches below this confidence need review. Default 0.82. */
  readonly minConfidence?: number;
}
