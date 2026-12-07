# Phase I-0: Production Deployment Checklist

**DO NOT execute any production action below without explicit engineering & owner authorization.**

---

## 1. Pre-Deployment Environment Variables (Vercel / Node Server)

Verify every secret below is set in **Production** (server-side only; **never** prefix secrets with `VITE_`):

- [ ] `APP_MASTER_KEY` — 32-byte base64 key (`openssl rand -base64 32`)
- [ ] `APP_MASTER_KEY_PREVIOUS` — previous 32-byte base64 key (only needed if rotating an existing production key)
- [ ] `OTP_SALT` — strong random server secret (`openssl rand -hex 32`)
- [ ] `ANALYTICS_HASH_SECRET` — strong random server secret (`openssl rand -hex 32`)
- [ ] `SUPABASE_URL` & `VITE_SUPABASE_URL` — production Supabase project URL
- [ ] `VITE_SUPABASE_ANON_KEY` — Supabase anon/publishable key
- [ ] `SUPABASE_SERVICE_ROLE_KEY` — server-only Supabase service role key
- [ ] `RAZORPAY_KEY_ID` & `VITE_RAZORPAY_KEY_ID` — Razorpay key ID
- [ ] `RAZORPAY_KEY_SECRET` — Razorpay API secret
- [ ] `RAZORPAY_WEBHOOK_SECRET` — Razorpay dashboard webhook signing secret for `https://<domain>/api/razorpay/webhook`
- [ ] `NODE_ENV=production`
- [ ] Confirm `MYZKOOL_ENABLE_TEST_TOKENS` is **UNSET / NOT PRESENT** in production and preview environments.

---

## 2. Database Migration & Admin Verification

- [ ] Capture Supabase PITR / pre-deployment snapshot.
- [ ] Run read-only audit of `platform_admins` to verify all legitimate Master Admins have `is_active = true` and valid `auth_id` + `role_id` links.
- [ ] Apply migrations in staging/isolated DB first and run `scripts/verify_phase_i0_isolated_db.ts` (`MYZKOOL_ISOLATED_ENV_CONFIRMED=true`).
- [ ] Apply forward-only migrations in order:
  1. `20261207010000_phase_i0_profiles_and_tenant_authorization.sql`
  2. `20261207020000_phase_i0_otp_and_deletion_audit_hardening.sql`
  3. `20261207030000_phase_i0_hr_leave_authorization.sql`
  4. `20261207040000_phase_i0_billing_persistence_and_integrity.sql`

---

## 3. Razorpay Webhook & Post-Deploy Smoke Checks

- [ ] Register webhook endpoint `https://<canonical-domain>/api/razorpay/webhook` in Razorpay Dashboard for `payment.captured`, `order.paid`, and `payment.failed` using `RAZORPAY_WEBHOOK_SECRET`.
- [ ] Verify `GET /api/health` returns `200` JSON (and zero secrets/stack traces).
- [ ] Verify `GET /api/master-admin/auth/me` with no token or with `test-token-admin:1` returns `401`.
- [ ] Verify unauthenticated `POST /api/create-order` returns `401`.
- [ ] Verify legitimate Master Admin login, multi-school admin switching (`set_active_school`), HR leave approval, and Razorpay test-mode checkout + webhook delivery on staging.
