# Stage 1 & 2 — Frontend Architecture & Code Quality Audit

**Generated:** 2026-12-06  
**Status Labels:** All metrics are **MEASURED** unless marked **ESTIMATE**. All findings are **CONFIRMED** via exact source inspection citations.

---

## 1. Stack & Architecture Map (Stage 1 — CONFIRMED)

### Verified Versions & Config (`package.json`, `vite.config.ts`, `tsconfig.json`, `vercel.json`)
- **UI Framework:** React `19.0.1` + React DOM `19.0.1` (`package.json:28-29`), JSX transform `react-jsx` (`tsconfig.json:17`), zero legacy `ReactDOM.render`/`forwardRef`/`useFormState`.
- **Routing:** `react-router-dom` `7.18.3` (`package.json:30`), lazy route splitting in `src/routes/AppRoutes.tsx`.
- **Bundler:** Vite `6.2.3` (`package.json:47`), `@vitejs/plugin-react` `5.0.4`, Tailwind CSS v4 `4.1.14` + `@tailwindcss/vite` `4.1.14` (`package.json:34,44`).
- **Database / Auth SDK:** `@supabase/supabase-js` `2.116.0` (`package.json:20`), configured via `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` (`src/lib/supabase.ts:13-14`).
- **Auxiliary Libraries:** `zod` `4.6.5`, `exceljs` `4.4.0`, `qrcode` `1.5.4`, `leaflet` `1.9.4`, `lucide-react` `0.546.0`, `@google/genai` `2.4.0`, `razorpay` `2.9.8`.
- **Static Pre-Rendering:** `scripts/prerender-public.mjs` generates 12 static public routes + `app-shell.html` + `404.html` + `sitemap.xml` (`npm run build` output).
- **State Management:** React Context (`src/context/AuthContext.tsx` + `src/context/MasterAdminAuthContext.tsx`) + component `useState`. **No** server-state caching/query library (no TanStack Query / SWR).

### Repository File Inventory (**MEASURED**)
| Directory | Count | Notes |
|---|---|---|
| `src/` (`.ts`, `.tsx`, `.css`) | **486** | 167 pages, 148 components, 73 services, 23 routes, 23 types, 10 lib, 6 middleware, 8 utils, 2 workers, 2 context, 5 hooks |
| `packages/` | **18** | Shared RBAC permissions, shared types, Zod schemas (`@shared`) |
| `supabase/migrations/` | **82** | Incremental SQL migrations (`001`–`024` + timestamped `2026*`) |
| `tests/` | **116** (`115` `.ts`) | Standalone `npx tsx` test scripts (16 require `.env`/Supabase; 99 offline candidates) |
| `scripts/` | **73** | Build, prerender, backup, audit, and helper scripts |

---

## 2. Build, Lint & Type-Check Results (**MEASURED**)

| Check | Command | Outcome | Exact Output Summary |
|---|---|---|---|
| **Production Build** | `npm run build` | **PASS** (exit `0`, `57s` earlier verified) | `vite build` (2269 modules, 278 chunks; `dist/assets/exceljs.min-DDtgnAqz.js` **940.10 kB** / 271.11 kB gzip!) + `prerender-public.mjs` (12 routes) + `esbuild server.ts` -> `dist/server.cjs` (1.2 MB) |
| **Strict TypeCheck (`npm run lint`)** | `npx tsc --noEmit` | **FAIL** (exit `2`) | **46 TypeScript errors** across 9 files (blocks `.github/workflows/ci.yml:31`!) |

### Breakdown of the 46 TypeScript Errors (`npx tsc --noEmit` — MEASURED)
- `src/pages/admin/students/wizard/PrintAdmissionForm.tsx`: **13**
- `src/pages/admin/students/StudentProfile.tsx`: **9**
- `tests/test-previous-year-balance-system.ts`: **7**
- `src/pages/admin/students/wizard/StudentWizardStep2Guardian.tsx`: **6**
- `tests/test-admission-persistence-fixes.ts`: **5**
- `src/components/master-admin/schools/OverviewDirectoryTab.tsx`: **2**
- `src/pages/master-admin/MasterAdminSchools.tsx`: **2**
- `src/pages/public/ParentPayPage.tsx`: **1**
- `src/pages/master-admin/useSchoolsDirectory.ts`: **1**

---

## 3. Oversized Monoliths & Maintainability Metrics (**MEASURED**)

