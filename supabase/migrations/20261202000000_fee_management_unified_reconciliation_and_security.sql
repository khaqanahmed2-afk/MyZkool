-- =============================================================================
-- Migration: Unified Fee Management Financial Reconciliation, Security & Perf
-- Date: 2026-12-02
-- Non-destructive: Replaces RPC functions, tightens RLS roles to authenticated,
--                  and adds covering indexes without mutating financial rows.
-- =============================================================================

-- 1. Tighten RLS Policies to `authenticated` + `is_school_finance_staff`
DROP POLICY IF EXISTS "Concession rules tenant isolation" ON public.concession_rules;
CREATE POLICY "Concession rules tenant isolation"
ON public.concession_rules
AS PERMISSIVE
FOR ALL
TO authenticated
USING (public.is_school_finance_staff(school_id))
WITH CHECK (public.is_school_finance_staff(school_id));

DROP POLICY IF EXISTS "Student fee assignments tenant isolation" ON public.student_fee_assignments;
CREATE POLICY "Student fee assignments tenant isolation"
ON public.student_fee_assignments
AS PERMISSIVE
FOR ALL
TO authenticated
USING (public.is_school_finance_staff(school_id))
WITH CHECK (public.is_school_finance_staff(school_id));

-- 2. Non-destructive Performance Indexes for Reporting, Cheques & Concessions
CREATE INDEX IF NOT EXISTS idx_fee_payments_school_mode_cheque
  ON public.fee_payments (school_id, mode, cheque_status)
  INCLUDE (amount_paise, receipt_id);

CREATE INDEX IF NOT EXISTS idx_concession_rules_school_ay
  ON public.concession_rules (school_id, academic_year_id);

CREATE INDEX IF NOT EXISTS idx_student_dues_concession_waived
  ON public.student_dues (school_id, academic_year_id, status)
  WHERE (concession_paise > 0 OR status = 'waived');

CREATE INDEX IF NOT EXISTS idx_fee_credits_school_ay_student_rem
  ON public.fee_credits (school_id, academic_year_id, student_id)
  INCLUDE (remaining_paise)
  WHERE (remaining_paise > 0);

-- 3. Unified Dashboard Metrics RPC (Reconciles Overview, Student Fees & Reports)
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
  v_today_date               DATE;
  v_cur_month_start          DATE;
  v_prev_month_start         DATE;
  v_prev_month_end           DATE;
  v_trend_start              DATE;
  v_trend_end                DATE;

  v_total_collected_paise    BIGINT := 0;
  v_refunded_paise           BIGINT := 0;
  v_month_collected_paise    BIGINT := 0;
  v_prev_collected_paise     BIGINT := 0;
  v_today_collected_paise    BIGINT := 0;

  v_gross_billed_paise       BIGINT := 0;
  v_concessions_paise        BIGINT := 0;
  v_net_billed_paise         BIGINT := 0;
  v_allocated_paid_paise     BIGINT := 0;
  v_gross_outstanding_paise  BIGINT := 0;
  v_total_outstanding_paise  BIGINT := 0;
  v_gross_overdue_paise      BIGINT := 0;
  v_total_overdue_paise      BIGINT := 0;
  v_pending_current_paise    BIGINT := 0;
  v_total_advance_credit     BIGINT := 0;
  v_eligible_advance_credit  BIGINT := 0;

  v_total_students_count     INT := 0;
  v_students_with_dues_cnt   INT := 0;
  v_overdue_students_cnt     INT := 0;
  v_collection_rate_pct      NUMERIC := 0;
  v_fee_settlement_rate_pct  NUMERIC := 0;
  v_month_change_pct         NUMERIC := NULL;

  v_monthly_trend            JSONB := '[]'::JSONB;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  v_today_date       := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_cur_month_start  := DATE_TRUNC('month', v_today_date)::DATE;
  v_prev_month_start := (v_cur_month_start - INTERVAL '1 month')::DATE;
  v_prev_month_end   := (v_cur_month_start - INTERVAL '1 day')::DATE;

  -- Determine 12-month chronological window: selected AY (or current AY) first, else trailing 12 months
  IF p_academic_year_id IS NOT NULL THEN
    SELECT
      DATE_TRUNC('month', ay.start_date)::DATE,
      DATE_TRUNC('month', LEAST(ay.end_date, (ay.start_date + INTERVAL '11 months')::DATE))::DATE
    INTO v_trend_start, v_trend_end
    FROM public.academic_years ay
    WHERE ay.id = p_academic_year_id
      AND ay.school_id = p_school_id
    LIMIT 1;
  ELSE
    SELECT
      DATE_TRUNC('month', ay.start_date)::DATE,
      DATE_TRUNC('month', LEAST(ay.end_date, (ay.start_date + INTERVAL '11 months')::DATE))::DATE
    INTO v_trend_start, v_trend_end
    FROM public.academic_years ay
    WHERE ay.school_id = p_school_id
    ORDER BY ay.is_current DESC, ay.start_year DESC
    LIMIT 1;
  END IF;

  IF v_trend_start IS NULL THEN
    v_trend_start := (DATE_TRUNC('month', v_today_date) - INTERVAL '11 months')::DATE;
    v_trend_end   := DATE_TRUNC('month', v_today_date)::DATE;
  END IF;

  -- Deduplicated student roster + effective class lookup (matches Student Fees)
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

  -- 1. Actual Collections from active fee_receipts (counter + online)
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

  -- 1b. Disbursed refunds in period (reported separately)
  SELECT COALESCE(SUM(fr.amount_paise), 0)
  INTO v_refunded_paise
  FROM public.fee_refunds fr
  JOIN temp_dash_roster tr ON tr.student_id = fr.student_id
  WHERE fr.school_id = p_school_id
    AND fr.status = 'paid'
    AND (p_academic_year_id IS NULL OR fr.academic_year_id = p_academic_year_id)
    AND (p_start_date IS NULL OR COALESCE(fr.paid_at::DATE, fr.updated_at::DATE) >= p_start_date)
    AND (p_end_date IS NULL OR COALESCE(fr.paid_at::DATE, fr.updated_at::DATE) <= p_end_date);

  -- 2. Available Advance Credits scoped to school, AY & class
  SELECT COALESCE(SUM(fc.remaining_paise), 0)
  INTO v_total_advance_credit
  FROM public.fee_credits fc
  JOIN temp_dash_roster tr ON tr.student_id = fc.student_id
  WHERE fc.school_id = p_school_id
    AND fc.remaining_paise > 0
    AND (p_academic_year_id IS NULL OR fc.academic_year_id IS NULL OR fc.academic_year_id = p_academic_year_id);

  -- 3. Billed Demand, Concessions, Settled Fees, Gross & Net Outstanding (per-student credit offset)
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
      COALESCE(SUM(CASE WHEN d.status NOT IN ('waived', 'carried_forward') AND d.due_date < v_today_date AND d.balance_paise > 0 THEN d.balance_paise ELSE 0 END), 0) AS dues_overdue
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
      sda.student_id,
      (sda.dues_gross + sda.unbooked_prev_bal) AS gross_billed,
      sda.dues_concession AS concessions,
      (sda.dues_net + sda.unbooked_prev_bal) AS net_billed,
      sda.dues_paid AS allocated_paid,
      (sda.dues_balance + sda.unbooked_prev_bal) AS gross_bal,
      sda.dues_overdue AS gross_ovd,
      GREATEST(0, (sda.dues_balance + sda.unbooked_prev_bal) - COALESCE(sc.credit_paise, 0)) AS net_bal,
      GREATEST(0, sda.dues_overdue - COALESCE(sc.credit_paise, 0)) AS net_ovd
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
    COALESCE(SUM(CASE WHEN LEAST(net_bal, net_ovd) > 0 THEN 1 ELSE 0 END), 0)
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
    v_overdue_students_cnt
  FROM adjusted;

  v_eligible_advance_credit := GREATEST(0, v_gross_outstanding_paise - v_total_outstanding_paise);
  v_pending_current_paise := GREATEST(0, v_total_outstanding_paise - v_total_overdue_paise);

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

  -- 4. 12-Month Trend (respecting p_class_id, p_academic_year_id, and p_start_date/p_end_date)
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
    'trendVersion', 2,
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
    'monthlyTrend', COALESCE(v_monthly_trend, '[]'::JSONB)
  );
