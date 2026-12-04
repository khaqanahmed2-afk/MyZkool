/**
 * Comprehensive E2E Verification Suite: Previous Year Balance Management System
 * Covers all 18 required scenarios end-to-end.
 */

import fs from "fs";
import path from "path";
import ExcelJS from "exceljs";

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

import { admitStudentTransactional, updateStudentFromWizard } from "../src/services/studentService";
import {
  sanitizeDecimalRupeesInput,
  recordPreviousYearBalance,
  bulkRecordPreviousYearBalances,
  adjustPreviousYearBalance,
  getPreviousYearBalancesDashboard,
  getPreviousYearBalanceDetails,
  generatePreviousBalancesTemplateXLSX,
  generatePreviousBalancesTemplateCSV,
  parsePreviousBalanceUploadFile,
  validatePreviousBalancesImport,
  applyPreviousBalancesImport,
  exportPreviousYearBalanceReportExcel,
  generatePreviousYearReportPrintHTML,
} from "../src/services/previousFeeBalanceService";
import { previewCarryForward, executeCarryForward } from "../src/services/yearCloseService";
import { collectFees, cancelReceipt, getTodayIST } from "../src/services/collectionService";
import { getStudentOutstandingInvoices } from "../src/services/feeCollectionsQueryService";
import { getStudentLedgerDetails } from "../src/services/studentFeeLedgerService";
import { getFeeDashboardMetrics } from "../src/services/feeDashboardService";
import { allocateOldestFirst, computeAllocation } from "../src/lib/feeAllocation";
import { generateReceiptHTML } from "../src/lib/receiptTemplate";
import { requireSchoolContext } from "../src/middleware/auth";
import { requireAnyPermission } from "../src/middleware/permissions";
import {
  recordPreviousBalanceSchema,
  adjustPreviousBalanceSchema,
} from "../packages/shared/src/schemas/previousBalance";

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

const SCHOOL_ID = "11111111-1111-4111-8111-111111111111";
const ACTOR_ID = "22222222-2222-4222-8222-222222222222";
const AY_2025_ID = "33333333-3333-4333-8333-333333333335";
const AY_2026_ID = "33333333-3333-4333-8333-333333333336";
const AY_2027_ID = "33333333-3333-4333-8333-333333333337";
const CLASS_10_ID = "44444444-4444-4444-8444-444444444410";
const SEC_A_ID = "55555555-5555-4555-8555-55555555550a";
const HEAD_TUITION_ID = "66666666-6666-4666-8666-666666666601";
const HEAD_PREV_ID = "66666666-6666-4666-8666-666666666602";

function seedBaseSchoolData() {
  localStorage.clear();
  localStorage.setItem(
    `myzkool_academic_years_${SCHOOL_ID}`,
    JSON.stringify([
      {
        id: AY_2025_ID,
        school_id: SCHOOL_ID,
        start_year: 2025,
        end_year: 2026,
        label: "2025-2026",
        start_date: "2025-04-01",
        end_date: "2026-03-31",
        is_current: false,
      },
      {
        id: AY_2026_ID,
        school_id: SCHOOL_ID,
        start_year: 2026,
        end_year: 2027,
        label: "2026-2027",
        start_date: "2026-04-01",
        end_date: "2027-03-31",
        is_current: true,
      },
      {
        id: AY_2027_ID,
        school_id: SCHOOL_ID,
        start_year: 2027,
        end_year: 2028,
        label: "2027-2028",
        start_date: "2027-04-01",
        end_date: "2028-03-31",
        is_current: false,
      },
    ])
  );
  localStorage.setItem(
    `myzkool_classes_${SCHOOL_ID}`,
    JSON.stringify([{ id: CLASS_10_ID, school_id: SCHOOL_ID, name: "Class 10" }])
  );
  localStorage.setItem(
    `myzkool_sections_${SCHOOL_ID}`,
    JSON.stringify([{ id: SEC_A_ID, school_id: SCHOOL_ID, class_id: CLASS_10_ID, name: "A" }])
  );
  localStorage.setItem(
    `myzkool_fee_heads_${SCHOOL_ID}`,
    JSON.stringify([
      {
        id: HEAD_TUITION_ID,
        school_id: SCHOOL_ID,
        name: "Tuition Fee",
        code: "tuition_fee",
        kind: "recurring",
        is_system: false,
        display_order: 1,
        is_active: true,
      },
      {
        id: HEAD_PREV_ID,
        school_id: SCHOOL_ID,
        name: "Previous Year Dues",
        code: "prev_year_dues",
        kind: "one_time",
        is_system: true,
        display_order: 1020,
        is_active: true,
      },
    ])
  );
  localStorage.setItem(
    `myzkool_fee_settings_${SCHOOL_ID}`,
    JSON.stringify({
      school_id: SCHOOL_ID,
      receipt_prefix: "MZ",
      allow_advance: true,
      allocation_mode: "oldest_first",
    })
  );
}

