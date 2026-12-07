-- ============================================================================
-- Migration: 20261207050000_phase_i0_v_corrective_hardening.sql
-- Phase I-0.V Corrective Hardening (ISS-003 & ISS-006)
--
-- Purpose:
--   1. Enforce strict captured-only payment entitlement at the PostgreSQL RPC
--      boundary (verify_and_activate_school_subscription rejects 'authorized'
--      or non-'captured' statuses).
--   2. Enforce at most ONE active school subscription per school_id across
--      concurrent serverless instances via pg_advisory_xact_lock + partial
--      unique index (deduplicating any legacy duplicate active rows cleanly to
--      'cancelled' while preserving billing history).
--   3. Harden distributed OTP abuse protection in create_otp_request() with
--      per-mobile 15-minute burst limits + per-IP limits + supporting indexes
--      so multi-instance serverless deployments remain protected.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Enforce at most ONE 'active' subscription per school_id without losing
--    historical billing rows
-- ----------------------------------------------------------------------------
WITH ranked_active AS (
  SELECT
    id,
    school_id,
    ROW_NUMBER() OVER (
      PARTITION BY school_id
      ORDER BY current_period_ends_at DESC NULLS LAST, updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
    ) AS rn
  FROM public.school_subscriptions
  WHERE status = 'active'
)
UPDATE public.school_subscriptions s
SET
  status = 'cancelled',
  metadata = COALESCE(s.metadata, '{}'::jsonb) || jsonb_build_object(
    'superseded_by_i0_v_dedup', true,
    'superseded_at', now()
  ),
  updated_at = now()
FROM ranked_active r
WHERE s.id = r.id
  AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_subscriptions_one_active_per_school
  ON public.school_subscriptions (school_id)
  WHERE status = 'active';

