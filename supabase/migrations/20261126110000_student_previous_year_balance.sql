-- Migration: 20261126110000_student_previous_year_balance.sql
-- Description: Add previous_year_balance_paise to public.students for persisting
--              previous academic session outstanding fee balance entered at admission.

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS previous_year_balance_paise BIGINT NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.students'::regclass
      AND conname = 'students_previous_year_balance_check'
  ) THEN
    ALTER TABLE public.students
      ADD CONSTRAINT students_previous_year_balance_check
      CHECK (previous_year_balance_paise >= 0);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
