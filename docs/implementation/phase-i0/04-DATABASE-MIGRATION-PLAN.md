# Phase I-0: Forward-Only Database Migration Plan

All Phase I-0 database changes were authored as **forward-only, transactional SQL migrations** under `supabase/migrations/`. No existing applied migration files were modified.

---

## Migration Sequence (Execution Order)

| Order | Filename | Targets | Status |
|---|---|---|---|
| 1 | `supabase/migrations/20261207010000_phase_i0_profiles_and_tenant_authorization.sql` | `ISS-002` — `public.profiles`, `public.school_members`, `handle_new_user_profile()`, `prevent_school_id_update()`, `protect_profile_authorization_fields()`, `set_active_school(UUID)`, RLS helper functions (`my_school_ids`, `is_school_admin`, `is_school_owner`, `is_school_admin_or_owner`, `is_school_payroll_manager`, `has_role`, `current_school_id`, `get_current_school_id`, etc.) | **Pending Execution** (`BLOCKED` — no local DB; production execution prohibited in Phase I-0) |
| 2 | `supabase/migrations/20261207020000_phase_i0_otp_and_deletion_audit_hardening.sql` | `ISS-006` — `public.otp_requests` lockdown, `create_otp_request` / `verify_otp_request` RPCs, `public.deletion_audit_logs` `school_id` backfill + append-only/tenant-scoped RLS, `transfer_school_ownership`, `delete_school_data`, `verify_school_deletion_state` | **Pending Execution** (`BLOCKED`) |
| 3 | `supabase/migrations/20261207030000_phase_i0_hr_leave_authorization.sql` | `ISS-008` — `is_school_leave_approver`, `hr_leave_requests` tightened INSERT/UPDATE RLS, `enforce_hr_leave_request_security` trigger, transactional `review_hr_leave_request` RPC | **Pending Execution** (`BLOCKED`) |
| 4 | `supabase/migrations/20261207040000_phase_i0_billing_persistence_and_integrity.sql` | `ISS-003` — `public.razorpay_webhook_events`, `school_subscription_payments` & `school_subscriptions` client RLS lockdown, `create_school_subscription_order`, `_activate_school_subscription_internal`, `verify_and_activate_school_subscription`, `process_razorpay_webhook_event` | **Pending Execution** (`BLOCKED`) |

---

## Pre-Apply Staging & Production Verification Checklist

1. **Snapshot / Backup:** Confirm Supabase daily backup and capture point-in-time recovery timestamp prior to applying migrations.
2. **Audit Pre-Migration Data Compatibility (Read-Only):**
   - Check `profiles` rows lacking corresponding `school_members` rows.
   - Check duplicate/multiple `school_subscriptions` rows per `school_id` (Note: `20261207040000` locks only the latest `school_subscriptions` row `ORDER BY created_at DESC` via `FOR UPDATE` because `school_subscriptions` does not enforce `UNIQUE(school_id)`).
3. **Apply in Staging / Isolated DB First:**
   - Run migrations `20261207010000` through `20261207040000` sequentially against an isolated staging branch/local Supabase instance.
   - Execute `scripts/verify_phase_i0_isolated_db.ts` with `MYZKOOL_ISOLATED_ENV_CONFIRMED=true` to assert `profiles` self-update denial, metadata immunity, `set_active_school`, `otp_requests` denial, and billing RLS restrictions.
4. **Apply to Production (Only Upon Explicit Approval):**
   - Apply all 4 migrations via Supabase CLI (`supabase db push`) or approved migration pipeline in timestamp order.
   - Confirm server environment variables (`APP_MASTER_KEY`, `OTP_SALT`, `ANALYTICS_HASH_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`) are deployed synchronously with the application release.
