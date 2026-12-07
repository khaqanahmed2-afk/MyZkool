-- ============================================================================
-- Migration: 20261207010000_phase_i0_profiles_and_tenant_authorization.sql
-- Phase I-0 (ISS-002): Profiles, Tenant Membership, and Role Security Hardening
--
-- Purpose:
--   1. Prevent self-service tenant join (NULL -> school_id) and role / custom_permissions
--      escalation via public.profiles by revoking client INSERT/UPDATE on protected
--      columns and enforcing a BEFORE INSERT OR UPDATE trigger.
--   2. Harden handle_new_user_profile() so signup metadata (raw_user_meta_data) can
--      never assign privileged roles or attach users to arbitrary schools.
--   3. Restore strict immutability in prevent_school_id_update() across all tenant tables.
--   4. Provide an explicit, membership-verified SECURITY DEFINER RPC set_active_school()
--      for authorized onboarding binding and multi-school switching.
--   5. Replace recursive school_members write RLS with non-recursive SECURITY DEFINER
--      helpers, enforcing owner-only control over 'owner' role assignments.
--   6. Reconcile legacy helper functions (my_school_ids, user_has_school_membership,
--      school_member_school_ids, school_admin_school_ids, is_school_admin,
--      current_school_id, get_current_school_id, is_school_admin_or_owner,
--      is_school_payroll_manager, has_role) so revoked/inactive school_members
--      rows strictly revoke access even if legacy profiles.school_id is stale.
--
-- Pre-migration assumptions:
--   - Migrations 001 through 20261206090000 have been applied.
--   - public.profiles, public.schools, and public.school_members exist.
--
-- Locking / Performance notes:
--   - Only metadata/privilege/function/policy definitions are updated; no full-table
--     data rewrites are executed.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Restore strict school_id immutability on tenant domain tables
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_school_id_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.school_id IS DISTINCT FROM NEW.school_id THEN
    RAISE EXCEPTION 'Security Violation: school_id is immutable and cannot be transferred (% -> %)', OLD.school_id, NEW.school_id
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Protect authorization fields on public.profiles (trigger + column grants)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_profile_authorization_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_bypass BOOLEAN;
BEGIN
  -- Allow privileged DB triggers / SECURITY DEFINER RPCs / service_role
  v_bypass := (
    current_user NOT IN ('authenticated', 'anon', 'public')
    OR COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR COALESCE(current_setting('myzkool.allow_profile_auth_change', true), '') = 'true'
  );

  IF v_bypass THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.school_id := NULL;
    NEW.role := 'member';
    NEW.custom_permissions := '{}'::text[];
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.school_id IS DISTINCT FROM NEW.school_id THEN
      RAISE EXCEPTION 'Security Violation: profiles.school_id cannot be modified directly'
        USING ERRCODE = '42501';
    END IF;
    IF OLD.role IS DISTINCT FROM NEW.role THEN
      RAISE EXCEPTION 'Security Violation: profiles.role cannot be modified directly'
        USING ERRCODE = '42501';
    END IF;
    IF OLD.custom_permissions IS DISTINCT FROM NEW.custom_permissions THEN
      RAISE EXCEPTION 'Security Violation: profiles.custom_permissions cannot be modified directly'
        USING ERRCODE = '42501';
    END IF;
    IF OLD.auth_id IS DISTINCT FROM NEW.auth_id THEN
      RAISE EXCEPTION 'Security Violation: profiles.auth_id is immutable'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_protect_profile_authorization_fields ON public.profiles;
CREATE TRIGGER trigger_protect_profile_authorization_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_authorization_fields();

-- Remove any legacy permissive profiles policies and enforce strict self-access
DROP POLICY IF EXISTS "profiles_read_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_write_own" ON public.profiles;
DROP POLICY IF EXISTS "Users can read own profile" ON public.profiles;
CREATE POLICY "Users can read own profile"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth_id = auth.uid());

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth_id = auth.uid());

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth_id = auth.uid())
  WITH CHECK (auth_id = auth.uid());

-- Enforce column-level INSERT / UPDATE restrictions so PostgREST rejects
-- attempts to write school_id, role, custom_permissions, locked_until, etc. with 42501
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM authenticated;

GRANT SELECT ON public.profiles TO authenticated;
GRANT INSERT (
  auth_id,
  email,
  full_name,
  phone,
  onboarding_completed,
  current_onboarding_step,
  created_at,
  updated_at
) ON public.profiles TO authenticated;

