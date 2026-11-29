# MyZkool — Complete Fee Management System Audit

**Audit Date:** 2026-11-29  
**Scope:** Read-only forensic audit of UI pages, components, services, backend routes, SQL migrations, and live Supabase PostgreSQL database (`nzphjfsgtkbvfrevduek`, Postgres 17).  
**Restrictions Observed:** Zero application code modified, zero migrations executed, zero financial records altered, zero student PII or database credentials exposed.

---

## 1. Executive Summary

The MyZkool Fee Management System is a **partially migrated hybrid architecture** caught between an early `localStorage` prototype and a newer Supabase PostgreSQL RPC backend. While core **Fee Structure Management**, **Transport Management**, **Fee Collection (`collect_fees` RPC)**, **Fee Dashboard**, and **Student Fee Ledger** are backed by real Supabase tables and atomic PostgreSQL RPCs, a large portion of the surrounding financial operations—including **Cheque Management**, **Day Closing**, **Academic Year Transition**, **Late Fee Accrual**, **Automated Reminders**, **Previous Year Balance Import**, and **Online Parent Payments**—still read/write `localStorage` only or contain non-functional stubs.

### Live Database Health Snapshot (Aggregate, Zero PII)
Read-only queries against the live Supabase database (`public` schema) revealed:
- **Student Dues (`student_dues`):** 392 rows total (`13` paid, `230` pending, `143` waived, `6` cancelled, `0` partial, `0` overdue). Gross: ₹5,68,600 (`56,860,000` paise), Concessions: ₹2,17,400 (`21,740,000` paise), Net: ₹3,51,200 (`35,120,000` paise), Paid: ₹20,200 (`2,020,000` paise), Balance: ₹3,26,200 (`32,620,000` paise).
- **Balance Invariant Mismatch (`6` rows):** The `6` cancelled dues (`480,000` paise net) have `balance_paise = 0` while `net_paise - paid_paise = 480,000`, because `cancel_invoice` sets `status = 'cancelled'` without zeroing `net_paise` or `balance_paise` consistently.
- **Ledger vs. Dues Drift:** `fee_ledger` has `due_created` (`+63,620,000`), `adjustment` (`-7,240,000`), `concession` (`-21,740,000`), `payment` (`-3,270,000`), `reversal` (`+50,000`) = net `31,420,000` paise, whereas active `student_dues.balance_paise` = `32,620,000` paise. The `1,200,000` paise (₹12,000) difference equals `fee_credits.remaining_paise` (`3` advance-only receipts with `0` `fee_receipt_items`).
- **Dormant/Unused Modules in Live DB:** `0` rows in `fee_settings`, `late_fee_rules`, `student_concessions`, `fee_refunds`, `day_closings`, `online_payment_orders`, `school_gateway_credentials`, `fee_reminder_rules`, `fee_followups`, and `0` cheque rows in `fee_payments`.

### Severity Summary
| Severity | Count | Key Highlights |
|---|---|---|
| **Critical** | 7 | Cross-tenant `SECURITY DEFINER` leak in `get_student_billing_ledger_summary` (granted to `anon`); `localStorage`-only split-brain in `dayCloseService`, `chequeService`, `yearCloseService`, `reminderJob`, `onlinePaymentService`; `lateFeeJob` discards DB writes; `previousFeeBalanceService.applyPreviousBalancesImport` is a no-op stub; duplicate dues generation via `localStorage` check in `feeDuesService`; missing RBAC in all fee RLS policies. |
| **High** | 9 | `cancel_receipt` omits `fee_ledger` reversal for advance credits; `cancel_invoice` leaves stale `balance_paise`; `get_fee_dashboard_metrics` overwrites `p_class_id` filter on outstanding/overdue; `get_student_fee_management_data` duplicates rows if >1 active fee assignment; `refundService` lacks balance validation & atomic credit deduction; `bulk_assign_fee_structure` omits transport boundary & RTE ledger logic; `FeeReportsPage` hardcodes KPI trends and filter IDs; `ConcessionRulesPage` Edit & `LateFeeRulesPage` Edit are broken; `RefundsPage` hardcodes `"std-general"`. |
| **Medium** | 8 | UTC vs. IST off-by-one date bugs in `feeSetupService`, `feeDashboardService`, `concessionService`; `feeCredits` not scoped by `academic_year_id` in dashboard/summary RPCs; `v_fee_outstanding` excludes `'overdue'`/`'unpaid'`; `FeeNavHeader` CSS `overflow-x-auto` clips dropdowns; `Sidebar.tsx` false-positive active state on `/admin/fees/dashboard`; `InvoiceDetailPage` hardcoded fallbacks & URL param mismatch (`?student_id=` vs `?student=`); `ImportInvoicesModal` fake `setTimeout`; `FeeStructuresPage` N+1 query pattern. |
| **Low** | 4 | Duplicate RLS policies (`day_closings`, `fee_receipts`); redundant FKs & legacy UUID array columns alongside junction tables; dead components (`CollectFeeDrawer.tsx`, legacy `studentLedger/*` tabs); `FeeSetupChecklist` hardcoded `false` flags. |

---

## 2. Current System Architecture

### Frontend Layer (React + TypeScript + Vite)
- **Routing (`src/routes/AppRoutes.tsx`):** Registers 24 `/admin/fees/*` routes with heavy aliasing (`/dues`, `/assign`, `/invoices` all map to `InvoicesPage`; `/reminders`, `/dues-report`, `/defaulters` all map to `DuesRemindersPage`; `/receipt-preview` registered both standalone and inside `AdminShell`).
- **UI Pages (`src/pages/admin/fees/*`):** 19 page components. Only 7 use `FeeNavHeader`; 12 implement custom headers.
- **Service Layer (`src/services/*`):** 20+ client-side TypeScript services calling Supabase JS (`supabase.from(...)` / `supabase.rpc(...)`) directly from the browser, with `localStorage` fallbacks (`myzkool_*_${schoolId}`).

