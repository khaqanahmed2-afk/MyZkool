-- ============================================================================
-- Phase 3 Migration: Syllabus, Lesson Plans, Academic Storage & Homework
-- Tables:
--   syllabi, syllabus_units, syllabus_chapters, syllabus_topics, syllabus_progress
--   academic_file_objects
--   lesson_plans, lesson_plan_topics, lesson_plan_attachments, lesson_plan_reviews
--   homework_assignments, homework_targets, homework_attachments, homework_submissions
-- ============================================================================

-- 1. SYLLABI & HIERARCHY (Class-level syllabus, Section-level progress)
CREATE TABLE IF NOT EXISTS public.syllabi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, academic_year_id, class_id, subject_id),
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.syllabus_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  syllabus_id uuid NOT NULL,
  title text NOT NULL,
  sort_order integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, syllabus_id) REFERENCES public.syllabi(school_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.syllabus_chapters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  unit_id uuid NOT NULL,
  title text NOT NULL,
  target_date date,
  planned_periods integer NOT NULL DEFAULT 4 CHECK (planned_periods >= 0),
  sort_order integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, unit_id) REFERENCES public.syllabus_units(school_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.syllabus_topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  chapter_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  sort_order integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, chapter_id) REFERENCES public.syllabus_chapters(school_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.syllabus_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  section_id uuid NOT NULL,
  chapter_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'completed')),
  periods_taken integer NOT NULL DEFAULT 0 CHECK (periods_taken >= 0),
  completed_date date,
  remarks text,
  updated_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, section_id, chapter_id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id),
  FOREIGN KEY (school_id, chapter_id) REFERENCES public.syllabus_chapters(school_id, id) ON DELETE CASCADE
);

-- 2. ACADEMIC FILE OBJECT METADATA (R2-ready Storage Abstraction)
CREATE TABLE IF NOT EXISTS public.academic_file_objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  storage_provider text NOT NULL DEFAULT 'supabase_storage' CHECK (storage_provider IN ('supabase_storage', 'r2', 'external_url')),
  bucket text NOT NULL,
  object_key text NOT NULL,
  file_name text NOT NULL,
  mime_type text,
  file_size_bytes bigint NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  uploaded_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

-- 3. LESSON PLANS
CREATE TABLE IF NOT EXISTS public.lesson_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  section_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  staff_id uuid,
  chapter_id uuid,
  title text NOT NULL,
  teaching_date date NOT NULL,
  objectives text,
  teaching_method text,
  resources_needed text,
  classroom_activities text,
  assessment_details text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'delivered', 'completed', 'rejected')),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id),
  FOREIGN KEY (school_id, staff_id) REFERENCES public.staff(school_id, id),
  FOREIGN KEY (school_id, chapter_id) REFERENCES public.syllabus_chapters(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.lesson_plan_topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  lesson_plan_id uuid NOT NULL,
  topic_id uuid NOT NULL,
  UNIQUE (school_id, lesson_plan_id, topic_id),
  FOREIGN KEY (school_id, lesson_plan_id) REFERENCES public.lesson_plans(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, topic_id) REFERENCES public.syllabus_topics(school_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.lesson_plan_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  lesson_plan_id uuid NOT NULL,
  file_object_id uuid,
  file_name text NOT NULL,
  storage_path text NOT NULL,
  mime_type text,
  file_size_bytes bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, lesson_plan_id) REFERENCES public.lesson_plans(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, file_object_id) REFERENCES public.academic_file_objects(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.lesson_plan_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  lesson_plan_id uuid NOT NULL,
  reviewer_id uuid REFERENCES auth.users(id),
  decision text NOT NULL CHECK (decision IN ('approved', 'rejected', 'changes_requested')),
  feedback text,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, lesson_plan_id) REFERENCES public.lesson_plans(school_id, id) ON DELETE CASCADE
);

