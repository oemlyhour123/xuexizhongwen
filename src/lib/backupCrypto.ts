/**
 * Passphrase-based encryption for backup files.
 * Format: JSON envelope with PBKDF2-SHA256 derived key + AES-256-GCM ciphertext.
 * Uses WebCrypto (browser + Node 20+ globalThis.crypto.subtle).
 */

export const ENCRYPTED_BACKUP_FORMAT = 'zhongwen5-encrypted-backup';
export const ENCRYPTED_BACKUP_VERSION = 1;
export const PBKDF2_ITERATIONS = 150_000;

export interface EncryptedBackupEnvelope {
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  version: number;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  salt: string;
  iv: string;
  ciphertext: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto is not available in this environment.');
  }
  return subtle;
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const subtle = getSubtle();
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function isEncryptedBackup(rawText: string): boolean {
  try {
    const parsed = JSON.parse(rawText) as Partial<EncryptedBackupEnvelope>;
    return (
      parsed?.format === ENCRYPTED_BACKUP_FORMAT &&
      typeof parsed.ciphertext === 'string' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.iv === 'string'
    );
  } catch {
    return false;
  }
}

export async function encryptBackupText(plainText: string, passphrase: string): Promise<string> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Use a passphrase of at least 4 characters for encryption.');
  }
  const subtle = getSubtle();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS);
  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    new TextEncoder().encode(plainText)
  );
  const envelope: EncryptedBackupEnvelope = {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: ENCRYPTED_BACKUP_VERSION,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    cipher: 'AES-256-GCM',
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
  return JSON.stringify(envelope, null, 2);
}

export async function decryptBackupText(envelopeText: string, passphrase: string): Promise<string> {
  if (!passphrase) {
    throw new Error('Enter the backup passphrase to decrypt this file.');
  }
  let parsed: Partial<EncryptedBackupEnvelope>;
  try {
    parsed = JSON.parse(envelopeText) as Partial<EncryptedBackupEnvelope>;
  } catch {
    throw new Error('Encrypted backup is not valid JSON.');
  }
  if (
    parsed.format !== ENCRYPTED_BACKUP_FORMAT ||
    typeof parsed.ciphertext !== 'string' ||
    typeof parsed.salt !== 'string' ||
    typeof parsed.iv !== 'string'
  ) {
    throw new Error('Not a Zhongwen 5 encrypted backup file.');
  }
  const iterations =
    typeof parsed.iterations === 'number' && parsed.iterations >= 10_000
      ? Math.min(parsed.iterations, 1_000_000)
      : PBKDF2_ITERATIONS;
  try {
    const subtle = getSubtle();
    const salt = fromBase64(parsed.salt);
    const iv = fromBase64(parsed.iv);
    const key = await deriveKey(passphrase, salt, iterations);
    const plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      fromBase64(parsed.ciphertext) as unknown as BufferSource
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error('Wrong passphrase or corrupted encrypted backup.');
  }
}