### Backend Layer (`server.ts` & `src/routes/*`)
- **Express Server (`server.ts`):** Mounts `razorpayRouter` (SaaS school subscriptions only), `/api/transport`, `/api/attendance`, `/api/deletion`, and `/api/master-admin/*`.
- **Gap:** **Zero Express API routes and zero server-side cron/background jobs exist for student fee management.** All scheduled jobs (`lateFeeJob.ts`, `ledgerIntegrityJob.ts`, `reminderJob.ts`, `onlinePaymentService.runOnlineReconciliationJob`) are client-side functions.

### Database Layer (Supabase PostgreSQL 17)
- **34 Fee & Transport Tables + 4 Views (`v_fee_outstanding`, `v_fee_day_book`, `v_fee_concession_register`, `v_fee_cancelled_receipts` with `security_invoker=true`).**
- **Integer Paise Standard:** Monetary values are stored as `BIGINT` in paise (`*_paise`), avoiding floating-point drift in DB storage.
- **RPC-Backed Operations:** `collect_fees`, `cancel_receipt`, `cancel_invoice`, `assign_fee_structure_to_eligible_students`, `preview_fee_structure_assignment`, `bulk_assign_fee_structure`, `check_fee_structure_can_delete`, `get_fee_dashboard_metrics`, `get_fee_collections_summary`, `get_dashboard_recent_collections`, `get_dashboard_top_pending_dues`, `get_student_fee_management_data`, `get_student_billing_ledger_summary`.

---

## 3. Existing Pages and Features Inventory

| Feature / Page | Route(s) | Primary File(s) | Status | Backend Backing |
|---|---|---|---|---|
| **Fee Dashboard** | `/admin/fees`, `/admin/fees/dashboard` | `src/pages/admin/fees/FeeDashboard.tsx`, `src/services/feeDashboardService.ts` | **Working** (filter bug on class-scoped outstanding) | Supabase RPCs |
| **Setup Checklist** | `/admin/fees/setup` | `src/pages/admin/fees/FeeSetupChecklist.tsx` | **Broken** (4 of 6 checks hardcoded `false`) | `feeSetupService` + `localStorage` |
| **Fee Heads** | `/admin/fees/setup/heads` | `src/pages/admin/fees/FeeHeadsPage.tsx` | **Working** | Supabase `fee_heads` |
| **Fee Terms / Cycles** | `/admin/fees/setup/terms` | `src/pages/admin/fees/FeeTermsPage.tsx` | **Working** (AY lookup via `localStorage`, UTC date shift) | Supabase `fee_terms` |
| **Fee Structures** | `/admin/fees/setup/structures`, `/structures` | `src/pages/admin/fees/FeeStructuresPage.tsx` | **Working** (Preserve; N+1 load on mount) | Supabase + RPCs |
| **Discounts & Concessions** | `/admin/fees/setup/concessions` | `src/pages/admin/fees/ConcessionRulesPage.tsx`, `src/services/concessionService.ts` | **Incomplete** (Edit opens blank form; revoke wipes all dues) | Supabase `concession_rules`, `student_concessions` |
| **Late Fee Rules** | `/admin/fees/setup/late-fees` | `src/pages/admin/fees/LateFeeRulesPage.tsx`, `src/services/lateFeeJob.ts` | **Broken** (No edit/delete UI; job never writes to Supabase) | Supabase `late_fee_rules` (rules only) |
| **Fee & Receipt Settings** | `/admin/fees/setup/settings`, `/invoice-settings` | `src/pages/admin/fees/FeeSettingsPage.tsx` | **Working** (hardcoded school fallbacks if empty) | Supabase `fee_settings` |
| **Collect Fee** | `/admin/fees/collect` | `src/pages/admin/fees/FeeCollectPage.tsx`, `src/components/admin/fees/useCollectFeeDrawer.ts` | **Working** (WhatsApp send is stubbed toast) | Supabase `collect_fees` RPC |
| **Collections / Receipts** | `/admin/fees/collections`, `/receipts` | `src/pages/admin/fees/FeeCollectionsPage.tsx`, `src/services/feeCollectionsQueryService.ts` | **Working** (client-side pagination; misses refunded status) | Supabase `fee_receipts` + RPC |
| **Student Fee Management (Invoices)** | `/admin/fees/invoices`, `/dues`, `/assign` | `src/pages/admin/fees/InvoicesPage.tsx` | **Misnamed / Working** (student summary, not invoice list) | Supabase `get_student_fee_management_data` RPC |
| **Invoice Detail** | `/admin/fees/invoices/:id` | `src/pages/admin/fees/InvoiceDetailPage.tsx`, `src/services/invoiceService.ts` | **Broken / Orphaned** (no inbound links; fake fallbacks) | Supabase `student_dues` |
| **Receipt Preview** | `/admin/fees/receipt-preview` | `src/pages/admin/fees/ReceiptPreviewPage.tsx` | **Working** (preview template) | `fee_settings` + `sessionStorage` |
| **Student Fee Ledger** | `/admin/fees/students/:id` | `src/pages/admin/fees/StudentLedgerPage.tsx`, `src/services/studentFeeLedgerService.ts` | **Working** (page route orphaned; drawer works; `refunds=0` hardcoded) | Supabase + RPC |
| **Dues & Reminders** | `/admin/fees/reminders`, `/dues-report`, `/defaulters` | `src/pages/admin/fees/DuesRemindersPage.tsx`, `src/services/duesRemindersService.ts` | **Incomplete** (`reminderJob` is `localStorage`-only; hardcoded filter fallbacks) | Supabase `notification_outbox` (manual) |
| **Fee Reports** | `/admin/fees/reports` | `src/pages/admin/fees/FeeReportsPage.tsx`, `src/services/feeReportsService.ts` | **Broken / Misleading** (hardcoded trend % & filter IDs) | Client-side Supabase queries |
| **Cheque Register** | `/admin/fees/cheques` | `src/pages/admin/fees/ChequeRegisterPage.tsx`, `src/services/chequeService.ts` | **Broken** (`localStorage`-only; 0 Supabase queries) | `localStorage` only |
| **Day Closing** | `/admin/fees/day-close` | `src/pages/admin/fees/DayClosePage.tsx`, `src/services/dayCloseService.ts` | **Broken** (`localStorage`-only; disconnected from `collectionService`) | `localStorage` only |
| **Refunds** | `/admin/fees/refunds` | `src/pages/admin/fees/RefundsPage.tsx`, `src/services/refundService.ts` | **Broken** (no student picker, hardcodes `"std-general"`, no credit deduction) | Supabase `fee_refunds` |
| **Previous Year Balance** | Admission Wizard / Modal | `ImportPreviousBalancesModal.tsx`, `src/services/previousFeeBalanceService.ts` | **Broken** (`applyPreviousBalancesImport` is a no-op stub) | None (stub) |
| **Academic Year Transition** | No UI page | `src/services/yearCloseService.ts`, `feeService.carryForward` | **Missing UI / Broken Service** (`localStorage`-only; `carryForward` is no-op) | `localStorage` only |
| **Online Parent Payments** | No active UI route verified | `src/services/onlinePaymentService.ts` | **Incomplete / Stubbed** (OTP, orders, capture use `localStorage`) | Mixed `localStorage` / Supabase |