-- 4. HOMEWORK
CREATE TABLE IF NOT EXISTS public.homework_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  subject_id uuid NOT NULL,
  staff_id uuid,
  title text NOT NULL,
  instructions text NOT NULL,
  assignment_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date date NOT NULL,
  submission_mode text NOT NULL DEFAULT 'offline' CHECK (submission_mode IN ('offline', 'online', 'none')),
  max_marks numeric(6,2),
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'closed', 'archived')),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES public.subjects(school_id, id),
  FOREIGN KEY (school_id, staff_id) REFERENCES public.staff(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.homework_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  homework_id uuid NOT NULL,
  class_id uuid NOT NULL,
  section_id uuid NOT NULL,
  UNIQUE (school_id, homework_id, section_id),
  FOREIGN KEY (school_id, homework_id) REFERENCES public.homework_assignments(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, class_id) REFERENCES public.classes(school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES public.sections(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.homework_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  homework_id uuid NOT NULL,
  file_object_id uuid,
  file_name text NOT NULL,
  storage_path text NOT NULL,
  mime_type text,
  file_size_bytes bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, homework_id) REFERENCES public.homework_assignments(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, file_object_id) REFERENCES public.academic_file_objects(school_id, id)
);

CREATE TABLE IF NOT EXISTS public.homework_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id),
  homework_id uuid NOT NULL,
  student_id uuid NOT NULL,
  student_enrollment_id uuid NOT NULL,
  submitted_at timestamptz,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'late', 'reviewed', 'exempted')),
  marks_obtained numeric(6,2),
  feedback text,
  submission_text text,
  attachment_path text,
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, homework_id, student_id),
  FOREIGN KEY (school_id, homework_id) REFERENCES public.homework_assignments(school_id, id) ON DELETE CASCADE,
  FOREIGN KEY (school_id, student_id) REFERENCES public.students(school_id, id),
  FOREIGN KEY (school_id, student_enrollment_id) REFERENCES public.student_enrollments(school_id, id)
);

-- 5. INDEXES
CREATE INDEX IF NOT EXISTS idx_syllabi_ay_class ON public.syllabi(school_id, academic_year_id, class_id);
CREATE INDEX IF NOT EXISTS idx_syllabus_progress_sec ON public.syllabus_progress(school_id, academic_year_id, section_id);
CREATE INDEX IF NOT EXISTS idx_lesson_plans_ay_date ON public.lesson_plans(school_id, academic_year_id, teaching_date, status);
CREATE INDEX IF NOT EXISTS idx_homework_ay_due ON public.homework_assignments(school_id, academic_year_id, due_date, status);
CREATE INDEX IF NOT EXISTS idx_homework_targets_sec ON public.homework_targets(school_id, section_id);
CREATE INDEX IF NOT EXISTS idx_homework_submissions_hw ON public.homework_submissions(school_id, homework_id, status);

-- 6. TRIGGERS (prevent_school_id_update & updated_at)
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'syllabi', 'syllabus_units', 'syllabus_chapters', 'syllabus_topics', 'syllabus_progress',
    'academic_file_objects', 'lesson_plans', 'lesson_plan_topics', 'lesson_plan_attachments',
    'lesson_plan_reviews', 'homework_assignments', 'homework_targets', 'homework_attachments', 'homework_submissions'
  ] LOOP
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'prevent_school_id_update') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_prevent_school_id_update_%I ON public.%I;', tbl, tbl);
      EXECUTE format('CREATE TRIGGER trg_prevent_school_id_update_%I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_school_id_update();', tbl, tbl);
    END IF;
  END LOOP;
END $$;

-- 7. ROW LEVEL SECURITY
ALTER TABLE public.syllabi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.syllabus_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.syllabus_chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.syllabus_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.syllabus_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_file_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_plan_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_plan_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_plan_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_submissions ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'syllabi', 'syllabus_units', 'syllabus_chapters', 'syllabus_topics', 'syllabus_progress',
    'academic_file_objects', 'lesson_plans', 'lesson_plan_topics', 'lesson_plan_attachments',
    'lesson_plan_reviews', 'homework_assignments', 'homework_targets', 'homework_attachments', 'homework_submissions'
  ] LOOP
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

-- 8. STORAGE RLS EXTENSION FOR ACADEMIC STAFF / TEACHERS (school-private-assets)
-- Allow active school staff/teachers to upload & read under schools/{school_id}/academics/...
DROP POLICY IF EXISTS "academic_staff_private_assets_access" ON storage.objects;
CREATE POLICY "academic_staff_private_assets_access"
ON storage.objects
FOR ALL
TO authenticated
USING (
  bucket_id = 'school-private-assets'
  AND (storage.foldername(name))[1] = 'schools'
  AND (storage.foldername(name))[3] = 'academics'
  AND ((storage.foldername(name))[2])::uuid IN (SELECT public.school_member_school_ids())
)
WITH CHECK (
  bucket_id = 'school-private-assets'
  AND (storage.foldername(name))[1] = 'schools'
  AND (storage.foldername(name))[3] = 'academics'
  AND ((storage.foldername(name))[2])::uuid IN (SELECT public.school_member_school_ids())
);
