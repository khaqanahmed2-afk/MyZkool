/**
 * Shared TypeScript types for MyZkool Staff & HR Management System
 */

export type HrStaffRole =
  | "teacher"
  | "accountant"
  | "principal"
  | "vice_principal"
  | "coordinator"
  | "librarian"
  | "lab_assistant"
  | "counselor"
  | "clerk"
  | "it_admin"
  | "driver"
  | "attendant"
  | "security"
  | "peon"
  | "other";

export type HrStaffCategory =
  | "teaching"
  | "non_teaching"
  | "administrative"
  | "support"
  | "transport";

export type HrEmploymentType =
  | "permanent"
  | "contract"
  | "probation"
  | "visiting"
  | "part_time";

export type HrStaffStatus =
  | "active"
  | "on_leave"
  | "probation"
  | "suspended"
  | "resigned"
  | "terminated"
  | "retired"
  | "inactive"
  | "archived";

export interface HrSettings {
  id: string;
  school_id: string;
  employee_code_prefix: string;
  employee_code_next_seq: number;
  employee_code_padding: number;
  auto_generate_employee_code: boolean;
  working_days: number[];
  second_saturday_off: boolean;
  default_shift_start: string;
  default_shift_end: string;
  late_grace_minutes: number;
  half_day_threshold_minutes: number;
  attendance_lock_days: number;
  allow_self_leave_apply: boolean;
  leave_approval_levels: number;
  payroll_cycle_day: number;
  pf_enabled: boolean;
  pf_employee_rate_bps: number;
  pf_employer_rate_bps: number;
  pf_wage_ceiling_paise: number;
  esic_enabled: boolean;
  esic_employee_rate_bps: number;
  esic_employer_rate_bps: number;
  esic_wage_ceiling_paise: number;
  pt_enabled: boolean;
  pt_default_amount_paise: number;
  tds_enabled: boolean;
  lop_calculation_mode: "calendar_days" | "working_days" | "fixed_30";
  payslip_theme: "classic_blue" | "mint_pastel" | "lavender_pastel";
  authorized_signatory_name?: string | null;
  authorized_signatory_designation?: string | null;
  hr_email?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface HrDepartment {
  id: string;
  school_id: string;
  name: string;
  code?: string | null;
  category: HrStaffCategory;
  head_staff_id?: string | null;
  head_staff_name?: string | null;
  description?: string | null;
  sort_order: number;
  is_active: boolean;
  staff_count?: number;
  created_at: string;
  updated_at: string;
}

export interface HrDesignation {
  id: string;
  school_id: string;
  department_id?: string | null;
  department_name?: string | null;
  title: string;
  code?: string | null;
  level_order: number;
  staff_category: HrStaffCategory;
  default_erp_role?: string | null;
  description?: string | null;
  is_active: boolean;
  staff_count?: number;
  created_at: string;
  updated_at: string;
}

export interface HrStaffRecord {
  id: string;
  school_id: string;
  user_id?: string | null;
  employee_code?: string | null;
  first_name: string;
  middle_name?: string | null;
  last_name?: string | null;
  full_name?: string;
  email?: string | null;
  personal_email?: string | null;
  phone?: string | null;
  alternate_phone?: string | null;
  role: HrStaffRole;
  designation?: string | null;
  designation_id?: string | null;
  department_id?: string | null;
  department_name?: string | null;
  staff_category?: HrStaffCategory | null;
  employment_type?: HrEmploymentType | null;
  joining_date?: string | null;
  confirmation_date?: string | null;
  probation_end_date?: string | null;
  exit_date?: string | null;
  exit_reason?: string | null;
  reporting_manager_id?: string | null;
  reporting_manager_name?: string | null;
  work_shift?: string | null;
  biometric_code?: string | null;
  gender?: "male" | "female" | "other" | "prefer_not_to_say" | null;
  date_of_birth?: string | null;
  blood_group?: string | null;
  marital_status?: string | null;
  nationality?: string | null;
  photo_path?: string | null;
  photo_url?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_relation?: string | null;
  emergency_contact_phone?: string | null;
  current_address?: string | null;
  permanent_address?: string | null;
  city?: string | null;
  state?: string | null;
  pin_code?: string | null;
  aadhaar_last4?: string | null;
  pan_masked?: string | null;
  uan_number?: string | null;
  pf_account_no?: string | null;
  esic_number?: string | null;
  bank_name?: string | null;
  bank_account_no_masked?: string | null;
  ifsc_code?: string | null;
  bank_branch?: string | null;
  account_holder_name?: string | null;
  tax_regime?: "new" | "old" | null;
  highest_qualification?: string | null;
  specialization?: string | null;
  experience_years?: number | null;
  transport_staff_id?: string | null;
  portal_access_enabled: boolean;
  erp_role?: string | null;
  extra_permissions?: string[];
  status: HrStaffStatus;
  notes?: string | null;
  deleted_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface HrStaffQualification {
  id: string;
  school_id: string;
  staff_id: string;
  qualification_type: "degree" | "diploma" | "bed_med" | "ctet_tet" | "certification" | "other";
  degree_name: string;
  specialization?: string | null;
  institution: string;
  board_university?: string | null;
  passing_year?: number | null;
  percentage_cgpa?: string | null;
  certificate_no?: string | null;
  created_at: string;
}

export interface HrStaffExperience {
  id: string;
  school_id: string;
  staff_id: string;
  organization_name: string;
  designation: string;
  from_date?: string | null;
  to_date?: string | null;
  is_current: boolean;
  duration_months?: number | null;
  reason_for_leaving?: string | null;
  created_at: string;
}

export type HrAttendanceStatus =
  | "present"
  | "absent"
  | "late"
  | "half_day"
  | "on_leave"
  | "holiday"
  | "week_off";

export interface HrAttendanceRecord {
  id: string;
  school_id: string;
  staff_id: string;
  attendance_date: string;
  status: HrAttendanceStatus;
  check_in_time?: string | null;
  check_out_time?: string | null;
  late_minutes: number;
  working_minutes: number;
  source: "manual" | "correction" | "leave_sync" | "import";
  remarks?: string | null;
  is_locked: boolean;
  staff?: Partial<HrStaffRecord>;
}

export interface HrAttendanceCorrection {
  id: string;
  school_id: string;
  attendance_record_id?: string | null;
  staff_id: string;
  staff_name?: string;
  employee_code?: string | null;
  attendance_date: string;
  previous_status?: string | null;
  new_status: "present" | "absent" | "late" | "half_day" | "on_leave";
  requested_check_in?: string | null;
  requested_check_out?: string | null;
  reason: string;
  status: "pending" | "approved" | "rejected";
  review_remarks?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}

export interface HrHoliday {
  id: string;
  school_id: string;
  title: string;
  holiday_date: string;
  holiday_type: "national" | "gazetted" | "school" | "restricted";
  description?: string | null;
}

export interface HrLeaveType {
  id: string;
  school_id: string;
  name: string;
  code: string;
  annual_quota: number;
  is_paid: boolean;
  allow_carry_forward: boolean;
  max_carry_forward: number;
  requires_document: boolean;
  applicable_gender: "all" | "female" | "male";
  color_hex: string;
  is_active: boolean;
}

export interface HrLeaveBalance {
  id: string;
  school_id: string;
  staff_id: string;
  leave_type_id: string;
  leave_type_name?: string;
  leave_type_code?: string;
  color_hex?: string;
  is_paid?: boolean;
  leave_year: string;
  allocated: number;
  carried_forward: number;
  used: number;
  pending: number;
  adjusted: number;
  available?: number;
}

export interface HrLeaveRequest {
  id: string;
  school_id: string;
  staff_id: string;
  staff_name?: string;
  employee_code?: string | null;
  department_name?: string | null;
  leave_type_id: string;
  leave_type_name?: string;
  leave_type_code?: string;
  is_paid?: boolean;
  color_hex?: string;
  leave_year: string;
  start_date: string;
  end_date: string;
  total_days: number;
  is_half_day: boolean;
  half_day_session?: "first_half" | "second_half" | null;
  reason: string;
  handover_staff_id?: string | null;
  handover_staff_name?: string | null;
  attachment_path?: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  review_comment?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}

export interface HrSalaryComponent {
  id: string;
  school_id: string;
  name: string;
  code: string;
  component_type: "earning" | "deduction";
  calculation_type: "fixed" | "percent_of_basic" | "percent_of_gross";
  default_amount_paise: number;
  percentage_bps: number;
  is_taxable: boolean;
  is_statutory: boolean;
  sort_order: number;
  is_active: boolean;
}

export interface SalaryStructureComponentLine {
  component_id?: string;
  code: string;
  name: string;
  component_type: "earning" | "deduction";
  calculation_type: "fixed" | "percent_of_basic" | "percent_of_gross";
  amount_paise: number;
  percentage_bps: number;
}

export interface HrSalaryStructure {
  id: string;
  school_id: string;
  name: string;
  description?: string | null;
  components: SalaryStructureComponentLine[];
  is_default: boolean;
  is_active: boolean;
  created_at: string;
}

export interface SalaryBreakdownLine {
  code: string;
  name: string;
  amount_paise: number;
  calculation_type?: string;
  is_statutory?: boolean;
}

export interface HrStaffSalaryAssignment {
  id: string;
  school_id: string;
  staff_id: string;
  structure_id?: string | null;
  structure_name?: string | null;
  effective_from: string;
  basic_pay_paise: number;
  earnings: SalaryBreakdownLine[];
  deductions: SalaryBreakdownLine[];
  gross_salary_paise: number;
  total_deductions_paise: number;
  net_salary_paise: number;
  pf_applicable: boolean;
  esic_applicable: boolean;
  pt_applicable: boolean;
  tds_monthly_paise: number;
  payment_mode: "bank_transfer" | "neft" | "imps" | "cheque" | "cash";
  is_current: boolean;
  notes?: string | null;
  created_at: string;
}

export interface HrPayrollRun {
  id: string;
  school_id: string;
  pay_month: number;
  pay_year: number;
  period_label: string;
  status: "draft" | "reviewed" | "finalized" | "paid";
  total_staff_count: number;
  total_gross_paise: number;
  total_deductions_paise: number;
  total_net_paise: number;
  total_employer_pf_paise: number;
  total_employer_esic_paise: number;
  working_days_in_month: number;
  finalized_at?: string | null;
  paid_at?: string | null;
  notes?: string | null;
  created_at: string;
}

export interface HrPayrollItem {
  id: string;
  school_id: string;
  payroll_run_id: string;
  staff_id: string;
  payslip_number: string;
  staff_snapshot: {
    full_name: string;
    employee_code?: string | null;
    designation?: string | null;
    department_name?: string | null;
    joining_date?: string | null;
    pan_masked?: string | null;
    uan_number?: string | null;
    esic_number?: string | null;
    bank_name?: string | null;
    bank_account_no_masked?: string | null;
    ifsc_code?: string | null;
  };
  calendar_days: number;
  payable_days: number;
  present_days: number;
  paid_leave_days: number;
  lop_days: number;
  basic_pay_paise: number;
  earnings_breakdown: SalaryBreakdownLine[];
  deductions_breakdown: SalaryBreakdownLine[];
  gross_earnings_paise: number;
  lop_deduction_paise: number;
  pf_employee_paise: number;
  pf_employer_paise: number;
  esic_employee_paise: number;
  esic_employer_paise: number;
  pt_paise: number;
  tds_paise: number;
  bonus_paise: number;
  other_deduction_paise: number;
  total_deductions_paise: number;
  net_pay_paise: number;
  payment_status: "pending" | "paid" | "on_hold";
  payment_mode?: string | null;
  payment_reference?: string | null;
  paid_on?: string | null;
  remarks?: string | null;
  payroll_run?: Partial<HrPayrollRun>;
}

export interface HrStaffDocument {
  id: string;
  school_id: string;
  staff_id: string;
  staff_name?: string;
  employee_code?: string | null;
  doc_category: "identity" | "qualification" | "contract" | "experience" | "compliance" | "medical" | "other";
  doc_type: string;
  title: string;
  document_number_masked?: string | null;
  issue_date?: string | null;
  expiry_date?: string | null;
  verification_status: "pending" | "verified" | "rejected" | "expired";
  storage_provider: "supabase_storage" | "r2" | "external_url";
  bucket: string;
  object_key?: string | null;
  file_name?: string | null;
  mime_type?: string | null;
  file_size_bytes: number;
  signed_url?: string | null;
  notes?: string | null;
  verified_at?: string | null;
  created_at: string;
}

export interface HrStaffIdCard {
  id?: string | null;
  school_id: string;
  staff_id: string;
  card_number?: string | null;
  verification_token: string;
  verification_url: string;
  card_status: "active" | "inactive" | "revoked";
  theme_id: string;
  issued_at?: string | null;
  valid_until?: string | null;
  revocation_reason?: string | null;
  full_name: string;
  employee_code?: string | null;
  designation?: string | null;
  department_name?: string | null;
  staff_category?: string | null;
  role: string;
  phone?: string | null;
  email?: string | null;
  joining_date?: string | null;
  blood_group?: string | null;
  emergency_contact_phone?: string | null;
  photo_url?: string | null;
  school_name?: string;
  school_logo_url?: string | null;
  school_city?: string | null;
  school_state?: string | null;
  school_address?: string | null;
  school_phone?: string | null;
}

export interface HrOverviewData {
  kpis: {
    totalActiveStaff: number;
    teachingCount: number;
    nonTeachingCount: number;
    presentTodayCount: number;
    absentTodayCount: number;
    onLeaveTodayCount: number;
    lateTodayCount: number;
    pendingLeaveRequests: number;
    pendingCorrections: number;
    monthlyPayrollEstimatePaise: number;
    lastPaidPayrollPaise: number;
    expiringDocumentsCount: number;
    portalEnabledCount: number;
    missingSalarySetupCount: number;
  };
  departmentBreakdown: { department: string; category: string; count: number }[];
  pendingLeaves: HrLeaveRequest[];
  expiringDocuments: HrStaffDocument[];
  recentAuditLogs: any[];
  todayDate: string;
}
