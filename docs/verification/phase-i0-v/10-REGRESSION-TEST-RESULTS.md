# Stage I — Regression Test Results & Evidence Classification

## 1. Build, Lint & Security Baseline Comparison

| Check | Pre-I-0.V Baseline | Phase I-0.V Final Result | Delta / Status |
|---|---|---|---|
| `npm run build` | `PASS` (exit 0) | `PASS` (exit 0; `dist/` + 12 prerendered routes + `dist/server.cjs`) | **PASS** (0 case warnings) |
| `npx tsc --noEmit` | 46 errors across 9 files | 46 errors across same baseline files | **PASS (0 newly introduced errors)** |
| `npm audit --json` | 15 vulns (`0` crit, `7` high, `8` mod) | 15 vulns (`0` crit, `7` high, `8` mod) | **RECORDED** (no new vulns; deferred to Phase I-1) |
| `tests/test-phase-i0-security-hardening.ts` | 51 passed, 0 failed | **62 passed, 0 failed** (Groups D1–D8) | **PASS** (+11 I-0.V tests) |
| Full 117-File Offline Suite (`VITE_SUPABASE_URL=''`) | 112 PASS, 2 FAIL, 3 BLOCKED | **112 PASS, 2 FAIL, 3 BLOCKED** (with cleared Supabase env) | **0 new failures** |
| `scripts/verify_phase_i0_isolated_db.ts` | Outputs `[BLOCKED]` | Outputs `[BLOCKED]` offline; verified `SAFETY ABORT` vs prod ref `nzphjfsgtkbvfrevduek` | **BLOCKED (live DB)** |

---

## 2. Explicit Classification of Verification Evidence (`Stage I3`)

1. **Static Source Assertions:** Verification that migration files contain `REVOKE`, triggers, indexes, `PAYMENT_NOT_CAPTURED`, `idx_school_subscriptions_one_active_per_school`, `idx_otp_requests_mobile_created`, that `razorpayService.ts` has no hardcoded `rzp_test_`, and that `dist/assets/*.js` contains zero server secrets.
2. **Unit Tests (`PASS` offline):** `resolveEffectivePermissions` (`ISS-007`), `getRequestPermissions(req)` restriction preservation (`D8`), `encrypt`/`decrypt`/`rotateCiphertext` (`test-encryption-app-master-key.ts` **15/15**), `normalizeClientIp` + OTP hashing (`test-phase0-auth.ts` **17/17**), `normalizeServerlessRequestUrl` (`D7`), HR leave service logic (`test-hr-system.ts` **6/6**).
3. **Mock HTTP / SDK Integration Tests (`PASS` offline):** Express routes over ephemeral HTTP sockets (`createApiApp()`, `serverlessHandler`) testing Master Admin middleware (`test-phase1-master-admin-auth.ts`), Razorpay tampered `₹1` orders, provider timeout `502`, amount mismatch, uncaptured `authorized` `409` rejection, concurrency double-activation protection, cross-tenant `403`, raw-body webhook HMAC & replay idempotency, unauthenticated deletion preflight `401`, and compiled `dist/server.cjs` routing (`test-technical-seo.ts`).
4. **Real PostgreSQL Integration Tests (`BLOCKED`):** `scripts/verify_phase_i0_isolated_db.ts`, `test-attendance-system.ts`, `test-complete-data-purge.ts`, `test-school-count-reconciliation.ts`, `test-phase2-dashboard-metrics.ts` (live storage probe), and DB-backed modes of RLS/RPC execution.
5. **External Razorpay Sandbox Integration (`BLOCKED`):** End-to-end checkout and webhook delivery from Razorpay Test Mode servers.
6. **Vercel Preview End-to-End (`APPROVAL REQUIRED` / `BLOCKED`):** Real Vercel runtime invocation of `api/index.ts`.

---

## 3. Root Cause Investigation of Pre-Existing / Offline Non-Passes (`Stage I1` & `I2`)

1. **`tests/test-admission-persistence-fixes.ts` (`FAIL` — Unrelated to Phase I-0, Deferred to Phase I-1):**
   - Observed failing at line 121: `assert.ok(badResultRes.error?.includes("0 and 100"))`.
   - Verified root cause empirically: `payload.step8_fee.previous_year_balance_rupees` is `4500` without `previous_academic_year_id`, causing `admitStudentTransactional()` to fail earlier with `'Previous academic year is required when previous year balance is greater than ₹0.'` before reaching the `result_percent` (`0..100`) validation check. Zero Phase I-0 files are involved.
2. **`tests/test-phase2-dashboard-metrics.ts` (`FAIL` offline — 20 passed, 1 failed):**
   - Passed `20/21` checks; failed only `Storage service is operational` when `VITE_SUPABASE_URL` was cleared for offline isolation. Live DB/storage probe remains **BLOCKED** pending isolated Supabase.
3. **`tests/test-attendance-system.ts`, `tests/test-complete-data-purge.ts`, `tests/test-school-count-reconciliation.ts` (`BLOCKED`):**
   - Depend on configured Supabase DB/API endpoints; skipped/blocked cleanly offline and queued for isolated DB execution.
