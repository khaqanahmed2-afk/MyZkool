/**
 * Fee Dashboard Service
 *
 * Provides optimized, high-performance financial aggregation and server-side
 * paginated queries for the Fee Management Dashboard.
 *
 * Follows the project's multi-tenant architecture:
 * - Direct PostgreSQL aggregation via RPC (get_fee_dashboard_metrics)
 * - Server-side paginated queries with search & filters
 * - LocalStorage / memory authoritative fallback matching exact financial invariants
 */

import { supabase, isSupabaseConfigured } from "../lib/supabase";
import { computeAuthoritativeFinancialSummary, getTodayIST } from "./feeCalculationService";
import { getReceipts } from "./collectionService";
import type { FeeReceipt } from "../types/collection";

export interface MonthlyTrendPoint {
  month: string;
  label: string;
  fullLabel?: string;
  collectedPaise: number;
  billedPaise: number;
  isFuture?: boolean;
  isCurrent?: boolean;
  inDateRange?: boolean;
}

export interface DashboardMetricsResult {
  totalCollectedPaise: number;
  totalRefundedPaise?: number;
  totalAllocatedPaidPaise: number;
  availableAdvanceCreditPaise: number;
  eligibleAdvanceCreditPaise: number;
  thisMonthCollectedPaise: number;
  lastMonthCollectedPaise: number;
  todayCollectedPaise: number;
  grossOutstandingPaise: number;
  totalOutstandingPaise: number;
  grossOverduePaise: number;
  totalOverduePaise: number;
  pendingCurrentPaise: number;
  totalGrossBilledPaise: number;
  totalConcessionsPaise: number;
  totalNetBilledPaise: number;
  totalStudentsCount: number;
  studentsWithDuesCount: number;
  overdueStudentsCount: number;
  collectionRatePct: number;
  feeSettlementRatePct: number;
  monthChangePct: number | null;
  monthlyTrend: MonthlyTrendPoint[];
  // Separated Current Year vs Previous Year Balance Metrics
  currentYearGrossBilledPaise?: number;
  currentYearNetBilledPaise?: number;
  currentYearPaidPaise?: number;
  currentYearOutstandingPaise?: number;
  currentYearCollectionRatePct?: number;
  previousYearOriginalPaise?: number;
  previousYearAdjustmentsPaise?: number;
  previousYearAdjustedNetPaise?: number;
  previousYearRecoveredPaise?: number;
  previousYearOutstandingPaise?: number;
  previousYearStudentsCount?: number;
}

export interface DashboardRecentTransaction {
  id: string;
  receipt_no: string;
  student_id: string;
  student_name: string;
  admission_no: string;
  class_name: string;
  total_paise: number;
  payment_mode: string;
  receipt_date: string;
  status: "active" | "cancelled" | "bounced";
}

export interface DashboardTopPendingDue {
  studentId: string;
  studentName: string;
  admissionNo: string;
  className: string;
  grossBalancePaise?: number;
  advanceCreditPaise?: number;
  balancePaise: number;
  overduePaise?: number;
  daysPastDue: number;
  earliestOverdueDate?: string | null;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function lsGet<T>(key: string): T[] {
  if (typeof localStorage === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function cleanUUID(val?: string | null): string | null {
  if (!val || typeof val !== "string") return null;
  const trimmed = val.trim();
  if (trimmed === "" || trimmed === "all" || trimmed === "none" || trimmed === "undefined" || trimmed === "null") return null;
  return UUID_REGEX.test(trimmed) ? trimmed : null;
}

export function formatIndianAxisRupees(rupees: number): string {
  if (rupees <= 0) return "₹0";
  const fmtNum = (val: number, unit: string) => {
    const rounded = Math.round(val * 10) / 10;
    const str = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    return `₹${str}${unit}`;
  };
  if (rupees >= 10_000_000) return fmtNum(rupees / 10_000_000, "Cr");
  if (rupees >= 100_000) return fmtNum(rupees / 100_000, "L");
  if (rupees >= 1_000) return fmtNum(rupees / 1_000, "K");
  return `₹${Math.round(rupees).toLocaleString("en-IN")}`;
}

const NICE_STEP_MULTS = [1, 1.5, 2, 2.5, 4, 5, 7.5, 8, 10];

export function computeNiceAxisScale(maxPaise: number): { yMaxRupees: number; ticks: number[] } {
  const maxRupees = Math.max(0, maxPaise / 100);
  if (maxRupees <= 0) {
    return { yMaxRupees: 40000, ticks: [0, 10000, 20000, 30000, 40000] };
  }
  const rawStep = maxRupees / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(rawStep || 1)));
  let chosenStep = 10 * pow;
  for (const mult of NICE_STEP_MULTS) {
    const candidate = mult * pow;
    if (candidate >= rawStep) {
      chosenStep = candidate;
      break;
    }
  }
  const stepInt = Math.max(250, Math.ceil(chosenStep));
  const yMaxRupees = stepInt * 4;
  return {
    yMaxRupees,
    ticks: [0, stepInt, stepInt * 2, stepInt * 3, yMaxRupees],
  };
}

export function computeReconciledPercentages(values: number[]): number[] {
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  if (total <= 0) return values.map(() => 0);

  const exactTenths = values.map((v) => (Math.max(0, v) / total) * 1000);
  const floored = exactTenths.map((x) => Math.floor(x));
  let remainder = 1000 - floored.reduce((s, x) => s + x, 0);

  const ranked = exactTenths
    .map((x, idx) => ({ idx, frac: x - floored[idx], val: values[idx] }))
    .filter((item) => item.val > 0)
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < ranked.length && remainder > 0; i++) {
    floored[ranked[i].idx] += 1;
    remainder -= 1;
  }

