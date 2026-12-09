/**
 * HAKIV2 Canonical Domain Types — 100% Pure TypeScript
 */

import type { LoadMode, SetContextTag } from './core/types';

export type WeightUnit = 'kg' | 'lb';
export type ThemeMode = 'dark' | 'light';
export type ThemePreference = 'system' | 'light' | 'dark';
export type SetType = 'working' | 'warmup' | 'drop' | 'failure';
export type ProfileGoal = 'Strength' | 'Hypertrophy' | 'Recomp' | 'General';
export type GymSetup = 'full_gym' | 'barbell_db' | 'home_db';

export type CanonicalMuscleId =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'biceps'
  | 'triceps'
  | 'calves'
  | 'core';

export type MuscleId = CanonicalMuscleId | 'other';

export type EquipmentType = 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'bodyweight';

export interface ExerciseDefinition {
  readonly id: string;
  readonly legacyIds?: readonly string[];
  readonly legacyNames?: readonly string[];
  readonly name: string;
  readonly primaryMuscle: MuscleId;
  readonly secondaryMuscle?: MuscleId | null;
  readonly movementPattern: string;
  readonly equipment: EquipmentType;
  readonly swapGroup: string;
  readonly sets: number;
  readonly reps: string;
  readonly rest: number;
  readonly cue: string;
  readonly bodyweight?: boolean;
  readonly bilateralDumbbell?: boolean;
  readonly isCustom?: boolean;
  /** v3 (optional): extra search/import aliases, e.g. "bb bench", "rdl". */
  readonly aliases?: readonly string[];
  /** v3 (optional): single-limb exercise (load is entered per side). */
  readonly unilateral?: boolean;
  /** v3 (optional): fraction of bodyweight moved when the lift is bodyweight-based (default 1). */
  readonly bodyweightFactor?: number;
  /** v3 (optional): explicit load mode override. Derived from flags when omitted. */
  readonly loadMode?: LoadMode;
}

export interface WorkoutSet {
  readonly id: string;
  readonly setNumber: number;
  readonly weightKg: number | null;
  readonly reps: number;
  readonly plannedWeightKg?: number | null;
  readonly plannedReps?: number | null;
  readonly setType: SetType;
  readonly isCompleted: boolean;
  readonly rir?: number | null;
  readonly effortSelected?: boolean;
  readonly isPR?: boolean;
  readonly completedAtMs?: number | null;
  /** v3 (optional): how `weightKg` maps to real load. Falls back to the exercise's derived mode. */
  readonly loadMode?: LoadMode | null;
  /** v3 (optional): bodyweight (kg) at the time the set was logged, for BW / BW+ / assisted math. */
  readonly bodyweightKgSnapshot?: number | null;
  /** v3 (optional): Tape Review context tags (Belt, Straps, Paused, Grinder). */
  readonly contextTags?: readonly SetContextTag[];
}

export interface WorkoutExercise {
  readonly id: string;
  readonly exerciseId: string;
  readonly name: string;
  readonly primaryMuscle?: MuscleId;
  readonly secondaryMuscle?: MuscleId | null;
  readonly equipment?: EquipmentType;
  readonly bodyweight?: boolean;
  readonly targetSets?: number;
  readonly targetReps?: string;
  readonly restSeconds?: number;
  readonly incrementKg?: number;
  readonly supersetGroupId?: string | null;
  readonly cue?: string;
  readonly notes?: string;
  readonly sets: readonly WorkoutSet[];
}

export interface WorkoutRecord {
  readonly id: string;
  readonly profileId?: string;
  readonly dateKey: string; // YYYY-MM-DD local date
  readonly name: string;
  readonly programId?: string | null;
  readonly programDayId?: string | null;
  readonly startTime?: string | null;
  readonly endTime?: string | null;
  readonly durationMinutes: number;
  readonly notes?: string;
  readonly exercises: readonly WorkoutExercise[];
}

export interface ActiveSession {
  readonly id: string;
  readonly profileId: string;
  readonly name: string;
  readonly dateKey: string;
  readonly programId?: string | null;
  readonly programDayId?: string | null;
  readonly isExtra?: boolean;
  readonly startedAtMs: number;
  readonly isPaused: boolean;
  readonly pausedAtMs: number | null;
  readonly accumulatedPausedMs: number;
  readonly notes?: string;
  readonly exercises: readonly WorkoutExercise[];
}

export interface RestTimerState {
  readonly endsAtMs: number | null;
  readonly totalSeconds: number;
  readonly startedAtMs: number | null;
  readonly exerciseName: string | null;
  readonly acknowledged: boolean;
}

export type RestTimerStatus = 'idle' | 'running' | 'expired';

export interface RestTimerSnapshot {
  readonly status: RestTimerStatus;
  readonly isActive: boolean;
  readonly isExpired: boolean;
  readonly remainingSeconds: number;
  readonly elapsedSinceExpirySeconds: number;
  readonly totalSeconds: number;
  readonly progressPct: number;
  readonly endsAtMs: number | null;
  readonly exerciseName: string | null;
}

