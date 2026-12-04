/**
 * Unified Fee Management Reconciliation, Security & UX Invariants Test Suite
 *
 * Tests the complete unified financial model across all refactored modules:
 * 1. FeeDashboardService (`getFeeDashboardMetrics`, `getDashboardTopPendingDues`)
 * 2. StudentFeeLedgerService (`getStudentFeeSummaries`, `getStudentLedgerDetails`)
 * 3. FeeCollectionsQueryService (`getCollectionsViewData`)
 * 4. FeeReportsService (`getFeeReportsDashboardData`, Class-wise rollup, CSV export)
 * 5. ConcessionService (`getConcessionsOverview` including RTE/Direct waivers)
 * 6. DuesRemindersService (`loadDuesAndRemindersData` studentRows grouping)
 * 7. DayClose / Cheque / Refund offline state boundaries + source code hygiene
 */

import fs from "fs";
import path from "path";

const mockStore: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (k: string) => mockStore[k] ?? null,
  setItem: (k: string, v: string) => {
    mockStore[k] = String(v);
  },
  removeItem: (k: string) => {
    delete mockStore[k];
  },
  clear: () => {
    for (const k of Object.keys(mockStore)) delete mockStore[k];
  },
  get length() {
    return Object.keys(mockStore).length;
  },
  key: (i: number) => Object.keys(mockStore)[i] ?? null,
};

