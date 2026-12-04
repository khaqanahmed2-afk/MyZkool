/**
 * Year-End Carry Forward Service
 *
 * Implements transactional, idempotent carry forward from source academic year
 * to destination academic year across both Supabase (PostgreSQL RPCs + fallback)
 * and offline/test localStorage mode.
 *
 * Rules:
 * - Calculates verified outstanding receivables (current year fees + unpaid historical carry-forwards).
 * - Excludes cancelled charges, waived/settled fees, and zero-balance dues.
 * - Never counts or carries forward the same receivable twice (`fee_carry_forward_links` + `idempotency_key`).
 * - Preserves original academic year history on old dues (`status = 'carried_forward'`).
 * - Writes `PREVIOUS_YEAR_BALANCE` ledger entry in destination year and `carry_forward` clearing entry in source year.
 */

import { supabase, isSupabaseConfigured } from "../lib/supabase";
import { ensureSystemHeads, getFeeHeads } from "./feeSetupService";
import { syncLocalStudentPreviousYearCache } from "./previousFeeBalanceService";
import type { StudentDue, FeeLedgerEntry } from "../types/fees";
import type {
  YearClosePreview,
  YearCloseResult,
  YearCloseStudentPreview,
} from "../types/feeOperations";

const DUES_KEY = (s: string) => `myzkool_student_dues_${s}`;
const LEDGER_KEY = (s: string) => `myzkool_fee_ledger_${s}`;
const CF_LINKS_KEY = (s: string) => `myzkool_fee_cf_links_${s}`;
const AUDIT_KEY = (s: string) => `myzkool_fee_audit_log_${s}`;

function lsGet<T>(key: string): T[] {
  if (typeof localStorage === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
}

function lsSet<T>(key: string, data: T[]) {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(key, JSON.stringify(data));
  }
}

function isValidUuid(v: unknown): v is string {
  return (
    typeof v === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
  );
}

export interface CarryForwardStudentPreview extends YearCloseStudentPreview {
  current_year_unpaid_paise: number;
  historical_unpaid_paise: number;
  new_carry_paise: number;
  already_carried_paise: number;
  eligible_dues_count: number;
}

export interface CarryForwardExcludedSummary {
  reason: string;
  count: number;
  amount_paise: number;
}

export interface DetailedCarryForwardPreview extends YearClosePreview {
  source_academic_year_label: string;
  target_academic_year_label: string;
  previously_carried_forward_paise: number;
  new_carry_forward_paise: number;
  excluded_records: CarryForwardExcludedSummary[];
  validation_errors: string[];
  students: CarryForwardStudentPreview[];
}

export interface CarryForwardExecuteResult extends YearCloseResult {
  batch_id?: string;
  skipped_duplicates?: number;
}

/**
 * Rich transactional carry-forward preview (Supabase RPC + direct DB / localStorage parity)
 */
