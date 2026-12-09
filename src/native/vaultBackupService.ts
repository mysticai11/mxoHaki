import { isWebCryptoSupported, webCryptoAdapter } from '../data/webCryptoAdapter';
import {
  decryptHakiVault,
  encryptHakiVault,
  HAKI_MIN_PASSPHRASE_LENGTH,
} from '../domain/backup/hakiCodec';
import type { ExportResult, ExportResultStatus } from './exportResult';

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

export const vaultBackupService = {
  isNativeSupported(): boolean {
    return false;
  },
  canUseCrossPlatformCrypto(): boolean {
    return isWebCryptoSupported();
  },
  async setPassphrase(_passphrase: string): Promise<void> {
    throw new Error('Hardware Keystore passphrase storage requires native Android.');
  },
  async getPassphrase(): Promise<string | null> {
    return null;
  },
  async clearPassphrase(): Promise<void> {
    return;
  },
  async pickFolder(): Promise<string | null> {
    return null;
  },
  async getFolderUri(): Promise<string | null> {
    return null;
  },
  async clearFolderUri(): Promise<void> {
    return;
  },
  async getConfigStatus(): Promise<AutoBackupConfigStatus> {
    return {
      folderUri: null,
      hasPassphrase: false,
      isEnabled: false,
      isNativeSupported: false,
    };
  },
  async runAutoBackupIfConfigured(
    _vaultJson: string,
    _nowMs = Date.now()
  ): Promise<AutoBackupWriteResult> {
    return {
      status: 'unsupported',
      message: 'Automatic folder backup is Android-only; use manual encrypted .haki download on web.',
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
    if (isWebCryptoSupported()) {
      try {
        const payload = JSON.parse(vaultJson) as Record<string, unknown>;
        const container = await encryptHakiVault(payload, passphrase, webCryptoAdapter, {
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
          message: err instanceof Error ? err.message : 'Web encryption failed.',
        };
      }
    }
    return {
      status: 'unsupported',
      message: 'WebCrypto is unavailable in this browser context.',
    };
  },
  async decryptHaki(hakiJson: string, passphrase: string): Promise<string> {
    if (!passphrase || passphrase.trim().length === 0) {
      throw new Error('Passphrase is required to unlock this .haki backup.');
    }
    if (isWebCryptoSupported()) {
      const decrypted = await decryptHakiVault(hakiJson, passphrase, webCryptoAdapter);
      return JSON.stringify(decrypted);
    }
    throw new Error('WebCrypto is unavailable in this browser context.');
  },
};
