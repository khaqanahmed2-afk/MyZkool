# Stage 5 — 13-Module Readiness Matrix & Dependency Map

**Generated:** 2026-12-06  
**Allowed Status Labels Strictly Enforced:** `Not implemented` | `Partially implemented` | `Implemented but unverified` | `Implemented with known issues` | `Verified against acceptance criteria`

---

## 1. 13-Module Scoring Matrix (14 Audit Criteria, 1–5 Scale + Status)

Legend for Columns (1–14):  
**C1** Data Model & Constraints · **C2** Tenant Isolation & RLS · **C3** Backend API Coverage · **C4** Authz/RBAC Enforcement · **C5** Validation (Zod/Server) · **C6** Transaction/Atomicity · **C7** Core Workflow Completeness · **C8** Financial/Logic Accuracy · **C9** Real DB vs Mock/Hardcoded · **C10** Error/Loading/Empty States · **C11** UI/UX & Responsive Quality · **C12** Accessibility · **C13** Cross-Module Integration · **C14** Automated Test Coverage

*(Ratings: 1 = Critical/Missing, 2 = Major Gaps, 3 = Moderate/Usable with Fixes, 4 = Solid/Minor Gaps, 5 = Verified Complete; **N/A** = Not Applicable.)*

| Module | C1 | C2 | C3 | C4 | C5 | C6 | C7 | C8 | C9 | C10 | C11 | C12 | C13 | C14 | Overall Status Label |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **1. Dashboard** | 3 | 3 | 1 | 2 | 1 | N/A | 3 | 2 | 2 | 2 | 3 | 2 | 2 | 2 | **Implemented with known issues** |
| **2. Students** | 4 | 3 | 1 | 2 | 3 | 2 | 4 | 4 | 3 | 3 | 3 | 2 | 3 | 3 | **Implemented with known issues** |
| **3. Admissions** | 4 | 3 | 2 | 2 | 3 | 2 | 3 | N/A | 4 | 3 | 2 | 2 | 2 | 3 | **Partially implemented** |
| **4. Academics** | 4 | 4 | 4 | 4 | 3 | 2 | 4 | N/A | 4 | 3 | 3 | 2 | 3 | 2 | **Implemented with known issues** |
| **5. Attendance** | 4 | 3 | 3 | 1 | 1 | 2 | 4 | 4 | 4 | 2 | 3 | 2 | 3 | 2 | **Implemented with known issues** |
| **6. Examination** | 4 | 4 | 4 | 4 | 3 | 3 | 4 | 4 | 4 | 3 | 4 | 2 | 3 | 2 | **Implemented with known issues** |
| **7. Fees** | 4 | 3 | 1 | 2 | 2 | 3 | 4 | 4 | 3 | 3 | 3 | 1 | 3 | 3 | **Implemented with known issues** |
| **8. Transport** | 4 | 3 | 3 | 1 | 1 | 3 | 4 | 4 | 3 | 2 | 3 | 2 | 3 | 2 | **Implemented with known issues** |
| **9. Staff & HR** | 4 | 4 | 4 | 4 | 3 | 2 | 4 | 4 | 4 | 2 | 3 | 2 | 4 | 2 | **Implemented but unverified** |
| **10. Website** | 4 | 4 | 4 | 4 | 3 | 3 | 4 | N/A | 4 | 2 | 3 | 2 | 3 | 2 | **Implemented with known issues** |
| **11. Inventory** | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | **Not implemented** |
| **12. Settings** | 3 | 3 | 2 | 2 | 2 | 3 | 3 | N/A | 3 | 3 | 3 | 2 | 2 | 2 | **Implemented with known issues** |
| **13. Help & Support** | 1 | 1 | 1 | 1 | 1 | N/A | 1 | N/A | 1 | 1 | 1 | 1 | 1 | 1 | **Not implemented** |

---

## 2. Module-by-Module Evidence Notes

