-- =============================================================================
-- Migration: 20261203000000_previous_year_balance_management.sql
-- Description: Complete, production-ready Previous Year Balance Management System
--              Unified single source of truth on student_dues + fee_ledger +
--              immutable adjustment history + transactional carry-forward links.
-- =============================================================================

-- 1. Extend public.student_dues with Previous Year Balance tracking columns
ALTER TABLE public.student_dues
  ADD COLUMN IF NOT EXISTS original_gross_paise BIGINT,
  ADD COLUMN IF NOT EXISTS entry_source TEXT,
  ADD COLUMN IF NOT EXISTS source_academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_academic_year_label TEXT,
  ADD COLUMN IF NOT EXISTS original_receivable_id UUID REFERENCES public.student_dues(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

-- Composite tenant integrity constraints for new FK columns
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.student_dues'::regclass
      AND conname = 'student_dues_entry_source_check'
  ) THEN
    ALTER TABLE public.student_dues
      ADD CONSTRAINT student_dues_entry_source_check
      CHECK (
        entry_source IS NULL OR entry_source IN (
          'ADMISSION_WIZARD',
          'MANUAL_ENTRY',
          'BULK_ENTRY',
          'EXCEL_IMPORT',
          'CARRY_FORWARD',
          'LEGACY_MIGRATION'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.student_dues'::regclass
      AND conname = 'fk_student_dues_school_source_ay'
  ) THEN
    ALTER TABLE public.student_dues
      ADD CONSTRAINT fk_student_dues_school_source_ay
      FOREIGN KEY (school_id, source_academic_year_id)
      REFERENCES public.academic_years(school_id, id)
      ON DELETE SET NULL (source_academic_year_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.student_dues'::regclass
      AND conname = 'fk_student_dues_school_original_receivable'
  ) THEN
    ALTER TABLE public.student_dues
      ADD CONSTRAINT fk_student_dues_school_original_receivable
      FOREIGN KEY (school_id, original_receivable_id)
      REFERENCES public.student_dues(school_id, id)
      ON DELETE SET NULL (original_receivable_id);
  END IF;
END $$;

-- Backfill original_gross_paise for any existing carry_forward rows
UPDATE public.student_dues
SET original_gross_paise = gross_paise
WHERE source = 'carry_forward'
  AND original_gross_paise IS NULL;

-- Partial unique index for strict idempotency on dues (Admission Wizard / Import / Carry-Forward)
CREATE UNIQUE INDEX IF NOT EXISTS idx_student_dues_school_idempotency
  ON public.student_dues (school_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_student_dues_school_ay_carry_forward
  ON public.student_dues (school_id, academic_year_id, student_id)
  INCLUDE (
    gross_paise, concession_paise, net_paise, paid_paise, balance_paise,
    original_gross_paise, status, entry_source, source_academic_year_id,
    source_academic_year_label, original_receivable_id
  )
  WHERE source = 'carry_forward' AND status <> 'cancelled';

-- 2. Expand fee_ledger entry_type constraint to support PREVIOUS_YEAR_BALANCE classification
ALTER TABLE public.fee_ledger DROP CONSTRAINT IF EXISTS fee_ledger_entry_type_check;
ALTER TABLE public.fee_ledger
  ADD CONSTRAINT fee_ledger_entry_type_check
  CHECK (
    entry_type = ANY (ARRAY[
      'due_created'::text,
      'concession'::text,
      'payment'::text,
      'refund'::text,
      'reversal'::text,
      'waiver'::text,
      'late_fee'::text,
      'adjustment'::text,
      'carry_forward'::text,
      'cancel_due'::text,
      'PREVIOUS_YEAR_BALANCE'::text,
      'previous_year_balance'::text
    ])
  );

-- 3. Immutable Adjustment Audit Table for Previous Year Balances
CREATE TABLE IF NOT EXISTS public.previous_year_balance_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  due_id UUID NOT NULL,
  academic_year_id UUID NOT NULL,
  adjustment_type TEXT NOT NULL CHECK (
    adjustment_type IN ('increase', 'decrease', 'waiver', 'write_off', 'correction')
  ),
  amount_paise BIGINT NOT NULL CHECK (amount_paise <> 0),
  before_gross_paise BIGINT NOT NULL,
  after_gross_paise BIGINT NOT NULL,
  before_concession_paise BIGINT NOT NULL,
  after_concession_paise BIGINT NOT NULL,
  before_net_paise BIGINT NOT NULL,
  after_net_paise BIGINT NOT NULL,
  reason TEXT NOT NULL CHECK (length(trim(reason)) >= 3),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_pyb_adj_school_student FOREIGN KEY (school_id, student_id)
    REFERENCES public.students(school_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_pyb_adj_school_due FOREIGN KEY (school_id, due_id)
    REFERENCES public.student_dues(school_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_pyb_adj_school_ay FOREIGN KEY (school_id, academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pyb_adjustments_school_due
  ON public.previous_year_balance_adjustments (school_id, due_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pyb_adjustments_school_student
  ON public.previous_year_balance_adjustments (school_id, student_id, created_at DESC);

ALTER TABLE public.previous_year_balance_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pyb_adjustments_finance_read" ON public.previous_year_balance_adjustments;
CREATE POLICY "pyb_adjustments_finance_read"
  ON public.previous_year_balance_adjustments
  FOR SELECT
  TO authenticated
  USING (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "pyb_adjustments_finance_insert" ON public.previous_year_balance_adjustments;
CREATE POLICY "pyb_adjustments_finance_insert"
  ON public.previous_year_balance_adjustments
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_school_finance_staff(school_id));

-- 4. Carry-Forward Batch & Receivable Link Tables (prevents double carry-forward)
CREATE TABLE IF NOT EXISTS public.fee_carry_forward_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  source_academic_year_id UUID NOT NULL,
  target_academic_year_id UUID NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('individual', 'bulk')),
  total_students INT NOT NULL DEFAULT 0,
  total_carried_paise BIGINT NOT NULL DEFAULT 0,
  summary JSONB,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_cf_distinct_years CHECK (source_academic_year_id <> target_academic_year_id),
  CONSTRAINT fk_cf_batch_school_src_ay FOREIGN KEY (school_id, source_academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_cf_batch_school_tgt_ay FOREIGN KEY (school_id, target_academic_year_id)
    REFERENCES public.academic_years(school_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.fee_carry_forward_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL REFERENCES public.fee_carry_forward_batches(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  source_academic_year_id UUID NOT NULL,
  target_academic_year_id UUID NOT NULL,
  original_due_id UUID NOT NULL,
  carry_forward_due_id UUID NOT NULL,
  carried_paise BIGINT NOT NULL CHECK (carried_paise > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_cf_original_due_target_year UNIQUE (school_id, original_due_id, target_academic_year_id),
  CONSTRAINT fk_cf_link_school_student FOREIGN KEY (school_id, student_id)
    REFERENCES public.students(school_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_cf_link_school_orig_due FOREIGN KEY (school_id, original_due_id)
    REFERENCES public.student_dues(school_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_cf_link_school_cf_due FOREIGN KEY (school_id, carry_forward_due_id)
    REFERENCES public.student_dues(school_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_cf_links_school_target_student
  ON public.fee_carry_forward_links (school_id, target_academic_year_id, student_id);

ALTER TABLE public.fee_carry_forward_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_carry_forward_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cf_batches_finance_isolation" ON public.fee_carry_forward_batches;
CREATE POLICY "cf_batches_finance_isolation"
  ON public.fee_carry_forward_batches
  FOR ALL
  TO authenticated
  USING (public.is_school_finance_staff(school_id))
  WITH CHECK (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "cf_links_finance_isolation" ON public.fee_carry_forward_links;
CREATE POLICY "cf_links_finance_isolation"
  ON public.fee_carry_forward_links
  FOR ALL
  TO authenticated
  USING (public.is_school_finance_staff(school_id))
  WITH CHECK (public.is_school_finance_staff(school_id));

-- 5. Sync Helper & Trigger to keep students.previous_year_balance_paise reconciled
CREATE OR REPLACE FUNCTION public.sync_student_previous_year_balance_cache(
  p_school_id UUID,
  p_student_id UUID
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total_outstanding BIGINT := 0;
BEGIN
  IF p_school_id IS NULL OR p_student_id IS NULL THEN
    RETURN 0;
  END IF;

  SELECT COALESCE(SUM(balance_paise), 0)
  INTO v_total_outstanding
  FROM public.student_dues
  WHERE school_id = p_school_id
    AND student_id = p_student_id
    AND source = 'carry_forward'
    AND status IN ('pending', 'partial');

  UPDATE public.students
  SET previous_year_balance_paise = GREATEST(0, v_total_outstanding),
      updated_at = now()
  WHERE school_id = p_school_id
    AND id = p_student_id;

  RETURN GREATEST(0, v_total_outstanding);
END;
$$;

REVOKE ALL ON FUNCTION public.sync_student_previous_year_balance_cache(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_student_previous_year_balance_cache(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.trg_sync_student_prev_bal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_school_id UUID;
  v_student_id UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.source = 'carry_forward' THEN
      PERFORM public.sync_student_previous_year_balance_cache(OLD.school_id, OLD.student_id);
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.source = 'carry_forward' OR (TG_OP = 'UPDATE' AND OLD.source = 'carry_forward') THEN
    v_school_id := NEW.school_id;
    v_student_id := NEW.student_id;
    PERFORM public.sync_student_previous_year_balance_cache(v_school_id, v_student_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_student_dues_sync_prev_bal ON public.student_dues;
CREATE TRIGGER trg_student_dues_sync_prev_bal
  AFTER INSERT OR UPDATE OR DELETE ON public.student_dues
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_student_prev_bal();

-- 6. Internal helper to resolve or create the system `prev_year_dues` head
CREATE OR REPLACE FUNCTION public.ensure_prev_year_dues_head(p_school_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_head_id UUID;
BEGIN
  SELECT id INTO v_head_id
  FROM public.fee_heads
  WHERE school_id = p_school_id
    AND code = 'prev_year_dues'
  LIMIT 1;

  IF v_head_id IS NULL THEN
    INSERT INTO public.fee_heads (
      id, school_id, name, code, kind, is_refundable, rte_waivable,
      is_system, display_order, is_active, created_at, updated_at
    ) VALUES (
      gen_random_uuid(), p_school_id, 'Previous Year Dues', 'prev_year_dues',
      'one_time', false, false, true, 1020, true, now(), now()
    )
    ON CONFLICT (school_id, code) DO UPDATE SET name = EXCLUDED.name
    RETURNING id INTO v_head_id;
  END IF;

  RETURN v_head_id;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_prev_year_dues_head(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_prev_year_dues_head(UUID) TO authenticated, service_role;

-- 7. RPC: Record Previous Year Balance (Admission Wizard / Manual / Bulk / Excel Import)
CREATE OR REPLACE FUNCTION public.record_previous_year_balance(
  p_school_id UUID,
  p_student_id UUID,
  p_current_academic_year_id UUID,
  p_source_academic_year_label TEXT,
  p_amount_paise BIGINT,
  p_source_academic_year_id UUID DEFAULT NULL,
  p_entry_source TEXT DEFAULT 'MANUAL_ENTRY',
  p_remarks TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL,
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing RECORD;
  v_head_id UUID;
  v_due_id UUID;
  v_today DATE;
  v_clean_label TEXT;
  v_desc TEXT;
  v_src_ay_id UUID := p_source_academic_year_id;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Previous year balance amount must be greater than zero';
  END IF;

  v_clean_label := NULLIF(TRIM(COALESCE(p_source_academic_year_label, '')), '');
  IF v_clean_label IS NULL AND v_src_ay_id IS NOT NULL THEN
    SELECT label INTO v_clean_label
    FROM public.academic_years
    WHERE school_id = p_school_id AND id = v_src_ay_id;
  END IF;

  IF v_clean_label IS NULL THEN
    RAISE EXCEPTION 'Previous academic year label is required when balance is greater than zero';
  END IF;

  -- Verify student belongs to school
  IF NOT EXISTS (
    SELECT 1 FROM public.students
    WHERE id = p_student_id AND school_id = p_school_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Student not found in school %', p_school_id;
  END IF;

  -- Verify current/destination academic year belongs to school
  IF NOT EXISTS (
    SELECT 1 FROM public.academic_years
    WHERE id = p_current_academic_year_id AND school_id = p_school_id
  ) THEN
    RAISE EXCEPTION 'Target academic year does not belong to school %', p_school_id;
  END IF;

  -- Resolve optional source academic year id if label matches a known academic year
  IF v_src_ay_id IS NULL THEN
    SELECT id INTO v_src_ay_id
    FROM public.academic_years
    WHERE school_id = p_school_id
      AND LOWER(TRIM(label)) = LOWER(v_clean_label)
    LIMIT 1;
  END IF;

  -- 1. Idempotency key check
  IF p_idempotency_key IS NOT NULL AND TRIM(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing
    FROM public.student_dues
    WHERE school_id = p_school_id
      AND idempotency_key = p_idempotency_key;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'due_id', v_existing.id,
        'idempotent', true,
        'amount_paise', v_existing.net_paise
      );
    END IF;
  END IF;

  -- 2. Prevent silent overwrite / duplicate entry for same student + current AY + source year label
  SELECT * INTO v_existing
  FROM public.student_dues
  WHERE school_id = p_school_id
    AND student_id = p_student_id
    AND academic_year_id = p_current_academic_year_id
    AND source = 'carry_forward'
    AND status <> 'cancelled'
    AND COALESCE(source_academic_year_label, '') = v_clean_label
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'DUPLICATE_PREVIOUS_BALANCE: An active previous year balance for session % already exists for this student. Use the Adjust Balance action for authorized modifications.', v_clean_label;
  END IF;

  v_head_id := public.ensure_prev_year_dues_head(p_school_id);
  v_today := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_due_id := gen_random_uuid();
  v_desc := CASE
    WHEN NULLIF(TRIM(COALESCE(p_remarks, '')), '') IS NOT NULL THEN
      'Previous Year Balance (' || v_clean_label || ') - ' || TRIM(p_remarks)
    ELSE
      'Previous Year Balance (' || v_clean_label || ')'
  END;

  INSERT INTO public.student_dues (
    id, school_id, student_id, academic_year_id, fee_head_id, term_id,
    source, source_ref, description,
    gross_paise, original_gross_paise, concession_paise, net_paise, paid_paise, balance_paise,
    due_date, status, entry_source, source_academic_year_id, source_academic_year_label,
    idempotency_key, created_by, created_at, updated_at
  ) VALUES (
    v_due_id, p_school_id, p_student_id, p_current_academic_year_id, v_head_id, NULL,
    'carry_forward', NULL, v_desc,
    p_amount_paise, p_amount_paise, 0, p_amount_paise, 0, p_amount_paise,
    v_today, 'pending', COALESCE(p_entry_source, 'MANUAL_ENTRY'), v_src_ay_id, v_clean_label,
    NULLIF(TRIM(COALESCE(p_idempotency_key, '')), ''), p_actor_id, now(), now()
  );

  INSERT INTO public.fee_ledger (
    id, school_id, student_id, academic_year_id, due_id, receipt_id,
    entry_type, amount_paise, note, created_by, created_at
  ) VALUES (
    gen_random_uuid(), p_school_id, p_student_id, p_current_academic_year_id, v_due_id, NULL,
    'PREVIOUS_YEAR_BALANCE', p_amount_paise, v_desc, p_actor_id, now()
  );

  INSERT INTO public.fee_audit_log (
    id, school_id, actor_id, event_type, entity_type, entity_id,
    before_json, after_json, created_at
  ) VALUES (
    gen_random_uuid(), p_school_id, p_actor_id, 'previous_year_balance_created', 'student_due', v_due_id,
    NULL,
    jsonb_build_object(
      'student_id', p_student_id,
      'academic_year_id', p_current_academic_year_id,
      'source_academic_year_label', v_clean_label,
      'amount_paise', p_amount_paise,
      'entry_source', COALESCE(p_entry_source, 'MANUAL_ENTRY'),
      'remarks', p_remarks
    ),
    now()
  );

  RETURN jsonb_build_object(
    'due_id', v_due_id,
    'idempotent', false,
    'amount_paise', p_amount_paise,
    'source_academic_year_label', v_clean_label
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_previous_year_balance(UUID, UUID, UUID, TEXT, BIGINT, UUID, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_previous_year_balance(UUID, UUID, UUID, TEXT, BIGINT, UUID, TEXT, TEXT, TEXT, UUID) TO authenticated, service_role;

-- 8. RPC: Authorized Adjustment of Previous Year Balance (Immutable Audit + No Negative Balance)
CREATE OR REPLACE FUNCTION public.adjust_previous_year_balance(
  p_school_id UUID,
  p_due_id UUID,
  p_adjustment_type TEXT,
  p_signed_amount_paise BIGINT,
  p_reason TEXT,
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_due RECORD;
  v_new_gross BIGINT;
  v_new_concession BIGINT;
  v_new_net BIGINT;
  v_new_balance BIGINT;
  v_new_status TEXT;
  v_adj_id UUID;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Adjustment reason is required (minimum 3 characters)';
  END IF;

  IF p_signed_amount_paise IS NULL OR p_signed_amount_paise = 0 THEN
    RAISE EXCEPTION 'Adjustment amount must be non-zero';
  END IF;

  IF p_adjustment_type NOT IN ('increase', 'decrease', 'waiver', 'write_off', 'correction') THEN
    RAISE EXCEPTION 'Invalid adjustment type: %', p_adjustment_type;
  END IF;

  SELECT * INTO v_due
  FROM public.student_dues
  WHERE id = p_due_id
    AND school_id = p_school_id
    AND source = 'carry_forward'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Previous year balance receivable not found';
  END IF;

  IF v_due.status IN ('cancelled', 'carried_forward') THEN
    RAISE EXCEPTION 'Cannot adjust a % previous year balance receivable', v_due.status;
  END IF;

  v_new_gross := v_due.gross_paise;
  v_new_concession := v_due.concession_paise;

  IF p_adjustment_type = 'increase' OR (p_adjustment_type = 'correction' AND p_signed_amount_paise > 0) THEN
    IF p_signed_amount_paise < 0 THEN
      RAISE EXCEPTION 'Increase adjustment must be a positive amount';
    END IF;
    v_new_gross := v_due.gross_paise + p_signed_amount_paise;
  ELSIF p_adjustment_type IN ('waiver', 'write_off') THEN
    -- Ensure signed amount is negative
    IF p_signed_amount_paise > 0 THEN
      RAISE EXCEPTION 'Waiver or write-off adjustment delta must be negative';
    END IF;
    v_new_concession := v_due.concession_paise + ABS(p_signed_amount_paise);
  ELSE
    -- decrease or negative correction
    IF p_signed_amount_paise > 0 THEN
      RAISE EXCEPTION 'Decrease adjustment delta must be negative';
    END IF;
    v_new_gross := v_due.gross_paise + p_signed_amount_paise;
  END IF;

  v_new_net := v_new_gross - v_new_concession;

  IF v_new_gross < v_new_concession OR v_new_net < 0 THEN
    RAISE EXCEPTION 'Adjustment would result in negative receivable balance';
  END IF;

  IF v_new_net < v_due.paid_paise THEN
    RAISE EXCEPTION 'Adjusted balance (%) cannot be less than amount already paid (%)', v_new_net, v_due.paid_paise;
  END IF;

  v_new_balance := v_new_net - v_due.paid_paise;

  IF v_new_balance = 0 AND v_due.paid_paise = 0 AND p_adjustment_type IN ('waiver', 'write_off') THEN
    v_new_status := 'waived';
  ELSIF v_new_balance = 0 THEN
    v_new_status := 'paid';
  ELSIF v_due.paid_paise > 0 THEN
    v_new_status := 'partial';
  ELSE
    v_new_status := 'pending';
  END IF;

  UPDATE public.student_dues
  SET gross_paise = v_new_gross,
      original_gross_paise = COALESCE(original_gross_paise, v_due.gross_paise),
      concession_paise = v_new_concession,
      net_paise = v_new_net,
      balance_paise = v_new_balance,
      status = v_new_status,
      updated_at = now()
  WHERE id = v_due.id;

  v_adj_id := gen_random_uuid();
  INSERT INTO public.previous_year_balance_adjustments (
    id, school_id, student_id, due_id, academic_year_id,
    adjustment_type, amount_paise,
    before_gross_paise, after_gross_paise,
    before_concession_paise, after_concession_paise,
    before_net_paise, after_net_paise,
    reason, created_by, created_at
  ) VALUES (
    v_adj_id, p_school_id, v_due.student_id, v_due.id, v_due.academic_year_id,
    p_adjustment_type, p_signed_amount_paise,
    v_due.gross_paise, v_new_gross,
    v_due.concession_paise, v_new_concession,
    v_due.net_paise, v_new_net,
    trim(p_reason), p_actor_id, now()
  );

  INSERT INTO public.fee_ledger (
    id, school_id, student_id, academic_year_id, due_id, receipt_id,
    entry_type, amount_paise, note, created_by, created_at
  ) VALUES (
    gen_random_uuid(), p_school_id, v_due.student_id, v_due.academic_year_id, v_due.id, NULL,
    'adjustment', p_signed_amount_paise,
    'PYB ' || p_adjustment_type || ': ' || trim(p_reason),
    p_actor_id, now()
  );

  INSERT INTO public.fee_audit_log (
    id, school_id, actor_id, event_type, entity_type, entity_id,
    before_json, after_json, created_at
  ) VALUES (
    gen_random_uuid(), p_school_id, p_actor_id, 'previous_year_balance_adjusted', 'student_due', v_due.id,
    jsonb_build_object(
      'gross_paise', v_due.gross_paise,
      'concession_paise', v_due.concession_paise,
      'net_paise', v_due.net_paise,
      'balance_paise', v_due.balance_paise,
      'status', v_due.status
    ),
    jsonb_build_object(
      'adjustment_id', v_adj_id,
      'adjustment_type', p_adjustment_type,
      'amount_paise', p_signed_amount_paise,
      'reason', trim(p_reason),
      'gross_paise', v_new_gross,
      'concession_paise', v_new_concession,
      'net_paise', v_new_net,
      'balance_paise', v_new_balance,
      'status', v_new_status
    ),
    now()
  );

  RETURN jsonb_build_object(
    'adjustment_id', v_adj_id,
    'due_id', v_due.id,
    'before_net_paise', v_due.net_paise,
    'after_net_paise', v_new_net,
    'balance_paise', v_new_balance,
    'status', v_new_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_previous_year_balance(UUID, UUID, TEXT, BIGINT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_previous_year_balance(UUID, UUID, TEXT, BIGINT, TEXT, UUID) TO authenticated, service_role;

-- 9. RPC: Preview & Execute Transactional Idempotent Carry Forward
CREATE OR REPLACE FUNCTION public.preview_previous_year_carry_forward(
  p_school_id UUID,
  p_source_year_id UUID,
  p_target_year_id UUID,
  p_student_ids UUID[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_src_label TEXT;
  v_tgt_label TEXT;
  v_students JSONB := '[]'::JSONB;
  v_excluded JSONB := '[]'::JSONB;
  v_errors JSONB := '[]'::JSONB;
  v_total_outstanding BIGINT := 0;
  v_previously_carried BIGINT := 0;
  v_new_carry_amount BIGINT := 0;
  v_eligible_count INT := 0;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  IF p_source_year_id = p_target_year_id THEN
    RETURN jsonb_build_object(
      'source_academic_year_id', p_source_year_id,
      'target_academic_year_id', p_target_year_id,
      'eligible_students_count', 0,
      'total_outstanding_paise', 0,
      'previously_carried_forward_paise', 0,
      'new_carry_forward_paise', 0,
      'students', '[]'::JSONB,
      'excluded_records', '[]'::JSONB,
      'validation_errors', jsonb_build_array('Source and destination academic years must be different.')
    );
  END IF;

  SELECT label INTO v_src_label FROM public.academic_years WHERE id = p_source_year_id AND school_id = p_school_id;
  SELECT label INTO v_tgt_label FROM public.academic_years WHERE id = p_target_year_id AND school_id = p_school_id;

  IF v_src_label IS NULL OR v_tgt_label IS NULL THEN
    RETURN jsonb_build_object(
      'source_academic_year_id', p_source_year_id,
      'target_academic_year_id', p_target_year_id,
      'eligible_students_count', 0,
      'total_outstanding_paise', 0,
      'previously_carried_forward_paise', 0,
      'new_carry_forward_paise', 0,
      'students', '[]'::JSONB,
      'excluded_records', '[]'::JSONB,
      'validation_errors', jsonb_build_array('Invalid source or destination academic year for this school.')
    );
  END IF;

  WITH latest_enr AS (
    SELECT DISTINCT ON (se.student_id)
      se.student_id, se.class_id, se.section_id
    FROM public.student_enrollments se
    WHERE se.school_id = p_school_id
      AND se.academic_year_id = p_source_year_id
    ORDER BY se.student_id, se.created_at DESC
  ),
  src_dues AS (
    SELECT
      d.*,
      EXISTS (
        SELECT 1 FROM public.fee_carry_forward_links cfl
        WHERE cfl.school_id = p_school_id
          AND cfl.original_due_id = d.id
          AND cfl.target_academic_year_id = p_target_year_id
      ) AS already_linked
    FROM public.student_dues d
    WHERE d.school_id = p_school_id
      AND d.academic_year_id = p_source_year_id
      AND (p_student_ids IS NULL OR d.student_id = ANY(p_student_ids))
  ),
  student_agg AS (
    SELECT
      s.id AS student_id,
      s.admission_no,
      TRIM(CONCAT_WS(' ', s.first_name, s.middle_name, s.last_name)) AS student_name,
      COALESCE(c.name, '—') AS class_name,
      COALESCE(sec.name, '') AS section_name,
      COALESCE(SUM(CASE WHEN sd.status IN ('pending', 'partial') AND sd.balance_paise > 0 AND NOT sd.already_linked THEN sd.balance_paise ELSE 0 END), 0) AS new_carry_paise,
      COALESCE(SUM(CASE WHEN sd.status IN ('pending', 'partial') AND sd.balance_paise > 0 AND NOT sd.already_linked AND sd.source = 'carry_forward' THEN sd.balance_paise ELSE 0 END), 0) AS historical_unpaid_paise,
      COALESCE(SUM(CASE WHEN sd.status IN ('pending', 'partial') AND sd.balance_paise > 0 AND NOT sd.already_linked AND sd.source <> 'carry_forward' THEN sd.balance_paise ELSE 0 END), 0) AS current_year_unpaid_paise,
      COUNT(*) FILTER (WHERE sd.status IN ('pending', 'partial') AND sd.balance_paise > 0 AND NOT sd.already_linked) AS eligible_dues_count,
      COALESCE((
        SELECT SUM(cfl.carried_paise)
        FROM public.fee_carry_forward_links cfl
        WHERE cfl.school_id = p_school_id
          AND cfl.student_id = s.id
          AND cfl.source_academic_year_id = p_source_year_id
          AND cfl.target_academic_year_id = p_target_year_id
      ), 0) AS already_carried_paise
    FROM public.students s
    JOIN src_dues sd ON sd.student_id = s.id
    LEFT JOIN latest_enr le ON le.student_id = s.id
    LEFT JOIN public.classes c ON c.id = COALESCE(le.class_id, s.admission_class_id)
    LEFT JOIN public.class_sections sec ON sec.id = le.section_id
    WHERE s.school_id = p_school_id
      AND s.deleted_at IS NULL
    GROUP BY s.id, s.admission_no, s.first_name, s.middle_name, s.last_name, c.name, sec.name
  )
  SELECT
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'student_id', student_id,
        'admission_no', admission_no,
        'student_name', student_name,
        'class_name', CASE WHEN section_name <> '' THEN class_name || ' - ' || section_name ELSE class_name END,
        'current_year_unpaid_paise', current_year_unpaid_paise,
        'historical_unpaid_paise', historical_unpaid_paise,
        'new_carry_paise', new_carry_paise,
        'already_carried_paise', already_carried_paise,
        'eligible_dues_count', eligible_dues_count
      ) ORDER BY new_carry_paise DESC, student_name ASC
    ) FILTER (WHERE new_carry_paise > 0 OR already_carried_paise > 0), '[]'::JSONB),
    COALESCE(SUM(new_carry_paise), 0),
    COALESCE(SUM(already_carried_paise), 0),
    COUNT(*) FILTER (WHERE new_carry_paise > 0)::INT
  INTO v_students, v_new_carry_amount, v_previously_carried, v_eligible_count
  FROM student_agg;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'reason', CASE
        WHEN d.status = 'cancelled' THEN 'Cancelled charge'
        WHEN d.status = 'waived' THEN 'Waived charge'
        WHEN d.status = 'paid' THEN 'Settled fee'
        WHEN d.status = 'carried_forward' THEN 'Already carried forward'
        ELSE 'Zero balance'
      END,
      'count', cnt,
      'amount_paise', amt
    )
  ), '[]'::JSONB)
  INTO v_excluded
  FROM (
    SELECT
      status,
      COUNT(*)::INT AS cnt,
      COALESCE(SUM(net_paise), 0) AS amt
    FROM public.student_dues d
    WHERE d.school_id = p_school_id
      AND d.academic_year_id = p_source_year_id
      AND (p_student_ids IS NULL OR d.student_id = ANY(p_student_ids))
      AND (d.status IN ('cancelled', 'waived', 'paid', 'carried_forward') OR d.balance_paise <= 0)
    GROUP BY status
  ) d;

  v_total_outstanding := v_new_carry_amount + v_previously_carried;

  RETURN jsonb_build_object(
    'source_academic_year_id', p_source_year_id,
    'source_academic_year_label', v_src_label,
    'target_academic_year_id', p_target_year_id,
    'target_academic_year_label', v_tgt_label,
    'eligible_students_count', v_eligible_count,
    'total_outstanding_paise', v_total_outstanding,
    'previously_carried_forward_paise', v_previously_carried,
    'new_carry_forward_paise', v_new_carry_amount,
    'students', v_students,
    'excluded_records', v_excluded,
    'validation_errors', v_errors
  );
END;
$$;

REVOKE ALL ON FUNCTION public.preview_previous_year_carry_forward(UUID, UUID, UUID, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_previous_year_carry_forward(UUID, UUID, UUID, UUID[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.execute_previous_year_carry_forward(
  p_school_id UUID,
  p_source_year_id UUID,
  p_target_year_id UUID,
  p_student_ids UUID[] DEFAULT NULL,
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_src_label TEXT;
  v_tgt_label TEXT;
  v_head_id UUID;
  v_batch_id UUID := gen_random_uuid();
  v_today DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_stu RECORD;
  v_due RECORD;
  v_cf_due_id UUID;
  v_total_students INT := 0;
  v_total_carried BIGINT := 0;
  v_dues_created INT := 0;
  v_skipped_duplicates INT := 0;
  v_origin_label TEXT;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  IF p_source_year_id = p_target_year_id THEN
    RAISE EXCEPTION 'Source and destination academic years must be different';
  END IF;

  SELECT label INTO v_src_label FROM public.academic_years WHERE id = p_source_year_id AND school_id = p_school_id;
  SELECT label INTO v_tgt_label FROM public.academic_years WHERE id = p_target_year_id AND school_id = p_school_id;

  IF v_src_label IS NULL OR v_tgt_label IS NULL THEN
    RAISE EXCEPTION 'Invalid source or destination academic year';
  END IF;

  v_head_id := public.ensure_prev_year_dues_head(p_school_id);

  INSERT INTO public.fee_carry_forward_batches (
    id, school_id, source_academic_year_id, target_academic_year_id,
    mode, total_students, total_carried_paise, created_by, created_at
  ) VALUES (
    v_batch_id, p_school_id, p_source_year_id, p_target_year_id,
    CASE WHEN p_student_ids IS NOT NULL AND array_length(p_student_ids, 1) = 1 THEN 'individual' ELSE 'bulk' END,
    0, 0, p_actor_id, now()
  );

  -- Lock eligible dues deterministically in order
  FOR v_stu IN
    SELECT DISTINCT d.student_id
    FROM public.student_dues d
    JOIN public.students s ON s.id = d.student_id AND s.school_id = d.school_id
    WHERE d.school_id = p_school_id
      AND d.academic_year_id = p_source_year_id
      AND d.status IN ('pending', 'partial')
      AND d.balance_paise > 0
      AND s.deleted_at IS NULL
      AND (p_student_ids IS NULL OR d.student_id = ANY(p_student_ids))
    ORDER BY d.student_id
  LOOP
    DECLARE
      v_stu_total BIGINT := 0;
      v_orig_due_ids UUID[] := '{}';
      v_first_orig_id UUID := NULL;
      v_idemp_key TEXT := 'cf:' || p_school_id::TEXT || ':' || p_source_year_id::TEXT || ':' || p_target_year_id::TEXT || ':' || v_stu.student_id::TEXT;
    BEGIN
      v_origin_label := v_src_label;

      FOR v_due IN
        SELECT *
        FROM public.student_dues
        WHERE school_id = p_school_id
          AND student_id = v_stu.student_id
          AND academic_year_id = p_source_year_id
          AND status IN ('pending', 'partial')
          AND balance_paise > 0
        ORDER BY due_date ASC, id ASC
        FOR UPDATE
      LOOP
        IF EXISTS (
          SELECT 1 FROM public.fee_carry_forward_links
          WHERE school_id = p_school_id
            AND original_due_id = v_due.id
            AND target_academic_year_id = p_target_year_id
        ) THEN
          v_skipped_duplicates := v_skipped_duplicates + 1;
          CONTINUE;
        END IF;

        IF v_first_orig_id IS NULL THEN
          v_first_orig_id := COALESCE(v_due.original_receivable_id, v_due.id);
          IF v_due.source = 'carry_forward' AND NULLIF(TRIM(COALESCE(v_due.source_academic_year_label, '')), '') IS NOT NULL THEN
            v_origin_label := v_due.source_academic_year_label;
          END IF;
        END IF;

        v_stu_total := v_stu_total + v_due.balance_paise;
        v_orig_due_ids := array_append(v_orig_due_ids, v_due.id);
      END LOOP;

      IF v_stu_total <= 0 THEN
        CONTINUE;
      END IF;

      -- Check if target due already exists for this batch idempotency key
      SELECT id INTO v_cf_due_id
      FROM public.student_dues
      WHERE school_id = p_school_id
        AND idempotency_key = v_idemp_key;

      IF v_cf_due_id IS NOT NULL THEN
        v_skipped_duplicates := v_skipped_duplicates + 1;
        CONTINUE;
      END IF;

      v_cf_due_id := gen_random_uuid();

      INSERT INTO public.student_dues (
        id, school_id, student_id, academic_year_id, fee_head_id, term_id,
        source, source_ref, description,
        gross_paise, original_gross_paise, concession_paise, net_paise, paid_paise, balance_paise,
        due_date, status, entry_source, source_academic_year_id, source_academic_year_label,
        original_receivable_id, idempotency_key, created_by, created_at, updated_at
      ) VALUES (
        v_cf_due_id, p_school_id, v_stu.student_id, p_target_year_id, v_head_id, NULL,
        'carry_forward', v_batch_id,
        'Previous Year Balance (' || v_src_label || ' → ' || v_tgt_label || ')',
        v_stu_total, v_stu_total, 0, v_stu_total, 0, v_stu_total,
        v_today, 'pending', 'CARRY_FORWARD', p_source_year_id, v_origin_label,
        v_first_orig_id, v_idemp_key, p_actor_id, now(), now()
      );

      -- Mark each original due carried_forward and insert link
      INSERT INTO public.fee_carry_forward_links (
        id, school_id, batch_id, student_id,
        source_academic_year_id, target_academic_year_id,
        original_due_id, carry_forward_due_id, carried_paise, created_at
      )
      SELECT
        gen_random_uuid(), p_school_id, v_batch_id, v_stu.student_id,
        p_source_year_id, p_target_year_id,
        d.id, v_cf_due_id, d.balance_paise, now()
      FROM public.student_dues d
      WHERE d.school_id = p_school_id
        AND d.id = ANY(v_orig_due_ids);

      UPDATE public.student_dues
      SET status = 'carried_forward',
          updated_at = now()
      WHERE school_id = p_school_id
        AND id = ANY(v_orig_due_ids);

      -- Clearing ledger entry in source academic year + PREVIOUS_YEAR_BALANCE entry in destination year
      INSERT INTO public.fee_ledger (
        id, school_id, student_id, academic_year_id, due_id, receipt_id,
        entry_type, amount_paise, note, created_by, created_at
      ) VALUES
      (
        gen_random_uuid(), p_school_id, v_stu.student_id, p_source_year_id, v_first_orig_id, NULL,
        'carry_forward', -v_stu_total,
        'Carried forward to ' || v_tgt_label,
        p_actor_id, now()
      ),
      (
        gen_random_uuid(), p_school_id, v_stu.student_id, p_target_year_id, v_cf_due_id, NULL,
        'PREVIOUS_YEAR_BALANCE', v_stu_total,
        'Carried forward from ' || v_src_label,
        p_actor_id, now()
      );

      v_total_students := v_total_students + 1;
      v_total_carried := v_total_carried + v_stu_total;
      v_dues_created := v_dues_created + 1;
    END;
  END LOOP;

  UPDATE public.fee_carry_forward_batches
  SET total_students = v_total_students,
      total_carried_paise = v_total_carried,
      summary = jsonb_build_object(
        'dues_created', v_dues_created,
        'skipped_duplicates', v_skipped_duplicates,
        'source_label', v_src_label,
        'target_label', v_tgt_label
      )
  WHERE id = v_batch_id;

  INSERT INTO public.fee_audit_log (
    id, school_id, actor_id, event_type, entity_type, entity_id,
    before_json, after_json, created_at
  ) VALUES (
    gen_random_uuid(), p_school_id, p_actor_id, 'previous_year_carry_forward_executed', 'carry_forward_batch', v_batch_id,
    NULL,
    jsonb_build_object(
      'source_academic_year_id', p_source_year_id,
      'target_academic_year_id', p_target_year_id,
      'students_processed', v_total_students,
      'total_carried_paise', v_total_carried,
      'skipped_duplicates', v_skipped_duplicates
    ),
    now()
  );

  RETURN jsonb_build_object(
    'batch_id', v_batch_id,
    'students_processed', v_total_students,
    'dues_created', v_dues_created,
    'skipped_duplicates', v_skipped_duplicates,
    'total_carried_paise', v_total_carried
  );
END;
$$;

REVOKE ALL ON FUNCTION public.execute_previous_year_carry_forward(UUID, UUID, UUID, UUID[], UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.execute_previous_year_carry_forward(UUID, UUID, UUID, UUID[], UUID) TO authenticated, service_role;

-- 10. Enhance get_fee_dashboard_metrics to cleanly expose separated Current Year vs Previous Year metrics
CREATE OR REPLACE FUNCTION public.get_fee_dashboard_metrics(
  p_school_id uuid,
  p_academic_year_id uuid DEFAULT NULL::uuid,
  p_class_id uuid DEFAULT NULL::uuid,
  p_start_date date DEFAULT NULL::date,
  p_end_date date DEFAULT NULL::date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today_date                 DATE;
  v_cur_month_start            DATE;
  v_prev_month_start           DATE;
  v_prev_month_end             DATE;
  v_trend_start                DATE;
  v_trend_end                  DATE;

  v_total_collected_paise      BIGINT := 0;
  v_refunded_paise             BIGINT := 0;
  v_month_collected_paise      BIGINT := 0;
  v_prev_collected_paise       BIGINT := 0;
  v_today_collected_paise      BIGINT := 0;

  v_gross_billed_paise         BIGINT := 0;
  v_concessions_paise          BIGINT := 0;
  v_net_billed_paise           BIGINT := 0;
  v_allocated_paid_paise       BIGINT := 0;
  v_gross_outstanding_paise    BIGINT := 0;
  v_total_outstanding_paise    BIGINT := 0;
  v_gross_overdue_paise        BIGINT := 0;
  v_total_overdue_paise        BIGINT := 0;
  v_pending_current_paise      BIGINT := 0;
  v_total_advance_credit       BIGINT := 0;
  v_eligible_advance_credit    BIGINT := 0;

  v_cur_yr_gross_paise         BIGINT := 0;
  v_cur_yr_net_paise           BIGINT := 0;
  v_cur_yr_paid_paise          BIGINT := 0;
  v_cur_yr_outstanding_paise   BIGINT := 0;
  v_cur_yr_rate_pct            NUMERIC := 0;

  v_prev_yr_original_paise     BIGINT := 0;
  v_prev_yr_adjustments_paise  BIGINT := 0;
  v_prev_yr_net_paise          BIGINT := 0;
  v_prev_yr_recovered_paise    BIGINT := 0;
  v_prev_yr_outstanding_paise  BIGINT := 0;
  v_prev_yr_students_cnt       INT := 0;

  v_total_students_count       INT := 0;
  v_students_with_dues_cnt     INT := 0;
  v_overdue_students_cnt       INT := 0;
  v_collection_rate_pct        NUMERIC := 0;
  v_fee_settlement_rate_pct    NUMERIC := 0;
  v_month_change_pct           NUMERIC := NULL;

  v_monthly_trend              JSONB := '[]'::JSONB;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  v_today_date       := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_cur_month_start  := DATE_TRUNC('month', v_today_date)::DATE;
  v_prev_month_start := (v_cur_month_start - INTERVAL '1 month')::DATE;
  v_prev_month_end   := (v_cur_month_start - INTERVAL '1 day')::DATE;

  IF p_academic_year_id IS NOT NULL THEN
    SELECT
      DATE_TRUNC('month', start_date)::DATE,
      (DATE_TRUNC('month', start_date)::DATE + INTERVAL '11 months')::DATE
    INTO v_trend_start, v_trend_end
    FROM public.academic_years
    WHERE id = p_academic_year_id AND school_id = p_school_id;
  END IF;

  IF v_trend_start IS NULL THEN
    SELECT
      DATE_TRUNC('month', start_date)::DATE,
      (DATE_TRUNC('month', start_date)::DATE + INTERVAL '11 months')::DATE
    INTO v_trend_start, v_trend_end
    FROM public.academic_years
    WHERE school_id = p_school_id AND is_current = true
    LIMIT 1;
  END IF;

  IF v_trend_start IS NULL THEN
    v_trend_end   := v_cur_month_start;
    v_trend_start := (v_cur_month_start - INTERVAL '11 months')::DATE;
  END IF;

  CREATE TEMP TABLE temp_dash_roster ON COMMIT DROP AS
  WITH latest_enrollments AS (
    SELECT DISTINCT ON (se.student_id)
      se.student_id,
      se.class_id
    FROM public.student_enrollments se
    WHERE se.school_id = p_school_id
      AND (p_academic_year_id IS NULL OR se.academic_year_id = p_academic_year_id)
      AND se.status IN ('active', 'enrolled')
    ORDER BY se.student_id, se.created_at DESC
  )
  SELECT
    s.id AS student_id,
    COALESCE(le.class_id, s.admission_class_id) AS effective_class_id,
    COALESCE(s.previous_year_balance_paise, 0) AS previous_year_balance_paise
  FROM public.students s
  LEFT JOIN latest_enrollments le ON le.student_id = s.id
  WHERE s.school_id = p_school_id
    AND s.deleted_at IS NULL
    AND (s.status IS NULL OR s.status IN ('active', 'enrolled'))
    AND (p_class_id IS NULL OR COALESCE(le.class_id, s.admission_class_id) = p_class_id);

  SELECT COUNT(*) INTO v_total_students_count FROM temp_dash_roster;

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
  JOIN temp_dash_roster tr ON tr.student_id = r.student_id
  WHERE r.school_id = p_school_id
    AND r.status = 'active'
    AND (p_academic_year_id IS NULL OR r.academic_year_id = p_academic_year_id)
    AND (p_start_date IS NULL OR r.receipt_date >= p_start_date)
    AND (p_end_date IS NULL OR r.receipt_date <= p_end_date);

  SELECT COALESCE(SUM(fr.amount_paise), 0)
  INTO v_refunded_paise
  FROM public.fee_refunds fr
  JOIN temp_dash_roster tr ON tr.student_id = fr.student_id
  WHERE fr.school_id = p_school_id
    AND fr.status = 'paid'
    AND (p_academic_year_id IS NULL OR fr.academic_year_id = p_academic_year_id)
    AND (p_start_date IS NULL OR COALESCE(fr.paid_at::DATE, fr.updated_at::DATE) >= p_start_date)
    AND (p_end_date IS NULL OR COALESCE(fr.paid_at::DATE, fr.updated_at::DATE) <= p_end_date);

  SELECT COALESCE(SUM(fc.remaining_paise), 0)
  INTO v_total_advance_credit
  FROM public.fee_credits fc
  JOIN temp_dash_roster tr ON tr.student_id = fc.student_id
  WHERE fc.school_id = p_school_id
    AND fc.remaining_paise > 0
    AND (p_academic_year_id IS NULL OR fc.academic_year_id IS NULL OR fc.academic_year_id = p_academic_year_id);

  WITH student_credits AS (
    SELECT
      fc.student_id,
      COALESCE(SUM(fc.remaining_paise), 0) AS credit_paise
    FROM public.fee_credits fc
    JOIN temp_dash_roster tr ON tr.student_id = fc.student_id
    WHERE fc.school_id = p_school_id
      AND fc.remaining_paise > 0
      AND (p_academic_year_id IS NULL OR fc.academic_year_id IS NULL OR fc.academic_year_id = p_academic_year_id)
    GROUP BY fc.student_id
  ),
  student_due_agg AS (
    SELECT
      tr.student_id,
      CASE
        WHEN p_start_date IS NOT NULL OR p_end_date IS NOT NULL THEN 0
        WHEN BOOL_OR(d.source IN ('carry_forward', 'previous_balance', 'opening_balance')) THEN 0
        ELSE MAX(tr.previous_year_balance_paise)
      END AS unbooked_prev_bal,
      COALESCE(SUM(d.gross_paise), 0) AS dues_gross,
      COALESCE(SUM(d.concession_paise), 0) AS dues_concession,
      COALESCE(SUM(d.net_paise), 0) AS dues_net,
      COALESCE(SUM(d.paid_paise), 0) AS dues_paid,
      COALESCE(SUM(CASE WHEN d.status IN ('waived', 'carried_forward') THEN 0 ELSE d.balance_paise END), 0) AS dues_balance,
      COALESCE(SUM(CASE WHEN d.status NOT IN ('waived', 'carried_forward') AND d.due_date < v_today_date AND d.balance_paise > 0 THEN d.balance_paise ELSE 0 END), 0) AS dues_overdue,
      -- Current year fees strictly exclude carry_forward
      COALESCE(SUM(CASE WHEN d.source <> 'carry_forward' THEN d.gross_paise ELSE 0 END), 0) AS cur_gross,
      COALESCE(SUM(CASE WHEN d.source <> 'carry_forward' THEN d.net_paise ELSE 0 END), 0) AS cur_net,
      COALESCE(SUM(CASE WHEN d.source <> 'carry_forward' THEN d.paid_paise ELSE 0 END), 0) AS cur_paid,
      COALESCE(SUM(CASE WHEN d.source <> 'carry_forward' AND d.status NOT IN ('waived', 'carried_forward') THEN d.balance_paise ELSE 0 END), 0) AS cur_bal,
      -- Previous year balance breakdown
      COALESCE(SUM(CASE WHEN d.source = 'carry_forward' THEN COALESCE(d.original_gross_paise, d.gross_paise) ELSE 0 END), 0) AS prev_orig,
      COALESCE(SUM(CASE WHEN d.source = 'carry_forward' THEN d.net_paise ELSE 0 END), 0) AS prev_net,
      COALESCE(SUM(CASE WHEN d.source = 'carry_forward' THEN d.paid_paise ELSE 0 END), 0) AS prev_paid,
      COALESCE(SUM(CASE WHEN d.source = 'carry_forward' AND d.status NOT IN ('waived', 'carried_forward') THEN d.balance_paise ELSE 0 END), 0) AS prev_bal
    FROM temp_dash_roster tr
    LEFT JOIN public.student_dues d
      ON d.student_id = tr.student_id
      AND d.school_id = p_school_id
      AND d.status <> 'cancelled'
      AND (p_academic_year_id IS NULL OR d.academic_year_id = p_academic_year_id)
      AND (p_start_date IS NULL OR d.due_date >= p_start_date)
      AND (p_end_date IS NULL OR d.due_date <= p_end_date)
    GROUP BY tr.student_id
  ),
  adjusted AS (
    SELECT
      sda.*,
      (sda.dues_gross + sda.unbooked_prev_bal) AS gross_billed,
      sda.dues_concession AS concessions,
      (sda.dues_net + sda.unbooked_prev_bal) AS net_billed,
      sda.dues_paid AS allocated_paid,
      (sda.dues_balance + sda.unbooked_prev_bal) AS gross_bal,
      sda.dues_overdue AS gross_ovd,
      GREATEST(0, (sda.dues_balance + sda.unbooked_prev_bal) - COALESCE(sc.credit_paise, 0)) AS net_bal,
      GREATEST(0, sda.dues_overdue - COALESCE(sc.credit_paise, 0)) AS net_ovd,
      (sda.prev_orig + sda.unbooked_prev_bal) AS total_prev_orig,
      (sda.prev_net + sda.unbooked_prev_bal) AS total_prev_net,
      (sda.prev_bal + sda.unbooked_prev_bal) AS total_prev_bal
    FROM student_due_agg sda
    LEFT JOIN student_credits sc ON sc.student_id = sda.student_id
  )
  SELECT
    COALESCE(SUM(gross_billed), 0),
    COALESCE(SUM(concessions), 0),
    COALESCE(SUM(net_billed), 0),
    COALESCE(SUM(allocated_paid), 0),
    COALESCE(SUM(gross_bal), 0),
    COALESCE(SUM(net_bal), 0),
    COALESCE(SUM(gross_ovd), 0),
    COALESCE(SUM(LEAST(net_bal, net_ovd)), 0),
    COALESCE(SUM(CASE WHEN net_bal > 0 THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN LEAST(net_bal, net_ovd) > 0 THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(cur_gross), 0),
    COALESCE(SUM(cur_net), 0),
    COALESCE(SUM(cur_paid), 0),
    COALESCE(SUM(cur_bal), 0),
    COALESCE(SUM(total_prev_orig), 0),
    COALESCE(SUM(total_prev_net), 0),
    COALESCE(SUM(prev_paid), 0),
    COALESCE(SUM(total_prev_bal), 0),
    COALESCE(SUM(CASE WHEN total_prev_bal > 0 THEN 1 ELSE 0 END), 0)
  INTO
    v_gross_billed_paise,
    v_concessions_paise,
    v_net_billed_paise,
    v_allocated_paid_paise,
    v_gross_outstanding_paise,
    v_total_outstanding_paise,
    v_gross_overdue_paise,
    v_total_overdue_paise,
    v_students_with_dues_cnt,
    v_overdue_students_cnt,
    v_cur_yr_gross_paise,
    v_cur_yr_net_paise,
    v_cur_yr_paid_paise,
    v_cur_yr_outstanding_paise,
    v_prev_yr_original_paise,
    v_prev_yr_net_paise,
    v_prev_yr_recovered_paise,
    v_prev_yr_outstanding_paise,
    v_prev_yr_students_cnt
  FROM adjusted;

  v_prev_yr_adjustments_paise := v_prev_yr_net_paise - v_prev_yr_original_paise;
  v_eligible_advance_credit := GREATEST(0, v_gross_outstanding_paise - v_total_outstanding_paise);
  v_pending_current_paise := GREATEST(0, v_total_outstanding_paise - v_total_overdue_paise);

  IF v_cur_yr_net_paise > 0 THEN
    v_cur_yr_rate_pct := LEAST(100, ROUND(((v_cur_yr_paid_paise::NUMERIC / v_cur_yr_net_paise::NUMERIC) * 100), 1));
  END IF;

  IF v_net_billed_paise > 0 THEN
    v_collection_rate_pct := LEAST(100, ROUND(((v_total_collected_paise::NUMERIC / v_net_billed_paise::NUMERIC) * 100), 1));
    v_fee_settlement_rate_pct := LEAST(100, ROUND(((v_allocated_paid_paise::NUMERIC / v_net_billed_paise::NUMERIC) * 100), 1));
  ELSIF v_gross_billed_paise > 0 THEN
    v_collection_rate_pct := LEAST(100, ROUND(((v_total_collected_paise::NUMERIC / v_gross_billed_paise::NUMERIC) * 100), 1));
    v_fee_settlement_rate_pct := LEAST(100, ROUND(((v_allocated_paid_paise::NUMERIC / v_gross_billed_paise::NUMERIC) * 100), 1));
  END IF;

  IF v_prev_collected_paise > 0 THEN
    v_month_change_pct := ROUND((((v_month_collected_paise::NUMERIC - v_prev_collected_paise::NUMERIC) / v_prev_collected_paise::NUMERIC) * 100), 1);
  END IF;

  WITH months AS (
    SELECT
      m::DATE AS month_start,
      (m + INTERVAL '1 month - 1 day')::DATE AS month_end,
      TO_CHAR(m, 'YYYY-MM') AS month_key,
      TO_CHAR(m, 'Mon') AS month_label,
      TO_CHAR(m, 'Mon YYYY') AS full_label
    FROM generate_series(v_trend_start, v_trend_end, '1 month'::INTERVAL) m
  ),
  month_collections AS (
    SELECT
      TO_CHAR(r.receipt_date, 'YYYY-MM') AS month_key,
      COALESCE(SUM(r.total_paise), 0) AS collected_paise
    FROM public.fee_receipts r
    JOIN temp_dash_roster tr ON tr.student_id = r.student_id
    WHERE r.school_id = p_school_id
      AND r.status = 'active'
      AND (p_academic_year_id IS NULL OR r.academic_year_id = p_academic_year_id)
      AND r.receipt_date >= v_trend_start
      AND r.receipt_date <= (v_trend_end + INTERVAL '1 month - 1 day')::DATE
      AND (p_start_date IS NULL OR r.receipt_date >= p_start_date)
      AND (p_end_date IS NULL OR r.receipt_date <= p_end_date)
    GROUP BY TO_CHAR(r.receipt_date, 'YYYY-MM')
  ),
  month_dues AS (
    SELECT
      TO_CHAR(d.due_date, 'YYYY-MM') AS month_key,
      COALESCE(SUM(d.net_paise), 0) AS billed_paise
    FROM public.student_dues d
    JOIN temp_dash_roster tr ON tr.student_id = d.student_id
    WHERE d.school_id = p_school_id
      AND d.status NOT IN ('cancelled', 'waived')
      AND (p_academic_year_id IS NULL OR d.academic_year_id = p_academic_year_id)
      AND d.due_date >= v_trend_start
      AND d.due_date <= (v_trend_end + INTERVAL '1 month - 1 day')::DATE
      AND (p_start_date IS NULL OR d.due_date >= p_start_date)
      AND (p_end_date IS NULL OR d.due_date <= p_end_date)
    GROUP BY TO_CHAR(d.due_date, 'YYYY-MM')
  )
  SELECT jsonb_agg(
    jsonb_build_object(
      'month', m.month_key,
      'label', m.month_label,
      'fullLabel', m.full_label,
      'collectedPaise', COALESCE(mc.collected_paise, 0),
      'billedPaise', COALESCE(md.billed_paise, 0),
      'isFuture', (m.month_start > v_cur_month_start),
      'isCurrent', (m.month_start = v_cur_month_start),
      'inDateRange', ((p_start_date IS NULL OR m.month_end >= p_start_date) AND (p_end_date IS NULL OR m.month_start <= p_end_date))
    ) ORDER BY m.month_key ASC
  )
  INTO v_monthly_trend
  FROM months m
  LEFT JOIN month_collections mc ON mc.month_key = m.month_key
  LEFT JOIN month_dues md ON md.month_key = m.month_key;

  RETURN jsonb_build_object(
    'trendVersion', 3,
    'totalCollectedPaise', v_total_collected_paise,
    'totalRefundedPaise', v_refunded_paise,
    'totalAllocatedPaidPaise', v_allocated_paid_paise,
    'availableAdvanceCreditPaise', v_total_advance_credit,
    'eligibleAdvanceCreditPaise', v_eligible_advance_credit,
    'thisMonthCollectedPaise', v_month_collected_paise,
    'lastMonthCollectedPaise', v_prev_collected_paise,
    'todayCollectedPaise', v_today_collected_paise,
    'grossOutstandingPaise', v_gross_outstanding_paise,
    'totalOutstandingPaise', v_total_outstanding_paise,
    'grossOverduePaise', v_gross_overdue_paise,
    'totalOverduePaise', v_total_overdue_paise,
    'pendingCurrentPaise', v_pending_current_paise,
    'totalGrossBilledPaise', v_gross_billed_paise,
    'totalConcessionsPaise', v_concessions_paise,
    'totalNetBilledPaise', v_net_billed_paise,
    'totalStudentsCount', v_total_students_count,
    'studentsWithDuesCount', v_students_with_dues_cnt,
    'overdueStudentsCount', v_overdue_students_cnt,
    'collectionRatePct', v_collection_rate_pct,
    'feeSettlementRatePct', v_fee_settlement_rate_pct,
    'monthChangePct', v_month_change_pct,
    'monthlyTrend', COALESCE(v_monthly_trend, '[]'::JSONB),
    -- Separated Current Year vs Previous Year breakdown
    'currentYearGrossBilledPaise', v_cur_yr_gross_paise,
    'currentYearNetBilledPaise', v_cur_yr_net_paise,
    'currentYearPaidPaise', v_cur_yr_paid_paise,
    'currentYearOutstandingPaise', v_cur_yr_outstanding_paise,
    'currentYearCollectionRatePct', v_cur_yr_rate_pct,
    'previousYearOriginalPaise', v_prev_yr_original_paise,
    'previousYearAdjustmentsPaise', v_prev_yr_adjustments_paise,
    'previousYearAdjustedNetPaise', v_prev_yr_net_paise,
    'previousYearRecoveredPaise', v_prev_yr_recovered_paise,
    'previousYearOutstandingPaise', v_prev_yr_outstanding_paise,
    'previousYearStudentsCount', v_prev_yr_students_cnt
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_fee_dashboard_metrics(UUID, UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_fee_dashboard_metrics(UUID, UUID, UUID, DATE, DATE) TO authenticated, service_role;

-- 11. Safe Backfill: convert any unbooked legacy students.previous_year_balance_paise > 0
DO $$
DECLARE
  v_row RECORD;
  v_ay_id UUID;
  v_head_id UUID;
  v_due_id UUID;
BEGIN
  FOR v_row IN
    SELECT s.id AS student_id, s.school_id, s.previous_year_balance_paise
    FROM public.students s
    WHERE s.deleted_at IS NULL
      AND COALESCE(s.previous_year_balance_paise, 0) > 0
      AND NOT EXISTS (
        SELECT 1 FROM public.student_dues d
        WHERE d.school_id = s.school_id
          AND d.student_id = s.id
          AND d.source = 'carry_forward'
          AND d.status <> 'cancelled'
      )
  LOOP
    SELECT id INTO v_ay_id
    FROM public.academic_years
    WHERE school_id = v_row.school_id
    ORDER BY is_current DESC, start_year DESC
    LIMIT 1;

    IF v_ay_id IS NOT NULL THEN
      v_head_id := public.ensure_prev_year_dues_head(v_row.school_id);
      v_due_id := gen_random_uuid();
      INSERT INTO public.student_dues (
        id, school_id, student_id, academic_year_id, fee_head_id, term_id,
        source, source_ref, description,
        gross_paise, original_gross_paise, concession_paise, net_paise, paid_paise, balance_paise,
        due_date, status, entry_source, source_academic_year_label, idempotency_key,
        created_at, updated_at
      ) VALUES (
        v_due_id, v_row.school_id, v_row.student_id, v_ay_id, v_head_id, NULL,
        'carry_forward', NULL, 'Previous Year Balance (Legacy Migration)',
        v_row.previous_year_balance_paise, v_row.previous_year_balance_paise, 0,
        v_row.previous_year_balance_paise, 0, v_row.previous_year_balance_paise,
        (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE, 'pending',
        'LEGACY_MIGRATION', 'Previous Session',
        'legacy:' || v_row.school_id::TEXT || ':' || v_row.student_id::TEXT,
        now(), now()
      )
      ON CONFLICT DO NOTHING;

      INSERT INTO public.fee_ledger (
        id, school_id, student_id, academic_year_id, due_id, receipt_id,
        entry_type, amount_paise, note, created_at
      ) VALUES (
        gen_random_uuid(), v_row.school_id, v_row.student_id, v_ay_id, v_due_id, NULL,
        'PREVIOUS_YEAR_BALANCE', v_row.previous_year_balance_paise,
        'Previous Year Balance (Legacy Migration)', now()
      );
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
