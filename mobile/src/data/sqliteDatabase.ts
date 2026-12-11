/**
 * HAKI Native SQLite WAL v5 Adapter (`expo-sqlite` ~58.0.18 + `expo-file-system` ~58.0.17)
 *
 * Guarantees:
 * 1. WAL durability (`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`).
 * 2. Serialized exclusive transactions via `withExclusiveTransactionAsync(txn => ...)` where
 *    every inner statement runs strictly on the scoped `txn` handle (never calling back onto
 *    the outer `db` handle — preventing Android `expo-sqlite` deadlocks).
 * 3. Automatic pre-migration `.db` file snapshot into `Paths.document/haki-backups/` before
 *    running pending schema upgrades (after crash-safe `PRAGMA wal_checkpoint(TRUNCATE)`).
 * 4. Crash-independent `exportEmergencyRawBackup()` with ZERO Zustand/React dependencies:
 *    shares the raw `.db` file first, automatically falling back to a SHA-256 signed JSON
 *    table dump if the raw file cannot be copied or shared.
 */

import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  openDatabaseAsync,
  type SQLiteBindValue,
  type SQLiteDatabase,
} from 'expo-sqlite';
import { computeVaultPayloadChecksum } from '../domain';
import type { DatabasePort, DatabaseRunResult, SqlValue } from './databasePort';
import { runMigrations, SQLITE_WAL_PRAGMAS, splitSqlStatements } from './migrations';

export const DEFAULT_NATIVE_DB_NAME = 'haki.db';

const PRE_MIGRATION_BACKUP_DIR = 'haki-backups';
const MAX_RETAINED_MIGRATION_BACKUPS = 5;

const EMERGENCY_DUMP_TABLES = [
  'schema_migrations',
  'app_settings',
  'profiles',
  'custom_exercises',
  'workouts',
  'workout_exercises',
  'workout_sets',
  'active_session',
  'rest_timer_state',
  'weight_entries',
  'measurement_entries',
] as const;

export interface OpenNativeSqliteOptions {
  readonly dbName?: string;
  readonly directory?: string;
  readonly onBeforeMigration?: (fromVersion: number, toVersion: number) => Promise<void>;
  readonly enablePreMigrationSnapshot?: boolean;
}

export interface NativeSqliteHandle {
  readonly db: DatabasePort;
  readonly raw: SQLiteDatabase;
  readonly schemaVersion: number;
  readonly databasePath: string;
}

export interface EmergencyBackupResult {
  readonly status: 'shared' | 'unavailable' | 'failed';
  readonly format: 'sqlite_db' | 'json_fallback' | null;
  readonly uri?: string;
  readonly message: string;
}

function toBindParams(params?: readonly SqlValue[]): SQLiteBindValue[] {
  if (!params || params.length === 0) return [];
  const bound: SQLiteBindValue[] = new Array(params.length);
  for (let i = 0; i < params.length; i++) {
    const val = params[i];
    bound[i] = val === undefined ? null : val;
  }
  return bound;
}

function toFileUri(pathOrUri: string): string {
  const trimmed = pathOrUri.trim();
  if (trimmed.startsWith('file://') || trimmed.startsWith('content://')) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return `file://${trimmed}`;
  }
  return `file:///${trimmed}`;
}

function formatUtcTimestampSlug(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(
    d.getUTCHours()
  )}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

