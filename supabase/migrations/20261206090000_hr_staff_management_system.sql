-- ============================================================================
-- Migration: 20261206090000_hr_staff_management_system.sql
-- Description: Complete, Multi-Tenant Staff & HR Management System Schema
-- Non-destructive extension preserving existing staff, transport_staff,
-- staff_documents (transport), academics, and school_members tables.
-- ============================================================================

-- 1. Helper function to check whether caller is a School Admin / HR Manager for p_school_id
CREATE OR REPLACE FUNCTION public.is_school_admin_or_owner(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
AS $$
  SELECT
    p_school_id IS NOT NULL AND (
      EXISTS (
        SELECT 1 FROM public.schools s
        WHERE s.id = p_school_id AND s.created_by = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.school_members sm
        WHERE sm.school_id = p_school_id
          AND sm.user_id = auth.uid()
          AND sm.active = true
          AND sm.role IN ('owner', 'admin')
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.auth_id = auth.uid()
          AND p.school_id = p_school_id
          AND p.role IN ('school_admin', 'super_admin', 'owner', 'admin')
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_school_payroll_manager(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
AS $$
  SELECT
    public.is_school_admin_or_owner(p_school_id)
    OR EXISTS (
      SELECT 1 FROM public.school_members sm
      WHERE sm.school_id = p_school_id
        AND sm.user_id = auth.uid()
        AND sm.active = true
        AND (
          sm.role = 'accountant'
          OR 'hr.payroll.read' = ANY(sm.extra_permissions)
          OR 'hr.payroll.manage' = ANY(sm.extra_permissions)
        )
    );
$$;

-- 2. Extend public.hr_settings (Tenant HR & Statutory Configuration)
CREATE TABLE IF NOT EXISTS public.hr_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  employee_code_prefix TEXT NOT NULL DEFAULT 'EMP',
  employee_code_next_seq INTEGER NOT NULL DEFAULT 1 CHECK (employee_code_next_seq >= 1),
  employee_code_padding INTEGER NOT NULL DEFAULT 4 CHECK (employee_code_padding BETWEEN 2 AND 8),
  auto_generate_employee_code BOOLEAN NOT NULL DEFAULT true,
  working_days JSONB NOT NULL DEFAULT '[1,2,3,4,5,6]'::jsonb,
  second_saturday_off BOOLEAN NOT NULL DEFAULT false,
  default_shift_start TIME NOT NULL DEFAULT '08:00',
  default_shift_end TIME NOT NULL DEFAULT '15:00',
  late_grace_minutes INTEGER NOT NULL DEFAULT 15 CHECK (late_grace_minutes BETWEEN 0 AND 180),
  half_day_threshold_minutes INTEGER NOT NULL DEFAULT 240 CHECK (half_day_threshold_minutes BETWEEN 60 AND 600),
  attendance_lock_days INTEGER NOT NULL DEFAULT 7 CHECK (attendance_lock_days BETWEEN 0 AND 365),
  allow_self_leave_apply BOOLEAN NOT NULL DEFAULT true,
  leave_approval_levels INTEGER NOT NULL DEFAULT 1 CHECK (leave_approval_levels BETWEEN 1 AND 3),
  payroll_cycle_day INTEGER NOT NULL DEFAULT 1 CHECK (payroll_cycle_day BETWEEN 1 AND 28),
  pf_enabled BOOLEAN NOT NULL DEFAULT true,
  pf_employee_rate_bps INTEGER NOT NULL DEFAULT 1200 CHECK (pf_employee_rate_bps BETWEEN 0 AND 5000),
  pf_employer_rate_bps INTEGER NOT NULL DEFAULT 1200 CHECK (pf_employer_rate_bps BETWEEN 0 AND 5000),
  pf_wage_ceiling_paise BIGINT NOT NULL DEFAULT 1500000 CHECK (pf_wage_ceiling_paise >= 0),
  esic_enabled BOOLEAN NOT NULL DEFAULT false,
  esic_employee_rate_bps INTEGER NOT NULL DEFAULT 75 CHECK (esic_employee_rate_bps BETWEEN 0 AND 1000),
  esic_employer_rate_bps INTEGER NOT NULL DEFAULT 325 CHECK (esic_employer_rate_bps BETWEEN 0 AND 2000),
  esic_wage_ceiling_paise BIGINT NOT NULL DEFAULT 2100000 CHECK (esic_wage_ceiling_paise >= 0),
  pt_enabled BOOLEAN NOT NULL DEFAULT true,
  pt_default_amount_paise BIGINT NOT NULL DEFAULT 20000 CHECK (pt_default_amount_paise >= 0),
  tds_enabled BOOLEAN NOT NULL DEFAULT true,
  lop_calculation_mode TEXT NOT NULL DEFAULT 'calendar_days' CHECK (lop_calculation_mode IN ('calendar_days', 'working_days', 'fixed_30')),
  payslip_theme TEXT NOT NULL DEFAULT 'classic_blue' CHECK (payslip_theme IN ('classic_blue', 'mint_pastel', 'lavender_pastel')),
  authorized_signatory_name TEXT,
  authorized_signatory_designation TEXT DEFAULT 'Principal / HR Authorized Signatory',
  hr_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_hr_settings_school UNIQUE (school_id)
);

-- 3. Departments & Designations
CREATE TABLE IF NOT EXISTS public.hr_departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT,
  category TEXT NOT NULL DEFAULT 'teaching' CHECK (category IN ('teaching', 'non_teaching', 'administrative', 'support', 'transport')),
  head_staff_id UUID,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_departments_school_name
  ON public.hr_departments (school_id, LOWER(name));
CREATE INDEX IF NOT EXISTS idx_hr_departments_school
  ON public.hr_departments (school_id, is_active);

CREATE TABLE IF NOT EXISTS public.hr_designations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  department_id UUID REFERENCES public.hr_departments(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  code TEXT,
  level_order INTEGER NOT NULL DEFAULT 10,
  staff_category TEXT NOT NULL DEFAULT 'teaching' CHECK (staff_category IN ('teaching', 'non_teaching', 'administrative', 'support', 'transport')),
  default_erp_role TEXT DEFAULT 'teacher',
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_designations_school_title
  ON public.hr_designations (school_id, LOWER(title));
CREATE INDEX IF NOT EXISTS idx_hr_designations_school
  ON public.hr_designations (school_id, is_active);

-- 4. Non-destructively extend public.staff with complete HR fields
ALTER TABLE public.staff DROP CONSTRAINT IF EXISTS valid_staff_role;
ALTER TABLE public.staff ADD CONSTRAINT valid_staff_role CHECK (
  role IN (
    'teacher', 'accountant', 'principal', 'vice_principal', 'coordinator',
    'librarian', 'lab_assistant', 'counselor', 'clerk', 'it_admin',
    'driver', 'attendant', 'security', 'peon', 'other'
  )
);

ALTER TABLE public.staff DROP CONSTRAINT IF EXISTS valid_staff_status;
ALTER TABLE public.staff ADD CONSTRAINT valid_staff_status CHECK (
  status IN (
    'active', 'on_leave', 'probation', 'suspended',
    'resigned', 'terminated', 'retired', 'inactive', 'archived'
  )
);

ALTER TABLE public.staff
  ADD COLUMN IF NOT EXISTS middle_name TEXT,
  ADD COLUMN IF NOT EXISTS gender TEXT CHECK (gender IS NULL OR gender IN ('male', 'female', 'other', 'prefer_not_to_say')),
  ADD COLUMN IF NOT EXISTS date_of_birth DATE,
  ADD COLUMN IF NOT EXISTS blood_group TEXT,
  ADD COLUMN IF NOT EXISTS marital_status TEXT,
  ADD COLUMN IF NOT EXISTS nationality TEXT DEFAULT 'Indian',
  ADD COLUMN IF NOT EXISTS photo_path TEXT,
  ADD COLUMN IF NOT EXISTS personal_email TEXT,
  ADD COLUMN IF NOT EXISTS alternate_phone TEXT,
  ADD COLUMN IF NOT EXISTS emergency_contact_name TEXT,
  ADD COLUMN IF NOT EXISTS emergency_contact_relation TEXT,
  ADD COLUMN IF NOT EXISTS emergency_contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS current_address TEXT,
  ADD COLUMN IF NOT EXISTS permanent_address TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS state TEXT,
  ADD COLUMN IF NOT EXISTS pin_code TEXT,
  ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.hr_departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS designation_id UUID REFERENCES public.hr_designations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS staff_category TEXT DEFAULT 'teaching' CHECK (staff_category IS NULL OR staff_category IN ('teaching', 'non_teaching', 'administrative', 'support', 'transport')),
  ADD COLUMN IF NOT EXISTS employment_type TEXT DEFAULT 'permanent' CHECK (employment_type IS NULL OR employment_type IN ('permanent', 'contract', 'probation', 'visiting', 'part_time')),
  ADD COLUMN IF NOT EXISTS reporting_manager_id UUID REFERENCES public.staff(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS probation_end_date DATE,
  ADD COLUMN IF NOT EXISTS confirmation_date DATE,
  ADD COLUMN IF NOT EXISTS work_shift TEXT DEFAULT 'Day Shift (08:00 - 15:00)',
  ADD COLUMN IF NOT EXISTS biometric_code TEXT,
  ADD COLUMN IF NOT EXISTS exit_date DATE,
  ADD COLUMN IF NOT EXISTS exit_reason TEXT,
  ADD COLUMN IF NOT EXISTS aadhaar_last4 TEXT,
  ADD COLUMN IF NOT EXISTS pan_masked TEXT,
  ADD COLUMN IF NOT EXISTS uan_number TEXT,
  ADD COLUMN IF NOT EXISTS pf_account_no TEXT,
  ADD COLUMN IF NOT EXISTS esic_number TEXT,
  ADD COLUMN IF NOT EXISTS bank_name TEXT,
  ADD COLUMN IF NOT EXISTS bank_account_no_masked TEXT,
  ADD COLUMN IF NOT EXISTS bank_account_enc TEXT,
  ADD COLUMN IF NOT EXISTS ifsc_code TEXT,
  ADD COLUMN IF NOT EXISTS bank_branch TEXT,
  ADD COLUMN IF NOT EXISTS account_holder_name TEXT,
  ADD COLUMN IF NOT EXISTS tax_regime TEXT DEFAULT 'new' CHECK (tax_regime IS NULL OR tax_regime IN ('new', 'old')),
  ADD COLUMN IF NOT EXISTS highest_qualification TEXT,
  ADD COLUMN IF NOT EXISTS specialization TEXT,
  ADD COLUMN IF NOT EXISTS experience_years NUMERIC(4,1) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS transport_staff_id UUID REFERENCES public.transport_staff(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS portal_access_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- Add foreign key for department head safely
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'hr_departments_head_staff_id_fkey'
  ) THEN
    ALTER TABLE public.hr_departments
      ADD CONSTRAINT hr_departments_head_staff_id_fkey
      FOREIGN KEY (head_staff_id) REFERENCES public.staff(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_staff_school_department ON public.staff (school_id, department_id);
CREATE INDEX IF NOT EXISTS idx_staff_school_category ON public.staff (school_id, staff_category);
CREATE INDEX IF NOT EXISTS idx_staff_user_id ON public.staff (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_staff_deleted_at ON public.staff (school_id, deleted_at);

-- 5. Academic Qualifications & Prior Work Experience
CREATE TABLE IF NOT EXISTS public.hr_staff_qualifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  qualification_type TEXT NOT NULL DEFAULT 'degree' CHECK (qualification_type IN ('degree', 'diploma', 'bed_med', 'ctet_tet', 'certification', 'other')),
  degree_name TEXT NOT NULL,
  specialization TEXT,
  institution TEXT NOT NULL,
  board_university TEXT,
  passing_year INTEGER CHECK (passing_year IS NULL OR (passing_year BETWEEN 1950 AND 2100)),
  percentage_cgpa TEXT,
  certificate_no TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hr_staff_qual_staff ON public.hr_staff_qualifications (school_id, staff_id);

CREATE TABLE IF NOT EXISTS public.hr_staff_experience (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  organization_name TEXT NOT NULL,
  designation TEXT NOT NULL,
  from_date DATE,
  to_date DATE,
  is_current BOOLEAN NOT NULL DEFAULT false,
  duration_months INTEGER CHECK (duration_months IS NULL OR duration_months >= 0),
  reason_for_leaving TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hr_staff_exp_staff ON public.hr_staff_experience (school_id, staff_id);

-- 6. Holidays & Staff Attendance
CREATE TABLE IF NOT EXISTS public.hr_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  holiday_date DATE NOT NULL,
  holiday_type TEXT NOT NULL DEFAULT 'school' CHECK (holiday_type IN ('national', 'gazetted', 'school', 'restricted')),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_hr_holidays_school_date UNIQUE (school_id, holiday_date)
);

CREATE TABLE IF NOT EXISTS public.hr_attendance_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late', 'half_day', 'on_leave', 'holiday', 'week_off')),
  check_in_time TIME,
  check_out_time TIME,
  late_minutes INTEGER NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
  working_minutes INTEGER NOT NULL DEFAULT 0 CHECK (working_minutes >= 0),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'correction', 'leave_sync', 'import')),
  remarks TEXT,
  marked_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  is_locked BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_hr_attendance_staff_date UNIQUE (school_id, staff_id, attendance_date)
);
CREATE INDEX IF NOT EXISTS idx_hr_attendance_school_date ON public.hr_attendance_records (school_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_hr_attendance_staff_date ON public.hr_attendance_records (school_id, staff_id, attendance_date);

CREATE TABLE IF NOT EXISTS public.hr_attendance_corrections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  attendance_record_id UUID REFERENCES public.hr_attendance_records(id) ON DELETE SET NULL,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL CHECK (new_status IN ('present', 'absent', 'late', 'half_day', 'on_leave')),
  requested_check_in TIME,
  requested_check_out TIME,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hr_att_corr_school ON public.hr_attendance_corrections (school_id, status, attendance_date);

-- 7. Leave Types, Balances & Requests
CREATE TABLE IF NOT EXISTS public.hr_leave_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  annual_quota NUMERIC(5,1) NOT NULL DEFAULT 12 CHECK (annual_quota >= 0),
  is_paid BOOLEAN NOT NULL DEFAULT true,
  allow_carry_forward BOOLEAN NOT NULL DEFAULT false,
  max_carry_forward NUMERIC(5,1) NOT NULL DEFAULT 0 CHECK (max_carry_forward >= 0),
  requires_document BOOLEAN NOT NULL DEFAULT false,
  applicable_gender TEXT NOT NULL DEFAULT 'all' CHECK (applicable_gender IN ('all', 'female', 'male')),
  color_hex TEXT NOT NULL DEFAULT '#2563EB',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_leave_types_school_code ON public.hr_leave_types (school_id, LOWER(code));

CREATE TABLE IF NOT EXISTS public.hr_leave_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  leave_type_id UUID NOT NULL REFERENCES public.hr_leave_types(id) ON DELETE CASCADE,
  leave_year TEXT NOT NULL,
  allocated NUMERIC(5,1) NOT NULL DEFAULT 0 CHECK (allocated >= 0),
  carried_forward NUMERIC(5,1) NOT NULL DEFAULT 0 CHECK (carried_forward >= 0),
  used NUMERIC(5,1) NOT NULL DEFAULT 0 CHECK (used >= 0),
  pending NUMERIC(5,1) NOT NULL DEFAULT 0 CHECK (pending >= 0),
  adjusted NUMERIC(5,1) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_hr_leave_balance UNIQUE (school_id, staff_id, leave_type_id, leave_year)
);
CREATE INDEX IF NOT EXISTS idx_hr_leave_balances_staff ON public.hr_leave_balances (school_id, staff_id, leave_year);

CREATE TABLE IF NOT EXISTS public.hr_leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  leave_type_id UUID NOT NULL REFERENCES public.hr_leave_types(id) ON DELETE RESTRICT,
  leave_year TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  total_days NUMERIC(5,1) NOT NULL CHECK (total_days > 0),
  is_half_day BOOLEAN NOT NULL DEFAULT false,
  half_day_session TEXT CHECK (half_day_session IS NULL OR half_day_session IN ('first_half', 'second_half')),
  reason TEXT NOT NULL,
  handover_staff_id UUID REFERENCES public.staff(id) ON DELETE SET NULL,
  attachment_path TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  applied_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_hr_leave_dates CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_hr_leave_requests_school_status ON public.hr_leave_requests (school_id, status, start_date);
CREATE INDEX IF NOT EXISTS idx_hr_leave_requests_staff ON public.hr_leave_requests (school_id, staff_id, start_date);

-- 8. Payroll Architecture (Integer Paise)
CREATE TABLE IF NOT EXISTS public.hr_salary_components (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  component_type TEXT NOT NULL CHECK (component_type IN ('earning', 'deduction')),
  calculation_type TEXT NOT NULL DEFAULT 'fixed' CHECK (calculation_type IN ('fixed', 'percent_of_basic', 'percent_of_gross')),
  default_amount_paise BIGINT NOT NULL DEFAULT 0 CHECK (default_amount_paise >= 0),
  percentage_bps INTEGER NOT NULL DEFAULT 0 CHECK (percentage_bps BETWEEN 0 AND 10000),
  is_taxable BOOLEAN NOT NULL DEFAULT true,
  is_statutory BOOLEAN NOT NULL DEFAULT false,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_salary_comp_school_code ON public.hr_salary_components (school_id, LOWER(code));

CREATE TABLE IF NOT EXISTS public.hr_salary_structures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  components JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_hr_salary_struct_school_name ON public.hr_salary_structures (school_id, LOWER(name));

CREATE TABLE IF NOT EXISTS public.hr_staff_salary_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  structure_id UUID REFERENCES public.hr_salary_structures(id) ON DELETE SET NULL,
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  basic_pay_paise BIGINT NOT NULL CHECK (basic_pay_paise >= 0),
  earnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  deductions JSONB NOT NULL DEFAULT '[]'::jsonb,
  gross_salary_paise BIGINT NOT NULL CHECK (gross_salary_paise >= 0),
  total_deductions_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_deductions_paise >= 0),
  net_salary_paise BIGINT NOT NULL CHECK (net_salary_paise >= 0),
  pf_applicable BOOLEAN NOT NULL DEFAULT true,
  esic_applicable BOOLEAN NOT NULL DEFAULT false,
  pt_applicable BOOLEAN NOT NULL DEFAULT true,
  tds_monthly_paise BIGINT NOT NULL DEFAULT 0 CHECK (tds_monthly_paise >= 0),
  payment_mode TEXT NOT NULL DEFAULT 'bank_transfer' CHECK (payment_mode IN ('bank_transfer', 'neft', 'imps', 'cheque', 'cash')),
  is_current BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hr_staff_sal_current ON public.hr_staff_salary_assignments (school_id, staff_id, is_current);

CREATE TABLE IF NOT EXISTS public.hr_payroll_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  pay_month INTEGER NOT NULL CHECK (pay_month BETWEEN 1 AND 12),
  pay_year INTEGER NOT NULL CHECK (pay_year BETWEEN 2000 AND 2100),
  period_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'reviewed', 'finalized', 'paid')),
  total_staff_count INTEGER NOT NULL DEFAULT 0 CHECK (total_staff_count >= 0),
  total_gross_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_gross_paise >= 0),
  total_deductions_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_deductions_paise >= 0),
  total_net_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_net_paise >= 0),
  total_employer_pf_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_employer_pf_paise >= 0),
  total_employer_esic_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_employer_esic_paise >= 0),
  working_days_in_month INTEGER NOT NULL DEFAULT 30 CHECK (working_days_in_month BETWEEN 1 AND 31),
  generated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  finalized_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  finalized_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_hr_payroll_run_month UNIQUE (school_id, pay_month, pay_year)
);

