-- ============================================================================
-- Phase I-0.V-F Corrective Live-DB Migration
-- Migration: 20261207070000_phase_i0_v_f_live_db_hardening_fixes.sql
--
-- Findings resolved from live PostgreSQL 17 staging verification (acquhwvjpcohbybkjbof):
--   1. public.prevent_school_id_update() was attached to public.profiles in
--      022_multi_tenant_isolation_hardening.sql and blocked verified
--      set_active_school() / delete_school_data() / transfer_school_ownership()
--      transitions even when myzkool.allow_profile_auth_change = 'true'.
--      Fix: allow TG_TABLE_NAME = 'profiles' ONLY when
--      myzkool.allow_profile_auth_change = 'true' (which only privileged
--      SECURITY DEFINER RPCs set), while keeping direct client updates and all
--      domain tables strictly immutable.
--   2. Supabase default schema privileges leave TRUNCATE, TRIGGER, REFERENCES
--      granted to anon and authenticated on public tables unless explicitly
--      revoked (live test confirmed `anon` could TRUNCATE deletion_audit_logs).
--      Fix: revoke TRUNCATE, TRIGGER, REFERENCES across all tables in public
--      from PUBLIC, anon, and authenticated, and harden future default
--      privileges.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.prevent_school_id_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_TABLE_SCHEMA = 'public'
     AND TG_TABLE_NAME = 'profiles'
     AND COALESCE(current_setting('myzkool.allow_profile_auth_change', true), '') = 'true' THEN
    RETURN NEW;
  END IF;

  IF OLD.school_id IS DISTINCT FROM NEW.school_id THEN
    RAISE EXCEPTION 'Security Violation: school_id is immutable and cannot be transferred (% -> %)', OLD.school_id, NEW.school_id
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  v_rel RECORD;
BEGIN
  FOR v_rel IN
    SELECT schemaname, tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format(
      'REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE %I.%I FROM PUBLIC, anon, authenticated',
      v_rel.schemaname,
      v_rel.tablename
    );
  END LOOP;
END $$;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLES FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
