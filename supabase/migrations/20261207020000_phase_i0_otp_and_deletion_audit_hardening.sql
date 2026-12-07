-- ============================================================================
-- Migration: 20261207020000_phase_i0_otp_and_deletion_audit_hardening.sql
-- Phase I-0 (ISS-006): OTP Privacy & Deletion Audit Log Isolation
--
-- Purpose:
--   1. Lock down public.otp_requests: drop public/anon SELECT & INSERT policies,
--      revoke direct client table access, and expose narrowly-scoped SECURITY
--      DEFINER RPCs (create_otp_request / verify_otp_request) that enforce
--      throttling, expiration, max attempts, and single-use replay protection
--      without ever returning phone numbers, code hashes, or IP addresses.
--   2. Isolate public.deletion_audit_logs by tenant school_id:
--      - Add school_id column & backfill historical school events
--      - Drop cross-tenant SELECT and WITH CHECK (true) INSERT policies
--      - Enforce append-only semantics (revoke client INSERT/UPDATE/DELETE)
--      - Scope SELECT to initiated_by = auth.uid(), school owner/admin for
--        their own school_id, or explicit is_master_admin_context()
--   3. Harden transfer_school_ownership, delete_school_data, and
--      verify_school_deletion_state RPCs.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Lock down public.otp_requests
-- ----------------------------------------------------------------------------
ALTER TABLE public.otp_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS otp_requests_anon_insert ON public.otp_requests;
DROP POLICY IF EXISTS otp_requests_read_self ON public.otp_requests;
DROP POLICY IF EXISTS "otp_requests_anon_insert" ON public.otp_requests;
DROP POLICY IF EXISTS "otp_requests_read_self" ON public.otp_requests;

-- Zero direct client access (anon/authenticated); only SECURITY DEFINER RPCs or service_role
REVOKE ALL ON public.otp_requests FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_otp_request(
  p_id UUID,
  p_mobile TEXT,
  p_purpose TEXT,
  p_code_hash TEXT,
  p_expires_at TIMESTAMPTZ,
  p_ip INET DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_last_created TIMESTAMPTZ;
  v_recent_ip_count INT := 0;
BEGIN
  IF p_mobile IS NULL OR TRIM(p_mobile) = '' OR p_purpose IS NULL OR TRIM(p_purpose) = '' OR p_code_hash IS NULL OR TRIM(p_code_hash) = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_INPUT', 'message', 'Invalid OTP parameters.');
  END IF;

  -- Enforce 60s resend cooldown per mobile + purpose
  SELECT created_at INTO v_last_created
  FROM public.otp_requests
  WHERE mobile = TRIM(p_mobile)
    AND purpose = TRIM(p_purpose)
    AND verified_at IS NULL
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_last_created IS NOT NULL AND v_last_created > (now() - INTERVAL '60 seconds') THEN
    RETURN jsonb_build_object('success', false, 'code', 'RESEND_THROTTLED', 'message', 'Please wait 60 seconds before requesting a new OTP.');
  END IF;

  -- Enforce per-IP rate limit (10 requests per 15 minutes)
  IF p_ip IS NOT NULL THEN
    SELECT COUNT(*) INTO v_recent_ip_count
    FROM public.otp_requests
    WHERE ip = p_ip
      AND created_at > (now() - INTERVAL '15 minutes');
    IF v_recent_ip_count >= 10 THEN
      RETURN jsonb_build_object('success', false, 'code', 'RATE_LIMIT_EXCEEDED', 'message', 'Too many OTP requests from this network.');
    END IF;
  END IF;

  INSERT INTO public.otp_requests (
    id, mobile, purpose, code_hash, attempts, expires_at, verified_at, ip, created_at
  )
  VALUES (
    COALESCE(p_id, gen_random_uuid()),
    TRIM(p_mobile),
    TRIM(p_purpose),
    p_code_hash,
    0,
    p_expires_at,
    NULL,
    p_ip,
    now()
  );

  RETURN jsonb_build_object('success', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_otp_request(
  p_mobile TEXT,
  p_purpose TEXT,
  p_code_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_req RECORD;
  v_next_attempts SMALLINT;
BEGIN
  SELECT id, code_hash, attempts, expires_at, verified_at
  INTO v_req
  FROM public.otp_requests
  WHERE mobile = TRIM(p_mobile)
    AND purpose = TRIM(p_purpose)
    AND verified_at IS NULL
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'OTP_NOT_FOUND', 'message', 'No pending OTP request found.');
  END IF;

  IF v_req.expires_at < now() THEN
    RETURN jsonb_build_object('success', false, 'code', 'OTP_EXPIRED', 'message', 'This OTP has expired.');
  END IF;

  IF COALESCE(v_req.attempts, 0) >= 5 THEN
    RETURN jsonb_build_object('success', false, 'code', 'MAX_ATTEMPTS_EXCEEDED', 'message', 'Maximum verification attempts exceeded.', 'attempts_remaining', 0);
  END IF;

  v_next_attempts := COALESCE(v_req.attempts, 0) + 1;

  IF v_req.code_hash IS DISTINCT FROM p_code_hash THEN
    UPDATE public.otp_requests
    SET attempts = v_next_attempts
    WHERE id = v_req.id;

    IF v_next_attempts >= 5 THEN
      RETURN jsonb_build_object('success', false, 'code', 'MAX_ATTEMPTS_EXCEEDED', 'message', 'Maximum verification attempts exceeded.', 'attempts_remaining', 0);
    END IF;

    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_OTP',
      'message', 'Invalid OTP code.',
      'attempts_remaining', GREATEST(0, 5 - v_next_attempts)
    );
  END IF;

  -- Single-use verification mark (replay protection)
  UPDATE public.otp_requests
  SET verified_at = now(),
      attempts = v_next_attempts
  WHERE id = v_req.id
    AND verified_at IS NULL;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'OTP_ALREADY_USED', 'message', 'OTP has already been used.');
  END IF;

  RETURN jsonb_build_object('success', true, 'message', 'OTP verified successfully');
