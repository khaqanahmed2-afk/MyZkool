/**
 * AES-256-GCM Encryption / Decryption Utility using APP_MASTER_KEY
 * Source of Truth: docs/SPEC.md (Rules 5, 6 & Section 8.3)
 *
 * Security guarantees (Phase I-0 / ISS-005):
 * - Zero hardcoded fallback keys in production or non-test environments.
 * - Strict validation of base64 encoding and 32-byte (256-bit) key length.
 * - Supports versioned ciphertext format (`v2:<keyId>:<iv>:<tag>:<ciphertext>`)
 *   with safe backward-compatible decryption for legacy 3-part `iv:tag:ciphertext`
 *   and key-rotation support via APP_MASTER_KEY_PREVIOUS.
 */

import crypto from 'crypto';

export interface EncryptedPayload {
  version: 'v1' | 'v2';
  keyId: string;
  iv: string; // Hex (12 bytes = 24 hex chars)
  tag: string; // Hex (16 bytes = 32 hex chars)
  ciphertext: string; // Hex
  packed: string; // v2:keyId:iv:tag:ciphertext
}

let ephemeralTestKey: Buffer | null = null;

function decodeAndValidateMasterKey(rawBase64: string, label: string): Buffer {
  const trimmed = rawBase64.trim();
  if (!trimmed || !/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
    throw new Error(`${label} must be a valid base64-encoded 32-byte key.`);
  }
  const keyBuf = Buffer.from(trimmed, 'base64');
  if (keyBuf.length !== 32) {
    throw new Error(`${label} must decode to exactly 32 bytes for AES-256-GCM (got ${keyBuf.length} bytes).`);
  }
  return keyBuf;
}

export function getActiveKeyId(): string {
  return (process.env.APP_MASTER_KEY_ID || 'k1').trim() || 'k1';
}

/**
 * Retrieves and validates the 32-byte key buffer from APP_MASTER_KEY (base64 encoded).
 * Fails closed outside isolated NODE_ENV=test when APP_MASTER_KEY is missing or malformed.
 */
export function getMasterKey(): Buffer {
  const envKey = process.env.APP_MASTER_KEY;
  if (envKey && envKey.trim().length > 0) {
    return decodeAndValidateMasterKey(envKey, 'APP_MASTER_KEY');
  }

  if (process.env.NODE_ENV === 'test' && process.env.VERCEL !== '1') {
    if (!ephemeralTestKey) {
      ephemeralTestKey = crypto.randomBytes(32);
    }
    return ephemeralTestKey;
  }

  throw new Error(
    'FATAL SECURITY ERROR: APP_MASTER_KEY is not configured. Define a base64-encoded 32-byte key in APP_MASTER_KEY.'
  );
}

/**
 * Optional previous master key for zero-downtime key rotation reads.
 */
export function getPreviousMasterKey(): Buffer | null {
  const prevKey = process.env.APP_MASTER_KEY_PREVIOUS;
  if (!prevKey || !prevKey.trim()) {
    return null;
  }
  return decodeAndValidateMasterKey(prevKey, 'APP_MASTER_KEY_PREVIOUS');
}

/**
 * Validates required encryption/hashing secrets at server startup.
 * Throws immediately in production if required secret configuration is invalid or missing.
 */
export function assertProductionEncryptionConfig(): void {
  if (process.env.NODE_ENV !== 'production') {
    return;
  }
  getMasterKey();
  getAnalyticsHashSecret();
}

/**
 * Returns dedicated server-side analytics hashing secret (separated from raw encryption key).
 */
export function getAnalyticsHashSecret(): Buffer {
  const dedicated = process.env.ANALYTICS_HASH_SECRET?.trim();
  if (dedicated) {
    if (dedicated.length < 16) {
      throw new Error('ANALYTICS_HASH_SECRET must be at least 16 characters.');
    }
    return Buffer.from(dedicated, 'utf8');
  }

  // Derive a domain-separated HMAC key from APP_MASTER_KEY if ANALYTICS_HASH_SECRET is not set separately
  const envKey = process.env.APP_MASTER_KEY?.trim();
  if (envKey) {
    const masterKey = decodeAndValidateMasterKey(envKey, 'APP_MASTER_KEY');
    return crypto
      .createHmac('sha256', masterKey)
      .update('myzkool-analytics-hash-domain-v1')
      .digest();
  }

  if (process.env.NODE_ENV === 'test' && process.env.VERCEL !== '1') {
    return crypto
      .createHmac('sha256', getMasterKey())
      .update('myzkool-analytics-hash-domain-v1')
      .digest();
  }

  throw new Error(
    'FATAL SECURITY ERROR: ANALYTICS_HASH_SECRET or APP_MASTER_KEY must be configured.'
  );
}

