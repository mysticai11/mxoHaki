/**
 * HAKI Native Vault Backup Service (Zero-DOM, Signed SHA-256 `.haki` v4 JSON)
 *
 * Phase 2 Policy:
 * - Exports and validates canonical SHA-256 signed `.haki` v4 JSON vaults using pure TypeScript
 *   domain verification (no browser WebCrypto `crypto.subtle` dependency).
 * - Preserves optional `CryptoPort` hooks for future native encryption without breaking contracts.
 */

import {
  decryptHakiVault,
  encryptHakiVault,
  HAKI_MIN_PASSPHRASE_LENGTH,
} from '../domain/backup/hakiCodec';
import type { CryptoPort } from '../domain/backup/cryptoPort';

export type ExportResultStatus = 'written' | 'cancelled' | 'unsupported' | 'failed';

export interface ExportResult<T = unknown> {
  readonly status: ExportResultStatus;
  readonly message: string;
  readonly uri?: string | null;
  readonly data?: T;
}

export const AUTO_BACKUP_PREFIX = 'haki-auto-';
export const AUTO_BACKUP_EXT = '.haki';
export const AUTO_BACKUP_MAX_RETAIN = 7;
export const AUTO_BACKUP_REGEX = /^haki-auto-.+\.haki$/;

export interface AutoBackupWriteResult {
  readonly status: ExportResultStatus;
  readonly message: string;
  readonly fileName?: string;
  readonly bytesWritten?: number;
  readonly retainedCount?: number;
  readonly prunedCount?: number;
}

export interface AutoBackupConfigStatus {
  readonly folderUri: string | null;
  readonly hasPassphrase: boolean;
  readonly isEnabled: boolean;
  readonly isNativeSupported: boolean;
}

export function selectAutoBackupFilesToPrune(
  fileNames: readonly string[],
  maxRetain = AUTO_BACKUP_MAX_RETAIN
): { readonly retained: string[]; readonly toDelete: string[]; readonly untouched: string[] } {
  const keep = Math.max(1, Math.floor(maxRetain));
  const autoFiles: string[] = [];
  const untouched: string[] = [];
  for (const name of fileNames) {
    if (AUTO_BACKUP_REGEX.test(name)) {
      autoFiles.push(name);
    } else {
      untouched.push(name);
    }
  }
  const sortedDesc = autoFiles.slice().sort((a, b) => b.localeCompare(a));
  return {
    retained: sortedDesc.slice(0, keep),
    toDelete: sortedDesc.slice(keep),
    untouched,
  };
}

export function formatAutoBackupTimestampSlug(nowMs: number): string {
  const d = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(
    d.getUTCHours()
  )}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

export function buildAutoBackupFileName(nowMs: number): string {
  return `${AUTO_BACKUP_PREFIX}${formatAutoBackupTimestampSlug(nowMs)}${AUTO_BACKUP_EXT}`;
}

export function isBackupReminderDue(params: {
  readonly lastBackupAt: string | null;
  readonly completedWorkoutsCount: number;
  readonly nowMs?: number;
}): boolean {
  const nowMs = params.nowMs ?? Date.now();
  if (!params.lastBackupAt) {
    return params.completedWorkoutsCount >= 5;
  }
  const parsed = Date.parse(params.lastBackupAt);
  if (!Number.isFinite(parsed)) return params.completedWorkoutsCount >= 5;
  const ageDays = (nowMs - parsed) / 86_400_000;
  return ageDays >= 14;
}

let registeredCryptoPort: CryptoPort | null = null;