---

## 4. Database Schema and Relationships

### Core Fee Tables
- **Configuration:** `fee_heads`, `fee_terms`, `fee_structures`, `fee_structure_items`, `fee_structure_item_terms`, `fee_structure_classes`, `fee_structure_sections`, `fee_settings` (84 columns), `concession_rules`, `concession_rule_fee_heads`, `late_fee_rules`, `late_fee_rule_fee_heads`, `fee_reminder_rules`, `fee_reminder_templates`.
- **Student Billing & Ledgers:** `student_fee_assignments`, `student_dues`, `student_concessions`, `student_concession_fee_heads`, `fee_ledger` (immutable via `trg_fee_ledger_immutable` & `trg_fee_ledger_prevent_delete`), `fee_credits`.
- **Collections & Operations:** `fee_receipts`, `fee_receipt_items`, `fee_payments`, `fee_refunds`, `day_closings`, `fee_followups`, `fee_outbox`, `fee_audit_log`.
- **Online Payments:** `school_gateway_credentials`, `online_payment_orders`, `online_payment_order_students`, `online_payment_order_dues`, `gateway_webhook_events`, `parent_pay_tokens`, `parent_pay_sessions`.

### Schema & Relationship Issues
1. **Duplicate / Conflicting Table Declarations (`010_fees.sql` vs `011_fee_collection.sql`):**
   - `fee_receipts.collected_by` and `day_closings.closed_by` were declared referencing `auth.users(id)` in `010_fees.sql` and re-declared referencing `public.profiles(id)` in `011_fee_collection.sql` (silently skipped).
   - Both tables have duplicate permissive `FOR ALL` RLS policies (`"Day closings tenant isolation"` + `"day_closings_isolation"`; `"Fee receipts tenant isolation"` + `"fee_receipts_school_isolation"`).
2. **Overlapping / Duplicate Foreign Keys:** Live `information_schema` inspection shows `fee_credits`, `fee_ledger`, `fee_receipt_items`, `fee_receipts`, `fee_refunds`, `student_concessions`, `student_dues`, and `student_fee_assignments` carry 2–3 overlapping FKs per column (e.g., `fee_ledger.student_id` has both `CASCADE` single-column FK and `RESTRICT` composite `(school_id, student_id)` FK).
3. **Dual-Storage Arrays vs. Junction Tables:** `022_multi_tenant_isolation_hardening.sql` added junction tables (`fee_structure_classes`, `concession_rule_fee_heads`, etc.) without dropping legacy array columns (`class_ids`, `section_ids`, `student_ids`, `fee_head_ids`).
4. **Unique Constraint Collision (`010_fees.sql:175-177`):** `unique_due_per_student_head_term` does not include `WHERE status <> 'cancelled'`, causing `23505` duplicate key errors if a due is cancelled and regenerated.
5. **Redundant Outbox Tables:** `fee_outbox` (`011_fee_collection.sql`) coexists with `notification_outbox` (`20261016120000`).

---

## 5. Complete Financial Workflow

Tracing the end-to-end lifecycle:
`Fee Structure` → `Student Assignment` → `Due Generation` → `Invoice` → `Payment Collection` → `Payment Allocation` → `Ledger` → `Receipt` → `Reports`

1. **Fee Structure → Student Assignment:** `FeeStructuresPage` creates `fee_structures` + `fee_structure_items` and calls `assign_fee_structure_to_eligible_students` or `bulk_assign_fee_structure`. **Authoritative Source:** `fee_structures` + `student_fee_assignments`.
2. **Due Generation:** `student_dues` rows are created with `gross_paise`, `concession_paise`, `net_paise`, `balance_paise`, and `trg_student_dues_ensure_invoice_no` assigns `invoice_no`. **Gap:** `feeDuesService.generateDues` checks `localStorage` for existing dues, risking duplicates; `bulk_assign_fee_structure` omits transport 15-day overlap and RTE ledger entries in its fallback branch.
3. **Invoice:** `student_dues` acts as both line-item due and invoice (grouped by `invoice_no`). `InvoicesPage` actually shows student summaries, while `InvoiceDetailPage` is orphaned.
4. **Payment Collection & Allocation:** `FeeCollectPage` (`useCollectFeeDrawer.ts` + `feeAllocation.ts`) computes oldest-first or manual allocation client-side and calls `collect_fees` RPC. The RPC atomically locks `student_dues FOR UPDATE`, inserts `fee_receipts`, `fee_payments`, `fee_receipt_items`, updates `student_dues`, inserts `fee_credits` (for advance), and appends `fee_ledger`. **Gap:** `applyAdvanceCredit` is never called by `collect_fees`; `collect_fees` does not check `day_closings` or `academic_year_id` match on `p_allocations`.
5. **Ledger:** `fee_ledger` is append-only/immutable. **Authoritative Source for Student Statement:** `student_dues` (charges/concessions/balances) + `fee_receipts` (collections) + `fee_credits` (unallocated advances), because `fee_ledger` currently mixes advance credits (`due_id IS NULL`) without corresponding reversal on receipt cancellation.
6. **Receipt & Reports:** `FeeCollectionsPage` reads `fee_receipts` + `get_fee_collections_summary` RPC. `FeeReportsPage` aggregates client-side from `student_dues` & `fee_receipts` (with hardcoded trend badges). `DayClosePage` and `ChequeRegisterPage` read `localStorage` only.

