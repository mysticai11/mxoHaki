/**
 * HAKIV2 Write-Through SQLite WAL Vault Repository (v3 Schema)
 *
 * Guarantees:
 * - Zero composite `__` ID delimiter corruption: stores exact `domain_id` in dedicated columns.
 * - Persists `superset_group_id`, `planned_weight_kg`, `planned_reps`, and full 13-column measurements.
 * - Atomic `finalizeWorkoutTransaction` saves workout + clears `active_session` + resets rest timer
 *   + updates derived PR flags inside ONE SQLite transaction.
 * - Explicit `EXPORTED_APP_SETTING_KEYS` allowlist in `exportVaultBundle()` & `commitRestore()`.
 * - Fast single-profile lookup in `ensureDefaultProfile()` instead of scanning the full vault.
 */

import {
  computeVaultPayloadChecksum,
  decryptHakiVault,
  encryptHakiVault,
  inspectBackupHeader,
  planVaultRestore,
} from '../domain';
import type { CryptoPort } from '../domain/backup/cryptoPort';
import type { HakiEncryptedContainer } from '../domain/backup/hakiCodec';
import type { RestorePlan } from '../domain/backup/importer';
import { LOAD_MODES, SET_CONTEXT_TAGS, type LoadMode, type SetContextTag } from '../domain/core/types';
import { createFullBody3DayProgram, programToSplitShape } from '../domain/program';
import { createIdleRestTimerState } from '../domain/timers';
import type {
  ActiveSession,
  BackupDryRunSummary,
  ExerciseDefinition,
  MeasurementEntry,
  RestTimerState,
  RestoreMode,
  ThemeMode,
  UserProfile,
  VaultBundle,
  WeightEntry,
  WorkoutExercise,
  WorkoutRecord,
  WorkoutSet,
} from '../domain/types';
import { recomputePRsForWorkouts } from '../domain/workout';
import type { DatabasePort } from './databasePort';

export const EXPORTED_APP_SETTING_KEYS = [
  'theme',
  'theme_preference',
  'activeProfileId',
  'bar_weight_kg',
  'available_plates_kg',
  'volume_landmark_preset',
  'exercise_sticky_notes',
  'auto_advance_exercise',
  'profile_display_name',
  'profile_goal',
  'gym_setup',
  'onboarding_completed',
  'strategy_assignments',
  'schedule_overrides',
  'resolved_misses',
  'rolling_cycle',
  'mesocycles',
  'chapters',
  'csv_saved_mappings',
  'athlete_sex',
  'notes_date_order',
  'training_insights_enabled',
  'sound_level',
  'excluded_muscles',
  'exercise_baselines',
  'exercise_setup_pins',
  'import_batches',
] as const;

function parseLoadMode(raw: string | null | undefined): LoadMode | null {
  return typeof raw === 'string' && (LOAD_MODES as readonly string[]).includes(raw)
    ? (raw as LoadMode)
    : null;
}

function parseContextTags(raw: string | null | undefined): readonly SetContextTag[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return undefined;
    const tags = Array.from(
      new Set(
        parsed.filter(
          (t): t is SetContextTag =>
            typeof t === 'string' && (SET_CONTEXT_TAGS as readonly string[]).includes(t)
        )
      )
    );
    return tags.length > 0 ? tags : undefined;
  } catch {
    return undefined;
  }
}

interface ProfileRow extends Record<string, unknown> {
  id: string;
  name: string;
  tagline: string | null;
  unit: string;
  default_rest_seconds: number;
  auto_start_rest: number;
  haptics_enabled: number;
  sound_enabled: number;
  weight_increment_kg: number;
  weight_increment_lb: number;
  has_completed_setup: number;
  has_dismissed_effort_tip: number;
  last_backup_at: string | null;
  created_at: string;
  schema_version: number;
  active_program_id: string | null;
  program_json: string | null;
  split_json: string | null;
  weight_goal_json: string | null;
  muscle_targets_json: string;
}

interface WorkoutRow extends Record<string, unknown> {
  id: string;
  profile_id: string;
  date_key: string;
  name: string;
  program_id: string | null;
  program_day_id: string | null;
  start_time: string | null;
  end_time: string | null;
  duration_minutes: number;
  notes: string | null;
}

interface WorkoutExerciseRow extends Record<string, unknown> {
  id: string;
  workout_id: string;
  domain_id?: string | null;
  superset_group_id?: string | null;
  position: number;
  exercise_id: string;
  name: string;
  primary_muscle: string | null;
  secondary_muscle: string | null;
  equipment: string | null;
  bodyweight: number;
  target_sets: number | null;
  target_reps: string | null;
  rest_seconds: number | null;
  increment_kg: number | null;
  cue: string | null;
  notes: string | null;
}

interface WorkoutSetRow extends Record<string, unknown> {
  id: string;
  workout_exercise_id: string;
  domain_id?: string | null;
  set_number: number;
  weight_kg: number | null;
  reps: number;
  planned_weight_kg?: number | null;
  planned_reps?: number | null;
  set_type: string;
  is_completed: number;
  rir: number | null;
  effort_selected: number;
  is_pr: number;
  completed_at_ms: number | null;
  load_mode?: string | null;
  bodyweight_kg_snapshot?: number | null;
  context_tags?: string | null;
}

interface ActiveSessionRow extends Record<string, unknown> {
  session_id: string;
  profile_id: string;
  name: string;
  date_key: string;
  program_id: string | null;
  program_day_id: string | null;
  is_extra: number;
  started_at_ms: number;
  is_paused: number;
  paused_at_ms: number | null;
  accumulated_paused_ms: number;
  notes: string | null;
  exercises_json: string;
}

