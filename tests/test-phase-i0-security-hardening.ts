/**
 * Phase I-0 Comprehensive Security & Deployment Hardening Regression Suite
 * Covers Stage D (D1–D7) for ISS-001 through ISS-008 without touching production DB or real Razorpay.
 */

process.env.NODE_ENV = "test";
process.env.MYZKOOL_ENABLE_TEST_TOKENS = "true";

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { Request, Response } from "express";

import {
  verifyMasterAdminToken,
  resolvePlatformAdminByAuthId,
  registerMockPlatformAdmin,
  clearMockPlatformAdmins,
} from "../src/middleware/masterAdminAuth";
import { resolveVerifiedAuthorizedSchools } from "../src/lib/schoolAuthorization";
import { requireSchoolContext } from "../src/middleware/auth";
import {
  getRequestPermissions,
  requirePermission,
  requireAnyPermission,
} from "../src/middleware/permissions";
import {
  ROLE_DEFAULT_PERMISSIONS,
  resolveEffectivePermissions,
} from "../packages/shared/src/permissions";
import {
  encrypt,
  decrypt,
  getMasterKey,
  rotateCiphertext,
} from "../src/utils/encryption";
import { hashVisitorIdentity } from "../src/services/websiteBackendService";
import { sendOtp, verifyOtp, hashOtpCode, normalizeClientIp } from "../src/services/auth/otpService";
import {
  applyLeaveRequest,
  cancelLeaveRequest,
  reviewLeaveRequest,
} from "../src/services/hr/hrAttendanceLeaveService";
import {
  calculateServerSubscriptionPricing,
  setRazorpayTestHooks,
  type BillingStoreRecord,
} from "../src/routes/razorpayRoutes";
import { createApiApp } from "../src/apiApp";
import serverlessHandler, { getServerlessApp, normalizeServerlessRequestUrl } from "../api/index";
import {
  protectAadhaarOnServer,
  hashAadhaarOnServer,
  decryptAadhaarOnServer,
} from "../src/services/serverSensitiveCrypto";
import { encryptSensitive } from "../src/utils/sensitiveCrypto";
import {
  setSensitiveIdentityTestHooks,
} from "../src/routes/sensitiveIdentityRoutes";
import {
  validateIsolatedTarget,
} from "../scripts/lib/isolatedTargetGuard";
import { finaliseOnlineOrderCapture } from "../src/services/onlinePaymentService";

let passed = 0;
let failed = 0;

