# Stage 1 & 2 — Backend & Server Architecture Audit

**Generated:** 2026-12-06  
**Target Architecture Recommendation:** **Modular Monolith** (consolidate business logic & tenant-scoped transactions into Express domain modules backed by PostgreSQL RPCs; no microservices).

---

## 1. CRITICAL Deployment & Serverless Topology Mismatch (**CONFIRMED P0**)

- **No Vercel Serverless API Entry:** There is no `api/` directory (`api/index.ts` or `api/[...path].ts`) in the repository.
- **`vercel.json` Excludes Express:** `vercel.json:1-245` configures only static `redirects` (`4-49`), `headers` (`50-176`), and SPA `rewrites` (`177-244`), explicitly excluding `/api/` at `:179` (`"/((?!api/|assets/|\\.well-known/|.*\\..*).*)"`) with **zero** `builds` or `functions` entries routing `/api/*` to `dist/server.cjs`.
- **Standalone Node Boot:** `package.json:8-9` compiles `server.ts` -> `dist/server.cjs` and starts it via `node dist/server.cjs`; `server.ts:722,749` executes `startServer()` unconditionally at module evaluation (`server.listen(PORT, "0.0.0.0")`) and does **not** export `app`.
- **Risk:** Unless `/api/*` is reverse-proxied at DNS/edge to a continuously running Node process hosting `dist/server.cjs`, static Vercel deployments will fail all `/api/*` calls (Academics, Exams, Website, HR, School Switcher, Master Admin, Razorpay) with 404/405. Even when hosted on Node, in-memory state (`demoRequests`, `localOrdersRegistry` in `razorpayRoutes.ts:95`, `memoryAuditLogs` in `audit.ts:27`, `precompressedCache` in `server.ts`) breaks horizontal scaling across workers/restarts.

---

## 2. Authentication, Authorization & Middleware Audit (`server.ts`)

### A. Unauthenticated & Broken Auth Endpoints (**CONFIRMED P0**)
1. **`masterAdminAuth.ts:235-238` & `masterAdminAuthRoutes.ts:46-49` Test-Token Backdoor:**
   - Both endpoints accept `Bearer test-token-<userId>:<email>` **without any `NODE_ENV !== 'production'` guard**. Combined with `masterAdminAuth.ts:169-198` (fallback auto-provisioning `super_admin` with `["*"]` for configured admin emails), a forged bearer header bypasses Supabase JWT authentication in production.
2. **`razorpayRoutes.ts` (`server.ts:49`, `src/routes/razorpayRoutes.ts:577-581`):**
   - **Zero auth or permission middleware** on all 5 routes (`/create-order`, `/verify-payment`, `/razorpay/create-order`, `/razorpay/verify-payment`, `/razorpay/webhook`).
   - `handleCreateOrder` (`:147-299`) treats `getAuthenticatedUser` (`:118-138`) as optional and accepts arbitrary client `req.body.school_id` (`:154,177`) and `req.body.user_id` (`:157,170`); Mode B (`:213-225`) lets unauthenticated callers create payment orders for any amount.
   - `handleVerifyPayment` (`:306-535`) activates subscriptions trusting client `req.body.school_id`, `plan_slug`, and `billing_cycle` (`:315-317,403-405`).
3. **`deletionRoutes.ts` (`server.ts:59`, `src/routes/deletionRoutes.ts:29-59,124-219`):**
   - Bypasses `requireSchoolContext` and `requirePermission`. Uses a custom `requireAuth` (`:29-59`) that hardcodes `role: "school_admin"` (`:50`), trusts mutable `user_metadata?.school_id` (`:51`), does not run `resolveVerifiedAuthorizedSchools`, does not construct a scoped `req.supabaseClient`, and forwards unvalidated `req.params.schoolId` directly (`:124-219`).
4. **Public AI Proxy Endpoints Without Auth or Rate Limits (`server.ts:216,271,311`):**
   - `POST /api/chat`, `POST /api/tts`, and `POST /api/analyze-image` invoke `GoogleGenAI` (`GEMINI_API_KEY`) publicly with zero authentication, quota, or rate limiting (`express.json({ limit: "25mb" })` at `server.ts:48`).