CREATE TABLE IF NOT EXISTS public.hr_payroll_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  payroll_run_id UUID NOT NULL REFERENCES public.hr_payroll_runs(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE RESTRICT,
  payslip_number TEXT NOT NULL,
  staff_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  calendar_days INTEGER NOT NULL DEFAULT 30 CHECK (calendar_days BETWEEN 28 AND 31),
  payable_days NUMERIC(5,1) NOT NULL DEFAULT 30 CHECK (payable_days >= 0),
  present_days NUMERIC(5,1) NOT NULL DEFAULT 0 CHECK (present_days >= 0),
  paid_leave_days NUMERIC(5,1) NOT NULL DEFAULT 0 CHECK (paid_leave_days >= 0),
  lop_days NUMERIC(5,1) NOT NULL DEFAULT 0 CHECK (lop_days >= 0),
  basic_pay_paise BIGINT NOT NULL DEFAULT 0 CHECK (basic_pay_paise >= 0),
  earnings_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
  deductions_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
  gross_earnings_paise BIGINT NOT NULL DEFAULT 0 CHECK (gross_earnings_paise >= 0),
  lop_deduction_paise BIGINT NOT NULL DEFAULT 0 CHECK (lop_deduction_paise >= 0),
  pf_employee_paise BIGINT NOT NULL DEFAULT 0 CHECK (pf_employee_paise >= 0),
  pf_employer_paise BIGINT NOT NULL DEFAULT 0 CHECK (pf_employer_paise >= 0),
  esic_employee_paise BIGINT NOT NULL DEFAULT 0 CHECK (esic_employee_paise >= 0),
  esic_employer_paise BIGINT NOT NULL DEFAULT 0 CHECK (esic_employer_paise >= 0),
  pt_paise BIGINT NOT NULL DEFAULT 0 CHECK (pt_paise >= 0),
  tds_paise BIGINT NOT NULL DEFAULT 0 CHECK (tds_paise >= 0),
  bonus_paise BIGINT NOT NULL DEFAULT 0 CHECK (bonus_paise >= 0),
  other_deduction_paise BIGINT NOT NULL DEFAULT 0 CHECK (other_deduction_paise >= 0),
  total_deductions_paise BIGINT NOT NULL DEFAULT 0 CHECK (total_deductions_paise >= 0),
  net_pay_paise BIGINT NOT NULL DEFAULT 0 CHECK (net_pay_paise >= 0),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'on_hold')),
  payment_mode TEXT,
  payment_reference TEXT,
  paid_on DATE,
  remarks TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_hr_payroll_item_staff UNIQUE (payroll_run_id, staff_id),
  CONSTRAINT uq_hr_payroll_payslip_no UNIQUE (school_id, payslip_number)
);
CREATE INDEX IF NOT EXISTS idx_hr_payroll_items_staff ON public.hr_payroll_items (school_id, staff_id);

