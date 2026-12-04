/**
 * Collection Service (Phase 3a)
 *
 * Main engine for:
 *   - POST /fee/collect  (collectFees)
 *   - POST /receipts/:id/cancel  (cancelReceipt)
 *   - GET /students/:id/collect-context  (getCollectContext)
 *   - GET /collect/search  (searchStudents)
 *
 * In Supabase mode: uses the atomic `collect_fees` and `cancel_receipt` RPCs
 * so everything runs in a single DB transaction with row locks.
 *
 * In localStorage mode (dev): simulates the transaction atomically in JS.
 *
 * All amounts in integer paise. Never mutates input objects.
 */

import { supabase, isSupabaseConfigured } from "../lib/supabase";
import { computeAllocation, validateAllocation } from "../lib/feeAllocation";
import { nextReceiptNo } from "./counterService";
import { getFeeSettings } from "./feeSetupService";
import { getStudentDues } from "./feeDuesService";
import { invalidateStudentFeeLedgerCache } from "./studentFeeLedgerService";
import { syncLocalStudentPreviousYearCache } from "./previousFeeBalanceService";
export { getStudentDues };
import { isUUID } from "../lib/receiptTemplate";
import type {
  CollectInput, CollectResult, CancelReceiptInput, CancelReceiptResult,
  FeeReceipt, FeeReceiptItem, FeePayment, CollectContext,
} from "../types/collection";
import type { StudentDue, FeeCredit, FeeLedgerEntry } from "../types/fees";

// ─── Cache keys ───────────────────────────────────────────────────────────────
const RECEIPTS_KEY  = (s: string) => `myzkool_fee_receipts_${s}`;
const ITEMS_KEY     = (s: string) => `myzkool_fee_receipt_items_${s}`;
const PAYMENTS_KEY  = (s: string) => `myzkool_fee_payments_${s}`;
const IDEMPOTENCY_KEY = (s: string) => `myzkool_idempotency_${s}`;
const CREDITS_KEY   = (s: string) => `myzkool_fee_credits_${s}`;
const DUES_KEY      = (s: string) => `myzkool_student_dues_${s}`;
const LEDGER_KEY    = (s: string) => `myzkool_fee_ledger_${s}`;

function now() { return new Date().toISOString(); }
function uuid() { return crypto.randomUUID(); }

function lsGet<T>(key: string): T[] {
  if (typeof localStorage === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch { return []; }
}
function lsSet<T>(key: string, data: T[]) {
  if (typeof localStorage !== "undefined") localStorage.setItem(key, JSON.stringify(data));
}
function lsGetMap<T>(key: string): Record<string, T> {
  if (typeof localStorage === "undefined") return {};
  try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; }
}
function lsSetMap<T>(key: string, data: Record<string, T>) {
  if (typeof localStorage !== "undefined") localStorage.setItem(key, JSON.stringify(data));
}

// ─── Per-student mutex (dev localStorage only) ────────────────────────────────
// Serializes concurrent collects for the same student to prevent TOCTOU races.
const _collectQueue: Map<string, Promise<unknown>> = new Map();
function withStudentLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = _collectQueue.get(key) ?? Promise.resolve();
  const next = prev.then(() => fn(), () => fn()); // always run even if prev threw
  _collectQueue.set(key, next.catch(() => {}));
  return next;
}

