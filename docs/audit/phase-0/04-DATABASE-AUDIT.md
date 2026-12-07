# Stage 3 — Database Schema, Constraints, Indexes, RLS & Integrity Audit

**Generated:** 2026-12-06  
**Live DB Status:** **BLOCKED** for live Postgres queries (`pg_stat_statements`, row counts, bloat, live index stats) per Phase 0 hard rule prohibiting production DB queries unless local/staging is verified. All schema findings below are **CONFIRMED** from static SQL migrations (`82` files, `201` `CREATE TABLE` statements, `363` `CREATE INDEX` statements, `171` `ENABLE ROW LEVEL SECURITY` statements) and `src/services/*`.

---

## 1. Critical & High Database RLS / Multi-Tenant Isolation Defects (**CONFIRMED**)

1. **Self-Service Tenant Join & Role Privilege Escalation on `public.profiles` (P0):**
   - `supabase/migrations/20261013010000_fix_profiles_rls_and_immutability.sql:14-32`: `prevent_school_id_update()` permits changing `school_id` from `NULL` -> any UUID (`IF OLD.school_id IS NULL AND NEW.school_id IS NOT NULL THEN RETURN NEW; END IF;`).
   - `:190-196`: Policy `"Users can update own profile"` allows authenticated users to update their own `role` (e.g., to `'super_admin'`/`'owner'`) and `custom_permissions` (e.g., `'students.reveal_sensitive'`) without column protection.
   - `:84-128`: `handle_new_user_profile()` trigger trusts client `raw_user_meta_data->>'school_id'` and defaults `role` to `'school_admin'`.
2. **Cross-Tenant & Unauthenticated Policy Exposure (`USING (true)` / `WITH CHECK (true)` / `{public}`) (P0):**
   - `otp_requests` (`023_phase0_foundations_reconcile.sql:259-265`): `{public}` (`anon`) can `SELECT` ALL `otp_requests` rows (`mobile is not null`) and `INSERT` unbounded records.
   - `deletion_audit_logs` (`20261026000000_complete_data_purge_and_account_deletion.sql:20-35`): `SELECT` checks `role IN ('super_admin', 'school_admin')` with **no `school_id` filter** (cross-tenant audit exposure) and `INSERT` uses `WITH CHECK (true)` for any authenticated user.
3. **Broken `WITH CHECK` & `FOR ALL` Intra-Tenant Escalations (P0/P1):**
   - `hr_leave_requests` (`20261206090000_hr_staff_management_system.sql:766-775`): `tenant_leave_req_update` omits `status = 'pending'` inside `WITH CHECK`, permitting a staff member to self-approve their own pending leave via PostgREST.
   - `022_multi_tenant_isolation_hardening.sql:737-777`: 7 fee/payment junction tables (`online_payment_order_students`, `online_payment_order_dues`, `concession_rule_fee_heads`, `student_concession_fee_heads`, `late_fee_rule_fee_heads`, `fee_structure_classes`, `fee_structure_sections`) allow `school_member_school_ids()` in `USING` of `FOR ALL` — enabling non-admin members (`teacher`/`driver`) to `DELETE` fee junction rows (since PostgreSQL `DELETE` evaluates `USING` only).
   - `010_fees.sql:446-532`, `023_phase0_foundations_reconcile.sql:195-230` (`subscriptions`, `integrations`), `20261119120000_attendance_management.sql:394-461`, Phases 3–6 (`20261202120000`–`20261202150000`), and `20261204160000` grant `FOR ALL` write access to any school member (`school_member_school_ids()` / `current_school_id()` / `has_website_tenant_access(school_id)` default non-admin) rather than role-gated admins/accountants/teachers.
   - `school_member_school_ids()` (`016:46-62`) and `current_school_id()` (`016:66-77`) read only `profiles.school_id` / `schools.created_by` and ignore `school_members` (unlike `my_school_ids()` in `20261205090000:76-100`), causing broken/stale isolation for multi-school admins.
   - `website_posts_public_read` (`20261204100000:380-388`) exposes posts to `anon` without verifying `school_websites.published = true`.
4. **Storage Bucket Policy & Path Mismatches (`storage.objects`) (P1):**
   - `20261126100000_school_settings_upgrade.sql:68-206` enforces `can_manage_school_storage(bucket_id, name)` expecting `{school_id}/...`.
   - `src/services/concessionService.ts:941-952` uploads concession proofs to **public** `school-assets` under `concessions/${schoolId}/...` (public leak risk + blocked by `can_manage_school_storage`).
   - `src/services/hr/hrDocsCardsAccessService.ts:97-99` uploads to `schools/${schoolId}/hr-documents/...` in `school-private-assets` (mismatches `{school_id}/...` and `/academics/`).
   - `20261202120000:300-315` casts `((storage.foldername(name))[2])::uuid` without regex check (`22P02` crash risk on invalid path segments).

---

## 2. Foreign Keys, Cascades & Data Integrity Issues (**CONFIRMED**)

- **Destructive `ON DELETE CASCADE` on Immutable Financial Ledger (`010_fees.sql` & `022`):**
  - `fee_receipts`, `fee_ledger`, `student_dues`, `fee_credits`, `student_fee_assignments`, and `student_concessions` define `academic_year_id ... ON DELETE CASCADE` (`010_fees.sql:104-309`), and `student_dues` defines `fee_head_id ... ON DELETE CASCADE` + `fk_student_dues_school_student` `ON DELETE CASCADE` (`022:341-345`). Deleting an academic year or fee head silently erases financial audit records.
