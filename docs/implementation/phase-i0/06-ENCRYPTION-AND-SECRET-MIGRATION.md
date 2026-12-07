# Phase I-0: Encryption & Secret Management Report (`ISS-005`)

## 1. Key Derivation & Validation (`src/utils/encryption.ts`)

- **Removed Fallback Key:** Eliminated `DEV_FALLBACK_KEY_BASE64` and all hardcoded fallback master keys.
- **Strict Validation:** `parseBase64Key32()` rejects missing, invalid-base64, or non-32-byte keys with explicit startup/runtime errors.
- **Fail-Closed Startup Guard:** `createApiApp()` invokes `assertProductionEncryptionConfig()` in non-test environments (`NODE_ENV !== "test"`), terminating startup immediately if `APP_MASTER_KEY` is missing or invalid rather than operating with insecure defaults.

---

## 2. Versioned Ciphertext & Dual-Key Rotation

- **New Ciphertext Format:** `v2:<keyId>:<iv_b64>:<authTag_b64>:<ciphertext_b64>` using AES-256-GCM with 12-byte random IV and 16-byte authentication tag, where `keyId` is the first 8 hex characters of SHA-256(`key`).
- **Backward Compatibility:** `decryptText()` seamlessly decrypts legacy 3-part AES-256-GCM ciphertexts (`<iv>:<tag>:<ciphertext>`) alongside `v2:` payloads.
- **Zero-Downtime Key Rotation:**
  1. Set `APP_MASTER_KEY_PREVIOUS` to the retiring 32-byte base64 key and `APP_MASTER_KEY` to the new 32-byte base64 key.
  2. New writes encrypt with `APP_MASTER_KEY` (`v2:<newKeyId>:...`); reads fall back to `APP_MASTER_KEY_PREVIOUS` when `keyId` or decryption requires the previous key.
  3. Batch re-encryption can use `rotateCiphertext(payload)` from `src/utils/encryption.ts`.
  4. Remove `APP_MASTER_KEY_PREVIOUS` after re-encryption completes.

---

## 3. Domain-Separated Derived Secrets & Field Guards

- **Analytics Hashing (`src/services/websiteBackendService.ts`):** Replaced static salt `"myzkool-analytics-salt"` with HMAC-SHA256 keyed by `getAnalyticsHashSecret()` (`ANALYTICS_HASH_SECRET` or domain-separated HMAC of `APP_MASTER_KEY`). Fails closed in non-test runtimes if neither secret is configured.
- **OTP Hashing (`src/services/auth/otpService.ts`):** Uses dedicated `OTP_SALT` or domain-separated HMAC of `APP_MASTER_KEY`; throws in production (`NODE_ENV === "production"`) if unconfigured.
- **Client/Server Sensitive Crypto (`src/utils/sensitiveCrypto.ts`):** Preserves browser client encryption compatibility where applicable while throwing a fatal guard if invoked on a production Node server (`typeof window === "undefined" && NODE_ENV === "production"`) without a dedicated encryption key.