-- 9. Private HR Staff Documents (separate from transport's staff_documents)
CREATE TABLE IF NOT EXISTS public.hr_staff_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  doc_category TEXT NOT NULL DEFAULT 'identity' CHECK (doc_category IN ('identity', 'qualification', 'contract', 'experience', 'compliance', 'medical', 'other')),
  doc_type TEXT NOT NULL,
  title TEXT NOT NULL,
  document_number_masked TEXT,
  issue_date DATE,
  expiry_date DATE,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected', 'expired')),
  storage_provider TEXT NOT NULL DEFAULT 'supabase_storage' CHECK (storage_provider IN ('supabase_storage', 'r2', 'external_url')),
  bucket TEXT NOT NULL DEFAULT 'school-private-assets',
  object_key TEXT,
  file_name TEXT,
  mime_type TEXT,
  file_size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  notes TEXT,
  verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at TIMESTAMPTZ,
  uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hr_staff_docs_school_staff ON public.hr_staff_documents (school_id, staff_id) WHERE deleted_at IS NULL;

-- 10. Staff ID Cards & Public Verification
CREATE TABLE IF NOT EXISTS public.hr_staff_id_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  card_number TEXT,
  verification_token TEXT NOT NULL UNIQUE,
  card_status TEXT NOT NULL DEFAULT 'active' CHECK (card_status IN ('active', 'inactive', 'revoked')),
  theme_id TEXT NOT NULL DEFAULT 'modern_blue_yellow',
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  valid_until DATE,
  revocation_reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_hr_staff_id_cards_school_staff UNIQUE (school_id, staff_id)
);
CREATE INDEX IF NOT EXISTS idx_hr_staff_id_cards_token ON public.hr_staff_id_cards (verification_token);