import {
  getFeeDashboardMetrics,
  getDashboardTopPendingDues,
  formatIndianAxisRupees,
  computeNiceAxisScale,
  computeReconciledPercentages,
} from "../src/services/feeDashboardService";
import { getStudentFeeSummaries } from "../src/services/studentFeeLedgerService";
import { getCollectionsViewData } from "../src/services/feeCollectionsQueryService";
import { getFeeReportsDashboardData } from "../src/services/feeReportsService";
import { getConcessionsOverview } from "../src/services/concessionService";
import { loadDuesAndRemindersData } from "../src/services/duesRemindersService";
import { getTodayIST } from "../src/services/feeCalculationService";
import { createLateFeeRule, updateLateFeeRule, deleteLateFeeRule, getLateFeeRules } from "../src/services/feeSetupService";
import { validatePreviousBalancesImport } from "../src/services/previousFeeBalanceService";

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string) {
  if (condition) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${msg}`);
  }
}

async function main() {
  console.log("====================================================================");
  console.log("UNIFIED FEE MANAGEMENT RECONCILIATION & HYGIENE VERIFICATION SUITE");
  console.log("====================================================================\n");

  const schoolA = "school-unified-alpha";
  const schoolB = "school-unified-beta";
  const ay2026 = "ay-2026-2027";
  const ay2025 = "ay-2025-2026";
  const today = getTodayIST();
  const pastDate = "2026-04-10";
  const futureDate = "2099-02-15";

  // Seed multi-class school matching all edge cases:
  // - Student 1 (Overdue + Partial paid): Gross 20,000 -> Waiver 0 -> Net 20,000, Paid 10,000, Balance 10,000 (due 1 overdue)
  // - Student 2 (RTE 100% Waived): Gross 18,000 -> Waiver 18,000 -> Net 0, Balance 0
  // - Student 3 (Overpaid excess credit + pending balance): Gross 15,000 -> Paid 0 -> Balance 15,000 (future), Fee Credit 1,000 (eligible offset -> Net Payable 14,000)
  // - Student 4 (Advance credit only, 0 dues): Gross 5,000 -> Paid 5,000 -> Balance 0, Extra Advance Credit 10,000 (eligible offset 0!)
  // - Cancelled due + Cancelled receipt + Prior AY due -> MUST all be excluded
  localStorage.setItem(
    `myzkool_academic_years_${schoolA}`,
    JSON.stringify([
      { id: ay2025, label: "2025–2026", name: "2025–2026", is_current: false, start_date: "2025-04-01", end_date: "2026-03-31" },
      { id: ay2026, label: "2026–2027", name: "2026–2027", is_current: true, start_date: "2026-04-01", end_date: "2027-03-31" },
    ])
  );

  localStorage.setItem(
    `myzkool_classes_${schoolA}`,
    JSON.stringify([
      { id: "cls-1", school_id: schoolA, name: "Class 1" },
      { id: "cls-2", school_id: schoolA, name: "Class 2" },
    ])
  );

  localStorage.setItem(
    `myzkool_sections_${schoolA}`,
    JSON.stringify([
      { id: "sec-1a", school_id: schoolA, class_id: "cls-1", name: "A" },
      { id: "sec-2a", school_id: schoolA, class_id: "cls-2", name: "A" },
    ])
  );

  localStorage.setItem(
    `myzkool_students_${schoolA}`,
    JSON.stringify([
      { id: "stu-1", school_id: schoolA, first_name: "Aarav", last_name: "Verma", admission_no: "ADM-101", is_rte: false, status: "active" },
      { id: "stu-2", school_id: schoolA, first_name: "Tanish", last_name: "Kumar", admission_no: "ADM-102", is_rte: true, status: "active" },
      { id: "stu-3", school_id: schoolA, first_name: "Ira", last_name: "Roy", admission_no: "ADM-103", is_rte: false, status: "active" },
      { id: "stu-4", school_id: schoolA, first_name: "Ishaan", last_name: "Sharma", admission_no: "ADM-104", is_rte: false, status: "active" },
    ])
  );

  localStorage.setItem(
    `myzkool_student_enrollments_${schoolA}`,
    JSON.stringify([
      { student_id: "stu-1", academic_year_id: ay2026, class_id: "cls-1", section_id: "sec-1a", status: "active" },
      { student_id: "stu-2", academic_year_id: ay2026, class_id: "cls-1", section_id: "sec-1a", status: "active" },
      { student_id: "stu-3", academic_year_id: ay2026, class_id: "cls-2", section_id: "sec-2a", status: "active" },
      { student_id: "stu-4", academic_year_id: ay2026, class_id: "cls-2", section_id: "sec-2a", status: "active" },
    ])
  );

  localStorage.setItem(
    `myzkool_fee_heads_${schoolA}`,
    JSON.stringify([
      { id: "head-tuition", name: "Tuition Fee", code: "tuition_fee", kind: "recurring" },
      { id: "head-transport", name: "Transport Fee", code: "transport_fee", kind: "recurring" },
    ])
  );

  localStorage.setItem(
    `myzkool_fee_terms_${schoolA}`,
    JSON.stringify([
      { id: "term-apr", name: "April 2026", academic_year_id: ay2026, due_date: pastDate },
      { id: "term-jan", name: "January 2027", academic_year_id: ay2026, due_date: futureDate },
    ])
  );

  localStorage.setItem(
    `myzkool_student_dues_${schoolA}`,
    JSON.stringify([
      {
        id: "due-1", school_id: schoolA, student_id: "stu-1", academic_year_id: ay2026,
        fee_head_id: "head-tuition", term_id: "term-apr", source: "structure",
        gross_paise: 2000000, concession_paise: 0, net_paise: 2000000, paid_paise: 1000000, balance_paise: 1000000,
        due_date: pastDate, status: "partial", invoice_no: "INV-2026-101", created_at: "2026-04-01T00:00:00Z",
      },
      {
        id: "due-2", school_id: schoolA, student_id: "stu-2", academic_year_id: ay2026,
        fee_head_id: "head-tuition", term_id: "term-apr", source: "structure",
        gross_paise: 1800000, concession_paise: 1800000, net_paise: 0, paid_paise: 0, balance_paise: 0,
        due_date: pastDate, status: "waived", invoice_no: "INV-2026-102", description: "RTE Waiver", created_at: "2026-04-01T00:00:00Z",
      },
      {
        id: "due-3", school_id: schoolA, student_id: "stu-3", academic_year_id: ay2026,
        fee_head_id: "head-transport", term_id: "term-jan", source: "transport",
        gross_paise: 1500000, concession_paise: 0, net_paise: 1500000, paid_paise: 0, balance_paise: 1500000,
        due_date: futureDate, status: "pending", invoice_no: "INV-2026-103", created_at: "2026-04-01T00:00:00Z",
      },
      {
        id: "due-4", school_id: schoolA, student_id: "stu-4", academic_year_id: ay2026,
        fee_head_id: "head-tuition", term_id: "term-apr", source: "structure",
        gross_paise: 500000, concession_paise: 0, net_paise: 500000, paid_paise: 500000, balance_paise: 0,
        due_date: pastDate, status: "paid", invoice_no: "INV-2026-104", created_at: "2026-04-01T00:00:00Z",
      },
      // Cancelled due (must be ignored everywhere)
      {
        id: "due-cancelled", school_id: schoolA, student_id: "stu-1", academic_year_id: ay2026,
        fee_head_id: "head-tuition", term_id: "term-apr", source: "structure",
        gross_paise: 999900, concession_paise: 0, net_paise: 999900, paid_paise: 0, balance_paise: 999900,
        due_date: pastDate, status: "cancelled", invoice_no: "INV-CANCEL", created_at: "2026-04-01T00:00:00Z",
      },
      // Prior AY due (must NOT leak into ay2026)
      {
        id: "due-old-ay", school_id: schoolA, student_id: "stu-1", academic_year_id: ay2025,
        fee_head_id: "head-tuition", term_id: "term-apr", source: "structure",
        gross_paise: 1200000, concession_paise: 0, net_paise: 1200000, paid_paise: 0, balance_paise: 1200000,
        due_date: "2025-05-01", status: "pending", invoice_no: "INV-2025-001", created_at: "2025-04-01T00:00:00Z",
      },
    ])
  );

  // Credits:
  // - stu-3: ₹1,000 eligible offset against ₹15,000 pending due -> Net ₹14,000
  // - stu-4: ₹10,000 unallocated advance (₹0 dues -> eligible offset = ₹0!)
  // - Foreign AY credit for stu-1 (must NOT offset ay2026)
  localStorage.setItem(
    `myzkool_fee_credits_${schoolA}`,
    JSON.stringify([
      { id: "crd-3", school_id: schoolA, student_id: "stu-3", academic_year_id: ay2026, remaining_paise: 100000 },
      { id: "crd-4", school_id: schoolA, student_id: "stu-4", academic_year_id: ay2026, remaining_paise: 1000000 },
      { id: "crd-old", school_id: schoolA, student_id: "stu-1", academic_year_id: ay2025, remaining_paise: 500000 },
    ])
  );

  // Active receipts: ₹10,000 (stu-1) + ₹1,000 (stu-3) + ₹15,000 (stu-4: ₹5k fee + ₹10k adv) = ₹26,000
  // Plus 1 cancelled receipt ₹500 (must not count in collections)
  localStorage.setItem(
    `myzkool_fee_receipts_${schoolA}`,
    JSON.stringify([
      { id: "rcp-1", school_id: schoolA, student_id: "stu-1", academic_year_id: ay2026, receipt_no: "RCP-101", receipt_date: today, total_paise: 1000000, status: "active" },
      { id: "rcp-3", school_id: schoolA, student_id: "stu-3", academic_year_id: ay2026, receipt_no: "RCP-103", receipt_date: today, total_paise: 100000, status: "active" },
      { id: "rcp-4", school_id: schoolA, student_id: "stu-4", academic_year_id: ay2026, receipt_no: "RCP-104", receipt_date: today, total_paise: 1500000, status: "active" },
      { id: "rcp-cancel", school_id: schoolA, student_id: "stu-1", academic_year_id: ay2026, receipt_no: "RCP-VOID", receipt_date: today, total_paise: 50000, status: "cancelled" },
    ])
  );

  localStorage.setItem(
    `myzkool_fee_payments_${schoolA}`,
    JSON.stringify([
      { id: "pay-1", receipt_id: "rcp-1", mode: "cash", amount_paise: 1000000 },
      { id: "pay-3", receipt_id: "rcp-3", mode: "upi", amount_paise: 100000 },
      { id: "pay-4", receipt_id: "rcp-4", mode: "cash", amount_paise: 1500000 },
      { id: "pay-cancel", receipt_id: "rcp-cancel", mode: "cash", amount_paise: 50000 },
    ])
  );

  localStorage.setItem(
    `myzkool_fee_receipt_items_${schoolA}`,
    JSON.stringify([
      { id: "ri-1", receipt_id: "rcp-1", due_id: "due-1", amount_paise: 1000000 },
      { id: "ri-4", receipt_id: "rcp-4", due_id: "due-4", amount_paise: 500000 },
    ])
  );

  // Expected Contract Numbers for ay2026:
  // Gross Fees = 20,000 + 18,000 + 15,000 + 5,000 = ₹58,000 (5,800,000)
  // RTE Waivers = ₹18,000 (1,800,000)
  // Net Fees = ₹40,000 (4,000,000)
  // Paid Against Fees = 10,000 + 5,000 = ₹15,000 (1,500,000)
  // Available Advance Credit = 1,000 + 10,000 = ₹11,000 (1,100,000)
  // Actual Collections = ₹26,000 (2,600,000) === Paid Against Fees + Available Credit
  // Gross Pending = 10,000 + 15,000 = ₹25,000 (2,500,000)
  // Eligible Credit Offset = ₹1,000 (100,000 — stu-3 only; stu-4's ₹10k has 0 dues)
  // Net Payable Outstanding = ₹24,000 (2,400,000)
  // Overdue = ₹10,000 (1,000,000 — stu-1 only)

  console.log("1. Checking Cross-Module Contract Reconciliation...");
  const [dash, duesList, studentSummary, collections, reports, concessions, duesRem] = await Promise.all([
    getFeeDashboardMetrics({ schoolId: schoolA, academicYearId: ay2026 }),
    getDashboardTopPendingDues({ schoolId: schoolA, academicYearId: ay2026, pageSize: 10 }),
    getStudentFeeSummaries(schoolA, { academic_year_id: ay2026 }),
    getCollectionsViewData(schoolA, { academicYearId: ay2026, dateRange: "all" }),
    getFeeReportsDashboardData(schoolA, { academic_year_id: ay2026 }),
    getConcessionsOverview(schoolA, { academicYearId: ay2026 }),
    loadDuesAndRemindersData(schoolA, { academicYearId: ay2026 }),
  ]);

  assert(dash.totalGrossBilledPaise === 5800000, `Dashboard Gross Billed = ₹58,000 (got ${dash.totalGrossBilledPaise})`);
  assert(dash.totalConcessionsPaise === 1800000, `Dashboard Concessions = ₹18,000 (got ${dash.totalConcessionsPaise})`);
  assert(dash.totalNetBilledPaise === 4000000, `Dashboard Net Demand = ₹40,000 (got ${dash.totalNetBilledPaise})`);
  assert(dash.totalCollectedPaise === 2600000, `Dashboard Actual Collections = ₹26,000 (got ${dash.totalCollectedPaise})`);
  assert(dash.totalAllocatedPaidPaise === 1500000, `Dashboard Paid Against Fees = ₹15,000 (got ${dash.totalAllocatedPaidPaise})`);
  assert(dash.availableAdvanceCreditPaise === 1100000, `Dashboard Available Credit = ₹11,000 (got ${dash.availableAdvanceCreditPaise})`);
  assert(dash.eligibleAdvanceCreditPaise === 100000, `Dashboard Eligible Credit Offset = ₹1,000 (got ${dash.eligibleAdvanceCreditPaise})`);
  assert(dash.grossOutstandingPaise === 2500000, `Dashboard Gross Pending = ₹25,000 (got ${dash.grossOutstandingPaise})`);
  assert(dash.totalOutstandingPaise === 2400000, `Dashboard Net Payable = ₹24,000 (got ${dash.totalOutstandingPaise})`);
  assert(dash.totalOverduePaise === 1000000, `Dashboard Overdue = ₹10,000 (got ${dash.totalOverduePaise})`);

  // Exact identity invariants across pages:
  assert(
    dash.totalOutstandingPaise === studentSummary.metrics.net_pending_paise &&
      dash.totalOutstandingPaise === reports.summary.outstanding_dues_paise &&
      dash.totalOutstandingPaise === duesRem.metrics.totalOutstandingPaise,
    "4-Way Net Payable Identity: Dashboard == StudentFees == FeeReports == Dues&Reminders"
  );
  assert(
    dash.totalCollectedPaise === collections.summary.periodPaise &&
      dash.totalCollectedPaise === reports.summary.total_collected_paise,
    "3-Way Actual Collections Identity: Dashboard == Collections == FeeReports"
  );
  assert(collections.transactions.find((t) => t.receipt_no === "RCP-103")?.invoice_numbers.length === 0, "Unlinked advance receipt shows 0 invoice numbers (Advance Deposit)");
  assert(
    reports.classSummaries.reduce((s, c) => s + c.total_billed_paise, 0) === reports.summary.total_net_billed_paise,
    "Class-wise Net Billed sum equals Overall Net Billed Demand"
  );
  assert(concessions.metrics.totalWaiversPaise === 1800000, `Concessions aggregates ₹18,000 RTE waiver (got ${concessions.metrics.totalWaiversPaise})`);
  assert(concessions.directWaivers.length === 1 && concessions.directWaivers[0].is_rte, "Direct RTE Waiver row captured");
  assert(duesRem.studentRows.length === 2, `Dues & Reminders consolidates 2 distinct students with pending dues (got ${duesRem.studentRows.length})`);
  assert(duesList.items.length === 2, `Dashboard top pending shows 2 pending students (got ${duesList.items.length})`);

  console.log("\n2. Checking Multi-Tenant Isolation (School B stays empty)...");
  const [dashB, reportsB, concB, duesB] = await Promise.all([
    getFeeDashboardMetrics({ schoolId: schoolB }),
    getFeeReportsDashboardData(schoolB, {}),
    getConcessionsOverview(schoolB, {}),
    loadDuesAndRemindersData(schoolB, {}),
  ]);
  assert(
    dashB.totalGrossBilledPaise === 0 &&
      reportsB.summary.total_billed_paise === 0 &&
      concB.concessions.length === 0 &&
      duesB.studentRows.length === 0,
    "Zero cross-school leakage into School B"
  );

  console.log("\n3. Checking Code Hygiene (Zero dead tabs, zero Peace Convent leaks, zero fake trends)...");
  const deadTabs = [
    "src/components/admin/fees/studentLedger/StudentCreditsAndConcessionsTab.tsx",
    "src/components/admin/fees/studentLedger/StudentLedgerJournalTab.tsx",
    "src/components/admin/fees/studentLedger/StudentTransportTab.tsx",
    "src/components/admin/fees/ImportInvoicesModal.tsx",
    "supabase/migrations/20261129140000_fee_redesign_reconciliation.sql",
  ];
  for (const rel of deadTabs) {
    assert(!fs.existsSync(path.resolve(rel)), `Dead file deleted: ${rel}`);
  }

  const hygieneChecks: Array<{ file: string; forbidden: string[] }> = [
    { file: "src/pages/admin/fees/FeeReportsPage.tsx", forbidden: ["year-2025-2026", "cls-nursery", "Sunrise International School", "↑ 12%", "₹31,80,000"] },
    { file: "src/pages/admin/fees/DuesRemindersPage.tsx", forbidden: ["Sunrise International School", '<option value="10">Class 10</option>', '<option value="Apr 2025">Apr 2025</option>'] },
    { file: "src/pages/admin/fees/FeeSettingsPage.tsx", forbidden: ["PEACE CONVENT SCHOOL", "peaceconvent@upi", "Peace Convent School"] },
    { file: "src/lib/receiptTemplate.ts", forbidden: ["Peace Convent School"] },
    { file: "src/components/admin/fees/InvoiceDetailModal.tsx", forbidden: ["Sunrise International School"] },
    { file: "src/pages/admin/fees/RefundsPage.tsx", forbidden: ["std-general", "myzkool_academic_years_"] },
    { file: "src/pages/admin/fees/InvoiceDetailPage.tsx", forbidden: ["peaceconvent@upi", "Rajesh Sharma", "1234567890", "default-school"] },
    { file: "src/pages/admin/fees/FeeTermsPage.tsx", forbidden: ["myzkool_academic_years_"] },
    { file: "src/pages/admin/fees/LateFeeRulesPage.tsx", forbidden: ["className=\"w-96 bg-white"] },
    { file: "src/services/previousFeeBalanceService.ts", forbidden: ["Math.max(appliedCount, validRows.length)"] },
  ];

  for (const hc of hygieneChecks) {
    const content = fs.readFileSync(path.resolve(hc.file), "utf-8");
    for (const token of hc.forbidden) {
      assert(!content.includes(token), `${hc.file} excludes forbidden hardcoded string '${token}'`);
    }
  }

  console.log("\n4. Checking Late Fee Rule Lifecycle & Previous Balance Validation...");
  const createdLf = await createLateFeeRule(schoolA, { name: "Standard Late Fee", method: "per_day", value: 2500, grace_days: 5 });
  assert(Boolean(createdLf.rule?.id), "createLateFeeRule returns persisted rule");
  const updatedLf = await updateLateFeeRule(schoolA, createdLf.rule!.id, { value: 5000, is_active: false });
  assert(updatedLf.rule?.value === 5000 && updatedLf.rule?.is_active === false, "updateLateFeeRule updates value and active flag");
  await deleteLateFeeRule(schoolA, createdLf.rule!.id);
  const afterDelLf = await getLateFeeRules(schoolA);
  assert(afterDelLf.rules.length === 0, "deleteLateFeeRule removes deleted rule");

  const prevReport = await validatePreviousBalancesImport({
    schoolId: schoolA,
    csvContent: "Admission_No,Student_Name,Academic_Year,Previous_Balance_Rupees,Remarks\nADM-101,Test One,2026-2027,1500,Carry forward\n,Invalid Missing,2026-2027,-10,Bad",
  });
  assert(
    prevReport.error_count === 1 && prevReport.valid_count === 1 && prevReport.rows[0].row_number === 2 && prevReport.rows[1].issues.length > 0,
    "validatePreviousBalancesImport populates row_number, issues, and error_count cleanly"
  );

  console.log("\n5. Checking Dashboard Chart Scale, Chronological AY Ordering, Refunds & Filter Reconciliation...");
  assert(formatIndianAxisRupees(0) === "₹0", "Indian Y-axis formats 0 as ₹0");
  assert(formatIndianAxisRupees(10000) === "₹10K", "Indian Y-axis formats 10000 as ₹10K");
  assert(formatIndianAxisRupees(50000) === "₹50K", "Indian Y-axis formats 50000 as ₹50K");
  assert(formatIndianAxisRupees(100000) === "₹1L", "Indian Y-axis formats 100000 as ₹1L");
  assert(formatIndianAxisRupees(200000) === "₹2L", "Indian Y-axis formats 200000 as ₹2L");

  const nicePeak = computeNiceAxisScale(12340000); // ₹1,23,400 peak
  assert(nicePeak.ticks.length === 5 && nicePeak.yMaxRupees >= 123400 && nicePeak.ticks[4] === nicePeak.yMaxRupees, "Y-axis auto-scales cleanly above max bar value");

  const donutPcts = computeReconciledPercentages([2020000, 9090000, 23530000]); // Live baseline split
  const donutSum = Math.round((donutPcts[0] + donutPcts[1] + donutPcts[2]) * 10) / 10;
  assert(donutSum === 100, `Donut chart reconciled percentages sum to 100.0% (got ${donutPcts.join(" + ")} = ${donutSum})`);

  // Test AY 2026-27 chronological Apr..Mar ordering, future flagging, date-range & class filtering, and refund tracking
  const schoolChart = "school-chart-ay-check";
  const ayIdChart = "ay-2026-2027-chart";
  localStorage.setItem(
    `myzkool_academic_years_${schoolChart}`,
    JSON.stringify([
      { id: ayIdChart, school_id: schoolChart, label: "2026–2027", start_date: "2026-04-01", end_date: "2027-03-31", is_current: true },
    ])
  );
  localStorage.setItem(
    `myzkool_students_${schoolChart}`,
    JSON.stringify([
      { id: "c-stu-1", school_id: schoolChart, first_name: "Anaya", last_name: "Rao", class_id: "cls-1", deleted_at: null },
      { id: "c-stu-2", school_id: schoolChart, first_name: "Kabir", last_name: "Mehta", class_id: "cls-2", deleted_at: null },
    ])
  );
  localStorage.setItem(
    `myzkool_student_enrollments_${schoolChart}`,
    JSON.stringify([
      { student_id: "c-stu-1", class_id: "cls-1", academic_year_id: ayIdChart, status: "active" },
      { student_id: "c-stu-2", class_id: "cls-2", academic_year_id: ayIdChart, status: "active" },
    ])
  );
  localStorage.setItem(
    `myzkool_student_dues_${schoolChart}`,
    JSON.stringify([
      { id: "cd-1", school_id: schoolChart, student_id: "c-stu-1", academic_year_id: ayIdChart, gross_paise: 1000000, concession_paise: 0, net_paise: 1000000, paid_paise: 400000, balance_paise: 600000, due_date: "2026-04-10", status: "partial" },
      { id: "cd-2", school_id: schoolChart, student_id: "c-stu-1", academic_year_id: ayIdChart, gross_paise: 500000, concession_paise: 0, net_paise: 500000, paid_paise: 0, balance_paise: 500000, due_date: "2099-02-10", status: "pending" },
      { id: "cd-future-ay", school_id: schoolChart, student_id: "c-stu-1", academic_year_id: ayIdChart, gross_paise: 300000, concession_paise: 0, net_paise: 300000, paid_paise: 0, balance_paise: 300000, due_date: "2027-02-10", status: "pending" },
      { id: "cd-cls2", school_id: schoolChart, student_id: "c-stu-2", academic_year_id: ayIdChart, gross_paise: 800000, concession_paise: 0, net_paise: 800000, paid_paise: 0, balance_paise: 800000, due_date: "2026-10-10", status: "pending" },
    ])
  );
  localStorage.setItem(
    `myzkool_fee_receipts_${schoolChart}`,
    JSON.stringify([
      { id: "cr-1", school_id: schoolChart, student_id: "c-stu-1", academic_year_id: ayIdChart, receipt_no: "REC-01", receipt_date: "2026-04-15", total_paise: 400000, status: "active" },
    ])
  );
  localStorage.setItem(
    `myzkool_fee_refunds_${schoolChart}`,
    JSON.stringify([
      { id: "cref-1", school_id: schoolChart, student_id: "c-stu-1", academic_year_id: ayIdChart, amount_paise: 50000, status: "paid", paid_at: "2026-05-01T10:00:00Z" },
    ])
  );

  const ayMetrics = await getFeeDashboardMetrics({ schoolId: schoolChart, academicYearId: ayIdChart });
  assert(
    ayMetrics.monthlyTrend.length === 12 &&
      ayMetrics.monthlyTrend[0].month === "2026-04" &&
      ayMetrics.monthlyTrend[11].month === "2027-03",
    `AY 2026-27 chart trend strictly spans 2026-04..2027-03 chronologically (got ${ayMetrics.monthlyTrend[0]?.month}..${ayMetrics.monthlyTrend[11]?.month})`
  );
  assert(ayMetrics.monthlyTrend[10].billedPaise === 300000 && ayMetrics.monthlyTrend[10].isFuture === true, "Feb 2027 due appears in Feb bar slot and is flagged future");
  assert(ayMetrics.totalRefundedPaise === 50000, "Paid refund amount tracked cleanly without corrupting demand");

  const cls1Metrics = await getFeeDashboardMetrics({ schoolId: schoolChart, academicYearId: ayIdChart, classId: "cls-1" });
  assert(cls1Metrics.monthlyTrend[6].billedPaise === 0 && cls1Metrics.totalNetBilledPaise === 1800000, "Class filter isolates both monthlyTrend and Donut demand to cls-1");

  const aprRangeMetrics = await getFeeDashboardMetrics({ schoolId: schoolChart, academicYearId: ayIdChart, startDate: "2026-04-01", endDate: "2026-04-30" });
  assert(
    aprRangeMetrics.totalNetBilledPaise === 1000000 &&
      aprRangeMetrics.totalCollectedPaise === 400000 &&
      aprRangeMetrics.monthlyTrend[10].billedPaise === 0,
    "Date-range filter consistently bounds KPIs, Donut demand, and Collection Overview bars"
  );

  console.log(`\n====================================================================`);
  console.log(`Results: ${passed} passed, ${failed} failed`);
  console.log(`====================================================================`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Test suite crashed:", err);
  process.exit(1);
});
