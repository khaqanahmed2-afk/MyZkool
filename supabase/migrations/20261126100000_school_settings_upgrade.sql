-- Migration: 20261126100000_school_settings_upgrade.sql
-- Description: Add missing School Settings fields on public.schools and public.academic_years,
--              provision private storage bucket for sensitive school documents (Principal Signature),
--              and enforce strict tenant-scoped RLS on storage.objects.
-- Idempotent, forward-only, non-destructive.

-- 1. Extend public.schools with School Settings fields
ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS affiliation_number TEXT,
  ADD COLUMN IF NOT EXISTS udise_code TEXT,
  ADD COLUMN IF NOT EXISTS additional_emails TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS additional_phones TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS principal_signature_path TEXT,
  ADD COLUMN IF NOT EXISTS campus_name TEXT,
  ADD COLUMN IF NOT EXISTS address_line_2 TEXT,
  ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'India';

-- Add UDISE+ 11-digit numeric check constraint (when provided)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.schools'::regclass
      AND conname = 'schools_udise_code_check'
  ) THEN
    ALTER TABLE public.schools
      ADD CONSTRAINT schools_udise_code_check
      CHECK (udise_code IS NULL OR udise_code ~ '^\d{11}$');
  END IF;
END $$;

-- 2. Extend public.academic_years with academic_year_format
ALTER TABLE public.academic_years
  ADD COLUMN IF NOT EXISTS academic_year_format TEXT NOT NULL DEFAULT 'apr_mar';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.academic_years'::regclass
      AND conname = 'academic_years_format_check'
  ) THEN
    ALTER TABLE public.academic_years
      ADD CONSTRAINT academic_years_format_check
      CHECK (academic_year_format IN ('apr_mar', 'jan_dec', 'custom'));
  END IF;
END $$;

-- 3. Provision private bucket for sensitive school assets (e.g., Principal Signature)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'school-private-assets',
  'school-private-assets',
  false,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'application/pdf'];

-- 4. Tenant-scoped storage authorization helper
-- Supports paths formatted as:
--   {school_id}/...
--   logos/{school_id}/...
--   signatures/{school_id}/...
CREATE OR REPLACE FUNCTION public.can_manage_school_storage(
  p_bucket_id TEXT,
  p_object_name TEXT
)
RETURNS BOOLEAN
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_parts TEXT[];
  v_school_id_text TEXT;
  v_school_id UUID;
BEGIN
  IF v_uid IS NULL OR p_object_name IS NULL OR p_bucket_id IS NULL THEN
    RETURN FALSE;
  END IF;

  IF p_bucket_id NOT IN ('school-assets', 'school-private-assets') THEN
    RETURN FALSE;
  END IF;

  v_parts := string_to_array(p_object_name, '/');
  IF array_length(v_parts, 1) IS NULL OR array_length(v_parts, 1) < 2 THEN
    RETURN FALSE;
  END IF;

  IF v_parts[1] IN ('logos', 'signatures') AND array_length(v_parts, 1) >= 3 THEN
    v_school_id_text := v_parts[2];
  ELSE
    v_school_id_text := v_parts[1];
  END IF;

  IF v_school_id_text !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN FALSE;
  END IF;

  v_school_id := v_school_id_text::uuid;

  IF EXISTS (
    SELECT 1 FROM public.schools s
    WHERE s.id = v_school_id AND s.created_by = v_uid
  ) THEN
    RETURN TRUE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.auth_id = v_uid
      AND p.school_id = v_school_id
      AND p.role IN ('school_admin', 'super_admin', 'owner', 'admin')
  ) THEN
    RETURN TRUE;
  END IF;

  IF to_regclass('public.school_members') IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.school_members sm
    WHERE sm.school_id = v_school_id
      AND sm.user_id = v_uid
      AND sm.active = true
      AND sm.role IN ('owner', 'admin')
  ) THEN
    RETURN TRUE;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.can_manage_school_storage(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_school_storage(TEXT, TEXT) TO authenticated;

-- 5. Tighten storage.objects RLS for school-assets (tenant-isolated writes/deletes)
DROP POLICY IF EXISTS "Authenticated users can upload school-assets" ON storage.objects;
CREATE POLICY "Tenant admins can upload school-assets"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'school-assets'
    AND public.can_manage_school_storage(bucket_id, name)
  );

DROP POLICY IF EXISTS "Authenticated users can update school-assets" ON storage.objects;
CREATE POLICY "Tenant admins can update school-assets"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'school-assets'
    AND public.can_manage_school_storage(bucket_id, name)
  )
  WITH CHECK (
    bucket_id = 'school-assets'
    AND public.can_manage_school_storage(bucket_id, name)
  );

DROP POLICY IF EXISTS "Authenticated users can delete school-assets" ON storage.objects;
CREATE POLICY "Tenant admins can delete school-assets"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'school-assets'
    AND public.can_manage_school_storage(bucket_id, name)
  );

-- 6. Strict tenant-isolated RLS for school-private-assets (no public read!)
DROP POLICY IF EXISTS "Tenant admins can read school-private-assets" ON storage.objects;
CREATE POLICY "Tenant admins can read school-private-assets"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'school-private-assets'
    AND public.can_manage_school_storage(bucket_id, name)
  );

DROP POLICY IF EXISTS "Tenant admins can upload school-private-assets" ON storage.objects;
CREATE POLICY "Tenant admins can upload school-private-assets"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'school-private-assets'
    AND public.can_manage_school_storage(bucket_id, name)
  );

DROP POLICY IF EXISTS "Tenant admins can update school-private-assets" ON storage.objects;
CREATE POLICY "Tenant admins can update school-private-assets"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'school-private-assets'
    AND public.can_manage_school_storage(bucket_id, name)
  )
  WITH CHECK (
    bucket_id = 'school-private-assets'
    AND public.can_manage_school_storage(bucket_id, name)
  );

DROP POLICY IF EXISTS "Tenant admins can delete school-private-assets" ON storage.objects;
CREATE POLICY "Tenant admins can delete school-private-assets"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'school-private-assets'
    AND public.can_manage_school_storage(bucket_id, name)
  );

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