// ─── Business date (Asia/Kolkata) ─────────────────────────────────────────────
export function getTodayIST(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

// ─── Day close check ──────────────────────────────────────────────────────────
export async function isDateClosed(schoolId: string, dateStr: string): Promise<boolean> {
  if (isSupabaseConfigured) {
    const { data } = await supabase.from("day_closings")
      .select("id, status").eq("school_id", schoolId).eq("business_date", dateStr).maybeSingle();
    return data?.status === "closed";
  }
  const closings = lsGet<{ school_id: string; business_date: string; status: string }>(
    `myzkool_day_closings_${schoolId}`
  );
  const found = closings.find(c => c.business_date === dateStr);
  return found?.status === "closed";
}

// ─── Collect fees (localStorage path) ────────────────────────────────────────

async function collectFeesLocal(
  schoolId: string,
  input: CollectInput,
  idempotencyKey: string,
  actorId?: string,
): Promise<CollectResult> {
  // 1. Idempotency check
  const idempMap = lsGetMap<string>(IDEMPOTENCY_KEY(schoolId));
  if (idempotencyKey && idempMap[idempotencyKey]) {
    const existingId = idempMap[idempotencyKey];
    const receipts = lsGet<FeeReceipt>(RECEIPTS_KEY(schoolId));
    const existing = receipts.find(r => r.id === existingId);
    if (existing) {
      return {
        receipt_id: existing.id,
        receipt_no: existing.receipt_no,
        idempotent: true,
        lines: [],
        advance_paise: 0,
        total_paise: existing.total_paise,
      };
    }
  }

  // 2. Business date validation
  const receiptDate = input.receipt_date ?? getTodayIST();
  const closed = await isDateClosed(schoolId, receiptDate);
  if (closed) throw new Error(`Business date ${receiptDate} is closed`);

  // 3. Fetch dues
  const { dues } = await getStudentDues(schoolId, input.student_id, input.academic_year_id);
  const pendingDues = dues.filter(d => d.status === "pending" || d.status === "partial");

  // 4. Total amount (monetary received + optional advance credit application)
  const monetaryTotalPaise = input.payments.reduce((s, p) => s + p.amount_paise, 0);
  const applyCreditPaise = Math.max(0, Math.round(input.apply_advance_credit_paise || 0));
  if (monetaryTotalPaise < 0 || applyCreditPaise < 0 || (monetaryTotalPaise === 0 && applyCreditPaise <= 0)) {
    throw new Error("Total payment amount must be positive");
  }

  // Verify & lock credits if applying advance credit locally
  const localCredits = lsGet<FeeCredit>(CREDITS_KEY(schoolId));
  if (applyCreditPaise > 0) {
    const availableCredit = localCredits
      .filter(
        (c) =>
          c.student_id === input.student_id &&
          (!input.academic_year_id || c.academic_year_id === input.academic_year_id) &&
          c.remaining_paise > 0
      )
      .reduce((s, c) => s + c.remaining_paise, 0);
    if (applyCreditPaise > availableCredit) {
      throw new Error(`Requested advance credit (${applyCreditPaise}) exceeds available balance (${availableCredit})`);
    }
  }

  // 5. Allocation
  const { settings } = await getFeeSettings(schoolId);
  if (monetaryTotalPaise + applyCreditPaise > 0 && applyCreditPaise > 0) {
    let remToDeduct = applyCreditPaise;
    for (const c of localCredits) {
      if (
        remToDeduct <= 0 ||
        c.student_id !== input.student_id ||
        (input.academic_year_id && c.academic_year_id !== input.academic_year_id) ||
        c.remaining_paise <= 0
      ) {
        continue;
      }
      const deduct = Math.min(c.remaining_paise, remToDeduct);
      c.remaining_paise -= deduct;
      remToDeduct -= deduct;
    }
    lsSet(CREDITS_KEY(schoolId), localCredits);
  }

  const allocationResult = computeAllocation(
    pendingDues,
    monetaryTotalPaise + applyCreditPaise,
    settings.allocation_mode,
    input.selected_due_ids,
  );
  if (allocationResult.advance_paise > 0 && settings.allow_advance === false) {
    throw new Error("Advance payments are disabled by school fee settings");
  }
  const totalPaise = monetaryTotalPaise;

  // 6. Receipt number
  const years = typeof localStorage !== "undefined"
    ? JSON.parse(localStorage.getItem(`myzkool_academic_years_${schoolId}`) || "[]") : [];
  const year = years.find((y: any) => y.id === input.academic_year_id);
  const yearLabel = year?.label ?? "2026-27";
  const prefix = settings.receipt_prefix ?? "MZ";
  const receiptNo = await nextReceiptNo(schoolId, input.academic_year_id, prefix, yearLabel);

  // 7. Write receipt
  const receiptId = uuid();
  const receipt: FeeReceipt = {
    id: receiptId,
    school_id: schoolId,
    receipt_no: receiptNo,
    student_id: input.student_id,
    academic_year_id: input.academic_year_id,
    receipt_date: receiptDate,
    total_paise: totalPaise,
    status: "active",
    source: input.source ?? "counter",
    payment_group_id: input.payment_group_id ?? null,
    collected_by: actorId ?? null,
    remarks: input.remarks ?? null,
    idempotency_key: idempotencyKey,
    print_count: 0,
    whatsapp_sent_at: null,
    cancelled_by: null,
    cancelled_at: null,
    cancel_reason: null,
    created_at: now(),
    updated_at: now(),
  };
  lsSet(RECEIPTS_KEY(schoolId), [...lsGet<FeeReceipt>(RECEIPTS_KEY(schoolId)), receipt]);

  // 8. Write payment rows
  const paymentRows: FeePayment[] = input.payments.map(p => ({
    id: uuid(),
    school_id: schoolId,
    receipt_id: receiptId,
    mode: p.mode,
    amount_paise: p.amount_paise,
    reference_no: p.reference_no ?? null,
    bank_name: p.bank_name ?? null,
    instrument_no: p.instrument_no ?? null,
    instrument_date: p.instrument_date ?? null,
    cheque_status: p.mode === "cheque" ? "received" : null,
    gateway_order_id: null,
    gateway_payment_id: null,
    status: p.mode === "cheque" && settings.cheque_receipt_timing === "on_clearance" ? "pending" : "successful",
    created_at: now(),
  }));
  lsSet(PAYMENTS_KEY(schoolId), [...lsGet<FeePayment>(PAYMENTS_KEY(schoolId)), ...paymentRows]);

  // 9. Write receipt items + update dues + write ledger
  const itemRows: FeeReceiptItem[] = [];
  const allDues = lsGet<StudentDue>(DUES_KEY(schoolId));
  const ledger = lsGet<FeeLedgerEntry>(LEDGER_KEY(schoolId));
  let cashRem = totalPaise;
  let creditRem = applyCreditPaise;

  for (const line of allocationResult.lines) {
    if (line.allocated_paise <= 0) continue;

    itemRows.push({
      id: uuid(),
      receipt_id: receiptId,
      due_id: line.due_id,
      fee_head_id: line.fee_head_id,
      amount_paise: line.allocated_paise,
      concession_paise: 0,
    });

    // Update due
    const dueIdx = allDues.findIndex(d => d.id === line.due_id);
    if (dueIdx >= 0) {
      const due = allDues[dueIdx];
      const newPaid = due.paid_paise + line.allocated_paise;
      allDues[dueIdx] = {
        ...due,
        paid_paise: newPaid,
        balance_paise: due.net_paise - newPaid,
        status: newPaid >= due.net_paise ? "paid" : newPaid > 0 ? "partial" : "pending",
        updated_at: now(),
      };
    }

    const cashPart = Math.min(line.allocated_paise, cashRem);
    cashRem -= cashPart;
    const creditPart = Math.min(line.allocated_paise - cashPart, creditRem);
    creditRem -= creditPart;

    if (cashPart > 0) {
      ledger.push({
        id: uuid(),
        school_id: schoolId,
        student_id: input.student_id,
        academic_year_id: input.academic_year_id,
        due_id: line.due_id,
        receipt_id: receiptId,
        entry_type: "payment",
        amount_paise: -cashPart,
        note: `Payment via ${receiptNo}`,
        created_by: actorId ?? null,
        created_at: now(),
      });
    }

    if (creditPart > 0) {
      ledger.push({
        id: uuid(),
        school_id: schoolId,
        student_id: input.student_id,
        academic_year_id: input.academic_year_id,
        due_id: null,
        receipt_id: receiptId,
        entry_type: "adjustment",
        amount_paise: creditPart,
        note: `Advance credit applied via ${receiptNo}`,
        created_by: actorId ?? null,
        created_at: now(),
      });
      ledger.push({
        id: uuid(),
        school_id: schoolId,
        student_id: input.student_id,
        academic_year_id: input.academic_year_id,
        due_id: line.due_id,
        receipt_id: receiptId,
        entry_type: "adjustment",
        amount_paise: -creditPart,
        note: `Settled from advance credit via ${receiptNo}`,
        created_by: actorId ?? null,
        created_at: now(),
      });
    }
  }

  lsSet(ITEMS_KEY(schoolId), [...lsGet<FeeReceiptItem>(ITEMS_KEY(schoolId)), ...itemRows]);
  lsSet(DUES_KEY(schoolId), allDues);

  // 10. Advance credit
  if (allocationResult.advance_paise > 0) {
    const credits = lsGet<FeeCredit>(CREDITS_KEY(schoolId));
    credits.push({
      id: uuid(),
      school_id: schoolId,
      student_id: input.student_id,
      academic_year_id: input.academic_year_id,
      amount_paise: allocationResult.advance_paise,
      remaining_paise: allocationResult.advance_paise,
      source_receipt_id: receiptId,
      created_at: now(),
    });
    lsSet(CREDITS_KEY(schoolId), credits);

    ledger.push({
      id: uuid(),
      school_id: schoolId,
      student_id: input.student_id,
      academic_year_id: input.academic_year_id,
      due_id: null,
      receipt_id: receiptId,
      entry_type: "payment",
      amount_paise: -allocationResult.advance_paise,
      note: `Advance credit via ${receiptNo}`,
      created_by: actorId ?? null,
      created_at: now(),
    });
  }

  lsSet(LEDGER_KEY(schoolId), ledger);
  syncLocalStudentPreviousYearCache(schoolId, input.student_id);

  // 11. Idempotency map
  idempMap[idempotencyKey] = receiptId;
  lsSetMap(IDEMPOTENCY_KEY(schoolId), idempMap);
  invalidateStudentFeeLedgerCache(schoolId, input.student_id);

  return {
    receipt_id: receiptId,
    receipt_no: receiptNo,
    idempotent: false,
    lines: allocationResult.lines,
    advance_paise: allocationResult.advance_paise,
    total_paise: totalPaise,
  };
}

// ─── Public: collect fees ─────────────────────────────────────────────────────

export async function collectFees(
  schoolId: string,
  input: CollectInput,
  idempotencyKey: string,
  actorId?: string,
): Promise<CollectResult> {
  if (!schoolId || !input.student_id) throw new Error("schoolId and student_id required");
  const applyCreditPaise = Math.max(0, Math.round(input.apply_advance_credit_paise || 0));
  if ((!input.payments || input.payments.length === 0) && applyCreditPaise <= 0) {
    throw new Error("At least one payment line required");
  }

  if (isSupabaseConfigured) {
    try {
      const receiptDate = input.receipt_date ?? getTodayIST();
      const closed = await isDateClosed(schoolId, receiptDate);
      if (closed) throw new Error(`Business date ${receiptDate} is closed`);

      // Resolve valid academic_year_id UUID
      let resolvedYearId = input.academic_year_id;
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!resolvedYearId || !uuidRegex.test(resolvedYearId)) {
        const { data: currentYear } = await supabase
          .from("academic_years")
          .select("id, label")
          .eq("school_id", schoolId)
          .eq("is_current", true)
          .maybeSingle();
        if (currentYear?.id) {
          resolvedYearId = currentYear.id;
        } else {
          const { data: anyYear } = await supabase
            .from("academic_years")
            .select("id, label")
            .eq("school_id", schoolId)
            .limit(1)
            .maybeSingle();
          if (anyYear?.id) resolvedYearId = anyYear.id;
        }
      }

      const { dues } = await getStudentDues(schoolId, input.student_id, resolvedYearId);
      const pendingDues = dues.filter(d => d.status === "pending" || d.status === "partial");
      const totalPaise = input.payments.reduce((s, p) => s + p.amount_paise, 0);
      const { settings } = await getFeeSettings(schoolId);

      const allocationResult = computeAllocation(
        pendingDues, totalPaise + applyCreditPaise,
        settings.allocation_mode, input.selected_due_ids,
      );
      if (allocationResult.advance_paise > 0 && settings.allow_advance === false) {
        throw new Error("Advance payments are disabled by school fee settings");
      }

      const { data: yearData } = await supabase
        .from("academic_years")
        .select("label")
        .eq("id", resolvedYearId)
        .maybeSingle();
      const yearLabel = yearData?.label ?? "2026-27";
      const prefix = settings.receipt_prefix ?? "MZ";
      const rpcPayments: Array<Record<string, any>> = [...input.payments];
      if (applyCreditPaise > 0) {
        rpcPayments.push({ mode: "advance_credit", amount_paise: applyCreditPaise });
      }

      const { data, error } = await supabase.rpc("collect_fees", {
        p_school_id: schoolId,
        p_student_id: input.student_id,
        p_academic_year_id: resolvedYearId,
        p_receipt_date: receiptDate,
        p_total_paise: totalPaise,
        p_source: input.source ?? "counter",
        p_payment_group_id: input.payment_group_id ?? null,
        p_collected_by: actorId ?? null,
        p_remarks: input.remarks ?? null,
        p_idempotency_key: idempotencyKey,
        p_prefix: prefix,
        p_year_label: yearLabel,
        p_allocations: allocationResult.lines.map(l => ({
          due_id: l.due_id,
          amount_paise: l.allocated_paise,
        })),
        p_payments: rpcPayments,
        p_advance_paise: allocationResult.advance_paise,
      });
      if (error) throw error;
      invalidateStudentFeeLedgerCache(schoolId, input.student_id);
      const result = data as { receipt_id: string; receipt_no: string; idempotent: boolean; total_paise?: number };
      return {
        receipt_id: result.receipt_id,
        receipt_no: result.receipt_no,
        idempotent: result.idempotent,
        lines: allocationResult.lines,
        advance_paise: allocationResult.advance_paise,
        total_paise: result.total_paise ?? totalPaise,
      };
    } catch (e: any) { throw new Error(e.message); }
  }

  return withStudentLock(`${schoolId}:${input.student_id}`, () =>
    collectFeesLocal(schoolId, input, idempotencyKey, actorId)
  );
}


