/**
 * HAKIV2 SQLite WAL Normalized Schema & Versioned Migrations (v1 → v2 → v3)
 *
 * Guarantees (Sprint 1.1 & 1.5):
 * - Proper SQL statement splitting (`splitSqlStatements`) & column checks via `PRAGMA table_info`
 *   instead of swallowing `'duplicate column'`.
 * - Each migration executes atomically inside `db.withTransaction(...)`.
 * - Schema v3 adds `superset_group_id`, `planned_weight_kg`, `planned_reps`, and explicit `domain_id`
 *   columns (eliminating `__` composite-ID parsing corruption), keys `custom_exercises` by
 *   `(profile_id, id)`, and recomputes `is_pr` badges across historical workouts.
 */

import type { ExerciseDefinition, WorkoutExercise, WorkoutRecord, WorkoutSet } from '../domain/types';
import { recomputePRsForWorkouts } from '../domain/workout';
import type { DatabasePort } from './databasePort';

export interface SchemaMigration {
  readonly version: number;
  readonly name: string;
  readonly run: (tx: DatabasePort) => Promise<void>;
}

export const SQLITE_WAL_PRAGMAS = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
`;

/**
 * Splits a multi-statement SQL script on semicolons while ignoring `--` line
 * comments and preserving semicolons inside single-quoted string literals.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]!;
    const next = sql[i + 1];

    if (!inSingleQuote && ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }

    if (ch === "'") {
      if (inSingleQuote && next === "'") {
        current += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }

    if (!inSingleQuote && ch === ';') {
      const trimmed = current.trim();
      if (trimmed.length > 0) statements.push(trimmed);
      current = '';
      continue;
    }

    current += ch;
  }

  const trailing = current.trim();
  if (trailing.length > 0) statements.push(trailing);
  return statements;
}

async function execStatements(tx: DatabasePort, sqlScript: string): Promise<void> {
  for (const stmt of splitSqlStatements(sqlScript)) {
    await tx.exec(`${stmt};`);
  }
}

async function getTableColumns(
  tx: DatabasePort,
  tableName: string
): Promise<Array<{ name: string; pk: number }>> {
  return tx.getAll<{ name: string; pk: number }>(`PRAGMA table_info(${tableName})`);
}

async function ensureColumnExists(
  tx: DatabasePort,
  tableName: string,
  columnName: string,
  columnDefSql: string
): Promise<void> {
  const cols = await getTableColumns(tx, tableName);
  if (cols.some((c) => c.name === columnName)) return;
  await tx.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefSql};`);
}

function extractLegacyExerciseDomainId(rowId: string, position: number): string {
  const marker = `__ex_${position}__`;
  const idx = rowId.indexOf(marker);
  if (idx !== -1) {
    return rowId.slice(idx + marker.length);
  }
  if (rowId.includes('__ex_')) {
    return rowId.split('__').slice(2).join('__');
  }
  return rowId;
}

function extractLegacySetDomainId(rowId: string, setNumber: number): string {
  const exactMarker = `__s_${setNumber - 1}__`;
  const exactIdx = rowId.indexOf(exactMarker);
  if (exactIdx !== -1) {
    return rowId.slice(exactIdx + exactMarker.length);
  }
  const sIdx = rowId.indexOf('__s_');
  if (sIdx !== -1) {
    const afterS = rowId.slice(sIdx + 4);
    const nextSep = afterS.indexOf('__');
    if (nextSep !== -1) {
      return afterS.slice(nextSep + 2);
    }
  }
  return rowId;
}

export const LATEST_SCHEMA_VERSION = 5;

