-- ============================================================================
-- Phase I-0.V-F Migration: Authoritative Server-Side Online Fee Reconciliation
--                         and Online Payment Table RLS Lockdown
-- Migration: 20261207060000_phase_i0_v_f_fee_reconciliation_and_rls.sql
--
-- Objectives (Phase I-0.V-F Stage G):
--   1. Lock down RLS on online_payment_orders, online_payment_order_students,
--      online_payment_order_dues, and gateway_webhook_events so browser/anon/
--      authenticated clients can NEVER directly INSERT, UPDATE, or DELETE orders
--      or forge payment capture states.
--   2. Provide service-role-only RPCs:
--      - prepare_online_fee_order_quote(...)  (server recomputes due balances)
--      - create_verified_online_fee_order(...) (persists verified fee order)
--      - reconcile_online_fee_payment(...)     (idempotent server-side capture
--        that generates official fee_receipts via collect_fees, handles
--        simultaneous counter-settled dues via fee_credits advance + alerts,
--        and updates online_payment_orders)
--   3. Extend process_razorpay_webhook_event(...) so payment.captured /
--      order.paid / payment.authorized / payment.failed webhooks reconcile both
--      school_subscription_payments AND online_payment_orders idempotently.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Lock Down Online Payment & Webhook Tables (No Direct Client Writes)
-- ----------------------------------------------------------------------------
ALTER TABLE public.online_payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.online_payment_order_students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.online_payment_order_dues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gateway_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "online_payment_orders_school" ON public.online_payment_orders;
DROP POLICY IF EXISTS "online_payment_orders_finance_read" ON public.online_payment_orders;
CREATE POLICY "online_payment_orders_finance_read"
  ON public.online_payment_orders
  FOR SELECT TO authenticated
  USING (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "tenant_order_students" ON public.online_payment_order_students;
DROP POLICY IF EXISTS "online_payment_order_students_finance_read" ON public.online_payment_order_students;
CREATE POLICY "online_payment_order_students_finance_read"
  ON public.online_payment_order_students
  FOR SELECT TO authenticated
  USING (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "tenant_order_dues" ON public.online_payment_order_dues;
DROP POLICY IF EXISTS "online_payment_order_dues_finance_read" ON public.online_payment_order_dues;
CREATE POLICY "online_payment_order_dues_finance_read"
  ON public.online_payment_order_dues
  FOR SELECT TO authenticated
  USING (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "gateway_webhook_events_school" ON public.gateway_webhook_events;
DROP POLICY IF EXISTS "gateway_webhook_events_admin_read" ON public.gateway_webhook_events;
CREATE POLICY "gateway_webhook_events_admin_read"
  ON public.gateway_webhook_events
  FOR SELECT TO authenticated
  USING (public.is_school_admin(school_id));

REVOKE INSERT, UPDATE, DELETE ON public.online_payment_orders FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.online_payment_order_students FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.online_payment_order_dues FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.gateway_webhook_events FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Service-Role RPC: prepare_online_fee_order_quote
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prepare_online_fee_order_quote(
  p_session_token TEXT,
  p_due_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session RECORD;
  v_due RECORD;
  v_due_ids UUID[];
  v_student_ids UUID[] := ARRAY[]::UUID[];
  v_requested_count INT;
  v_matched_count INT := 0;
  v_amount_paise BIGINT := 0;
  v_convenience_fee_paise BIGINT := 0;
  v_fee_percent NUMERIC := 0;
  v_who_bears TEXT := 'school';
  v_gateway TEXT := 'razorpay';
  v_key_id TEXT := NULL;
  v_payer_phone TEXT := NULL;
  v_payment_group_id UUID := NULL;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: service_role required for prepare_online_fee_order_quote'
      USING ERRCODE = '42501';
  END IF;

  IF p_session_token IS NULL OR TRIM(p_session_token) = '' THEN
    RAISE EXCEPTION 'Parent session token is required' USING ERRCODE = '22023';
  END IF;

  SELECT ARRAY(SELECT DISTINCT unnest(COALESCE(p_due_ids, ARRAY[]::UUID[]))) INTO v_due_ids;
  v_requested_count := COALESCE(array_length(v_due_ids, 1), 0);
  IF v_requested_count = 0 THEN
    RAISE EXCEPTION 'At least one student due must be selected' USING ERRCODE = '22023';
  END IF;

  SELECT
    s.id AS session_id,
    s.verified,
    s.session_expires_at,
    t.id AS token_id,
    t.school_id,
    t.parent_id,
    t.expires_at AS token_expires_at
  INTO v_session
  FROM public.parent_pay_sessions s
  JOIN public.parent_pay_tokens t ON t.id = s.token_id
  WHERE s.session_token = TRIM(p_session_token)
  LIMIT 1;

  IF NOT FOUND OR NOT COALESCE(v_session.verified, false) THEN
    RAISE EXCEPTION 'Invalid or unverified parent payment session' USING ERRCODE = '42501';
  END IF;

  IF v_session.session_expires_at IS NULL OR v_session.session_expires_at < now() THEN
    RAISE EXCEPTION 'Parent payment session has expired' USING ERRCODE = '42501';
  END IF;

  IF v_session.token_expires_at IS NOT NULL AND v_session.token_expires_at < now() THEN
    RAISE EXCEPTION 'Parent payment token has expired' USING ERRCODE = '42501';
  END IF;

  SELECT phone INTO v_payer_phone
  FROM public.parents
  WHERE id = v_session.parent_id
    AND school_id = v_session.school_id
  LIMIT 1;

  FOR v_due IN
    SELECT
      sd.id,
      sd.student_id,
      sd.school_id,
      sd.status,
      GREATEST(sd.net_paise - sd.paid_paise, 0) AS rem_balance_paise
    FROM public.student_dues sd
    WHERE sd.id = ANY(v_due_ids)
      AND sd.school_id = v_session.school_id
    ORDER BY sd.id
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM public.student_parents sp
      WHERE sp.school_id = v_session.school_id
        AND sp.parent_id = v_session.parent_id
        AND sp.student_id = v_due.student_id
    ) THEN
      RAISE EXCEPTION 'Unauthorized due selection % for parent %', v_due.id, v_session.parent_id
        USING ERRCODE = '42501';
    END IF;

    IF v_due.status NOT IN ('pending', 'partial') OR v_due.rem_balance_paise <= 0 THEN
      RAISE EXCEPTION 'Due % is already settled or not payable (status=%)', v_due.id, v_due.status
        USING ERRCODE = '22023';
    END IF;

    v_matched_count := v_matched_count + 1;
    v_amount_paise := v_amount_paise + v_due.rem_balance_paise;
    IF NOT (v_due.student_id = ANY(v_student_ids)) THEN
      v_student_ids := array_append(v_student_ids, v_due.student_id);
    END IF;
  END LOOP;

  IF v_matched_count <> v_requested_count OR v_amount_paise <= 0 THEN
    RAISE EXCEPTION 'One or more selected dues were not found or belong to another tenant'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    gateway,
    key_id,
    who_bears_charges,
    convenience_fee_percent
  INTO
    v_gateway,
    v_key_id,
    v_who_bears,
    v_fee_percent
  FROM public.school_gateway_credentials
  WHERE school_id = v_session.school_id
    AND is_active = true
  ORDER BY (gateway = 'razorpay') DESC, created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    SELECT COALESCE(gateway_fee_bearer, 'school') INTO v_who_bears
    FROM public.fee_settings
    WHERE school_id = v_session.school_id;
    v_gateway := 'razorpay';
    v_fee_percent := 0;
  END IF;

  IF COALESCE(v_who_bears, 'school') = 'parent' AND COALESCE(v_fee_percent, 0) > 0 THEN
    v_convenience_fee_paise := ROUND((v_amount_paise * v_fee_percent) / 100.0)::BIGINT;
  END IF;

  IF COALESCE(array_length(v_student_ids, 1), 0) > 1 THEN
    v_payment_group_id := gen_random_uuid();
  END IF;

  RETURN jsonb_build_object(
    'school_id', v_session.school_id,
    'parent_id', v_session.parent_id,
    'payer_phone', v_payer_phone,
    'student_ids', to_jsonb(v_student_ids),
    'due_ids', to_jsonb(v_due_ids),
    'amount_paise', v_amount_paise,
    'convenience_fee_paise', v_convenience_fee_paise,
    'total_paise', v_amount_paise + v_convenience_fee_paise,
    'currency', 'INR',
    'payment_group_id', v_payment_group_id,
    'gateway', COALESCE(v_gateway, 'razorpay'),
    'key_id', v_key_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_online_fee_order_quote(TEXT, UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_online_fee_order_quote(TEXT, UUID[]) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Service-Role RPC: create_verified_online_fee_order
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_verified_online_fee_order(
  p_school_id UUID,
  p_parent_id UUID,
  p_student_ids UUID[],
  p_due_ids UUID[],
  p_amount_paise BIGINT,
  p_convenience_fee_paise BIGINT,
  p_currency TEXT,
  p_gateway TEXT,
  p_gateway_order_id TEXT,
  p_payment_group_id UUID DEFAULT NULL,
  p_payer_phone TEXT DEFAULT NULL,
  p_expires_at TIMESTAMPTZ DEFAULT (now() + interval '30 minutes')
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.online_payment_orders%ROWTYPE;
  v_sid UUID;
  v_did UUID;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: service_role required for create_verified_online_fee_order'
      USING ERRCODE = '42501';
  END IF;

  IF p_gateway_order_id IS NULL OR TRIM(p_gateway_order_id) = '' THEN
    RAISE EXCEPTION 'gateway_order_id is required' USING ERRCODE = '22023';
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'amount_paise must be positive' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.online_payment_orders (
    school_id,
    parent_id,
    student_ids,
    due_ids,
    amount_paise,
    convenience_fee_paise,
    currency,
    gateway,
    gateway_order_id,
    status,
    payment_group_id,
    payer_phone,
    expires_at
  )
  VALUES (
    p_school_id,
    p_parent_id,
    p_student_ids,
    p_due_ids,
    p_amount_paise,
    COALESCE(p_convenience_fee_paise, 0),
    UPPER(COALESCE(p_currency, 'INR')),
    COALESCE(NULLIF(TRIM(p_gateway), ''), 'razorpay'),
    TRIM(p_gateway_order_id),
    'created',
    p_payment_group_id,
    p_payer_phone,
    COALESCE(p_expires_at, now() + interval '30 minutes')
  )
  ON CONFLICT (gateway, gateway_order_id) DO UPDATE
    SET updated_at = now()
  RETURNING * INTO v_order;

  IF p_student_ids IS NOT NULL THEN
    FOREACH v_sid IN ARRAY p_student_ids LOOP
      INSERT INTO public.online_payment_order_students (school_id, order_id, student_id)
      VALUES (p_school_id, v_order.id, v_sid)
      ON CONFLICT (school_id, order_id, student_id) DO NOTHING;
    END LOOP;
  END IF;

  IF p_due_ids IS NOT NULL THEN
    FOREACH v_did IN ARRAY p_due_ids LOOP
      INSERT INTO public.online_payment_order_dues (school_id, order_id, due_id)
      VALUES (p_school_id, v_order.id, v_did)
      ON CONFLICT (school_id, order_id, due_id) DO NOTHING;
    END LOOP;
  END IF;

  RETURN to_jsonb(v_order);
END;
$$;

REVOKE ALL ON FUNCTION public.create_verified_online_fee_order(
  UUID, UUID, UUID[], UUID[], BIGINT, BIGINT, TEXT, TEXT, TEXT, UUID, TEXT, TIMESTAMPTZ
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_verified_online_fee_order(
  UUID, UUID, UUID[], UUID[], BIGINT, BIGINT, TEXT, TEXT, TEXT, UUID, TEXT, TIMESTAMPTZ
) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Service-Role RPC: reconcile_online_fee_payment (Authoritative Capture)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reconcile_online_fee_payment(
  p_gateway_order_id TEXT,
  p_gateway_payment_id TEXT,
  p_gateway_signature TEXT DEFAULT NULL,
  p_verified_amount_paise BIGINT DEFAULT NULL,
  p_verified_currency TEXT DEFAULT 'INR',
  p_payment_method TEXT DEFAULT 'online',
  p_verified_status TEXT DEFAULT 'captured'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.online_payment_orders%ROWTYPE;
  v_expected_total_paise BIGINT;
  v_prefix TEXT := 'MZ';
  v_mode TEXT;
  v_due RECORD;
  v_rem BIGINT;
  v_budget BIGINT;
  v_alloc BIGINT;
  v_planned JSONB := '[]'::jsonb;
  v_group RECORD;
  v_collect_res JSONB;
  v_receipt_ids UUID[] := ARRAY[]::UUID[];
  v_receipt_nos TEXT[] := ARRAY[]::TEXT[];
  v_advance_credit_ids UUID[] := ARRAY[]::UUID[];
  v_target_student_id UUID;
  v_target_year_id UUID;
  v_credit_id UUID;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Forbidden: service_role required for reconcile_online_fee_payment'
      USING ERRCODE = '42501';
  END IF;

  IF LOWER(COALESCE(p_verified_status, '')) <> 'captured' THEN
    RAISE EXCEPTION 'Cannot reconcile online fee payment with non-captured status: %', p_verified_status
      USING ERRCODE = '22023';
  END IF;

  IF p_gateway_order_id IS NULL OR TRIM(p_gateway_order_id) = ''
     OR p_gateway_payment_id IS NULL OR TRIM(p_gateway_payment_id) = '' THEN
    RAISE EXCEPTION 'gateway_order_id and gateway_payment_id are required'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order
  FROM public.online_payment_orders
  WHERE gateway_order_id = TRIM(p_gateway_order_id)
  ORDER BY (gateway = 'razorpay') DESC, created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Online payment order % not found', p_gateway_order_id
      USING ERRCODE = 'P0002';
  END IF;

  -- Idempotency: return prior receipts/credits without double-collecting
  IF v_order.status = 'captured' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'already_processed', true,
      'order_id', v_order.id,
      'gateway_order_id', v_order.gateway_order_id,
      'school_id', v_order.school_id,
      'receipt_ids', COALESCE(to_jsonb(v_order.receipt_ids), '[]'::jsonb),
      'advance_credit_ids', COALESCE(to_jsonb(v_order.advance_credit_ids), '[]'::jsonb)
    );
  END IF;

  v_expected_total_paise := v_order.amount_paise + COALESCE(v_order.convenience_fee_paise, 0);

  IF p_verified_amount_paise IS NULL OR p_verified_amount_paise <> v_expected_total_paise THEN
    RAISE EXCEPTION 'Payment amount mismatch: expected %, got %', v_expected_total_paise, p_verified_amount_paise
      USING ERRCODE = '22023';
  END IF;

  IF UPPER(COALESCE(v_order.currency, 'INR')) <> UPPER(COALESCE(p_verified_currency, 'INR')) THEN
    RAISE EXCEPTION 'Payment currency mismatch: expected %, got %', v_order.currency, p_verified_currency
      USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(NULLIF(TRIM(receipt_prefix), ''), 'MZ')
  INTO v_prefix
  FROM public.fee_settings
  WHERE school_id = v_order.school_id;
  v_prefix := COALESCE(v_prefix, 'MZ');

  -- Normalize gateway method to allowed fee_payments.mode CHECK values
  v_mode := CASE
    WHEN LOWER(COALESCE(p_payment_method, '')) IN ('upi', 'card') THEN LOWER(p_payment_method)
    ELSE 'online'
  END;

  v_budget := v_order.amount_paise;

  -- Lock dues in deterministic UUID order to prevent deadlocks
  FOR v_due IN
    SELECT
      sd.id,
      sd.student_id,
      sd.academic_year_id,
      sd.status,
      GREATEST(sd.net_paise - sd.paid_paise, 0) AS rem_paise,
      ay.label AS year_label
    FROM public.student_dues sd
    LEFT JOIN public.academic_years ay ON ay.id = sd.academic_year_id
    WHERE sd.id = ANY(v_order.due_ids)
      AND sd.school_id = v_order.school_id
    ORDER BY sd.id
    FOR UPDATE OF sd
  LOOP
    IF v_target_student_id IS NULL THEN
      v_target_student_id := v_due.student_id;
      v_target_year_id := v_due.academic_year_id;
    END IF;

    IF v_due.status IN ('pending', 'partial') AND v_due.rem_paise > 0 AND v_budget > 0 THEN
      v_alloc := LEAST(v_due.rem_paise, v_budget);
      v_budget := v_budget - v_alloc;
      v_planned := v_planned || jsonb_build_array(
        jsonb_build_object(
          'due_id', v_due.id,
          'student_id', v_due.student_id,
          'academic_year_id', v_due.academic_year_id,
          'year_label', COALESCE(NULLIF(TRIM(v_due.year_label), ''), '2025-2026'),
          'amount_paise', v_alloc
        )
      );
    END IF;
  END LOOP;

  -- Call authoritative collect_fees RPC per (student_id, academic_year_id) group
  FOR v_group IN
    SELECT
      (elem->>'student_id')::UUID AS student_id,
      (elem->>'academic_year_id')::UUID AS academic_year_id,
      MAX(elem->>'year_label') AS year_label,
      SUM((elem->>'amount_paise')::BIGINT)::BIGINT AS total_group_paise,
      jsonb_agg(
        jsonb_build_object(
          'due_id', elem->>'due_id',
          'amount_paise', (elem->>'amount_paise')::BIGINT
        )
        ORDER BY elem->>'due_id'
      ) AS allocations
    FROM jsonb_array_elements(v_planned) AS elem
    GROUP BY (elem->>'student_id')::UUID, (elem->>'academic_year_id')::UUID
    ORDER BY (elem->>'student_id')::UUID, (elem->>'academic_year_id')::UUID
  LOOP
    v_collect_res := public.collect_fees(
      v_order.school_id,
      v_group.student_id,
      v_group.academic_year_id,
      CURRENT_DATE,
      v_group.total_group_paise,
      'online',
      v_order.payment_group_id,
      NULL,
      format('Online Payment via %s (%s)', UPPER(COALESCE(v_order.gateway, 'razorpay')), v_order.gateway_order_id),
      format('online_%s_%s_%s', v_order.gateway_order_id, v_group.student_id, v_group.academic_year_id),
      v_prefix,
      v_group.year_label,
      v_group.allocations,
      jsonb_build_array(
        jsonb_build_object(
          'mode', v_mode,
          'amount_paise', v_group.total_group_paise,
          'reference_no', p_gateway_payment_id,
          'gateway_order_id', v_order.gateway_order_id,
          'gateway_payment_id', p_gateway_payment_id
        )
      ),
      0
    );

    IF (v_collect_res->>'receipt_id') IS NOT NULL THEN
      v_receipt_ids := array_append(v_receipt_ids, (v_collect_res->>'receipt_id')::UUID);
    END IF;
    IF (v_collect_res->>'receipt_no') IS NOT NULL THEN
      v_receipt_nos := array_append(v_receipt_nos, v_collect_res->>'receipt_no');
    END IF;
  END LOOP;

  -- Fallback if any or all dues were concurrently settled at the counter
  IF v_budget > 0 THEN
    IF v_target_student_id IS NULL AND COALESCE(array_length(v_order.student_ids, 1), 0) > 0 THEN
      v_target_student_id := v_order.student_ids[1];
    END IF;

    IF v_target_year_id IS NULL THEN
      SELECT id INTO v_target_year_id
      FROM public.academic_years
      WHERE school_id = v_order.school_id
      ORDER BY is_current DESC, start_year DESC
      LIMIT 1;
    END IF;

    IF v_target_student_id IS NOT NULL AND v_target_year_id IS NOT NULL THEN
      INSERT INTO public.fee_credits (
        school_id,
        student_id,
        academic_year_id,
        amount_paise,
        remaining_paise,
        source_receipt_id
      )
      VALUES (
        v_order.school_id,
        v_target_student_id,
        v_target_year_id,
        v_budget,
        v_budget,
        CASE WHEN COALESCE(array_length(v_receipt_ids, 1), 0) > 0 THEN v_receipt_ids[1] ELSE NULL END
      )
      RETURNING id INTO v_credit_id;

      v_advance_credit_ids := array_append(v_advance_credit_ids, v_credit_id);

      INSERT INTO public.fee_ledger (
        school_id,
        student_id,
        academic_year_id,
        due_id,
        receipt_id,
        entry_type,
        amount_paise,
        note,
        created_by
      )
      VALUES (
        v_order.school_id,
        v_target_student_id,
        v_target_year_id,
        NULL,
        CASE WHEN COALESCE(array_length(v_receipt_ids, 1), 0) > 0 THEN v_receipt_ids[1] ELSE NULL END,
        'payment',
        -v_budget,
        format('Simultaneous online payment advance credit (%s)', v_order.gateway_order_id),
        NULL
      );

      INSERT INTO public.fee_outbox (school_id, event_type, payload, status)
      VALUES (
        v_order.school_id,
        'simultaneous_online_payment',
        jsonb_build_object(
          'order_id', v_order.id,
          'gateway_order_id', v_order.gateway_order_id,
          'gateway_payment_id', p_gateway_payment_id,
          'student_id', v_target_student_id,
          'advance_credit_id', v_credit_id,
          'amount_paise', v_budget
        ),
        'pending'
      );
    END IF;
  END IF;

  UPDATE public.online_payment_orders
  SET status = 'captured',
      gateway_payment_id = TRIM(p_gateway_payment_id),
      gateway_signature = COALESCE(NULLIF(TRIM(p_gateway_signature), ''), gateway_signature),
      receipt_ids = v_receipt_ids,
      advance_credit_ids = v_advance_credit_ids,
      captured_at = COALESCE(captured_at, now()),
      updated_at = now()
  WHERE id = v_order.id;

  IF COALESCE(array_length(v_receipt_ids, 1), 0) > 0 THEN
    INSERT INTO public.fee_outbox (school_id, event_type, payload, status)
    VALUES (
      v_order.school_id,
      'receipt_created',
      jsonb_build_object(
        'source', 'online',
        'order_id', v_order.id,
        'gateway_order_id', v_order.gateway_order_id,
        'gateway_payment_id', p_gateway_payment_id,
        'parent_id', v_order.parent_id,
        'receipt_ids', to_jsonb(v_receipt_ids),
        'receipt_nos', to_jsonb(v_receipt_nos),
        'amount_paise', v_order.amount_paise
      ),
      'pending'
    );
  END IF;

  INSERT INTO public.fee_audit_log (
    school_id,
    actor_id,
    event_type,
    entity_type,
    entity_id,
    before_json,
    after_json
  )
  VALUES (
    v_order.school_id,
    NULL,
    'online_payment_captured',
    'online_payment_orders',
    v_order.id,
    jsonb_build_object('status', v_order.status),
    jsonb_build_object(
      'status', 'captured',
      'gateway_payment_id', p_gateway_payment_id,
      'receipt_ids', to_jsonb(v_receipt_ids),
      'advance_credit_ids', to_jsonb(v_advance_credit_ids)
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'already_processed', false,
    'order_id', v_order.id,
    'gateway_order_id', v_order.gateway_order_id,
    'school_id', v_order.school_id,
    'receipt_ids', to_jsonb(v_receipt_ids),
    'receipt_nos', to_jsonb(v_receipt_nos),
    'advance_credit_ids', to_jsonb(v_advance_credit_ids),
    'amount_paise', v_order.amount_paise,
    'convenience_fee_paise', COALESCE(v_order.convenience_fee_paise, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_online_fee_payment(
  TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_online_fee_payment(
  TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT
) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Extend process_razorpay_webhook_event to Support Student Fee Reconciliation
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
  v_fee_order public.online_payment_orders%ROWTYPE;
  v_expected_fee_total BIGINT;
  v_activation JSONB;
  v_reconcile JSONB;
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

  -- A. Try school subscription order first
  SELECT * INTO v_pay
  FROM public.school_subscription_payments
  WHERE gateway_order_id = TRIM(p_gateway_order_id)
  FOR UPDATE;

  IF FOUND THEN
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
        'kind', 'school_subscription',
        'activation', v_activation
      );
    ELSIF p_event_type = 'payment.authorized' THEN
      UPDATE public.school_subscription_payments
      SET status = 'authorised',
          gateway_payment_id = COALESCE(gateway_payment_id, p_gateway_payment_id),
          updated_at = now()
      WHERE id = v_pay.id
        AND status = 'created';
    ELSIF p_event_type = 'payment.failed' THEN
      UPDATE public.school_subscription_payments
      SET status = 'failed',
          error_description = p_error_description,
          updated_at = now()
      WHERE id = v_pay.id
        AND status = 'created';
    END IF;

    RETURN jsonb_build_object('status', 'ok', 'duplicate', false, 'kind', 'school_subscription', 'event_type', p_event_type);
  END IF;

  -- B. Try parent online student fee order
  SELECT * INTO v_fee_order
  FROM public.online_payment_orders
  WHERE gateway_order_id = TRIM(p_gateway_order_id)
  ORDER BY (gateway = 'razorpay') DESC, created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    UPDATE public.razorpay_webhook_events
    SET status = 'ignored', error_message = 'Order not found in subscription or online fee orders'
    WHERE event_id = v_inserted_id;
    RETURN jsonb_build_object('status', 'ok', 'duplicate', false, 'ignored', true);
  END IF;

  UPDATE public.razorpay_webhook_events
  SET school_id = v_fee_order.school_id
  WHERE event_id = v_inserted_id;

  INSERT INTO public.gateway_webhook_events (
    school_id, gateway, event_id, event_type, payload, processed, processed_at
  )
  VALUES (
    v_fee_order.school_id,
    COALESCE(v_fee_order.gateway, 'razorpay'),
    TRIM(p_event_id),
    p_event_type,
    COALESCE(p_payload, '{}'::jsonb),
    true,
    now()
  )
  ON CONFLICT (gateway, event_id) DO NOTHING;

  v_expected_fee_total := v_fee_order.amount_paise + COALESCE(v_fee_order.convenience_fee_paise, 0);

  IF p_event_type IN ('payment.captured', 'order.paid') THEN
    IF p_amount_paise IS NOT NULL AND v_expected_fee_total <> p_amount_paise THEN
      UPDATE public.razorpay_webhook_events
      SET status = 'failed', error_message = 'Student fee webhook amount mismatch'
      WHERE event_id = v_inserted_id;
      RAISE EXCEPTION 'Student fee webhook amount mismatch: expected %, got %', v_expected_fee_total, p_amount_paise;
    END IF;

    IF p_currency IS NOT NULL AND UPPER(v_fee_order.currency) <> UPPER(p_currency) THEN
      UPDATE public.razorpay_webhook_events
      SET status = 'failed', error_message = 'Student fee webhook currency mismatch'
      WHERE event_id = v_inserted_id;
      RAISE EXCEPTION 'Student fee webhook currency mismatch';
    END IF;

    v_reconcile := public.reconcile_online_fee_payment(
      TRIM(p_gateway_order_id),
      TRIM(p_gateway_payment_id),
      NULL,
      COALESCE(p_amount_paise, v_expected_fee_total),
      COALESCE(p_currency, v_fee_order.currency),
      COALESCE(p_payment_method, 'online'),
      'captured'
    );

    RETURN jsonb_build_object(
      'status', 'ok',
      'duplicate', false,
      'kind', 'student_fee',
      'reconciliation', v_reconcile
    );
  ELSIF p_event_type = 'payment.authorized' THEN
    UPDATE public.online_payment_orders
    SET status = 'authorised',
        gateway_payment_id = COALESCE(gateway_payment_id, p_gateway_payment_id),
        updated_at = now()
    WHERE id = v_fee_order.id
      AND status = 'created';
  ELSIF p_event_type = 'payment.failed' THEN
    UPDATE public.online_payment_orders
    SET status = 'failed',
        error_description = p_error_description,
        updated_at = now()
    WHERE id = v_fee_order.id
      AND status IN ('created', 'authorised');
  END IF;

  RETURN jsonb_build_object('status', 'ok', 'duplicate', false, 'kind', 'student_fee', 'event_type', p_event_type);
END;
$$;

REVOKE ALL ON FUNCTION public.process_razorpay_webhook_event(TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_razorpay_webhook_event(TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';
