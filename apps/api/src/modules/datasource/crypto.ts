import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import { CIPHERTEXT_PREFIX, DatasourceError, PASSWORD_MASK } from './types.js';

const KEY_ENV = 'DATASOURCE_ENCRYPTION_KEY';
const KEY_FILE_ENV = 'DATASOURCE_ENCRYPTION_KEY_FILE';
const GCM_IV_LENGTH = 12;
const GCM_TAG_LENGTH = 16;
const KEY_LENGTH = 32;

let cachedKey: Buffer | null | undefined;

function decodeKeyMaterial(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }

  try {
    const fromBase64 = Buffer.from(trimmed, 'base64');
    if (fromBase64.length === KEY_LENGTH) {
      return fromBase64;
    }
  } catch {
    // fall through
  }

  throw new DatasourceError(
    'DATASOURCE_ENCRYPTION_KEY must be 64 hex chars or base64 for 32 bytes.',
    503,
    'MISSING_KEY',
  );
}

export async function resolveDatasourceKey(): Promise<Buffer> {
  if (cachedKey !== undefined) {
    if (!cachedKey) {
      throw new DatasourceError(
        'Datasource encryption key is not configured.',
        503,
        'MISSING_KEY',
      );
    }
    return cachedKey;
  }

  const filePath = process.env[KEY_FILE_ENV]?.trim();
  if (filePath) {
    try {
      const fileContents = await fs.readFile(filePath, 'utf8');
      cachedKey = decodeKeyMaterial(fileContents);
      return cachedKey;
    } catch (error) {
      if (error instanceof DatasourceError) {
        throw error;
      }
      cachedKey = null;
      throw new DatasourceError(
        'Failed to read DATASOURCE_ENCRYPTION_KEY_FILE.',
        503,
        'MISSING_KEY',
      );
    }
  }

  const envValue = process.env[KEY_ENV]?.trim();
  if (!envValue) {
    cachedKey = null;
    throw new DatasourceError(
      'Datasource encryption key is not configured.',
      503,
      'MISSING_KEY',
    );
  }

  cachedKey = decodeKeyMaterial(envValue);
  return cachedKey;
}

/** Test-only: clear cached key resolution. */
export function resetDatasourceKeyCache(): void {
  cachedKey = undefined;
}

export function isEncryptedCredential(value: string): boolean {
  return typeof value === 'string' && value.startsWith(CIPHERTEXT_PREFIX);
}

export function assertEncryptedCredential(value: string, field: string): void {
  if (!isEncryptedCredential(value)) {
    throw new DatasourceError(
      `${field} must be stored encrypted; refusing plaintext.`,
      500,
      'PLAINTEXT_CREDENTIAL',
    );
  }
}

export async function encryptCredential(plaintext: string): Promise<string> {
  const key = await resolveDatasourceKey();
  const iv = crypto.randomBytes(GCM_IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    'v1',
    iv.toString('base64url'),
    tag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}

export async function decryptCredential(ciphertext: string): Promise<string> {
  if (!isEncryptedCredential(ciphertext)) {
    throw new DatasourceError('Credential ciphertext is invalid.', 500, 'DECRYPT_FAILED');
  }

  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new DatasourceError('Unsupported credential ciphertext format.', 500, 'DECRYPT_FAILED');
  }

  const key = await resolveDatasourceKey();
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const data = Buffer.from(parts[3], 'base64url');
    if (iv.length !== GCM_IV_LENGTH || tag.length !== GCM_TAG_LENGTH) {
      throw new Error('invalid iv/tag length');
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    throw new DatasourceError('Failed to decrypt credential.', 500, 'DECRYPT_FAILED');
  }
}

export function isPasswordUnchanged(value: string | undefined | null): boolean {
  if (value == null) {
    return true;
  }
  /** Empty means "keep existing" on update. Typed `******` is a real new password. */
  return String(value).trim() === '';
}

/**
 * Strip credential-like substrings from messages before logging or returning to clients.
 */
export function redactSecrets(message: string): string {
  if (!message) {
    return message;
  }

  return message
    .replace(/(password\s*[=:]\s*)([^\s,;]+)/gi, `$1${PASSWORD_MASK}`)
    .replace(/(pwd\s*[=:]\s*)([^\s,;]+)/gi, `$1${PASSWORD_MASK}`)
    .replace(/(passwd\s*[=:]\s*)([^\s,;]+)/gi, `$1${PASSWORD_MASK}`)
    .replace(/(secret\s*[=:]\s*)([^\s,;]+)/gi, `$1${PASSWORD_MASK}`)
    .replace(/(token\s*[=:]\s*)([^\s,;]+)/gi, `$1${PASSWORD_MASK}`)
    .replace(/(:\/\/[^:/@]+:)([^@/]+)(@)/g, `$1${PASSWORD_MASK}$3`)
    .replace(new RegExp(`${CIPHERTEXT_PREFIX}[A-Za-z0-9_\\-:]{8,}`, 'g'), `${CIPHERTEXT_PREFIX}***`);
}
