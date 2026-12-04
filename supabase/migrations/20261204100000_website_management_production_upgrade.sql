-- ============================================================================
-- MyZkool Website Management Module — Production Upgrade Migration
-- Safe, idempotent migration extending existing website tables without
-- creating redundant duplicates. Enforces strict multi-tenant RLS, draft vs
-- published isolation, versioning & rollback, notice scheduling/expiry,
-- page redirects, enquiry CRM activities, and PDF circular uploads.
-- ============================================================================

-- 1. Extend school_websites with publishing snapshots, controls, domain telemetry & quotas
ALTER TABLE public.school_websites
  ADD COLUMN IF NOT EXISTS published_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS has_unpublished_changes boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS maintenance_mode boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS maintenance_message text,
  ADD COLUMN IF NOT EXISTS social_links jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS office_hours text,
  ADD COLUMN IF NOT EXISTS google_maps_embed_url text,
  ADD COLUMN IF NOT EXISTS custom_css text,
  ADD COLUMN IF NOT EXISTS custom_domain_verification_token text,
  ADD COLUMN IF NOT EXISTS custom_domain_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS custom_domain_last_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS custom_domain_error text,
  ADD COLUMN IF NOT EXISTS website_storage_limit_bytes bigint,
  ADD COLUMN IF NOT EXISTS analytics_excluded_ips text[] NOT NULL DEFAULT '{}'::text[];

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_websites_custom_domain_unique
  ON public.school_websites (LOWER(custom_domain))
  WHERE custom_domain IS NOT NULL AND length(trim(custom_domain)) > 0;

CREATE INDEX IF NOT EXISTS idx_school_websites_subdomain_lower
  ON public.school_websites (LOWER(subdomain));

-- 2. Extend website_pages with draft/published states, navigation hierarchy & page SEO
ALTER TABLE public.website_pages
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS is_homepage boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS show_in_navigation boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS parent_page_id uuid REFERENCES public.website_pages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS featured_image text,
  ADD COLUMN IF NOT EXISTS seo_title text,
  ADD COLUMN IF NOT EXISTS seo_description text,
  ADD COLUMN IF NOT EXISTS canonical_url text,
  ADD COLUMN IF NOT EXISTS allow_indexing boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS draft_sections jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS published_sections jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.website_pages'::regclass
      AND conname = 'website_pages_status_check'
  ) THEN
    ALTER TABLE public.website_pages
      ADD CONSTRAINT website_pages_status_check
      CHECK (status IN ('draft', 'published'));
  END IF;
END $$;

UPDATE public.website_pages
SET is_homepage = true
WHERE slug = 'home' AND is_homepage = false;

CREATE INDEX IF NOT EXISTS idx_website_pages_site_sort
  ON public.website_pages (website_id, sort_order, created_at);

-- 3. Website page redirects (preserve SEO when a page slug is renamed)
CREATE TABLE IF NOT EXISTS public.website_page_redirects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  website_id uuid NOT NULL REFERENCES public.school_websites(id) ON DELETE CASCADE,
  from_slug text NOT NULL,
  to_slug text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_website_page_redirect UNIQUE (website_id, from_slug)
);

ALTER TABLE public.website_page_redirects ENABLE ROW LEVEL SECURITY;