  return floored.map((t) => Math.round(t) / 10);
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function buildMonthTimeline(params: {
  academicYearStart?: string | null;
  academicYearEnd?: string | null;
  todayDate: string;
  startDate?: string;
  endDate?: string;
}): Array<{ key: string; label: string; fullLabel: string; isFuture: boolean; isCurrent: boolean; inDateRange: boolean }> {
  const { academicYearStart, academicYearEnd, todayDate, startDate, endDate } = params;
  const curMonthKey = todayDate.slice(0, 7);

  let startYear: number;
  let startMonth: number; // 0-indexed
  let monthCount = 12;

  if (academicYearStart && /^\d{4}-\d{2}/.test(academicYearStart)) {
    const [sy, sm] = academicYearStart.split("-").map(Number);
    startYear = sy;
    startMonth = sm - 1;
    if (academicYearEnd && /^\d{4}-\d{2}/.test(academicYearEnd)) {
      const [ey, em] = academicYearEnd.split("-").map(Number);
      const diff = (ey - sy) * 12 + (em - 1 - (sm - 1)) + 1;
      if (diff >= 1 && diff <= 12) monthCount = diff;
    }
  } else {
    const [ty, tm] = todayDate.split("-").map(Number);
    const d0 = new Date(Date.UTC(ty, tm - 1 - 11, 1));
    startYear = d0.getUTCFullYear();
    startMonth = d0.getUTCMonth();
  }

  const out: Array<{ key: string; label: string; fullLabel: string; isFuture: boolean; isCurrent: boolean; inDateRange: boolean }> = [];
  for (let i = 0; i < monthCount; i++) {
    const d = new Date(Date.UTC(startYear, startMonth + i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const key = `${y}-${String(m + 1).padStart(2, "0")}`;
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const mStart = `${key}-01`;
    const mEnd = `${key}-${String(lastDay).padStart(2, "0")}`;
    const label = SHORT_MONTHS[m] || key;
    const fullLabel = `${label} ${y}`;
    const isFuture = key > curMonthKey;
    const isCurrent = key === curMonthKey;
    const inDateRange = (!startDate || mEnd >= startDate) && (!endDate || mStart <= endDate);
    out.push({ key, label, fullLabel, isFuture, isCurrent, inDateRange });
  }
  return out;
}

function buildMonthlyTrendSeries(params: {
  timeline: Array<{ key: string; label: string; fullLabel: string; isFuture: boolean; isCurrent: boolean; inDateRange: boolean }>;
  receipts: Array<{ receipt_date?: string; total_paise?: number }>;
  dues: Array<{ due_date?: string; net_paise?: number; balance_paise?: number; status?: string }>;
}): MonthlyTrendPoint[] {
  const { timeline, receipts, dues } = params;
  const collectedByMonth: Record<string, number> = {};
  const billedByMonth: Record<string, number> = {};

  for (const r of receipts) {
    const k = r.receipt_date?.slice(0, 7);
    if (k) collectedByMonth[k] = (collectedByMonth[k] || 0) + (Number(r.total_paise) || 0);
  }
  for (const d of dues) {
    if (d.status === "cancelled" || d.status === "waived") continue;
    const k = d.due_date?.slice(0, 7);
    if (k) {
      const net = d.net_paise !== undefined ? Number(d.net_paise) : Number(d.balance_paise) || 0;
      billedByMonth[k] = (billedByMonth[k] || 0) + (Number.isFinite(net) ? net : 0);
    }
  }

  return timeline.map((slot) => ({
    month: slot.key,
    label: slot.label,
    fullLabel: slot.fullLabel,
    collectedPaise: collectedByMonth[slot.key] || 0,
    billedPaise: billedByMonth[slot.key] || 0,
    isFuture: slot.isFuture,
    isCurrent: slot.isCurrent,
    inDateRange: slot.inDateRange,
  }));
}

/**
 * Retrieves high-level dashboard financial KPIs and monthly collection trends.
 */
export async function getFeeDashboardMetrics(params: {
  schoolId: string;
  academicYearId?: string;
  classId?: string;
  startDate?: string;
  endDate?: string;
}): Promise<DashboardMetricsResult> {
  const { schoolId, academicYearId, classId, startDate, endDate } = params;
  const validSchoolId = cleanUUID(schoolId);

  if (isSupabaseConfigured) {
    if (!validSchoolId) {
      throw new Error("Invalid school identifier for fee dashboard metrics.");
    }

    const { data, error } = await supabase.rpc("get_fee_dashboard_metrics", {
      p_school_id: validSchoolId,
      p_academic_year_id: cleanUUID(academicYearId),
      p_class_id: cleanUUID(classId),
      p_start_date: startDate || null,
      p_end_date: endDate || null,
    });

    if (error || !data) {
      throw new Error(error?.message || "Failed to load fee dashboard metrics from Supabase.");
    }

    const todayStr = getTodayIST();
    const isV2Rpc = Number(data.trendVersion) >= 2 && data.grossOverduePaise !== undefined;

    if (isV2Rpc) {
      const rawTrend: MonthlyTrendPoint[] = Array.isArray(data.monthlyTrend) ? data.monthlyTrend : [];
      const curMonthKey = todayStr.slice(0, 7);
      const normalizedTrend = rawTrend.map((m) => {
        const y = Number(m.month?.slice(0, 4)) || 0;
        const monIdx = (Number(m.month?.slice(5, 7)) || 1) - 1;
        return {
          ...m,
          label: m.label || SHORT_MONTHS[monIdx] || m.month,
          fullLabel: m.fullLabel || `${SHORT_MONTHS[monIdx] || m.label} ${y}`,
          isFuture: m.isFuture !== undefined ? Boolean(m.isFuture) : m.month > curMonthKey,
          isCurrent: m.isCurrent !== undefined ? Boolean(m.isCurrent) : m.month === curMonthKey,
          inDateRange: m.inDateRange !== undefined ? Boolean(m.inDateRange) : true,
        };
      });

      return {
        totalCollectedPaise: Number(data.totalCollectedPaise) || 0,
        totalRefundedPaise: Number(data.totalRefundedPaise) || 0,
        totalAllocatedPaidPaise: Number(data.totalAllocatedPaidPaise) || 0,
        availableAdvanceCreditPaise: Number(data.availableAdvanceCreditPaise) || 0,
        eligibleAdvanceCreditPaise: Number(data.eligibleAdvanceCreditPaise) || 0,
        thisMonthCollectedPaise: Number(data.thisMonthCollectedPaise) || 0,
        lastMonthCollectedPaise: Number(data.lastMonthCollectedPaise) || 0,
        todayCollectedPaise: Number(data.todayCollectedPaise) || 0,
        grossOutstandingPaise: Number(data.grossOutstandingPaise) || 0,
        totalOutstandingPaise: Number(data.totalOutstandingPaise) || 0,
        grossOverduePaise: Number(data.grossOverduePaise) || 0,
        totalOverduePaise: Number(data.totalOverduePaise) || 0,
        pendingCurrentPaise: Number(data.pendingCurrentPaise) || 0,
        totalGrossBilledPaise: Number(data.totalGrossBilledPaise) || 0,
        totalConcessionsPaise: Number(data.totalConcessionsPaise) || 0,
        totalNetBilledPaise: Number(data.totalNetBilledPaise) || 0,
        totalStudentsCount: Number(data.totalStudentsCount) || 0,
        studentsWithDuesCount: Number(data.studentsWithDuesCount) || 0,
        overdueStudentsCount: Number(data.overdueStudentsCount) || 0,
        collectionRatePct: Number(data.collectionRatePct) || 0,
        feeSettlementRatePct: Number(data.feeSettlementRatePct) || 0,
        monthChangePct: data.monthChangePct !== null ? Number(data.monthChangePct) : null,
        monthlyTrend: normalizedTrend,
        currentYearGrossBilledPaise:
          data.currentYearGrossBilledPaise !== undefined
            ? Number(data.currentYearGrossBilledPaise) || 0
            : Number(data.totalGrossBilledPaise) || 0,
        currentYearNetBilledPaise:
          data.currentYearNetBilledPaise !== undefined
            ? Number(data.currentYearNetBilledPaise) || 0
            : Number(data.totalNetBilledPaise) || 0,
        currentYearPaidPaise:
          data.currentYearPaidPaise !== undefined
            ? Number(data.currentYearPaidPaise) || 0
            : Number(data.totalAllocatedPaidPaise) || 0,
        currentYearOutstandingPaise:
          data.currentYearOutstandingPaise !== undefined
            ? Number(data.currentYearOutstandingPaise) || 0
            : Number(data.grossOutstandingPaise) || 0,
        currentYearCollectionRatePct:
          data.currentYearCollectionRatePct !== undefined
            ? Number(data.currentYearCollectionRatePct) || 0
            : Number(data.feeSettlementRatePct) || 0,
        previousYearOriginalPaise: Number(data.previousYearOriginalPaise) || 0,
        previousYearAdjustmentsPaise: Number(data.previousYearAdjustmentsPaise) || 0,
        previousYearAdjustedNetPaise: Number(data.previousYearAdjustedNetPaise) || 0,
        previousYearRecoveredPaise: Number(data.previousYearRecoveredPaise) || 0,
        previousYearOutstandingPaise: Number(data.previousYearOutstandingPaise) || 0,
        previousYearStudentsCount: Number(data.previousYearStudentsCount) || 0,
      };
    }

    // Backfill path against live pre-migration RPC: ensures accurate chronological AY trend,
    // grossOverduePaise, dateRangeFilter & classFilter consistency, and zero ₹2,000 overdue drift.
    const cleanAy = cleanUUID(academicYearId);
    const cleanCls = cleanUUID(classId);

    const [tYear, tMonth] = todayStr.split("-").map(Number);
    const curMonthPfx = todayStr.slice(0, 7);
    const prevMonthDate = new Date(Date.UTC(tYear, tMonth - 2, 1));
    const lstMonthPfx = `${prevMonthDate.getUTCFullYear()}-${String(prevMonthDate.getUTCMonth() + 1).padStart(2, "0")}`;

    let duesQ = supabase
      .from("student_dues")
      .select("student_id, source, gross_paise, concession_paise, net_paise, paid_paise, balance_paise, status, due_date")
      .eq("school_id", validSchoolId)
      .neq("status", "cancelled");
    if (cleanAy) duesQ = duesQ.eq("academic_year_id", cleanAy);
    if (startDate) duesQ = duesQ.gte("due_date", startDate);
    if (endDate) duesQ = duesQ.lte("due_date", endDate);

    let rcptQ = supabase
      .from("fee_receipts")
      .select("student_id, total_paise, receipt_date")
      .eq("school_id", validSchoolId)
      .eq("status", "active");
    if (cleanAy) rcptQ = rcptQ.eq("academic_year_id", cleanAy);
    if (startDate) rcptQ = rcptQ.gte("receipt_date", startDate);
    if (endDate) rcptQ = rcptQ.lte("receipt_date", endDate);

    let credQ = supabase
      .from("fee_credits")
      .select("student_id, remaining_paise, academic_year_id")
      .eq("school_id", validSchoolId)
      .gt("remaining_paise", 0);
    if (cleanAy) credQ = credQ.or(`academic_year_id.is.null,academic_year_id.eq.${cleanAy}`);

    let refQ = supabase
      .from("fee_refunds")
      .select("student_id, amount_paise, paid_at, updated_at")
      .eq("school_id", validSchoolId)
      .eq("status", "paid");
    if (cleanAy) refQ = refQ.eq("academic_year_id", cleanAy);

    let enrQ = supabase
      .from("student_enrollments")
      .select("student_id, class_id, status, created_at")
      .eq("school_id", validSchoolId)
      .in("status", ["active", "enrolled"])
      .order("created_at", { ascending: false });
    if (cleanAy) enrQ = enrQ.eq("academic_year_id", cleanAy);

    const [ayRes, stuRes, enrRes, duesRes, rcptRes, credRes, refRes] = await Promise.all([
      supabase.from("academic_years").select("id, start_date, end_date, is_current, start_year").eq("school_id", validSchoolId).order("start_year", { ascending: false }),
      supabase.from("students").select("id, admission_class_id, previous_year_balance_paise, status, deleted_at").eq("school_id", validSchoolId).is("deleted_at", null),
      enrQ,
      duesQ,
      rcptQ,
      credQ,
      refQ,
    ]);

    const ayRows = ayRes.data || [];
    const targetAy =
      (cleanAy ? ayRows.find((a: any) => a.id === cleanAy) : null) ||
      ayRows.find((a: any) => a.is_current) ||
      ayRows[0] ||
      null;

    const latestClsByStudent = new Map<string, string>();
    for (const row of enrRes.data || []) {
      if (!latestClsByStudent.has((row as any).student_id) && (row as any).class_id) {
        latestClsByStudent.set((row as any).student_id, (row as any).class_id);
      }
    }

    const rosterStudents = (stuRes.data || [])
      .filter((s: any) => !s.status || s.status === "active" || s.status === "enrolled")
      .map((s: any) => ({
        ...s,
        effective_class_id: latestClsByStudent.get(s.id) || s.admission_class_id || null,
      }))
      .filter((s: any) => !cleanCls || s.effective_class_id === cleanCls);

    const rosterIds = new Set<string>(rosterStudents.map((s: any) => s.id));
    const duesRows = (duesRes.data || []).filter((d: any) => rosterIds.has(d.student_id));
    const rcptRows = (rcptRes.data || []).filter((r: any) => rosterIds.has(r.student_id));
    const credRows = (credRes.data || []).filter((c: any) => rosterIds.has(c.student_id));
    const refRows = (refRes.data || []).filter((fr: any) => {
      if (!rosterIds.has(fr.student_id)) return false;
      const refDate = String(fr.paid_at || fr.updated_at || "").slice(0, 10);
      if (startDate && refDate < startDate) return false;
      if (endDate && refDate > endDate) return false;
      return true;
    });

    const totalRefundedPaise = refRows.reduce((s: number, fr: any) => s + (Number(fr.amount_paise) || 0), 0);

    const totalCollectedPaise = rcptRows.reduce((s: number, r: any) => s + (Number(r.total_paise) || 0), 0);
    let thisMonthCollectedPaise = 0;
    let lastMonthCollectedPaise = 0;
    let todayCollectedPaise = 0;
    for (const r of rcptRows) {
      const rd = String(r.receipt_date || "");
      if (rd.startsWith(curMonthPfx) && rd <= todayStr) thisMonthCollectedPaise += Number(r.total_paise) || 0;
      if (rd.startsWith(lstMonthPfx)) lastMonthCollectedPaise += Number(r.total_paise) || 0;
      if (rd === todayStr) todayCollectedPaise += Number(r.total_paise) || 0;
    }

    const duesByStu = new Map<string, any[]>();
    for (const d of duesRows) {
      if (!duesByStu.has(d.student_id)) duesByStu.set(d.student_id, []);
      duesByStu.get(d.student_id)!.push(d);
    }
    const credByStu = new Map<string, number>();
    let availableAdvanceCreditPaise = 0;
    for (const c of credRows) {
      const rem = Number(c.remaining_paise) || 0;
      availableAdvanceCreditPaise += rem;
      credByStu.set(c.student_id, (credByStu.get(c.student_id) || 0) + rem);
    }

    let totalGrossBilledPaise = 0;
    let totalConcessionsPaise = 0;
    let totalNetBilledPaise = 0;
    let totalAllocatedPaidPaise = 0;
    let grossOutstandingPaise = 0;
    let totalOutstandingPaise = 0;
    let grossOverduePaise = 0;
    let totalOverduePaise = 0;
    let studentsWithDuesCount = 0;
    let overdueStudentsCount = 0;

    for (const stu of rosterStudents) {
      const sDues = duesByStu.get(stu.id) || [];
      const hasBookedOpening = sDues.some((d) =>
        ["carry_forward", "previous_balance", "opening_balance"].includes(String(d.source || ""))
      );
      const unbookedPrev = !startDate && !endDate && !hasBookedOpening ? Number(stu.previous_year_balance_paise) || 0 : 0;

      let sGross = unbookedPrev;
      let sConc = 0;
      let sNet = unbookedPrev;
      let sPaid = 0;
      let sBal = unbookedPrev;
      let sOvd = 0;

      for (const d of sDues) {
        sGross += Number(d.gross_paise) || 0;
        sConc += Number(d.concession_paise) || 0;
        sNet += Number(d.net_paise) || 0;
        sPaid += Number(d.paid_paise) || 0;
        if (d.status !== "waived" && d.status !== "carried_forward") {
          const b = Number(d.balance_paise) || 0;
          sBal += b;
          if (d.due_date && d.due_date < todayStr && b > 0) {
            sOvd += b;
          }
        }
      }

      const cred = credByStu.get(stu.id) || 0;
      const netBal = Math.max(0, sBal - cred);
      const netOvd = Math.min(netBal, Math.max(0, sOvd - cred));

      if (netBal > 0) studentsWithDuesCount++;
      if (netOvd > 0) overdueStudentsCount++;

      totalGrossBilledPaise += sGross;
      totalConcessionsPaise += sConc;
      totalNetBilledPaise += sNet;
      totalAllocatedPaidPaise += sPaid;
      grossOutstandingPaise += sBal;
      totalOutstandingPaise += netBal;
      grossOverduePaise += sOvd;
      totalOverduePaise += netOvd;
    }

    const eligibleAdvanceCreditPaise = Math.max(0, grossOutstandingPaise - totalOutstandingPaise);
    const pendingCurrentPaise = Math.max(0, totalOutstandingPaise - totalOverduePaise);
    const feeSettlementRatePct =
      totalNetBilledPaise > 0
        ? Math.min(100, Math.round((totalAllocatedPaidPaise / totalNetBilledPaise) * 1000) / 10)
        : 0;
    const collectionRatePct =
      totalNetBilledPaise > 0
        ? Math.min(100, Math.round((totalCollectedPaise / totalNetBilledPaise) * 1000) / 10)
        : 0;
    const monthChangePct =
      lastMonthCollectedPaise > 0
        ? Math.round(((thisMonthCollectedPaise - lastMonthCollectedPaise) / lastMonthCollectedPaise) * 1000) / 10
        : null;

    const timeline = buildMonthTimeline({
      academicYearStart: targetAy?.start_date,
      academicYearEnd: targetAy?.end_date,
      todayDate: todayStr,
      startDate,
      endDate,
    });
    const monthlyTrend = buildMonthlyTrendSeries({
      timeline,
      receipts: rcptRows,
      dues: duesRows,
    });

    return {
      totalCollectedPaise,
      totalRefundedPaise,
      totalAllocatedPaidPaise,
      availableAdvanceCreditPaise,
      eligibleAdvanceCreditPaise,
      thisMonthCollectedPaise,
      lastMonthCollectedPaise,
      todayCollectedPaise,
      grossOutstandingPaise,
      totalOutstandingPaise,
      grossOverduePaise,
      totalOverduePaise,
      pendingCurrentPaise,
      totalGrossBilledPaise,
      totalConcessionsPaise,
      totalNetBilledPaise,
      totalStudentsCount: rosterStudents.length,
      studentsWithDuesCount,
      overdueStudentsCount,
      collectionRatePct,
      feeSettlementRatePct,
      monthChangePct,
      monthlyTrend,
    };
  }

  // Offline / Node test suite path only (!isSupabaseConfigured)
  const todayDate = getTodayIST();
  const [tYear, tMonth] = todayDate.split("-").map(Number);
  const curMonthPfx = todayDate.slice(0, 7);
  const prevMonthDate = new Date(Date.UTC(tYear, tMonth - 2, 1));
  const lstMonthPfx = `${prevMonthDate.getUTCFullYear()}-${String(prevMonthDate.getUTCMonth() + 1).padStart(2, "0")}`;

  let allReceipts = lsGet<FeeReceipt>(`myzkool_fee_receipts_${schoolId}`);
  let allDues = lsGet<any>(`myzkool_student_dues_${schoolId}`);
  const creditsData = lsGet<any>(`myzkool_fee_credits_${schoolId}`);
  let studentsData = lsGet<any>(`myzkool_students_${schoolId}`);
  const enrollmentsList = lsGet<any>(`myzkool_student_enrollments_${schoolId}`);
  let refundsList = lsGet<any>(`myzkool_fee_refunds_${schoolId}`);
  const ayList = lsGet<any>(`myzkool_academic_years_${schoolId}`);

  // Filter by class if needed
  let classStudentIds: Set<string> | null = null;
  if (classId) {
    classStudentIds = new Set<string>();
    for (const e of enrollmentsList) {
      if (e.class_id === classId && (e.status === "active" || e.status === "enrolled")) {
        classStudentIds.add(e.student_id);
      }
    }
    for (const s of studentsData) {
      if (s.class_id === classId || s.admission_class_id === classId) {
        classStudentIds.add(s.id);
      }
    }
    allDues = allDues.filter((d: any) => classStudentIds!.has(d.student_id));
    allReceipts = allReceipts.filter((r: any) => classStudentIds!.has(r.student_id));
    studentsData = studentsData.filter((s: any) => classStudentIds!.has(s.id));
    refundsList = refundsList.filter((fr: any) => classStudentIds!.has(fr.student_id));
  }

  const activeReceipts = allReceipts.filter((r) => {
    if (r.status !== "active") return false;
    if (academicYearId && r.academic_year_id && r.academic_year_id !== academicYearId) return false;
    if (startDate && r.receipt_date < startDate) return false;
    if (endDate && r.receipt_date > endDate) return false;
    return true;
  });

  const dateFilteredDues =
    startDate || endDate
      ? allDues.filter((d: any) => {
          if (startDate && (!d.due_date || d.due_date < startDate)) return false;
          if (endDate && (!d.due_date || d.due_date > endDate)) return false;
          return true;
        })
      : allDues;

  const totalRefundedPaise = refundsList
    .filter((fr: any) => {
      if (fr.status !== "paid") return false;
      if (academicYearId && fr.academic_year_id && fr.academic_year_id !== academicYearId) return false;
      const dStr = String(fr.paid_at || fr.updated_at || "").slice(0, 10);
      if (startDate && dStr < startDate) return false;
      if (endDate && dStr > endDate) return false;
      return true;
    })
    .reduce((s: number, fr: any) => s + (Number(fr.amount_paise) || 0), 0);

  let thisMonthPaise = 0;
  let lastMonthPaise = 0;
  let todayPaise = 0;
  for (const r of activeReceipts) {
    if (r.receipt_date.startsWith(curMonthPfx)) thisMonthPaise += Number(r.total_paise) || 0;
    if (r.receipt_date.startsWith(lstMonthPfx)) lastMonthPaise += Number(r.total_paise) || 0;
    if (r.receipt_date === todayDate) todayPaise += Number(r.total_paise) || 0;
  }

  const authSummary = computeAuthoritativeFinancialSummary({
    dues: dateFilteredDues,
    credits: creditsData,
    receipts: activeReceipts,
    students: studentsData,
    academicYearId: academicYearId || undefined,
    asOfDateStr: todayDate,
  });

  const matchedAy =
    (academicYearId ? ayList.find((y: any) => y.id === academicYearId) : null) ||
    ayList.find((y: any) => y.is_current) ||
    null;

  const timeline = buildMonthTimeline({
    academicYearStart: matchedAy?.start_date || (matchedAy?.start_year ? `${matchedAy.start_year}-04-01` : null),
    academicYearEnd: matchedAy?.end_date || (matchedAy?.end_year ? `${matchedAy.end_year}-03-31` : null),
    todayDate,
    startDate,
    endDate,
  });
  const ayScopedDues = dateFilteredDues.filter(
    (d: any) => !academicYearId || !d.academic_year_id || d.academic_year_id === academicYearId
  );
  const monthlyTrend = buildMonthlyTrendSeries({
    timeline,
    receipts: activeReceipts,
    dues: ayScopedDues,
  });

  const monthChangePct =
    lastMonthPaise > 0
      ? Math.round(((thisMonthPaise - lastMonthPaise) / lastMonthPaise) * 100)
      : null;

  const feeSettlementRatePct =
    authSummary.total_net_billed_paise > 0
      ? Math.min(100, Math.round((authSummary.total_allocated_paid_paise / authSummary.total_net_billed_paise) * 1000) / 10)
      : 0;

  // Separate Current Year Fees vs Previous Year Balance cleanly
  let curYrGross = 0;
  let curYrNet = 0;
  let curYrPaid = 0;
  let curYrOutstanding = 0;
  let prevYrOrig = 0;
  let prevYrNet = 0;
  let prevYrPaid = 0;
  let prevYrOutstanding = 0;
  const prevStudents = new Set<string>();

  for (const d of ayScopedDues) {
    if (d.status === "cancelled") continue;
    const isCf = d.source === "carry_forward";
    const g = Number(d.gross_paise ?? d.net_paise ?? 0);
    const n = Number(d.net_paise ?? Math.max(0, g - Number(d.concession_paise || 0)));
    const p = Number(d.paid_paise || 0);
    const b = d.status === "waived" || d.status === "carried_forward" ? 0 : Math.max(0, Number(d.balance_paise ?? n - p));
    if (isCf) {
      prevYrOrig += Number(d.original_gross_paise ?? g);
      prevYrNet += n;
      prevYrPaid += p;
      prevYrOutstanding += b;
      if (b > 0) prevStudents.add(d.student_id);
    } else {
      curYrGross += g;
      curYrNet += n;
      curYrPaid += p;
      curYrOutstanding += b;
    }
  }
  const curYrRate =
    curYrNet > 0 ? Math.min(100, Math.round((curYrPaid / curYrNet) * 1000) / 10) : 0;

  return {
    totalCollectedPaise: authSummary.total_collected_paise,
    totalRefundedPaise,
    totalAllocatedPaidPaise: authSummary.total_allocated_paid_paise,
    availableAdvanceCreditPaise: authSummary.total_advance_credit_paise,
    eligibleAdvanceCreditPaise: Math.max(0, authSummary.total_gross_pending_paise - authSummary.net_outstanding_paise),
    thisMonthCollectedPaise: thisMonthPaise,
    lastMonthCollectedPaise: lastMonthPaise,
    todayCollectedPaise: todayPaise,
    grossOutstandingPaise: authSummary.total_gross_pending_paise,
    totalOutstandingPaise: authSummary.net_outstanding_paise,
    grossOverduePaise: authSummary.total_gross_overdue_paise,
    totalOverduePaise: authSummary.net_overdue_paise,
    pendingCurrentPaise: Math.max(0, authSummary.net_outstanding_paise - authSummary.net_overdue_paise),
    totalGrossBilledPaise: authSummary.total_gross_billed_paise,
    totalConcessionsPaise: authSummary.total_concessions_paise,
    totalNetBilledPaise: authSummary.total_net_billed_paise,
    totalStudentsCount: authSummary.total_students_count,
    studentsWithDuesCount: authSummary.distinct_students_with_dues_count,
    overdueStudentsCount: authSummary.distinct_students_overdue_count,
    collectionRatePct: authSummary.collection_rate_pct,
    feeSettlementRatePct,
    monthChangePct,
    monthlyTrend,
    currentYearGrossBilledPaise: curYrGross,
    currentYearNetBilledPaise: curYrNet,
    currentYearPaidPaise: curYrPaid,
    currentYearOutstandingPaise: curYrOutstanding,
    currentYearCollectionRatePct: curYrRate,
    previousYearOriginalPaise: prevYrOrig,
    previousYearAdjustmentsPaise: prevYrNet - prevYrOrig,
    previousYearAdjustedNetPaise: prevYrNet,
    previousYearRecoveredPaise: prevYrPaid,
    previousYearOutstandingPaise: prevYrOutstanding,
    previousYearStudentsCount: prevStudents.size,
  };
}

/**
 * Retrieves paginated, searchable recent fee collection receipts.
 */
export async function getDashboardRecentCollections(params: {
  schoolId: string;
  academicYearId?: string;
  classId?: string;
  status?: string;
  paymentMode?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedResult<DashboardRecentTransaction>> {
  const { schoolId, academicYearId, classId, status, paymentMode, search, page = 1, pageSize = 10 } = params;
  const validSchoolId = cleanUUID(schoolId);

  if (isSupabaseConfigured) {
    if (!validSchoolId) {
      throw new Error("Invalid school identifier for recent collections.");
    }
    const { data, error } = await supabase.rpc("get_dashboard_recent_collections", {
      p_school_id: validSchoolId,
      p_academic_year_id: cleanUUID(academicYearId),
      p_class_id: cleanUUID(classId),
      p_status: status && status !== "all" ? status : null,
      p_payment_mode: paymentMode && paymentMode !== "all" ? paymentMode : null,
      p_search: search && search.trim() ? search.trim() : null,
      p_page: Math.max(1, page),
      p_page_size: Math.max(1, pageSize),
    });

    if (error || !data) {
      throw new Error(error?.message || "Failed to load recent fee collections.");
    }

    return {
      items: Array.isArray(data.items) ? data.items : [],
      total: Number(data.total) || 0,
      page: Number(data.page) || 1,
      pageSize: Number(data.pageSize) || 10,
      totalPages: Number(data.totalPages) || 1,
    };
  }

  // Offline / Node test suite fallback (!isSupabaseConfigured)
  const { receipts: allReceipts } = await getReceipts(schoolId, undefined, academicYearId);
  const students = lsGet<any>(`myzkool_students_${schoolId}`);
  const classes = lsGet<any>(`myzkool_classes_${schoolId}`);
  const enrollments = lsGet<any>(`myzkool_student_enrollments_${schoolId}`);
  const payments = lsGet<any>(`myzkool_fee_payments_${schoolId}`);

  const sMap = new Map(students.map((s: any) => [s.id, s]));
  const cMap = new Map(classes.map((c: any) => [c.id, c.name]));
  const eMap = new Map(enrollments.filter((e: any) => e.status === "active").map((e: any) => [e.student_id, e.class_id]));
  const pMap = new Map(payments.map((p: any) => [p.receipt_id, p.mode]));

  let filtered = allReceipts.map((r) => {
    const s = sMap.get(r.student_id);
    const clsId = eMap.get(r.student_id) || (s ? (s.class_id || s.admission_class_id) : undefined);
    const clsName = (clsId && cMap.get(clsId)) || "—";
    const mode = pMap.get(r.id) || r.source || "cash";
    const sName = s ? `${s.first_name || ""} ${s.last_name || ""}`.trim() : "Student";
    const admNo = s?.admission_no || "—";

    return {
      id: r.id,
      receipt_no: r.receipt_no,
      student_id: r.student_id,
      student_name: sName,
      admission_no: admNo,
      class_name: clsName,
      class_id: clsId,
      total_paise: r.total_paise,
      payment_mode: mode,
      receipt_date: r.receipt_date,
      status: r.status,
    };
  });

  if (classId) {
    filtered = filtered.filter((r) => r.class_id === classId);
  }
  if (status && status !== "all") {
    filtered = filtered.filter((r) => r.status === status);
  }
  if (paymentMode && paymentMode !== "all") {
    filtered = filtered.filter((r) => r.payment_mode.toLowerCase() === paymentMode.toLowerCase());
  }
  if (search) {
    const q = search.toLowerCase();
    filtered = filtered.filter(
      (r) =>
        r.receipt_no.toLowerCase().includes(q) ||
        r.student_name.toLowerCase().includes(q) ||
        r.admission_no.toLowerCase().includes(q)
    );
  }

  const total = filtered.length;
  const totalPages = Math.ceil(total / pageSize) || 1;
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return { items, total, page, pageSize, totalPages };
}

/**
 * Retrieves paginated top pending student dues with overdue days.
 */
export async function getDashboardTopPendingDues(params: {
  schoolId: string;
  academicYearId?: string;
  classId?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedResult<DashboardTopPendingDue>> {
  const { schoolId, academicYearId, classId, search, page = 1, pageSize = 10 } = params;
  const validSchoolId = cleanUUID(schoolId);

  if (isSupabaseConfigured) {
    if (!validSchoolId) {
      throw new Error("Invalid school identifier for pending dues.");
    }
    const { data, error } = await supabase.rpc("get_dashboard_top_pending_dues", {
      p_school_id: validSchoolId,
      p_academic_year_id: cleanUUID(academicYearId),
      p_class_id: cleanUUID(classId),
      p_search: search && search.trim() ? search.trim() : null,
      p_page: Math.max(1, page),
      p_page_size: Math.max(1, pageSize),
    });

    if (error || !data) {
      throw new Error(error?.message || "Failed to load top pending dues.");
    }

    return {
      items: Array.isArray(data.items) ? data.items : [],
      total: Number(data.total) || 0,
      page: Number(data.page) || 1,
      pageSize: Number(data.pageSize) || 10,
      totalPages: Number(data.totalPages) || 1,
    };
  }

  // Offline / Node test suite fallback (!isSupabaseConfigured)
  const todayDate = getTodayIST();
  let allDues = lsGet<any>(`myzkool_student_dues_${schoolId}`);
  let creditsData = lsGet<any>(`myzkool_fee_credits_${schoolId}`);
  let studentsData = lsGet<any>(`myzkool_students_${schoolId}`);
  let classes = lsGet<any>(`myzkool_classes_${schoolId}`);
  let enrollments = lsGet<any>(`myzkool_student_enrollments_${schoolId}`);

  const sMap = new Map(studentsData.map((s: any) => [s.id, s]));
  const cMap = new Map(classes.map((c: any) => [c.id, c.name]));
  const eMap = new Map(enrollments.filter((e: any) => e.status === "active").map((e: any) => [e.student_id, e.class_id]));

  if (classId) {
    const studentIdsInClass = new Set(
      enrollments.filter((e: any) => e.class_id === classId && e.status === "active").map((e: any) => e.student_id)
    );
    allDues = allDues.filter((d: any) => studentIdsInClass.has(d.student_id));
    studentsData = studentsData.filter((s: any) => studentIdsInClass.has(s.id));
  }

  const authSummary = computeAuthoritativeFinancialSummary({
    dues: allDues,
    credits: creditsData,
    students: studentsData,
    academicYearId: academicYearId || undefined,
    asOfDateStr: todayDate,
  });

  let studentsList = Array.from(authSummary.studentsMap.values())
    .filter((s) => s.net_pending_paise > 0)
    .map((sBreakdown) => {
      const s = sMap.get(sBreakdown.student_id);
      const clsId = eMap.get(sBreakdown.student_id) || (s ? (s.class_id || s.admission_class_id) : undefined);
      const clsName = (clsId && cMap.get(clsId)) || "—";
      const sName = s ? `${s.first_name || ""} ${s.last_name || ""}`.trim() : "Student";
      const admNo = s?.admission_no || "—";
      let daysPastDue = 0;
      if (sBreakdown.earliest_overdue_date && sBreakdown.earliest_overdue_date < todayDate) {
        daysPastDue = Math.floor(
          (new Date(todayDate).getTime() - new Date(sBreakdown.earliest_overdue_date).getTime()) / 86400000
        );
      }

      return {
        studentId: sBreakdown.student_id,
        studentName: sName,
        admissionNo: admNo,
        className: clsName,
        balancePaise: sBreakdown.net_pending_paise,
        daysPastDue,
        earliestOverdueDate: sBreakdown.earliest_overdue_date,
      };
    })
    .sort((a, b) => b.balancePaise - a.balancePaise);

  if (search) {
    const q = search.toLowerCase();
    studentsList = studentsList.filter(
      (s) => s.studentName.toLowerCase().includes(q) || s.admissionNo.toLowerCase().includes(q)
    );
  }

  const total = studentsList.length;
  const totalPages = Math.ceil(total / pageSize) || 1;
  const start = (page - 1) * pageSize;
  const items = studentsList.slice(start, start + pageSize);

  return { items, total, page, pageSize, totalPages };
}
