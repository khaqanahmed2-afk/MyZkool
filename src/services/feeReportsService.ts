/**
 * Fee Reports Service (Spec B5.11)
 * High-performance reporting and analytics engine for MyZkool Fee Reports.
 *
 * Provides real-time financial analytics, multi-dimensional filtering,
 * collection trends, payment method breakdown, class-wise performance,
 * outstanding dues aging, top defaulters, and recent transactions.
 *
 * Strict multi-tenant isolation, real-time database queries with local caching,
 * and high-fidelity CSV / Excel / PDF export capabilities.
 *
 * All financial amounts in integer paise.
 */

import { supabase, isSupabaseConfigured } from "../lib/supabase";
import { formatPaise, formatPaiseCompact } from "../lib/amountInWords";
import type { OutstandingReportRow, DayBookReportRow } from "../types/feeOperations";
import type { FeeReceipt, FeePayment, PaymentMode } from "../types/collection";
import type { StudentDue, FeeTerm, FeeHead } from "../types/fees";
import { computeAuthoritativeFinancialSummary, getTodayIST } from "./feeCalculationService";

function lsGet<T>(key: string): T[] {
  if (typeof localStorage === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
}

function lsSet<T>(key: string, data: T[]): void {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(key, JSON.stringify(data));
  }
}

// ─── Filter Interfaces ────────────────────────────────────────────────────────

export interface FeeReportFilters {
  academic_year_id?: string;
  date_range?: "apr_mar" | "all" | "today" | "this_week" | "this_month" | "this_quarter" | "this_year" | "custom";
  start_date?: string;
  end_date?: string;
  class_id?: string;
  section_id?: string;
  fee_category_id?: string;
  payment_method?: string;
  invoice_status?: string;
  concession_type?: string;
  aging_bucket?: string;
  search?: string;
}

// ─── Metrics and Data Structures ──────────────────────────────────────────────

export interface FinancialSummaryCards {
  total_billed_paise: number;
  total_net_billed_paise: number;
  invoices_generated_count: number;
  billed_trend_pct: number;

  total_collected_paise: number;
  total_allocated_paid_paise?: number;
  available_advance_credit_paise?: number;
  payments_received_count: number;
  collected_trend_pct: number;

  outstanding_dues_paise: number;
  gross_outstanding_paise?: number;
  overdue_paise?: number;
  invoices_pending_count: number;
  pending_students_count?: number;
  outstanding_trend_pct: number;

  total_discounts_paise: number;
  concessions_applied_count: number;
  discounts_trend_pct: number;

  collection_rate_pct: number;
  fee_settlement_rate_pct?: number;
  collection_rate_trend_pct: number;
}

export interface CollectionTrendPoint {
  label: string;
  key: string;
  billed_paise: number;
  collected_paise: number;
  outstanding_paise: number;
  collection_rate_pct: number;
}

export interface PaymentMethodBreakdown {
  method: string;
  label: string;
  amount_paise: number;
  count: number;
  percentage: number;
  color: string;
}

export interface ClassCollectionSummary {
  class_id: string;
  class_name: string;
  gross_billed_paise?: number;
  concession_paise?: number;
  total_billed_paise: number;
  collected_paise: number;
  actual_collected_paise?: number;
  outstanding_paise: number;
  overdue_paise?: number;
  collection_pct: number;
  students_with_dues_count: number;
  total_students_count: number;
}

export interface AgingBucketSummary {
  bucket: "not_due" | "1_30" | "31_60" | "61_90" | "90_plus";
  label: string;
  amount_paise: number;
  invoice_count: number;
  color: string;
}

export interface TopOutstandingStudent {
  student_id: string;
  student_name: string;
  admission_no: string;
  initials: string;
  class_name: string;
  section_name?: string;
  total_billed_paise: number;
  paid_amount_paise: number;
  balance_due_paise: number;
  due_date: string;
  status: "Overdue" | "Due Soon" | "Pending";
}

export interface RecentTransactionRow {
  receipt_id: string;
  receipt_no: string;
  date_time: string;
  iso_date: string;
  student_id: string;
  student_name: string;
  admission_no: string;
  invoice_ref: string;
  amount_paise: number;
  payment_method: string;
  status: "received" | "pending" | "failed" | "refunded";
}

export interface FeeReportsDashboardData {
  summary: FinancialSummaryCards;
  trends: CollectionTrendPoint[];
  trendGranularity: "daily" | "weekly" | "monthly";
  paymentMethods: PaymentMethodBreakdown[];
  totalCollectedForMethodsPaise: number;
  classSummaries: ClassCollectionSummary[];
  agingAnalysis: AgingBucketSummary[];
  topOutstandingStudents: TopOutstandingStudent[];
  allOutstandingStudents?: TopOutstandingStudent[];
  recentTransactions: RecentTransactionRow[];
  allFilteredTransactions?: RecentTransactionRow[];
  availableAcademicYears: Array<{ id: string; name: string; is_current: boolean }>;
  availableClasses: Array<{ id: string; name: string }>;
  availableSections: Array<{ id: string; name: string; class_id: string }>;
  availableFeeCategories: Array<{ id: string; name: string; code?: string }>;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function getInitials(name: string): string {
  if (!name) return "ST";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatDisplayDate(dateStr: string): string {
  if (!dateStr) return "—";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const day = String(d.getDate()).padStart(2, "0");
    const mon = months[d.getMonth()];
    const yr = d.getFullYear();
    return `${day} ${mon} ${yr}`;
  } catch {
    return dateStr;
  }
}

export function formatDateTime(isoString: string): string {
  if (!isoString) return "—";
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    const day = d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    const time = d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
    return `${day} ${time}`;
  } catch {
    return isoString;
  }
}

// ─── Main Reports Dashboard Query Engine ──────────────────────────────────────

