/**
 * Comprehensive Phase J End-to-End Verification Suite
 * Student Fee Management Redesign, Financial Integrity & Edge Cases
 *
 * Scenarios verified (with dynamic relative IST dates so tests never drift):
 * 1. Grouped Fee Schedule across monthly/quarterly/annual/one-time/custom dues + status derivation (Paid, Overdue, Due Today, Partial, Upcoming, Waived, Cancelled exclusion)
 * 2. Centralized Financial Summary consistency & integer paise math across student details, summaries, and overdue subsetting
 * 3. Concessions & 100% RTE Fee Waivers (gross/concessions/net accurate; waived excluded from outstanding & overdue)
 * 4. Transport real data (no hardcoded "Route A" or 120000 fallbacks)
 * 5. Unreceipted legacy settlements & uninvoiced dues (no fabricated INV-/RCPT- numbers)
 * 6. Advance credit lifecycle: over-payment creates credit -> apply credit with ₹0 cash -> cancel restores credit -> allow_advance=false blocks excess
 * 7. Idempotency key duplicate guard + Closed Business Date guard (blocks collection & cancellation)
 * 8. Multi-tenant & Academic Year isolation across ledger details, outstanding invoices & advance credits
 * 9. Lazy loading (`includeAdditionalDetails: false` -> `getStudentAdditionalFinancialDetails`) & cache invalidation
 */