---

## 6. Working Features

1. **Fee Structure Management** (`src/pages/admin/fees/FeeStructuresPage.tsx`, `src/services/feeSetupService.ts`, `assign_fee_structure_to_eligible_students` RPC): Creating, duplicating, deactivating, archiving, and assigning class/section fee structures works end-to-end with Supabase. *(Preserve)*
2. **Transport Management & Transport Billing** (`src/pages/admin/transport/*`, `src/services/transportAssignmentService.ts`, `20261017230000_transport_billing_hardening.sql`): Route/stop/zone pricing and transport assignments integrate with `student_dues` (`107` transport dues in live DB). *(Preserve)*
3. **Fee Heads & Fee Settings** (`FeeHeadsPage.tsx`, `FeeSettingsPage.tsx`): CRUD for fee heads and branding/template settings persist to Supabase (`fee_heads`, `fee_settings`).
4. **Core Fee Collection (`collect_fees` RPC)** (`FeeCollectPage.tsx`, `useCollectFeeDrawer.ts`, `collectionService.ts`): Atomic multi-mode payment collection, idempotency key support, receipt numbering (`next_receipt_no`), and due status updates (`pending` → `paid`/`partial`) work reliably in Supabase.
5. **Fee Dashboard (`FeeDashboard.tsx`)**: Real-time KPIs, 12-month bar chart, mutually exclusive donut chart, and top pending dues pagination work against Supabase RPCs (aside from the `p_class_id` outstanding filter bug).
6. **Student Fee Ledger Drawer (`StudentFeeLedgerDrawer.tsx`, `StudentFeeLedgerView.tsx`)**: Displays reconciled fee breakdown, invoices/receipts, credits/concessions, transport, and ledger journal.
7. **Previous Balances Template & Validation** (`previousFeeBalanceService.validatePreviousBalancesImport`): CSV parsing and validation work (though `apply` is stubbed).

---

## 7. Broken Features

| # | Severity | Feature | Exact Location | Root Cause & Evidence | Impact | Recommended Solution |
|---|---|---|---|---|---|---|
| B1 | **Critical** | **Day Closing** | `src/services/dayCloseService.ts:12,61-69`, `src/pages/admin/fees/DayClosePage.tsx:36` | `supabase` is imported but never called; `getDaySummary`, `closeDay`, `reopenDay` use `localStorage` only, while `collectionService.ts:76` queries Supabase `day_closings`. | Day Close always shows ₹0 in production and never blocks backdated edits in Supabase. | Implement atomic Supabase RPCs (`get_day_close_summary`, `close_day`, `reopen_day`) reading `fee_receipts`/`fee_payments`/`fee_refunds`. |
| B2 | **Critical** | **Cheque Register & Bounce** | `src/services/chequeService.ts:15,36-192`, `src/pages/admin/fees/ChequeRegisterPage.tsx` | `supabase` imported on L15, unused; `getCheques`, `updateChequeStatus`, `bounceCheque` read/write `localStorage` only. | Cheque clearing/bouncing never updates `fee_payments`, `student_dues`, or `fee_ledger` in DB. | Move cheque queries to Supabase `fee_payments` (`mode='cheque'`) and create atomic `bounce_cheque` RPC. |
| B3 | **Critical** | **Late Fee Accrual Job** | `src/services/lateFeeJob.ts:179-189,251-256`, `src/pages/admin/fees/LateFeeRulesPage.tsx:133-135` | `runLateFeeJob` & `waiveLateFee` only persist mutations when `!isSupabaseConfigured`; `LateFeeRulesPage` Edit button has no `onClick`. | Late fees are never persisted to Supabase; rules cannot be edited or disabled. | Create server-side/RPC `apply_late_fees` & `waive_late_fee`; wire Edit/Toggle/Delete in `LateFeeRulesPage`. |
| B4 | **Critical** | **Previous Year Balance Import** | `src/services/previousFeeBalanceService.ts:112-148`, `20261126110000_student_previous_year_balance.sql` | `applyPreviousBalancesImport` queries `students` and does nothing (`// Record previous balance...`), returning `appliedCount: validRows.length`. `get_student_billing_ledger_summary` hardcodes `opening_balance_paise: 0`. | Users see "Success" while zero balances are imported or billed. | Create atomic RPC to insert `opening_balance`/`previous_balance` dues + `fee_ledger` entries and surface in `get_student_billing_ledger_summary`. |
| B5 | **Critical** | **Duplicate Dues Generation** | `src/services/feeDuesService.ts:448,536-547` | `previewDuesGeneration` and `generateDues` read `existingDues` from `localStorage` even in Supabase mode and never persist `student_fee_assignments`. | Re-running dues generation in Supabase mode attempts duplicate inserts or creates orphaned dues without assignment records. | Query Supabase `student_dues` & `student_fee_assignments` directly, or delegate exclusively to atomic SQL RPCs. |
| B6 | **High** | **Refunds Workflow** | `src/pages/admin/fees/RefundsPage.tsx:42,68,80,112`, `src/services/refundService.ts:29-78,126-206` | `RefundsPage` has no student selector (hardcodes `"std-general"`), reads AY from `localStorage`, and `refundService` lacks balance/credit validation, atomic `status='approved'` guard, and `fee_credits` deduction. | Refunds cannot be filed for real students from UI; paid refunds corrupt `fee_ledger` vs `student_dues` reconciliation. | Add student/receipt picker to `RefundsPage`, load AY from `academicService`, and implement atomic `process_fee_refund` RPC. |
| B7 | **High** | **Fee Reports KPI Trends & Filters** | `src/pages/admin/fees/FeeReportsPage.tsx:398-486,567,590,613,636,657` | All 5 KPI trend badges (`↑ 12%`, `↑ 18%`, etc.) are static JSX strings; filter dropdowns use hardcoded IDs (`year-2025-2026`, `cls-nursery`). `getOutstandingReport` & `getDayBookReport` (`feeReportsService.ts:915-1054`) read `localStorage` only. | Reports display fabricated trends and return empty data when filters are selected. | Bind KPI trends to computed values, populate filters from DB, and replace client-side aggregation with SQL RPCs. |
| B8 | **High** | **Setup Checklist** | `src/pages/admin/fees/FeeSetupChecklist.tsx:104-114` | `structures`, `concessions`, `late_fees`, `settings` checks are hardcoded to `false`; `terms` reads `localStorage`. | Onboarding checklist is permanently stuck incomplete. | Query real counts from `feeSetupService` / Supabase. |
| B9 | **High** | **Concession Edit & Revoke** | `src/pages/admin/fees/ConcessionRulesPage.tsx:393-422`, `src/services/concessionService.ts:742-822` | `AddConcessionDrawer` ignores `selectedConcessionForEdit`; `revokeStudentConcession` wipes `concession_paise = 0` on ALL unpaid dues regardless of `fee_head_ids` or RTE waivers; `deleteStudentConcession` doesn't revert dues. | Editing opens a blank form; revoking one concession destroys other concessions/RTE waivers on the student's dues. | Wire edit mode in `AddConcessionDrawer` and recalculate affected `student_dues` per `fee_head_ids` atomically in SQL. |
| B10 | **Medium** | **Invoice Detail Page & URL Param** | `src/pages/admin/fees/InvoiceDetailPage.tsx:119,164,364,398-406`, `src/services/invoiceService.ts:610-703,1207-1256` | Orphaned route; falls back to fake strings (`"Rajesh Sharma"`, `"1234567890"`, `"peaceconvent@upi"`); navigates to `?student_id=` while `FeeCollectPage.tsx:84` reads `?student=`. | Unreachable page; if visited, shows fake guardian/payment data and "Record Payment" fails to pre-select student. | Link from `InvoicesPage`/ledger, remove fake fallbacks, and standardize `?student=` query param. |
| B11 | **Medium** | **CSV Invoice Import Modal** | `src/components/admin/fees/ImportInvoicesModal.tsx:71-76` | Uses `setTimeout(..., 1000)` to simulate import without parsing or writing anything. | Silent data loss when admins try to import invoices via CSV. | Either implement real CSV validation + RPC import or remove the modal. |