// ─── Public: cancel receipt ───────────────────────────────────────────────────

export async function cancelReceipt(
  schoolId: string,
  receiptId: string,
  input: CancelReceiptInput,
  actorId?: string,
): Promise<CancelReceiptResult> {
  if (!input.reason || input.reason.length < 10) {
    throw new Error("Cancel reason must be at least 10 characters");
  }

  if (isSupabaseConfigured) {
    const { data, error } = await supabase.rpc("cancel_receipt", {
      p_school_id: schoolId,
      p_receipt_id: receiptId,
      p_reason: input.reason,
      p_actor_id: actorId ?? null,
    });
    if (error) throw new Error(error.message);
    invalidateStudentFeeLedgerCache(schoolId);
    const r = data as { cancelled: boolean; receipt_no: string };
    return { ...r, reversed_lines: 0 };
  }

  // localStorage path
  const receipts = lsGet<FeeReceipt>(RECEIPTS_KEY(schoolId));
  const receiptIdx = receipts.findIndex(r => r.id === receiptId && r.school_id === schoolId);
  if (receiptIdx < 0) throw new Error("Receipt not found");
  const receipt = receipts[receiptIdx];
  if (receipt.status !== "active") throw new Error(`Receipt is already ${receipt.status}`);

  const closed = await isDateClosed(schoolId, receipt.receipt_date);
  if (closed) throw new Error(`Business date ${receipt.receipt_date} is closed`);

  // Reverse items
  const items = lsGet<FeeReceiptItem>(ITEMS_KEY(schoolId)).filter(i => i.receipt_id === receiptId);
  const allDues = lsGet<StudentDue>(DUES_KEY(schoolId));
  const ledger = lsGet<FeeLedgerEntry>(LEDGER_KEY(schoolId));

  for (const item of items) {
    const dueIdx = allDues.findIndex(d => d.id === item.due_id);
    if (dueIdx >= 0) {
      const due = allDues[dueIdx];
      const newPaid = Math.max(0, due.paid_paise - item.amount_paise);
      allDues[dueIdx] = {
        ...due,
        paid_paise: newPaid,
        balance_paise: due.net_paise - newPaid,
        status: newPaid === 0 && due.net_paise > 0 ? "pending"
              : newPaid < due.net_paise ? "partial"
              : "paid",
        updated_at: now(),
      };
      ledger.push({
        id: uuid(),
        school_id: schoolId,
        student_id: receipt.student_id,
        academic_year_id: receipt.academic_year_id,
        due_id: item.due_id,
        receipt_id: receiptId,
        entry_type: "reversal",
        amount_paise: item.amount_paise,
        note: `Reversal of ${receipt.receipt_no}: ${input.reason}`,
        created_by: actorId ?? null,
        created_at: now(),
      });
    }
  }

  // Reverse any advance credit generated from this receipt
  const credits = lsGet<FeeCredit>(CREDITS_KEY(schoolId));
  let creditsUpdated = false;
  for (let i = 0; i < credits.length; i++) {
    if (credits[i].source_receipt_id === receiptId && credits[i].school_id === schoolId) {
      const revoked = credits[i].remaining_paise;
      credits[i].remaining_paise = 0;
      creditsUpdated = true;
      if (revoked > 0) {
        ledger.push({
          id: uuid(),
          school_id: schoolId,
          student_id: receipt.student_id,
          academic_year_id: receipt.academic_year_id,
          due_id: null,
          receipt_id: receiptId,
          entry_type: "reversal",
          amount_paise: revoked,
          note: `Reversal of advance credit from ${receipt.receipt_no}: ${input.reason}`,
          created_by: actorId ?? null,
          created_at: now(),
        });
      }
    }
  }

  // Restore any advance credits consumed by this receipt
  const appliedCreditSum = ledger
    .filter(
      (l) =>
        l.receipt_id === receiptId &&
        l.due_id === null &&
        l.entry_type === "adjustment" &&
        l.amount_paise > 0
    )
    .reduce((s, l) => s + l.amount_paise, 0);

  if (appliedCreditSum > 0) {
    credits.push({
      id: uuid(),
      school_id: schoolId,
      student_id: receipt.student_id,
      academic_year_id: receipt.academic_year_id,
      amount_paise: appliedCreditSum,
      remaining_paise: appliedCreditSum,
      source_receipt_id: receiptId,
      created_at: now(),
    });
    creditsUpdated = true;
    ledger.push({
      id: uuid(),
      school_id: schoolId,
      student_id: receipt.student_id,
      academic_year_id: receipt.academic_year_id,
      due_id: null,
      receipt_id: receiptId,
      entry_type: "adjustment",
      amount_paise: -appliedCreditSum,
      note: `Restored advance credit from cancelled ${receipt.receipt_no}`,
      created_by: actorId ?? null,
      created_at: now(),
    });
  }

  if (creditsUpdated) {
    lsSet(CREDITS_KEY(schoolId), credits);
  }

  // Update payment status to cancelled
  const payments = lsGet<FeePayment>(PAYMENTS_KEY(schoolId));
  let paymentsUpdated = false;
  for (let i = 0; i < payments.length; i++) {
    if (payments[i].receipt_id === receiptId && payments[i].school_id === schoolId) {
      payments[i].status = "cancelled";
      paymentsUpdated = true;
    }
  }
  if (paymentsUpdated) {
    lsSet(PAYMENTS_KEY(schoolId), payments);
  }

  // Mark receipt cancelled
  receipts[receiptIdx] = {
    ...receipt,
    status: "cancelled",
    cancelled_by: actorId ?? null,
    cancelled_at: now(),
    cancel_reason: input.reason,
    updated_at: now(),
  };

  lsSet(RECEIPTS_KEY(schoolId), receipts);
  lsSet(DUES_KEY(schoolId), allDues);
  lsSet(LEDGER_KEY(schoolId), ledger);
  syncLocalStudentPreviousYearCache(schoolId, receipt.student_id);
  invalidateStudentFeeLedgerCache(schoolId, receipt.student_id);

  return { cancelled: true, receipt_no: receipt.receipt_no, reversed_lines: items.length };
}