import {
  getStudentFeeSummaries,
  getStudentLedgerDetails,
  getStudentAdditionalFinancialDetails,
  computeCanonicalDueStatus,
  getTodayIST,
} from "../src/services/studentFeeLedgerService";
import { collectFees, cancelReceipt, isDateClosed } from "../src/services/collectionService";
import {
  getStudentOutstandingInvoices,
  getStudentAvailableAdvanceCredit,
} from "../src/services/feeCollectionsQueryService";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    passed++;
    console.log(`  ✓ PASS: ${message}`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${message}`);
  }
}

function addDaysIST(baseDate: string, deltaDays: number): string {
  const [y, m, d] = baseDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function setupMockLocalStorage() {
  const store: Record<string, string> = {};
  (globalThis as any).localStorage = {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = String(v);
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k];
    },
    get length() {
      return Object.keys(store).length;
    },
    key: (idx: number) => Object.keys(store)[idx] || null,
  };
  return store;
}

async function runPhaseJTests() {
  console.log("================================================================================");
  console.log("  MyZkool Student Fee Management Phase J — End-to-End Verification Suite");
  console.log("================================================================================\n");

  setupMockLocalStorage();
  const today = getTodayIST();
  const past15 = addDaysIST(today, -15);
  const past5 = addDaysIST(today, -5);
  const future10 = addDaysIST(today, 10);
  const future40 = addDaysIST(today, 40);

  const schoolA = "phasej-school-a";
  const schoolB = "phasej-school-b";
  const ayCurrent = "ay-2026-27";
  const ayPrev = "ay-2025-26";

  const headTuition = { id: "hd-tuition", name: "Tuition Fee", code: "tuition_fee" };
  const headAnnual = { id: "hd-annual", name: "Annual Charges", code: "annual_charges" };
  const headTransport = { id: "hd-transport", name: "Transport Fee", code: "transport_fee" };
  const headLegacy = { id: "hd-legacy", name: "Exam Fee", code: "exam_fee" };

  const termApr = { id: "tm-apr", name: "April 2026", period_start: past15, due_date: past15 };
  const termMay = { id: "tm-may", name: "May 2026", period_start: today, due_date: today };
  const termJun = { id: "tm-jun", name: "June 2026", period_start: future10, due_date: future10 };

  localStorage.setItem(`myzkool_classes_${schoolA}`, JSON.stringify([{ id: "cls-5", name: "Class 5" }]));
  localStorage.setItem(`myzkool_sections_${schoolA}`, JSON.stringify([{ id: "sec-a", name: "A", class_id: "cls-5" }]));
  localStorage.setItem(`myzkool_fee_heads_${schoolA}`, JSON.stringify([headTuition, headAnnual, headTransport, headLegacy]));
  localStorage.setItem(`myzkool_fee_terms_${schoolA}`, JSON.stringify([termApr, termMay, termJun]));
  localStorage.setItem(
    `myzkool_academic_years_${schoolA}`,
    JSON.stringify([
      { id: ayCurrent, label: "2026–2027", name: "2026–2027", is_current: true },
      { id: ayPrev, label: "2025–2026", name: "2025–2026", is_current: false },
    ])
  );
  localStorage.setItem(
    `myzkool_fee_settings_${schoolA}`,
    JSON.stringify({
      school_id: schoolA,
      receipt_prefix: "PJ",
      invoice_prefix: "INV",
      allocation_mode: "auto_oldest_first",
      allow_partial: true,
      allow_advance: true,
    })
  );

  // Students in School A
  const stdFull = {
    id: "std-full",
    school_id: schoolA,
    first_name: "Ananya",
    last_name: "Verma",
    admission_no: "ADM-PJ-001",
    class_id: "cls-5",
    section_id: "sec-a",
    status: "active",
    previous_year_balance_paise: 150000, // ₹1,500
  };
  const stdRte = {
    id: "std-rte",
    school_id: schoolA,
    first_name: "Kabir",
    last_name: "Singh",
    admission_no: "ADM-PJ-002",
    class_id: "cls-5",
    section_id: "sec-a",
    status: "active",
    is_rte: true,
  };
  const stdAdvance = {
    id: "std-adv",
    school_id: schoolA,
    first_name: "Meera",
    last_name: "Nair",
    admission_no: "ADM-PJ-003",
    class_id: "cls-5",
    section_id: "sec-a",
    status: "active",
  };
  localStorage.setItem(`myzkool_students_${schoolA}`, JSON.stringify([stdFull, stdRte, stdAdvance]));

  // Transport Assignment WITHOUT route/stop metadata to verify no fake fallbacks ("Route A" / 120000)
  localStorage.setItem(
    `myzkool_transport_assignments_${schoolA}`,
    JSON.stringify([
      {
        id: "ta-1",
        school_id: schoolA,
        student_id: stdFull.id,
        status: "active",
        service_type: "pickup",
      },
    ])
  );

  // Seed Dues for School A:
  // stdFull:
  //   - Apr Tuition: Gross ₹3,000, Concession ₹500, Net ₹2,500, Paid ₹1,000 (backed by receipt), Bal ₹1,500 -> Overdue
  //   - Apr Transport: Gross ₹1,200, Net ₹1,200, Paid ₹0, Bal ₹1,200 -> Overdue (grouped under April 2026)
  //   - May Tuition (Due Today): Gross ₹2,500, Net ₹2,500, Paid ₹0, Bal ₹2,500 -> Due Today
  //   - Jun Uninvoiced Charge: Gross ₹1,800, Net ₹1,800, Paid ₹1,800 (UNRECEIPTED legacy!), Bal ₹0, invoice_no: null
  //   - Future Custom One-Time Annual: Gross ₹2,000, Net ₹2,000, Paid ₹0, Bal ₹2,000 -> Upcoming
  //   - Cancelled Due: Gross ₹9,999, Net ₹9,999 -> Must NEVER affect active totals
  //   - Foreign AY Due (ayPrev): Gross ₹5,000 -> Must NOT bleed into ayCurrent
  const duesSchoolA = [
    {
      id: "due-a-1",
      school_id: schoolA,
      student_id: stdFull.id,
      academic_year_id: ayCurrent,
      fee_head_id: headTuition.id,
      term_id: termApr.id,
      due_date: past15,
      gross_paise: 300000,
      concession_paise: 50000,
      net_paise: 250000,
      paid_paise: 100000,
      balance_paise: 150000,
      status: "partial",
      source: "structure",
      invoice_no: "INV-2026-101",
      created_at: `${past15}T00:00:00Z`,
      updated_at: `${past15}T00:00:00Z`,
    },
    {
      id: "due-a-2",
      school_id: schoolA,
      student_id: stdFull.id,
      academic_year_id: ayCurrent,
      fee_head_id: headTransport.id,
      term_id: termApr.id,
      due_date: past15,
      gross_paise: 120000,
      concession_paise: 0,
      net_paise: 120000,
      paid_paise: 0,
      balance_paise: 120000,
      status: "pending",
      source: "transport",
      invoice_no: "INV-2026-101",
      created_at: `${past15}T00:00:00Z`,
      updated_at: `${past15}T00:00:00Z`,
    },
    {
      id: "due-a-3",
      school_id: schoolA,
      student_id: stdFull.id,
      academic_year_id: ayCurrent,
      fee_head_id: headTuition.id,
      term_id: termMay.id,
      due_date: today,
      gross_paise: 250000,
      concession_paise: 0,
      net_paise: 250000,
      paid_paise: 0,
      balance_paise: 250000,
      status: "pending",
      source: "structure",
      invoice_no: "INV-2026-102",
      created_at: `${today}T00:00:00Z`,
      updated_at: `${today}T00:00:00Z`,
    },
    {
      id: "due-a-4",
      school_id: schoolA,
      student_id: stdFull.id,
      academic_year_id: ayCurrent,
      fee_head_id: headLegacy.id,
      term_id: termJun.id,
      due_date: future10,
      gross_paise: 180000,
      concession_paise: 0,
      net_paise: 180000,
      paid_paise: 180000,
      balance_paise: 0,
      status: "paid",
      source: "structure",
      invoice_no: null,
      created_at: `${past5}T00:00:00Z`,
      updated_at: `${past5}T00:00:00Z`,
    },
    {
      id: "due-a-5",
      school_id: schoolA,
      student_id: stdFull.id,
      academic_year_id: ayCurrent,
      fee_head_id: headAnnual.id,
      term_id: null,
      due_date: future40,
      gross_paise: 200000,
      concession_paise: 0,
      net_paise: 200000,
      paid_paise: 0,
      balance_paise: 200000,
      status: "pending",
      source: "structure",
      invoice_no: null, // Second uninvoiced charge
      created_at: `${today}T00:00:00Z`,
      updated_at: `${today}T00:00:00Z`,
    },
    {
      id: "due-a-cancelled",
      school_id: schoolA,
      student_id: stdFull.id,
      academic_year_id: ayCurrent,
      fee_head_id: headAnnual.id,
      term_id: termApr.id,
      due_date: past15,
      gross_paise: 999900,
      concession_paise: 0,
      net_paise: 999900,
      paid_paise: 0,
      balance_paise: 999900,
      status: "cancelled",
      source: "structure",
      invoice_no: "INV-CANC",
      created_at: `${past15}T00:00:00Z`,
      updated_at: `${past15}T00:00:00Z`,
    },
    {
      id: "due-a-prev-year",
      school_id: schoolA,
      student_id: stdFull.id,
      academic_year_id: ayPrev,
      fee_head_id: headTuition.id,
      term_id: null,
      due_date: past15,
      gross_paise: 500000,
      concession_paise: 0,
      net_paise: 500000,
      paid_paise: 0,
      balance_paise: 500000,
      status: "pending",
      source: "structure",
      invoice_no: "INV-2025-001",
      created_at: `${past15}T00:00:00Z`,
      updated_at: `${past15}T00:00:00Z`,
    },
    // stdRte: 100% waived past-due fee
    {
      id: "due-rte-1",
      school_id: schoolA,
      student_id: stdRte.id,
      academic_year_id: ayCurrent,
      fee_head_id: headTuition.id,
      term_id: termApr.id,
      due_date: past15,
      gross_paise: 400000,
      concession_paise: 400000,
      net_paise: 0,
      paid_paise: 0,
      balance_paise: 0,
      status: "waived",
      source: "structure",
      invoice_no: "INV-2026-201",
      created_at: `${past15}T00:00:00Z`,
      updated_at: `${past15}T00:00:00Z`,
    },
    // stdAdvance: Two open dues (₹2,000 past, ₹3,000 future) + ₹3,500 existing advance credit
    {
      id: "due-adv-1",
      school_id: schoolA,
      student_id: stdAdvance.id,
      academic_year_id: ayCurrent,
      fee_head_id: headTuition.id,
      term_id: termApr.id,
      due_date: past5,
      gross_paise: 200000,
      concession_paise: 0,
      net_paise: 200000,
      paid_paise: 0,
      balance_paise: 200000,
      status: "pending",
      source: "structure",
      invoice_no: "INV-2026-301",
      created_at: `${past5}T00:00:00Z`,
      updated_at: `${past5}T00:00:00Z`,
    },
    {
      id: "due-adv-2",
      school_id: schoolA,
      student_id: stdAdvance.id,
      academic_year_id: ayCurrent,
      fee_head_id: headTuition.id,
      term_id: termJun.id,
      due_date: future10,
      gross_paise: 300000,
      concession_paise: 0,
      net_paise: 300000,
      paid_paise: 0,
      balance_paise: 300000,
      status: "pending",
      source: "structure",
      invoice_no: "INV-2026-302",
      created_at: `${today}T00:00:00Z`,
      updated_at: `${today}T00:00:00Z`,
    },
  ];
  localStorage.setItem(`myzkool_student_dues_${schoolA}`, JSON.stringify(duesSchoolA));

  // Receipt for ₹1,000 on due-a-1 (leaving ₹1,800 on due-a-4 intentionally unreceipted!)
  localStorage.setItem(
    `myzkool_fee_receipts_${schoolA}`,
    JSON.stringify([
      {
        id: "rcpt-a-1",
        school_id: schoolA,
        student_id: stdFull.id,
        academic_year_id: ayCurrent,
        receipt_no: "PJ/2026-27/000001",
        receipt_date: past15,
        total_paise: 100000,
        status: "active",
        source: "counter",
      },
    ])
  );
  localStorage.setItem(
    `myzkool_fee_receipt_items_${schoolA}`,
    JSON.stringify([
      {
        id: "ri-a-1",
        receipt_id: "rcpt-a-1",
        due_id: "due-a-1",
        fee_head_id: headTuition.id,
        amount_paise: 100000,
        concession_paise: 0,
      },
    ])
  );
  localStorage.setItem(
    `myzkool_fee_payments_${schoolA}`,
    JSON.stringify([{ id: "pmt-a-1", school_id: schoolA, receipt_id: "rcpt-a-1", mode: "upi", amount_paise: 100000 }])
  );
  localStorage.setItem(
    `myzkool_fee_credits_${schoolA}`,
    JSON.stringify([
      {
        id: "cred-adv-1",
        school_id: schoolA,
        student_id: stdAdvance.id,
        academic_year_id: ayCurrent,
        amount_paise: 350000,
        remaining_paise: 350000,
        source_receipt_id: "rcpt-seed-adv",
        created_at: `${past5}T00:00:00Z`,
      },
    ])
  );
  localStorage.setItem(
    `myzkool_student_concessions_${schoolA}`,
    JSON.stringify([
      {
        id: "conc-1",
        school_id: schoolA,
        student_id: stdFull.id,
        academic_year_id: ayCurrent,
        concession_rules: {
          name: "Sibling Discount",
          basis: "Tuition Fee",
          type: "fixed",
          value: 50000,
        },
        reason: "Elder sibling enrolled",
        status: "approved",
        applied_amount_paise: 50000,
      },
    ])
  );

  // ── GROUP 1: Status Computation & Grouped Fee Schedule ──
  console.log("--- Group 1: Canonical Statuses, Fee Schedule Grouping & Cancelled Exclusion ---");
  {
    assert(
      computeCanonicalDueStatus(
        { status: "pending", gross_paise: 10000, concession_paise: 0, net_paise: 10000, paid_paise: 0, balance_paise: 10000, due_date: today },
        today
      ) === "Due Today",
      "Due dated today computes canonical status 'Due Today'"
    );
    assert(
      computeCanonicalDueStatus(
        { status: "cancelled", gross_paise: 10000, concession_paise: 0, net_paise: 10000, paid_paise: 0, balance_paise: 10000, due_date: past15 },
        today
      ) === "Cancelled",
      "Cancelled due computes canonical status 'Cancelled'"
    );

    const ledger = await getStudentLedgerDetails(schoolA, stdFull.id, ayCurrent, { includeAdditionalDetails: false });
    assert(ledger !== null, "Loaded core ledger details without additional details");
    assert(ledger?.additional_loaded === false, "Lazy load flag additional_loaded is false on initial load");
    assert((ledger?.transactions || []).length === 0, "Transactions array empty until Additional Financial Details expanded");
    assert((ledger?.cancelled_items || []).length === 1, "Cancelled due isolated in cancelled_items (count=1)");

    const schedule = ledger?.fee_schedule || [];
    // Active periods for stdFull: April 2026 (2 items: tuition+transport), May 2026 (1 item), June 2026 (1 item), Future Annual (1 item)
    assert(schedule.length === 4, `Fee schedule groups active dues into 4 chronological billing periods (got ${schedule.length})`);
    const aprGroup = schedule[0];
    assert(aprGroup.period_label === "April 2026" && aprGroup.items.length === 2, "April 2026 group combines Tuition + Transport heads");
    assert(aprGroup.balance_paise === 270000 && aprGroup.status === "Overdue", "April 2026 group shows ₹2,700 Overdue");
    assert(schedule[1].status === "Due Today" && schedule[1].due_today_paise === 250000, "May 2026 group accurately marked Due Today");
    assert(schedule[2].status === "Paid", "June 2026 uninvoiced paid group accurately marked Paid");
    assert(schedule[3].status === "Upcoming" && schedule[3].upcoming_paise === 200000, "Custom annual group accurately marked Upcoming");
  }

  // ── GROUP 2: Financial Summary Reconciliation, Legacy Settlements, Uninvoiced & Transport ──
  console.log("\n--- Group 2: Authoritative Metrics, Legacy Settlements & Zero Hardcoded Fallbacks ---");
  {
    const ledger = await getStudentLedgerDetails(schoolA, stdFull.id, ayCurrent, { includeAdditionalDetails: false });
    const m = ledger!.metrics;
    // Gross active dues = 3000 + 1200 + 2500 + 1800 + 2000 = 10,500 + unbooked previous_year_balance 1,500 = ₹12,000 (1,200,000 paise)
    assert(m.total_charges_paise === 1200000, `Gross Assessed = ₹12,000 excluding cancelled & foreign AY (got ${m.total_charges_paise})`);
    assert(m.total_concessions_paise === 50000, `Concessions = ₹500 (got ${m.total_concessions_paise})`);
    assert(m.net_assessed_paise === 1150000, `Net Assessed = ₹11,500 (got ${m.net_assessed_paise})`);
    assert(m.total_payments_paise === 280000, `Total Settled = ₹2,800 (₹1,000 receipted + ₹1,800 legacy, got ${m.total_payments_paise})`);
    assert(m.closing_balance_paise === 870000, `Outstanding Balance = ₹8,700 (11,500 - 2,800, got ${m.closing_balance_paise})`);
    assert(m.overdue_balance_paise === 270000, `Overdue subset = ₹2,700 strictly <= Outstanding (got ${m.overdue_balance_paise})`);
    assert(m.due_today_balance_paise === 250000, `Due Today subset = ₹2,500 (got ${m.due_today_balance_paise})`);
    assert(m.upcoming_balance_paise === 200000, `Upcoming subset = ₹2,000 (got ${m.upcoming_balance_paise})`);
    assert(m.opening_balance_paise === 150000, `Opening / Prev Year Balance = ₹1,500 (got ${m.opening_balance_paise})`);

    // Unreceipted settlement without dummy RCPT numbers
    assert(ledger!.unreceipted_settlement?.total_settled_paise === 180000, "Unreceipted legacy settlement ₹1,800 tracked transparently");
    assert(ledger!.payments.length === 1 && ledger!.payments[0].receipt_no === "PJ/2026-27/000001", "Payments list contains only real receipts (no dummy RCPT)");

    // Documents & Invoices without fabricated INV- strings
    assert(ledger!.invoices.length === 2, `Only 2 dues have real invoice numbers -> 2 grouped invoices (got ${ledger!.invoices.length})`);
    const uninvoicedCount = (ledger!.dues || []).filter((d) => d.status !== "cancelled" && !d.invoice_no).length;
    assert(uninvoicedCount === 2, `2 uninvoiced charges detected without fabricating dummy invoice numbers`);

    // Check transport details do NOT invent "Route A" or 120000 when missing
    const additional = await getStudentAdditionalFinancialDetails(schoolA, stdFull.id, ledger!, ayCurrent);
    assert(additional.transport_details.route_name === undefined, "Transport route_name stays undefined rather than fake 'Route A'");
    assert(additional.transport_details.total_billed_paise === 120000, "Transport total billed derives strictly from canonical transport dues");
    assert(additional.concessions.length === 1 && additional.concessions[0].rule_name === "Sibling Discount", "Lazy details load real concession record");
    assert(additional.transactions.length > 0, "Lazy details generate chronological transaction ledger on expansion");
  }

  // ── GROUP 3: RTE 100% Waiver Handling ──
  console.log("\n--- Group 3: 100% RTE Waiver Handling ---");
  {
    const rteLedger = await getStudentLedgerDetails(schoolA, stdRte.id, ayCurrent);
    const m = rteLedger!.metrics;
    assert(m.total_charges_paise === 400000, "RTE Gross Assessed = ₹4,000");
    assert(m.total_concessions_paise === 400000, "RTE Waiver = ₹4,000");
    assert(m.net_assessed_paise === 0, "RTE Net Assessed = ₹0");
    assert(m.closing_balance_paise === 0 && m.overdue_balance_paise === 0, "RTE Outstanding and Overdue are strictly ₹0 even past due date");
    assert(rteLedger!.fee_schedule?.[0]?.status === "Waived", "RTE schedule group status displays 'Waived'");
  }

  // ── GROUP 4: Advance Credit Application (₹0 Cash), Cancellation Restore & allow_advance Guard ──
  console.log("\n--- Group 4: Advance Credit Application, Receipt Cancellation & Settings Guard ---");
  {
    const beforeCredit = await getStudentAvailableAdvanceCredit(schoolA, stdAdvance.id, ayCurrent);
    assert(beforeCredit === 350000, `Available advance credit = ₹3,500 (got ${beforeCredit})`);

    // Settle ₹2,000 due using ONLY ₹2,000 advance credit (₹0 monetary cash!)
    const creditOnlyResult = await collectFees(
      schoolA,
      {
        student_id: stdAdvance.id,
        academic_year_id: ayCurrent,
        receipt_date: today,
        payments: [],
        apply_advance_credit_paise: 200000,
        selected_due_ids: ["due-adv-1"],
      },
      "phasej-credit-only-1"
    );
    assert(creditOnlyResult.total_paise === 0, "Monetary cash collected is ₹0 when settled purely by advance credit");
    assert(creditOnlyResult.lines[0]?.allocated_paise === 200000, "Advance credit settled full ₹2,000 invoice due-adv-1");

    const afterCredit = await getStudentAvailableAdvanceCredit(schoolA, stdAdvance.id, ayCurrent);
    assert(afterCredit === 150000, `Remaining advance credit decreased to ₹1,500 (got ${afterCredit})`);

    // Cache invalidation verification: stdAdvance ledger immediately shows due-adv-1 Paid & closing balance updated
    const updatedLedger = await getStudentLedgerDetails(schoolA, stdAdvance.id, ayCurrent);
    assert(updatedLedger!.metrics.closing_balance_paise === 300000, `Post-credit outstanding = ₹3,000 (got ${updatedLedger!.metrics.closing_balance_paise})`);
    assert(updatedLedger!.metrics.advance_credits_paise === 150000, "Post-credit available credit = ₹1,500");

    // Cancel that receipt and verify credit is RESTORED to ₹3,500 & due restored to pending ₹2,000
    await cancelReceipt(schoolA, creditOnlyResult.receipt_id, { reason: "Parent requested adjustment reversal" });
    const restoredCredit = await getStudentAvailableAdvanceCredit(schoolA, stdAdvance.id, ayCurrent);
    assert(restoredCredit === 350000, `Cancelled receipt restored consumed advance credit back to ₹3,500 (got ${restoredCredit})`);
    const restoredLedger = await getStudentLedgerDetails(schoolA, stdAdvance.id, ayCurrent);
    assert(restoredLedger!.metrics.closing_balance_paise === 500000, "Cancelled receipt restored total outstanding back to ₹5,000");

    // Disable allow_advance and confirm excess deposit throws
    localStorage.setItem(
      `myzkool_fee_settings_${schoolA}`,
      JSON.stringify({ school_id: schoolA, receipt_prefix: "PJ", allocation_mode: "auto_oldest_first", allow_partial: true, allow_advance: false })
    );
    let blockedAdvance = false;
    try {
      await collectFees(
        schoolA,
        {
          student_id: stdAdvance.id,
          academic_year_id: ayCurrent,
          receipt_date: today,
          payments: [{ mode: "cash", amount_paise: 600000 }], // ₹6,000 vs ₹5,000 dues
        },
        "phasej-blocked-adv"
      );
    } catch (err: any) {
      blockedAdvance = err.message.includes("Advance payments are disabled");
    }
    assert(blockedAdvance, "Collection creating excess advance rejects cleanly when allow_advance=false");
  }

  // ── GROUP 5: Idempotency & Closed Business Date Guard ──
  console.log("\n--- Group 5: Idempotency & Closed Business Date Protection ---");
  {
    const firstPay = await collectFees(
      schoolA,
      {
        student_id: stdAdvance.id,
        academic_year_id: ayCurrent,
        receipt_date: today,
        payments: [{ mode: "upi", amount_paise: 200000, reference_no: "UTR-991" }],
        selected_due_ids: ["due-adv-1"],
      },
      "phasej-idem-key-1"
    );
    const retryPay = await collectFees(
      schoolA,
      {
        student_id: stdAdvance.id,
        academic_year_id: ayCurrent,
        receipt_date: today,
        payments: [{ mode: "upi", amount_paise: 200000, reference_no: "UTR-991" }],
        selected_due_ids: ["due-adv-1"],
      },
      "phasej-idem-key-1"
    );
    assert(firstPay.idempotent === false && retryPay.idempotent === true, "Duplicate submission returns idempotent=true without double charge");
    assert(retryPay.receipt_id === firstPay.receipt_id && retryPay.receipt_no === firstPay.receipt_no, "Idempotent retry returns identical receipt");

    // Mark 'today' closed in day_closings
    localStorage.setItem(
      `myzkool_day_closings_${schoolA}`,
      JSON.stringify([{ id: "dc-1", school_id: schoolA, business_date: today, status: "closed" }])
    );
    assert((await isDateClosed(schoolA, today)) === true, "isDateClosed detects closed business date");

    let collectBlocked = false;
    try {
      await collectFees(
        schoolA,
        {
          student_id: stdAdvance.id,
          academic_year_id: ayCurrent,
          receipt_date: today,
          payments: [{ mode: "cash", amount_paise: 100000 }],
        },
        "phasej-closed-date-pay"
      );
    } catch (err: any) {
      collectBlocked = err.message.includes("closed");
    }
    assert(collectBlocked, "collectFees rejects payment on closed business date");

    let cancelBlocked = false;
    try {
      await cancelReceipt(schoolA, firstPay.receipt_id, { reason: "Testing closed business date guard" });
    } catch (err: any) {
      cancelBlocked = err.message.includes("closed");
    }
    assert(cancelBlocked, "cancelReceipt rejects cancellation on closed business date");
  }

  // ── GROUP 6: Academic-Year & Multi-Tenant Isolation ──
  console.log("\n--- Group 6: Multi-Tenant & Academic Year Isolation ---");
  {
    // Outstanding invoices for stdFull in ayCurrent must exclude ayPrev & uninvoiced nulls only -> wait: should keep uninvoiced dues when payable?
    const invCurrent = await getStudentOutstandingInvoices(schoolA, stdFull.id, ayCurrent);
    assert(invCurrent.some((i) => i.invoice_number === "INV-2026-101") && !invCurrent.some((i) => i.invoice_number === "INV-2025-001"), "Academic year scoping isolates current year invoices from previous year");
    const uninvoicedRow = invCurrent.find((i) => i.due_ids.includes("due-a-5"));
    assert(Boolean(uninvoicedRow) && uninvoicedRow!.invoice_number === "", "Uninvoiced pending due remains collectable with blank invoice_number (no fake INV-2026-xxx)");

    // School B must see 0 students, 0 credits, 0 dues from School A
    const schoolBSummaries = await getStudentFeeSummaries(schoolB, { academic_year_id: ayCurrent });
    assert(schoolBSummaries.totalCount === 0, "Foreign tenant School B sees 0 students from School A");
    const foreignLedger = await getStudentLedgerDetails(schoolB, stdFull.id, ayCurrent);
    assert(foreignLedger === null, "Foreign tenant School B cannot read School A student ledger");
    const foreignCredits = await getStudentAvailableAdvanceCredit(schoolB, stdAdvance.id, ayCurrent);
    assert(foreignCredits === 0, "Foreign tenant School B sees ₹0 advance credit for School A student");
  }

  console.log("\n================================================================================");
  console.log(`  Phase J Verification Results: ${passed} passed, ${failed} failed`);
  console.log("================================================================================\n");

  if (failed > 0) process.exit(1);
}

runPhaseJTests().catch((err) => {
  console.error("Phase J suite failed with unhandled error:", err);
  process.exit(1);
});
