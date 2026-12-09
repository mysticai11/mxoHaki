import type { CryptoPort } from '../domain/backup/cryptoPort';

function getSubtleCrypto(): SubtleCrypto | null {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c?.subtle) return null;
  return c.subtle;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function encodeBase64(bytes: Uint8Array): string {
  if (typeof globalThis.btoa === 'function') {
    let bin = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return globalThis.btoa(bin);
  }
  return Buffer.from(bytes).toString('base64');
}

function decodeBase64(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (typeof globalThis.atob === 'function') {
    const bin = globalThis.atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

async function streamTransform(
  data: Uint8Array,
  format: 'gzip',
  direction: 'compress' | 'decompress'
): Promise<Uint8Array> {
  const Ctor =
    direction === 'compress'
      ? (globalThis as { CompressionStream?: new (fmt: string) => TransformStream<Uint8Array, Uint8Array> })
          .CompressionStream
      : (globalThis as { DecompressionStream?: new (fmt: string) => TransformStream<Uint8Array, Uint8Array> })
          .DecompressionStream;
  if (!Ctor) {
    throw new Error(`Browser ${direction} stream unavailable.`);
  }
  const stream = new Ctor(format);
  const writer = stream.writable.getWriter();
  await writer.write(new Uint8Array(toArrayBuffer(data)));
  await writer.close();

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (let result = await reader.read(); !result.done; result = await reader.read()) {
    if (result.value) {
      chunks.push(result.value);
      total += result.value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export function isWebCryptoSupported(): boolean {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  return Boolean(c?.subtle && typeof c.getRandomValues === 'function');
}

export const webCryptoAdapter: CryptoPort = {
  randomBytes(length: number): Uint8Array {
    const out = new Uint8Array(length);
    const c = (globalThis as { crypto?: Crypto }).crypto;
    if (!c?.getRandomValues) {
      throw new Error('Secure random generator unavailable in this runtime.');
    }
    c.getRandomValues(out);
    return out;
  },

  async deriveKeyPbkdf2Sha256(
    passphraseUtf8: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    keyLengthBytes: number
  ): Promise<Uint8Array> {
    const subtle = getSubtleCrypto();
    if (!subtle) {
      throw new Error('WebCrypto SubtleCrypto unavailable in this environment.');
    }
    const baseKey = await subtle.importKey(
      'raw',
      toArrayBuffer(passphraseUtf8),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt: toArrayBuffer(salt),
        iterations,
      },
      baseKey,
      keyLengthBytes * 8
    );
    return new Uint8Array(bits);
  },

  async encryptAes256Gcm({ key, iv, plaintext, aad }): Promise<Uint8Array> {
    const subtle = getSubtleCrypto();
    if (!subtle) throw new Error('WebCrypto SubtleCrypto unavailable.');
    const aesKey = await subtle.importKey('raw', toArrayBuffer(key), { name: 'AES-GCM' }, false, ['encrypt']);
    const cipherBuf = await subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aad),
        tagLength: 128,
      },
      aesKey,
      toArrayBuffer(plaintext)
    );
    return new Uint8Array(cipherBuf);
  },

  async decryptAes256Gcm({ key, iv, ciphertextWithTag, aad }): Promise<Uint8Array> {
    const subtle = getSubtleCrypto();
    if (!subtle) throw new Error('WebCrypto SubtleCrypto unavailable.');
    const aesKey = await subtle.importKey('raw', toArrayBuffer(key), { name: 'AES-GCM' }, false, ['decrypt']);
    const plainBuf = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aad),
        tagLength: 128,
      },
      aesKey,
      toArrayBuffer(ciphertextWithTag)
    );
    return new Uint8Array(plainBuf);
  },

  gzip(data: Uint8Array): Promise<Uint8Array> {
    return streamTransform(data, 'gzip', 'compress');
  },

  gunzip(data: Uint8Array): Promise<Uint8Array> {
    return streamTransform(data, 'gzip', 'decompress');
  },

  encodeBase64,
  decodeBase64,
};
