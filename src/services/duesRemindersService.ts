/**
 * Dues & Reminders Service
 * 
 * Provides production-ready data layer for:
 * - Real-time student fee balances, overdue analysis, and metrics
 * - Reminder template management with dynamic variables
 * - WhatsApp & SMS bulk reminder dispatch and scheduling
 * - De-duplication and re-verification of balances prior to sending
 * - Full delivery history and failure retry management
 */

import { supabase, isSupabaseConfigured } from "../lib/supabase";
import { getSchoolInvoices } from "./invoiceService";
import { formatPaiseCompact } from "../lib/amountInWords";
import type {
  DuesReminderRow,
  StudentGroupedDueRow,
  DuesSummaryMetrics,
  ReminderTemplate,
  ReminderDispatchLog,
  SendRemindersPayload,
  SendRemindersResult,
  DueStatusType,
} from "../types/duesReminders";
import type { FeeReminderRule, FeeFollowup } from "../types/feeOperations";
import type { StudentInvoice } from "../types/fees";
import {
  computeAuthoritativeFinancialSummary,
  getTodayIST,
} from "./feeCalculationService";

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

function formatDisplayDate(dateStr: string): string {
  if (!dateStr) return "-";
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

const AVATAR_COLORS = [
  { bg: "#EBF2FE", text: "#2563EB" }, // blue
  { bg: "#F3E8FF", text: "#7E22CE" }, // purple
  { bg: "#ECFDF5", text: "#059669" }, // emerald
  { bg: "#FEF3C7", text: "#D97706" }, // amber
  { bg: "#FFE4E6", text: "#E11D48" }, // rose
  { bg: "#E0F2FE", text: "#0284C7" }, // sky
  { bg: "#F1F5F9", text: "#475569" }, // slate
];

function getAvatarForName(name: string): { bg: string; text: string; initials: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials = parts.length >= 2
    ? (parts[0][0] + parts[1][0]).toUpperCase()
    : (name.slice(0, 2) || "ST").toUpperCase();

  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const colorIndex = Math.abs(hash) % AVATAR_COLORS.length;
  const color = AVATAR_COLORS[colorIndex];
  return { bg: color.bg, text: color.text, initials };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. DEFAULT TEMPLATES SEED
// ─────────────────────────────────────────────────────────────────────────────
export const DEFAULT_REMINDER_TEMPLATES: (Omit<ReminderTemplate, "schoolId" | "createdAt" | "updatedAt"> & { id: string })[] = [
  {
    id: "tpl_default",
    name: "Payment Reminder (Default)",
    purpose: "general",
    channel: "whatsapp",
    body: `Dear Parent,\nThis is a reminder that a fee balance of ₹{amount} is pending for your child, {student_name} (Class {class_section}).\nInvoice: {invoice_no}\nDue Date: {due_date}\nPlease complete the payment at the earliest. For any assistance, contact the school office.\n- {school_name}`,
    variables: ["student_name", "parent_name", "class_section", "amount", "invoice_no", "due_date", "school_name"],
    isActive: true,
  },
  {
    id: "tpl_upcoming",
    name: "Upcoming Fee Due",
    purpose: "upcoming",
    channel: "whatsapp",
    body: `Dear Parent,\nThis is an advance notice that fee invoice {invoice_no} amounting to ₹{amount} for {student_name} (Class {class_section}) will be due on {due_date}.\nPlease plan payment accordingly.\n- {school_name}`,
    variables: ["student_name", "parent_name", "class_section", "amount", "invoice_no", "due_date", "school_name"],
    isActive: true,
  },
  {
    id: "tpl_due_today",
    name: "Due Today",
    purpose: "due_today",
    channel: "whatsapp",
    body: `Dear Parent,\nFriendly reminder that the school fee of ₹{amount} for {student_name} (Class {class_section}) is due today ({due_date}).\nInvoice: {invoice_no}\nKindly make the payment today to avoid late fees.\n- {school_name}`,
    variables: ["student_name", "parent_name", "class_section", "amount", "invoice_no", "due_date", "school_name"],
    isActive: true,
  },
  {
    id: "tpl_overdue",
    name: "Overdue Fee Notice",
    purpose: "overdue",
    channel: "whatsapp",
    body: `URGENT: Dear Parent, the fee payment of ₹{amount} for {student_name} (Class {class_section}) is overdue since {due_date}.\nInvoice: {invoice_no}\nPlease clear the outstanding dues immediately.\n- {school_name}`,
    variables: ["student_name", "parent_name", "class_section", "amount", "invoice_no", "due_date", "school_name"],
    isActive: true,
  },
  {
    id: "tpl_partial",
    name: "Partial Payment Follow-up",
    purpose: "partial",
    channel: "whatsapp",
    body: `Dear Parent,\nThank you for your recent payment. A remaining balance of ₹{amount} is still outstanding for {student_name} against Invoice {invoice_no}.\nPlease arrange for settlement at your earliest convenience.\n- {school_name}`,
    variables: ["student_name", "parent_name", "class_section", "amount", "invoice_no", "due_date", "school_name"],
    isActive: true,
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// 2. LOAD DATA: INVOICES, METRICS & REMINDER STATUSES
// ─────────────────────────────────────────────────────────────────────────────
export async function loadDuesAndRemindersData(
  schoolId: string,
  options: { academicYearId?: string } = {}
): Promise<{
  rows: DuesReminderRow[];
  studentRows: StudentGroupedDueRow[];
  metrics: DuesSummaryMetrics;
  classes: { id: string; name: string }[];
  sections: { id: string; name: string; class_id: string }[];
  academicYears: { id: string; name: string; is_current?: boolean }[];
  terms: { id: string; name: string; term_code?: string }[];
}> {
  const todayStr = getTodayIST();
  const todayDate = new Date(todayStr);

  // 1. Load authoritative invoices from invoiceService
  const invoiceRes = await getSchoolInvoices(schoolId, {
    academic_year_id: options.academicYearId,
  });
  const invoices = invoiceRes.invoices || [];

  // 2. Load total student count, financial records, and outbox notifications
  let totalStudentsCount = 0;
  let rawDues: any[] = [];
  let rawCredits: any[] = [];
  let rawReceipts: any[] = [];
  let rawStudents: any[] = [];
  let outboxItems: any[] = [];
  let followups: FeeFollowup[] = [];
  let classes: any[] = [];
  let sections: any[] = [];
  let academicYears: any[] = [];
  let terms: any[] = [];

  if (isSupabaseConfigured) {
    let duesQ = supabase.from("student_dues").select("*").eq("school_id", schoolId);
    if (options.academicYearId) duesQ = duesQ.eq("academic_year_id", options.academicYearId);

    let creditsQ = supabase
      .from("fee_credits")
      .select("student_id, remaining_paise, academic_year_id")
      .eq("school_id", schoolId)
      .gt("remaining_paise", 0);
    if (options.academicYearId) {
      creditsQ = creditsQ.or(`academic_year_id.is.null,academic_year_id.eq.${options.academicYearId}`);
    }

    let receiptsQ = supabase
      .from("fee_receipts")
      .select("id, total_paise, status, academic_year_id, receipt_date")
      .eq("school_id", schoolId);
    if (options.academicYearId) receiptsQ = receiptsQ.eq("academic_year_id", options.academicYearId);

    const [
      studentsCountRes,
      studentsListRes,
      duesRes,
      creditsRes,
      receiptsRes,
      outboxRes,
      followupsRes,
      classesRes,
      sectionsRes,
      yearsRes,
      termsRes,
    ] = await Promise.all([
      supabase.from("students").select("id", { count: "exact", head: true }).eq("school_id", schoolId).is("deleted_at", null),
      supabase.from("students").select("id, first_name, last_name, admission_no, status, deleted_at").eq("school_id", schoolId).is("deleted_at", null),
      duesQ,
      creditsQ,
      receiptsQ,
      supabase.from("notification_outbox").select("*").eq("school_id", schoolId),
      supabase.from("fee_followups").select("*").eq("school_id", schoolId),
      supabase.from("classes").select("id, name, sort_order").eq("school_id", schoolId).order("sort_order", { ascending: true }).order("name", { ascending: true }),
      supabase.from("sections").select("id, name, class_id").eq("school_id", schoolId).order("name"),
      supabase.from("academic_years").select("id, label, start_date, is_current").eq("school_id", schoolId).order("start_date", { ascending: false }),
      supabase.from("fee_terms").select("id, name, term_code").eq("school_id", schoolId),
    ]);

    if (duesRes.error) throw new Error(duesRes.error.message || "Failed to load student dues.");
    if (studentsListRes.error) throw new Error(studentsListRes.error.message || "Failed to load student records.");

    totalStudentsCount = studentsCountRes.count || 0;
    rawStudents = studentsListRes.data || [];
    rawDues = duesRes.data || [];
    rawCredits = creditsRes.data || [];
    rawReceipts = receiptsRes.data || [];
    outboxItems = outboxRes.data || [];
    followups = (followupsRes.data || []) as FeeFollowup[];
    classes = classesRes.data || [];
    sections = sectionsRes.data || [];
    academicYears = (yearsRes.data || []).map((y: any) => ({
      id: y.id,
      name: y.label || "Academic Year",
      label: y.label || "Academic Year",
      is_current: Boolean(y.is_current),
    }));
    terms = termsRes.data || [];
  } else {
    rawStudents = lsGet<any>(`myzkool_students_${schoolId}`).filter((s: any) => !s.deleted_at);
    totalStudentsCount = rawStudents.length;
    rawDues = lsGet<any>(`myzkool_student_dues_${schoolId}`);
    rawCredits = lsGet<any>(`myzkool_fee_credits_${schoolId}`);
    rawReceipts = lsGet<any>(`myzkool_fee_receipts_${schoolId}`);
    outboxItems = lsGet<any>(`myzkool_notification_outbox_${schoolId}`);
    followups = lsGet<FeeFollowup>(`myzkool_fee_followups_${schoolId}`);
    classes = lsGet<any>(`myzkool_classes_${schoolId}`);
    sections = lsGet<any>(`myzkool_sections_${schoolId}`);
    const cachedYears = lsGet<any>(`myzkool_academic_years_${schoolId}`);
    academicYears = cachedYears.map((y: any) => ({
      id: y.id,
      name: y.label || y.name || "Academic Year",
      label: y.label || y.name || "Academic Year",
      is_current: Boolean(y.is_current),
    }));
    terms = lsGet<any>(`myzkool_fee_terms_${schoolId}`);
  }

  const scopedCredits = options.academicYearId
    ? rawCredits.filter((c) => !c.academic_year_id || c.academic_year_id === options.academicYearId)
    : rawCredits;

  // Authoritative financial calculations
  const authSummary = computeAuthoritativeFinancialSummary({
    dues: rawDues,
    credits: scopedCredits,
    receipts: rawReceipts,
    students: rawStudents,
    academicYearId: options.academicYearId,
    asOfDateStr: todayStr,
  });

  // Build outbox mapping by invoice / student
  const remindersByInvoice = new Map<string, any[]>();
  let remindersPendingCount = 0;

  for (const item of outboxItems) {
    if (item.status === "scheduled" || item.status === "queued") {
      remindersPendingCount++;
    }
    const invKey = item.params?.invoice_no || item.related_id || item.params?.student_id;
    if (invKey) {
      const list = remindersByInvoice.get(invKey) || [];
      list.push(item);
      remindersByInvoice.set(invKey, list);
    }
  }

  // Map student advance credits for FIFO allocation across invoices
  const studentCreditsRemaining = new Map<string, number>();
  for (const c of rawCredits) {
    const rem = Number(c.remaining_paise) || 0;
    if (rem > 0) {
      studentCreditsRemaining.set(c.student_id, (studentCreditsRemaining.get(c.student_id) || 0) + rem);
    }
  }

  // Sort invoices by due_date ascending for deterministic FIFO application of advance credits
  const nonCancelledInvoices = invoices.filter((inv) => inv.status !== "cancelled");
  nonCancelledInvoices.sort((a, b) => (a.due_date || "").localeCompare(b.due_date || ""));

  const rows: DuesReminderRow[] = [];

  for (const inv of nonCancelledInvoices) {
    const invGrossBal = inv.balance_paise || 0;
    const grossPaise = inv.gross_paise || 0;
    const concessionPaise = inv.concession_paise || 0;
    const netPaise = inv.total_paise || (inv.gross_paise - inv.concession_paise) || 0;

    // Apply student advance credit FIFO to offset earliest dues first
    const availableCredit = studentCreditsRemaining.get(inv.student_id) || 0;
    const creditApplied = Math.min(availableCredit, invGrossBal);
    studentCreditsRemaining.set(inv.student_id, availableCredit - creditApplied);

    const balancePaise = invGrossBal - creditApplied;
    const paidPaise = (inv.paid_paise || 0) + creditApplied;

    const dueDueDateStr = inv.due_date ? inv.due_date.split("T")[0] : todayStr;
    const dueDueDate = new Date(dueDueDateStr);
    const diffTime = todayDate.getTime() - dueDueDate.getTime();
    const daysOverdue = Math.floor(diffTime / (1000 * 60 * 60 * 24));

    // Determine status
    let status: DueStatusType = "upcoming";
    if (balancePaise <= 0) {
      status = "paid";
    } else if (daysOverdue > 0) {
      status = "overdue";
    } else if (daysOverdue === 0) {
      status = "due_today";
    } else if (daysOverdue >= -7) {
      status = "due_soon";
    } else {
      status = "upcoming";
    }

    // Class & Section formatting (e.g. "10-A")
    const clsName = inv.class_name || "";
    const secName = inv.section_name || "";
    const classSection = clsName ? (secName ? `${clsName}-${secName}` : clsName) : "Unassigned";

    // Avatar styling
    const avatar = getAvatarForName(inv.student_name);

    // Associated reminders
    const invReminders = remindersByInvoice.get(inv.invoice_no) || remindersByInvoice.get(inv.id) || [];
    const reminderCount = invReminders.length;
    let reminderStatus: DuesReminderRow["reminderStatus"] = "not_sent";
    let lastReminderAt: string | null = null;

    if (invReminders.length > 0) {
      const latest = invReminders[invReminders.length - 1];
      reminderStatus = latest.status as any;
      lastReminderAt = latest.sent_at || latest.created_at || null;
    }

    // Followup note
    const sFollowup = followups.filter((f) => f.student_id === inv.student_id).pop();

    const cleanPhone = (inv.guardian_phone || "").replace(/[^0-9]/g, "");
    const hasValidPhone = cleanPhone.length >= 10;

    rows.push({
      id: inv.id,
      studentId: inv.student_id,
      studentName: inv.student_name,
      admissionNo: inv.admission_no,
      className: clsName,
      sectionName: secName,
      classSection,
      invoiceId: inv.id,
      invoiceNo: inv.invoice_no,
      billingPeriod: inv.billing_period || "Annual Fees",
      academicYearId: inv.academic_year_id,
      academicYearName: inv.academic_year_name || "2025–2026",
      grossPaise,
      concessionPaise,
      netPaise,
      paidPaise,
      balancePaise,
      dueDate: formatDisplayDate(dueDueDateStr),
      dueDateIso: dueDueDateStr,
      daysOverdue,
      status,
      parentName: inv.guardian_name || "Guardian",
      parentPhone: inv.guardian_phone || "",
      hasValidPhone,
      reminderStatus,
      reminderCount,
      lastReminderAt,
      followupNote: sFollowup?.note || null,
      promiseDate: sFollowup?.promise_date ? formatDisplayDate(sFollowup.promise_date) : null,
      avatarBg: avatar.bg,
      avatarInitials: avatar.initials,
      rawInvoice: inv,
    });
  }

  // Group invoice rows into one consolidated student row per student
  const creditByStudent = new Map<string, number>();
  for (const c of scopedCredits) {
    const rem = Number(c.remaining_paise) || 0;
    if (rem > 0) creditByStudent.set(c.student_id, (creditByStudent.get(c.student_id) || 0) + rem);
  }

  const studentMapGroup = new Map<string, StudentGroupedDueRow>();
  for (const r of rows) {
    let grp = studentMapGroup.get(r.studentId);
    if (!grp) {
      const grossPend = r.rawInvoice ? 0 : r.balancePaise;
      grp = {
        id: `stu_${r.studentId}`,
        studentId: r.studentId,
        studentName: r.studentName,
        admissionNo: r.admissionNo,
        classId: r.rawInvoice?.class_id,
        className: r.className,
        sectionName: r.sectionName,
        classSection: r.classSection,
        academicYearId: r.academicYearId,
        academicYearName: r.academicYearName,
        grossPendingPaise: 0,
        advanceCreditPaise: creditByStudent.get(r.studentId) || 0,
        netPayablePaise: 0,
        overduePaise: 0,
        upcomingPaise: 0,
        invoicesCount: 0,
        pendingInvoicesCount: 0,
        overdueInvoicesCount: 0,
        earliestDueDate: r.dueDate,
        earliestDueDateIso: r.dueDateIso,
        daysOverdue: 0,
        status: "paid",
        parentName: r.parentName,
        parentPhone: r.parentPhone,
        hasValidPhone: r.hasValidPhone,
        reminderStatus: r.reminderStatus,
        reminderCount: 0,
        lastReminderAt: r.lastReminderAt,
        followupNote: r.followupNote,
        promiseDate: r.promiseDate,
        avatarBg: r.avatarBg,
        avatarInitials: r.avatarInitials,
        invoices: [],
      };
      studentMapGroup.set(r.studentId, grp);
      void grossPend;
    }

    grp.invoices.push(r);
    grp.invoicesCount += 1;
    grp.grossPendingPaise += r.rawInvoice?.balance_paise || 0;
    grp.netPayablePaise += r.balancePaise;
    if (r.balancePaise > 0) {
      grp.pendingInvoicesCount += 1;
      if (r.status === "overdue") {
        grp.overduePaise += r.balancePaise;
        grp.overdueInvoicesCount += 1;
      } else {
        grp.upcomingPaise += r.balancePaise;
      }
      if (!grp.earliestDueDateIso || r.dueDateIso < grp.earliestDueDateIso) {
        grp.earliestDueDateIso = r.dueDateIso;
        grp.earliestDueDate = r.dueDate;
      }
      if (r.daysOverdue > grp.daysOverdue) {
        grp.daysOverdue = r.daysOverdue;
      }
    }
    grp.reminderCount = Math.max(grp.reminderCount, r.reminderCount);
    if (r.lastReminderAt && (!grp.lastReminderAt || r.lastReminderAt > grp.lastReminderAt)) {
      grp.lastReminderAt = r.lastReminderAt;
      grp.reminderStatus = r.reminderStatus;
    }
  }

  for (const grp of studentMapGroup.values()) {
    const authStu = authSummary.studentsMap.get(grp.studentId);
    if (authStu) {
      grp.grossPendingPaise = authStu.gross_pending_paise;
      grp.advanceCreditPaise = authStu.advance_credit_paise;
      grp.netPayablePaise = authStu.net_pending_paise;
      grp.overduePaise = authStu.net_overdue_paise;
      grp.upcomingPaise = Math.max(0, authStu.net_pending_paise - authStu.net_overdue_paise);
    }

    if (grp.netPayablePaise <= 0) {
      grp.status = "paid";
      grp.daysOverdue = 0;
    } else if (grp.overduePaise > 0) {
      grp.status = "overdue";
    } else {
      const pendingInvs = grp.invoices.filter((i) => i.balancePaise > 0);
      const hasToday = pendingInvs.some((i) => i.status === "due_today");
      const hasSoon = pendingInvs.some((i) => i.status === "due_soon");
      const hasPartial = pendingInvs.some((i) => i.paidPaise > 0 && i.balancePaise > 0);
      grp.status = hasToday ? "due_today" : hasPartial ? "partial" : hasSoon ? "due_soon" : "upcoming";
    }
  }

  const studentRows = Array.from(studentMapGroup.values())
    .filter((g) => g.netPayablePaise > 0)
    .sort((a, b) => {
      if (b.overduePaise !== a.overduePaise) return b.overduePaise - a.overduePaise;
      return b.netPayablePaise - a.netPayablePaise;
    });

  const metrics: DuesSummaryMetrics = {
    totalOutstandingPaise: authSummary.net_outstanding_paise,
    grossOutstandingPaise: authSummary.total_gross_pending_paise,
    availableCreditOffsetPaise: Math.max(0, authSummary.total_gross_pending_paise - authSummary.net_outstanding_paise),
    pendingInvoicesCount: rows.filter((r) => r.balancePaise > 0).length,
    overduePaise: authSummary.net_overdue_paise,
    overdueInvoicesCount: rows.filter((r) => r.balancePaise > 0 && r.status === "overdue").length,
    overdueStudentsCount: authSummary.distinct_students_overdue_count,
    studentsWithDuesCount: authSummary.distinct_students_with_dues_count,
    totalStudentsCount: authSummary.total_students_count,
    remindersPendingCount,
  };

  return {
    rows,
    studentRows,
    metrics,
    classes,
    sections,
    academicYears,
    terms,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. REMINDER TEMPLATES MANAGEMENT
// ─────────────────────────────────────────────────────────────────────────────
export async function getReminderTemplates(schoolId: string): Promise<ReminderTemplate[]> {
  const cacheKey = `myzkool_fee_reminder_templates_${schoolId}`;
  let templates: ReminderTemplate[] = [];

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("fee_reminder_templates")
        .select("*")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: true });

      if (!error && data && data.length > 0) {
        templates = data.map((t) => ({
          id: t.id,
          schoolId: t.school_id,
          name: t.name,
          purpose: t.purpose || "general",
          channel: t.channel || "whatsapp",
          body: t.body,
          variables: t.variables || ["student_name", "amount", "invoice_no", "due_date", "school_name"],
          isActive: t.is_active !== false,
          createdAt: t.created_at,
          updatedAt: t.updated_at,
        }));
        lsSet(cacheKey, templates);
        return templates;
      }
    } catch {
      // Fallback to local cache
    }
  }

  // Check local storage
  templates = lsGet<ReminderTemplate>(cacheKey);
  if (templates.length > 0) return templates;

  // Seed default templates
  const nowStr = new Date().toISOString();
  const seeded: ReminderTemplate[] = DEFAULT_REMINDER_TEMPLATES.map((t) => ({
    ...t,
    id: crypto.randomUUID(),
    schoolId,
    createdAt: nowStr,
    updatedAt: nowStr,
  }));
  lsSet(cacheKey, seeded);
  return seeded;
}

export async function saveReminderTemplate(
  schoolId: string,
  template: Partial<ReminderTemplate> & { name: string; body: string }
): Promise<ReminderTemplate> {
  const cacheKey = `myzkool_fee_reminder_templates_${schoolId}`;
  const nowStr = new Date().toISOString();

  const toSave: ReminderTemplate = {
    id: template.id || crypto.randomUUID(),
    schoolId,
    name: template.name.trim(),
    purpose: template.purpose || "general",
    channel: template.channel || "whatsapp",
    body: template.body.trim(),
    variables: template.variables || ["student_name", "parent_name", "class_section", "amount", "invoice_no", "due_date", "school_name"],
    isActive: template.isActive !== false,
    createdAt: template.createdAt || nowStr,
    updatedAt: nowStr,
  };

  // Try DB
  if (isSupabaseConfigured) {
    try {
      await supabase.from("fee_reminder_templates").upsert({
        id: toSave.id,
        school_id: schoolId,
        name: toSave.name,
        purpose: toSave.purpose,
        channel: toSave.channel,
        body: toSave.body,
        variables: toSave.variables,
        is_active: toSave.isActive,
        updated_at: nowStr,
      });
    } catch (err) {
      console.warn("Notice: could not upsert template to DB, saving locally", err);
    }
  }

  // Update local storage
  const existing = lsGet<ReminderTemplate>(cacheKey);
  const idx = existing.findIndex((t) => t.id === toSave.id);
  if (idx >= 0) {
    existing[idx] = toSave;
  } else {
    existing.push(toSave);
  }
  lsSet(cacheKey, existing);

  return toSave;
}

export async function deleteReminderTemplate(schoolId: string, templateId: string): Promise<boolean> {
  const cacheKey = `myzkool_fee_reminder_templates_${schoolId}`;
  if (isSupabaseConfigured) {
    try {
      await supabase.from("fee_reminder_templates").delete().eq("id", templateId).eq("school_id", schoolId);
    } catch {
      // Ignore
    }
  }
  const existing = lsGet<ReminderTemplate>(cacheKey);
  const filtered = existing.filter((t) => t.id !== templateId);
  lsSet(cacheKey, filtered);
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. REMINDER HISTORY & DELIVERY TRACKING
// ─────────────────────────────────────────────────────────────────────────────
export async function getReminderHistory(
  schoolId: string,
  options: { studentId?: string; invoiceNo?: string } = {}
): Promise<ReminderDispatchLog[]> {
  const cacheKey = `myzkool_notification_outbox_${schoolId}`;
  let outboxItems: any[] = [];

  if (isSupabaseConfigured) {
    let query = supabase
      .from("notification_outbox")
      .select("*")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false });

    if (options.studentId) {
      query = query.eq("related_id", options.studentId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(error.message || "Failed to load reminder dispatch history.");
    }
    outboxItems = data || [];
  } else {
    outboxItems = lsGet<any>(cacheKey);
  }

  // Convert to structured ReminderDispatchLog
  const logs: ReminderDispatchLog[] = outboxItems
    .filter((item) => {
      if (options.studentId && item.params?.student_id !== options.studentId && item.related_id !== options.studentId) {
        return false;
      }
      if (options.invoiceNo && item.params?.invoice_no !== options.invoiceNo) {
        return false;
      }
      return true;
    })
    .map((item) => ({
      id: item.id,
      schoolId: item.school_id,
      studentId: item.params?.student_id || item.related_id || "",
      studentName: item.params?.student_name || "Student",
      admissionNo: item.params?.admission_no || "-",
      invoiceNo: item.params?.invoice_no || "-",
      recipientPhone: item.recipient_phone || "",
      parentName: item.params?.parent_name || "Parent",
      channel: item.channel || "whatsapp",
      templateName: item.template_name || item.template_key || "Payment Reminder",
      messageBody: item.params?.rendered_body || item.params?.message || "Fee reminder notice",
      status: item.status || "queued",
      scheduledAt: item.scheduled_at || item.created_at,
      sentAt: item.sent_at || null,
      deliveredAt: item.delivered_at || null,
      providerMessageId: item.provider_message_id || null,
      error: item.error || null,
      attempts: item.attempts || 0,
      createdAt: item.created_at,
    }));

  return logs;
}

export async function retryFailedReminder(schoolId: string, logId: string): Promise<boolean> {
  const nowStr = new Date().toISOString();
  if (isSupabaseConfigured) {
    try {
      await supabase
        .from("notification_outbox")
        .update({
          status: "queued",
          attempts: 0,
          error: null,
          scheduled_at: nowStr,
        })
        .eq("id", logId)
        .eq("school_id", schoolId);
    } catch {
      // Ignore
    }
  }

  const cacheKey = `myzkool_notification_outbox_${schoolId}`;
  const cached = lsGet<any>(cacheKey);
  const item = cached.find((i) => i.id === logId);
  if (item) {
    item.status = "queued";
    item.attempts = 0;
    item.error = null;
    item.scheduled_at = nowStr;
    lsSet(cacheKey, cached);
  }
  return true;
}

export async function cancelScheduledReminder(schoolId: string, logId: string): Promise<boolean> {
  if (isSupabaseConfigured) {
    try {
      await supabase
        .from("notification_outbox")
        .update({ status: "cancelled" })
        .eq("id", logId)
        .eq("school_id", schoolId);
    } catch {
      // Ignore
    }
  }

  const cacheKey = `myzkool_notification_outbox_${schoolId}`;
  const cached = lsGet<any>(cacheKey);
  const item = cached.find((i) => i.id === logId);
  if (item) {
    item.status = "cancelled";
    lsSet(cacheKey, cached);
  }
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. BULK SEND & SCHEDULE REMINDERS
// ─────────────────────────────────────────────────────────────────────────────
export function interpolateTemplate(
  templateBody: string,
  variables: Record<string, string | number>
): string {
  let result = templateBody;
  for (const [key, value] of Object.entries(variables)) {
    const strVal = String(value ?? "");
    // Replace both {key} and {{key}}
    result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, "g"), strVal);
    result = result.replace(new RegExp(`\\{${key}\\}`, "g"), strVal);
  }
  return result;
}

export async function sendBulkReminders(
  schoolId: string,
  payload: SendRemindersPayload,
  schoolName: string = "School Office"
): Promise<SendRemindersResult> {
  const { selectedRowIds, templateId, templateBody, channels, scheduleMode, scheduledDate, scheduledTime } = payload;

  const result: SendRemindersResult = {
    totalEligible: 0,
    queuedCount: 0,
    scheduledCount: 0,
    skippedPaidCount: 0,
    skippedDuplicateCount: 0,
    invalidPhoneCount: 0,
    errors: [],
  };

  if (!selectedRowIds || selectedRowIds.length === 0) {
    result.errors.push("No students selected for reminder.");
    return result;
  }

  // 1. Re-fetch current fresh data to prevent sending reminders for paid dues
  const freshData = await loadDuesAndRemindersData(schoolId);
  const freshRowMap = new Map<string, DuesReminderRow>(freshData.rows.map((r) => [r.id, r]));
  const freshStudentMap = new Map<string, StudentGroupedDueRow>(freshData.studentRows.map((s) => [s.id, s]));

  // Normalize selected targets to consolidated student or invoice records cleanly
  const dispatchTargets: DuesReminderRow[] = [];
  for (const rowId of selectedRowIds) {
    const stuGroup = freshStudentMap.get(rowId) || freshStudentMap.get(`stu_${rowId}`);
    if (stuGroup) {
      const pendingInvs = stuGroup.invoices.filter((i) => i.balancePaise > 0);
      const invSummary = pendingInvs.map((i) => i.invoiceNo).filter(Boolean).slice(0, 3).join(", ") || "Pending Dues";
      dispatchTargets.push({
        ...(stuGroup.invoices[0] || {
          id: stuGroup.id,
          studentId: stuGroup.studentId,
          studentName: stuGroup.studentName,
          admissionNo: stuGroup.admissionNo,
          className: stuGroup.className,
          sectionName: stuGroup.sectionName,
          classSection: stuGroup.classSection,
          invoiceId: stuGroup.studentId,
          invoiceNo: invSummary,
          billingPeriod: stuGroup.academicYearName,
          academicYearId: stuGroup.academicYearId,
          academicYearName: stuGroup.academicYearName,
          grossPaise: stuGroup.grossPendingPaise,
          concessionPaise: 0,
          netPaise: stuGroup.grossPendingPaise,
          paidPaise: 0,
          balancePaise: stuGroup.netPayablePaise,
          dueDate: stuGroup.earliestDueDate,
          dueDateIso: stuGroup.earliestDueDateIso,
          daysOverdue: stuGroup.daysOverdue,
          status: stuGroup.status,
          parentName: stuGroup.parentName,
          parentPhone: stuGroup.parentPhone,
          hasValidPhone: stuGroup.hasValidPhone,
          reminderStatus: "not_sent",
          reminderCount: stuGroup.reminderCount,
          avatarBg: stuGroup.avatarBg,
          avatarInitials: stuGroup.avatarInitials,
        }),
        id: stuGroup.id,
        invoiceId: pendingInvs[0]?.invoiceId || stuGroup.studentId,
        invoiceNo: pendingInvs.length > 1 ? `${invSummary}${pendingInvs.length > 3 ? ` (+${pendingInvs.length - 3})` : ""}` : invSummary,
        balancePaise: stuGroup.netPayablePaise,
        dueDate: stuGroup.earliestDueDate,
        dueDateIso: stuGroup.earliestDueDateIso,
        status: stuGroup.status,
      });
      continue;
    }
    const invRow = freshRowMap.get(rowId);
    if (invRow) dispatchTargets.push(invRow);
  }

  // Selected channel
  const channelList: ("whatsapp" | "sms")[] = [];
  if (channels.whatsapp) channelList.push("whatsapp");
  if (channels.sms) channelList.push("sms");
  if (channelList.length === 0) channelList.push("whatsapp");

  const todayStr = getTodayIST();
  const scheduledTimestamp = scheduleMode === "later" && scheduledDate
    ? new Date(`${scheduledDate}T${scheduledTime || "09:00"}:00+05:30`).toISOString()
    : new Date().toISOString();

  const outboxCacheKey = `myzkool_notification_outbox_${schoolId}`;
  let existingOutbox: any[] = [];
  if (isSupabaseConfigured) {
    const { data: existingDb } = await supabase
      .from("notification_outbox")
      .select("dedupe_key")
      .eq("school_id", schoolId);
    existingOutbox = existingDb || [];
  } else {
    existingOutbox = lsGet<any>(outboxCacheKey);
  }
  const existingDedupeKeys = new Set<string>(existingOutbox.map((o) => o.dedupe_key).filter(Boolean));

  const newOutboxEntries: any[] = [];

  for (const row of dispatchTargets) {

    // Safety check: Skip fully paid or zero balance invoices!
    if (row.balancePaise <= 0 || row.status === "paid") {
      result.skippedPaidCount++;
      continue;
    }

    // Safety check: Validate phone number
    const cleanPhone = (row.parentPhone || "").replace(/[^0-9]/g, "");
    if (cleanPhone.length < 10) {
      result.invalidPhoneCount++;
      // Still proceed or skip? We record invalid phone count and skip sending
      continue;
    }

    result.totalEligible++;

    // Interpolate message
    const formattedAmount = (row.balancePaise / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 });
    const renderedMessage = interpolateTemplate(templateBody, {
      student_name: row.studentName,
      parent_name: row.parentName,
      class_section: row.classSection,
      amount: formattedAmount,
      invoice_no: row.invoiceNo,
      due_date: row.dueDate,
      school_name: schoolName,
    });

    for (const ch of channelList) {
      // Dedupe key: prevents duplicate reminder sent on the same date for the same invoice & channel
      const dedupeKey = `rem_${schoolId}_${row.invoiceNo}_${ch}_${todayStr}`;
      if (existingDedupeKeys.has(dedupeKey)) {
        result.skippedDuplicateCount++;
        continue;
      }

      const outboxItem = {
        id: crypto.randomUUID(),
        school_id: schoolId,
        channel: ch,
        template_key: templateId || "fee_reminder",
        template_name: templateId || "Payment Reminder",
        recipient_phone: cleanPhone,
        params: {
          student_id: row.studentId,
          student_name: row.studentName,
          admission_no: row.admissionNo,
          invoice_no: row.invoiceNo,
          parent_name: row.parentName,
          amount_paise: row.balancePaise,
          due_date: row.dueDate,
          rendered_body: renderedMessage,
        },
        related_type: "fee_invoice",
        related_id: row.invoiceId,
        dedupe_key: dedupeKey,
        status: scheduleMode === "later" ? "scheduled" : "queued",
        attempts: 0,
        scheduled_at: scheduledTimestamp,
        created_at: new Date().toISOString(),
      };

      newOutboxEntries.push(outboxItem);
      existingDedupeKeys.add(dedupeKey);

      if (scheduleMode === "later") {
        result.scheduledCount++;
      } else {
        result.queuedCount++;
      }
    }
  }

  // Insert to DB or offline store
  if (newOutboxEntries.length > 0) {
    if (isSupabaseConfigured) {
      const { error: insertErr } = await supabase.from("notification_outbox").insert(newOutboxEntries);
      if (insertErr) {
        result.errors.push(insertErr.message || "Failed to queue reminders in database.");
        result.queuedCount = 0;
        result.scheduledCount = 0;
        return result;
      }
    } else {
      const updated = [...newOutboxEntries, ...existingOutbox];
      lsSet(outboxCacheKey, updated);
    }
  }

  return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. RECORD FOLLOW-UP
// ─────────────────────────────────────────────────────────────────────────────
export async function addStudentFollowup(
  schoolId: string,
  studentId: string,
  note: string,
  promiseDate?: string | null
): Promise<FeeFollowup> {
  const nowStr = new Date().toISOString();
  const followup: FeeFollowup = {
    id: crypto.randomUUID(),
    school_id: schoolId,
    student_id: studentId,
    note: note.trim(),
    promise_date: promiseDate || null,
    status: "pending",
    created_at: nowStr,
    updated_at: nowStr,
  };

  if (isSupabaseConfigured) {
    try {
      await supabase.from("fee_followups").insert(followup);
    } catch {
      // Local fallback
    }
  }

  const cacheKey = `myzkool_fee_followups_${schoolId}`;
  const existing = lsGet<FeeFollowup>(cacheKey);
  existing.push(followup);
  lsSet(cacheKey, existing);

  return followup;
}
