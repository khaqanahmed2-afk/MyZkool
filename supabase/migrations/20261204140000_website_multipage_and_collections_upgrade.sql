-- ============================================================================
-- MyZkool Website Builder — Multi-Page, Navigation, Documents & Contact Upgrade
-- Safe, idempotent migration preserving all existing school websites & media.
-- ============================================================================

-- 1. Extend website_pages with footer visibility control
ALTER TABLE public.website_pages
  ADD COLUMN IF NOT EXISTS show_in_footer boolean NOT NULL DEFAULT false;

-- Enable show_in_footer for key existing root pages without overwriting custom changes
UPDATE public.website_pages
SET show_in_footer = true
WHERE slug IN ('about', 'admissions', 'contact')
  AND show_in_footer = false;

-- 2. Add student photo consent tracking columns on website_media
ALTER TABLE public.website_media
  ADD COLUMN IF NOT EXISTS contains_identifiable_students boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS photo_consent_confirmed boolean NOT NULL DEFAULT false;

-- 3. Website Documents & Mandatory Disclosure PDFs
CREATE TABLE IF NOT EXISTS public.website_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  website_id uuid REFERENCES public.school_websites(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  category text NOT NULL DEFAULT 'circular',
  file_url text NOT NULL,
  file_name text,
  file_size integer,
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_website_documents_school_cat
  ON public.website_documents (school_id, category, sort_order, created_at DESC);

DROP TRIGGER IF EXISTS trigger_website_documents_updated_at ON public.website_documents;
CREATE TRIGGER trigger_website_documents_updated_at
  BEFORE UPDATE ON public.website_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.website_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "website_documents_public_read" ON public.website_documents;
CREATE POLICY "website_documents_public_read"
  ON public.website_documents FOR SELECT
  TO anon
  USING (
    is_published = true
    AND EXISTS (
      SELECT 1 FROM public.school_websites sw
      WHERE sw.school_id = website_documents.school_id AND sw.published = true
    )
  );

DROP POLICY IF EXISTS "website_documents_authenticated_select" ON public.website_documents;
CREATE POLICY "website_documents_authenticated_select"
  ON public.website_documents FOR SELECT
  TO authenticated
  USING (
    public.has_website_tenant_access(school_id, false)
    OR (
      is_published = true
      AND EXISTS (
        SELECT 1 FROM public.school_websites sw
        WHERE sw.school_id = website_documents.school_id AND sw.published = true
      )
    )
  );

DROP POLICY IF EXISTS "website_documents_admin_write" ON public.website_documents;
CREATE POLICY "website_documents_admin_write"
  ON public.website_documents FOR ALL
  TO authenticated
  USING (public.has_website_tenant_access(school_id, true))
  WITH CHECK (public.has_website_tenant_access(school_id, true));

-- 4. Public Contact Us Messages (separated from Admission Enquiries)
CREATE TABLE IF NOT EXISTS public.website_contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  sender_name text NOT NULL,
  phone text,
  email text,
  subject text NOT NULL DEFAULT 'General Inquiry',
  message text NOT NULL,
  source_page text DEFAULT '/contact',
  status text NOT NULL DEFAULT 'new',
  internal_notes text,
  privacy_consent boolean NOT NULL DEFAULT false,
  ip_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_website_contact_messages_school_status
  ON public.website_contact_messages (school_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trigger_website_contact_messages_updated_at ON public.website_contact_messages;
CREATE TRIGGER trigger_website_contact_messages_updated_at
  BEFORE UPDATE ON public.website_contact_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.website_contact_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "website_contact_messages_public_insert" ON public.website_contact_messages;
CREATE POLICY "website_contact_messages_public_insert"
  ON public.website_contact_messages FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    school_id IS NOT NULL
    AND length(trim(sender_name)) > 0
    AND length(trim(message)) > 0
    AND status = 'new'
  );

DROP POLICY IF EXISTS "website_contact_messages_member_select" ON public.website_contact_messages;
CREATE POLICY "website_contact_messages_member_select"
  ON public.website_contact_messages FOR SELECT
  TO authenticated
  USING (public.has_website_tenant_access(school_id, false));

DROP POLICY IF EXISTS "website_contact_messages_admin_update" ON public.website_contact_messages;
CREATE POLICY "website_contact_messages_admin_update"
  ON public.website_contact_messages FOR UPDATE
  TO authenticated
  USING (public.has_website_tenant_access(school_id, true))
  WITH CHECK (public.has_website_tenant_access(school_id, true));
