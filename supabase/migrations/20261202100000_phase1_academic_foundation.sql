-- ============================================================================
-- Migration: 20261202100000_phase1_academic_foundation.sql
-- Description: Phase 1 — Academic Foundation
--   1. Extend academic_years with lifecycle status (draft, active, closing, archived)
--   2. Create academic_terms, academic_calendar_events, school_working_days
--   3. Extend classes (code), sections (room_no), subjects (theory/practical & co_scholastic),
--      class_subjects (category, periods_per_week, has_theory, has_practical, is_active)
--   4. Create class_teacher_assignments, teacher_subject_assignments, student_subject_enrollments
--   5. Extend school_members role check for exam_controller
--   6. Add composite tenant-safe foreign keys, immutable school_id triggers, RLS & RPCs
-- Forward-only, idempotent, non-destructive.
-- ============================================================================

-- 1. Extend public.academic_years with lifecycle status & audit metadata
ALTER TABLE public.academic_years
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS closed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.academic_years'::regclass
      AND conname = 'academic_years_status_check'
  ) THEN
    ALTER TABLE public.academic_years
      ADD CONSTRAINT academic_years_status_check
      CHECK (status IN ('draft', 'active', 'closing', 'archived'));
  END IF;
END $$;

-- Backfill status cleanly for existing rows based on is_current
UPDATE public.academic_years
SET status = CASE WHEN is_current THEN 'active' ELSE 'archived' END
WHERE status = 'active' AND is_current = false;

-- Keep is_current and status synchronized cleanly
CREATE OR REPLACE FUNCTION public.sync_academic_year_status()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  -- If is_current is explicitly flipped true on insert/update without changing status to active
  IF NEW.is_current = true AND NEW.status IN ('draft', 'archived') THEN
    NEW.status := 'active';
  ELSIF NEW.status = 'active' THEN
    NEW.is_current := true;
  ELSIF NEW.status IN ('draft', 'closing', 'archived') THEN
    NEW.is_current := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_sync_academic_year_status ON public.academic_years;
CREATE TRIGGER trigger_sync_academic_year_status
  BEFORE INSERT OR UPDATE OF is_current, status ON public.academic_years
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_academic_year_status();

-- 2. Extend public.classes with optional code
ALTER TABLE public.classes
  ADD COLUMN IF NOT EXISTS code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_classes_unique_code
  ON public.classes (school_id, academic_year_id, LOWER(TRIM(code)))
  WHERE code IS NOT NULL AND TRIM(code) <> '';

-- 3. Extend public.sections with classroom / room_no
ALTER TABLE public.sections
  ADD COLUMN IF NOT EXISTS room_no TEXT;

-- 4. Extend public.subjects with theory/practical flags & co_scholastic type
ALTER TABLE public.subjects
  ADD COLUMN IF NOT EXISTS theory_applicable BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS practical_applicable BOOLEAN NOT NULL DEFAULT false;

-- Scope subject code uniqueness per (school_id, academic_year_id) so session copy preserves subject codes
DROP INDEX IF EXISTS public.unique_subject_code_per_school;
CREATE UNIQUE INDEX IF NOT EXISTS unique_subject_code_per_school_ay
  ON public.subjects (school_id, academic_year_id, LOWER(TRIM(code)))
  WHERE code IS NOT NULL AND TRIM(code) <> '';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.subjects'::regclass
      AND conname = 'subjects_subject_type_check'
  ) THEN
    ALTER TABLE public.subjects DROP CONSTRAINT subjects_subject_type_check;
  END IF;

  ALTER TABLE public.subjects
    ADD CONSTRAINT subjects_subject_type_check
    CHECK (subject_type IN ('core', 'compulsory', 'elective', 'co_scholastic', 'activity', 'other'));
END $$;