---

## 8. Incomplete Features

1. **Online Parent Payments (`src/services/onlinePaymentService.ts`):** OTP verification, parent pay context, order creation, payment capture, webhook processing, and reconciliation job read/write `localStorage` instead of Supabase tables (`online_payment_orders`, `parent_pay_tokens`, `parent_pay_sessions`). Simultaneous-payment race path (`L663-690`) creates a local-only `FeeCredit` with no receipt or ledger entry.
2. **Automated Fee Reminders (`src/services/reminderJob.ts`):** Uses `localStorage` (`myzkool_fee_outbox_${schoolId}`) instead of `notification_outbox`, ignores `max_sends`, and uses exact `daysOverdue === rule.days_offset` equality (missing skipped days). WhatsApp send in `useCollectFeeDrawer.ts:743-748` and `invoiceService.ts:1034-1064` are toast/console stubs.
3. **Advance Credit Auto-Application (`src/lib/feeAllocation.ts:124-145`):** `applyAdvanceCredit` exists in `feeAllocation.ts` but is never invoked by `collectionService.collectFees` or `collect_fees` RPC when generating new dues or collecting fees.
4. **Student Admission Fee Step (`src/pages/admin/students/wizard/StudentWizardStep8Fee.tsx:143-153`):** Fee structure dropdown is wired to DB, but concession dropdown uses hardcoded options (`sibling_10`, `staff_25`, `merit_scholarship`) instead of `concession_rules`.
5. **Transport Mid-Term Plan Change (`src/services/transportAssignmentService.ts:609-632`, `src/services/feeDuesService.ts:1092`):** If `effective_date` falls after a term's `due_date`, the old due is not cancelled and the new rate is skipped for that term.

---

## 9. Missing Features

1. **Academic Year Transition / Carry-Forward UI & DB RPC:** `yearCloseService.ts` is `localStorage`-only, `RealFeeService.carryForward` is a no-op, and no UI page or SQL RPC exists to close an academic year, carry forward unpaid balances (`carry_forward` dues) and `fee_credits`, and lock prior-year mutations.
2. **Backend Fee API & Cron Scheduler (`server.ts`):** No server-side cron or Edge Function exists to run `lateFeeJob`, `reminderJob`, `ledgerIntegrityJob`, or `onlinePaymentService.runOnlineReconciliationJob` automatically.
3. **Role-Based Financial Permissions (RBAC):** No separation between Principal, Accountant, Fee Counter Operator, and Teacher/Driver in RLS or UI guards for sensitive actions (receipt cancellation, refund approval, concession approval, day close reopen, gateway credentials).
4. **Receipt Cancellation Guard Against Closed Days:** `cancel_receipt` RPC does not block cancelling receipts belonging to a `closed` `day_closings` business date.
5. **Opening Balance Entry UI (Single Student):** Aside from the broken bulk CSV modal, there is no UI to record or adjust an individual student's opening balance.

