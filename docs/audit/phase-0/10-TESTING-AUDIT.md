# Stage 6 — Automated Testing Audit

**Generated:** 2026-12-06  
**Measurement Note:** Offline test execution ran cleanly with `VITE_SUPABASE_URL=''` and `VITE_SUPABASE_ANON_KEY=''` so zero live/production DB queries occurred. Line/branch coverage is **NOT MEASURED** (no coverage runner such as `c8` or `vitest --coverage` is configured in `package.json`). Live Supabase RLS/integration execution is **BLOCKED** pending isolated staging DB credentials.

---

## 1. Test Harness & Inventory (**MEASURED**)

- **Test Files:** `116` total files in `tests/` (`115` `.ts` scripts + `1` `.tsx` React render script `test-render-components.tsx`), executed individually via `npx tsx` in `scripts/run_all_tests.mjs` and `scripts/run_all_tests.py`.
- **CI Integration (`.github/workflows/ci.yml:30-37`):** Runs `npm run lint` (`tsc --noEmit`), `python scripts/run_all_tests.py`, and `npm run build` on PR/push to `main`. Note: `npm run lint` currently fails with **46** TypeScript errors (`MEASURED`), blocking CI.
- **UI/Browser E2E Tests:** `tests/` contains no Playwright/Cypress suite (ad-hoc scripts exist under `scripts/test_browser_login.ts`, `scripts/capture_*`, unused in CI).

---

## 2. Test Execution Summary (**MEASURED**)

| Category | Count | Details |
|---|---|---|
| Total Test Files in `tests/` | **116** | `115` `.ts` + `1` `.tsx` (`test-render-components.tsx`) |
| **Executed (Offline Safe)** | **100** | Ran with empty Supabase env vars |
| **Passed** | **99** | `98` `.ts` files + `test-render-components.tsx` (`12/12` SSR render assertions) |
| **Failed** | **1** | `tests/test-admission-persistence-fixes.ts:121` (`assert.ok(badResultRes.error?.includes("0 and 100"))`) |
| **Timed Out (`10s` guard)** | **0** | All 100 offline tests exited deterministically |
| **Skipped (Env/DB Dependent — BLOCKED)** | **16** | `test-attendance-system.ts`, `test-complete-data-purge.ts`, `test-counters-security-and-migration.ts`, `test-cross-tenant-integrity.ts`, `test-cross-tenant-isolation-exhaustive.ts`, `test-fee-management-unified-reconciliation.ts`, `test-master-admin-dashboard-production.ts`, `test-phase2-dashboard-metrics.ts`, `test-phase2a-fee-repair.ts`, `test-previous-year-balance-system.ts`, `test-remember-me-auto-login.ts`, `test-rls-isolation.ts`, `test-school-authorization-isolation.ts`, `test-school-count-reconciliation.ts`, `test-technical-seo.ts`, `test-website-production-module.ts` |

*(Plus `tsc --noEmit` fails on two test files: `tests/test-previous-year-balance-system.ts` [7 errors] and `tests/test-admission-persistence-fixes.ts` [5 errors], indicating test types drifted behind `StudentAddressInput` schema changes.)*

---

## 3. Critical Missing Test Coverage (**CONFIRMED** Gaps)

1. **False-Confidence Mocks in Offline Suite:** A large portion of fee/student offline tests pass only because services silently fall back to `localStorage` (`493` `localStorage` references across `src/services/`), bypassing real PostgreSQL RLS policies, composite FKs, and RPC transactions.
2. **Real PostgreSQL RLS & PostgREST Escalation Tests (Missing in CI):** No CI-integrated local Supabase (`supabase start`) suite verifies that:
   - `profiles` updates cannot assign `school_id`, `role = 'owner'`, or `custom_permissions`
   - `hr_leave_requests` cannot be self-approved by non-admin staff
   - Non-admin roles (`teacher`, `driver`) cannot mutate fee/attendance/exam/integration tables directly via PostgREST.
3. **Express Middleware Integration Tests for All Routers:** Only HR, Academics, Master Admin Auth, and School Auth test Express handlers; zero HTTP tests verify `razorpayRoutes` (raw webhook HMAC verification & Mode-B tampering rejection), `attendanceRoutes` (RBAC), `transportRoutes` (`school_admin` access), `deletionRoutes`, or `/api/fees/previous-balance`.
4. **Concurrency & Acid Rollback Tests:** Missing parallel race tests for `refundService.payRefund` double disbursement, Razorpay webhook replay idempotency, student admission counter exhaustion on rollback, payroll run lock concurrency, and partial academic promotion rollback.
5. **Accessibility, Viewport & Real Browser E2E:** No automated Playwright flow verifying login -> school switch -> admission -> fee collection -> attendance -> payroll across mobile/desktop breakpoints or a11y axe checks.