// ─── Public: get receipts ─────────────────────────────────────────────────────

export async function getReceipts(
  schoolId: string,
  studentId?: string,
  yearId?: string,
): Promise<{ receipts: FeeReceipt[]; error?: string }> {
  if (isSupabaseConfigured) {
    try {
      let q = supabase.from("fee_receipts").select("*").eq("school_id", schoolId).order("created_at", { ascending: false });
      if (studentId) q = q.eq("student_id", studentId);
      if (yearId) q = q.eq("academic_year_id", yearId);
      const { data, error } = await q;
      if (error) throw error;
      return { receipts: (data || []) as FeeReceipt[] };
    } catch (e: any) { return { receipts: [], error: e.message }; }
  }
  let receipts = lsGet<FeeReceipt>(RECEIPTS_KEY(schoolId));
  if (studentId) receipts = receipts.filter(r => r.student_id === studentId);
  if (yearId) receipts = receipts.filter(r => r.academic_year_id === yearId);
  return { receipts: receipts.sort((a, b) => b.created_at.localeCompare(a.created_at)) };
}

export async function getReceiptById(
  schoolId: string,
  receiptId: string,
): Promise<{
  receipt?: FeeReceipt;
  items?: FeeReceiptItem[];
  payments?: FeePayment[];
  collectorName?: string;
  remainingBalancePaise?: number;
  error?: string;
}> {
  if (isSupabaseConfigured) {
    try {
      const [{ data: r }, { data: it }, { data: py }, { data: heads }] = await Promise.all([
        supabase.from("fee_receipts").select("*").eq("id", receiptId).eq("school_id", schoolId).single(),
        supabase.from("fee_receipt_items").select("*").eq("receipt_id", receiptId),
        supabase.from("fee_payments").select("*").eq("receipt_id", receiptId),
        supabase.from("fee_heads").select("id, name").eq("school_id", schoolId),
      ]);
      const headMap = new Map((heads || []).map((h: any) => [h.id, h.name]));
      const enrichedItems = ((it || []) as FeeReceiptItem[]).map((item) => ({
        ...item,
        fee_head_id: headMap.get(item.fee_head_id) || item.fee_head_id || "Tuition / Term Fee",
      }));

      // Resolve collector display name through verified school profiles
      let collectorName = "Authorized Staff";
      if (r && r.collected_by) {
        if (!isUUID(r.collected_by)) {
          collectorName = r.collected_by;
        } else {
          const { data: prof } = await supabase
            .from("profiles")
            .select("full_name, role")
            .eq("school_id", schoolId)
            .or(`auth_id.eq.${r.collected_by},id.eq.${r.collected_by}`)
            .maybeSingle();

          if (prof?.full_name) {
            collectorName = prof.full_name;
          } else if (prof?.role === "admin" || prof?.role === "school_admin") {
            collectorName = "School Admin";
          } else {
            collectorName = "Authorized Staff";
          }
        }
      }

      // Resolve student's actual outstanding dues after current payment
      let remainingBalancePaise = 0;
      if (r && r.student_id) {
        const { data: duesData } = await supabase
          .from("student_dues")
          .select("balance_paise, status")
          .eq("school_id", schoolId)
          .eq("student_id", r.student_id);

        if (duesData && duesData.length > 0) {
          remainingBalancePaise = duesData
            .filter((d: any) => d.status === "pending" || d.status === "partial")
            .reduce((sum: number, d: any) => sum + (d.balance_paise || 0), 0);
        }
      }

      // Ensure raw UUID never leaks in returned receipt
      if (r) {
        (r as any).collected_by_name = collectorName;
        if (isUUID(r.collected_by)) {
          r.collected_by = collectorName;
        }
      }

      return {
        receipt: r as FeeReceipt,
        items: enrichedItems,
        payments: (py || []) as FeePayment[],
        collectorName,
        remainingBalancePaise,
      };
    } catch (e: any) { return { error: e.message }; }
  }

  const receipt = lsGet<FeeReceipt>(RECEIPTS_KEY(schoolId)).find(r => r.id === receiptId && r.school_id === schoolId);
  if (!receipt) return { error: "Receipt not found" };
  const items = lsGet<FeeReceiptItem>(ITEMS_KEY(schoolId)).filter(i => i.receipt_id === receiptId);
  const payments = lsGet<FeePayment>(PAYMENTS_KEY(schoolId)).filter(p => p.receipt_id === receiptId);

  let collectorName = receipt.collected_by && !isUUID(receipt.collected_by) ? receipt.collected_by : "Authorized Staff";
  if (isUUID(receipt.collected_by)) {
    receipt.collected_by = collectorName;
  }
  (receipt as any).collected_by_name = collectorName;

  const studentDues = lsGet<any>(`myzkool_student_dues_${schoolId}`).filter(
    (d: any) => d.student_id === receipt.student_id && d.status !== "cancelled" && d.status !== "waived"
  );
  const remainingBalancePaise = studentDues.reduce((sum: number, d: any) => sum + (d.balance_paise || 0), 0);

  return { receipt, items, payments, collectorName, remainingBalancePaise };
}