function check(condition: boolean, name: string, detail?: string) {
  if (condition) {
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}${detail ? ` (${detail})` : ""}`);
    failed++;
  }
}

async function withHttpServer<T>(
  app: any,
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function createMockRes() {
  const res: any = {
    statusCode: 200,
    body: null as any,
    status(c: number) {
      this.statusCode = c;
      return this;
    },
    json(p: any) {
      this.body = p;
      return this;
    },
  };
  return res;
}

async function runSuite() {
  console.log("\n=================================================================");
  console.log("PHASE I-0 SECURITY & DEPLOYMENT HARDENING REGRESSION SUITE");
  console.log("=================================================================\n");

  const app = createApiApp();

  // ─── D1. Authentication Tests (ISS-001) ──────────────────────────────────
  console.log("D1. Master Admin Authentication Hardening (ISS-001):");
  {
    clearMockPlatformAdmins();
    registerMockPlatformAdmin({
      id: "pa-1",
      auth_id: "uid-super",
      email: "super@myzkool.in",
      full_name: "Platform Super",
      role_id: "role-super",
      role: {
        id: "role-super",
        slug: "super_admin",
        name: "Super Admin",
        description: "Super",
        is_system: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      permissions: ["*"],
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    registerMockPlatformAdmin({
      id: "pa-2",
      auth_id: "uid-inactive",
      email: "inactive@myzkool.in",
      full_name: "Inactive Admin",
      role_id: "role-support",
      role: {
        id: "role-support",
        slug: "support_agent",
        name: "Support Agent",
        description: "Support",
        is_system: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      permissions: ["dashboard.view"],
      is_active: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    // Missing token
    const r1 = createMockRes();
    await verifyMasterAdminToken({ headers: {} } as any, r1, () => {});
    check(r1.statusCode === 401, "Missing Bearer header rejected with 401");

    // School admin without platform_admins row
    const r2 = createMockRes();
    await verifyMasterAdminToken(
      { headers: { authorization: "Bearer test-token-school-admin-uid:principal@schoola.in" } } as any,
      r2,
      () => {}
    );
    check(r2.statusCode === 403 && r2.body?.code === "NOT_PLATFORM_ADMIN", "School admin cannot access Master Admin APIs (403)");

    // Email prefix auto-provisioning removed
    const emailBypass = await resolvePlatformAdminByAuthId("random-id", "tok", "admin@myzkool.in");
    check(emailBypass === null, "admin@myzkool.in email prefix no longer auto-provisions super_admin");

    // Inactive admin blocked
    const r3 = createMockRes();
    await verifyMasterAdminToken(
      { headers: { authorization: "Bearer test-token-uid-inactive:inactive@myzkool.in" } } as any,
      r3,
      () => {}
    );
    check(r3.statusCode === 403 && r3.body?.code === "ACCOUNT_DEACTIVATED", "Inactive platform admin rejected (403)");

    // Non-test mode rejects test-token- across both /me and /session
    const prevEnv = process.env.NODE_ENV;
    const prevTestTokens = process.env.MYZKOOL_ENABLE_TEST_TOKENS;
    try {
      process.env.NODE_ENV = "production";
      delete process.env.MYZKOOL_ENABLE_TEST_TOKENS;
      await withHttpServer(app, async (baseUrl) => {
        const meRes = await fetch(`${baseUrl}/api/master-admin/auth/me`, {
          headers: { Authorization: "Bearer test-token-uid-super:super@myzkool.in" },
        });
        check(meRes.status === 401, "Production rejects test-token- on /api/master-admin/auth/me (401)");

        const sessRes = await fetch(`${baseUrl}/api/master-admin/auth/session`, {
          method: "POST",
          headers: { Authorization: "Bearer test-token-uid-super:super@myzkool.in" },
        });
        check(sessRes.status === 401, "Production rejects test-token- on /api/master-admin/auth/session (401)");
      });
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevTestTokens !== undefined) process.env.MYZKOOL_ENABLE_TEST_TOKENS = prevTestTokens;
    }
  }

  // ─── D2. Tenant Isolation & Profiles Security (ISS-002) ──────────────────
  console.log("\nD2. Tenant Isolation, Revocation & Profiles Hardening (ISS-002):");
  {
    const SCHOOL_A = "11111111-1111-4111-8111-111111111111";
    const SCHOOL_B = "22222222-2222-4222-8222-222222222222";
    const REVOKED_USER = "33333333-3333-4333-8333-333333333333";
    const NO_SCHOOL_USER = "44444444-4444-4444-8444-444444444444";

    const mockDb = (dataset: { schools: any[]; schoolMembers: any[]; profiles: any[] }) =>
      ({
        from(table: string) {
          const filters: Array<(r: any) => boolean> = [];
          let single = false;
          const run = () => {
            let rows =
              table === "schools"
                ? [...dataset.schools]
                : table === "school_members"
                ? [...dataset.schoolMembers]
                : [...dataset.profiles];
            for (const f of filters) rows = rows.filter(f);
            return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null });
          };
          const chain: any = {
            select: () => chain,
            eq: (c: string, v: any) => {
              filters.push((r) => r?.[c] === v);
              return chain;
            },
            in: (c: string, vs: any[]) => {
              const s = new Set(vs);
              filters.push((r) => s.has(r?.[c]));
              return chain;
            },
            maybeSingle: () => {
              single = true;
              return run();
            },
            then: (ok: any, err: any) => run().then(ok, err),
          };
          return chain;
        },
      } as any);

    // Revoked school_members row must override stale profiles.school_id
    const revokedRes = await resolveVerifiedAuthorizedSchools(
      mockDb({
        schools: [{ id: SCHOOL_A, name: "School A", created_by: "other-owner" }],
        schoolMembers: [{ school_id: SCHOOL_A, user_id: REVOKED_USER, role: "teacher", active: false }],
        profiles: [{ auth_id: REVOKED_USER, school_id: SCHOOL_A, role: "school_admin" }],
      }),
      REVOKED_USER
    );
    check(
      revokedRes.authorizedSchools.length === 0 && !revokedRes.allowedSchoolIds.has(SCHOOL_A),
      "Revoked school_members.active=false denies access even when stale profiles.school_id matches"
    );

    const noMemRes = await resolveVerifiedAuthorizedSchools(
      mockDb({
        schools: [{ id: SCHOOL_A, name: "School A", created_by: "other" }, { id: SCHOOL_B, name: "School B", created_by: "other2" }],
        schoolMembers: [],
        profiles: [{ auth_id: NO_SCHOOL_USER, school_id: null, role: "member" }],
      }),
      NO_SCHOOL_USER
    );
    check(noMemRes.authorizedSchools.length === 0, "User without school membership resolves zero authorized schools");

    // Verify migration 20261207010000 contains required column revokes, trigger, set_active_school RPC, and non-recursive policies
    const mig02 = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/20261207010000_phase_i0_profiles_and_tenant_authorization.sql"),
      "utf8"
    );
    check(
      mig02.includes("REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM authenticated") &&
        mig02.includes("CREATE TRIGGER trigger_protect_profile_authorization_fields") &&
        mig02.includes("CREATE OR REPLACE FUNCTION public.set_active_school(") &&
        mig02.includes("USING ERRCODE = '42501'"),
      "Migration 20261207010000 enforces column-level REVOKE, immutability trigger, and verified set_active_school RPC"
    );
    check(
      !mig02.includes("NEW.raw_user_meta_data->>'school_id'") &&
        !mig02.includes("NEW.raw_user_meta_data->>'role'"),
      "handle_new_user_profile() ignores client raw_user_meta_data for school_id and role"
    );
  }

  // ─── D3. Payment & Webhook Security Tests (ISS-003) ──────────────────────
  console.log("\nD3. Razorpay Billing, Verification & Webhook Security (ISS-003):");
  {
    const SCHOOL_A = "11111111-1111-4111-8111-111111111111";
    const SCHOOL_B = "22222222-2222-4222-8222-222222222222";
    const ordersStore = new Map<string, BillingStoreRecord>();
    const subscriptionsStore = new Map<string, any>();
    const webhookEventsStore = new Set<string>();
    const prevKeySecret = process.env.RAZORPAY_KEY_SECRET;
    const prevWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

    process.env.RAZORPAY_KEY_SECRET = "test_razorpay_key_secret_123";
    process.env.RAZORPAY_WEBHOOK_SECRET = "test_razorpay_webhook_secret_456";

    let fetchBehavior: "captured" | "fail_network" | "wrong_amount" | "wrong_order" = "captured";

    setRazorpayTestHooks({
      ordersStore,
      subscriptionsStore,
      webhookEventsStore,
      createOrder: async (opts) => ({
        id: `order_test_${ordersStore.size + 1}`,
        amount: opts.amount,
        currency: opts.currency,
        receipt: opts.receipt,
        status: "created",
      }),
      fetchPayment: async (paymentId) => {
        if (fetchBehavior === "fail_network") {
          throw new Error("Gateway timeout");
        }
        const proPricing = calculateServerSubscriptionPricing("pro", "monthly");
        return {
          id: paymentId,
          order_id: fetchBehavior === "wrong_order" ? "order_other_999" : "order_test_1",
          amount: fetchBehavior === "wrong_amount" ? 100 : proPricing.totalPaise,
          currency: "INR",
          status: "captured",
          method: "upi",
        };
      },
    });

    try {
      await withHttpServer(app, async (baseUrl) => {
        // 1. Unauthenticated /create-order and /verify-payment rejected 401
        const unauthOrder = await fetch(`${baseUrl}/api/create-order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ school_id: SCHOOL_A, plan_slug: "pro", amount: 100 }),
        });
        check(unauthOrder.status === 401, "Unauthenticated /api/create-order rejected with 401");

        const unauthVerify = await fetch(`${baseUrl}/api/verify-payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpay_order_id: "order_test_1",
            razorpay_payment_id: "pay_1",
            razorpay_signature: "bad",
          }),
        });
        check(unauthVerify.status === 401, "Unauthenticated /api/verify-payment rejected with 401");
      });

      // Use a test harness app where requireSchoolContext injects verified School A owner
      const expressMod = await import("express");
      const testAppA = expressMod.default();
      testAppA.use((req: any, _res, next) => {
        req.schoolId = SCHOOL_A;
        req.user = { id: "owner-a", role: "owner", school_id: SCHOOL_A };
        req.userRole = "owner";
        next();
      });
      testAppA.use(createApiApp());

      await withHttpServer(testAppA, async (baseUrl) => {
        // 2. Tampered amount rejected 400
        const tamperedRes = await fetch(`${baseUrl}/api/create-order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ plan_slug: "pro", billing_cycle: "monthly", amount: 100 }),
        });
        check(tamperedRes.status === 400, "Tampered ₹1 subscription order rejected with 400");

        // 3. Valid Pro Monthly order created with server-controlled pricing
        const okOrderRes = await fetch(`${baseUrl}/api/create-order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ plan_slug: "pro", billing_cycle: "monthly" }),
        });
        const okOrder = await okOrderRes.json();
        const expectedPro = calculateServerSubscriptionPricing("pro", "monthly");
        check(
          okOrderRes.status === 200 && okOrder.amount === expectedPro.totalPaise && okOrder.order_id === "order_test_1",
          "Authorized Pro order persists server-computed amount (₹1799 + 18% GST)"
        );

        // 4. Invalid signature rejected and does not activate subscription
        const badSigRes = await fetch(`${baseUrl}/api/verify-payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpay_order_id: "order_test_1",
            razorpay_payment_id: "pay_test_1",
            razorpay_signature: "0".repeat(64),
          }),
        });
        check(badSigRes.status === 400 && !subscriptionsStore.has(SCHOOL_A), "Invalid signature rejected (400) and subscription NOT activated");

        // 5. Valid signature but Razorpay API fetch failure -> fails closed (502), not activated
        const validSig = crypto
          .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
          .update("order_test_1|pay_test_1")
          .digest("hex");

        fetchBehavior = "fail_network";
        const netFailRes = await fetch(`${baseUrl}/api/verify-payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpay_order_id: "order_test_1",
            razorpay_payment_id: "pay_test_1",
            razorpay_signature: validSig,
          }),
        });
        check(netFailRes.status === 502 && !subscriptionsStore.has(SCHOOL_A), "Provider verification failure fails closed (502) without activation");

        // 6. Provider amount mismatch rejected
        fetchBehavior = "wrong_amount";
        const amtFailRes = await fetch(`${baseUrl}/api/verify-payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpay_order_id: "order_test_1",
            razorpay_payment_id: "pay_test_1",
            razorpay_signature: validSig,
          }),
        });
        check(amtFailRes.status === 400 && !subscriptionsStore.has(SCHOOL_A), "Provider amount mismatch rejected without activation");

        // 7. Concurrent duplicate verify-payment requests -> exactly 1 activation
        fetchBehavior = "captured";
        const [v1, v2] = await Promise.all([
          fetch(`${baseUrl}/api/verify-payment`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              razorpay_order_id: "order_test_1",
              razorpay_payment_id: "pay_test_1",
              razorpay_signature: validSig,
            }),
          }),
          fetch(`${baseUrl}/api/verify-payment`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              razorpay_order_id: "order_test_1",
              razorpay_payment_id: "pay_test_1",
              razorpay_signature: validSig,
            }),
          }),
        ]);
        const j1 = await v1.json();
        const j2 = await v2.json();
        check(
          v1.status === 200 &&
            v2.status === 200 &&
            subscriptionsStore.get(SCHOOL_A)?.activation_count === 1 &&
            (j1.already_processed || j2.already_processed),
          "Concurrent verify-payment requests activate subscription exactly once"
        );
      });

      // 8. Cross-tenant verification blocked (School B cannot verify School A's order)
      const testAppB = expressMod.default();
      testAppB.use((req: any, _res, next) => {
        req.schoolId = SCHOOL_B;
        req.user = { id: "owner-b", role: "owner", school_id: SCHOOL_B };
        req.userRole = "owner";
        next();
      });
      testAppB.use(createApiApp());

      await withHttpServer(testAppB, async (baseUrl) => {
        const validSig = crypto
          .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
          .update("order_test_1|pay_test_1")
          .digest("hex");
        const crossRes = await fetch(`${baseUrl}/api/verify-payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpay_order_id: "order_test_1",
            razorpay_payment_id: "pay_test_1",
            razorpay_signature: validSig,
          }),
        });
        check(crossRes.status === 403, "Cross-tenant verification of School A order by School B rejected (403)");
      });

      // 9. Raw-body Webhook HMAC & Idempotency
      await withHttpServer(app, async (baseUrl) => {
        // Create second order for webhook test
        const basicPricing = calculateServerSubscriptionPricing("basic", "yearly");
        ordersStore.set("order_wh_1", {
          order_id: "order_wh_1",
          kind: "school_subscription",
          school_id: SCHOOL_B,
          plan_slug: "basic",
          billing_cycle: "yearly",
          amount_paise: basicPricing.totalPaise,
          gst_paise: basicPricing.gstPaise,
          currency: "INR",
          receipt: "sub_wh_1",
          status: "created",
          created_at: new Date().toISOString(),
        });

        // Non-canonical whitespace raw JSON body (would break JSON.stringify HMAC!)
        const rawPayload = `{\n  "event" : "payment.captured",\n  "payload" : {\n    "payment" : {\n      "entity" : {\n        "id" : "pay_wh_1",\n        "order_id" : "order_wh_1",\n        "amount" : ${basicPricing.totalPaise},\n        "currency" : "INR"\n      }\n    }\n  }\n}`;
        const whSig = crypto
          .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!)
          .update(Buffer.from(rawPayload, "utf8"))
          .digest("hex");

        // Invalid signature rejected
        const badWh = await fetch(`${baseUrl}/api/razorpay/webhook`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-razorpay-signature": "bad_sig",
            "x-razorpay-event-id": "evt_1",
          },
          body: rawPayload,
        });
        check(badWh.status === 400 && !subscriptionsStore.has(SCHOOL_B), "Invalid webhook signature rejected (400)");

        // Valid raw webhook activates subscription once
        const okWh1 = await fetch(`${baseUrl}/api/razorpay/webhook`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-razorpay-signature": whSig,
            "x-razorpay-event-id": "evt_1",
          },
          body: rawPayload,
        });
        const whJson1 = await okWh1.json();
        check(
          okWh1.status === 200 &&
            whJson1.duplicate === false &&
            subscriptionsStore.get(SCHOOL_B)?.status === "active" &&
            subscriptionsStore.get(SCHOOL_B)?.activation_count === 1,
          "Raw-body webhook HMAC verified with non-canonical JSON whitespace and activated subscription"
        );

        // Duplicate webhook event idempotent
        const okWh2 = await fetch(`${baseUrl}/api/razorpay/webhook`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-razorpay-signature": whSig,
            "x-razorpay-event-id": "evt_1",
          },
          body: rawPayload,
        });
        const whJson2 = await okWh2.json();
        check(
          okWh2.status === 200 &&
            whJson2.duplicate === true &&
            subscriptionsStore.get(SCHOOL_B)?.activation_count === 1,
          "Duplicate webhook event is idempotent (zero duplicate activations)"
        );

        // Out-of-order late payment.failed does not downgrade captured order
        const failedPayload = JSON.stringify({
          event: "payment.failed",
          payload: { payment: { entity: { id: "pay_wh_1", order_id: "order_wh_1" } } },
        });
        const failSig = crypto
          .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!)
          .update(Buffer.from(failedPayload, "utf8"))
          .digest("hex");
        await fetch(`${baseUrl}/api/razorpay/webhook`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-razorpay-signature": failSig,
            "x-razorpay-event-id": "evt_2",
          },
          body: failedPayload,
        });
        check(
          ordersStore.get("order_wh_1")?.status === "captured",
          "Out-of-order payment.failed webhook does not downgrade captured order"
        );
      });
    } finally {
      setRazorpayTestHooks(null);
      if (prevKeySecret !== undefined) process.env.RAZORPAY_KEY_SECRET = prevKeySecret;
      else delete process.env.RAZORPAY_KEY_SECRET;
      if (prevWebhookSecret !== undefined) process.env.RAZORPAY_WEBHOOK_SECRET = prevWebhookSecret;
      else delete process.env.RAZORPAY_WEBHOOK_SECRET;
    }
  }

  // ─── D4. Encryption & Secret Management Tests (ISS-005) ──────────────────
  console.log("\nD4. Encryption & Secret Management (ISS-005):");
  {
    const encSource = fs.readFileSync(path.join(process.cwd(), "src/utils/encryption.ts"), "utf8");
    check(
      !encSource.includes("myzkool-32-byte-master-key-2026!"),
      "Zero hardcoded fallback master key literals remain in src/utils/encryption.ts"
    );

    const prevEnv = process.env.NODE_ENV;
    const prevKey = process.env.APP_MASTER_KEY;
    const prevAnalytics = process.env.ANALYTICS_HASH_SECRET;
    try {
      process.env.NODE_ENV = "production";
      delete process.env.APP_MASTER_KEY;
      delete process.env.ANALYTICS_HASH_SECRET;

      let keyThrew = false;
      try {
        getMasterKey();
      } catch {
        keyThrew = true;
      }
      check(keyThrew, "Production throws fatal error when APP_MASTER_KEY is missing");

      let analyticsThrew = false;
      try {
        hashVisitorIdentity("1.2.3.4", "Mozilla/5.0", "school-1");
      } catch {
        analyticsThrew = true;
      }
      check(analyticsThrew, "Production throws fatal error when analytics secret & APP_MASTER_KEY are missing");

      process.env.APP_MASTER_KEY = crypto.randomBytes(32).toString("base64");
      const ct = encrypt("sensitive-pii-payload");
      check(decrypt(ct.packed) === "sensitive-pii-payload", "Valid v2 AES-256-GCM encryption/decryption succeeds");

      const rotated = rotateCiphertext(ct.packed);
      check(decrypt(rotated.packed) === "sensitive-pii-payload", "Key rotation helper produces valid v2 ciphertext");
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevKey !== undefined) process.env.APP_MASTER_KEY = prevKey;
      else delete process.env.APP_MASTER_KEY;
      if (prevAnalytics !== undefined) process.env.ANALYTICS_HASH_SECRET = prevAnalytics;
      else delete process.env.ANALYTICS_HASH_SECRET;
    }
  }

  // ─── D5. OTP Privacy & Deletion Authorization Tests (ISS-006) ─────────────
  console.log("\nD5. OTP Privacy & Data Deletion Security (ISS-006):");
  {
    const otpRes = await sendOtp("9988776655", "login", "10.0.0.1");
    check(otpRes.success && typeof otpRes.codeForTest === "string", "OTP creation works in isolated test mode");

    const ver1 = await verifyOtp("9988776655", "login", otpRes.codeForTest!);
    check(ver1.success === true, "Valid OTP verifies once");

    let replayBlocked = false;
    try {
      await verifyOtp("9988776655", "login", otpRes.codeForTest!);
    } catch (e: any) {
      if (e?.code === "OTP_NOT_FOUND") replayBlocked = true;
    }
    check(replayBlocked, "Verified OTP cannot be replayed a second time");

    const prevEnv = process.env.NODE_ENV;
    const prevSalt = process.env.OTP_SALT;
    const prevKey = process.env.APP_MASTER_KEY;
    try {
      process.env.NODE_ENV = "production";
      delete process.env.OTP_SALT;
      delete process.env.APP_MASTER_KEY;
      let saltThrew = false;
      try {
        hashOtpCode("9988776655", "login", "123456");
      } catch {
        saltThrew = true;
      }
      check(saltThrew, "Production OTP hashing fails closed when OTP_SALT and APP_MASTER_KEY are missing");
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSalt !== undefined) process.env.OTP_SALT = prevSalt;
      if (prevKey !== undefined) process.env.APP_MASTER_KEY = prevKey;
    }

    await withHttpServer(app, async (baseUrl) => {
      const delAcc = await fetch(`${baseUrl}/api/deletion/account/preflight`);
      check(delAcc.status === 401, "Unauthenticated /api/deletion/account/preflight rejected (401)");

      const delSch = await fetch(`${baseUrl}/api/deletion/school/11111111-1111-4111-8111-111111111111/preflight`);
      check(delSch.status === 401, "Unauthenticated /api/deletion/school/:id/preflight rejected (401)");
    });

    const delSrc = fs.readFileSync(path.join(process.cwd(), "src/services/deletionService.ts"), "utf8");
    check(
      !delSrc.includes("supabase.auth.signInWithPassword("),
      "deletionService never calls signInWithPassword on shared supabase singleton"
    );

    const mig06 = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/20261207020000_phase_i0_otp_and_deletion_audit_hardening.sql"),
      "utf8"
    );
    check(
      mig06.includes("REVOKE ALL ON public.otp_requests FROM PUBLIC, anon, authenticated") &&
        mig06.includes("REVOKE INSERT, UPDATE, DELETE ON public.deletion_audit_logs FROM PUBLIC, anon, authenticated"),
      "Migration 20261207020000 locks down otp_requests and makes deletion_audit_logs append-only + tenant-scoped"
    );
  }

  // ─── D6. Canonical Permissions & HR Leave AuthZ Tests (ISS-007 & ISS-008) ─
  console.log("\nD6. Canonical Permissions (ISS-007) & HR Leave AuthZ (ISS-008):");
  {
    // ISS-007: Teacher with 1 extra permission must retain ALL teacher defaults
    const reqWithExtra = {
      userRole: "teacher",
      user: {
        id: "t-1",
        role: "teacher",
        school_id: "s-1",
        extra_permissions: ["students.reveal_sensitive"],
      },
      userPermissions: ["students.reveal_sensitive"], // simulates stale/legacy partial array
    } as unknown as Request;

    const perms = getRequestPermissions(reqWithExtra);
    check(
      perms.includes("students.reveal_sensitive") &&
        ROLE_DEFAULT_PERMISSIONS.teacher.every((p) => perms.includes(p)),
      "Teacher with 1 extra permission retains all ROLE_DEFAULT_PERMISSIONS.teacher"
    );

    // Explicit restriction & unknown permission filtering
    const restricted = resolveEffectivePermissions("teacher", [
      "students.reveal_sensitive",
      "-academics.homework.manage",
      "unknown.fake.perm",
      "*",
      "schools.suspend",
    ]);
    check(
      restricted.includes("students.reveal_sensitive") &&
        !restricted.includes("academics.homework.manage") &&
        !restricted.includes("unknown.fake.perm") &&
        !restricted.includes("*") &&
        !restricted.includes("schools.suspend"),
      "Canonical resolver applies explicit restrictions and rejects unknown/platform permissions"
    );

    check(
      resolveEffectivePermissions("nonexistent_role", ["students.write"]).length === 0,
      "Unknown role fails closed with empty permissions"
    );

    // ISS-008: HR Leave self-approval block + single balance transition
    const leaveRows = new Map<string, any>();
    const balanceRows = new Map<string, any>();
    const staffRows = new Map<string, any>([
      ["staff-teacher", { id: "staff-teacher", school_id: "s-1", user_id: "uid-teacher" }],
      ["staff-other", { id: "staff-other", school_id: "s-1", user_id: "uid-other" }],
    ]);
    balanceRows.set("bal-1", {
      id: "bal-1",
      school_id: "s-1",
      staff_id: "staff-teacher",
      leave_type_id: "lt-cl",
      leave_year: "2026",
      allocated: 12,
      carried_forward: 0,
      adjusted: 0,
      used: 0,
      pending: 0,
    });

    const mockHrClient = {
      from(table: string) {
        const filters: Array<(r: any) => boolean> = [];
        let op: "select" | "insert" | "update" | "upsert" = "select";
        let payload: any = null;
        let singleMode = false;

        const getMap = () => {
          if (table === "staff") return staffRows;
          if (table === "hr_leave_requests") return leaveRows;
          if (table === "hr_leave_balances") return balanceRows;
          if (table === "hr_leave_types") {
            return new Map([["lt-cl", { id: "lt-cl", school_id: "s-1", name: "Casual Leave", annual_quota: 12, is_paid: true }]]);
          }
          return new Map();
        };

        const exec = () => {
          const map = getMap();
          if (op === "insert") {
            const id = payload.id || `req-${map.size + 1}`;
            const row = { ...payload, id };
            map.set(id, row);
            return Promise.resolve({ data: singleMode ? row : [row], error: null });
          }
          if (op === "upsert") {
            return Promise.resolve({ data: payload, error: null });
          }
          let rows = Array.from(map.values()).filter((r) => filters.every((f) => f(r)));
          if (op === "update") {
            rows = rows.map((r) => {
              const updated = { ...r, ...payload };
              map.set(r.id, updated);
              return updated;
            });
          }
          if (table === "hr_leave_requests") {
            rows = rows.map((r) => ({ ...r, staff: staffRows.get(r.staff_id) || null }));
          }
          return Promise.resolve({ data: singleMode ? rows[0] ?? null : rows, error: null });
        };

        const chain: any = {
          select: () => chain,
          insert: (p: any) => { op = "insert"; payload = p; return chain; },
          update: (p: any) => { op = "update"; payload = p; return chain; },
          upsert: (p: any) => { op = "upsert"; payload = p; return chain; },
          eq: (c: string, v: any) => { filters.push((r) => r?.[c] === v); return chain; },
          in: (c: string, vs: any[]) => { const s = new Set(vs); filters.push((r) => s.has(r?.[c])); return chain; },
          lte: (c: string, v: any) => { filters.push((r) => r?.[c] <= v); return chain; },
          gte: (c: string, v: any) => { filters.push((r) => r?.[c] >= v); return chain; },
          limit: () => chain,
          single: () => { singleMode = true; return exec(); },
          maybeSingle: () => { singleMode = true; return exec(); },
          then: (ok: any, err: any) => exec().then(ok, err),
        };
        return chain;
      },
    } as any;

    // Staff cannot apply for another staff member
    const otherApply = await applyLeaveRequest(
      "s-1",
      "uid-teacher",
      {
        staff_id: "staff-other",
        leave_type_id: "lt-cl",
        start_date: "2026-12-10",
        end_date: "2026-12-11",
        is_half_day: false,
        reason: "Personal leave",
      },
      mockHrClient,
      { canApplyForOthers: false }
    );
    check(otherApply.statusCode === 403, "Staff cannot submit leave request for another staff member (403)");

    // Staff submits own leave request -> pending=2
    const ownApply = await applyLeaveRequest(
      "s-1",
      "uid-teacher",
      {
        staff_id: "staff-teacher",
        leave_type_id: "lt-cl",
        start_date: "2026-12-10",
        end_date: "2026-12-11",
        is_half_day: false,
        reason: "Family event",
      },
      mockHrClient,
      { canApplyForOthers: false }
    );
    check(Boolean(ownApply.data?.id) && balanceRows.get("bal-1").pending === 2, "Staff submits own leave request and reserves pending balance");

    // Staff cannot self-approve even if caller tries reviewLeaveRequest directly
    const selfApprove = await reviewLeaveRequest(
      "s-1",
      ownApply.data!.id,
      "approved",
      "uid-teacher",
      "Self-approved",
      mockHrClient,
      { callerRole: "admin" }
    );
    check(selfApprove.statusCode === 403 && selfApprove.code === "SELF_APPROVAL_FORBIDDEN", "Staff self-approval blocked (403 SELF_APPROVAL_FORBIDDEN)");

    // Authorized HR admin approves -> pending=0, used=2
    const adminApprove = await reviewLeaveRequest(
      "s-1",
      ownApply.data!.id,
      "approved",
      "uid-hr-admin",
      "Approved",
      mockHrClient,
      { callerRole: "admin" }
    );
    check(
      adminApprove.data?.status === "approved" &&
        balanceRows.get("bal-1").pending === 0 &&
        balanceRows.get("bal-1").used === 2,
      "Authorized HR admin approves leave request and updates balance accurately"
    );

    // Repeated approval rejected without double-counting balance
    const repeatApprove = await reviewLeaveRequest(
      "s-1",
      ownApply.data!.id,
      "approved",
      "uid-hr-admin",
      "Approved again",
      mockHrClient,
      { callerRole: "admin" }
    );
    check(
      repeatApprove.statusCode === 400 && balanceRows.get("bal-1").used === 2,
      "Repeated leave approval rejected without double-modifying balance"
    );

    // Staff cancellation works on pending request
    const ownApply2 = await applyLeaveRequest(
      "s-1",
      "uid-teacher",
      {
        staff_id: "staff-teacher",
        leave_type_id: "lt-cl",
        start_date: "2026-12-15",
        end_date: "2026-12-15",
        is_half_day: false,
        reason: "Doctor visit",
      },
      mockHrClient,
      { canApplyForOthers: false }
    );
    const selfCancel = await cancelLeaveRequest("s-1", ownApply2.data!.id, "uid-teacher", "Plans changed", mockHrClient, {
      canCancelOthers: false,
    });
    check(
      selfCancel.data?.status === "cancelled" && balanceRows.get("bal-1").pending === 0,
      "Staff can cancel own pending leave request and restore pending quota"
    );
  }

  // ─── D7. Deployment Architecture Tests (ISS-004) ─────────────────────────
  console.log("\nD7. Vercel Express API & Deployment Architecture (ISS-004):");
  {
    const serverlessApp = getServerlessApp();
    check(typeof serverlessApp === "function", "api/index.ts initializes Express serverless app without opening a port");

    await withHttpServer(serverlessApp, async (baseUrl) => {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      const healthJson = await healthRes.json();
      check(
        healthRes.status === 200 &&
          healthJson.status === "ok" &&
          typeof healthJson.timestamp === "string" &&
          Object.keys(healthJson).length === 2,
        "/api/health returns minimal status JSON without exposing secrets"
      );

      const unknownApiRes = await fetch(`${baseUrl}/api/does-not-exist-xyz`);
      const unknownJson = await unknownApiRes.json();
      check(
        unknownApiRes.status === 404 &&
          unknownApiRes.headers.get("content-type")?.includes("application/json") &&
          unknownJson.code === "NOT_FOUND",
        "Unknown /api/* returns 404 JSON rather than SPA HTML"
      );

      const hrUnauthRes = await fetch(`${baseUrl}/api/hr/overview`);
      check(hrUnauthRes.status === 401, "Protected /api/hr/overview enforces authentication (401)");
    });

    const vercelConfig = JSON.parse(fs.readFileSync(path.join(process.cwd(), "vercel.json"), "utf8"));
    const hasApiRewrite =
      Array.isArray(vercelConfig.rewrites) &&
      vercelConfig.rewrites.some(
        (r: any) => r.source === "/api/(.*)" && r.destination === "/api?__vercel_path=$1"
      );
    check(hasApiRewrite, "vercel.json routes /api/(.*) cleanly with __vercel_path preservation");

    // Verify Vercel rewrite path restoration via serverless handler
    check(
      normalizeServerlessRequestUrl("/api?__vercel_path=hr/overview&status=pending") ===
        "/api/hr/overview?status=pending",
      "normalizeServerlessRequestUrl restores subpath and query params without leaking __vercel_path"
    );

    const rewrittenReqServer = http.createServer((req, res) => {
      return serverlessHandler(req as any, res as any);
    });
    await new Promise<void>((resolve) => rewrittenReqServer.listen(0, "127.0.0.1", resolve));
    try {
      const addr = rewrittenReqServer.address() as any;
      const rwUrl = `http://127.0.0.1:${addr.port}`;
      const rwHealth = await fetch(`${rwUrl}/api?__vercel_path=health`);
      const rwHealthJson = await rwHealth.json();
      check(
        rwHealth.status === 200 && rwHealthJson.status === "ok",
        "Vercel rewritten /api?__vercel_path=health routes cleanly to Express /api/health"
      );

      const rwUnknown = await fetch(`${rwUrl}/api?__vercel_path=nonexistent/path&foo=bar`);
      const rwUnknownJson = await rwUnknown.json();
      check(
        rwUnknown.status === 404 && rwUnknownJson.code === "NOT_FOUND",
        "Vercel rewritten unknown /api subpath returns 404 JSON rather than SPA HTML"
      );
    } finally {
      await new Promise<void>((resolve) => rewrittenReqServer.close(() => resolve()));
    }

    const hasDistBuild =
      fs.existsSync(path.join(process.cwd(), "dist/index.html")) &&
      fs.existsSync(path.join(process.cwd(), "dist/app-shell.html")) &&
      fs.existsSync(path.join(process.cwd(), "dist/404.html")) &&
      fs.existsSync(path.join(process.cwd(), "dist/sitemap.xml")) &&
      fs.existsSync(path.join(process.cwd(), "dist/server.cjs"));
    check(hasDistBuild, "Production build outputs dist/index.html, app-shell.html, 404.html, sitemap.xml, and dist/server.cjs");
  }

  // ─── D8. Phase I-0.V Corrective Security Validations ─────────────────────
  console.log("\nD8. Phase I-0.V Corrective Hardening (Captured-only Billing, Permission Lock, Distributed OTP, Prod Guard):");
  {
    // 1. Razorpay 'authorized' (uncaptured) payment must NOT activate paid entitlement
    const ordersStore = new Map<string, BillingStoreRecord>();
    const subscriptionsStore = new Map<string, any>();
    const webhookEventsStore = new Set<string>();
    const rzpSecret = "rzp_secret_i0v_test";
    process.env.RAZORPAY_KEY_ID = "rzp_test_i0v";
    process.env.RAZORPAY_KEY_SECRET = rzpSecret;

    setRazorpayTestHooks({
      ordersStore,
      subscriptionsStore,
      webhookEventsStore,
      createOrder: async (opts: any) => ({
        id: "order_auth_only_1",
        amount: opts.amount,
        currency: opts.currency,
        receipt: opts.receipt,
        status: "created",
      }),
      fetchPayment: async (paymentId: string) => ({
        id: paymentId,
        order_id: "order_auth_only_1",
        amount: 212282,
        currency: "INR",
        status: "authorized",
        method: "card",
      }),
    });

    try {
      const expressMod = await import("express");
      const testAppI0v = expressMod.default();
      testAppI0v.use((req: any, _res, next) => {
        req.schoolId = "school-i0v-1";
        req.user = { id: "owner-i0v", role: "owner", school_id: "school-i0v-1" };
        req.userRole = "owner";
        next();
      });
      testAppI0v.use(createApiApp());

      await withHttpServer(testAppI0v, async (baseUrl) => {
        const createRes = await fetch(`${baseUrl}/api/create-order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ school_id: "school-i0v-1", plan_slug: "pro", billing_cycle: "monthly" }),
        });
        check(createRes.status === 200, "Order created for uncaptured authorized-state test");

        const sig = crypto
          .createHmac("sha256", rzpSecret)
          .update("order_auth_only_1|pay_auth_only_1")
          .digest("hex");
        const verifyAuthRes = await fetch(`${baseUrl}/api/verify-payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpay_order_id: "order_auth_only_1",
            razorpay_payment_id: "pay_auth_only_1",
            razorpay_signature: sig,
          }),
        });
        const verifyAuthJson = await verifyAuthRes.json();
        check(
          verifyAuthRes.status === 409 &&
            verifyAuthJson.verified === false &&
            verifyAuthJson.pending_capture === true &&
            !subscriptionsStore.has("school-i0v-1"),
          "Uncaptured 'authorized' Razorpay payment rejected (409) without granting subscription entitlement"
        );
      });
    } finally {
      setRazorpayTestHooks(null);
    }

    // 2. Hardcoded test Razorpay key removed from frontend razorpayService.ts
    const rzpSvcSrc = fs.readFileSync(path.join(process.cwd(), "src/services/razorpayService.ts"), "utf8");
    check(
      !rzpSvcSrc.includes("rzp_test_"),
      "razorpayService.ts contains zero hardcoded Razorpay test key literals"
    );

    // 3. Repeated getRequestPermissions(req) must NOT restore removed permissions
    const restrictedReq: any = {
      user: {
        id: "uid-admin-restricted",
        role: "admin",
        school_id: "school-r1",
        extra_permissions: ["-students.archive", "-hr.payroll.pay"],
      },
      headers: { "x-school-id": "school-r1" },
      body: {},
      query: {},
      params: {},
    };
    let nextCalled = false;
    await requireSchoolContext(restrictedReq, createMockRes(), () => {
      nextCalled = true;
    });
    const resolvedOnce = getRequestPermissions(restrictedReq);
    // Simulate a downstream check without user.extra_permissions or repeated resolution
    delete restrictedReq.user.extra_permissions;
    const resolvedTwice = getRequestPermissions(restrictedReq);
    check(
      nextCalled &&
        !resolvedOnce.includes("students.archive") &&
        !resolvedOnce.includes("hr.payroll.pay") &&
        !resolvedTwice.includes("students.archive") &&
        !resolvedTwice.includes("hr.payroll.pay") &&
        resolvedTwice.includes("students.read"),
      "Repeated getRequestPermissions(req) preserves explicit restrictions without restoring defaults"
    );

    // 4. OTP IP normalization & distributed multi-IP per-mobile burst protection
    check(
      normalizeClientIp("::ffff:203.0.113.9, 10.0.0.1") === "203.0.113.9" &&
        normalizeClientIp("not-an-ip") === null,
      "normalizeClientIp extracts clean client IP and drops malformed headers"
    );

    const burstMobile = "+919111222333";
    const purposes = ["login", "signup", "reset_pin", "verify_email", "mfa"];
    for (let i = 0; i < 5; i++) {
      await sendOtp(burstMobile, purposes[i], `198.51.100.${i + 1}`);
    }
    let mobileBurstBlocked = false;
    try {
      await sendOtp(burstMobile, "extra_purpose", "203.0.113.99");
    } catch (err: any) {
      mobileBurstBlocked = err?.code === "RATE_LIMIT_EXCEEDED";
    }
    check(
      mobileBurstBlocked,
      "sendOtp enforces per-mobile 5-request burst limit even across rotated IP addresses"
    );

    // 5. Migration 20261207050000 corrective assertions
    const m5Sql = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/20261207050000_phase_i0_v_corrective_hardening.sql"),
      "utf8"
    );
    check(
      m5Sql.includes("idx_school_subscriptions_one_active_per_school") &&
        m5Sql.includes("PAYMENT_NOT_CAPTURED") &&
        m5Sql.includes("pg_advisory_xact_lock") &&
        m5Sql.includes("idx_otp_requests_mobile_created"),
      "Migration 20261207050000 enforces single-active subscription index, captured-only RPC check, and distributed OTP indexes"
    );

    // 6. Isolated DB harness refuses known production Supabase ref
    let prodRefRejected = false;
    try {
      execFileSync(
        path.resolve("node_modules/.bin/tsx.cmd"),
        ["scripts/verify_phase_i0_isolated_db.ts"],
        {
          shell: true,
          encoding: "utf8",
          stdio: "pipe",
          env: {
            ...process.env,
            MYZKOOL_ISOLATED_SUPABASE_URL: "https://nzphjfsgtkbvfrevduek.supabase.co",
            MYZKOOL_ISOLATED_SUPABASE_ANON_KEY: "dummy",
            MYZKOOL_ISOLATED_SUPABASE_SERVICE_ROLE_KEY: "dummy",
            MYZKOOL_ISOLATED_ENV_CONFIRMED: "true",
          },
        }
      );
    } catch (err: any) {
      const stderr = String(err?.stderr || err?.stdout || "");
      prodRefRejected = stderr.includes("SAFETY ABORT");
    }
    check(prodRefRejected, "verify_phase_i0_isolated_db.ts aborts when pointed at production project ref");
  }

  // ─── D9. Phase I-0.V-F Server-Only Sensitive Crypto & Fee Reconciliation ───
  console.log("\nD9. Phase I-0.V-F Hardening (Server-Only Aadhaar Crypto, Verified Mode B Fee Reconciliation, Target Guard):");
  {
    // 1. Source hygiene checks: zero hardcoded Aadhaar fallback keys anywhere in src/utils/sensitiveCrypto.ts or src/pages/
    const scSrc = fs.readFileSync(path.join(process.cwd(), "src/utils/sensitiveCrypto.ts"), "utf8");
    const tsPageSrc = fs.readFileSync(path.join(process.cwd(), "src/pages/admin/transport/TransportStaffPage.tsx"), "utf8");
    const parentPaySrc = fs.readFileSync(path.join(process.cwd(), "src/pages/public/ParentPayPage.tsx"), "utf8");
    const onlineSvcSrc = fs.readFileSync(path.join(process.cwd(), "src/services/onlinePaymentService.ts"), "utf8");

    check(
      !scSrc.includes("myzkool-aadhaar-master-key") &&
        !scSrc.includes("myzkool-aadhaar-hmac-salt") &&
        scSrc.includes("Client-side sensitive encryption is forbidden"),
      "sensitiveCrypto.ts contains zero hardcoded master/HMAC keys and throws in browser environments"
    );
    check(
      tsPageSrc.includes("protectAadhaarViaApi") && !tsPageSrc.includes("encryptAadhaar("),
      "TransportStaffPage.tsx delegates Aadhaar protection to server API instead of browser encryption"
    );
    check(
      parentPaySrc.includes("initiateVerifiedFeeCheckout") && !parentPaySrc.includes("finaliseOnlineOrderCapture"),
      "ParentPayPage.tsx uses verified server fee checkout without browser-side finaliseOnlineOrderCapture"
    );
    check(
      onlineSvcSrc.includes("Client-side online payment capture finalisation is prohibited"),
      "onlinePaymentService.ts blocks client-side capture finalisation in browser/live environments"
    );

    // 2. Server-side Aadhaar protection, HMAC hashing, and legacy v1-legacy-migrated compatibility
    const sealed = protectAadhaarOnServer("234567890124");
    const srvHash = hashAadhaarOnServer("234567890124");
    const srvDec = decryptAadhaarOnServer(sealed.aadhaar_enc);
    // Synthesize a legacy v1-legacy-migrated payload using the documented pre-I-0.V-F key for compatibility check
    const legacySeed = ["myzkool", "aadhaar", "master", "key", "32b!!"].join("-");
    const legacyPayload = encryptSensitive("987654321098", legacySeed).packed;
    const recoveredLegacy = decryptAadhaarOnServer(legacyPayload);

    check(
      sealed.aadhaar_last4 === "0124" &&
        sealed.aadhaar_enc.startsWith("v2:") &&
        sealed.aadhaar_hash === srvHash &&
        srvHash.length === 64 &&
        srvDec.aadhaar === "234567890124" &&
        srvDec.format === "v2" &&
        recoveredLegacy.aadhaar === "987654321098" &&
        recoveredLegacy.format === "v1-legacy-migrated" &&
        recoveredLegacy.needsRotation === true,
      "serverSensitiveCrypto protects/hashes Aadhaar cleanly and decodes legacy v1-legacy-migrated rows on server only"
    );

    // 3. Authenticated /api/sensitive/* endpoint RBAC & validation
    const sensAppUnauth = createApiApp();
    await withHttpServer(sensAppUnauth, async (baseUrl) => {
      const unauthSens = await fetch(`${baseUrl}/api/sensitive/aadhaar/protect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aadhaar: "234567890124" }),
      });
      check(unauthSens.status === 401, "/api/sensitive/aadhaar/protect rejects unauthenticated requests with 401");
    });

    const expressMod = await import("express");
    const sensAppTeacher = expressMod.default();
    sensAppTeacher.use((req: any, _res, next) => {
      req.schoolId = "school-vf-1";
      req.user = { id: "u-teacher", role: "teacher", school_id: "school-vf-1" };
      req.userRole = "teacher";
      next();
    });
    sensAppTeacher.use(createApiApp());
    await withHttpServer(sensAppTeacher, async (baseUrl) => {
      const forbidSens = await fetch(`${baseUrl}/api/sensitive/aadhaar/protect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aadhaar: "234567890124" }),
      });
      check(forbidSens.status === 403, "/api/sensitive/aadhaar/protect rejects unauthorized teacher role with 403");
    });

    const sensAppOwner = expressMod.default();
    sensAppOwner.use((req: any, _res, next) => {
      req.schoolId = "school-vf-1";
      req.user = { id: "u-owner", role: "owner", school_id: "school-vf-1" };
      req.userRole = "owner";
      next();
    });
    sensAppOwner.use(createApiApp());
    const revealAuditSink: Array<Record<string, unknown>> = [];
    setSensitiveIdentityTestHooks({
      studentSensitiveByKey: new Map([
        ["school-vf-1:stu-vf-1", { aadhaar_enc: sealed.aadhaar_enc, aadhaar_last4: "0124" }],
      ]),
      auditLogSink: revealAuditSink,
    });
    try {
      await withHttpServer(sensAppOwner, async (baseUrl) => {
        const okProtect = await fetch(`${baseUrl}/api/sensitive/aadhaar/protect`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ aadhaar: "234567890124" }),
        });
        const okProtectJson = await okProtect.json();
        const okHash = await fetch(`${baseUrl}/api/sensitive/aadhaar/hash`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ aadhaar: "234567890124" }),
        });
        const okHashJson = await okHash.json();
        const okReveal = await fetch(`${baseUrl}/api/sensitive/students/stu-vf-1/reveal-aadhaar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "CBSE exam registration audit" }),
        });
        const okRevealJson = await okReveal.json();
        check(
          okProtect.status === 200 &&
            typeof okProtectJson.aadhaar_enc === "string" &&
            okProtectJson.aadhaar_enc.startsWith("v2:") &&
            okProtectJson.aadhaar_last4 === "0124" &&
            okHash.status === 200 &&
            okHashJson.aadhaar_hash === srvHash &&
            okReveal.status === 200 &&
            okRevealJson.aadhaar === "234567890124" &&
            revealAuditSink.length === 1 &&
            !JSON.stringify(revealAuditSink[0]).includes("234567890124"),
          "Authorized staff can protect, hash, and audit-logged reveal Aadhaar via /api/sensitive routes without raw Aadhaar in audit logs"
        );
      });
    } finally {
      setSensitiveIdentityTestHooks(null);
    }

    // 4. Parent online fee checkout: server order creation, captured-only verify, concurrent idempotency, webhook reconciliation
    const feeOrdersStore = new Map<string, BillingStoreRecord>();
    const feeReceiptsStore = new Map<string, any>();
    const feeWebhooksStore = new Set<string>();
    const feeSecret = "rzp_secret_vf_fee";
    const feeWebhookSecret = "whsec_vf_fee";
    process.env.RAZORPAY_KEY_ID = "rzp_test_vf_fee";
    process.env.RAZORPAY_KEY_SECRET = feeSecret;
    process.env.RAZORPAY_WEBHOOK_SECRET = feeWebhookSecret;

    let feeOrderSeq = 0;
    let simulatedPaymentStatus = "authorized";
    setRazorpayTestHooks({
      ordersStore: feeOrdersStore,
      feeReceiptsStore,
      webhookEventsStore: feeWebhooksStore,
      validateParentSession: (tok: string) => {
        if (tok === "sess_parent_A") {
          return { ok: true, schoolId: "school-fee-1", parentId: "parent-A" };
        }
        if (tok === "sess_parent_B") {
          return { ok: true, schoolId: "school-fee-1", parentId: "parent-B" };
        }
        return { ok: false, status: 401, error: "Invalid parent session." };
      },
      feeQuoteResolver: async (tok: string, dueIds: string[]) => {
        if (tok !== "sess_parent_A") {
          return { ok: false, status: 403, error: "Unauthorized due access." };
        }
        if (!dueIds.includes("due-1")) {
          return { ok: false, status: 403, error: "Unauthorized due ID." };
        }
        return {
          ok: true,
          quote: {
            school_id: "school-fee-1",
            parent_id: "parent-A",
            student_ids: ["stu-1"],
            due_ids: dueIds,
            amount_paise: 150000,
            convenience_fee_paise: 0,
            total_paise: 150000,
            currency: "INR",
            gateway: "razorpay",
          },
        };
      },
      createOrder: async (opts: any) => {
        feeOrderSeq += 1;
        return {
          id: `order_fee_vf_${feeOrderSeq}`,
          amount: opts.amount,
          currency: opts.currency,
          receipt: opts.receipt,
          status: "created",
        };
      },
      fetchPayment: async (paymentId: string) => {
        const orderId = paymentId.includes("wh_") ? "order_fee_vf_2" : "order_fee_vf_1";
        return {
          id: paymentId,
          order_id: orderId,
          amount: 150000,
          currency: "INR",
          status: simulatedPaymentStatus,
          method: "upi",
        };
      },
    });

    try {
      const feeApp = createApiApp();
      await withHttpServer(feeApp, async (baseUrl) => {
        // Reject tampered amount on /api/online-payments/create-order
        const tamperFeeRes = await fetch(`${baseUrl}/api/online-payments/create-order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            parent_session_token: "sess_parent_A",
            selected_due_ids: ["due-1"],
            amount: 100,
          }),
        });
        check(tamperFeeRes.status === 400, "POST /api/online-payments/create-order rejects client-tampered fee amount");

        // Create authoritative order 1
        const validOrderRes = await fetch(`${baseUrl}/api/online-payments/create-order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            parent_session_token: "sess_parent_A",
            selected_due_ids: ["due-1"],
          }),
        });
        const validOrderJson = await validOrderRes.json();
        check(
          validOrderRes.status === 200 &&
            validOrderJson.gateway_order_id === "order_fee_vf_1" &&
            validOrderJson.total_paise === 150000,
          "POST /api/online-payments/create-order creates server-computed fee order"
        );

        // Uncaptured authorized state must NOT create a fee receipt
        const feeSig1 = crypto
          .createHmac("sha256", feeSecret)
          .update("order_fee_vf_1|pay_fee_vf_1")
          .digest("hex");
        const authOnlyFeeVerify = await fetch(`${baseUrl}/api/verify-payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpay_order_id: "order_fee_vf_1",
            razorpay_payment_id: "pay_fee_vf_1",
            razorpay_signature: feeSig1,
            parent_session_token: "sess_parent_A",
          }),
        });
        check(
          authOnlyFeeVerify.status === 409 && feeReceiptsStore.size === 0,
          "Parent fee verify-payment rejects uncaptured 'authorized' state (409) without issuing receipt"
        );

        // Cross-parent session IDOR attempt rejected even after capture
        simulatedPaymentStatus = "captured";
        const crossParentVerify = await fetch(`${baseUrl}/api/verify-payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            razorpay_order_id: "order_fee_vf_1",
            razorpay_payment_id: "pay_fee_vf_1",
            razorpay_signature: feeSig1,
            parent_session_token: "sess_parent_B",
          }),
        });
        check(
          crossParentVerify.status === 403 && feeReceiptsStore.size === 0,
          "Cross-parent fee verification attempt blocked with 403 before creating receipts"
        );

        // Concurrent captured /api/verify-payment calls produce exactly ONE receipt
        const [v1, v2] = await Promise.all([
          fetch(`${baseUrl}/api/verify-payment`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              razorpay_order_id: "order_fee_vf_1",
              razorpay_payment_id: "pay_fee_vf_1",
              razorpay_signature: feeSig1,
              parent_session_token: "sess_parent_A",
            }),
          }),
          fetch(`${baseUrl}/api/verify-payment`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              razorpay_order_id: "order_fee_vf_1",
              razorpay_payment_id: "pay_fee_vf_1",
              razorpay_signature: feeSig1,
              parent_session_token: "sess_parent_A",
            }),
          }),
        ]);
        const v1Json = await v1.json();
        const v2Json = await v2.json();
        check(
          v1.status === 200 &&
            v2.status === 200 &&
            Array.isArray(v1Json.receipt_ids) &&
            v1Json.receipt_ids.length === 1 &&
            feeReceiptsStore.size === 1 &&
            (Boolean(v1Json.already_processed) || Boolean(v2Json.already_processed)),
          "Concurrent captured fee verifications are serialized idempotently with exactly one receipt"
        );

        // Webhook reconciliation when parent closes browser before verify-payment (order 2)
        const order2Res = await fetch(`${baseUrl}/api/online-payments/create-order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            parent_session_token: "sess_parent_A",
            selected_due_ids: ["due-1"],
          }),
        });
        const order2Json = await order2Res.json();
        const webhookBody = JSON.stringify({
          event: "payment.captured",
          created_at: 1733500000,
          payload: {
            payment: {
              entity: {
                id: "pay_fee_wh_2",
                order_id: order2Json.gateway_order_id,
                amount: 150000,
                currency: "INR",
                method: "upi",
              },
            },
          },
        });
        const whSig = crypto.createHmac("sha256", feeWebhookSecret).update(Buffer.from(webhookBody, "utf8")).digest("hex");
        const whRes = await fetch(`${baseUrl}/api/razorpay/webhook`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-razorpay-signature": whSig,
            "x-razorpay-event-id": "evt_fee_wh_2",
          },
          body: webhookBody,
        });
        const whDupRes = await fetch(`${baseUrl}/api/razorpay/webhook`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-razorpay-signature": whSig,
            "x-razorpay-event-id": "evt_fee_wh_2",
          },
          body: webhookBody,
        });
        const whDupJson = await whDupRes.json();
        check(
          whRes.status === 200 &&
            whDupRes.status === 200 &&
            whDupJson.duplicate === true &&
            feeReceiptsStore.has("order_fee_vf_2") &&
            feeReceiptsStore.size === 2,
          "Razorpay payment.captured webhook reconciles student fee order once and ignores replays"
        );
      });
    } finally {
      setRazorpayTestHooks(null);
    }

    // 5. Browser simulation of finaliseOnlineOrderCapture fails closed
    (globalThis as any).window = {};
    let browserCaptureBlocked = false;
    try {
      const capBlocked = await finaliseOnlineOrderCapture("school-1", "ord_x", "pay_x");
      browserCaptureBlocked = capBlocked.success === false && /prohibited/i.test(capBlocked.error || "");
    } finally {
      delete (globalThis as any).window;
    }
    check(browserCaptureBlocked, "finaliseOnlineOrderCapture fails closed when browser window exists");

    // 6. Migration 20261207060000 SQL invariants
    const m6Sql = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/20261207060000_phase_i0_v_f_fee_reconciliation_and_rls.sql"),
      "utf8"
    );
    check(
      m6Sql.includes("reconcile_online_fee_payment") &&
        m6Sql.includes("prepare_online_fee_order_quote") &&
        m6Sql.includes("create_verified_online_fee_order") &&
        m6Sql.includes("online_payment_orders_finance_read") &&
        m6Sql.includes("REVOKE INSERT, UPDATE, DELETE ON public.online_payment_orders") &&
        m6Sql.includes("public.collect_fees("),
      "Migration 20261207060000 locks down online_payment_orders RLS and defines service_role fee reconciliation RPCs"
    );

    // 7. Isolated target guard refuses prod refs/domains and rzp_live_ while allowing synthetic staging URL
    let abortedProdUrl = false;
    let abortedProdDomain = false;
    let abortedLiveRzp = false;
    let acceptedStaging = false;
    const prevRzpKey = process.env.RAZORPAY_KEY_ID;
    try {
      try {
        validateIsolatedTarget({
          targetUrl: "https://nzphjfsgtkbvfrevduek.supabase.co",
          anonKey: "anon",
          serviceRoleKey: "srv",
          allowedStagingRef: "nzphjfsgtkbvfrevduek",
          confirmed: true,
        });
      } catch (e: any) {
        abortedProdUrl = String(e?.message || "").includes("SAFETY ABORT");
      }
      try {
        validateIsolatedTarget({
          targetUrl: "https://myzkool.in",
          anonKey: "anon",
          serviceRoleKey: "srv",
          allowedStagingRef: "myzkool-staging",
          confirmed: true,
        });
      } catch (e: any) {
        abortedProdDomain = String(e?.message || "").includes("SAFETY ABORT");
      }
      try {
        process.env.RAZORPAY_KEY_ID = "rzp_live_123456";
        validateIsolatedTarget({
          targetUrl: "https://stagedexample001.supabase.co",
          anonKey: "anon",
          serviceRoleKey: "srv",
          allowedStagingRef: "stagedexample001",
          confirmed: true,
          requireRazorpayTestMode: true,
        });
      } catch (e: any) {
        abortedLiveRzp = String(e?.message || "").includes("SAFETY ABORT");
      }
      try {
        process.env.RAZORPAY_KEY_ID = "rzp_test_staging123";
        const okGuard = validateIsolatedTarget({
          targetUrl: "https://stagedexample001.supabase.co",
          anonKey: "anon",
          serviceRoleKey: "srv",
          allowedStagingRef: "stagedexample001",
          confirmed: true,
          requireRazorpayTestMode: true,
        });
        acceptedStaging = okGuard.ok && okGuard.projectRef === "stagedexample001";
      } catch {
        acceptedStaging = false;
      }
    } finally {
      if (prevRzpKey === undefined) delete process.env.RAZORPAY_KEY_ID;
      else process.env.RAZORPAY_KEY_ID = prevRzpKey;
    }
    check(
      abortedProdUrl && abortedProdDomain && abortedLiveRzp && acceptedStaging,
      "isolatedTargetGuard rejects prod Supabase ref, myzkool.in domain, and rzp_live_ keys while accepting isolated staging targets"
    );
  }

  console.log("\n=================================================================");
  console.log(`PHASE I-0 REGRESSION SUMMARY: ${passed} passed, ${failed} failed.`);
  console.log("=================================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error("Phase I-0 regression suite crashed:", err);
  process.exit(1);
});