export const MIGRATIONS: readonly SchemaMigration[] = [
  {
    version: 1,
    name: 'initial_normalized_vault_schema',
    run: async (tx) => {
      await execStatements(
        tx,
        `
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          applied_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY NOT NULL,
          value_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS profiles (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          tagline TEXT,
          unit TEXT NOT NULL DEFAULT 'kg',
          default_rest_seconds INTEGER NOT NULL DEFAULT 90,
          auto_start_rest INTEGER NOT NULL DEFAULT 1,
          haptics_enabled INTEGER NOT NULL DEFAULT 1,
          sound_enabled INTEGER NOT NULL DEFAULT 0,
          weight_increment_kg REAL NOT NULL DEFAULT 2.5,
          weight_increment_lb REAL NOT NULL DEFAULT 5,
          has_completed_setup INTEGER NOT NULL DEFAULT 1,
          has_dismissed_effort_tip INTEGER NOT NULL DEFAULT 0,
          last_backup_at TEXT,
          created_at TEXT NOT NULL,
          schema_version INTEGER NOT NULL DEFAULT 3,
          active_program_id TEXT,
          program_json TEXT,
          split_json TEXT,
          weight_goal_json TEXT,
          muscle_targets_json TEXT NOT NULL DEFAULT '{}'
        );

        CREATE TABLE IF NOT EXISTS custom_exercises (
          id TEXT PRIMARY KEY NOT NULL,
          profile_id TEXT NOT NULL,
          definition_json TEXT NOT NULL,
          FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS workouts (
          id TEXT PRIMARY KEY NOT NULL,
          profile_id TEXT NOT NULL,
          date_key TEXT NOT NULL,
          name TEXT NOT NULL,
          program_id TEXT,
          program_day_id TEXT,
          start_time TEXT,
          end_time TEXT,
          duration_minutes INTEGER NOT NULL DEFAULT 0,
          notes TEXT,
          FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_workouts_profile_date
          ON workouts(profile_id, date_key DESC);

        CREATE TABLE IF NOT EXISTS workout_exercises (
          id TEXT PRIMARY KEY NOT NULL,
          workout_id TEXT NOT NULL,
          position INTEGER NOT NULL,
          exercise_id TEXT NOT NULL,
          name TEXT NOT NULL,
          primary_muscle TEXT,
          secondary_muscle TEXT,
          equipment TEXT,
          bodyweight INTEGER NOT NULL DEFAULT 0,
          target_sets INTEGER,
          target_reps TEXT,
          rest_seconds INTEGER,
          increment_kg REAL,
          cue TEXT,
          notes TEXT,
          FOREIGN KEY (workout_id) REFERENCES workouts(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_workout_exercises_workout
          ON workout_exercises(workout_id, position ASC);

        CREATE TABLE IF NOT EXISTS workout_sets (
          id TEXT PRIMARY KEY NOT NULL,
          workout_exercise_id TEXT NOT NULL,
          set_number INTEGER NOT NULL,
          weight_kg REAL,
          reps INTEGER NOT NULL DEFAULT 0,
          set_type TEXT NOT NULL DEFAULT 'working',
          is_completed INTEGER NOT NULL DEFAULT 1,
          rir REAL,
          effort_selected INTEGER NOT NULL DEFAULT 0,
          is_pr INTEGER NOT NULL DEFAULT 0,
          completed_at_ms INTEGER,
          FOREIGN KEY (workout_exercise_id) REFERENCES workout_exercises(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_workout_sets_exercise
          ON workout_sets(workout_exercise_id, set_number ASC);

        CREATE TABLE IF NOT EXISTS active_session (
          singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
          session_id TEXT NOT NULL,
          profile_id TEXT NOT NULL,
          name TEXT NOT NULL,
          date_key TEXT NOT NULL,
          program_id TEXT,
          program_day_id TEXT,
          is_extra INTEGER NOT NULL DEFAULT 0,
          started_at_ms INTEGER NOT NULL,
          is_paused INTEGER NOT NULL DEFAULT 0,
          paused_at_ms INTEGER,
          accumulated_paused_ms INTEGER NOT NULL DEFAULT 0,
          notes TEXT,
          exercises_json TEXT NOT NULL,
          updated_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS rest_timer_state (
          singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
          ends_at_ms INTEGER,
          total_seconds INTEGER NOT NULL DEFAULT 0,
          started_at_ms INTEGER,
          exercise_name TEXT,
          acknowledged INTEGER NOT NULL DEFAULT 1,
          updated_at_ms INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS weight_entries (
          id TEXT PRIMARY KEY NOT NULL,
          profile_id TEXT NOT NULL,
          date_key TEXT NOT NULL,
          weight_kg REAL NOT NULL,
          note TEXT,
          created_at TEXT,
          FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_weight_entries_profile_date
          ON weight_entries(profile_id, date_key DESC);

        CREATE TABLE IF NOT EXISTS measurement_entries (
          id TEXT PRIMARY KEY NOT NULL,
          profile_id TEXT NOT NULL,
          date_key TEXT NOT NULL,
          waist_cm REAL,
          chest_cm REAL,
          arms_cm REAL,
          thighs_cm REAL,
          shoulders_cm REAL,
          neck_cm REAL,
          calves_cm REAL,
          note TEXT,
          created_at TEXT,
          FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_measurement_entries_profile_date
          ON measurement_entries(profile_id, date_key DESC);
        `
      );
    },
  },
  {
    version: 2,
    name: 'add_body_fat_pct_to_measurements',
    run: async (tx) => {
      await ensureColumnExists(tx, 'measurement_entries', 'body_fat_pct', 'REAL');
    },
  },
  {
    version: 3,
    name: 'harden_v3_normalized_schema_and_prs',
    run: async (tx) => {
      await ensureColumnExists(tx, 'workout_exercises', 'domain_id', 'TEXT');
      await ensureColumnExists(tx, 'workout_exercises', 'superset_group_id', 'TEXT');
      await ensureColumnExists(tx, 'workout_sets', 'domain_id', 'TEXT');
      await ensureColumnExists(tx, 'workout_sets', 'planned_weight_kg', 'REAL');
      await ensureColumnExists(tx, 'workout_sets', 'planned_reps', 'INTEGER');

      // Key custom_exercises by composite (profile_id, id) so multi-profile restores never collide
      const customCols = await getTableColumns(tx, 'custom_exercises');
      const pkCount = customCols.filter((c) => Number(c.pk) > 0).length;
      if (pkCount < 2) {
        await execStatements(
          tx,
          `
          CREATE TABLE custom_exercises_v3 (
            id TEXT NOT NULL,
            profile_id TEXT NOT NULL,
            definition_json TEXT NOT NULL,
            PRIMARY KEY (profile_id, id),
            FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
          );
          INSERT OR IGNORE INTO custom_exercises_v3 (id, profile_id, definition_json)
            SELECT id, profile_id, definition_json FROM custom_exercises;
          DROP TABLE custom_exercises;
          ALTER TABLE custom_exercises_v3 RENAME TO custom_exercises;
          `
        );
      }

      // Backfill explicit domain_id on legacy composite row IDs cleanly
      const legacyExRows = await tx.getAll<{ id: string; position: number; domain_id: string | null }>(
        'SELECT id, position, domain_id FROM workout_exercises WHERE domain_id IS NULL'
      );
      for (const row of legacyExRows) {
        const domainId = extractLegacyExerciseDomainId(row.id, Number(row.position));
        await tx.run('UPDATE workout_exercises SET domain_id = ? WHERE id = ?', [domainId, row.id]);
      }

      const legacySetRows = await tx.getAll<{ id: string; set_number: number; domain_id: string | null }>(
        'SELECT id, set_number, domain_id FROM workout_sets WHERE domain_id IS NULL'
      );
      for (const row of legacySetRows) {
        const domainId = extractLegacySetDomainId(row.id, Number(row.set_number));
        await tx.run('UPDATE workout_sets SET domain_id = ? WHERE id = ?', [domainId, row.id]);
      }

      // Heal historical is_pr badges deterministically per profile
      const profileRows = await tx.getAll<{ id: string }>('SELECT id FROM profiles');
      for (const pRow of profileRows) {
        const customRows = await tx.getAll<{ definition_json: string }>(
          'SELECT definition_json FROM custom_exercises WHERE profile_id = ?',
          [pRow.id]
        );
        const customExercises: ExerciseDefinition[] = [];
        for (const c of customRows) {
          try {
            customExercises.push(JSON.parse(c.definition_json) as ExerciseDefinition);
          } catch {
            // Skip malformed definition
          }
        }

        const wkRows = await tx.getAll<{
          id: string;
          date_key: string;
          name: string;
          start_time: string | null;
          end_time: string | null;
          duration_minutes: number;
        }>('SELECT id, date_key, name, start_time, end_time, duration_minutes FROM workouts WHERE profile_id = ?', [
          pRow.id,
        ]);
        if (wkRows.length === 0) continue;

        const exRows = await tx.getAll<{
          id: string;
          workout_id: string;
          domain_id: string | null;
          exercise_id: string;
          name: string;
        }>(
          `SELECT we.id, we.workout_id, we.domain_id, we.exercise_id, we.name
           FROM workout_exercises we
           INNER JOIN workouts w ON w.id = we.workout_id
           WHERE w.profile_id = ?
           ORDER BY we.workout_id, we.position ASC`,
          [pRow.id]
        );

        const setRows = await tx.getAll<{
          id: string;
          workout_exercise_id: string;
          domain_id: string | null;
          set_number: number;
          weight_kg: number | null;
          reps: number;
          set_type: string;
          is_completed: number;
          is_pr: number;
        }>(
          `SELECT ws.id, ws.workout_exercise_id, ws.domain_id, ws.set_number, ws.weight_kg, ws.reps, ws.set_type, ws.is_completed, ws.is_pr
           FROM workout_sets ws
           INNER JOIN workout_exercises we ON we.id = ws.workout_exercise_id
           INNER JOIN workouts w ON w.id = we.workout_id
           WHERE w.profile_id = ?
           ORDER BY ws.workout_exercise_id, ws.set_number ASC`,
          [pRow.id]
        );

        const setRowByDomainKey = new Map<string, string>();
        const setsByExId = new Map<string, WorkoutSet[]>();
        for (const s of setRows) {
          const domId = s.domain_id ?? s.id;
          setRowByDomainKey.set(`${s.workout_exercise_id}::${s.set_number}::${domId}`, s.id);
          const list = setsByExId.get(s.workout_exercise_id) ?? [];
          list.push({
            id: domId,
            setNumber: s.set_number,
            weightKg: s.weight_kg,
            reps: s.reps,
            setType:
              s.set_type === 'warmup' || s.set_type === 'drop' || s.set_type === 'failure'
                ? s.set_type
                : 'working',
            isCompleted: s.is_completed === 1,
            isPR: s.is_pr === 1,
          });
          setsByExId.set(s.workout_exercise_id, list);
        }

        const exRowByWorkoutDomKey = new Map<string, string>();
        const exByWorkout = new Map<string, WorkoutExercise[]>();
        for (const ex of exRows) {
          const domId = ex.domain_id ?? ex.id;
          exRowByWorkoutDomKey.set(`${ex.workout_id}::${domId}`, ex.id);
          const list = exByWorkout.get(ex.workout_id) ?? [];
          list.push({
            id: domId,
            exerciseId: ex.exercise_id,
            name: ex.name,
            sets: setsByExId.get(ex.id) ?? [],
          });
          exByWorkout.set(ex.workout_id, list);
        }

        const workouts: WorkoutRecord[] = wkRows.map((w) => ({
          id: w.id,
          profileId: pRow.id,
          dateKey: w.date_key,
          name: w.name,
          startTime: w.start_time,
          endTime: w.end_time,
          durationMinutes: w.duration_minutes,
          exercises: exByWorkout.get(w.id) ?? [],
        }));

        const { workouts: healed, changedWorkoutIds } = recomputePRsForWorkouts({
          workouts,
          customExercises,
        });

        const changedSet = new Set(changedWorkoutIds);
        for (const wk of healed) {
          if (!changedSet.has(wk.id)) continue;
          for (let exIdx = 0; exIdx < wk.exercises.length; exIdx++) {
            const ex = wk.exercises[exIdx]!;
            const dbExRowId = exRows.filter((r) => r.workout_id === wk.id)[exIdx]?.id;
            if (!dbExRowId) continue;
            for (const s of ex.sets) {
              const dbSetRowId = setRowByDomainKey.get(`${dbExRowId}::${s.setNumber}::${s.id}`);
              if (dbSetRowId) {
                await tx.run('UPDATE workout_sets SET is_pr = ? WHERE id = ?', [s.isPR ? 1 : 0, dbSetRowId]);
              }
            }
          }
        }
      }
    },
  },
  {
    version: 4,
    name: 'add_load_mode_snapshot_and_context_tags_to_sets',
    run: async (tx) => {
      await ensureColumnExists(tx, 'workout_sets', 'load_mode', 'TEXT');
      await ensureColumnExists(tx, 'workout_sets', 'bodyweight_kg_snapshot', 'REAL');
      await ensureColumnExists(tx, 'workout_sets', 'context_tags', 'TEXT');
    },
  },
  {
    version: 5,
    name: 'add_year3_composite_indexes_and_total_ordering',
    run: async (tx) => {
      await execStatements(
        tx,
        `
        CREATE INDEX IF NOT EXISTS idx_workouts_profile_date_end
          ON workouts(profile_id, date_key DESC, end_time DESC, id DESC);
        CREATE INDEX IF NOT EXISTS idx_workout_exercises_exid
          ON workout_exercises(exercise_id, workout_id);
        CREATE INDEX IF NOT EXISTS idx_workout_sets_completed
          ON workout_sets(workout_exercise_id, completed_at_ms DESC);
        CREATE INDEX IF NOT EXISTS idx_weight_entries_order
          ON weight_entries(profile_id, date_key DESC, created_at DESC, id DESC);
        CREATE INDEX IF NOT EXISTS idx_measurement_entries_order
          ON measurement_entries(profile_id, date_key DESC, created_at DESC, id DESC);
        `
      );
    },
  },
];