// ─── Collect context (for counter UI) ────────────────────────────────────────

export async function getCollectContext(
  schoolId: string,
  studentId: string,
  yearId?: string,
): Promise<CollectContext> {
  // Get student
  let student = { id: studentId, name: "Unknown", admission_no: "", class_name: "" };
  if (isSupabaseConfigured) {
    const { data } = await supabase.from("students")
      .select("id, first_name, last_name, admission_no")
      .eq("id", studentId).eq("school_id", schoolId).single();
    if (data) {
      student = {
        id: data.id,
        name: `${data.first_name} ${data.last_name}`.trim(),
        admission_no: data.admission_no,
        class_name: "",
      };
    }
  } else {
    const cached = lsGet<any>(`myzkool_students_${schoolId}`).find((s: any) => s.id === studentId);
    if (cached) {
      student = {
        id: cached.id,
        name: `${cached.first_name} ${cached.last_name}`.trim(),
        admission_no: cached.admission_no,
        class_name: "",
      };
    }
  }

  // Get dues
  const { dues } = await getStudentDues(schoolId, studentId, yearId);

  // Get credits
  let credits: FeeCredit[] = [];
  if (isSupabaseConfigured) {
    const { data } = await supabase.from("fee_credits")
      .select("*").eq("school_id", schoolId).eq("student_id", studentId);
    credits = (data || []) as FeeCredit[];
  } else {
    credits = lsGet<FeeCredit>(CREDITS_KEY(schoolId)).filter(c => c.student_id === studentId && c.remaining_paise > 0);
  }

  // Has structure?
  const hasStructure = dues.length > 0 || lsGet<any>(`myzkool_fee_assignments_${schoolId}`)
    .some((a: any) => a.student_id === studentId && a.status === "active");

  return {
    student,
    dues: dues.filter(d => d.status === "pending" || d.status === "partial"),
    credits,
    siblings: [],   // Phase 3b will wire sibling lookup
    has_structure: hasStructure,
  };
}

