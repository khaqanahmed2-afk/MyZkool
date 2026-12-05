-- Strict Multi-Tenant School Membership & RLS Isolation
-- Fixes cross-tenant leakage where a school admin listed in platform_admins
-- bypassed tenant boundaries in normal school-scoped sessions, and ensures
-- school_members is populated and enforced across DB, API, and UI.

-- 1. Backfill school_members for existing school creators
INSERT INTO public.school_members (school_id, user_id, role, extra_permissions, active)
SELECT s.id, s.created_by, 'owner', '{}'::text[], true
FROM public.schools s
WHERE s.created_by IS NOT NULL
ON CONFLICT (school_id, user_id) DO UPDATE
SET active = true;

-- 2. Backfill school_members from verified profiles.school_id assignments
INSERT INTO public.school_members (school_id, user_id, role, extra_permissions, active)
SELECT
  p.school_id,
  p.auth_id,
  CASE
    WHEN s.created_by = p.auth_id THEN 'owner'
    WHEN p.role IN ('owner', 'admin', 'exam_controller', 'accountant', 'teacher', 'driver') THEN p.role
    ELSE 'admin'
  END,
  '{}'::text[],
  true
FROM public.profiles p
JOIN public.schools s ON s.id = p.school_id
WHERE p.auth_id IS NOT NULL
  AND p.school_id IS NOT NULL
ON CONFLICT (school_id, user_id) DO NOTHING;

-- 3. Auto-enroll school creator into school_members when registering a new school
CREATE OR REPLACE FUNCTION public.handle_school_created_add_owner_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.created_by IS NOT NULL THEN
    INSERT INTO public.school_members (school_id, user_id, role, extra_permissions, active)
    VALUES (NEW.id, NEW.created_by, 'owner', '{}'::text[], true)
    ON CONFLICT (school_id, user_id) DO UPDATE
    SET active = true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_school_created_add_owner_membership ON public.schools;
CREATE TRIGGER on_school_created_add_owner_membership
  AFTER INSERT ON public.schools
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_school_created_add_owner_membership();

-- 4. Master Admin Context Guard:
-- Only activates when BOTH (a) user is an active platform_admin AND
-- (b) request originates from a Master Admin backend route carrying x-myzkool-master-scope: true.
-- Normal school-admin browser sessions NEVER trigger platform_admins bypass policies.
CREATE OR REPLACE FUNCTION public.is_master_admin_context()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_platform_admin()
    AND COALESCE(
      (NULLIF(current_setting('request.headers', true), '')::jsonb ->> 'x-myzkool-master-scope'),
      ''
    ) = 'true';
$$;

-- 5. Strict School Membership Resolver (ignores platform_admins completely)
CREATE OR REPLACE FUNCTION public.my_school_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id AS school_id
  FROM public.schools s
  WHERE s.created_by = auth.uid()

  UNION

  SELECT sm.school_id
  FROM public.school_members sm
  WHERE sm.user_id = auth.uid()
    AND sm.active = true

  UNION

  SELECT p.school_id
  FROM public.profiles p
  WHERE p.auth_id = auth.uid()
    AND p.school_id IS NOT NULL;
$$;