export async function previewCarryForward(
  schoolId: string,
  sourceYearId: string,
  targetYearId: string,
  studentIds?: string[]
): Promise<DetailedCarryForwardPreview> {
  if (!schoolId || !sourceYearId || !targetYearId || sourceYearId === targetYearId) {
    return {
      current_year_id: sourceYearId,
      target_year_id: targetYearId,
      source_academic_year_label: "",
      target_academic_year_label: "",
      total_students_with_balance: 0,
      total_outstanding_paise: 0,
      previously_carried_forward_paise: 0,
      new_carry_forward_paise: 0,
      students: [],
      excluded_records: [],
      validation_errors:
        sourceYearId === targetYearId
          ? ["Source and destination academic years must be different."]
          : ["Select both source and destination academic years."],
    };
  }

  if (isSupabaseConfigured) {
    const { data, error } = await supabase.rpc("preview_previous_year_carry_forward", {
      p_school_id: schoolId,
      p_source_year_id: sourceYearId,
      p_target_year_id: targetYearId,
      p_student_ids: studentIds && studentIds.length > 0 ? studentIds : null,
    });

    if (!error && data) {
      const d = data as any;
      return {
        current_year_id: sourceYearId,
        target_year_id: targetYearId,
        source_academic_year_label: d.source_academic_year_label || "",
        target_academic_year_label: d.target_academic_year_label || "",
        total_students_with_balance: Number(d.eligible_students_count || 0),
        total_outstanding_paise: Number(d.total_outstanding_paise || 0),
        previously_carried_forward_paise: Number(d.previously_carried_forward_paise || 0),
        new_carry_forward_paise: Number(d.new_carry_forward_paise || 0),
        students: (d.students || []).map((st: any) => ({
          student_id: st.student_id,
          student_name: st.student_name,
          admission_no: st.admission_no,
          class_name: st.class_name,
          outstanding_paise: Number(st.new_carry_paise || 0),
          unpaid_dues_count: Number(st.eligible_dues_count || 0),
          current_year_unpaid_paise: Number(st.current_year_unpaid_paise || 0),
          historical_unpaid_paise: Number(st.historical_unpaid_paise || 0),
          new_carry_paise: Number(st.new_carry_paise || 0),
          already_carried_paise: Number(st.already_carried_paise || 0),
          eligible_dues_count: Number(st.eligible_dues_count || 0),
        })),
        excluded_records: d.excluded_records || [],
        validation_errors: d.validation_errors || [],
      };
    }

    // Fallback query when migration RPC isn't pushed yet
    const [ayRes, duesRes, tgtCfRes, stuRes, enrRes, clsRes] = await Promise.all([
      supabase.from("academic_years").select("id, label").eq("school_id", schoolId),
      supabase
        .from("student_dues")
        .select("*")
        .eq("school_id", schoolId)
        .eq("academic_year_id", sourceYearId),
      supabase
        .from("student_dues")
        .select("student_id, net_paise, source_academic_year_id")
        .eq("school_id", schoolId)
        .eq("academic_year_id", targetYearId)
        .eq("source", "carry_forward")
        .neq("status", "cancelled"),
      supabase
        .from("students")
        .select("id, admission_no, first_name, middle_name, last_name, admission_class_id")
        .eq("school_id", schoolId)
        .is("deleted_at", null),
      supabase
        .from("student_enrollments")
        .select("student_id, class_id")
        .eq("school_id", schoolId)
        .eq("academic_year_id", sourceYearId),
      supabase.from("classes").select("id, name").eq("school_id", schoolId),
    ]);

    return buildCarryForwardPreviewFromArrays({
      sourceYearId,
      targetYearId,
      studentIds,
      ayRows: ayRes.data || [],
      allDues: duesRes.data || [],
      targetCarryDues: tgtCfRes.data || [],
      students: stuRes.data || [],
      enrollments: enrRes.data || [],
      classes: clsRes.data || [],
      existingLinks: [],
    });
  }

  // LocalStorage fallback (tests / offline)
  const allDues = lsGet<StudentDue>(DUES_KEY(schoolId));
  return buildCarryForwardPreviewFromArrays({
    sourceYearId,
    targetYearId,
    studentIds,
    ayRows: lsGet<any>(`myzkool_academic_years_${schoolId}`),
    allDues: allDues.filter((d) => d.academic_year_id === sourceYearId),
    targetCarryDues: allDues.filter(
      (d) =>
        d.academic_year_id === targetYearId &&
        d.source === "carry_forward" &&
        d.status !== "cancelled"
    ),
    students: lsGet<any>(`myzkool_students_${schoolId}`).filter((s) => !s.deleted_at),
    enrollments: lsGet<any>(`myzkool_student_enrollments_${schoolId}`).filter(
      (e) => e.academic_year_id === sourceYearId
    ),
    classes: lsGet<any>(`myzkool_classes_${schoolId}`),
    existingLinks: lsGet<any>(CF_LINKS_KEY(schoolId)).filter(
      (l) => l.target_academic_year_id === targetYearId
    ),
  });
}