// ─── Student search (counter) ─────────────────────────────────────────────────

export interface StudentCounterFilterOptions {
  classId?: string;
  sectionId?: string;
  academicYearId?: string;
  limit?: number;
}

export async function searchStudentsForCounter(
  schoolId: string,
  q: string = "",
  filters?: StudentCounterFilterOptions
): Promise<Array<{
  id: string;
  name: string;
  admission_no: string;
  class_id?: string;
  class_name: string;
  section_id?: string;
  section_name?: string;
  balance_paise: number;
}>> {
  const term = (q || "").trim();
  const classId = filters?.classId && filters.classId !== "all" ? filters.classId : undefined;
  const sectionId = filters?.sectionId && filters.sectionId !== "all" ? filters.sectionId : undefined;
  const limitCount = filters?.limit || 40;

  // If no search query and no class/section filter selected, return empty list
  if (term.length < 1 && !classId && !sectionId) return [];

  if (isSupabaseConfigured) {
    try {
      const isEnrFiltered = Boolean(classId || sectionId);
      const enrollJoin = isEnrFiltered
        ? `student_enrollments!student_enrollments_student_id_fkey!inner (
            class_id,
            section_id,
            status,
            class:classes!student_enrollments_class_id_fkey(id, name),
            section:sections(id, name)
          )`
        : `student_enrollments!student_enrollments_student_id_fkey (
            class_id,
            section_id,
            status,
            class:classes!student_enrollments_class_id_fkey(id, name),
            section:sections(id, name)
          )`;

      let query = supabase.from("students")
        .select(`
          id,
          first_name,
          last_name,
          admission_no,
          ${enrollJoin},
          student_parents!student_parents_student_id_fkey (
            is_primary_contact,
            parent:parents!student_parents_parent_id_fkey (
              full_name,
              phone
            )
          ),
          student_dues!student_dues_student_id_fkey (
            balance_paise,
            status
          )
        `)
        .eq("school_id", schoolId)
        .is("deleted_at", null)
        .order("first_name", { ascending: true })
        .limit(limitCount);

      if (classId) {
        query = query.eq("student_enrollments.class_id", classId);
      }
      if (sectionId) {
        query = query.eq("student_enrollments.section_id", sectionId);
      }
      if (term.length > 0) {
        query = query.or(`admission_no.ilike.%${term}%,first_name.ilike.%${term}%,last_name.ilike.%${term}%`);
      }

      const { data, error } = await query;

      if (!error && data) {
        return data.map((s: any) => {
          const activeEnroll = (s.student_enrollments || []).find((e: any) => e.status !== "inactive") || s.student_enrollments?.[0];
          const pendingDues = (s.student_dues || []).filter(
            (d: any) => d.status === "pending" || d.status === "partial"
          );
          const balancePaise = pendingDues.reduce((acc: number, d: any) => acc + (d.balance_paise || 0), 0);
          const primarySp: any = (s.student_parents || []).find((sp: any) => sp.is_primary_contact) || s.student_parents?.[0];
          const parentObj = Array.isArray(primarySp?.parent) ? primarySp.parent[0] : primarySp?.parent;
          const guardianName = parentObj?.full_name || (s as any).guardian_name || (s as any).father_name || (s as any).mother_name || "";
          const guardianPhone = parentObj?.phone || (s as any).guardian_phone || (s as any).emergency_contact_phone || (s as any).phone || "";

          return {
            id: s.id,
            name: `${s.first_name || ""} ${s.last_name || ""}`.trim(),
            admission_no: s.admission_no,
            class_id: activeEnroll?.class_id,
            class_name: activeEnroll?.class?.name || "—",
            section_id: activeEnroll?.section_id,
            section_name: activeEnroll?.section?.name || "",
            balance_paise: balancePaise,
            guardian_name: guardianName,
            guardian_phone: guardianPhone,
          };
        });
      }
    } catch (err) {
      console.warn("Supabase student search notice:", err);
    }
  }

  const all = lsGet<any>(`myzkool_students_${schoolId}`).filter((s: any) => !s.deleted_at);
  const dues = lsGet<any>(`myzkool_student_dues_${schoolId}`);
  const classes = lsGet<any>(`myzkool_classes_${schoolId}`);
  const sections = lsGet<any>(`myzkool_sections_${schoolId}`);
  const enrollments = lsGet<any>(`myzkool_student_enrollments_${schoolId}`);
  const lowerTerm = term.toLowerCase();

  return all
    .filter((s: any) => {
      const enr = enrollments.find((e: any) => e.student_id === s.id);
      if (classId && enr?.class_id !== classId) return false;
      if (sectionId && enr?.section_id !== sectionId) return false;
      if (term.length > 0) {
        const matches = s.admission_no?.toLowerCase().includes(lowerTerm) ||
          s.first_name?.toLowerCase().includes(lowerTerm) ||
          s.last_name?.toLowerCase().includes(lowerTerm);
        if (!matches) return false;
      }
      return true;
    })
    .slice(0, limitCount)
    .map((s: any) => {
      const enr = enrollments.find((e: any) => e.student_id === s.id);
      const cls = enr ? classes.find((c: any) => c.id === enr.class_id) : null;
      const sec = enr ? sections.find((sec: any) => sec.id === enr.section_id) : null;
      const stdDues = dues.filter((d: any) => d.student_id === s.id && (d.status === "pending" || d.status === "partial"));
      const balancePaise = stdDues.reduce((acc: number, d: any) => acc + (d.balance_paise || 0), 0);

      return {
        id: s.id,
        name: `${s.first_name || ""} ${s.last_name || ""}`.trim(),
        admission_no: s.admission_no,
        class_id: enr?.class_id,
        class_name: cls?.name || s.class_name || "—",
        section_id: enr?.section_id,
        section_name: sec?.name || s.section_name || "",
        balance_paise: balancePaise,
        guardian_name: s.guardian_name || s.father_name || s.mother_name || "",
        guardian_phone: s.guardian_phone || s.emergency_contact_phone || s.phone || "",
      };
    });
}