CREATE OR REPLACE FUNCTION public.verify_staff_card_public(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card RECORD;
  v_staff RECORD;
  v_school RECORD;
  v_dept RECORD;
BEGIN
  SELECT * INTO v_card
  FROM public.hr_staff_id_cards
  WHERE verification_token = p_token
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'is_valid', false,
      'error', 'Invalid verification token. No staff identity record found.'
    );
  END IF;

  SELECT id, school_id, employee_code, first_name, middle_name, last_name, designation, role, department_id, photo_path, status, deleted_at
  INTO v_staff
  FROM public.staff
  WHERE id = v_card.staff_id AND school_id = v_card.school_id;

  IF NOT FOUND OR v_staff.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'is_valid', false,
      'error', 'Staff record has been archived or no longer exists.'
    );
  END IF;

  SELECT id, name, logo_url, city, state
  INTO v_school
  FROM public.schools
  WHERE id = v_card.school_id;

  IF v_staff.department_id IS NOT NULL THEN
    SELECT name INTO v_dept FROM public.hr_departments WHERE id = v_staff.department_id;
  END IF;

  RETURN jsonb_build_object(
    'is_valid', (v_card.card_status = 'active' AND v_staff.status IN ('active', 'probation', 'on_leave')),
    'card_status', v_card.card_status,
    'revocation_reason', v_card.revocation_reason,
    'card_number', v_card.card_number,
    'issued_at', v_card.issued_at,
    'valid_until', v_card.valid_until,
    'staff', jsonb_build_object(
      'full_name', trim(concat_ws(' ', v_staff.first_name, v_staff.middle_name, v_staff.last_name)),
      'employee_code', v_staff.employee_code,
      'designation', COALESCE(v_staff.designation, INITCAP(REPLACE(v_staff.role, '_', ' '))),
      'department_name', v_dept.name,
      'photo_path', v_staff.photo_path,
      'employment_status', v_staff.status
    ),
    'school', jsonb_build_object(
      'name', v_school.name,
      'logo_url', v_school.logo_url,
      'city', v_school.city,
      'state', v_school.state
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.verify_staff_card_public(TEXT) TO anon, authenticated;

-- 11. Staff ERP Access Invitations
CREATE TABLE IF NOT EXISTS public.hr_staff_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  erp_role TEXT NOT NULL DEFAULT 'teacher',
  extra_permissions TEXT[] NOT NULL DEFAULT '{}'::text[],
  invite_token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'linked', 'revoked', 'expired')),
  invited_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  linked_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '14 days'),
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hr_staff_invites_school_staff ON public.hr_staff_invitations (school_id, staff_id);