---

## 10. Financial Reconciliation Findings

### Verified Live DB Discrepancies & Code Causes
1. **Cancelled Dues Balance Invariant (`Critical` / `High`):**
   - **Evidence:** Live DB has 6 cancelled `student_dues` rows (`gross: 480,000`, `net: 480,000`, `paid: 0`, `balance: 0`), failing `balance_paise = net_paise - paid_paise`.
   - **Root Cause:** `cancel_invoice` (`20261016190000:144-147`) sets `status = 'cancelled'` without updating `balance_paise = 0` (and `fee_ledger` writes `cancel_due: -net_paise`).
   - **Impact:** Any query or view omitting `status <> 'cancelled'` (such as `transportAssignmentService.getTransportFeeReport:1704-1724` or `v_fee_concession_register`) overstates demand or outstanding balances.
2. **Advance Credit Ledger vs. Dues Mismatch (`High`):**
   - **Evidence:** Live DB `fee_ledger` net sum = `31,420,000` paise; active `student_dues.balance_paise` = `32,620,000` paise; difference = `1,200,000` paise (`3` `fee_credits` rows, `3` `fee_receipts` with `0` `fee_receipt_items`).
   - **Root Cause:** `collect_fees` (`20261016150000:252-259`) writes advance credits as `entry_type = 'payment'` (`-p_advance_paise`, `due_id = NULL`) into `fee_ledger`. Meanwhile, `ledgerIntegrityJob.ts:60-78` compares `fee_ledger` sum directly against `student_dues` balance sum, flagging every student with advance credit as an `INTEGRITY ALERT`.
3. **Receipt Cancellation Advance Credit Leak (`Critical`):**
   - **Evidence:** `cancel_receipt` (`20261016150000:350-352`).
   - **Root Cause:** Sets `fee_credits.remaining_paise = 0` without inserting a `reversal` entry in `fee_ledger` and without checking if the credit was already consumed.
   - **Impact:** Cancelling an advance-credit receipt leaves a permanent phantom negative balance in `fee_ledger`.
4. **Class Filter Overwrite in Dashboard RPC (`High`):**
   - **Evidence:** `get_fee_dashboard_metrics` (`20261027170000:167-198`).
   - **Root Cause:** Step 2 filters `student_dues` by `p_class_id`, but Step 3 recomputes `v_total_outstanding_paise` and `v_total_overdue_paise` across the entire school without `p_class_id`.
5. **Cross-Year Advance Credit Leakage (`Medium`):**
   - **Evidence:** `get_fee_dashboard_metrics`, `get_dashboard_top_pending_dues`, `get_student_fee_management_data`, and `feeCalculationService.computeAuthoritativeFinancialSummary:933-939`.
   - **Root Cause:** Queries on `fee_credits` omit `academic_year_id` filtering (unlike `get_student_billing_ledger_summary`), allowing prior-year credits to offset current-year KPIs.
6. **Duplicate Student Rows in `get_student_fee_management_data` (`High`):**
   - **Evidence:** `20261027190000` (`assignments_agg` CTE).
   - **Root Cause:** `assignments_agg` lacks `DISTINCT ON (sfa.student_id)`. Any student with 2+ active `student_fee_assignments` is duplicated in `temp_student_fee_base`, double-counting all billed/paid/pending/overdue KPIs.
7. **`v_fee_outstanding` Status Exclusion (`Medium`):**
   - **Evidence:** Live DB `pg_views` (`v_fee_outstanding`).
   - **Root Cause:** Filters `d.status = ANY (ARRAY['pending', 'partial'])`, excluding `'overdue'` or `'unpaid'` statuses if ever set.
8. **Timezone Date Shift (`Medium`):**
   - **Evidence:** `feeSetupService.ts:417`, `feeDashboardService.ts:230-231`, `concessionService.ts:32-35`.
   - **Root Cause:** `.toISOString().split("T")[0]` converts local IST (`UTC+5:30`) midnight backward by 1 day into UTC.

---

## 11. Security and Multi-Tenant Findings

| # | Severity | Issue | Exact Location | Root Cause & Impact | Recommended Solution |
|---|---|---|---|---|---|
| S1 | **Critical** | **Unauthenticated Cross-Tenant Ledger Leak** | `20261027210000_student_billing_ledger_reconciliation.sql:27-145` (`get_student_billing_ledger_summary`) | `SECURITY DEFINER` + `GRANT EXECUTE ... TO anon`; tenant check only inspects `current_setting('app.current_school_id', true)` which is `NULL` in PostgREST. Any `anon` or other-school user can read any student's financial summary. | `REVOKE EXECUTE FROM public, anon`; enforce `is_school_member(p_school_id)` and `auth.uid() IS NOT NULL`. |
| S2 | **Critical** | **Missing RBAC on All Fee RLS Policies** | `010_fees.sql`, `011_fee_collection.sql`, `012_fee_operations.sql`, `013_online_payments.sql`, `20261017220000` | All core fee tables (`fee_receipts`, `student_dues`, `fee_ledger`, `fee_settings`, `school_gateway_credentials`, `fee_refunds`, `day_closings`) allow `FOR ALL` to any `current_school_id()` / `is_school_member()`. Teachers/non-finance staff can read/modify gateway secrets, PIN hashes, and receipts. | Restrict write policies to finance/admin roles (`school_admin_school_ids()` + accountant/cashier role) and isolate `school_gateway_credentials` / `owner_pin_hash` to server/admin only. |
| S3 | **Critical** | **RPCs Executable by `PUBLIC` / `anon`** | `collect_fees`, `cancel_receipt`, `cancel_invoice`, `assign_fee_structure_to_eligible_students`, `bulk_assign_fee_structure`, `next_receipt_no`, `next_invoice_no`, `get_fee_dashboard_metrics` | Functions do not `REVOKE EXECUTE FROM public, anon`, and guard `IF auth.role() = 'authenticated'` (which is skipped when `anon` calls via PostgREST!). `next_receipt_no` & `next_invoice_no` have no auth check at all. | Add `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated;` and unconditional `auth.uid()` + role checks. |
| S4 | **High** | **Cross-Tenant Probe on `check_fee_structure_can_delete`** | `20261016130000_fee_structures_production_hardening.sql:8-70` | `SECURITY DEFINER` without `SET search_path = public` and without any `is_school_member(p_school_id)` check. | Add `SET search_path = public` and enforce `school_admin_school_ids()` check. |
| S5 | **Medium** | **Missing `SET search_path` on Helper Functions** | `prevent_school_id_update` (`022:77`), `my_school_ids` (`023:160`), `has_feature` (`023:174`) | `SECURITY DEFINER` without `SET search_path = public`. | Set `SET search_path = public, pg_temp`. |
| S6 | **Medium** | **No `academic_year_id` Cross-Table Integrity** | `collect_fees`, `student_dues`, `fee_receipts`, `fee_ledger` | Composite FKs enforce `school_id` match, not `academic_year_id` match; `collect_fees` does not verify `v_due.academic_year_id = p_academic_year_id`. | Validate `academic_year_id` consistency in `collect_fees` and due-generation RPCs. |

