# Stage F — Encryption, Compatibility & Bundle Secret Inspection Report

## 1. Server Encryption & Rotation Verification (`src/utils/encryption.ts`)

| Scenario Verified (`test-encryption-app-master-key.ts` & `test-phase-i0-security-hardening.ts` D4) | Observed Result |
|---|---|
| Zero hardcoded fallback `APP_MASTER_KEY` literals in `src/utils/encryption.ts` | **PASS** |
| `NODE_ENV=production` missing/invalid `APP_MASTER_KEY` fails startup (`assertProductionEncryptionConfig`) | **PASS** (verified both unit & standalone `dist/server.cjs` abort before binding port) |
| Strict base64 & 32-byte key validation rejects short/malformed keys | **PASS** |
| Current `v2:<keyId>:<iv>:<tag>:<ciphertext>` AES-256-GCM encrypt & decrypt | **PASS** |
| Legacy 3-part AES-256-GCM ciphertext (`<iv>:<tag>:<ciphertext>`) backward-compatible decrypt | **PASS** |
| Previous-key decryption via `APP_MASTER_KEY_PREVIOUS` + `rotateCiphertext()` re-encryption to active `v2:` | **PASS** |
| Analytics IP HMAC fails closed in production if neither `ANALYTICS_HASH_SECRET` nor `APP_MASTER_KEY` is configured | **PASS** |

---

## 2. Production Frontend Bundle Secret Inspection (`Stage F3`)

Built production bundle cleanly via `npm run build` and scanned all `dist/assets/*.js` files (`278` chunks) for private/server secret names or key material (`APP_MASTER_KEY`, `APP_MASTER_KEY_PREVIOUS`, `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `OTP_SALT`, `ANALYTICS_HASH_SECRET`, `myzkool-32-byte`, `rzp_live_`, `rzp_test_`):

- **Server-Only Secrets (`APP_MASTER_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `OTP_SALT`, `ANALYTICS_HASH_SECRET`):** **Zero secret values** embedded in any frontend chunk.
- **Razorpay Test Key Cleanup (`razorpayService.ts`):** Removed the stale hardcoded fallback `"rzp_test_ToShb8lw8bsnC2"` from `src/services/razorpayService.ts`; Checkout now strictly resolves the public `key_id` from server `/api/create-order` response or `VITE_RAZORPAY_KEY_ID`.
- **Tracked Technical Debt Note (`src/utils/sensitiveCrypto.ts`):**
  - `studentService.ts:92` and `TransportStaffPage.tsx:27` import `sensitiveCrypto.ts` into the browser bundle (causing `dist/assets/HrPageHeader-*.js` to contain `resolveAesKey()`'s browser fallback string `"myzkool-aadhaar-master-key-32b!!"` and env key lookup strings `"AADHAAR_ENCRYPTION_KEY"` / `"APP_MASTER_KEY"`, though no actual server env secret value is injected by Vite).
  - Server-side `NODE_ENV=production` executions of `sensitiveCrypto.ts` **throw fatally** if `AADHAAR_ENCRYPTION_KEY` / `APP_MASTER_KEY` is absent.
  - Eliminating client-side Aadhaar cryptography completely requires moving Students & Transport writes behind Express `/api/*` (scheduled in Phase I-2), preserving existing encrypted student records without breaking client Aadhaar reveal until that migration lands.
- **Production Rollout Requirement (`Stage F2`):** Compatibility with real production encrypted records cannot be tested offline; production deployment requires setting `APP_MASTER_KEY` (and `APP_MASTER_KEY_PREVIOUS` if rotating an existing key).
