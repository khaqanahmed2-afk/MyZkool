-- ============================================================================
-- Migration: 20261207030000_phase_i0_hr_leave_authorization.sql
-- Phase I-0 (ISS-008): Staff & HR Leave Approval Authorization & Consistency
--
-- Purpose:
--   1. Fix hr_leave_requests RLS policies so non-approver staff can submit
--      ('pending' only) and edit/cancel their own 'pending' requests, but can
--      NEVER approve, reject, or tamper with review metadata via PostgREST.
--   2. Add is_school_leave_approver(p_school_id) helper honoring both
--      school admin/owner roles and explicit 'hr.leaves.approve' grants.
--   3. Add BEFORE INSERT OR UPDATE trigger enforce_hr_leave_request_security()
--      to enforce state transitions, immutable metadata, and prevent staff
--      from approving/rejecting their own requests (unless school owner).
--   4. Provide transactional SECURITY DEFINER RPC review_hr_leave_request()
--      locking the request row FOR UPDATE so concurrent approvals cannot
--      double-deduct/double-increment leave balances.
-- ============================================================================

BEGIN;

-- 1. Leave approver helper (school owner/admin OR active member with hr.leaves.approve)
CREATE OR REPLACE FUNCTION public.is_school_leave_approver(p_school_id UUID)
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
      public.is_school_admin_or_owner(p_school_id)
      OR EXISTS (
        SELECT 1 FROM public.school_members sm
        WHERE sm.school_id = p_school_id
          AND sm.user_id = auth.uid()
          AND sm.active = true
          AND 'hr.leaves.approve' = ANY(sm.extra_permissions)
      )
    );
$$;