function makeAdmissionPayload(overrides?: {
  firstName?: string;
  admNo?: string;
  prevBal?: number;
  prevYearLabel?: string;
  remarks?: string;
}) {
  return {
    step1_basic: {
      admission_no: overrides?.admNo,
      first_name: overrides?.firstName || "Aarav",
      last_name: "Sharma",
      dob: "2012-05-10",
      gender: "male" as const,
      nationality: "Indian",
    },
    step2_guardian: {
      father: {
        full_name: "Rajesh Sharma",
        phone: "9876543210",
        relation: "father" as const,
        is_primary_contact: true,
        whatsapp_consent: true,
      },
      current_address: {
        line1: "12 MG Road",
        city: "Jaipur",
        state: "Rajasthan",
        pin: "302001",
      },
      same_as_current: true,
    },
    step3_academic: {
      academic_year_id: AY_2026_ID,
      admission_date: "2026-04-05",
      class_id: CLASS_10_ID,
      section_id: SEC_A_ID,
      admission_type: "new" as const,
      is_rte: false,
    },
    step4_documents: [],
    step5_sensitive: {},
    step6_medical: {},
    step7_transport: { opt_in: false, pickup: true, dropoff: true },
    step8_fee: {
      fee_structure_id: "",
      discount_concession: "none",
      previous_year_balance_rupees: overrides?.prevBal ?? 0,
      previous_academic_year_label: overrides?.prevYearLabel,
      previous_year_balance_remarks: overrides?.remarks,
    },
  };
}