export async function getStudentForCounter(
  schoolId: string,
  studentId: string
): Promise<{
  id: string;
  name: string;
  admission_no: string;
  class_name: string;
  section_name?: string;
  balance_paise: number;
  guardian_name?: string;
  guardian_phone?: string;
} | null> {
  if (!schoolId || !studentId) return null;

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase.from("students")
        .select(`
          id,
          first_name,
          last_name,
          admission_no,
          student_enrollments!student_enrollments_student_id_fkey (
            class_id,
            section_id,
            class:classes!student_enrollments_class_id_fkey(name),
            section:sections(name)
          ),
          student_parents!student_parents_student_id_fkey (
            is_primary_contact,
            parent:parents!student_parents_parent_id_fkey (
              full_name,
              phone
            )
          ),
          student_dues!student_dues_student_id_fkey (
            balance_paise,
            status
          )
        `)
        .eq("school_id", schoolId)
        .eq("id", studentId)
        .is("deleted_at", null)
        .maybeSingle();

      if (!error && data) {
        const activeEnroll = (data.student_enrollments || []).find((e: any) => e.status !== "inactive") || data.student_enrollments?.[0];
        const pendingDues = (data.student_dues || []).filter(
          (d: any) => d.status === "pending" || d.status === "partial"
        );
        const balancePaise = pendingDues.reduce((acc: number, d: any) => acc + (d.balance_paise || 0), 0);
        const primarySp: any = (data.student_parents || []).find((sp: any) => sp.is_primary_contact) || data.student_parents?.[0];
        const parentObj = Array.isArray(primarySp?.parent) ? primarySp.parent[0] : primarySp?.parent;
        const guardianName = parentObj?.full_name || (data as any).guardian_name || (data as any).father_name || (data as any).mother_name || "";
        const guardianPhone = parentObj?.phone || (data as any).guardian_phone || (data as any).emergency_contact_phone || (data as any).phone || "";

        return {
          id: data.id,
          name: `${data.first_name || ""} ${data.last_name || ""}`.trim(),
          admission_no: data.admission_no,
          class_name: (Array.isArray(activeEnroll?.class) ? activeEnroll.class[0]?.name : (activeEnroll?.class as any)?.name) || "—",
          section_name: (Array.isArray(activeEnroll?.section) ? activeEnroll.section[0]?.name : (activeEnroll?.section as any)?.name) || "",
          balance_paise: balancePaise,
          guardian_name: guardianName,
          guardian_phone: guardianPhone,
        };
      }
    } catch (err) {
      console.warn("Supabase getStudentForCounter error:", err);
    }
  }

  const all = lsGet<any>(`myzkool_students_${schoolId}`).filter((s: any) => !s.deleted_at);
  const found = all.find((s: any) => s.id === studentId);
  if (!found) return null;

  const dues = lsGet<any>(`myzkool_student_dues_${schoolId}`);
  const stdDues = dues.filter((d: any) => d.student_id === studentId && (d.status === "pending" || d.status === "partial"));
  const balancePaise = stdDues.reduce((acc: number, d: any) => acc + (d.balance_paise || 0), 0);

  return {
    id: found.id,
    name: `${found.first_name || ""} ${found.last_name || ""}`.trim(),
    admission_no: found.admission_no,
    class_name: found.class_name || "—",
    section_name: found.section_name || "",
    balance_paise: balancePaise,
    guardian_name: found.guardian_name || found.father_name || found.mother_name || "",
    guardian_phone: found.guardian_phone || found.emergency_contact_phone || found.phone || "",
  };
}

// FeeCredit is imported from "../types/fees" above — no local redefinition needed.

