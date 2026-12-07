# Stage 7 — Dependency-Ordered Module Development Roadmap & Targets

**Generated:** 2026-12-06  
**Prerequisite Gate:** Phases **I-0** and **I-1** from `12-CORE-INFRASTRUCTURE-PLAN.md` **MUST** pass verification before executing any phase below.  
**Scope:** Strictly the **13 approved modules** (Dashboard, Settings, Academics, Students, Admissions, Fees, Transport, Attendance, Examination, Staff & HR, Website, Help & Support, Inventory). Library, Hostel, LMS, Communication, and native mobile apps are excluded.

---

## 1. Dependency-Ordered Module Sequence

### Phase M-1: Settings & Core School Structure (Classes/Sections Source of Truth)
- **Objective:** Consolidate Classes & Sections ownership, remove `"school-1"` fallbacks, and clean up `/admin/settings` routing.
- **Scope:** `SchoolSettingsPage`, `ClassesSettings` (preserve Parent Merge Tool as standalone utility), `DataDeletionSettings` -> `/api/deletion`, `AdminProfileDropdown`.
- **Changes:** Move Classes/Sections editing solely to `/admin/academics/classes`; point ExploreModules Academics card -> `/admin/academics`; expose Profile tab distinctly from School Settings.
- **Dependencies:** I-0, I-1.
- **Risks:** Admins used to editing classes under Settings need redirect banner to `/admin/academics/classes`.
- **Tests:** Settings + Deletion API authorization & cross-tenant isolation tests.
- **Acceptance Criteria:** Zero `"school-1"` literals; `/admin/settings/classes` redirects cleanly or houses Parent Merge only.
- **Rollback:** Restore previous route component mapping.

### Phase M-2: Academics & Student Core Unification (Promotion & Profiles)
- **Objective:** Consolidate the 3 duplicate Promotion engines into one transactional pipeline, fix Student Profile over-fetching, and split 5.8k-LOC monoliths.
- **Scope:** Students (`StudentList`, `StudentAdmissionWizard`, `StudentProfile`, `StudentTCRegister`, `StudentPromotionPipeline`) & Academics (`AcademicsPromotionPage`, `ClassesSectionsPage`, `curriculumOpsService`).
- **Changes:** Migrate Admission commit & Promotion execution to single ACID Postgres RPCs (`I-2`); load Re-admission `<option>`s dynamically from school AY/classes (`StudentProfile.tsx:1010-1055`); fix `StudentTCRegister` `useState` loading; eliminate redundant fetches in `StudentProfile`.
- **Dependencies:** M-1, I-2.
- **Risks:** Promotion & Admission edge cases (seat capacity, fee carry-forward) require staged dry-run validation.
- **Tests:** Promotion rollback test + bulk import + admission transactional RPC tests.
- **Acceptance Criteria:** Single canonical Promotion workflow; zero hardcoded `"Class 1"`/`"ay-2026"` options.
- **Rollback:** Feature flag legacy read views while RPC writes remain audited.

### Phase M-3: Admissions Funnel Unification (`Website Enquiries` <-> `Admissions`)
- **Objective:** Connect Website enquiries & online applications smoothly into the Admissions wizard without duplicating tables.
- **Scope:** `AdmissionEnquiriesPage`, `AdmissionsOverviewWidget`, `StudentAdmissionWizard`, `Sidebar.tsx`.
- **Changes:** Add `"Convert to Admission"` action on the `Applications` tab; add an Admissions Funnel tab/view resolving `admission_enquiries` + `website_admission_applications` + `student_drafts`; fix `AdmissionsOverviewWidget` links to `/admin/website/enquiries`.
- **Dependencies:** M-2.
- **Risks:** Orphaned conversion state if wizard closes mid-step — track `converted_student_id` idempotently.
- **Tests:** E2E enquiry -> application -> enrolled student conversion test.
- **Acceptance Criteria:** 1-click conversion works from both Enquiries and Applications with zero duplicate student creation.
- **Rollback:** Revert UI tab wiring.

### Phase M-4: Fees, Concessions & Online Collections Hardening
- **Objective:** Fix N+1 performance, race conditions (`payRefund`, `onlinePaymentService`), and 4,018-LOC UI monolith.
- **Scope:** `FeeDashboard`, `FeeStructuresPage` (split into sub-components), `FeeCollectPage`, `ConcessionRulesPage`, `RefundsPage`, `PreviousYearBalancePage`.
- **Changes:** Route Previous Year Balance & Fee writes through Express `/api/fees/*` + Zod; replace `FeeStructuresPage` N+1 loop with SQL summary view; store online fee order/webhook deduplication in Postgres (`onlinePaymentService`); add optimistic status lock to `payRefund`; move concession uploads to `school-private-assets`; add search debounce (`300ms`).
- **Dependencies:** I-0 (`ISS-003` Razorpay), I-2, M-2.
- **Risks:** High financial sensitivity — run double-entry reconciliation scripts before & after cutover.
- **Tests:** Concurrent `payRefund`, Razorpay fee capture replay, N+1 query count regression test, exact paise rounding checks.
- **Acceptance Criteria:** Zero `localStorage` payment idempotency; `FeeStructuresPage` initial load <= 2 API calls; zero raw `alert`/`confirm`.
- **Rollback:** Maintain read-compatible Postgres schema during UI split.