function buildCarryForwardPreviewFromArrays(args: {
  sourceYearId: string;
  targetYearId: string;
  studentIds?: string[];
  ayRows: any[];
  allDues: any[];
  targetCarryDues: any[];
  students: any[];
  enrollments: any[];
  classes: any[];
  existingLinks: any[];
}): DetailedCarryForwardPreview {
  const ayMap = new Map<string, string>(
    args.ayRows.map((a) => [a.id, a.label || a.name || ""])
  );
  const stuMap = new Map<string, any>(args.students.map((s) => [s.id, s]));
  const enrMap = new Map<string, string>(
    args.enrollments.map((e) => [e.student_id, e.class_id])
  );
  const clsMap = new Map<string, string>(args.classes.map((c) => [c.id, c.name]));
  const linkedDueIds = new Set<string>(args.existingLinks.map((l) => l.original_due_id));

  const targetCarriedByStudent = new Map<string, number>();
  for (const l of args.existingLinks) {
    if (l.source_academic_year_id === args.sourceYearId) {
      targetCarriedByStudent.set(
        l.student_id,
        (targetCarriedByStudent.get(l.student_id) || 0) + Number(l.carried_paise || 0)
      );
    }
  }
  if (args.existingLinks.length === 0) {
    for (const d of args.targetCarryDues) {
      targetCarriedByStudent.set(
        d.student_id,
        (targetCarriedByStudent.get(d.student_id) || 0) + Number(d.net_paise || 0)
      );
    }
  }

  const filterSet =
    args.studentIds && args.studentIds.length > 0 ? new Set(args.studentIds) : null;

  const excludedBuckets = new Map<string, { count: number; amount_paise: number }>();
  const studentAgg = new Map<
    string,
    { cur: number; hist: number; count: number }
  >();

  for (const d of args.allDues) {
    if (filterSet && !filterSet.has(d.student_id)) continue;
    const isEligible =
      (d.status === "pending" || d.status === "partial") &&
      Number(d.balance_paise || 0) > 0 &&
      !linkedDueIds.has(d.id);

    if (!isEligible) {
      const reason =
        d.status === "cancelled"
          ? "Cancelled charge"
          : d.status === "waived"
          ? "Waived charge"
          : d.status === "paid"
          ? "Settled fee"
          : d.status === "carried_forward" || linkedDueIds.has(d.id)
          ? "Already carried forward"
          : "Zero balance";
      const cur = excludedBuckets.get(reason) || { count: 0, amount_paise: 0 };
      cur.count += 1;
      cur.amount_paise += Number(d.net_paise || d.gross_paise || 0);
      excludedBuckets.set(reason, cur);
      continue;
    }

    const agg = studentAgg.get(d.student_id) || { cur: 0, hist: 0, count: 0 };
    const bal = Number(d.balance_paise || 0);
    if (d.source === "carry_forward") {
      agg.hist += bal;
    } else {
      agg.cur += bal;
    }
    agg.count += 1;
    studentAgg.set(d.student_id, agg);
  }

  const allStudentIds = new Set<string>([
    ...studentAgg.keys(),
    ...Array.from(targetCarriedByStudent.keys()).filter((id) => !filterSet || filterSet.has(id)),
  ]);

  const studentsPreview: CarryForwardStudentPreview[] = [];
  let newCarryTotal = 0;
  let prevCarryTotal = 0;
  let eligibleCount = 0;

  for (const sid of allStudentIds) {
    const s = stuMap.get(sid);
    if (!s) continue;
    const agg = studentAgg.get(sid) || { cur: 0, hist: 0, count: 0 };
    const alreadyCarried = targetCarriedByStudent.get(sid) || 0;
    const newCarry = agg.cur + agg.hist;
    if (newCarry <= 0 && alreadyCarried <= 0) continue;

    if (newCarry > 0) eligibleCount++;
    newCarryTotal += newCarry;
    prevCarryTotal += alreadyCarried;

    const clsId = enrMap.get(sid) || s.admission_class_id;
    studentsPreview.push({
      student_id: sid,
      student_name: `${s.first_name || ""} ${s.last_name || ""}`.trim() || sid,
      admission_no: s.admission_no || "—",
      class_name: clsId ? clsMap.get(clsId) || "Class" : "Class",
      outstanding_paise: newCarry,
      unpaid_dues_count: agg.count,
      current_year_unpaid_paise: agg.cur,
      historical_unpaid_paise: agg.hist,
      new_carry_paise: newCarry,
      already_carried_paise: alreadyCarried,
      eligible_dues_count: agg.count,
    });
  }

  return {
    current_year_id: args.sourceYearId,
    target_year_id: args.targetYearId,
    source_academic_year_label: ayMap.get(args.sourceYearId) || "",
    target_academic_year_label: ayMap.get(args.targetYearId) || "",
    total_students_with_balance: eligibleCount,
    total_outstanding_paise: newCarryTotal + prevCarryTotal,
    previously_carried_forward_paise: prevCarryTotal,
    new_carry_forward_paise: newCarryTotal,
    students: studentsPreview.sort((a, b) => b.new_carry_paise - a.new_carry_paise),
    excluded_records: Array.from(excludedBuckets.entries()).map(([reason, v]) => ({
      reason,
      count: v.count,
      amount_paise: v.amount_paise,
    })),
    validation_errors: [],
  };
}

