# MyZkool Phase 0 — Executive Audit Summary

**Audit Date:** 2026-12-06  
**Scope:** Strictly read-only audit of MyZkool's 13 approved modules and core platform infrastructure (`src/`, `packages/`, `supabase/migrations/`, `tests/`, `vercel.json`, `.github/`). Zero source edits or production DB queries performed.

---

## 1. Bottom-Line Verdict

MyZkool has **substantial functional breadth** across core K-12 workflows (Students, Fees, Academics, Attendance, Examinations, Transport, Website Builder, Staff & HR, Master Admin), backed by a clean `school_id`-oriented schema and a strong static-prerendered SEO landing site.

**However, MyZkool is NOT yet ready for multi-tenant production scale due to 8 confirmed P0 blockers**, most critically:
1. A **Master Admin JWT bypass** (`test-token-` accepted in all environments + email auto-provisioning in `masterAdminAuth.ts`),
2. **Self-service tenant join & role escalation via `public.profiles` RLS** (`prevent_school_id_update()` allowing `NULL -> UUID` + unrestricted `role`/`custom_permissions` self-updates),
3. **Unauthenticated Razorpay billing routes + broken webhook HMAC** (plan/amount spoofing risk),
4. **Express `/api/*` routing missing from Vercel deployment config** (`vercel.json` excludes `/api/`, zero `api/` serverless entry exists),
5. **Committed fallback `APP_MASTER_KEY`**, **unauthenticated `otp_requests` read exposure**, **cross-tenant `deletion_audit_logs` leak**, **broken `getRequestPermissions` dropping default role permissions**, and **staff self-approval on `hr_leave_requests`**.

Beyond P0 security, **CI (`npm run lint`) currently fails with 46 TypeScript errors**, UI code bypasses multiple hardened Express routers (`Transport`, `Attendance`, `Previous Balance`, `Deletion`), **`localStorage` is used for online payment idempotency** (`493` refs in services), Admin Dashboard/Header still contain **hardcoded metrics and placeholder identities**, **2 UI links hit `ModulePlaceholder` (`Inventory`, `Reports`)**, and **Help & Support does not exist**.

---

## 2. Measured Snapshot Across Codebase

- **Repository Backup Created:** Local branch `backup/pre-phase-0-audit-2026-12-06` at `b2710ec` + `refs/backup/phase0-wip` (`f53818a`) + external patch & 28-file untracked archive outside the repo. Zero secrets committed in Git or `.env*` history.
- **Files Inspected:** `486` files in `src/` (`167` pages, `148` components, `73` services, `23` routes, `6` middleware, etc.), `18` `packages/`, `82` SQL migrations, `116` tests (`115` `.ts`, `1` `.tsx`).
- **Build (`npm run build`):** **PASS** (exit `0`, `dist/` + `dist/server.cjs` 1.2 MB). Note `exceljs` creates a **940.10 kB** chunk.
- **Typecheck (`npx tsc --noEmit`):** **FAIL** (exit `2`, **46 errors** across 9 files).
- **Automated Tests (Offline Safe Run, Supabase Env Cleared):** **100 executed**, **99 passed**, **1 failed** (`test-admission-persistence-fixes.ts:121`), **16 DB/env tests skipped (`BLOCKED`)**, **coverage NOT MEASURED**.
- **Dependency Security (`npm audit`):** **15 vulnerabilities** (`0` critical, **7 high**, `8` moderate).
- **UI/A11y Technical Debt:** `2,185` `any` types, `464` `.select('*')`, `100+` raw `alert`/`confirm`/`prompt`, `463` unassociated `<label>`s, `236` untyped `<button>`s, `46` unlabelled icon buttons, largest file `studentService.ts` (`5,880` lines).

---

## 3. Issue Counts by Priority (`11-PRIORITIZED-ISSUE-REGISTER.md`)

- **P0 (Security / Cross-Tenant / Financial / Deploy Blockers):** **8 CONFIRMED** (`ISS-001`..`ISS-008`)
- **P1 (Broken Workflows / Missing RBAC / Perf Bottlenecks / Hardcoded Data):** **12 CONFIRMED** (`ISS-009`..`ISS-020`)
- **P2 (Monoliths / Duplicate Sources of Truth / ErrorBoundaries / A11y / Deps):** **5 CONFIRMED** (`ISS-021`..`ISS-025`)
- **P3 (Edge Templates / Timezone / Reactive Ref):** **1 CONFIRMED/SUSPECTED** (`ISS-026`)
- **Total Catalogued Issues:** **26 grouped issues** (**25 CONFIRMED**, **1 mixed CONFIRMED + SUSPECTED** `logo_url` URI check).

---

## 4. Recommended Immediate First Implementation Task

**Execute Phase I-0 (`12-CORE-INFRASTRUCTURE-PLAN.md`) BEFORE any module work:**
1. Remove the `test-token-` bypass & email auto-provisioning in `masterAdminAuth.ts` / `masterAdminAuthRoutes.ts`; pass `x-myzkool-master-scope: "true"`.
2. Ship SQL hardening migration locking `public.profiles` (`school_id`, `role`, `custom_permissions`, signup trigger), `otp_requests`, `deletion_audit_logs`, and `hr_leave_requests` `WITH CHECK`.
3. Fix `getRequestPermissions()` merging in `auth.ts`/`permissions.ts`, secure `razorpayRoutes` (auth + raw webhook HMAC + Postgres idempotency) & `deletionRoutes`, enforce `APP_MASTER_KEY` fail-fast, and resolve the Vercel `/api/*` Express deployment target (`api/index.ts` / proxy).
