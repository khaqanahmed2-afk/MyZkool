/**
 * Isolated Database Verification Harness for Phase I-0 & Phase I-0.V
 *
 * Usage (Local Supabase):
 *   MYZKOOL_ISOLATED_SUPABASE_URL=http://127.0.0.1:54321 \
 *   MYZKOOL_ISOLATED_SUPABASE_ANON_KEY=<isolated-anon-key> \
 *   MYZKOOL_ISOLATED_SUPABASE_SERVICE_ROLE_KEY=<isolated-service-role-key> \
 *   MYZKOOL_ISOLATED_ENV_CONFIRMED=true \
 *   npx tsx scripts/verify_phase_i0_isolated_db.ts
 *
 * Usage (Dedicated Non-Production Staging Project):
 *   MYZKOOL_ISOLATED_SUPABASE_URL=https://<staging-ref>.supabase.co \
 *   MYZKOOL_ALLOWED_STAGING_PROJECT_REF=<staging-ref> \
 *   MYZKOOL_ISOLATED_SUPABASE_ANON_KEY=<staging-anon-key> \
 *   MYZKOOL_ISOLATED_SUPABASE_SERVICE_ROLE_KEY=<staging-service-role-key> \
 *   MYZKOOL_ISOLATED_ENV_CONFIRMED=true \
 *   npx tsx scripts/verify_phase_i0_isolated_db.ts
 *
 * Safety guardrails (Stage B3):
 *   - NEVER reads VITE_SUPABASE_URL / SUPABASE_URL from .env.
 *   - Explicitly rejects known production project identifiers (nzphjfsgtkbvfrevduek).
 *   - Requires positive target identity verification (localhost/127.0.0.1 or matching
 *     MYZKOOL_ALLOWED_STAGING_PROJECT_REF) in addition to MYZKOOL_ISOLATED_ENV_CONFIRMED=true.
 *   - Uses synthetic test records only and cleans up created fixtures on exit.
 */

import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const KNOWN_PRODUCTION_PROJECT_REFS = new Set(["nzphjfsgtkbvfrevduek"]);
const KNOWN_PRODUCTION_HOSTS = new Set([
  "nzphjfsgtkbvfrevduek.supabase.co",
  "db.nzphjfsgtkbvfrevduek.supabase.co",
  "myzkool.in",
  "www.myzkool.in",
]);

const isolatedUrl = process.env.MYZKOOL_ISOLATED_SUPABASE_URL?.trim();
const isolatedAnonKey = process.env.MYZKOOL_ISOLATED_SUPABASE_ANON_KEY?.trim();
const isolatedServiceKey = process.env.MYZKOOL_ISOLATED_SUPABASE_SERVICE_ROLE_KEY?.trim();
const allowedStagingRef = process.env.MYZKOOL_ALLOWED_STAGING_PROJECT_REF?.trim().toLowerCase();
const confirmed = process.env.MYZKOOL_ISOLATED_ENV_CONFIRMED === "true";

