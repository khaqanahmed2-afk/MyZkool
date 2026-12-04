-- ============================================================================
-- Phase 6 Migration: Report Cards & Student Promotion Records
-- Tables:
--   report_card_templates, report_card_remarks, report_card_publications,
--   promotion_records (extends existing public.promotion_batches)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.report_card_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  name text NOT NULL,
  show_attendance boolean NOT NULL DEFAULT true,
  show_rank boolean NOT NULL DEFAULT true,
  show_class_teacher_remark boolean NOT NULL DEFAULT true,
  show_principal_remark boolean NOT NULL DEFAULT true,
  show_grading_legend boolean NOT NULL DEFAULT true,
  header_note text,
  footer_note text,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

CREATE TABLE IF NOT EXISTS public.report_card_remarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  student_id uuid NOT NULL,
  class_teacher_remark text,
  principal_remark text,
  promoted_to_class_label text,
  conduct_grade text,
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, exam_id, student_id),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.report_card_publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  result_run_id uuid NOT NULL,
  template_id uuid,
  published_count integer NOT NULL DEFAULT 0,
  published_by uuid REFERENCES auth.users(id),
  published_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, result_run_id) REFERENCES public.exam_result_runs(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, template_id) REFERENCES public.report_card_templates(school_id, id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.promotion_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  batch_id uuid NOT NULL REFERENCES public.promotion_batches(id) ON DELETE CASCADE,
  student_id uuid NOT NULL,
  source_academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  target_academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  source_enrollment_id uuid NOT NULL,
  target_enrollment_id uuid,
  source_class_id uuid NOT NULL,
  target_class_id uuid,
  target_section_id uuid,
  decision text NOT NULL CHECK (decision IN ('promote', 'retain', 'graduate', 'hold')),
  exam_result_status text,
  exam_percentage numeric(5,2),
  override_reason text,
  carry_forward_dues_paise bigint NOT NULL DEFAULT 0,
  decided_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, batch_id, student_id),
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id),
  FOREIGN KEY (school_id, source_enrollment_id) REFERENCES public.student_enrollments(school_id, id),
  FOREIGN KEY (school_id, target_enrollment_id) REFERENCES public.student_enrollments(school_id, id),
  FOREIGN KEY (school_id, source_class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, target_class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, target_section_id) REFERENCES public.sections(school_id, id)
);

CREATE INDEX IF NOT EXISTS idx_promotion_records_batch ON public.promotion_records(school_id, batch_id);
CREATE INDEX IF NOT EXISTS idx_promotion_records_student ON public.promotion_records(school_id, student_id, source_academic_year_id);

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'report_card_templates', 'report_card_remarks', 'report_card_publications', 'promotion_records'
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
