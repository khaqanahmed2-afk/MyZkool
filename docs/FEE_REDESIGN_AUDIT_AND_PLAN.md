# MyZkool Fee Management — Redesign Audit, Metric Contract & Implementation Plan

**Date:** 2026-11-29 · **Scope:** Fees module only. Fee Structures & Transport preserved.
**Companion docs:** `docs/FEE_MANAGEMENT_COMPLETE_AUDIT.md` (prior forensic audit, still accurate), `docs/modules/fees/*`.

---

## 1. Phase A audit — verification of previous work & current state

### 1.1 Environment facts (verified, not assumed)
- Pending migration `20261129120000_student_fee_management_security_and_reconciliation.sql` **is deployed** on the live DB: every function it defines answers `permission denied for function …` to the anon key (exists but locked) instead of `not found`. Anon REST reads of `student_dues`, `fee_receipts`, `fee_ledger`, `fee_credits` return `[]` (RLS holds).
- Local DB tooling: no Docker/psql. Verification uses **PGlite (Postgres 17 WASM)** replaying all 66 repo migrations (113 tables, 200 policies). 3 migrations (`023`, `20261012180000`, `20261112000000`) need out-of-band objects the live DB already has (`profiles.user_id`, `schools.district`, `school_members`) — environment drift, not fee defects.
- Baseline: `tsc --noEmit` **51 errors** (6 in fee module); test suite **85/97 files pass**, 12 fee-related failures (list §5).

### 1.2 Root causes of the reported screenshot discrepancies

| # | Discrepancy | Root cause (verified) | Resolution |
|---|---|---|---|
| R1 | Overview/Reports ₹32,200 vs Student Fees ₹20,200 "collected" | Different metrics: `get_fee_dashboard_metrics.totalCollectedPaise` = Σ active `fee_receipts.total_paise` (includes ₹12,000 advance-deposit receipts with 0 allocation items); `get_student_fee_management_data.total_collected_paise` = Σ `student_dues.paid_paise` (allocations only). ₹32,200−₹20,200 = ₹12,000 = advance deposits | Keep both, label correctly: **Actual Collections** (receipts) vs **Paid Against Fees** (allocations). Advance-deposit receipts shown separately |
| R2 | Outstanding ₹3,24,200 vs ₹3,26,200 | Dashboard RPC Step 3 subtracts `fee_credits.remaining_paise` per student and returns it as "outstanding"; Student Fees shows gross unpaid balances (credits displayed separately) | **Outstanding** = net assessed − paid (never credit-adjusted). **Net Payable** = max(0, outstanding − available credit) shown separately everywhere |
| R3 | Reports shows 2025–26 while global shows 2026–27 | `FeeReportsPage` defaults its own year: `find(is_current) \|\| availableAcademicYears[0]` where the list comes from the reports service's own query ordered by `created_at` — 2025–26 first when `is_current` is not flagged or when the newest year has no flag; hardcoded `"2025-2026"` fallback labels (`feeReportsService.ts:615`, `invoiceService.ts:1239,1562`) | Sync default to global AcademicService (`is_current` → latest start_year fallback); remove hardcoded year IDs |
| R4 | Class-wise report all zeros | `feeReportsService` resolves class via `students.class_id` (`feeReportsService.ts:472,479`) but the live schema keeps active class in `student_enrollments` (students.class_id NULL for enrolled students) | Server-side class-wise RPC resolving class from enrollments (AY-scoped) with `admission_class_id` fallback |
| R5 | Student Fees shows discounts; Concessions page shows 0 records | Concessions page lists only `student_concessions` table (0 rows live). The discounts on dues come from **fee-structure discounts** baked into `student_dues.concession_paise` at generation (`source='structure'`), a different source | Concessions page aggregates reductions **by source**: student concessions (rules), structure discounts, RTE waivers (`students.is_rte`+waived dues), historical ledger adjustments |
| R6 | Dues page repeats one student per invoice row | `duesRemindersService` fetches ALL `student_dues` for the school (no AY filter server-side) and emits one row per due/invoice; "students with dues" counts rows | Student-wise register RPC (one row per student, expandable invoices), server-side filters/pagination, distinct-student counts |
| R7 | Cash/UPI classification drift Reports vs Collections vs Overview | Each service maps `fee_payments.mode` independently (Collections: cash/upi/card only; Reports: separate map incl. cheque/bank; Overview counts receipts not payments) | Single normalization helper (cash, upi, card, cheque, bank_transfer, advance_credit, other) used by all pages; Overview method split computed from `fee_payments` |

### 1.3 Additional verified defects carried into scope
- `StudentTransportTab.tsx:65,79` fabricates `"Route A"` / `120000` fallbacks.
- `RefundsPage.tsx:80` hardcodes student `"std-general"`.
- `FeeReportsPage.tsx:403,441,567-657` hardcoded filter IDs + fake trend badges.
- `invoiceService.ts` demo fallbacks (`"year-2025-2026"`, seeded demo invoices/credits at `:1285,1656-1660`).
- `feeCalculationService.ts:530` labels monthly invoices "Annual Session <year>".
- localStorage financial fallbacks active in `feeReportsService`, `duesRemindersService`, `concessionService`, `dayCloseService`, `chequeService`, `refundService`, `reminderJob`, `previousFeeBalanceService` (spec: no silent localStorage for production financial ops).
- Payments tab: legacy unreceipted settlements already handled correctly by `20261129120000` migration (`unreceipted_settlement_paise`) — keep.