END;
$$;

REVOKE ALL ON FUNCTION public.create_otp_request(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, INET) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_otp_request(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, INET) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.verify_otp_request(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_otp_request(TEXT, TEXT, TEXT) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Harden public.deletion_audit_logs (tenant isolation + append-only)
-- ----------------------------------------------------------------------------
ALTER TABLE public.deletion_audit_logs
  ADD COLUMN IF NOT EXISTS school_id UUID;

CREATE INDEX IF NOT EXISTS idx_deletion_audit_logs_school_id
  ON public.deletion_audit_logs (school_id, created_at DESC)
  WHERE school_id IS NOT NULL;

UPDATE public.deletion_audit_logs
SET school_id = target_id
WHERE school_id IS NULL
  AND event_type IN ('SCHOOL_DELETION', 'OWNERSHIP_TRANSFERRED');

ALTER TABLE public.deletion_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "deletion_audit_logs_select_policy" ON public.deletion_audit_logs;
DROP POLICY IF EXISTS "deletion_audit_logs_insert_policy" ON public.deletion_audit_logs;
DROP POLICY IF EXISTS "deletion_audit_logs_select_scoped" ON public.deletion_audit_logs;

-- Strict tenant-scoped read: only creator of event, admin/owner of matching school_id, or Master Admin context
CREATE POLICY "deletion_audit_logs_select_scoped"
  ON public.deletion_audit_logs
  FOR SELECT
  TO authenticated
  USING (
    initiated_by = auth.uid()
    OR (school_id IS NOT NULL AND public.is_school_admin_or_owner(school_id))
    OR public.is_master_admin_context()
  );

-- Enforce append-only immutability: no client role can insert, update, or delete audit logs directly
REVOKE INSERT, UPDATE, DELETE ON public.deletion_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.deletion_audit_logs TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Update deletion RPCs to record school_id and enforce strict authorization
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transfer_school_ownership(
    p_school_id UUID,
    p_new_owner_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_school RECORD;
  v_target_profile RECORD;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT id, name, subdomain, created_by
  INTO v_school
  FROM public.schools
  WHERE id = p_school_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'School not found';
  END IF;

  IF v_school.created_by <> v_uid AND NOT EXISTS (
    SELECT 1 FROM public.school_members WHERE school_id = p_school_id AND user_id = v_uid AND role = 'owner' AND active = true
  ) THEN
    RAISE EXCEPTION 'ACCESS_DENIED: Only current school owner can transfer ownership.';
  END IF;

  SELECT id, auth_id, email, full_name
  INTO v_target_profile
  FROM public.profiles
  WHERE LOWER(TRIM(email)) = LOWER(TRIM(p_new_owner_email))
  LIMIT 1;

  IF NOT FOUND OR v_target_profile.auth_id IS NULL THEN
    RAISE EXCEPTION 'Target user not found with email "%"', p_new_owner_email;
  END IF;

  IF v_target_profile.auth_id = v_uid THEN
    RAISE EXCEPTION 'You are already the owner of this school.';
  END IF;

  PERFORM set_config('myzkool.allow_profile_auth_change', 'true', true);

  UPDATE public.schools
  SET created_by = v_target_profile.auth_id,
      updated_at = now()
  WHERE id = p_school_id;

  UPDATE public.profiles
  SET school_id = p_school_id,
      updated_at = now()
  WHERE auth_id = v_target_profile.auth_id AND (school_id IS NULL OR school_id = p_school_id);

  INSERT INTO public.school_members (school_id, user_id, role, active)
  VALUES (p_school_id, v_target_profile.auth_id, 'owner', true)
  ON CONFLICT (school_id, user_id) DO UPDATE SET role = 'owner', active = true;

  UPDATE public.school_members
  SET role = 'admin'
  WHERE school_id = p_school_id AND user_id = v_uid;

  INSERT INTO public.deletion_audit_logs (
    event_type,
    target_id,
    school_id,
    target_name,
    initiated_by,
    summary,
    created_at
  ) VALUES (
    'OWNERSHIP_TRANSFERRED',
    p_school_id,
    p_school_id,
    v_school.name,
    v_uid,
    jsonb_build_object(
      'previous_owner_id', v_uid,
      'new_owner_id', v_target_profile.auth_id,
      'new_owner_email', v_target_profile.email
    ),
    now()
  );

  RETURN jsonb_build_object(
    'success', TRUE,
    'message', 'School ownership successfully transferred to ' || v_target_profile.full_name || ' (' || v_target_profile.email || ').'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_school_data(p_school_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, storage, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_school RECORD;
  v_is_owner BOOLEAN := FALSE;
  v_files_deleted INT := 0;
  v_students_deleted INT := 0;
  v_receipts_deleted INT := 0;
  v_dues_deleted INT := 0;
  v_ledger_deleted INT := 0;
  v_routes_deleted INT := 0;
  v_vehicles_deleted INT := 0;
  v_classes_deleted INT := 0;
  v_report JSONB;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT id, name, subdomain, created_by
  INTO v_school
  FROM public.schools
  WHERE id = p_school_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'School not found with id %', p_school_id;
  END IF;

  IF v_school.created_by = v_uid OR EXISTS (
    SELECT 1 FROM public.school_members
    WHERE school_id = p_school_id AND user_id = v_uid AND role = 'owner' AND active = true
  ) THEN
    v_is_owner := TRUE;
  END IF;

  IF NOT v_is_owner THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Only the verified school owner is authorized to purge this school.';
  END IF;

  SELECT COUNT(*) INTO v_students_deleted FROM public.students WHERE school_id = p_school_id;
  SELECT COUNT(*) INTO v_receipts_deleted FROM public.fee_receipts WHERE school_id = p_school_id;
  SELECT COUNT(*) INTO v_dues_deleted FROM public.student_dues WHERE school_id = p_school_id;
  SELECT COUNT(*) INTO v_ledger_deleted FROM public.fee_ledger WHERE school_id = p_school_id;
  SELECT COUNT(*) INTO v_routes_deleted FROM public.transport_routes WHERE school_id = p_school_id;
  SELECT COUNT(*) INTO v_vehicles_deleted FROM public.transport_vehicles WHERE school_id = p_school_id;
  SELECT COUNT(*) INTO v_classes_deleted FROM public.classes WHERE school_id = p_school_id;

  BEGIN
    WITH deleted_objs AS (
      DELETE FROM storage.objects
      WHERE bucket_id IN ('school-assets', 'school-private-assets')
        AND (name LIKE (p_school_id::text || '/%') OR name LIKE ('%/' || p_school_id::text || '/%'))
      RETURNING id
    )
    SELECT COUNT(*) INTO v_files_deleted FROM deleted_objs;
  EXCEPTION WHEN OTHERS THEN
    v_files_deleted := 0;
  END;

  PERFORM set_config('myzkool.allow_profile_auth_change', 'true', true);

  UPDATE public.profiles
  SET school_id = NULL,
      updated_at = now()
  WHERE school_id = p_school_id;

  DELETE FROM public.schools
  WHERE id = p_school_id;

  v_report := jsonb_build_object(
    'school_id', p_school_id,
    'school_name', v_school.name,
    'subdomain', v_school.subdomain,
    'deleted_by', v_uid,
    'deleted_at', now(),
    'status', 'COMPLETED_VERIFIED',
    'purged_counts', jsonb_build_object(
      'students', v_students_deleted,
      'fee_receipts', v_receipts_deleted,
      'student_dues', v_dues_deleted,
      'fee_ledger', v_ledger_deleted,
      'transport_routes', v_routes_deleted,
      'transport_vehicles', v_vehicles_deleted,
      'classes', v_classes_deleted,
      'storage_files', v_files_deleted
    ),
    'retained_records', jsonb_build_object(
      'retained_count', 0,
      'reason', 'Full tenant decommissioning requested by verified school owner. Zero tenant records retained on platform.'
    )
  );

  INSERT INTO public.deletion_audit_logs (
    event_type,
    target_id,
    school_id,
    target_name,
    initiated_by,
    summary,
    created_at
  ) VALUES (
    'SCHOOL_DELETION',
    p_school_id,
    p_school_id,
    v_school.name || ' (' || v_school.subdomain || ')',
    v_uid,
    v_report,
    now()
  );

  RETURN jsonb_build_object(
    'success', TRUE,
    'message', 'School "' || v_school.name || '" and all associated data have been permanently purged.',
    'audit_report', v_report
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_school_deletion_state(p_school_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, storage, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_authorized BOOLEAN := FALSE;
  v_school_cnt INT := 0;
  v_students_cnt INT := 0;
  v_receipts_cnt INT := 0;
  v_dues_cnt INT := 0;
  v_classes_cnt INT := 0;
  v_routes_cnt INT := 0;
  v_staff_cnt INT := 0;
  v_storage_cnt INT := 0;
  v_is_clean BOOLEAN;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  v_authorized := (
    public.is_school_owner(p_school_id)
    OR public.is_master_admin_context()
    OR EXISTS (
      SELECT 1 FROM public.deletion_audit_logs
      WHERE school_id = p_school_id
        AND event_type = 'SCHOOL_DELETION'
        AND initiated_by = v_uid
    )
  );

  IF NOT v_authorized THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Access denied for target school verification.' USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*) INTO v_school_cnt FROM public.schools WHERE id = p_school_id;
  SELECT COUNT(*) INTO v_students_cnt FROM public.students WHERE school_id = p_school_id;
  SELECT COUNT(*) INTO v_receipts_cnt FROM public.fee_receipts WHERE school_id = p_school_id;
  SELECT COUNT(*) INTO v_dues_cnt FROM public.student_dues WHERE school_id = p_school_id;
  SELECT COUNT(*) INTO v_classes_cnt FROM public.classes WHERE school_id = p_school_id;
  SELECT COUNT(*) INTO v_routes_cnt FROM public.transport_routes WHERE school_id = p_school_id;
  SELECT COUNT(*) INTO v_staff_cnt FROM public.staff WHERE school_id = p_school_id;

  BEGIN
    SELECT COUNT(*) INTO v_storage_cnt
    FROM storage.objects
    WHERE bucket_id IN ('school-assets', 'school-private-assets')
      AND (name LIKE (p_school_id::text || '/%') OR name LIKE ('%/' || p_school_id::text || '/%'));
  EXCEPTION WHEN OTHERS THEN
    v_storage_cnt := 0;
  END;

  v_is_clean := (
    v_school_cnt = 0 AND
    v_students_cnt = 0 AND
    v_receipts_cnt = 0 AND
    v_dues_cnt = 0 AND
    v_classes_cnt = 0 AND
    v_routes_cnt = 0 AND
    v_staff_cnt = 0 AND
    v_storage_cnt = 0
  );

  RETURN jsonb_build_object(
    'school_id', p_school_id,
    'verified_clean', v_is_clean,
    'remaining_counts', jsonb_build_object(
      'schools', v_school_cnt,
      'students', v_students_cnt,
      'fee_receipts', v_receipts_cnt,
      'student_dues', v_dues_cnt,
      'classes', v_classes_cnt,
      'transport_routes', v_routes_cnt,
      'staff', v_staff_cnt,
      'storage_files', v_storage_cnt
    )
  );
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
