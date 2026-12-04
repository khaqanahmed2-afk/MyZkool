-- ============================================================================
-- Phase 5 Migration: Assessment Engine (Grading, Marks Entry, Results)
-- Tables:
--   grading_schemes, grade_boundaries, exam_passing_rules, result_weightage_rules,
--   marks_entry_batches, exam_marks, marks_change_history, marks_approvals,
--   exam_result_runs, exam_results, exam_result_subjects,
--   result_publications, result_corrections
-- ============================================================================

-- 1. GRADING SCHEMES & BOUNDARIES (No hardcoded board rules)
CREATE TABLE IF NOT EXISTS public.grading_schemes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  name text NOT NULL,
  scheme_type text NOT NULL DEFAULT 'percentage' CHECK (scheme_type IN ('percentage', 'gpa', 'marks_band')),
  description text,
  is_default boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, name)
);

CREATE TABLE IF NOT EXISTS public.grade_boundaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  grading_scheme_id uuid NOT NULL,
  grade_label text NOT NULL,
  min_percentage numeric(5,2) NOT NULL CHECK (min_percentage >= 0 AND min_percentage <= 100),
  max_percentage numeric(5,2) NOT NULL CHECK (max_percentage >= 0 AND max_percentage <= 100),
  grade_point numeric(4,2),
  remarks text,
  sort_order integer NOT NULL DEFAULT 1,
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, grading_scheme_id) REFERENCES public.grading_schemes(school_id, id) ON DELETE CASCADE,
  CHECK (max_percentage >= min_percentage)
);

-- 2. PASSING & WEIGHTAGE RULES
CREATE TABLE IF NOT EXISTS public.exam_passing_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  class_id uuid NOT NULL,
  grading_scheme_id uuid,
  min_overall_percentage numeric(5,2) NOT NULL DEFAULT 33 CHECK (min_overall_percentage >= 0 AND min_overall_percentage <= 100),
  require_subject_pass boolean NOT NULL DEFAULT true,
  require_component_pass boolean NOT NULL DEFAULT true,
  max_compartment_subjects integer NOT NULL DEFAULT 2 CHECK (max_compartment_subjects >= 0),
  grace_marks_limit numeric(5,2) NOT NULL DEFAULT 0 CHECK (grace_marks_limit >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, exam_id, class_id),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, grading_scheme_id) REFERENCES public.grading_schemes(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.result_weightage_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  term_id uuid,
  rule_group_name text NOT NULL,
  exam_id uuid NOT NULL,
  weightage_pct numeric(5,2) NOT NULL CHECK (weightage_pct > 0 AND weightage_pct <= 100),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, academic_year_id, rule_group_name, exam_id),
  FOREIGN KEY (school_id, term_id) REFERENCES public.academic_terms(school_id, id),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE
);

-- 3. MARKS ENTRY BATCHES, MARKS, HISTORY & APPROVALS
CREATE TABLE IF NOT EXISTS public.marks_entry_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  class_id uuid NOT NULL,
  section_id uuid,
  subject_id uuid NOT NULL,
  component_id uuid,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'locked')),
  entered_by uuid REFERENCES auth.users(id),
  submitted_at timestamptz,
  approved_by uuid REFERENCES auth.users(id),
  approved_at timestamptz,
  locked_by uuid REFERENCES auth.users(id),
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE NULLS NOT DISTINCT (school_id, exam_id, class_id, section_id, subject_id, component_id),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id),
  FOREIGN KEY (school_id, component_id) REFERENCES public.exam_assessment_components(school_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.exam_marks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  batch_id uuid NOT NULL,
  exam_id uuid NOT NULL,
  student_id uuid NOT NULL,
  class_id uuid NOT NULL,
  section_id uuid,
  subject_id uuid NOT NULL,
  component_id uuid,
  marks_obtained numeric(6,2),
  max_marks numeric(6,2) NOT NULL CHECK (max_marks > 0),
  attendance_status text NOT NULL DEFAULT 'present' CHECK (attendance_status IN ('present', 'absent', 'exempted', 'not_assessed', 'pending')),
  remarks text,
  entered_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE NULLS NOT DISTINCT (school_id, exam_id, student_id, subject_id, component_id),
  FOREIGN KEY (school_id, batch_id) REFERENCES public.marks_entry_batches(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id),
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id),
  FOREIGN KEY (school_id, component_id) REFERENCES public.exam_assessment_components(school_id, id) ON DELETE CASCADE,
  CHECK (marks_obtained IS NULL OR (marks_obtained >= 0 AND marks_obtained <= max_marks)),
  CHECK (attendance_status = 'present' OR marks_obtained IS NULL)
);

CREATE TABLE IF NOT EXISTS public.marks_change_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_mark_id uuid NOT NULL,
  exam_id uuid NOT NULL,
  student_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  previous_marks numeric(6,2),
  new_marks numeric(6,2),
  previous_status text,
  new_status text,
  reason text,
  changed_by uuid REFERENCES auth.users(id),
  changed_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, exam_mark_id) REFERENCES public.exam_marks(school_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.marks_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  batch_id uuid NOT NULL,
  reviewer_id uuid REFERENCES auth.users(id),
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected', 'locked')),
  comments text,
  decided_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, batch_id) REFERENCES public.marks_entry_batches(school_id, id) ON DELETE CASCADE
);