## 2. Phase B — Financial metric contract (authoritative definitions)

All integer **paise**. "Active due" = `student_dues.status NOT IN ('cancelled')` and `balance > 0` where noted; waived dues excluded from outstanding. IST (`Asia/Kolkata`) business dates.

| Metric | Definition | Source |
|---|---|---|
| Gross Fees | Σ gross of active dues + unbooked previous-year balance (0 if a carry-forward/opening due exists) | `student_dues`, `students.previous_year_balance_paise` |
| Discounts & Concessions | Σ `concession_paise` of active dues (structure discounts + student concessions + RTE waivers as recorded at generation) | `student_dues.concession_paise` |
| Net Fees | max(0, Gross − Concessions) | computed |
| Paid Against Fees | Σ `paid_paise` of active dues (allocations incl. credit-settled, net of reversals via cancellation restore) | `student_dues.paid_paise` |
| Outstanding | max(0, Net Fees − Paid Against Fees). **Never credit-adjusted.** | computed |
| Overdue | Σ balance of active dues with `due_date < today` — strictly ⊆ Outstanding | computed |
| Due Today | `due_date = today` subset | computed |
| Upcoming | `due_date > today` subset | computed |
| Available Advance Credit | Σ `fee_credits.remaining_paise` (AY-scoped when a year is selected) | `fee_credits` |
| Net Payable | max(0, Outstanding − Available Advance Credit) | computed |
| Actual Collections | Σ `fee_receipts.total_paise` where `status='active'` in period (advance-deposit receipts included, shown separately as "Advance deposits"); excludes cancelled; refunds reported separately | `fee_receipts`, `fee_refunds` |
| Payment Methods | Σ `fee_payments.amount_paise` by normalized mode, active receipts only | `fee_payments` |
| Collection Rate | Paid Against Fees ÷ Net Fees (≤100%) for the same scope/period denominator | computed |
| Aging buckets | Not-yet-due / due-today / 1–30 / 31–60 / 61–90 / 90+ days by `due_date`, mutually exclusive, total = Outstanding | computed |

Cross-page rule: identical scope (school + AY + class + section + dates) ⇒ identical numbers on Overview, Student Fees, individual student, Collections, Concessions, Dues, Reports and exports. Intentionally different metrics (Actual Collections vs Paid Against Fees) are **labeled differently**, never silently mixed.

## 3. Implementation plan (Phase U order)

1. **Migration `20261129140000_fee_redesign_reconciliation.sql`** — non-destructive; adds: `get_fee_class_wise_report`, `get_fee_dues_register` (student-wise), `get_fee_outstanding_aging`, `get_fee_payment_method_breakdown`, `get_fee_concessions_report`; fixes `get_fee_dashboard_metrics` (R1/R2: outstanding gross + separate net payable + method split + advance-deposit split); `REVOKE`/`GRANT` consistent with the deployed hardening. Verified in PGlite with seeded scenario data before touching UI.
2. **Phase N/E** — academic-year sync helper + shared fee UI kit (`src/components/admin/fees/ui/`): `FeePageHeader`, `FeeSummaryCards`, `FeeFilterToolbar`, `FeeTable`/`Pagination`, `FeeEmptyState`.
3. **Phase F/G/H/I/J/K/L/M** — page redesigns on the shared kit, each wired to the RPCs above; keep existing routes/aliases working.
4. **Phase O/R** — accounting tools verification (day close & cheque register stay behind Accounting Tools; remove fake imports/trends/fallbacks), dead code cleanup (already-deleted legacy tabs confirmed unreferenced).
5. **Phase S/T** — fix 6 fee-module TS errors + 12 test failures (update only expectations that contradict the metric contract, e.g. outstanding-after-credit), full suite + build + browser E2E.

## 4. Security stance
All new RPCs: `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `assert_school_finance_staff` guard, `REVOKE FROM PUBLIC, anon`, `GRANT TO authenticated, service_role` — same pattern as the deployed hardening. No destructive DDL; no historical data mutation.

## 5. Known failing tests (baseline, to resolve in Phase S)
`test-drawer-invoices-flow`, `test-fee-collection-counter-full-page` (expect "partial" label change), `test-fee-collections-page`, `test-fee-management-upgrade-verification` (undefined `invoice_no`), `test-fee-settings-redesign` (thermal80 theme color), `test-financial-calculation-engine` (expects credit-subtracted "closing balance" ₹23,000 — contract says Outstanding ₹24,000 + Net Payable ₹23,000), `test-phase3b` (DUPLICATE COPY stamp), `test-receipt-ui-and-fee-head-breakdown` (₹10,700 total), `test-sidebar-student-navigation` (attendance active state), `test-student-billing-invoice-workflow` (section name), `test-student-fee-ledger-fix` (ledger HTML headers), `test-student-fee-management-reconciliation` (overdue ₹11,000 vs ₹21,000).
