# Stage 7 — Core Infrastructure & Hardening Plan (Pre-Module Work)

**Generated:** 2026-12-06  
**Architecture Decision:** **Modular Monolith** (Vite + React 19 SPA on CDN + Express modular API backed by Supabase PostgreSQL ACID RPCs & Cloudflare R2 private/public object storage). **No microservices.**  
**Mandatory Gate Rule:** **Phases I-0 and I-1 MUST be completed and verified BEFORE any new module feature development begins.**

---

## Phase I-0: Critical Security Hotfixes & Deployment Routing Fix (**MANDATORY FIRST TASK**)

- **Objective:** Close all confirmed P0 authentication bypasses, database RLS privilege escalations, encryption key fallbacks, payment tampering, and Vercel `/api/*` routing gaps.
- **Scope:** Auth middleware, Razorpay routes, Data Deletion routes, `encryption.ts`, `vercel.json`/`server.ts`, SQL RLS hotfix migration.
- **Changes:**
  1. Remove `test-token-` bypass (unless strict `process.env.NODE_ENV === "test"`) and email auto-provisioning in `masterAdminAuth.ts` & `masterAdminAuthRoutes.ts`; add `x-myzkool-master-scope: "true"` header on `verifyMasterAdminToken` client.
  2. Apply SQL migration fixing: `profiles` update immutability (block client writes to `school_id`, `role`, `custom_permissions` & ignore client `raw_user_meta_data` in `handle_new_user_profile()`); lock `otp_requests` from `{public}`; scope `deletion_audit_logs` to `school_id` + append-only; fix `hr_leave_requests` UPDATE `WITH CHECK (status IN ('pending','cancelled'))`; fix `academic_staff_private_assets_access` regex guard; update `current_school_id()` / `school_member_school_ids()` to unify with `my_school_ids()`.
  3. Fix `getRequestPermissions()` (`auth.ts` + `permissions.ts`) to merge `ROLE_DEFAULT_PERMISSIONS` + `extraPermissions`.
  4. Require `requireSchoolContext` + `requirePermission` on `/api/razorpay/*` (non-webhook) & `/api/deletion/*`; mount `express.raw({ type: "application/json" })` specifically on `/api/razorpay/webhook` before `express.json()`; persist Razorpay orders/webhooks in Postgres and never fall back to `req.body` pricing or swallow fetch/DB errors; isolate `purgeUserAccount` credential re-check in an ephemeral per-request client.
  5. Fail startup fast in `NODE_ENV === "production"` if `APP_MASTER_KEY` is missing or <32 bytes (`encryption.ts`, analytics salt).
  6. Add Vercel serverless Express adapter (`api/index.ts` importing configured `app` from refactored `server.ts`) + `/api/(.*)` rewrite in `vercel.json` (or document/configure external Node upstream).
- **Dependencies:** Confirmed staging Supabase DB + Vercel deployment config access.
- **Risks:** Blocking invalid `test-token-` or missing `APP_MASTER_KEY` breaks misconfigured environments; fixing `profiles` triggers could affect custom onboarding writes if not routed through an explicit RPC/backend endpoint.
- **Tests:** Automated Postgres RLS tests verifying cross-tenant & privilege-escalation denial (`42501`), Razorpay raw-body HMAC & ₹1-order-bypass rejection tests, Express middleware unit tests.
- **Acceptance Criteria:** Zero P0 issues remaining in security suite; `/api/health` and `/api/hr/overview` live behind Vercel/Node deployment; onboarding still creates new school cleanly.
- **Rollback:** Revert SQL policy migration via versioned down-migration script + git revert of middleware PR.

---

## Phase I-1: CI Baseline, Backend RBAC Parity & Storage Alignment (**MANDATORY BEFORE MODULE WORK**)

