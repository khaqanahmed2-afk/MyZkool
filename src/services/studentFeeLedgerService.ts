/**
 * Student Fee Ledger & Financial Summary Service
 *
 * Authoritative single-student and directory-level fee computation engine.
 * - Uses `get_student_fee_management_data` and `get_student_billing_ledger_summary` RPCs in Supabase mode.
 * - Eliminates full-school table scans and PGRST201 embed ambiguities via explicit FK hints.
 * - Lazy-loads secondary financial details (journal ledger, transport assignment metadata, concessions, refunds).
 * - All monetary arithmetic uses integer paise and Asia/Kolkata timezone rules.
 */

import { supabase, isSupabaseConfigured } from "../lib/supabase";
import { formatPaise } from "../lib/amountInWords";
import { getLedger } from "./feeDuesService";
import type {
  StudentFeeSummary,
  StudentFeeSummaryMetrics,
  StudentFeeFilterOptions,
  StudentFeeListResponse,
  StudentLedgerDetails,
  StudentAdditionalFinancialDetails,
  LedgerTransactionItem,
  FeeObligationBreakdownItem,
  FeeBillingPeriodGroup,
  FeeScheduleStatus,
  StudentFeeStatus,
  StudentRefundRecord,
} from "../types/studentFeeLedger";
import type { StudentInvoice, StudentDue, InvoiceStatus } from "../types/fees";
import type { FeeReceipt, PaymentMode } from "../types/collection";

// LocalStorage keys strictly used in offline/test mode when Supabase is not configured
const LEDGER_STUDENTS_KEY = (s: string) => `myzkool_students_${s}`;
const LEDGER_DUES_KEY = (s: string) => `myzkool_student_dues_${s}`;
const LEDGER_RECEIPTS_KEY = (s: string) => `myzkool_fee_receipts_${s}`;
const LEDGER_PAYMENTS_KEY = (s: string) => `myzkool_fee_payments_${s}`;

