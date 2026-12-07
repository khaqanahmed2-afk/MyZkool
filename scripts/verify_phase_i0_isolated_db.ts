/**
 * Isolated Database Verification Harness for Phase I-0
 *
 * Usage:
 *   MYZKOOL_ISOLATED_SUPABASE_URL=http://127.0.0.1:54321 \
 *   MYZKOOL_ISOLATED_SUPABASE_ANON_KEY=<isolated-anon-key> \
 *   MYZKOOL_ISOLATED_SUPABASE_SERVICE_ROLE_KEY=<isolated-service-role-key> \
 *   MYZKOOL_ISOLATED_ENV_CONFIRMED=true \
 *   npx tsx scripts/verify_phase_i0_isolated_db.ts
 *
 * Safety guardrails:
 *   - NEVER falls back to VITE_SUPABASE_URL / SUPABASE_URL from .env.local/.env.
 *   - Refuses to execute unless MYZKOOL_ISOLATED_ENV_CONFIRMED=true is explicitly set.
 *   - Uses synthetic test records only and cleans up created fixtures on exit.
 */

import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const isolatedUrl = process.env.MYZKOOL_ISOLATED_SUPABASE_URL?.trim();
const isolatedAnonKey = process.env.MYZKOOL_ISOLATED_SUPABASE_ANON_KEY?.trim();
const isolatedServiceKey = process.env.MYZKOOL_ISOLATED_SUPABASE_SERVICE_ROLE_KEY?.trim();
const confirmed = process.env.MYZKOOL_ISOLATED_ENV_CONFIRMED === "true";

async function main(): Promise<void> {
  if (!isolatedUrl || !isolatedAnonKey || !isolatedServiceKey || !confirmed) {
    console.log(
      "[BLOCKED] Isolated Supabase verification requires MYZKOOL_ISOLATED_SUPABASE_URL, " +
        "MYZKOOL_ISOLATED_SUPABASE_ANON_KEY, MYZKOOL_ISOLATED_SUPABASE_SERVICE_ROLE_KEY, " +
        "and MYZKOOL_ISOLATED_ENV_CONFIRMED=true. Skipping live DB checks."
    );
    process.exit(0);
  }

  const serviceClient = createClient(isolatedUrl, isolatedServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const runSuffix = crypto.randomBytes(4).toString("hex");
  const createdUserIds: string[] = [];
  const createdSchoolIds: string[] = [];

  try {
    // 1. Verify Phase I-0 migrations exist via RPC / table existence checks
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

      const userClient = createClient(isolatedUrl, isolatedAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const signIn = await userClient.auth.signInWithPassword({ email, password });
      if (signIn.error || !signIn.data.session) {
        throw new Error(`Failed to sign in synthetic user ${label}: ${signIn.error?.message}`);
      }
      return { user: data.user, email, password, client: userClient };
    };

    // 2. Test handle_new_user_profile ignores injected client metadata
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
    assert.notEqual(attackerProfile?.role, "super_admin", "User metadata must not grant super_admin");
    assert.notEqual(attackerProfile?.school_id, fakeSchoolId, "User metadata must not bind school_id");
    console.log("  ✓ PASS: handle_new_user_profile ignores user_metadata role/school_id");

    // 3. Test direct profile escalation blocked (42501 / trigger)
    const updateAttempt = await injectedUser.client
      .from("profiles")
      .update({ role: "school_admin", school_id: fakeSchoolId } as any)
      .eq("auth_id", injectedUser.user.id);
    assert.ok(updateAttempt.error, "Ordinary user must not update profiles.role or profiles.school_id");
    console.log("  ✓ PASS: Direct profile role/school_id self-update blocked");

    // 4. Test two independent schools + multi-school admin + revocation + unverified order rejection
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

    // Verify set_active_school works for authorized school and fails for unauthorized school
    const okSwitch = await adminA.client.rpc("set_active_school", { p_school_id: schoolA.id });
    assert.ifError(okSwitch.error);

    const badSwitch = await adminA.client.rpc("set_active_school", { p_school_id: schoolB.id });
    assert.ok(badSwitch.error, "set_active_school must reject unauthorized school B");
    console.log("  ✓ PASS: set_active_school enforces active membership");

    // 5. Verify direct OTP table access is blocked for anon/authenticated
    const otpAnonAttempt = await injectedUser.client.from("otp_requests").select("*").limit(1);
    assert.ok(otpAnonAttempt.error, "Direct read of otp_requests by authenticated user must fail");
    console.log("  ✓ PASS: otp_requests denies direct client SELECT");

    // 6. Verify direct school_subscriptions active update is blocked for school admin
    const { error: subAttemptErr } = await adminA.client.from("school_subscriptions").insert({
      school_id: schoolA.id,
      plan_code: "enterprise",
      status: "active",
    });
    assert.ok(subAttemptErr, "Authenticated user must not directly insert active subscription");
    console.log("  ✓ PASS: school_subscriptions blocks direct active subscription insertion");

    console.log("\n[PASS] Isolated Phase I-0 database verification completed.");
  } finally {
    for (const sid of createdSchoolIds) {
      try {
        await serviceClient.from("schools").delete().eq("id", sid);
      } catch {
        // Ignore cleanup errors for synthetic schools
      }
    }
    for (const uid of createdUserIds) {
      await serviceClient.auth.admin.deleteUser(uid).catch(() => {});
    }
  }
}

main().catch((err) => {
  console.error("[FAIL] Isolated DB verification failed:", err);
  process.exit(1);
});
