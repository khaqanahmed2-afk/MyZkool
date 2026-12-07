# Stage A — Git Safety & Independent Source Review

## 1. Repository & Branch Hygiene

| Item | Verified Value |
|---|---|
| Base Implementation Branch | `fix/phase-i0-security-hardening` (`73cc7f8e20a540a39f0b6de40a1426d9b299a12e`) |
| Pre-Phase-I-0 WIP Preservation Commit | `c02a1d0` (`chore(wip): preserve pre-phase-i0 Staff & HR module and phase-0 audit artifacts`) |
| Pre-Verification Backup Branch | `backup/pre-phase-i0-validation-2026-12-07` (`73cc7f8e20a540a39f0b6de40a1426d9b299a12e`) |
| Active Verification Branch | `verify/phase-i0-validation` |
| Earlier Preserved Backups | `backup/pre-phase-0-audit-2026-12-06` (`b2710ec`), `refs/backup/phase0-wip` (`f53818a`), `refs/backup/pre-phase-i0-wip` (`ed7a6a5`), `refs/stash` (`03990d0`) |
| `.gitignore` Verification | Excludes `.env`, `.env.*`, `.env.local`, `*.pem`, `*.key`, `scratch/`, `tmp/`, `supabase/.temp/` while tracking `!.env.example`. |
| Remote Push State | **None pushed** (strictly local commits). |

---

## 2. Independent Source Review Findings (All 8 P0 Issues)

### ISS-001 — Master Admin Authentication (`src/middleware/masterAdminAuth.ts`, `src/routes/api/masterAdminAuthRoutes.ts`, `src/context/MasterAdminAuthContext.tsx`, `src/services/masterAdminAuditService.ts`)
- **Original finding:** Accepted `Bearer test-token-*` unconditionally, auto-provisioned `super_admin` by email prefix, left browser fallback tokens, and omitted `x-myzkool-master-scope`.
- **Implemented fix reviewed:** Email auto-provisioning removed; `test-token-*` and mock registry gated behind `NODE_ENV === "test"` + `MYZKOOL_ENABLE_TEST_TOKENS === "true"` + `VERCEL !== "1"`; `POST /session` consolidated under `verifyMasterAdminToken`; `"x-myzkool-master-scope": "true"` attached after verification; fails closed `503` without Supabase.
- **Remaining concerns:** Real active/inactive `platform_admins` DB resolution against PostgreSQL RLS remains `BLOCKED` offline.
- **Status:** Source & unit/mock checks `PASS`; Live DB `BLOCKED`.

### ISS-002 — Profiles & Tenant Authorization (`src/lib/schoolAuthorization.ts`, `src/context/AuthContext.tsx`, `src/routes/schoolAuthRoutes.ts`, `src/services/*`, `20261207010000`)
- **Original finding:** `prevent_school_id_update()` allowed `NULL -> UUID`, `profiles` allowed self-editing `role` & `custom_permissions`, `handle_new_user_profile()` trusted `raw_user_meta_data`, `schoolAuthorization.ts` trusted stale `profiles.school_id`, and `school_members` RLS was recursive.
- **Implemented fix reviewed:** Revocation-safe `resolveVerifiedAuthorizedSchools`; `set_active_school(UUID)` RPC across switcher/services; column-level `REVOKE/GRANT` + trigger + non-recursive `school_members` policies in `20261207010000`.
- **Remaining concerns:** Actual PostgreSQL execution of `REVOKE UPDATE` + `trigger_protect_profile_authorization_fields` + legacy table grants remains `BLOCKED`.
- **Status:** Source & mock isolation `PASS`; Live DB `BLOCKED`.

### ISS-003 — Razorpay Billing Integrity (`src/routes/razorpayRoutes.ts`, `src/services/razorpayService.ts`, `src/pages/onboarding/Subscription.tsx`, `20261207040000`, `20261207050000`)
- **Original finding:** Unauthenticated create/verify routes, client amount/plan spoofing, `localOrdersRegistry`, non-unique `.upsert` on `school_id`, broken webhook HMAC, plus **newly discovered Phase I-0.V defects**:
  1. `handleVerifyPayment` accepted `status === "authorized"` (uncaptured) as valid entitlement.
  2. `school_subscriptions` lacked a PostgreSQL partial unique index enforcing at most one `active` subscription per school across concurrent serverless instances.
  3. `razorpayService.ts` retained a hardcoded `rzp_test_...` fallback literal.