### Phase M-5: Attendance & Transport API Cutover + Bridge
- **Objective:** Connect Attendance & Transport frontends to their hardened Express APIs and remove direct JSX DB queries.
- **Scope:** All 6 Attendance pages, all 8 Transport pages (esp. `BulkAssignPage.tsx:206-233`), `TransportStaffPage`.
- **Changes:** Point `attendanceService` & `transport*Service` to `/api/attendance` & `/api/transport` (with RBAC from `I-1`); add error states to `AttendanceDashboard` & `TransportDashboard`; link `transport_staff` cleanly with `staff` (`HR`) so drivers appear seamlessly without duplicating documents.
- **Dependencies:** I-1, M-4 (for transport fee dues integration).
- **Risks:** `school_admin` blocked until `requireTransportPermission` is replaced in `I-1`.
- **Tests:** Driver/Teacher/Admin role matrix integration tests across `/api/attendance` & `/api/transport`.
- **Acceptance Criteria:** Zero direct browser `supabase.from` calls in Transport or Attendance.
- **Rollback:** Temporary toggle in `src/lib/*Api.ts` per module on staging only.

### Phase M-6: Staff & HR Runtime Verification & Stabilization
- **Objective:** Fix the minor HR findings discovered in audit and complete full live E2E + RLS verification.
- **Scope:** `src/pages/admin/hr/*`, `src/services/hr/*`, `20261206090000_hr_staff_management_system.sql`.
- **Changes:** Align private doc storage prefix `{school_id}/hr-documents/...` (`I-1`), fix `hr_leave_requests` `WITH CHECK` (`I-0`), add Zod to `/settings` + run/review endpoints, add error UI to `HrPayslipViewPage.tsx` & `HrReportsPage.tsx`, add `htmlFor` to wizard labels, verify payroll DB transaction RPC (`generateMonthlyPayrollRun` atomic).
- **Dependencies:** I-0, I-1.
- **Risks:** Payroll calculations & staff portal linking (`school_members`) need multi-role E2E testing.
- **Tests:** Live staging E2E: Onboard staff -> Attendance -> Approved Paid/LWP Leave -> Payroll Run -> Finalize -> A4 Payslip PDF -> Staff QR ID verification.
- **Acceptance Criteria:** HR module promoted from `Implemented but unverified` -> `Verified against acceptance criteria`.
- **Rollback:** Feature-hide `/admin/hr` submenu only if staging signoff fails.

### Phase M-7: Examination & Website Completion
- **Objective:** Finish Zod validation parity on Examination & Website APIs, close Website sidebar drift, and unify TC publication.
- **Scope:** `examinationsRoutes.ts`, `websiteRoutes.ts`, `websiteCbseRoutes.ts`, `Sidebar.tsx`, `WebsiteSetup.tsx`.
- **Changes:** Add remaining Zod schemas; switch `WebsiteSetup.tsx` onboarding to `/api/website`; align `Sidebar.tsx` Website links with `WebsiteHeader.tsx`; enforce `school_websites.published = true` on `website_posts_public_read`; add error banner to `WebsiteAnalyticsPage`; ensure `/api/examinations/results/compute` runs atomically.
- **Dependencies:** M-2, M-6 (teachers).
- **Risks:** Public school site cache invalidation when republishing.
- **Tests:** Unpublished site anon isolation test; marks approval -> report card PDF verification.
- **Acceptance Criteria:** All Website CMS & Exam transitions Zod-validated and audited.
- **Rollback:** Isolated router rollback.

### Phase M-8: Admin Dashboard Live Metrics & Notification Center
- **Objective:** Eliminate every hardcoded KPI fallback, fix UTC/IST attendance date, wire `StudentStrengthChart` attendance toggle, and implement real notifications.
- **Scope:** `Dashboard.tsx`, `DashboardKpiCards.tsx`, `StudentStrengthChart.tsx`, `NotificationsDropdown.tsx`, `GlobalSearchModal.tsx`, `adminDashboardService.ts`.
- **Changes:** Compute YoY/MoM KPI deltas via single Postgres summary RPC (fixing `academicYearId` filter on `classStrength` and IST date); query real `notifications` / `audit_logs` in `NotificationsDropdown` + implement `"Mark all read"`; render `AdmissionsOverviewWidget` & `PendingTasksWidget`; remove `"Rashid Khan"` / `"Peace Convent"` / `-6.8%` / `94.9%` literals; stop 30s unconditional sidebar polling.
- **Dependencies:** M-2, M-4, M-5.
- **Risks:** Expensive aggregate RPC — add `15s`–`30s` React Query cache + indexed materialized/summary query.
- **Tests:** Verify KPI cards display `0%` / `N/A` (never fake numbers) on empty school; verify IST 00:30 AM date accuracy.
- **Acceptance Criteria:** Zero hardcoded stats or dummy notifications anywhere in Dashboard/Header.
- **Rollback:** Revert Dashboard KPI RPC to safe `"—"` placeholders when delta unavailable.