GRANT UPDATE (
  full_name,
  phone,
  onboarding_completed,
  current_onboarding_step,
  updated_at
) ON public.profiles TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Harden handle_new_user_profile(): ignore client raw_user_meta_data for
--    privileged roles and school_id
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  PERFORM set_config('myzkool.allow_profile_auth_change', 'true', true);

  INSERT INTO public.profiles (
    auth_id,
    email,
    full_name,
    role,
    school_id,
    custom_permissions,
    onboarding_completed,
    current_onboarding_step
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(
      NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
      NULLIF(TRIM(NEW.raw_user_meta_data->>'name'), ''),
      NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
      'School User'
    ),
    'member',
    NULL,
    '{}'::text[],
    false,
    '/onboarding/school'
  )
  ON CONFLICT (auth_id) DO UPDATE
  SET
    email = EXCLUDED.email,
    full_name = CASE
      WHEN public.profiles.full_name IS NULL OR public.profiles.full_name = ''
      THEN EXCLUDED.full_name
      ELSE public.profiles.full_name
    END;

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Reconcile authoritative tenant membership & role helper functions
--    (Revoked school_members.active = false ALWAYS blocks stale profile fallback)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_school_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  -- 1. Schools created by user
  SELECT s.id AS school_id
  FROM public.schools s
  WHERE s.created_by = auth.uid()

  UNION

  -- 2. Active explicit memberships
  SELECT sm.school_id
  FROM public.school_members sm
  WHERE sm.user_id = auth.uid()
    AND sm.active = true

  UNION

  -- 3. Legacy profile default only when not explicitly revoked in school_members
  SELECT p.school_id
  FROM public.profiles p
  WHERE p.auth_id = auth.uid()
    AND p.school_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.school_members sm
      WHERE sm.school_id = p.school_id
        AND sm.user_id = auth.uid()
        AND sm.active = false
    );
$$;