REVOKE ALL ON FUNCTION public.is_school_leave_approver(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_school_leave_approver(UUID) TO authenticated;

-- 2. Harden RLS policies on public.hr_leave_requests
DROP POLICY IF EXISTS "tenant_leave_req_select" ON public.hr_leave_requests;
CREATE POLICY "tenant_leave_req_select"
  ON public.hr_leave_requests
  FOR SELECT
  TO authenticated
  USING (
    public.is_school_leave_approver(school_id)
    OR EXISTS (
      SELECT 1 FROM public.staff s
      WHERE s.id = staff_id
        AND s.school_id = hr_leave_requests.school_id
        AND s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "tenant_leave_req_insert" ON public.hr_leave_requests;
CREATE POLICY "tenant_leave_req_insert"
  ON public.hr_leave_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      public.is_school_leave_approver(school_id)
      OR EXISTS (
        SELECT 1 FROM public.staff s
        WHERE s.id = staff_id
          AND s.school_id = hr_leave_requests.school_id
          AND s.user_id = auth.uid()
      )
    )
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND review_comment IS NULL
  );

DROP POLICY IF EXISTS "tenant_leave_req_update" ON public.hr_leave_requests;
CREATE POLICY "tenant_leave_req_update"
  ON public.hr_leave_requests
  FOR UPDATE
  TO authenticated
  USING (
    public.is_school_leave_approver(school_id)
    OR (
      status = 'pending'
      AND EXISTS (
        SELECT 1 FROM public.staff s
        WHERE s.id = staff_id
          AND s.school_id = hr_leave_requests.school_id
          AND s.user_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    public.is_school_leave_approver(school_id)
    OR (
      status IN ('pending', 'cancelled')
      AND reviewed_by IS NULL
      AND reviewed_at IS NULL
      AND EXISTS (
        SELECT 1 FROM public.staff s
        WHERE s.id = staff_id
          AND s.school_id = hr_leave_requests.school_id
          AND s.user_id = auth.uid()
      )
    )
  );

-- 3. Trigger enforcing leave state machine, immutable fields & self-approval block
CREATE OR REPLACE FUNCTION public.enforce_hr_leave_request_security()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_staff_user_id UUID;
  v_is_approver BOOLEAN;
  v_is_owner BOOLEAN;
BEGIN
  -- Allow trusted DB/RPC/service_role contexts when explicitly flagged
  IF (
    current_user NOT IN ('authenticated', 'anon', 'public')
    OR COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR COALESCE(current_setting('myzkool.allow_leave_review', true), '') = 'true'
  ) THEN
    RETURN NEW;
  END IF;

  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required for leave operations' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL THEN
      RAISE EXCEPTION 'Security Violation: New leave requests must start in pending status without review metadata'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.applied_by IS NULL THEN
      NEW.applied_by := v_uid;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.school_id IS DISTINCT FROM NEW.school_id
       OR OLD.staff_id IS DISTINCT FROM NEW.staff_id
       OR OLD.applied_by IS DISTINCT FROM NEW.applied_by THEN
      RAISE EXCEPTION 'Security Violation: Leave request tenant and staff identity fields are immutable'
        USING ERRCODE = '42501';
    END IF;

    -- Terminal states cannot transition further
    IF OLD.status IN ('rejected', 'cancelled') AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Invalid leave state transition from % to %', OLD.status, NEW.status
        USING ERRCODE = '22023';
    END IF;

    -- Approved requests may only transition to cancelled
    IF OLD.status = 'approved' AND NEW.status NOT IN ('approved', 'cancelled') THEN
      RAISE EXCEPTION 'Approved leave requests can only be cancelled'
        USING ERRCODE = '22023';
    END IF;

    -- Prevent alteration of dates/days/type once no longer pending
    IF OLD.status <> 'pending' AND (
      OLD.start_date IS DISTINCT FROM NEW.start_date
      OR OLD.end_date IS DISTINCT FROM NEW.end_date
      OR OLD.total_days IS DISTINCT FROM NEW.total_days
      OR OLD.leave_type_id IS DISTINCT FROM NEW.leave_type_id
      OR OLD.is_half_day IS DISTINCT FROM NEW.is_half_day
    ) THEN
      RAISE EXCEPTION 'Reviewed leave request dates and quotas cannot be modified'
        USING ERRCODE = '42501';
    END IF;

    -- Approval / Rejection checks
    IF NEW.status IN ('approved', 'rejected')
       OR OLD.reviewed_by IS DISTINCT FROM NEW.reviewed_by
       OR OLD.reviewed_at IS DISTINCT FROM NEW.reviewed_at
       OR OLD.review_comment IS DISTINCT FROM NEW.review_comment THEN
      v_is_approver := public.is_school_leave_approver(NEW.school_id);
      IF NOT v_is_approver THEN
        RAISE EXCEPTION 'Security Violation: Only authorized leave approvers can review leave requests'
          USING ERRCODE = '42501';
      END IF;

      SELECT user_id INTO v_staff_user_id FROM public.staff WHERE id = NEW.staff_id;
      v_is_owner := public.is_school_owner(NEW.school_id);

      IF (v_staff_user_id = v_uid OR OLD.applied_by = v_uid) AND NOT v_is_owner THEN
        RAISE EXCEPTION 'Security Violation: Staff cannot approve or reject their own leave request'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_enforce_hr_leave_request_security ON public.hr_leave_requests;
CREATE TRIGGER trigger_enforce_hr_leave_request_security
  BEFORE INSERT OR UPDATE ON public.hr_leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_hr_leave_request_security();

-- 4. Transactional atomic leave review & balance reconciliation RPC
CREATE OR REPLACE FUNCTION public.review_hr_leave_request(
  p_school_id UUID,
  p_request_id UUID,
  p_decision TEXT,
  p_comment TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_req public.hr_leave_requests%ROWTYPE;
  v_updated public.hr_leave_requests%ROWTYPE;
  v_staff_user_id UUID;
  v_is_approver BOOLEAN;
  v_is_owner BOOLEAN;
  v_is_self BOOLEAN;
  v_bal RECORD;
  v_next_pending NUMERIC(5,1);
  v_next_used NUMERIC(5,1);
  v_d DATE;
  v_att_status TEXT;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid leave decision: %', p_decision USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_req
  FROM public.hr_leave_requests
  WHERE school_id = p_school_id AND id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leave request not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT user_id INTO v_staff_user_id
  FROM public.staff
  WHERE id = v_req.staff_id AND school_id = p_school_id;

  v_is_approver := public.is_school_leave_approver(p_school_id);
  v_is_owner := public.is_school_owner(p_school_id);
  v_is_self := (v_staff_user_id = v_uid OR v_req.applied_by = v_uid);

  IF p_decision IN ('approved', 'rejected') THEN
    IF NOT v_is_approver THEN
      RAISE EXCEPTION 'Insufficient permissions to approve or reject leave requests' USING ERRCODE = '42501';
    END IF;
    IF v_is_self AND NOT v_is_owner THEN
      RAISE EXCEPTION 'Self-approval forbidden: staff cannot approve or reject their own leave request' USING ERRCODE = '42501';
    END IF;
  ELSE
    -- Cancellation: allowed for approver or requester (when pending)
    IF NOT v_is_approver AND NOT (v_is_self AND v_req.status = 'pending') THEN
      RAISE EXCEPTION 'Not authorized to cancel this leave request' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_req.status IN ('rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Leave request is already %', v_req.status USING ERRCODE = '22023';
  END IF;
  IF v_req.status = 'approved' AND p_decision <> 'cancelled' THEN
    RAISE EXCEPTION 'Approved leave request can only be cancelled' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('myzkool.allow_leave_review', 'true', true);

  UPDATE public.hr_leave_requests
  SET
    status = p_decision,
    reviewed_by = CASE WHEN p_decision = 'cancelled' AND NOT v_is_approver THEN NULL ELSE v_uid END,
    reviewed_at = now(),
    review_comment = p_comment,
    updated_at = now()
  WHERE id = v_req.id AND school_id = p_school_id AND status = v_req.status
  RETURNING * INTO v_updated;

  -- Lock & update leave balance row once per state transition
  SELECT * INTO v_bal
  FROM public.hr_leave_balances
  WHERE school_id = p_school_id
    AND staff_id = v_req.staff_id
    AND leave_type_id = v_req.leave_type_id
    AND leave_year = v_req.leave_year
  FOR UPDATE;

  IF FOUND THEN
    v_next_pending := COALESCE(v_bal.pending, 0);
    v_next_used := COALESCE(v_bal.used, 0);

    IF v_req.status = 'pending' THEN
      v_next_pending := GREATEST(0, v_next_pending - v_req.total_days);
      IF p_decision = 'approved' THEN
        v_next_used := v_next_used + v_req.total_days;
      END IF;
    ELSIF v_req.status = 'approved' AND p_decision = 'cancelled' THEN
      v_next_used := GREATEST(0, v_next_used - v_req.total_days);
    END IF;

    UPDATE public.hr_leave_balances
    SET pending = v_next_pending,
        used = v_next_used,
        updated_at = now()
    WHERE id = v_bal.id;
  END IF;

  -- Sync approved dates to hr_attendance_records
  IF p_decision = 'approved' THEN
    v_att_status := CASE WHEN v_req.is_half_day THEN 'half_day' ELSE 'on_leave' END;
    v_d := v_req.start_date;
    WHILE v_d <= v_req.end_date LOOP
      INSERT INTO public.hr_attendance_records (
        school_id, staff_id, attendance_date, status, source, remarks, marked_by
      ) VALUES (
        p_school_id, v_req.staff_id, v_d, v_att_status, 'leave_sync',
        'Approved leave: ' || COALESCE(v_req.reason, ''), v_uid
      )
      ON CONFLICT (school_id, staff_id, attendance_date) DO UPDATE
      SET status = EXCLUDED.status,
          source = 'leave_sync',
          remarks = EXCLUDED.remarks,
          marked_by = EXCLUDED.marked_by,
          updated_at = now();
      v_d := v_d + 1;
    END LOOP;
  END IF;

  RETURN to_jsonb(v_updated);
END;
$$;

REVOKE ALL ON FUNCTION public.review_hr_leave_request(UUID, UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_hr_leave_request(UUID, UUID, TEXT, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