/**
 * Encrypts a plaintext string with AES-256-GCM using APP_MASTER_KEY (or customKey).
 */
export function encrypt(plaintext: string, customKey?: Buffer, keyId: string = getActiveKeyId()): EncryptedPayload {
  if (typeof plaintext !== 'string') {
    throw new TypeError('Plaintext must be a string');
  }

  const key = customKey || getMasterKey();
  if (key.length !== 32) {
    throw new Error('AES-256-GCM requires a 32-byte key.');
  }

  const iv = crypto.randomBytes(12); // Standard 12-byte IV for AES-GCM
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  const ciphertextBuf = Buffer.concat([
    cipher.update(Buffer.from(plaintext, 'utf8')),
    cipher.final(),
  ]);

  const tag = cipher.getAuthTag();

  const ivHex = iv.toString('hex');
  const tagHex = tag.toString('hex');
  const cipherHex = ciphertextBuf.toString('hex');
  const safeKeyId = (keyId || 'k1').replace(/[^a-zA-Z0-9_-]/g, '');
  const packed = `v2:${safeKeyId}:${ivHex}:${tagHex}:${cipherHex}`;

  return {
    version: 'v2',
    keyId: safeKeyId,
    iv: ivHex,
    tag: tagHex,
    ciphertext: cipherHex,
    packed,
  };
}

function decryptWithKey(ivHex: string, tagHex: string, cipherHex: string, key: Buffer): string {
  if (!/^[0-9a-fA-F]{24}$/.test(ivHex)) {
    throw new Error('Invalid encrypted payload IV.');
  }
  if (!/^[0-9a-fA-F]{32}$/.test(tagHex)) {
    throw new Error('Invalid encrypted payload authentication tag.');
  }
  if (cipherHex.length > 0 && !/^[0-9a-fA-F]+$/.test(cipherHex)) {
    throw new Error('Invalid encrypted payload ciphertext.');
  }

  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const ciphertext = Buffer.from(cipherHex, 'hex');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);

  const decryptedBuf = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return decryptedBuf.toString('utf8');
}

/**
 * Decrypts a versioned (v2:keyId:iv:tag:ciphertext) or legacy (iv:tag:ciphertext)
 * encrypted payload with AES-256-GCM. Supports fallback to APP_MASTER_KEY_PREVIOUS
 * during controlled key rotation. Never exposes key material on error.
 */
export function decrypt(
  input: string | { iv: string; tag: string; ciphertext: string },
  customKey?: Buffer
): string {
  let ivHex: string;
  let tagHex: string;
  let cipherHex: string;

  if (typeof input === 'string') {
    const parts = input.split(':');
    if (parts.length === 5 && parts[0] === 'v2') {
      [, , ivHex, tagHex, cipherHex] = parts;
    } else if (parts.length === 3) {
      // Legacy unversioned format: iv:tag:ciphertext
      [ivHex, tagHex, cipherHex] = parts;
    } else {
      throw new Error('Invalid packed encryption format.');
    }
  } else if (input && typeof input === 'object') {
    ivHex = input.iv;
    tagHex = input.tag;
    cipherHex = input.ciphertext;
  } else {
    throw new Error('Invalid encryption input.');
  }

  const primaryKey = customKey || getMasterKey();
  try {
    return decryptWithKey(ivHex, tagHex, cipherHex, primaryKey);
  } catch (primaryErr) {
    if (!customKey) {
      const prevKey = getPreviousMasterKey();
      if (prevKey) {
        try {
          return decryptWithKey(ivHex, tagHex, cipherHex, prevKey);
        } catch {
          // Fall through to safe generic error
        }
      }
    }
    throw new Error('Decryption failed: invalid ciphertext, authentication tag, or key.');
  }
}

/**
 * Re-encrypts a legacy or previous-key payload under the active APP_MASTER_KEY (v2).
 */
export function rotateCiphertext(
  packedInput: string,
  oldKey?: Buffer,
  newKey?: Buffer
): EncryptedPayload {
  const plaintext = decrypt(packedInput, oldKey);
  return encrypt(plaintext, newKey);
}