### B. Routers With `requireSchoolContext` — Granular RBAC Audit
| Router (`server.ts`) | Tenant Check (`requireSchoolContext`) | Permission Enforcement (`requirePermission`) | Findings (`file:line`) |
|---|---|---|---|
| `/api/hr` (`52`) | Yes | Yes (`hrRoutes.ts:146-710`) | Audited per route; `PUT /settings` & workflow actions lack Zod (`156+`) |
| `/api/academics` (`53`) | Yes | Yes (`academicsRoutes.ts:181-1167`) | `:944` duplicates role check; 5 routes missing Zod (`237,284,957,1008,1021`) |
| `/api/examinations` (`54`) | Yes | Yes (`examinationsRoutes.ts:133-735`) | `:523` duplicates role check; 6 routes missing Zod (`196,230,515,561,582,634`) |
| `/api/fees/previous-balance` (`55`) | Yes | Yes (`previousBalanceRoutes.ts:30-256`) | Uses global `supabase` instead of `req.supabaseClient` |
| `/api/website` (`56`) | Yes | Yes (`websiteRoutes.ts:68-1625`, `websiteCbseRoutes.ts:43-696`) | Several publish/rollback/convert routes lack Zod |
| `/api/attendance` (`51`) | Yes | **MISSING ON ALL 13 ROUTES** (`attendanceRoutes.ts:43-332`) | Any authenticated school member (e.g., `driver` or `accountant`) can mark/edit attendance (`:97,174`) or change settings (`:324`) |
| `/api/transport` (`50`) | Yes + `requireFeature("transport")` | **BROKEN CUSTOM CHECK** (`features.ts:240-263`) | Uses `requireTransportPermission` instead of `permissions.ts`: omits `school_admin` & `super_admin` (`:240-246`, causing false `403`s), bypasses if `!req.userRole` (`:252`), and skips all GET routes + `/staff/:id/invite` (`246`) & `/expiry-check` (`448`) |
| `/api/schools` (`57`) | Bearer + `resolveVerifiedAuthorizedSchools` | N/A | Clean membership resolution (`schoolAuthRoutes.ts:72-216`) |

---

## 3. Global Unauthenticated `supabase` Client vs Scoped `req.supabaseClient` (**CONFIRMED P1**)

- `requireSchoolContext` builds an RLS-scoped Bearer client at `src/middleware/auth.ts:129,161` (`req.supabaseClient`).
- Services correctly accepting `req.supabaseClient`: `hrRoutes.ts`, `academicsRoutes.ts`, `examinationsRoutes.ts`, `websiteRoutes.ts`, `websiteCbseRoutes.ts`, `schoolAuthRoutes.ts`, `masterAdminDashboardService.ts`, `masterAdminSchoolService.ts`.
- Services **ignoring `req.supabaseClient`** and binding directly to global anon `supabase` (no user JWT in Node context, breaking RLS when invoked server-side unless policies allow anon or leak fallback):
  - `attendanceService.ts:7`, `transportCoreService.ts:14`, `transportAssignmentService.ts:20`, `previousFeeBalanceService.ts:13`, `yearCloseService.ts:16`, `deletionService.ts:13`, `razorpayRoutes.ts:4`, `subscriptionService.ts:12`, `src/middleware/audit.ts:7,52`, `masterAdminBillingService.ts:1`, `masterAdminSubscriptionService.ts:1`, `masterAdminSupportService.ts:1`, `masterAdminSettingsService.ts:7`, `masterAdminMonitoringService.ts:7`, `masterAdminAuditService.ts:1`.
  - `masterAdminUserRoutes.ts:8,72`: POST/PATCH mutate only in-memory `mockAdminsStore` (`:14`), losing changes on restart.

---

## 4. Transactions, Race Conditions, Idempotency & Validation (**CONFIRMED**)

