/**
 * HAKI Offline Smart Text & CSV Import Engine Types — 100% Pure TypeScript (Zero DOM)
 */

import type { LoadMode } from '../core/types';
import type { EquipmentType, SetType, WeightUnit } from '../types';

export type ImportMode = 'baseline' | 'history' | 'retro_session';

export interface ExerciseMatchCandidate {
  readonly exerciseId: string;
  readonly name: string;
  readonly equipment: EquipmentType;
  readonly score: number;
}

export interface ExerciseMatchResult {
  readonly exerciseId: string | null;
  readonly exerciseName: string;
  readonly equipment: EquipmentType | null;
  readonly confidence: 'high' | 'medium' | 'low';
  readonly score: number;
  readonly candidates: readonly ExerciseMatchCandidate[];
  readonly detectedEquipmentHint: EquipmentType | null;
}

export interface ParsedSet {
  readonly id: string;
  readonly weightKg: number | null;
  readonly displayWeight: number | null;
  readonly unit: WeightUnit;
  readonly reps: number;
  readonly setType: SetType;
  readonly loadMode: LoadMode | null;
  readonly rir: number | null;
  readonly rawText: string;
}

export interface ParsedExerciseBlock {
  readonly id: string;
  readonly rawName: string;
  readonly match: ExerciseMatchResult;
  readonly isCustomFallback: boolean;
  readonly customName: string;
  readonly dumbbellPairHalved: boolean;
  readonly sets: readonly ParsedSet[];
}

export interface ParsedSession {
  readonly id: string;
  readonly title: string;
  readonly dateKey: string;
  readonly completedTime: string; // HH:MM local
  readonly durationMinutes: number;
  readonly notes: string;
  readonly exercises: readonly ParsedExerciseBlock[];
  readonly isDuplicate: boolean;
  readonly duplicateReason: string | null;
  readonly skipDuplicate: boolean;
}

export interface ParseResult {
  readonly detectedFormat: 'freeform' | 'strong_csv' | 'hevy_csv' | 'fitnotes_csv';
  readonly sessions: readonly ParsedSession[];
  readonly warnings: readonly string[];
  readonly unparsedNotes: readonly string[];
}

export interface ExerciseBaseline {
  readonly exerciseId: string;
  readonly workingWeightKg: number | null;
  readonly workingReps: number;
  readonly workingSets: number;
  readonly loadMode: LoadMode | null;
  readonly estimated1RmKg: number | null;
  readonly updatedAt: string;
  readonly source: 'baseline_import' | 'history_import' | 'manual';
  readonly importBatchId: string | null;
  readonly seedPR?: boolean;
}

/**
 * Guardrail #1: Lossless Undo Import record.
 * Stores `previousBaselines` (exact prior baseline or null) for every touched exerciseId
 * so Undo Import restores overwritten baselines cleanly instead of deleting prior data.
 */
export interface ImportBatchRecord {
  readonly batchId: string;
  readonly mode: ImportMode;
  readonly createdAt: string;
  readonly workoutIds: readonly string[];
  readonly previousBaselines: Readonly<Record<string, ExerciseBaseline | null>>;
  readonly createdCustomExerciseIds?: readonly string[];
}