Static scan across `src/` (`486` files):
- **`any` type usages (`:\s*any\b|\bas any\b`):** **2,185** matches
- **Unscoped `.select('*')` queries:** **464** matches
- **Service-layer `localStorage` fallback references (`src/services/*.ts`):** **493** matches
- **`ErrorBoundary` coverage:** `src/components/common/ErrorBoundary.tsx:15-88` (which exposes raw `this.state.error.message` at `:57-61`) wraps ONLY `<PublicSchoolWebsite />` in `src/App.tsx:67-69,112-224` — **NOT** `<AdminShell />`, `<MasterAdminShell />`, `<AppRoutes />`, or `<App />`.

### Top 15 Largest Files Under `src/` (Line Counts — MEASURED)
1. `src/services/studentService.ts` — **5,880 lines**
2. `src/pages/admin/fees/FeeStructuresPage.tsx` — **4,018 lines**
3. `src/services/studentOperationsService.ts` — **3,655 lines**
4. `src/pages/admin/students/StudentProfile.tsx` — **3,345 lines**
5. `src/services/feeSetupService.ts` — **3,275 lines**
6. `src/services/studentFeeLedgerService.ts` — **2,322 lines**
7. `src/services/websiteService.ts` — **2,264 lines**
8. `src/services/previousFeeBalanceService.ts` — **1,912 lines**
9. `src/pages/admin/fees/FeeDashboard.tsx` — **1,898 lines**
10. `src/services/invoiceService.ts` — **1,877 lines**
11. `src/pages/admin/fees/FeeCollectPage.tsx` — **1,826 lines**
12. `src/services/transportAssignmentService.ts` — **1,766 lines**
13. `src/pages/admin/fees/FeeSettingsPage.tsx` — **1,713 lines**
14. `src/services/transportCoreService.ts` — **1,674 lines**
15. `src/pages/onboarding/ClassesSections.tsx` — **1,649 lines**

---

## 4. Split Data-Access Architecture & Boundary Violations (**CONFIRMED**)

The frontend has **two completely divergent API architectures** and several bypassed Express routers:
1. **Via Express `/api/*` (`src/lib/*Api.ts`):** Academics (`academicsApi.ts:35-72`), Examinations (`examinationsApi.ts:35-72`), Staff & HR (`hrApi.ts:36-73`), Website Admin/Public (`websiteApi.ts:54-77`).
2. **Bypassed Express Routers (Backend route exists with authz/Zod/audit, but React pages call direct browser `supabase.from(...)`):**
   - **Transport** (`server.ts:50` -> `transportRoutes.ts`): **Zero** pages call `/api/transport/*`; all 8 transport UI pages/drawers call `transportCoreService.ts` / `transportAssignmentService.ts` directly. Moreover, `src/pages/admin/transport/BulkAssignPage.tsx:206-233` queries `students`, `classes`, `sections`, `student_addresses`, `student_enrollments` (with `.select("*")`) directly inside the React component.
   - **Attendance** (`server.ts:51` -> `attendanceRoutes.ts`): All 6 attendance pages call `attendanceService.ts:59-100` directly in the browser.
   - **Previous Year Balance** (`server.ts:55` -> `previousBalanceRoutes.ts` which enforces RBAC/Zod/audit): `PreviousYearBalancePage.tsx:50`, `FeeReportsPage.tsx:53`, `ImportPreviousBalancesModal.tsx:21`, `StudentWizardStep8Fee.tsx:11` call `previousFeeBalanceService.ts` directly, bypassing Express Zod + audit checks.
   - **Data Deletion** (`server.ts:59` -> `deletionRoutes.ts`): `DataDeletionSettings.tsx:38-44` calls `deletionService.ts:31,51-60` directly via browser RPC/queries.
   - **Website Onboarding Split:** Admin CMS uses `/api/website`, whereas onboarding (`WebsiteSetup.tsx:17`, `Complete.tsx:20`) calls direct browser `websiteService.ts:98-108`.
3. **Browser-Only Modules (No Express Layer):** Students (`studentService.ts`, `studentOperationsService.ts`) and Fees (`feeSetupService.ts`, `collectionService.ts`, `FeeStructuresPage.tsx`, `ConcessionRulesPage.tsx`, `RefundsPage.tsx`, `FeeDashboard.tsx`) execute all mutations/queries from the browser via `supabase.from(...)`.
4. **Silent Auth Fallback in Switcher:** `src/context/AuthContext.tsx:757-786` calls `POST /api/schools/switch` and, on fetch error, falls back to direct browser `supabase.from("profiles").update({ school_id: newSchoolId })` (`AuthContext.tsx:777-786`).
5. **Server Code Imported in Client Bundle:** `Sidebar.tsx:28` imports `src/middleware/features.ts` (which imports `express` types at `:6`); `StudentBulkActions.tsx:13` imports `src/workers/notificationWorker.ts`.