-- 12. Updated_at triggers on all new HR tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'hr_settings', 'hr_departments', 'hr_designations',
    'hr_staff_qualifications', 'hr_staff_experience',
    'hr_attendance_records', 'hr_attendance_corrections',
    'hr_leave_types', 'hr_leave_balances', 'hr_leave_requests',
    'hr_salary_components', 'hr_salary_structures', 'hr_staff_salary_assignments',
    'hr_payroll_runs', 'hr_payroll_items',
    'hr_staff_documents', 'hr_staff_id_cards', 'hr_staff_invitations'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trigger_%I_updated_at ON public.%I;', t, t);
    EXECUTE format(
      'CREATE TRIGGER trigger_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      t, t
    );
  END LOOP;
END $$;

-- 13. Enable RLS & Strict Multi-Tenant Policies on ALL HR Tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'hr_settings', 'hr_departments', 'hr_designations',
    'hr_staff_qualifications', 'hr_staff_experience', 'hr_holidays',
    'hr_attendance_records', 'hr_attendance_corrections',
    'hr_leave_types', 'hr_leave_balances', 'hr_leave_requests',
    'hr_salary_components', 'hr_salary_structures', 'hr_staff_salary_assignments',
    'hr_payroll_runs', 'hr_payroll_items',
    'hr_staff_documents', 'hr_staff_id_cards', 'hr_staff_invitations'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
  END LOOP;
