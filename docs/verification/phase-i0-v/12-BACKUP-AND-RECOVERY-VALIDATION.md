# Stage K — Backup & Recovery Validation

## 1. Local Git Recovery Rehearsal & Verification

- Confirmed `backup/pre-phase-0-audit-2026-12-06` (`b2710ec`), `refs/backup/phase0-wip` (`f53818a`), `refs/backup/pre-phase-i0-wip` (`ed7a6a5`), and `backup/pre-phase-i0-validation-2026-12-07` (`73cc7f8`) are intact local Git refs.
- **Rehearsal Note:** Non-destructive `git show-ref` and commit graph inspection confirmed full recoverability to pre-Phase-0, pre-Phase-I-0, or pre-Phase-I-0.V states via `git checkout -b <restore-branch> <ref>` without modifying production or discarding uncommitted Staff & HR work (`c02a1d0`).

---

## 2. Database Backup & PITR Limitations (`Stage K` Correction)

- Previous Phase I-0 rollback documentation assumed Supabase Point-in-Time Recovery (PITR) is available.
- **Independent Verification Correction:** Supabase PITR is an add-on / plan-dependent feature and **has NOT been verified active on project `nzphjfsgtkbvfrevduek`** (inspection/plan confirmation `BLOCKED` / unverified).
- **Mandatory Policy Prior to Production Migrations:**
  1. Never assume PITR exists; explicitly verify Supabase plan backup retention & capture a fresh logical dump (`pg_dump` / verified backup snapshot) BEFORE applying `20261207010000`–`20261207050000`.
  2. Prefer **targeted forward corrective migrations** over full database restores whenever live user data exists after deployment.
  3. Never weaken `profiles`, `otp_requests`, `deletion_audit_logs`, `hr_leave_requests`, or `school_subscriptions` RLS policies as an emergency rollback; fix missing operator/admin membership links via targeted backfill queries.

---

## 3. Encryption & Payment Reconciliation Compatibility

- **Encryption:** Dual-key support (`APP_MASTER_KEY` + `APP_MASTER_KEY_PREVIOUS`) verified via unit tests so rotating keys never orphans prior server-encrypted payloads.
- **Payment Reconciliation:** `razorpay_webhook_events` + `school_subscription_payments` persist order state cleanly; temporarily failed capture webhooks can be replayed safely using idempotent `process_razorpay_webhook_event` / Razorpay dashboard event resend.
