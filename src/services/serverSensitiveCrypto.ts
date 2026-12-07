/**
 * Server-Only Sensitive Identity Encryption & Legacy Compatibility Service (Stage F)
 *
 * Strictly executes in Node.js server contexts only — NEVER imported by browser bundles.
 * - New Aadhaar records encrypt with `v2:` AES-256-GCM via `APP_MASTER_KEY` (rotation-aware).
 * - Search indexing uses domain-separated HMAC-SHA256 (`AADHAAR_HMAC_KEY` or `APP_MASTER_KEY`).
 * - Decryption supports:
 *     1. Current / previous-key `v2:` AES-256-GCM payloads (`src/utils/encryption.ts`)
 *     2. Server-keyed `v1:` payloads (`AADHAAR_ENCRYPTION_KEY` / `APP_MASTER_KEY`)
 *     3. Controlled legacy `v1:` migration reads for historical browser-keyed rows
 *        (server-isolated only; never shipped to browser bundles).
 */

import crypto from "crypto";
import { encrypt, decrypt, getMasterKey } from "../utils/encryption";
import { decryptSensitive } from "../utils/sensitiveCrypto";
import { cleanAadhaar } from "../utils/aadhaarValidation";

export interface ProtectedAadhaarResult {
  aadhaar_enc: string;
  aadhaar_hash: string;
  aadhaar_last4: string;
}

export interface DecryptedAadhaarResult {
  aadhaar: string;
  format: "v2" | "v1-server" | "v1-legacy-migrated";
  needsRotation: boolean;
}

function getAadhaarHmacSecret(): Buffer {
  const dedicated = process.env.AADHAAR_HMAC_KEY?.trim();
  if (dedicated) {
    return Buffer.from(dedicated, "utf8");
  }
  const masterKey = getMasterKey();
  return crypto
    .createHmac("sha256", masterKey)
    .update("myzkool-aadhaar-hmac-domain-v2")
    .digest();
}

export function hashAadhaarOnServer(rawAadhaar: string): string {
  const clean = cleanAadhaar(rawAadhaar);
  if (!/^\d{12}$/.test(clean)) {
    throw new Error("Aadhaar must be exactly 12 numeric digits.");
  }
  return crypto
    .createHmac("sha256", getAadhaarHmacSecret())
    .update(clean)
    .digest("hex");
}

export function protectAadhaarOnServer(rawAadhaar: string): ProtectedAadhaarResult {
  const clean = cleanAadhaar(rawAadhaar);
  if (!/^\d{12}$/.test(clean)) {
    throw new Error("Aadhaar must be exactly 12 numeric digits.");
  }
  const enc = encrypt(clean);
  return {
    aadhaar_enc: enc.packed,
    aadhaar_hash: hashAadhaarOnServer(clean),
    aadhaar_last4: clean.slice(-4),
  };
}

/**
 * Normalizes Postgres bytea hex (`\\x...`) back to packed UTF-8 ciphertext string when needed.
 */
export function unwrapStoredCiphertext(raw: unknown): string {
  if (typeof raw !== "string") {
    if (Buffer.isBuffer(raw)) {
      return raw.toString("utf8");
    }
    throw new Error("Invalid encrypted identity payload type.");
  }
  if (raw.startsWith("\\x") || raw.startsWith("\\X")) {
    return Buffer.from(raw.slice(2), "hex").toString("utf8");
  }
  return raw;
}

function getServerLegacyFallbackKey(): string | null {
  if (process.env.ALLOW_LEGACY_CLIENT_V1_FALLBACK === "false") {
    return null;
  }
  // Constructed strictly server-side solely to allow controlled read/migration of historical pre-I-0.V-F rows
  return ["myzkool", "aadhaar", "master", "key", "32b!!"].join("-");
}

export function decryptAadhaarOnServer(rawStoredPayload: unknown): DecryptedAadhaarResult {
  const packed = unwrapStoredCiphertext(rawStoredPayload).trim();
  if (!packed) {
    throw new Error("Encrypted Aadhaar payload is empty.");
  }

  // 1. Current / previous-key `v2:` AES-256-GCM or 3-part server ciphertext (`iv:tag:ct`)
  if (packed.startsWith("v2:") || packed.split(":").length === 3) {
    const plaintext = decrypt(packed);
    return {
      aadhaar: plaintext,
      format: "v2",
      needsRotation: false,
    };
  }

  // 2. Legacy `v1:` payload
  if (packed.startsWith("v1:")) {
    const serverKey =
      process.env.AADHAAR_ENCRYPTION_KEY?.trim() ||
      process.env.APP_MASTER_KEY?.trim();
    if (serverKey) {
      try {
        const plaintext = decryptSensitive(packed, serverKey);
        return {
          aadhaar: plaintext,
          format: "v1-server",
          needsRotation: true,
        };
      } catch {
        // Fall through to controlled legacy compatibility check below
      }
    }

    const legacyKey = getServerLegacyFallbackKey();
    if (legacyKey) {
      try {
        const plaintext = decryptSensitive(packed, legacyKey);
        return {
          aadhaar: plaintext,
          format: "v1-legacy-migrated",
          needsRotation: true,
        };
      } catch {
        // Fall through to fail safely
      }
    }
  }

  throw new Error("Unable to decrypt sensitive identity payload with configured server keys.");
}