CREATE OR REPLACE FUNCTION public.user_has_school_membership(
  p_school_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p_school_id IS NOT NULL
    AND p_user_id IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.schools s
        WHERE s.id = p_school_id AND s.created_by = p_user_id
      )
      OR EXISTS (
        SELECT 1 FROM public.school_members sm
        WHERE sm.school_id = p_school_id
          AND sm.user_id = p_user_id
          AND sm.active = true
      )
      OR (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.auth_id = p_user_id AND p.school_id = p_school_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.school_members sm
          WHERE sm.school_id = p_school_id
            AND sm.user_id = p_user_id
            AND sm.active = false
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.school_member_school_ids()
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.my_school_ids();
$$;

CREATE OR REPLACE FUNCTION public.current_school_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT p.school_id
      FROM public.profiles p
      WHERE p.auth_id = auth.uid()
        AND p.school_id IS NOT NULL
        AND p.school_id IN (SELECT public.my_school_ids())
      LIMIT 1
    ),
    (
      SELECT id FROM public.my_school_ids() AS id LIMIT 1
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.get_current_school_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.current_school_id();
$$;

CREATE OR REPLACE FUNCTION public.is_school_owner(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p_school_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.schools s
        WHERE s.id = p_school_id AND s.created_by = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.school_members sm
        WHERE sm.school_id = p_school_id
          AND sm.user_id = auth.uid()
          AND sm.active = true
          AND sm.role = 'owner'
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_school_admin_or_owner(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p_school_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.schools s
        WHERE s.id = p_school_id AND s.created_by = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.school_members sm
        WHERE sm.school_id = p_school_id
          AND sm.user_id = auth.uid()
          AND sm.active = true
          AND sm.role IN ('owner', 'admin')
      )
      OR (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.auth_id = auth.uid()
            AND p.school_id = p_school_id
            AND LOWER(TRIM(p.role)) IN ('school_admin', 'super_admin', 'owner', 'admin')
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.school_members sm
          WHERE sm.school_id = p_school_id
            AND sm.user_id = auth.uid()
        )
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.school_admin_school_ids()
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT m.school_id
  FROM public.my_school_ids() AS m(school_id)
  WHERE public.is_school_admin_or_owner(m.school_id);
$$;

CREATE OR REPLACE FUNCTION public.is_school_admin(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.is_school_admin_or_owner(p_school_id);
$$;

CREATE OR REPLACE FUNCTION public.is_school_payroll_manager(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.is_school_admin_or_owner(p_school_id)
    OR EXISTS (
      SELECT 1 FROM public.school_members sm
      WHERE sm.school_id = p_school_id
        AND sm.user_id = auth.uid()
        AND sm.active = true
        AND (
          sm.role = 'accountant'
          OR 'hr.payroll.read' = ANY(sm.extra_permissions)
          OR 'hr.payroll.manage' = ANY(sm.extra_permissions)
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.has_role(p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_normalized_roles TEXT[];
  v_school_id UUID;
  v_member_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT array_agg(LOWER(TRIM(r))) INTO v_normalized_roles
  FROM unnest(p_roles) AS r;

  v_school_id := public.current_school_id();
  IF v_school_id IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Creator of the active school is owner
  IF EXISTS (SELECT 1 FROM public.schools WHERE id = v_school_id AND created_by = auth.uid()) THEN
    IF ('school_admin' = ANY(v_normalized_roles))
       OR ('super_admin' = ANY(v_normalized_roles))
       OR ('owner' = ANY(v_normalized_roles))
       OR ('admin' = ANY(v_normalized_roles)) THEN
      RETURN TRUE;
    END IF;
  END IF;

  -- Check authoritative active membership for current_school_id()
  SELECT LOWER(TRIM(sm.role)) INTO v_member_role
  FROM public.school_members sm
  WHERE sm.school_id = v_school_id
    AND sm.user_id = auth.uid()
    AND sm.active = true
  LIMIT 1;

  IF v_member_role IS NOT NULL THEN
    RETURN (
      v_member_role = ANY(v_normalized_roles)
      OR ('school_admin' = ANY(v_normalized_roles) AND v_member_role IN ('admin', 'owner'))
      OR ('admin' = ANY(v_normalized_roles) AND v_member_role IN ('admin', 'owner'))
      OR ('super_admin' = ANY(v_normalized_roles) AND v_member_role = 'owner')
    );
  END IF;

  -- Legacy profile fallback only when no school_members record overrides it
  IF EXISTS (
    SELECT 1 FROM public.school_members sm
    WHERE sm.school_id = v_school_id AND sm.user_id = auth.uid()
  ) THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.auth_id = auth.uid()
      AND p.school_id = v_school_id
      AND (
        LOWER(TRIM(p.role)) = ANY(v_normalized_roles)
        OR ('school_admin' = ANY(v_normalized_roles) AND LOWER(TRIM(p.role)) IN ('admin', 'school_admin'))
        OR ('super_admin' = ANY(v_normalized_roles) AND LOWER(TRIM(p.role)) IN ('owner', 'super_admin'))
        OR ('admin' = ANY(v_normalized_roles) AND LOWER(TRIM(p.role)) IN ('admin', 'school_admin'))
        OR ('owner' = ANY(v_normalized_roles) AND LOWER(TRIM(p.role)) IN ('owner', 'super_admin'))
      )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_school_owner(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_school_owner(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.is_school_admin_or_owner(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_school_admin_or_owner(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.is_school_payroll_manager(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_school_payroll_manager(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Verified active-school binding & multi-school switching RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_active_school(p_school_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_email TEXT;
  v_name TEXT;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF p_school_id IS NULL THEN
    RAISE EXCEPTION 'Target school_id is required.' USING ERRCODE = '22023';
  END IF;

  -- Strictly verify user holds creator ownership or active membership (never stale profile)
  IF NOT (
    EXISTS (
      SELECT 1 FROM public.schools s
      WHERE s.id = p_school_id AND s.created_by = v_uid
    )
    OR EXISTS (
      SELECT 1 FROM public.school_members sm
      WHERE sm.school_id = p_school_id
        AND sm.user_id = v_uid
        AND sm.active = true
    )
  ) THEN
    RAISE EXCEPTION 'CROSS_TENANT_FORBIDDEN: User does not have an active membership for target school.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('myzkool.allow_profile_auth_change', 'true', true);

  UPDATE public.profiles
  SET school_id = p_school_id,
      updated_at = now()
  WHERE auth_id = v_uid;

  IF NOT FOUND THEN
    SELECT email, COALESCE(raw_user_meta_data->>'full_name', split_part(email, '@', 1), 'School User')
    INTO v_email, v_name
    FROM auth.users
    WHERE id = v_uid;

    INSERT INTO public.profiles (auth_id, email, full_name, role, school_id, custom_permissions)
    VALUES (v_uid, COALESCE(v_email, ''), COALESCE(v_name, 'School User'), 'member', p_school_id, '{}'::text[])
    ON CONFLICT (auth_id) DO UPDATE
    SET school_id = EXCLUDED.school_id,
        updated_at = now();
  END IF;

  RETURN jsonb_build_object('success', true, 'school_id', p_school_id);
END;
$$;

REVOKE ALL ON FUNCTION public.set_active_school(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_active_school(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Replace recursive school_members write RLS with non-recursive split policies
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "tenant_read_school_members" ON public.school_members;
CREATE POLICY "tenant_read_school_members"
  ON public.school_members
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_school_admin_or_owner(school_id)
  );

DROP POLICY IF EXISTS "tenant_write_school_members" ON public.school_members;
DROP POLICY IF EXISTS "tenant_insert_school_members" ON public.school_members;
DROP POLICY IF EXISTS "tenant_update_school_members" ON public.school_members;
DROP POLICY IF EXISTS "tenant_delete_school_members" ON public.school_members;

CREATE POLICY "tenant_insert_school_members"
  ON public.school_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_school_owner(school_id)
    OR (
      public.is_school_admin_or_owner(school_id)
      AND role <> 'owner'
    )
  );

CREATE POLICY "tenant_update_school_members"
  ON public.school_members
  FOR UPDATE
  TO authenticated
  USING (
    public.is_school_owner(school_id)
    OR (
      public.is_school_admin_or_owner(school_id)
      AND role <> 'owner'
    )
  )
  WITH CHECK (
    public.is_school_owner(school_id)
    OR (
      public.is_school_admin_or_owner(school_id)
      AND role <> 'owner'
    )
  );

CREATE POLICY "tenant_delete_school_members"
  ON public.school_members
  FOR DELETE
  TO authenticated
  USING (
    public.is_school_owner(school_id)
    OR (
      public.is_school_admin_or_owner(school_id)
      AND role <> 'owner'
    )
  );

NOTIFY pgrst, 'reload schema';

COMMIT;