- **Corrective action applied:** Rejected `authorized` with `409` (`pending_capture: true`), enforced `p_verified_status = 'captured'` in `20261207050000`, added `idx_school_subscriptions_one_active_per_school` + `pg_advisory_xact_lock`, and removed hardcoded test key ID from `razorpayService.ts`.
- **Remaining concerns:** Live Razorpay Test Mode checkout & webhook delivery remain `BLOCKED`; live DB execution remains `BLOCKED`.
- **Status:** Source & mocked HTTP/concurrency tests `PASS`; Sandbox & Live DB `BLOCKED`.

### ISS-004 — Vercel Express Deployment (`src/apiApp.ts`, `api/index.ts`, `server.ts`, `vercel.json`)
- **Original finding:** Express only ran in `server.ts` listening on TCP port; `vercel.json` excluded `/api/`. **Newly discovered Phase I-0.V defect:** `vercel.json` rewrite `/api/(.*)` -> `/api` risked stripping subpaths inside Vercel serverless Express `req.url`.
- **Corrective action applied:** Updated `vercel.json` to `/api?__vercel_path=$1` and added `normalizeServerlessRequestUrl()` inside `api/index.ts` preserving `/api/<subpath>?<query>` while stripping `__vercel_path`.
- **Status:** Local serverless handler, `/api/health`, `/api/hr/overview`, 404 JSON, and `dist/server.cjs` routing `PASS`; Live Vercel Preview `APPROVAL REQUIRED`.

### ISS-005 — Encryption & Secret Management (`src/utils/encryption.ts`, `src/utils/sensitiveCrypto.ts`, `src/services/websiteBackendService.ts`, `.env.example`)
- **Original finding:** Hardcoded `DEV_FALLBACK_KEY_BASE64` and `"myzkool-analytics-salt"`.
- **Implemented fix reviewed:** Removed fallback master key, enforced 32-byte key validation failing closed on server startup outside `NODE_ENV=test`, `v2:` format + `APP_MASTER_KEY_PREVIOUS` rotation + `getAnalyticsHashSecret()`.
- **Remaining concerns:** `src/utils/sensitiveCrypto.ts` is imported by client-side `studentService.ts` & `TransportStaffPage.tsx`, so its browser fallback literals compile into client chunk `HrPageHeader-*.js` (tracked as Phase I-2 Student/Transport API migration dependency to preserve browser Aadhaar compatibility without breaking existing ciphertext). Server-side production still fails closed if unconfigured.
- **Status:** Crypto unit/rotation tests & bundle server-secret absence checks `PASS`.

### ISS-006 — OTP Privacy & Deletion Authorization (`src/services/auth/otpService.ts`, `src/services/deletionService.ts`, `src/routes/deletionRoutes.ts`, `20261207020000`, `20261207050000`)
- **Original finding:** Public `otp_requests` exposure, hardcoded OTP salt, cross-tenant `deletion_audit_logs`, broken `deletionRoutes` auth, and shared `supabase.auth.signInWithPassword`. **Phase I-0.V refinement:** Added IP normalization (`normalizeClientIp`), per-mobile 5-req/15-min burst throttle in both memory and Postgres `create_otp_request` with `pg_advisory_xact_lock`, and OTP indexes.
- **Status:** Offline auth/deletion/OTP checks `PASS`; Live DB RPC/RLS verification `BLOCKED`.

### ISS-007 — Canonical Role Permissions (`packages/shared/src/permissions.ts`, `src/middleware/auth.ts`, `src/middleware/permissions.ts`)
- **Original finding:** `req.userPermissions = access.extraPermissions` dropped default role permissions. **Phase I-0.V defect found & fixed:** Repeated calls to `getRequestPermissions(req)` when `user.extra_permissions` was omitted could re-seed `ROLE_DEFAULT_PERMISSIONS` and restore explicitly removed (`-perm`) permissions. Added `resolvedUserPermissions` flag in `auth.ts` + guard in `permissions.ts`.
- **Status:** `PASS` across unit/middleware/foundation tests.

### ISS-008 — HR Leave Authorization (`src/routes/hrRoutes.ts`, `src/services/hr/hrAttendanceLeaveService.ts`, `src/middleware/audit.ts`, `20261207030000`)
- **Original finding:** Self-submission for others, self-approval loophole, missing transition locks/cancel flow, missing `req.supabaseClient` in `auditHr`.
- **Status:** Service & authorization logic `PASS` offline; Postgres trigger & `review_hr_leave_request` RPC execution `BLOCKED`.
