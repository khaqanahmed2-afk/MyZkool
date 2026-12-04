-- ============================================================================
-- Migration: 20261129120000_student_fee_management_security_and_reconciliation.sql
-- Description: Non-destructive Phase B security hardening, RBAC enforcement,
--              RPC reconciliation fixes, and performance indexes for Student Fee Management.
-- ============================================================================

-- 1. Finance Staff Authorization Helper (Multi-Tenant + Role Scoped)
CREATE OR REPLACE FUNCTION public.is_school_finance_staff(p_school_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT (
    p_school_id IS NOT NULL
    AND auth.uid() IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.schools
        WHERE id = p_school_id AND created_by = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles
        WHERE auth_id = auth.uid()
          AND school_id = p_school_id
          AND LOWER(TRIM(role)) IN ('school_admin', 'super_admin', 'owner', 'admin', 'accountant')
      )
    )
  );
$$;

REVOKE ALL ON FUNCTION public.is_school_finance_staff(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_school_finance_staff(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.assert_school_finance_staff(p_school_id UUID)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN;
  END IF;

  IF session_user IN ('postgres', 'supabase_admin') AND COALESCE(auth.role(), '') = '' THEN
    RETURN;
  END IF;

  IF p_school_id IS NULL OR auth.uid() IS NULL OR NOT (
    public.is_school_finance_staff(p_school_id) OR public.is_school_admin(p_school_id)
  ) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Access denied for school % finance operations', p_school_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_school_finance_staff(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_school_finance_staff(UUID) TO authenticated, service_role;

-- 2. Harden Helper, Trigger & Structure Check Functions (search_path + auth check)
ALTER FUNCTION public.check_fee_receipt_item_tenant() SET search_path = public, pg_temp;
ALTER FUNCTION public.enforce_fee_ledger_immutability() SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.check_fee_structure_can_delete(
  p_school_id UUID,
  p_structure_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dues_count INT := 0;
  v_assignments_count INT := 0;
  v_can_delete BOOLEAN := true;
  v_reason TEXT := '';
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  IF NOT EXISTS (
    SELECT 1 FROM public.fee_structures
    WHERE id = p_structure_id AND school_id = p_school_id
  ) THEN
    RETURN jsonb_build_object(
      'can_delete', false,
      'reason', 'Fee structure not found or unauthorized'
    );
  END IF;

  SELECT COUNT(*) INTO v_assignments_count
  FROM public.student_fee_assignments
  WHERE school_id = p_school_id
    AND structure_id = p_structure_id
    AND status = 'active';

  SELECT COUNT(*) INTO v_dues_count
  FROM public.student_dues sd
  JOIN public.student_fee_assignments sfa
    ON sfa.student_id = sd.student_id
   AND sfa.academic_year_id = sd.academic_year_id
  WHERE sd.school_id = p_school_id
    AND sfa.structure_id = p_structure_id
    AND sd.status NOT IN ('cancelled', 'waived');

  IF v_assignments_count > 0 OR v_dues_count > 0 THEN
    v_can_delete := false;
    v_reason := format(
      'Cannot delete: Structure has %s active student assignment(s) and %s student due(s) attached. Please archive or mark as draft instead.',
      v_assignments_count,
      v_dues_count
    );
  END IF;

  RETURN jsonb_build_object(
    'can_delete', v_can_delete,
    'reason', v_reason,
    'assignments_count', v_assignments_count,
    'dues_count', v_dues_count
  );
END;
$$;

-- 3. Harden Atomic Number Generators (Auth + Tenant Isolation)
CREATE OR REPLACE FUNCTION public.next_receipt_no(
  p_school_id        UUID,
  p_academic_year_id UUID,
  p_prefix           TEXT,
  p_year_label       TEXT
) RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_counter_key TEXT;
  v_next        BIGINT;
  v_receipt_no  TEXT;
  v_clean_year  TEXT;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  v_counter_key := 'receipt_no_' || p_academic_year_id::TEXT;

  INSERT INTO public.counters (school_id, key, next_value, updated_at)
  VALUES (p_school_id, v_counter_key, 2, now())
  ON CONFLICT (school_id, key)
  DO UPDATE SET
    next_value = public.counters.next_value + 1,
    updated_at = now()
  RETURNING public.counters.next_value - 1 INTO v_next;

  v_clean_year := REPLACE(COALESCE(p_year_label, '2026-27'), ' ', '');
  v_receipt_no := COALESCE(p_prefix, 'MZ') || '/' || v_clean_year || '/' || LPAD(v_next::TEXT, 6, '0');
  RETURN v_receipt_no;
END;
$$;

CREATE OR REPLACE FUNCTION public.next_invoice_no(
  p_school_id        UUID,
  p_academic_year_id UUID,
  p_prefix           TEXT DEFAULT NULL,
  p_year_label       TEXT DEFAULT NULL
) RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_counter_key TEXT;
  v_next        BIGINT;
  v_clean_year  TEXT;
  v_prefix      TEXT;
  v_invoice_no  TEXT;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  IF p_prefix IS NOT NULL AND LENGTH(TRIM(p_prefix)) > 0 THEN
    v_prefix := UPPER(TRIM(p_prefix));
  ELSE
    SELECT COALESCE(invoice_prefix, 'INV') INTO v_prefix
    FROM public.fee_settings
    WHERE school_id = p_school_id;
    IF v_prefix IS NULL OR LENGTH(TRIM(v_prefix)) = 0 THEN
      v_prefix := 'INV';
    END IF;
  END IF;

  IF p_year_label IS NOT NULL AND LENGTH(TRIM(p_year_label)) > 0 THEN
    v_clean_year := SUBSTRING(REGEXP_REPLACE(p_year_label, '[^0-9]', '', 'g') FROM 1 FOR 4);
  ELSE
    SELECT SUBSTRING(REGEXP_REPLACE(COALESCE(start_year::TEXT, label, '2025'), '[^0-9]', '', 'g') FROM 1 FOR 4)
    INTO v_clean_year
    FROM public.academic_years
    WHERE id = p_academic_year_id AND school_id = p_school_id;
  END IF;

  IF v_clean_year IS NULL OR LENGTH(v_clean_year) = 0 THEN
    v_clean_year := TO_CHAR(CURRENT_DATE, 'YYYY');
  END IF;

  v_counter_key := 'invoice_no_' || COALESCE(p_academic_year_id::TEXT, v_clean_year);

  INSERT INTO public.counters (school_id, key, next_value, updated_at)
  VALUES (p_school_id, v_counter_key, 2, now())
  ON CONFLICT (school_id, key)
  DO UPDATE SET
    next_value = public.counters.next_value + 1,
    updated_at = now()
  RETURNING public.counters.next_value - 1 INTO v_next;

  v_invoice_no := v_prefix || '-' || v_clean_year || '-' || LPAD(v_next::TEXT, 5, '0');
  RETURN v_invoice_no;
END;
$$;

-- 4. Fix Critical Cross-Tenant / Anon Leak & Enrich Centralized Student Billing Summary RPC
CREATE OR REPLACE FUNCTION public.get_student_billing_ledger_summary(
  p_school_id UUID,
  p_student_id UUID,
  p_academic_year_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today                        DATE;
  v_gross_paise                  BIGINT := 0;
  v_concession_paise             BIGINT := 0;
  v_net_assessed_paise           BIGINT := 0;
  v_dues_paid_paise              BIGINT := 0;
  v_receipts_paid_paise          BIGINT := 0;
  v_receipt_allocated_paise      BIGINT := 0;
  v_receipt_count                INT := 0;
  v_closing_balance_paise        BIGINT := 0;
  v_overdue_balance_paise        BIGINT := 0;
  v_due_today_balance_paise      BIGINT := 0;
  v_upcoming_balance_paise       BIGINT := 0;
  v_advance_credit_paise         BIGINT := 0;
  v_total_refunds_paise          BIGINT := 0;
  v_opening_balance_paise        BIGINT := 0;
  v_carry_forward_net_paise      BIGINT := 0;
  v_student_prev_bal_paise       BIGINT := 0;
  v_unbooked_prev_bal_paise      BIGINT := 0;
  v_unreceipted_settlement_paise BIGINT := 0;
  v_oldest_unpaid_due_date       DATE;
  v_next_upcoming_due_date       DATE;
  v_earliest_overdue_date        DATE;
  v_overdue_days                 INT := 0;
BEGIN
  -- Strict multi-tenant & finance staff authorization check
  PERFORM public.assert_school_finance_staff(p_school_id);

  -- Verify student belongs to school
  SELECT COALESCE(previous_year_balance_paise, 0)
  INTO v_student_prev_bal_paise
  FROM public.students
  WHERE id = p_student_id
    AND school_id = p_school_id
    AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_today := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;

  -- 1. Aggregate active (non-cancelled) dues for student & academic year
  SELECT
    COALESCE(SUM(COALESCE(gross_paise, net_paise + COALESCE(concession_paise, 0))), 0),
    COALESCE(SUM(COALESCE(concession_paise, 0)), 0),
    COALESCE(SUM(COALESCE(net_paise, GREATEST(0, COALESCE(gross_paise, 0) - COALESCE(concession_paise, 0)))), 0),
    COALESCE(SUM(COALESCE(paid_paise, 0)), 0),
    COALESCE(SUM(CASE WHEN status NOT IN ('waived', 'carried_forward') AND due_date < v_today AND COALESCE(balance_paise, 0) > 0 THEN balance_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status NOT IN ('waived', 'carried_forward') AND due_date = v_today AND COALESCE(balance_paise, 0) > 0 THEN balance_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status NOT IN ('waived', 'carried_forward') AND due_date > v_today AND COALESCE(balance_paise, 0) > 0 THEN balance_paise ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN source IN ('carry_forward', 'previous_balance', 'opening_balance') THEN COALESCE(net_paise, gross_paise) ELSE 0 END), 0),
    MIN(due_date) FILTER (WHERE status NOT IN ('waived', 'carried_forward') AND COALESCE(balance_paise, 0) > 0),
    MIN(due_date) FILTER (WHERE status NOT IN ('waived', 'carried_forward') AND COALESCE(balance_paise, 0) > 0 AND due_date >= v_today),
    MIN(due_date) FILTER (WHERE status NOT IN ('waived', 'carried_forward') AND COALESCE(balance_paise, 0) > 0 AND due_date < v_today)
  INTO
    v_gross_paise,
    v_concession_paise,
    v_net_assessed_paise,
    v_dues_paid_paise,
    v_overdue_balance_paise,
    v_due_today_balance_paise,
    v_upcoming_balance_paise,
    v_carry_forward_net_paise,
    v_oldest_unpaid_due_date,
    v_next_upcoming_due_date,
    v_earliest_overdue_date
  FROM public.student_dues
  WHERE school_id = p_school_id
    AND student_id = p_student_id
    AND status <> 'cancelled'
    AND (p_academic_year_id IS NULL OR academic_year_id = p_academic_year_id);

  -- Avoid double-counting previous year balance if carry_forward/opening due already exists
  IF v_carry_forward_net_paise > 0 THEN
    v_opening_balance_paise := v_carry_forward_net_paise;
    v_unbooked_prev_bal_paise := 0;
  ELSE
    v_opening_balance_paise := GREATEST(0, v_student_prev_bal_paise);
    v_unbooked_prev_bal_paise := v_opening_balance_paise;
  END IF;

  v_gross_paise := v_gross_paise + v_unbooked_prev_bal_paise;
  v_net_assessed_paise := GREATEST(0, v_gross_paise - v_concession_paise);

  -- 2. Outstanding Balance = Net Assessed - Paid Settlements
  v_closing_balance_paise := GREATEST(0, v_net_assessed_paise - v_dues_paid_paise);

  -- Overdue is strictly bounded subset of closing balance
  v_overdue_balance_paise := GREATEST(0, LEAST(v_closing_balance_paise, v_overdue_balance_paise));
  v_upcoming_balance_paise := GREATEST(0, LEAST(v_closing_balance_paise, v_upcoming_balance_paise));
  v_due_today_balance_paise := GREATEST(0, LEAST(v_closing_balance_paise, v_due_today_balance_paise));

  IF v_earliest_overdue_date IS NOT NULL THEN
    v_overdue_days := GREATEST(0, (v_today - v_earliest_overdue_date));
  END IF;

  -- 3. Active receipts & receipted due allocations
  SELECT COALESCE(SUM(total_paise), 0), COUNT(*)::INT
  INTO v_receipts_paid_paise, v_receipt_count
  FROM public.fee_receipts
  WHERE school_id = p_school_id
    AND student_id = p_student_id
    AND status = 'active'
    AND (p_academic_year_id IS NULL OR academic_year_id = p_academic_year_id);

  SELECT COALESCE(SUM(fri.amount_paise), 0)
  INTO v_receipt_allocated_paise
  FROM public.fee_receipt_items fri
  JOIN public.fee_receipts fr ON fr.id = fri.receipt_id
  WHERE fr.school_id = p_school_id
    AND fr.student_id = p_student_id
    AND fr.status = 'active'
    AND (p_academic_year_id IS NULL OR fr.academic_year_id = p_academic_year_id);

  -- Detect true unreceipted historical settlements (paid_paise on dues lacking receipt_items)
  v_unreceipted_settlement_paise := GREATEST(0, v_dues_paid_paise - v_receipt_allocated_paise);

  -- 4. Available unallocated advance credits (scoped by academic year when supplied)
  SELECT COALESCE(SUM(remaining_paise), 0)
  INTO v_advance_credit_paise
  FROM public.fee_credits
  WHERE school_id = p_school_id
    AND student_id = p_student_id
    AND remaining_paise > 0
    AND (p_academic_year_id IS NULL OR academic_year_id = p_academic_year_id);

  -- 5. Paid refunds
  SELECT COALESCE(SUM(amount_paise), 0)
  INTO v_total_refunds_paise
  FROM public.fee_refunds
  WHERE school_id = p_school_id
    AND student_id = p_student_id
    AND status = 'paid'
    AND (p_academic_year_id IS NULL OR academic_year_id = p_academic_year_id);

  RETURN jsonb_build_object(
    'school_id', p_school_id,
    'student_id', p_student_id,
    'academic_year_id', p_academic_year_id,
    'as_of_date', v_today,
    'opening_balance_paise', v_opening_balance_paise,
    'total_charges_paise', v_gross_paise,
    'total_concessions_paise', v_concession_paise,
    'net_assessed_paise', v_net_assessed_paise,
    'total_payments_paise', v_dues_paid_paise,
    'total_receipts_paise', v_receipts_paid_paise,
    'receipt_count', v_receipt_count,
    'receipt_allocated_paise', v_receipt_allocated_paise,
    'unreceipted_settlement_paise', v_unreceipted_settlement_paise,
    'closing_balance_paise', v_closing_balance_paise,
    'overdue_balance_paise', v_overdue_balance_paise,
    'due_today_balance_paise', v_due_today_balance_paise,
    'upcoming_balance_paise', v_upcoming_balance_paise,
    'advance_credits_paise', v_advance_credit_paise,
    'total_refunds_paise', v_total_refunds_paise,
    'net_payable_after_credits_paise', GREATEST(0, v_closing_balance_paise - v_advance_credit_paise),
    'oldest_unpaid_due_date', v_oldest_unpaid_due_date,
    'next_upcoming_due_date', v_next_upcoming_due_date,
    'overdue_days', v_overdue_days
  );
END;
$$;

-- 5. Harden collect_fees (Day Close Guard, AY Validation, Deterministic Locks, Credit Application)
CREATE OR REPLACE FUNCTION public.collect_fees(
  p_school_id        UUID,
  p_student_id       UUID,
  p_academic_year_id UUID,
  p_receipt_date     DATE,
  p_total_paise      BIGINT,
  p_source           TEXT,
  p_payment_group_id UUID,
  p_collected_by     UUID,
  p_remarks          TEXT,
  p_idempotency_key  TEXT,
  p_prefix           TEXT,
  p_year_label       TEXT,
  p_allocations      JSONB,
  p_payments         JSONB,
  p_advance_paise    BIGINT DEFAULT 0
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing_receipt   RECORD;
  v_receipt_no         TEXT;
  v_receipt_id         UUID;
  v_alloc              JSONB;
  v_payment            JSONB;
  v_due_id             UUID;
  v_amount             BIGINT;
  v_due                RECORD;
  v_new_paid           BIGINT;
  v_new_balance        BIGINT;
  v_new_status         TEXT;
  v_head_id            UUID;
  v_payment_total      BIGINT := 0;
  v_alloc_total        BIGINT := 0;
  v_rem_balance        BIGINT;
  v_student_school     UUID;
  v_allow_advance      BOOLEAN := true;
  v_avail_credit       BIGINT := 0;
  v_credit_to_use      BIGINT := 0;
  v_credit_row         RECORD;
  v_deduct             BIGINT;
  v_credit_alloc_rem   BIGINT := 0;
  v_cash_part          BIGINT := 0;
  v_credit_part        BIGINT := 0;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  -- 1. Idempotency check
  IF p_idempotency_key IS NOT NULL AND TRIM(p_idempotency_key) != '' THEN
    SELECT id, receipt_no, total_paise INTO v_existing_receipt
    FROM public.fee_receipts
    WHERE idempotency_key = p_idempotency_key AND school_id = p_school_id;

    IF v_existing_receipt.id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'receipt_id', v_existing_receipt.id,
        'receipt_no', v_existing_receipt.receipt_no,
        'idempotent', true,
        'total_paise', v_existing_receipt.total_paise
      );
    END IF;
  END IF;

  -- 2. Closed Business Date Check
  IF EXISTS (
    SELECT 1 FROM public.day_closings
    WHERE school_id = p_school_id
      AND business_date = p_receipt_date
      AND status = 'closed'
  ) THEN
    RAISE EXCEPTION 'Business date % is closed and cannot accept new collections', p_receipt_date;
  END IF;

  -- 3. Validate academic year belongs to school
  IF NOT EXISTS (
    SELECT 1 FROM public.academic_years
    WHERE id = p_academic_year_id AND school_id = p_school_id
  ) THEN
    RAISE EXCEPTION 'Invalid academic year % for school %', p_academic_year_id, p_school_id;
  END IF;

  -- 4. Sum monetary payments vs advance_credit lines
  IF p_payments IS NOT NULL THEN
    FOR v_payment IN SELECT * FROM jsonb_array_elements(p_payments) LOOP
      IF (v_payment->>'amount_paise')::BIGINT < 0 THEN
        RAISE EXCEPTION 'Payment line amount cannot be negative';
      END IF;
      IF COALESCE(v_payment->>'mode', '') = 'advance_credit' THEN
        v_credit_to_use := v_credit_to_use + (v_payment->>'amount_paise')::BIGINT;
      ELSE
        v_payment_total := v_payment_total + (v_payment->>'amount_paise')::BIGINT;
      END IF;
    END LOOP;
  END IF;

  IF p_total_paise < 0 OR (p_total_paise = 0 AND v_credit_to_use <= 0) THEN
    RAISE EXCEPTION 'Total payment amount must be greater than zero';
  END IF;

  IF p_total_paise > 0 AND v_payment_total = 0 THEN
    RAISE EXCEPTION 'At least one payment line is required';
  END IF;

  IF v_payment_total != p_total_paise THEN
    RAISE EXCEPTION 'Sum of payments (%) does not match total amount (%)', v_payment_total, p_total_paise;
  END IF;

  IF COALESCE(p_advance_paise, 0) < 0 OR v_credit_to_use < 0 THEN
    RAISE EXCEPTION 'Advance amounts cannot be negative';
  END IF;

  IF COALESCE(p_advance_paise, 0) > 0 AND v_credit_to_use > 0 THEN
    RAISE EXCEPTION 'Cannot both apply existing advance credit and generate new advance credit in a single receipt';
  END IF;

  IF COALESCE(p_advance_paise, 0) > 0 THEN
    SELECT COALESCE(allow_advance, true) INTO v_allow_advance
    FROM public.fee_settings WHERE school_id = p_school_id;
    IF v_allow_advance = false THEN
      RAISE EXCEPTION 'Advance payments are disabled by school policy';
    END IF;
  END IF;

  -- Verify student belongs to school
  SELECT school_id INTO v_student_school
  FROM public.students
  WHERE id = p_student_id AND deleted_at IS NULL;
  IF NOT FOUND OR v_student_school != p_school_id THEN
    RAISE EXCEPTION 'Student % not found in school %', p_student_id, p_school_id;
  END IF;

  -- 5. Verify & lock available advance credits if applying credit
  IF v_credit_to_use > 0 THEN
    SELECT COALESCE(SUM(remaining_paise), 0) INTO v_avail_credit
    FROM public.fee_credits
    WHERE school_id = p_school_id
      AND student_id = p_student_id
      AND academic_year_id = p_academic_year_id
      AND remaining_paise > 0;

    IF v_credit_to_use > v_avail_credit THEN
      RAISE EXCEPTION 'Requested credit (%) exceeds available advance credit (%)', v_credit_to_use, v_avail_credit;
    END IF;
  END IF;

  -- 6. Deterministic allocation locks & validation (sorted by due_id to prevent deadlocks)
  IF p_allocations IS NOT NULL THEN
    FOR v_alloc IN
      SELECT value FROM jsonb_array_elements(p_allocations) AS elem(value)
      ORDER BY (value->>'due_id')::UUID
    LOOP
      v_due_id := (v_alloc->>'due_id')::UUID;
      v_amount := (v_alloc->>'amount_paise')::BIGINT;

      IF v_amount <= 0 THEN
        RAISE EXCEPTION 'Allocation amount must be greater than zero for due %', v_due_id;
      END IF;

      SELECT * INTO v_due FROM public.student_dues WHERE id = v_due_id FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Due % not found', v_due_id;
      END IF;

      IF v_due.school_id != p_school_id THEN
        RAISE EXCEPTION 'Cross-tenant access denied on due %', v_due_id;
      END IF;

      IF v_due.student_id != p_student_id THEN
        RAISE EXCEPTION 'Due % does not belong to student %', v_due_id, p_student_id;
      END IF;

      IF v_due.academic_year_id != p_academic_year_id THEN
        RAISE EXCEPTION 'Cross-academic-year allocation denied on due %', v_due_id;
      END IF;

      IF v_due.status IN ('cancelled', 'waived', 'carried_forward') THEN
        RAISE EXCEPTION 'Cannot allocate payment to % due %', v_due.status, v_due_id;
      END IF;

      v_rem_balance := v_due.net_paise - v_due.paid_paise;
      IF v_amount > v_rem_balance THEN
        RAISE EXCEPTION 'Allocation of % exceeds outstanding balance % for due %', v_amount, v_rem_balance, v_due_id;
      END IF;

      v_alloc_total := v_alloc_total + v_amount;
    END LOOP;
  END IF;

  IF (v_alloc_total + COALESCE(p_advance_paise, 0)) != (p_total_paise + v_credit_to_use) THEN
    RAISE EXCEPTION 'Sum of allocations (%) and new advance (%) does not match payment (%) plus applied credit (%)',
      v_alloc_total, COALESCE(p_advance_paise, 0), p_total_paise, v_credit_to_use;
  END IF;

  -- 7. Consume advance credits FIFO if requested
  IF v_credit_to_use > 0 THEN
    v_credit_alloc_rem := v_credit_to_use;
    FOR v_credit_row IN
      SELECT id, remaining_paise
      FROM public.fee_credits
      WHERE school_id = p_school_id
        AND student_id = p_student_id
        AND academic_year_id = p_academic_year_id
        AND remaining_paise > 0
      ORDER BY created_at ASC, id ASC
      FOR UPDATE
    LOOP
      EXIT WHEN v_credit_alloc_rem <= 0;
      v_deduct := LEAST(v_credit_row.remaining_paise, v_credit_alloc_rem);
      UPDATE public.fee_credits
      SET remaining_paise = remaining_paise - v_deduct
      WHERE id = v_credit_row.id;
      v_credit_alloc_rem := v_credit_alloc_rem - v_deduct;
    END LOOP;
  END IF;

  -- 8. Generate atomic receipt number & insert receipt
  v_receipt_no := public.next_receipt_no(p_school_id, p_academic_year_id, p_prefix, p_year_label);

  INSERT INTO public.fee_receipts (
    school_id, receipt_no, student_id, academic_year_id,
    receipt_date, total_paise, status, source,
    payment_group_id, collected_by, remarks, idempotency_key
  ) VALUES (
    p_school_id, v_receipt_no, p_student_id, p_academic_year_id,
    p_receipt_date, p_total_paise, 'active', COALESCE(p_source, 'counter'),
    p_payment_group_id, p_collected_by,
    CASE WHEN v_credit_to_use > 0
         THEN TRIM(COALESCE(NULLIF(TRIM(p_remarks), '') || ' | ', '') || 'Applied advance credit: ' || (v_credit_to_use / 100.0)::NUMERIC(12,2)::TEXT)
         ELSE p_remarks END,
    p_idempotency_key
  ) RETURNING id INTO v_receipt_id;

  -- 9. Insert payment records for new monetary payments
  IF p_payments IS NOT NULL AND jsonb_array_length(p_payments) > 0 THEN
    FOR v_payment IN SELECT * FROM jsonb_array_elements(p_payments) LOOP
      IF COALESCE(v_payment->>'mode', '') <> 'advance_credit'
         AND (v_payment->>'amount_paise')::BIGINT > 0 THEN
        INSERT INTO public.fee_payments (
          school_id, receipt_id, mode, amount_paise, reference_no,
          bank_name, instrument_no, instrument_date, cheque_status,
          gateway_order_id, gateway_payment_id
        ) VALUES (
          p_school_id, v_receipt_id,
          v_payment->>'mode',
          (v_payment->>'amount_paise')::BIGINT,
          v_payment->>'reference_no',
          v_payment->>'bank_name',
          v_payment->>'instrument_no',
          CASE WHEN (v_payment->>'instrument_date') IS NOT NULL AND (v_payment->>'instrument_date') != ''
               THEN (v_payment->>'instrument_date')::date ELSE NULL END,
          v_payment->>'cheque_status',
          v_payment->>'gateway_order_id',
          v_payment->>'gateway_payment_id'
        );
      END IF;
    END LOOP;
  END IF;

  -- 10. Apply allocations to dues & ledger
  v_credit_alloc_rem := v_credit_to_use;
  IF p_allocations IS NOT NULL THEN
    FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations) LOOP
      v_due_id := (v_alloc->>'due_id')::UUID;
      v_amount := (v_alloc->>'amount_paise')::BIGINT;

      SELECT * INTO v_due FROM public.student_dues WHERE id = v_due_id;
      v_head_id := v_due.fee_head_id;

      INSERT INTO public.fee_receipt_items (school_id, receipt_id, due_id, fee_head_id, amount_paise, concession_paise)
      VALUES (p_school_id, v_receipt_id, v_due_id, v_head_id, v_amount, 0);

      v_new_paid := v_due.paid_paise + v_amount;
      v_new_balance := GREATEST(v_due.net_paise - v_new_paid, 0);
      v_new_status := CASE
        WHEN v_new_paid >= v_due.net_paise THEN 'paid'
        WHEN v_new_paid > 0 THEN 'partial'
        ELSE v_due.status
      END;

      UPDATE public.student_dues
      SET paid_paise = v_new_paid,
          balance_paise = v_new_balance,
          status = v_new_status,
          updated_at = now()
      WHERE id = v_due_id;

      v_credit_part := LEAST(v_amount, v_credit_alloc_rem);
      v_cash_part := v_amount - v_credit_part;
      v_credit_alloc_rem := v_credit_alloc_rem - v_credit_part;

      IF v_cash_part > 0 THEN
        INSERT INTO public.fee_ledger (
          school_id, student_id, academic_year_id,
          due_id, receipt_id, entry_type, amount_paise, note, created_by
        ) VALUES (
          p_school_id, p_student_id, p_academic_year_id,
          v_due_id, v_receipt_id, 'payment', -v_cash_part,
          'Payment via ' || v_receipt_no, p_collected_by
        );
      END IF;

      IF v_credit_part > 0 THEN
        INSERT INTO public.fee_ledger (
          school_id, student_id, academic_year_id,
          due_id, receipt_id, entry_type, amount_paise, note, created_by
        ) VALUES (
          p_school_id, p_student_id, p_academic_year_id,
          NULL, v_receipt_id, 'adjustment', v_credit_part,
          'Advance credit applied via ' || v_receipt_no, p_collected_by
        );
        INSERT INTO public.fee_ledger (
          school_id, student_id, academic_year_id,
          due_id, receipt_id, entry_type, amount_paise, note, created_by
        ) VALUES (
          p_school_id, p_student_id, p_academic_year_id,
          v_due_id, v_receipt_id, 'adjustment', -v_credit_part,
          'Settled from advance credit via ' || v_receipt_no, p_collected_by
        );
      END IF;
    END LOOP;
  END IF;

  -- 11. Record new advance credit if excess paid
  IF COALESCE(p_advance_paise, 0) > 0 THEN
    INSERT INTO public.fee_credits (school_id, student_id, academic_year_id, amount_paise, remaining_paise, source_receipt_id)
    VALUES (p_school_id, p_student_id, p_academic_year_id, p_advance_paise, p_advance_paise, v_receipt_id);

    INSERT INTO public.fee_ledger (
      school_id, student_id, academic_year_id,
      due_id, receipt_id, entry_type, amount_paise, note, created_by
    ) VALUES (
      p_school_id, p_student_id, p_academic_year_id,
      NULL, v_receipt_id, 'payment', -p_advance_paise,
      'Advance credit via ' || v_receipt_no, p_collected_by
    );
  END IF;

  RETURN jsonb_build_object(
    'receipt_id', v_receipt_id,
    'receipt_no', v_receipt_no,
    'total_paise', p_total_paise,
    'applied_credit_paise', v_credit_to_use,
    'idempotent', false
  );
END;
$$;

-- 6. Fix cancel_receipt (Day Close Guard + Advance Credit Ledger Reversal)
CREATE OR REPLACE FUNCTION public.cancel_receipt(
  p_school_id  UUID,
  p_receipt_id UUID,
  p_reason     TEXT,
  p_actor_id   UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_receipt            RECORD;
  v_item               RECORD;
  v_due                RECORD;
  v_credit             RECORD;
  v_new_paid           BIGINT;
  v_new_balance        BIGINT;
  v_new_status         TEXT;
  v_reversed_cnt       INT := 0;
  v_applied_credit_sum BIGINT := 0;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  SELECT * INTO v_receipt FROM public.fee_receipts
    WHERE id = p_receipt_id AND school_id = p_school_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found';
  END IF;
  IF v_receipt.status != 'active' THEN
    RAISE EXCEPTION 'Receipt is already %', v_receipt.status;
  END IF;
  IF length(TRIM(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Cancel reason must be at least 10 characters';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.day_closings
    WHERE school_id = p_school_id
      AND business_date = v_receipt.receipt_date
      AND status = 'closed'
  ) THEN
    RAISE EXCEPTION 'Cannot cancel receipt from closed business date %', v_receipt.receipt_date;
  END IF;

  -- Check advance credit created by this receipt before reversing
  FOR v_credit IN
    SELECT * FROM public.fee_credits
    WHERE source_receipt_id = p_receipt_id AND school_id = p_school_id
    FOR UPDATE
  LOOP
    IF v_credit.remaining_paise < v_credit.amount_paise THEN
      RAISE EXCEPTION 'Cannot cancel receipt: advance credit from this receipt has already been consumed';
    END IF;

    IF v_credit.remaining_paise > 0 THEN
      UPDATE public.fee_credits
      SET remaining_paise = 0
      WHERE id = v_credit.id;

      INSERT INTO public.fee_ledger (
        school_id, student_id, academic_year_id,
        due_id, receipt_id, entry_type, amount_paise, note, created_by
      ) VALUES (
        v_receipt.school_id, v_receipt.student_id, v_receipt.academic_year_id,
        NULL, p_receipt_id, 'reversal', v_credit.remaining_paise,
        'Advance credit reversal of ' || v_receipt.receipt_no || ': ' || p_reason, p_actor_id
      );
    END IF;
  END LOOP;

  -- Reverse each allocation item
  FOR v_item IN SELECT * FROM public.fee_receipt_items WHERE receipt_id = p_receipt_id LOOP
    SELECT * INTO v_due FROM public.student_dues WHERE id = v_item.due_id FOR UPDATE;

    IF FOUND THEN
      v_new_paid := GREATEST(v_due.paid_paise - v_item.amount_paise, 0);
      v_new_balance := GREATEST(v_due.net_paise - v_new_paid, 0);
      v_new_status := CASE
        WHEN v_new_paid = 0 AND v_due.net_paise > 0 THEN 'pending'
        WHEN v_new_paid > 0 AND v_new_paid < v_due.net_paise THEN 'partial'
        WHEN v_new_paid >= v_due.net_paise THEN 'paid'
        ELSE 'pending'
      END;

      UPDATE public.student_dues
      SET paid_paise = v_new_paid,
          balance_paise = v_new_balance,
          status = v_new_status,
          updated_at = now()
      WHERE id = v_item.due_id;

      INSERT INTO public.fee_ledger (
        school_id, student_id, academic_year_id,
        due_id, receipt_id, entry_type, amount_paise, note, created_by
      ) VALUES (
        v_receipt.school_id, v_receipt.student_id, v_receipt.academic_year_id,
        v_item.due_id, p_receipt_id, 'reversal', v_item.amount_paise,
        'Reversal of ' || v_receipt.receipt_no || ': ' || p_reason, p_actor_id
      );

      v_reversed_cnt := v_reversed_cnt + 1;
    END IF;
  END LOOP;

  -- Restore any previously applied advance credit consumed by this receipt
  SELECT COALESCE(SUM(amount_paise), 0) INTO v_applied_credit_sum
  FROM public.fee_ledger
  WHERE school_id = p_school_id
    AND receipt_id = p_receipt_id
    AND due_id IS NULL
    AND entry_type = 'adjustment'
    AND amount_paise > 0;

  IF v_applied_credit_sum > 0 THEN
    INSERT INTO public.fee_credits (
      school_id, student_id, academic_year_id,
      amount_paise, remaining_paise, source_receipt_id
    ) VALUES (
      v_receipt.school_id, v_receipt.student_id, v_receipt.academic_year_id,
      v_applied_credit_sum, v_applied_credit_sum, NULL
    );

    INSERT INTO public.fee_ledger (
      school_id, student_id, academic_year_id,
      due_id, receipt_id, entry_type, amount_paise, note, created_by
    ) VALUES (
      v_receipt.school_id, v_receipt.student_id, v_receipt.academic_year_id,
      NULL, p_receipt_id, 'adjustment', -v_applied_credit_sum,
      'Restored advance credit from cancelled ' || v_receipt.receipt_no, p_actor_id
    );
  END IF;

  UPDATE public.fee_receipts
  SET status = 'cancelled',
      cancelled_by = p_actor_id,
      cancelled_at = now(),
      cancel_reason = p_reason,
      updated_at = now()
  WHERE id = p_receipt_id;

  RETURN jsonb_build_object(
    'cancelled', true,
    'receipt_no', v_receipt.receipt_no,
    'reversed_lines', v_reversed_cnt
  );
END;
$$;

-- 7. Fix cancel_invoice (Zero balance_paise + Auth Check)
CREATE OR REPLACE FUNCTION public.cancel_invoice(
  p_school_id UUID,
  p_due_ids   UUID[],
  p_reason    TEXT,
  p_actor_id  UUID
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_due RECORD;
  v_due_id UUID;
  v_cancelled_count INT := 0;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  IF p_reason IS NULL OR length(TRIM(p_reason)) < 10 THEN
    RAISE EXCEPTION 'Cancel reason must be at least 10 characters';
  END IF;

  IF p_due_ids IS NULL OR array_length(p_due_ids, 1) = 0 THEN
    RAISE EXCEPTION 'At least one due ID must be specified';
  END IF;

  FOREACH v_due_id IN ARRAY p_due_ids LOOP
    SELECT * INTO v_due FROM public.student_dues WHERE id = v_due_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Due % not found', v_due_id;
    END IF;
    IF v_due.school_id != p_school_id THEN
      RAISE EXCEPTION 'Cross-tenant violation on due %', v_due_id;
    END IF;
    IF v_due.paid_paise > 0 THEN
      RAISE EXCEPTION 'Cannot void an invoice with recorded payments (due % has paid_paise = %). Refund or reverse payments first.', v_due_id, v_due.paid_paise;
    END IF;
  END LOOP;

  FOREACH v_due_id IN ARRAY p_due_ids LOOP
    SELECT * INTO v_due FROM public.student_dues WHERE id = v_due_id;
    IF v_due.status != 'cancelled' THEN
      UPDATE public.student_dues
      SET status = 'cancelled',
          balance_paise = 0,
          updated_at = now()
      WHERE id = v_due_id;

      INSERT INTO public.fee_ledger (
        school_id, student_id, academic_year_id,
        due_id, receipt_id, entry_type, amount_paise, note, created_by
      ) VALUES (
        p_school_id, v_due.student_id, v_due.academic_year_id,
        v_due_id, NULL, 'cancel_due', -v_due.net_paise,
        'Invoice due cancelled: ' || p_reason, p_actor_id
      );

      v_cancelled_count := v_cancelled_count + 1;
    END IF;
  END LOOP;

  INSERT INTO public.fee_audit_log (
    school_id, actor_id, event_type, entity_type,
    after_json, created_at
  ) VALUES (
    p_school_id, p_actor_id, 'invoice_cancelled', 'invoice',
    jsonb_build_object('due_ids', p_due_ids, 'reason', p_reason, 'cancelled_count', v_cancelled_count),
    now()
  );

  RETURN jsonb_build_object(
    'success', true,
    'cancelled_count', v_cancelled_count
  );
END;
$$;

-- 8. Fix get_fee_dashboard_metrics (Preserve p_class_id in Step 3 + Academic Year Credit Filter)
CREATE OR REPLACE FUNCTION public.get_fee_dashboard_metrics(
  p_school_id        UUID,
  p_academic_year_id UUID DEFAULT NULL,
  p_class_id         UUID DEFAULT NULL,
  p_start_date       DATE DEFAULT NULL,
  p_end_date         DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today_date            DATE;
  v_cur_month_start       DATE;
  v_prev_month_start      DATE;
  v_prev_month_end        DATE;

  v_total_collected_paise BIGINT := 0;
  v_month_collected_paise BIGINT := 0;
  v_prev_collected_paise  BIGINT := 0;
  v_today_collected_paise BIGINT := 0;

  v_gross_billed_paise    BIGINT := 0;
  v_concessions_paise     BIGINT := 0;
  v_net_billed_paise      BIGINT := 0;
  v_allocated_paid_paise  BIGINT := 0;
  v_total_outstanding_paise BIGINT := 0;
  v_total_overdue_paise   BIGINT := 0;
  v_pending_current_paise BIGINT := 0;

  v_total_students_count  INT := 0;
  v_collection_rate_pct   NUMERIC := 0;
  v_month_change_pct      NUMERIC := NULL;

  v_monthly_trend         JSONB := '[]'::JSONB;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  v_today_date       := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_cur_month_start  := DATE_TRUNC('month', v_today_date)::DATE;
  v_prev_month_start := (v_cur_month_start - INTERVAL '1 month')::DATE;
  v_prev_month_end   := (v_cur_month_start - INTERVAL '1 day')::DATE;

  IF p_class_id IS NOT NULL THEN
    SELECT
      COALESCE(SUM(r.total_paise), 0),
      COALESCE(SUM(CASE WHEN r.receipt_date >= v_cur_month_start AND r.receipt_date <= v_today_date THEN r.total_paise ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN r.receipt_date >= v_prev_month_start AND r.receipt_date <= v_prev_month_end THEN r.total_paise ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN r.receipt_date = v_today_date THEN r.total_paise ELSE 0 END), 0)
    INTO
      v_total_collected_paise,
      v_month_collected_paise,
      v_prev_collected_paise,
      v_today_collected_paise
    FROM public.fee_receipts r
    JOIN public.student_enrollments se ON se.student_id = r.student_id AND se.school_id = r.school_id
    WHERE r.school_id = p_school_id
      AND r.status = 'active'
      AND (p_academic_year_id IS NULL OR r.academic_year_id = p_academic_year_id)
      AND se.class_id = p_class_id
      AND se.status = 'active'
      AND (p_start_date IS NULL OR r.receipt_date >= p_start_date)
      AND (p_end_date IS NULL OR r.receipt_date <= p_end_date);
  ELSE
    SELECT
      COALESCE(SUM(total_paise), 0),
      COALESCE(SUM(CASE WHEN receipt_date >= v_cur_month_start AND receipt_date <= v_today_date THEN total_paise ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN receipt_date >= v_prev_month_start AND receipt_date <= v_prev_month_end THEN total_paise ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN receipt_date = v_today_date THEN total_paise ELSE 0 END), 0)
    INTO
      v_total_collected_paise,
      v_month_collected_paise,
      v_prev_collected_paise,
      v_today_collected_paise
    FROM public.fee_receipts
    WHERE school_id = p_school_id
      AND status = 'active'
      AND (p_academic_year_id IS NULL OR academic_year_id = p_academic_year_id)
      AND (p_start_date IS NULL OR receipt_date >= p_start_date)
      AND (p_end_date IS NULL OR receipt_date <= p_end_date);
  END IF;

  IF p_class_id IS NOT NULL THEN
    SELECT
      COALESCE(SUM(d.gross_paise), 0),
      COALESCE(SUM(d.concession_paise), 0),
      COALESCE(SUM(d.net_paise), 0),
      COALESCE(SUM(d.paid_paise), 0)
    INTO
      v_gross_billed_paise,
      v_concessions_paise,
      v_net_billed_paise,
      v_allocated_paid_paise
    FROM public.student_dues d
    JOIN public.student_enrollments se ON se.student_id = d.student_id AND se.school_id = d.school_id
    WHERE d.school_id = p_school_id
      AND d.status <> 'cancelled'
      AND (p_academic_year_id IS NULL OR d.academic_year_id = p_academic_year_id)
      AND se.class_id = p_class_id
      AND se.status = 'active';
  ELSE
    SELECT
      COALESCE(SUM(gross_paise), 0),
      COALESCE(SUM(concession_paise), 0),
      COALESCE(SUM(net_paise), 0),
      COALESCE(SUM(paid_paise), 0)
    INTO
      v_gross_billed_paise,
      v_concessions_paise,
      v_net_billed_paise,
      v_allocated_paid_paise
    FROM public.student_dues
    WHERE school_id = p_school_id
      AND status <> 'cancelled'
      AND (p_academic_year_id IS NULL OR academic_year_id = p_academic_year_id);
  END IF;

  -- Step 3: Net Advance Credits deduction per student (respecting p_class_id and p_academic_year_id)
  WITH student_credits AS (
    SELECT student_id, COALESCE(SUM(remaining_paise), 0) AS credit_paise
    FROM public.fee_credits
    WHERE school_id = p_school_id
      AND remaining_paise > 0
      AND (p_academic_year_id IS NULL OR academic_year_id = p_academic_year_id)
    GROUP BY student_id
  ),
  student_due_totals AS (
    SELECT
      d.student_id,
      SUM(d.balance_paise) AS raw_balance,
      SUM(CASE WHEN d.due_date < v_today_date THEN d.balance_paise ELSE 0 END) AS raw_overdue
    FROM public.student_dues d
    WHERE d.school_id = p_school_id
      AND d.status NOT IN ('cancelled', 'waived')
      AND (p_academic_year_id IS NULL OR d.academic_year_id = p_academic_year_id)
      AND (
        p_class_id IS NULL OR EXISTS (
          SELECT 1 FROM public.student_enrollments se
          WHERE se.student_id = d.student_id
            AND se.school_id = p_school_id
            AND se.class_id = p_class_id
            AND se.status = 'active'
            AND (p_academic_year_id IS NULL OR se.academic_year_id = p_academic_year_id)
        )
      )
    GROUP BY d.student_id
  ),
  adjusted AS (
    SELECT
      sdt.student_id,
      GREATEST(0, sdt.raw_balance - COALESCE(sc.credit_paise, 0)) AS net_bal,
      GREATEST(0, sdt.raw_overdue - COALESCE(sc.credit_paise, 0)) AS net_ovd
    FROM student_due_totals sdt
    LEFT JOIN student_credits sc ON sc.student_id = sdt.student_id
  )
  SELECT
    COALESCE(SUM(net_bal), 0),
    COALESCE(SUM(net_ovd), 0)
  INTO
    v_total_outstanding_paise,
    v_total_overdue_paise
  FROM adjusted;

  IF v_total_overdue_paise > v_total_outstanding_paise THEN
    v_total_overdue_paise := v_total_outstanding_paise;
  END IF;
  v_pending_current_paise := v_total_outstanding_paise - v_total_overdue_paise;

  IF p_class_id IS NOT NULL THEN
    SELECT COUNT(DISTINCT se.student_id)
    INTO v_total_students_count
    FROM public.student_enrollments se
    JOIN public.students s ON s.id = se.student_id
    WHERE se.school_id = p_school_id
      AND se.class_id = p_class_id
      AND se.status = 'active'
      AND s.deleted_at IS NULL
      AND (p_academic_year_id IS NULL OR se.academic_year_id = p_academic_year_id);
  ELSE
    SELECT COUNT(DISTINCT s.id)
    INTO v_total_students_count
    FROM public.students s
    WHERE s.school_id = p_school_id
      AND s.deleted_at IS NULL
      AND (s.status IS NULL OR s.status IN ('active', 'enrolled'));
  END IF;

  IF v_net_billed_paise > 0 THEN
    v_collection_rate_pct := ROUND(((v_total_collected_paise::NUMERIC / v_net_billed_paise::NUMERIC) * 100), 1);
  ELSIF v_gross_billed_paise > 0 THEN
    v_collection_rate_pct := ROUND(((v_total_collected_paise::NUMERIC / v_gross_billed_paise::NUMERIC) * 100), 1);
  ELSE
    v_collection_rate_pct := 0;
  END IF;
  IF v_collection_rate_pct > 100 THEN
    v_collection_rate_pct := 100;
  END IF;

  IF v_prev_collected_paise > 0 THEN
    v_month_change_pct := ROUND((((v_month_collected_paise::NUMERIC - v_prev_collected_paise::NUMERIC) / v_prev_collected_paise::NUMERIC) * 100), 1);
  END IF;

  WITH months AS (
    SELECT
      TO_CHAR(d, 'YYYY-MM') AS month_key,
      TO_CHAR(d, 'Mon') AS month_label
    FROM generate_series(
      (DATE_TRUNC('month', v_today_date) - INTERVAL '11 months')::DATE,
      DATE_TRUNC('month', v_today_date)::DATE,
      '1 month'::INTERVAL
    ) d
  ),
  month_collections AS (
    SELECT
      TO_CHAR(r.receipt_date, 'YYYY-MM') AS month_key,
      COALESCE(SUM(r.total_paise), 0) AS collected_paise
    FROM public.fee_receipts r
    WHERE r.school_id = p_school_id
      AND r.status = 'active'
      AND (p_academic_year_id IS NULL OR r.academic_year_id = p_academic_year_id)
      AND r.receipt_date >= (DATE_TRUNC('month', v_today_date) - INTERVAL '11 months')::DATE
      AND r.receipt_date <= v_today_date
    GROUP BY TO_CHAR(r.receipt_date, 'YYYY-MM')
  ),
  month_dues AS (
    SELECT
      TO_CHAR(d.due_date, 'YYYY-MM') AS month_key,
      COALESCE(SUM(d.net_paise), 0) AS billed_paise
    FROM public.student_dues d
    WHERE d.school_id = p_school_id
      AND d.status NOT IN ('cancelled', 'waived')
      AND (p_academic_year_id IS NULL OR d.academic_year_id = p_academic_year_id)
      AND d.due_date >= (DATE_TRUNC('month', v_today_date) - INTERVAL '11 months')::DATE
      AND d.due_date <= (DATE_TRUNC('month', v_today_date) + INTERVAL '1 month - 1 day')::DATE
    GROUP BY TO_CHAR(d.due_date, 'YYYY-MM')
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'month', m.month_key,
      'label', m.month_label,
      'collectedPaise', COALESCE(mc.collected_paise, 0),
      'billedPaise', COALESCE(md.billed_paise, 0)
    ) ORDER BY m.month_key ASC
  )
  INTO v_monthly_trend
  FROM months m
  LEFT JOIN month_collections mc ON mc.month_key = m.month_key
  LEFT JOIN month_dues md ON md.month_key = m.month_key;

  RETURN jsonb_build_object(
    'totalCollectedPaise', v_total_collected_paise,
    'thisMonthCollectedPaise', v_month_collected_paise,
    'lastMonthCollectedPaise', v_prev_collected_paise,
    'todayCollectedPaise', v_today_collected_paise,
    'totalOutstandingPaise', v_total_outstanding_paise,
    'totalOverduePaise', v_total_overdue_paise,
    'pendingCurrentPaise', v_pending_current_paise,
    'totalGrossBilledPaise', v_gross_billed_paise,
    'totalConcessionsPaise', v_concessions_paise,
    'totalNetBilledPaise', v_net_billed_paise,
    'totalStudentsCount', v_total_students_count,
    'collectionRatePct', v_collection_rate_pct,
    'monthChangePct', v_month_change_pct,
    'monthlyTrend', COALESCE(v_monthly_trend, '[]'::JSONB)
  );
END;
$$;

-- 9. Fix get_student_fee_management_data (Eliminate Duplicate Assignments + Academic Year Credits + Prev Balance)
CREATE OR REPLACE FUNCTION public.get_student_fee_management_data(
  p_school_id        UUID,
  p_academic_year_id UUID DEFAULT NULL,
  p_class_id         UUID DEFAULT NULL,
  p_section_id       UUID DEFAULT NULL,
  p_fee_status       TEXT DEFAULT 'all',
  p_transport_filter TEXT DEFAULT 'all',
  p_quick_pill       TEXT DEFAULT 'with_invoices',
  p_search           TEXT DEFAULT '',
  p_due_date_from    DATE DEFAULT NULL,
  p_due_date_to      DATE DEFAULT NULL,
  p_sort_by          TEXT DEFAULT 'admission_no',
  p_sort_order       TEXT DEFAULT 'asc',
  p_limit            INTEGER DEFAULT 50,
  p_offset           INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_today_date             DATE;
  v_effective_ay_id        UUID := p_academic_year_id;
  v_effective_ay_name      TEXT := 'Academic Year';
  v_total_enrolled_count   INT := 0;
  v_structure_assigned_cnt INT := 0;
  v_students_invoices_cnt  INT := 0;
  v_transport_only_cnt     INT := 0;

  v_total_gross_paise      BIGINT := 0;
  v_total_concessions_paise BIGINT := 0;
  v_total_net_fees_paise   BIGINT := 0;
  v_total_collected_paise  BIGINT := 0;
  v_total_pending_paise    BIGINT := 0;
  v_total_overdue_paise    BIGINT := 0;
  v_total_advance_credit   BIGINT := 0;
  v_total_net_pending_paise BIGINT := 0;

  v_fully_paid_cnt         INT := 0;
  v_with_dues_cnt          INT := 0;
  v_partially_paid_cnt     INT := 0;
  v_upcoming_cnt           INT := 0;
  v_overdue_cnt            INT := 0;

  v_total_filtered_count   INT := 0;
  v_students_json          JSONB := '[]'::JSONB;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  v_today_date := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;

  IF v_effective_ay_id IS NULL THEN
    SELECT id, COALESCE(label, 'Current Year')
    INTO v_effective_ay_id, v_effective_ay_name
    FROM public.academic_years
    WHERE school_id = p_school_id AND is_current = true
    LIMIT 1;

    IF v_effective_ay_id IS NULL THEN
      SELECT id, COALESCE(label, 'Academic Year')
      INTO v_effective_ay_id, v_effective_ay_name
      FROM public.academic_years
      WHERE school_id = p_school_id
      ORDER BY created_at DESC
      LIMIT 1;
    END IF;
  ELSE
    SELECT COALESCE(label, 'Academic Year')
    INTO v_effective_ay_name
    FROM public.academic_years
    WHERE id = v_effective_ay_id AND school_id = p_school_id;
  END IF;

  CREATE TEMP TABLE temp_student_fee_base ON COMMIT DROP AS
  WITH base_enrollments AS (
    SELECT DISTINCT ON (se.student_id)
      se.student_id,
      se.class_id,
      se.section_id,
      c.name AS class_name,
      sec.name AS section_name
    FROM public.student_enrollments se
    JOIN public.classes c ON c.id = se.class_id
    LEFT JOIN public.sections sec ON sec.id = se.section_id
    WHERE se.school_id = p_school_id
      AND (v_effective_ay_id IS NULL OR se.academic_year_id = v_effective_ay_id)
      AND se.status IN ('active', 'enrolled')
    ORDER BY se.student_id, se.created_at DESC
  ),
  student_dues_agg AS (
    SELECT
      d.student_id,
      COUNT(d.id) AS total_invoices_cnt,
      COALESCE(SUM(d.gross_paise), 0) AS total_gross,
      COALESCE(SUM(d.concession_paise), 0) AS total_concession,
      COALESCE(SUM(d.net_paise), 0) AS total_net,
      COALESCE(SUM(d.paid_paise), 0) AS total_paid,
      COALESCE(SUM(CASE WHEN d.status IN ('waived', 'carried_forward') THEN 0 ELSE d.balance_paise END), 0) AS total_balance,
      COALESCE(SUM(CASE WHEN d.status NOT IN ('waived', 'carried_forward') AND d.due_date < v_today_date AND d.balance_paise > 0 THEN d.balance_paise ELSE 0 END), 0) AS total_overdue,
      MIN(CASE WHEN d.status NOT IN ('waived', 'carried_forward') AND d.balance_paise > 0 THEN d.due_date ELSE NULL END) AS earliest_unpaid_due,
      MIN(CASE WHEN d.status NOT IN ('waived', 'carried_forward') AND d.balance_paise > 0 AND d.due_date < v_today_date THEN d.due_date ELSE NULL END) AS earliest_overdue_date,
      BOOL_OR(d.source = 'transport') AS has_transport_dues,
      BOOL_OR(d.source IN ('carry_forward', 'previous_balance', 'opening_balance')) AS has_carry_forward_due
    FROM public.student_dues d
    WHERE d.school_id = p_school_id
      AND d.status <> 'cancelled'
      AND (v_effective_ay_id IS NULL OR d.academic_year_id = v_effective_ay_id)
    GROUP BY d.student_id
  ),
  credits_agg AS (
    SELECT
      fc.student_id,
      COALESCE(SUM(fc.remaining_paise), 0) AS advance_credit_paise
    FROM public.fee_credits fc
    WHERE fc.school_id = p_school_id
      AND fc.remaining_paise > 0
      AND (v_effective_ay_id IS NULL OR fc.academic_year_id = v_effective_ay_id)
    GROUP BY fc.student_id
  ),
  transport_agg AS (
    SELECT
      ta.student_id,
      true AS has_active_transport
    FROM public.transport_assignments ta
    WHERE ta.school_id = p_school_id AND ta.status = 'active'
    GROUP BY ta.student_id
  ),
  assignments_agg AS (
    SELECT DISTINCT ON (sfa.student_id)
      sfa.student_id,
      fs.name AS fee_structure_name
    FROM public.student_fee_assignments sfa
    JOIN public.fee_structures fs ON fs.id = sfa.structure_id
    WHERE sfa.school_id = p_school_id
      AND sfa.status = 'active'
      AND (v_effective_ay_id IS NULL OR sfa.academic_year_id = v_effective_ay_id)
      AND fs.status = 'active'
    ORDER BY sfa.student_id, sfa.created_at DESC
  ),
  primary_parents AS (
    SELECT DISTINCT ON (sp.student_id)
      sp.student_id,
      p.full_name AS parent_name,
      COALESCE(p.phone, p.whatsapp_phone) AS parent_phone,
      sp.relation AS parent_relation
    FROM public.student_parents sp
    JOIN public.parents p ON p.id = sp.parent_id
    WHERE sp.school_id = p_school_id
      AND p.deleted_at IS NULL
    ORDER BY sp.student_id, sp.is_primary_contact DESC NULLS LAST
  ),
  computed_students AS (
    SELECT
      s.id AS student_id,
      TRIM(CONCAT(COALESCE(s.first_name, ''), ' ', COALESCE(s.last_name, ''))) AS student_name,
      COALESCE(s.admission_no, 'ADM-0000') AS admission_no,
      s.photo_path AS avatar_url,
      s.gender,
      COALESCE(s.status, 'active') AS student_status,
      COALESCE(be.class_id, s.admission_class_id) AS class_id,
      COALESCE(be.class_name, ac.name, 'Unassigned') AS class_name,
      be.section_id,
      COALESCE(be.section_name, '') AS section_name,
      v_effective_ay_id AS academic_year_id,
      v_effective_ay_name AS academic_year_name,
      asg.fee_structure_name AS applicable_fee_structure_name,
      (asg.fee_structure_name IS NOT NULL) AS has_fee_structure,
      COALESCE(ta.has_active_transport, false) AS has_transport,
      COALESCE(pp.parent_name, 'Guardian') AS parent_name,
      COALESCE(pp.parent_phone, 'â€”') AS parent_phone,
      COALESCE(pp.parent_relation, 'Parent') AS parent_relation,
      COALESCE(sda.total_invoices_cnt, 0) AS total_invoices_count,
      CASE WHEN COALESCE(sda.has_carry_forward_due, false) THEN 0 ELSE COALESCE(s.previous_year_balance_paise, 0) END AS unbooked_prev_bal,
      COALESCE(sda.total_gross, 0) AS dues_gross,
      COALESCE(sda.total_concession, 0) AS total_concession_paise,
      COALESCE(sda.total_net, 0) AS dues_net,
      COALESCE(sda.total_paid, 0) AS total_paid_paise,
      COALESCE(sda.total_balance, 0) AS dues_balance,
      COALESCE(sda.total_overdue, 0) AS total_overdue_paise,
      COALESCE(ca.advance_credit_paise, 0) AS advance_credit_paise,
      sda.earliest_unpaid_due AS next_due_date,
      sda.earliest_overdue_date,
      (asg.fee_structure_name IS NULL AND (COALESCE(ta.has_active_transport, false) OR COALESCE(sda.has_transport_dues, false))) AS is_transport_only
    FROM public.students s
    LEFT JOIN public.classes ac ON ac.id = s.admission_class_id
    LEFT JOIN base_enrollments be ON be.student_id = s.id
    LEFT JOIN student_dues_agg sda ON sda.student_id = s.id
    LEFT JOIN credits_agg ca ON ca.student_id = s.id
    LEFT JOIN transport_agg ta ON ta.student_id = s.id
    LEFT JOIN assignments_agg asg ON asg.student_id = s.id
    LEFT JOIN primary_parents pp ON pp.student_id = s.id
    WHERE s.school_id = p_school_id
      AND s.deleted_at IS NULL
      AND (s.status IS NULL OR s.status IN ('active', 'enrolled'))
  )
  SELECT
    cs.student_id,
    cs.student_name,
    cs.admission_no,
    cs.avatar_url,
    cs.gender,
    cs.student_status,
    cs.class_id,
    cs.class_name,
    cs.section_id,
    cs.section_name,
    cs.academic_year_id,
    cs.academic_year_name,
    cs.applicable_fee_structure_name,
    cs.has_fee_structure,
    cs.has_transport,
    cs.parent_name,
    cs.parent_phone,
    cs.parent_relation,
    cs.total_invoices_count,
    (cs.dues_gross + cs.unbooked_prev_bal) AS total_billed_paise,
    cs.total_concession_paise,
    (cs.dues_net + cs.unbooked_prev_bal) AS total_applicable_paise,
    cs.total_paid_paise,
    (cs.dues_balance + cs.unbooked_prev_bal) AS total_pending_paise,
    cs.total_overdue_paise,
    cs.advance_credit_paise,
    GREATEST(0, (cs.dues_balance + cs.unbooked_prev_bal) - cs.advance_credit_paise) AS net_pending_paise,
    GREATEST(0, cs.total_overdue_paise - cs.advance_credit_paise) AS net_overdue_paise,
    cs.next_due_date,
    cs.earliest_overdue_date,
    CASE
      WHEN cs.earliest_overdue_date IS NOT NULL THEN GREATEST(0, (v_today_date - cs.earliest_overdue_date))
      ELSE 0
    END AS overdue_days,
    cs.is_transport_only,
    CASE
      WHEN (cs.dues_gross + cs.unbooked_prev_bal) = 0 AND (cs.dues_net + cs.unbooked_prev_bal) = 0 THEN 'no_dues'
      WHEN (cs.dues_balance + cs.unbooked_prev_bal) = 0 OR ((cs.dues_balance + cs.unbooked_prev_bal) - cs.advance_credit_paise) <= 0 THEN 'fully_paid'
      WHEN (cs.total_overdue_paise - cs.advance_credit_paise) > 0 THEN 'overdue'
      WHEN cs.total_paid_paise > 0 THEN 'partially_paid'
      WHEN cs.next_due_date IS NOT NULL AND cs.next_due_date >= v_today_date THEN 'upcoming'
      ELSE 'pending'
    END AS fee_status
  FROM computed_students cs;

  SELECT
    COUNT(*),
    COALESCE(SUM(CASE WHEN has_fee_structure THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN is_transport_only THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN total_invoices_count > 0 THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(total_billed_paise), 0),
    COALESCE(SUM(total_concession_paise), 0),
    COALESCE(SUM(total_applicable_paise), 0),
    COALESCE(SUM(total_paid_paise), 0),
    COALESCE(SUM(total_pending_paise), 0),
    COALESCE(SUM(net_overdue_paise), 0),
    COALESCE(SUM(advance_credit_paise), 0),
    COALESCE(SUM(net_pending_paise), 0),
    COALESCE(SUM(CASE WHEN fee_status = 'fully_paid' THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN net_pending_paise > 0 THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN fee_status = 'partially_paid' THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN fee_status = 'upcoming' THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN fee_status = 'overdue' OR net_overdue_paise > 0 THEN 1 ELSE 0 END), 0)
  INTO
    v_total_enrolled_count,
    v_structure_assigned_cnt,
    v_transport_only_cnt,
    v_students_invoices_cnt,
    v_total_gross_paise,
    v_total_concessions_paise,
    v_total_net_fees_paise,
    v_total_collected_paise,
    v_total_pending_paise,
    v_total_overdue_paise,
    v_total_advance_credit,
    v_total_net_pending_paise,
    v_fully_paid_cnt,
    v_with_dues_cnt,
    v_partially_paid_cnt,
    v_upcoming_cnt,
    v_overdue_cnt
  FROM temp_student_fee_base;

  IF v_total_overdue_paise > v_total_net_pending_paise THEN
    v_total_overdue_paise := v_total_net_pending_paise;
  END IF;

  CREATE TEMP TABLE temp_filtered_students ON COMMIT DROP AS
  SELECT *
  FROM temp_student_fee_base tb
  WHERE
    (p_class_id IS NULL OR tb.class_id = p_class_id)
    AND (p_section_id IS NULL OR tb.section_id = p_section_id)
    AND (
      p_fee_status = 'all'
      OR (p_fee_status = 'with_dues' AND tb.total_pending_paise > 0)
      OR tb.fee_status = p_fee_status
    )
    AND (
      p_transport_filter = 'all'
      OR (p_transport_filter = 'transport_only' AND tb.has_transport)
      OR (p_transport_filter = 'non_transport' AND NOT tb.has_transport)
    )
    AND (
      p_quick_pill = 'all'
      OR (p_quick_pill = 'structure_assigned' AND tb.has_fee_structure)
      OR (p_quick_pill = 'with_invoices' AND (tb.total_invoices_count > 0 OR tb.total_billed_paise > 0))
      OR (p_quick_pill = 'with_dues' AND tb.total_pending_paise > 0)
      OR (p_quick_pill = 'overdue' AND (tb.fee_status = 'overdue' OR tb.total_overdue_paise > 0))
      OR (p_quick_pill = 'fully_paid' AND (tb.fee_status = 'fully_paid' OR tb.total_pending_paise = 0))
      OR (p_quick_pill = 'partially_paid' AND tb.fee_status = 'partially_paid')
      OR (p_quick_pill = 'upcoming' AND tb.fee_status = 'upcoming')
      OR (p_quick_pill = 'transport_only' AND tb.is_transport_only)
    )
    AND (
      LENGTH(TRIM(p_search)) = 0
      OR tb.student_name ILIKE '%' || TRIM(p_search) || '%'
      OR tb.admission_no ILIKE '%' || TRIM(p_search) || '%'
      OR tb.parent_name ILIKE '%' || TRIM(p_search) || '%'
      OR tb.parent_phone ILIKE '%' || TRIM(p_search) || '%'
      OR tb.class_name ILIKE '%' || TRIM(p_search) || '%'
      OR tb.section_name ILIKE '%' || TRIM(p_search) || '%'
    )
    AND (p_due_date_from IS NULL OR tb.next_due_date >= p_due_date_from)
    AND (p_due_date_to IS NULL OR tb.next_due_date <= p_due_date_to);

  SELECT COUNT(*) INTO v_total_filtered_count FROM temp_filtered_students;

  SELECT COALESCE(
    JSONB_AGG(
      JSONB_BUILD_OBJECT(
        'student_id', t.student_id,
        'student_name', t.student_name,
        'admission_no', t.admission_no,
        'avatar_url', t.avatar_url,
        'gender', t.gender,
        'student_status', t.student_status,
        'class_id', t.class_id,
        'class_name', t.class_name,
        'section_id', t.section_id,
        'section_name', t.section_name,
        'academic_year_id', t.academic_year_id,
        'academic_year_name', t.academic_year_name,
        'applicable_fee_structure_name', COALESCE(t.applicable_fee_structure_name, CASE WHEN t.is_transport_only THEN 'Transport Only' ELSE 'No Fee Structure' END),
        'has_fee_structure', t.has_fee_structure,
        'is_transport_only', t.is_transport_only,
        'parent_name', t.parent_name,
        'parent_phone', t.parent_phone,
        'parent_relation', t.parent_relation,
        'has_transport', t.has_transport,
        'total_billed_paise', t.total_billed_paise,
        'total_concession_paise', t.total_concession_paise,
        'total_applicable_paise', t.total_applicable_paise,
        'total_paid_paise', t.total_paid_paise,
        'total_pending_paise', t.total_pending_paise,
        'total_overdue_paise', t.net_overdue_paise,
        'advance_credit_paise', t.advance_credit_paise,
        'net_pending_paise', t.net_pending_paise,
        'next_due_date', t.next_due_date,
        'overdue_days', t.overdue_days,
        'fee_status', t.fee_status,
        'total_invoices_count', t.total_invoices_count
      )
    ), '[]'::JSONB
  ) INTO v_students_json
  FROM (
    SELECT *
    FROM temp_filtered_students
    ORDER BY
      CASE WHEN p_sort_by = 'student_name' AND p_sort_order = 'asc' THEN student_name END ASC NULLS LAST,
      CASE WHEN p_sort_by = 'student_name' AND p_sort_order = 'desc' THEN student_name END DESC NULLS LAST,
      CASE WHEN p_sort_by = 'class' AND p_sort_order = 'asc' THEN class_name END ASC NULLS LAST,
      CASE WHEN p_sort_by = 'class' AND p_sort_order = 'desc' THEN class_name END DESC NULLS LAST,
      CASE WHEN p_sort_by = 'total_fee' AND p_sort_order = 'asc' THEN total_applicable_paise END ASC NULLS LAST,
      CASE WHEN p_sort_by = 'total_fee' AND p_sort_order = 'desc' THEN total_applicable_paise END DESC NULLS LAST,
      CASE WHEN p_sort_by = 'paid' AND p_sort_order = 'asc' THEN total_paid_paise END ASC NULLS LAST,
      CASE WHEN p_sort_by = 'paid' AND p_sort_order = 'desc' THEN total_paid_paise END DESC NULLS LAST,
      CASE WHEN p_sort_by = 'pending' AND p_sort_order = 'asc' THEN total_pending_paise END ASC NULLS LAST,
      CASE WHEN p_sort_by = 'pending' AND p_sort_order = 'desc' THEN total_pending_paise END DESC NULLS LAST,
      CASE WHEN p_sort_by = 'overdue' AND p_sort_order = 'asc' THEN net_overdue_paise END ASC NULLS LAST,
      CASE WHEN p_sort_by = 'overdue' AND p_sort_order = 'desc' THEN net_overdue_paise END DESC NULLS LAST,
      CASE WHEN p_sort_by = 'next_due_date' AND p_sort_order = 'asc' THEN next_due_date END ASC NULLS LAST,
      CASE WHEN p_sort_by = 'next_due_date' AND p_sort_order = 'desc' THEN next_due_date END DESC NULLS LAST,
      CASE WHEN p_sort_by = 'status' AND p_sort_order = 'asc' THEN fee_status END ASC NULLS LAST,
      CASE WHEN p_sort_by = 'status' AND p_sort_order = 'desc' THEN fee_status END DESC NULLS LAST,
      admission_no ASC
    LIMIT p_limit
    OFFSET p_offset
  ) t;

  RETURN JSONB_BUILD_OBJECT(
    'metrics', JSONB_BUILD_OBJECT(
      'total_enrolled_count', v_total_enrolled_count,
      'structure_assigned_count', v_structure_assigned_cnt,
      'students_with_invoices_count', v_students_invoices_cnt,
      'transport_only_count', v_transport_only_cnt,
      'total_gross_paise', v_total_gross_paise,
      'total_concessions_paise', v_total_concessions_paise,
      'total_fees_paise', v_total_net_fees_paise,
      'total_collected_paise', v_total_collected_paise,
      'total_pending_paise', v_total_pending_paise,
      'total_overdue_paise', v_total_overdue_paise,
      'total_advance_credit_paise', v_total_advance_credit,
      'net_pending_paise', v_total_net_pending_paise,
      'fully_paid_count', v_fully_paid_cnt,
      'with_dues_count', v_with_dues_cnt,
      'partially_paid_count', v_partially_paid_cnt,
      'upcoming_count', v_upcoming_cnt,
      'overdue_count', v_overdue_cnt,
      'total_students_count', v_total_enrolled_count,
      'collection_percentage', CASE WHEN v_total_net_fees_paise > 0 THEN ROUND(((v_total_collected_paise::NUMERIC / v_total_net_fees_paise::NUMERIC) * 100), 1) ELSE 0 END,
      'pending_percentage', CASE WHEN v_total_net_fees_paise > 0 THEN ROUND(((v_total_pending_paise::NUMERIC / v_total_net_fees_paise::NUMERIC) * 100), 1) ELSE 0 END,
      'overdue_percentage', CASE WHEN v_total_net_fees_paise > 0 THEN ROUND(((v_total_overdue_paise::NUMERIC / v_total_net_fees_paise::NUMERIC) * 100), 1) ELSE 0 END,
      'fully_paid_percentage', CASE WHEN v_total_enrolled_count > 0 THEN ROUND(((v_fully_paid_cnt::NUMERIC / v_total_enrolled_count::NUMERIC) * 100), 1) ELSE 0 END,
      'with_dues_percentage', CASE WHEN v_total_enrolled_count > 0 THEN ROUND(((v_with_dues_cnt::NUMERIC / v_total_enrolled_count::NUMERIC) * 100), 1) ELSE 0 END
    ),
    'students', v_students_json,
    'total_count', v_total_filtered_count,
    'limit', p_limit,
    'offset', p_offset
  );
END;
$$;

-- 10. Fix v_fee_outstanding (Include overdue/unpaid alongside pending/partial, keep security_invoker)
CREATE OR REPLACE VIEW public.v_fee_outstanding
WITH (security_invoker = true) AS
SELECT
  d.school_id,
  d.student_id,
  d.academic_year_id,
  (s.first_name || ' ' || s.last_name) AS student_name,
  s.admission_no,
  c.id AS class_id,
  c.name AS class_name,
  sec.name AS section_name,
  s.is_rte,
  SUM(d.gross_paise) AS total_gross_paise,
  SUM(d.concession_paise) AS total_concession_paise,
  SUM(d.net_paise) AS total_net_paise,
  SUM(d.paid_paise) AS total_paid_paise,
  SUM(d.balance_paise) AS total_balance_paise,
  MIN(d.due_date) AS oldest_due_date,
  ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE - MIN(d.due_date)) AS days_overdue,
  CASE
    WHEN ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE - MIN(d.due_date)) <= 30 THEN '0_30'::text
    WHEN ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE - MIN(d.due_date)) <= 60 THEN '31_60'::text
    WHEN ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE - MIN(d.due_date)) <= 90 THEN '61_90'::text
    ELSE '90_plus'::text
  END AS aging_bucket
FROM public.student_dues d
JOIN public.students s ON s.id = d.student_id
LEFT JOIN public.student_enrollments enr ON enr.student_id = d.student_id AND enr.academic_year_id = d.academic_year_id
LEFT JOIN public.classes c ON c.id = COALESCE(enr.class_id, s.admission_class_id)
LEFT JOIN public.sections sec ON sec.id = enr.section_id
WHERE d.status NOT IN ('cancelled', 'waived', 'paid', 'carried_forward')
  AND d.balance_paise > 0
  AND s.deleted_at IS NULL
GROUP BY d.school_id, d.student_id, d.academic_year_id, s.first_name, s.last_name, s.admission_no, c.id, c.name, sec.name, s.is_rte;

CREATE OR REPLACE FUNCTION public.verify_fee_structure_assignments(
  p_school_id UUID,
  p_structure_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_assigned_count INT;
  v_base_dues_count INT;
  v_transport_dues_count INT;
  v_transport_students_count INT;
  v_active_riders_count INT;
  v_students_json JSONB;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  SELECT count(distinct sfa.student_id) INTO v_assigned_count
  FROM public.student_fee_assignments sfa
  WHERE sfa.school_id = p_school_id
    AND sfa.structure_id = p_structure_id
    AND sfa.status = 'active';

  SELECT
    count(distinct sd.id) filter (where sd.source = 'structure'),
    count(distinct sd.id) filter (where sd.source = 'transport'),
    count(distinct sd.student_id) filter (where sd.source = 'transport')
  INTO v_base_dues_count, v_transport_dues_count, v_transport_students_count
  FROM public.student_fee_assignments sfa
  JOIN public.student_dues sd ON sd.student_id = sfa.student_id AND sd.academic_year_id = sfa.academic_year_id
  WHERE sfa.school_id = p_school_id
    AND sfa.structure_id = p_structure_id
    AND sfa.status = 'active';

  SELECT count(distinct ta.student_id) INTO v_active_riders_count
  FROM public.student_fee_assignments sfa
  JOIN public.transport_assignments ta ON ta.student_id = sfa.student_id AND ta.status = 'active' AND ta.monthly_fee_paise > 0
  WHERE sfa.school_id = p_school_id
    AND sfa.structure_id = p_structure_id
    AND sfa.status = 'active';

  SELECT jsonb_agg(sub) INTO v_students_json FROM (
    SELECT
      s.id,
      s.first_name,
      s.last_name,
      s.admission_no,
      count(distinct sd.id) filter (where sd.source = 'structure') as base_dues_count,
      coalesce(sum(sd.gross_paise) filter (where sd.source = 'structure'), 0) as base_paise,
      count(distinct sd.id) filter (where sd.source = 'transport') as transport_dues_count,
      coalesce(sum(sd.gross_paise) filter (where sd.source = 'transport'), 0) as transport_paise,
      (ta.id IS NOT NULL) as has_transport
    FROM public.student_fee_assignments sfa
    JOIN public.students s ON s.id = sfa.student_id
    LEFT JOIN public.student_dues sd ON sd.student_id = sfa.student_id AND sd.academic_year_id = sfa.academic_year_id
    LEFT JOIN public.transport_assignments ta ON ta.student_id = sfa.student_id AND ta.status = 'active' AND ta.monthly_fee_paise > 0
    WHERE sfa.school_id = p_school_id
      AND sfa.structure_id = p_structure_id
      AND sfa.status = 'active'
    GROUP BY s.id, s.first_name, s.last_name, s.admission_no, ta.id
    ORDER BY s.first_name
  ) sub;

  RETURN jsonb_build_object(
    'assigned_students', v_assigned_count,
    'base_dues_count', v_base_dues_count,
    'transport_dues_count', v_transport_dues_count,
    'transport_students_with_dues', v_transport_students_count,
    'active_transport_riders', v_active_riders_count,
    'students', v_students_json
  );
END;
$$;

-- 11. Revoke PUBLIC & anon EXECUTE on all sensitive fee RPCs
REVOKE ALL ON FUNCTION public.get_student_billing_ledger_summary(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_student_billing_ledger_summary(UUID, UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.collect_fees(UUID, UUID, UUID, DATE, BIGINT, TEXT, UUID, UUID, TEXT, TEXT, TEXT, TEXT, JSONB, JSONB, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.collect_fees(UUID, UUID, UUID, DATE, BIGINT, TEXT, UUID, UUID, TEXT, TEXT, TEXT, TEXT, JSONB, JSONB, BIGINT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.cancel_receipt(UUID, UUID, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_receipt(UUID, UUID, TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.cancel_invoice(UUID, UUID[], TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_invoice(UUID, UUID[], TEXT, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.next_receipt_no(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_receipt_no(UUID, UUID, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.next_invoice_no(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_invoice_no(UUID, UUID, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.check_fee_structure_can_delete(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_fee_structure_can_delete(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_fee_dashboard_metrics(UUID, UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_fee_dashboard_metrics(UUID, UUID, UUID, DATE, DATE) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_fee_collections_summary(UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_fee_collections_summary(UUID, UUID, DATE, DATE) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_dashboard_recent_collections(UUID, UUID, UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_recent_collections(UUID, UUID, UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_dashboard_top_pending_dues(UUID, UUID, UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_top_pending_dues(UUID, UUID, UUID, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_student_fee_management_data(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, DATE, DATE, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_student_fee_management_data(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, DATE, DATE, TEXT, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.assign_fee_structure_to_eligible_students(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_fee_structure_to_eligible_students(UUID, UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.preview_fee_structure_assignment(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_fee_structure_assignment(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bulk_assign_fee_structure(UUID, UUID, BOOLEAN, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_assign_fee_structure(UUID, UUID, BOOLEAN, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.verify_fee_structure_assignments(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_fee_structure_assignments(UUID, UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.reserve_counters(UUID, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_counters(UUID, TEXT, INTEGER) TO authenticated, service_role;

-- 12. Tighten Sensitive Fee Table RLS Policies (Finance Staff RBAC)
DROP POLICY IF EXISTS "school_gateway_credentials_school" ON public.school_gateway_credentials;
CREATE POLICY "school_gateway_credentials_finance_admin" ON public.school_gateway_credentials
  FOR ALL TO authenticated
  USING (public.is_school_admin(school_id))
  WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS "Fee settings tenant isolation" ON public.fee_settings;
CREATE POLICY "Fee settings finance read" ON public.fee_settings
  FOR SELECT TO authenticated
  USING (public.is_school_finance_staff(school_id));
CREATE POLICY "Fee settings finance write" ON public.fee_settings
  FOR INSERT TO authenticated
  WITH CHECK (public.is_school_admin(school_id));
CREATE POLICY "Fee settings finance update" ON public.fee_settings
  FOR UPDATE TO authenticated
  USING (public.is_school_admin(school_id))
  WITH CHECK (public.is_school_admin(school_id));

DROP POLICY IF EXISTS "Fee receipts tenant isolation" ON public.fee_receipts;
DROP POLICY IF EXISTS "fee_receipts_school_isolation" ON public.fee_receipts;
CREATE POLICY "fee_receipts_finance_isolation" ON public.fee_receipts
  FOR ALL TO authenticated
  USING (public.is_school_finance_staff(school_id))
  WITH CHECK (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "fee_payments_isolation" ON public.fee_payments;
CREATE POLICY "fee_payments_finance_isolation" ON public.fee_payments
  FOR ALL TO authenticated
  USING (public.is_school_finance_staff(school_id))
  WITH CHECK (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "fee_receipt_items_isolation" ON public.fee_receipt_items;
CREATE POLICY "fee_receipt_items_finance_isolation" ON public.fee_receipt_items
  FOR ALL TO authenticated
  USING (
    public.is_school_finance_staff(school_id)
    OR receipt_id IN (
      SELECT id FROM public.fee_receipts WHERE public.is_school_finance_staff(school_id)
    )
  )
  WITH CHECK (
    public.is_school_finance_staff(school_id)
    OR receipt_id IN (
      SELECT id FROM public.fee_receipts WHERE public.is_school_finance_staff(school_id)
    )
  );

DROP POLICY IF EXISTS "Student dues tenant isolation" ON public.student_dues;
CREATE POLICY "student_dues_finance_isolation" ON public.student_dues
  FOR ALL TO authenticated
  USING (public.is_school_finance_staff(school_id))
  WITH CHECK (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "Fee ledger tenant read" ON public.fee_ledger;
DROP POLICY IF EXISTS "Fee ledger tenant insert" ON public.fee_ledger;
CREATE POLICY "fee_ledger_finance_read" ON public.fee_ledger
  FOR SELECT TO authenticated
  USING (public.is_school_finance_staff(school_id));
CREATE POLICY "fee_ledger_finance_insert" ON public.fee_ledger
  FOR INSERT TO authenticated
  WITH CHECK (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "Fee credits tenant isolation" ON public.fee_credits;
CREATE POLICY "fee_credits_finance_isolation" ON public.fee_credits
  FOR ALL TO authenticated
  USING (public.is_school_finance_staff(school_id))
  WITH CHECK (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "fee_refunds_school" ON public.fee_refunds;
CREATE POLICY "fee_refunds_finance_isolation" ON public.fee_refunds
  FOR ALL TO authenticated
  USING (public.is_school_finance_staff(school_id))
  WITH CHECK (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "Day closings tenant isolation" ON public.day_closings;
DROP POLICY IF EXISTS "day_closings_isolation" ON public.day_closings;
CREATE POLICY "day_closings_finance_isolation" ON public.day_closings
  FOR ALL TO authenticated
  USING (public.is_school_finance_staff(school_id))
  WITH CHECK (public.is_school_finance_staff(school_id));

-- 13. Composite Performance Indexes for Lazy Tab Queries
CREATE INDEX IF NOT EXISTS idx_student_dues_school_student_ay_due
  ON public.student_dues (school_id, student_id, academic_year_id, due_date)
  WHERE status <> 'cancelled';

CREATE INDEX IF NOT EXISTS idx_fee_receipts_school_student_ay_date
  ON public.fee_receipts (school_id, student_id, academic_year_id, receipt_date DESC);

CREATE INDEX IF NOT EXISTS idx_fee_credits_school_student_ay_rem
  ON public.fee_credits (school_id, student_id, academic_year_id)
  WHERE remaining_paise > 0;

CREATE INDEX IF NOT EXISTS idx_student_concessions_school_student_ay
  ON public.student_concessions (school_id, student_id, academic_year_id, status);

NOTIFY pgrst, 'reload schema';