export const vaultBackupService = {
  registerCryptoPort(port: CryptoPort | null): void {
    registeredCryptoPort = port;
  },
  isNativeSupported(): boolean {
    return true;
  },
  isAutoBackupEnabled(): boolean {
    return false;
  },
  canUseCrossPlatformCrypto(): boolean {
    return registeredCryptoPort !== null;
  },
  async getConfigStatus(): Promise<AutoBackupConfigStatus> {
    return {
      folderUri: null,
      hasPassphrase: false,
      isEnabled: false,
      isNativeSupported: true,
    };
  },
  async runAutoBackupIfConfigured(
    _vaultJson: string,
    _nowMs = Date.now()
  ): Promise<AutoBackupWriteResult> {
    return {
      status: 'unsupported',
      message: 'Use manual signed .haki v4 export until folder auto-backup is configured.',
    };
  },
  async encryptNative(
    vaultJson: string,
    passphrase: string,
    createdAtIso = new Date().toISOString()
  ): Promise<ExportResult<string>> {
    if (passphrase.trim().length < HAKI_MIN_PASSPHRASE_LENGTH) {
      return {
        status: 'failed',
        message: `Passphrase must be at least ${HAKI_MIN_PASSPHRASE_LENGTH} characters.`,
      };
    }
    if (!registeredCryptoPort) {
      return {
        status: 'unsupported',
        message: 'Native vault encryption is deferred; export signed SHA-256 .haki v4 JSON instead.',
      };
    }
    try {
      const payload = JSON.parse(vaultJson) as Record<string, unknown>;
      const container = await encryptHakiVault(payload, passphrase, registeredCryptoPort, {
        createdAt: createdAtIso,
        compress: true,
      });
      return {
        status: 'written',
        message: 'Encrypted .haki archive created.',
        data: JSON.stringify(container, null, 2),
      };
    } catch (err) {
      return {
        status: 'failed',
        message: err instanceof Error ? err.message : 'Native encryption failed.',
      };
    }
  },
  async decryptHaki(hakiJson: string, passphrase: string): Promise<string> {
    if (!passphrase || passphrase.trim().length === 0) {
      throw new Error('Passphrase is required to unlock this .haki backup.');
    }
    if (!registeredCryptoPort) {
      throw new Error('Encrypted .haki archives require a native CryptoPort adapter.');
    }
    const decrypted = await decryptHakiVault(hakiJson, passphrase, registeredCryptoPort);
    return JSON.stringify(decrypted);
  },
};

/* ───────────────────────────────────────────────────────────────────────────
 * Round 4 (R4.1) — Pre-Destructive Rolling Local Safety Snapshot
 *
 * Uses Expo SDK 58 Object-Oriented FileSystem (`Directory`, `File`, `Paths`)
 * strictly via lazy `require('expo-file-system')` so pure-Node tests can
 * import and execute this module without Metro/Expo native bindings.
 * ─────────────────────────────────────────────────────────────────────────── */

export const ROLLBACK_SNAPSHOT_DIR = 'backups';
export const ROLLBACK_SNAPSHOT_FILE = 'haki-rollback-latest.haki';

export interface PreDestructiveRollbackSnapshot {
  readonly rawJson: string;
  readonly savedAtMs: number | null;
}

interface ExpoFileSystemOO {
  readonly Paths: { readonly document: unknown };
  readonly Directory: new (...uris: unknown[]) => {
    create: (options?: {
      intermediates?: boolean;
      overwrite?: boolean;
      idempotent?: boolean;
    }) => void;
  };
  readonly File: new (...uris: unknown[]) => {
    readonly exists: boolean;
    readonly lastModified?: number | null;
    readonly modificationTime?: number | null;
    info?: () => { readonly modificationTime?: number | null };
    create: (options?: { intermediates?: boolean; overwrite?: boolean }) => void;
    write: (content: string) => Promise<void>;
    text: () => Promise<string>;
  };
}

function loadExpoFileSystemOO(): ExpoFileSystemOO | null {
  try {
    // Lazy require so Node test runners never fail at module load time
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-file-system') as Partial<ExpoFileSystemOO> | null;
    if (!mod || !mod.Directory || !mod.File || !mod.Paths || !mod.Paths.document) {
      return null;
    }
    return mod as ExpoFileSystemOO;
  } catch {
    return null;
  }
}