-- ----------------------------------------------------------------------------
-- 2. Harden _activate_school_subscription_internal with school-scoped
--    advisory transaction lock + active-row preference
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._activate_school_subscription_internal(
  p_payment_id UUID,
  p_gateway_payment_id TEXT,
  p_gateway_signature TEXT,
  p_payment_method TEXT DEFAULT 'card'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pay public.school_subscription_payments%ROWTYPE;
  v_plan RECORD;
  v_sub_id UUID;
  v_now TIMESTAMPTZ := now();
  v_period_end TIMESTAMPTZ;
  v_subtotal NUMERIC(10, 2);
  v_gst NUMERIC(10, 2);
  v_total NUMERIC(10, 2);
  v_norm_method TEXT;
  v_features JSONB;
BEGIN
  SELECT * INTO v_pay
  FROM public.school_subscription_payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment order record not found' USING ERRCODE = 'P0002';
  END IF;

  -- Serialize cold subscription inserts/updates per school across distributed instances
  PERFORM pg_advisory_xact_lock(hashtext('sub:' || v_pay.school_id::text));

  -- Idempotent return if already captured
  IF v_pay.status = 'captured' THEN
    RETURN jsonb_build_object(
      'already_processed', true,
      'payment_id', v_pay.id,
      'school_id', v_pay.school_id,
      'plan_slug', v_pay.plan_slug,
      'billing_cycle', v_pay.billing_cycle,
      'subscription_id', v_pay.subscription_id,
      'amount_paise', v_pay.amount_paise,
      'currency', v_pay.currency
    );
  END IF;

  SELECT id, slug, name, features INTO v_plan
  FROM public.subscription_plans
  WHERE slug = v_pay.plan_slug
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription plan "%" not found in catalog', v_pay.plan_slug USING ERRCODE = 'P0002';
  END IF;

  v_period_end := CASE v_pay.billing_cycle
    WHEN 'monthly' THEN v_now + INTERVAL '1 month'
    WHEN 'six_months' THEN v_now + INTERVAL '6 months'
    WHEN 'yearly' THEN v_now + INTERVAL '1 year'
    ELSE v_now + INTERVAL '1 month'
  END;

  v_total := ROUND((v_pay.amount_paise::numeric / 100.0), 2);
  v_gst := ROUND((v_pay.gst_paise::numeric / 100.0), 2);
  v_subtotal := GREATEST(0, ROUND(v_total - v_gst, 2));

  v_norm_method := CASE LOWER(COALESCE(p_payment_method, 'card'))
    WHEN 'upi' THEN 'upi'
    WHEN 'netbanking' THEN 'netbanking'
    WHEN 'card' THEN 'card'
    ELSE 'card'
  END;

  -- Prefer existing active or most recent subscription row under xact advisory lock
  SELECT id INTO v_sub_id
  FROM public.school_subscriptions
  WHERE school_id = v_pay.school_id
  ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF v_sub_id IS NOT NULL THEN
    UPDATE public.school_subscriptions
    SET
      plan_id = v_plan.id,
      billing_cycle = v_pay.billing_cycle,
      status = 'active',
      current_period_starts_at = v_now,
      current_period_ends_at = v_period_end,
      amount = v_subtotal,
      currency = v_pay.currency,
      gst_rate = 18.00,
      gst_amount = v_gst,
      total_amount = v_total,
      payment_method = v_norm_method,
      payment_status = 'paid',
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'razorpay_order_id', v_pay.gateway_order_id,
        'razorpay_payment_id', p_gateway_payment_id,
        'plan_slug', v_pay.plan_slug,
        'billing_cycle', v_pay.billing_cycle,
        'verified_at', v_now
      ),
      updated_at = v_now
    WHERE id = v_sub_id;
  ELSE
    INSERT INTO public.school_subscriptions (
      school_id,
      plan_id,
      billing_cycle,
      status,
      trial_starts_at,
      trial_ends_at,
      current_period_starts_at,
      current_period_ends_at,
      amount,
      currency,
      gst_rate,
      gst_amount,
      total_amount,
      payment_method,
      payment_status,
      metadata
    )
    VALUES (
      v_pay.school_id,
      v_plan.id,
      v_pay.billing_cycle,
      'active',
      v_now,
      v_now,
      v_now,
      v_period_end,
      v_subtotal,
      v_pay.currency,
      18.00,
      v_gst,
      v_total,
      v_norm_method,
      'paid',
      jsonb_build_object(
        'razorpay_order_id', v_pay.gateway_order_id,
        'razorpay_payment_id', p_gateway_payment_id,
        'plan_slug', v_pay.plan_slug,
        'billing_cycle', v_pay.billing_cycle,
        'verified_at', v_now
      )
    )
    RETURNING id INTO v_sub_id;
  END IF;

  UPDATE public.school_subscription_payments
  SET
    status = 'captured',
    gateway_payment_id = p_gateway_payment_id,
    gateway_signature = COALESCE(p_gateway_signature, gateway_signature),
    subscription_id = v_sub_id,
    verified_at = v_now,
    updated_at = v_now
  WHERE id = v_pay.id;

  IF to_regclass('public.school_plans') IS NOT NULL THEN
    v_features := CASE WHEN v_pay.plan_slug = 'pro'
      THEN '["students","fees","website","transport","academics","exams","hr"]'::jsonb
      ELSE '["students","fees","website"]'::jsonb
    END;
    INSERT INTO public.school_plans (school_id, plan_key, features, billing_status, valid_until)
    VALUES (v_pay.school_id, v_pay.plan_slug, v_features, 'active', v_period_end)
    ON CONFLICT (school_id) DO UPDATE
    SET plan_key = EXCLUDED.plan_key,
        features = EXCLUDED.features,
        billing_status = 'active',
        valid_until = EXCLUDED.valid_until;
  END IF;

  RETURN jsonb_build_object(
    'already_processed', false,
    'payment_id', v_pay.id,
    'school_id', v_pay.school_id,
    'plan_slug', v_pay.plan_slug,
    'billing_cycle', v_pay.billing_cycle,
    'subscription_id', v_sub_id,
    'amount_paise', v_pay.amount_paise,
    'currency', v_pay.currency,
    'current_period_starts_at', v_now,
    'current_period_ends_at', v_period_end
  );
END;
$$;