---

## 12. UI/UX Findings

1. **Navigation & Information Architecture Fragmentation (`High`):**
   - `Sidebar.tsx:285-289` falsely highlights any `exact: true` nav item across *other* modules whenever `/admin/fees/dashboard` is active.
   - `FeeNavHeader.tsx:267` uses `overflow-x-auto` on `FeeNavTabBar`, clipping the `Fee Setup` and `More` dropdowns.
   - Only 7 of 19 fee pages use `FeeNavHeader`; `Sidebar` links `Collections` while `FeeNavHeader` links `Collect Fee` and hides `Collections`.
   - `SECONDARY_MENU_ACTIONS` (`FeeNavHeader.tsx:48-49`) has two items pointing to `/admin/fees/dues` with duplicate React `key={item.href}`.
2. **Persona Evaluation:**
   - **Fee Counter Operator:** `FeeCollectPage` is fast (keyboard shortcuts, cash change calculator, sequential allocation), but `InvoiceDetailPage` passes `?student_id=` (ignored by `FeeCollectPage`), and "Send to Parent" is a fake toast.
   - **School Accountant:** `FeeStructuresPage` and `StudentFeeLedgerView` are strong, but `ChequeRegisterPage`, `DayClosePage`, `RefundsPage`, `LateFeeRulesPage` (no edit), `ConcessionRulesPage` (broken edit), and `ImportInvoicesModal` (fake `setTimeout`) break daily accounting workflows.
   - **School Principal:** `FeeDashboard` provides a clear pulse, but `FeeSetupChecklist` appears permanently incomplete, `FeeReportsPage` shows fake trend percentages (`↑ 12%`), and `InvoiceDetailPage` displays hardcoded placeholder names/IDs.
3. **Performance & States (`Medium`):**
   - `FeeStructuresPage.tsx:281-343` has an N+1 query loop on mount.
   - `ConcessionRulesPage.tsx:103-108` and `DuesRemindersPage.tsx:160-215` fetch all students/rows client-side without server pagination.
   - `DayClosePage`, `ChequeRegisterPage`, `RefundsPage`, and `FeeReportsPage` (`errorRef`) lack visible error UI.
   - `LateFeeRulesPage.tsx:148` uses fixed `w-96` drawer without `max-w-full` (overflows 320px–375px screens).

---

## 13. Root Cause Analysis

1. **Incomplete `localStorage` → Supabase Migration:** New features were prototyped in `localStorage` (`dayCloseService`, `chequeService`, `yearCloseService`, `reminderJob`, `onlinePaymentService`), while core collection/dashboard were later moved to Supabase RPCs without migrating the peripheral modules.
2. **Client-Side Business Logic Duplication:** Financial calculations and multi-table mutations were implemented in TypeScript services (`feeDuesService`, `concessionService`, `refundService`, `feeReportsService`) instead of single-source PostgreSQL RPCs, causing drift between UI pages and DB state.
3. **Rapid Patching Across Migrations:** 15+ fee migrations added overlapping policies, FKs, and RPC overloads without cleaning up legacy array columns, duplicate policies, or `PUBLIC` execute grants.

---

## 14. Features to Preserve

- **Fee Structure Management** (`FeeStructuresPage.tsx`, `feeSetupService.ts`, `assign_fee_structure_to_eligible_students` RPC) — Do not redesign or break.
- **Transport Management & Billing Integration** (`src/pages/admin/transport/*`, `transportAssignmentService.ts`, `20261017230000_transport_billing_hardening.sql`) — Preserve existing working behavior; only fix the minor `getTransportFeeReport` cancelled-due filter and mid-term change edge case when approved.
- **Core Collection Engine (`collect_fees` RPC)** & **`FeeCollectPage.tsx`** keyboard-driven counter UX.
- **Fee Dashboard (`FeeDashboard.tsx`)** & **`StudentFeeLedgerView.tsx`** architecture.

---

## 15. Features to Fix

1. **Security Hardening (Immediate):** Fix `get_student_billing_ledger_summary`, `check_fee_structure_can_delete`, `REVOKE EXECUTE FROM public, anon` on all financial RPCs, and add role-based RLS policies.
2. **Ledger & RPC Integrity:** Fix `cancel_receipt` (advance credit ledger reversal), `cancel_invoice` (zero `balance_paise`), `get_fee_dashboard_metrics` (`p_class_id` filter in Step 3), `get_student_fee_management_data` (`DISTINCT ON` in `assignments_agg`), and `v_fee_outstanding` status filter.
3. **Broken Operational Modules:** Migrate `dayCloseService`, `chequeService`, `lateFeeJob`, `previousFeeBalanceService.applyPreviousBalancesImport`, and `refundService` to atomic Supabase RPCs; fix `RefundsPage` student picker and `FeeReportsPage` hardcoded trends/filters.
4. **UI Bugs:** Fix `FeeNavHeader` CSS clipping, `Sidebar.tsx` active-state check, `ConcessionRulesPage` & `LateFeeRulesPage` edit flows, `FeeSetupChecklist` real status checks, and `InvoiceDetailPage` `?student=` param & fake fallbacks.