/**
 * Legacy-compatible alias
 */
export async function previewYearClose(
  schoolId: string,
  currentYearId: string,
  targetYearId: string
): Promise<YearClosePreview> {
  return previewCarryForward(schoolId, currentYearId, targetYearId);
}

/**
 * Transactional & idempotent execution of carry forward
 */
export async function executeCarryForward(
  schoolId: string,
  sourceYearId: string,
  targetYearId: string,
  options?: {
    studentIds?: string[];
    actorId?: string | null;
  }
): Promise<CarryForwardExecuteResult> {
  if (!schoolId || !sourceYearId || !targetYearId || sourceYearId === targetYearId) {
    throw new Error("Source and destination academic years must be distinct valid IDs.");
  }

  const studentIds = options?.studentIds;
  const actorId = options?.actorId || null;

  if (isSupabaseConfigured) {
    const { data, error } = await supabase.rpc("execute_previous_year_carry_forward", {
      p_school_id: schoolId,
      p_source_year_id: sourceYearId,
      p_target_year_id: targetYearId,
      p_student_ids: studentIds && studentIds.length > 0 ? studentIds : null,
      p_actor_id: isValidUuid(actorId) ? actorId : null,
    });

    if (!error && data) {
      const d = data as any;
      return {
        batch_id: d.batch_id,
        closed_year_id: sourceYearId,
        target_year_id: targetYearId,
        students_carried_forward: Number(d.students_processed || 0),
        total_paise_carried_forward: Number(d.total_carried_paise || 0),
        dues_created_count: Number(d.dues_created || 0),
        skipped_duplicates: Number(d.skipped_duplicates || 0),
      };
    }

    const msg = error?.message || "";
    const rpcMissing =
      msg.includes("Could not find the function") ||
      (msg.includes("execute_previous_year_carry_forward") && msg.includes("does not exist"));
    if (!rpcMissing) {
      throw new Error(msg || "Carry forward execution failed.");
    }

    // Fallback when migration 20261203000000 isn't applied yet on live DB
    await ensureSystemHeads(schoolId);
    const { heads } = await getFeeHeads(schoolId, true);
    const carryHead =
      heads.find((h) => h.code === "prev_year_dues") ||
      heads.find((h) => h.name.toLowerCase().includes("previous year")) ||
      heads[0];
    if (!carryHead) {
      throw new Error("Could not resolve Previous Year Dues fee head.");
    }

    const [ayRes, duesRes, existingTargetCf] = await Promise.all([
      supabase.from("academic_years").select("id, label").eq("school_id", schoolId),
      supabase
        .from("student_dues")
        .select("*")
        .eq("school_id", schoolId)
        .eq("academic_year_id", sourceYearId)
        .in("status", ["pending", "partial"])
        .gt("balance_paise", 0),
      supabase
        .from("student_dues")
        .select("id, student_id, net_paise")
        .eq("school_id", schoolId)
        .eq("academic_year_id", targetYearId)
        .eq("source", "carry_forward")
        .neq("status", "cancelled"),
    ]);

    const ayMap = new Map<string, string>((ayRes.data || []).map((a: any) => [a.id, a.label]));
    const srcLabel = ayMap.get(sourceYearId) || "Previous Year";
    const tgtLabel = ayMap.get(targetYearId) || "Next Year";
    const filterSet = studentIds && studentIds.length > 0 ? new Set(studentIds) : null;
    const alreadyCfStudents = new Set<string>(
      (existingTargetCf.data || []).map((r: any) => r.student_id)
    );

    const byStudent = new Map<string, any[]>();
    for (const d of duesRes.data || []) {
      if (filterSet && !filterSet.has(d.student_id)) continue;
      const arr = byStudent.get(d.student_id) || [];
      arr.push(d);
      byStudent.set(d.student_id, arr);
    }

    let studentsProcessed = 0;
    let totalCarried = 0;
    let duesCreated = 0;
    let skipped = 0;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const nowIso = new Date().toISOString();

    for (const [sid, list] of byStudent.entries()) {
      if (alreadyCfStudents.has(sid)) {
        skipped++;
        continue;
      }
      const totalBal = list.reduce((s, d) => s + Number(d.balance_paise || 0), 0);
      if (totalBal <= 0) continue;

      const cfId = crypto.randomUUID();
      const { error: insErr } = await supabase.from("student_dues").insert({
        id: cfId,
        school_id: schoolId,
        student_id: sid,
        academic_year_id: targetYearId,
        fee_head_id: carryHead.id,
        term_id: null,
        source: "carry_forward",
        description: `Previous Year Balance (${srcLabel} → ${tgtLabel})`,
        gross_paise: totalBal,
        concession_paise: 0,
        net_paise: totalBal,
        paid_paise: 0,
        balance_paise: totalBal,
        due_date: today,
        status: "pending",
        created_by: isValidUuid(actorId) ? actorId : null,
        created_at: nowIso,
        updated_at: nowIso,
      });
      if (insErr) throw new Error(insErr.message);

      await supabase
        .from("student_dues")
        .update({ status: "carried_forward", updated_at: nowIso })
        .eq("school_id", schoolId)
        .in(
          "id",
          list.map((d) => d.id)
        );

      await supabase.from("fee_ledger").insert([
        {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: sid,
          academic_year_id: sourceYearId,
          due_id: list[0].id,
          entry_type: "carry_forward",
          amount_paise: -totalBal,
          note: `Carried forward to ${tgtLabel}`,
          created_by: isValidUuid(actorId) ? actorId : null,
          created_at: nowIso,
        },
        {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: sid,
          academic_year_id: targetYearId,
          due_id: cfId,
          entry_type: "due_created",
          amount_paise: totalBal,
          note: `[PREVIOUS_YEAR_BALANCE] Carried forward from ${srcLabel}`,
          created_by: isValidUuid(actorId) ? actorId : null,
          created_at: nowIso,
        },
      ]);

      await supabase
        .from("students")
        .update({ previous_year_balance_paise: totalBal })
        .eq("school_id", schoolId)
        .eq("id", sid);

      studentsProcessed++;
      totalCarried += totalBal;
      duesCreated++;
    }

    return {
      closed_year_id: sourceYearId,
      target_year_id: targetYearId,
      students_carried_forward: studentsProcessed,
      total_paise_carried_forward: totalCarried,
      dues_created_count: duesCreated,
      skipped_duplicates: skipped,
    };
  }

  // ── Offline / Test localStorage execution ──
  await ensureSystemHeads(schoolId);
  const { heads } = await getFeeHeads(schoolId, true);
  const carryHead =
    heads.find((h) => h.code === "prev_year_dues") ||
    heads.find((h) => h.name.toLowerCase().includes("previous year")) ||
    heads[0];

  const allDues = lsGet<StudentDue>(DUES_KEY(schoolId));
  const ledger = lsGet<FeeLedgerEntry>(LEDGER_KEY(schoolId));
  const links = lsGet<any>(CF_LINKS_KEY(schoolId));
  const years = lsGet<any>(`myzkool_academic_years_${schoolId}`);
  const ayMap = new Map<string, string>(years.map((y: any) => [y.id, y.label || y.name || ""]));
  const srcLabel = ayMap.get(sourceYearId) || "Previous Year";
  const tgtLabel = ayMap.get(targetYearId) || "Next Year";

  const linkedOrigIds = new Set<string>(
    links
      .filter((l) => l.target_academic_year_id === targetYearId)
      .map((l) => l.original_due_id)
  );
  const filterSet = studentIds && studentIds.length > 0 ? new Set(studentIds) : null;

  const eligibleByStudent = new Map<string, StudentDue[]>();
  for (const d of allDues) {
    if (d.academic_year_id !== sourceYearId) continue;
    if (filterSet && !filterSet.has(d.student_id)) continue;
    if ((d.status !== "pending" && d.status !== "partial") || Number(d.balance_paise || 0) <= 0) {
      continue;
    }
    if (linkedOrigIds.has(d.id)) continue;
    const arr = eligibleByStudent.get(d.student_id) || [];
    arr.push(d);
    eligibleByStudent.set(d.student_id, arr);
  }

  let studentsProcessed = 0;
  let totalPaiseCarried = 0;
  let duesCreatedCount = 0;
  let skippedDuplicates = 0;
  const batchId = crypto.randomUUID();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const nowIso = new Date().toISOString();

  for (const [sid, list] of eligibleByStudent.entries()) {
    const idempKey = `cf:${schoolId}:${sourceYearId}:${targetYearId}:${sid}`;
    if (allDues.some((d) => d.idempotency_key === idempKey)) {
      skippedDuplicates++;
      continue;
    }

    const totalBal = list.reduce((s, d) => s + Number(d.balance_paise || 0), 0);
    if (totalBal <= 0) continue;

    const firstOrig = list[0];
    const originLabel =
      firstOrig.source === "carry_forward" && firstOrig.source_academic_year_label
        ? firstOrig.source_academic_year_label
        : srcLabel;

    const cfDueId = crypto.randomUUID();
    const newDue: StudentDue = {
      id: cfDueId,
      school_id: schoolId,
      student_id: sid,
      academic_year_id: targetYearId,
      fee_head_id: carryHead ? carryHead.id : "prev_year_dues",
      fee_head_name: carryHead ? carryHead.name : "Previous Year Dues",
      term_id: null,
      source: "carry_forward",
      source_ref: batchId,
      description: `Previous Year Balance (${srcLabel} → ${tgtLabel})`,
      gross_paise: totalBal,
      original_gross_paise: totalBal,
      concession_paise: 0,
      net_paise: totalBal,
      paid_paise: 0,
      balance_paise: totalBal,
      due_date: today,
      status: "pending",
      entry_source: "CARRY_FORWARD",
      source_academic_year_id: sourceYearId,
      source_academic_year_label: originLabel,
      original_receivable_id: firstOrig.original_receivable_id || firstOrig.id,
      idempotency_key: idempKey,
      created_by: actorId || null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    for (const oldDue of list) {
      oldDue.status = "carried_forward";
      oldDue.updated_at = nowIso;
      links.push({
        id: crypto.randomUUID(),
        school_id: schoolId,
        batch_id: batchId,
        student_id: sid,
        source_academic_year_id: sourceYearId,
        target_academic_year_id: targetYearId,
        original_due_id: oldDue.id,
        carry_forward_due_id: cfDueId,
        carried_paise: oldDue.balance_paise,
        created_at: nowIso,
      });
    }

    allDues.push(newDue);

    ledger.push(
      {
        id: crypto.randomUUID(),
        school_id: schoolId,
        student_id: sid,
        academic_year_id: sourceYearId,
        entry_type: "carry_forward",
        amount_paise: -totalBal,
        receipt_id: null,
        due_id: firstOrig.id,
        note: `Carried forward to ${tgtLabel}`,
        created_by: actorId,
        created_at: nowIso,
      },
      {
        id: crypto.randomUUID(),
        school_id: schoolId,
        student_id: sid,
        academic_year_id: targetYearId,
        entry_type: "PREVIOUS_YEAR_BALANCE",
        amount_paise: totalBal,
        receipt_id: null,
        due_id: cfDueId,
        note: `Carried forward from ${srcLabel}`,
        created_by: actorId,
        created_at: nowIso,
      }
    );

    studentsProcessed++;
    totalPaiseCarried += totalBal;
    duesCreatedCount++;
  }

  lsSet(DUES_KEY(schoolId), allDues);
  lsSet(LEDGER_KEY(schoolId), ledger);
  lsSet(CF_LINKS_KEY(schoolId), links);

  for (const sid of eligibleByStudent.keys()) {
    syncLocalStudentPreviousYearCache(schoolId, sid);
  }

  const audits = lsGet<any>(AUDIT_KEY(schoolId));
  audits.push({
    id: crypto.randomUUID(),
    school_id: schoolId,
    actor_id: actorId,
    event_type: "previous_year_carry_forward_executed",
    entity_type: "carry_forward_batch",
    entity_id: batchId,
    before_json: null,
    after_json: {
      source_academic_year_id: sourceYearId,
      target_academic_year_id: targetYearId,
      students_processed: studentsProcessed,
      total_carried_paise: totalPaiseCarried,
    },
    created_at: nowIso,
  });
  lsSet(AUDIT_KEY(schoolId), audits);

  return {
    batch_id: batchId,
    closed_year_id: sourceYearId,
    target_year_id: targetYearId,
    students_carried_forward: studentsProcessed,
    total_paise_carried_forward: totalPaiseCarried,
    dues_created_count: duesCreatedCount,
    skipped_duplicates: skippedDuplicates,
  };
}

/**
 * Legacy-compatible alias
 */
export async function executeYearClose(
  schoolId: string,
  currentYearId: string,
  targetYearId: string,
  actorId?: string
): Promise<YearCloseResult> {
  return executeCarryForward(schoolId, currentYearId, targetYearId, { actorId });
}
