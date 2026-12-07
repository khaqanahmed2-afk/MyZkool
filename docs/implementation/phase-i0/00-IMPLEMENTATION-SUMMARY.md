# Phase I-0: Critical Security & Deployment Hardening — Implementation Summary

**Phase:** Phase I-0 (Critical Security & Deployment Hardening)  
**Branch:** `fix/phase-i0-security-hardening` (from `main` @ `b2710ecb4a709cdd89031fee2a6d73f8cfbc802a`)  
**Date:** 2026-12-07  
**Architecture Direction:** Modular Monolith (Express + React 19 + Vite 6 + TypeScript + Supabase PostgreSQL + Razorpay + Vercel)

---

## Executive Summary

Phase I-0 eliminated all **8 grouped P0 security and deployment blockers (`ISS-001` through `ISS-008`)** at the application, middleware, route, and forward-only SQL migration layers while preserving existing Staff & HR work and introducing **0 new TypeScript errors**.

- **Production build (`npm run build`):** `PASS` (`vite build` + 12 prerendered routes + `404.html` + `app-shell.html` + `sitemap.xml` + `dist/server.cjs`).
- **TypeScript type-check (`npx tsc --noEmit`):** 46 pre-existing errors matching the 46-error baseline (`0` newly introduced errors).
- **Phase I-0 Security Hardening Suite (`tests/test-phase-i0-security-hardening.ts`):** `PASS` (**51 passed, 0 failed**).
- **Full offline regression sweep (`117` test files):** **112 PASS**, **2 FAIL** (`test-admission-persistence-fixes.ts` pre-existing baseline failure; `test-phase2-dashboard-metrics.ts` 20/21 passed, failing offline storage probe with `VITE_SUPABASE_URL` cleared), **3 BLOCKED** offline (`test-attendance-system.ts`, `test-complete-data-purge.ts`, `test-school-count-reconciliation.ts`).
- **Live / Isolated Database Execution & Vercel Deployment:** `BLOCKED` (no local Docker/Supabase CLI/`psql` installed; production push/deploy prohibited in Phase I-0 without explicit approval).

---

## Verified Technology Stack

| Component | Version (`package.json`) |
|---|---|
| React / React DOM | `^19.0.1` |
| Vite | `^6.2.3` |
| TypeScript | `~5.8.2` |
| Express | `^4.21.2` |
| `@supabase/supabase-js` | `^2.116.0` |
| Razorpay | `^2.9.8` |
| Tailwind CSS (`@tailwindcss/vite`) | `^4.1.14` |
| Zod | `^4.6.5` |

---

## Delivered Artifacts

### Forward-Only SQL Migrations (`supabase/migrations/`)
1. `supabase/migrations/20261207010000_phase_i0_profiles_and_tenant_authorization.sql` (`ISS-002`)
2. `supabase/migrations/20261207020000_phase_i0_otp_and_deletion_audit_hardening.sql` (`ISS-006`)
3. `supabase/migrations/20261207030000_phase_i0_hr_leave_authorization.sql` (`ISS-008`)
4. `supabase/migrations/20261207040000_phase_i0_billing_persistence_and_integrity.sql` (`ISS-003`)

### Core Application & Security Changes
- **ISS-001 (`src/middleware/masterAdminAuth.ts`, `src/routes/api/masterAdminAuthRoutes.ts`, `src/context/MasterAdminAuthContext.tsx`, `src/services/masterAdminAuditService.ts`):** Removed email-prefix auto-provisioning and browser fallback tokens; gated `test-token-` and `mockPlatformAdminsRegistry` behind `NODE_ENV === "test"` + `MYZKOOL_ENABLE_TEST_TOKENS === "true"` + `VERCEL !== "1"`; attached `"x-myzkool-master-scope": "true"` only after verified auth; failed closed `503` when Supabase is unconfigured in runtime.
- **ISS-002 (`src/lib/schoolAuthorization.ts`, `src/routes/schoolAuthRoutes.ts`, `src/context/AuthContext.tsx`, `src/services/schoolService.ts`, `src/services/academicService.ts`, `src/services/classSectionService.ts`):** Revocation-aware school resolution (denies stale `profiles.school_id` when `school_members.active = false`); removed client `user_metadata` role/school trust; replaced direct `profiles.school_id`/`role` updates with `rpc("set_active_school")`.
- **ISS-003 (`src/routes/razorpayRoutes.ts`, `src/services/razorpayService.ts`, `src/pages/onboarding/Subscription.tsx`, `src/pages/public/ParentPayPage.tsx`):** Enforced authentication on order creation/verification; removed production `localOrdersRegistry`; verified Razorpay captures via `payments.fetch` fail-closed + `withOrderLock` concurrency guard; added raw-body HMAC webhook router + idempotent DB RPC activation; removed client `selectSchoolPlan` overwrite after paid verification.
- **ISS-004 (`src/apiApp.ts`, `api/index.ts`, `server.ts`, `vercel.json`):** Extracted portless Express factory `createApiApp()` into `src/apiApp.ts`, added Vercel serverless entrypoint `api/index.ts` and `/api/(.*)` -> `/api` rewrite in `vercel.json`.
- **ISS-005 (`src/utils/encryption.ts`, `src/utils/sensitiveCrypto.ts`, `src/services/websiteBackendService.ts`, `.env.example`):** Removed hardcoded `DEV_FALLBACK_KEY_BASE64`; enforced strict 32-byte key validation failing closed outside `NODE_ENV=test`; added `v2:<keyId>:<iv>:<tag>:<ciphertext>` format with dual-key `APP_MASTER_KEY_PREVIOUS` rotation and `getAnalyticsHashSecret()`.
- **ISS-006 (`src/services/auth/otpService.ts`, `src/services/deletionService.ts`, `src/routes/deletionRoutes.ts`):** Removed hardcoded production OTP salt; added timing-safe OTP comparison, per-IP rate limiting, and `create_otp_request`/`verify_otp_request` RPC integration; replaced shared singleton `signInWithPassword` in `deletionService.ts` with ephemeral client; replaced insecure `deletionRoutes.ts` auth with `requireAuthenticatedUser` / `requireSchoolContext` + `requirePermission("settings.manage")` + owner role verification.
- **ISS-007 (`packages/shared/src/permissions.ts`, `src/middleware/auth.ts`, `src/middleware/permissions.ts`):** Implemented canonical `resolveEffectivePermissions(role, customPermissions)` merging role defaults, valid extras, and `-`/`!` restrictions while rejecting unknown/platform keys; wired canonical permissions into `req.userPermissions` and `getRequestPermissions(req)`.
- **ISS-008 (`src/routes/hrRoutes.ts`, `src/services/hr/hrAttendanceLeaveService.ts`, `src/middleware/audit.ts`):** Enforced leave self-submission vs `canApplyForOthers`, self-approval prohibition (`SELF_APPROVAL_FORBIDDEN`), strict status transitions, `POST /leaves/requests/:id/cancel`, conditional concurrency locking, and request-scoped `req.supabaseClient` auditing.

---

## Next Stage Handoff

Proceed with **operator-approved staging database migration & isolated live verification** using `scripts/verify_phase_i0_isolated_db.ts`, configure missing production secrets in Vercel (`APP_MASTER_KEY`, `OTP_SALT`, `ANALYTICS_HASH_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`), and run an internal staging verification prior to production rollout.