REVOKE ALL ON FUNCTION public._activate_school_subscription_internal(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Enforce captured-only verification at RPC boundary
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.verify_and_activate_school_subscription(UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.verify_and_activate_school_subscription(
  p_school_id UUID,
  p_gateway_order_id TEXT,
  p_gateway_payment_id TEXT,
  p_gateway_signature TEXT,
  p_verified_amount_paise BIGINT,
  p_verified_currency TEXT,
  p_payment_method TEXT DEFAULT 'card',
  p_verified_status TEXT DEFAULT 'captured'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_pay public.school_subscription_payments%ROWTYPE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_school_admin_or_owner(p_school_id) THEN
    RAISE EXCEPTION 'CROSS_TENANT_FORBIDDEN: Not authorized for target school' USING ERRCODE = '42501';
  END IF;

  IF LOWER(COALESCE(p_verified_status, '')) <> 'captured' THEN
    RAISE EXCEPTION 'PAYMENT_NOT_CAPTURED: Payment status "%" cannot activate entitlement', p_verified_status
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_pay
  FROM public.school_subscription_payments
  WHERE gateway_order_id = p_gateway_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order % not found in payment records', p_gateway_order_id USING ERRCODE = 'P0002';
  END IF;

  IF v_pay.school_id <> p_school_id THEN
    RAISE EXCEPTION 'CROSS_TENANT_FORBIDDEN: Order does not belong to authenticated school' USING ERRCODE = '42501';
  END IF;

  IF v_pay.amount_paise <> p_verified_amount_paise THEN
    RAISE EXCEPTION 'PAYMENT_TAMPERING: Paid amount (%) does not match order amount (%)', p_verified_amount_paise, v_pay.amount_paise
      USING ERRCODE = '22023';
  END IF;

  IF UPPER(COALESCE(v_pay.currency, 'INR')) <> UPPER(COALESCE(p_verified_currency, 'INR')) THEN
    RAISE EXCEPTION 'PAYMENT_TAMPERING: Currency mismatch' USING ERRCODE = '22023';
  END IF;

  RETURN public._activate_school_subscription_internal(
    v_pay.id,
    p_gateway_payment_id,
    p_gateway_signature,
    p_payment_method
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_and_activate_school_subscription(UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_and_activate_school_subscription(UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Distributed OTP Abuse Protection (indexes + per-mobile burst limit)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_otp_requests_ip_created
  ON public.otp_requests (ip, created_at DESC)
  WHERE ip IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_otp_requests_mobile_created
  ON public.otp_requests (mobile, created_at DESC);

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
  v_recent_mobile_count INT := 0;
  v_norm_mobile TEXT;
  v_norm_purpose TEXT;
BEGIN
  v_norm_mobile := TRIM(COALESCE(p_mobile, ''));
  v_norm_purpose := TRIM(COALESCE(p_purpose, ''));

  IF v_norm_mobile = '' OR v_norm_purpose = '' OR p_code_hash IS NULL OR TRIM(p_code_hash) = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_INPUT', 'message', 'Invalid OTP parameters.');
  END IF;

  -- Serialize OTP issuance per mobile across concurrent serverless workers
  PERFORM pg_advisory_xact_lock(hashtext('otp:' || v_norm_mobile));

  -- 1. Enforce 60s resend cooldown per mobile + purpose
  SELECT created_at INTO v_last_created
  FROM public.otp_requests
  WHERE mobile = v_norm_mobile
    AND purpose = v_norm_purpose
    AND verified_at IS NULL
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_last_created IS NOT NULL AND v_last_created > (now() - INTERVAL '60 seconds') THEN
    RETURN jsonb_build_object('success', false, 'code', 'RESEND_THROTTLED', 'message', 'Please wait 60 seconds before requesting a new OTP.');
  END IF;

  -- 2. Enforce per-mobile burst limit (5 requests per 15 minutes across all purposes/IPs)
  SELECT COUNT(*) INTO v_recent_mobile_count
  FROM public.otp_requests
  WHERE mobile = v_norm_mobile
    AND created_at > (now() - INTERVAL '15 minutes');

  IF v_recent_mobile_count >= 5 THEN
    RETURN jsonb_build_object('success', false, 'code', 'RATE_LIMIT_EXCEEDED', 'message', 'Too many OTP requests for this mobile number.');
  END IF;

  -- 3. Enforce per-IP rate limit (10 requests per 15 minutes)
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
    v_norm_mobile,
    v_norm_purpose,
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

REVOKE ALL ON FUNCTION public.create_otp_request(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, INET) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_otp_request(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, INET) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
