import type { DatabasePort, DatabaseRunResult, SqlValue } from './databasePort';

interface TableStore {
  schema_migrations: Map<string, { version: number; name: string; applied_at: string }>;
  userVersion: number;
  app_settings: Map<string, { key: string; value_json: string; updated_at: string }>;
  profiles: Map<string, Record<string, unknown>>;
  workouts: Map<string, Record<string, unknown>>;
  workout_exercises: Map<string, Record<string, unknown>>;
  workout_sets: Map<string, Record<string, unknown>>;
  weight_entries: Map<string, Record<string, unknown>>;
  measurement_entries: Map<string, Record<string, unknown>>;
  custom_exercises: Map<string, Record<string, unknown>>;
  active_session: Record<string, unknown> | null;
  rest_timer_state: Record<string, unknown> | null;
}

function cloneMap(src: Map<string, Record<string, unknown>>): Map<string, Record<string, unknown>> {
  const copy = new Map<string, Record<string, unknown>>();
  for (const [k, v] of src.entries()) {
    copy.set(k, { ...v });
  }
  return copy;
}

function cloneSettingsMap(
  src: Map<string, { key: string; value_json: string; updated_at: string }>
): Map<string, { key: string; value_json: string; updated_at: string }> {
  const copy = new Map<string, { key: string; value_json: string; updated_at: string }>();
  for (const [k, v] of src.entries()) {
    copy.set(k, { ...v });
  }
  return copy;
}

function snapshotStore(store: TableStore): TableStore {
  const migCopy = new Map<string, { version: number; name: string; applied_at: string }>();
  for (const [k, v] of store.schema_migrations.entries()) {
    migCopy.set(k, { ...v });
  }
  return {
    schema_migrations: migCopy,
    userVersion: store.userVersion,
    app_settings: cloneSettingsMap(store.app_settings),
    profiles: cloneMap(store.profiles),
    workouts: cloneMap(store.workouts),
    workout_exercises: cloneMap(store.workout_exercises),
    workout_sets: cloneMap(store.workout_sets),
    weight_entries: cloneMap(store.weight_entries),
    measurement_entries: cloneMap(store.measurement_entries),
    custom_exercises: cloneMap(store.custom_exercises),
    active_session: store.active_session ? { ...store.active_session } : null,
    rest_timer_state: store.rest_timer_state ? { ...store.rest_timer_state } : null,
  };
}

function restoreStoreSnapshot(target: TableStore, snap: TableStore): void {
  target.schema_migrations = snap.schema_migrations;
  target.userVersion = snap.userVersion;
  target.app_settings = snap.app_settings;
  target.profiles = snap.profiles;
  target.workouts = snap.workouts;
  target.workout_exercises = snap.workout_exercises;
  target.workout_sets = snap.workout_sets;
  target.weight_entries = snap.weight_entries;
  target.measurement_entries = snap.measurement_entries;
  target.custom_exercises = snap.custom_exercises;
  target.active_session = snap.active_session;
  target.rest_timer_state = snap.rest_timer_state;
}

/**
 * Shared in-memory `DatabasePort` for Web preview & contract testing.
 * Mirrors the hardened v3 SQLite schema (`superset_group_id`, `planned_weight_kg`,
 * `planned_reps`, `domain_id`, `(profile_id, id)` custom_exercises, 13-param
 * `measurement_entries`, mutex + snapshot/rollback `withTransaction`).
 */
const activeWipeHandlers = new Map<string, () => void>();

/**
 * Cancels any pending debounced localStorage persistence timer, marks the active
 * in-memory database wiped so `pagehide`/`beforeunload` cannot resurrect erased data,
 * clears all tables, and removes the persisted key from `localStorage`.
 */
export function cancelPendingPersistenceAndWipe(storageKey: string): void {
  const handler = activeWipeHandlers.get(storageKey);
  if (handler) {
    handler();
  }
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage access errors
    }
  }
}

