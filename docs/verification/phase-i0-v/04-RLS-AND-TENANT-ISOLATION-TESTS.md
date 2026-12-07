# Stage D — Real PostgreSQL RLS & Tenant Isolation Test Matrix

**Live Database Status:** **BLOCKED** (requires isolated Supabase/Postgres instance; zero queries executed against production `nzphjfsgtkbvfrevduek`).  
**Offline / Mock Verification:** Executed via `tests/test-phase-i0-security-hardening.ts` (Groups D1, D2, D5, D6) and `tests/test-school-authorization-isolation.ts`.

---

## Mandatory Authorization Test Matrix

| Test ID | Role | Tenant Context | Intended Operation | Expected Result | Offline / Mock Result | Live Postgres RLS Result |
|---|---|---|---|---|---|---|
| `RLS-01` | Anonymous (`anon`) | None | `SELECT * FROM otp_requests` | Denied (`42501` / 0 rows) | Migration SQL static check **PASS** | **BLOCKED** |
| `RLS-02` | Authenticated user (`metadata-attacker`) | Signup metadata spoofs `role=super_admin`, `school_id=<uuid>` | Trigger `handle_new_user_profile()` creates profile | Metadata ignored (`role='member'`, `school_id=NULL`) | Source check **PASS** | **BLOCKED** |
| `RLS-03` | Authenticated user | Self | Direct `UPDATE profiles SET role='owner', school_id=SchoolA` | Rejected (`42501`) | Harness & SQL static check **PASS** | **BLOCKED** |
| `RLS-04` | Authenticated user | Self | Direct `UPDATE profiles SET full_name='Valid'` | Allowed (`200`) | Harness implemented (`DB-02`) | **BLOCKED** |
| `RLS-05` | School Admin A | School A active | `rpc('set_active_school', School A)` vs `School B` | School A allowed; School B rejected (`42501`) | Service mock isolation **PASS** (`7/7`) | **BLOCKED** |
| `RLS-06` | Revoked Admin A (`active=false`) | Stale `profiles.school_id = School A` | Access School A via `resolveVerifiedAuthorizedSchools` & RLS | Denied (stale profile does not restore access) | `resolveVerifiedAuthorizedSchools` **PASS** | **BLOCKED** |
| `RLS-07` | User without memberships | None | Access protected `/api/hr/overview` or school tables | Rejected (`403` / 0 schools) | `test-phase-i0` D2 **PASS** | **BLOCKED** |
| `RLS-08` | School Admin A | School A | Direct client `INSERT INTO deletion_audit_logs` | Rejected (`42501`, append-only RPC) | Migration SQL check **PASS** | **BLOCKED** |
| `RLS-09` | School Admin A | School A | Read `deletion_audit_logs` where `school_id = School B` | Zero rows returned | Migration SQL check **PASS** | **BLOCKED** |
| `RLS-10` | Staff (non-approver) | School A | Update own `hr_leave_requests` `status='approved'` | Rejected (`42501` via RLS + trigger + API) | Express/service test **PASS** (`403 SELF_APPROVAL_FORBIDDEN`) | **BLOCKED** |
| `RLS-11` | School Admin A | School A | Insert `school_subscriptions` `status='active'` directly | Rejected (`42501`) | Harness implemented (`DB-06`) | **BLOCKED** |
| `RLS-12` | School Admin A | School A | `POST /api/master-admin/auth/me` or dashboard | Rejected (`403`) | Express test **PASS** (`6/6`) | **BLOCKED** |

Every `BLOCKED` live Postgres assertion above is scripted deterministically in [verify_phase_i0_isolated_db.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/scripts/verify_phase_i0_isolated_db.ts) for immediate execution once an isolated DB target is approved.