- **Objective:** Turn CI green (`0` TS errors, `0` failing tests), enforce uniform RBAC & `req.supabaseClient` propagation across existing backend routers, lock down intra-tenant RLS & storage buckets, and protect public AI routes.
- **Scope:** TS fixes, `attendanceRoutes.ts`, `transportRoutes.ts` / `features.ts`, storage paths, remaining RLS `FOR ALL` tables (`010_fees`, `022`, `023`, `20261119120000`, Phase 3–6), rate limits, CORS, `errorHandler.ts`, `npm audit` safe updates.
- **Changes:**
  1. Resolve all **46** `tsc --noEmit` errors and fix `test-admission-persistence-fixes.ts:121`.
  2. Add `requirePermission(...)` to all 13 routes in `attendanceRoutes.ts`; replace `requireTransportPermission` (`features.ts`) with standard `requirePermission`; remove dead `checkStudentLimit` stub or enforce real DB count.
  3. Pass `req.supabaseClient` explicitly into `attendanceService`, `transportCoreService`, `previousFeeBalanceService`, `yearCloseService`, `deletionService`, `audit.ts`, and all `masterAdmin*Service` files; eliminate global `mock*Store` fallbacks.
  4. Tighten Postgres RLS on Fee, Attendance, Subscriptions, Integrations, and Phase 3–6 tables to distinguish read vs admin/accountant/teacher writes; move concession proofs to `school-private-assets` (`{school_id}/concessions/...`) and align HR document key paths (`{school_id}/hr-documents/...`) with `can_manage_school_storage`.
  5. Gate `/api/chat`, `/api/tts`, `/api/analyze-image` behind auth + per-IP/user rate limits (`express-rate-limit` backed by Postgres/Redis, not in-memory map), configure strict CORS allowlist (`myzkool.in` + configured subdomains), and funnel caught exceptions to `apiErrorHandler` via `next(err)`.
- **Dependencies:** Phase I-0 complete.
- **Risks:** Stricter RLS on Fee/Attendance/Academics will break any browser page still hitting Supabase directly with low-privilege roles (`teacher`/`driver`) — must test role logins cleanly.
- **Tests:** Run `npm run lint` (`0` errors), full offline suite (`100%` pass), + local Supabase RLS role-matrix test (`owner`, `admin`, `accountant`, `teacher`, `driver`).
- **Acceptance Criteria:** CI green; zero route catch blocks returning raw `err.message`; zero PII stored in public storage bucket.
- **Rollback:** Toggle individual router/service PRs; restore previous RLS migration if regression detected on staging.

---

## Phase I-2: Unified API Boundary, Server-State Cache & Database Integrity

- **Objective:** Eliminate direct browser DB writes from bypassed modules, introduce React Query caching to kill waterfalls/polling, convert `ON DELETE CASCADE` financial FKs to `RESTRICT`, and wrap multi-table mutations in atomic Postgres RPCs.
- **Scope:** Frontend data fetching (`AuthContext`, `Sidebar`, `src/lib/*`), Express routers (`/api/students`, `/api/fees`, `/api/transport`, `/api/attendance`), Postgres RPCs & composite FKs.
- **Changes:**
  1. Wrap app with `@tanstack/react-query`: eliminate login double-fetch in `AuthContext.tsx`, remove unconditional `30s` polling in `Sidebar.tsx`, deduplicate shared school/academic-year/profile queries.
  2. Wire Transport, Attendance, Previous Year Balance, Data Deletion, and Website Onboarding UI exclusively through `/api/*` API clients; create Express API layer + Zod DTOs for Students & Fees (splitting `studentService.ts`, `feeSetupService.ts`, `studentOperationsService.ts` into `<400` line domain modules).
  3. Replace non-atomic JS loops (`admitStudentTransactional`, `executeAcademicPromotion`, `payRefund`, `onlinePaymentService` `localStorage` capture) with ACID Postgres RPCs + DB idempotency keys.
  4. Migrate `fee_receipts`/`fee_ledger`/`student_dues` `academic_year_id` FKs to `ON DELETE RESTRICT`, enforce `(school_id, academic_year_id, class_id)` integrity on enrollments/sections, drop redundant indexes, and enforce server-side pagination + column projections (eliminating `.select('*')`).
