/**
 * HR Payroll & Compensation Service
 * Deterministic integer-paise payroll computation, salary structures,
 * statutory PF / ESIC / PT / TDS calculations, runs, A4 payslips, and Bank Advice Excel export.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";
import { supabase as defaultSupabase } from "../../lib/supabase";
import { ensureHrDefaults, mapHrDbError, type HrServiceResult } from "./hrCoreService";
import type {
  HrPayrollItem,
  HrPayrollRun,
  HrSalaryComponent,
  HrSalaryStructure,
  HrSettings,
  HrStaffSalaryAssignment,
  SalaryBreakdownLine,
} from "../../types/hr";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function escapeHtml(str?: string | null): string {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function formatInrFromPaise(paise: number): string {
  const inr = (Number(paise) || 0) / 100;
  return `₹${inr.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Pure integer-paise proration helper using integer tenths of a day (avoids float drift).
 */
export function proratePaise(amountPaise: number, payableTenths: number, totalTenths: number): number {
  if (amountPaise <= 0 || payableTenths <= 0 || totalTenths <= 0) return 0;
  if (payableTenths >= totalTenths) return Math.round(amountPaise);
  return Math.round((amountPaise * payableTenths) / totalTenths);
}

/**
 * Computes monthly payslip breakdown in integer paise from a staff salary assignment,
 * attendance summary, and school statutory settings.
 */
export function computeMonthlyPayslipPaise(params: {
  assignment: HrStaffSalaryAssignment;
  settings: HrSettings;
  calendarDays: number;
  presentDays: number;
  paidLeaveDays: number;
  lopDays: number;
  bonusPaise?: number;
  otherDeductionPaise?: number;
}) {
  const {
    assignment,
    settings,
    calendarDays,
    presentDays,
    paidLeaveDays,
    lopDays,
    bonusPaise = 0,
    otherDeductionPaise = 0,
  } = params;

  const baseDivisorDays = settings.lop_calculation_mode === "fixed_30" ? 30 : calendarDays;
  const totalTenths = baseDivisorDays * 10;
  const lopTenths = Math.min(totalTenths, Math.max(0, Math.round(lopDays * 10)));
  const payableTenths = Math.max(0, totalTenths - lopTenths);
  const payableDays = payableTenths / 10;

  const rawEarnings: SalaryBreakdownLine[] =
    Array.isArray(assignment.earnings) && assignment.earnings.length > 0
      ? assignment.earnings
      : [{ code: "BASIC", name: "Basic Pay", amount_paise: Number(assignment.basic_pay_paise || 0) }];

  const scheduledGross = rawEarnings.reduce((acc, e) => acc + Math.max(0, Math.round(e.amount_paise || 0)), 0);

  const proratedEarnings: SalaryBreakdownLine[] = rawEarnings.map((e) => ({
    code: e.code,
    name: e.name,
    amount_paise: proratePaise(Math.round(e.amount_paise || 0), payableTenths, totalTenths),
    calculation_type: e.calculation_type,
    is_statutory: e.is_statutory,
  }));

  if (bonusPaise > 0) {
    proratedEarnings.push({ code: "BONUS", name: "Bonus / Arrears", amount_paise: Math.round(bonusPaise) });
  }

  const grossEarningsPaise = proratedEarnings.reduce((acc, e) => acc + e.amount_paise, 0);
  const proratedBasic =
    proratedEarnings.find((e) => e.code.toUpperCase() === "BASIC")?.amount_paise ??
    proratePaise(Math.round(assignment.basic_pay_paise || 0), payableTenths, totalTenths);
  const lopDeductionPaise = Math.max(0, scheduledGross - (grossEarningsPaise - Math.round(bonusPaise)));

  // Statutory deductions (integer bps)
  let pfEmployeePaise = 0;
  let pfEmployerPaise = 0;
  if (settings.pf_enabled && assignment.pf_applicable && proratedBasic > 0) {
    const pfBase =
      settings.pf_wage_ceiling_paise > 0
        ? Math.min(proratedBasic, settings.pf_wage_ceiling_paise)
        : proratedBasic;
    pfEmployeePaise = Math.round((pfBase * (settings.pf_employee_rate_bps || 0)) / 10000);
    pfEmployerPaise = Math.round((pfBase * (settings.pf_employer_rate_bps || 0)) / 10000);
  }

  let esicEmployeePaise = 0;
  let esicEmployerPaise = 0;
  if (
    settings.esic_enabled &&
    assignment.esic_applicable &&
    grossEarningsPaise > 0 &&
    (settings.esic_wage_ceiling_paise === 0 || assignment.gross_salary_paise <= settings.esic_wage_ceiling_paise)
  ) {
    esicEmployeePaise = Math.round((grossEarningsPaise * (settings.esic_employee_rate_bps || 0)) / 10000);
    esicEmployerPaise = Math.round((grossEarningsPaise * (settings.esic_employer_rate_bps || 0)) / 10000);
  }

  const ptPaise =
    settings.pt_enabled && assignment.pt_applicable && grossEarningsPaise > 0
      ? Math.round(settings.pt_default_amount_paise || 0)
      : 0;
  const tdsPaise =
    settings.tds_enabled && payableTenths > 0 ? Math.round(assignment.tds_monthly_paise || 0) : 0;

  const customNonStatutoryDeductions = (assignment.deductions || []).filter(
    (d) => !["PF", "PF_EMP", "ESIC", "PT", "TDS"].includes(String(d.code || "").toUpperCase())
  );

  const deductionsBreakdown: SalaryBreakdownLine[] = [];
  if (pfEmployeePaise > 0) deductionsBreakdown.push({ code: "PF", name: "Employee Provident Fund (PF)", amount_paise: pfEmployeePaise, is_statutory: true });
  if (esicEmployeePaise > 0) deductionsBreakdown.push({ code: "ESIC", name: "ESIC Contribution", amount_paise: esicEmployeePaise, is_statutory: true });
  if (ptPaise > 0) deductionsBreakdown.push({ code: "PT", name: "Professional Tax (PT)", amount_paise: ptPaise, is_statutory: true });
  if (tdsPaise > 0) deductionsBreakdown.push({ code: "TDS", name: "TDS (Income Tax)", amount_paise: tdsPaise, is_statutory: true });
  customNonStatutoryDeductions.forEach((d) => {
    const amt = proratePaise(Math.round(d.amount_paise || 0), payableTenths, totalTenths);
    if (amt > 0) deductionsBreakdown.push({ ...d, amount_paise: amt });
  });
  if (otherDeductionPaise > 0) {
    deductionsBreakdown.push({ code: "OTHER_DED", name: "Other / Recovery Deduction", amount_paise: Math.round(otherDeductionPaise) });
  }

  const totalDeductionsPaise = deductionsBreakdown.reduce((acc, d) => acc + d.amount_paise, 0);
  const netPayPaise = Math.max(0, grossEarningsPaise - totalDeductionsPaise);

  return {
    calendar_days: calendarDays,
    payable_days: payableDays,
    present_days: presentDays,
    paid_leave_days: paidLeaveDays,
    lop_days: lopTenths / 10,
    basic_pay_paise: proratedBasic,
    earnings_breakdown: proratedEarnings,
    deductions_breakdown: deductionsBreakdown,
    gross_earnings_paise: grossEarningsPaise,
    lop_deduction_paise: lopDeductionPaise,
    pf_employee_paise: pfEmployeePaise,
    pf_employer_paise: pfEmployerPaise,
    esic_employee_paise: esicEmployeePaise,
    esic_employer_paise: esicEmployerPaise,
    pt_paise: ptPaise,
    tds_paise: tdsPaise,
    bonus_paise: Math.round(bonusPaise),
    other_deduction_paise: Math.round(otherDeductionPaise),
    total_deductions_paise: totalDeductionsPaise,
    net_pay_paise: netPayPaise,
  };
}