---

## 5. Request Waterfalls, Polling, Re-Renders & Bundle Issues (**CONFIRMED**)

- **No Caching or In-Flight Deduplication:** Only one `AbortController` exists in `src/` (`StudentList.tsx:151,220-224`); only `studentFeeLedgerService.ts:52-66` has a local TTL map.
- **`AuthContext` Sequential Waterfall + Login Double-Fetch:** `initializeAuth` (`AuthContext.tsx:317-380`) chains `getSession -> resolveUserProfile (profiles -> schools -> profiles.update) -> getAuthorizedSchoolsForUser -> getCurrentAcademicYear`. Meanwhile `signIn` (`AuthContext.tsx:452-486`) triggers BOTH `onAuthStateChange` (`:403-406`) AND an explicit `await loadTenantContextForUser(data.user)` (`:480`), duplicating the full tenant boot sequence on every login.
- **Uncontrolled Polling:**
  - `Sidebar.tsx:267-269`: Polls `getPendingCount(school.id)` every `30s` continuously during admin session without checking `document.hidden`.
  - `MasterAdminMonitoring.tsx:38`: Polls `/api/master-admin/monitoring/health` every `15s` without visibility pause or `AbortController`.
- **Page-Level Waterfalls & N+1:**
  - `Dashboard.tsx:28-48` -> `adminDashboardService.ts:108-200` awaits fee metrics sequentially before running 12 `Promise.all` Supabase queries.
  - `FeeDashboard.tsx:702-864` fires `loadDashboardKPIs`, `loadRecentCollections`, and `loadTopPendingDues` with `selectedYearId === ""`, then re-fires all 3 after `getAcademicYearsForSchool` resolves; `recentSearch` (`831`) and `topSearch` (`860`) fire un-debounced queries on every keystroke.
  - `FeeStructuresPage.tsx:229-345` awaits 7 sequential queries (including redundant `getCurrentAcademicYear` at `:241`), followed by an **N+1 loop (`:281-343`)** invoking `getStructureStudentCounts` + `getStructureConfigItems` for every structure.
  - `StudentProfile.tsx:365-413` redundantly re-fetches `siblings`, `medical`, and `events` already loaded by `getStudentProfile` (`studentService.ts:1668-1700`), which itself incurs an extra `supabase.auth.getUser()` network roundtrip (`:279`) before fetching student data.
- **CSS & Bundle Defects:**
  - `exceljs` (**940.10 kB** uncompressed / **271.11 kB** gzip) is bundled without separation in `vite.config.ts:39-63`.
  - `tailwindcss-animate` / `tw-animate-css` is missing from `package.json`, yet `animate-in`, `fade-in`, `zoom-in-95`, `slide-in-from-*` are used across 40+ UI components (animations silently do nothing).
  - `font-display`, `font-body`, and `.font-handwritten` (`'Caveat'` in `globals.css:20-22`) have no `@theme` definitions or font `<link>` in `index.html:153`.

---

## 6. Dead Code & Placeholders (**CONFIRMED**)

- **Placeholders actively linked in UI:** `ModulePlaceholder.tsx:5-37` is mounted on `/admin/inventory` and `/admin/reports` (`AppRoutes.tsx:426-427`) and linked from `Sidebar.tsx:178`, `ExploreModulesWidget.tsx:74`, and `NotificationsDropdown.tsx:88`.
- **Hardcoded/No-op Notification Popover:** `NotificationsDropdown.tsx:5-99` shows 3 static mock items (`:49-83`) and a no-op `onClick={() => {}}` on `"Mark all read"` (`:42`).
- **Unreferenced Components/Services (0 imports):** `AdmissionsOverviewWidget.tsx` (183L), `PendingTasksWidget.tsx` (168L), `pinAuthService.ts` (217L), `staffService.ts` (505L), `subjectService.ts` (579L), `ledgerIntegrityJob.ts` (155L), `lateFeeJob.ts` (334L), `jobWorker.ts` (181L), and `runReminderJob` in `reminderJob.ts:75`.
