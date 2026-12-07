# Phase I-0: Rollback & Recovery Plan

## 1. Git Code Rollback

- **Pre-Phase-I-0 Stash Ref:** `refs/backup/pre-phase-i0-wip` (`ed7a6a5b5ba262bd41c523f6e9f71beb661ca315`)
- **Upstream Base Branch (`main`):** `b2710ecb4a709cdd89031fee2a6d73f8cfbc802a`
- To revert Phase I-0 application changes cleanly without discarding Staff & HR baseline work:
  ```powershell
  git revert --no-commit <phase-i0-commit-sha>
  ```
  Or restore the exact pre-I-0 snapshot onto a clean branch:
  ```powershell
  git checkout -b rollback/pre-phase-i0 b2710ecb4a709cdd89031fee2a6d73f8cfbc802a
  git stash apply refs/backup/pre-phase-i0-wip
  ```

---

## 2. Database Migration Rollback Guidance

Because SQL migrations (`20261207010000`–`20261207040000`) tighten security boundaries and replace RLS helpers, **do not run ad-hoc `DROP TABLE` or truncate statements**.

- **Preferred Recovery:** Restore Supabase database to pre-migration PITR timestamp if an unexpected schema regression prevents production login or checkout.
- **Targeted Mitigations (Without Dropping Security):**
  - **Master Admin Locked Out (`ISS-001`):** Insert or reactivate an authorized operator in `public.platform_admins` (`is_active = true`, valid `role_id` from `platform_roles`) using an approved Supabase Service Role / SQL Editor session instead of disabling `verifyMasterAdminToken`.
  - **Missing `school_members` Legacy User (`ISS-002`):** Backfill active membership into `public.school_members` (`active = true`, verified `role`) rather than weakening `profiles` column protections.
  - **Encryption Key Rotation Issue (`ISS-005`):** Populate `APP_MASTER_KEY_PREVIOUS` with the previous 32-byte key alongside the active `APP_MASTER_KEY` so existing encrypted records remain readable.
  - **Vercel Routing Issue (`ISS-004`):** Revert `vercel.json` rewrite order or redeploy previous verified Vercel deployment from dashboard.
