# Stage D5, D6 & Stage G — OTP, Deletion Audit & HR Leave Verification

## 1. Distributed OTP Abuse Protection (`ISS-006` / Stage G)

- **Multi-Instance Weakness Audited:** Initial Phase I-0 `otpService.ts` relied partly on an in-memory `ipRateLimitStore` `Map` alongside `create_otp_request(p_ip INET)` — vulnerable if callers rotated IPs, passed comma-separated `x-forwarded-for` / `::ffff:` strings causing `INET` cast failures, or hit separate Vercel serverless containers.
- **Phase I-0.V Corrective Hardening (`otpService.ts` + `20261207050000`):**
  1. Added `normalizeClientIp()` extracting the first valid IPv4/IPv6 hop and stripping `::ffff:` safely.
  2. Added per-mobile **5 requests / 15 minutes** burst protection across all purposes/IPs in both `otpService.ts` and Postgres `create_otp_request` (serialized via `pg_advisory_xact_lock(hashtext('otp:' || mobile))` + supporting `idx_otp_requests_mobile_created` and `idx_otp_requests_ip_created` indexes).
  3. Kept 60s resend cooldown and 10 requests / 15-min per-IP cap in Postgres RPCs so restarts/serverless scaling do not clear limits.
- **Verification Results:**
  - `test-phase0-auth.ts`: **17/17 PASS** (includes confirming previously locked IP stays locked even after valid OTP PIN reset).
  - `test-phase-i0-security-hardening.ts` D5 & D8: OTP replay prevention (`PASS`), production salt fail-closed (`PASS`), normalized IP header extraction (`PASS`), rotated-IP 5-request mobile burst block (`PASS`).
  - Live Postgres RPC multi-instance execution: **BLOCKED** pending isolated DB.

---

## 2. Account & School Deletion Authorization (`ISS-006`)

- Verified `deletionService.ts` never invokes `signInWithPassword` on shared `supabase` singleton; instead validates passwords via `verifyPasswordWithEphemeralClient` (`persistSession: false`).
- Verified `/api/deletion/*` routes enforce `requireAuthenticatedUser` (account deletion) and `requireSchoolContext` + `requirePermission("settings.manage")` + `requireSchoolOwnerRole` (school purge/ownership transfer).
- Unauthenticated `/api/deletion/account/preflight` & `/api/deletion/school/:id/preflight` return `401` (`PASS`).
- Real destructive purge / audit immutability checks against Postgres RLS (`20261207020000`): **BLOCKED** pending isolated DB.

---

## 3. Staff & HR Leave Workflow (`ISS-008`)

- Verified `hrRoutes.ts` & `hrAttendanceLeaveService.ts` in `test-hr-system.ts` (**6/6 PASS**) and `test-phase-i0-security-hardening.ts` D6 (**6/6 HR assertions PASS**):
  - Unauthorized submission for another staff member denied `403`.
  - Valid own leave submission reserves pending quota accurately.
  - Self-approval blocked `403 SELF_APPROVAL_FORBIDDEN`.
  - Authorized HR admin approves & updates `pending`/`used` balances accurately.
  - Repeated approval rejected without double-modifying balance.
  - Self-cancellation of pending request restores `pending` quota cleanly.
- Live Postgres trigger `enforce_hr_leave_request_security()` & `review_hr_leave_request()` RPC concurrency verification: **BLOCKED** pending isolated DB.