### Phase M-9: Help & Support Portal (Tenant + Master Admin) & Inventory Build (or Clean Scope Gate)
- **Objective:** Replace the broken Help & Support redirect and `ModulePlaceholder` stubs (`/admin/inventory`, `/admin/reports`) with real database-backed modules (or remove unready entries from Sidebar until built).
- **Scope:**
  - **Help & Support:** Build real Supabase `support_tickets` / `support_ticket_messages` tenant submission & status view (`/admin/support` linked from `Sidebar.tsx:509`), migrating `masterAdminSupportService.ts` off `mockTicketsStore`.
  - **Admin Activity/Reports Hub:** Wire `/admin/reports` (or repoint `"View all activity logs"` -> audit/reports index) so zero links hit `ModulePlaceholder`.
  - **Inventory:** Either design & build real normalized `inventory_categories`, `inventory_items`, `inventory_stock_movements` (atomic DB stock adjustments), `inventory_issuances` + `/api/inventory` + UI, **or** temporarily remove `/admin/inventory` from `Sidebar.tsx` until Sprint allocation begins.
- **Dependencies:** I-1 (remove mock stores), I-3 (design system).
- **Risks:** Inventory scope creep (keep strictly asset/uniform/stationery stock register; do NOT turn into Library or PO procurement ERP unless scoped).
- **Tests:** Tenant ticket isolation RLS test + negative-stock guard concurrency test (for Inventory).
- **Acceptance Criteria:** Zero routes render `ModulePlaceholder`; zero Support calls hit `mockTicketsStore`.
- **Rollback:** Hide unlaunched nav items in Sidebar without dropping schemas.

---

## 2. Production Acceptance Targets & Measurement Methods

| Target Metric | Goal | Measurement Method | Suggested Adjustment? |
|---|---|---|---|
| **LCP (Largest Contentful Paint)** | `<= 2.5s` p75 | Real User Monitoring (`web-vitals` reporting on public & `/admin` routes) + Lighthouse throttled 4G trace in CI | Keep `<= 2.5s` on marketing pages; admin cold boot target `<= 3.0s` over Indian 4G until `exceljs` dynamic import lands (`I-3`) |
| **INP (Interaction to Next Paint)** | `<= 200ms` p75 | `web-vitals` INP telemetry + Playwright click-to-paint trace on heavy pages (`FeeCollectPage`, `StudentList`, `TakeAttendance`) | Keep `<= 200ms` (achievable after splitting 4k-LOC pages & virtualizing large tables) |
| **CLS (Cumulative Layout Shift)** | `<= 0.1` p75 | Lighthouse CI + `web-vitals` layout-shift observer | Keep `<= 0.1` (enforce fixed skeleton dimensions during loading states) |
| **Cached Navigation** | `<= 200ms` | TanStack Query warm-cache route transition timing (`performance.mark` from Link click to settled view) | Keep `<= 200ms` |
| **Read API Latency** | `p95 <= 300ms` | Structured Express server timing middleware (`X-Response-Time`) & Postgres `EXPLAIN ANALYZE` in staging (100-school seed) | Keep `p95 <= 300ms` (requires replacing per-req `auth.getUser` HTTP call with local JWKS verify in `I-4`) |
| **Duplicate Requests** | `0` duplicate queries per navigation | Playwright network interceptor asserting unique endpoint/query signatures on `/login -> /admin` & `/admin/fees` | Keep `0` |
| **Critical Security Findings** | `0` Critical/High (`P0`/`P1`) | Re-run static security/RLS test suite + `npm audit --omit=dev` gate in CI | Keep `0` (mandatory) |
| **Non-Functional Actions** | `0` dead buttons/placeholders | Automated route crawler checking all Sidebar/Header/Dashboard `<Link>`/`<button>` handlers & `ModulePlaceholder` count | Keep `0` (mandatory) |
| **Hardcoded Stats / Mock Fallbacks** | `0` in prod runtime | Static grep gate in CI (`mock*Store`, `"Rashid"`, `"Peace Convent"`, `"-6.8%"`, `"school-1"`) + empty-tenant render test | Keep `0` (mandatory) |