END;
$function$;

-- 4. Hardened & Deduplicated Recent Collections RPC
CREATE OR REPLACE FUNCTION public.get_dashboard_recent_collections(
  p_school_id uuid,
  p_academic_year_id uuid DEFAULT NULL::uuid,
  p_class_id uuid DEFAULT NULL::uuid,
  p_status text DEFAULT NULL::text,
  p_payment_mode text DEFAULT NULL::text,
  p_search text DEFAULT NULL::text,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_offset     INT;
  v_total      BIGINT := 0;
  v_items      JSONB := '[]'::JSONB;
  v_search_pat TEXT;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  v_offset := GREATEST(0, (COALESCE(p_page, 1) - 1) * COALESCE(p_page_size, 10));
  IF p_search IS NOT NULL AND LENGTH(TRIM(p_search)) > 0 THEN
    v_search_pat := '%' || LOWER(TRIM(p_search)) || '%';
  END IF;

  WITH latest_enrollments AS (
    SELECT DISTINCT ON (se.student_id)
      se.student_id,
      se.class_id
    FROM public.student_enrollments se
    WHERE se.school_id = p_school_id
      AND (p_academic_year_id IS NULL OR se.academic_year_id = p_academic_year_id)
      AND se.status IN ('active', 'enrolled')
    ORDER BY se.student_id, se.created_at DESC
  ),
  receipt_modes AS (
    SELECT
      p.receipt_id,
      ARRAY_AGG(DISTINCT p.mode) AS modes,
      MIN(p.mode) AS primary_mode
    FROM public.fee_payments p
    WHERE p.school_id = p_school_id
    GROUP BY p.receipt_id
  ),
  base_rows AS (
    SELECT
      r.id,
      r.receipt_no,
      r.student_id,
      TRIM(CONCAT(COALESCE(s.first_name, ''), ' ', COALESCE(s.last_name, ''))) AS student_name,
      s.admission_no,
      COALESCE(c.name, ac.name, '—') AS class_name,
      r.total_paise,
      COALESCE(rm.primary_mode, r.source, 'cash') AS payment_mode,
      r.receipt_date,
      r.status,
      r.created_at
    FROM public.fee_receipts r
    JOIN public.students s ON s.id = r.student_id AND s.school_id = r.school_id
    LEFT JOIN latest_enrollments le ON le.student_id = r.student_id
    LEFT JOIN public.classes c ON c.id = le.class_id
    LEFT JOIN public.classes ac ON ac.id = s.admission_class_id
    LEFT JOIN receipt_modes rm ON rm.receipt_id = r.id
    WHERE r.school_id = p_school_id
      AND (p_academic_year_id IS NULL OR r.academic_year_id = p_academic_year_id)
      AND (p_class_id IS NULL OR COALESCE(le.class_id, s.admission_class_id) = p_class_id)
      AND (p_status IS NULL OR r.status = p_status)
      AND (p_payment_mode IS NULL OR p_payment_mode = ANY(rm.modes) OR COALESCE(rm.primary_mode, r.source) = p_payment_mode)
      AND (
        v_search_pat IS NULL OR
        LOWER(r.receipt_no) LIKE v_search_pat OR
        LOWER(CONCAT(COALESCE(s.first_name, ''), ' ', COALESCE(s.last_name, ''))) LIKE v_search_pat OR
        LOWER(COALESCE(s.admission_no, '')) LIKE v_search_pat
      )
  )
  SELECT
    (SELECT COUNT(*) FROM base_rows),
    (
      SELECT jsonb_agg(sub)
      FROM (
        SELECT *
        FROM base_rows
        ORDER BY created_at DESC, id
        LIMIT COALESCE(p_page_size, 10)
        OFFSET v_offset
      ) sub
    )
  INTO v_total, v_items;

  RETURN jsonb_build_object(
    'items', COALESCE(v_items, '[]'::JSONB),
    'total', v_total,
    'page', COALESCE(p_page, 1),
    'pageSize', COALESCE(p_page_size, 10),
    'totalPages', CEIL(v_total::NUMERIC / GREATEST(1, COALESCE(p_page_size, 10)))::INT
  );
END;
$function$;

-- 5. Hardened & AY-Scoped Top Pending Dues RPC
CREATE OR REPLACE FUNCTION public.get_dashboard_top_pending_dues(
  p_school_id uuid,
  p_academic_year_id uuid DEFAULT NULL::uuid,
  p_class_id uuid DEFAULT NULL::uuid,
  p_search text DEFAULT NULL::text,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today_date DATE;
  v_offset     INT;
  v_total      BIGINT := 0;
  v_items      JSONB := '[]'::JSONB;
  v_search_pat TEXT;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  v_today_date := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_offset := GREATEST(0, (COALESCE(p_page, 1) - 1) * COALESCE(p_page_size, 10));
  IF p_search IS NOT NULL AND LENGTH(TRIM(p_search)) > 0 THEN
    v_search_pat := '%' || LOWER(TRIM(p_search)) || '%';
  END IF;

  WITH latest_enrollments AS (
    SELECT DISTINCT ON (se.student_id)
      se.student_id,
      se.class_id
    FROM public.student_enrollments se
    WHERE se.school_id = p_school_id
      AND (p_academic_year_id IS NULL OR se.academic_year_id = p_academic_year_id)
      AND se.status IN ('active', 'enrolled')
    ORDER BY se.student_id, se.created_at DESC
  ),
  student_credits AS (
    SELECT
      fc.student_id,
      COALESCE(SUM(fc.remaining_paise), 0) AS credit_paise
    FROM public.fee_credits fc
    WHERE fc.school_id = p_school_id
      AND fc.remaining_paise > 0
      AND (p_academic_year_id IS NULL OR fc.academic_year_id IS NULL OR fc.academic_year_id = p_academic_year_id)
    GROUP BY fc.student_id
  ),
  aggregated_dues AS (
    SELECT
      d.student_id,
      SUM(CASE WHEN d.status IN ('waived', 'carried_forward') THEN 0 ELSE d.balance_paise END) AS raw_balance,
      SUM(CASE WHEN d.status NOT IN ('waived', 'carried_forward') AND d.due_date < v_today_date AND d.balance_paise > 0 THEN d.balance_paise ELSE 0 END) AS raw_overdue,
      MIN(CASE WHEN d.status NOT IN ('waived', 'carried_forward') AND d.due_date < v_today_date AND d.balance_paise > 0 THEN d.due_date ELSE NULL END) AS earliest_overdue_date
    FROM public.student_dues d
    WHERE d.school_id = p_school_id
      AND d.status <> 'cancelled'
      AND (p_academic_year_id IS NULL OR d.academic_year_id = p_academic_year_id)
    GROUP BY d.student_id
  ),
  netted_students AS (
    SELECT
      ad.student_id,
      ad.raw_balance AS gross_balance_paise,
      COALESCE(sc.credit_paise, 0) AS credit_paise,
      GREATEST(0, ad.raw_balance - COALESCE(sc.credit_paise, 0)) AS balance_paise,
      GREATEST(0, ad.raw_overdue - COALESCE(sc.credit_paise, 0)) AS overdue_paise,
      ad.earliest_overdue_date,
      CASE
        WHEN GREATEST(0, ad.raw_overdue - COALESCE(sc.credit_paise, 0)) > 0 AND ad.earliest_overdue_date IS NOT NULL
        THEN GREATEST(0, (v_today_date - ad.earliest_overdue_date))
        ELSE 0
      END AS days_past_due
    FROM aggregated_dues ad
    LEFT JOIN student_credits sc ON sc.student_id = ad.student_id
    WHERE GREATEST(0, ad.raw_balance - COALESCE(sc.credit_paise, 0)) > 0
  ),
  filtered_students AS (
    SELECT
      ns.student_id,
      TRIM(CONCAT(COALESCE(s.first_name, ''), ' ', COALESCE(s.last_name, ''))) AS student_name,
      s.admission_no,
      COALESCE(c.name, ac.name, '—') AS class_name,
      ns.gross_balance_paise,
      ns.credit_paise,
      ns.balance_paise,
      ns.overdue_paise,
      ns.days_past_due,
      ns.earliest_overdue_date
    FROM netted_students ns
    JOIN public.students s ON s.id = ns.student_id AND s.school_id = p_school_id
    LEFT JOIN latest_enrollments le ON le.student_id = s.id
    LEFT JOIN public.classes c ON c.id = le.class_id
    LEFT JOIN public.classes ac ON ac.id = s.admission_class_id
    WHERE s.deleted_at IS NULL
      AND (s.status IS NULL OR s.status IN ('active', 'enrolled'))
      AND (p_class_id IS NULL OR COALESCE(le.class_id, s.admission_class_id) = p_class_id)
      AND (
        v_search_pat IS NULL OR
        LOWER(CONCAT(COALESCE(s.first_name, ''), ' ', COALESCE(s.last_name, ''))) LIKE v_search_pat OR
        LOWER(COALESCE(s.admission_no, '')) LIKE v_search_pat
      )
  )
  SELECT
    (SELECT COUNT(*) FROM filtered_students),
    (
      SELECT jsonb_agg(f)
      FROM (
        SELECT
          student_id AS "studentId",
          student_name AS "studentName",
          admission_no AS "admissionNo",
          class_name AS "className",
          gross_balance_paise AS "grossBalancePaise",
          credit_paise AS "advanceCreditPaise",
          balance_paise AS "balancePaise",
          overdue_paise AS "overduePaise",
          days_past_due AS "daysPastDue",
          earliest_overdue_date AS "earliestOverdueDate"
        FROM filtered_students
        ORDER BY balance_paise DESC, days_past_due DESC
        LIMIT COALESCE(p_page_size, 10)
        OFFSET v_offset
      ) f
    )
  INTO v_total, v_items;

  RETURN jsonb_build_object(
    'items', COALESCE(v_items, '[]'::JSONB),
    'total', v_total,
    'page', COALESCE(p_page, 1),
    'pageSize', COALESCE(p_page_size, 10),
    'totalPages', CEIL(v_total::NUMERIC / GREATEST(1, COALESCE(p_page_size, 10)))::INT
  );
END;
$function$;

-- 6. Fixed Collections Summary RPC (Supports full AY scope when no dates selected + separate Cheque vs Digital)
CREATE OR REPLACE FUNCTION public.get_fee_collections_summary(
  p_school_id uuid,
  p_academic_year_id uuid DEFAULT NULL::uuid,
  p_start_date date DEFAULT NULL::date,
  p_end_date date DEFAULT NULL::date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today_date         DATE;
  v_first_of_month     DATE;
  v_today_paise        BIGINT := 0;
  v_today_count        BIGINT := 0;
  v_month_paise        BIGINT := 0;
  v_month_count        BIGINT := 0;
  v_period_paise       BIGINT := 0;
  v_period_count       BIGINT := 0;
  v_online_paise       BIGINT := 0;
  v_online_count       BIGINT := 0;
  v_cash_paise         BIGINT := 0;
  v_cash_count         BIGINT := 0;
  v_cheque_paise       BIGINT := 0;
  v_cheque_count       BIGINT := 0;
  v_cancelled_count    BIGINT := 0;
  v_cancelled_paise    BIGINT := 0;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);

  v_today_date := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_first_of_month := DATE_TRUNC('month', v_today_date)::DATE;

  -- Today's Collections (IST)
  SELECT COALESCE(SUM(total_paise), 0), COUNT(*)
  INTO v_today_paise, v_today_count
  FROM public.fee_receipts
  WHERE school_id = p_school_id
    AND receipt_date = v_today_date
    AND status = 'active'
    AND (p_academic_year_id IS NULL OR academic_year_id = p_academic_year_id);

  -- This Month's Collections (IST current month)
  SELECT COALESCE(SUM(total_paise), 0), COUNT(*)
  INTO v_month_paise, v_month_count
  FROM public.fee_receipts
  WHERE school_id = p_school_id
    AND receipt_date >= v_first_of_month
    AND receipt_date <= v_today_date
    AND status = 'active'
    AND (p_academic_year_id IS NULL OR academic_year_id = p_academic_year_id);

  -- Filtered Period Total (or Full AY when dates are NULL)
  SELECT COALESCE(SUM(total_paise), 0), COUNT(*)
  INTO v_period_paise, v_period_count
  FROM public.fee_receipts
  WHERE school_id = p_school_id
    AND status = 'active'
    AND (p_academic_year_id IS NULL OR academic_year_id = p_academic_year_id)
    AND (p_start_date IS NULL OR receipt_date >= p_start_date)
    AND (p_end_date IS NULL OR receipt_date <= p_end_date);

  -- Digital / Online (UPI, Bank Transfer, Online gateway, Card)
  SELECT COALESCE(SUM(p.amount_paise), 0), COUNT(DISTINCT r.id)
  INTO v_online_paise, v_online_count
  FROM public.fee_payments p
  JOIN public.fee_receipts r ON p.receipt_id = r.id
  WHERE r.school_id = p_school_id
    AND r.status = 'active'
    AND p.mode IN ('upi', 'bank_transfer', 'online', 'card')
    AND (p_academic_year_id IS NULL OR r.academic_year_id = p_academic_year_id)
    AND (p_start_date IS NULL OR r.receipt_date >= p_start_date)
    AND (p_end_date IS NULL OR r.receipt_date <= p_end_date);

  -- Cash Payments
  SELECT COALESCE(SUM(p.amount_paise), 0), COUNT(DISTINCT r.id)
  INTO v_cash_paise, v_cash_count
  FROM public.fee_payments p
  JOIN public.fee_receipts r ON p.receipt_id = r.id
  WHERE r.school_id = p_school_id
    AND r.status = 'active'
    AND p.mode = 'cash'
    AND (p_academic_year_id IS NULL OR r.academic_year_id = p_academic_year_id)
    AND (p_start_date IS NULL OR r.receipt_date >= p_start_date)
    AND (p_end_date IS NULL OR r.receipt_date <= p_end_date);

  -- Cheque Payments (tracked separately)
  SELECT COALESCE(SUM(p.amount_paise), 0), COUNT(DISTINCT r.id)
  INTO v_cheque_paise, v_cheque_count
  FROM public.fee_payments p
  JOIN public.fee_receipts r ON p.receipt_id = r.id
  WHERE r.school_id = p_school_id
    AND r.status = 'active'
    AND p.mode = 'cheque'
    AND (p_academic_year_id IS NULL OR r.academic_year_id = p_academic_year_id)
    AND (p_start_date IS NULL OR r.receipt_date >= p_start_date)
    AND (p_end_date IS NULL OR r.receipt_date <= p_end_date);

  -- Cancelled Receipts within selected scope
  SELECT COUNT(*), COALESCE(SUM(total_paise), 0)
  INTO v_cancelled_count, v_cancelled_paise
  FROM public.fee_receipts
  WHERE school_id = p_school_id
    AND status = 'cancelled'
    AND (p_academic_year_id IS NULL OR academic_year_id = p_academic_year_id)
    AND (p_start_date IS NULL OR receipt_date >= p_start_date)
    AND (p_end_date IS NULL OR receipt_date <= p_end_date);

  RETURN jsonb_build_object(
    'todayPaise', v_today_paise,
    'todayCount', v_today_count,
    'thisMonthPaise', v_month_paise,
    'thisMonthCount', v_month_count,
    'periodPaise', v_period_paise,
    'periodCount', v_period_count,
    'onlinePaise', v_online_paise,
    'onlineCount', v_online_count,
    'cashPaise', v_cash_paise,
    'cashCount', v_cash_count,
    'chequePaise', v_cheque_paise,
    'chequeCount', v_cheque_count,
    'cancelledCount', v_cancelled_count,
    'cancelledPaise', v_cancelled_paise,
    'totalAuditedCount', v_period_count + v_cancelled_count
  );
END;
$function$;

-- 7. Update Student Fee Management RPC (`with_dues` alignment + actual receipts metric)
CREATE OR REPLACE FUNCTION public.get_student_fee_management_data(
  p_school_id uuid,
  p_academic_year_id uuid DEFAULT NULL::uuid,
  p_class_id uuid DEFAULT NULL::uuid,
  p_section_id uuid DEFAULT NULL::uuid,
  p_fee_status text DEFAULT 'all'::text,
  p_transport_filter text DEFAULT 'all'::text,
  p_quick_pill text DEFAULT 'with_invoices'::text,
  p_search text DEFAULT ''::text,
  p_due_date_from date DEFAULT NULL::date,
  p_due_date_to date DEFAULT NULL::date,
  p_sort_by text DEFAULT 'admission_no'::text,
  p_sort_order text DEFAULT 'asc'::text,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today_date                 DATE;
  v_effective_ay_id            UUID := p_academic_year_id;
  v_effective_ay_name          TEXT := 'Academic Year';
  v_total_enrolled_count       INT := 0;
  v_structure_assigned_cnt     INT := 0;
  v_students_invoices_cnt      INT := 0;
  v_transport_only_cnt         INT := 0;

  v_total_gross_paise          BIGINT := 0;
  v_total_concessions_paise    BIGINT := 0;
  v_total_net_fees_paise       BIGINT := 0;
  v_total_collected_paise      BIGINT := 0;
  v_actual_receipt_paise       BIGINT := 0;
  v_total_pending_paise        BIGINT := 0;
  v_total_overdue_paise        BIGINT := 0;
  v_total_advance_credit       BIGINT := 0;
  v_total_net_pending_paise    BIGINT := 0;
  v_eligible_advance_credit    BIGINT := 0;

  v_fully_paid_cnt             INT := 0;
  v_with_dues_cnt              INT := 0;
  v_partially_paid_cnt         INT := 0;
  v_upcoming_cnt               INT := 0;
  v_overdue_cnt                INT := 0;

  v_total_filtered_count       INT := 0;
  v_students_json              JSONB := '[]'::JSONB;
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
      ORDER BY start_date DESC NULLS LAST, created_at DESC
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
      AND (v_effective_ay_id IS NULL OR fc.academic_year_id IS NULL OR fc.academic_year_id = v_effective_ay_id)
    GROUP BY fc.student_id
  ),
  transport_agg AS (
    SELECT ta.student_id, true AS has_active_transport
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
      COALESCE(pp.parent_phone, '—') AS parent_phone,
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
      WHEN cs.earliest_overdue_date IS NOT NULL AND GREATEST(0, cs.total_overdue_paise - cs.advance_credit_paise) > 0
      THEN GREATEST(0, (v_today_date - cs.earliest_overdue_date))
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

  -- Actual receipt collections in the target AY for cross-page reconciliation transparency
  SELECT COALESCE(SUM(r.total_paise), 0)
  INTO v_actual_receipt_paise
  FROM public.fee_receipts r
  WHERE r.school_id = p_school_id
    AND r.status = 'active'
    AND (v_effective_ay_id IS NULL OR r.academic_year_id = v_effective_ay_id);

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
    COALESCE(SUM(LEAST(net_pending_paise, net_overdue_paise)), 0),
    COALESCE(SUM(advance_credit_paise), 0),
    COALESCE(SUM(net_pending_paise), 0),
    COALESCE(SUM(CASE WHEN fee_status = 'fully_paid' THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN net_pending_paise > 0 THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN fee_status = 'partially_paid' THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN fee_status = 'upcoming' THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN fee_status = 'overdue' OR LEAST(net_pending_paise, net_overdue_paise) > 0 THEN 1 ELSE 0 END), 0)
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

  v_eligible_advance_credit := GREATEST(0, v_total_pending_paise - v_total_net_pending_paise);

  CREATE TEMP TABLE temp_filtered_students ON COMMIT DROP AS
  SELECT *
  FROM temp_student_fee_base tb
  WHERE
    (p_class_id IS NULL OR tb.class_id = p_class_id)
    AND (p_section_id IS NULL OR tb.section_id = p_section_id)
    AND (
      p_fee_status = 'all'
      OR (p_fee_status = 'with_dues' AND tb.net_pending_paise > 0)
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
      OR (p_quick_pill = 'with_dues' AND tb.net_pending_paise > 0)
      OR (p_quick_pill = 'overdue' AND (tb.fee_status = 'overdue' OR tb.net_overdue_paise > 0))
      OR (p_quick_pill = 'fully_paid' AND (tb.fee_status = 'fully_paid' OR tb.net_pending_paise = 0))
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
      'actual_receipt_collections_paise', v_actual_receipt_paise,
      'total_pending_paise', v_total_pending_paise,
      'total_overdue_paise', v_total_overdue_paise,
      'total_advance_credit_paise', v_total_advance_credit,
      'eligible_advance_credit_paise', v_eligible_advance_credit,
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
$function$;

-- 8. New Consolidated Fee Reports Summary RPC (Fixes Class-Wise ₹0 bug via student_enrollments)
CREATE OR REPLACE FUNCTION public.get_fee_reports_summary(
  p_school_id uuid,
  p_academic_year_id uuid DEFAULT NULL::uuid,
  p_start_date date DEFAULT NULL::date,
  p_end_date date DEFAULT NULL::date,
  p_class_id uuid DEFAULT NULL::uuid,
  p_section_id uuid DEFAULT NULL::uuid,
  p_fee_head_id uuid DEFAULT NULL::uuid,
  p_payment_mode text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today_date             DATE;
  v_effective_ay_id        UUID := p_academic_year_id;
  v_class_summaries        JSONB := '[]'::JSONB;
  v_payment_methods        JSONB := '[]'::JSONB;
  v_aging_analysis         JSONB := '[]'::JSONB;
  v_concessions_breakdown  JSONB := '{}'::JSONB;
  v_summary                JSONB := '{}'::JSONB;
BEGIN
  PERFORM public.assert_school_finance_staff(p_school_id);
  v_today_date := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;

  IF v_effective_ay_id IS NULL THEN
    SELECT id INTO v_effective_ay_id
    FROM public.academic_years
    WHERE school_id = p_school_id AND is_current = true
    LIMIT 1;
  END IF;

  -- Roster with resolved class & section via latest student_enrollments
  CREATE TEMP TABLE temp_report_roster ON COMMIT DROP AS
  WITH latest_enr AS (
    SELECT DISTINCT ON (se.student_id)
      se.student_id,
      se.class_id,
      se.section_id
    FROM public.student_enrollments se
    WHERE se.school_id = p_school_id
      AND (v_effective_ay_id IS NULL OR se.academic_year_id = v_effective_ay_id)
      AND se.status IN ('active', 'enrolled')
    ORDER BY se.student_id, se.created_at DESC
  )
  SELECT
    s.id AS student_id,
    COALESCE(le.class_id, s.admission_class_id) AS class_id,
    le.section_id AS section_id,
    COALESCE(s.previous_year_balance_paise, 0) AS prev_bal_paise
  FROM public.students s
  LEFT JOIN latest_enr le ON le.student_id = s.id
  WHERE s.school_id = p_school_id
    AND s.deleted_at IS NULL
    AND (s.status IS NULL OR s.status IN ('active', 'enrolled'))
    AND (p_class_id IS NULL OR COALESCE(le.class_id, s.admission_class_id) = p_class_id)
    AND (p_section_id IS NULL OR le.section_id = p_section_id);

  CREATE TEMP TABLE temp_report_dues ON COMMIT DROP AS
  SELECT
    d.*,
    tr.class_id,
    tr.section_id
  FROM public.student_dues d
  JOIN temp_report_roster tr ON tr.student_id = d.student_id
  WHERE d.school_id = p_school_id
    AND d.status <> 'cancelled'
    AND (v_effective_ay_id IS NULL OR d.academic_year_id = v_effective_ay_id)
    AND (p_fee_head_id IS NULL OR d.fee_head_id = p_fee_head_id);

  CREATE TEMP TABLE temp_report_receipts ON COMMIT DROP AS
  SELECT
    r.id,
    r.student_id,
    r.total_paise,
    r.receipt_date,
    r.source,
    tr.class_id
  FROM public.fee_receipts r
  JOIN temp_report_roster tr ON tr.student_id = r.student_id
  WHERE r.school_id = p_school_id
    AND r.status = 'active'
    AND (v_effective_ay_id IS NULL OR r.academic_year_id = v_effective_ay_id)
    AND (p_start_date IS NULL OR r.receipt_date >= p_start_date)
    AND (p_end_date IS NULL OR r.receipt_date <= p_end_date)
    AND (
      p_payment_mode IS NULL OR EXISTS (
        SELECT 1 FROM public.fee_payments fp
        WHERE fp.receipt_id = r.id AND LOWER(fp.mode) = LOWER(p_payment_mode)
      )
    );

  -- Class-wise breakdown
  WITH student_counts AS (
    SELECT class_id, COUNT(*) AS student_cnt
    FROM temp_report_roster
    GROUP BY class_id
  ),
  due_cls AS (
    SELECT
      class_id,
      COALESCE(SUM(gross_paise), 0) AS gross_paise,
      COALESCE(SUM(concession_paise), 0) AS concession_paise,
      COALESCE(SUM(net_paise), 0) AS net_paise,
      COALESCE(SUM(paid_paise), 0) AS paid_against_fees_paise,
      COALESCE(SUM(CASE WHEN status IN ('waived', 'carried_forward') THEN 0 ELSE balance_paise END), 0) AS pending_paise,
      COALESCE(SUM(CASE WHEN status NOT IN ('waived', 'carried_forward') AND due_date < v_today_date AND balance_paise > 0 THEN balance_paise ELSE 0 END), 0) AS overdue_paise
    FROM temp_report_dues
    GROUP BY class_id
  ),
  rcpt_cls AS (
    SELECT class_id, COALESCE(SUM(total_paise), 0) AS collected_paise
    FROM temp_report_receipts
    GROUP BY class_id
  )
  SELECT COALESCE(JSONB_AGG(obj ORDER BY sort_ord, class_name), '[]'::JSONB)
  INTO v_class_summaries
  FROM (
    SELECT
      c.sort_order AS sort_ord,
      c.name AS class_name,
      JSONB_BUILD_OBJECT(
        'class_id', c.id,
        'class_name', c.name,
        'total_students_count', COALESCE(sc.student_cnt, 0),
        'gross_paise', COALESCE(dc.gross_paise, 0),
        'concession_paise', COALESCE(dc.concession_paise, 0),
        'billed_paise', COALESCE(dc.net_paise, 0),
        'collected_paise', COALESCE(rc.collected_paise, 0),
        'paid_against_fees_paise', COALESCE(dc.paid_against_fees_paise, 0),
        'pending_paise', COALESCE(dc.pending_paise, 0),
        'overdue_paise', COALESCE(dc.overdue_paise, 0),
        'collection_pct', CASE WHEN COALESCE(dc.net_paise, 0) > 0 THEN ROUND(((COALESCE(dc.paid_against_fees_paise, 0)::NUMERIC / dc.net_paise::NUMERIC) * 100), 1) ELSE 0 END
      ) AS obj
    FROM public.classes c
    LEFT JOIN student_counts sc ON sc.class_id = c.id
    LEFT JOIN due_cls dc ON dc.class_id = c.id
    LEFT JOIN rcpt_cls rc ON rc.class_id = c.id
    WHERE c.school_id = p_school_id
      AND (p_class_id IS NULL OR c.id = p_class_id)
      AND (COALESCE(sc.student_cnt, 0) > 0 OR COALESCE(dc.gross_paise, 0) > 0 OR COALESCE(rc.collected_paise, 0) > 0)
  ) sub;

  -- Payment Methods Breakdown
  WITH mode_totals AS (
    SELECT
      LOWER(COALESCE(fp.mode, tr.source, 'cash')) AS mode_key,
      COALESCE(SUM(COALESCE(fp.amount_paise, tr.total_paise)), 0) AS amount_paise,
      COUNT(DISTINCT tr.id) AS tx_count
    FROM temp_report_receipts tr
    LEFT JOIN public.fee_payments fp ON fp.receipt_id = tr.id
    WHERE p_payment_mode IS NULL OR LOWER(COALESCE(fp.mode, tr.source, 'cash')) = LOWER(p_payment_mode)
    GROUP BY LOWER(COALESCE(fp.mode, tr.source, 'cash'))
  )
  SELECT COALESCE(JSONB_AGG(
    JSONB_BUILD_OBJECT(
      'mode', mode_key,
      'amount_paise', amount_paise,
      'transaction_count', tx_count
    ) ORDER BY amount_paise DESC
  ), '[]'::JSONB)
  INTO v_payment_methods
  FROM mode_totals
  WHERE amount_paise > 0;

  -- Aging Buckets
  SELECT JSONB_BUILD_ARRAY(
    JSONB_BUILD_OBJECT('bucket', 'not_due', 'label', 'Not Yet Due', 'amount_paise', COALESCE(SUM(CASE WHEN balance_paise > 0 AND status NOT IN ('waived', 'carried_forward') AND due_date >= v_today_date THEN balance_paise ELSE 0 END), 0), 'invoice_count', COALESCE(COUNT(*) FILTER (WHERE balance_paise > 0 AND status NOT IN ('waived', 'carried_forward') AND due_date >= v_today_date), 0), 'color', '#10B981'),
    JSONB_BUILD_OBJECT('bucket', '1_30', 'label', '1–30 Days', 'amount_paise', COALESCE(SUM(CASE WHEN balance_paise > 0 AND status NOT IN ('waived', 'carried_forward') AND (v_today_date - due_date) BETWEEN 1 AND 30 THEN balance_paise ELSE 0 END), 0), 'invoice_count', COALESCE(COUNT(*) FILTER (WHERE balance_paise > 0 AND status NOT IN ('waived', 'carried_forward') AND (v_today_date - due_date) BETWEEN 1 AND 30), 0), 'color', '#FBBF24'),
    JSONB_BUILD_OBJECT('bucket', '31_60', 'label', '31–60 Days', 'amount_paise', COALESCE(SUM(CASE WHEN balance_paise > 0 AND status NOT IN ('waived', 'carried_forward') AND (v_today_date - due_date) BETWEEN 31 AND 60 THEN balance_paise ELSE 0 END), 0), 'invoice_count', COALESCE(COUNT(*) FILTER (WHERE balance_paise > 0 AND status NOT IN ('waived', 'carried_forward') AND (v_today_date - due_date) BETWEEN 31 AND 60), 0), 'color', '#F97316'),
    JSONB_BUILD_OBJECT('bucket', '61_90', 'label', '61–90 Days', 'amount_paise', COALESCE(SUM(CASE WHEN balance_paise > 0 AND status NOT IN ('waived', 'carried_forward') AND (v_today_date - due_date) BETWEEN 61 AND 90 THEN balance_paise ELSE 0 END), 0), 'invoice_count', COALESCE(COUNT(*) FILTER (WHERE balance_paise > 0 AND status NOT IN ('waived', 'carried_forward') AND (v_today_date - due_date) BETWEEN 61 AND 90), 0), 'color', '#EF4444'),
    JSONB_BUILD_OBJECT('bucket', '90_plus', 'label', '90+ Days', 'amount_paise', COALESCE(SUM(CASE WHEN balance_paise > 0 AND status NOT IN ('waived', 'carried_forward') AND (v_today_date - due_date) > 90 THEN balance_paise ELSE 0 END), 0), 'invoice_count', COALESCE(COUNT(*) FILTER (WHERE balance_paise > 0 AND status NOT IN ('waived', 'carried_forward') AND (v_today_date - due_date) > 90), 0), 'color', '#991B1B')
  )
  INTO v_aging_analysis
  FROM temp_report_dues;

  -- Concessions & Waivers Breakdown
  SELECT JSONB_BUILD_OBJECT(
    'direct_waivers_count', COALESCE(COUNT(*) FILTER (WHERE concession_paise > 0), 0),
    'direct_waived_students_count', COALESCE(COUNT(DISTINCT student_id) FILTER (WHERE concession_paise > 0), 0),
    'direct_waivers_paise', COALESCE(SUM(concession_paise), 0),
    'student_concessions_count', (
      SELECT COUNT(*) FROM public.student_concessions sc
      WHERE sc.school_id = p_school_id
        AND (v_effective_ay_id IS NULL OR sc.academic_year_id = v_effective_ay_id)
        AND sc.status IN ('approved', 'active', 'pending')
    )
  )
  INTO v_concessions_breakdown
  FROM temp_report_dues;

  RETURN JSONB_BUILD_OBJECT(
    'classSummaries', v_class_summaries,
    'paymentMethods', v_payment_methods,
    'agingAnalysis', v_aging_analysis,
    'concessionsBreakdown', v_concessions_breakdown
  );
END;
$function$;

-- 9. Strict Function Privilege Lockdown (Revoke PUBLIC/anon, Grant authenticated/service_role)
REVOKE ALL ON FUNCTION public.get_fee_dashboard_metrics(uuid, uuid, uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_fee_dashboard_metrics(uuid, uuid, uuid, date, date) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_dashboard_recent_collections(uuid, uuid, uuid, text, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_recent_collections(uuid, uuid, uuid, text, text, text, integer, integer) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_dashboard_top_pending_dues(uuid, uuid, uuid, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_top_pending_dues(uuid, uuid, uuid, text, integer, integer) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_fee_collections_summary(uuid, uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_fee_collections_summary(uuid, uuid, date, date) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_student_fee_management_data(uuid, uuid, uuid, uuid, text, text, text, text, date, date, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_student_fee_management_data(uuid, uuid, uuid, uuid, text, text, text, text, date, date, text, text, integer, integer) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_fee_reports_summary(uuid, uuid, date, date, uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_fee_reports_summary(uuid, uuid, date, date, uuid, uuid, uuid, text) TO authenticated, service_role;