-- 4. Immutable Website Publish & Rollback Versions
CREATE TABLE IF NOT EXISTS public.website_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  website_id uuid NOT NULL REFERENCES public.school_websites(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  action text NOT NULL DEFAULT 'publish' CHECK (action IN ('publish', 'rollback', 'unpublish')),
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  note text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_website_version_number UNIQUE (website_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_website_versions_site_created
  ON public.website_versions (website_id, created_at DESC);

ALTER TABLE public.website_versions ENABLE ROW LEVEL SECURITY;

-- 5. Extend website_media with folders, alt text, dimensions, optimization & provider keys
ALTER TABLE public.website_media
  ADD COLUMN IF NOT EXISTS folder text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS alt_text text,
  ADD COLUMN IF NOT EXISTS width integer,
  ADD COLUMN IF NOT EXISTS height integer,
  ADD COLUMN IF NOT EXISTS thumbnail_url text,
  ADD COLUMN IF NOT EXISTS object_key text,
  ADD COLUMN IF NOT EXISTS bucket text NOT NULL DEFAULT 'school-assets',
  ADD COLUMN IF NOT EXISTS storage_provider text NOT NULL DEFAULT 'supabase_storage',
  ADD COLUMN IF NOT EXISTS uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_website_media_school_folder
  ON public.website_media (school_id, category, created_at DESC);

-- Allow PDF circulars in public school-assets bucket as well as images
UPDATE storage.buckets
SET allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'application/pdf']
WHERE id = 'school-assets';

-- 6. Extend website_posts (News, Notices, Announcements & Events)
ALTER TABLE public.website_posts
  ADD COLUMN IF NOT EXISTS expiry_date timestamptz,
  ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_pinned boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS attachment_url text,
  ADD COLUMN IF NOT EXISTS attachment_name text,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.website_posts'::regclass
      AND conname = 'website_posts_priority_check'
  ) THEN
    ALTER TABLE public.website_posts
      ADD CONSTRAINT website_posts_priority_check
      CHECK (priority IN ('normal', 'important', 'urgent'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_website_posts_public_visibility
  ON public.website_posts (school_id, is_published, status, publication_date DESC, expiry_date);

-- 7. Extend admission_enquiries & create CRM activity timeline
ALTER TABLE public.admission_enquiries
  ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS follow_up_at timestamptz,
  ADD COLUMN IF NOT EXISTS source_page text,
  ADD COLUMN IF NOT EXISTS privacy_consent boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS privacy_consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS ip_hash text,
  ADD COLUMN IF NOT EXISTS converted_student_id uuid,
  ADD COLUMN IF NOT EXISTS converted_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_duplicate boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_admission_enquiries_school_status_created
  ON public.admission_enquiries (school_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.admission_enquiry_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  enquiry_id uuid NOT NULL REFERENCES public.admission_enquiries(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  activity_type text NOT NULL DEFAULT 'note',
  previous_status text,
  new_status text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admission_enquiry_activities_enq
  ON public.admission_enquiry_activities (enquiry_id, created_at DESC);

ALTER TABLE public.admission_enquiry_activities ENABLE ROW LEVEL SECURITY;

-- 8. Analytics performance index
CREATE INDEX IF NOT EXISTS idx_website_analytics_school_created
  ON public.website_analytics_events (school_id, is_preview, created_at DESC);

-- 9. Tenant authorization helper (no deprecated auth.role(); supports owner/admin/school_admin/super_admin)
CREATE OR REPLACE FUNCTION public.has_website_tenant_access(
  p_school_id uuid,
  p_require_admin boolean DEFAULT false
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.schools s
      WHERE s.id = p_school_id AND s.created_by = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.auth_id = (SELECT auth.uid())
        AND p.school_id = p_school_id
        AND (
          NOT p_require_admin
          OR p.role IN ('owner', 'admin', 'school_admin', 'super_admin')
          OR 'website.edit' = ANY(COALESCE(p.custom_permissions, '{}'::text[]))
          OR 'website.publish' = ANY(COALESCE(p.custom_permissions, '{}'::text[]))
        )
    )
    OR (
      to_regclass('public.school_members') IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.school_members sm
        WHERE sm.school_id = p_school_id
          AND sm.user_id = (SELECT auth.uid())
          AND sm.active = true
          AND (
            NOT p_require_admin
            OR sm.role IN ('owner', 'admin', 'school_admin', 'super_admin')
            OR 'website.edit' = ANY(COALESCE(sm.extra_permissions, '{}'::text[]))
            OR 'website.publish' = ANY(COALESCE(sm.extra_permissions, '{}'::text[]))
          )
      )
    )
  );
$$;

REVOKE ALL ON FUNCTION public.has_website_tenant_access(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_website_tenant_access(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_school_website_status(p_subdomain text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'id', s.id,
    'name', s.name,
    'subdomain', s.subdomain,
    'affiliation_board', s.affiliation_board,
    'published', COALESCE(sw.published, false)
  )
  FROM public.schools s
  LEFT JOIN public.school_websites sw ON sw.school_id = s.id
  WHERE LOWER(s.subdomain) = LOWER(TRIM(COALESCE(p_subdomain, '')))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_school_website_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_school_website_status(text) TO anon, authenticated;

-- 10. Harden RLS policies across all Website Management tables
-- school_websites
DROP POLICY IF EXISTS "Public and school members can view school website" ON public.school_websites;
DROP POLICY IF EXISTS "School Admins can manage own school website" ON public.school_websites;
DROP POLICY IF EXISTS "website_public_read_published" ON public.school_websites;
DROP POLICY IF EXISTS "website_authenticated_select" ON public.school_websites;
DROP POLICY IF EXISTS "website_authenticated_write" ON public.school_websites;
DROP POLICY IF EXISTS "website_owner_admin_write" ON public.school_websites;

CREATE POLICY "website_public_read_published"
  ON public.school_websites FOR SELECT
  TO anon
  USING (published = true);

CREATE POLICY "website_authenticated_select"
  ON public.school_websites FOR SELECT
  TO authenticated
  USING (published = true OR public.has_website_tenant_access(school_id, false));

CREATE POLICY "website_authenticated_write"
  ON public.school_websites FOR ALL
  TO authenticated
  USING (public.has_website_tenant_access(school_id, true))
  WITH CHECK (public.has_website_tenant_access(school_id, true));

-- website_pages
DROP POLICY IF EXISTS "Public and school members can view website pages" ON public.website_pages;
DROP POLICY IF EXISTS "School Admins can manage website pages" ON public.website_pages;
DROP POLICY IF EXISTS "website_pages_public_read" ON public.website_pages;
DROP POLICY IF EXISTS "website_pages_authenticated_select" ON public.website_pages;
DROP POLICY IF EXISTS "website_pages_authenticated_write" ON public.website_pages;
DROP POLICY IF EXISTS "website_pages_owner_admin_write" ON public.website_pages;

CREATE POLICY "website_pages_public_read"
  ON public.website_pages FOR SELECT
  TO anon
  USING (
    is_enabled = true
    AND status = 'published'
    AND EXISTS (
      SELECT 1 FROM public.school_websites sw
      WHERE sw.id = website_id AND sw.published = true
    )
  );

CREATE POLICY "website_pages_authenticated_select"
  ON public.website_pages FOR SELECT
  TO authenticated
  USING (
    public.has_website_tenant_access(school_id, false)
    OR (
      is_enabled = true
      AND status = 'published'
      AND EXISTS (
        SELECT 1 FROM public.school_websites sw
        WHERE sw.id = website_id AND sw.published = true
      )
    )
  );

CREATE POLICY "website_pages_authenticated_write"
  ON public.website_pages FOR ALL
  TO authenticated
  USING (public.has_website_tenant_access(school_id, true))
  WITH CHECK (public.has_website_tenant_access(school_id, true));

-- website_page_redirects
DROP POLICY IF EXISTS "website_redirects_public_read" ON public.website_page_redirects;
DROP POLICY IF EXISTS "website_redirects_admin_write" ON public.website_page_redirects;

CREATE POLICY "website_redirects_public_read"
  ON public.website_page_redirects FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.school_websites sw
      WHERE sw.id = website_id AND sw.published = true
    )
    OR public.has_website_tenant_access(school_id, false)
  );

CREATE POLICY "website_redirects_admin_write"
  ON public.website_page_redirects FOR ALL
  TO authenticated
  USING (public.has_website_tenant_access(school_id, true))
  WITH CHECK (public.has_website_tenant_access(school_id, true));

-- website_versions
DROP POLICY IF EXISTS "website_versions_member_select" ON public.website_versions;
DROP POLICY IF EXISTS "website_versions_admin_write" ON public.website_versions;

CREATE POLICY "website_versions_member_select"
  ON public.website_versions FOR SELECT
  TO authenticated
  USING (public.has_website_tenant_access(school_id, false));

CREATE POLICY "website_versions_admin_write"
  ON public.website_versions FOR ALL
  TO authenticated
  USING (public.has_website_tenant_access(school_id, true))
  WITH CHECK (public.has_website_tenant_access(school_id, true));

-- website_media
DROP POLICY IF EXISTS "School members can view website media" ON public.website_media;
DROP POLICY IF EXISTS "School admins can manage website media" ON public.website_media;
DROP POLICY IF EXISTS "website_media_member_select" ON public.website_media;
DROP POLICY IF EXISTS "website_media_admin_write" ON public.website_media;
DROP POLICY IF EXISTS "website_media_owner_admin_write" ON public.website_media;

CREATE POLICY "website_media_member_select"
  ON public.website_media FOR SELECT
  TO authenticated
  USING (public.has_website_tenant_access(school_id, false));

CREATE POLICY "website_media_admin_write"
  ON public.website_media FOR ALL
  TO authenticated
  USING (public.has_website_tenant_access(school_id, true))
  WITH CHECK (public.has_website_tenant_access(school_id, true));

-- website_posts
DROP POLICY IF EXISTS "Public can view published website posts" ON public.website_posts;
DROP POLICY IF EXISTS "School admins can manage website posts" ON public.website_posts;
DROP POLICY IF EXISTS "website_posts_public_read" ON public.website_posts;
DROP POLICY IF EXISTS "website_posts_authenticated_select" ON public.website_posts;
DROP POLICY IF EXISTS "website_posts_admin_write" ON public.website_posts;
DROP POLICY IF EXISTS "website_posts_owner_admin_write" ON public.website_posts;

CREATE POLICY "website_posts_public_read"
  ON public.website_posts FOR SELECT
  TO anon
  USING (
    is_published = true
    AND status = 'published'
    AND publication_date <= now()
    AND (expiry_date IS NULL OR expiry_date > now())
  );

CREATE POLICY "website_posts_authenticated_select"
  ON public.website_posts FOR SELECT
  TO authenticated
  USING (
    public.has_website_tenant_access(school_id, false)
    OR (
      is_published = true
      AND status = 'published'
      AND publication_date <= now()
      AND (expiry_date IS NULL OR expiry_date > now())
    )
  );

CREATE POLICY "website_posts_admin_write"
  ON public.website_posts FOR ALL
  TO authenticated
  USING (public.has_website_tenant_access(school_id, true))
  WITH CHECK (public.has_website_tenant_access(school_id, true));

-- admission_enquiries
DROP POLICY IF EXISTS "Public can insert admission enquiries" ON public.admission_enquiries;
DROP POLICY IF EXISTS "School members can view admission enquiries" ON public.admission_enquiries;
DROP POLICY IF EXISTS "School members can update admission enquiries" ON public.admission_enquiries;
DROP POLICY IF EXISTS "admission_enquiries_public_insert" ON public.admission_enquiries;
DROP POLICY IF EXISTS "admission_enquiries_member_select" ON public.admission_enquiries;
DROP POLICY IF EXISTS "admission_enquiries_admin_update" ON public.admission_enquiries;
DROP POLICY IF EXISTS "admission_enquiries_owner_admin_update" ON public.admission_enquiries;

CREATE POLICY "admission_enquiries_public_insert"
  ON public.admission_enquiries FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    school_id IS NOT NULL
    AND length(trim(parent_name)) > 0
    AND length(trim(phone)) > 0
    AND status = 'new'
  );

CREATE POLICY "admission_enquiries_member_select"
  ON public.admission_enquiries FOR SELECT
  TO authenticated
  USING (public.has_website_tenant_access(school_id, false));

CREATE POLICY "admission_enquiries_admin_update"
  ON public.admission_enquiries FOR UPDATE
  TO authenticated
  USING (public.has_website_tenant_access(school_id, true))
  WITH CHECK (public.has_website_tenant_access(school_id, true));

-- admission_enquiry_activities
DROP POLICY IF EXISTS "admission_enquiry_activities_member_select" ON public.admission_enquiry_activities;
DROP POLICY IF EXISTS "admission_enquiry_activities_admin_write" ON public.admission_enquiry_activities;

CREATE POLICY "admission_enquiry_activities_member_select"
  ON public.admission_enquiry_activities FOR SELECT
  TO authenticated
  USING (public.has_website_tenant_access(school_id, false));

CREATE POLICY "admission_enquiry_activities_admin_write"
  ON public.admission_enquiry_activities FOR ALL
  TO authenticated
  USING (public.has_website_tenant_access(school_id, true))
  WITH CHECK (public.has_website_tenant_access(school_id, true));

-- website_analytics_events
DROP POLICY IF EXISTS "Anyone can insert website analytics events" ON public.website_analytics_events;
DROP POLICY IF EXISTS "School members can view website analytics" ON public.website_analytics_events;
DROP POLICY IF EXISTS "website_analytics_public_insert" ON public.website_analytics_events;
DROP POLICY IF EXISTS "website_analytics_member_select" ON public.website_analytics_events;

CREATE POLICY "website_analytics_public_insert"
  ON public.website_analytics_events FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    school_id IS NOT NULL
    AND length(trim(visitor_hash)) > 0
    AND is_preview = false
  );

CREATE POLICY "website_analytics_member_select"
  ON public.website_analytics_events FOR SELECT
  TO authenticated
  USING (public.has_website_tenant_access(school_id, false));