export function createWebMemoryDatabase(storageKey?: string): DatabasePort {
  const store: TableStore = {
    schema_migrations: new Map(),
    userVersion: 0,
    app_settings: new Map(),
    profiles: new Map(),
    workouts: new Map(),
    workout_exercises: new Map(),
    workout_sets: new Map(),
    weight_entries: new Map(),
    measurement_entries: new Map(),
    custom_exercises: new Map(),
    active_session: null,
    rest_timer_state: null,
  };

  const canUseStorage =
    Boolean(storageKey) &&
    typeof window !== 'undefined' &&
    typeof window.localStorage !== 'undefined';

  const toSafeMap = <T,>(rawVal: unknown): Map<string, T> => {
    const map = new Map<string, T>();
    if (!Array.isArray(rawVal)) return map;
    for (const item of rawVal) {
      if (
        Array.isArray(item) &&
        item.length >= 2 &&
        typeof item[0] === 'string' &&
        item[1] &&
        typeof item[1] === 'object'
      ) {
        map.set(item[0], item[1] as T);
      }
    }
    return map;
  };

  if (canUseStorage && storageKey) {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const obj = parsed as Record<string, unknown>;
          store.schema_migrations = toSafeMap<{ version: number; name: string; applied_at: string }>(
            obj.schema_migrations
          );
          if (typeof obj.userVersion === 'number' && Number.isFinite(obj.userVersion)) {
            store.userVersion = obj.userVersion;
          }
          store.app_settings = toSafeMap<{ key: string; value_json: string; updated_at: string }>(obj.app_settings);
          store.profiles = toSafeMap<Record<string, unknown>>(obj.profiles);
          store.workouts = toSafeMap<Record<string, unknown>>(obj.workouts);
          store.workout_exercises = toSafeMap<Record<string, unknown>>(obj.workout_exercises);
          store.workout_sets = toSafeMap<Record<string, unknown>>(obj.workout_sets);
          store.weight_entries = toSafeMap<Record<string, unknown>>(obj.weight_entries);
          store.measurement_entries = toSafeMap<Record<string, unknown>>(obj.measurement_entries);
          store.custom_exercises = toSafeMap<Record<string, unknown>>(obj.custom_exercises);
          if (obj.active_session && typeof obj.active_session === 'object' && !Array.isArray(obj.active_session)) {
            store.active_session = obj.active_session as Record<string, unknown>;
          }
          if (obj.rest_timer_state && typeof obj.rest_timer_state === 'object' && !Array.isArray(obj.rest_timer_state)) {
            store.rest_timer_state = obj.rest_timer_state as Record<string, unknown>;
          }
        }
      }
    } catch {
      // Ignore malformed localStorage cache cleanly
    }
  }

  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  let isWiped = false;
  const persistStoreNow = () => {
    if (isWiped || !canUseStorage || !storageKey) return;
    try {
      const payload = {
        schema_migrations: Array.from(store.schema_migrations.entries()),
        userVersion: store.userVersion,
        app_settings: Array.from(store.app_settings.entries()),
        profiles: Array.from(store.profiles.entries()),
        workouts: Array.from(store.workouts.entries()),
        workout_exercises: Array.from(store.workout_exercises.entries()),
        workout_sets: Array.from(store.workout_sets.entries()),
        weight_entries: Array.from(store.weight_entries.entries()),
        measurement_entries: Array.from(store.measurement_entries.entries()),
        custom_exercises: Array.from(store.custom_exercises.entries()),
        active_session: store.active_session,
        rest_timer_state: store.rest_timer_state,
      };
      window.localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  };
  const schedulePersist = () => {
    if (isWiped || !canUseStorage || !storageKey) return;
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      persistStoreNow();
    }, 60);
  };

  if (storageKey) {
    activeWipeHandlers.set(storageKey, () => {
      isWiped = true;
      if (persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = null;
      }
      store.schema_migrations.clear();
      store.userVersion = 0;
      store.app_settings.clear();
      store.profiles.clear();
      store.workouts.clear();
      store.workout_exercises.clear();
      store.workout_sets.clear();
      store.weight_entries.clear();
      store.measurement_entries.clear();
      store.custom_exercises.clear();
      store.active_session = null;
      store.rest_timer_state = null;
    });
  }

  if (canUseStorage && typeof window.addEventListener === 'function') {
    const flushOnExit = () => {
      if (isWiped) return;
      if (persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = null;
        persistStoreNow();
      }
    };
    window.addEventListener('pagehide', flushOnExit);
    window.addEventListener('beforeunload', flushOnExit);
  }

  let txLock: Promise<void> = Promise.resolve();

  const rawRun = async (
    sql: string,
    params: readonly SqlValue[] = []
  ): Promise<DatabaseRunResult> => {
    const ok: DatabaseRunResult = { changes: 1 };
    const q = sql.replace(/\s+/g, ' ').trim();

    if (q.startsWith('INSERT INTO schema_migrations')) {
      const [version, name, applied_at] = params;
      const vNum = Number(version);
      if (Number.isFinite(vNum)) {
        store.schema_migrations.set(String(vNum), {
          version: vNum,
          name: String(name ?? ''),
          applied_at: String(applied_at ?? ''),
        });
      }
      return ok;
    }

    const pragmaUserVer = /^PRAGMA\s+user_version\s*=\s*(\d+)/i.exec(q);
    if (pragmaUserVer) {
      store.userVersion = Number(pragmaUserVer[1]);
      return ok;
    }

    if (/^CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(q) || /^CREATE\s+TABLE\b/i.test(q) || /^ALTER\s+TABLE\b/i.test(q)) {
      return ok;
    }

    if (q.startsWith('INSERT INTO app_settings')) {
      const [key, value_json, updated_at] = params;
      store.app_settings.set(String(key), {
        key: String(key),
        value_json: String(value_json),
        updated_at: String(updated_at),
      });
      return ok;
    }

    if (q === 'DELETE FROM app_settings') {
      store.app_settings.clear();
      return ok;
    }

    if (q.startsWith('DELETE FROM app_settings WHERE key = ?')) {
      store.app_settings.delete(String(params[0]));
      return ok;
    }

    if (q.startsWith('INSERT INTO profiles')) {
      const id = String(params[0]);
      const existing = store.profiles.get(id);
      const row: Record<string, unknown> = {
        id: params[0],
        name: params[1],
        tagline: params[2],
        unit: params[3],
        default_rest_seconds: params[4],
        auto_start_rest: params[5],
        haptics_enabled: params[6],
        sound_enabled: params[7],
        weight_increment_kg: params[8],
        weight_increment_lb: params[9],
        has_completed_setup: params[10],
        has_dismissed_effort_tip: params[11],
        last_backup_at: params[12],
        created_at: existing?.created_at ?? params[13],
        schema_version: params[14],
        active_program_id: params[15],
        program_json: params[16],
        split_json: params[17],
        weight_goal_json: params[18],
        muscle_targets_json: params[19],
      };
      store.profiles.set(id, row);
      return ok;
    }

    if (q === 'DELETE FROM profiles') {
      store.profiles.clear();
      store.workouts.clear();
      store.workout_exercises.clear();
      store.workout_sets.clear();
      store.weight_entries.clear();
      store.measurement_entries.clear();
      store.custom_exercises.clear();
      return ok;
    }

    if (q.startsWith('DELETE FROM workouts WHERE id = ?')) {
      const workoutId = String(params[0]);
      store.workouts.delete(workoutId);
      for (const [exId, ex] of store.workout_exercises.entries()) {
        if (ex.workout_id === workoutId) {
          store.workout_exercises.delete(exId);
          for (const [sId, s] of store.workout_sets.entries()) {
            if (s.workout_exercise_id === exId) store.workout_sets.delete(sId);
          }
        }
      }
      return ok;
    }

    if (q.startsWith('INSERT INTO workouts')) {
      store.workouts.set(String(params[0]), {
        id: params[0],
        profile_id: params[1],
        date_key: params[2],
        name: params[3],
        program_id: params[4],
        program_day_id: params[5],
        start_time: params[6],
        end_time: params[7],
        duration_minutes: params[8],
        notes: params[9],
      });
      return ok;
    }

    if (q.startsWith('INSERT INTO workout_exercises')) {
      store.workout_exercises.set(String(params[0]), {
        id: params[0],
        workout_id: params[1],
        position: params[2],
        exercise_id: params[3],
        name: params[4],
        primary_muscle: params[5],
        secondary_muscle: params[6],
        equipment: params[7],
        bodyweight: params[8],
        target_sets: params[9],
        target_reps: params[10],
        rest_seconds: params[11],
        increment_kg: params[12],
        cue: params[13],
        notes: params[14],
        superset_group_id: params[15] ?? null,
        domain_id: params[16] ?? params[0],
      });
      return ok;
    }

    if (q.startsWith('INSERT INTO workout_sets')) {
      store.workout_sets.set(String(params[0]), {
        id: params[0],
        workout_exercise_id: params[1],
        set_number: params[2],
        weight_kg: params[3],
        reps: params[4],
        set_type: params[5],
        is_completed: params[6],
        rir: params[7],
        effort_selected: params[8],
        is_pr: params[9],
        completed_at_ms: params[10],
        planned_weight_kg: params[11] ?? null,
        planned_reps: params[12] ?? null,
        domain_id: params[13] ?? params[0],
        load_mode: params[14] ?? null,
        bodyweight_kg_snapshot: params[15] ?? null,
        context_tags: params[16] ?? null,
      });
      return ok;
    }

    if (q.startsWith('UPDATE workout_sets SET ')) {
      const whereIdx = q.indexOf(' WHERE id = ?');
      if (whereIdx > 0) {
        const setClause = q.slice('UPDATE workout_sets SET '.length, whereIdx);
        const cols = setClause.split(',').map((part) => part.split('=')[0]!.trim());
        const targetId = String(params[cols.length]);
        const target = store.workout_sets.get(targetId);
        if (target) {
          cols.forEach((col, idx) => {
            target[col] = params[idx] ?? null;
          });
        }
      }
      return ok;
    }

    if (q.startsWith('INSERT INTO active_session')) {
      store.active_session = {
        singleton_id: 1,
        session_id: params[0],
        profile_id: params[1],
        name: params[2],
        date_key: params[3],
        program_id: params[4],
        program_day_id: params[5],
        is_extra: params[6],
        started_at_ms: params[7],
        is_paused: params[8],
        paused_at_ms: params[9],
        accumulated_paused_ms: params[10],
        notes: params[11],
        exercises_json: params[12],
        updated_at_ms: params[13],
      };
      return ok;
    }

    if (q.startsWith('DELETE FROM active_session')) {
      store.active_session = null;
      return ok;
    }

    if (q.startsWith('INSERT INTO rest_timer_state')) {
      store.rest_timer_state = {
        singleton_id: 1,
        ends_at_ms: params[0],
        total_seconds: params[1],
        started_at_ms: params[2],
        exercise_name: params[3],
        acknowledged: params[4],
        updated_at_ms: params[5],
      };
      return ok;
    }

    if (q.startsWith('DELETE FROM rest_timer_state')) {
      store.rest_timer_state = null;
      return ok;
    }

    if (q.startsWith('INSERT INTO weight_entries')) {
      const id = String(params[0]);
      const existing = store.weight_entries.get(id);
      store.weight_entries.set(id, {
        id: params[0],
        profile_id: params[1],
        date_key: params[2],
        weight_kg: params[3],
        note: params[4],
        created_at: existing?.created_at ?? params[5],
      });
      return ok;
    }

    if (q.startsWith('INSERT INTO measurement_entries')) {
      const id = String(params[0]);
      const existing = store.measurement_entries.get(id);
      store.measurement_entries.set(id, {
        id: params[0],
        profile_id: params[1],
        date_key: params[2],
        waist_cm: params[3],
        chest_cm: params[4],
        arms_cm: params[5],
        thighs_cm: params[6],
        shoulders_cm: params[7],
        neck_cm: params[8],
        calves_cm: params[9],
        body_fat_pct: params[10],
        note: params[11],
        created_at: existing?.created_at ?? params[12],
      });
      return ok;
    }

    if (q.startsWith('DELETE FROM custom_exercises WHERE profile_id = ?')) {
      const profileId = String(params[0]);
      for (const [key, row] of store.custom_exercises.entries()) {
        if (row.profile_id === profileId) store.custom_exercises.delete(key);
      }
      return ok;
    }

    if (q.startsWith('DELETE FROM weight_entries WHERE id = ?')) {
      store.weight_entries.delete(String(params[0]));
      return ok;
    }

    if (q.startsWith('DELETE FROM measurement_entries WHERE id = ?')) {
      store.measurement_entries.delete(String(params[0]));
      return ok;
    }

    if (q.startsWith('INSERT INTO custom_exercises')) {
      const compositeKey = `${String(params[1])}::${String(params[0])}`;
      store.custom_exercises.set(compositeKey, {
        id: params[0],
        profile_id: params[1],
        definition_json: params[2],
      });
    }
    return ok;
  };

  const getAll = async <T extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlValue[] = []
  ): Promise<T[]> => {
    const q = sql.replace(/\s+/g, ' ').trim();

    if (/^PRAGMA\s+user_version\b/i.test(q)) {
      return [{ user_version: store.userVersion } as unknown as T];
    }

    if (q.startsWith('SELECT version FROM schema_migrations')) {
      return Array.from(store.schema_migrations.values())
        .sort((a, b) => a.version - b.version)
        .map((r) => ({ version: r.version })) as unknown as T[];
    }

    if (q.startsWith('SELECT * FROM app_settings')) {
      return Array.from(store.app_settings.values()) as unknown as T[];
    }

    if (q.startsWith('SELECT * FROM profiles')) {
      return Array.from(store.profiles.values()) as T[];
    }

    if (q.startsWith('SELECT * FROM workouts WHERE profile_id = ?')) {
      const pid = String(params[0]);
      return Array.from(store.workouts.values())
        .filter((w) => w.profile_id === pid)
        .sort((a, b) => {
          const dateCmp = String(b.date_key).localeCompare(String(a.date_key));
          if (dateCmp !== 0) return dateCmp;
          const endCmp = String(b.end_time ?? '').localeCompare(String(a.end_time ?? ''));
          if (endCmp !== 0) return endCmp;
          return String(b.id).localeCompare(String(a.id));
        }) as T[];
    }

    if (q.startsWith('SELECT we.* FROM workout_exercises we')) {
      const pid = String(params[0]);
      const validWorkouts = new Set(
        Array.from(store.workouts.values())
          .filter((w) => w.profile_id === pid)
          .map((w) => String(w.id))
      );
      return Array.from(store.workout_exercises.values())
        .filter((ex) => validWorkouts.has(String(ex.workout_id)))
        .sort((a, b) => {
          const wCmp = String(a.workout_id).localeCompare(String(b.workout_id));
          return wCmp !== 0 ? wCmp : Number(a.position) - Number(b.position);
        }) as T[];
    }

    if (q.startsWith('SELECT ws.* FROM workout_sets ws')) {
      const pid = String(params[0]);
      const validWorkouts = new Set(
        Array.from(store.workouts.values())
          .filter((w) => w.profile_id === pid)
          .map((w) => String(w.id))
      );
      const validEx = new Set(
        Array.from(store.workout_exercises.values())
          .filter((ex) => validWorkouts.has(String(ex.workout_id)))
          .map((ex) => String(ex.id))
      );
      return Array.from(store.workout_sets.values())
        .filter((s) => validEx.has(String(s.workout_exercise_id)))
        .map(
          (s): Record<string, unknown> => ({
            ...s,
            load_mode: s.load_mode ?? null,
            bodyweight_kg_snapshot: s.bodyweight_kg_snapshot ?? null,
            context_tags: s.context_tags ?? null,
          })
        )
        .sort((a, b) => {
          const exCmp = String(a.workout_exercise_id).localeCompare(String(b.workout_exercise_id));
          return exCmp !== 0 ? exCmp : Number(a.set_number) - Number(b.set_number);
        }) as T[];
    }

    if (q.startsWith('SELECT * FROM weight_entries WHERE profile_id = ?')) {
      const pid = String(params[0]);
      return Array.from(store.weight_entries.values())
        .filter((w) => w.profile_id === pid)
        .sort(
          (a, b) =>
            String(b.date_key).localeCompare(String(a.date_key)) ||
            String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')) ||
            String(b.id).localeCompare(String(a.id))
        ) as T[];
    }

    if (q.startsWith('SELECT * FROM measurement_entries WHERE profile_id = ?')) {
      const pid = String(params[0]);
      return Array.from(store.measurement_entries.values())
        .filter((m) => m.profile_id === pid)
        .sort(
          (a, b) =>
            String(b.date_key).localeCompare(String(a.date_key)) ||
            String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')) ||
            String(b.id).localeCompare(String(a.id))
        ) as T[];
    }

    if (q.startsWith('SELECT definition_json FROM custom_exercises')) {
      const pid = String(params[0]);
      return Array.from(store.custom_exercises.values()).filter(
        (c) => c.profile_id === pid
      ) as T[];
    }

    return [];
  };

  const getFirst = async <T extends Record<string, unknown>>(
    sql: string,
    params: readonly SqlValue[] = []
  ): Promise<T | null> => {
    const q = sql.replace(/\s+/g, ' ').trim();

    if (q.startsWith('SELECT value_json FROM app_settings WHERE key = ?')) {
      const found = store.app_settings.get(String(params[0]));
      return (found ? { value_json: found.value_json } : null) as T | null;
    }

    if (q.startsWith('SELECT id FROM profiles LIMIT 1')) {
      const first = store.profiles.values().next().value;
      return (first ? { id: first.id } : null) as T | null;
    }

    if (q.startsWith('SELECT * FROM profiles WHERE id = ?')) {
      const found = store.profiles.get(String(params[0]));
      return (found ?? null) as T | null;
    }

    if (q.startsWith('SELECT * FROM profiles ORDER BY')) {
      const first = store.profiles.values().next().value;
      return (first ?? null) as T | null;
    }

    if (q.startsWith('SELECT * FROM active_session')) {
      return store.active_session as T | null;
    }

    if (q.startsWith('SELECT * FROM rest_timer_state')) {
      return store.rest_timer_state as T | null;
    }

    const rows = await getAll<T>(sql, params);
    return rows[0] ?? null;
  };

  const run = async (
    sql: string,
    params: readonly SqlValue[] = []
  ): Promise<DatabaseRunResult> => {
    const res = await rawRun(sql, params);
    schedulePersist();
    return res;
  };

  const execSql = async (sql: string): Promise<void> => {
    const statements = sql
      .split(';')
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    for (const stmt of statements) {
      const pragmaUserVer = /^PRAGMA\s+user_version\s*=\s*(\d+)/i.exec(stmt);
      if (pragmaUserVer) {
        store.userVersion = Number(pragmaUserVer[1]);
        schedulePersist();
      }
      // CREATE TABLE / CREATE INDEX / WAL PRAGMAs are accepted cleanly as idempotent no-ops
    }
  };

  const makeTxPort = (): DatabasePort => ({
    exec: execSql,
    run: rawRun,
    getAll,
    getFirst,
    close: async () => undefined,
    withTransaction: async <T>(fn: (tx: DatabasePort) => Promise<T>): Promise<T> => {
      const nestedSnap = snapshotStore(store);
      try {
        return await fn(makeTxPort());
      } catch (err) {
        restoreStoreSnapshot(store, nestedSnap);
        throw err;
      }
    },
  });

  const withTransaction = async <T>(fn: (tx: DatabasePort) => Promise<T>): Promise<T> => {
    const prev = txLock;
    let release!: () => void;
    txLock = new Promise<void>((resolve) => {
      release = resolve;
    });

    await prev;
    const snap = snapshotStore(store);
    try {
      const result = await fn(makeTxPort());
      persistStoreNow();
      return result;
    } catch (err) {
      restoreStoreSnapshot(store, snap);
      throw err;
    } finally {
      release();
    }
  };

  return {
    exec: execSql,
    run,
    getAll,
    getFirst,
    withTransaction,
    close: async () => undefined,
  };
}
