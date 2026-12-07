-- ============================================================================
-- Migration: 20261207040000_phase_i0_billing_persistence_and_integrity.sql
-- Phase I-0 (ISS-003): Razorpay Payment Persistence, Webhook Idempotency &
-- Subscription Financial Integrity
--
-- Purpose:
--   1. Create public.razorpay_webhook_events to persist processed webhook event
--      IDs and enforce strict idempotency & out-of-order event safety.
--   2. Harden RLS on public.school_subscription_payments and
--      public.school_subscriptions so authenticated school users cannot forge
--      captured payment rows or active paid subscriptions directly via PostgREST.
--   3. Provide transactional SECURITY DEFINER RPCs:
--      - create_school_subscription_order(...)
--      - verify_and_activate_school_subscription(...)
--      - process_razorpay_webhook_event(...) [service_role only]
--   4. Keep platform subscription billing strictly isolated from student fee
--      accounting (online_payment_orders / fee_receipts / fee_ledger).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Webhook event idempotency table (service_role / privileged RPC only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.razorpay_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  gateway_order_id TEXT,
  gateway_payment_id TEXT,
  school_id UUID REFERENCES public.schools(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'processed' CHECK (status IN ('processed', 'ignored', 'failed')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_razorpay_webhook_events_order
  ON public.razorpay_webhook_events (gateway_order_id)
  WHERE gateway_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_razorpay_webhook_events_processed_at
  ON public.razorpay_webhook_events (processed_at DESC);

ALTER TABLE public.razorpay_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.razorpay_webhook_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.razorpay_webhook_events TO service_role;

-- ----------------------------------------------------------------------------
-- 2. Harden school_subscription_payments constraints & RLS
-- ----------------------------------------------------------------------------
ALTER TABLE public.school_subscription_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School Admins can view own subscription payments" ON public.school_subscription_payments;
CREATE POLICY "School Admins can view own subscription payments"
  ON public.school_subscription_payments
  FOR SELECT
  TO authenticated
  USING (
    public.is_school_admin_or_owner(school_id)
    OR public.is_master_admin_context()
  );

DROP POLICY IF EXISTS "School Admins can insert subscription payments" ON public.school_subscription_payments;
DROP POLICY IF EXISTS "platform_admins_select_payments" ON public.school_subscription_payments;
CREATE POLICY "platform_admins_select_payments"
  ON public.school_subscription_payments
  FOR SELECT
  TO authenticated
  USING (public.is_master_admin_context());

-- Prevent direct client tampering with payment status/captured rows
REVOKE INSERT, UPDATE, DELETE ON public.school_subscription_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.school_subscription_payments TO authenticated;
GRANT ALL ON public.school_subscription_payments TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Harden school_subscriptions RLS (preserve 14-day free trial onboarding;
--    block self-service paid 'active'/'paid' writes via PostgREST)
-- ----------------------------------------------------------------------------
ALTER TABLE public.school_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "School members can view own school subscriptions" ON public.school_subscriptions;
CREATE POLICY "School members can view own school subscriptions"
  ON public.school_subscriptions
  FOR SELECT
  TO authenticated
  USING (
    school_id IN (SELECT public.my_school_ids())
    OR public.is_master_admin_context()
  );

DROP POLICY IF EXISTS "School Admins can manage own school subscriptions" ON public.school_subscriptions;
DROP POLICY IF EXISTS "School Admins can start trial subscription" ON public.school_subscriptions;
DROP POLICY IF EXISTS "School Admins can update trial subscription" ON public.school_subscriptions;
DROP POLICY IF EXISTS "platform_admins_manage_subscriptions" ON public.school_subscriptions;

-- Allow school owner/admin to create or update ONLY un-paid trial records during onboarding
CREATE POLICY "School Admins can start trial subscription"
  ON public.school_subscriptions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_school_admin_or_owner(school_id)
    AND status = 'trialing'
    AND payment_status = 'trial'
    AND amount = 0
    AND total_amount = 0
  );

CREATE POLICY "School Admins can update trial subscription"
  ON public.school_subscriptions
  FOR UPDATE
  TO authenticated
  USING (
    public.is_school_admin_or_owner(school_id)
    AND status = 'trialing'
    AND payment_status = 'trial'
  )
  WITH CHECK (
    public.is_school_admin_or_owner(school_id)
    AND status = 'trialing'
    AND payment_status = 'trial'
    AND amount = 0
    AND total_amount = 0
  );

CREATE POLICY "platform_admins_manage_subscriptions"
  ON public.school_subscriptions
  FOR ALL
  TO authenticated
  USING (public.is_master_admin_context())
  WITH CHECK (public.is_master_admin_context());

-- ----------------------------------------------------------------------------
-- 4. Atomic Order Persistence RPC (authenticated school admin/owner)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_school_subscription_order(
  p_school_id UUID,
  p_plan_slug TEXT,
  p_billing_cycle TEXT,
  p_amount_paise BIGINT,
  p_gst_paise BIGINT,
  p_currency TEXT,
  p_gateway_order_id TEXT,
  p_receipt TEXT,
  p_notes JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID;
  v_row public.school_subscription_payments%ROWTYPE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_school_admin_or_owner(p_school_id) THEN
    RAISE EXCEPTION 'CROSS_TENANT_FORBIDDEN: Not authorized to create subscription orders for this school'
      USING ERRCODE = '42501';
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise < 100 THEN
    RAISE EXCEPTION 'Invalid order amount' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.school_subscription_payments (
    school_id,
    user_id,
    plan_slug,
    billing_cycle,
    amount_paise,
    gst_paise,
    currency,
    gateway,
    gateway_order_id,
    status,
    receipt,
    notes
  )
  VALUES (
    p_school_id,
    v_uid,
    LOWER(TRIM(p_plan_slug)),
    LOWER(TRIM(p_billing_cycle)),
    p_amount_paise,
    GREATEST(0, COALESCE(p_gst_paise, 0)),
    UPPER(COALESCE(NULLIF(TRIM(p_currency), ''), 'INR')),
    'razorpay',
    p_gateway_order_id,
    'created',
    p_receipt,
    COALESCE(p_notes, '{}'::jsonb)
  )
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.create_school_subscription_order(UUID, TEXT, TEXT, BIGINT, BIGINT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_school_subscription_order(UUID, TEXT, TEXT, BIGINT, BIGINT, TEXT, TEXT, TEXT, JSONB) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Shared Internal Activation Helper (called by verify RPC & webhook RPC)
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

  -- Lock latest school subscription row (school_subscriptions has no unique school_id constraint)
  SELECT id INTO v_sub_id
  FROM public.school_subscriptions
  WHERE school_id = v_pay.school_id
  ORDER BY created_at DESC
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

  -- Keep legacy school_plans / subscriptions synced if present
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
-- 6. Authenticated Subscription Verification & Activation RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_and_activate_school_subscription(
  p_school_id UUID,
  p_gateway_order_id TEXT,
  p_gateway_payment_id TEXT,
  p_gateway_signature TEXT,
  p_verified_amount_paise BIGINT,
  p_verified_currency TEXT,
  p_payment_method TEXT DEFAULT 'card'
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

REVOKE ALL ON FUNCTION public.verify_and_activate_school_subscription(UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_and_activate_school_subscription(UUID, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Service-Role Idempotent Webhook Processor RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_razorpay_webhook_event(
  p_event_id TEXT,
  p_event_type TEXT,
  p_gateway_order_id TEXT,
  p_gateway_payment_id TEXT,
  p_amount_paise BIGINT,
  p_currency TEXT,
  p_payment_method TEXT,
  p_error_description TEXT,
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inserted_id TEXT;
  v_pay public.school_subscription_payments%ROWTYPE;
  v_activation JSONB;
BEGIN
  IF p_event_id IS NULL OR TRIM(p_event_id) = '' THEN
    RAISE EXCEPTION 'Webhook event_id is required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.razorpay_webhook_events (
    event_id, event_type, gateway_order_id, gateway_payment_id, status, payload
  )
  VALUES (
    TRIM(p_event_id),
    p_event_type,
    p_gateway_order_id,
    p_gateway_payment_id,
    'processed',
    COALESCE(p_payload, '{}'::jsonb)
  )
  ON CONFLICT (event_id) DO NOTHING
  RETURNING event_id INTO v_inserted_id;

  IF v_inserted_id IS NULL THEN
    RETURN jsonb_build_object('status', 'ok', 'duplicate', true, 'event_id', p_event_id);
  END IF;

  IF p_gateway_order_id IS NULL OR TRIM(p_gateway_order_id) = '' THEN
    UPDATE public.razorpay_webhook_events
    SET status = 'ignored', error_message = 'Missing gateway_order_id'
    WHERE event_id = v_inserted_id;
    RETURN jsonb_build_object('status', 'ok', 'duplicate', false, 'ignored', true);
  END IF;

  SELECT * INTO v_pay
  FROM public.school_subscription_payments
  WHERE gateway_order_id = p_gateway_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.razorpay_webhook_events
    SET status = 'ignored', error_message = 'Order not found in school_subscription_payments'
    WHERE event_id = v_inserted_id;
    RETURN jsonb_build_object('status', 'ok', 'duplicate', false, 'ignored', true);
  END IF;

  UPDATE public.razorpay_webhook_events
  SET school_id = v_pay.school_id
  WHERE event_id = v_inserted_id;

  IF p_event_type IN ('payment.captured', 'order.paid') THEN
    IF p_amount_paise IS NOT NULL AND v_pay.amount_paise <> p_amount_paise THEN
      UPDATE public.razorpay_webhook_events
      SET status = 'failed', error_message = 'Amount mismatch'
      WHERE event_id = v_inserted_id;
      RAISE EXCEPTION 'Webhook amount mismatch: expected %, got %', v_pay.amount_paise, p_amount_paise;
    END IF;

    IF p_currency IS NOT NULL AND UPPER(v_pay.currency) <> UPPER(p_currency) THEN
      UPDATE public.razorpay_webhook_events
      SET status = 'failed', error_message = 'Currency mismatch'
      WHERE event_id = v_inserted_id;
      RAISE EXCEPTION 'Webhook currency mismatch';
    END IF;

    v_activation := public._activate_school_subscription_internal(
      v_pay.id,
      p_gateway_payment_id,
      NULL,
      p_payment_method
    );

    RETURN jsonb_build_object(
      'status', 'ok',
      'duplicate', false,
      'activation', v_activation
    );
  ELSIF p_event_type = 'payment.authorized' THEN
    -- Out-of-order guard: never downgrade already captured payment
    UPDATE public.school_subscription_payments
    SET status = 'authorised',
        gateway_payment_id = COALESCE(gateway_payment_id, p_gateway_payment_id),
        updated_at = now()
    WHERE id = v_pay.id
      AND status = 'created';
  ELSIF p_event_type = 'payment.failed' THEN
    -- Out-of-order guard: never overwrite captured/authorised payment with late failed webhook
    UPDATE public.school_subscription_payments
    SET status = 'failed',
        error_description = p_error_description,
        updated_at = now()
    WHERE id = v_pay.id
      AND status = 'created';
  END IF;

  RETURN jsonb_build_object('status', 'ok', 'duplicate', false, 'event_type', p_event_type);
END;
$$;

REVOKE ALL ON FUNCTION public.process_razorpay_webhook_event(TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_razorpay_webhook_event(TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
