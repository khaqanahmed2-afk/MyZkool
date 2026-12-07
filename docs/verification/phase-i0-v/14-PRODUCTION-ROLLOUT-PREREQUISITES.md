# Stage M — Production Rollout Prerequisites (Do Not Execute)

Production deployment remains **strictly prohibited** until every gate below completes in an isolated staging/preview environment and explicit owner sign-off is given:

1. **Isolated Database Execution Gate:**
   - Provision a staging Supabase project (excluding `nzphjfsgtkbvfrevduek`) or approved local Docker/Supabase instance.
   - Apply all existing migrations + all 5 Phase I-0/I-0.V forward migrations (`20261207010000` through `20261207050000`) cleanly and run upgrade tests against synthetic pre-I-0 legacy data.
   - Execute [verify_phase_i0_isolated_db.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/scripts/verify_phase_i0_isolated_db.ts) and the DB-dependent test files (`test-attendance-system.ts`, `test-complete-data-purge.ts`, `test-school-count-reconciliation.ts`, `test-phase2-dashboard-metrics.ts`) with `100%` pass rate.
2. **Pre-Production Backup Verification:**
   - Verify actual Supabase backup / PITR capability on `nzphjfsgtkbvfrevduek` and capture a fresh verified logical backup before any production schema changes.
3. **Production Data Compatibility Audit (Read-Only When Approved):**
   - Check legacy `school_subscriptions` for multiple `active` rows per school (handled non-destructively by `20261207050000`).
   - Check `platform_admins` rows (`is_active = true`, valid `auth_id` + `role_id`) so legitimate Master Admins keep access.
   - Check `profiles` / `school_members` consistency for existing active school admins.
4. **Vercel Environment & Razorpay Webhook Gate:**
   - Configure required server-only secrets (`APP_MASTER_KEY`, optional `APP_MASTER_KEY_PREVIOUS`, `OTP_SALT`, `ANALYTICS_HASH_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `VITE_RAZORPAY_KEY_ID`). Confirm `MYZKOOL_ENABLE_TEST_TOKENS` is absent.
   - Approve & complete full Vercel Preview smoke tests + Razorpay Test Mode checkout & webhook delivery first.