/**
 * Formats a rollback snapshot timestamp into calm human-readable relative age
 * (e.g., "Saved just now", "Saved 4m ago", "Saved 2h ago", "Saved 3d ago").
 */
export function formatSnapshotRelativeTime(
  savedAtMs: number | null | undefined,
  nowMs: number = Date.now()
): string {
  if (savedAtMs === null || savedAtMs === undefined || !Number.isFinite(savedAtMs)) {
    return 'Saved recently';
  }
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const deltaMs = Math.max(0, safeNow - savedAtMs);
  if (deltaMs < 60_000) return 'Saved just now';
  const mins = Math.floor(deltaMs / 60_000);
  if (mins < 60) return `Saved ${mins}m ago`;
  const hours = Math.floor(deltaMs / 3_600_000);
  if (hours < 24) return `Saved ${hours}h ago`;
  const days = Math.floor(deltaMs / 86_400_000);
  return `Saved ${days}d ago`;
}

/**
 * Silently writes a single rolling safety snapshot to
 * `Paths.document/backups/haki-rollback-latest.haki` before destructive mutations.
 * Never throws so primary user flows are never blocked by storage edge cases.
 */
export async function writePreDestructiveRollbackSnapshot(
  rawVaultJson: string
): Promise<boolean> {
  if (!rawVaultJson || rawVaultJson.trim().length === 0) return false;
  const fs = loadExpoFileSystemOO();
  if (!fs) return false;
  try {
    const dir = new fs.Directory(fs.Paths.document, ROLLBACK_SNAPSHOT_DIR);
    dir.create({ intermediates: true, idempotent: true });
    const file = new fs.File(dir, ROLLBACK_SNAPSHOT_FILE);
    file.create({ intermediates: true, overwrite: true });
    await file.write(rawVaultJson);
    return true;
  } catch {
    return false;
  }
}

/**
 * Silently reads the rolling safety snapshot if present on local document storage.
 * Returns `null` when unavailable, unreadable, or running in a pure-Node test runner.
 */
export async function readPreDestructiveRollbackSnapshot(): Promise<PreDestructiveRollbackSnapshot | null> {
  const fs = loadExpoFileSystemOO();
  if (!fs) return null;
  try {
    const file = new fs.File(
      fs.Paths.document,
      ROLLBACK_SNAPSHOT_DIR,
      ROLLBACK_SNAPSHOT_FILE
    );
    if (!file.exists) return null;
    const rawJson = await file.text();
    if (!rawJson || rawJson.trim().length === 0) return null;

    let savedAtMs: number | null =
      typeof file.lastModified === 'number' && Number.isFinite(file.lastModified)
        ? file.lastModified
        : typeof file.modificationTime === 'number' &&
            Number.isFinite(file.modificationTime)
          ? file.modificationTime
          : null;

    if (savedAtMs === null && typeof file.info === 'function') {
      try {
        const info = file.info();
        if (
          typeof info?.modificationTime === 'number' &&
          Number.isFinite(info.modificationTime)
        ) {
          savedAtMs = info.modificationTime;
        }
      } catch {
        savedAtMs = null;
      }
    }

    return { rawJson, savedAtMs };
  } catch {
    return null;
  }
}

/**
 * Convenience fail-safe helper that exports the current signed `.haki` v4 vault bundle
 * from the active repository and writes the rolling pre-destructive safety snapshot.
 */
export async function capturePreDestructiveVaultSnapshot(
  repo: { exportVaultBundle: (nowIso?: string) => Promise<unknown> } | null | undefined,
  nowIso: string = new Date().toISOString()
): Promise<boolean> {
  if (!repo) return false;
  try {
    const bundle = await repo.exportVaultBundle(nowIso);
    return await writePreDestructiveRollbackSnapshot(JSON.stringify(bundle));
  } catch {
    return false;
  }
}