export interface ProgramLift {
  readonly exerciseId: string;
  readonly sets: number;
  readonly repMin: number;
  readonly repMax: number;
  readonly restSec: number;
  readonly targetRir?: number | null;
  readonly alternates?: readonly string[];
  readonly cue?: string;
  readonly increment?: number;
}

export interface ProgramDay {
  readonly id: string;
  readonly title: string;
  readonly lifts: readonly ProgramLift[];
}

export interface ProgramScheduleSlot {
  readonly rest?: boolean;
  readonly dayId?: string;
}

export interface ProgramBlock {
  readonly startDate: string | null;
  readonly lengthWeeks: number;
  readonly deload?: boolean;
}

export type MuscleTargetMap = Readonly<Partial<Record<CanonicalMuscleId, number>>>;

export interface TrainingProgram {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly weekSchedule: Readonly<Record<string, ProgramScheduleSlot>>;
  readonly days: readonly ProgramDay[];
  readonly block: ProgramBlock;
  readonly targets: MuscleTargetMap;
}

export interface SplitExerciseItem {
  readonly exerciseId: string;
  readonly name: string;
  readonly primaryMuscle: MuscleId;
  readonly sets: number;
  readonly reps: string;
  readonly rest: number;
  readonly increment?: number;
  readonly cue?: string;
}

export interface SplitDay {
  readonly name: string;
  readonly isRest: boolean;
  readonly exercises: readonly SplitExerciseItem[];
}

export interface SplitSchedule {
  readonly id: string;
  readonly name: string;
  readonly days: Readonly<Record<string, SplitDay>>;
}

export interface WeightEntry {
  readonly id: string;
  readonly dateKey: string;
  readonly weightKg: number;
  readonly note?: string;
  readonly createdAt?: string;
}

export interface MeasurementEntry {
  readonly id: string;
  readonly dateKey: string;
  readonly waistCm?: number | null;
  readonly chestCm?: number | null;
  readonly armsCm?: number | null;
  readonly thighsCm?: number | null;
  readonly shouldersCm?: number | null;
  readonly neckCm?: number | null;
  readonly calvesCm?: number | null;
  readonly bodyFatPct?: number | null;
  readonly note?: string;
  readonly createdAt?: string;
}

export interface WeightGoal {
  readonly targetWeightKg: number;
  readonly direction: 'gain' | 'lose' | 'maintain';
  readonly weeklyRateKg?: number;
}

export interface UserProfile {
  readonly id: string;
  readonly name: string;
  readonly tagline?: string;
  readonly unit: WeightUnit;
  readonly defaultRestSeconds: number;
  readonly autoStartRest: boolean;
  readonly hapticsEnabled: boolean;
  readonly soundEnabled: boolean;
  readonly weightIncrementKg: number;
  readonly weightIncrementLb: number;
  readonly hasCompletedSetup: boolean;
  readonly hasDismissedEffortTip: boolean;
  readonly lastBackupAt: string | null;
  readonly createdAt: string;
  readonly schemaVersion: number;
  readonly activeProgramId: string | null;
  readonly program: TrainingProgram | null;
  readonly split: SplitSchedule | null;
  readonly weightGoal: WeightGoal | null;
  readonly muscleTargets: MuscleTargetMap;
  readonly customExercises: readonly ExerciseDefinition[];
  readonly workouts: readonly WorkoutRecord[];
  readonly weights: readonly WeightEntry[];
  readonly measurements: readonly MeasurementEntry[];
}

export interface VaultBundle {
  readonly app: 'haki';
  readonly version: string;
  readonly schemaVersion: number;
  readonly exportedAt: string;
  readonly exportedAtMs?: number;
  readonly checksum?: string;
  readonly theme: ThemeMode;
  readonly activeProfileId: string;
  readonly profiles: readonly UserProfile[];
  readonly settings?: Readonly<Record<string, unknown>>;
}

export type RestoreMode = 'merge' | 'replace';

export interface BackupDryRunSummary {
  readonly mode: RestoreMode;
  readonly schemaVersion: number;
  readonly sourceApp: string;
  readonly exportedAt: string | null;
  readonly checksumStatus?: 'verified' | 'legacy_unverified';
  readonly profilesCount: number;
  readonly workoutsAdded: number;
  readonly workoutsUpdated: number;
  readonly workoutsSkipped: number;
  readonly setsAdded: number;
  readonly weighInsAdded: number;
  readonly measurementsAdded: number;
  readonly customExercisesAdded: number;
  readonly existingWorkoutsCount: number;
  readonly willOverwriteExisting: boolean;
}

export interface BackupHeaderInspection {
  readonly valid: boolean;
  readonly isEncrypted: boolean;
  readonly format?: string;
  readonly version?: number;
  readonly schemaVersion?: number;
  readonly createdAt?: string;
  readonly compressed?: boolean;
  readonly error?: string;
}