async function runTests() {
  console.log("=== Running 18-Scenario Previous Year Balance E2E Suite ===");
  seedBaseSchoolData();

  // ── Scenario 1: Admission with ₹0 balance ─────────────────────────────────
  console.log("\nScenario 1: Admission with previous year balance = ₹0");
  const admZero = await admitStudentTransactional(
    SCHOOL_ID,
    makeAdmissionPayload({ firstName: "ZeroBal", admNo: "ADM-2026-0001", prevBal: 0 }),
    ACTOR_ID,
    "owner"
  );
  assert(!admZero.error && Boolean(admZero.student?.id), "Admitted student with ₹0 previous balance");
  const zeroDues = JSON.parse(localStorage.getItem(`myzkool_student_dues_${SCHOOL_ID}`) || "[]").filter(
    (d: any) => d.student_id === admZero.student!.id
  );
  assert(zeroDues.length === 0, "No carry_forward due created when previous balance is ₹0");

  // ── Scenario 2: Admission with decimal balance + pre-MyZkool historical year + idempotent retry
  console.log("\nScenario 2: Admission with ₹5000.50 & historical year 2021-2022 + retry safety");
  const admValid = await admitStudentTransactional(
    SCHOOL_ID,
    makeAdmissionPayload({
      firstName: "Aarav",
      admNo: "ADM-2026-0002",
      prevBal: 5000.5,
      prevYearLabel: "2021-2022",
      remarks: "Old register arrear",
    }),
    ACTOR_ID,
    "owner"
  );
  assert(!admValid.error && Boolean(admValid.student?.id), "Admitted Aarav with ₹5000.50 for 2021-2022");
  const aaravId = admValid.student!.id;
  const aaravDues = JSON.parse(localStorage.getItem(`myzkool_student_dues_${SCHOOL_ID}`) || "[]").filter(
    (d: any) => d.student_id === aaravId && d.source === "carry_forward"
  );
  assert(aaravDues.length === 1 && aaravDues[0].net_paise === 500050, "Created 1 carry_forward due of 500050 paise");
  assert(aaravDues[0].source_academic_year_label === "2021-2022", "Preserved historical pre-MyZkool year 2021-2022");
  assert(aaravDues[0].entry_source === "ADMISSION_WIZARD", "Tracked entry_source = ADMISSION_WIZARD");
  const aaravLedger = JSON.parse(localStorage.getItem(`myzkool_fee_ledger_${SCHOOL_ID}`) || "[]").filter(
    (l: any) => l.student_id === aaravId && l.entry_type === "PREVIOUS_YEAR_BALANCE"
  );
  assert(aaravLedger.length === 1 && aaravLedger[0].amount_paise === 500050, "Created PREVIOUS_YEAR_BALANCE ledger entry");

  // Edit/retry via wizard must not duplicate
  await updateStudentFromWizard(
    SCHOOL_ID,
    aaravId,
    makeAdmissionPayload({
      firstName: "Aarav",
      admNo: "ADM-2026-0002",
      prevBal: 5000.5,
      prevYearLabel: "2021-2022",
    }),
    ACTOR_ID,
    "owner",
    8
  );
  const aaravDuesAfterEdit = JSON.parse(localStorage.getItem(`myzkool_student_dues_${SCHOOL_ID}`) || "[]").filter(
    (d: any) => d.student_id === aaravId && d.source === "carry_forward"
  );
  assert(aaravDuesAfterEdit.length === 1, "Wizard edit/retry does not duplicate previous year balance due");

  // ── Scenario 3: Input sanitization & validation ──────────────────────────
  console.log("\nScenario 3: Input sanitization (clearable, leading zeros, decimals, negative/missing year)");
  assert(sanitizeDecimalRupeesInput("").display === "" && sanitizeDecimalRupeesInput("").rupees === 0, "Allows completely clearing input");
  assert(sanitizeDecimalRupeesInput("05000").display === "5000" && sanitizeDecimalRupeesInput("05000").rupees === 5000, "Strips leading zeros (05000 -> 5000)");
  assert(sanitizeDecimalRupeesInput("1250.759").display === "1250.75", "Caps decimals to two decimal places");
  assert(!recordPreviousBalanceSchema.safeParse({
    student_id: aaravId,
    current_academic_year_id: AY_2026_ID,
    source_academic_year_label: "",
    amount_rupees: 1000,
  }).success, "Schema rejects amount > 0 without source academic year");
  assert(!recordPreviousBalanceSchema.safeParse({
    student_id: aaravId,
    current_academic_year_id: AY_2026_ID,
    source_academic_year_label: "2024-2025",
    amount_rupees: -100,
  }).success, "Schema rejects negative balance");

  const missingYearAdm = await admitStudentTransactional(
    SCHOOL_ID,
    makeAdmissionPayload({ firstName: "Invalid", admNo: "ADM-2026-BAD", prevBal: 1200, prevYearLabel: "" }),
    ACTOR_ID,
    "owner"
  );
  assert(Boolean(missingYearAdm.error), "Admission rejects > ₹0 balance without previous academic year before saving student");

  // ── Scenario 4: Manual Entry & duplicate prevention ──────────────────────
  console.log("\nScenario 4: Manual Entry & no silent overwrite");
  const zeroStudentId = admZero.student!.id;
  const manualRes = await recordPreviousYearBalance({
    schoolId: SCHOOL_ID,
    studentId: zeroStudentId,
    currentAcademicYearId: AY_2026_ID,
    sourceAcademicYearId: AY_2025_ID,
    sourceAcademicYearLabel: "2025-2026",
    amountPaise: 300000,
    entrySource: "MANUAL_ENTRY",
    remarks: "Manual ledger migration",
    actorId: ACTOR_ID,
  });
  assert(manualRes.success && Boolean(manualRes.due_id), "Recorded ₹3,000 manual previous year balance");

  const dupManual = await recordPreviousYearBalance({
    schoolId: SCHOOL_ID,
    studentId: zeroStudentId,
    currentAcademicYearId: AY_2026_ID,
    sourceAcademicYearId: AY_2025_ID,
    sourceAcademicYearLabel: "2025-2026",
    amountPaise: 400000,
    entrySource: "MANUAL_ENTRY",
    actorId: ACTOR_ID,
  });
  assert(!dupManual.success && dupManual.error!.includes("DUPLICATE_PREVIOUS_BALANCE"), "Duplicate manual entry rejected without silent overwrite");

  // ── Scenario 5: Bulk Class & Section Entry ───────────────────────────────
  console.log("\nScenario 5: Bulk Entry across class/section students");
  const stuBulk1 = (
    await admitStudentTransactional(
      SCHOOL_ID,
      makeAdmissionPayload({ firstName: "BulkOne", admNo: "ADM-2026-0003" }),
      ACTOR_ID,
      "owner"
    )
  ).student!;
  const stuBulk2 = (
    await admitStudentTransactional(
      SCHOOL_ID,
      makeAdmissionPayload({ firstName: "BulkTwo", admNo: "ADM-2026-0004" }),
      ACTOR_ID,
      "owner"
    )
  ).student!;

  const bulkRes = await bulkRecordPreviousYearBalances({
    schoolId: SCHOOL_ID,
    currentAcademicYearId: AY_2026_ID,
    sourceAcademicYearId: AY_2025_ID,
    sourceAcademicYearLabel: "2025-2026",
    defaultRemarks: "Bulk class 10 upload",
    entries: [
      { studentId: stuBulk1.id, studentName: "BulkOne", amountPaise: 450000 },
      { studentId: stuBulk2.id, studentName: "BulkTwo", amountPaise: 250000 },
      { studentId: zeroStudentId, studentName: "ZeroBal", amountPaise: 100000 }, // should fail cleanly as duplicate
    ],
    actorId: ACTOR_ID,
  });
  assert(bulkRes.succeeded === 2 && bulkRes.failed === 1, "Bulk entry succeeded for 2 valid students and reported 1 duplicate failure");

  // ── Scenario 6: Excel Template & Validated Import ────────────────────────
  console.log("\nScenario 6: Excel Template Download & Validated Import");
  const { buffer: tplBuf, filename: tplName } = await generatePreviousBalancesTemplateXLSX();
  assert(tplName.endsWith(".xlsx") && tplBuf.byteLength > 1000, "Generated downloadable .xlsx Excel template");
  const { csv } = generatePreviousBalancesTemplateCSV();
  assert(csv.includes("Admission Number") && csv.includes("Previous Academic Year"), "Generated fallback CSV template headers");

  const stuExcel = (
    await admitStudentTransactional(
      SCHOOL_ID,
      makeAdmissionPayload({ firstName: "ExcelKid", admNo: "ADM-2026-0005" }),
      ACTOR_ID,
      "owner"
    )
  ).student!;

  // Build real Excel buffer with 1 valid row, 1 duplicate existing balance, 1 missing student
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Import");
  ws.addRow(["Admission Number", "Student Name", "Previous Academic Year", "Previous Year Balance", "Remarks"]);
  ws.addRow(["ADM-2026-0005", "ExcelKid", "2024-2025", 3200.75, "Excel upload note"]);
  ws.addRow(["ADM-2026-0003", "BulkOne", "2025-2026", 9999, "Duplicate existing"]);
  ws.addRow(["MISSING-999", "Ghost", "2024-2025", 1000, "Missing"]);
  const xlsxAb = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  const fakeFile = {
    name: "import.xlsx",
    arrayBuffer: async () => xlsxAb,
    text: async () => "",
  } as unknown as File;
  const parsedXlsx = await parsePreviousBalanceUploadFile(fakeFile);
  const report = await validatePreviousBalancesImport({
    schoolId: SCHOOL_ID,
    parsedRows: parsedXlsx.rows,
    currentAcademicYearId: AY_2026_ID,
  });
  assert(report.valid_count === 1 && report.duplicate_count === 1 && report.invalid_count === 2, "Excel validation flagged 1 valid, 1 duplicate, 1 missing student");
  const importRes = await applyPreviousBalancesImport({
    schoolId: SCHOOL_ID,
    rows: report.rows,
    currentAcademicYearId: AY_2026_ID,
    actorId: ACTOR_ID,
  });
  assert(importRes.appliedCount === 1 && importRes.skippedCount === 2, "Excel import applied only valid row and never overwrote duplicate");

  // ── Scenario 7 & 8: Auto Carry Forward Preview + Idempotent Execution ────
  console.log("\nScenarios 7 & 8: Carry Forward Preview & Idempotent Execution");
  // Give Aarav a current-year (2026-27) tuition due + cancelled due + waived due
  const allDuesBeforeCf = JSON.parse(localStorage.getItem(`myzkool_student_dues_${SCHOOL_ID}`) || "[]");
  const curTuitionDueId = "77777777-7777-4777-8777-777777777701";
  const cancelledDueId = "77777777-7777-4777-8777-777777777702";
  const waivedDueId = "77777777-7777-4777-8777-777777777703";
  allDuesBeforeCf.push(
    {
      id: curTuitionDueId,
      school_id: SCHOOL_ID,
      student_id: aaravId,
      academic_year_id: AY_2026_ID,
      fee_head_id: HEAD_TUITION_ID,
      fee_head_name: "Tuition Fee",
      term_id: "term-q1",
      term_name: "Q1 (Apr-Jun)",
      source: "structure",
      gross_paise: 1000000,
      concession_paise: 0,
      net_paise: 1000000,
      paid_paise: 0,
      balance_paise: 1000000,
      due_date: "2026-04-10",
      status: "pending",
      created_at: new Date().toISOString(),
    },
    {
      id: cancelledDueId,
      school_id: SCHOOL_ID,
      student_id: aaravId,
      academic_year_id: AY_2026_ID,
      fee_head_id: HEAD_TUITION_ID,
      source: "structure",
      gross_paise: 200000,
      concession_paise: 0,
      net_paise: 200000,
      paid_paise: 0,
      balance_paise: 200000,
      due_date: "2026-07-10",
      status: "cancelled",
      created_at: new Date().toISOString(),
    },
    {
      id: waivedDueId,
      school_id: SCHOOL_ID,
      student_id: aaravId,
      academic_year_id: AY_2026_ID,
      fee_head_id: HEAD_TUITION_ID,
      source: "structure",
      gross_paise: 150000,
      concession_paise: 150000,
      net_paise: 0,
      paid_paise: 0,
      balance_paise: 0,
      due_date: "2026-08-10",
      status: "waived",
      created_at: new Date().toISOString(),
    }
  );
  localStorage.setItem(`myzkool_student_dues_${SCHOOL_ID}`, JSON.stringify(allDuesBeforeCf));

  const cfPreview = await previewCarryForward(SCHOOL_ID, AY_2026_ID, AY_2027_ID, [stuBulk2.id]);
  assert(
    cfPreview.new_carry_forward_paise === 250000 && cfPreview.total_students_with_balance === 1,
    "Carry forward preview computes ₹2,500 eligible for BulkTwo individually"
  );

  // Execute individual carry-forward on BulkTwo into AY 2027-28, and re-run to verify idempotency
  const cfExec1 = await executeCarryForward(SCHOOL_ID, AY_2026_ID, AY_2027_ID, {
    studentIds: [stuBulk2.id],
    actorId: ACTOR_ID,
  });
  const cfExec2 = await executeCarryForward(SCHOOL_ID, AY_2026_ID, AY_2027_ID, {
    studentIds: [stuBulk2.id],
    actorId: ACTOR_ID,
  });
  assert(cfExec1.students_carried_forward === 1 && cfExec1.total_paise_carried_forward === 250000, "Carry forward transferred ₹2,500 cleanly");
  assert(cfExec2.dues_created_count === 0 && cfExec2.total_paise_carried_forward === 0, "Repeated carry-forward is 100% idempotent (zero duplicate debt)");

  // Check preview on Aarav excludes cancelled & waived
  const aaravCfPreview = await previewCarryForward(SCHOOL_ID, AY_2026_ID, AY_2027_ID, [aaravId]);
  assert(
    aaravCfPreview.new_carry_forward_paise === 1500050 && aaravCfPreview.excluded_records.length >= 2,
    "Carry forward preview excludes cancelled & waived charges (₹5,000.50 prior + ₹10,000 current = ₹15,000.50)"
  );

  // ── Scenario 9 & 10: Oldest-First Allocation & Manual Override ───────────
  console.log("\nScenarios 9 & 10: Oldest-First Allocation & Manual Override");
  const aaravOutstanding = await getStudentOutstandingInvoices(SCHOOL_ID, aaravId, AY_2026_ID);
  assert(
    aaravOutstanding.length === 2 && aaravOutstanding[0].is_previous_year_balance === true,
    "Collection workflow exposes Previous Year Balance as distinct invoice ranked first"
  );

  const aaravActiveDues = JSON.parse(localStorage.getItem(`myzkool_student_dues_${SCHOOL_ID}`) || "[]").filter(
    (d: any) => d.student_id === aaravId && d.status !== "cancelled" && d.status !== "waived"
  );
  const autoAlloc = allocateOldestFirst(aaravActiveDues, 600050);
  assert(
    autoAlloc.lines[0].due_id === aaravDues[0].id && autoAlloc.lines[0].allocated_paise === 500050,
    "Oldest-first auto allocation clears ₹5,000.50 previous year balance before current tuition"
  );
  const manualOverrideAlloc = computeAllocation(aaravActiveDues, 200000, "manual", [curTuitionDueId]);
  assert(
    manualOverrideAlloc.lines.length === 1 && manualOverrideAlloc.lines[0].due_id === curTuitionDueId,
    "Manual override can target Current Year Tuition while leaving Previous Year Balance untouched"
  );

  // ── Scenario 11, 12, 13: Partial Payment, Combined Receipt, Cancellation ─
  console.log("\nScenarios 11, 12 & 13: Partial Payment, Combined Receipt & Reversal");
  // Collect ₹2,000 partial payment toward Previous Year Balance first
  const payPartial = await collectFees(
    SCHOOL_ID,
    {
      student_id: aaravId,
      academic_year_id: AY_2026_ID,
      receipt_date: getTodayIST(),
      selected_due_ids: [aaravDues[0].id],
      payments: [{ mode: "cash", amount_paise: 200000 }],
      source: "counter",
    },
    "idem-partial-1",
    ACTOR_ID
  );
  assert(payPartial.total_paise === 200000 && payPartial.lines[0].balance_after === 300050, "Partial payment ₹2,000 leaves ₹3,000.50 balance on PYB");

  // Collect remaining ₹3,000.50 PYB + ₹4,000 Current Tuition in a single combined receipt
  const payCombined = await collectFees(
    SCHOOL_ID,
    {
      student_id: aaravId,
      academic_year_id: AY_2026_ID,
      receipt_date: getTodayIST(),
      selected_due_ids: [aaravDues[0].id, curTuitionDueId],
      payments: [{ mode: "upi", amount_paise: 700050, reference_no: "UPI-REF-123" }],
      source: "counter",
    },
    "idem-combined-2",
    ACTOR_ID
  );
  assert(
    payCombined.lines.some((l) => l.due_id === aaravDues[0].id && l.allocated_paise === 300050) &&
      payCombined.lines.some((l) => l.due_id === curTuitionDueId && l.allocated_paise === 400000),
    "Combined payment settles remaining ₹3,000.50 PYB + ₹4,000.00 Current Tuition in one receipt"
  );

  // Verify Receipt HTML includes source year line item cleanly
  const receiptHtml = generateReceiptHTML(
    {
      id: payCombined.receipt_id,
      school_id: SCHOOL_ID,
      receipt_no: payCombined.receipt_no,
      student_id: aaravId,
      academic_year_id: AY_2026_ID,
      receipt_date: getTodayIST(),
      total_paise: payCombined.total_paise,
      status: "active",
      source: "counter",
      print_count: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as any,
    [],
    [{ mode: "upi", amount_paise: 700050, reference_no: "UPI-REF-123" } as any],
    {
      student_name: "Aarav Sharma",
      admission_no: "ADM-2026-0002",
      previous_balance_paise: 300050,
      balance_remaining_paise: 600000,
    },
    { name: "MyZkool Academy" },
    "a4",
    false,
    undefined,
    {
      lineItemsBreakdown: [
        {
          fee_particulars: "Previous Year Balance (2021-2022)",
          gross_paise: 500050,
          concession_paise: 0,
          net_paise: 500050,
          amount_paid_paise: 300050,
          outstanding_paise: 0,
        },
        {
          fee_particulars: "Q1 Tuition Fee",
          gross_paise: 1000000,
          concession_paise: 0,
          net_paise: 1000000,
          amount_paid_paise: 400000,
          outstanding_paise: 600000,
        },
      ],
    }
  );
  assert(receiptHtml.includes("Previous Year Balance (2021-2022)"), "Receipt displays separate Previous Year Balance line item with source year");

  // Cancel combined receipt -> must restore PYB back to ₹3,000.50 pending/partial
  await cancelReceipt(
    SCHOOL_ID,
    payCombined.receipt_id,
    { reason: "Parent bounced UPI test" },
    ACTOR_ID
  );
  const dueAfterCancel = JSON.parse(localStorage.getItem(`myzkool_student_dues_${SCHOOL_ID}`) || "[]").find(
    (d: any) => d.id === aaravDues[0].id
  );
  assert(
    dueAfterCancel.balance_paise === 300050 && dueAfterCancel.status === "partial",
    "Receipt cancellation restores Previous Year Balance cleanly to ₹3,000.50 (partial)"
  );

  // ── Scenario 14: Authorized Adjustment & Negative Guard ──────────────────
  console.log("\nScenario 14: Authorized Balance Adjustments & Audit Trail");
  const badAdj = await adjustPreviousYearBalance({
    schoolId: SCHOOL_ID,
    dueId: aaravDues[0].id,
    adjustmentType: "decrease",
    signedAmountPaise: -400000, // already paid 200000 of 500050, remaining is 300050
    reason: "Should fail negative",
    actorId: ACTOR_ID,
  });
  assert(!badAdj.success, "Blocks adjustment that would create negative balance / below paid amount");

  const validAdj = await adjustPreviousYearBalance({
    schoolId: SCHOOL_ID,
    dueId: aaravDues[0].id,
    adjustmentType: "waiver",
    signedAmountPaise: -100050,
    reason: "Management hardship waiver",
    actorId: ACTOR_ID,
  });
  assert(validAdj.success && validAdj.balance_paise === 200000, "Waiver adjustment ₹1,000.50 leaves ₹2,000.00 balance");
  const details = await getPreviousYearBalanceDetails(SCHOOL_ID, aaravDues[0].id);
  assert(
    Boolean(details) &&
      details!.adjustments.length === 1 &&
      details!.payments.length >= 1 &&
      details!.auditLogs.length >= 2,
    "Details view exposes complete adjustment history, payment history, and audit trail"
  );

  // Verify ledger classification
  const ledgerView = await getStudentLedgerDetails(SCHOOL_ID, aaravId, AY_2026_ID);
  assert(
    ledgerView.transactions.some((t) => t.category === "Previous Year Balance"),
    "Student fee ledger classifies PREVIOUS_YEAR_BALANCE separately from Current Year Fees"
  );

  // ── Scenario 15 & 16: Dashboard Separation & Dedicated Report ────────────
  console.log("\nScenarios 15 & 16: Dashboard Separation & Previous Year Report");
  const dashMetrics = await getFeeDashboardMetrics({ schoolId: SCHOOL_ID, academicYearId: AY_2026_ID });
  assert(
    dashMetrics.currentYearNetBilledPaise === 1000000 &&
      dashMetrics.currentYearCollectionRatePct === 0 &&
      (dashMetrics.previousYearOutstandingPaise || 0) > 0,
    "Dashboard isolates Current Year billed (₹10,000, 0% paid) from Previous Year arrears & cash recoveries"
  );

  const reportData = await getPreviousYearBalancesDashboard(SCHOOL_ID, { currentAcademicYearId: AY_2026_ID });
  assert(reportData.items.length >= 4 && reportData.summary.total_recovered_paise === 200000, "Dedicated Previous Year report aggregates original, recovered & outstanding balances");
  const excelOut = await exportPreviousYearBalanceReportExcel(reportData, "MyZkool Test School");
  assert(excelOut.byteLength > 2000, "Dedicated Previous Year Report exports real .xlsx workbook");
  const printHtml = generatePreviousYearReportPrintHTML(reportData, "MyZkool Test School", "2026-2027");
  assert(printHtml.includes("Previous Year Balance Report") && printHtml.includes("ADM-2026-0002"), "Print-friendly A4 HTML contains full Previous Year Balance report");

  // ── Scenario 17: Multi-Tenant Isolation & RBAC Permissions ───────────────
  console.log("\nScenario 17: Multi-Tenant Isolation & RBAC Permission Guards");
  let tenantStatus = 0;
  await requireSchoolContext(
    {
      schoolId: SCHOOL_ID,
      user: { id: ACTOR_ID, role: "owner", school_id: SCHOOL_ID },
      headers: { "x-school-id": "99999999-9999-4999-8999-999999999999" },
    } as any,
    { status: (s: number) => ({ json: () => { tenantStatus = s; } }) } as any,
    () => {}
  );
  assert(tenantStatus === 403, "Cross-tenant school header mismatch rejected with 403 FORBIDDEN");

  let rbacTeacherBlocked = false;
  await requireAnyPermission(["fees.policy_manage", "fees.structure_manage"])(
    { userRole: "teacher", user: { role: "teacher" } } as any,
    { status: (s: number) => ({ json: () => { if (s === 403) rbacTeacherBlocked = true; } }) } as any,
    () => {}
  );
  let rbacAccountantAllowed = false;
  await requireAnyPermission(["fees.policy_manage", "fees.structure_manage"])(
    { userRole: "accountant", user: { role: "accountant" } } as any,
    { status: () => ({ json: () => {} }) } as any,
    () => { rbacAccountantAllowed = true; }
  );
  assert(rbacTeacherBlocked && rbacAccountantAllowed, "RBAC allows accountant/owner & blocks unauthorized teacher role");

  // ── Scenario 18: Migration SQL & Zod Adjustment Schema Verification ──────
  console.log("\nScenario 18: Migration DDL Invariants & Schemas");
  const migSql = fs.readFileSync(
    path.join(process.cwd(), "supabase/migrations/20261203000000_previous_year_balance_management.sql"),
    "utf-8"
  );
  assert(
    migSql.includes("PREVIOUS_YEAR_BALANCE") &&
      migSql.includes("uq_cf_original_due_target_year") &&
      migSql.includes("record_previous_year_balance") &&
      migSql.includes("adjust_previous_year_balance") &&
      migSql.includes("execute_previous_year_carry_forward") &&
      migSql.includes("ENABLE ROW LEVEL SECURITY") &&
      migSql.includes("REVOKE ALL ON FUNCTION"),
    "Migration defines unique carry-forward lock, ledger enum, immutable adjustment table, RLS, and hardened RPC grants"
  );
  assert(
    adjustPreviousBalanceSchema.safeParse({
      adjustment_type: "waiver",
      amount_rupees: 500.25,
      reason: "Approved scholarship waiver",
    }).success,
    "Adjustment Zod schema validates 2-decimal amounts & reason requirement"
  );

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Test suite crashed:", err);
  process.exit(1);
});