-- 6. Direct boolean check for user membership in a target school
CREATE OR REPLACE FUNCTION public.user_has_school_membership(
  p_school_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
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
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.auth_id = p_user_id AND p.school_id = p_school_id
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.user_can_access_school(p_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.user_has_school_membership(p_school_id, auth.uid());
$$;

-- 7. Dedicated RPC returning ONLY schools the authenticated user belongs to
CREATE OR REPLACE FUNCTION public.get_my_authorized_schools()
RETURNS SETOF public.schools
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.*
  FROM public.schools s
  WHERE s.id IN (SELECT public.my_school_ids())
  ORDER BY s.name ASC;
$$;

REVOKE ALL ON FUNCTION public.get_my_authorized_schools() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_authorized_schools() TO authenticated;
REVOKE ALL ON FUNCTION public.user_has_school_membership(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_has_school_membership(uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.user_can_access_school(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.user_can_access_school(uuid) TO authenticated;

-- 8. Harden RLS Policies on public.schools
DROP POLICY IF EXISTS "platform_admins_select_schools" ON public.schools;
CREATE POLICY "platform_admins_select_schools"
  ON public.schools
  FOR SELECT
  TO authenticated
  USING (public.is_master_admin_context());

DROP POLICY IF EXISTS "platform_admins_insert_schools" ON public.schools;
CREATE POLICY "platform_admins_insert_schools"
  ON public.schools
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_master_admin_context());

DROP POLICY IF EXISTS "platform_admins_update_schools" ON public.schools;
CREATE POLICY "platform_admins_update_schools"
  ON public.schools
  FOR UPDATE
  TO authenticated
  USING (public.is_master_admin_context())
  WITH CHECK (public.is_master_admin_context());

DROP POLICY IF EXISTS "school_tenant_select" ON public.schools;
CREATE POLICY "school_tenant_select"
  ON public.schools
  FOR SELECT
  TO authenticated
  USING (id IN (SELECT public.my_school_ids()));

DROP POLICY IF EXISTS "school_tenant_update" ON public.schools;
CREATE POLICY "school_tenant_update"
  ON public.schools
  FOR UPDATE
  TO authenticated
  USING (
    created_by = auth.uid()
    OR id IN (
      SELECT sm.school_id
      FROM public.school_members sm
      WHERE sm.user_id = auth.uid()
        AND sm.active = true
        AND sm.role = ANY (ARRAY['owner'::text, 'admin'::text])
    )
    OR id IN (
      SELECT p.school_id
      FROM public.profiles p
      WHERE p.auth_id = auth.uid()
        AND p.school_id IS NOT NULL
        AND p.role = ANY (ARRAY['school_admin'::text, 'super_admin'::text, 'owner'::text, 'admin'::text])
    )
  )
  WITH CHECK (
    created_by = auth.uid()
    OR id IN (
      SELECT sm.school_id
      FROM public.school_members sm
      WHERE sm.user_id = auth.uid()
        AND sm.active = true
        AND sm.role = ANY (ARRAY['owner'::text, 'admin'::text])
    )
    OR id IN (
      SELECT p.school_id
      FROM public.profiles p
      WHERE p.auth_id = auth.uid()
        AND p.school_id IS NOT NULL
        AND p.role = ANY (ARRAY['school_admin'::text, 'super_admin'::text, 'owner'::text, 'admin'::text])
    )
  );

-- 9. Harden RLS Policies on public.profiles
DROP POLICY IF EXISTS "platform_admins_select_profiles" ON public.profiles;
CREATE POLICY "platform_admins_select_profiles"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (public.is_master_admin_context());

-- 10. Harden RLS Policies on public.staff (keep Master Admin isolated & allow active school_members)
DROP POLICY IF EXISTS "platform_admins_select_staff" ON public.staff;
CREATE POLICY "platform_admins_select_staff"
  ON public.staff
  FOR SELECT
  TO authenticated
  USING (public.is_master_admin_context());

DROP POLICY IF EXISTS "School members can view own school staff" ON public.staff;
CREATE POLICY "School members can view own school staff"
  ON public.staff
  FOR SELECT
  TO authenticated
  USING (school_id IN (SELECT public.my_school_ids()));

DROP POLICY IF EXISTS "School Admins can manage own school staff" ON public.staff;
CREATE POLICY "School Admins can manage own school staff"
  ON public.staff
  FOR ALL
  TO authenticated
  USING (
    school_id IN (
      SELECT s.id FROM public.schools s WHERE s.created_by = auth.uid()
      UNION
      SELECT sm.school_id FROM public.school_members sm
      WHERE sm.user_id = auth.uid() AND sm.active = true AND sm.role = ANY (ARRAY['owner'::text, 'admin'::text])
      UNION
      SELECT p.school_id FROM public.profiles p
      WHERE p.auth_id = auth.uid() AND p.school_id IS NOT NULL AND p.role = ANY (ARRAY['school_admin'::text, 'super_admin'::text, 'owner'::text, 'admin'::text])
    )
  )
  WITH CHECK (
    school_id IN (
      SELECT s.id FROM public.schools s WHERE s.created_by = auth.uid()
      UNION
      SELECT sm.school_id FROM public.school_members sm
      WHERE sm.user_id = auth.uid() AND sm.active = true AND sm.role = ANY (ARRAY['owner'::text, 'admin'::text])
      UNION
      SELECT p.school_id FROM public.profiles p
      WHERE p.auth_id = auth.uid() AND p.school_id IS NOT NULL AND p.role = ANY (ARRAY['school_admin'::text, 'super_admin'::text, 'owner'::text, 'admin'::text])
    )
  );

-- 11. Tighten public.school_members policies
DROP POLICY IF EXISTS "tenant_read_school_members" ON public.school_members;
CREATE POLICY "tenant_read_school_members"
  ON public.school_members
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR school_id IN (SELECT public.my_school_ids()));

DROP POLICY IF EXISTS "tenant_write_school_members" ON public.school_members;
CREATE POLICY "tenant_write_school_members"
  ON public.school_members
  FOR ALL
  TO authenticated
  USING (
    school_id IN (
      SELECT s.id FROM public.schools s WHERE s.created_by = auth.uid()
      UNION
      SELECT sm.school_id FROM public.school_members sm
      WHERE sm.user_id = auth.uid() AND sm.active = true AND sm.role = ANY (ARRAY['owner'::text, 'admin'::text])
    )
  )
  WITH CHECK (
    school_id IN (
      SELECT s.id FROM public.schools s WHERE s.created_by = auth.uid()
      UNION
      SELECT sm.school_id FROM public.school_members sm
      WHERE sm.user_id = auth.uid() AND sm.active = true AND sm.role = ANY (ARRAY['owner'::text, 'admin'::text])
    )
  );