interface RestTimerRow extends Record<string, unknown> {
  ends_at_ms: number | null;
  total_seconds: number;
  started_at_ms: number | null;
  exercise_name: string | null;
  acknowledged: number;
}

interface WeightRow extends Record<string, unknown> {
  id: string;
  profile_id: string;
  date_key: string;
  weight_kg: number;
  note: string | null;
  created_at: string | null;
}

interface MeasurementRow extends Record<string, unknown> {
  id: string;
  profile_id: string;
  date_key: string;
  waist_cm: number | null;
  chest_cm: number | null;
  arms_cm: number | null;
  thighs_cm: number | null;
  shoulders_cm: number | null;
  neck_cm: number | null;
  calves_cm: number | null;
  body_fat_pct?: number | null;
  note: string | null;
  created_at: string | null;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class VaultRepository {
  constructor(private readonly db: DatabasePort) {}

  async getSetting<T>(key: string, fallback: T, dbPort: DatabasePort = this.db): Promise<T> {
    const row = await dbPort.getFirst<{ value_json: string }>(
      'SELECT value_json FROM app_settings WHERE key = ?',
      [key]
    );
    if (!row) return fallback;
    return safeJsonParse<T>(row.value_json, fallback);
  }

  async setSetting<T>(key: string, value: T, dbPort: DatabasePort = this.db): Promise<void> {
    await dbPort.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), new Date().toISOString()]
    );
  }

  /**
   * Single-profile boot loader (never scans unrelated profiles via full exportVaultBundle).
   */
  async ensureDefaultProfile(nowIso = new Date().toISOString()): Promise<UserProfile> {
    const activeId = await this.getSetting<string | null>('activeProfileId', null);
    let existingRow: ProfileRow | null = null;
    if (activeId) {
      existingRow = await this.db.getFirst<ProfileRow>(
        'SELECT * FROM profiles WHERE id = ?',
        [activeId]
      );
    }
    if (!existingRow) {
      existingRow = await this.db.getFirst<ProfileRow>(
        'SELECT * FROM profiles ORDER BY created_at ASC LIMIT 1'
      );
    }
    if (existingRow) {
      return this.hydrateSingleProfile(existingRow);
    }

    const program = createFullBody3DayProgram(null);
    const defaultProfile: UserProfile = {
      id: 'default',
      name: 'Lifter',
      unit: 'kg',
      defaultRestSeconds: 90,
      autoStartRest: true,
      hapticsEnabled: true,
      soundEnabled: true,
      weightIncrementKg: 2.5,
      weightIncrementLb: 5,
      hasCompletedSetup: false,
      hasDismissedEffortTip: false,
      lastBackupAt: null,
      createdAt: nowIso,
      schemaVersion: 3,
      activeProgramId: program.id,
      program,
      split: programToSplitShape(program),
      weightGoal: null,
      muscleTargets: program.targets,
      customExercises: [],
      workouts: [],
      weights: [],
      measurements: [],
    };

    await this.db.withTransaction(async (tx) => {
      await this.upsertProfileRowWithDb(tx, defaultProfile);
      await this.setSetting('activeProfileId', defaultProfile.id, tx);
      await this.setSetting<ThemeMode>('theme', 'dark', tx);
      await this.setSetting('theme_preference', 'dark', tx);
    });

    return defaultProfile;
  }

  private async hydrateSingleProfile(
    row: ProfileRow,
    dbPort: DatabasePort = this.db
  ): Promise<UserProfile> {
    const [workouts, weightRows, measurementRows, customRows] = await Promise.all([
      this.getWorkoutsForProfileWithDb(dbPort, row.id),
      dbPort.getAll<WeightRow>(
        'SELECT * FROM weight_entries WHERE profile_id = ? ORDER BY date_key DESC, created_at DESC, id DESC',
        [row.id]
      ),
      dbPort.getAll<MeasurementRow>(
        'SELECT * FROM measurement_entries WHERE profile_id = ? ORDER BY date_key DESC, created_at DESC, id DESC',
        [row.id]
      ),
      dbPort.getAll<{ definition_json: string }>(
        'SELECT definition_json FROM custom_exercises WHERE profile_id = ?',
        [row.id]
      ),
    ]);

    const customExercises: ExerciseDefinition[] = [];
    for (const c of customRows) {
      const parsed = safeJsonParse<ExerciseDefinition | null>(c.definition_json, null);
      if (parsed) customExercises.push(parsed);
    }

    return {
      id: row.id,
      name: row.name,
      tagline: row.tagline ?? undefined,
      unit: row.unit === 'lb' ? 'lb' : 'kg',
      defaultRestSeconds: row.default_rest_seconds,
      autoStartRest: row.auto_start_rest === 1,
      hapticsEnabled: row.haptics_enabled === 1,
      soundEnabled: row.sound_enabled === 1,
      weightIncrementKg: row.weight_increment_kg,
      weightIncrementLb: row.weight_increment_lb,
      hasCompletedSetup: row.has_completed_setup === 1,
      hasDismissedEffortTip: row.has_dismissed_effort_tip === 1,
      lastBackupAt: row.last_backup_at,
      createdAt: row.created_at,
      schemaVersion: row.schema_version,
      activeProgramId: row.active_program_id,
      program: safeJsonParse<UserProfile['program']>(row.program_json, null),
      split: safeJsonParse<UserProfile['split']>(row.split_json, null),
      weightGoal: safeJsonParse<UserProfile['weightGoal']>(row.weight_goal_json, null),
      muscleTargets: safeJsonParse<UserProfile['muscleTargets']>(row.muscle_targets_json, {}),
      customExercises,
      workouts,
      weights: weightRows.map((w) => ({
        id: w.id,
        dateKey: w.date_key,
        weightKg: w.weight_kg,
        note: w.note ?? undefined,
        createdAt: w.created_at ?? undefined,
      })),
      measurements: measurementRows.map((m) => ({
        id: m.id,
        dateKey: m.date_key,
        waistCm: m.waist_cm,
        chestCm: m.chest_cm,
        armsCm: m.arms_cm,
        thighsCm: m.thighs_cm,
        shouldersCm: m.shoulders_cm,
        neckCm: m.neck_cm,
        calvesCm: m.calves_cm,
        bodyFatPct: m.body_fat_pct ?? null,
        note: m.note ?? undefined,
        createdAt: m.created_at ?? undefined,
      })),
    };
  }

  async saveProfile(profile: UserProfile): Promise<void> {
    await this.upsertProfileRowWithDb(this.db, profile);
  }

  async saveCustomExercise(profileId: string, exercise: ExerciseDefinition): Promise<void> {
    await this.db.run(
      `INSERT INTO custom_exercises (id, profile_id, definition_json)
       VALUES (?, ?, ?)
       ON CONFLICT(profile_id, id) DO UPDATE SET definition_json = excluded.definition_json`,
      [exercise.id, profileId, JSON.stringify(exercise)]
    );
  }

  private async upsertProfileRowWithDb(dbPort: DatabasePort, profile: UserProfile): Promise<void> {
    await dbPort.run(
      `INSERT INTO profiles (
        id, name, tagline, unit, default_rest_seconds, auto_start_rest, haptics_enabled,
        sound_enabled, weight_increment_kg, weight_increment_lb, has_completed_setup,
        has_dismissed_effort_tip, last_backup_at, created_at, schema_version,
        active_program_id, program_json, split_json, weight_goal_json, muscle_targets_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        tagline = excluded.tagline,
        unit = excluded.unit,
        default_rest_seconds = excluded.default_rest_seconds,
        auto_start_rest = excluded.auto_start_rest,
        haptics_enabled = excluded.haptics_enabled,
        sound_enabled = excluded.sound_enabled,
        weight_increment_kg = excluded.weight_increment_kg,
        weight_increment_lb = excluded.weight_increment_lb,
        has_completed_setup = excluded.has_completed_setup,
        has_dismissed_effort_tip = excluded.has_dismissed_effort_tip,
        last_backup_at = excluded.last_backup_at,
        schema_version = excluded.schema_version,
        active_program_id = excluded.active_program_id,
        program_json = excluded.program_json,
        split_json = excluded.split_json,
        weight_goal_json = excluded.weight_goal_json,
        muscle_targets_json = excluded.muscle_targets_json`,
      [
        profile.id,
        profile.name,
        profile.tagline ?? null,
        profile.unit,
        profile.defaultRestSeconds,
        profile.autoStartRest ? 1 : 0,
        profile.hapticsEnabled ? 1 : 0,
        profile.soundEnabled ? 1 : 0,
        profile.weightIncrementKg,
        profile.weightIncrementLb,
        profile.hasCompletedSetup ? 1 : 0,
        profile.hasDismissedEffortTip ? 1 : 0,
        profile.lastBackupAt ?? null,
        profile.createdAt,
        profile.schemaVersion,
        profile.activeProgramId ?? null,
        profile.program ? JSON.stringify(profile.program) : null,
        profile.split ? JSON.stringify(profile.split) : null,
        profile.weightGoal ? JSON.stringify(profile.weightGoal) : null,
        JSON.stringify(profile.muscleTargets ?? {}),
      ]
    );
  }

  private async deleteWorkoutCascadeWithDb(
    dbPort: DatabasePort,
    workoutId: string
  ): Promise<void> {
    await dbPort.run(
      'DELETE FROM workout_sets WHERE workout_exercise_id IN (SELECT id FROM workout_exercises WHERE workout_id = ?)',
      [workoutId]
    );
    await dbPort.run('DELETE FROM workout_exercises WHERE workout_id = ?', [workoutId]);
    await dbPort.run('DELETE FROM workouts WHERE id = ?', [workoutId]);
  }

  private async saveWorkoutWithDb(
    dbPort: DatabasePort,
    profileId: string,
    workout: WorkoutRecord
  ): Promise<void> {
    await this.deleteWorkoutCascadeWithDb(dbPort, workout.id);
    await dbPort.run(
      `INSERT INTO workouts (
        id, profile_id, date_key, name, program_id, program_day_id,
        start_time, end_time, duration_minutes, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        workout.id,
        profileId,
        workout.dateKey,
        workout.name,
        workout.programId ?? null,
        workout.programDayId ?? null,
        workout.startTime ?? null,
        workout.endTime ?? null,
        workout.durationMinutes,
        workout.notes ?? null,
      ]
    );

    for (let exIdx = 0; exIdx < workout.exercises.length; exIdx++) {
      const ex = workout.exercises[exIdx]!;
      const exRowId = `${workout.id}::ex::${exIdx}`;
      await dbPort.run(
        `INSERT INTO workout_exercises (
          id, workout_id, position, exercise_id, name, primary_muscle, secondary_muscle,
          equipment, bodyweight, target_sets, target_reps, rest_seconds, increment_kg,
          cue, notes, superset_group_id, domain_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          exRowId,
          workout.id,
          exIdx,
          ex.exerciseId,
          ex.name,
          ex.primaryMuscle ?? null,
          ex.secondaryMuscle ?? null,
          ex.equipment ?? null,
          ex.bodyweight ? 1 : 0,
          ex.targetSets ?? null,
          ex.targetReps ?? null,
          ex.restSeconds ?? null,
          ex.incrementKg ?? null,
          ex.cue ?? null,
          ex.notes ?? null,
          ex.supersetGroupId ?? null,
          ex.id,
        ]
      );

      for (let sIdx = 0; sIdx < ex.sets.length; sIdx++) {
        const s = ex.sets[sIdx]!;
        const setRowId = `${exRowId}::s::${sIdx}`;
        await dbPort.run(
          `INSERT INTO workout_sets (
            id, workout_exercise_id, set_number, weight_kg, reps, set_type,
            is_completed, rir, effort_selected, is_pr, completed_at_ms,
            planned_weight_kg, planned_reps, domain_id,
            load_mode, bodyweight_kg_snapshot, context_tags
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            setRowId,
            exRowId,
            s.setNumber,
            s.weightKg,
            s.reps,
            s.setType,
            s.isCompleted ? 1 : 0,
            s.rir ?? null,
            s.effortSelected ? 1 : 0,
            s.isPR ? 1 : 0,
            s.completedAtMs ?? null,
            s.plannedWeightKg ?? null,
            s.plannedReps ?? null,
            s.id,
            s.loadMode ?? null,
            s.bodyweightKgSnapshot ?? null,
            s.contextTags && s.contextTags.length > 0 ? JSON.stringify(s.contextTags) : null,
          ]
        );
      }
    }
  }

  async saveWorkout(profileId: string, workout: WorkoutRecord): Promise<void> {
    await this.db.withTransaction(async (tx) => {
      await this.saveWorkoutWithDb(tx, profileId, workout);
    });
  }

  private async recomputePRsInTx(
    tx: DatabasePort,
    profileId: string,
    customExercises: readonly ExerciseDefinition[] = [],
    affectedExerciseIds?: readonly string[]
  ): Promise<WorkoutRecord[]> {
    const existingWorkouts = await this.getWorkoutsForProfileWithDb(tx, profileId);
    if (existingWorkouts.length === 0) return [];

    // When affectedExerciseIds is explicitly provided, recompute strictly for those exercise IDs
    if (affectedExerciseIds !== undefined) {
      const uniqueIds = Array.from(
        new Set(affectedExerciseIds.map((id) => id.trim()).filter(Boolean))
      );
      if (uniqueIds.length === 0) {
        return existingWorkouts;
      }

      let working = existingWorkouts;
      const allChangedIds = new Set<string>();
      for (const exId of uniqueIds) {
        const { workouts: nextWorkouts, changedWorkoutIds } = recomputePRsForWorkouts({
          workouts: working,
          customExercises,
          exerciseIdOrName: exId,
        });
        working = nextWorkouts;
        for (const wid of changedWorkoutIds) {
          allChangedIds.add(wid);
        }
      }

      for (const wk of working) {
        if (allChangedIds.has(wk.id)) {
          await this.saveWorkoutWithDb(tx, profileId, wk);
        }
      }
      return working;
    }

    const { workouts: recomputed, changedWorkoutIds } = recomputePRsForWorkouts({
      workouts: existingWorkouts,
      customExercises,
    });
    const changedSet = new Set(changedWorkoutIds);
    for (const wk of recomputed) {
      if (changedSet.has(wk.id)) {
        await this.saveWorkoutWithDb(tx, profileId, wk);
      }
    }
    return recomputed;
  }

  private async getExerciseIdsForWorkoutIdsInTx(
    tx: DatabasePort,
    workoutIds: readonly string[]
  ): Promise<string[]> {
    if (workoutIds.length === 0) return [];
    const seen = new Set<string>();
    for (const wid of workoutIds) {
      const rows = await tx.getAll<{ exercise_id: string }>(
        'SELECT DISTINCT exercise_id FROM workout_exercises WHERE workout_id = ?',
        [wid]
      );
      for (const r of rows) {
        if (r.exercise_id) seen.add(r.exercise_id);
      }
    }
    return Array.from(seen);
  }

  private async pruneUnreferencedCustomExercisesInTx(
    tx: DatabasePort,
    profileId: string,
    candidateIds: readonly string[]
  ): Promise<string[]> {
    const uniqueCandidates = Array.from(
      new Set(candidateIds.map((id) => id.trim()).filter(Boolean))
    );
    if (uniqueCandidates.length === 0) return [];

    const referencedRows = await tx.getAll<{ exercise_id: string }>(
      `SELECT DISTINCT we.exercise_id
       FROM workout_exercises we
       INNER JOIN workouts w ON w.id = we.workout_id
       WHERE w.profile_id = ?`,
      [profileId]
    );
    const referencedSet = new Set(referencedRows.map((r) => r.exercise_id));

    const deleted: string[] = [];
    for (const customId of uniqueCandidates) {
      if (!referencedSet.has(customId)) {
        await tx.run(
          'DELETE FROM custom_exercises WHERE profile_id = ? AND id = ?',
          [profileId, customId]
        );
        deleted.push(customId);
      }
    }
    return deleted;
  }

  async pruneUnreferencedCustomExercises(
    profileId: string,
    candidateIds: readonly string[]
  ): Promise<string[]> {
    if (candidateIds.length === 0) return [];
    return this.db.withTransaction((tx) =>
      this.pruneUnreferencedCustomExercisesInTx(tx, profileId, candidateIds)
    );
  }

  /**
   * Atomic workout finish transaction (Sprint 1.2 + 1.5):
   * Saves the completed workout, clears `active_session`, resets `rest_timer_state`,
   * and recomputes profile PR flags strictly for exercises present in the finished workout.
   */
  async finalizeWorkoutTransaction(params: {
    readonly profileId: string;
    readonly workout: WorkoutRecord;
    readonly customExercises?: readonly ExerciseDefinition[];
    readonly nowMs?: number;
  }): Promise<WorkoutRecord[]> {
    const nowMs = params.nowMs ?? Date.now();
    const affectedExerciseIds = Array.from(
      new Set(params.workout.exercises.map((e) => e.exerciseId || e.name).filter(Boolean))
    );
    return this.db.withTransaction(async (tx) => {
      await this.saveWorkoutWithDb(tx, params.profileId, params.workout);
      await tx.run('DELETE FROM active_session WHERE singleton_id = 1');
      const idleRest = createIdleRestTimerState();
      await this.saveRestTimerStateWithDb(tx, idleRest, nowMs);
      return this.recomputePRsInTx(
        tx,
        params.profileId,
        params.customExercises ?? [],
        affectedExerciseIds
      );
    });
  }

  async saveWorkoutAndRecomputePRs(
    profileId: string,
    workout: WorkoutRecord,
    customExercises: readonly ExerciseDefinition[] = []
  ): Promise<WorkoutRecord[]> {
    return this.db.withTransaction(async (tx) => {
      const priorIds = await this.getExerciseIdsForWorkoutIdsInTx(tx, [workout.id]);
      const nextIds = workout.exercises.map((e) => e.exerciseId || e.name).filter(Boolean);
      const affectedExerciseIds = Array.from(new Set([...priorIds, ...nextIds]));
      await this.saveWorkoutWithDb(tx, profileId, workout);
      return this.recomputePRsInTx(tx, profileId, customExercises, affectedExerciseIds);
    });
  }

  async deleteWorkoutAndRecomputePRs(
    profileId: string,
    workoutId: string,
    customExercises: readonly ExerciseDefinition[] = []
  ): Promise<WorkoutRecord[]> {
    return this.db.withTransaction(async (tx) => {
      const affectedExerciseIds = await this.getExerciseIdsForWorkoutIdsInTx(tx, [workoutId]);
      await this.deleteWorkoutCascadeWithDb(tx, workoutId);
      return this.recomputePRsInTx(tx, profileId, customExercises, affectedExerciseIds);
    });
  }

  async deleteWorkoutsByIdsAndRecomputePRs(
    profileId: string,
    workoutIds: readonly string[],
    customExercises: readonly ExerciseDefinition[] = [],
    options?: { readonly pruneCustomExerciseIds?: readonly string[] }
  ): Promise<{
    readonly workouts: WorkoutRecord[];
    readonly prunedCustomExerciseIds: readonly string[];
  }> {
    return this.db.withTransaction(async (tx) => {
      const affectedExerciseIds = await this.getExerciseIdsForWorkoutIdsInTx(tx, workoutIds);
      for (const workoutId of workoutIds) {
        await this.deleteWorkoutCascadeWithDb(tx, workoutId);
      }
      const prunedCustomExerciseIds = options?.pruneCustomExerciseIds?.length
        ? await this.pruneUnreferencedCustomExercisesInTx(
            tx,
            profileId,
            options.pruneCustomExerciseIds
          )
        : [];
      const prunedSet = new Set(prunedCustomExerciseIds);
      const remainingCustoms =
        prunedSet.size > 0
          ? customExercises.filter((c) => !prunedSet.has(c.id))
          : customExercises;
      const workouts = await this.recomputePRsInTx(
        tx,
        profileId,
        remainingCustoms,
        affectedExerciseIds
      );
      return { workouts, prunedCustomExerciseIds };
    });
  }

  /**
   * Atomically persists any new custom exercises BEFORE inserting imported workouts
   * (API Contract §5.4), then deterministically recomputes PR badges inside the same transaction.
   */
  async commitImportedWorkoutsTransaction(params: {
    readonly profileId: string;
    readonly workouts: readonly WorkoutRecord[];
    readonly newCustomExercises?: readonly ExerciseDefinition[];
    readonly existingCustomExercises?: readonly ExerciseDefinition[];
  }): Promise<WorkoutRecord[]> {
    const newCustoms = params.newCustomExercises ?? [];
    const existingCustoms = params.existingCustomExercises ?? [];
    const allCustoms = [...existingCustoms, ...newCustoms];
    const seenBatchWorkoutIds = new Set<string>();
    const normalizedWorkouts = params.workouts.map((w, idx) => {
      let safeId = w.id;
      if (!safeId || seenBatchWorkoutIds.has(safeId)) {
        safeId = `${safeId || 'w_imp'}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      }
      seenBatchWorkoutIds.add(safeId);
      return safeId === w.id ? w : { ...w, id: safeId };
    });
    const affectedExerciseIds = Array.from(
      new Set(
        normalizedWorkouts.flatMap((w) =>
          w.exercises.map((e) => e.exerciseId || e.name).filter(Boolean)
        )
      )
    );
    return this.db.withTransaction(async (tx) => {
      for (const custom of newCustoms) {
        await tx.run(
          `INSERT INTO custom_exercises (id, profile_id, definition_json)
           VALUES (?, ?, ?)
           ON CONFLICT(profile_id, id) DO UPDATE SET definition_json = excluded.definition_json`,
          [custom.id, params.profileId, JSON.stringify(custom)]
        );
      }
      for (const workout of normalizedWorkouts) {
        await this.saveWorkoutWithDb(tx, params.profileId, workout);
      }
      return this.recomputePRsInTx(tx, params.profileId, allCustoms, affectedExerciseIds);
    });
  }

  async deleteWorkout(workoutId: string): Promise<void> {
    await this.db.withTransaction(async (tx) => {
      await this.deleteWorkoutCascadeWithDb(tx, workoutId);
    });
  }

  async getWorkoutsForProfile(profileId: string): Promise<WorkoutRecord[]> {
    return this.getWorkoutsForProfileWithDb(this.db, profileId);
  }

  private async getWorkoutsForProfileWithDb(
    dbPort: DatabasePort,
    profileId: string
  ): Promise<WorkoutRecord[]> {
    const workoutRows = await dbPort.getAll<WorkoutRow>(
      'SELECT * FROM workouts WHERE profile_id = ? ORDER BY date_key DESC, end_time DESC, id DESC',
      [profileId]
    );
    if (workoutRows.length === 0) return [];

    const exRows = await dbPort.getAll<WorkoutExerciseRow>(
      `SELECT we.* FROM workout_exercises we
       INNER JOIN workouts w ON w.id = we.workout_id
       WHERE w.profile_id = ?
       ORDER BY we.workout_id, we.position ASC`,
      [profileId]
    );

    const setRows = await dbPort.getAll<WorkoutSetRow>(
      `SELECT ws.* FROM workout_sets ws
       INNER JOIN workout_exercises we ON we.id = ws.workout_exercise_id
       INNER JOIN workouts w ON w.id = we.workout_id
       WHERE w.profile_id = ?
       ORDER BY ws.workout_exercise_id, ws.set_number ASC`,
      [profileId]
    );

    const setsByEx = new Map<string, WorkoutSet[]>();
    for (const s of setRows) {
      const list = setsByEx.get(s.workout_exercise_id) ?? [];
      const fallbackSetId = s.id.includes('__s_') ? s.id.split('__').slice(4).join('__') : s.id;
      list.push({
        id: s.domain_id ?? fallbackSetId,
        setNumber: s.set_number,
        weightKg: s.weight_kg,
        reps: s.reps,
        plannedWeightKg: s.planned_weight_kg ?? undefined,
        plannedReps: s.planned_reps ?? undefined,
        setType:
          s.set_type === 'warmup' || s.set_type === 'drop' || s.set_type === 'failure'
            ? s.set_type
            : 'working',
        isCompleted: s.is_completed === 1,
        rir: s.rir,
        effortSelected: s.effort_selected === 1,
        isPR: s.is_pr === 1,
        completedAtMs: s.completed_at_ms,
        loadMode: parseLoadMode(s.load_mode),
        bodyweightKgSnapshot:
          typeof s.bodyweight_kg_snapshot === 'number' &&
          Number.isFinite(s.bodyweight_kg_snapshot) &&
          s.bodyweight_kg_snapshot > 0
            ? s.bodyweight_kg_snapshot
            : null,
        contextTags: parseContextTags(s.context_tags),
      });
      setsByEx.set(s.workout_exercise_id, list);
    }

    const exByWorkout = new Map<string, WorkoutExercise[]>();
    for (const ex of exRows) {
      const list = exByWorkout.get(ex.workout_id) ?? [];
      const fallbackExId = ex.id.includes('__ex_') ? ex.id.split('__').slice(2).join('__') : ex.id;
      list.push({
        id: ex.domain_id ?? fallbackExId,
        exerciseId: ex.exercise_id,
        name: ex.name,
        primaryMuscle: (ex.primary_muscle ?? undefined) as WorkoutExercise['primaryMuscle'],
        secondaryMuscle: (ex.secondary_muscle ?? null) as WorkoutExercise['secondaryMuscle'],
        equipment: (ex.equipment ?? undefined) as WorkoutExercise['equipment'],
        bodyweight: ex.bodyweight === 1,
        targetSets: ex.target_sets ?? undefined,
        targetReps: ex.target_reps ?? undefined,
        restSeconds: ex.rest_seconds ?? undefined,
        incrementKg: ex.increment_kg ?? undefined,
        supersetGroupId: ex.superset_group_id ?? null,
        cue: ex.cue ?? undefined,
        notes: ex.notes ?? undefined,
        sets: setsByEx.get(ex.id) ?? [],
      });
      exByWorkout.set(ex.workout_id, list);
    }

    return workoutRows.map((w) => ({
      id: w.id,
      profileId: w.profile_id,
      dateKey: w.date_key,
      name: w.name,
      programId: w.program_id,
      programDayId: w.program_day_id,
      startTime: w.start_time,
      endTime: w.end_time,
      durationMinutes: w.duration_minutes,
      notes: w.notes ?? undefined,
      exercises: exByWorkout.get(w.id) ?? [],
    }));
  }

  async saveActiveSession(session: ActiveSession, nowMs = Date.now()): Promise<void> {
    await this.db.run(
      `INSERT INTO active_session (
        singleton_id, session_id, profile_id, name, date_key, program_id, program_day_id,
        is_extra, started_at_ms, is_paused, paused_at_ms, accumulated_paused_ms,
        notes, exercises_json, updated_at_ms
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(singleton_id) DO UPDATE SET
        session_id = excluded.session_id,
        profile_id = excluded.profile_id,
        name = excluded.name,
        date_key = excluded.date_key,
        program_id = excluded.program_id,
        program_day_id = excluded.program_day_id,
        is_extra = excluded.is_extra,
        started_at_ms = excluded.started_at_ms,
        is_paused = excluded.is_paused,
        paused_at_ms = excluded.paused_at_ms,
        accumulated_paused_ms = excluded.accumulated_paused_ms,
        notes = excluded.notes,
        exercises_json = excluded.exercises_json,
        updated_at_ms = excluded.updated_at_ms`,
      [
        session.id,
        session.profileId,
        session.name,
        session.dateKey,
        session.programId ?? null,
        session.programDayId ?? null,
        session.isExtra ? 1 : 0,
        session.startedAtMs,
        session.isPaused ? 1 : 0,
        session.pausedAtMs,
        session.accumulatedPausedMs,
        session.notes ?? null,
        JSON.stringify(session.exercises),
        nowMs,
      ]
    );
  }

  async loadActiveSession(): Promise<ActiveSession | null> {
    const row = await this.db.getFirst<ActiveSessionRow>(
      'SELECT * FROM active_session WHERE singleton_id = 1'
    );
    if (!row) return null;
    const exercises = safeJsonParse<WorkoutExercise[] | null>(row.exercises_json, null);
    if (!exercises) return null;
    return {
      id: row.session_id,
      profileId: row.profile_id,
      name: row.name,
      dateKey: row.date_key,
      programId: row.program_id,
      programDayId: row.program_day_id,
      isExtra: row.is_extra === 1,
      startedAtMs: row.started_at_ms,
      isPaused: row.is_paused === 1,
      pausedAtMs: row.paused_at_ms,
      accumulatedPausedMs: row.accumulated_paused_ms,
      notes: row.notes ?? undefined,
      exercises,
    };
  }

  async clearActiveSession(): Promise<void> {
    await this.db.run('DELETE FROM active_session WHERE singleton_id = 1');
  }

  private async saveRestTimerStateWithDb(
    dbPort: DatabasePort,
    state: RestTimerState,
    nowMs = Date.now()
  ): Promise<void> {
    await dbPort.run(
      `INSERT INTO rest_timer_state (
        singleton_id, ends_at_ms, total_seconds, started_at_ms, exercise_name, acknowledged, updated_at_ms
      ) VALUES (1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(singleton_id) DO UPDATE SET
        ends_at_ms = excluded.ends_at_ms,
        total_seconds = excluded.total_seconds,
        started_at_ms = excluded.started_at_ms,
        exercise_name = excluded.exercise_name,
        acknowledged = excluded.acknowledged,
        updated_at_ms = excluded.updated_at_ms`,
      [
        state.endsAtMs,
        state.totalSeconds,
        state.startedAtMs,
        state.exerciseName,
        state.acknowledged ? 1 : 0,
        nowMs,
      ]
    );
  }

  async saveRestTimerState(state: RestTimerState, nowMs = Date.now()): Promise<void> {
    await this.saveRestTimerStateWithDb(this.db, state, nowMs);
  }

  async loadRestTimerState(): Promise<RestTimerState> {
    const row = await this.db.getFirst<RestTimerRow>(
      'SELECT * FROM rest_timer_state WHERE singleton_id = 1'
    );
    if (!row) return createIdleRestTimerState();
    return {
      endsAtMs: row.ends_at_ms,
      totalSeconds: row.total_seconds,
      startedAtMs: row.started_at_ms,
      exerciseName: row.exercise_name,
      acknowledged: row.acknowledged === 1,
    };
  }

  async saveWeightEntry(profileId: string, entry: WeightEntry): Promise<void> {
    await this.saveWeightEntryWithDb(this.db, profileId, entry);
  }

  private async saveWeightEntryWithDb(
    dbPort: DatabasePort,
    profileId: string,
    entry: WeightEntry
  ): Promise<void> {
    await dbPort.run(
      `INSERT INTO weight_entries (id, profile_id, date_key, weight_kg, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         date_key = excluded.date_key,
         weight_kg = excluded.weight_kg,
         note = excluded.note`,
      [entry.id, profileId, entry.dateKey, entry.weightKg, entry.note ?? null, entry.createdAt ?? null]
    );
  }

  async saveMeasurementEntry(profileId: string, entry: MeasurementEntry): Promise<void> {
    await this.saveMeasurementEntryWithDb(this.db, profileId, entry);
  }

  private async saveMeasurementEntryWithDb(
    dbPort: DatabasePort,
    profileId: string,
    entry: MeasurementEntry
  ): Promise<void> {
    await dbPort.run(
      `INSERT INTO measurement_entries (
        id, profile_id, date_key, waist_cm, chest_cm, arms_cm, thighs_cm,
        shoulders_cm, neck_cm, calves_cm, body_fat_pct, note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        date_key = excluded.date_key,
        waist_cm = excluded.waist_cm,
        chest_cm = excluded.chest_cm,
        arms_cm = excluded.arms_cm,
        thighs_cm = excluded.thighs_cm,
        shoulders_cm = excluded.shoulders_cm,
        neck_cm = excluded.neck_cm,
        calves_cm = excluded.calves_cm,
        body_fat_pct = excluded.body_fat_pct,
        note = excluded.note`,
      [
        entry.id,
        profileId,
        entry.dateKey,
        entry.waistCm ?? null,
        entry.chestCm ?? null,
        entry.armsCm ?? null,
        entry.thighsCm ?? null,
        entry.shouldersCm ?? null,
        entry.neckCm ?? null,
        entry.calvesCm ?? null,
        entry.bodyFatPct ?? null,
        entry.note ?? null,
        entry.createdAt ?? null,
      ]
    );
  }

  async deleteWeightEntry(entryId: string): Promise<void> {
    await this.db.run('DELETE FROM weight_entries WHERE id = ?', [entryId]);
  }

  async deleteMeasurementEntry(entryId: string): Promise<void> {
    await this.db.run('DELETE FROM measurement_entries WHERE id = ?', [entryId]);
  }

  async exportVaultBundle(exportedAt = new Date().toISOString()): Promise<VaultBundle> {
    const profileRows = await this.db.getAll<ProfileRow>('SELECT * FROM profiles ORDER BY created_at ASC');
    const theme = await this.getSetting<ThemeMode>('theme', 'dark');
    const activeProfileIdSetting = await this.getSetting<string>('activeProfileId', 'default');

    const exportedSettings: Record<string, unknown> = {};
    for (const key of EXPORTED_APP_SETTING_KEYS) {
      const row = await this.db.getFirst<{ value_json: string }>(
        'SELECT value_json FROM app_settings WHERE key = ?',
        [key]
      );
      if (row) {
        const parsed = safeJsonParse<unknown>(row.value_json, undefined);
        if (parsed !== undefined) {
          exportedSettings[key] = parsed;
        }
      }
    }

    const profiles: UserProfile[] = [];
    for (const row of profileRows) {
      profiles.push(await this.hydrateSingleProfile(row));
    }

    const activeProfileId = profiles.some((p) => p.id === activeProfileIdSetting)
      ? activeProfileIdSetting
      : (profiles[0]?.id ?? 'default');

    const parsedMs = Date.parse(exportedAt);
    const exportedAtMs = Number.isFinite(parsedMs) ? parsedMs : Date.now();

    const baseBundle: Omit<VaultBundle, 'checksum'> = {
      app: 'haki',
      version: '4.0.0',
      schemaVersion: 4,
      exportedAt,
      exportedAtMs,
      theme,
      activeProfileId,
      profiles,
      ...(Object.keys(exportedSettings).length > 0 ? { settings: exportedSettings } : {}),
    };
    const checksum = computeVaultPayloadChecksum(baseBundle as unknown as Record<string, unknown>);

    return {
      ...baseBundle,
      checksum,
    };
  }

  async exportEncryptedHaki(
    passphrase: string,
    cryptoPort: CryptoPort,
    exportedAt = new Date().toISOString()
  ): Promise<HakiEncryptedContainer> {
    const bundle = await this.exportVaultBundle(exportedAt);
    return encryptHakiVault(bundle as unknown as Record<string, unknown>, passphrase, cryptoPort, {
      createdAt: exportedAt,
    });
  }

  async previewRestore(params: {
    readonly rawInput: string | Record<string, unknown>;
    readonly passphrase?: string;
    readonly cryptoPort?: CryptoPort;
    readonly mode?: RestoreMode;
  }): Promise<{ readonly plan: RestorePlan; readonly summary: BackupDryRunSummary }> {
    const mode = params.mode ?? 'merge';
    const inspection = inspectBackupHeader(params.rawInput);
    if (!inspection.valid) {
      throw new Error(inspection.error ?? 'Invalid backup file.');
    }

    let payload: Record<string, unknown>;
    if (inspection.isEncrypted) {
      if (!params.cryptoPort) {
        throw new Error('Crypto adapter is required to decrypt an encrypted .haki backup.');
      }
      payload = await decryptHakiVault(
        params.rawInput as string | HakiEncryptedContainer,
        params.passphrase ?? '',
        params.cryptoPort
      );
    } else {
      payload =
        typeof params.rawInput === 'string'
          ? (JSON.parse(params.rawInput) as Record<string, unknown>)
          : params.rawInput;
    }

    const currentBundle = await this.exportVaultBundle();
    const plan = planVaultRestore(currentBundle, payload, mode);
    return { plan, summary: plan.summary };
  }

  async commitRestore(
    plan: RestorePlan,
    options: { readonly beforeCommitHook?: () => Promise<void> } = {}
  ): Promise<BackupDryRunSummary> {
    const bundle = plan.resultingBundle;

    await this.db.withTransaction(async (tx) => {
      if (plan.mode === 'replace') {
        await tx.run('DELETE FROM profiles');
        await tx.run('DELETE FROM active_session');
        await tx.run('DELETE FROM rest_timer_state');
        await tx.run('DELETE FROM app_settings');
      }

      for (const profile of bundle.profiles) {
        await this.upsertProfileRowWithDb(tx, profile);

        await tx.run('DELETE FROM custom_exercises WHERE profile_id = ?', [profile.id]);
        for (const custom of profile.customExercises) {
          await tx.run(
            `INSERT INTO custom_exercises (id, profile_id, definition_json)
             VALUES (?, ?, ?)
             ON CONFLICT(profile_id, id) DO UPDATE SET definition_json = excluded.definition_json`,
            [custom.id, profile.id, JSON.stringify(custom)]
          );
        }

        const { workouts: healedWorkouts } = recomputePRsForWorkouts({
          workouts: profile.workouts,
          customExercises: profile.customExercises,
        });

        for (const workout of healedWorkouts) {
          await this.saveWorkoutWithDb(tx, profile.id, workout);
        }

        for (const weight of profile.weights) {
          await this.saveWeightEntryWithDb(tx, profile.id, weight);
        }

        for (const meas of profile.measurements) {
          await this.saveMeasurementEntryWithDb(tx, profile.id, meas);
        }
      }

      if (bundle.settings) {
        const allowed = new Set<string>(EXPORTED_APP_SETTING_KEYS);
        for (const [key, value] of Object.entries(bundle.settings)) {
          if (allowed.has(key) && value !== undefined) {
            await this.setSetting(key, value, tx);
          }
        }
      }

      await this.setSetting('activeProfileId', bundle.activeProfileId, tx);
      await this.setSetting<ThemeMode>('theme', bundle.theme, tx);

      if (options.beforeCommitHook) {
        await options.beforeCommitHook();
      }
    });

    return plan.summary;
  }

  /**
   * Atomically wipes all 10 user vault tables inside a single SQLite transaction
   * in explicit child-to-parent order so no orphaned rows can ever survive a reset.
   */
  async wipeAllData(): Promise<void> {
    await this.db.withTransaction(async (tx) => {
      await tx.run('DELETE FROM workout_sets');
      await tx.run('DELETE FROM workout_exercises');
      await tx.run('DELETE FROM workouts');
      await tx.run('DELETE FROM weight_entries');
      await tx.run('DELETE FROM measurement_entries');
      await tx.run('DELETE FROM custom_exercises');
      await tx.run('DELETE FROM active_session');
      await tx.run('DELETE FROM rest_timer_state');
      await tx.run('DELETE FROM app_settings');
      await tx.run('DELETE FROM profiles');
    });
  }
}
