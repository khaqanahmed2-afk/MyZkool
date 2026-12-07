# Phase I-0: Authentication, Tenant Isolation & Authorization Architecture

## 1. Master Admin Authentication (`ISS-001`)

### Previous Vulnerability
- Email prefixes (`admin@myzkool`, `myzkool.official@gmail.com`, `khaqan@myzkool.*`) automatically provisioned `super_admin` access.
- `test-token-` bearer tokens and `mockPlatformAdminsRegistry` were active without strict test-only gating, and `MasterAdminAuthContext.tsx` fell back to `test-token-admin:...` when browser Supabase env vars were absent.

### Hardened Flow
1. `verifyMasterAdminToken` (`src/middleware/masterAdminAuth.ts`) extracts the `Authorization: Bearer <jwt>` token.
2. In non-test runtimes (`NODE_ENV !== "test"` or `MYZKOOL_ENABLE_TEST_TOKENS !== "true"` or `VERCEL === "1"`), `test-token-*` values are never honored; missing/unconfigured Supabase returns `503`.
3. Supabase JWT is verified server-side via `auth.getUser(token)`, and `resolvePlatformAdminByAuthId` queries `platform_admins` joined with `platform_roles` using a stateless client (`persistSession: false`) sending `"x-myzkool-master-scope": "true"`.
4. Only active (`is_active = true`) platform admins with recognized platform roles are attached to `req.platformAdmin`; `req.supabaseClient` attaches `"x-myzkool-master-scope": "true"` only **after** authentication passes (contextual scope header, never an auth bypass).
5. `POST /api/master-admin/auth/session` (`src/routes/api/masterAdminAuthRoutes.ts`) now delegates directly to `verifyMasterAdminToken` instead of duplicating auth logic.
6. Client context (`src/context/MasterAdminAuthContext.tsx`) fails closed when Supabase is unconfigured rather than issuing mock admin sessions.

---

## 2. Profiles, Tenant Membership & Multi-School Switching (`ISS-002`)

### Database Layer (`20261207010000_phase_i0_profiles_and_tenant_authorization.sql`)
- **Column-level privilege lockdown:** `REVOKE UPDATE (role, school_id, custom_permissions, auth_id, id) ON public.profiles FROM authenticated, anon;` plus `GRANT UPDATE` strictly on editable non-authorization columns (`full_name`, `phone`, `mobile`, `avatar_url`, `updated_at`, etc.).
- **Trigger defense-in-depth:** `prevent_school_id_update()` and `protect_profile_authorization_fields()` block unauthorized updates to `school_id`, `role`, `custom_permissions`, and `auth_id` unless executed inside `SECURITY DEFINER` RPCs / `service_role`.
- **Hardened signup trigger (`handle_new_user_profile()`):** Ignores `raw_user_meta_data` `school_id` and `role` claims; initializes users with unprivileged safe defaults (`role = 'parent'`, `school_id = NULL`) unless onboarded via verified server workflows.
- **Revocation-safe RLS helpers:** `my_school_ids()`, `user_has_school_membership()`, `school_member_school_ids()`, `school_admin_school_ids()`, `is_school_admin()`, `current_school_id()`, `get_current_school_id()`, `is_school_admin_or_owner()`, `is_school_payroll_manager()`, and `has_role()` check `school_members` with `active = true` and deny legacy `profiles.school_id` fallback if a `school_members` row for that user/school exists with `active = false`.
- **Verified school switching RPC:** `set_active_school(p_school_id UUID)` verifies active membership for `auth.uid()` before updating `profiles.school_id` / active context.
- **Non-recursive `school_members` policies:** Replaced recursive `tenant_write_school_members` with split `INSERT`/`UPDATE`/`DELETE` policies backed by `SECURITY DEFINER` helpers `is_school_owner()` and `is_school_admin_or_owner()`.

### Application Layer
- `src/lib/schoolAuthorization.ts`: Fetches all `school_members` rows for the user (including `active = false`), computes `revokedSchoolIds`, and never restores access via stale `profiles.school_id` when a school membership is revoked.
- `src/context/AuthContext.tsx`, `src/routes/schoolAuthRoutes.ts`, `src/services/schoolService.ts`, `src/services/academicService.ts`, `src/services/classSectionService.ts`: Removed direct `profiles.school_id`/`role` updates and `user_metadata` role/school trust; migrated active school switching to `rpc("set_active_school", { p_school_id })`.

---

## 3. Canonical Effective Permissions (`ISS-007`)

`resolveEffectivePermissions(role, customPermissions)` in `packages/shared/src/permissions.ts`:
1. Normalizes role via `normalizePermissionRole(role)`. Unknown/empty roles fail closed (`[]`).
2. Seeds base permissions from `ROLE_DEFAULT_PERMISSIONS[normalizedRole]`.
3. Processes `customPermissions`:
   - Recognizes only valid keys present in `VALID_PERMISSION_KEYS` (rejecting arbitrary strings and platform-only prefixes).
   - Entries prefixed with `-` or `!` explicitly revoke a default permission.
   - Standard valid keys add permissions cleanly and deduplicate.
4. Wired consistently into `src/middleware/auth.ts` (`req.userPermissions = resolveEffectivePermissions(...)`) and `src/middleware/permissions.ts` (`getRequestPermissions(req)`), and stripped raw internal error objects from 500 error JSON responses.

---

## 4. OTP, Data Deletion & HR Leave AuthZ (`ISS-006`, `ISS-008`)

- **OTP (`src/services/auth/otpService.ts`):** Constant-time verification (`crypto.timingSafeEqual`), per-IP rate limiting (`10` requests / 15 min window in-process guard backed by DB RPCs `create_otp_request` / `verify_otp_request`), and production salt fail-closed enforcement.
- **Deletion (`src/routes/deletionRoutes.ts`, `src/services/deletionService.ts`):** Removed shared singleton `signInWithPassword` session-pollution risk by validating passwords with `verifyPasswordWithEphemeralClient` (`persistSession: false`); replaced forged-header/metadata `requireAuth` with `requireAuthenticatedUser` (account deletion) and `requireSchoolContext` + `requirePermission("settings.manage")` + `requireSchoolOwnerRole` (school deletion).
- **HR Leave (`src/routes/hrRoutes.ts`, `src/services/hr/hrAttendanceLeaveService.ts`, `20261207030000`):** Staff can submit only their own leave unless possessing `staff.manage`/`hr.manage`/`settings.manage`/`owner`/`admin` privileges; self-approval is unconditionally blocked with `403 SELF_APPROVAL_FORBIDDEN`; `review_hr_leave_request` RPC + status conditional lock prevent double approval/balance corruption; added `POST /leaves/requests/:id/cancel`; `auditHr` passes request-scoped `req.supabaseClient`.
