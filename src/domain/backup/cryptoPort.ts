/**
 * HAKIV2 Backup CryptoPort — Pure TypeScript Interface
 *
 * Byte-compatible with legacy HAKI v1 `.haki` wire format:
 * - KDF: PBKDF2-HMAC-SHA-256 (100,000 iterations, 16-byte salt -> 32-byte key)
 * - Cipher: AES-256-GCM (12-byte IV, 128-bit / 16-byte tag appended to ciphertext)
 * - Compression: optional gzip before encryption
 * - AAD: exact key-ordered JSON string (matching tests/parity/backend-fixtures/backupCrypto.js:73-87)
 */

export interface CryptoPort {
  randomBytes(length: number): Uint8Array;
  deriveKeyPbkdf2Sha256(
    passphraseUtf8: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    keyLengthBytes: number
  ): Promise<Uint8Array>;
  encryptAes256Gcm(params: {
    readonly key: Uint8Array;
    readonly iv: Uint8Array;
    readonly plaintext: Uint8Array;
    readonly aad: Uint8Array;
  }): Promise<Uint8Array>; // returns rawCiphertext || 16-byte authTag
  decryptAes256Gcm(params: {
    readonly key: Uint8Array;
    readonly iv: Uint8Array;
    readonly ciphertextWithTag: Uint8Array;
    readonly aad: Uint8Array;
  }): Promise<Uint8Array>;
  gzip?(data: Uint8Array): Promise<Uint8Array>;
  gunzip?(data: Uint8Array): Promise<Uint8Array>;
  encodeBase64(bytes: Uint8Array): string;
  decodeBase64(base64: string): Uint8Array;
}