END $$;

-- Reconcile staff RLS with strict multi-tenant helpers
DROP POLICY IF EXISTS "School members can view own school staff" ON public.staff;
CREATE POLICY "School members can view own school staff"
  ON public.staff FOR SELECT TO authenticated
  USING (school_id IN (SELECT public.my_school_ids()));

DROP POLICY IF EXISTS "School Admins can manage own school staff" ON public.staff;
CREATE POLICY "School Admins can manage own school staff"
  ON public.staff FOR ALL TO authenticated
  USING (public.is_school_admin_or_owner(school_id))
  WITH CHECK (public.is_school_admin_or_owner(school_id));

-- Tenant Read / Admin Write policies for Directory / Org / Settings / Holidays / Leave Types / ID Cards
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'hr_settings', 'hr_departments', 'hr_designations', 'hr_holidays',
    'hr_leave_types', 'hr_staff_id_cards'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "tenant_select_%I" ON public.%I;', t, t);
    EXECUTE format(
      'CREATE POLICY "tenant_select_%I" ON public.%I FOR SELECT TO authenticated USING (school_id IN (SELECT public.my_school_ids()));',
      t, t
    );
    EXECUTE format('DROP POLICY IF EXISTS "tenant_admin_%I" ON public.%I;', t, t);
    EXECUTE format(
      'CREATE POLICY "tenant_admin_%I" ON public.%I FOR ALL TO authenticated USING (public.is_school_admin_or_owner(school_id)) WITH CHECK (public.is_school_admin_or_owner(school_id));',
      t, t
    );
  END LOOP;
