# Stage C — Database Migration Verification Results

## 1. Migration Inventory & Execution Status

| # | Migration File | Purpose | Static SQL Audit | Live Postgres Clean Install | Live Postgres Upgrade |
|---|---|---|---|---|---|
| 1 | `20261207010000_phase_i0_profiles_and_tenant_authorization.sql` | `profiles` immutability, column `REVOKE`/`GRANT`, hardened signup trigger, revocation-safe helpers, `set_active_school`, split `school_members` policies | **PASS** (650L, balanced `BEGIN`/`COMMIT` & `$$`) | **BLOCKED** | **BLOCKED** |
| 2 | `20261207020000_phase_i0_otp_and_deletion_audit_hardening.sql` | `otp_requests` client `REVOKE`, OTP RPCs, `deletion_audit_logs` `school_id` + append-only scoped RLS, deletion RPCs | **PASS** (522L, balanced) | **BLOCKED** | **BLOCKED** |
| 3 | `20261207030000_phase_i0_hr_leave_authorization.sql` | `is_school_leave_approver`, `hr_leave_requests` `WITH CHECK`, state trigger, transactional `review_hr_leave_request` RPC | **PASS** (361L, balanced) | **BLOCKED** | **BLOCKED** |
| 4 | `20261207040000_phase_i0_billing_persistence_and_integrity.sql` | `razorpay_webhook_events`, billing RLS, order/verify/webhook RPCs | **PASS** (591L, balanced) | **BLOCKED** | **BLOCKED** |
| 5 | `20261207050000_phase_i0_v_corrective_hardening.sql` *(New in I-0.V)* | Deduplicate multi-active `school_subscriptions` cleanly, add `idx_school_subscriptions_one_active_per_school`, `pg_advisory_xact_lock`, `p_verified_status = 'captured'` enforcement, distributed OTP per-mobile burst & indexes | **PASS** (421L, balanced `BEGIN`/`COMMIT` & `6` `$$`) | **BLOCKED** | **BLOCKED** |

---

## 2. Static Schema & Privilege Inspection Notes (Stage C2 & C5)

1. **`school_subscriptions` Active Invariant (`20261207050000`):**
   - `004_subscriptions.sql:30-50` defined no `UNIQUE` constraint on `school_id`, meaning cold concurrent checkout + webhook arrivals could insert multiple `active` rows.
   - `20261207050000` resolves this without discarding historical rows: existing multi-active rows are ranked by `current_period_ends_at DESC NULLS LAST, updated_at DESC, created_at DESC, id DESC`, older duplicates are updated to `status = 'cancelled'` with audit metadata, and partial unique index `idx_school_subscriptions_one_active_per_school` (`WHERE status = 'active'`) + `pg_advisory_xact_lock` enforce single active subscription per school.
2. **`public.profiles` Column Grants vs Table Grants (`20261207010000`):**
   - Explicitly executes `REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM anon, authenticated` before granting `INSERT`/`UPDATE` strictly on safe user-editable columns (`full_name`, `phone`, `onboarding_completed`, `current_onboarding_step`, `updated_at`), backed by trigger `protect_profile_authorization_fields()`.
   - Requires live Postgres verification against existing pre-I-0 policies/triggers once an isolated DB is available.
3. **`SECURITY DEFINER` Search Path & Grants:**
   - All Phase I-0 and I-0.V `SECURITY DEFINER` functions declare explicit `SET search_path = public, ... , pg_temp`, revoke execution from `PUBLIC`, and grant only to `authenticated` / `anon` / `service_role` as required.
   - `_activate_school_subscription_internal` revokes execution from `PUBLIC, anon, authenticated`.

---

## 3. Clean Install, Upgrade & Effective Privilege Verification

- Clean installation from `001` through `20261207050000`, pre-I-0 legacy upgrade with synthetic historical rows, and effective PostgreSQL `pg_policies`/`information_schema.column_privileges` verification are **BLOCKED** pending an isolated local or staging Supabase database.
- Static SQL balance check cannot substitute for PostgreSQL execution (`Stage C3`).
