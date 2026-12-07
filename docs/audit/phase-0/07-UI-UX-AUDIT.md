# Stage 5 — UI/UX, Accessibility & Visual Architecture Audit

**Generated:** 2026-12-06  
**Scope:** Admin Panel (`src/pages/admin`, `src/components/admin`), Master Admin (`src/pages/master-admin`), Public Portals (`src/pages/public`).  
**Note on Browser Runtime Check:** Responsive visual checks across live viewports (`360px / 768px / 1024px / 1440px / 1920px`) with authenticated accounts are marked **BLOCKED** (requires staging/test user credentials and local dev server verification; static DOM/JSX, CSS, and accessibility audit is **CONFIRMED / MEASURED**).

---

## 1. Hardcoded UI Metrics, Mock Notifications & Identity Fallbacks (**CONFIRMED**)

1. **Dashboard KPI Fallbacks & Hardcoded Metrics (`P1`):**
   - `src/components/admin/dashboard/DashboardKpiCards.tsx:96`: Hardcodes `growth: "-6.8%"` directly in JSX, ignoring `kpis.pendingFeesGrowthPct`.
   - `DashboardKpiCards.tsx:52,64,79`: Hardcodes fallback values `"+3.2%"`, `"+2.4%"`, and `94.9%` (`kpis.attendanceRatePct ?? 94.9`).
   - `src/services/adminDashboardService.ts:116,118,125` & `src/pages/admin/Dashboard.tsx:55,57,64`: Hardcodes `studentsGrowthPct: 3.2`, `staffGrowthPct: 2.4`, `pendingFeesGrowthPct: -6.8` instead of computing period-over-period growth from DB.
   - `StudentStrengthChart.tsx:109-123`: Clicking the `"Attendance"` chart toggle ALWAYS renders *"Attendance Not Yet Recorded Today"* because `adminDashboardService.ts:294-304` never populates `attendanceCount`.
2. **Dummy Notification Bell & No-Op Action (`P1`):**
   - `src/components/admin/header/NotificationsDropdown.tsx:19-21,35-84,88`: Displays hardcoded badge `"3"` and 3 fabricated student/fee notifications, binds `"Mark all read"` to `onClick={() => {}}` (`:42`), and links `"View all activity logs →"` to `/admin/reports` (`ModulePlaceholder`).
3. **Hardcoded Brand / Person Names & Tenant Fallbacks in Production Code (`P1`–`P2`):**
   - Person/School defaults: `"Rashid Khan"` / `"Rashid"` / `"RK"` / `"admin@peaceconvent.edu"` / `"Peace Convent School"` appear in `Sidebar.tsx:345,530`, `AdminHeader.tsx:48`, `AdminProfileDropdown.tsx:44,47`, `Dashboard.tsx:25`, `DashboardWelcomeBanner.tsx:30`, ID card themes (`MinimalBlueWhiteTheme.tsx:17`, `ModernBlueYellowTheme.tsx:15`, `IdCardCustomizationPanel.tsx:242`), and Master Admin UI (`MasterAdminHeader.tsx:134,328`, `MasterAdminSearchModal.tsx:20`, `MasterAdminNotificationsMenu.tsx:78`).
   - Silent `"school-1"` fallback tenant ID: `ClassesSettings.tsx:96`, `StudentPromotionPipeline.tsx:73`, `StudentTCRegister.tsx:44`.
   - Hardcoded academic year strings & `<option>` lists: `AdminHeader.tsx:34`, `Dashboard.tsx:26`, `StudentList.tsx:57,160` default to `"2026–2027"`, whereas `SchoolSelector.tsx:192` defaults to `"2025–2026"`; `StudentProfile.tsx:1010-1055` hardcodes `<option value="ay-2026">`..`"Class 12"` in Re-admission modal.
4. **Master Admin Mock-Store Fallbacks (`P1`):**
   - When Supabase tables are empty or error, `masterAdminUserRoutes.ts:14-90,139-195`, `masterAdminBillingService.ts:67-441`, `masterAdminSupportService.ts:33-251`, `masterAdminSubscriptionService.ts:117,134-137`, `masterAdminSettingsService.ts:187-351`, and `masterAdminMonitoringService.ts:59-85` return or mutate fabricated in-memory arrays (`"Green Valley International School"`, `187640000`, `99.98%` uptime).

---

## 2. Broken / Misdirected Navigation & Placeholders (**CONFIRMED**)

