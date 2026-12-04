-- ============================================================================
-- Migration: 20261202110000_phase2_timetable_and_overview.sql
-- Description: Phase 2 — Timetable Management (period_templates, timetable_versions,
--   timetable_entries, teacher_substitutions) with DB-level conflict constraints,
--   composite tenant-safe foreign keys, immutable school_id triggers, and RLS.
-- ============================================================================

-- 1. public.period_templates
CREATE TABLE IF NOT EXISTS public.period_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  name TEXT NOT NULL,
  code TEXT,
  period_order INTEGER NOT NULL CHECK (period_order >= 1 AND period_order <= 30),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  period_type TEXT NOT NULL DEFAULT 'teaching' CHECK (period_type IN ('teaching', 'break', 'assembly', 'lunch')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_period_time_order CHECK (end_time > start_time),
  CONSTRAINT unique_period_templates_school_id_id UNIQUE (school_id, id),
  CONSTRAINT fk_period_templates_school_ay FOREIGN KEY (school_id, academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_period_templates_order
  ON public.period_templates (school_id, academic_year_id, period_order)
  WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_period_templates_school_ay
  ON public.period_templates (school_id, academic_year_id, start_time);

-- 2. public.timetable_versions
CREATE TABLE IF NOT EXISTS public.timetable_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  name TEXT NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1,
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  effective_to DATE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  published_at TIMESTAMPTZ,
  published_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unique_timetable_versions_school_id_id UNIQUE (school_id, id),
  CONSTRAINT fk_timetable_versions_school_ay FOREIGN KEY (school_id, academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_timetable_versions_unique_num
  ON public.timetable_versions (school_id, academic_year_id, version_number);
CREATE INDEX IF NOT EXISTS idx_timetable_versions_school_ay
  ON public.timetable_versions (school_id, academic_year_id, status);

-- 3. public.timetable_entries
CREATE TABLE IF NOT EXISTS public.timetable_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  version_id UUID NOT NULL,
  section_id UUID NOT NULL,
  subject_id UUID NOT NULL,
  staff_id UUID,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  period_id UUID NOT NULL,
  room_no TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unique_timetable_entries_school_id_id UNIQUE (school_id, id),
  CONSTRAINT fk_te_school_ay FOREIGN KEY (school_id, academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_te_school_version FOREIGN KEY (school_id, version_id)
    REFERENCES public.timetable_versions(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_te_school_section FOREIGN KEY (school_id, section_id)
    REFERENCES public.sections(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_te_school_subject FOREIGN KEY (school_id, subject_id)
    REFERENCES public.subjects(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_te_school_staff FOREIGN KEY (school_id, staff_id)
    REFERENCES public.staff(school_id, id) ON DELETE SET NULL,
  CONSTRAINT fk_te_school_period FOREIGN KEY (school_id, period_id)
    REFERENCES public.period_templates(school_id, id) ON DELETE CASCADE
);

-- Prevent class-section double-booking in same version/weekday/period
CREATE UNIQUE INDEX IF NOT EXISTS idx_te_unique_section_slot
  ON public.timetable_entries (school_id, version_id, section_id, weekday, period_id);

-- Prevent teacher double-booking in same version/weekday/period
CREATE UNIQUE INDEX IF NOT EXISTS idx_te_unique_teacher_slot
  ON public.timetable_entries (school_id, version_id, staff_id, weekday, period_id)
  WHERE staff_id IS NOT NULL;

-- Prevent room double-booking when room_no is specified
CREATE UNIQUE INDEX IF NOT EXISTS idx_te_unique_room_slot
  ON public.timetable_entries (school_id, version_id, LOWER(TRIM(room_no)), weekday, period_id)
  WHERE room_no IS NOT NULL AND TRIM(room_no) <> '';

CREATE INDEX IF NOT EXISTS idx_te_school_version_section
  ON public.timetable_entries (school_id, version_id, section_id);
CREATE INDEX IF NOT EXISTS idx_te_school_version_staff
  ON public.timetable_entries (school_id, version_id, staff_id);

-- 4. public.teacher_substitutions
CREATE TABLE IF NOT EXISTS public.teacher_substitutions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  substitution_date DATE NOT NULL,
  timetable_entry_id UUID NOT NULL,
  original_staff_id UUID,
  substitute_staff_id UUID NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'completed', 'cancelled')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_ts_school_ay FOREIGN KEY (school_id, academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_ts_school_entry FOREIGN KEY (school_id, timetable_entry_id)
    REFERENCES public.timetable_entries(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_ts_school_orig_staff FOREIGN KEY (school_id, original_staff_id)
    REFERENCES public.staff(school_id, id) ON DELETE SET NULL,
  CONSTRAINT fk_ts_school_sub_staff FOREIGN KEY (school_id, substitute_staff_id)
    REFERENCES public.staff(school_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ts_unique_date_entry
  ON public.teacher_substitutions (school_id, substitution_date, timetable_entry_id)
  WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS idx_ts_school_date
  ON public.teacher_substitutions (school_id, substitution_date);

-- 5. Triggers & RLS
DO $$
DECLARE
  v_t TEXT;
  v_tables TEXT[] := ARRAY[
    'period_templates',
    'timetable_versions',
    'timetable_entries',
    'teacher_substitutions'
  ];
BEGIN
  FOREACH v_t IN ARRAY v_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trigger_%I_updated_at ON public.%I', v_t, v_t);
    EXECUTE format(
      'CREATE TRIGGER trigger_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      v_t, v_t
    );

    EXECUTE format('DROP TRIGGER IF EXISTS trigger_prevent_school_id_update ON public.%I', v_t);
    EXECUTE format(
      'CREATE TRIGGER trigger_prevent_school_id_update BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_school_id_update()',
      v_t, v_t
    );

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

NOTIFY pgrst, 'reload schema';
