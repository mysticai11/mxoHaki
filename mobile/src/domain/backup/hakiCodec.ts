/**
 * HAKIV2 `.haki` v1 Encrypted Vault Codec — 100% Pure TypeScript
 *
 * Preserves exact byte-level compatibility with tests/parity/backend-fixtures/backupCrypto.js:
 * - format: 'HAKI_ENCRYPTED_VAULT', version: 1
 * - PBKDF2-HMAC-SHA-256, 100000 iterations, 16-byte salt, 256-bit key
 * - AES-256-GCM, 12-byte IV, 128-bit (16-byte) tag appended to ciphertext
 * - Optional gzip compression of UTF-8 JSON plaintext
 * - Strictly key-ordered AAD JSON serialization (lines 73-87 of legacy backupCrypto.js)
 */

import type { BackupHeaderInspection } from '../types';
import type { CryptoPort } from './cryptoPort';

export const HAKI_ENCRYPTED_FORMAT_ID = 'HAKI_ENCRYPTED_VAULT';
export const HAKI_ENCRYPTED_FORMAT_VERSION = 1;
export const HAKI_KDF_ALGORITHM = 'PBKDF2-HMAC-SHA-256';
export const HAKI_CIPHER_NAME = 'AES-GCM';
export const HAKI_KDF_ITERATIONS = 100_000;
export const HAKI_MIN_KDF_ITERATIONS = 10_000;
export const HAKI_MAX_KDF_ITERATIONS = 1_000_000;
export const HAKI_SALT_BYTES = 16;
export const HAKI_IV_BYTES = 12;
export const HAKI_KEY_LENGTH_BITS = 256;
export const HAKI_TAG_LENGTH_BITS = 128;
export const HAKI_MIN_PASSPHRASE_LENGTH = 8;