export function getTodayIST(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function lsGet<T>(key: string): T[] {
  if (typeof localStorage === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
}

// ─── Short-TTL In-Memory Caches (Supabase Mode Only) ──────────────────────────

interface SchoolLookupCache {
  expiresAt: number;
  classes: Array<{ id: string; name: string }>;
  sections: Array<{ id: string; name: string; class_id: string }>;
  academicYears: Array<{ id: string; name: string; label: string; is_current: boolean }>;
  headMap: Map<string, any>;
  termMap: Map<string, any>;
  yearMap: Map<string, any>;
}

const LOOKUP_TTL_MS = 45_000;
const STUDENT_CACHE_TTL_MS = 15_000;

const schoolLookupCache = new Map<string, SchoolLookupCache>();
const studentDetailsCache = new Map<string, { expiresAt: number; value: StudentLedgerDetails }>();

export function invalidateStudentFeeLedgerCache(schoolId: string, studentId?: string): void {
  if (!studentId) {
    schoolLookupCache.delete(schoolId);
  }
  const prefix = studentId ? `${schoolId}::${studentId}::` : `${schoolId}::`;
  for (const key of studentDetailsCache.keys()) {
    if (key.startsWith(prefix)) {
      studentDetailsCache.delete(key);
    }
  }
}

async function getSchoolLookupMetadata(schoolId: string): Promise<SchoolLookupCache> {
  const cached = schoolLookupCache.get(schoolId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  const [classesRes, sectionsRes, yearsRes, headsRes, termsRes] = await Promise.all([
    supabase.from("classes").select("id, name").eq("school_id", schoolId).order("name"),
    supabase.from("sections").select("id, name, class_id").eq("school_id", schoolId).order("name"),
    supabase
      .from("academic_years")
      .select("id, label, start_date, end_date, is_current")
      .eq("school_id", schoolId)
      .order("start_date", { ascending: false }),
    supabase.from("fee_heads").select("id, name, code, kind, rte_waivable").eq("school_id", schoolId),
    supabase.from("fee_terms").select("id, name, academic_year_id, period_start, period_end, due_date").eq("school_id", schoolId),
  ]);

  if (classesRes.error) throw new Error(classesRes.error.message);
  if (sectionsRes.error) throw new Error(sectionsRes.error.message);
  if (yearsRes.error) throw new Error(yearsRes.error.message);
  if (headsRes.error) throw new Error(headsRes.error.message);
  if (termsRes.error) throw new Error(termsRes.error.message);

  const academicYears = (yearsRes.data || []).map((y: any) => ({
    id: y.id,
    name: y.label || "Academic Year",
    label: y.label || "Academic Year",
    is_current: Boolean(y.is_current),
  }));

  const entry: SchoolLookupCache = {
    expiresAt: Date.now() + LOOKUP_TTL_MS,
    classes: (classesRes.data || []) as Array<{ id: string; name: string }>,
    sections: (sectionsRes.data || []) as Array<{ id: string; name: string; class_id: string }>,
    academicYears,
    headMap: new Map((headsRes.data || []).map((h: any) => [h.id, h])),
    termMap: new Map((termsRes.data || []).map((t: any) => [t.id, t])),
    yearMap: new Map(academicYears.map((y) => [y.id, y])),
  };

  schoolLookupCache.set(schoolId, entry);
  return entry;
}

// ─── Canonical Status & Schedule Builders ─────────────────────────────────────

/**
 * Canonical precedence for individual fee due status:
 * Cancelled -> Waived -> Paid -> Overdue -> Due Today -> Partial -> Upcoming
 */
export function computeCanonicalDueStatus(
  due: Pick<StudentDue, "status" | "gross_paise" | "concession_paise" | "net_paise" | "paid_paise" | "balance_paise" | "due_date">,
  todayIST: string = getTodayIST()
): FeeScheduleStatus {
  if (due.status === "cancelled") return "Cancelled";
  const gross = Number(due.gross_paise ?? (Number(due.net_paise || 0) + Number(due.concession_paise || 0)));
  const concession = Number(due.concession_paise || 0);
  const net = Number(due.net_paise !== undefined ? due.net_paise : Math.max(0, gross - concession));
  const paid = Number(due.paid_paise || 0);
  const balance = Math.max(0, Number(due.balance_paise !== undefined ? due.balance_paise : net - paid));

  if (due.status === "waived" || (balance === 0 && net === 0 && concession > 0) || (balance === 0 && concession > 0 && paid === 0)) {
    return "Waived";
  }
  if (balance === 0) return "Paid";
  if (due.due_date && due.due_date < todayIST) return "Overdue";
  if (due.due_date && due.due_date === todayIST) return "Due Today";
  if (paid > 0) return "Partial";
  return "Upcoming";
}

function deriveFeeCategory(due: any, headName: string): string {
  const headCode = String(due.fee_heads?.code || "").toLowerCase();
  const hLower = headName.toLowerCase();
  if (due.source === "carry_forward" || due.source === "opening_balance") return "Previous Balance";
  if (due.source === "transport" || headCode === "transport_fee" || hLower.includes("transport")) return "Transport";
  if (due.source === "late_fee" || hLower.includes("late")) return "Late Fee";
  if (hLower.includes("tuition")) return "Tuition";
  if (hLower.includes("exam")) return "Exam";
  if (hLower.includes("admission")) return "Admission";
  if (hLower.includes("development")) return "Development";
  if (hLower.includes("annual")) return "Annual";
  return headName || "Fee";
}

function buildDueDisplayDescription(due: any, yearLabel: string): { description: string; billingPeriod: string; category: string } {
  const head = due.fee_heads || {};
  const term = due.fee_terms || {};
  const headName = head.name || due.fee_head_name || "Fee Charge";
  const termName = term.name || due.term_name || "";
  const headKind = head.kind || "";
  const category = deriveFeeCategory(due, headName);

  if (due.source === "carry_forward") {
    const srcYear = due.source_academic_year_label || "";
    const label = srcYear ? `Previous Year Balance (${srcYear})` : (due.description || (headName !== "Fee Charge" ? headName : "Previous Year Balance"));
    return {
      description: label,
      billingPeriod: srcYear ? `Previous Session (${srcYear})` : (termName || "Previous Session Balance"),
      category: "Previous Year Balance",
    };
  }

  let description = headName;
  if (category === "Transport") {
    description = termName ? `${termName} Transport Fee` : headName || "Transport Fee";
  } else if (headKind === "one_time" || (!termName && headName)) {
    description = yearLabel ? `${headName} (${yearLabel})` : headName;
  } else if (termName && headName) {
    description = `${termName} — ${headName}`;
  }

  const billingPeriod = termName || (headKind === "one_time" ? `One-Time (${yearLabel})` : yearLabel || "Academic Session");
  return { description, billingPeriod, category };
}

/**
 * Dynamically groups dues by configured billing period (`term_id`, carry-forward, or one-time session).
 * Works cleanly for monthly, quarterly, annual, custom, transport-only, or previous-balance schedules.
 */
export function buildBillingPeriodSchedule(
  dues: any[],
  paymentAllocationsByDue: Map<string, Array<{ receipt_no: string; receipt_date: string; amount_paise: number; payment_mode?: string }>>,
  todayIST: string,
  defaultYearLabel: string
): {
  feeBreakdown: FeeObligationBreakdownItem[];
  feeSchedule: FeeBillingPeriodGroup[];
  cancelledItems: FeeObligationBreakdownItem[];
} {
  const feeBreakdown: FeeObligationBreakdownItem[] = [];
  const cancelledItems: FeeObligationBreakdownItem[] = [];
  const groupBuckets = new Map<
    string,
    {
      period_key: string;
      period_label: string;
      period_start: string | null;
      due_date: string | null;
      items: FeeObligationBreakdownItem[];
      gross_paise: number;
      concession_paise: number;
      net_paise: number;
      paid_paise: number;
      balance_paise: number;
      overdue_paise: number;
      due_today_paise: number;
      upcoming_paise: number;
    }
  >();

  for (const d of dues) {
    const yearLabel = d.academic_years?.label || defaultYearLabel;
    const { description, billingPeriod, category } = buildDueDisplayDescription(d, yearLabel);
    const gross = Number(d.gross_paise ?? (Number(d.net_paise || 0) + Number(d.concession_paise || 0)));
    const concession = Number(d.concession_paise || 0);
    const net = Number(d.net_paise !== undefined ? d.net_paise : Math.max(0, gross - concession));
    const paid = Number(d.paid_paise || 0);
    const status = computeCanonicalDueStatus(d, todayIST);
    const pending = status === "Waived" || status === "Cancelled" || d.status === "carried_forward"
      ? 0
      : Math.max(0, Number(d.balance_paise !== undefined ? d.balance_paise : net - paid));

    const item: FeeObligationBreakdownItem = {
      id: d.id,
      description,
      category,
      billing_period: billingPeriod,
      academic_year: yearLabel,
      term_id: d.term_id || null,
      invoice_no: d.invoice_no || null,
      source: d.source,
      original_amount_paise: gross,
      paid_paise: paid,
      waived_paise: concession,
      pending_paise: pending,
      due_date: d.due_date || "",
      status,
      allocations: paymentAllocationsByDue.get(d.id) || [],
    };

    if (status === "Cancelled") {
      cancelledItems.push(item);
      continue;
    }

    feeBreakdown.push(item);

    const isCarryForward = d.source === "carry_forward";
    const periodKey = isCarryForward
      ? "carry_forward"
      : d.term_id
      ? `term:${d.term_id}`
      : `session:${billingPeriod}`;

    if (!groupBuckets.has(periodKey)) {
      groupBuckets.set(periodKey, {
        period_key: periodKey,
        period_label: billingPeriod,
        period_start: d.fee_terms?.period_start || d.due_date || null,
        due_date: d.fee_terms?.due_date || d.due_date || null,
        items: [],
        gross_paise: 0,
        concession_paise: 0,
        net_paise: 0,
        paid_paise: 0,
        balance_paise: 0,
        overdue_paise: 0,
        due_today_paise: 0,
        upcoming_paise: 0,
      });
    }

    const bucket = groupBuckets.get(periodKey)!;
    bucket.items.push(item);
    bucket.gross_paise += gross;
    bucket.concession_paise += concession;
    bucket.net_paise += net;
    bucket.paid_paise += paid;
    bucket.balance_paise += pending;

    if (pending > 0) {
      if (d.due_date && d.due_date < todayIST) bucket.overdue_paise += pending;
      else if (d.due_date && d.due_date === todayIST) bucket.due_today_paise += pending;
      else bucket.upcoming_paise += pending;
    }

    if (d.due_date && (!bucket.due_date || d.due_date < bucket.due_date)) {
      bucket.due_date = d.due_date;
    }
  }

  feeBreakdown.sort((a, b) => {
    if (a.due_date !== b.due_date) return a.due_date.localeCompare(b.due_date);
    return a.description.localeCompare(b.description);
  });

  const feeSchedule: FeeBillingPeriodGroup[] = Array.from(groupBuckets.values())
    .sort((a, b) => {
      if (a.period_key === "carry_forward" && b.period_key !== "carry_forward") return -1;
      if (b.period_key === "carry_forward" && a.period_key !== "carry_forward") return 1;
      const dateA = a.due_date || a.period_start || "9999-12-31";
      const dateB = b.due_date || b.period_start || "9999-12-31";
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      return a.period_label.localeCompare(b.period_label);
    })
    .map((b) => {
      let groupStatus: FeeBillingPeriodGroup["status"] = "Upcoming";
      if (b.balance_paise === 0) {
        const allWaived = b.items.length > 0 && b.items.every((it) => it.status === "Waived");
        groupStatus = allWaived ? "Waived" : "Paid";
      } else if (b.overdue_paise > 0) {
        groupStatus = "Overdue";
      } else if (b.due_today_paise > 0) {
        groupStatus = "Due Today";
      } else if (b.paid_paise > 0) {
        groupStatus = "Partial";
      } else {
        groupStatus = "Upcoming";
      }

      return {
        period_key: b.period_key,
        period_label: b.period_label,
        period_start: b.period_start,
        due_date: b.due_date,
        gross_paise: b.gross_paise,
        concession_paise: b.concession_paise,
        net_paise: b.net_paise,
        paid_paise: b.paid_paise,
        balance_paise: b.balance_paise,
        overdue_paise: b.overdue_paise,
        due_today_paise: b.due_today_paise,
        upcoming_paise: b.upcoming_paise,
        status: groupStatus,
        items: b.items,
      };
    });

  return { feeBreakdown, feeSchedule, cancelledItems };
}

// ─── 1. Student Directory Query ───────────────────────────────────────────────

/**
 * Fetch student-wise fee summaries and directory KPIs.
 * Uses `get_student_fee_management_data` RPC in Supabase mode (single DB round-trip).
 */
export async function getStudentFeeSummaries(
  schoolId: string,
  filters: StudentFeeFilterOptions = {}
): Promise<StudentFeeListResponse> {
  if (isSupabaseConfigured) {
    const pageSize = Math.max(1, filters.pageSize || 50);
    const page = Math.max(1, filters.page || 1);
    const offset = (page - 1) * pageSize;

    const [meta, rpcRes] = await Promise.all([
      getSchoolLookupMetadata(schoolId),
      supabase.rpc("get_student_fee_management_data", {
        p_school_id: schoolId,
        p_academic_year_id: filters.academic_year_id || null,
        p_class_id: filters.class_id && filters.class_id !== "all" ? filters.class_id : null,
        p_section_id: filters.section_id && filters.section_id !== "all" ? filters.section_id : null,
        p_fee_status: filters.fee_status || "all",
        p_transport_filter: filters.transport_filter || "all",
        p_quick_pill: filters.quick_pill || "all",
        p_search: filters.search?.trim() || "",
        p_due_date_from: filters.due_date_from || null,
        p_due_date_to: filters.due_date_to || null,
        p_sort_by: filters.sort_by || "admission_no",
        p_sort_order: filters.sort_order || "asc",
        p_limit: pageSize,
        p_offset: offset,
      }),
    ]);

    if (rpcRes.error) {
      throw new Error(rpcRes.error.message || "Failed to load student fee summary directory");
    }

    const payload = (rpcRes.data || {}) as any;
    const rawStudents = Array.isArray(payload.students) ? payload.students : [];
    const students: StudentFeeSummary[] = rawStudents.map((row: any) => ({
      student_id: row.student_id,
      student_name: row.student_name || "Student",
      admission_no: row.admission_no || "—",
      avatar_url: row.avatar_url || undefined,
      gender: row.gender || undefined,
      student_status: row.student_status || "active",
      class_id: row.class_id || undefined,
      class_name: row.class_name || "Unassigned",
      section_id: row.section_id || undefined,
      section_name: row.section_name || "",
      academic_year_id: row.academic_year_id,
      academic_year_name: row.academic_year_name || "",
      applicable_fee_structure_name: row.applicable_fee_structure_name || undefined,
      has_fee_structure: Boolean(row.has_fee_structure),
      is_transport_only: Boolean(row.is_transport_only),
      parent_name: row.parent_name || "Guardian",
      parent_phone: row.parent_phone || "—",
      parent_relation: row.parent_relation || "Parent",
      has_transport: Boolean(row.has_transport),
      total_billed_paise: Number(row.total_billed_paise || 0),
      total_concession_paise: Number(row.total_concession_paise || 0),
      total_applicable_paise: Number(row.total_applicable_paise || 0),
      total_paid_paise: Number(row.total_paid_paise || 0),
      total_pending_paise: Number(row.total_pending_paise || 0),
      total_overdue_paise: Number(row.total_overdue_paise || 0),
      advance_credit_paise: Number(row.advance_credit_paise || 0),
      net_pending_paise: Number(row.net_pending_paise ?? row.total_pending_paise ?? 0),
      next_due_date: row.next_due_date || null,
      overdue_days: Number(row.overdue_days || 0),
      fee_status: (row.fee_status || "no_dues") as StudentFeeStatus,
      total_invoices_count: Number(row.total_invoices_count || 0),
    }));

    const m = payload.metrics || {};
    const totalCount = Number(payload.total_count ?? students.length);
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    const metrics: StudentFeeSummaryMetrics = {
      total_students_with_records: Number(m.total_enrolled_count || students.length),
      total_enrolled_count: Number(m.total_enrolled_count || 0),
      structure_assigned_count: Number(m.structure_assigned_count || 0),
      students_with_invoices_count: Number(m.students_with_invoices_count || 0),
      transport_only_count: Number(m.transport_only_count || 0),
      total_gross_paise: Number(m.total_gross_paise || 0),
      total_concessions_paise: Number(m.total_concessions_paise || 0),
      total_fees_paise: Number(m.total_fees_paise || 0),
      total_collected_paise: Number(m.total_collected_paise || 0),
      actual_receipt_collections_paise: m.actual_receipt_collections_paise !== undefined ? Number(m.actual_receipt_collections_paise) : undefined,
      total_pending_paise: Number(m.total_pending_paise || 0),
      total_advance_credit_paise: Number(m.total_advance_credit_paise || 0),
      eligible_advance_credit_paise: Number(
        m.eligible_advance_credit_paise ??
          Math.max(0, Number(m.total_pending_paise || 0) - Number(m.net_pending_paise ?? m.total_pending_paise ?? 0))
      ),
      net_pending_paise: Number(m.net_pending_paise ?? m.total_pending_paise ?? 0),
      total_overdue_paise: Number(m.total_overdue_paise || 0),
      fully_paid_count: Number(m.fully_paid_count || 0),
      with_dues_count: Number(m.with_dues_count || 0),
      partially_paid_count: Number(m.partially_paid_count || 0),
      upcoming_count: Number(m.upcoming_count || 0),
      overdue_count: Number(m.overdue_count || 0),
      total_students_count: Number(m.total_students_count || 0),
      collection_percentage: Number(m.collection_percentage || 0),
      pending_percentage: Number(m.pending_percentage || 0),
      overdue_percentage: Number(m.overdue_percentage || 0),
      fully_paid_percentage: Number(m.fully_paid_percentage || 0),
      with_dues_percentage: Number(m.with_dues_percentage || 0),
    };

    return {
      students,
      allFilteredStudents: students,
      metrics,
      totalCount,
      totalPages,
      currentPage: page,
      pageSize,
      classes: meta.classes,
      sections: meta.sections,
      academic_years: meta.academicYears.map((y) => ({ id: y.id, name: y.name, is_current: y.is_current })),
    };
  }

  // Offline Node Test Mode (strictly only when Supabase is unconfigured)
  return computeLocalStudentFeeSummaries(schoolId, filters);
}

function computeLocalStudentFeeSummaries(
  schoolId: string,
  filters: StudentFeeFilterOptions
): StudentFeeListResponse {
  const todayStr = getTodayIST();
  const students = lsGet<any>(LEDGER_STUDENTS_KEY(schoolId)).filter((s) => !s.deleted_at);
  const classes = lsGet<any>(`myzkool_classes_${schoolId}`);
  const sections = lsGet<any>(`myzkool_sections_${schoolId}`);
  const dues = lsGet<StudentDue>(LEDGER_DUES_KEY(schoolId));
  const transportAssignments = lsGet<any>(`myzkool_transport_assignments_${schoolId}`).filter((a) => a.status === "active");
  const feeStructures = lsGet<any>(`myzkool_fee_structures_${schoolId}`);
  const feeAssignments = lsGet<any>(`myzkool_student_fee_assignments_${schoolId}`);
  const enrollments = lsGet<any>(`myzkool_student_enrollments_${schoolId}`);
  const feeCredits = lsGet<any>(`myzkool_fee_credits_${schoolId}`);
  const cachedYears = lsGet<any>(`myzkool_academic_years_${schoolId}`);
  const academicYears = cachedYears.map((y: any) => ({
    id: y.id,
    name: y.label || y.name || "Academic Year",
    label: y.label || y.name || "Academic Year",
    is_current: Boolean(y.is_current),
  }));
  const parents = lsGet<any>(`myzkool_parents_${schoolId}`);
  const studentParents = lsGet<any>(`myzkool_student_parents_${schoolId}`);

  const classMap = new Map<string, any>(classes.map((c) => [c.id, c]));
  const sectionMap = new Map<string, any>(sections.map((s) => [s.id, s]));
  const parentMap = new Map<string, any>(parents.map((p) => [p.id, p]));
  const spMap = new Map<string, any[]>();
  for (const sp of studentParents) {
    if (!spMap.has(sp.student_id)) spMap.set(sp.student_id, []);
    spMap.get(sp.student_id)!.push(sp);
  }
  const transportMap = new Map<string, any>(transportAssignments.map((t) => [t.student_id, t]));

  const currentYear = academicYears.find((y) => y.is_current) || academicYears[0];
  const activeYearId = filters.academic_year_id || currentYear?.id || "2026-2027";
  const activeYearName =
    academicYears.find((y) => y.id === activeYearId)?.name || currentYear?.name || currentYear?.label || "2026–2027";

  const creditsMap = new Map<string, number>();
  for (const c of feeCredits) {
    if (activeYearId && c.academic_year_id && c.academic_year_id !== activeYearId) continue;
    if (c.remaining_paise && c.remaining_paise > 0) {
      creditsMap.set(c.student_id, (creditsMap.get(c.student_id) || 0) + Number(c.remaining_paise));
    }
  }

  const activeStructures = feeStructures.filter(
    (s: any) => s.status === "active" && (!activeYearId || !s.academic_year_id || s.academic_year_id === activeYearId)
  );
  const structureMap = new Map<string, any>(activeStructures.map((s: any) => [s.id, s]));
  const assignmentMap = new Map<string, any>();
  for (const a of feeAssignments) {
    if (a.status && a.status !== "active") continue;
    assignmentMap.set(`${a.student_id}_${a.academic_year_id}`, a);
  }

  const studentDuesMap = new Map<string, StudentDue[]>();
  for (const d of dues) {
    if (d.status === "cancelled") continue;
    if (activeYearId && d.academic_year_id && d.academic_year_id !== activeYearId) continue;
    if (!studentDuesMap.has(d.student_id)) studentDuesMap.set(d.student_id, []);
    studentDuesMap.get(d.student_id)!.push(d);
  }

  const schoolHasEnrollments = enrollments.length > 0;
  const enrollMap = new Map<string, any>();
  for (const en of enrollments) {
    if (activeYearId && en.academic_year_id && en.academic_year_id !== activeYearId) continue;
    if (en.status && en.status !== "active" && en.status !== "enrolled") continue;
    enrollMap.set(en.student_id, en);
  }

  const summaries: StudentFeeSummary[] = [];

  for (const student of students) {
    const studentDues = studentDuesMap.get(student.id) || [];
    const enrollment = enrollMap.get(student.id);

    if (schoolHasEnrollments && activeYearId && !enrollment && studentDues.length === 0) {
      continue;
    }

    const classId = enrollment?.class_id || student.admission_class_id || student.class_id;
    const sectionId = enrollment?.section_id || student.section_id;
    const className = classMap.get(classId)?.name || student.class_name || "Unassigned";
    const sectionName = sectionMap.get(sectionId)?.name || student.section_name || "";

    let applicableStructureName = "No Fee Structure";
    let hasFeeStructure = false;

    const studentAssignment = assignmentMap.get(`${student.id}_${activeYearId}`);
    if (studentAssignment) {
      const st = structureMap.get(studentAssignment.structure_id);
      if (st?.name && st.status === "active") {
        applicableStructureName = st.name;
        hasFeeStructure = true;
      }
    }

    if (!hasFeeStructure && classId) {
      const activeClassStructure = activeStructures.find(
        (s: any) =>
          (s.class_id === classId || s.class_ids?.includes(classId)) &&
          (!s.academic_year_id || s.academic_year_id === activeYearId)
      );
      if (activeClassStructure?.name) {
        applicableStructureName = activeClassStructure.name;
        hasFeeStructure = true;
      }
    }

    const tInfo = transportMap.get(student.id);
    const hasTransport = !!tInfo;
    const hasTransportDues = studentDues.some((d) => d.source === "transport");
    const isTransportOnly = !hasFeeStructure && (hasTransport || hasTransportDues);

    if (!hasFeeStructure) {
      applicableStructureName = isTransportOnly ? "Transport Only" : "No Fee Structure";
    }

    const sps = spMap.get(student.id) || [];
    const primarySp = sps.find((s) => s.is_primary_contact) || sps[0];
    const pRecord = primarySp ? parentMap.get(primarySp.parent_id) : null;
    const parentName = pRecord?.full_name || student.guardian_name || `${student.last_name || "Guardian"}`;
    const parentPhone = pRecord?.phone || student.contact_phone || "—";
    const parentRelation = primarySp?.relation || "Parent";

    const hasCarryForward = studentDues.some((d) => d.source === "carry_forward");
    const unbookedPrevBal = hasCarryForward ? 0 : Math.max(0, Number(student.previous_year_balance_paise || 0));

    let totalGross = unbookedPrevBal;
    let totalConcession = 0;
    let totalApplicable = unbookedPrevBal;
    let totalPaid = 0;
    let totalPending = unbookedPrevBal;
    let totalOverdue = 0;
    let earliestUnpaidDue: string | null = null;
    let earliestOverdueDate: string | null = null;

    for (const d of studentDues) {
      const gross = Number(d.gross_paise ?? (Number(d.net_paise || 0) + Number(d.concession_paise || 0)));
      const concession = Number(d.concession_paise || 0);
      const net = Number(d.net_paise !== undefined ? d.net_paise : Math.max(0, gross - concession));
      const paid = Number(d.paid_paise || 0);
      const isWaivedOrCarried = d.status === "waived" || d.status === "carried_forward";
      const balance = isWaivedOrCarried ? 0 : Math.max(0, net - paid);

      totalGross += gross;
      totalConcession += concession;
      totalApplicable += net;
      totalPaid += paid;
      totalPending += balance;

      if (balance > 0) {
        if (d.due_date && d.due_date < todayStr) {
          totalOverdue += balance;
          if (!earliestOverdueDate || d.due_date < earliestOverdueDate) earliestOverdueDate = d.due_date;
        }
        if (!earliestUnpaidDue || (d.due_date && d.due_date < earliestUnpaidDue)) {
          earliestUnpaidDue = d.due_date;
        }
      }
    }

    let overdueDays = 0;
    if (earliestOverdueDate) {
      const diffMs = new Date(todayStr).getTime() - new Date(earliestOverdueDate).getTime();
      overdueDays = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
    }

    const advanceCredit = creditsMap.get(student.id) || 0;
    const netPending = Math.max(0, totalPending - advanceCredit);
    const netOverdue = Math.max(0, totalOverdue - advanceCredit);

    let feeStatus: StudentFeeStatus = "no_dues";
    if (totalGross === 0 && totalApplicable === 0) {
      feeStatus = "no_dues";
    } else if (totalPending === 0 || netPending === 0) {
      feeStatus = "fully_paid";
    } else if (netOverdue > 0) {
      feeStatus = "overdue";
    } else if (totalPaid > 0) {
      feeStatus = "partially_paid";
    } else if (earliestUnpaidDue && earliestUnpaidDue >= todayStr) {
      feeStatus = "upcoming";
    } else {
      feeStatus = "pending";
    }

    summaries.push({
      student_id: student.id,
      student_name: `${student.first_name || ""} ${student.last_name || ""}`.trim() || student.full_name || "Student",
      admission_no: student.admission_no || "ADM-0000",
      avatar_url: student.photo_path || undefined,
      gender: student.gender,
      student_status: student.status || "active",
      is_rte: Boolean(student.is_rte),
      class_id: classId,
      class_name: className,
      section_id: sectionId,
      section_name: sectionName,
      academic_year_id: activeYearId,
      academic_year_name: activeYearName,
      applicable_fee_structure_name: applicableStructureName,
      parent_name: parentName,
      parent_phone: parentPhone,
      parent_relation: parentRelation,
      has_transport: hasTransport,
      total_billed_paise: totalGross,
      total_applicable_paise: totalApplicable,
      total_concession_paise: totalConcession,
      total_paid_paise: totalPaid,
      total_pending_paise: totalPending,
      total_overdue_paise: netOverdue,
      advance_credit_paise: advanceCredit,
      net_pending_paise: netPending,
      next_due_date: earliestUnpaidDue,
      overdue_days: overdueDays,
      fee_status: feeStatus,
      total_invoices_count: studentDues.length,
      unpaid_invoices_count: studentDues.filter((d) => d.status !== "waived" && d.net_paise - d.paid_paise > 0).length,
      has_fee_structure: hasFeeStructure,
      is_transport_only: isTransportOnly,
    });
  }

  let totalGrossPaise = 0;
  let totalConcessionsPaise = 0;
  let totalFeesPaise = 0;
  let totalPaidPaise = 0;
  let totalPendingPaise = 0;
  let netPendingPaise = 0;
  let totalOverduePaise = 0;
  let fullyPaidCount = 0;
  let withDuesCount = 0;
  let partiallyPaidCount = 0;
  let upcomingCount = 0;
  let overdueCount = 0;
  let structureAssignedCount = 0;
  let studentsWithInvoicesCount = 0;
  let transportOnlyCount = 0;

  for (const s of summaries) {
    totalGrossPaise += s.total_billed_paise || 0;
    totalConcessionsPaise += s.total_concession_paise || 0;
    totalFeesPaise += s.total_applicable_paise;
    totalPaidPaise += s.total_paid_paise;
    totalPendingPaise += s.total_pending_paise;
    netPendingPaise += s.net_pending_paise || 0;
    totalOverduePaise += s.total_overdue_paise;
    if (s.has_fee_structure) structureAssignedCount++;
    if (s.is_transport_only) transportOnlyCount++;
    if ((s.total_invoices_count || 0) > 0 || (s.total_billed_paise || 0) > 0) studentsWithInvoicesCount++;
    if (s.fee_status === "fully_paid") fullyPaidCount++;
    if ((s.net_pending_paise || 0) > 0) withDuesCount++;
    if (s.fee_status === "partially_paid") partiallyPaidCount++;
    if (s.fee_status === "upcoming") upcomingCount++;
    if (s.fee_status === "overdue") overdueCount++;
  }

  const enrolledStudentIdSet = new Set<string>();
  for (const en of enrollments) {
    if (activeYearId && en.academic_year_id && en.academic_year_id !== activeYearId) continue;
    if (en.status && en.status !== "active" && en.status !== "enrolled") continue;
    if (en.student_id) enrolledStudentIdSet.add(en.student_id);
  }
  const totalEnrolled = schoolHasEnrollments ? enrolledStudentIdSet.size : summaries.length;
  const totalAdvanceCreditsPaise = Array.from(creditsMap.values()).reduce((sum, c) => sum + c, 0);

  const metrics: StudentFeeSummaryMetrics = {
    total_students_with_records: summaries.length,
    total_enrolled_count: totalEnrolled,
    structure_assigned_count: structureAssignedCount,
    students_with_invoices_count: studentsWithInvoicesCount,
    transport_only_count: transportOnlyCount,
    total_gross_paise: totalGrossPaise,
    total_concessions_paise: totalConcessionsPaise,
    total_fees_paise: totalFeesPaise,
    total_collected_paise: totalPaidPaise,
    total_pending_paise: totalPendingPaise,
    total_advance_credit_paise: totalAdvanceCreditsPaise,
    net_pending_paise: netPendingPaise,
    total_overdue_paise: totalOverduePaise,
    fully_paid_count: fullyPaidCount,
    with_dues_count: withDuesCount,
    partially_paid_count: partiallyPaidCount,
    upcoming_count: upcomingCount,
    overdue_count: overdueCount,
    total_students_count: totalEnrolled,
    collection_percentage: Number((totalFeesPaise > 0 ? (totalPaidPaise / totalFeesPaise) * 100 : 0).toFixed(1)),
    pending_percentage: Number((totalFeesPaise > 0 ? (netPendingPaise / totalFeesPaise) * 100 : 0).toFixed(1)),
    overdue_percentage: Number((totalFeesPaise > 0 ? (totalOverduePaise / totalFeesPaise) * 100 : 0).toFixed(1)),
    fully_paid_percentage: Number((totalEnrolled > 0 ? (fullyPaidCount / totalEnrolled) * 100 : 0).toFixed(1)),
    with_dues_percentage: Number((totalEnrolled > 0 ? (withDuesCount / totalEnrolled) * 100 : 0).toFixed(1)),
  };

  let filtered = [...summaries];
  if (filters.search && filters.search.trim()) {
    const term = filters.search.trim().toLowerCase();
    filtered = filtered.filter(
      (s) =>
        s.student_name.toLowerCase().includes(term) ||
        s.admission_no.toLowerCase().includes(term) ||
        s.parent_name.toLowerCase().includes(term) ||
        s.parent_phone.includes(term) ||
        s.class_name.toLowerCase().includes(term) ||
        s.section_name.toLowerCase().includes(term)
    );
  }
  if (filters.class_id && filters.class_id !== "all") {
    filtered = filtered.filter((s) => s.class_id === filters.class_id || s.class_name.toLowerCase().includes(filters.class_id!.toLowerCase()));
  }
  if (filters.section_id && filters.section_id !== "all") {
    filtered = filtered.filter((s) => s.section_id === filters.section_id || s.section_name.toLowerCase().includes(filters.section_id!.toLowerCase()));
  }
  if (filters.quick_pill && filters.quick_pill !== "all") {
    if (filters.quick_pill === "structure_assigned") filtered = filtered.filter((s) => s.has_fee_structure);
    else if (filters.quick_pill === "with_invoices") filtered = filtered.filter((s) => (s.total_invoices_count || 0) > 0 || (s.total_billed_paise || 0) > 0);
    else if (filters.quick_pill === "with_dues") filtered = filtered.filter((s) => s.total_pending_paise > 0);
    else if (filters.quick_pill === "overdue") filtered = filtered.filter((s) => s.fee_status === "overdue" || s.total_overdue_paise > 0);
    else if (filters.quick_pill === "fully_paid") filtered = filtered.filter((s) => s.fee_status === "fully_paid" || s.total_pending_paise === 0);
    else if (filters.quick_pill === "partially_paid") filtered = filtered.filter((s) => s.fee_status === "partially_paid");
    else if (filters.quick_pill === "upcoming") filtered = filtered.filter((s) => s.fee_status === "upcoming");
    else if (filters.quick_pill === "transport_only") filtered = filtered.filter((s) => s.is_transport_only);
  }
  if (filters.fee_status && filters.fee_status !== "all") {
    filtered = filters.fee_status === "with_dues"
      ? filtered.filter((s) => s.total_pending_paise > 0)
      : filtered.filter((s) => s.fee_status === filters.fee_status);
  }
  if (filters.transport_filter && filters.transport_filter !== "all") {
    filtered = filters.transport_filter === "transport_only"
      ? filtered.filter((s) => s.has_transport)
      : filtered.filter((s) => !s.has_transport);
  }
  if (filters.due_date_from) filtered = filtered.filter((s) => s.next_due_date && s.next_due_date >= filters.due_date_from!);
  if (filters.due_date_to) filtered = filtered.filter((s) => s.next_due_date && s.next_due_date <= filters.due_date_to!);

  const sortBy = filters.sort_by || "admission_no";
  const sortOrder = filters.sort_order || "asc";
  filtered.sort((a, b) => {
    let cmp = 0;
    if (sortBy === "student_name") cmp = a.student_name.localeCompare(b.student_name);
    else if (sortBy === "admission_no") cmp = a.admission_no.localeCompare(b.admission_no);
    else if (sortBy === "class") cmp = (a.class_name || "").localeCompare(b.class_name || "");
    else if (sortBy === "total_fee") cmp = a.total_applicable_paise - b.total_applicable_paise;
    else if (sortBy === "paid") cmp = a.total_paid_paise - b.total_paid_paise;
    else if (sortBy === "pending") cmp = a.total_pending_paise - b.total_pending_paise;
    else if (sortBy === "overdue") cmp = a.total_overdue_paise - b.total_overdue_paise;
    else if (sortBy === "next_due_date") cmp = (a.next_due_date || "9999").localeCompare(b.next_due_date || "9999");
    else if (sortBy === "status") cmp = a.fee_status.localeCompare(b.fee_status);
    return sortOrder === "desc" ? -cmp : cmp;
  });

  const totalCount = filtered.length;
  const pageSize = filters.pageSize || 8;
  const page = Math.max(1, filters.page || 1);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedStudents = filtered.slice((page - 1) * pageSize, page * pageSize);

  return {
    students: paginatedStudents,
    allFilteredStudents: filtered,
    metrics,
    totalCount,
    totalPages,
    currentPage: page,
    pageSize,
    classes,
    sections,
    academic_years: academicYears,
  };
}

// ─── 2. Single-Student Detailed Workspace & Lazy Loaders ──────────────────────

function buildStudentInvoicesFromDues(
  dues: any[],
  student: StudentFeeSummary,
  schoolId: string,
  todayStr: string
): { invoices: StudentInvoice[]; uninvoicedCount: number } {
  const groups = new Map<string, any[]>();
  let uninvoicedCount = 0;

  for (const d of dues) {
    if (d.status === "cancelled") continue;
    if (!d.invoice_no || String(d.invoice_no).trim() === "") {
      uninvoicedCount++;
      continue;
    }
    const key = `${d.invoice_no}::${d.term_id || "general"}`;
    const arr = groups.get(key) || [];
    arr.push(d);
    groups.set(key, arr);
  }

  const invoices: StudentInvoice[] = [];

  for (const dueList of groups.values()) {
    const grossPaise = dueList.reduce(
      (s, d) => s + Number(d.gross_paise ?? (Number(d.net_paise || 0) + Number(d.concession_paise || 0))),
      0
    );
    const concessionPaise = dueList.reduce((s, d) => s + Number(d.concession_paise || 0), 0);
    const netPaise = dueList.reduce(
      (s, d) => s + Number(d.net_paise !== undefined ? d.net_paise : Math.max(0, Number(d.gross_paise || 0) - Number(d.concession_paise || 0))),
      0
    );
    const paidPaise = dueList.reduce((s, d) => s + Number(d.paid_paise || 0), 0);
    const allWaived = dueList.every((d) => d.status === "waived");
    const balancePaise = allWaived ? 0 : Math.max(0, netPaise - paidPaise);

    const dueDates = dueList.map((d) => d.due_date).filter(Boolean).sort();
    const earliestDue = dueDates[0] || todayStr;
    const firstDue = dueList[0];
    const termName = firstDue.fee_terms?.name || firstDue.term_name || "";
    const ayLabel = firstDue.academic_years?.label || student.academic_year_name || "";

    let invStatus: InvoiceStatus = "unpaid";
    if (allWaived || balancePaise <= 0) invStatus = "paid";
    else if (earliestDue < todayStr) invStatus = "overdue";
    else if (paidPaise > 0) invStatus = "partial";

    invoices.push({
      id: `inv_${student.student_id}_${firstDue.invoice_no}`,
      invoice_no: firstDue.invoice_no,
      school_id: schoolId,
      academic_year_id: firstDue.academic_year_id || student.academic_year_id,
      academic_year_name: ayLabel,
      student_id: student.student_id,
      student_name: student.student_name,
      admission_no: student.admission_no,
      roll_no: "-",
      class_id: student.class_id || "",
      class_name: student.class_name || "",
      section_id: student.section_id || "",
      section_name: student.section_name || "",
      guardian_name: student.parent_name || "Guardian",
      guardian_phone: student.parent_phone || "",
      term_id: firstDue.term_id || "",
      billing_period: termName || ayLabel || "Academic Session",
      invoice_date: firstDue.created_at?.split("T")[0] || earliestDue,
      due_date: earliestDue,
      total_paise: netPaise,
      gross_paise: grossPaise,
      concession_paise: concessionPaise,
      late_fee_paise: dueList.filter((d) => d.source === "late_fee").reduce((s, d) => s + Number(d.net_paise || 0), 0),
      transport_paise: dueList.filter((d) => d.source === "transport").reduce((s, d) => s + Number(d.net_paise || 0), 0),
      tuition_paise: dueList.filter((d) => d.source !== "transport" && d.source !== "late_fee").reduce((s, d) => s + Number(d.net_paise || 0), 0),
      paid_paise: paidPaise,
      balance_paise: balancePaise,
      status: invStatus,
      line_items: dueList.map((d) => ({
        due_id: d.id,
        fee_head_id: d.fee_head_id,
        fee_head_name: d.fee_heads?.name || d.fee_head_name || "Fee Particular",
        source: d.source,
        gross_paise: Number(d.gross_paise ?? (Number(d.net_paise || 0) + Number(d.concession_paise || 0))),
        concession_paise: Number(d.concession_paise || 0),
        net_paise: Number(d.net_paise || 0),
        paid_paise: Number(d.paid_paise || 0),
        balance_paise: Number(d.balance_paise || 0),
        due_date: d.due_date,
        status: d.status,
        is_transport: d.source === "transport",
      })),
      payments: [],
      created_at: firstDue.created_at || todayStr,
    });
  }

  invoices.sort((a, b) => {
    const dComp = (a.due_date || "").localeCompare(b.due_date || "");
    if (dComp !== 0) return dComp;
    return (a.invoice_no || a.id).localeCompare(b.invoice_no || b.id);
  });

  return { invoices, uninvoicedCount };
}

function buildLedgerTransactions(
  dbLedgerEntries: any[],
  dues: any[],
  receipts: any[],
  dueMap: Map<string, any>,
  receiptMap: Map<string, any>,
  paymentDetailsMap: Map<string, any>,
  allocationsByReceipt: Map<string, Array<{ due_id: string; due_description: string; amount_paise: number; billing_period: string }>>,
  settledDuesWithoutReceipt: Array<{ due_id: string; due_description: string; paid_paise: number; billing_period: string }>,
  defaultYearLabel: string,
  todayStr: string
): LedgerTransactionItem[] {
  if (dbLedgerEntries && dbLedgerEntries.length > 0) {
    const resolvedItems: Array<LedgerTransactionItem & { effectiveDate: string }> = dbLedgerEntries.map((e: any, idx: number) => {
      const isDebit = e.amount_paise > 0;
      const debitPaise = isDebit ? Number(e.amount_paise) : 0;
      const creditPaise = isDebit ? 0 : Math.abs(Number(e.amount_paise));

      let txType: LedgerTransactionItem["type"] = "adjustment";
      const isPrevBalEntry =
        e.entry_type === "PREVIOUS_YEAR_BALANCE" || e.entry_type === "previous_year_balance";
      if (e.entry_type === "due_created" || isPrevBalEntry) txType = "charge";
      else if (e.entry_type === "concession") txType = "concession";
      else if (e.entry_type === "waiver") txType = "waiver";
      else if (e.entry_type === "payment") txType = "payment";
      else if (e.entry_type === "refund") txType = "refund";

      const isPayment = txType === "payment";
      const isConcession = txType === "concession" || txType === "waiver";

      let description = "";
      let period = "";
      let billingPeriod = "";
      let category = "Fee";
      let paymentStatus: LedgerTransactionItem["payment_status"] = isPayment ? "Received" : isConcession ? "Waived" : "Paid";
      let refNo = "";
      let dueDate: string | undefined;
      let effectiveDate = e.created_at ? e.created_at.split("T")[0] : todayStr;
      let isUnclassified = false;
      const auditRef = e.due_id
        ? `DUE-${e.due_id.slice(0, 8)}`
        : e.receipt_id
        ? `RCPT-${e.receipt_id.slice(0, 8)}`
        : `LED-${(e.id || "").slice(0, 8)}`;

      if (e.due_id && dueMap.has(e.due_id)) {
        const d = dueMap.get(e.due_id);
        const yearLabel = d.academic_years?.label || defaultYearLabel;
        const meta = buildDueDisplayDescription(d, yearLabel);
        dueDate = d.due_date || undefined;
        effectiveDate = d.due_date || effectiveDate;
        category = isConcession ? "Concession" : meta.category;
        period = meta.billingPeriod;
        billingPeriod = meta.billingPeriod;

        const isRte = Boolean(d.fee_heads?.rte_waivable || d.status === "waived" || (e.note && e.note.includes("RTE")));
        if (txType === "charge") {
          description = meta.description;
        } else if (isConcession) {
          description = isRte ? `${meta.description} Waiver (RTE Concession)` : `${meta.description} Concession`;
        } else if (e.entry_type === "reversal") {
          const rcpt = e.receipt_id ? receiptMap.get(e.receipt_id) : undefined;
          description = rcpt ? `Payment Reversed (${rcpt.receipt_no})` : `Payment Reversal — ${meta.description}`;
          effectiveDate = rcpt?.cancelled_at?.split("T")[0] || e.created_at?.split("T")[0] || effectiveDate;
        } else if (e.entry_type === "cancel_due") {
          description = `Cancelled Fee: ${meta.description}`;
          paymentStatus = "Waived";
        } else if (txType === "payment") {
          const rcpt = e.receipt_id ? receiptMap.get(e.receipt_id) : undefined;
          description = rcpt ? `Payment (${rcpt.receipt_no}) — ${meta.description}` : `Payment — ${meta.description}`;
          effectiveDate = rcpt?.receipt_date || e.created_at?.split("T")[0] || effectiveDate;
        } else {
          description = `${meta.description} Adjustment`;
        }

        if (e.receipt_id && receiptMap.has(e.receipt_id)) {
          refNo = receiptMap.get(e.receipt_id).receipt_no;
        } else {
          refNo = d.invoice_no || `DUE-${d.id.slice(0, 6)}`;
        }

        if (isConcession) paymentStatus = "Waived";
        else if (d.balance_paise === 0) paymentStatus = d.status === "waived" ? "Waived" : "Paid";
        else if (d.due_date && d.due_date < todayStr) paymentStatus = "Overdue";
        else if (d.paid_paise > 0) paymentStatus = "Partial";
        else paymentStatus = "Unpaid";
      } else if (e.receipt_id && receiptMap.has(e.receipt_id)) {
        const rcpt = receiptMap.get(e.receipt_id)!;
        effectiveDate = rcpt.receipt_date || effectiveDate;
        refNo = rcpt.receipt_no || `RCPT-${e.receipt_id.slice(0, 8)}`;
        category = txType === "adjustment" ? "Advance Credit" : "Payment";
        paymentStatus = "Received";
        const pmt = paymentDetailsMap.get(e.receipt_id);
        const modeStr = (pmt?.mode || rcpt.payment_mode || rcpt.source || "Cash").toUpperCase();
        const allocs = allocationsByReceipt.get(e.receipt_id) || [];
        if (e.note && e.note.toLowerCase().includes("advance credit")) {
          description = e.note;
          period = "Advance Credit";
          billingPeriod = "Advance Credit";
        } else if (allocs.length > 0) {
          description = `Fee Payment (${modeStr}): ${allocs.map((a) => `${a.due_description} (${formatPaise(a.amount_paise)})`).join(", ")}`;
          period = allocs.map((a) => a.billing_period).filter(Boolean).join(", ");
          billingPeriod = period;
        } else {
          description = `Advance Credit Received (${modeStr})`;
          period = "Advance Credit";
          billingPeriod = "Advance Credit";
        }
      } else {
        refNo = `LED-${(e.id || "").slice(0, 8)}`;
        const noteLower = (e.note || "").toLowerCase();
        if (noteLower.includes("opening")) {
          description = "Opening Balance";
          period = "Opening Balance";
          billingPeriod = "Opening Balance";
          category = "Adjustment";
        } else if (noteLower.includes("previous")) {
          description = "Previous Year Balance";
          period = "Previous Session";
          billingPeriod = "Previous Session";
          category = "Adjustment";
        } else if (e.note) {
          description = e.note;
          period = defaultYearLabel;
          billingPeriod = defaultYearLabel;
          category = "Adjustment";
        } else {
          description = "Fee Account Adjustment";
          period = "Account Entry";
          billingPeriod = "Account Entry";
          category = "Adjustment";
          isUnclassified = true;
        }
      }

      return {
        id: e.id || `tx-${idx + 1}`,
        date: effectiveDate,
        effectiveDate,
        ref_no: refNo,
        period,
        billing_period: billingPeriod,
        type: txType,
        description,
        category,
        debit_paise: debitPaise,
        credit_paise: creditPaise,
        running_balance_paise: 0,
        due_date: dueDate,
        payment_status: paymentStatus,
        receipt_id: e.receipt_id || undefined,
        raw_due_id: e.due_id || undefined,
        internal_note: e.note || undefined,
        audit_ref: auditRef,
        is_unclassified: isUnclassified,
        academic_year: defaultYearLabel,
        allocations: e.receipt_id ? allocationsByReceipt.get(e.receipt_id) : undefined,
      };
    });

    resolvedItems.sort((a, b) => {
      if (a.effectiveDate !== b.effectiveDate) return a.effectiveDate.localeCompare(b.effectiveDate);
      if (a.raw_due_id && b.raw_due_id && a.raw_due_id === b.raw_due_id) {
        const pri = (t: string, d: number) => (d > 0 ? 1 : t === "concession" || t === "waiver" ? 2 : t === "payment" ? 3 : 4);
        const diff = pri(a.type, a.debit_paise) - pri(b.type, b.debit_paise);
        if (diff !== 0) return diff;
      }
      if (a.debit_paise > 0 && b.credit_paise > 0) return -1;
      if (a.credit_paise > 0 && b.debit_paise > 0) return 1;
      return a.id.localeCompare(b.id);
    });

    let runningBalance = 0;
    return resolvedItems.map((item) => {
      runningBalance += item.debit_paise - item.credit_paise;
      return { ...item, running_balance_paise: runningBalance };
    });
  }

  // Fallback reconstruction strictly when fee_ledger entries have not been recorded yet (e.g. legacy/offline)
  const fallbackItems: Array<LedgerTransactionItem & { effectiveDate: string }> = [];
  for (const d of dues) {
    if (d.status === "cancelled") continue;
    const yearLabel = d.academic_years?.label || defaultYearLabel;
    const meta = buildDueDisplayDescription(d, yearLabel);
    const status = computeCanonicalDueStatus(d, todayStr);
    const paymentStatus: LedgerTransactionItem["payment_status"] =
      status === "Waived" ? "Waived" : status === "Paid" ? "Paid" : status === "Overdue" ? "Overdue" : status === "Partial" ? "Partial" : "Unpaid";

    fallbackItems.push({
      id: `tx-due-${d.id}`,
      date: d.due_date || todayStr,
      effectiveDate: d.due_date || todayStr,
      ref_no: d.invoice_no || `DUE-${d.id.slice(0, 6)}`,
      period: meta.billingPeriod,
      billing_period: meta.billingPeriod,
      type: "charge",
      description: meta.description,
      category: meta.category,
      debit_paise: Number(d.gross_paise || 0),
      credit_paise: 0,
      running_balance_paise: 0,
      due_date: d.due_date,
      payment_status: paymentStatus,
      raw_due_id: d.id,
      audit_ref: `DUE-${d.id.slice(0, 8)}`,
    });

    if (Number(d.concession_paise || 0) > 0) {
      fallbackItems.push({
        id: `tx-conc-${d.id}`,
        date: d.due_date || todayStr,
        effectiveDate: d.due_date || todayStr,
        ref_no: `CON-${d.id.slice(0, 4)}`,
        period: meta.billingPeriod,
        billing_period: meta.billingPeriod,
        type: "concession",
        description: `${meta.description} Concession`,
        category: "Concession",
        debit_paise: 0,
        credit_paise: Number(d.concession_paise || 0),
        running_balance_paise: 0,
        due_date: d.due_date,
        payment_status: "Waived",
        raw_due_id: d.id,
        audit_ref: `DUE-${d.id.slice(0, 8)}`,
      });
    }
  }

  for (const r of receipts) {
    if (r.status === "cancelled") continue;
    const pmt = paymentDetailsMap.get(r.id);
    const mode = (pmt?.mode || r.payment_mode || r.source || "Counter").toUpperCase();
    fallbackItems.push({
      id: `tx-rcpt-${r.id}`,
      date: r.receipt_date,
      effectiveDate: r.receipt_date,
      ref_no: r.receipt_no,
      period: "Payment Receipt",
      billing_period: "Payment Receipt",
      type: "payment",
      description: `Fee Payment (${mode})`,
      category: "Payment",
      debit_paise: 0,
      credit_paise: Number(r.total_paise || 0),
      running_balance_paise: 0,
      payment_status: "Received",
      receipt_id: r.id,
      audit_ref: `RCPT-${r.id.slice(0, 8)}`,
    });
  }

  for (const sDue of settledDuesWithoutReceipt) {
    const d = dueMap.get(sDue.due_id);
    const eff = d?.due_date || todayStr;
    fallbackItems.push({
      id: `tx-settle-${sDue.due_id}`,
      date: eff,
      effectiveDate: eff,
      ref_no: `SETTLE-${sDue.due_id.slice(0, 6)}`,
      period: sDue.billing_period,
      billing_period: sDue.billing_period,
      type: "payment",
      description: `Historical Settlement: ${sDue.due_description}`,
      category: "Payment",
      debit_paise: 0,
      credit_paise: sDue.paid_paise,
      running_balance_paise: 0,
      payment_status: "Received",
      raw_due_id: sDue.due_id,
      audit_ref: `SETTLE-${sDue.due_id.slice(0, 8)}`,
    });
  }

  fallbackItems.sort((a, b) => {
    if (a.effectiveDate !== b.effectiveDate) return a.effectiveDate.localeCompare(b.effectiveDate);
    if (a.raw_due_id && b.raw_due_id && a.raw_due_id === b.raw_due_id) {
      if (a.debit_paise > 0 && b.credit_paise > 0) return -1;
      if (a.credit_paise > 0 && b.debit_paise > 0) return 1;
    }
    return a.id.localeCompare(b.id);
  });

  let running = 0;
  return fallbackItems.map((tx) => {
    running += tx.debit_paise - tx.credit_paise;
    return { ...tx, running_balance_paise: running };
  });
}

/**
 * Fetch detailed single-student Fee Management workspace data.
 * Fast initial path executes only single-student scoped queries + 1 authoritative RPC (no full-school scans).
 */
export async function getStudentLedgerDetails(
  schoolId: string,
  studentId: string,
  academicYearId?: string,
  options: { includeAdditionalDetails?: boolean; forceRefresh?: boolean } = {}
): Promise<StudentLedgerDetails | null> {
  const includeAdditional = options.includeAdditionalDetails ?? true;
  const todayStr = getTodayIST();

  if (!isSupabaseConfigured) {
    return buildLocalStudentLedgerDetails(schoolId, studentId, academicYearId, includeAdditional);
  }

  const meta = await getSchoolLookupMetadata(schoolId);
  const effectiveAyId = academicYearId || meta.academicYears.find((y) => y.is_current)?.id || meta.academicYears[0]?.id;
  const cacheKey = `${schoolId}::${studentId}::${effectiveAyId || "ALL"}::${includeAdditional ? "full" : "core"}`;

  if (!options.forceRefresh) {
    const hit = studentDetailsCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.value;
    }
  }

  // Core batch: strictly single-student queries + 1 centralized summary RPC (zero full-school scans)
  let duesQuery = supabase
    .from("student_dues")
    .select("*")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .order("due_date", { ascending: true });
  if (effectiveAyId) duesQuery = duesQuery.eq("academic_year_id", effectiveAyId);

  let receiptsQuery = supabase
    .from("fee_receipts")
    .select("*, fee_receipt_items!fee_receipt_items_receipt_id_fkey(*), fee_payments!fee_payments_receipt_id_fkey(*)")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .order("receipt_date", { ascending: false });
  if (effectiveAyId) receiptsQuery = receiptsQuery.eq("academic_year_id", effectiveAyId);

  let creditsQuery = supabase
    .from("fee_credits")
    .select("*")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  if (effectiveAyId) creditsQuery = creditsQuery.eq("academic_year_id", effectiveAyId);

  let enrollQuery = supabase
    .from("student_enrollments")
    .select("student_id, class_id, section_id, academic_year_id, status, created_at")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  if (effectiveAyId) enrollQuery = enrollQuery.eq("academic_year_id", effectiveAyId);

  let assignQuery = supabase
    .from("student_fee_assignments")
    .select("id, structure_id, academic_year_id, status, fee_structures!student_fee_assignments_structure_id_fkey(id, name, status)")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .eq("status", "active")
    .order("created_at", { ascending: false });
  if (effectiveAyId) assignQuery = assignQuery.eq("academic_year_id", effectiveAyId);

  const [
    summaryRpcRes,
    studentRes,
    enrollRes,
    parentsRes,
    assignRes,
    duesRes,
    receiptsRes,
    creditsRes,
    additionalRes,
  ] = await Promise.all([
    supabase.rpc("get_student_billing_ledger_summary", {
      p_school_id: schoolId,
      p_student_id: studentId,
      p_academic_year_id: effectiveAyId || null,
    }),
    supabase
      .from("students")
      .select("id, school_id, first_name, last_name, admission_no, photo_path, gender, status, is_rte, admission_class_id, previous_year_balance_paise")
      .eq("school_id", schoolId)
      .eq("id", studentId)
      .is("deleted_at", null)
      .maybeSingle(),
    enrollQuery,
    supabase
      .from("student_parents")
      .select("relation, is_primary_contact, parents!student_parents_parent_id_fkey(full_name, phone, whatsapp_phone, deleted_at)")
      .eq("school_id", schoolId)
      .eq("student_id", studentId)
      .order("is_primary_contact", { ascending: false }),
    assignQuery,
    duesQuery,
    receiptsQuery,
    creditsQuery,
    includeAdditional ? fetchSupabaseAdditionalRaw(schoolId, studentId, effectiveAyId) : Promise.resolve(null),
  ]);

  if (summaryRpcRes.error) throw new Error(summaryRpcRes.error.message || "Failed to fetch student fee summary");
  if (studentRes.error) throw new Error(studentRes.error.message || "Failed to fetch student record");
  if (duesRes.error) throw new Error(duesRes.error.message || "Failed to fetch student dues");
  if (receiptsRes.error) throw new Error(receiptsRes.error.message || "Failed to fetch payment receipts");
  if (creditsRes.error) throw new Error(creditsRes.error.message || "Failed to fetch advance credits");

  const studentRow = studentRes.data as any;
  if (!studentRow) return null;

  const rpcMetrics = (summaryRpcRes.data || {}) as any;
  const activeEnrollment = (enrollRes.data || []).find((e: any) => !e.status || e.status === "active" || e.status === "enrolled") || (enrollRes.data || [])[0];
  const classId = activeEnrollment?.class_id || studentRow.admission_class_id;
  const sectionId = activeEnrollment?.section_id;
  const className = meta.classes.find((c) => c.id === classId)?.name || "Unassigned";
  const sectionName = meta.sections.find((s) => s.id === sectionId)?.name || "";
  const yearObj = effectiveAyId ? meta.yearMap.get(effectiveAyId) : meta.academicYears[0];
  const yearLabel = yearObj?.label || "Academic Year";

  const unwrapParent = (link: any) => (Array.isArray(link?.parents) ? link.parents[0] : link?.parents);
  const activeParentLinks = (parentsRes.data || []).filter((p: any) => !unwrapParent(p)?.deleted_at);
  const primaryParentLink = activeParentLinks.find((p: any) => p.is_primary_contact) || activeParentLinks[0];
  const primaryParent = unwrapParent(primaryParentLink);
  const parentName = primaryParent?.full_name || "Guardian";
  const parentPhone = primaryParent?.phone || primaryParent?.whatsapp_phone || "—";
  const parentRelation = primaryParentLink?.relation || "Parent";

  const activeAssign = (assignRes.data || [])[0] as any;
  const structureName = activeAssign?.fee_structures?.name || undefined;

  const rawDues = (duesRes.data || []) as any[];
  const dues: any[] = rawDues.map((d) => ({
    ...d,
    fee_heads: meta.headMap.get(d.fee_head_id) || {},
    fee_terms: meta.termMap.get(d.term_id) || {},
    academic_years: meta.yearMap.get(d.academic_year_id) || {},
  }));

  const rawReceipts = (receiptsRes.data || []) as any[];
  const receipts: FeeReceipt[] = rawReceipts.map((r) => ({
    ...r,
    fee_receipt_items: Array.isArray(r.fee_receipt_items) ? r.fee_receipt_items : [],
    fee_payments: Array.isArray(r.fee_payments) ? r.fee_payments : [],
  }));

  const creditsListRaw = (creditsRes.data || []) as any[];

  const dueMap = new Map<string, any>(dues.map((d) => [d.id, d]));
  const receiptMap = new Map<string, FeeReceipt>(receipts.map((r) => [r.id, r]));
  const paymentDetailsMap = new Map<string, any>();
  for (const r of receipts) {
    const pmts = (r as any).fee_payments || [];
    if (pmts.length > 0) paymentDetailsMap.set(r.id, pmts[0]);
  }

  const paymentAllocationsByDue = new Map<string, Array<{ receipt_no: string; receipt_date: string; amount_paise: number; payment_mode?: string }>>();
  const allocationsByReceipt = new Map<string, Array<{ due_id: string; due_description: string; amount_paise: number; billing_period: string }>>();

  for (const r of receipts) {
    const pmt = paymentDetailsMap.get(r.id);
    const mode = (pmt?.mode || (r as any).payment_mode || (r.source === "online" ? "online" : "cash")).toUpperCase();
    const items = (r as any).fee_receipt_items || [];
    for (const it of items) {
      if (!it.due_id) continue;
      if (r.status === "active") {
        if (!paymentAllocationsByDue.has(it.due_id)) paymentAllocationsByDue.set(it.due_id, []);
        paymentAllocationsByDue.get(it.due_id)!.push({
          receipt_no: r.receipt_no,
          receipt_date: r.receipt_date,
          amount_paise: Number(it.amount_paise || 0),
          payment_mode: mode,
        });
      }

      const linkedDue = dueMap.get(it.due_id);
      const dueMeta = linkedDue
        ? buildDueDisplayDescription(linkedDue, linkedDue.academic_years?.label || yearLabel)
        : { description: "Fee Payment", billingPeriod: yearLabel };

      if (!allocationsByReceipt.has(r.id)) allocationsByReceipt.set(r.id, []);
      allocationsByReceipt.get(r.id)!.push({
        due_id: it.due_id,
        due_description: dueMeta.description,
        amount_paise: Number(it.amount_paise || 0),
        billing_period: dueMeta.billingPeriod,
      });
    }
  }

  const settledDuesWithoutReceipt: Array<{ due_id: string; due_description: string; paid_paise: number; billing_period: string }> = [];
  for (const d of dues) {
    if (d.status === "cancelled") continue;
    const duePaid = Number(d.paid_paise || 0);
    if (duePaid > 0) {
      const allocs = paymentAllocationsByDue.get(d.id) || [];
      const allocatedSum = allocs.reduce((s, a) => s + a.amount_paise, 0);
      const unbackedPaid = Math.max(0, duePaid - allocatedSum);
      if (unbackedPaid > 0) {
        const dueMeta = buildDueDisplayDescription(d, d.academic_years?.label || yearLabel);
        settledDuesWithoutReceipt.push({
          due_id: d.id,
          due_description: dueMeta.description,
          paid_paise: unbackedPaid,
          billing_period: dueMeta.billingPeriod,
        });
      }
    }
  }

  const unreceiptedTotalPaise = settledDuesWithoutReceipt.reduce((s, it) => s + it.paid_paise, 0);
  const unreceiptedSettlement =
    unreceiptedTotalPaise > 0
      ? {
          total_settled_paise: unreceiptedTotalPaise,
          status: "legacy_settlement" as const,
          description:
            "Recorded historical fee settlements exist without linked receipt items. Receipt records are never fabricated.",
          settled_dues: settledDuesWithoutReceipt,
        }
      : undefined;

  const { feeBreakdown, feeSchedule, cancelledItems } = buildBillingPeriodSchedule(
    dues,
    paymentAllocationsByDue,
    todayStr,
    yearLabel
  );

  const paymentsList = receipts.map((r) => {
    const pmt = paymentDetailsMap.get(r.id);
    const mode = (pmt?.mode || (r as any).payment_mode || (r.source === "online" ? "online" : "cash")) as PaymentMode;
    return {
      id: r.id,
      receipt_no: r.receipt_no,
      receipt_date: r.receipt_date,
      total_paise: Number(r.total_paise || 0),
      payment_mode: mode,
      status: (r.status || "active") as "active" | "cancelled" | "bounced",
      reference_no: pmt?.reference_no || pmt?.instrument_no || undefined,
      cancelled_at: r.cancelled_at || null,
      cancel_reason: r.cancel_reason || null,
      collected_by_name: (r as any).collected_by_name || "Accounts Office",
      remarks: r.remarks || "",
      receipt_record: r,
      allocations: allocationsByReceipt.get(r.id) || [],
    };
  });

  const advanceCreditsList = creditsListRaw.map((c: any) => ({
    id: c.id,
    amount_paise: Number(c.amount_paise || 0),
    remaining_paise: Number(c.remaining_paise || 0),
    receipt_no: c.source_receipt_id ? receiptMap.get(c.source_receipt_id)?.receipt_no : undefined,
    date: c.created_at ? c.created_at.split("T")[0] : todayStr,
    note: c.notes || c.note || "Advance Credit Balance",
  }));

  const netAssessed = Number(rpcMetrics.net_assessed_paise || 0);
  const closingBalance = Number(rpcMetrics.closing_balance_paise || 0);
  const overdueBalance = Number(rpcMetrics.overdue_balance_paise || 0);
  const totalPayments = Number(rpcMetrics.total_payments_paise || 0);
  const advCreditsPaise = Number(rpcMetrics.advance_credits_paise || 0);
  const netPending = Number(rpcMetrics.net_payable_after_credits_paise ?? Math.max(0, closingBalance - advCreditsPaise));

  let studentFeeStatus: StudentFeeStatus = "no_dues";
  if (Number(rpcMetrics.total_charges_paise || 0) === 0 && netAssessed === 0) studentFeeStatus = "no_dues";
  else if (closingBalance === 0 || netPending === 0) studentFeeStatus = "fully_paid";
  else if (Math.max(0, overdueBalance - advCreditsPaise) > 0) studentFeeStatus = "overdue";
  else if (totalPayments > 0) studentFeeStatus = "partially_paid";
  else if (rpcMetrics.oldest_unpaid_due_date && rpcMetrics.oldest_unpaid_due_date >= todayStr) studentFeeStatus = "upcoming";
  else studentFeeStatus = "pending";

  const hasTransportDues = dues.some((d) => d.status !== "cancelled" && d.source === "transport");
  const effectiveStudent: StudentFeeSummary = {
    student_id: studentRow.id,
    student_name: `${studentRow.first_name || ""} ${studentRow.last_name || ""}`.trim() || "Student",
    admission_no: studentRow.admission_no || "—",
    avatar_url: studentRow.photo_path || undefined,
    gender: studentRow.gender || undefined,
    student_status: studentRow.status || "active",
    is_rte: Boolean(studentRow.is_rte),
    class_id: classId,
    class_name: className,
    section_id: sectionId,
    section_name: sectionName,
    academic_year_id: effectiveAyId || "",
    academic_year_name: yearLabel,
    applicable_fee_structure_name: structureName,
    has_fee_structure: Boolean(structureName),
    is_transport_only: !structureName && hasTransportDues,
    parent_name: parentName,
    parent_phone: parentPhone,
    parent_relation: parentRelation,
    has_transport: hasTransportDues,
    total_billed_paise: Number(rpcMetrics.total_charges_paise || 0),
    total_charges_paise: Number(rpcMetrics.total_charges_paise || 0),
    total_applicable_paise: netAssessed,
    total_concession_paise: Number(rpcMetrics.total_concessions_paise || 0),
    total_paid_paise: totalPayments,
    total_pending_paise: closingBalance,
    total_overdue_paise: overdueBalance,
    advance_credit_paise: advCreditsPaise,
    net_pending_paise: netPending,
    next_due_date: rpcMetrics.oldest_unpaid_due_date || null,
    overdue_days: Number(rpcMetrics.overdue_days || 0),
    fee_status: studentFeeStatus,
    total_invoices_count: dues.filter((d) => d.status !== "cancelled").length,
  };

  const { invoices } = buildStudentInvoicesFromDues(dues, effectiveStudent, schoolId, todayStr);

  // Additional details (if requested eagerly by legacy callers)
  let transactions: LedgerTransactionItem[] = [];
  let concessionsList: StudentLedgerDetails["concessions"] = [];
  let refundsList: StudentRefundRecord[] = [];
  let transportDetails: StudentLedgerDetails["transport_details"] = { has_transport: hasTransportDues };

  if (includeAdditional && additionalRes) {
    transactions = buildLedgerTransactions(
      additionalRes.ledgerEntries,
      dues,
      receipts,
      dueMap,
      receiptMap,
      paymentDetailsMap,
      allocationsByReceipt,
      settledDuesWithoutReceipt,
      yearLabel,
      todayStr
    );
    concessionsList = buildConcessionsList(additionalRes.studentConcessions, dues, yearLabel);
    refundsList = additionalRes.refunds;
    transportDetails = buildTransportDetails(additionalRes.transportAssignment, dues);
    effectiveStudent.has_transport = transportDetails.has_transport;
    effectiveStudent.transport_route = transportDetails.route_name;
    effectiveStudent.transport_stop = transportDetails.stop_name;
  }

  const result: StudentLedgerDetails = {
    student: effectiveStudent,
    metrics: {
      opening_balance_paise: Number(rpcMetrics.opening_balance_paise || 0),
      total_charges_paise: Number(rpcMetrics.total_charges_paise || 0),
      total_concessions_paise: Number(rpcMetrics.total_concessions_paise || 0),
      net_assessed_paise: netAssessed,
      total_payments_paise: totalPayments,
      total_receipts_paise: Number(rpcMetrics.total_receipts_paise || 0),
      receipt_count: Number(rpcMetrics.receipt_count || 0),
      receipt_allocated_paise: Number(rpcMetrics.receipt_allocated_paise || 0),
      unreceipted_settlement_paise: Number(rpcMetrics.unreceipted_settlement_paise ?? unreceiptedTotalPaise),
      total_refunds_paise: Number(rpcMetrics.total_refunds_paise || 0),
      closing_balance_paise: closingBalance,
      overdue_balance_paise: overdueBalance,
      due_today_balance_paise: Number(rpcMetrics.due_today_balance_paise || 0),
      upcoming_balance_paise: Number(rpcMetrics.upcoming_balance_paise || 0),
      advance_credits_paise: advCreditsPaise,
      net_payable_after_credits_paise: netPending,
      oldest_unpaid_due_date: rpcMetrics.oldest_unpaid_due_date || null,
      next_upcoming_due_date: rpcMetrics.next_upcoming_due_date || null,
      overdue_days: Number(rpcMetrics.overdue_days || 0),
      as_of_date: rpcMetrics.as_of_date || todayStr,
    },
    transactions,
    fee_breakdown: feeBreakdown,
    fee_schedule: feeSchedule,
    dues,
    receipts,
    invoices,
    payments: paymentsList,
    concessions: concessionsList,
    transport_details: transportDetails,
    advance_credits: advanceCreditsList,
    advanceCredits: advanceCreditsList,
    refunds: refundsList,
    cancelled_items: cancelledItems,
    academic_years: meta.academicYears.map((y) => ({ id: y.id, label: y.label, is_current: y.is_current })),
    additional_loaded: includeAdditional,
    unreceipted_settlement: unreceiptedSettlement,
  };

  studentDetailsCache.set(cacheKey, { expiresAt: Date.now() + STUDENT_CACHE_TTL_MS, value: result });
  return result;
}

async function fetchSupabaseAdditionalRaw(schoolId: string, studentId: string, academicYearId?: string) {
  let concQuery = supabase
    .from("student_concessions")
    .select("*, concession_rules!student_concessions_rule_id_fkey(id, name, basis, type, value)")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  if (academicYearId) concQuery = concQuery.eq("academic_year_id", academicYearId);

  let refundsQuery = supabase
    .from("fee_refunds")
    .select("*")
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  if (academicYearId) refundsQuery = refundsQuery.eq("academic_year_id", academicYearId);

  const transQuery = supabase
    .from("transport_assignments")
    .select(
      "id, route_id, pickup_stop_id, drop_stop_id, service_type, effective_from, effective_to, monthly_fee_paise, status, transport_routes!transport_assignments_route_id_fkey(id, name, code), pickup_stop:route_stops!transport_assignments_pickup_stop_id_fkey(id, name, landmark, monthly_fee_paise)"
    )
    .eq("school_id", schoolId)
    .eq("student_id", studentId)
    .eq("status", "active")
    .order("effective_from", { ascending: false })
    .limit(1);

  const [ledgerRes, concRes, refundsRes, transRes] = await Promise.all([
    getLedger(schoolId, studentId, academicYearId),
    concQuery,
    refundsQuery,
    transQuery,
  ]);

  if (concRes.error) throw new Error(concRes.error.message || "Failed to load student concessions");
  if (refundsRes.error) throw new Error(refundsRes.error.message || "Failed to load fee refunds");
  if (transRes.error) throw new Error(transRes.error.message || "Failed to load transport assignment");

  return {
    ledgerEntries: ledgerRes.entries || [],
    studentConcessions: concRes.data || [],
    refunds: (refundsRes.data || []) as StudentRefundRecord[],
    transportAssignment: (transRes.data || [])[0] || null,
  };
}

function buildConcessionsList(
  studentConcessions: any[],
  dues: any[],
  defaultYearLabel: string
): StudentLedgerDetails["concessions"] {
  const list: StudentLedgerDetails["concessions"] = [];
  const totalDueConcession = dues
    .filter((d) => d.status !== "cancelled")
    .reduce((s, d) => s + Number(d.concession_paise || 0), 0);

  for (const sc of studentConcessions) {
    const rule = sc.concession_rules || {};
    list.push({
      id: sc.id,
      rule_name: rule.name || sc.rule_name || (sc.concession_type === "rte" ? "RTE Concession" : "Approved Fee Concession"),
      basis: rule.basis || sc.basis || sc.concession_type || "custom",
      type: (sc.type || rule.type || "fixed") as "percent" | "fixed",
      value: Number(sc.value ?? rule.value ?? 0),
      reason: sc.reason || sc.notes || "Approved concession",
      status: sc.status || "approved",
      applied_amount_paise: totalDueConcession,
    });
  }

  // Fallback for dues carrying direct concessions/RTE waivers without a separate student_concessions record
  if (list.length === 0) {
    for (const d of dues) {
      if (d.status !== "cancelled" && Number(d.concession_paise || 0) > 0) {
        const meta = buildDueDisplayDescription(d, d.academic_years?.label || defaultYearLabel);
        const isRte = Boolean(d.fee_heads?.rte_waivable || d.status === "waived");
        list.push({
          id: `conc-${d.id}`,
          rule_name: isRte ? `${meta.description} (RTE Waiver)` : `${meta.description} Concession`,
          basis: isRte ? "rte" : "standard",
          type: "fixed",
          value: Number(d.concession_paise || 0) / 100,
          reason: isRte ? "RTE Fee Waiver" : "Applied Fee Concession",
          status: d.status || "active",
          applied_amount_paise: Number(d.concession_paise || 0),
        });
      }
    }
  }

  return list;
}

function buildTransportDetails(assignment: any, dues: any[]): StudentAdditionalFinancialDetails["transport_details"] {
  const transDues = dues.filter((d) => d.status !== "cancelled" && (d.source === "transport" || d.fee_heads?.code === "transport_fee"));
  const totalBilled = transDues.reduce((s, d) => s + Number(d.gross_paise || d.net_paise || 0), 0);
  const totalPaid = transDues.reduce((s, d) => s + Number(d.paid_paise || 0), 0);
  const totalPending = transDues.reduce((s, d) => s + Number(d.balance_paise || 0), 0);

  if (!assignment && transDues.length === 0) {
    return { has_transport: false };
  }

  return {
    has_transport: Boolean(assignment),
    route_name: assignment?.transport_routes?.name || undefined,
    stop_name: assignment?.pickup_stop?.name || undefined,
    service_type: assignment?.service_type || undefined,
    effective_from: assignment?.effective_from || null,
    effective_to: assignment?.effective_to || null,
    status: assignment?.status || (transDues.length > 0 ? "billed_only" : undefined),
    monthly_fee_paise:
      assignment?.monthly_fee_paise ??
      assignment?.pickup_stop?.monthly_fee_paise ??
      (transDues[0]?.gross_paise ?? undefined),
    total_billed_paise: totalBilled,
    total_paid_paise: totalPaid,
    total_pending_paise: totalPending,
  };
}

/**
 * Lazy loader for Additional Financial Details (collapsed section in Student Fee Management).
 * Fetches `fee_ledger`, `student_concessions`, `fee_refunds`, and `transport_assignments` only when requested.
 */
export async function getStudentAdditionalFinancialDetails(
  schoolId: string,
  studentId: string,
  existingLedger: StudentLedgerDetails,
  academicYearId?: string
): Promise<StudentAdditionalFinancialDetails> {
  const todayStr = getTodayIST();
  const dues = existingLedger.dues || [];
  const receipts = existingLedger.receipts || [];
  const yearLabel = existingLedger.student.academic_year_name || "Academic Year";

  const dueMap = new Map<string, any>(dues.map((d) => [d.id, d]));
  const receiptMap = new Map<string, any>(receipts.map((r) => [r.id, r]));
  const paymentDetailsMap = new Map<string, any>();
  const allocationsByReceipt = new Map<string, Array<{ due_id: string; due_description: string; amount_paise: number; billing_period: string }>>();

  for (const r of receipts) {
    const pmts = (r as any).fee_payments || [];
    if (pmts.length > 0) paymentDetailsMap.set(r.id, pmts[0]);
  }
  for (const p of existingLedger.payments) {
    if (p.allocations) allocationsByReceipt.set(p.id, p.allocations);
  }

  const settledDuesWithoutReceipt = existingLedger.unreceipted_settlement?.settled_dues || [];

  if (!isSupabaseConfigured) {
    const { entries: localLedgerEntries } = await getLedger(schoolId, studentId, academicYearId);
    const localConc = lsGet<any>(`myzkool_student_concessions_${schoolId}`).filter((c) => c.student_id === studentId);
    const localTrans = lsGet<any>(`myzkool_transport_assignments_${schoolId}`).find((t) => t.student_id === studentId && t.status === "active") || null;
    const localRefunds = lsGet<any>(`myzkool_fee_refunds_${schoolId}`).filter((rf) => rf.student_id === studentId);

    return {
      transactions: buildLedgerTransactions(
        localLedgerEntries || [],
        dues,
        receipts,
        dueMap,
        receiptMap,
        paymentDetailsMap,
        allocationsByReceipt,
        settledDuesWithoutReceipt,
        yearLabel,
        todayStr
      ),
      concessions: buildConcessionsList(localConc, dues, yearLabel),
      transport_details: buildTransportDetails(localTrans, dues),
      advance_credits: existingLedger.advance_credits || [],
      refunds: localRefunds,
      cancelled_items: existingLedger.cancelled_items || [],
    };
  }

  const effectiveAyId = academicYearId || existingLedger.student.academic_year_id || undefined;
  const raw = await fetchSupabaseAdditionalRaw(schoolId, studentId, effectiveAyId);

  return {
    transactions: buildLedgerTransactions(
      raw.ledgerEntries,
      dues,
      receipts,
      dueMap,
      receiptMap,
      paymentDetailsMap,
      allocationsByReceipt,
      settledDuesWithoutReceipt,
      yearLabel,
      todayStr
    ),
    concessions: buildConcessionsList(raw.studentConcessions, dues, yearLabel),
    transport_details: buildTransportDetails(raw.transportAssignment, dues),
    advance_credits: existingLedger.advance_credits || [],
    refunds: raw.refunds,
    cancelled_items: existingLedger.cancelled_items || [],
  };
}

// Offline Node Test Implementation for getStudentLedgerDetails
async function buildLocalStudentLedgerDetails(
  schoolId: string,
  studentId: string,
  academicYearId?: string,
  includeAdditional = true
): Promise<StudentLedgerDetails | null> {
  const todayStr = getTodayIST();
  const listResp = await getStudentFeeSummaries(schoolId, { academic_year_id: academicYearId });
  const student =
    listResp.allFilteredStudents.find((s) => s.student_id === studentId) ||
    listResp.students.find((s) => s.student_id === studentId);
  if (!student) return null;

  const rawDues = lsGet<StudentDue>(LEDGER_DUES_KEY(schoolId)).filter(
    (d) => d.student_id === studentId && (!academicYearId || !d.academic_year_id || d.academic_year_id === academicYearId)
  );
  const cachedHeads = lsGet<any>(`myzkool_fee_heads_${schoolId}`);
  const cachedTerms = lsGet<any>(`myzkool_fee_terms_${schoolId}`);
  const cachedYears = lsGet<any>(`myzkool_academic_years_${schoolId}`);
  const headMap = new Map<string, any>(cachedHeads.map((h: any) => [h.id, h]));
  const termMap = new Map<string, any>(cachedTerms.map((t: any) => [t.id, t]));
  const yearMap = new Map<string, any>(cachedYears.map((y: any) => [y.id, y]));

  const dues = rawDues.map((d: any) => ({
    ...d,
    fee_heads: headMap.get(d.fee_head_id) || {},
    fee_terms: termMap.get(d.term_id) || {},
    academic_years: yearMap.get(d.academic_year_id) || {},
  }));

  const receipts = lsGet<FeeReceipt>(LEDGER_RECEIPTS_KEY(schoolId)).filter(
    (r) => r.student_id === studentId && (!academicYearId || !r.academic_year_id || r.academic_year_id === academicYearId)
  );
  const localReceiptItems = lsGet<any>(`myzkool_fee_receipt_items_${schoolId}`);
  const localPayments = lsGet<any>(LEDGER_PAYMENTS_KEY(schoolId));
  const studentCredits = lsGet<any>(`myzkool_fee_credits_${schoolId}`).filter(
    (c) => c.student_id === studentId && (!academicYearId || !c.academic_year_id || c.academic_year_id === academicYearId)
  );

  const paymentDetailsMap = new Map<string, any>();
  for (const lp of localPayments) {
    if (lp.receipt_id) paymentDetailsMap.set(lp.receipt_id, lp);
  }
  const itemsByReceiptId = new Map<string, any[]>();
  for (const it of localReceiptItems) {
    if (!itemsByReceiptId.has(it.receipt_id)) itemsByReceiptId.set(it.receipt_id, []);
    itemsByReceiptId.get(it.receipt_id)!.push(it);
  }
  for (const r of receipts) {
    if (!(r as any).fee_receipt_items || (r as any).fee_receipt_items.length === 0) {
      (r as any).fee_receipt_items = itemsByReceiptId.get(r.id) || [];
    }
  }

  const dueMap = new Map<string, any>(dues.map((d) => [d.id, d]));
  const receiptMap = new Map<string, FeeReceipt>(receipts.map((r) => [r.id, r]));
  const paymentAllocationsByDue = new Map<string, Array<{ receipt_no: string; receipt_date: string; amount_paise: number; payment_mode?: string }>>();
  const allocationsByReceipt = new Map<string, Array<{ due_id: string; due_description: string; amount_paise: number; billing_period: string }>>();

  for (const r of receipts) {
    const pmt = paymentDetailsMap.get(r.id);
    const mode = (pmt?.mode || (r as any).payment_mode || (r.source === "online" ? "Online" : "Cash")).toUpperCase();
    for (const it of (r as any).fee_receipt_items || []) {
      if (!it.due_id) continue;
      if (r.status === "active") {
        if (!paymentAllocationsByDue.has(it.due_id)) paymentAllocationsByDue.set(it.due_id, []);
        paymentAllocationsByDue.get(it.due_id)!.push({
          receipt_no: r.receipt_no,
          receipt_date: r.receipt_date,
          amount_paise: Number(it.amount_paise || 0),
          payment_mode: mode,
        });
      }
      const linkedDue = dueMap.get(it.due_id);
      const dueMeta = linkedDue
        ? buildDueDisplayDescription(linkedDue, linkedDue.academic_years?.label || student.academic_year_name || "2026–2027")
        : { description: "Fee Payment", billingPeriod: student.academic_year_name || "2026–2027" };
      if (!allocationsByReceipt.has(r.id)) allocationsByReceipt.set(r.id, []);
      allocationsByReceipt.get(r.id)!.push({
        due_id: it.due_id,
        due_description: dueMeta.description,
        amount_paise: Number(it.amount_paise || 0),
        billing_period: dueMeta.billingPeriod,
      });
    }
  }

  const settledDuesWithoutReceipt: Array<{ due_id: string; due_description: string; paid_paise: number; billing_period: string }> = [];
  for (const d of dues) {
    if (d.status === "cancelled") continue;
    const duePaid = Number(d.paid_paise || 0);
    if (duePaid > 0) {
      const allocSum = (paymentAllocationsByDue.get(d.id) || []).reduce((s, a) => s + a.amount_paise, 0);
      const unbacked = Math.max(0, duePaid - allocSum);
      if (unbacked > 0) {
        const dueMeta = buildDueDisplayDescription(d, d.academic_years?.label || student.academic_year_name || "2026–2027");
        settledDuesWithoutReceipt.push({
          due_id: d.id,
          due_description: dueMeta.description,
          paid_paise: unbacked,
          billing_period: dueMeta.billingPeriod,
        });
      }
    }
  }

  const unreceiptedTotal = settledDuesWithoutReceipt.reduce((s, x) => s + x.paid_paise, 0);
  const unreceiptedSettlement =
    unreceiptedTotal > 0
      ? {
          total_settled_paise: unreceiptedTotal,
          status: "legacy_settlement" as const,
          description: "Recorded historical fee settlements without linked receipt records.",
          settled_dues: settledDuesWithoutReceipt,
        }
      : undefined;

  const yearLabel = student.academic_year_name || "2026–2027";
  const { feeBreakdown, feeSchedule, cancelledItems } = buildBillingPeriodSchedule(
    dues,
    paymentAllocationsByDue,
    todayStr,
    yearLabel
  );

  const activeDues = dues.filter((d) => d.status !== "cancelled");
  const carryForwardDues = activeDues.filter((d) => d.source === "carry_forward");
  const rawStudentObj = lsGet<any>(LEDGER_STUDENTS_KEY(schoolId)).find((s) => s.id === studentId) || {};
  const studentPrevBal = Math.max(0, Number(rawStudentObj.previous_year_balance_paise || 0));
  const openingBalancePaise =
    carryForwardDues.length > 0
      ? carryForwardDues.reduce((s, d) => s + Number(d.net_paise ?? d.gross_paise ?? 0), 0)
      : studentPrevBal;
  const unbookedPrevBal = carryForwardDues.length > 0 ? 0 : studentPrevBal;

  const totalCharges =
    activeDues.reduce((s, d) => s + Number(d.gross_paise ?? (Number(d.net_paise || 0) + Number(d.concession_paise || 0))), 0) +
    unbookedPrevBal;
  const totalConcessions = activeDues.reduce((s, d) => s + Number(d.concession_paise || 0), 0);
  const netAssessed = Math.max(0, totalCharges - totalConcessions);
  const totalPayments = activeDues.reduce((s, d) => s + Number(d.paid_paise || 0), 0);
  const closingBalance = Math.max(0, netAssessed - totalPayments);

  let overdueSum = 0;
  let dueTodaySum = 0;
  let upcomingSum = 0;
  let oldestUnpaidDue: string | null = null;
  let nextUpcomingDue: string | null = null;
  let earliestOverdue: string | null = null;

  for (const d of activeDues) {
    if (d.status === "waived" || d.status === "carried_forward") continue;
    const net = Number(d.net_paise !== undefined ? d.net_paise : Math.max(0, Number(d.gross_paise || 0) - Number(d.concession_paise || 0)));
    const bal = Math.max(0, net - Number(d.paid_paise || 0));
    if (bal > 0 && d.due_date) {
      if (d.due_date < todayStr) {
        overdueSum += bal;
        if (!earliestOverdue || d.due_date < earliestOverdue) earliestOverdue = d.due_date;
      } else if (d.due_date === todayStr) {
        dueTodaySum += bal;
      } else {
        upcomingSum += bal;
      }
      if (!oldestUnpaidDue || d.due_date < oldestUnpaidDue) oldestUnpaidDue = d.due_date;
      if (d.due_date >= todayStr && (!nextUpcomingDue || d.due_date < nextUpcomingDue)) nextUpcomingDue = d.due_date;
    }
  }

  const overdueBalance = Math.max(0, Math.min(closingBalance, overdueSum));
  const dueTodayBalance = Math.max(0, Math.min(closingBalance, dueTodaySum));
  const upcomingBalance = Math.max(0, Math.min(closingBalance, upcomingSum));
  const advanceCreditPaise = studentCredits.reduce((s: number, c: any) => s + Number(c.remaining_paise || 0), 0);

  const activeReceipts = receipts.filter((r) => r.status === "active");
  const totalReceiptsPaise = activeReceipts.reduce((s, r) => s + Number(r.total_paise || 0), 0);
  const receiptAllocatedPaise = activeReceipts.reduce(
    (s, r) => s + ((r as any).fee_receipt_items || []).reduce((ss: number, it: any) => ss + Number(it.amount_paise || 0), 0),
    0
  );

  const localRefunds = lsGet<any>(`myzkool_fee_refunds_${schoolId}`).filter((rf) => rf.student_id === studentId);
  const paidRefundsPaise = localRefunds.filter((rf) => rf.status === "paid").reduce((s, rf) => s + Number(rf.amount_paise || 0), 0);

  const { invoices } = buildStudentInvoicesFromDues(dues, student, schoolId, todayStr);
  const paymentsList = receipts.map((r) => {
    const pmt = paymentDetailsMap.get(r.id);
    const mode = (pmt?.mode || (r as any).payment_mode || (r.source === "online" ? "online" : "cash")) as PaymentMode;
    return {
      id: r.id,
      receipt_no: r.receipt_no,
      receipt_date: r.receipt_date,
      total_paise: Number(r.total_paise || 0),
      payment_mode: mode,
      status: (r.status || "active") as "active" | "cancelled" | "bounced",
      reference_no: pmt?.reference_no || pmt?.instrument_no || undefined,
      cancelled_at: r.cancelled_at || null,
      cancel_reason: r.cancel_reason || null,
      collected_by_name: (r as any).collected_by_name || "Accounts Office",
      remarks: r.remarks || "",
      receipt_record: r,
      allocations: allocationsByReceipt.get(r.id) || [],
    };
  });

  const advanceCreditsList = studentCredits.map((c: any) => ({
    id: c.id,
    amount_paise: Number(c.amount_paise || 0),
    remaining_paise: Number(c.remaining_paise || 0),
    receipt_no: c.source_receipt_id ? receiptMap.get(c.source_receipt_id)?.receipt_no : undefined,
    date: c.created_at ? c.created_at.split("T")[0] : todayStr,
    note: c.notes || c.note || "Advance Credit Balance",
  }));

  const localLedgerEntries = includeAdditional ? (await getLedger(schoolId, studentId, academicYearId)).entries : [];
  const localConcessions = includeAdditional
    ? buildConcessionsList(
        lsGet<any>(`myzkool_student_concessions_${schoolId}`).filter((c) => c.student_id === studentId),
        dues,
        yearLabel
      )
    : [];
  const localTransportAssign = lsGet<any>(`myzkool_transport_assignments_${schoolId}`).find(
    (t) => t.student_id === studentId && t.status === "active"
  );
  const transportDetails = buildTransportDetails(localTransportAssign, dues);

  let overdueDays = 0;
  if (earliestOverdue) {
    overdueDays = Math.max(0, Math.floor((new Date(todayStr).getTime() - new Date(earliestOverdue).getTime()) / (1000 * 60 * 60 * 24)));
  }

  return {
    student: {
      ...student,
      total_billed_paise: totalCharges,
      total_charges_paise: totalCharges,
      total_concession_paise: totalConcessions,
      total_applicable_paise: netAssessed,
      total_paid_paise: totalPayments,
      total_pending_paise: closingBalance,
      total_overdue_paise: overdueBalance,
      advance_credit_paise: advanceCreditPaise,
      net_pending_paise: Math.max(0, closingBalance - advanceCreditPaise),
    },
    metrics: {
      opening_balance_paise: openingBalancePaise,
      total_charges_paise: totalCharges,
      total_concessions_paise: totalConcessions,
      net_assessed_paise: netAssessed,
      total_payments_paise: totalPayments,
      total_receipts_paise: totalReceiptsPaise,
      receipt_count: activeReceipts.length,
      receipt_allocated_paise: receiptAllocatedPaise,
      unreceipted_settlement_paise: Math.max(0, totalPayments - receiptAllocatedPaise),
      total_refunds_paise: paidRefundsPaise,
      closing_balance_paise: closingBalance,
      overdue_balance_paise: overdueBalance,
      due_today_balance_paise: dueTodayBalance,
      upcoming_balance_paise: upcomingBalance,
      advance_credits_paise: advanceCreditPaise,
      net_payable_after_credits_paise: Math.max(0, closingBalance - advanceCreditPaise),
      oldest_unpaid_due_date: oldestUnpaidDue,
      next_upcoming_due_date: nextUpcomingDue,
      overdue_days: overdueDays,
      as_of_date: todayStr,
    },
    transactions: includeAdditional
      ? buildLedgerTransactions(
          localLedgerEntries || [],
          dues,
          receipts,
          dueMap,
          receiptMap,
          paymentDetailsMap,
          allocationsByReceipt,
          settledDuesWithoutReceipt,
          yearLabel,
          todayStr
        )
      : [],
    fee_breakdown: feeBreakdown,
    fee_schedule: feeSchedule,
    dues,
    receipts,
    invoices,
    payments: paymentsList,
    concessions: localConcessions,
    transport_details: transportDetails,
    advance_credits: advanceCreditsList,
    advanceCredits: advanceCreditsList,
    refunds: localRefunds,
    cancelled_items: cancelledItems,
    academic_years: cachedYears.map((y: any) => ({ id: y.id, label: y.label || y.name || "Academic Year", is_current: Boolean(y.is_current) })),
    additional_loaded: includeAdditional,
    unreceipted_settlement: unreceiptedSettlement,
  };
}

// ─── 3. Printable Ledger HTML Statement Generator ─────────────────────────────

export function generateStudentLedgerHTML(
  ledger: StudentLedgerDetails,
  schoolName: string
): string {
  const { student, metrics, transactions } = ledger;
  const feeBreakdown = ledger.fee_breakdown || [];
  const netAssessed = metrics.net_assessed_paise ?? Math.max(0, metrics.total_charges_paise - metrics.total_concessions_paise);

  const breakdownRows = feeBreakdown
    .map(
      (b) => `
    <tr style="border-bottom: 1px solid #e2e8f0;">
      <td style="padding: 8px 10px; font-size: 11px; font-weight: 600; color: #0f172a;">${b.description}</td>
      <td style="padding: 8px 10px; font-size: 11px; color: #475569;">${b.billing_period}</td>
      <td style="padding: 8px 10px; font-size: 11px; text-align: right; font-weight: 600; color: #0f172a;">${formatPaise(b.original_amount_paise)}</td>
      <td style="padding: 8px 10px; font-size: 11px; text-align: right; font-weight: 600; color: #15803d;">${b.paid_paise > 0 ? formatPaise(b.paid_paise) : "—"}</td>
      <td style="padding: 8px 10px; font-size: 11px; text-align: right; font-weight: 600; color: #0284c7;">${b.waived_paise > 0 ? formatPaise(b.waived_paise) : "—"}</td>
      <td style="padding: 8px 10px; font-size: 11px; text-align: right; font-weight: 700; color: ${b.pending_paise > 0 ? "#b91c1c" : "#15803d"};">${formatPaise(b.pending_paise)}</td>
      <td style="padding: 8px 10px; font-size: 11px; color: #475569; white-space: nowrap;">${b.due_date || "—"}</td>
      <td style="padding: 8px 10px; font-size: 11px; text-align: center; white-space: nowrap;">${b.status}</td>
    </tr>`
    )
    .join("");

  const rows = transactions
    .map(
      (tx) => `
    <tr style="border-bottom: 1px solid #e2e8f0;">
      <td style="padding: 8px 10px; font-size: 11px; white-space: nowrap;">${tx.date}</td>
      <td style="padding: 8px 10px; font-size: 11px; font-family: monospace; color: #475569;">${tx.ref_no}</td>
      <td style="padding: 8px 10px; font-size: 11px; font-weight: 600; color: #0f172a;">${tx.description}</td>
      <td style="padding: 8px 10px; font-size: 11px; color: #475569;">${tx.period || "—"}</td>
      <td style="padding: 8px 10px; font-size: 11px; text-align: right; color: #0f172a;">${tx.debit_paise > 0 ? formatPaise(tx.debit_paise) : "—"}</td>
      <td style="padding: 8px 10px; font-size: 11px; text-align: right; color: #15803d;">${tx.credit_paise > 0 ? formatPaise(tx.credit_paise) : "—"}</td>
      <td style="padding: 8px 10px; font-size: 11px; text-align: right; font-weight: 700;">${formatPaise(tx.running_balance_paise)}</td>
    </tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Fee Statement — ${student.student_name}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 32px; background: #fff; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #2563eb; padding-bottom: 16px; margin-bottom: 24px; }
    .school-name { font-size: 20px; font-weight: 800; color: #1e3a8a; }
    .doc-title { font-size: 13px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.05em; margin-top: 4px; }
    .summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
    .kpi-card { background: #f8fafc; border: 1px solid #e2e8f0; padding: 12px; border-radius: 8px; }
    .kpi-label { font-size: 11px; font-weight: 600; color: #64748b; }
    .kpi-val { font-size: 16px; font-weight: 700; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
    th { background: #f1f5f9; padding: 8px 10px; text-align: left; font-size: 11px; font-weight: 700; color: #334155; border-bottom: 2px solid #cbd5e1; }
    .section-title { font-size: 13px; font-weight: 700; color: #1e293b; margin: 20px 0 8px; }
    .footer { margin-top: 28px; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; border-top: 1px solid #e2e8f0; padding-top: 12px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="school-name">${schoolName}</div>
      <div class="doc-title">STUDENT FEE LEDGER (${student.academic_year_name || "Academic Session"})</div>
    </div>
    <div style="text-align: right; font-size: 12px; color: #475569;">
      <div>Generated: <strong>${getTodayIST()}</strong></div>
      <div>Admission No: <strong>${student.admission_no}</strong></div>
    </div>
  </div>

  <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 18px; display: flex; justify-content: space-between; font-size: 12px;">
    <div><strong>Student:</strong> ${student.student_name} &bull; <strong>Class:</strong> ${student.class_name}${student.section_name ? ` - ${student.section_name}` : ""}</div>
    <div><strong>Guardian:</strong> ${student.parent_name} (${student.parent_phone})</div>
  </div>

  <div class="summary-grid">
    <div class="kpi-card"><div class="kpi-label">Total Fees</div><div class="kpi-val">${formatPaise(netAssessed)}</div></div>
    <div class="kpi-card"><div class="kpi-label">Paid</div><div class="kpi-val" style="color: #15803d;">${formatPaise(metrics.total_payments_paise)}</div></div>
    <div class="kpi-card"><div class="kpi-label">Outstanding</div><div class="kpi-val">${formatPaise(metrics.closing_balance_paise)}</div></div>
    <div class="kpi-card"><div class="kpi-label">Overdue</div><div class="kpi-val" style="color: ${metrics.overdue_balance_paise > 0 ? "#b91c1c" : "#0f172a"};">${formatPaise(metrics.overdue_balance_paise)}</div></div>
  </div>

  <div class="section-title">Fee Obligations, Concessions &amp; Pending Breakdown</div>
  <table>
    <thead>
      <tr>
        <th>Fee Particulars</th><th>Billing Period</th><th style="text-align: right;">Amount</th><th style="text-align: right;">Paid</th><th style="text-align: right;">Concession</th><th style="text-align: right;">Balance</th><th>Due Date</th><th style="text-align: center;">Status</th>
      </tr>
    </thead>
    <tbody>${breakdownRows || '<tr><td colspan="8" style="padding: 12px; text-align: center; color: #64748b;">No fee charges recorded.</td></tr>'}</tbody>
  </table>

  ${rows ? `<div class="section-title">Transaction History</div>
  <table>
    <thead><tr><th>Date</th><th>Reference</th><th>Description</th><th>Period</th><th style="text-align: right;">Charge</th><th style="text-align: right;">Credit</th><th style="text-align: right;">Running Balance</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>` : ""}

  <div class="footer">
    <div>Computer-generated fee statement issued by ${schoolName}.</div>
    <div>Accounts Department</div>
  </div>
</body>
</html>`;
}

// ─── 4. WhatsApp & CSV Exporters ──────────────────────────────────────────────

export function getWhatsAppFeeMessage(
  student: StudentFeeSummary,
  schoolName: string
): string {
  const pendingFormatted = formatPaise(student.total_pending_paise);
  const overdueFormatted = formatPaise(student.total_overdue_paise);
  const dueDateStr = student.next_due_date ? `Due Date: ${student.next_due_date}` : "All dues cleared to date.";

  let msg = `Dear ${student.parent_name},\n\n`;
  msg += `Fee summary from *${schoolName}* for *${student.student_name}* (${student.admission_no}, ${student.class_name}${student.section_name ? ` - ${student.section_name}` : ""}):\n\n`;
  msg += `Total Fees: ${formatPaise(student.total_applicable_paise)}\n`;
  msg += `Paid: ${formatPaise(student.total_paid_paise)}\n`;
  msg += `Outstanding Balance: ${pendingFormatted}\n`;
  if (student.total_overdue_paise > 0) msg += `Overdue: ${overdueFormatted}\n`;
  msg += `${dueDateStr}\n\nRegards,\n*${schoolName} Accounts Office*`;
  return encodeURIComponent(msg);
}

export function exportStudentFeeCSV(students: StudentFeeSummary[]): string {
  const headers = [
    "Admission No",
    "Student Name",
    "Class",
    "Section",
    "Fee Structure",
    "Parent Name",
    "Parent Phone",
    "Transport Enrolled",
    "Total Fees (Rs)",
    "Total Paid (Rs)",
    "Pending Balance (Rs)",
    "Overdue Amount (Rs)",
    "Next Due Date",
    "Fee Status",
  ];

  const rows = students.map((s) => [
    `"${s.admission_no}"`,
    `"${s.student_name}"`,
    `"${s.class_name}"`,
    `"${s.section_name}"`,
    `"${s.applicable_fee_structure_name || (s.has_transport ? "Transport Only" : "None")}"`,
    `"${s.parent_name}"`,
    `"${s.parent_phone}"`,
    s.has_transport ? "Yes" : "No",
    (s.total_applicable_paise / 100).toFixed(2),
    (s.total_paid_paise / 100).toFixed(2),
    (s.total_pending_paise / 100).toFixed(2),
    (s.total_overdue_paise / 100).toFixed(2),
    s.next_due_date || "—",
    s.fee_status.replace("_", " ").toUpperCase(),
  ]);

  return [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
}