1. **Razorpay Webhook HMAC Broken + Non-Transactional DB Activation (`razorpayRoutes.ts:374-574` — P0):**
   - `server.ts:48` runs `express.json()` globally before `razorpayRouter`, so `handleWebhook` hashes `JSON.stringify(req.body)` (`:551`) instead of raw bytes — breaking official Razorpay webhook HMAC-SHA256 verification.
   - `handleWebhook` (`:565-569`) neither updates subscription DB tables nor deduplicates event IDs.
   - `handleVerifyPayment` swallows `razorpay.payments.fetch` errors (`:374-376`), falls back to hardcoded pricing on `calculateServerSubscriptionPricing` errors (`:441-446`), uses in-memory `localOrdersRegistry` (`:95`) for idempotency (`:408`), and swallows DB write errors across `school_subscriptions` + `school_subscription_payments` (`:482-511`).
2. **Online Fee Payment Idempotency via Browser `localStorage` (`onlinePaymentService.ts:608-848` — P0):**
   - `finaliseOnlineOrderCapture` and `processPaymentWebhook` rely on `localStorage` (`lsGet`/`lsSet`) for order verification and webhook event deduplication rather than atomic DB state transitions.
3. **Fee Refund Double-Disbursement Race (`refundService.ts:120-164` — P1):**
   - `payRefund` reads `fee_refunds` (`:127`), checks `status !== "approved"` (`:134`), inserts into `fee_ledger` (`:151`), and updates `fee_refunds` (`:154-160`) without a DB transaction or optimistic lock `.eq("status", "approved")`.
4. **Non-Transactional Multi-Step Pipelines (`P1`):**
   - **Student Admission (`studentService.ts:4006-4450`):** `admitStudentTransactional` performs sequential JS table inserts with a manual `rollbackStack`; mid-way failure burns reserved admission numbers (`:370,423`) and risks orphan records if rollback fails.
   - **Academic Promotion (`reportCardAndPromotionService.ts:529-749`, `studentOperationsService.ts:1707-1868`):** Student-by-student JS loop mutating enrollments, students, dues, ledger, and promotion records without DB transaction.
   - **Year-End Balance Carry Forward Fallback (`yearCloseService.ts:417-544`):** Loops per student across dues/ledger when RPC is unavailable.
   - **HR Payroll Run (`hrPayrollService.ts:471-596`) & Attendance Batch (`attendanceService.ts:470-594`):** Non-transactional upsert/delete/insert sequences.
5. **Audit & Error Handling Gaps (`P2`):**
   - `auditSensitiveWrite` (`src/middleware/audit.ts:78-107`) is unused; `createAuditLogEntry` (`:52`) silently swallows errors on global `supabase`; Transport, Attendance, Deletion, and Razorpay mutations skip `createAuditLogEntry`.
   - `apiErrorHandler` (`src/middleware/errorHandler.ts:24-65`) is bypassed because route `catch` blocks directly serialize `res.status(500).json({ error: err.message })`, leaking internal DB/constraint details in production (`server.ts`, `permissions.ts:72,105,138`, all route modules).
   - `checkStudentLimit` in `src/middleware/features.ts:224-232` is an inactive stub (`currentCount: 0`).
6. **Zod Gaps:** Zero Zod validation in `razorpayRoutes.ts`, `transportRoutes.ts`, `attendanceRoutes.ts`, `deletionRoutes.ts`, `schoolAuthRoutes.ts`, and all 10 `masterAdmin*Routes.ts` routers; partial gaps on transitions/settings in `academicsRoutes.ts`, `examinationsRoutes.ts`, `hrRoutes.ts`, and `websiteRoutes.ts`.

---

## 5. Recommended Target Architecture (Modular Monolith)

- Consolidate **all** tenant business writes (Students, Admissions, Fees, Refunds, Previous Balance, Transport, Attendance, Data Deletion, Razorpay) behind `/api/*` Express routers using Zod validation, `requireSchoolContext` + `requirePermission`, and `req.supabaseClient` / Postgres ACID RPCs.
- Either deploy `dist/server.cjs` cleanly via Vercel Serverless adapter (`api/index.ts` exporting `app` without calling `listen` in serverless env) + matching `vercel.json` `/api/(.*)` rewrite, **or** explicitly deploy Express on Railway/Fly/Render with edge proxy for `/api/*`.
- Eliminate `localStorage` business-state fallbacks from backend/shared services so database consistency is authoritative.