export interface HakiEncryptedContainer {
  readonly format: typeof HAKI_ENCRYPTED_FORMAT_ID;
  readonly version: number;
  readonly appVersion: string;
  readonly schemaVersion: number;
  readonly createdAt: string;
  readonly compressed: boolean;
  readonly crypto: {
    readonly cipher: typeof HAKI_CIPHER_NAME;
    readonly keyLength: number;
    readonly tagLength: number;
    readonly iv: string;
    readonly kdf: {
      readonly algorithm: typeof HAKI_KDF_ALGORITHM;
      readonly iterations: number;
      readonly salt: string;
    };
  };
  readonly ciphertext: string;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/**
 * CRITICAL COMPATIBILITY CONTRACT:
 * Key order MUST stay byte-identical to tests/parity/backend-fixtures/backupCrypto.js:73-87.
 */
export function buildV1AadString(header: {
  readonly format: string;
  readonly version: number;
  readonly appVersion?: string;
  readonly schemaVersion?: number;
  readonly createdAt?: string;
  readonly compressed?: boolean;
  readonly crypto?: {
    readonly cipher?: string;
    readonly iv?: string;
    readonly kdf?: {
      readonly algorithm?: string;
      readonly iterations?: number;
      readonly salt?: string;
    };
  };
}): string {
  return JSON.stringify({
    format: header.format,
    version: header.version,
    appVersion: header.appVersion,
    schemaVersion: header.schemaVersion,
    createdAt: header.createdAt,
    cipher: header.crypto?.cipher,
    kdfAlg: header.crypto?.kdf?.algorithm,
    iterations: header.crypto?.kdf?.iterations,
    salt: header.crypto?.kdf?.salt,
    iv: header.crypto?.iv,
    compressed: header.compressed,
  });
}

export function isEncryptedHakiObject(obj: unknown): obj is HakiEncryptedContainer {
  if (!obj || typeof obj !== 'object') return false;
  const candidate = obj as Record<string, unknown>;
  const cryptoObj = candidate.crypto as Record<string, unknown> | undefined;
  return (
    candidate.format === HAKI_ENCRYPTED_FORMAT_ID &&
    typeof candidate.ciphertext === 'string' &&
    Boolean(cryptoObj && typeof cryptoObj.iv === 'string')
  );
}

export function inspectBackupHeader(rawInput: string | Record<string, unknown>): BackupHeaderInspection {
  let obj: unknown = rawInput;
  if (typeof rawInput === 'string') {
    try {
      obj = JSON.parse(rawInput);
    } catch {
      return { valid: false, isEncrypted: false, error: 'Invalid JSON backup file.' };
    }
  }
  if (!obj || typeof obj !== 'object') {
    return { valid: false, isEncrypted: false, error: 'Unsupported backup file structure.' };
  }

  if (isEncryptedHakiObject(obj)) {
    return {
      valid: true,
      isEncrypted: true,
      format: obj.format,
      version: obj.version,
      schemaVersion: obj.schemaVersion,
      createdAt: obj.createdAt,
      compressed: Boolean(obj.compressed),
    };
  }

  const record = obj as Record<string, unknown>;
  const app = String(record.app ?? '').toLowerCase();
  const hasVaultShape =
    app === 'haki' ||
    app === 'regain' ||
    Array.isArray(record.profiles) ||
    Array.isArray(record.workouts) ||
    Array.isArray(record.partitions);

  if (!hasVaultShape) {
    return { valid: false, isEncrypted: false, error: 'Not a recognized HAKI backup file.' };
  }

  return {
    valid: true,
    isEncrypted: false,
    format: 'HAKI_JSON_VAULT',
    schemaVersion: typeof record.schemaVersion === 'number' ? record.schemaVersion : 2,
    createdAt: typeof record.exportedAt === 'string' ? record.exportedAt : undefined,
    compressed: false,
  };
}

export async function encryptHakiVault(
  payload: Record<string, unknown>,
  passphrase: string,
  cryptoPort: CryptoPort,
  options: { readonly createdAt?: string; readonly compress?: boolean; readonly verifyRoundTrip?: boolean } = {}
): Promise<HakiEncryptedContainer> {
  const cleanPassphrase = String(passphrase ?? '').trim();
  if (cleanPassphrase.length < HAKI_MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${HAKI_MIN_PASSPHRASE_LENGTH} characters.`);
  }

  const jsonBytes = textEncoder.encode(JSON.stringify(payload));
  let payloadBytes: Uint8Array = jsonBytes;
  let compressed = false;

  if (options.compress !== false && cryptoPort.gzip) {
    try {
      payloadBytes = await cryptoPort.gzip(jsonBytes);
      compressed = true;
    } catch {
      payloadBytes = jsonBytes;
      compressed = false;
    }
  }

  const salt = cryptoPort.randomBytes(HAKI_SALT_BYTES);
  const iv = cryptoPort.randomBytes(HAKI_IV_BYTES);
  const key = await cryptoPort.deriveKeyPbkdf2Sha256(
    textEncoder.encode(cleanPassphrase),
    salt,
    HAKI_KDF_ITERATIONS,
    HAKI_KEY_LENGTH_BITS / 8
  );

  const headerBase = {
    format: HAKI_ENCRYPTED_FORMAT_ID,
    version: HAKI_ENCRYPTED_FORMAT_VERSION,
    appVersion: typeof payload.version === 'string' ? payload.version : '2.0.0',
    schemaVersion: typeof payload.schemaVersion === 'number' ? payload.schemaVersion : 3,
    createdAt: options.createdAt ?? new Date().toISOString(),
    compressed,
    crypto: {
      cipher: HAKI_CIPHER_NAME,
      keyLength: HAKI_KEY_LENGTH_BITS,
      tagLength: HAKI_TAG_LENGTH_BITS,
      iv: cryptoPort.encodeBase64(iv),
      kdf: {
        algorithm: HAKI_KDF_ALGORITHM,
        iterations: HAKI_KDF_ITERATIONS,
        salt: cryptoPort.encodeBase64(salt),
      },
    },
  } as const;

  const aadBytes = textEncoder.encode(buildV1AadString(headerBase));
  const ciphertextWithTag = await cryptoPort.encryptAes256Gcm({
    key,
    iv,
    plaintext: payloadBytes,
    aad: aadBytes,
  });

  const container: HakiEncryptedContainer = {
    ...headerBase,
    ciphertext: cryptoPort.encodeBase64(ciphertextWithTag),
  };

  if (options.verifyRoundTrip !== false) {
    await decryptHakiVault(container, cleanPassphrase, cryptoPort);
  }

  return container;
}

export async function decryptHakiVault(
  rawContainer: string | HakiEncryptedContainer,
  passphrase: string,
  cryptoPort: CryptoPort
): Promise<Record<string, unknown>> {
  const cleanPassphrase = String(passphrase ?? '').trim();
  if (!cleanPassphrase) {
    throw new Error('Passphrase is required to decrypt this .haki backup.');
  }

  let parsed: unknown = rawContainer;
  if (typeof rawContainer === 'string') {
    try {
      parsed = JSON.parse(rawContainer);
    } catch {
      throw new Error('Corrupted .haki backup file (invalid JSON envelope).');
    }
  }

  if (!isEncryptedHakiObject(parsed)) {
    throw new Error('Unsupported or corrupted .haki backup envelope.');
  }

  const cryptoHeader = parsed.crypto;
  if (cryptoHeader.cipher !== HAKI_CIPHER_NAME) {
    throw new Error(`Unsupported .haki cipher: ${String(cryptoHeader.cipher ?? 'unknown')}.`);
  }

  const kdf = cryptoHeader.kdf as unknown as Record<string, unknown> | undefined;
  if (!kdf || typeof kdf !== 'object' || kdf.algorithm !== HAKI_KDF_ALGORITHM) {
    throw new Error(`Unsupported .haki KDF algorithm: ${String(kdf?.algorithm ?? 'unknown')}.`);
  }

  const iterations = kdf.iterations;
  if (
    typeof iterations !== 'number' ||
    !Number.isInteger(iterations) ||
    iterations < HAKI_MIN_KDF_ITERATIONS ||
    iterations > HAKI_MAX_KDF_ITERATIONS
  ) {
    throw new Error(
      `Invalid .haki KDF iteration count (must be an integer between ${HAKI_MIN_KDF_ITERATIONS} and ${HAKI_MAX_KDF_ITERATIONS}).`
    );
  }

  if (typeof kdf.salt !== 'string' || typeof cryptoHeader.iv !== 'string') {
    throw new Error('Corrupted .haki cryptographic parameters.');
  }

  let salt: Uint8Array;
  let iv: Uint8Array;
  let ciphertextWithTag: Uint8Array;
  try {
    salt = cryptoPort.decodeBase64(kdf.salt);
    iv = cryptoPort.decodeBase64(cryptoHeader.iv);
    ciphertextWithTag = cryptoPort.decodeBase64(parsed.ciphertext);
  } catch {
    throw new Error('Corrupted .haki base64 payload.');
  }

  if (iv.length !== HAKI_IV_BYTES) {
    throw new Error(`Invalid .haki IV length (expected ${HAKI_IV_BYTES} bytes).`);
  }
  if (salt.length < HAKI_SALT_BYTES) {
    throw new Error(`Invalid .haki salt length (expected at least ${HAKI_SALT_BYTES} bytes).`);
  }

  const key = await cryptoPort.deriveKeyPbkdf2Sha256(
    textEncoder.encode(cleanPassphrase),
    salt,
    iterations,
    HAKI_KEY_LENGTH_BITS / 8
  );

  const aadBytes = textEncoder.encode(buildV1AadString(parsed));
  let plainBytes: Uint8Array;
  try {
    plainBytes = await cryptoPort.decryptAes256Gcm({
      key,
      iv,
      ciphertextWithTag,
      aad: aadBytes,
    });
  } catch {
    throw new Error('Incorrect passphrase or tampered .haki backup.');
  }

  if (parsed.compressed) {
    if (!cryptoPort.gunzip) {
      throw new Error('Gzip decompression is required to open this compressed .haki backup.');
    }
    plainBytes = await cryptoPort.gunzip(plainBytes);
  }

  const decoded = JSON.parse(textDecoder.decode(plainBytes)) as unknown;
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
    throw new Error('Decrypted .haki payload is not a valid vault object.');
  }
  return decoded as Record<string, unknown>;
}
