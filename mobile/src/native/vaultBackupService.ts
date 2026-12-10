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