- `AppRoutes.tsx:426` (`/admin/inventory`) & `AppRoutes.tsx:427` (`/admin/reports`) render `ModulePlaceholder.tsx` (`"No records configured yet for this module."`), while `Sidebar.tsx:178`, `ExploreModulesWidget.tsx:74`, and `NotificationsDropdown.tsx:88` actively link to them.
- **Help & Support Link (`Sidebar.tsx:509-515`):** Links `"Help & Support"` directly to `/admin/settings` (`SchoolSettingsPage`), as no tenant Help & Support page exists.
- **Broken Admin Links:**
  - `ExploreModulesWidget.tsx:47` routes `"Academics"` -> `/admin/settings/classes` instead of `/admin/academics`.
  - `AdmissionsOverviewWidget.tsx:56,98` & `adminDashboardService.ts:338` route `"New Inquiries"` -> `/admin/students` instead of `/admin/website/enquiries`.
  - `AdminProfileDropdown.tsx:51-64` points both `"Profile & Account"` and `"School Settings"` -> `/admin/settings`.
  - `AcademicYearDropdown.tsx:50-60` renders only 1 active year button with no year-switching handler.
  - `Sidebar.tsx:164-176` omits 3 Website sub-routes (`Navigation`, `CBSE Disclosure`, `Content Hub`) present in `WebsiteHeader.tsx:26-28` & `AppRoutes.tsx:368-370`.
  - `AdmissionEnquiriesPage.tsx:260-294` (`Applications` tab) lacks the `"Convert to Admission"` action present in the `Enquiries` tab.

---

## 3. Loading, Error States & Raw Browser Dialogs (**CONFIRMED**)

- **Missing / Silent Error Handling & Infinite Spinner Risk:**
  - `HrPayslipViewPage.tsx:14-16,34-36`: Missing `.catch()` leaves user on infinite `<Loader2>` spinner if request fails.
  - `HrReportsPage.tsx:32-39`: Uses `try/finally` with no `catch` or error banner.
  - `AttendanceDashboard.tsx:74-76`, `TransportDashboard.tsx:36-38,58-60`, `WebsiteAnalyticsPage.tsx:28-30`: Swallow fetch errors into `console.error` or `null` without UI feedback.
  - `StudentTCRegister.tsx:35,64`: Uses `isLoadingRef = useRef(true)` (non-reactive ref), preventing loading spinner updates.
- **Over 100 Raw `alert()` / `confirm()` / `prompt()` Calls:** Used pervasively for validation errors and destructive confirmations across Fees (`FeeStructuresPage.tsx` 20+ calls), Students (`StudentProfile.tsx` 13+ calls), Transport, Academics, HR, Website, and Master Admin — blocking asynchronous UI feedback and accessibility.

---

## 4. Accessibility & CSS Audit (**MEASURED**)

- **Un-typed `<button>` Elements:** **236** `<button>` tags in `src/pages/admin` / `src/components/admin` omit explicit `type="button"` or `type="submit"` (`FeeStructuresPage.tsx`: 42, `StudentBulkImport.tsx`: 14, `FeeTermsPage.tsx`: 13, `Sidebar.tsx:369`, etc.).
- **Unlabelled Icon-Only Buttons:** **46** icon-only buttons omit both `aria-label` and `title` (`GlobalSearchModal.tsx:177`, `TakeAttendance.tsx:273,631`, `ExamReportsPage.tsx:122`, `StudentProfile.tsx:1707,2894`, `FeeHeadsPage.tsx:865`, etc.).
- **Unassociated Form Labels:** **463** `<label>` tags omit `htmlFor=` (`StaffOnboardingWizardPage.tsx`: 37, `AcademicSessionsPage.tsx`: 21, `FeeSettingsPage.tsx`: 20, `ExamSetupPage.tsx`: 17, etc.).
- **Broken Tailwind/Font Utility Classes:**
  - `animate-in` / `fade-in` / `zoom-in-95` / `slide-in-from-*` are referenced in ~40+ files, but neither `tailwindcss-animate` nor `tw-animate-css` is installed or imported in `src/styles/globals.css`.
  - `font-display`, `font-body`, and `.font-handwritten` (`'Caveat'` in `globals.css:20-22`) lack `@theme` definitions and font stylesheet imports in `index.html:153`.

---

## 5. Minimal Design-System Direction (**RECOMMENDATION**)

Without performing a full visual rewrite, establish a compact shared UI primitive layer under `src/components/ui/`:
1. **Tokens (`src/styles/globals.css` `@theme`):** Formalize existing brand tokens (`--color-primary: #2158E0`, `--color-ink: #141A2E`, `--color-muted: #5B6478`, `--color-border: #E6EAF3`, `--font-sans: 'Inter'`, `--font-display: 'Plus Jakarta Sans'`) and install `tw-animate-css` (or remove dead `animate-in` classes).
2. **Core Accessible Primitives (6 components):** `<Button type="button|submit" loading>` · `<Modal>` + `<ConfirmDialog>` (replacing 100+ `alert`/`confirm`/`prompt`) · `<ToastProvider>` · `<FormField id label error>` (enforcing `htmlFor` + ARIA error linking) · `<DataTable loading emptyState errorState pagination>` · `<PageStateGuard>` (wrapping all pages + `ErrorBoundary` around `AdminShell`/`MasterAdminShell`).
3. **Browser Viewport Verification (`360px / 768px / 1024px / 1440px / 1920px`):** **BLOCKED** pending test environment server & test credentials.