1. **Dashboard (`Implemented with known issues`):** Hardcoded growth metrics (`DashboardKpiCards.tsx:52,64,79,96`), dummy notifications (`NotificationsDropdown.tsx:19-84`), UTC date skew (`adminDashboardService.ts:256`), `classStrength` ignores `academicYearId` (`:196-199`), unused widgets (`AdmissionsOverviewWidget.tsx`, `PendingTasksWidget.tsx`).
2. **Students (`Implemented with known issues`):** Feature-rich but browser-only DB writes (`studentService.ts` 5,880L), 22 TS errors across `PrintAdmissionForm.tsx`/`StudentProfile.tsx`/`Step2`, JS `rollbackStack` admission pipeline, `"school-1"` fallback (`StudentTCRegister.tsx:44`), hardcoded modal options (`StudentProfile.tsx:1010-1055`).
3. **Admissions (`Partially implemented`):** Wizard works, but workflow is split between `/admin/students/new` (`Sidebar.tsx:68`), `student_drafts`, and `/admin/website/enquiries` (`AdmissionEnquiriesPage.tsx`, whose Applications tab lacks a Convert button).
4. **Academics (`Implemented with known issues`):** Clean Express `/api/academics` layer + RBAC, but duplicates Classes/Sections (`/admin/settings/classes`) and Promotion (`/admin/students/promotion`); non-transactional promotion loop (`reportCardAndPromotionService.ts:529-749`).
5. **Attendance (`Implemented with known issues`):** `/api/attendance` bypassed by UI (`attendanceService.ts` direct browser calls), ALL 13 Express endpoints miss `requirePermission`, `AttendanceDashboard.tsx:74` hides errors, non-transactional save loop.
6. **Examination (`Implemented with known issues`):** Clean `/api/examinations` + RBAC; partial Zod omissions (`:196,230,515,561,582,634`); report card PDF + marks entry unverified against live DB.
7. **Fees (`Implemented with known issues`):** Huge browser-direct codebase (`FeeStructuresPage.tsx` 4,018L, `feeSetupService.ts` 3,275L); N+1 structure loading; `onlinePaymentService.ts` uses `localStorage` idempotency; `refundService.ts:120-164` lacks transaction; `/api/fees/previous-balance` bypassed by UI; `FeeStructuresPage` has 42 untyped buttons + 20+ `alert`/`confirm`.
8. **Transport (`Implemented with known issues`):** `/api/transport` bypassed by all UI pages (`BulkAssignPage.tsx:206-233` queries DB directly in JSX); `requireTransportPermission` (`features.ts:240-263`) locks out `school_admin` & ignores GETs; `transport_staff` duplicates HR `staff` + legacy `staff_documents`.
9. **Staff & HR (`Implemented but unverified`):** Complete 19-table schema, `/api/hr` Express + Zod + audit + integer-paise payroll, and 11 sidebar pages created in local WIP, passing `6/6` offline unit/security/sidebar tests and production build, **but unverified in browser/live end-to-end runtime**; minor missing `.catch()` in `HrPayslipViewPage.tsx` & `HrReportsPage.tsx`.
10. **Website (`Implemented with known issues`):** Admin CMS uses `/api/website`, whereas onboarding (`WebsiteSetup.tsx`) uses direct browser `websiteService.ts`; 3 CMS routes missing from Sidebar; `WebsiteAnalyticsPage.tsx:28-30` suppresses errors.
11. **Inventory (`Not implemented`):** `/admin/inventory` renders `<ModulePlaceholder />` (`AppRoutes.tsx:426`); zero tables, routes, or services exist.
12. **Settings (`Implemented with known issues`):** `SchoolSettingsPage.tsx` works; `ClassesSettings.tsx:96` has `"school-1"` fallback & duplicates Academics; `deletionRoutes.ts` lacks `requireSchoolContext` & RBAC; `Sidebar.tsx` directs Help & Support + Profile here.
13. **Help & Support (`Not implemented`):** No tenant support page/API exists (`Sidebar.tsx:509-515` points to `/admin/settings`). Master Admin support uses `mockTicketsStore` (`masterAdminSupportService.ts`).

---

## 3. Module Dependency & Duplicate-Source-of-Truth Map

```mermaid
flowchart LR
  Website["Website & Enquiries\n(admission_enquiries / website_admission_applications)"] -->|"Manual partial convert"| Admissions["Admissions\n(student_drafts / Step1-8 Wizard)"]
  Admissions -->|"admitStudentTransactional (non-ACID)"| Students["Students\n(students / student_enrollments)"]
  Settings["Settings\n(classes / sections duplicate UI)"] -.->|"Overlaps"| Academics["Academics\n(classes / sections / subjects)"]
  Students -->|"3 separate promotion flows!"| Promotion["Promotion Batches\n(Student Ops vs Academics vs Exams)"]
  Students --> FeeLedger["Fees\n(student_dues / fee_ledger)"]
  Transport["Transport\n(route_assignments / transport_staff)"] -->|"Billing sync + separate staff table"| FeeLedger
  Transport -.->|"Legacy staff_documents"| HR["Staff & HR\n(staff / hr_* tables)"]
  Academics -->|"teacher_subject / class_teacher FK"| HR
  Students & FeeLedger & Attendance & Admissions -->|"Bypassed year filter on classStrength"| Dashboard["Dashboard & Global Search"]
```

### Duplicate Sources of Truth Flagged
1. `classes` & `sections` edited in BOTH `/admin/academics/classes` and `/admin/settings/classes`.
2. Promotion written by 3 services (`studentOperationsService.ts`, `curriculumOpsService.ts`, `reportCardAndPromotionService.ts`).
3. Transfer Certificates split across `student_transfer_certificates` and `website_public_tc_records`.
4. Staff directories split across `staff` (`HR` + `Academics`) and `transport_staff` (`Transport` + legacy `staff_documents`).
5. Website config split between `/api/website` (Admin CMS) and browser `websiteService.ts` (Onboarding).
6. Previous year balance split between `/api/fees/previous-balance` (Express + RBAC) and direct browser `previousFeeBalanceService.ts` + `class_sections` vs `sections`.
