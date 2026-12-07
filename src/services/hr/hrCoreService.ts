/**
 * HR Core Service: Settings, Organization (Departments & Designations),
 * Staff Directory, 8-Step Onboarding Persistence, Qualifications, Experience,
 * Profile Photo Storage, and Bulk Excel Import.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";
import { supabase as defaultSupabase } from "../../lib/supabase";
import type {
  HrDepartment,
  HrDesignation,
  HrSettings,
  HrStaffExperience,
  HrStaffQualification,
  HrStaffRecord,
} from "../../types/hr";

export interface HrServiceResult<T> {
  data?: T;
  error?: string;
  code?: string;
  statusCode?: number;
}

export function mapHrDbError<T = never>(error: any, fallback: string): HrServiceResult<T> {
  if (!error) return { error: fallback, code: "HR_ERROR", statusCode: 400 };
  if (error.code === "23505") {
    return { error: "A record with this code or name already exists in this school.", code: "CONFLICT", statusCode: 409 };
  }
  if (error.code === "23503") {
    return { error: "Referenced record was not found or belongs to another school.", code: "INVALID_REF", statusCode: 400 };
  }
  if (error.code === "42501") {
    return { error: "Permission denied for this school resource.", code: "FORBIDDEN", statusCode: 403 };
  }
  return { error: error.message || fallback, code: error.code || "HR_ERROR", statusCode: 400 };
}

export function maskAadhaar(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  return digits.slice(-4);
}

export function maskPan(raw?: string | null): string | null {
  if (!raw) return null;
  const clean = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (clean.length <= 4) return clean;
  return `${clean.slice(0, 2)}${"*".repeat(Math.max(2, clean.length - 5))}${clean.slice(-3)}`;
}

export function maskBankAccount(raw?: string | null): string | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/\s+/g, "");
  if (clean.length <= 4) return clean;
  return `XXXX${clean.slice(-4)}`;
}

export function sanitizeStaffForReader(row: any, canViewSensitive: boolean): HrStaffRecord {
  const fullName = [row.first_name, row.middle_name, row.last_name].filter(Boolean).join(" ").trim();
  const base: HrStaffRecord = {
    ...row,
    full_name: fullName,
    department_name: row.hr_departments?.name || row.department_name || null,
    reporting_manager_name: row.reporting_manager
      ? [row.reporting_manager.first_name, row.reporting_manager.last_name].filter(Boolean).join(" ")
      : null,
  };

  if (!canViewSensitive) {
    base.aadhaar_last4 = base.aadhaar_last4 ? `XXXX-${base.aadhaar_last4}` : null;
    base.pan_masked = base.pan_masked ? "Restricted" : null;
    base.bank_account_no_masked = base.bank_account_no_masked ? "Restricted" : null;
    base.uan_number = base.uan_number ? "Restricted" : null;
    base.esic_number = base.esic_number ? "Restricted" : null;
    base.pf_account_no = base.pf_account_no ? "Restricted" : null;
    base.ifsc_code = base.ifsc_code ? "Restricted" : null;
  }

  delete (base as any).bank_account_enc;
  delete (base as any).hr_departments;
  delete (base as any).reporting_manager;
  return base;
}

const DEFAULT_DEPARTMENTS = [
  { name: "Teaching & Academics", code: "ACAD", category: "teaching", sort_order: 1 },
  { name: "School Administration", code: "ADMIN", category: "administrative", sort_order: 2 },
  { name: "Accounts & Finance", code: "FIN", category: "administrative", sort_order: 3 },
  { name: "Science & Computer Labs", code: "LAB", category: "teaching", sort_order: 4 },
  { name: "Library & Resources", code: "LIB", category: "non_teaching", sort_order: 5 },
  { name: "Transport & Fleet", code: "TRNS", category: "transport", sort_order: 6 },
  { name: "Support & Campus Security", code: "SUPP", category: "support", sort_order: 7 },
] as const;

const DEFAULT_DESIGNATIONS = [
  { title: "Principal", code: "PRIN", level_order: 1, staff_category: "administrative", default_erp_role: "admin" },
  { title: "Vice Principal", code: "VP", level_order: 2, staff_category: "administrative", default_erp_role: "admin" },
  { title: "Academic Coordinator", code: "COORD", level_order: 3, staff_category: "teaching", default_erp_role: "teacher" },
  { title: "PGT Teacher", code: "PGT", level_order: 4, staff_category: "teaching", default_erp_role: "teacher" },
  { title: "TGT Teacher", code: "TGT", level_order: 5, staff_category: "teaching", default_erp_role: "teacher" },
  { title: "PRT Teacher", code: "PRT", level_order: 6, staff_category: "teaching", default_erp_role: "teacher" },
  { title: "Head Accountant", code: "ACC", level_order: 7, staff_category: "administrative", default_erp_role: "accountant" },
  { title: "Office Clerk", code: "CLK", level_order: 8, staff_category: "non_teaching", default_erp_role: "accountant" },
  { title: "Librarian", code: "LIB", level_order: 9, staff_category: "non_teaching", default_erp_role: "teacher" },
  { title: "Lab Assistant", code: "LAB", level_order: 10, staff_category: "non_teaching", default_erp_role: "teacher" },
  { title: "Bus Driver", code: "DRV", level_order: 11, staff_category: "transport", default_erp_role: "driver" },
  { title: "Support Staff / Peon", code: "SUPP", level_order: 12, staff_category: "support", default_erp_role: "driver" },
] as const;

const DEFAULT_LEAVE_TYPES = [
  { name: "Casual Leave", code: "CL", annual_quota: 12, is_paid: true, allow_carry_forward: false, max_carry_forward: 0, requires_document: false, applicable_gender: "all", color_hex: "#2563EB" },
  { name: "Sick / Medical Leave", code: "SL", annual_quota: 10, is_paid: true, allow_carry_forward: false, max_carry_forward: 0, requires_document: true, applicable_gender: "all", color_hex: "#0D9488" },
  { name: "Earned / Privilege Leave", code: "EL", annual_quota: 15, is_paid: true, allow_carry_forward: true, max_carry_forward: 30, requires_document: false, applicable_gender: "all", color_hex: "#7C3AED" },
  { name: "Maternity Leave", code: "ML", annual_quota: 180, is_paid: true, allow_carry_forward: false, max_carry_forward: 0, requires_document: true, applicable_gender: "female", color_hex: "#DB2777" },
  { name: "Loss of Pay (Unpaid)", code: "LWP", annual_quota: 0, is_paid: false, allow_carry_forward: false, max_carry_forward: 0, requires_document: false, applicable_gender: "all", color_hex: "#E11D48" },
] as const;

const DEFAULT_SALARY_COMPONENTS = [
  { name: "Basic Pay", code: "BASIC", component_type: "earning", calculation_type: "fixed", default_amount_paise: 0, percentage_bps: 0, is_taxable: true, is_statutory: false, sort_order: 1 },
  { name: "House Rent Allowance (HRA)", code: "HRA", component_type: "earning", calculation_type: "percent_of_basic", default_amount_paise: 0, percentage_bps: 4000, is_taxable: true, is_statutory: false, sort_order: 2 },
  { name: "Dearness Allowance (DA)", code: "DA", component_type: "earning", calculation_type: "percent_of_basic", default_amount_paise: 0, percentage_bps: 1000, is_taxable: true, is_statutory: false, sort_order: 3 },
  { name: "Conveyance & Special Allowance", code: "TA", component_type: "earning", calculation_type: "fixed", default_amount_paise: 200000, percentage_bps: 0, is_taxable: true, is_statutory: false, sort_order: 4 },
  { name: "Employee Provident Fund (PF)", code: "PF", component_type: "deduction", calculation_type: "percent_of_basic", default_amount_paise: 0, percentage_bps: 1200, is_taxable: false, is_statutory: true, sort_order: 5 },
  { name: "Professional Tax (PT)", code: "PT", component_type: "deduction", calculation_type: "fixed", default_amount_paise: 20000, percentage_bps: 0, is_taxable: false, is_statutory: true, sort_order: 6 },
  { name: "TDS (Income Tax)", code: "TDS", component_type: "deduction", calculation_type: "fixed", default_amount_paise: 0, percentage_bps: 0, is_taxable: false, is_statutory: true, sort_order: 7 },
] as const;

/**
 * Ensures baseline HR configuration & templates exist for a school on first access (idempotent).
 */
