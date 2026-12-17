export interface EncryptedEnvelope {
  format: 'thadam-encrypted-v1';
  alg: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
}

const PBKDF2_ITERATIONS = 150_000;

function getSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('Web Crypto API is required for local encryption.');
  }
  return c.subtle;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const subtle = getSubtle();
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    {name: 'AES-GCM', length: 256},
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptBackupPayload(plaintext: string, passphrase: string): Promise<EncryptedEnvelope> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters.');
  }
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS);
  const enc = new TextEncoder();
  const cipherBuffer = await getSubtle().encrypt(
    {name: 'AES-GCM', iv: iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer},
    key,
    enc.encode(plaintext)
  );
  return {
    format: 'thadam-encrypted-v1',
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    ciphertextB64: toBase64(new Uint8Array(cipherBuffer)),
  };
}

export async function decryptBackupPayload(envelope: EncryptedEnvelope, passphrase: string): Promise<string> {
  if (envelope.format !== 'thadam-encrypted-v1' || envelope.alg !== 'AES-256-GCM') {
    throw new Error('Unsupported backup format.');
  }
  const salt = fromBase64(envelope.saltB64);
  const iv = fromBase64(envelope.ivB64);
  const ciphertext = fromBase64(envelope.ciphertextB64);
  const key = await deriveAesKey(passphrase, salt, envelope.iterations || PBKDF2_ITERATIONS);
  try {
    const plainBuffer = await getSubtle().decrypt(
      {name: 'AES-GCM', iv: iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer},
      key,
      ciphertext.buffer.slice(ciphertext.byteOffset, ciphertext.byteOffset + ciphertext.byteLength) as ArrayBuffer
    );
    return new TextDecoder().decode(plainBuffer);
  } catch {
    throw new Error('Wrong passphrase or corrupted backup file.');
  }
}

export async function hashPin(pin: string, existingSaltB64?: string): Promise<{hashB64: string; saltB64: string}> {
  const salt = existingSaltB64 ? fromBase64(existingSaltB64) : randomBytes(16);
  const subtle = getSubtle();
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return {
    hashB64: toBase64(new Uint8Array(bits)),
    saltB64: toBase64(salt),
  };
}

export async function verifyPin(pin: string, expectedHashB64: string, saltB64: string): Promise<boolean> {
  const {hashB64} = await hashPin(pin, saltB64);
  if (hashB64.length !== expectedHashB64.length) return false;
  let diff = 0;
  for (let i = 0; i < hashB64.length; i++) {
    diff |= hashB64.charCodeAt(i) ^ expectedHashB64.charCodeAt(i);
  }
  return diff === 0;
}
