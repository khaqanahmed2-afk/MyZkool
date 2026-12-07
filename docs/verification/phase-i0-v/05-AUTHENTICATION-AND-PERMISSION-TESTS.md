# Stage D — Authentication & Canonical Permission Verification

## 1. Master Admin Authentication (`ISS-001`)

| Check | Offline / Mock Result | Live Supabase Auth Result |
|---|---|---|
| Missing Bearer token on `/api/master-admin/auth/me` & `/session` -> `401` | **PASS** | **BLOCKED** |
| `Bearer test-token-...` in non-test runtime (`NODE_ENV=production`) rejected `401` | **PASS** | N/A |
| `admin@myzkool.in` / email-prefix fallback does not auto-provision `super_admin` | **PASS** | **BLOCKED** |
| School admin (`admin`) rejected with `403` on platform routes | **PASS** | **BLOCKED** |
| Inactive platform admin (`is_active = false`) rejected `403` | **PASS** | **BLOCKED** |
| Client context (`MasterAdminAuthContext.tsx`) lacks offline `test-token-` fallback | **PASS** | N/A |
| Active legitimate platform admin login with Supabase JWT & `platform_admins` lookup | **PASS (mock JWT)** (`test-phase1-master-admin-auth.ts`) | **BLOCKED** |

---

## 2. Canonical Effective Permissions (`ISS-007`)

Inspected `packages/shared/src/permissions.ts`, `src/middleware/auth.ts`, `src/middleware/permissions.ts`:
- **Default role retention with extras:** Teacher granted `students.write` retains all `ROLE_DEFAULT_PERMISSIONS.teacher` keys (**PASS**).
- **Explicit restrictions (`-`/`!`):** Removing `-students.archive` or `!hr.payroll.pay` strips the permission even if present in defaults or earlier in the array (**PASS**).
- **Phase I-0.V Fix — Repeated resolution regression:** Confirmed prior `getRequestPermissions(req)` concatenated `userPermissions` and `extra_permissions`, which would re-seed defaults and restore removed permissions if `user.extra_permissions` wasn't forwarded downstream. Fixed via `req.resolvedUserPermissions = true` in `auth.ts` and direct return in `permissions.ts`; verified in D8 (**PASS**).
- **Unknown permissions & unknown roles:** Rejected / fail closed `[]`; platform wildcard `'*'` excluded from `VALID_PERMISSION_KEYS` (**PASS**).
- **Error sanitization:** Caught middleware exceptions return generic `{ code: 'INTERNAL_ERROR' }` without internal stack or DB details (**PASS**).

---

## 3. School Onboarding, Switching & Multi-School Isolation (`ISS-002`)

- **School switching:** Replaced direct browser `profiles.update({ school_id })` calls across `AuthContext.tsx`, `schoolService.ts`, `academicService.ts`, `classSectionService.ts`, and `schoolAuthRoutes.ts` with `rpc("set_active_school", { p_school_id })`.
- **Revocation behavior:** `resolveVerifiedAuthorizedSchools` returns zero access for revoked schools even when `profiles.school_id` still holds the stale UUID (`test-school-authorization-isolation.ts`: **7/7 PASS**).
- **Live PostgreSQL execution of `set_active_school()` and real signup/onboarding E2E:** **BLOCKED** pending isolated DB.