export async function ensureHrDefaults(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrSettings> {
  const { data: existing } = await client
    .from("hr_settings")
    .select("*")
    .eq("school_id", schoolId)
    .maybeSingle();

  if (existing) {
    return existing as HrSettings;
  }

  const { data: created } = await client
    .from("hr_settings")
    .upsert({ school_id: schoolId }, { onConflict: "school_id" })
    .select("*")
    .maybeSingle();

  // Seed default departments if empty
  const { count: deptCount } = await client
    .from("hr_departments")
    .select("id", { count: "exact", head: true })
    .eq("school_id", schoolId);
  if ((deptCount || 0) === 0) {
    await client.from("hr_departments").insert(
      DEFAULT_DEPARTMENTS.map((d) => ({ ...d, school_id: schoolId }))
    );
  }

  // Seed default designations if empty
  const { count: desigCount } = await client
    .from("hr_designations")
    .select("id", { count: "exact", head: true })
    .eq("school_id", schoolId);
  if ((desigCount || 0) === 0) {
    await client.from("hr_designations").insert(
      DEFAULT_DESIGNATIONS.map((d) => ({ ...d, school_id: schoolId }))
    );
  }

  // Seed default leave types if empty
  const { count: leaveCount } = await client
    .from("hr_leave_types")
    .select("id", { count: "exact", head: true })
    .eq("school_id", schoolId);
  if ((leaveCount || 0) === 0) {
    await client.from("hr_leave_types").insert(
      DEFAULT_LEAVE_TYPES.map((l) => ({ ...l, school_id: schoolId }))
    );
  }

  // Seed default salary components if empty
  const { count: compCount } = await client
    .from("hr_salary_components")
    .select("id", { count: "exact", head: true })
    .eq("school_id", schoolId);
  if ((compCount || 0) === 0) {
    await client.from("hr_salary_components").insert(
      DEFAULT_SALARY_COMPONENTS.map((c) => ({ ...c, school_id: schoolId }))
    );
  }

  return (created || {
    id: "",
    school_id: schoolId,
    employee_code_prefix: "EMP",
    employee_code_next_seq: 1,
    employee_code_padding: 4,
    auto_generate_employee_code: true,
    working_days: [1, 2, 3, 4, 5, 6],
    second_saturday_off: false,
    default_shift_start: "08:00",
    default_shift_end: "15:00",
    late_grace_minutes: 15,
    half_day_threshold_minutes: 240,
    attendance_lock_days: 7,
    allow_self_leave_apply: true,
    leave_approval_levels: 1,
    payroll_cycle_day: 1,
    pf_enabled: true,
    pf_employee_rate_bps: 1200,
    pf_employer_rate_bps: 1200,
    pf_wage_ceiling_paise: 1500000,
    esic_enabled: false,
    esic_employee_rate_bps: 75,
    esic_employer_rate_bps: 325,
    esic_wage_ceiling_paise: 2100000,
    pt_enabled: true,
    pt_default_amount_paise: 20000,
    tds_enabled: true,
    lop_calculation_mode: "calendar_days",
    payslip_theme: "classic_blue",
  }) as HrSettings;
}

export async function getHrSettings(schoolId: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrSettings>> {
  const settings = await ensureHrDefaults(schoolId, client);
  return { data: settings };
}

export async function updateHrSettings(
  schoolId: string,
  payload: Partial<HrSettings>,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrSettings>> {
  await ensureHrDefaults(schoolId, client);
  const { id: _id, school_id: _sid, created_at: _c, updated_at: _u, ...clean } = payload as any;
  const { data, error } = await client
    .from("hr_settings")
    .update(clean)
    .eq("school_id", schoolId)
    .select("*")
    .single();
  if (error || !data) return mapHrDbError(error, "Failed to update HR settings.");
  return { data: data as HrSettings };
}

async function generateEmployeeCode(schoolId: string, client: SupabaseClient): Promise<string> {
  const settings = await ensureHrDefaults(schoolId, client);
  const seq = settings.employee_code_next_seq || 1;
  const prefix = settings.employee_code_prefix || "EMP";
  const pad = settings.employee_code_padding || 4;
  const code = `${prefix}-${String(seq).padStart(pad, "0")}`;
  await client
    .from("hr_settings")
    .update({ employee_code_next_seq: seq + 1 })
    .eq("school_id", schoolId);
  return code;
}

// ─── Departments & Designations ─────────────────────────────────────────────

export async function listDepartments(schoolId: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrDepartment[]>> {
  await ensureHrDefaults(schoolId, client);
  const [deptRes, staffRes] = await Promise.all([
    client
      .from("hr_departments")
      .select("*, head:staff!hr_departments_head_staff_id_fkey(id, first_name, last_name)")
      .eq("school_id", schoolId)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    client
      .from("staff")
      .select("id, department_id")
      .eq("school_id", schoolId)
      .is("deleted_at", null)
      .neq("status", "archived"),
  ]);

  if (deptRes.error) return mapHrDbError(deptRes.error, "Failed to load departments.");
  const countMap = new Map<string, number>();
  (staffRes.data || []).forEach((s: any) => {
    if (s.department_id) countMap.set(s.department_id, (countMap.get(s.department_id) || 0) + 1);
  });

  const rows: HrDepartment[] = (deptRes.data || []).map((d: any) => ({
    ...d,
    head_staff_name: d.head ? [d.head.first_name, d.head.last_name].filter(Boolean).join(" ") : null,
    staff_count: countMap.get(d.id) || 0,
  }));
  return { data: rows };
}

export async function upsertDepartment(
  schoolId: string,
  input: any,
  id?: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrDepartment>> {
  const row = {
    school_id: schoolId,
    name: input.name,
    code: input.code || null,
    category: input.category || "teaching",
    head_staff_id: input.head_staff_id || null,
    description: input.description || null,
    sort_order: input.sort_order ?? 0,
    is_active: input.is_active ?? true,
  };
  const query = id
    ? client.from("hr_departments").update(row).eq("school_id", schoolId).eq("id", id).select("*").single()
    : client.from("hr_departments").insert(row).select("*").single();
  const { data, error } = await query;
  if (error || !data) return mapHrDbError(error, "Failed to save department.");
  return { data: data as HrDepartment };
}

export async function deleteDepartment(schoolId: string, id: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<{ deleted: boolean }>> {
  const { count } = await client
    .from("staff")
    .select("id", { count: "exact", head: true })
    .eq("school_id", schoolId)
    .eq("department_id", id)
    .is("deleted_at", null);
  if ((count || 0) > 0) {
    return { error: `Cannot delete department with ${count} assigned staff members. Reassign them first.`, statusCode: 400 };
  }
  const { error } = await client.from("hr_departments").delete().eq("school_id", schoolId).eq("id", id);
  if (error) return mapHrDbError(error, "Failed to delete department.");
  return { data: { deleted: true } };
}

export async function listDesignations(schoolId: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrDesignation[]>> {
  await ensureHrDefaults(schoolId, client);
  const [desRes, staffRes] = await Promise.all([
    client
      .from("hr_designations")
      .select("*, hr_departments(id, name)")
      .eq("school_id", schoolId)
      .order("level_order", { ascending: true })
      .order("title", { ascending: true }),
    client
      .from("staff")
      .select("id, designation_id, designation")
      .eq("school_id", schoolId)
      .is("deleted_at", null)
      .neq("status", "archived"),
  ]);
  if (desRes.error) return mapHrDbError(desRes.error, "Failed to load designations.");
  const countMap = new Map<string, number>();
  (staffRes.data || []).forEach((s: any) => {
    if (s.designation_id) countMap.set(s.designation_id, (countMap.get(s.designation_id) || 0) + 1);
  });
  const rows: HrDesignation[] = (desRes.data || []).map((d: any) => ({
    ...d,
    department_name: d.hr_departments?.name || null,
    staff_count: countMap.get(d.id) || 0,
  }));
  return { data: rows };
}

export async function upsertDesignation(
  schoolId: string,
  input: any,
  id?: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrDesignation>> {
  const row = {
    school_id: schoolId,
    department_id: input.department_id || null,
    title: input.title,
    code: input.code || null,
    level_order: input.level_order ?? 10,
    staff_category: input.staff_category || "teaching",
    default_erp_role: input.default_erp_role || "teacher",
    description: input.description || null,
    is_active: input.is_active ?? true,
  };
  const query = id
    ? client.from("hr_designations").update(row).eq("school_id", schoolId).eq("id", id).select("*").single()
    : client.from("hr_designations").insert(row).select("*").single();
  const { data, error } = await query;
  if (error || !data) return mapHrDbError(error, "Failed to save designation.");
  return { data: data as HrDesignation };
}

export async function deleteDesignation(schoolId: string, id: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<{ deleted: boolean }>> {
  const { error } = await client.from("hr_designations").delete().eq("school_id", schoolId).eq("id", id);
  if (error) return mapHrDbError(error, "Failed to delete designation.");
  return { data: { deleted: true } };
}

// ─── Staff Directory & Profiles ─────────────────────────────────────────────

export async function listHrStaff(
  schoolId: string,
  filters: {
    search?: string;
    department_id?: string;
    staff_category?: string;
    employment_type?: string;
    status?: string;
    role?: string;
    includeArchived?: boolean;
  } = {},
  canViewSensitive = false,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrStaffRecord[]>> {
  let query = client
    .from("staff")
    .select("*, hr_departments!staff_department_id_fkey(id, name)")
    .eq("school_id", schoolId)
    .is("deleted_at", null)
    .order("first_name", { ascending: true });

  if (!filters.includeArchived && filters.status !== "archived") {
    query = query.neq("status", "archived");
  }
  if (filters.department_id && filters.department_id !== "all") {
    query = query.eq("department_id", filters.department_id);
  }
  if (filters.staff_category && filters.staff_category !== "all") {
    query = query.eq("staff_category", filters.staff_category);
  }
  if (filters.employment_type && filters.employment_type !== "all") {
    query = query.eq("employment_type", filters.employment_type);
  }
  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }
  if (filters.role && filters.role !== "all") {
    query = query.eq("role", filters.role);
  }

  const { data, error } = await query;
  if (error) return mapHrDbError(error, "Failed to load staff directory.");

  // Attach ERP role from school_members if user_id is linked
  const userIds = (data || []).map((s: any) => s.user_id).filter(Boolean);
  const memberRoleMap = new Map<string, { role: string; extra_permissions: string[]; active: boolean }>();
  if (userIds.length > 0) {
    const { data: members } = await client
      .from("school_members")
      .select("user_id, role, extra_permissions, active")
      .eq("school_id", schoolId)
      .in("user_id", userIds);
    (members || []).forEach((m: any) => {
      memberRoleMap.set(m.user_id, m);
    });
  }

  let rows = (data || []).map((row: any) => {
    const sanitized = sanitizeStaffForReader(row, canViewSensitive);
    if (row.user_id && memberRoleMap.has(row.user_id)) {
      const m = memberRoleMap.get(row.user_id)!;
      sanitized.erp_role = m.role;
      sanitized.extra_permissions = m.extra_permissions || [];
      sanitized.portal_access_enabled = Boolean(m.active);
    }
    if (sanitized.photo_path && sanitized.photo_path.startsWith("http")) {
      sanitized.photo_url = sanitized.photo_path;
    } else if (sanitized.photo_path) {
      const { data: pub } = client.storage.from("school-assets").getPublicUrl(sanitized.photo_path);
      sanitized.photo_url = pub?.publicUrl || null;
    }
    return sanitized;
  });

  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    rows = rows.filter(
      (s) =>
        (s.full_name || "").toLowerCase().includes(q) ||
        (s.employee_code || "").toLowerCase().includes(q) ||
        (s.email || "").toLowerCase().includes(q) ||
        (s.phone || "").toLowerCase().includes(q) ||
        (s.designation || "").toLowerCase().includes(q)
    );
  }

  return { data: rows };
}

export async function getHrStaffDetail(
  schoolId: string,
  staffId: string,
  canViewSensitive: boolean,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{
  staff: HrStaffRecord;
  qualifications: HrStaffQualification[];
  experience: HrStaffExperience[];
  leaveBalances: any[];
  recentAttendance: any[];
  currentSalary: any | null;
  salaryHistory: any[];
  documents: any[];
  academicAssignments: { classTeacherOf: any[]; subjects: any[] };
  activityLogs: any[];
}>> {
  const { data: raw, error } = await client
    .from("staff")
    .select("*, hr_departments!staff_department_id_fkey(id, name)")
    .eq("school_id", schoolId)
    .eq("id", staffId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) return mapHrDbError(error, "Failed to fetch staff profile.");
  if (!raw) return { error: "Staff member not found.", code: "NOT_FOUND", statusCode: 404 };

  const staff = sanitizeStaffForReader(raw, canViewSensitive);
  if (staff.photo_path && staff.photo_path.startsWith("http")) {
    staff.photo_url = staff.photo_path;
  } else if (staff.photo_path) {
    const { data: pub } = client.storage.from("school-assets").getPublicUrl(staff.photo_path);
    staff.photo_url = pub?.publicUrl || null;
  }

  const currentYear = String(new Date().getFullYear());
  const [
    qualRes,
    expRes,
    balRes,
    attRes,
    salRes,
    docRes,
    classTeacherRes,
    subjRes,
    auditRes,
    memberRes,
  ] = await Promise.all([
    client.from("hr_staff_qualifications").select("*").eq("school_id", schoolId).eq("staff_id", staffId).order("passing_year", { ascending: false }),
    client.from("hr_staff_experience").select("*").eq("school_id", schoolId).eq("staff_id", staffId).order("from_date", { ascending: false }),
    client.from("hr_leave_balances").select("*, hr_leave_types(id, name, code, color_hex, is_paid)").eq("school_id", schoolId).eq("staff_id", staffId).eq("leave_year", currentYear),
    client.from("hr_attendance_records").select("*").eq("school_id", schoolId).eq("staff_id", staffId).order("attendance_date", { ascending: false }).limit(31),
    canViewSensitive
      ? client.from("hr_staff_salary_assignments").select("*, hr_salary_structures(id, name)").eq("school_id", schoolId).eq("staff_id", staffId).order("effective_from", { ascending: false })
      : Promise.resolve({ data: [] as any[] }),
    client.from("hr_staff_documents").select("*").eq("school_id", schoolId).eq("staff_id", staffId).is("deleted_at", null).order("created_at", { ascending: false }),
    client.from("class_teacher_assignments").select("id, section_id, is_primary, sections(id, name, classes(id, name))").eq("school_id", schoolId).eq("staff_id", staffId).eq("status", "active"),
    client.from("teacher_subject_assignments").select("id, subjects(id, name, code), sections(id, name, classes(id, name))").eq("school_id", schoolId).eq("staff_id", staffId),
    client.from("audit_logs").select("*").eq("school_id", schoolId).eq("entity_id", staffId).order("created_at", { ascending: false }).limit(25),
    raw.user_id
      ? client.from("school_members").select("role, extra_permissions, active").eq("school_id", schoolId).eq("user_id", raw.user_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  if (memberRes.data) {
    staff.erp_role = (memberRes.data as any).role;
    staff.extra_permissions = (memberRes.data as any).extra_permissions || [];
    staff.portal_access_enabled = Boolean((memberRes.data as any).active);
  }

  const salaryHistory = (salRes.data || []).map((s: any) => ({
    ...s,
    structure_name: s.hr_salary_structures?.name || null,
  }));
  const currentSalary = salaryHistory.find((s: any) => s.is_current) || salaryHistory[0] || null;

  return {
    data: {
      staff,
      qualifications: (qualRes.data || []) as HrStaffQualification[],
      experience: (expRes.data || []) as HrStaffExperience[],
      leaveBalances: (balRes.data || []).map((b: any) => ({
        ...b,
        leave_type_name: b.hr_leave_types?.name,
        leave_type_code: b.hr_leave_types?.code,
        color_hex: b.hr_leave_types?.color_hex,
        is_paid: b.hr_leave_types?.is_paid,
        available: Math.max(0, Number(b.allocated) + Number(b.carried_forward) + Number(b.adjusted) - Number(b.used) - Number(b.pending)),
      })),
      recentAttendance: attRes.data || [],
      currentSalary,
      salaryHistory,
      documents: docRes.data || [],
      academicAssignments: {
        classTeacherOf: classTeacherRes.data || [],
        subjects: subjRes.data || [],
      },
      activityLogs: auditRes.data || [],
    },
  };
}

export async function createHrStaff(
  schoolId: string,
  userId: string | undefined,
  input: any,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrStaffRecord>> {
  const settings = await ensureHrDefaults(schoolId, client);

  let employeeCode = input.employee_code?.trim() || null;
  if (!employeeCode && settings.auto_generate_employee_code) {
    employeeCode = await generateEmployeeCode(schoolId, client);
  }

  // Check unique email in school if provided
  const cleanEmail = input.email?.trim()?.toLowerCase() || null;
  if (cleanEmail) {
    const { data: emailConflict } = await client
      .from("staff")
      .select("id")
      .eq("school_id", schoolId)
      .ilike("email", cleanEmail)
      .is("deleted_at", null)
      .neq("status", "archived")
      .maybeSingle();
    if (emailConflict) {
      return { error: `Email '${cleanEmail}' is already assigned to another active staff member.`, code: "CONFLICT", statusCode: 409 };
    }
  }

  const row = {
    school_id: schoolId,
    employee_code: employeeCode,
    first_name: input.first_name.trim(),
    middle_name: input.middle_name?.trim() || null,
    last_name: input.last_name?.trim() || null,
    email: cleanEmail,
    personal_email: input.personal_email?.trim()?.toLowerCase() || null,
    phone: input.phone?.trim() || null,
    alternate_phone: input.alternate_phone?.trim() || null,
    role: input.role || "teacher",
    designation: input.designation?.trim() || null,
    designation_id: input.designation_id || null,
    department_id: input.department_id || null,
    staff_category: input.staff_category || "teaching",
    employment_type: input.employment_type || "permanent",
    joining_date: input.joining_date || null,
    confirmation_date: input.confirmation_date || null,
    probation_end_date: input.probation_end_date || null,
    reporting_manager_id: input.reporting_manager_id || null,
    work_shift: input.work_shift || "Day Shift (08:00 - 15:00)",
    biometric_code: input.biometric_code?.trim() || null,
    gender: input.gender || null,
    date_of_birth: input.date_of_birth || null,
    blood_group: input.blood_group?.trim() || null,
    marital_status: input.marital_status?.trim() || null,
    nationality: input.nationality?.trim() || "Indian",
    emergency_contact_name: input.emergency_contact_name?.trim() || null,
    emergency_contact_relation: input.emergency_contact_relation?.trim() || null,
    emergency_contact_phone: input.emergency_contact_phone?.trim() || null,
    current_address: input.current_address?.trim() || null,
    permanent_address: input.permanent_address?.trim() || null,
    city: input.city?.trim() || null,
    state: input.state?.trim() || null,
    pin_code: input.pin_code?.trim() || null,
    aadhaar_last4: maskAadhaar(input.aadhaar_number),
    pan_masked: maskPan(input.pan_number),
    uan_number: input.uan_number?.trim() || null,
    pf_account_no: input.pf_account_no?.trim() || null,
    esic_number: input.esic_number?.trim() || null,
    bank_name: input.bank_name?.trim() || null,
    bank_account_no_masked: maskBankAccount(input.bank_account_number),
    ifsc_code: input.ifsc_code?.trim()?.toUpperCase() || null,
    bank_branch: input.bank_branch?.trim() || null,
    account_holder_name: input.account_holder_name?.trim() || null,
    tax_regime: input.tax_regime || "new",
    highest_qualification: input.highest_qualification?.trim() || null,
    specialization: input.specialization?.trim() || null,
    experience_years: input.experience_years ?? 0,
    portal_access_enabled: Boolean(input.portal_access_enabled),
    status: input.status || "active",
    notes: input.notes?.trim() || null,
    created_by: userId || null,
  };

  const { data: created, error } = await client.from("staff").insert(row).select("*").single();
  if (error || !created) return mapHrDbError(error, "Failed to create staff member.");

  // Automatically initialize current year leave balances from active school leave types
  const currentYear = String(new Date().getFullYear());
  const { data: leaveTypes } = await client
    .from("hr_leave_types")
    .select("*")
    .eq("school_id", schoolId)
    .eq("is_active", true);
  if (leaveTypes && leaveTypes.length > 0) {
    const eligible = leaveTypes.filter(
      (lt: any) => lt.applicable_gender === "all" || !row.gender || lt.applicable_gender === row.gender
    );
    if (eligible.length > 0) {
      await client.from("hr_leave_balances").upsert(
        eligible.map((lt: any) => ({
          school_id: schoolId,
          staff_id: created.id,
          leave_type_id: lt.id,
          leave_year: currentYear,
          allocated: Number(lt.annual_quota || 0),
        })),
        { onConflict: "school_id,staff_id,leave_type_id,leave_year" }
      );
    }
  }

  return { data: sanitizeStaffForReader(created, true) };
}

export async function updateHrStaff(
  schoolId: string,
  staffId: string,
  input: any,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrStaffRecord>> {
  const { data: existing } = await client
    .from("staff")
    .select("*")
    .eq("school_id", schoolId)
    .eq("id", staffId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!existing) return { error: "Staff member not found.", code: "NOT_FOUND", statusCode: 404 };

  const patch: Record<string, any> = {};
  const directKeys = [
    "employee_code", "first_name", "middle_name", "last_name", "personal_email",
    "phone", "alternate_phone", "role", "designation", "designation_id", "department_id",
    "staff_category", "employment_type", "joining_date", "confirmation_date",
    "probation_end_date", "reporting_manager_id", "work_shift", "biometric_code",
    "exit_date", "exit_reason", "gender", "date_of_birth", "blood_group",
    "marital_status", "nationality", "emergency_contact_name", "emergency_contact_relation",
    "emergency_contact_phone", "current_address", "permanent_address", "city", "state",
    "pin_code", "uan_number", "pf_account_no", "esic_number", "bank_name", "bank_branch",
    "account_holder_name", "tax_regime", "highest_qualification", "specialization",
    "experience_years", "status", "notes", "portal_access_enabled",
  ];

  for (const k of directKeys) {
    if (input[k] !== undefined) {
      patch[k] = input[k] === "" ? null : input[k];
    }
  }
  if (input.email !== undefined) {
    patch.email = input.email?.trim()?.toLowerCase() || null;
  }
  if (input.aadhaar_number !== undefined) {
    patch.aadhaar_last4 = maskAadhaar(input.aadhaar_number);
  }
  if (input.pan_number !== undefined) {
    patch.pan_masked = maskPan(input.pan_number);
  }
  if (input.bank_account_number !== undefined) {
    patch.bank_account_no_masked = maskBankAccount(input.bank_account_number);
  }
  if (input.ifsc_code !== undefined) {
    patch.ifsc_code = input.ifsc_code?.trim()?.toUpperCase() || null;
  }

  const { data: updated, error } = await client
    .from("staff")
    .update(patch)
    .eq("school_id", schoolId)
    .eq("id", staffId)
    .select("*")
    .single();

  if (error || !updated) return mapHrDbError(error, "Failed to update staff record.");
  return { data: sanitizeStaffForReader(updated, true) };
}

export async function archiveHrStaff(
  schoolId: string,
  staffId: string,
  reason?: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ archived: boolean }>> {
  const { data: existing } = await client
    .from("staff")
    .select("id, user_id")
    .eq("school_id", schoolId)
    .eq("id", staffId)
    .maybeSingle();

  if (!existing) return { error: "Staff member not found.", code: "NOT_FOUND", statusCode: 404 };

  const { error } = await client
    .from("staff")
    .update({
      status: "archived",
      portal_access_enabled: false,
      exit_reason: reason || "Archived by HR Administrator",
      exit_date: new Date().toISOString().split("T")[0],
    })
    .eq("school_id", schoolId)
    .eq("id", staffId);

  if (error) return mapHrDbError(error, "Failed to archive staff member.");

  // Deactivate ERP portal login membership on archive
  if (existing.user_id) {
    await client
      .from("school_members")
      .update({ active: false })
      .eq("school_id", schoolId)
      .eq("user_id", existing.user_id);
  }

  return { data: { archived: true } };
}

export async function addStaffQualification(
  schoolId: string,
  staffId: string,
  input: any,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrStaffQualification>> {
  const { data, error } = await client
    .from("hr_staff_qualifications")
    .insert({ ...input, school_id: schoolId, staff_id: staffId })
    .select("*")
    .single();
  if (error || !data) return mapHrDbError(error, "Failed to save qualification.");
  return { data: data as HrStaffQualification };
}

export async function deleteStaffQualification(
  schoolId: string,
  qualId: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ deleted: boolean }>> {
  const { error } = await client.from("hr_staff_qualifications").delete().eq("school_id", schoolId).eq("id", qualId);
  if (error) return mapHrDbError(error, "Failed to remove qualification.");
  return { data: { deleted: true } };
}

export async function addStaffExperience(
  schoolId: string,
  staffId: string,
  input: any,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrStaffExperience>> {
  const { data, error } = await client
    .from("hr_staff_experience")
    .insert({ ...input, school_id: schoolId, staff_id: staffId })
    .select("*")
    .single();
  if (error || !data) return mapHrDbError(error, "Failed to save experience.");
  return { data: data as HrStaffExperience };
}

export async function deleteStaffExperience(
  schoolId: string,
  expId: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ deleted: boolean }>> {
  const { error } = await client.from("hr_staff_experience").delete().eq("school_id", schoolId).eq("id", expId);
  if (error) return mapHrDbError(error, "Failed to remove experience.");
  return { data: { deleted: true } };
}

export async function uploadStaffProfilePhoto(
  schoolId: string,
  staffId: string,
  fileName: string,
  mimeType: string,
  base64Content: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ photo_path: string; photo_url: string }>> {
  const clean = base64Content.includes(",") ? base64Content.split(",")[1] : base64Content;
  const buffer = Buffer.from(clean, "base64");
  if (!buffer.length) return { error: "Empty image upload.", statusCode: 400 };
  if (buffer.length > 3 * 1024 * 1024) return { error: "Photo exceeds 3 MB limit.", statusCode: 400 };

  const ext = (fileName.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
  const objectKey = `schools/${schoolId}/staff-photos/${staffId}-${Date.now()}.${ext}`;
  const { error: uploadErr } = await client.storage.from("school-assets").upload(objectKey, buffer, {
    contentType: mimeType || "image/jpeg",
    upsert: true,
  });
  if (uploadErr) return { error: uploadErr.message || "Photo upload failed.", statusCode: 500 };

  await client.from("staff").update({ photo_path: objectKey }).eq("school_id", schoolId).eq("id", staffId);
  const { data: pub } = client.storage.from("school-assets").getPublicUrl(objectKey);
  return { data: { photo_path: objectKey, photo_url: pub?.publicUrl || "" } };
}

// ─── Excel Template & Bulk Import ───────────────────────────────────────────

export async function generateStaffExcelTemplate(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<Buffer> {
  const [deptsRes, desigsRes] = await Promise.all([
    listDepartments(schoolId, client),
    listDesignations(schoolId, client),
  ]);
  const deptNames = (deptsRes.data || []).map((d) => d.name);
  const desigNames = (desigsRes.data || []).map((d) => d.title);

  const wb = new ExcelJS.Workbook();
  wb.creator = "MyZkool HR";
  wb.created = new Date();

  const guideSheet = wb.addWorksheet("Instructions");
  guideSheet.columns = [{ width: 22 }, { width: 72 }];
  guideSheet.addRow(["MyZkool – Staff & HR Bulk Import Template"]).font = { bold: true, size: 14, color: { argb: "FF1E3A8A" } };
  guideSheet.addRow(["Step 1", "Fill staff details in the 'Staff Data' sheet starting from Row 2."]);
  guideSheet.addRow(["Step 2", "First Name and Role are mandatory. Leave Employee Code blank to auto-generate."]);
  guideSheet.addRow(["Step 3", "Dates should be YYYY-MM-DD (e.g., 2026-04-01)."]);
  guideSheet.addRow(["Step 4", "Basic Pay INR accepts monthly numeric rupees (e.g. 35000)."]);

  const dataSheet = wb.addWorksheet("Staff Data");
  const columns = [
    { header: "Employee Code", key: "employee_code", width: 16 },
    { header: "First Name *", key: "first_name", width: 18 },
    { header: "Last Name", key: "last_name", width: 18 },
    { header: "Email", key: "email", width: 26 },
    { header: "Phone", key: "phone", width: 16 },
    { header: "Role *", key: "role", width: 18 },
    { header: "Category", key: "staff_category", width: 18 },
    { header: "Department", key: "department_name", width: 24 },
    { header: "Designation", key: "designation", width: 22 },
    { header: "Employment Type", key: "employment_type", width: 18 },
    { header: "Joining Date", key: "joining_date", width: 15 },
    { header: "Gender", key: "gender", width: 14 },
    { header: "Highest Qualification", key: "highest_qualification", width: 22 },
    { header: "Monthly Basic Pay (INR)", key: "basic_pay_inr", width: 20 },
  ];
  dataSheet.columns = columns;
  dataSheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  dataSheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
  dataSheet.views = [{ state: "frozen", ySplit: 1 }];

  const listsSheet = wb.addWorksheet("Lists");
  listsSheet.state = "hidden";
  const roles = ["teacher", "accountant", "principal", "vice_principal", "coordinator", "librarian", "lab_assistant", "counselor", "clerk", "it_admin", "driver", "attendant", "security", "peon", "other"];
  const categories = ["teaching", "non_teaching", "administrative", "support", "transport"];
  const empTypes = ["permanent", "contract", "probation", "visiting", "part_time"];
  const genders = ["male", "female", "other"];

  const maxLen = Math.max(roles.length, categories.length, empTypes.length, deptNames.length, desigNames.length, genders.length);
  for (let i = 0; i < maxLen; i++) {
    listsSheet.addRow([
      roles[i] || "",
      categories[i] || "",
      deptNames[i] || "",
      desigNames[i] || "",
      empTypes[i] || "",
      genders[i] || "",
    ]);
  }

  for (let r = 2; r <= 300; r++) {
    dataSheet.getCell(`F${r}`).dataValidation = { type: "list", allowBlank: false, formulae: [`Lists!$A$1:$A$${roles.length}`] };
    dataSheet.getCell(`G${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Lists!$B$1:$B$${categories.length}`] };
    if (deptNames.length > 0) {
      dataSheet.getCell(`H${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Lists!$C$1:$C$${deptNames.length}`] };
    }
    if (desigNames.length > 0) {
      dataSheet.getCell(`I${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Lists!$D$1:$D$${desigNames.length}`] };
    }
    dataSheet.getCell(`J${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Lists!$E$1:$E$${empTypes.length}`] };
    dataSheet.getCell(`L${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`Lists!$F$1:$F$${genders.length}`] };
  }

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

export async function importStaffRows(
  schoolId: string,
  userId: string | undefined,
  rows: any[],
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ importedCount: number; errors: { row: number; message: string }[]; createdStaff: HrStaffRecord[] }>> {
  const [deptsRes, desigsRes] = await Promise.all([
    listDepartments(schoolId, client),
    listDesignations(schoolId, client),
  ]);
  const deptByName = new Map((deptsRes.data || []).map((d) => [d.name.toLowerCase(), d.id]));
  const desigByTitle = new Map((desigsRes.data || []).map((d) => [d.title.toLowerCase(), d.id]));

  const createdStaff: HrStaffRecord[] = [];
  const errors: { row: number; message: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNum = r._rowNumber || i + 2;
    const firstName = String(r.first_name || "").trim();
    if (!firstName) {
      errors.push({ row: rowNum, message: "First Name is required." });
      continue;
    }
    const department_id = r.department_name ? deptByName.get(String(r.department_name).trim().toLowerCase()) || null : null;
    const designation_id = r.designation ? desigByTitle.get(String(r.designation).trim().toLowerCase()) || null : null;

    const res = await createHrStaff(
      schoolId,
      userId,
      {
        employee_code: r.employee_code || undefined,
        first_name: firstName,
        last_name: r.last_name || undefined,
        email: r.email || undefined,
        phone: r.phone || undefined,
        role: r.role || "teacher",
        staff_category: r.staff_category || "teaching",
        department_id,
        designation_id,
        designation: r.designation || undefined,
        employment_type: r.employment_type || "permanent",
        joining_date: r.joining_date || undefined,
        gender: r.gender || undefined,
        highest_qualification: r.highest_qualification || undefined,
      },
      client
    );

    if (res.error || !res.data) {
      errors.push({ row: rowNum, message: res.error || "Failed to import row." });
      continue;
    }

    const basicInr = Number(r.basic_pay_inr || 0);
    if (basicInr > 0 && Number.isFinite(basicInr)) {
      const basicPaise = Math.round(basicInr * 100);
      await client.from("hr_staff_salary_assignments").insert({
        school_id: schoolId,
        staff_id: res.data.id,
        basic_pay_paise: basicPaise,
        earnings: [{ code: "BASIC", name: "Basic Pay", amount_paise: basicPaise }],
        deductions: [],
        gross_salary_paise: basicPaise,
        total_deductions_paise: 0,
        net_salary_paise: basicPaise,
        is_current: true,
        created_by: userId || null,
      });
    }

    createdStaff.push(res.data);
  }

  return { data: { importedCount: createdStaff.length, errors, createdStaff } };
}
