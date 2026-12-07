import { z } from "zod";

export const hrStaffRoleEnum = z.enum([
  "teacher",
  "accountant",
  "principal",
  "vice_principal",
  "coordinator",
  "librarian",
  "lab_assistant",
  "counselor",
  "clerk",
  "it_admin",
  "driver",
  "attendant",
  "security",
  "peon",
  "other",
]);

export const hrStaffCategoryEnum = z.enum([
  "teaching",
  "non_teaching",
  "administrative",
  "support",
  "transport",
]);

export const hrEmploymentTypeEnum = z.enum([
  "permanent",
  "contract",
  "probation",
  "visiting",
  "part_time",
]);

export const hrStaffStatusEnum = z.enum([
  "active",
  "on_leave",
  "probation",
  "suspended",
  "resigned",
  "terminated",
  "retired",
  "inactive",
  "archived",
]);

export const hrStaffCreateSchema = z.object({
  employee_code: z.string().trim().max(40).optional().nullable(),
  first_name: z.string().trim().min(1, "First name is required").max(80),
  middle_name: z.string().trim().max(80).optional().nullable(),
  last_name: z.string().trim().max(80).optional().nullable(),
  email: z.string().trim().email("Valid email is required").optional().nullable().or(z.literal("")),
  personal_email: z.string().trim().email().optional().nullable().or(z.literal("")),
  phone: z.string().trim().max(25).optional().nullable(),
  alternate_phone: z.string().trim().max(25).optional().nullable(),
  role: hrStaffRoleEnum.default("teacher"),
  designation: z.string().trim().max(120).optional().nullable(),
  designation_id: z.string().uuid().optional().nullable(),
  department_id: z.string().uuid().optional().nullable(),
  staff_category: hrStaffCategoryEnum.default("teaching"),
  employment_type: hrEmploymentTypeEnum.default("permanent"),
  joining_date: z.string().optional().nullable(),
  confirmation_date: z.string().optional().nullable(),
  probation_end_date: z.string().optional().nullable(),
  reporting_manager_id: z.string().uuid().optional().nullable(),
  work_shift: z.string().trim().max(80).optional().nullable(),
  biometric_code: z.string().trim().max(40).optional().nullable(),
  gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional().nullable(),
  date_of_birth: z.string().optional().nullable(),
  blood_group: z.string().trim().max(10).optional().nullable(),
  marital_status: z.string().trim().max(30).optional().nullable(),
  nationality: z.string().trim().max(60).optional().nullable(),
  emergency_contact_name: z.string().trim().max(100).optional().nullable(),
  emergency_contact_relation: z.string().trim().max(50).optional().nullable(),
  emergency_contact_phone: z.string().trim().max(25).optional().nullable(),
  current_address: z.string().trim().max(400).optional().nullable(),
  permanent_address: z.string().trim().max(400).optional().nullable(),
  city: z.string().trim().max(80).optional().nullable(),
  state: z.string().trim().max(80).optional().nullable(),
  pin_code: z.string().trim().max(15).optional().nullable(),
  aadhaar_number: z.string().trim().max(20).optional().nullable(),
  pan_number: z.string().trim().max(20).optional().nullable(),
  uan_number: z.string().trim().max(30).optional().nullable(),
  pf_account_no: z.string().trim().max(40).optional().nullable(),
  esic_number: z.string().trim().max(40).optional().nullable(),
  bank_name: z.string().trim().max(100).optional().nullable(),
  bank_account_number: z.string().trim().max(40).optional().nullable(),
  ifsc_code: z.string().trim().max(20).optional().nullable(),
  bank_branch: z.string().trim().max(100).optional().nullable(),
  account_holder_name: z.string().trim().max(120).optional().nullable(),
  tax_regime: z.enum(["new", "old"]).default("new"),
  highest_qualification: z.string().trim().max(120).optional().nullable(),
  specialization: z.string().trim().max(120).optional().nullable(),
  experience_years: z.number().min(0).max(60).optional().nullable(),
  status: hrStaffStatusEnum.default("active"),
  notes: z.string().trim().max(1000).optional().nullable(),
  // Optional inline salary & access provisioning on creation
  basic_pay_paise: z.number().int().min(0).optional(),
  salary_structure_id: z.string().uuid().optional().nullable(),
  portal_access_enabled: z.boolean().optional(),
  erp_role: z.string().optional(),
  extra_permissions: z.array(z.string()).optional(),
});

