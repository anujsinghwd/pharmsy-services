import crypto from 'node:crypto';
import { env } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';

function getEncryptionKey(): Buffer {
  const rawSecret = env.INTEGRATION_ENCRYPTION_KEY ?? env.JWT_SECRET;
  return crypto.createHash('sha256').update(`meddesk-integration:${rawSecret}`).digest();
}

export function encryptJson(payload: unknown): string {
  const iv = crypto.randomBytes(12);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptJson<T>(ciphertext: string): T {
  const [ivB64, tagB64, dataB64, extra] = ciphertext.split('.');
  if (!ivB64 || !tagB64 || !dataB64 || extra !== undefined) {
    throw new Error('Malformed encrypted credential payload');
  }
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted) as T;
}

export function maskSecretValue(value: string | undefined | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length <= 4) return '••••';
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

// ---- Domain-separated PII (Aadhaar) encryption & blind indexing ----

function getPiiRawSecret(): string {
  return env.PII_ENCRYPTION_KEY ?? env.INTEGRATION_ENCRYPTION_KEY ?? env.JWT_SECRET;
}

function getAadhaarEncryptionKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update(`meddesk-customer-aadhaar:${getPiiRawSecret()}`)
    .digest();
}

function getAadhaarIndexKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update(`meddesk-aadhaar-index:${getPiiRawSecret()}`)
    .digest();
}

export function normalizeAadhaar(raw: string): string {
  return raw.replace(/[\s-]+/g, '').trim();
}

export function encryptAadhaar(rawAadhaar: string): string {
  const digits = normalizeAadhaar(rawAadhaar);
  const iv = crypto.randomBytes(12);
  const key = getAadhaarEncryptionKey();
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(digits, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptAadhaar(ciphertext: string): string {
  const payload = ciphertext.startsWith('v1:') ? ciphertext.slice(3) : ciphertext;
  const [ivB64, tagB64, dataB64, extra] = payload.split('.');
  if (!ivB64 || !tagB64 || !dataB64 || extra !== undefined) {
    throw new Error('Malformed encrypted Aadhaar payload');
  }
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');
  const key = getAadhaarEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

/**
 * Tenant-scoped HMAC-SHA256 blind index so Aadhaar can be matched within a pharmacy
 * without storing plaintext or leaking cross-tenant correlations.
 */
export function hashAadhaarForTenant(pharmacyId: string, rawAadhaar: string): string {
  const digits = normalizeAadhaar(rawAadhaar);
  return crypto
    .createHmac('sha256', getAadhaarIndexKey())
    .update(`${pharmacyId}:${digits}`)
    .digest('hex');
}

export function maskAadhaarLast4(last4: string | null | undefined): string | null {
  if (!last4) return null;
  const trimmed = last4.trim();
  if (trimmed.length !== 4) return null;
  return `XXXX-XXXX-${trimmed}`;
}