- **Cross-Year / Cross-Tenant FK Gaps:**
  - `sections` and `student_enrollments` (`022:200-206, 260-283`) enforce composite `(school_id, id)` FKs separately on `classes` and `academic_years`, not `(school_id, academic_year_id, class_id)` — allowing enrollment rows referencing a class from another academic year.
  - `attendance_sessions` and `student_attendance_records` (`20261119120000:11-55`) use single-column FKs (`classes(id)`, `sections(id)`, `students(id)`) with `ON DELETE CASCADE`, missing composite `(school_id, ...)` integrity.
- **Duplicate / Redundant Indexes Found in Migrations:**
  - `classes` (`idx_classes_unique_name` `003:18` vs `unique_class_name_per_year` `022:681`)
  - `sections` (`idx_sections_unique_name` `003:39` vs `unique_section_name_per_class` `022:686`)
  - `fee_heads` (table constraint vs unique index `unique_fee_head_code_per_school`, `010:21` vs `022:696`)
  - `student_id_cards` (`20261112180000:7,19`) & `hr_staff_id_cards` (`20261206090000:528,537`): `UNIQUE` constraint + duplicate `CREATE INDEX` on `verification_token`.
  - `approval_requests` (`010:340-342`) & `day_closings` (`010:362,365`): single-column `(school_id)` index shadowed by composite leading-`school_id` indexes.

---

## 3. End-to-End Workflow Integrity Audit (**CONFIRMED** Code Traces)

| Workflow | Entry & Persistence Path | Atomicity / Consistency Verdict | Verified Issue (`file:line`) |
|---|---|---|---|
| **Admission → Student** | `admitStudentTransactional` (`studentService.ts:4006-4450`) | **Non-atomic JS rollback stack** | Counters reserved upfront (`:370,423`); multi-table inserts run sequentially; failure wastes admission number & risks orphan rows. |
| **Student Promotion** | `executeAcademicPromotion` (`reportCardAndPromotionService.ts:529-749`) / `executePromotion` (`studentOperationsService.ts:1707-1868`) | **Non-atomic per-student loop + Duplicate source of truth** | Mutates `promotion_batches`, `student_enrollments`, `students`, `student_dues`, `fee_ledger` row-by-row with no DB transaction (`611`); two modules write same tables. |
| **Fee Assignment** | `feeSetupService.ts` (3,275L) | **N+1 reads + direct client mutation** | `FeeStructuresPage.tsx:281-343` N+1 per-structure queries; lacks backend Zod/RBAC API. |
| **Fee Collection** | `collectionService.ts:434,487` (`collect_fees`, `cancel_receipt` RPCs) | **Atomic in Supabase mode** | Good Postgres RPC atomicity (`p_idempotency_key`), **but** online capture (`onlinePaymentService.ts:608-848`) relies on `localStorage`; `refundService.ts:120-164` (`payRefund`) lacks transaction guard. |
| **Previous Year Balance** | `yearCloseService.ts:387` (`execute_previous_year_carry_forward`) vs `previousFeeBalanceService.ts` | **Split path (RPC vs loop fallback)** | RPC is atomic; JS fallback (`yearCloseService.ts:417-544`) loops sequentially; UI bypasses `/api/fees/previous-balance` RBAC route. |
| **Transport Assignment** | `transportAssignmentService.ts` (`BulkAssignPage.tsx`) | **Direct client writes bypassing API** | Bypasses `/api/transport/*` Express authz/feature middleware; queries DB directly in React JSX (`BulkAssignPage.tsx:206-233`). |
| **Attendance** | `attendanceService.ts:470-594` (Student) / `hrAttendanceLeaveService.ts` (Staff) | **Non-atomic upsert + Missing RBAC** | Student `saveClassAttendance` loops records sequentially without DB transaction; Express route lacks `requirePermission`. |
| **Exam Results** | `examinationsRoutes.ts` (`reportCardAndPromotionService.ts`) | **Structured Express API + Minor Zod gaps** | Express RBAC enforced; results computation & publication run sequentially across participants without transaction wrapper. |
| **Inventory Movements** | `ModulePlaceholder.tsx` (`/admin/inventory`) | **Not implemented** | No schema, service, or API exists. |

---

## 4. Query Performance Anti-Patterns (**MEASURED** in `src/`)

- **Unbounded `.select('*')` queries:** **464** occurrences across `src/` (`studentService.ts`, `feeSetupService.ts`, `BulkAssignPage.tsx:233`, `hrCoreService.ts`, etc.).
- **Missing Server-Side Pagination:** Most modules (`feeSetupService`, `transportCoreService`, `attendanceService`, `hrCoreService.listHrStaff`, `academicsService`, `examinationsService`) load full school lists (`limit` omitted or client-filtered in memory via `.filter()`).
- **Query Waterfall & N+1:** Verified in `FeeStructuresPage.tsx:229-345` (7 sequential awaits + N+1 loop), `AuthContext.tsx:262-294`, `FeeDashboard.tsx:702-864`, `StudentProfile.tsx:365-413`.