-- 5. Extend public.class_subjects with category, periods_per_week, theory/practical & active status
ALTER TABLE public.class_subjects
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'compulsory',
  ADD COLUMN IF NOT EXISTS periods_per_week INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS has_theory BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS has_practical BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.class_subjects'::regclass
      AND conname = 'class_subjects_category_check'
  ) THEN
    ALTER TABLE public.class_subjects
      ADD CONSTRAINT class_subjects_category_check
      CHECK (category IN ('compulsory', 'elective', 'co_scholastic'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.class_subjects'::regclass
      AND conname = 'class_subjects_periods_check'
  ) THEN
    ALTER TABLE public.class_subjects
      ADD CONSTRAINT class_subjects_periods_check
      CHECK (periods_per_week >= 0 AND periods_per_week <= 60);
  END IF;
END $$;

-- 6. Extend school_members role check to include exam_controller
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.school_members'::regclass
      AND conname = 'school_members_role_check'
  ) THEN
    ALTER TABLE public.school_members DROP CONSTRAINT school_members_role_check;
  END IF;

  ALTER TABLE public.school_members
    ADD CONSTRAINT school_members_role_check
    CHECK (role IN ('owner', 'admin', 'exam_controller', 'accountant', 'teacher', 'driver'));
END $$;

-- 7. Create public.academic_terms
CREATE TABLE IF NOT EXISTS public.academic_terms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  name TEXT NOT NULL,
  code TEXT,
  sort_order INTEGER NOT NULL DEFAULT 1,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_academic_terms_dates CHECK (end_date >= start_date),
  CONSTRAINT unique_academic_terms_school_id_id UNIQUE (school_id, id),
  CONSTRAINT fk_academic_terms_school_ay FOREIGN KEY (school_id, academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_terms_unique_name
  ON public.academic_terms (school_id, academic_year_id, LOWER(TRIM(name)));
CREATE INDEX IF NOT EXISTS idx_academic_terms_school_ay
  ON public.academic_terms (school_id, academic_year_id, sort_order);

-- 8. Create public.academic_calendar_events
CREATE TABLE IF NOT EXISTS public.academic_calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  term_id UUID,
  event_type TEXT NOT NULL DEFAULT 'event' CHECK (event_type IN ('holiday', 'exam', 'event', 'ptm', 'vacation', 'other')),
  title TEXT NOT NULL,
  description TEXT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_holiday BOOLEAN NOT NULL DEFAULT false,
  applies_to_all_classes BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_academic_calendar_dates CHECK (end_date >= start_date),
  CONSTRAINT unique_academic_calendar_events_school_id_id UNIQUE (school_id, id),
  CONSTRAINT fk_academic_calendar_school_ay FOREIGN KEY (school_id, academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_academic_calendar_school_term FOREIGN KEY (school_id, term_id)
    REFERENCES public.academic_terms(school_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_academic_calendar_events_school_ay
  ON public.academic_calendar_events (school_id, academic_year_id, start_date);

-- 9. Create public.school_working_days
CREATE TABLE IF NOT EXISTS public.school_working_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 = Sun, 1 = Mon .. 6 = Sat
  is_working BOOLEAN NOT NULL DEFAULT true,
  label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unique_school_working_day UNIQUE (school_id, academic_year_id, weekday),
  CONSTRAINT fk_working_days_school_ay FOREIGN KEY (school_id, academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_school_working_days_school_ay
  ON public.school_working_days (school_id, academic_year_id, weekday);

-- 10. Create public.class_teacher_assignments
CREATE TABLE IF NOT EXISTS public.class_teacher_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  section_id UUID NOT NULL,
  staff_id UUID NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT true,
  assigned_from DATE NOT NULL DEFAULT CURRENT_DATE,
  assigned_to DATE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unique_class_teacher_school_id_id UNIQUE (school_id, id),
  CONSTRAINT fk_cta_school_ay FOREIGN KEY (school_id, academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_cta_school_section FOREIGN KEY (school_id, section_id)
    REFERENCES public.sections(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_cta_school_staff FOREIGN KEY (school_id, staff_id)
    REFERENCES public.staff(school_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cta_one_active_primary_per_section
  ON public.class_teacher_assignments (school_id, academic_year_id, section_id)
  WHERE status = 'active' AND is_primary = true;
CREATE INDEX IF NOT EXISTS idx_cta_school_staff
  ON public.class_teacher_assignments (school_id, academic_year_id, staff_id);

-- 11. Create public.teacher_subject_assignments
CREATE TABLE IF NOT EXISTS public.teacher_subject_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  section_id UUID NOT NULL,
  subject_id UUID NOT NULL,
  staff_id UUID NOT NULL,
  periods_per_week INTEGER NOT NULL DEFAULT 5 CHECK (periods_per_week >= 0 AND periods_per_week <= 60),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unique_tsa_school_id_id UNIQUE (school_id, id),
  CONSTRAINT fk_tsa_school_ay FOREIGN KEY (school_id, academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_tsa_school_section FOREIGN KEY (school_id, section_id)
    REFERENCES public.sections(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_tsa_school_subject FOREIGN KEY (school_id, subject_id)
    REFERENCES public.subjects(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_tsa_school_staff FOREIGN KEY (school_id, staff_id)
    REFERENCES public.staff(school_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tsa_unique_active_section_subject_staff
  ON public.teacher_subject_assignments (school_id, academic_year_id, section_id, subject_id, staff_id)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_tsa_school_ay_section
  ON public.teacher_subject_assignments (school_id, academic_year_id, section_id);
CREATE INDEX IF NOT EXISTS idx_tsa_school_ay_staff
  ON public.teacher_subject_assignments (school_id, academic_year_id, staff_id);

-- 12. Ensure composite unique key on student_enrollments for tenant-safe FKs
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.student_enrollments'::regclass
      AND conname = 'unique_student_enrollments_school_id_id'
  ) THEN
    ALTER TABLE public.student_enrollments
      ADD CONSTRAINT unique_student_enrollments_school_id_id UNIQUE (school_id, id);
  END IF;
END $$;

-- 13. Create public.student_subject_enrollments
CREATE TABLE IF NOT EXISTS public.student_subject_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  student_enrollment_id UUID NOT NULL,
  student_id UUID NOT NULL,
  subject_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dropped')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unique_sse_enrollment_subject UNIQUE (school_id, student_enrollment_id, subject_id),
  CONSTRAINT fk_sse_school_ay FOREIGN KEY (school_id, academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_sse_school_enrollment FOREIGN KEY (school_id, student_enrollment_id)
    REFERENCES public.student_enrollments(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_sse_school_student FOREIGN KEY (school_id, student_id)
    REFERENCES public.students(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_sse_school_subject FOREIGN KEY (school_id, subject_id)
    REFERENCES public.subjects(school_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sse_school_ay_student
  ON public.student_subject_enrollments (school_id, academic_year_id, student_id);
CREATE INDEX IF NOT EXISTS idx_sse_school_ay_subject
  ON public.student_subject_enrollments (school_id, academic_year_id, subject_id);

-- 14. Updated_at & Immutable school_id Triggers on all new tables
DO $$
DECLARE
  v_t TEXT;
  v_new_tables TEXT[] := ARRAY[
    'academic_terms',
    'academic_calendar_events',
    'school_working_days',
    'class_teacher_assignments',
    'teacher_subject_assignments',
    'student_subject_enrollments'
  ];
BEGIN
  FOREACH v_t IN ARRAY v_new_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trigger_%I_updated_at ON public.%I', v_t, v_t);
    EXECUTE format(
      'CREATE TRIGGER trigger_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      v_t, v_t
    );

    EXECUTE format('DROP TRIGGER IF EXISTS trigger_prevent_school_id_update ON public.%I', v_t);
    EXECUTE format(
      'CREATE TRIGGER trigger_prevent_school_id_update BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_school_id_update()',
      v_t
    );
  END LOOP;
END $$;

-- 15. Row Level Security (RLS) on all new tables
DO $$
DECLARE
  v_t TEXT;
  v_new_tables TEXT[] := ARRAY[
    'academic_terms',
    'academic_calendar_events',
    'school_working_days',
    'class_teacher_assignments',
    'teacher_subject_assignments',
    'student_subject_enrollments'
  ];
BEGIN
  FOREACH v_t IN ARRAY v_new_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_t);

    EXECUTE format('DROP POLICY IF EXISTS "School members can view %I" ON public.%I', v_t, v_t);
    EXECUTE format(
      'CREATE POLICY "School members can view %I" ON public.%I FOR SELECT TO authenticated USING (school_id IN (SELECT public.school_member_school_ids()))',
      v_t, v_t
    );

    EXECUTE format('DROP POLICY IF EXISTS "School admins can insert %I" ON public.%I', v_t, v_t);
    EXECUTE format(
      'CREATE POLICY "School admins can insert %I" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.is_school_admin(school_id))',
      v_t, v_t
    );

    EXECUTE format('DROP POLICY IF EXISTS "School admins can update %I" ON public.%I', v_t, v_t);
    EXECUTE format(
      'CREATE POLICY "School admins can update %I" ON public.%I FOR UPDATE TO authenticated USING (public.is_school_admin(school_id)) WITH CHECK (public.is_school_admin(school_id))',
      v_t, v_t
    );

    EXECUTE format('DROP POLICY IF EXISTS "School admins can delete %I" ON public.%I', v_t, v_t);
    EXECUTE format(
      'CREATE POLICY "School admins can delete %I" ON public.%I FOR DELETE TO authenticated USING (public.is_school_admin(school_id))',
      v_t, v_t
    );

    EXECUTE format('GRANT ALL ON public.%I TO authenticated', v_t);
  END LOOP;
END $$;

-- 16. Transactional RPC: Copy academic structure from a previous session into target session
-- Copies active classes, sections, subjects, class_subjects, and working days without copying enrollments or transactions.
CREATE OR REPLACE FUNCTION public.copy_academic_structure_from_session(
  p_school_id UUID,
  p_from_year_id UUID,
  p_to_year_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_class_rec RECORD;
  v_sec_rec RECORD;
  v_sub_rec RECORD;
  v_cs_rec RECORD;
  v_new_class_id UUID;
  v_new_sub_id UUID;
  v_classes_copied INTEGER := 0;
  v_sections_copied INTEGER := 0;
  v_subjects_copied INTEGER := 0;
  v_mappings_copied INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_school_admin(p_school_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Only school administrators can copy academic structure.';
  END IF;

  IF p_from_year_id = p_to_year_id THEN
    RAISE EXCEPTION 'Source and target academic sessions must be different.';
  END IF;

  -- Verify both sessions belong to p_school_id
  IF NOT EXISTS (SELECT 1 FROM public.academic_years WHERE id = p_from_year_id AND school_id = p_school_id) THEN
    RAISE EXCEPTION 'Source academic year not found for this school.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.academic_years WHERE id = p_to_year_id AND school_id = p_school_id) THEN
    RAISE EXCEPTION 'Target academic year not found for this school.';
  END IF;

  -- Temporary mapping tables scoped to transaction
  CREATE TEMP TABLE IF NOT EXISTS _copy_class_map (
    old_id UUID PRIMARY KEY,
    new_id UUID NOT NULL
  ) ON COMMIT DROP;
  TRUNCATE TABLE _copy_class_map;

  CREATE TEMP TABLE IF NOT EXISTS _copy_subject_map (
    old_id UUID PRIMARY KEY,
    new_id UUID NOT NULL
  ) ON COMMIT DROP;
  TRUNCATE TABLE _copy_subject_map;

  -- 1. Copy active classes
  FOR v_class_rec IN
    SELECT * FROM public.classes
    WHERE school_id = p_school_id
      AND academic_year_id = p_from_year_id
      AND status = 'active'
    ORDER BY sort_order
  LOOP
    SELECT id INTO v_new_class_id
    FROM public.classes
    WHERE school_id = p_school_id
      AND academic_year_id = p_to_year_id
      AND LOWER(TRIM(name)) = LOWER(TRIM(v_class_rec.name))
    LIMIT 1;

    IF v_new_class_id IS NULL THEN
      INSERT INTO public.classes (school_id, academic_year_id, name, display_name, code, sort_order, status)
      VALUES (p_school_id, p_to_year_id, v_class_rec.name, v_class_rec.display_name, v_class_rec.code, v_class_rec.sort_order, 'active')
      RETURNING id INTO v_new_class_id;
      v_classes_copied := v_classes_copied + 1;
    END IF;

    INSERT INTO _copy_class_map (old_id, new_id) VALUES (v_class_rec.id, v_new_class_id)
    ON CONFLICT (old_id) DO NOTHING;

    -- 2. Copy active sections for this class
    FOR v_sec_rec IN
      SELECT * FROM public.sections
      WHERE school_id = p_school_id
        AND academic_year_id = p_from_year_id
        AND class_id = v_class_rec.id
        AND status = 'active'
      ORDER BY sort_order
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.sections
        WHERE school_id = p_school_id
          AND academic_year_id = p_to_year_id
          AND class_id = v_new_class_id
          AND LOWER(TRIM(name)) = LOWER(TRIM(v_sec_rec.name))
      ) THEN
        INSERT INTO public.sections (school_id, academic_year_id, class_id, name, display_name, sort_order, capacity, room_no, status)
        VALUES (p_school_id, p_to_year_id, v_new_class_id, v_sec_rec.name, v_sec_rec.display_name, v_sec_rec.sort_order, v_sec_rec.capacity, v_sec_rec.room_no, 'active');
        v_sections_copied := v_sections_copied + 1;
      END IF;
    END LOOP;
  END LOOP;

  -- 3. Copy active subjects
  FOR v_sub_rec IN
    SELECT * FROM public.subjects
    WHERE school_id = p_school_id
      AND academic_year_id = p_from_year_id
      AND status = 'active'
    ORDER BY sort_order
  LOOP
    SELECT id INTO v_new_sub_id
    FROM public.subjects
    WHERE school_id = p_school_id
      AND academic_year_id = p_to_year_id
      AND LOWER(TRIM(name)) = LOWER(TRIM(v_sub_rec.name))
    LIMIT 1;

    IF v_new_sub_id IS NULL THEN
      INSERT INTO public.subjects (school_id, academic_year_id, name, code, subject_type, theory_applicable, practical_applicable, status, sort_order)
      VALUES (p_school_id, p_to_year_id, v_sub_rec.name, v_sub_rec.code, v_sub_rec.subject_type, v_sub_rec.theory_applicable, v_sub_rec.practical_applicable, 'active', v_sub_rec.sort_order)
      RETURNING id INTO v_new_sub_id;
      v_subjects_copied := v_subjects_copied + 1;
    END IF;

    INSERT INTO _copy_subject_map (old_id, new_id) VALUES (v_sub_rec.id, v_new_sub_id)
    ON CONFLICT (old_id) DO NOTHING;
  END LOOP;

  -- 4. Copy class_subjects mappings
  FOR v_cs_rec IN
    SELECT cs.*, cm.new_id AS target_class_id, sm.new_id AS target_subject_id
    FROM public.class_subjects cs
    JOIN _copy_class_map cm ON cm.old_id = cs.class_id
    JOIN _copy_subject_map sm ON sm.old_id = cs.subject_id
    WHERE cs.school_id = p_school_id
      AND cs.academic_year_id = p_from_year_id
      AND cs.is_active = true
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.class_subjects
      WHERE school_id = p_school_id
        AND academic_year_id = p_to_year_id
        AND class_id = v_cs_rec.target_class_id
        AND subject_id = v_cs_rec.target_subject_id
    ) THEN
      INSERT INTO public.class_subjects (
        school_id, academic_year_id, class_id, subject_id, sort_order,
        category, periods_per_week, has_theory, has_practical, is_active
      ) VALUES (
        p_school_id, p_to_year_id, v_cs_rec.target_class_id, v_cs_rec.target_subject_id, v_cs_rec.sort_order,
        v_cs_rec.category, v_cs_rec.periods_per_week, v_cs_rec.has_theory, v_cs_rec.has_practical, true
      );
      v_mappings_copied := v_mappings_copied + 1;
    END IF;
  END LOOP;

  -- 5. Copy working days configuration if target has none
  INSERT INTO public.school_working_days (school_id, academic_year_id, weekday, is_working, label)
  SELECT p_school_id, p_to_year_id, wd.weekday, wd.is_working, wd.label
  FROM public.school_working_days wd
  WHERE wd.school_id = p_school_id
    AND wd.academic_year_id = p_from_year_id
  ON CONFLICT (school_id, academic_year_id, weekday) DO NOTHING;

  RETURN jsonb_build_object(
    'success', true,
    'classes_copied', v_classes_copied,
    'sections_copied', v_sections_copied,
    'subjects_copied', v_subjects_copied,
    'class_subjects_copied', v_mappings_copied
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.copy_academic_structure_from_session(UUID, UUID, UUID) TO authenticated;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