---

## 16. Features to Redesign

1. **Academic Year Transition (`yearCloseService.ts`):** Design a proper Supabase-backed Year Close wizard + idempotent SQL RPC (`preview_year_close`, `execute_year_close`) handling both `student_dues` carry-forward and `fee_credits` rollover.
2. **Invoices vs. Student Fee Management (`/admin/fees/invoices`):** Separate the **Student Fee Accounts** directory (`InvoicesPage`) from a true **Invoice Register** and link cleanly to `InvoiceDetailPage` and `StudentLedgerPage`.
3. **Unified `FeeNavHeader` Adoption:** Standardize navigation across all fee pages so counter operators and accountants have consistent 1-click access to `Collect Fee`, `Collections`, `Student Accounts`, `Reports`, and `More`.

---

## 17. Features to Remove or Consolidate

- **Remove Dead Code:** `src/components/admin/fees/CollectFeeDrawer.tsx` (0 imports), unused legacy tabs in `src/components/admin/fees/studentLedger/` (`StudentConcessionsTab.tsx`, `StudentCreditsTab.tsx`, `StudentFeeBreakdownTab.tsx`, `StudentInvoicesTab.tsx`, `StudentLedgerOverviewTab.tsx`, `StudentLedgerSummarySection.tsx`, `StudentPaymentsTab.tsx`), and `StubFeeService` fallback silence.
- **Remove or Replace Fake Stubs:** `ImportInvoicesModal.tsx` (`setTimeout` fake import), hardcoded demo fallbacks in `InvoiceDetailPage.tsx` and `invoiceService.ts` (`seedDemoInvoicesIfEmpty`, `"Aarav Sharma"`).
- **Consolidate Database Objects:** Drop duplicate RLS policies on `day_closings` and `fee_receipts`, drop redundant overlapping FKs, and consolidate `fee_outbox` into `notification_outbox`.

---

## 18. Recommended System Architecture

1. **Database as Single Source of Truth:** All financial state transitions (due generation, concessions, late fees, collection, advance credit application, receipt cancellation, cheque bounce, refunds, day close, year close) must execute inside `SECURITY DEFINER` PostgreSQL RPCs with `REVOKE EXECUTE FROM public, anon`, explicit role checks, `FOR UPDATE` row locking in deterministic `id` order, and balanced `fee_ledger` entries.
2. **Server-Side Scheduled Jobs:** Move `lateFeeJob`, `reminderJob`, `ledgerIntegrityJob`, and online payment reconciliation to Supabase Edge Functions / `pg_cron` or `server.ts` background workers.
3. **Zero `localStorage` for Financial State:** Eliminate `localStorage` fallbacks for financial records so split-brain bugs cannot occur.

---

## 19. Phase-wise Implementation Roadmap

- **Phase 1 — Security & Critical Data Integrity (Week 1):** Lock down `get_student_billing_ledger_summary` & all RPC `EXECUTE` grants; add RBAC to fee RLS; fix `cancel_receipt`, `cancel_invoice`, `get_fee_dashboard_metrics`, `get_student_fee_management_data`, and `v_fee_outstanding`.
- **Phase 2 — Core Accounting Modules to Supabase (Weeks 2–3):** Implement RPCs & wire UI for `DayClosePage`, `ChequeRegisterPage`, `RefundsPage`, `previousFeeBalanceService`, and `lateFeeJob`.
- **Phase 3 — Navigation, Reports & UX Cleanup (Week 4):** Fix `FeeReportsPage` real trends/filters, `FeeSetupChecklist`, `ConcessionRulesPage`/`LateFeeRulesPage` edits, `FeeNavHeader` clipping, `Sidebar.tsx` active-state bug, and remove dead code/fake stubs.
- **Phase 4 — Year Transition, Online Payments & Automation (Weeks 5–6):** Build Year-End Close UI + RPC, migrate `onlinePaymentService` & `reminderJob` to Supabase + server-side cron/webhooks.

---

## 20. Testing and Financial Verification Plan

1. **Automated SQL/RPC Invariant Tests:** Verify after every operation (`collect_fees`, `cancel_receipt`, `cancel_invoice`, `refund`, `bounce_cheque`, `year_close`) that:
   - `student_dues.net_paise = gross_paise - concession_paise`
   - `student_dues.balance_paise = net_paise - paid_paise` (and `0` when `status = 'cancelled'`)
   - `SUM(fee_receipt_items.amount_paise) + SUM(fee_credits.amount_paise from receipt) = fee_receipts.total_paise = SUM(fee_payments.amount_paise)`
   - Reconciled `fee_ledger` sum matches `SUM(student_dues.balance_paise) - SUM(fee_credits.remaining_paise)`.
2. **Multi-Tenant & RBAC Security Tests:** Test all fee RPCs and PostgREST endpoints as `anon`, `teacher` (School A), `accountant` (School A), and `admin` (School B) to confirm zero cross-tenant leakage and strict role enforcement.
3. **Regression Suite for Preserved Modules:** E2E tests confirming Fee Structure creation/assignment and Transport route/stop billing continue to pass untouched.

---

## Verification Scope: Verified vs. Untested Functionality
- **Verified by Code & Live DB Inspection:** Table schemas, RLS policies, triggers, FKs, live aggregate counts/totals, RPC definitions, all 19 UI pages, and all 24 service/route files.
- **Untested at Runtime (Static Audit Only):** Live browser click-through execution, Razorpay live webhook delivery, and `online_payment_orders` / `fee_refunds` / `day_closings` runtime flows (0 rows in live DB).
