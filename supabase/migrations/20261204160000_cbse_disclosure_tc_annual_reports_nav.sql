-- MyZkool Complete CBSE School Website Builder Migration (Safe & Backward-Compatible)
-- Adds:
-- 1. school_websites.template_preset & is_cbse_locked
-- 2. website_documents statutory certificate metadata (certificate_number, issuing_authority, issue_date, expiry_date, verification_status, version_number)
-- 3. public.website_cbse_disclosures (Appendix IX Parts A-E, checklist state, versioned schema)
-- 4. public.website_annual_reports (academic year-wise reports & deadlines)
-- 5. public.website_public_tc_records (privacy-conscious authorized TC verification index)
-- 6. public.website_navigation_items (custom header/footer/dropdown navigation builder)
-- 7. public.website_admission_applications (online admission application submissions)

ALTER TABLE public.school_websites
  ADD COLUMN IF NOT EXISTS template_preset TEXT DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS is_cbse_locked BOOLEAN DEFAULT false;

ALTER TABLE public.website_documents
  ADD COLUMN IF NOT EXISTS certificate_number TEXT,
  ADD COLUMN IF NOT EXISTS issuing_authority TEXT,
  ADD COLUMN IF NOT EXISTS issue_date DATE,
  ADD COLUMN IF NOT EXISTS expiry_date DATE,
  ADD COLUMN IF NOT EXISTS verification_status TEXT DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS version_number INTEGER DEFAULT 1;

-- CBSE Mandatory Public Disclosure (Appendix IX) Store
CREATE TABLE IF NOT EXISTS public.website_cbse_disclosures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  website_id UUID REFERENCES public.school_websites(id) ON DELETE CASCADE,
  schema_version TEXT NOT NULL DEFAULT '2026.1',
  academic_year TEXT DEFAULT '2026-27',
  is_applicable BOOLEAN DEFAULT true,
  general_info JSONB DEFAULT '{}'::jsonb,
  academics_info JSONB DEFAULT '{}'::jsonb,
  staff_info JSONB DEFAULT '{}'::jsonb,
  infrastructure_info JSONB DEFAULT '{}'::jsonb,
  checklist_applicability JSONB DEFAULT '{}'::jsonb,
  is_published BOOLEAN DEFAULT true,
  last_reviewed_at TIMESTAMPTZ,
  reviewed_by UUID,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(school_id)
);

-- Year-wise Annual Reports
CREATE TABLE IF NOT EXISTS public.website_annual_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  website_id UUID REFERENCES public.school_websites(id) ON DELETE CASCADE,
  academic_year TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  file_url TEXT NOT NULL,
  file_name TEXT,
  published_at DATE DEFAULT CURRENT_DATE,
  submission_deadline DATE,
  is_published BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Authorized Public Transfer Certificate Index (Strict non-PII lookup only)
CREATE TABLE IF NOT EXISTS public.website_public_tc_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  erp_tc_id UUID,
  tc_number TEXT NOT NULL,
  admission_number TEXT NOT NULL,
  student_name TEXT NOT NULL,
  class_left TEXT,
  academic_year TEXT,
  issue_date DATE NOT NULL,
  certificate_url TEXT,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'revoked')),
  revoke_reason TEXT,
  published_by UUID,
  published_at TIMESTAMPTZ DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(school_id, tc_number)
);

-- Custom Navigation & Menu Builder Items
CREATE TABLE IF NOT EXISTS public.website_navigation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  website_id UUID REFERENCES public.school_websites(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT 'page' CHECK (target_type IN ('page', 'external', 'anchor')),
  page_id UUID REFERENCES public.website_pages(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  parent_id UUID,
  location TEXT NOT NULL DEFAULT 'header' CHECK (location IN ('header', 'footer', 'both')),
  sort_order INTEGER DEFAULT 0,
  open_in_new_tab BOOLEAN DEFAULT false,
  is_enabled BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Online Admission Applications (Full form distinct from brief enquiries)
CREATE TABLE IF NOT EXISTS public.website_admission_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  website_id UUID REFERENCES public.school_websites(id) ON DELETE CASCADE,
  reference_no TEXT NOT NULL,
  academic_year TEXT,
  class_grade TEXT NOT NULL,
  student_name TEXT NOT NULL,
  date_of_birth DATE,
  gender TEXT,
  parent_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  previous_school TEXT,
  address TEXT,
  notes TEXT,
  privacy_consent BOOLEAN DEFAULT true,
  ip_hash TEXT,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'under_review', 'shortlisted', 'converted', 'rejected')),
  converted_student_id UUID,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(school_id, reference_no)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_website_annual_reports_school ON public.website_annual_reports(school_id, academic_year);
CREATE INDEX IF NOT EXISTS idx_website_public_tc_lookup ON public.website_public_tc_records(school_id, tc_number, admission_number);
CREATE INDEX IF NOT EXISTS idx_website_nav_items_school ON public.website_navigation_items(school_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_website_admission_apps_school ON public.website_admission_applications(school_id, created_at DESC);

-- RLS Policies
ALTER TABLE public.website_cbse_disclosures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_annual_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_public_tc_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_navigation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_admission_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant manage cbse disclosures" ON public.website_cbse_disclosures;
CREATE POLICY "Tenant manage cbse disclosures" ON public.website_cbse_disclosures
  FOR ALL USING (public.has_website_tenant_access(school_id))
  WITH CHECK (public.has_website_tenant_access(school_id));

DROP POLICY IF EXISTS "Tenant manage annual reports" ON public.website_annual_reports;
CREATE POLICY "Tenant manage annual reports" ON public.website_annual_reports
  FOR ALL USING (public.has_website_tenant_access(school_id))
  WITH CHECK (public.has_website_tenant_access(school_id));

DROP POLICY IF EXISTS "Tenant manage public tc records" ON public.website_public_tc_records;
CREATE POLICY "Tenant manage public tc records" ON public.website_public_tc_records
  FOR ALL USING (public.has_website_tenant_access(school_id))
  WITH CHECK (public.has_website_tenant_access(school_id));

DROP POLICY IF EXISTS "Tenant manage navigation items" ON public.website_navigation_items;
CREATE POLICY "Tenant manage navigation items" ON public.website_navigation_items
  FOR ALL USING (public.has_website_tenant_access(school_id))
  WITH CHECK (public.has_website_tenant_access(school_id));

DROP POLICY IF EXISTS "Tenant manage admission applications" ON public.website_admission_applications;
CREATE POLICY "Tenant manage admission applications" ON public.website_admission_applications
  FOR ALL USING (public.has_website_tenant_access(school_id))
  WITH CHECK (public.has_website_tenant_access(school_id));