// ─── Salary Components & Structures ─────────────────────────────────────────

export async function listSalaryComponents(schoolId: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrSalaryComponent[]>> {
  await ensureHrDefaults(schoolId, client);
  const { data, error } = await client
    .from("hr_salary_components")
    .select("*")
    .eq("school_id", schoolId)
    .order("sort_order", { ascending: true });
  if (error) return mapHrDbError(error, "Failed to load salary components.");
  return { data: (data || []) as HrSalaryComponent[] };
}

export async function upsertSalaryComponent(schoolId: string, input: any, id?: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrSalaryComponent>> {
  const row = {
    school_id: schoolId,
    name: input.name,
    code: String(input.code || "").toUpperCase(),
    component_type: input.component_type,
    calculation_type: input.calculation_type || "fixed",
    default_amount_paise: Math.max(0, Math.round(Number(input.default_amount_paise || 0))),
    percentage_bps: Math.max(0, Math.round(Number(input.percentage_bps || 0))),
    is_taxable: input.is_taxable ?? true,
    is_statutory: Boolean(input.is_statutory),
    sort_order: Number(input.sort_order ?? 10),
    is_active: input.is_active ?? true,
  };
  const q = id
    ? client.from("hr_salary_components").update(row).eq("school_id", schoolId).eq("id", id).select("*").single()
    : client.from("hr_salary_components").insert(row).select("*").single();
  const { data, error } = await q;
  if (error || !data) return mapHrDbError(error, "Failed to save salary component.");
  return { data: data as HrSalaryComponent };
}

export async function listSalaryStructures(schoolId: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrSalaryStructure[]>> {
  const { data, error } = await client
    .from("hr_salary_structures")
    .select("*")
    .eq("school_id", schoolId)
    .order("name", { ascending: true });
  if (error) return mapHrDbError(error, "Failed to load salary structures.");
  return { data: (data || []) as HrSalaryStructure[] };
}

export async function upsertSalaryStructure(schoolId: string, input: any, id?: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrSalaryStructure>> {
  if (input.is_default) {
    await client.from("hr_salary_structures").update({ is_default: false }).eq("school_id", schoolId);
  }
  const row = {
    school_id: schoolId,
    name: input.name,
    description: input.description || null,
    components: Array.isArray(input.components) ? input.components : [],
    is_default: Boolean(input.is_default),
    is_active: input.is_active ?? true,
  };
  const q = id
    ? client.from("hr_salary_structures").update(row).eq("school_id", schoolId).eq("id", id).select("*").single()
    : client.from("hr_salary_structures").insert(row).select("*").single();
  const { data, error } = await q;
  if (error || !data) return mapHrDbError(error, "Failed to save salary structure.");
  return { data: data as HrSalaryStructure };
}

export async function listStaffSalaryOverview(schoolId: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<any[]>> {
  const [staffRes, salRes] = await Promise.all([
    client
      .from("staff")
      .select("id, employee_code, first_name, middle_name, last_name, designation, role, staff_category, status, hr_departments!staff_department_id_fkey(name)")
      .eq("school_id", schoolId)
      .in("status", ["active", "probation", "on_leave"])
      .is("deleted_at", null)
      .order("first_name", { ascending: true }),
    client
      .from("hr_staff_salary_assignments")
      .select("*, hr_salary_structures(id, name)")
      .eq("school_id", schoolId)
      .eq("is_current", true),
  ]);
  if (staffRes.error) return mapHrDbError(staffRes.error, "Failed to load staff salary assignments.");

  const salMap = new Map((salRes.data || []).map((s: any) => [s.staff_id, s]));
  return {
    data: (staffRes.data || []).map((st: any) => {
      const sal = salMap.get(st.id) || null;
      return {
        staff_id: st.id,
        employee_code: st.employee_code,
        full_name: [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" "),
        designation: st.designation || st.role,
        department_name: st.hr_departments?.name || null,
        salary_assignment: sal
          ? { ...sal, structure_name: sal.hr_salary_structures?.name || null }
          : null,
      };
    }),
  };
}

export async function assignStaffSalary(
  schoolId: string,
  userId: string | undefined,
  input: any,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrStaffSalaryAssignment>> {
  const settings = await ensureHrDefaults(schoolId, client);
  const basic = Math.max(0, Math.round(Number(input.basic_pay_paise || 0)));
  const earnings: SalaryBreakdownLine[] = (input.earnings || []).map((e: any) => ({
    code: String(e.code || "EARN").toUpperCase(),
    name: String(e.name || e.code),
    amount_paise: Math.max(0, Math.round(Number(e.amount_paise || 0))),
  }));
  if (!earnings.some((e) => e.code === "BASIC")) {
    earnings.unshift({ code: "BASIC", name: "Basic Pay", amount_paise: basic });
  }
  const gross = earnings.reduce((acc, e) => acc + e.amount_paise, 0);

  // Build preview statutory + custom deductions so stored net reflects exact package
  const preview = computeMonthlyPayslipPaise({
    assignment: {
      id: "",
      school_id: schoolId,
      staff_id: input.staff_id,
      effective_from: input.effective_from || new Date().toISOString().split("T")[0],
      basic_pay_paise: basic,
      earnings,
      deductions: input.deductions || [],
      gross_salary_paise: gross,
      total_deductions_paise: 0,
      net_salary_paise: gross,
      pf_applicable: input.pf_applicable ?? true,
      esic_applicable: Boolean(input.esic_applicable),
      pt_applicable: input.pt_applicable ?? true,
      tds_monthly_paise: Math.max(0, Math.round(Number(input.tds_monthly_paise || 0))),
      payment_mode: input.payment_mode || "bank_transfer",
      is_current: true,
      created_at: "",
    },
    settings,
    calendarDays: 30,
    presentDays: 30,
    paidLeaveDays: 0,
    lopDays: 0,
  });

  // Mark old current salary assignment historical
  await client
    .from("hr_staff_salary_assignments")
    .update({ is_current: false })
    .eq("school_id", schoolId)
    .eq("staff_id", input.staff_id)
    .eq("is_current", true);

  const { data, error } = await client
    .from("hr_staff_salary_assignments")
    .insert({
      school_id: schoolId,
      staff_id: input.staff_id,
      structure_id: input.structure_id || null,
      effective_from: input.effective_from || new Date().toISOString().split("T")[0],
      basic_pay_paise: basic,
      earnings,
      deductions: preview.deductions_breakdown,
      gross_salary_paise: preview.gross_earnings_paise,
      total_deductions_paise: preview.total_deductions_paise,
      net_salary_paise: preview.net_pay_paise,
      pf_applicable: input.pf_applicable ?? true,
      esic_applicable: Boolean(input.esic_applicable),
      pt_applicable: input.pt_applicable ?? true,
      tds_monthly_paise: Math.max(0, Math.round(Number(input.tds_monthly_paise || 0))),
      payment_mode: input.payment_mode || "bank_transfer",
      is_current: true,
      notes: input.notes || null,
      created_by: userId || null,
    })
    .select("*")
    .single();

  if (error || !data) return mapHrDbError(error, "Failed to assign staff salary.");
  return { data: data as HrStaffSalaryAssignment };
}

// ─── Monthly Payroll Runs ───────────────────────────────────────────────────

export async function listPayrollRuns(schoolId: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrPayrollRun[]>> {
  const { data, error } = await client
    .from("hr_payroll_runs")
    .select("*")
    .eq("school_id", schoolId)
    .order("pay_year", { ascending: false })
    .order("pay_month", { ascending: false });
  if (error) return mapHrDbError(error, "Failed to load payroll runs.");
  return { data: (data || []) as HrPayrollRun[] };
}

export async function getPayrollRunDetail(
  schoolId: string,
  runId: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ run: HrPayrollRun; items: HrPayrollItem[] }>> {
  const [runRes, itemsRes] = await Promise.all([
    client.from("hr_payroll_runs").select("*").eq("school_id", schoolId).eq("id", runId).maybeSingle(),
    client.from("hr_payroll_items").select("*").eq("school_id", schoolId).eq("payroll_run_id", runId).order("payslip_number", { ascending: true }),
  ]);
  if (runRes.error) return mapHrDbError(runRes.error, "Failed to load payroll run.");
  if (!runRes.data) return { error: "Payroll run not found.", statusCode: 404 };
  return { data: { run: runRes.data as HrPayrollRun, items: (itemsRes.data || []) as HrPayrollItem[] } };
}

export async function generateMonthlyPayrollRun(
  schoolId: string,
  userId: string | undefined,
  payMonth: number,
  payYear: number,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ run: HrPayrollRun; items: HrPayrollItem[] }>> {
  const settings = await ensureHrDefaults(schoolId, client);
  const calendarDays = new Date(payYear, payMonth, 0).getDate();
  const startStr = `${payYear}-${String(payMonth).padStart(2, "0")}-01`;
  const endStr = `${payYear}-${String(payMonth).padStart(2, "0")}-${String(calendarDays).padStart(2, "0")}`;
  const periodLabel = `${MONTH_NAMES[payMonth - 1] || `Month ${payMonth}`} ${payYear}`;

  // Prevent regenerating finalized or paid runs
  const { data: existingRun } = await client
    .from("hr_payroll_runs")
    .select("*")
    .eq("school_id", schoolId)
    .eq("pay_month", payMonth)
    .eq("pay_year", payYear)
    .maybeSingle();

  if (existingRun && (existingRun.status === "finalized" || existingRun.status === "paid")) {
    return { error: `Payroll for ${periodLabel} is already ${existingRun.status} and locked.`, code: "LOCKED", statusCode: 400 };
  }

  const [staffRes, assignmentsRes, attRes, leavesRes] = await Promise.all([
    client
      .from("staff")
      .select("id, employee_code, first_name, middle_name, last_name, designation, role, joining_date, pan_masked, uan_number, esic_number, bank_name, bank_account_no_masked, ifsc_code, hr_departments!staff_department_id_fkey(name)")
      .eq("school_id", schoolId)
      .in("status", ["active", "probation", "on_leave"])
      .is("deleted_at", null)
      .order("first_name", { ascending: true }),
    client
      .from("hr_staff_salary_assignments")
      .select("*")
      .eq("school_id", schoolId)
      .eq("is_current", true),
    client
      .from("hr_attendance_records")
      .select("staff_id, status, attendance_date")
      .eq("school_id", schoolId)
      .gte("attendance_date", startStr)
      .lte("attendance_date", endStr),
    client
      .from("hr_leave_requests")
      .select("staff_id, start_date, end_date, total_days, is_half_day, hr_leave_types(is_paid)")
      .eq("school_id", schoolId)
      .eq("status", "approved")
      .lte("start_date", endStr)
      .gte("end_date", startStr),
  ]);

  if (staffRes.error) return mapHrDbError(staffRes.error, "Failed to query active staff.");
  const assignMap = new Map((assignmentsRes.data || []).map((a: any) => [a.staff_id, a as HrStaffSalaryAssignment]));

  const attByStaff = new Map<string, any[]>();
  (attRes.data || []).forEach((r: any) => {
    const arr = attByStaff.get(r.staff_id) || [];
    arr.push(r);
    attByStaff.set(r.staff_id, arr);
  });

  const unpaidLeavesByStaff = new Map<string, number>();
  const paidLeavesByStaff = new Map<string, number>();
  (leavesRes.data || []).forEach((l: any) => {
    const sDate = new Date(`${l.start_date > startStr ? l.start_date : startStr}T00:00:00Z`);
    const eDate = new Date(`${l.end_date < endStr ? l.end_date : endStr}T00:00:00Z`);
    const overlapDays = l.is_half_day
      ? 0.5
      : Math.max(0, Math.round((eDate.getTime() - sDate.getTime()) / (24 * 3600 * 1000)) + 1);
    if (l.hr_leave_types?.is_paid === false) {
      unpaidLeavesByStaff.set(l.staff_id, (unpaidLeavesByStaff.get(l.staff_id) || 0) + overlapDays);
    } else {
      paidLeavesByStaff.set(l.staff_id, (paidLeavesByStaff.get(l.staff_id) || 0) + overlapDays);
    }
  });

  // Upsert draft payroll run first
  const { data: runRow, error: runErr } = await client
    .from("hr_payroll_runs")
    .upsert(
      {
        school_id: schoolId,
        pay_month: payMonth,
        pay_year: payYear,
        period_label: periodLabel,
        status: "draft",
        working_days_in_month: calendarDays,
        generated_by: userId || null,
      },
      { onConflict: "school_id,pay_month,pay_year" }
    )
    .select("*")
    .single();
  if (runErr || !runRow) return mapHrDbError(runErr, "Failed to initialize payroll run.");

  // Preserve manual bonuses/other_deductions if draft is being recalculated
  const existingItemMap = new Map<string, any>();
  if (existingRun) {
    const { data: oldItems } = await client
      .from("hr_payroll_items")
      .select("staff_id, bonus_paise, other_deduction_paise, remarks")
      .eq("payroll_run_id", runRow.id);
    (oldItems || []).forEach((it: any) => existingItemMap.set(it.staff_id, it));
    await client.from("hr_payroll_items").delete().eq("payroll_run_id", runRow.id);
  }

  const itemsToInsert: any[] = [];
  let seq = 1;
  let totalGross = 0;
  let totalDeductions = 0;
  let totalNet = 0;
  let totalEmployerPf = 0;
  let totalEmployerEsic = 0;

  for (const st of (staffRes.data || []) as any[]) {
    const assignment = assignMap.get(st.id);
    if (!assignment) continue; // Only staff with assigned salary enter payroll run

    const attList = attByStaff.get(st.id) || [];
    let presentDays = 0;
    let absentDays = 0;
    let halfDays = 0;
    attList.forEach((a) => {
      if (a.status === "present" || a.status === "late") presentDays += 1;
      else if (a.status === "half_day") {
        presentDays += 0.5;
        halfDays += 0.5;
      } else if (a.status === "absent") absentDays += 1;
    });

    const paidLeaveDays = paidLeavesByStaff.get(st.id) || 0;
    const unpaidLeaveDays = unpaidLeavesByStaff.get(st.id) || 0;
    const totalLop = Math.min(calendarDays, Math.max(unpaidLeaveDays, absentDays + halfDays));

    const prevManual = existingItemMap.get(st.id);
    const calc = computeMonthlyPayslipPaise({
      assignment,
      settings,
      calendarDays,
      presentDays: presentDays || Math.max(0, calendarDays - totalLop - paidLeaveDays),
      paidLeaveDays,
      lopDays: totalLop,
      bonusPaise: Number(prevManual?.bonus_paise || 0),
      otherDeductionPaise: Number(prevManual?.other_deduction_paise || 0),
    });

    const payslipNumber = `PS-${payYear}${String(payMonth).padStart(2, "0")}-${String(seq++).padStart(4, "0")}`;
    totalGross += calc.gross_earnings_paise;
    totalDeductions += calc.total_deductions_paise;
    totalNet += calc.net_pay_paise;
    totalEmployerPf += calc.pf_employer_paise;
    totalEmployerEsic += calc.esic_employer_paise;

    itemsToInsert.push({
      school_id: schoolId,
      payroll_run_id: runRow.id,
      staff_id: st.id,
      payslip_number: payslipNumber,
      staff_snapshot: {
        full_name: [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" "),
        employee_code: st.employee_code,
        designation: st.designation || st.role,
        department_name: st.hr_departments?.name || null,
        joining_date: st.joining_date,
        pan_masked: st.pan_masked,
        uan_number: st.uan_number,
        esic_number: st.esic_number,
        bank_name: st.bank_name,
        bank_account_no_masked: st.bank_account_no_masked,
        ifsc_code: st.ifsc_code,
      },
      ...calc,
      payment_status: "pending",
      payment_mode: assignment.payment_mode || "bank_transfer",
      remarks: prevManual?.remarks || null,
    });
  }

  let insertedItems: any[] = [];
  if (itemsToInsert.length > 0) {
    const { data: items, error: itemsErr } = await client
      .from("hr_payroll_items")
      .insert(itemsToInsert)
      .select("*");
    if (itemsErr) return mapHrDbError(itemsErr, "Failed to generate payslip items.");
    insertedItems = items || [];
  }

  const { data: updatedRun } = await client
    .from("hr_payroll_runs")
    .update({
      total_staff_count: insertedItems.length,
      total_gross_paise: totalGross,
      total_deductions_paise: totalDeductions,
      total_net_paise: totalNet,
      total_employer_pf_paise: totalEmployerPf,
      total_employer_esic_paise: totalEmployerEsic,
    })
    .eq("id", runRow.id)
    .select("*")
    .single();

  return { data: { run: (updatedRun || runRow) as HrPayrollRun, items: insertedItems as HrPayrollItem[] } };
}

export async function updatePayrollItemAdjustment(
  schoolId: string,
  itemId: string,
  input: { lop_days?: number; bonus_paise?: number; other_deduction_paise?: number; remarks?: string },
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrPayrollItem>> {
  const { data: item } = await client
    .from("hr_payroll_items")
    .select("*, hr_payroll_runs(id, status)")
    .eq("school_id", schoolId)
    .eq("id", itemId)
    .maybeSingle();

  if (!item) return { error: "Payroll item not found.", statusCode: 404 };
  if (["finalized", "paid"].includes(item.hr_payroll_runs?.status)) {
    return { error: "Cannot edit payslip in a finalized or paid payroll run.", code: "LOCKED", statusCode: 400 };
  }

  const [settings, assignRes] = await Promise.all([
    ensureHrDefaults(schoolId, client),
    client.from("hr_staff_salary_assignments").select("*").eq("school_id", schoolId).eq("staff_id", item.staff_id).eq("is_current", true).maybeSingle(),
  ]);

  if (!assignRes.data) return { error: "Current salary assignment missing for staff member.", statusCode: 400 };

  const calc = computeMonthlyPayslipPaise({
    assignment: assignRes.data as HrStaffSalaryAssignment,
    settings,
    calendarDays: item.calendar_days,
    presentDays: Number(item.present_days),
    paidLeaveDays: Number(item.paid_leave_days),
    lopDays: input.lop_days !== undefined ? Number(input.lop_days) : Number(item.lop_days),
    bonusPaise: input.bonus_paise !== undefined ? Math.max(0, Math.round(Number(input.bonus_paise))) : Number(item.bonus_paise),
    otherDeductionPaise:
      input.other_deduction_paise !== undefined
        ? Math.max(0, Math.round(Number(input.other_deduction_paise)))
        : Number(item.other_deduction_paise),
  });

  const { data: updated, error } = await client
    .from("hr_payroll_items")
    .update({ ...calc, remarks: input.remarks !== undefined ? input.remarks : item.remarks })
    .eq("id", itemId)
    .eq("school_id", schoolId)
    .select("*")
    .single();
  if (error || !updated) return mapHrDbError(error, "Failed to update payslip adjustment.");

  await recomputeRunTotals(schoolId, item.payroll_run_id, client);
  return { data: updated as HrPayrollItem };
}

async function recomputeRunTotals(schoolId: string, runId: string, client: SupabaseClient) {
  const { data: items } = await client
    .from("hr_payroll_items")
    .select("gross_earnings_paise, total_deductions_paise, net_pay_paise, pf_employer_paise, esic_employer_paise")
    .eq("school_id", schoolId)
    .eq("payroll_run_id", runId);

  const list = items || [];
  await client
    .from("hr_payroll_runs")
    .update({
      total_staff_count: list.length,
      total_gross_paise: list.reduce((a, r: any) => a + Number(r.gross_earnings_paise || 0), 0),
      total_deductions_paise: list.reduce((a, r: any) => a + Number(r.total_deductions_paise || 0), 0),
      total_net_paise: list.reduce((a, r: any) => a + Number(r.net_pay_paise || 0), 0),
      total_employer_pf_paise: list.reduce((a, r: any) => a + Number(r.pf_employer_paise || 0), 0),
      total_employer_esic_paise: list.reduce((a, r: any) => a + Number(r.esic_employer_paise || 0), 0),
    })
    .eq("school_id", schoolId)
    .eq("id", runId);
}

export async function transitionPayrollRunStatus(
  schoolId: string,
  runId: string,
  targetStatus: "reviewed" | "finalized" | "paid",
  userId: string | undefined,
  paymentReference?: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrPayrollRun>> {
  const { data: run } = await client.from("hr_payroll_runs").select("*").eq("school_id", schoolId).eq("id", runId).maybeSingle();
  if (!run) return { error: "Payroll run not found.", statusCode: 404 };

  const patch: Record<string, any> = { status: targetStatus };
  if (targetStatus === "finalized" && !run.finalized_at) {
    patch.finalized_by = userId || null;
    patch.finalized_at = new Date().toISOString();
  }
  if (targetStatus === "paid") {
    const today = new Date().toISOString().split("T")[0];
    patch.paid_at = new Date().toISOString();
    await client
      .from("hr_payroll_items")
      .update({
        payment_status: "paid",
        paid_on: today,
        payment_reference: paymentReference || `BATCH-${run.pay_year}${String(run.pay_month).padStart(2, "0")}`,
      })
      .eq("school_id", schoolId)
      .eq("payroll_run_id", runId)
      .eq("payment_status", "pending");
  }

  const { data, error } = await client.from("hr_payroll_runs").update(patch).eq("id", runId).eq("school_id", schoolId).select("*").single();
  if (error || !data) return mapHrDbError(error, "Failed to update payroll run status.");
  return { data: data as HrPayrollRun };
}

export async function settlePayrollItemPayment(
  schoolId: string,
  itemId: string,
  input: { payment_status: "paid" | "pending" | "on_hold"; payment_mode?: string; payment_reference?: string; paid_on?: string },
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrPayrollItem>> {
  const { data, error } = await client
    .from("hr_payroll_items")
    .update({
      payment_status: input.payment_status,
      payment_mode: input.payment_mode || "bank_transfer",
      payment_reference: input.payment_reference || null,
      paid_on: input.payment_status === "paid" ? input.paid_on || new Date().toISOString().split("T")[0] : null,
    })
    .eq("school_id", schoolId)
    .eq("id", itemId)
    .select("*")
    .single();
  if (error || !data) return mapHrDbError(error, "Failed to update payment status.");
  return { data: data as HrPayrollItem };
}

export async function getPayslipDetail(
  schoolId: string,
  payslipId: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ item: HrPayrollItem; run: HrPayrollRun; school: any; settings: HrSettings }>> {
  const { data: item, error } = await client
    .from("hr_payroll_items")
    .select("*")
    .eq("school_id", schoolId)
    .eq("id", payslipId)
    .maybeSingle();
  if (error) return mapHrDbError(error, "Failed to load payslip.");
  if (!item) return { error: "Payslip not found.", statusCode: 404 };

  const [runRes, schoolRes, settings] = await Promise.all([
    client.from("hr_payroll_runs").select("*").eq("id", item.payroll_run_id).single(),
    client.from("schools").select("id, name, address, city, state, pin_code, official_email, contact_phone, logo_url, affiliation_number").eq("id", schoolId).single(),
    ensureHrDefaults(schoolId, client),
  ]);

  return {
    data: {
      item: item as HrPayrollItem,
      run: runRes.data as HrPayrollRun,
      school: schoolRes.data,
      settings,
    },
  };
}

export function generatePayslipHtml(params: {
  item: HrPayrollItem;
  run: HrPayrollRun;
  school: any;
  settings: HrSettings;
}): string {
  const { item, run, school, settings } = params;
  const s = item.staff_snapshot || ({} as any);
  const accent =
    settings.payslip_theme === "mint_pastel"
      ? "#0D9488"
      : settings.payslip_theme === "lavender_pastel"
      ? "#7C3AED"
      : "#1E3A8A";

  const earningsRows = (item.earnings_breakdown || [])
    .map(
      (e) =>
        `<tr><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(e.name)}</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;text-align:right;font-variant-numeric:tabular-nums;">${formatInrFromPaise(e.amount_paise)}</td></tr>`
    )
    .join("");
  const deductionRows = (item.deductions_breakdown || [])
    .map(
      (d) =>
        `<tr><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(d.name)}</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;text-align:right;font-variant-numeric:tabular-nums;">${formatInrFromPaise(d.amount_paise)}</td></tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Payslip ${escapeHtml(item.payslip_number)} - ${escapeHtml(s.full_name)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; color: #0F172A; margin: 0; padding: 24px; background: #fff; }
  .box { max-width: 780px; margin: 0 auto; border: 1px solid #CBD5E1; border-radius: 12px; overflow: hidden; }
  .hdr { background: ${accent}; color: #fff; padding: 20px 24px; display: flex; justify-content: space-between; align-items: center; }
  .meta-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px 24px; padding: 18px 24px; background: #F8FAFC; border-bottom: 1px solid #E2E8F0; font-size: 13px; }
  .tables { display: grid; grid-template-columns: 1fr 1fr; border-bottom: 1px solid #E2E8F0; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { background: #F1F5F9; padding: 10px 12px; text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: #475569; }
  .net-bar { padding: 18px 24px; background: #F8FAFC; display: flex; justify-content: space-between; align-items: center; }
</style>
</head>
<body>
  <div class="box">
    <div class="hdr">
      <div>
        <div style="font-size:20px;font-weight:800;">${escapeHtml(school?.name || "School")}</div>
        <div style="font-size:12px;opacity:.9;margin-top:4px;">${escapeHtml([school?.address, school?.city, school?.state, school?.pin_code].filter(Boolean).join(", "))}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:.08em;opacity:.85;">Salary Slip</div>
        <div style="font-size:16px;font-weight:700;">${escapeHtml(run?.period_label)}</div>
        <div style="font-size:12px;opacity:.9;">#${escapeHtml(item.payslip_number)}</div>
      </div>
    </div>

    <div class="meta-grid">
      <div><strong>Employee Name:</strong> ${escapeHtml(s.full_name)}</div>
      <div><strong>Employee Code:</strong> ${escapeHtml(s.employee_code || "—")}</div>
      <div><strong>Department:</strong> ${escapeHtml(s.department_name || "—")}</div>
      <div><strong>Designation:</strong> ${escapeHtml(s.designation || "—")}</div>
      <div><strong>Bank A/C (Masked):</strong> ${escapeHtml(s.bank_account_no_masked || "—")} ${s.bank_name ? `(${escapeHtml(s.bank_name)})` : ""}</div>
      <div><strong>PAN / UAN:</strong> ${escapeHtml(s.pan_masked || "—")} / ${escapeHtml(s.uan_number || "—")}</div>
      <div><strong>Calendar / Payable Days:</strong> ${item.calendar_days} / ${item.payable_days} (LOP: ${item.lop_days})</div>
      <div><strong>Payment Status:</strong> ${escapeHtml(item.payment_status.toUpperCase())}${item.payment_reference ? ` (${escapeHtml(item.payment_reference)})` : ""}</div>
    </div>

    <div class="tables">
      <div style="border-right:1px solid #E2E8F0;">
        <table>
          <thead><tr><th>Earnings</th><th style="text-align:right;">Amount</th></tr></thead>
          <tbody>${earningsRows}</tbody>
          <tfoot><tr style="font-weight:700;background:#F8FAFC;"><td style="padding:10px 12px;">Gross Earnings</td><td style="padding:10px 12px;text-align:right;">${formatInrFromPaise(item.gross_earnings_paise)}</td></tr></tfoot>
        </table>
      </div>
      <div>
        <table>
          <thead><tr><th>Deductions</th><th style="text-align:right;">Amount</th></tr></thead>
          <tbody>${deductionRows || '<tr><td colspan="2" style="padding:12px;color:#64748B;">No deductions</td></tr>'}</tbody>
          <tfoot><tr style="font-weight:700;background:#F8FAFC;"><td style="padding:10px 12px;">Total Deductions</td><td style="padding:10px 12px;text-align:right;">${formatInrFromPaise(item.total_deductions_paise)}</td></tr></tfoot>
        </table>
      </div>
    </div>

    <div class="net-bar">
      <div>
        <div style="font-size:12px;color:#64748B;">Net Salary Payable</div>
        <div style="font-size:24px;font-weight:800;color:${accent};font-variant-numeric:tabular-nums;">${formatInrFromPaise(item.net_pay_paise)}</div>
      </div>
      <div style="text-align:right;font-size:12px;color:#475569;">
        <div style="font-weight:700;margin-top:16px;">${escapeHtml(settings.authorized_signatory_name || "Authorized Signatory")}</div>
        <div>${escapeHtml(settings.authorized_signatory_designation || "Principal / Accounts")}</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export async function generatePayrollBankAdviceExcel(
  schoolId: string,
  runId: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<Buffer>> {
  const detail = await getPayrollRunDetail(schoolId, runId, client);
  if (detail.error || !detail.data) return { error: detail.error || "Payroll run not found.", statusCode: 404 };

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Salary Bank Advice");
  ws.columns = [
    { header: "Payslip No", key: "payslip_number", width: 20 },
    { header: "Employee Code", key: "employee_code", width: 16 },
    { header: "Staff Name", key: "full_name", width: 26 },
    { header: "Bank Name", key: "bank_name", width: 22 },
    { header: "Account No (Masked)", key: "account_no", width: 20 },
    { header: "IFSC Code", key: "ifsc", width: 15 },
    { header: "Gross Earnings (INR)", key: "gross", width: 18 },
    { header: "Deductions (INR)", key: "deductions", width: 18 },
    { header: "Net Payable (INR)", key: "net", width: 18 },
    { header: "Payment Status", key: "status", width: 14 },
    { header: "Payment Ref", key: "ref", width: 20 },
  ];
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };

  detail.data.items.forEach((item) => {
    const s = item.staff_snapshot || ({} as any);
    ws.addRow({
      payslip_number: item.payslip_number,
      employee_code: s.employee_code || "",
      full_name: s.full_name || "",
      bank_name: s.bank_name || "",
      account_no: s.bank_account_no_masked || "",
      ifsc: s.ifsc_code || "",
      gross: Number((item.gross_earnings_paise / 100).toFixed(2)),
      deductions: Number((item.total_deductions_paise / 100).toFixed(2)),
      net: Number((item.net_pay_paise / 100).toFixed(2)),
      status: item.payment_status,
      ref: item.payment_reference || "",
    });
  });

  const buf = await wb.xlsx.writeBuffer();
  return { data: Buffer.from(buf) };
}