END $$;

-- Qualifications, Experience, Attendance, Leave Balances & Requests: self-access or admin/manager
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'hr_staff_qualifications', 'hr_staff_experience',
    'hr_attendance_records', 'hr_leave_balances'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "tenant_self_or_admin_select_%I" ON public.%I;', t, t);
    EXECUTE format(
      'CREATE POLICY "tenant_self_or_admin_select_%I" ON public.%I FOR SELECT TO authenticated USING (
        public.is_school_admin_or_owner(school_id)
        OR EXISTS (SELECT 1 FROM public.staff s WHERE s.id = staff_id AND s.school_id = %I.school_id AND s.user_id = auth.uid())
      );',
      t, t, t
    );
    EXECUTE format('DROP POLICY IF EXISTS "tenant_admin_write_%I" ON public.%I;', t, t);
    EXECUTE format(
      'CREATE POLICY "tenant_admin_write_%I" ON public.%I FOR ALL TO authenticated USING (public.is_school_admin_or_owner(school_id)) WITH CHECK (public.is_school_admin_or_owner(school_id));',
      t, t
    );
  END LOOP;
END $$;

-- Self-request tables (Attendance Corrections & Leave Requests): staff can SELECT and INSERT for their own staff_id; admins can manage all
DROP POLICY IF EXISTS "tenant_att_corr_select" ON public.hr_attendance_corrections;
CREATE POLICY "tenant_att_corr_select" ON public.hr_attendance_corrections FOR SELECT TO authenticated
  USING (
    public.is_school_admin_or_owner(school_id)
    OR EXISTS (SELECT 1 FROM public.staff s WHERE s.id = staff_id AND s.school_id = hr_attendance_corrections.school_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "tenant_att_corr_insert" ON public.hr_attendance_corrections;
CREATE POLICY "tenant_att_corr_insert" ON public.hr_attendance_corrections FOR INSERT TO authenticated
  WITH CHECK (
    public.is_school_admin_or_owner(school_id)
    OR EXISTS (SELECT 1 FROM public.staff s WHERE s.id = staff_id AND s.school_id = hr_attendance_corrections.school_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "tenant_att_corr_admin" ON public.hr_attendance_corrections;
CREATE POLICY "tenant_att_corr_admin" ON public.hr_attendance_corrections FOR UPDATE TO authenticated
  USING (public.is_school_admin_or_owner(school_id))
  WITH CHECK (public.is_school_admin_or_owner(school_id));

DROP POLICY IF EXISTS "tenant_leave_req_select" ON public.hr_leave_requests;
CREATE POLICY "tenant_leave_req_select" ON public.hr_leave_requests FOR SELECT TO authenticated
  USING (
    public.is_school_admin_or_owner(school_id)
    OR EXISTS (SELECT 1 FROM public.staff s WHERE s.id = staff_id AND s.school_id = hr_leave_requests.school_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "tenant_leave_req_insert" ON public.hr_leave_requests;
CREATE POLICY "tenant_leave_req_insert" ON public.hr_leave_requests FOR INSERT TO authenticated
  WITH CHECK (
    public.is_school_admin_or_owner(school_id)
    OR EXISTS (SELECT 1 FROM public.staff s WHERE s.id = staff_id AND s.school_id = hr_leave_requests.school_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "tenant_leave_req_update" ON public.hr_leave_requests;
CREATE POLICY "tenant_leave_req_update" ON public.hr_leave_requests FOR UPDATE TO authenticated
  USING (
    public.is_school_admin_or_owner(school_id)
    OR (status = 'pending' AND EXISTS (SELECT 1 FROM public.staff s WHERE s.id = staff_id AND s.school_id = hr_leave_requests.school_id AND s.user_id = auth.uid()))
  )
  WITH CHECK (
    public.is_school_admin_or_owner(school_id)
    OR EXISTS (SELECT 1 FROM public.staff s WHERE s.id = staff_id AND s.school_id = hr_leave_requests.school_id AND s.user_id = auth.uid())
  );

-- Sensitive Payroll Tables: Admins + Accountants (and staff self-read for own payslips / assignment)
DROP POLICY IF EXISTS "tenant_payroll_admin_comp" ON public.hr_salary_components;
CREATE POLICY "tenant_payroll_admin_comp" ON public.hr_salary_components FOR ALL TO authenticated
  USING (public.is_school_payroll_manager(school_id))
  WITH CHECK (public.is_school_payroll_manager(school_id));

DROP POLICY IF EXISTS "tenant_payroll_admin_struct" ON public.hr_salary_structures;
CREATE POLICY "tenant_payroll_admin_struct" ON public.hr_salary_structures FOR ALL TO authenticated
  USING (public.is_school_payroll_manager(school_id))
  WITH CHECK (public.is_school_payroll_manager(school_id));

DROP POLICY IF EXISTS "tenant_salary_assign_select" ON public.hr_staff_salary_assignments;
CREATE POLICY "tenant_salary_assign_select" ON public.hr_staff_salary_assignments FOR SELECT TO authenticated
  USING (
    public.is_school_payroll_manager(school_id)
    OR EXISTS (SELECT 1 FROM public.staff s WHERE s.id = staff_id AND s.school_id = hr_staff_salary_assignments.school_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "tenant_salary_assign_write" ON public.hr_staff_salary_assignments;
CREATE POLICY "tenant_salary_assign_write" ON public.hr_staff_salary_assignments FOR ALL TO authenticated
  USING (public.is_school_payroll_manager(school_id))
  WITH CHECK (public.is_school_payroll_manager(school_id));

DROP POLICY IF EXISTS "tenant_payroll_runs_all" ON public.hr_payroll_runs;
CREATE POLICY "tenant_payroll_runs_all" ON public.hr_payroll_runs FOR ALL TO authenticated
  USING (public.is_school_payroll_manager(school_id))
  WITH CHECK (public.is_school_payroll_manager(school_id));

DROP POLICY IF EXISTS "tenant_payroll_items_select" ON public.hr_payroll_items;
CREATE POLICY "tenant_payroll_items_select" ON public.hr_payroll_items FOR SELECT TO authenticated
  USING (
    public.is_school_payroll_manager(school_id)
    OR EXISTS (SELECT 1 FROM public.staff s WHERE s.id = staff_id AND s.school_id = hr_payroll_items.school_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "tenant_payroll_items_write" ON public.hr_payroll_items;
CREATE POLICY "tenant_payroll_items_write" ON public.hr_payroll_items FOR ALL TO authenticated
  USING (public.is_school_payroll_manager(school_id))
  WITH CHECK (public.is_school_payroll_manager(school_id));

-- Private Documents & Invitations: Admin or own documents only
DROP POLICY IF EXISTS "tenant_hr_docs_select" ON public.hr_staff_documents;
CREATE POLICY "tenant_hr_docs_select" ON public.hr_staff_documents FOR SELECT TO authenticated
  USING (
    public.is_school_admin_or_owner(school_id)
    OR EXISTS (SELECT 1 FROM public.staff s WHERE s.id = staff_id AND s.school_id = hr_staff_documents.school_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "tenant_hr_docs_write" ON public.hr_staff_documents;
CREATE POLICY "tenant_hr_docs_write" ON public.hr_staff_documents FOR ALL TO authenticated
  USING (public.is_school_admin_or_owner(school_id))
  WITH CHECK (public.is_school_admin_or_owner(school_id));

DROP POLICY IF EXISTS "tenant_hr_invites_all" ON public.hr_staff_invitations;
CREATE POLICY "tenant_hr_invites_all" ON public.hr_staff_invitations FOR ALL TO authenticated
  USING (public.is_school_admin_or_owner(school_id))
  WITH CHECK (public.is_school_admin_or_owner(school_id));