function verifyTargetIdentity(): { ok: true; targetType: string; host: string } | { ok: false; reason: string } {
  if (!isolatedUrl || !isolatedAnonKey || !isolatedServiceKey || !confirmed) {
    return {
      ok: false,
      reason:
        "[BLOCKED] Isolated Supabase verification requires MYZKOOL_ISOLATED_SUPABASE_URL, " +
        "MYZKOOL_ISOLATED_SUPABASE_ANON_KEY, MYZKOOL_ISOLATED_SUPABASE_SERVICE_ROLE_KEY, " +
        "and MYZKOOL_ISOLATED_ENV_CONFIRMED=true. Skipping live DB checks.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(isolatedUrl);
  } catch {
    return { ok: false, reason: "[BLOCKED] MYZKOOL_ISOLATED_SUPABASE_URL is not a valid URL." };
  }

  const host = parsed.hostname.toLowerCase();
  for (const prodRef of KNOWN_PRODUCTION_PROJECT_REFS) {
    if (host.includes(prodRef) || isolatedUrl.toLowerCase().includes(prodRef)) {
      throw new Error(`SAFETY ABORT: Target URL references protected production Supabase project '${prodRef}'.`);
    }
  }
  if (KNOWN_PRODUCTION_HOSTS.has(host)) {
    throw new Error(`SAFETY ABORT: Host '${host}' is a protected production endpoint.`);
  }

  const prodEnvUrl = process.env.VITE_SUPABASE_URL?.trim();
  if (prodEnvUrl && prodEnvUrl === isolatedUrl) {
    throw new Error("SAFETY ABORT: MYZKOOL_ISOLATED_SUPABASE_URL matches configured VITE_SUPABASE_URL.");
  }

  const isLocal = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "host.docker.internal";
  if (isLocal) {
    return { ok: true, targetType: "local-supabase", host };
  }

  if (!allowedStagingRef || KNOWN_PRODUCTION_PROJECT_REFS.has(allowedStagingRef)) {
    return {
      ok: false,
      reason:
        "[BLOCKED] Non-local isolated targets require explicit MYZKOOL_ALLOWED_STAGING_PROJECT_REF matching the staging host.",
    };
  }

  if (host !== `${allowedStagingRef}.supabase.co` && !host.startsWith(`${allowedStagingRef}.`)) {
    throw new Error(
      `SAFETY ABORT: Target host '${host}' does not match MYZKOOL_ALLOWED_STAGING_PROJECT_REF='${allowedStagingRef}'.`
    );
  }

  return { ok: true, targetType: "staging-supabase", host };
}

async function main(): Promise<void> {
  const target = verifyTargetIdentity();
  if ("reason" in target) {
    console.log((target as { ok: false; reason: string }).reason);
    process.exit(0);
  }
  const verifiedTarget = target as { ok: true; targetType: string; host: string };

  console.log(`Target identity verified (${verifiedTarget.targetType}: ${verifiedTarget.host}). Starting Phase I-0.V live DB suite...`);

  const serviceClient = createClient(isolatedUrl!, isolatedServiceKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const runSuffix = crypto.randomBytes(4).toString("hex");
  const createdUserIds: string[] = [];
  const createdSchoolIds: string[] = [];

  try {
    const createSyntheticUser = async (label: string, metadata: Record<string, unknown> = {}) => {
      const email = `phase-i0-${label}-${runSuffix}@synthetic.myzkool.test`;
      const password = `Synth!${crypto.randomBytes(8).toString("hex")}9A`;
      const { data, error } = await serviceClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: metadata,
      });
      if (error || !data.user) {
        throw new Error(`Failed to create synthetic user ${label}: ${error?.message}`);
      }
      createdUserIds.push(data.user.id);

      const userClient = createClient(isolatedUrl!, isolatedAnonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const signIn = await userClient.auth.signInWithPassword({ email, password });
      if (signIn.error || !signIn.data.session) {
        throw new Error(`Failed to sign in synthetic user ${label}: ${signIn.error?.message}`);
      }
      return { user: data.user, email, password, client: userClient };
    };

    // 1. Metadata immunity (ISS-002)
    const fakeSchoolId = crypto.randomUUID();
    const injectedUser = await createSyntheticUser("metadata-attacker", {
      role: "super_admin",
      school_id: fakeSchoolId,
    });
    const { data: attackerProfile } = await serviceClient
      .from("profiles")
      .select("role, school_id")
      .eq("auth_id", injectedUser.user.id)
      .single();
    assert.notEqual(attackerProfile?.role, "super_admin");
    assert.notEqual(attackerProfile?.school_id, fakeSchoolId);
    console.log("  ✓ [DB-01] handle_new_user_profile ignores user_metadata role/school_id");

    // 2. Direct profile update restrictions + ordinary edit preservation (ISS-002)
    const updateAttempt = await injectedUser.client
      .from("profiles")
      .update({ role: "school_admin", school_id: fakeSchoolId } as any)
      .eq("auth_id", injectedUser.user.id);
    assert.ok(updateAttempt.error, "Direct profiles.role/school_id update must be rejected (42501)");

    const okNameEdit = await injectedUser.client
      .from("profiles")
      .update({ full_name: "Updated Ordinary Name" })
      .eq("auth_id", injectedUser.user.id);
    assert.ifError(okNameEdit.error);
    console.log("  ✓ [DB-02] Direct role/school_id update blocked; full_name edit succeeds");

    // 3. Two independent schools + multi-school admin + revocation (ISS-002)
    const { data: schoolA } = await serviceClient
      .from("schools")
      .insert({ name: `Synthetic School A ${runSuffix}`, slug: `synth-a-${runSuffix}` })
      .select("id")
      .single();
    const { data: schoolB } = await serviceClient
      .from("schools")
      .insert({ name: `Synthetic School B ${runSuffix}`, slug: `synth-b-${runSuffix}` })
      .select("id")
      .single();
    assert.ok(schoolA?.id && schoolB?.id, "Synthetic schools created");
    createdSchoolIds.push(schoolA.id, schoolB.id);

    const adminA = await createSyntheticUser("admin-a");
    await serviceClient.from("school_members").insert({
      school_id: schoolA.id,
      user_id: adminA.user.id,
      role: "school_admin",
      active: true,
    });

    const okSwitch = await adminA.client.rpc("set_active_school", { p_school_id: schoolA.id });
    assert.ifError(okSwitch.error);

    const badSwitch = await adminA.client.rpc("set_active_school", { p_school_id: schoolB.id });
    assert.ok(badSwitch.error, "set_active_school must reject unauthorized school B");

    // Revoke membership and verify switch denied even if profile.school_id was previously bound
    await serviceClient
      .from("school_members")
      .update({ active: false })
      .eq("school_id", schoolA.id)
      .eq("user_id", adminA.user.id);
    const revokedSwitch = await adminA.client.rpc("set_active_school", { p_school_id: schoolA.id });
    assert.ok(revokedSwitch.error, "Revoked school_members row must deny set_active_school");
    console.log("  ✓ [DB-03] set_active_school enforces active membership and respects revocation");

    // Restore adminA active membership for further billing tests
    await serviceClient
      .from("school_members")
      .update({ active: true })
      .eq("school_id", schoolA.id)
      .eq("user_id", adminA.user.id);

    // 4. OTP table lockdown & distributed rate limit (ISS-006)
    const otpAnonAttempt = await injectedUser.client.from("otp_requests").select("*").limit(1);
    assert.ok(otpAnonAttempt.error, "Direct SELECT on otp_requests must fail");
    console.log("  ✓ [DB-04] otp_requests denies direct client SELECT");

    // 5. Deletion audit log append-only check (ISS-006)
    const auditInsertAttempt = await adminA.client.from("deletion_audit_logs").insert({
      event_type: "SCHOOL_DELETION",
      target_id: schoolA.id,
      school_id: schoolA.id,
      target_name: "Forged",
      initiated_by: adminA.user.id,
    } as any);
    assert.ok(auditInsertAttempt.error, "Authenticated user must not insert directly into deletion_audit_logs");
    console.log("  ✓ [DB-05] deletion_audit_logs denies direct client INSERT");

    // 6. Billing RLS + captured-only RPC enforcement (ISS-003)
    const subInsertErr = await adminA.client.from("school_subscriptions").insert({
      school_id: schoolA.id,
      plan_code: "pro",
      status: "active",
    });
    assert.ok(subInsertErr.error, "Authenticated user must not insert active paid subscription directly");

    const orderId = `order_synth_${runSuffix}`;
    const orderCreate = await adminA.client.rpc("create_school_subscription_order", {
      p_school_id: schoolA.id,
      p_plan_slug: "pro",
      p_billing_cycle: "monthly",
      p_amount_paise: 212282,
      p_gst_paise: 32382,
      p_currency: "INR",
      p_gateway_order_id: orderId,
      p_receipt: `rcpt_${runSuffix}`,
    });
    assert.ifError(orderCreate.error);

    const authOnlyActivate = await adminA.client.rpc("verify_and_activate_school_subscription", {
      p_school_id: schoolA.id,
      p_gateway_order_id: orderId,
      p_gateway_payment_id: `pay_auth_${runSuffix}`,
      p_gateway_signature: "sig",
      p_verified_amount_paise: 212282,
      p_verified_currency: "INR",
      p_payment_method: "card",
      p_verified_status: "authorized",
    });
    assert.ok(authOnlyActivate.error, "Uncaptured 'authorized' status must NOT activate subscription");
    console.log("  ✓ [DB-06] school_subscriptions RLS & captured-only activation RPC enforced");

    console.log("\n[PASS] Isolated Phase I-0.V database verification completed.");
  } finally {
    for (const sid of createdSchoolIds) {
      try {
        await serviceClient.from("schools").delete().eq("id", sid);
      } catch {
        // Ignore cleanup errors for synthetic schools
      }
    }
    for (const uid of createdUserIds) {
      try {
        await serviceClient.auth.admin.deleteUser(uid);
      } catch {
        // Ignore cleanup errors for synthetic users
      }
    }
  }
}

main().catch((err) => {
  console.error("[FAIL] Isolated DB verification failed:", err);
  process.exit(1);
});