- **Dependencies:** Phase I-1.
- **Risks:** Large refactor surface on Student/Fee services — mitigate by migrating one workflow per PR (Refunds -> Previous Balance -> Transport/Attendance -> Admissions/Promotion -> Fee Structures).
- **Tests:** Concurrency/idempotency & rollback tests on Fee Collection, Refund Pay, Promotion, Admission; DevTools network count checks.
- **Acceptance Criteria:** Zero direct `supabase.from` calls in React components; login waterfall <= 2 sequential roundtrips; financial deletes prevented at DB constraint level.
- **Rollback:** Feature-flag per-module API cutover (`legacy` fallback only temporarily in dev during migration).

---

## Phase I-3: Shared UI Design System, Accessibility & Error Boundaries

- **Objective:** Fix broken animations/fonts, eliminate all 100+ raw `alert`/`confirm`/`prompt` calls, wrap ERP shells in sanitized ErrorBoundaries, and reach baseline WCAG accessibility.
- **Scope:** `src/components/ui/`, `src/styles/globals.css`, `index.html`, `AdminShell.tsx`, `MasterAdminShell.tsx`, form/table pages.
- **Changes:**
  1. Formalize Tailwind v4 `@theme` design tokens, install `tw-animate-css` (fixing 40+ inert `animate-in` classes) & load missing fonts cleanly (or remove `.font-handwritten`).
  2. Build 6 reusable accessible UI primitives (`Button` with default `type="button"`, `Modal`/`ConfirmDialog`, `ToastProvider`, `FormField` with `htmlFor`, `DataTable`, `PageStateGuard`).
  3. Wrap `AdminShell`, `MasterAdminShell`, and `AppRoutes` in sanitized `ErrorBoundary` (no raw `error.message` in production).
  4. Dynamically import `exceljs` only inside export/import click handlers (`-940 kB` off initial module chunks).
- **Dependencies:** None (can run in parallel with I-2 once I-1 CI is green).
- **Risks:** Visual regressions if global CSS spacing shifts — keep exact existing hex palette (`#2158E0`, `#141A2E`, `#E6EAF3`).
- **Tests:** Automated accessibility scan (axe / ESLint JSX a11y rules verifying 0 missing `type`, `aria-label`, `htmlFor`), production chunk size comparison.
- **Acceptance Criteria:** Zero raw `alert()`/`confirm()`/`prompt()`; ErrorBoundary catches simulated component throw cleanly; `exceljs` removed from initial route bundles.
- **Rollback:** Component-by-component revert without touching backend/DB.

---

## Phase I-4: Observability, Cost-Efficient R2 Storage & Multi-Instance Readiness

- **Objective:** Prepare platform for 100–1,000+ school scale at low SaaS COGS.
- **Scope:** Logging, Sentry/metrics, Cloudflare R2 storage adapter, stateless rate limiting/JWT verification, DB backup verification.
- **Changes:**
  1. Replace `auth.getUser(token)` network call per Express request with local Supabase JWT JWKS signature verification + short-TTL (`30s`) school membership cache invalidated on `school_members` changes.
  2. Complete Cloudflare R2 S3-compatible signed-URL storage adapter in `storageService.ts` / `hrDocsCardsAccessService.ts` to eliminate Supabase storage egress costs beyond 50 schools.
  3. Add structured JSON logging (request ID, `school_id`, latency, sanitized errors), external APM/error tracking, uptime probes (`/api/health` checking DB connectivity cleanly), and move rate limiting/audit buffers completely out of Node heap.
  4. Automate scheduled `pg_dump` / PITR restore-drill verification in staging.
- **Dependencies:** Phase I-2.
- **Risks:** R2 CORS / signed URL expiry misconfiguration — test thoroughly in staging bucket dual-read mode before migration.
- **Tests:** Load test baseline (k6/Artillery against staging simulating 50–100 schools peak), backup-restore smoke test.
- **Acceptance Criteria:** Sustained p95 read API <= 300ms at simulated 100-school load; verified restore drill completed; zero in-memory mutable registries in Express.
- **Rollback:** Storage provider flag flips cleanly back to `supabase_storage`.