export async function getFeeReportsDashboardData(
  schoolId: string,
  filters: FeeReportFilters = {},
  trendGranularity: "daily" | "weekly" | "monthly" = "monthly"
): Promise<FeeReportsDashboardData> {
  if (!schoolId) {
    throw new Error("schoolId is required to fetch fee reports.");
  }

  // Demo seeding removed in Phase 2A
  const todayStr = getTodayIST();

  // 1. Fetch raw data from Supabase or offline test store
  let dues: StudentDue[] = [];
  let receipts: FeeReceipt[] = [];
  let payments: FeePayment[] = [];
  let receiptItems: Array<{ receipt_id: string; due_id: string }> = [];
  let students: any[] = [];
  let enrollments: any[] = [];
  let classes: any[] = [];
  let sections: any[] = [];
  let academicYears: any[] = [];
  let feeHeads: FeeHead[] = [];
  let concessions: any[] = [];
  let feeCredits: any[] = [];

  if (isSupabaseConfigured) {
    const [
      duesRes,
      receiptsRes,
      paymentsRes,
      itemsRes,
      studentsRes,
      enrollmentsRes,
      classesRes,
      sectionsRes,
      yearsRes,
      headsRes,
      concessionsRes,
      creditsRes,
    ] = await Promise.all([
      supabase.from("student_dues").select("*").eq("school_id", schoolId),
      supabase.from("fee_receipts").select("*").eq("school_id", schoolId),
      supabase.from("fee_payments").select("*").eq("school_id", schoolId),
      supabase.from("fee_receipt_items").select("receipt_id, due_id").eq("school_id", schoolId),
      supabase.from("students").select("*").eq("school_id", schoolId).is("deleted_at", null),
      supabase
        .from("student_enrollments")
        .select("student_id, class_id, section_id, academic_year_id, status, created_at")
        .eq("school_id", schoolId)
        .in("status", ["active", "enrolled"])
        .order("created_at", { ascending: false }),
      supabase.from("classes").select("id, name, sort_order").eq("school_id", schoolId).order("sort_order", { ascending: true }).order("name", { ascending: true }),
      supabase.from("sections").select("id, name, class_id").eq("school_id", schoolId),
      supabase.from("academic_years").select("id, label, start_date, end_date, is_current").eq("school_id", schoolId).order("start_date", { ascending: false }),
      supabase.from("fee_heads").select("id, name, code").eq("school_id", schoolId),
      supabase.from("student_concessions").select("*").eq("school_id", schoolId),
      supabase.from("fee_credits").select("*").eq("school_id", schoolId),
    ]);

    if (duesRes.error) throw new Error(duesRes.error.message || "Failed to load fee dues for reports.");
    if (receiptsRes.error) throw new Error(receiptsRes.error.message || "Failed to load fee receipts for reports.");
    if (studentsRes.error) throw new Error(studentsRes.error.message || "Failed to load students for reports.");

    dues = (duesRes.data || []) as StudentDue[];
    receipts = (receiptsRes.data || []) as FeeReceipt[];
    payments = (paymentsRes.data || []) as FeePayment[];
    receiptItems = (itemsRes.data || []) as Array<{ receipt_id: string; due_id: string }>;
    students = studentsRes.data || [];
    enrollments = enrollmentsRes.data || [];
    classes = classesRes.data || [];
    sections = sectionsRes.data || [];
    academicYears = (yearsRes.data || []).map((y: any) => ({
      id: y.id,
      name: y.label || "Academic Year",
      label: y.label || "Academic Year",
      is_current: Boolean(y.is_current),
    }));
    feeHeads = (headsRes.data || []) as FeeHead[];
    concessions = concessionsRes.data || [];
    feeCredits = creditsRes.data || [];
  } else {
    dues = lsGet<StudentDue>(`myzkool_student_dues_${schoolId}`);
    receipts = lsGet<FeeReceipt>(`myzkool_fee_receipts_${schoolId}`);
    payments = lsGet<FeePayment>(`myzkool_fee_payments_${schoolId}`);
    receiptItems = lsGet<any>(`myzkool_fee_receipt_items_${schoolId}`);
    students = lsGet<any>(`myzkool_students_${schoolId}`).filter((s: any) => !s.deleted_at);
    enrollments = lsGet<any>(`myzkool_student_enrollments_${schoolId}`);
    classes = lsGet<any>(`myzkool_classes_${schoolId}`);
    sections = lsGet<any>(`myzkool_sections_${schoolId}`);
    const cachedYears = lsGet<any>(`myzkool_academic_years_${schoolId}`);
    academicYears = cachedYears.map((y: any) => ({
      id: y.id,
      name: y.label || y.name || "Academic Year",
      label: y.label || y.name || "Academic Year",
      is_current: Boolean(y.is_current),
    }));
    feeHeads = lsGet<FeeHead>(`myzkool_fee_heads_${schoolId}`);
    concessions = lsGet<any>(`myzkool_student_concessions_${schoolId}`);
    feeCredits = lsGet<any>(`myzkool_fee_credits_${schoolId}`);
  }

  const targetYearId = filters.academic_year_id || academicYears.find(y => y.is_current)?.id || academicYears[0]?.id;

  // Deduplicate student_enrollments for target academic year (falls back to any active enrollment & admission_class_id)
  const enrollmentMap = new Map<string, { class_id?: string; section_id?: string }>();
  const sortedEnrollments = [...enrollments].sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
  for (const e of sortedEnrollments) {
    if (e.status && e.status !== "active" && e.status !== "enrolled") continue;
    if (targetYearId && e.academic_year_id && e.academic_year_id !== targetYearId) continue;
    if (!enrollmentMap.has(e.student_id)) {
      enrollmentMap.set(e.student_id, { class_id: e.class_id, section_id: e.section_id });
    }
  }
  for (const e of sortedEnrollments) {
    if (e.status && e.status !== "active" && e.status !== "enrolled") continue;
    if (!enrollmentMap.has(e.student_id)) {
      enrollmentMap.set(e.student_id, { class_id: e.class_id, section_id: e.section_id });
    }
  }

  // Enrich students with resolved class_id and section_id so all downstream class filters & summaries work reliably
  const resolvedStudents = students.map((s) => {
    const enr = enrollmentMap.get(s.id);
    return {
      ...s,
      class_id: enr?.class_id || s.class_id || s.admission_class_id,
      section_id: enr?.section_id || s.section_id,
    };
  });

  // Scope advance credits to target AY
  const scopedFeeCredits = feeCredits.filter((c) => {
    if (Number(c.remaining_paise || 0) <= 0) return false;
    if (targetYearId && c.academic_year_id && c.academic_year_id !== targetYearId) return false;
    return true;
  });

  // Build lookup maps
  const studentMap = new Map<string, any>(resolvedStudents.map(s => [s.id, s]));
  const classMap = new Map<string, any>(classes.map(c => [c.id, c]));
  const dueMap = new Map<string, StudentDue>(dues.map(d => [d.id, d]));

  // Derive effective date filter bounds from date_range preset or explicit start/end
  let filterStartDate = filters.start_date || "";
  let filterEndDate = filters.end_date || "";
  if (!filterStartDate && !filterEndDate && filters.date_range && filters.date_range !== "all" && filters.date_range !== "apr_mar") {
    const [yr, mo, dy] = todayStr.split("-").map(Number);
    if (filters.date_range === "today") {
      filterStartDate = todayStr;
      filterEndDate = todayStr;
    } else if (filters.date_range === "this_week") {
      const dow = new Date(Date.UTC(yr, mo - 1, dy)).getUTCDay();
      const monDiff = dow === 0 ? -6 : 1 - dow;
      const mon = new Date(Date.UTC(yr, mo - 1, dy + monDiff));
      filterStartDate = mon.toISOString().split("T")[0];
      filterEndDate = todayStr;
    } else if (filters.date_range === "this_month") {
      filterStartDate = `${todayStr.slice(0, 7)}-01`;
      filterEndDate = todayStr;
    } else if (filters.date_range === "this_quarter") {
      const qStartMonth = Math.floor((mo - 1) / 3) * 3 + 1;
      filterStartDate = `${yr}-${String(qStartMonth).padStart(2, "0")}-01`;
      filterEndDate = todayStr;
    } else if (filters.date_range === "this_year") {
      filterStartDate = `${yr}-01-01`;
      filterEndDate = todayStr;
    }
  }

  // 2. Filter Dues, Receipts, and Payments based on Global Filters
  const searchTerm = (filters.search || "").trim().toLowerCase();
  const matchesSearch = (studentId: string) => {
    if (!searchTerm) return true;
    const std = studentMap.get(studentId);
    if (!std) return false;
    const fullName = `${std.first_name || ""} ${std.last_name || ""}`.toLowerCase();
    return (
      fullName.includes(searchTerm) ||
      (std.admission_no || "").toLowerCase().includes(searchTerm)
    );
  };

  const filteredDues = dues.filter(d => {
    if (targetYearId && d.academic_year_id && d.academic_year_id !== targetYearId) return false;
    const std = studentMap.get(d.student_id);
    if (filters.class_id && (!std || std.class_id !== filters.class_id)) return false;
    if (filters.section_id && (!std || std.section_id !== filters.section_id)) return false;
    if (filters.fee_category_id && d.fee_head_id !== filters.fee_category_id) return false;
    if (filters.invoice_status && filters.invoice_status !== "all" && d.status !== filters.invoice_status) return false;
    if (!matchesSearch(d.student_id)) return false;
    return true;
  });

  const receiptPaymentModesMap = new Map<string, PaymentMode[]>();
  for (const p of payments) {
    const arr = receiptPaymentModesMap.get(p.receipt_id) || [];
    arr.push(p.mode);
    receiptPaymentModesMap.set(p.receipt_id, arr);
  }

  const activeReceipts = receipts.filter(r => r.status === "active");
  const filteredReceipts = activeReceipts.filter(r => {
    if (targetYearId && r.academic_year_id && r.academic_year_id !== targetYearId) return false;
    const std = studentMap.get(r.student_id);
    if (filters.class_id && (!std || std.class_id !== filters.class_id)) return false;
    if (filters.section_id && (!std || std.section_id !== filters.section_id)) return false;
    if (filterStartDate && r.receipt_date < filterStartDate) return false;
    if (filterEndDate && r.receipt_date > filterEndDate) return false;
    if (filters.payment_method && filters.payment_method !== "all") {
      const modes = receiptPaymentModesMap.get(r.id) || [r.source === "online" ? "online" : "cash"];
      if (!modes.some((m) => m.toLowerCase() === filters.payment_method!.toLowerCase())) return false;
    }
    if (!matchesSearch(r.student_id)) return false;
    return true;
  });

  const receiptIds = new Set(filteredReceipts.map(r => r.id));
  const filteredPayments = payments.filter(p => {
    if (!receiptIds.has(p.receipt_id)) return false;
    if (filters.payment_method && filters.payment_method !== "all") {
      return p.mode.toLowerCase() === filters.payment_method.toLowerCase();
    }
    return true;
  });

  const filteredStudentsForSummary = resolvedStudents.filter((s) => {
    if (filters.class_id && s.class_id !== filters.class_id) return false;
    if (filters.section_id && s.section_id !== filters.section_id) return false;
    if (!matchesSearch(s.id)) return false;
    return true;
  });

  // 3. Authoritative Financial Metrics Aggregation
  const activeDues = filteredDues.filter(d => d.status !== "cancelled" && d.status !== "waived");
  const authSummary = computeAuthoritativeFinancialSummary({
    dues: filteredDues,
    credits: scopedFeeCredits,
    receipts: filteredReceipts,
    students: filteredStudentsForSummary,
    academicYearId: targetYearId,
    asOfDateStr: todayStr,
  });

  const concessionDuesCount = filteredDues.filter(d => d.status !== "cancelled" && (d.concession_paise || 0) > 0).length;
  const scopedConcessionsCount = concessions.filter((c) => !targetYearId || c.academic_year_id === targetYearId).length;
  const feeSettlementRatePct =
    authSummary.total_net_billed_paise > 0
      ? Math.min(100, Number(((authSummary.total_allocated_paid_paise / authSummary.total_net_billed_paise) * 100).toFixed(1)))
      : 0;

  const summary: FinancialSummaryCards = {
    total_billed_paise: authSummary.total_gross_billed_paise,
    total_net_billed_paise: authSummary.total_net_billed_paise,
    invoices_generated_count: authSummary.total_dues_count,
    billed_trend_pct: 0,

    total_collected_paise: authSummary.total_collected_paise,
    total_allocated_paid_paise: authSummary.total_allocated_paid_paise,
    available_advance_credit_paise: authSummary.total_advance_credit_paise,
    payments_received_count: filteredReceipts.length,
    collected_trend_pct: 0,

    outstanding_dues_paise: authSummary.net_outstanding_paise,
    gross_outstanding_paise: authSummary.total_gross_pending_paise,
    overdue_paise: authSummary.net_overdue_paise,
    invoices_pending_count: authSummary.pending_dues_count,
    pending_students_count: authSummary.distinct_students_with_dues_count,
    outstanding_trend_pct: 0,

    total_discounts_paise: authSummary.total_concessions_paise,
    concessions_applied_count: scopedConcessionsCount + concessionDuesCount,
    discounts_trend_pct: 0,

    collection_rate_pct: authSummary.collection_rate_pct,
    fee_settlement_rate_pct: feeSettlementRatePct,
    collection_rate_trend_pct: 0,
  };

  // 4. Collection Trends (Monthly aggregation for standard academic year Apr - Mar)
  const monthConfigs = [
    { label: "Apr", monthNum: 4 },
    { label: "May", monthNum: 5 },
    { label: "Jun", monthNum: 6 },
    { label: "Jul", monthNum: 7 },
    { label: "Aug", monthNum: 8 },
    { label: "Sep", monthNum: 9 },
    { label: "Oct", monthNum: 10 },
    { label: "Nov", monthNum: 11 },
    { label: "Dec", monthNum: 12 },
    { label: "Jan", monthNum: 1 },
    { label: "Feb", monthNum: 2 },
    { label: "Mar", monthNum: 3 },
  ];

  const trends: CollectionTrendPoint[] = monthConfigs.map(({ label, monthNum }) => {
    const padM = String(monthNum).padStart(2, "0");
    let billedPaise = 0;
    let collectedPaise = 0;
    let pendingPaise = 0;

    for (const d of activeDues) {
      if (d.due_date) {
        const parts = d.due_date.split("-");
        if (parts[1] === padM) {
          billedPaise += d.gross_paise || (d.net_paise + (d.concession_paise || 0)) || 0;
          pendingPaise += d.balance_paise || 0;
        }
      }
    }

    for (const r of filteredReceipts) {
      if (r.receipt_date) {
        const parts = r.receipt_date.split("-");
        if (parts[1] === padM) {
          collectedPaise += Number(r.total_paise) || 0;
        }
      }
    }

    const rate = billedPaise > 0 ? Number(((collectedPaise / billedPaise) * 100).toFixed(1)) : 0;

    return {
      label,
      key: label.toLowerCase(),
      billed_paise: billedPaise,
      collected_paise: collectedPaise,
      outstanding_paise: pendingPaise,
      collection_rate_pct: Math.min(100, Math.max(0, rate)),
    };
  });

  // 5. Fee Collection by Payment Method
  const methodTotals: Record<string, { amount: number; count: number }> = {
    upi: { amount: 0, count: 0 },
    cash: { amount: 0, count: 0 },
    bank_transfer: { amount: 0, count: 0 },
    online: { amount: 0, count: 0 },
    cheque: { amount: 0, count: 0 },
  };

  for (const p of filteredPayments) {
    const m = p.mode || "cash";
    if (!methodTotals[m]) methodTotals[m] = { amount: 0, count: 0 };
    methodTotals[m].amount += p.amount_paise || 0;
    methodTotals[m].count += 1;
  }

  const dynamicPaidPaise = authSummary.total_collected_paise;
  const paymentMethods: PaymentMethodBreakdown[] = [
    { method: "upi", label: "UPI", amount_paise: methodTotals.upi.amount, count: methodTotals.upi.count, percentage: dynamicPaidPaise > 0 ? Number(((methodTotals.upi.amount / dynamicPaidPaise) * 100).toFixed(1)) : 0, color: "#10B981" },
    { method: "cash", label: "Cash", amount_paise: methodTotals.cash.amount, count: methodTotals.cash.count, percentage: dynamicPaidPaise > 0 ? Number(((methodTotals.cash.amount / dynamicPaidPaise) * 100).toFixed(1)) : 0, color: "#06B6D4" },
    { method: "bank_transfer", label: "Bank Transfer", amount_paise: methodTotals.bank_transfer.amount, count: methodTotals.bank_transfer.count, percentage: dynamicPaidPaise > 0 ? Number(((methodTotals.bank_transfer.amount / dynamicPaidPaise) * 100).toFixed(1)) : 0, color: "#3B82F6" },
    { method: "online", label: "Online Gateway", amount_paise: methodTotals.online.amount, count: methodTotals.online.count, percentage: dynamicPaidPaise > 0 ? Number(((methodTotals.online.amount / dynamicPaidPaise) * 100).toFixed(1)) : 0, color: "#8B5CF6" },
    { method: "cheque", label: "Cheque", amount_paise: methodTotals.cheque.amount, count: methodTotals.cheque.count, percentage: dynamicPaidPaise > 0 ? Number(((methodTotals.cheque.amount / dynamicPaidPaise) * 100).toFixed(1)) : 0, color: "#F59E0B" },
  ];
  const totalCollectedForMethodsPaise = dynamicPaidPaise;

  // 6. Class-wise Collection Summary from resolved student_enrollments & active dues
  const classSummaryMap = new Map<string, ClassCollectionSummary>();
  for (const c of classes) {
    classSummaryMap.set(c.id, {
      class_id: c.id,
      class_name: c.name,
      gross_billed_paise: 0,
      concession_paise: 0,
      total_billed_paise: 0,
      collected_paise: 0,
      actual_collected_paise: 0,
      outstanding_paise: 0,
      overdue_paise: 0,
      collection_pct: 0,
      students_with_dues_count: 0,
      total_students_count: 0,
    });
  }

  for (const s of filteredStudentsForSummary) {
    if (s.class_id && classSummaryMap.has(s.class_id)) {
      classSummaryMap.get(s.class_id)!.total_students_count++;
    }
  }

  for (const d of filteredDues) {
    if (d.status === "cancelled") continue;
    const std = studentMap.get(d.student_id);
    if (!std || !std.class_id) continue;
    let entry = classSummaryMap.get(std.class_id);
    if (!entry) {
      entry = {
        class_id: std.class_id,
        class_name: classMap.get(std.class_id)?.name || "Class",
        gross_billed_paise: 0,
        concession_paise: 0,
        total_billed_paise: 0,
        collected_paise: 0,
        actual_collected_paise: 0,
        outstanding_paise: 0,
        overdue_paise: 0,
        collection_pct: 0,
        students_with_dues_count: 0,
        total_students_count: 0,
      };
      classSummaryMap.set(std.class_id, entry);
    }
    const gross = d.gross_paise ?? (Number(d.net_paise || 0) + Number(d.concession_paise || 0));
    const concession = d.concession_paise || 0;
    const net = d.status === "waived" ? 0 : (d.net_paise ?? Math.max(0, gross - concession));
    entry.gross_billed_paise = (entry.gross_billed_paise || 0) + gross;
    entry.concession_paise = (entry.concession_paise || 0) + concession;
    entry.total_billed_paise += net;
    entry.collected_paise += d.paid_paise || 0;
  }

  for (const r of filteredReceipts) {
    const std = studentMap.get(r.student_id);
    if (!std || !std.class_id) continue;
    const entry = classSummaryMap.get(std.class_id);
    if (entry) {
      entry.actual_collected_paise = (entry.actual_collected_paise || 0) + (Number(r.total_paise) || 0);
    }
  }

  // Calculate net outstanding & overdue per class from authoritative student breakdown
  for (const [studentId, studentBreakdown] of authSummary.studentsMap.entries()) {
    const std = studentMap.get(studentId);
    if (!std || !std.class_id) continue;
    const entry = classSummaryMap.get(std.class_id);
    if (entry) {
      entry.outstanding_paise += studentBreakdown.net_pending_paise;
      entry.overdue_paise = (entry.overdue_paise || 0) + studentBreakdown.net_overdue_paise;
      if (studentBreakdown.net_pending_paise > 0) {
        entry.students_with_dues_count++;
      }
    }
  }

  for (const item of classSummaryMap.values()) {
    if (item.total_billed_paise > 0) {
      item.collection_pct = Math.min(100, Number(((item.collected_paise / item.total_billed_paise) * 100).toFixed(1)));
    }
  }

  const classSummaries: ClassCollectionSummary[] = Array.from(classSummaryMap.values()).filter(
    (c) => !filters.class_id || c.class_id === filters.class_id
  );

  // 7. Outstanding Dues Aging Analysis
  const now = new Date(getTodayIST());
  const agingBuckets = {
    not_due: { amount: 0, count: 0 },
    "1_30": { amount: 0, count: 0 },
    "31_60": { amount: 0, count: 0 },
    "61_90": { amount: 0, count: 0 },
    "90_plus": { amount: 0, count: 0 },
  };

  for (const d of activeDues) {
    if ((d.balance_paise || 0) <= 0) continue;
    const dueDate = new Date(d.due_date);
    const diffDays = Math.floor((now.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays <= 0) {
      agingBuckets.not_due.amount += d.balance_paise;
      agingBuckets.not_due.count += 1;
    } else if (diffDays <= 30) {
      agingBuckets["1_30"].amount += d.balance_paise;
      agingBuckets["1_30"].count += 1;
    } else if (diffDays <= 60) {
      agingBuckets["31_60"].amount += d.balance_paise;
      agingBuckets["31_60"].count += 1;
    } else if (diffDays <= 90) {
      agingBuckets["61_90"].amount += d.balance_paise;
      agingBuckets["61_90"].count += 1;
    } else {
      agingBuckets["90_plus"].amount += d.balance_paise;
      agingBuckets["90_plus"].count += 1;
    }
  }

  const agingAnalysis: AgingBucketSummary[] = [
    { bucket: "not_due", label: "Not Yet Due", amount_paise: agingBuckets.not_due.amount, invoice_count: agingBuckets.not_due.count, color: "#10B981" },
    { bucket: "1_30", label: "1–30 Days", amount_paise: agingBuckets["1_30"].amount, invoice_count: agingBuckets["1_30"].count, color: "#FBBF24" },
    { bucket: "31_60", label: "31–60 Days", amount_paise: agingBuckets["31_60"].amount, invoice_count: agingBuckets["31_60"].count, color: "#F97316" },
    { bucket: "61_90", label: "61–90 Days", amount_paise: agingBuckets["61_90"].amount, invoice_count: agingBuckets["61_90"].count, color: "#EF4444" },
    { bucket: "90_plus", label: "90+ Days", amount_paise: agingBuckets["90_plus"].amount, invoice_count: agingBuckets["90_plus"].count, color: "#991B1B" },
  ];

  // 8. Top Students with Outstanding Dues (Directly from Authoritative Student Breakdown)
  const allOutstandingStudentsList = Array.from(authSummary.studentsMap.values())
    .filter((s) => s.net_pending_paise > 0)
    .sort((a, b) => b.net_pending_paise - a.net_pending_paise);

  const mapOutstandingStudent = (sBreakdown: any): TopOutstandingStudent => {
    const s = studentMap.get(sBreakdown.student_id);
    const fullName = s ? `${s.first_name || ""} ${s.last_name || ""}`.trim() || "Student" : "Student";
    const initials = fullName.split(" ").filter(Boolean).map(p => p[0]).slice(0, 2).join("").toUpperCase() || "ST";
    const cName = s && s.class_id ? classMap.get(s.class_id)?.name || "Class" : "Class";

    return {
      student_id: sBreakdown.student_id,
      student_name: fullName,
      admission_no: s?.admission_no || "—",
      initials,
      class_name: cName,
      total_billed_paise: sBreakdown.net_billed_paise,
      paid_amount_paise: sBreakdown.paid_paise,
      balance_due_paise: sBreakdown.net_pending_paise,
      due_date: formatDisplayDate(sBreakdown.earliest_due_date || ""),
      status: sBreakdown.net_overdue_paise > 0 ? "Overdue" : "Due Soon",
    };
  };

  const allOutstandingStudents = allOutstandingStudentsList.map(mapOutstandingStudent);
  const topOutstandingStudents: TopOutstandingStudent[] = allOutstandingStudents.slice(0, 10);

  // 9. Fee Transactions (with real linked invoice numbers — never fake "INV-" strings)
  const itemsByReceipt = new Map<string, string[]>();
  for (const it of receiptItems) {
    const due = dueMap.get(it.due_id);
    const label = due?.invoice_no || due?.description || "";
    if (!label) continue;
    const arr = itemsByReceipt.get(it.receipt_id) || [];
    if (!arr.includes(label)) arr.push(label);
    itemsByReceipt.set(it.receipt_id, arr);
  }

  const allFilteredTransactions: RecentTransactionRow[] = [...filteredReceipts]
    .sort((a, b) => (b.receipt_date || "").localeCompare(a.receipt_date || ""))
    .map(r => {
      const s = studentMap.get(r.student_id);
      const fullName = s ? `${s.first_name || ""} ${s.last_name || ""}`.trim() || "Student" : "Student";
      const linkedModes = receiptPaymentModesMap.get(r.id);
      const linkedInvs = itemsByReceipt.get(r.id) || [];
      return {
        receipt_id: r.id,
        receipt_no: r.receipt_no,
        date_time: formatDisplayDate(r.receipt_date),
        iso_date: r.receipt_date,
        student_id: r.student_id,
        student_name: fullName,
        admission_no: s?.admission_no || "—",
        invoice_ref: linkedInvs.length > 0 ? linkedInvs.join(", ") : "Advance Deposit",
        amount_paise: r.total_paise,
        payment_method: linkedModes?.[0] || ((r as any).payment_mode || (r.source === "online" ? "Online" : "Cash")),
        status: "received",
      };
    });
  const recentTransactions = allFilteredTransactions.slice(0, 10);

  return {
    summary,
    trends,
    trendGranularity,
    paymentMethods,
    totalCollectedForMethodsPaise,
    classSummaries,
    agingAnalysis,
    topOutstandingStudents,
    allOutstandingStudents,
    recentTransactions,
    allFilteredTransactions,
    availableAcademicYears: academicYears.map(y => ({ id: y.id, name: y.label || y.name || "Academic Year", is_current: !!y.is_current })),
    availableClasses: classes.map(c => ({ id: c.id, name: c.name })),
    availableSections: sections.map(s => ({ id: s.id, name: s.name, class_id: s.class_id })),
    availableFeeCategories: feeHeads.map(h => ({ id: h.id, name: h.name, code: h.code })),
  };
}

// ─── Export Functions ─────────────────────────────────────────────────────────

export function exportFeeReportsExcel(data: FeeReportsDashboardData, schoolName: string, filtersSummary: string): string {
  const lines: string[] = [];

  const esc = (val: any) => {
    const str = String(val ?? "");
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  lines.push(`${esc(schoolName)} - FINANCIAL & FEE REPORTS`);
  lines.push(`Generated On,${esc(new Date().toLocaleString("en-IN"))}`);
  lines.push(`Applied Filters,${esc(filtersSummary)}`);
  lines.push("");

  // Section 1: KPI Metrics
  lines.push("1. FINANCIAL SUMMARY METRICS");
  lines.push("Metric,Amount (INR),Details");
  lines.push(`Gross Fees,${esc(formatPaiseCompact(data.summary.total_billed_paise))},${data.summary.invoices_generated_count} dues`);
  lines.push(`Discounts & Waivers,${esc(formatPaiseCompact(data.summary.total_discounts_paise))},${data.summary.concessions_applied_count} concessions/waivers`);
  lines.push(`Net Billed Demand,${esc(formatPaiseCompact(data.summary.total_net_billed_paise))},After concessions & waivers`);
  lines.push(`Actual Collections (Receipts),${esc(formatPaiseCompact(data.summary.total_collected_paise))},${data.summary.payments_received_count} receipts (includes ${formatPaiseCompact(data.summary.available_advance_credit_paise ?? 0)} advance credit)`);
  lines.push(`Paid Against Fees,${esc(formatPaiseCompact(data.summary.total_allocated_paid_paise ?? data.summary.total_collected_paise))},${data.summary.fee_settlement_rate_pct ?? data.summary.collection_rate_pct}% fee settlement`);
  lines.push(`Net Payable Outstanding,${esc(formatPaiseCompact(data.summary.outstanding_dues_paise))},${data.summary.pending_students_count ?? 0} students (Gross pending ${formatPaiseCompact(data.summary.gross_outstanding_paise ?? data.summary.outstanding_dues_paise)})`);
  lines.push("");

  // Section 2: Payment Methods
  lines.push("2. FEE COLLECTION BY PAYMENT METHOD");
  lines.push("Payment Method,Amount (INR),Transaction Count,Percentage Share");
  data.paymentMethods.forEach(p => {
    lines.push(`${esc(p.label)},${esc(formatPaiseCompact(p.amount_paise))},${p.count},${p.percentage}%`);
  });
  lines.push(`Total Confirmed Collections,${esc(formatPaiseCompact(data.totalCollectedForMethodsPaise))},,${data.totalCollectedForMethodsPaise > 0 ? "100%" : "0%"}`);
  lines.push("");

  // Section 3: Class-wise
  lines.push("3. CLASS-WISE COLLECTION SUMMARY");
  lines.push("Class,Total Billed,Collected,Outstanding,Collection %,Students with Dues");
  data.classSummaries.forEach(c => {
    lines.push([
      esc(c.class_name),
      esc(formatPaiseCompact(c.total_billed_paise)),
      esc(formatPaiseCompact(c.collected_paise)),
      esc(formatPaiseCompact(c.outstanding_paise)),
      `${c.collection_pct}%`,
      `${c.students_with_dues_count} / ${c.total_students_count}`,
    ].join(","));
  });
  lines.push("");

  // Section 4: Aging
  lines.push("4. OUTSTANDING DUES BY AGING");
  lines.push("Aging Bucket,Outstanding Amount,Invoice Count");
  data.agingAnalysis.forEach(a => {
    lines.push(`${esc(a.label)},${esc(formatPaiseCompact(a.amount_paise))},${a.invoice_count}`);
  });
  lines.push("");

  // Section 5: Students with Outstanding Dues (Full Filtered Set)
  lines.push("5. TOP STUDENTS WITH OUTSTANDING DUES");
  lines.push("Student Name,Admission No,Class,Net Billed,Paid Against Fees,Net Payable,Due Date,Status");
  (data.allOutstandingStudents || data.topOutstandingStudents).forEach(s => {
    lines.push([
      esc(s.student_name),
      esc(s.admission_no),
      esc(s.class_name),
      esc(formatPaiseCompact(s.total_billed_paise)),
      esc(formatPaiseCompact(s.paid_amount_paise)),
      esc(formatPaiseCompact(s.balance_due_paise)),
      esc(s.due_date),
      esc(s.status),
    ].join(","));
  });
  lines.push("");

  // Section 6: Fee Transactions (Full Filtered Set)
  lines.push("6. RECENT FEE TRANSACTIONS");
  lines.push("Date,Receipt No,Student Name,Invoice / Ref,Amount,Payment Method,Status");
  (data.allFilteredTransactions || data.recentTransactions).forEach(t => {
    lines.push([
      esc(t.date_time),
      esc(t.receipt_no),
      esc(t.student_name),
      esc(t.invoice_ref),
      esc(formatPaiseCompact(t.amount_paise)),
      esc(t.payment_method),
      esc(t.status.toUpperCase()),
    ].join(","));
  });

  return lines.join("\n");
}

export function exportClassWiseCSV(classes: ClassCollectionSummary[]): string {
  const headers = ["Class", "Total Billed", "Collected", "Outstanding", "Collection %", "Students with Dues"];
  const rows = classes.map(c => [
    c.class_name,
    formatPaiseCompact(c.total_billed_paise),
    formatPaiseCompact(c.collected_paise),
    formatPaiseCompact(c.outstanding_paise),
    `${c.collection_pct}%`,
    `${c.students_with_dues_count} / ${c.total_students_count}`,
  ]);
  return exportToCSV(headers, rows);
}

export function exportAgingCSV(aging: AgingBucketSummary[]): string {
  const headers = ["Aging Bracket", "Outstanding Amount", "Invoices Count"];
  const rows = aging.map(a => [
    a.label,
    formatPaiseCompact(a.amount_paise),
    a.invoice_count,
  ]);
  return exportToCSV(headers, rows);
}

export function generateFeeReportPrintHTML(
  data: FeeReportsDashboardData,
  schoolName: string,
  filterDesc: string
): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Fee Reports — ${schoolName}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 11px; color: #141A2E; margin: 0; padding: 20px; line-height: 1.4; }
    h1 { font-size: 20px; font-weight: 700; margin: 0 0 4px; color: #141A2E; }
    .subtitle { font-size: 11px; color: #5B6478; margin-bottom: 16px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; margin-bottom: 20px; }
    .kpi-card { border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px; background: #FAFBFD; }
    .kpi-label { font-size: 9px; font-weight: 600; text-transform: uppercase; color: #64748B; margin-bottom: 4px; }
    .kpi-val { font-size: 16px; font-weight: 700; color: #141A2E; }
    .kpi-sub { font-size: 9px; color: #64748B; margin-top: 2px; }
    .section-title { font-size: 13px; font-weight: 700; margin: 20px 0 8px; color: #141A2E; border-bottom: 1px solid #E2E8F0; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 10px; }
    th { background: #F8FAFC; text-align: left; padding: 6px 8px; font-weight: 600; color: #475569; border-bottom: 1px solid #CBD5E1; }
    td { padding: 6px 8px; border-bottom: 1px solid #E2E8F0; }
    .text-right { text-align: right; }
    .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: 600; }
    .badge-overdue { background: #FEE2E2; color: #991B1B; }
    .badge-due-soon { background: #FEF3C7; color: #92400E; }
    .badge-received { background: #DCFCE7; color: #166534; }
    @media print {
      body { padding: 10mm; }
      @page { size: A4 landscape; margin: 0; }
    }
  </style>
</head>
<body>
  <h1>${schoolName}</h1>
  <div class="subtitle">Fee Reports & Collection Analytics | Filters: ${filterDesc} | Generated: ${new Date().toLocaleDateString("en-IN")}</div>

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Net Billed Demand</div>
      <div class="kpi-val">${formatPaiseCompact(data.summary.total_net_billed_paise)}</div>
      <div class="kpi-sub">Gross ${formatPaiseCompact(data.summary.total_billed_paise)} - ${formatPaiseCompact(data.summary.total_discounts_paise)} waivers</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Actual Collections</div>
      <div class="kpi-val" style="color:#15803D;">${formatPaiseCompact(data.summary.total_collected_paise)}</div>
      <div class="kpi-sub">${data.summary.payments_received_count} receipts · ${formatPaiseCompact(data.summary.available_advance_credit_paise ?? 0)} advance</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Net Payable Outstanding</div>
      <div class="kpi-val" style="color:#DC2626;">${formatPaiseCompact(data.summary.outstanding_dues_paise)}</div>
      <div class="kpi-sub">Gross pending ${formatPaiseCompact(data.summary.gross_outstanding_paise ?? data.summary.outstanding_dues_paise)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Fee Waivers & Concessions</div>
      <div class="kpi-val" style="color:#D97706;">${formatPaiseCompact(data.summary.total_discounts_paise)}</div>
      <div class="kpi-sub">${data.summary.concessions_applied_count} concessions / RTE waivers</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Fee Settlement Rate</div>
      <div class="kpi-val" style="color:#2158E0;">${data.summary.fee_settlement_rate_pct ?? data.summary.collection_rate_pct}%</div>
      <div class="kpi-sub">Paid ${formatPaiseCompact(data.summary.total_allocated_paid_paise ?? data.summary.total_collected_paise)} vs net demand</div>
    </div>
  </div>

  <div class="section-title">Class-wise Collection Summary</div>
  <table>
    <thead>
      <tr>
        <th>Class</th>
        <th class="text-right">Total Billed</th>
        <th class="text-right">Collected</th>
        <th class="text-right">Outstanding</th>
        <th class="text-right">Collection %</th>
        <th class="text-right">Students with Dues</th>
      </tr>
    </thead>
    <tbody>
      ${data.classSummaries.map(c => `
        <tr>
          <td style="font-weight:600;">${c.class_name}</td>
          <td class="text-right">${formatPaiseCompact(c.total_billed_paise)}</td>
          <td class="text-right" style="color:#15803D;font-weight:600;">${formatPaiseCompact(c.collected_paise)}</td>
          <td class="text-right" style="color:#DC2626;font-weight:600;">${formatPaiseCompact(c.outstanding_paise)}</td>
          <td class="text-right">${c.collection_pct}%</td>
          <td class="text-right">${c.students_with_dues_count} / ${c.total_students_count}</td>
        </tr>
      `).join("")}
    </tbody>
  </table>

  <div class="section-title">Outstanding Dues by Aging</div>
  <table>
    <thead>
      <tr>
        <th>Aging Category</th>
        <th class="text-right">Outstanding Balance</th>
        <th class="text-right">Invoice Count</th>
      </tr>
    </thead>
    <tbody>
      ${data.agingAnalysis.map(a => `
        <tr>
          <td style="font-weight:600;">${a.label}</td>
          <td class="text-right" style="font-weight:600;">${formatPaiseCompact(a.amount_paise)}</td>
          <td class="text-right">${a.invoice_count} invoices</td>
        </tr>
      `).join("")}
    </tbody>
  </table>

  <div class="section-title">Top Students with Outstanding Dues</div>
  <table>
    <thead>
      <tr>
        <th>Student Name</th>
        <th>Admission No</th>
        <th>Class</th>
        <th class="text-right">Total Billed</th>
        <th class="text-right">Paid Amount</th>
        <th class="text-right">Balance Due</th>
        <th>Due Date</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${data.topOutstandingStudents.map(s => `
        <tr>
          <td style="font-weight:600;">${s.student_name}</td>
          <td>${s.admission_no}</td>
          <td>${s.class_name}</td>
          <td class="text-right">${formatPaiseCompact(s.total_billed_paise)}</td>
          <td class="text-right">${formatPaiseCompact(s.paid_amount_paise)}</td>
          <td class="text-right" style="color:#DC2626;font-weight:700;">${formatPaiseCompact(s.balance_due_paise)}</td>
          <td>${s.due_date}</td>
          <td><span class="badge ${s.status === 'Overdue' ? 'badge-overdue' : 'badge-due-soon'}">${s.status}</span></td>
        </tr>
      `).join("")}
    </tbody>
  </table>

  <div class="section-title">Recent Fee Transactions</div>
  <table>
    <thead>
      <tr>
        <th>Date & Time</th>
        <th>Receipt No</th>
        <th>Student</th>
        <th class="text-right">Amount</th>
        <th>Method</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${data.recentTransactions.map(t => `
        <tr>
          <td>${t.date_time}</td>
          <td style="font-weight:600;color:#0B7B49;">${t.receipt_no}</td>
          <td>${t.student_name}</td>
          <td class="text-right" style="font-weight:600;">${formatPaiseCompact(t.amount_paise)}</td>
          <td>${t.payment_method}</td>
          <td><span class="badge badge-received">Received</span></td>
        </tr>
      `).join("")}
    </tbody>
  </table>

  <p style="text-align:center;font-size:9px;color:#94A3B8;margin-top:24px;">Generated by MyZkool School ERP — Official Financial Audit Statement</p>
</body>
</html>`;
}

// ─── Legacy Compatibility Functions (Preserved for Defaulters & Audits) ────────

export async function getOutstandingReport(
  schoolId: string,
  filters: FeeReportFilters = {}
): Promise<OutstandingReportRow[]> {
  const dues = lsGet<StudentDue>(`myzkool_student_dues_${schoolId}`)
    .filter(d => (d.status === "pending" || d.status === "partial") && d.balance_paise > 0);

  const students = lsGet<any>(`myzkool_students_${schoolId}`);
  const classes = lsGet<any>(`myzkool_classes_${schoolId}`);
  const sections = lsGet<any>(`myzkool_sections_${schoolId}`);
  const studentParents = lsGet<any>(`myzkool_student_parents_${schoolId}`);
  const parents = lsGet<any>(`myzkool_parents_${schoolId}`);
  const followups = lsGet<any>(`myzkool_fee_followups_${schoolId}`);

  const studentMap = new Map<string, any>(students.map((st: any) => [st.id, st]));
  const classMap = new Map<string, any>(classes.map((cl: any) => [cl.id, cl]));
  const sectionMap = new Map<string, any>(sections.map((sc: any) => [sc.id, sc]));
  const studentParentMap = new Map<string, any>(studentParents.map((p: any) => [p.student_id, p]));
  const parentMap = new Map<string, any>(parents.map((pr: any) => [pr.id, pr]));

  const studentDuesMap = new Map<string, StudentDue[]>();
  for (const d of dues) {
    if (filters.academic_year_id && d.academic_year_id !== filters.academic_year_id) continue;
    const list = studentDuesMap.get(d.student_id) || [];
    list.push(d);
    studentDuesMap.set(d.student_id, list);
  }

  const today = new Date();
  const rows: OutstandingReportRow[] = [];

  for (const [studentId, sDues] of studentDuesMap.entries()) {
    const s = studentMap.get(studentId);
    if (!s || s.deleted_at) continue;

    if (filters.class_id && s.class_id !== filters.class_id) continue;
    if (filters.section_id && s.section_id !== filters.section_id) continue;

    const c = classMap.get(s.class_id);
    const sec = sectionMap.get(s.section_id);

    const sp = studentParentMap.get(studentId);
    const parent = sp ? parentMap.get(sp.parent_id) : null;

    const totalGross = sDues.reduce((sum, d) => sum + (d.gross_paise || 0), 0);
    const totalConcession = sDues.reduce((sum, d) => sum + (d.concession_paise || 0), 0);
    const totalNet = sDues.reduce((sum, d) => sum + (d.net_paise || 0), 0);
    const totalPaid = sDues.reduce((sum, d) => sum + (d.paid_paise || 0), 0);
    const totalBalance = sDues.reduce((sum, d) => sum + (d.balance_paise || 0), 0);

    const sortedDates = sDues.map(d => new Date(d.due_date).getTime()).sort((a, b) => a - b);
    const oldestTime = sortedDates[0] || today.getTime();
    const oldestDateStr = new Date(oldestTime).toISOString().split("T")[0];
    const diffDays = Math.max(0, Math.floor((today.getTime() - oldestTime) / (1000 * 60 * 60 * 24)));

    let bucket: "0_30" | "31_60" | "61_90" | "90_plus" = "0_30";
    if (diffDays > 90) bucket = "90_plus";
    else if (diffDays > 60) bucket = "61_90";
    else if (diffDays > 30) bucket = "31_60";

    const sFollowup = followups.filter((f: any) => f.student_id === studentId).pop();

    rows.push({
      student_id: studentId,
      student_name: `${s.first_name || ""} ${s.last_name || ""}`.trim() || "Student",
      admission_no: s.admission_no || "—",
      class_name: c?.name || "Grade",
      section_name: sec?.name,
      primary_parent_name: parent?.full_name,
      primary_parent_phone: parent?.phone,
      total_gross_paise: totalGross,
      total_concession_paise: totalConcession,
      total_net_paise: totalNet,
      total_paid_paise: totalPaid,
      total_balance_paise: totalBalance,
      oldest_due_date: oldestDateStr,
      days_overdue: diffDays,
      aging_bucket: bucket,
      followup_note: sFollowup?.note,
      promise_date: sFollowup?.promise_date,
    });
  }

  return rows.sort((a, b) => b.total_balance_paise - a.total_balance_paise);
}

export async function getDayBookReport(
  schoolId: string,
  businessDate: string
): Promise<DayBookReportRow[]> {
  const receipts = lsGet<FeeReceipt>(`myzkool_fee_receipts_${schoolId}`)
    .filter(r => r.receipt_date === businessDate);

  const payments = lsGet<FeePayment>(`myzkool_fee_payments_${schoolId}`);
  const students = lsGet<any>(`myzkool_students_${schoolId}`);
  const studentMap = new Map<string, any>(students.map((st: any) => [st.id, st]));

  const rows: DayBookReportRow[] = [];

  for (const r of receipts) {
    const s = studentMap.get(r.student_id);
    const rPayments = payments.filter(p => p.receipt_id === r.id);

    for (const p of rPayments) {
      rows.push({
        entry_id: p.id,
        business_date: r.receipt_date,
        entry_type: r.status === "cancelled" ? "cancellation" : "receipt",
        reference_no: r.receipt_no,
        student_name: s ? `${s.first_name} ${s.last_name}`.trim() : "Student",
        admission_no: s?.admission_no || "—",
        payment_mode: p.mode,
        amount_paise: p.amount_paise,
        collected_by: r.collected_by,
        status: r.status,
      });
    }
  }

  const refunds = lsGet<any>(`myzkool_fee_refunds_${schoolId}`)
    .filter((rf: any) => rf.paid_at?.startsWith(businessDate) && rf.status === "paid");

  for (const rf of refunds) {
    const s = studentMap.get(rf.student_id);
    rows.push({
      entry_id: rf.id,
      business_date: businessDate,
      entry_type: "refund",
      reference_no: rf.reference_no || "REFUND",
      student_name: s ? `${s.first_name} ${s.last_name}`.trim() : "Student",
      admission_no: s?.admission_no || "—",
      payment_mode: rf.payment_mode,
      amount_paise: rf.amount_paise,
      collected_by: rf.approved_by,
      status: "paid",
    });
  }

  return rows;
}

export function exportToCSV(headers: string[], dataRows: (string | number)[][]): string {
  const escapeCell = (val: any) => {
    const str = String(val ?? "");
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headerLine = headers.map(escapeCell).join(",");
  const lines = dataRows.map(row => row.map(escapeCell).join(","));
  return [headerLine, ...lines].join("\n");
}