export interface RunMigrationsOptions {
  /** Optional pre-migration snapshot hook (e.g. copy haki.db -> haki.db.pre-v5.bak on native SQLite). */
  readonly onBeforeMigration?: (fromVersion: number, toVersion: number) => Promise<void>;
}

export async function runMigrations(
  db: DatabasePort,
  options: RunMigrationsOptions = {}
): Promise<number> {
  await execStatements(db, SQLITE_WAL_PRAGMAS);
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = await db.getAll<{ version: number }>(
    'SELECT version FROM schema_migrations ORDER BY version ASC'
  );
  const applied = new Set(appliedRows.map((r) => Number(r.version)));

  let latestVersion = appliedRows.length > 0 ? Number(appliedRows[appliedRows.length - 1]!.version) : 0;
  const pending = MIGRATIONS.filter((m) => !applied.has(m.version));

  if (pending.length > 0 && options.onBeforeMigration) {
    const targetVersion = pending[pending.length - 1]!.version;
    await options.onBeforeMigration(latestVersion, targetVersion);
  }

  for (const migration of pending) {
    await db.withTransaction(async (tx) => {
      await migration.run(tx);
      await tx.run(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
        [migration.version, migration.name, new Date().toISOString()]
      );
    });
    latestVersion = migration.version;
  }

  if (latestVersion > 0) {
    await db.exec(`PRAGMA user_version = ${Math.floor(latestVersion)};`);
  }

  return latestVersion;
}