-- 4. RESULT RUNS, SUBJECT RESULTS, PUBLICATIONS & VERSIONED CORRECTIONS
CREATE TABLE IF NOT EXISTS public.exam_result_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  class_id uuid NOT NULL,
  version_number integer NOT NULL DEFAULT 1,
  grading_scheme_id uuid,
  passing_rule_id uuid,
  total_students integer NOT NULL DEFAULT 0,
  passed_count integer NOT NULL DEFAULT 0,
  compartment_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  withheld_count integer NOT NULL DEFAULT 0,
  highest_percentage numeric(5,2) NOT NULL DEFAULT 0,
  average_percentage numeric(5,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'computed' CHECK (status IN ('computed', 'published', 'superseded')),
  computed_by uuid REFERENCES auth.users(id),
  computed_at timestamptz NOT NULL DEFAULT now(),
  published_by uuid REFERENCES auth.users(id),
  published_at timestamptz,
  UNIQUE (school_id, id),
  UNIQUE (school_id, exam_id, class_id, version_number),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, grading_scheme_id) REFERENCES public.grading_schemes(school_id, id),
  FOREIGN KEY (school_id, passing_rule_id) REFERENCES public.exam_passing_rules(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.exam_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  run_id uuid NOT NULL,
  exam_id uuid NOT NULL,
  student_id uuid NOT NULL,
  class_id uuid NOT NULL,
  section_id uuid,
  total_obtained numeric(8,2) NOT NULL DEFAULT 0,
  total_max numeric(8,2) NOT NULL DEFAULT 0,
  percentage numeric(5,2) NOT NULL DEFAULT 0,
  gpa numeric(4,2),
  overall_grade text,
  result_status text NOT NULL CHECK (result_status IN ('pass', 'compartment', 'fail', 'withheld', 'absent')),
  rank_in_class integer,
  rank_in_section integer,
  is_withheld boolean NOT NULL DEFAULT false,
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, run_id, student_id),
  FOREIGN KEY (school_id, run_id) REFERENCES public.exam_result_runs(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id),
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.exam_result_subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  result_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  marks_obtained numeric(6,2),
  max_marks numeric(6,2) NOT NULL,
  percentage numeric(5,2),
  grade text,
  grade_point numeric(4,2),
  attendance_status text NOT NULL DEFAULT 'present' CHECK (attendance_status IN ('present', 'absent', 'exempted', 'not_assessed', 'pending')),
  is_pass boolean NOT NULL DEFAULT false,
  is_optional boolean NOT NULL DEFAULT false,
  component_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (school_id, result_id, subject_id),
  FOREIGN KEY (school_id, result_id) REFERENCES public.exam_results(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.result_publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  run_id uuid NOT NULL,
  version_number integer NOT NULL DEFAULT 1,
  published_by uuid REFERENCES auth.users(id),
  published_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'superseded')),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, run_id) REFERENCES public.exam_result_runs(school_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.result_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  previous_run_id uuid,
  new_run_id uuid NOT NULL,
  student_id uuid,
  reason text NOT NULL,
  corrected_by uuid REFERENCES auth.users(id),
  corrected_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, previous_run_id) REFERENCES public.exam_result_runs(school_id, id),
  FOREIGN KEY (school_id, new_run_id) REFERENCES public.exam_result_runs(school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id)
);

-- 5. INDEXES, TRIGGERS & RLS
CREATE INDEX IF NOT EXISTS idx_exam_marks_lookup ON public.exam_marks(school_id, exam_id, class_id, section_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_exam_results_run ON public.exam_results(school_id, run_id, result_status);

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'grading_schemes', 'grade_boundaries', 'exam_passing_rules', 'result_weightage_rules',
    'marks_entry_batches', 'exam_marks', 'marks_change_history', 'marks_approvals',
    'exam_result_runs', 'exam_results', 'exam_result_subjects',
    'result_publications', 'result_corrections'
  ] LOOP
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'prevent_school_id_update') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_prevent_school_id_update_%I ON public.%I;', tbl, tbl);
      EXECUTE format('CREATE TRIGGER trg_prevent_school_id_update_%I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_school_id_update();', tbl, tbl);
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "tenant_read_%I" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "tenant_read_%I" ON public.%I FOR SELECT TO authenticated USING (school_id IN (SELECT public.school_member_school_ids()));',
      tbl, tbl
    );
    EXECUTE format('DROP POLICY IF EXISTS "tenant_write_%I" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "tenant_write_%I" ON public.%I FOR ALL TO authenticated USING (school_id IN (SELECT public.school_member_school_ids())) WITH CHECK (school_id IN (SELECT public.school_member_school_ids()));',
      tbl, tbl
    );
  END LOOP;
END $$;
