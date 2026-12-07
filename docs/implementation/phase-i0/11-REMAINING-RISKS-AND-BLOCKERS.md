# Phase I-0: Remaining Risks & Blockers

## 1. Blockers Requiring Operator Environment / Approval

| Blocker | Impact | Required Action to Unblock |
|---|---|---|
| **No Isolated PostgreSQL / Local Supabase Instance** | Migrations `20261207010000`–`20261207040000` could not be executed against a live Postgres engine; `scripts/verify_phase_i0_isolated_db.ts` and DB-dependent tests (`test-attendance-system.ts`, `test-complete-data-purge.ts`, `test-school-count-reconciliation.ts`, `test-phase2-dashboard-metrics.ts` live storage probe) remain `BLOCKED`. | Provision an isolated Supabase branch or local `supabase start` Docker stack and execute all 4 migrations + `scripts/verify_phase_i0_isolated_db.ts`. |
| **No Live Razorpay Sandbox E2E Run** | Razorpay order verification and webhook handling were validated against mocked Razorpay SDK responses and raw HTTP HMAC requests (`test-phase-i0-security-hardening.ts` D3), not live Razorpay servers. | Test end-to-end checkout and webhook delivery on staging with Razorpay Test Mode credentials. |
| **No Live Vercel Deployment Test** | `api/index.ts` and `vercel.json` were verified locally in Node (`getServerlessApp()`, supertest-style HTTP requests, `dist/server.cjs` checks), not deployed to Vercel edge/serverless runtime. | Deploy `fix/phase-i0-security-hardening` to an isolated Vercel Preview environment with staging env vars. |

---

## 2. Out-of-Scope Items Deferred to Phase I-1

1. **46 Pre-Existing TypeScript Errors:** Zero new TS errors were added in Phase I-0 (`46` baseline -> `46` final across existing UI/student wizard/master-admin directory files). Fixing those remains scheduled for Phase I-1.
2. **Pre-Existing Failing Test (`tests/test-admission-persistence-fixes.ts`):** Already failing in baseline before Phase I-0.
3. **15 Pre-Existing `npm audit` Vulnerabilities (`0` critical, `7` high, `8` moderate):** Package upgrades belong to Phase I-1 dependency hygiene.
4. **Module Scope:** `Inventory` and `Help & Support` remain unimplemented as instructed.
