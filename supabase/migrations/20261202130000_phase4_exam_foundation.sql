-- ============================================================================
-- Phase 4 Migration: Examination Foundation
-- Tables:
--   exam_types, exams, exam_classes, exam_subjects, exam_assessment_components,
--   exam_participants, exam_rooms, exam_schedule_entries,
--   exam_invigilator_assignments, exam_roll_numbers,
--   admit_card_templates, exam_admit_cards
-- ============================================================================

-- 1. EXAM TYPES
CREATE TABLE IF NOT EXISTS public.exam_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  name text NOT NULL,
  code text,
  description text,
  default_weightage_pct numeric(5,2) NOT NULL DEFAULT 100 CHECK (default_weightage_pct >= 0 AND default_weightage_pct <= 100),
  sort_order integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, name)
);

-- 2. EXAMS
CREATE TABLE IF NOT EXISTS public.exams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  term_id uuid,
  exam_type_id uuid NOT NULL,
  name text NOT NULL,
  code text,
  start_date date,
  end_date date,
  instructions text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'marks_entry', 'moderation', 'published', 'archived')),
  published_at timestamptz,
  published_by uuid REFERENCES auth.users(id),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, term_id) REFERENCES public.academic_terms(school_id, id),
  FOREIGN KEY (school_id, exam_type_id) REFERENCES public.exam_types(school_id, id),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);

-- 3. EXAM CLASSES & SUBJECT CONFIGURATION
CREATE TABLE IF NOT EXISTS public.exam_classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  class_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, exam_id, class_id),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.exam_subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  max_marks numeric(6,2) NOT NULL DEFAULT 100 CHECK (max_marks > 0),
  passing_marks numeric(6,2) NOT NULL DEFAULT 33 CHECK (passing_marks >= 0 AND passing_marks <= max_marks),
  is_optional boolean NOT NULL DEFAULT false,
  include_in_result boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, exam_id, class_id, subject_id),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.exam_assessment_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_subject_id uuid NOT NULL,
  name text NOT NULL,
  component_type text NOT NULL DEFAULT 'theory' CHECK (component_type IN ('theory', 'practical', 'internal', 'oral', 'project', 'other')),
  max_marks numeric(6,2) NOT NULL CHECK (max_marks > 0),
  passing_marks numeric(6,2) NOT NULL DEFAULT 0 CHECK (passing_marks >= 0 AND passing_marks <= max_marks),
  weightage_pct numeric(5,2) NOT NULL DEFAULT 100 CHECK (weightage_pct > 0 AND weightage_pct <= 100),
  sort_order integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, exam_subject_id) REFERENCES public.exam_subjects(school_id, id) ON DELETE CASCADE
);

-- 4. EXAM PARTICIPANTS SNAPSHOT
CREATE TABLE IF NOT EXISTS public.exam_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  student_id uuid NOT NULL,
  student_enrollment_id uuid NOT NULL,
  class_id uuid NOT NULL,
  section_id uuid,
  eligibility_status text NOT NULL DEFAULT 'eligible' CHECK (eligibility_status IN ('eligible', 'detained', 'exempted', 'withheld')),
  remarks text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, exam_id, student_id),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id),
  FOREIGN KEY (school_id, student_enrollment_id) REFERENCES public.student_enrollments(school_id, id),
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id)
);

-- 5. EXAM ROOMS, SCHEDULE & INVIGILATION
CREATE TABLE IF NOT EXISTS public.exam_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  name text NOT NULL,
  code text,
  capacity integer NOT NULL DEFAULT 30 CHECK (capacity > 0),
  building_floor text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, name)
);

CREATE TABLE IF NOT EXISTS public.exam_schedule_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  exam_subject_id uuid,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  exam_date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,
  shift_name text,
  room_id uuid,
  room_no text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, exam_id, class_id, subject_id),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, exam_subject_id) REFERENCES public.exam_subjects(school_id, id) ON DELETE SET NULL,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id),
  FOREIGN KEY (school_id, room_id) REFERENCES public.exam_rooms(school_id, id),
  CHECK (end_time > start_time)
);