function ensureBackupDirectory(): Directory {
  const dir = new Directory(Paths.document, PRE_MIGRATION_BACKUP_DIR);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

function pruneOldMigrationBackups(dir: Directory, dbName: string): void {
  try {
    const prefix = `${dbName}.pre-v`;
    const entries = dir.list();
    const matchingFiles: File[] = [];
    for (const entry of entries) {
      if (entry instanceof File && entry.name.startsWith(prefix)) {
        matchingFiles.push(entry);
      }
    }
    matchingFiles.sort((a, b) => b.name.localeCompare(a.name));
    for (let i = MAX_RETAINED_MIGRATION_BACKUPS; i < matchingFiles.length; i++) {
      try {
        matchingFiles[i]!.delete();
      } catch {
        // Ignore individual prune failure
      }
    }
  } catch {
    // Non-fatal cleanup
  }
}

function escapeSqliteStringLiteral(value: string): string {
  return value.replace(/'/g, "''");
}

function toFilesystemPath(uriOrPath: string): string {
  const trimmed = uriOrPath.trim();
  if (trimmed.startsWith('file://')) {
    const raw = trimmed.slice('file://'.length);
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return trimmed;
}

/**
 * Runs `PRAGMA wal_checkpoint(TRUNCATE)` and returns `true` ONLY when SQLite reports `busy === 0`,
 * confirming no active reader blocked full WAL truncation into the main `.db` file.
 */
async function tryCheckpointWalTruncate(rawDb: SQLiteDatabase): Promise<boolean> {
  try {
    const row = await rawDb.getFirstAsync<{
      busy?: number;
      log?: number;
      checkpointed?: number;
    }>('PRAGMA wal_checkpoint(TRUNCATE);');
    return row !== null && Number(row.busy ?? 1) === 0;
  } catch {
    return false;
  }
}

/**
 * Produces a consistent, standalone SQLite database snapshot via `VACUUM INTO` directly on
 * the active WAL connection (safe even while WAL readers are open).
 */
async function tryVacuumInto(rawDb: SQLiteDatabase, destFile: File): Promise<boolean> {
  try {
    if (destFile.exists) {
      destFile.delete();
    }
    const fsPath = toFilesystemPath(destFile.uri);
    if (!fsPath) return false;
    await rawDb.execAsync(`VACUUM INTO '${escapeSqliteStringLiteral(fsPath)}';`);
    return destFile.exists;
  } catch {
    return false;
  }
}

/**
 * Creates a pre-migration `.db` snapshot hook for `runMigrations`.
 * Skips snapshot when initializing a brand-new empty DB (`fromVersion === 0`).
 * Uses `VACUUM INTO` first, falling back to `File.copy` ONLY after confirming
 * `PRAGMA wal_checkpoint(TRUNCATE)` returned `busy === 0`.
 */
export function createPreMigrationSnapshotHook(
  rawDb: SQLiteDatabase,
  dbName = DEFAULT_NATIVE_DB_NAME
): (fromVersion: number, toVersion: number) => Promise<void> {
  return async (fromVersion: number, toVersion: number): Promise<void> => {
    if (fromVersion <= 0 || toVersion <= fromVersion) return;
    if (!rawDb.databasePath) return;

    try {
      const backupDir = ensureBackupDirectory();
      const snapshotName = `${dbName}.pre-v${toVersion}-${formatUtcTimestampSlug()}.bak`;
      const destFile = new File(backupDir, snapshotName);

      const vacuumOk = await tryVacuumInto(rawDb, destFile);
      if (vacuumOk) {
        pruneOldMigrationBackups(backupDir, dbName);
        return;
      }

      const checkpointClean = await tryCheckpointWalTruncate(rawDb);
      if (!checkpointClean) return;

      const sourceFile = new File(toFileUri(rawDb.databasePath));
      if (!sourceFile.exists) return;

      await sourceFile.copy(destFile, { overwrite: true });
      pruneOldMigrationBackups(backupDir, dbName);
    } catch {
      // Snapshot is best-effort durability; do not block schema upgrade if disk/sandbox denies copy
    }
  };
}

/**
 * Creates a scoped `DatabasePort` bound strictly to a single active `SQLiteDatabase` transaction
 * handle (`txn`). Nested `withTransaction` calls execute inside isolated SQLite `SAVEPOINT`s
 * so caught inner errors roll back cleanly without corrupting the outer transaction.
 */
function createTransactionScopedPort(txn: SQLiteDatabase): DatabasePort {
  let savepointCounter = 0;

  const txPort: DatabasePort = {
    async exec(sql: string): Promise<void> {
      await txn.execAsync(sql);
    },
    async run(sql: string, params?: readonly SqlValue[]): Promise<DatabaseRunResult> {
      const result = await txn.runAsync(sql, toBindParams(params));
      return {
        changes: result.changes,
        lastInsertRowId: result.lastInsertRowId,
      };
    },
    async getAll<T extends Record<string, unknown>>(
      sql: string,
      params?: readonly SqlValue[]
    ): Promise<T[]> {
      return txn.getAllAsync<T>(sql, toBindParams(params));
    },
    async getFirst<T extends Record<string, unknown>>(
      sql: string,
      params?: readonly SqlValue[]
    ): Promise<T | null> {
      return txn.getFirstAsync<T>(sql, toBindParams(params));
    },
    async withTransaction<T>(fn: (nestedTx: DatabasePort) => Promise<T>): Promise<T> {
      savepointCounter += 1;
      const spName = `sp_${savepointCounter}`;
      await txn.execAsync(`SAVEPOINT ${spName};`);
      try {
        const result = await fn(txPort);
        await txn.execAsync(`RELEASE SAVEPOINT ${spName};`);
        return result;
      } catch (err) {
        try {
          await txn.execAsync(`ROLLBACK TO SAVEPOINT ${spName};`);
          await txn.execAsync(`RELEASE SAVEPOINT ${spName};`);
        } catch {
          // Outer transaction may already be aborted
        }
        throw err;
      }
    },
    async close(): Promise<void> {
      throw new Error('Cannot close SQLite database from inside an active transaction.');
    },
  };
  return txPort;
}

/**
 * Wraps an open Expo SDK 58 `SQLiteDatabase` into HAKI's storage-agnostic `DatabasePort`.
 *
 * Serialization & Android Deadlock Safety:
 * - Every top-level query/write/transaction flows through a single FIFO async queue (`queue`).
 * - Inside `withTransaction`, `rawDb.withExclusiveTransactionAsync(async (txn) => ...)` runs the
 *   callback against a scoped `txn`-bound `DatabasePort`, guaranteeing zero callbacks onto the
 *   outer `rawDb` handle while the exclusive transaction holds the Android SQLite connection.
 */
export function createExpoSqliteDatabase(rawDb: SQLiteDatabase): DatabasePort {
  let queue: Promise<void> = Promise.resolve();
  let closed = false;

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const runTask = async (): Promise<T> => {
      if (closed) {
        throw new Error('SQLite database connection has already been closed.');
      }
      return task();
    };

    const next = queue.then(runTask, runTask);
    queue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  };

  return {
    exec(sql: string): Promise<void> {
      return enqueue(() => rawDb.execAsync(sql));
    },

    run(sql: string, params?: readonly SqlValue[]): Promise<DatabaseRunResult> {
      return enqueue(async () => {
        const result = await rawDb.runAsync(sql, toBindParams(params));
        return {
          changes: result.changes,
          lastInsertRowId: result.lastInsertRowId,
        };
      });
    },

    getAll<T extends Record<string, unknown>>(
      sql: string,
      params?: readonly SqlValue[]
    ): Promise<T[]> {
      return enqueue(() => rawDb.getAllAsync<T>(sql, toBindParams(params)));
    },

    getFirst<T extends Record<string, unknown>>(
      sql: string,
      params?: readonly SqlValue[]
    ): Promise<T | null> {
      return enqueue(() => rawDb.getFirstAsync<T>(sql, toBindParams(params)));
    },

    withTransaction<T>(fn: (tx: DatabasePort) => Promise<T>): Promise<T> {
      return enqueue(async () => {
        let output!: T;
        await rawDb.withExclusiveTransactionAsync(async (txn) => {
          try {
            await txn.execAsync('PRAGMA foreign_keys = ON;');
          } catch {
            // Safe fallback if driver/SQLite rejects PRAGMA inside active transaction;
            // explicit child DELETE statements in VaultRepository guarantee integrity.
          }
          const txPort = createTransactionScopedPort(txn);
          output = await fn(txPort);
        });
        return output;
      });
    },

    close(): Promise<void> {
      return enqueue(async () => {
        closed = true;
        await rawDb.closeAsync();
      });
    },
  };
}

/**
 * Opens the native HAKI SQLite WAL v5 database, enables WAL + foreign keys, snapshots before
 * upgrades, and runs all pending migrations cleanly through Schema v5.
 */
export async function openNativeSqliteDatabase(
  options: OpenNativeSqliteOptions = {}
): Promise<NativeSqliteHandle> {
  const dbName = options.dbName ?? DEFAULT_NATIVE_DB_NAME;
  const rawDb = await openDatabaseAsync(dbName, undefined, options.directory);

  for (const pragmaStmt of splitSqlStatements(SQLITE_WAL_PRAGMAS)) {
    await rawDb.execAsync(`${pragmaStmt};`);
  }

  const db = createExpoSqliteDatabase(rawDb);
  const snapshotHook =
    options.enablePreMigrationSnapshot === false
      ? undefined
      : createPreMigrationSnapshotHook(rawDb, dbName);

  const schemaVersion = await runMigrations(db, {
    onBeforeMigration: async (fromVersion, toVersion) => {
      if (snapshotHook) {
        await snapshotHook(fromVersion, toVersion);
      }
      if (options.onBeforeMigration) {
        await options.onBeforeMigration(fromVersion, toVersion);
      }
    },
  });

  return {
    db,
    raw: rawDb,
    schemaVersion,
    databasePath: rawDb.databasePath,
  };
}

/**
 * Crash-independent emergency rescue utility (ZERO Zustand / React state dependency).
 *
 * Strategy:
 * 1. Attempt raw `.db` rescue: checkpoint WAL safely inside its own `try/catch`, copy the
 *    live SQLite file to `Paths.cache`, and launch the OS share sheet via `expo-sharing`.
 * 2. Automatic JSON fallback: if raw `.db` copy or share fails for any reason, query every
 *    existing vault table directly from SQLite, attach a canonical SHA-256 `checksum`, write
 *    a `.json` rescue dump to `Paths.cache`, and share it via `expo-sharing`.
 */
export async function exportEmergencyRawBackup(options?: {
  readonly dbName?: string;
  readonly directory?: string;
  readonly existingDb?: SQLiteDatabase | null;
}): Promise<EmergencyBackupResult> {
  const dbName = options?.dbName ?? DEFAULT_NATIVE_DB_NAME;
  const sharingAvailable = await Sharing.isAvailableAsync().catch(() => false);
  if (!sharingAvailable) {
    return {
      status: 'unavailable',
      format: null,
      message: 'System sharing is unavailable on this device.',
    };
  }

  const stamp = formatUtcTimestampSlug();
  let ownedDb: SQLiteDatabase | null = null;
  let activeDb: SQLiteDatabase | null = options?.existingDb ?? null;

  try {
    if (!activeDb) {
      ownedDb = await openDatabaseAsync(dbName, undefined, options?.directory);
      activeDb = ownedDb;
    }

    // Attempt 1: Consistent SQLite .db export via VACUUM INTO (or verified busy===0 checkpoint copy)
    try {
      const cacheCopy = new File(Paths.cache, `haki-emergency-${stamp}.db`);
      let hasConsistentDbCopy = await tryVacuumInto(activeDb, cacheCopy);

      if (!hasConsistentDbCopy) {
        const checkpointClean = await tryCheckpointWalTruncate(activeDb);
        const dbPath = activeDb.databasePath;
        if (checkpointClean && dbPath && dbPath.trim().length > 0) {
          const sourceFile = new File(toFileUri(dbPath));
          if (sourceFile.exists) {
            await sourceFile.copy(cacheCopy, { overwrite: true });
            hasConsistentDbCopy = true;
          }
        }
      }

      if (hasConsistentDbCopy) {
        await Sharing.shareAsync(cacheCopy.uri, {
          mimeType: 'application/x-sqlite3',
          dialogTitle: 'Export HAKI Emergency Database Backup',
          UTI: 'public.database',
        });
        return {
          status: 'shared',
          format: 'sqlite_db',
          uri: cacheCopy.uri,
          message: 'Raw SQLite database exported.',
        };
      }
    } catch {
      // Fall through cleanly to signed JSON dump
    }

    // Attempt 2: Automatic SHA-256 signed JSON table dump fallback
    const tables: Record<string, unknown[]> = {};
    for (const tableName of EMERGENCY_DUMP_TABLES) {
      try {
        tables[tableName] = await activeDb.getAllAsync<Record<string, unknown>>(
          `SELECT * FROM ${tableName}`
        );
      } catch {
        tables[tableName] = [];
      }
    }

    const exportedAtMs = Date.now();
    const basePayload = {
      app: 'haki',
      kind: 'emergency_raw_dump',
      version: '4.0.0',
      exportedAt: new Date(exportedAtMs).toISOString(),
      exportedAtMs,
      databaseName: dbName,
      tables,
    };
    const checksum = computeVaultPayloadChecksum(basePayload as unknown as Record<string, unknown>);
    const jsonString = JSON.stringify({ ...basePayload, checksum }, null, 2);

    const jsonFile = new File(Paths.cache, `haki-emergency-${stamp}.json`);
    if (!jsonFile.exists) {
      jsonFile.create({ intermediates: true, overwrite: true });
    }
    await jsonFile.write(jsonString, { encoding: 'utf8' });

    await Sharing.shareAsync(jsonFile.uri, {
      mimeType: 'application/json',
      dialogTitle: 'Export HAKI Emergency JSON Backup',
      UTI: 'public.json',
    });

    return {
      status: 'shared',
      format: 'json_fallback',
      uri: jsonFile.uri,
      message: 'Emergency JSON backup exported.',
    };
  } catch (err) {
    return {
      status: 'failed',
      format: null,
      message: err instanceof Error ? err.message : 'Emergency backup export failed.',
    };
  } finally {
    if (ownedDb) {
      try {
        await ownedDb.closeAsync();
      } catch {
        // Ignore close error during crash rescue
      }
    }
  }
}