export const hrStaffUpdateSchema = hrStaffCreateSchema.partial();

export const hrDepartmentSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().max(20).optional().nullable(),
  category: hrStaffCategoryEnum.default("teaching"),
  head_staff_id: z.string().uuid().optional().nullable(),
  description: z.string().trim().max(400).optional().nullable(),
  sort_order: z.number().int().min(0).max(999).default(0),
  is_active: z.boolean().default(true),
});

export const hrDesignationSchema = z.object({
  department_id: z.string().uuid().optional().nullable(),
  title: z.string().trim().min(2).max(100),
  code: z.string().trim().max(20).optional().nullable(),
  level_order: z.number().int().min(1).max(100).default(10),
  staff_category: hrStaffCategoryEnum.default("teaching"),
  default_erp_role: z.string().trim().max(40).default("teacher"),
  description: z.string().trim().max(400).optional().nullable(),
  is_active: z.boolean().default(true),
});

export const hrAttendanceSaveSchema = z.object({
  attendance_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  entries: z.array(
    z.object({
      staff_id: z.string().uuid(),
      status: z.enum(["present", "absent", "late", "half_day", "on_leave", "holiday", "week_off"]),
      check_in_time: z.string().optional().nullable(),
      check_out_time: z.string().optional().nullable(),
      late_minutes: z.number().int().min(0).max(1440).optional(),
      remarks: z.string().max(300).optional().nullable(),
    })
  ).min(1),
});

export const hrAttendanceCorrectionCreateSchema = z.object({
  staff_id: z.string().uuid(),
  attendance_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  new_status: z.enum(["present", "absent", "late", "half_day", "on_leave"]),
  requested_check_in: z.string().optional().nullable(),
  requested_check_out: z.string().optional().nullable(),
  reason: z.string().trim().min(3).max(400),
});

export const hrLeaveTypeSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(1).max(16),
  annual_quota: z.number().min(0).max(365),
  is_paid: z.boolean().default(true),
  allow_carry_forward: z.boolean().default(false),
  max_carry_forward: z.number().min(0).max(365).default(0),
  requires_document: z.boolean().default(false),
  applicable_gender: z.enum(["all", "female", "male"]).default("all"),
  color_hex: z.string().trim().max(20).default("#2563EB"),
  is_active: z.boolean().default(true),
});

export const hrLeaveRequestCreateSchema = z.object({
  staff_id: z.string().uuid(),
  leave_type_id: z.string().uuid(),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  is_half_day: z.boolean().default(false),
  half_day_session: z.enum(["first_half", "second_half"]).optional().nullable(),
  reason: z.string().trim().min(3).max(500),
  handover_staff_id: z.string().uuid().optional().nullable(),
});

export const hrSalaryComponentSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(1).max(20),
  component_type: z.enum(["earning", "deduction"]),
  calculation_type: z.enum(["fixed", "percent_of_basic", "percent_of_gross"]).default("fixed"),
  default_amount_paise: z.number().int().min(0).default(0),
  percentage_bps: z.number().int().min(0).max(10000).default(0),
  is_taxable: z.boolean().default(true),
  is_statutory: z.boolean().default(false),
  sort_order: z.number().int().min(0).default(0),
  is_active: z.boolean().default(true),
});

export const hrSalaryAssignmentSchema = z.object({
  staff_id: z.string().uuid(),
  structure_id: z.string().uuid().optional().nullable(),
  effective_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  basic_pay_paise: z.number().int().min(0),
  earnings: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      amount_paise: z.number().int().min(0),
      calculation_type: z.string().optional(),
      is_statutory: z.boolean().optional(),
    })
  ),
  deductions: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      amount_paise: z.number().int().min(0),
      calculation_type: z.string().optional(),
      is_statutory: z.boolean().optional(),
    })
  ),
  pf_applicable: z.boolean().default(true),
  esic_applicable: z.boolean().default(false),
  pt_applicable: z.boolean().default(true),
  tds_monthly_paise: z.number().int().min(0).default(0),
  payment_mode: z.enum(["bank_transfer", "neft", "imps", "cheque", "cash"]).default("bank_transfer"),
  notes: z.string().max(400).optional().nullable(),
});