CREATE TABLE IF NOT EXISTS public.exam_invigilator_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  schedule_entry_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'invigilator' CHECK (role IN ('chief', 'invigilator', 'reliever')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, schedule_entry_id, staff_id),
  FOREIGN KEY (school_id, schedule_entry_id) REFERENCES public.exam_schedule_entries(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, staff_id) REFERENCES public.staff(school_id, id)
);

-- 6. EXAM ROLL NUMBERS & ADMIT CARDS
CREATE TABLE IF NOT EXISTS public.exam_roll_numbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  student_id uuid NOT NULL,
  roll_number text NOT NULL,
  seat_number text,
  room_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, exam_id, student_id),
  UNIQUE (school_id, exam_id, roll_number),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id),
  FOREIGN KEY (school_id, room_id) REFERENCES public.exam_rooms(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.admit_card_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  name text NOT NULL,
  show_photo boolean NOT NULL DEFAULT true,
  show_qr boolean NOT NULL DEFAULT true,
  show_instructions boolean NOT NULL DEFAULT true,
  instructions_text text,
  header_note text,
  footer_note text,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

CREATE TABLE IF NOT EXISTS public.exam_admit_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  exam_id uuid NOT NULL,
  student_id uuid NOT NULL,
  exam_roll_number_id uuid,
  template_id uuid,
  verification_code text NOT NULL,
  status text NOT NULL DEFAULT 'generated' CHECK (status IN ('generated', 'issued', 'withheld', 'revoked')),
  withhold_reason text,
  generated_at timestamptz NOT NULL DEFAULT now(),
  issued_at timestamptz,
  UNIQUE (school_id, id),
  UNIQUE (school_id, exam_id, student_id),
  FOREIGN KEY (school_id, exam_id) REFERENCES public.exams(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id),
  FOREIGN KEY (school_id, exam_roll_number_id) REFERENCES public.exam_roll_numbers(school_id, id) ON DELETE SET NULL,
  FOREIGN KEY (school_id, template_id) REFERENCES public.admit_card_templates(school_id, id) ON DELETE SET NULL
);

-- 7. INDEXES & SECURITY TRIGGERS
CREATE INDEX IF NOT EXISTS idx_exams_ay_status ON public.exams(school_id, academic_year_id, status);
CREATE INDEX IF NOT EXISTS idx_exam_subjects_exam ON public.exam_subjects(school_id, exam_id, class_id);
CREATE INDEX IF NOT EXISTS idx_exam_participants_exam ON public.exam_participants(school_id, exam_id, class_id, section_id);
CREATE INDEX IF NOT EXISTS idx_exam_schedule_date ON public.exam_schedule_entries(school_id, exam_id, exam_date);
CREATE INDEX IF NOT EXISTS idx_exam_admit_cards_exam ON public.exam_admit_cards(school_id, exam_id, status);

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'exam_types', 'exams', 'exam_classes', 'exam_subjects', 'exam_assessment_components',
    'exam_participants', 'exam_rooms', 'exam_schedule_entries',
    'exam_invigilator_assignments', 'exam_roll_numbers',
    'admit_card_templates', 'exam_admit_cards'
  ] LOOP
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'prevent_school_id_update') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_prevent_school_id_update_%I ON public.%I;', tbl, tbl);
      EXECUTE format('CREATE TRIGGER trg_prevent_school_id_update_%I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_school_id_update();', tbl, tbl);
    END IF;
  END LOOP;
END $$;

-- 8. ROW LEVEL SECURITY
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'exam_types', 'exams', 'exam_classes', 'exam_subjects', 'exam_assessment_components',
    'exam_participants', 'exam_rooms', 'exam_schedule_entries',
    'exam_invigilator_assignments', 'exam_roll_numbers',
    'admit_card_templates', 'exam_admit_cards'
  ] LOOP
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
