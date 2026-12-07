import express, { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import Razorpay from "razorpay";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured, checkIsSupabaseConfigured } from "../lib/supabase";
import { requireSchoolContext } from "../middleware/auth";
import { getRequestPermissions } from "../middleware/permissions";
import { normalizePermissionRole } from "../../packages/shared/src/permissions";

export const razorpayRouter = Router();
export const razorpayWebhookRouter = Router();

// Server-side canonical subscription pricing (Source of Truth)
export const SERVER_SUBSCRIPTION_PLANS: Record<
  string,
  {
    name: string;
    monthly: number;
    six_months: number;
    yearly: number;
  }
> = {
  basic: {
    name: "Basic",
    monthly: 999,
    six_months: 5694, // 5% off
    yearly: 10789, // 10% off
  },
  pro: {
    name: "Pro",
    monthly: 1799,
    six_months: 10254, // 5% off
    yearly: 19429, // 10% off
  },
};

export function calculateServerSubscriptionPricing(
  planSlug: string,
  billingCycle: string
) {
  const normSlug = (planSlug || "").trim().toLowerCase();
  const normCycle = (billingCycle || "monthly").trim().toLowerCase();

  if (normSlug === "custom") {
    throw new Error("Custom enterprise plans require tailored SLA terms. Online self-checkout is unavailable.");
  }

  const plan = SERVER_SUBSCRIPTION_PLANS[normSlug];
  if (!plan) {
    throw new Error(`Invalid subscription plan '${planSlug}'. Must be 'basic' or 'pro'.`);
  }

  let subtotal = plan.monthly;
  let durationMonths = 1;

  if (normCycle === "monthly") {
    subtotal = plan.monthly;
    durationMonths = 1;
  } else if (normCycle === "six_months") {
    subtotal = plan.six_months;
    durationMonths = 6;
  } else if (normCycle === "yearly") {
    subtotal = plan.yearly;
    durationMonths = 12;
  } else {
    throw new Error(`Invalid billing cycle '${billingCycle}'. Must be 'monthly', 'six_months', or 'yearly'.`);
  }

  const gstRate = 0.18;
  const gstAmount = Math.round(subtotal * gstRate * 100) / 100;
  const totalAmount = Math.round((subtotal + gstAmount) * 100) / 100;
  const totalPaise = Math.round(totalAmount * 100);
  const gstPaise = Math.round(gstAmount * 100);

  return {
    planSlug: normSlug,
    planName: plan.name,
    billingCycle: normCycle,
    durationMonths,
    subtotal,
    gstAmount,
    totalAmount,
    totalPaise,
    gstPaise,
  };
}

// ----------------------------------------------------------------------------
// Isolated test-only store & hooks (strictly inactive outside NODE_ENV=test)
// ----------------------------------------------------------------------------
export interface BillingStoreRecord {
  order_id: string;
  kind: "school_subscription" | "student_fee";
  school_id: string;
  user_id?: string;
  parent_id?: string;
  student_ids?: string[];
  due_ids?: string[];
  plan_slug?: string;
  billing_cycle?: string;
  amount_paise: number;
  convenience_fee_paise?: number;
  gst_paise: number;
  currency: string;
  receipt: string;
  status: "created" | "authorised" | "captured" | "failed";
  payment_id?: string;
  online_order_id?: string;
  receipt_ids?: string[];
  receipt_nos?: string[];
  advance_credit_ids?: string[];
  created_at: string;
}

export interface FeeOrderQuote {
  school_id: string;
  parent_id: string;
  payer_phone?: string;
  student_ids: string[];
  due_ids: string[];
  amount_paise: number;
  convenience_fee_paise: number;
  total_paise: number;
  currency: string;
  payment_group_id?: string;
  gateway: string;
}

export interface RazorpayTestHooks {
  createOrder?: (options: any) => Promise<any>;
  fetchPayment?: (paymentId: string) => Promise<any>;
  ordersStore?: Map<string, BillingStoreRecord>;
  subscriptionsStore?: Map<string, any>;
  feeReceiptsStore?: Map<string, any>;
  webhookEventsStore?: Set<string>;
  validateParentSession?: (sessionToken: string) => { ok: true; schoolId: string; parentId: string } | { ok: false; status: number; error: string };
  feeQuoteResolver?: (sessionToken: string, dueIds: string[]) => Promise<{ ok: true; quote: FeeOrderQuote } | { ok: false; status: number; error: string }>;
}

let activeTestHooks: RazorpayTestHooks | null = null;

export function setRazorpayTestHooks(hooks: RazorpayTestHooks | null) {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("setRazorpayTestHooks is strictly restricted to NODE_ENV=test.");
  }
  activeTestHooks = hooks;
}

function isIsolatedTestMode(): boolean {
  return process.env.NODE_ENV === "test" && process.env.VERCEL !== "1";
}

// Per-order in-flight verification lock to prevent concurrent duplicate processing
const inFlightOrderLocks = new Map<string, Promise<any>>();

async function withOrderLock<T>(orderId: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightOrderLocks.get(orderId);
  const run = (existing ? existing.catch(() => undefined) : Promise.resolve()).then(fn);
  inFlightOrderLocks.set(orderId, run);
  try {
    return await run;
  } finally {
    if (inFlightOrderLocks.get(orderId) === run) {
      inFlightOrderLocks.delete(orderId);
    }
  }
}

function getRazorpayClient(): { razorpay: any; keyId: string; keySecret: string } {
  if (isIsolatedTestMode() && activeTestHooks?.createOrder && activeTestHooks?.fetchPayment) {
    return {
      keyId: process.env.RAZORPAY_KEY_ID || "rzp_test_isolated",
      keySecret: process.env.RAZORPAY_KEY_SECRET || "test_secret_key",
      razorpay: {
        orders: { create: activeTestHooks.createOrder },
        payments: { fetch: activeTestHooks.fetchPayment },
      },
    };
  }

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error("Razorpay credentials missing in server environment.");
  }

  const RazorpayClass = (Razorpay as any).default || Razorpay;
  const razorpay = new RazorpayClass({
    key_id: keyId,
    key_secret: keySecret,
  });

  return { razorpay, keyId, keySecret };
}

function getServiceRoleClient(): SupabaseClient | null {
  const url = process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function canManageSchoolBilling(req: Request): boolean {
  const role = normalizePermissionRole(req.userRole || req.user?.role);
  if (role === "owner" || role === "admin") return true;
  const perms = getRequestPermissions(req);
  return perms.includes("settings.manage") || perms.includes("fees.policy_manage");
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Validates a verified parent_pay_sessions row via its parent_pay_tokens relation.
 */
async function validateParentPaySession(
  sessionToken: string
): Promise<{ ok: true; schoolId: string; parentId: string; sessionId: string } | { ok: false; status: number; error: string }> {
  const token = String(sessionToken || "").trim();
  if (!token) {
    return { ok: false, status: 401, error: "Valid parent payment session token is required." };
  }

  if (isIsolatedTestMode() && activeTestHooks?.validateParentSession) {
    const res = activeTestHooks.validateParentSession(token);
    if ("error" in res) {
      return res;
    }
    return { ok: true, schoolId: res.schoolId, parentId: res.parentId, sessionId: token };
  }

  const dbClient = getServiceRoleClient() || supabase;
  if (!isSupabaseConfigured && !checkIsSupabaseConfigured()) {
    return { ok: false, status: 503, error: "Payment verification database is not configured." };
  }

  const { data: sessionRow, error: sessErr } = await dbClient
    .from("parent_pay_sessions")
    .select("id, verified, session_expires_at, token:parent_pay_tokens!inner(id, school_id, parent_id, expires_at)")
    .eq("session_token", token)
    .maybeSingle();

  const tokenInfo = Array.isArray((sessionRow as any)?.token)
    ? (sessionRow as any).token[0]
    : (sessionRow as any)?.token;

  if (
    sessErr ||
    !sessionRow ||
    !(sessionRow as any).verified ||
    !(sessionRow as any).session_expires_at ||
    new Date((sessionRow as any).session_expires_at).getTime() < Date.now() ||
    !tokenInfo?.school_id ||
    !tokenInfo?.parent_id ||
    (tokenInfo.expires_at && new Date(tokenInfo.expires_at).getTime() < Date.now())
  ) {
    return { ok: false, status: 401, error: "Invalid or expired parent payment session." };
  }

  return {
    ok: true,
    schoolId: String(tokenInfo.school_id),
    parentId: String(tokenInfo.parent_id),
    sessionId: String((sessionRow as any).id),
  };
}

/**
 * Validates parent pay session token and resolves authoritative fee order total from DB.
 */
async function resolveAuthorizedParentFeeOrder(
  sessionToken: string,
  onlineOrderId: string
): Promise<{ ok: true; schoolId: string; amountPaise: number; currency: string; orderId: string } | { ok: false; status: number; error: string }> {
  if (!sessionToken || !onlineOrderId) {
    return { ok: false, status: 401, error: "Authentication or valid parent payment session is required." };
  }

  if (isIsolatedTestMode() && activeTestHooks?.ordersStore) {
    const rec = activeTestHooks.ordersStore.get(onlineOrderId);
    if (!rec || rec.kind !== "student_fee") {
      return { ok: false, status: 403, error: "Invalid parent fee payment order." };
    }
    return {
      ok: true,
      schoolId: rec.school_id,
      amountPaise: rec.amount_paise,
      currency: rec.currency,
      orderId: rec.order_id,
    };
  }

  const sess = await validateParentPaySession(sessionToken);
  if ("error" in sess) {
    return sess;
  }

  const dbClient = getServiceRoleClient();
  if (!dbClient) {
    return { ok: false, status: 503, error: "Server payment reconciliation requires SUPABASE_SERVICE_ROLE_KEY." };
  }

  const { data: feeOrder, error: orderErr } = await dbClient
    .from("online_payment_orders")
    .select("id, school_id, parent_id, amount_paise, convenience_fee_paise, currency, status")
    .or(`id.eq.${onlineOrderId},gateway_order_id.eq.${onlineOrderId}`)
    .eq("school_id", sess.schoolId)
    .maybeSingle();

  if (orderErr || !feeOrder || feeOrder.parent_id !== sess.parentId) {
    return { ok: false, status: 403, error: "Fee payment order not found or unauthorized." };
  }

  if (feeOrder.status !== "created") {
    return { ok: false, status: 400, error: `Fee order is already in '${feeOrder.status}' status.` };
  }

  return {
    ok: true,
    schoolId: feeOrder.school_id,
    amountPaise: Number(feeOrder.amount_paise) + Number(feeOrder.convenience_fee_paise || 0),
    currency: (feeOrder.currency || "INR").toUpperCase(),
    orderId: feeOrder.id,
  };
}

/**
 * Auth gate for /create-order and /verify-payment:
 * - Subscription flows ALWAYS require authenticated school context + billing authority.
 * - Parent student-fee flows require a verified parent_session_token + online_payment_orders record.
 * - Unauthenticated requests are strictly rejected with 401.
 */
async function authenticateOrderOrVerifyRequest(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization || (req.headers.Authorization as string | undefined);
  const parentSessionToken = typeof req.body?.parent_session_token === "string"
    ? req.body.parent_session_token.trim()
    : "";

  // If Bearer token is present (or test school context injected), enforce canonical school context
  if ((authHeader && authHeader.startsWith("Bearer ")) || (isIsolatedTestMode() && ((req as any).schoolId || (req as any).user?.school_id))) {
    return requireSchoolContext(req, res, () => {
      if (!canManageSchoolBilling(req)) {
        return res.status(403).json({
          code: "FORBIDDEN",
          error: "Billing permission required for payment operations.",
        });
      }
      return next();
    });
  }

  // Parent fee checkout flow (non-subscription only)
  const isSubscriptionRequest = Boolean(req.body?.plan_slug);
  if (parentSessionToken && !isSubscriptionRequest) {
    (req as any).parentSessionToken = parentSessionToken;
    return next();
  }

  return res.status(401).json({
    code: "UNAUTHORIZED",
    error: "Authentication required for billing and payment operations.",
  });
}

/**
 * PARENT FEE CHECKOUT STEP 1: Server-side Fee Order Creation
 * Endpoint: POST /api/online-payments/create-order
 * Recomputes due balances & convenience fee strictly on the server via prepare_online_fee_order_quote
 * and persists online_payment_orders via service_role RPC create_verified_online_fee_order.
 */
export async function handleCreateOnlineFeeOrder(req: Request, res: Response): Promise<void> {
  try {
    const parentSessionToken = String(req.body?.parent_session_token || "").trim();
    const rawDueIds = Array.isArray(req.body?.selected_due_ids)
      ? req.body.selected_due_ids.map((id: unknown) => String(id).trim()).filter(Boolean)
      : [];
    const clientSuppliedAmount = req.body?.amount;

    if (!parentSessionToken) {
      res.status(401).json({ success: false, error: "Valid parent_session_token is required." });
      return;
    }

    if (rawDueIds.length === 0) {
      res.status(400).json({ success: false, error: "Please select at least one fee due to proceed." });
      return;
    }

    let clientInfo: { razorpay: any; keyId: string; keySecret: string };
    try {
      clientInfo = getRazorpayClient();
    } catch (credErr: any) {
      res.status(500).json({ success: false, error: credErr.message });
      return;
    }

    const { razorpay, keyId } = clientInfo;

    if (isIsolatedTestMode() && activeTestHooks?.feeQuoteResolver) {
      const quoteRes = await activeTestHooks.feeQuoteResolver(parentSessionToken, rawDueIds);
      if (!quoteRes.ok) {
        const failedQuote = quoteRes as { ok: false; status: number; error: string };
        res.status(failedQuote.status).json({ success: false, error: failedQuote.error });
        return;
      }

      const quote = quoteRes.quote;
      if (clientSuppliedAmount !== undefined && Math.abs(Number(clientSuppliedAmount) - quote.total_paise) > 0) {
        res.status(400).json({
          success: false,
          error: "Tampered or invalid amount. Amount must match server-computed student fee total.",
          serverCalculatedPaise: quote.total_paise,
        });
        return;
      }

      const orderReceipt = `FEE_${Date.now().toString().slice(-10)}`.slice(0, 40);
      const rzpOrder = await razorpay.orders.create({
        amount: quote.total_paise,
        currency: quote.currency || "INR",
        receipt: orderReceipt,
        notes: {
          type: "student_fee",
          school_id: quote.school_id,
          parent_id: quote.parent_id,
          due_count: String(quote.due_ids.length),
        },
      });

      const localOrderId = `fee_ord_${crypto.randomUUID().slice(0, 12)}`;
      if (activeTestHooks.ordersStore) {
        activeTestHooks.ordersStore.set(rzpOrder.id, {
          order_id: rzpOrder.id,
          online_order_id: localOrderId,
          kind: "student_fee",
          school_id: quote.school_id,
          parent_id: quote.parent_id,
          student_ids: quote.student_ids,
          due_ids: quote.due_ids,
          amount_paise: quote.total_paise,
          convenience_fee_paise: quote.convenience_fee_paise,
          gst_paise: 0,
          currency: rzpOrder.currency || "INR",
          receipt: rzpOrder.receipt || orderReceipt,
          status: "created",
          receipt_ids: [],
          advance_credit_ids: [],
          created_at: new Date().toISOString(),
        });
      }

      res.status(200).json({
        success: true,
        order: {
          id: localOrderId,
          school_id: quote.school_id,
          parent_id: quote.parent_id,
          student_ids: quote.student_ids,
          due_ids: quote.due_ids,
          amount_paise: quote.amount_paise,
          convenience_fee_paise: quote.convenience_fee_paise,
          currency: quote.currency || "INR",
          gateway: quote.gateway || "razorpay",
          gateway_order_id: rzpOrder.id,
          status: "created",
        },
        gateway_order_id: rzpOrder.id,
        key_id: keyId,
        amount_paise: quote.amount_paise,
        convenience_fee_paise: quote.convenience_fee_paise,
        total_paise: quote.total_paise,
      });
      return;
    }

    if (!isSupabaseConfigured && !checkIsSupabaseConfigured()) {
      res.status(503).json({ success: false, error: "Payment persistence database is not configured." });
      return;
    }

    const serviceClient = getServiceRoleClient();
    if (!serviceClient) {
      res.status(503).json({
        success: false,
        error: "Server payment order creation requires SUPABASE_SERVICE_ROLE_KEY.",
      });
      return;
    }

    const { data: quoteData, error: quoteErr } = await serviceClient.rpc("prepare_online_fee_order_quote", {
      p_session_token: parentSessionToken,
      p_due_ids: rawDueIds,
    });

    if (quoteErr || !quoteData) {
      const code = quoteErr?.code === "42501" ? 403 : 400;
      res.status(code).json({
        success: false,
        error: quoteErr?.message || "Failed to validate parent session or compute due balances.",
      });
      return;
    }

    const totalGatewayPaise = Number((quoteData as any).total_paise || 0);
    const feePrincipalPaise = Number((quoteData as any).amount_paise || 0);
    const convenienceFeePaise = Number((quoteData as any).convenience_fee_paise || 0);

    if (totalGatewayPaise <= 0 || feePrincipalPaise <= 0) {
      res.status(400).json({ success: false, error: "Selected dues have already been settled." });
      return;
    }

    if (clientSuppliedAmount !== undefined && Math.abs(Number(clientSuppliedAmount) - totalGatewayPaise) > 0) {
      res.status(400).json({
        success: false,
        error: "Tampered or invalid amount. Amount must match server-computed student fee total.",
        serverCalculatedPaise: totalGatewayPaise,
      });
      return;
    }

    const orderReceipt = `FEE_${Date.now().toString().slice(-10)}`.slice(0, 40);
    const rzpOrder = await razorpay.orders.create({
      amount: totalGatewayPaise,
      currency: "INR",
      receipt: orderReceipt,
      notes: {
        type: "student_fee",
        school_id: String((quoteData as any).school_id),
        parent_id: String((quoteData as any).parent_id),
        due_count: String(Array.isArray((quoteData as any).due_ids) ? (quoteData as any).due_ids.length : rawDueIds.length),
      },
    });

    const { data: persistedOrder, error: persistErr } = await serviceClient.rpc("create_verified_online_fee_order", {
      p_school_id: (quoteData as any).school_id,
      p_parent_id: (quoteData as any).parent_id,
      p_student_ids: (quoteData as any).student_ids,
      p_due_ids: (quoteData as any).due_ids,
      p_amount_paise: feePrincipalPaise,
      p_convenience_fee_paise: convenienceFeePaise,
      p_currency: "INR",
      p_gateway: String((quoteData as any).gateway || "razorpay"),
      p_gateway_order_id: rzpOrder.id,
      p_payment_group_id: (quoteData as any).payment_group_id || null,
      p_payer_phone: (quoteData as any).payer_phone || null,
      p_expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    });

    if (persistErr || !persistedOrder) {
      console.error("Failed to persist verified online fee order:", persistErr);
      res.status(500).json({
        success: false,
        error: "Failed to persist online fee order record.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      order: persistedOrder,
      gateway_order_id: rzpOrder.id,
      key_id: (quoteData as any).key_id || keyId,
      amount_paise: feePrincipalPaise,
      convenience_fee_paise: convenienceFeePaise,
      total_paise: totalGatewayPaise,
    });
  } catch (error: any) {
    console.error("Online fee create-order error:", error);
    res.status(error?.statusCode || 500).json({
      success: false,
      error: "Failed to create online fee payment order.",
      details: error?.error?.description || error?.message,
    });
  }
}

/**
 * STEP 1: BACKEND - Create Order
 * Endpoint: POST /api/create-order (and alias /api/razorpay/create-order)
 */
export async function handleCreateOrder(req: Request, res: Response): Promise<void> {
  try {
    const {
      amount,
      currency = "INR",
      receipt,
      notes,
      plan_slug,
      billing_cycle,
    } = req.body || {};

    let clientInfo: { razorpay: any; keyId: string; keySecret: string };
    try {
      clientInfo = getRazorpayClient();
    } catch (credErr: any) {
      res.status(500).json({ error: credErr.message });
      return;
    }

    const { razorpay, keyId } = clientInfo;
    const parentSessionToken = (req as any).parentSessionToken as string | undefined;

    // Mode B: Verified Parent Student Fee Order (never creates a subscription order)
    if (parentSessionToken && !req.schoolId) {
      const onlineOrderId = typeof notes?.order_id === "string" ? notes.order_id.trim() : "";
      const feeAuth = await resolveAuthorizedParentFeeOrder(parentSessionToken, onlineOrderId);
      if ("error" in feeAuth) {
        const failedAuth = feeAuth as { ok: false; status: number; error: string };
        res.status(failedAuth.status).json({ error: failedAuth.error });
        return;
      }
      const authorizedFeeOrder = feeAuth as {
        ok: true;
        schoolId: string;
        amountPaise: number;
        currency: string;
        orderId: string;
      };

      if (amount !== undefined && Math.abs(Number(amount) - authorizedFeeOrder.amountPaise) > 0) {
        res.status(400).json({
          error: "Amount mismatch against server-computed student fee order.",
        });
        return;
      }

      const orderOptions = {
        amount: authorizedFeeOrder.amountPaise,
        currency: authorizedFeeOrder.currency,
        receipt: String(receipt || `fee_${authorizedFeeOrder.orderId.slice(0, 12)}_${Date.now()}`).slice(0, 40),
        notes: {
          type: "student_fee",
          school_id: authorizedFeeOrder.schoolId,
          online_order_id: authorizedFeeOrder.orderId,
        },
      };

      const order = await razorpay.orders.create(orderOptions);

      res.status(200).json({
        order_id: order.id,
        amount: order.amount,
        currency: order.currency,
        key_id: keyId,
        receipt: order.receipt,
        status: order.status,
      });
      return;
    }

    // Mode A: Authenticated School Subscription Order
    const schoolId = req.schoolId;
    const userId = req.user?.id;
    if (!schoolId || !userId) {
      res.status(401).json({ error: "Authenticated school context is required." });
      return;
    }

    if (!plan_slug) {
      res.status(400).json({ error: "plan_slug is required for school subscription orders." });
      return;
    }

    let pricing;
    try {
      pricing = calculateServerSubscriptionPricing(plan_slug, billing_cycle || "monthly");
    } catch (priceErr: any) {
      res.status(400).json({ error: priceErr.message });
      return;
    }

    const finalAmountPaise = pricing.totalPaise;
    const finalCurrency = (currency || "INR").toUpperCase();
    if (finalCurrency !== "INR") {
      res.status(400).json({ error: "Only INR currency is supported for subscription billing." });
      return;
    }

    // Reject client amount tampering
    if (amount !== undefined && Math.abs(Number(amount) - finalAmountPaise) > 0) {
      res.status(400).json({
        error: "Tampered or invalid amount. Amount must match server-calculated plan pricing.",
        serverCalculatedPaise: finalAmountPaise,
      });
      return;
    }

    const orderReceipt = String(receipt || `sub_${schoolId.slice(0, 8)}_${Date.now()}`).slice(0, 40);
    const orderNotes: Record<string, string> = {
      type: "school_subscription",
      school_id: schoolId,
      plan_slug: pricing.planSlug,
      billing_cycle: pricing.billingCycle,
      user_id: userId,
    };

    const order = await razorpay.orders.create({
      amount: finalAmountPaise,
      currency: finalCurrency,
      receipt: orderReceipt,
      notes: orderNotes,
    });

    // Persist authoritative order in PostgreSQL (or isolated test store in NODE_ENV=test)
    if (isIsolatedTestMode() && activeTestHooks?.ordersStore) {
      activeTestHooks.ordersStore.set(order.id, {
        order_id: order.id,
        kind: "school_subscription",
        school_id: schoolId,
        user_id: userId,
        plan_slug: pricing.planSlug,
        billing_cycle: pricing.billingCycle,
        amount_paise: finalAmountPaise,
        gst_paise: pricing.gstPaise,
        currency: order.currency,
        receipt: order.receipt,
        status: "created",
        created_at: new Date().toISOString(),
      });
    } else if (isSupabaseConfigured || checkIsSupabaseConfigured()) {
      const dbClient = req.supabaseClient || getServiceRoleClient();
      if (!dbClient) {
        res.status(503).json({ error: "Database client unavailable to persist payment order." });
        return;
      }

      const { error: dbErr } = await dbClient.rpc("create_school_subscription_order", {
        p_school_id: schoolId,
        p_plan_slug: pricing.planSlug,
        p_billing_cycle: pricing.billingCycle,
        p_amount_paise: finalAmountPaise,
        p_gst_paise: pricing.gstPaise,
        p_currency: order.currency,
        p_gateway_order_id: order.id,
        p_receipt: order.receipt,
        p_notes: orderNotes,
      });

      if (dbErr) {
        console.error("Failed to persist subscription order:", dbErr);
        res.status(500).json({ error: "Failed to persist payment order record." });
        return;
      }
    } else {
      res.status(503).json({ error: "Payment persistence database is not configured." });
      return;
    }

    res.status(200).json({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: keyId,
      receipt: order.receipt,
      status: order.status,
      plan_slug: pricing.planSlug,
      billing_cycle: pricing.billingCycle,
    });
  } catch (error: any) {
    console.error("Razorpay create-order error:", error);

    if (error?.statusCode === 401 || (error?.error?.code === "BAD_REQUEST_ERROR" && error?.error?.description?.includes("authenticate"))) {
      res.status(401).json({
        error: "Razorpay authentication failed. Verify Razorpay API credentials.",
      });
      return;
    }

    const status = error?.statusCode || 500;
    res.status(status).json({
      error: "Failed to create Razorpay order.",
    });
  }
}

/**
 * STEP 3: BACKEND - Verify Payment Signature & Activate Subscription
 * Endpoint: POST /api/verify-payment (and alias /api/razorpay/verify-payment)
 */
export async function handleVerifyPayment(req: Request, res: Response): Promise<void> {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      order_id,
      payment_id,
      signature,
    } = req.body || {};

    const effectiveOrderId = String(razorpay_order_id || order_id || "").trim();
    const effectivePaymentId = String(razorpay_payment_id || payment_id || "").trim();
    const effectiveSignature = String(razorpay_signature || signature || "").trim();

    if (!effectiveOrderId || !effectivePaymentId || !effectiveSignature) {
      res.status(400).json({
        success: false,
        verified: false,
        error: "Missing required verification fields. Expected razorpay_order_id, razorpay_payment_id, and razorpay_signature.",
      });
      return;
    }

    let rzpClientInfo: { razorpay: any; keyId: string; keySecret: string };
    try {
      rzpClientInfo = getRazorpayClient();
    } catch (credErr: any) {
      res.status(500).json({ success: false, verified: false, error: credErr.message });
      return;
    }

    // 1. Validate HMAC-SHA256(order_id + "|" + payment_id, keySecret)
    const payload = `${effectiveOrderId}|${effectivePaymentId}`;
    const generatedSignature = crypto
      .createHmac("sha256", rzpClientInfo.keySecret)
      .update(payload)
      .digest("hex");

    if (!timingSafeHexEqual(generatedSignature, effectiveSignature)) {
      res.status(400).json({
        success: false,
        verified: false,
        error: "Payment verification failed: Signature mismatch.",
      });
      return;
    }

    // 2. Independently fetch payment from Razorpay API — FAIL CLOSED if unreachable or invalid
    let rzpPayment: any;
    try {
      rzpPayment = await rzpClientInfo.razorpay.payments.fetch(effectivePaymentId);
    } catch (fetchErr: any) {
      console.error("Razorpay payment fetch failed:", fetchErr?.message || fetchErr);
      res.status(502).json({
        success: false,
        verified: false,
        error: "Unable to independently verify payment status with Razorpay gateway.",
      });
      return;
    }

    if (!rzpPayment || rzpPayment.order_id !== effectiveOrderId) {
      res.status(400).json({
        success: false,
        verified: false,
        error: "Payment order mismatch: payment does not belong to the requested order.",
      });
      return;
    }

    const paymentStatus = String(rzpPayment.status || "").toLowerCase();
    if (paymentStatus !== "captured") {
      const isAuthorizedPendingCapture = paymentStatus === "authorized" || paymentStatus === "authorised";
      if (isAuthorizedPendingCapture && isIsolatedTestMode() && activeTestHooks?.ordersStore) {
        const storedOrder = activeTestHooks.ordersStore.get(effectiveOrderId);
        if (storedOrder && storedOrder.status === "created") {
          storedOrder.status = "authorised";
          storedOrder.payment_id = effectivePaymentId;
        }
      }
      res.status(isAuthorizedPendingCapture ? 409 : 400).json({
        success: false,
        verified: false,
        pending_capture: isAuthorizedPendingCapture,
        payment_status: rzpPayment.status,
        error: isAuthorizedPendingCapture
          ? "Payment is authorized by bank but not yet captured. Entitlement activates only after payment capture completes."
          : `Payment is not in captured status (current status: ${rzpPayment.status}).`,
      });
      return;
    }

    // Mode B: Parent Student Fee verification & authoritative reconciliation (no subscription activation)
    const parentSessionToken = (req as any).parentSessionToken as string | undefined;
    if (parentSessionToken && !req.schoolId) {
      const feeResult = await withOrderLock(effectiveOrderId, async () => {
        if (isIsolatedTestMode() && activeTestHooks?.ordersStore) {
          const sessCheck = await validateParentPaySession(parentSessionToken);
          if ("error" in sessCheck && activeTestHooks.validateParentSession) {
            return { status: sessCheck.status, body: { success: false, verified: false, error: sessCheck.error } };
          }

          const storedOrder = activeTestHooks.ordersStore.get(effectiveOrderId);
          if (!storedOrder || storedOrder.kind !== "student_fee") {
            return { status: 404, body: { success: false, verified: false, error: "Student fee order record not found." } };
          }
          if (sessCheck.ok && (storedOrder.school_id !== sessCheck.schoolId || (storedOrder.parent_id && storedOrder.parent_id !== sessCheck.parentId))) {
            return { status: 403, body: { success: false, verified: false, error: "Cross-tenant or cross-parent fee verification denied." } };
          }
          if (Number(rzpPayment.amount) !== storedOrder.amount_paise || String(rzpPayment.currency || "INR").toUpperCase() !== storedOrder.currency) {
            return { status: 400, body: { success: false, verified: false, error: "Fee payment amount or currency mismatch." } };
          }

          if (storedOrder.status === "captured") {
            return {
              status: 200,
              body: {
                success: true,
                verified: true,
                already_processed: true,
                order_id: effectiveOrderId,
                payment_id: effectivePaymentId,
                payment_status: rzpPayment.status,
                receipt_ids: storedOrder.receipt_ids || [],
                receipt_nos: storedOrder.receipt_nos || [],
                advance_credit_ids: storedOrder.advance_credit_ids || [],
              },
            };
          }

          const receiptId = `rcpt_${crypto.randomUUID().slice(0, 12)}`;
          const receiptNo = `MZ-2025-2026-${String((activeTestHooks.feeReceiptsStore?.size || 0) + 1).padStart(4, "0")}`;
          storedOrder.status = "captured";
          storedOrder.payment_id = effectivePaymentId;
          storedOrder.receipt_ids = [receiptId];
          storedOrder.receipt_nos = [receiptNo];

          if (activeTestHooks.feeReceiptsStore) {
            activeTestHooks.feeReceiptsStore.set(effectiveOrderId, {
              receipt_id: receiptId,
              receipt_no: receiptNo,
              order_id: effectiveOrderId,
              payment_id: effectivePaymentId,
              school_id: storedOrder.school_id,
              parent_id: storedOrder.parent_id,
              amount_paise: storedOrder.amount_paise,
              source: "online",
            });
          }

          return {
            status: 200,
            body: {
              success: true,
              verified: true,
              already_processed: false,
              order_id: effectiveOrderId,
              payment_id: effectivePaymentId,
              payment_status: rzpPayment.status,
              receipt_ids: storedOrder.receipt_ids,
              receipt_nos: storedOrder.receipt_nos,
              advance_credit_ids: storedOrder.advance_credit_ids || [],
            },
          };
        }

        const sess = await validateParentPaySession(parentSessionToken);
        if ("error" in sess) {
          return { status: sess.status, body: { success: false, verified: false, error: sess.error } };
        }

        const serviceClient = getServiceRoleClient();
        if (!serviceClient) {
          return { status: 503, body: { success: false, verified: false, error: "Server fee reconciliation requires SUPABASE_SERVICE_ROLE_KEY." } };
        }

        const { data: ownedOrder, error: ownedErr } = await serviceClient
          .from("online_payment_orders")
          .select("id, school_id, parent_id")
          .eq("gateway_order_id", effectiveOrderId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (ownedErr || !ownedOrder) {
          return { status: 404, body: { success: false, verified: false, error: "Student fee order record not found." } };
        }

        if (ownedOrder.school_id !== sess.schoolId || ownedOrder.parent_id !== sess.parentId) {
          return { status: 403, body: { success: false, verified: false, error: "Cross-tenant or cross-parent fee verification denied." } };
        }

        const { data: reconciliation, error: recErr } = await serviceClient.rpc("reconcile_online_fee_payment", {
          p_gateway_order_id: effectiveOrderId,
          p_gateway_payment_id: effectivePaymentId,
          p_gateway_signature: effectiveSignature,
          p_verified_amount_paise: Number(rzpPayment.amount),
          p_verified_currency: String(rzpPayment.currency || "INR").toUpperCase(),
          p_payment_method: String(rzpPayment.method || "online"),
          p_verified_status: paymentStatus,
        });

        if (recErr) {
          const errCode = recErr.code === "42501" ? 403 : recErr.code === "P0002" ? 404 : 400;
          return {
            status: errCode,
            body: {
              success: false,
              verified: false,
              error: recErr.message || "Failed to reconcile student fee payment.",
            },
          };
        }

        return {
          status: 200,
          body: {
            success: true,
            verified: true,
            already_processed: Boolean((reconciliation as any)?.already_processed),
            order_id: effectiveOrderId,
            payment_id: effectivePaymentId,
            payment_status: rzpPayment.status,
            receipt_ids: (reconciliation as any)?.receipt_ids || [],
            receipt_nos: (reconciliation as any)?.receipt_nos || [],
            advance_credit_ids: (reconciliation as any)?.advance_credit_ids || [],
            reconciliation,
          },
        };
      });

      res.status(feeResult.status).json(feeResult.body);
      return;
    }

    // Mode A: Subscription verification & activation under per-order concurrency lock
    const schoolId = req.schoolId;
    if (!schoolId) {
      res.status(401).json({ success: false, verified: false, error: "Authenticated school context required." });
      return;
    }

    const result = await withOrderLock(effectiveOrderId, async () => {
      if (isIsolatedTestMode() && activeTestHooks?.ordersStore) {
        const storedOrder = activeTestHooks.ordersStore.get(effectiveOrderId);
        if (!storedOrder) {
          return { status: 404, body: { success: false, verified: false, error: "Order record not found." } };
        }
        if (storedOrder.school_id !== schoolId) {
          return { status: 403, body: { success: false, verified: false, error: "Cross-tenant order verification denied." } };
        }
        if (Number(rzpPayment.amount) !== storedOrder.amount_paise || String(rzpPayment.currency || "INR").toUpperCase() !== storedOrder.currency) {
          return { status: 400, body: { success: false, verified: false, error: "Payment amount or currency mismatch." } };
        }

        if (storedOrder.status === "captured") {
          return {
            status: 200,
            body: {
              success: true,
              verified: true,
              already_processed: true,
              message: "Payment already verified and subscription is active.",
              order_id: effectiveOrderId,
              payment_id: effectivePaymentId,
              school_id: storedOrder.school_id,
              plan_slug: storedOrder.plan_slug,
              billing_cycle: storedOrder.billing_cycle,
              subscription_status: "active",
            },
          };
        }

        storedOrder.status = "captured";
        storedOrder.payment_id = effectivePaymentId;

        if (activeTestHooks.subscriptionsStore) {
          activeTestHooks.subscriptionsStore.set(storedOrder.school_id, {
            school_id: storedOrder.school_id,
            plan_slug: storedOrder.plan_slug,
            billing_cycle: storedOrder.billing_cycle,
            status: "active",
            payment_status: "paid",
            amount_paise: storedOrder.amount_paise,
            payment_id: effectivePaymentId,
            activation_count: (activeTestHooks.subscriptionsStore.get(storedOrder.school_id)?.activation_count || 0) + 1,
          });
        }

        return {
          status: 200,
          body: {
            success: true,
            verified: true,
            already_processed: false,
            message: "Payment verified successfully and subscription activated.",
            order_id: effectiveOrderId,
            payment_id: effectivePaymentId,
            school_id: storedOrder.school_id,
            plan_slug: storedOrder.plan_slug,
            billing_cycle: storedOrder.billing_cycle,
            subscription_status: "active",
          },
        };
      }

      if (!isSupabaseConfigured && !checkIsSupabaseConfigured()) {
        return { status: 503, body: { success: false, verified: false, error: "Billing database is not configured." } };
      }

      const dbClient = req.supabaseClient;
      if (!dbClient) {
        return { status: 401, body: { success: false, verified: false, error: "Authenticated database client required." } };
      }

      const { data: activation, error: rpcErr } = await dbClient.rpc("verify_and_activate_school_subscription", {
        p_school_id: schoolId,
        p_gateway_order_id: effectiveOrderId,
        p_gateway_payment_id: effectivePaymentId,
        p_gateway_signature: effectiveSignature,
        p_verified_amount_paise: Number(rzpPayment.amount),
        p_verified_currency: String(rzpPayment.currency || "INR").toUpperCase(),
        p_payment_method: String(rzpPayment.method || "card"),
        p_verified_status: paymentStatus,
      });

      if (rpcErr) {
        const errCode = rpcErr.code === "42501" ? 403 : rpcErr.code === "P0002" ? 404 : 400;
        return {
          status: errCode,
          body: {
            success: false,
            verified: false,
            error: rpcErr.message || "Failed to verify and activate subscription.",
          },
        };
      }

      return {
        status: 200,
        body: {
          success: true,
          verified: true,
          already_processed: Boolean((activation as any)?.already_processed),
          message: (activation as any)?.already_processed
            ? "Payment already verified and subscription is active."
            : "Payment verified successfully and subscription activated.",
          order_id: effectiveOrderId,
          payment_id: effectivePaymentId,
          school_id: schoolId,
          plan_slug: (activation as any)?.plan_slug,
          billing_cycle: (activation as any)?.billing_cycle,
          subscription_status: "active",
          subscription: activation,
        },
      };
    });

    res.status(result.status).json(result.body);
  } catch (error: any) {
    console.error("Razorpay verify-payment error:", error);
    res.status(500).json({
      success: false,
      verified: false,
      error: "Internal error during payment verification.",
    });
  }
}

/**
 * Webhook Endpoint: POST /api/razorpay/webhook
 * Must receive unparsed raw Buffer bytes (via express.raw) so HMAC-SHA256 matches Razorpay's exact signature.
 */
export async function handleWebhook(req: Request, res: Response): Promise<void> {
  try {
    const webhookSignature = String(req.headers["x-razorpay-signature"] || "").trim();
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();

    if (!webhookSecret) {
      res.status(500).json({ error: "RAZORPAY_WEBHOOK_SECRET is not configured on the server." });
      return;
    }

    if (!webhookSignature) {
      res.status(400).json({ error: "Missing x-razorpay-signature header." });
      return;
    }

    // Strictly require raw bytes (Buffer, string, or captured rawBody) — NEVER re-serialize req.body
    let rawBodyBuf: Buffer;
    if (Buffer.isBuffer(req.body)) {
      rawBodyBuf = req.body;
    } else if (typeof req.body === "string") {
      rawBodyBuf = Buffer.from(req.body, "utf8");
    } else if (Buffer.isBuffer((req as any).rawBody)) {
      rawBodyBuf = (req as any).rawBody;
    } else {
      res.status(400).json({ error: "Raw request body is required for webhook signature verification." });
      return;
    }

    const expectedSig = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBodyBuf)
      .digest("hex");

    if (!timingSafeHexEqual(expectedSig, webhookSignature)) {
      res.status(400).json({ error: "Invalid webhook signature." });
      return;
    }

    let payload: any;
    try {
      payload = JSON.parse(rawBodyBuf.toString("utf8"));
    } catch {
      res.status(400).json({ error: "Invalid JSON webhook payload." });
      return;
    }

    const eventType = String(payload?.event || "").trim();
    const paymentEntity = payload?.payload?.payment?.entity;
    const orderEntity = payload?.payload?.order?.entity;
    const gatewayOrderId = String(paymentEntity?.order_id || orderEntity?.id || "").trim();
    const gatewayPaymentId = String(paymentEntity?.id || "").trim();
    const headerEventId = String(req.headers["x-razorpay-event-id"] || "").trim();
    const eventId =
      headerEventId ||
      crypto
        .createHash("sha256")
        .update(`${eventType}:${gatewayOrderId}:${gatewayPaymentId}:${payload?.created_at || ""}`)
        .digest("hex");

    if (isIsolatedTestMode() && activeTestHooks?.webhookEventsStore) {
      if (activeTestHooks.webhookEventsStore.has(eventId)) {
        res.status(200).json({ status: "ok", duplicate: true, event_id: eventId });
        return;
      }
      activeTestHooks.webhookEventsStore.add(eventId);

      if (gatewayOrderId && activeTestHooks.ordersStore?.has(gatewayOrderId)) {
        const rec = activeTestHooks.ordersStore.get(gatewayOrderId)!;
        if (eventType === "payment.captured" || eventType === "order.paid") {
          if (paymentEntity?.amount && Number(paymentEntity.amount) !== rec.amount_paise) {
            res.status(400).json({ error: "Webhook amount mismatch." });
            return;
          }
          if (rec.status !== "captured") {
            rec.status = "captured";
            rec.payment_id = gatewayPaymentId;
            if (rec.kind === "student_fee") {
              if (!rec.receipt_ids || rec.receipt_ids.length === 0) {
                const receiptId = `rcpt_${crypto.randomUUID().slice(0, 12)}`;
                const receiptNo = `MZ-2025-2026-${String((activeTestHooks.feeReceiptsStore?.size || 0) + 1).padStart(4, "0")}`;
                rec.receipt_ids = [receiptId];
                rec.receipt_nos = [receiptNo];
                if (activeTestHooks.feeReceiptsStore) {
                  activeTestHooks.feeReceiptsStore.set(gatewayOrderId, {
                    receipt_id: receiptId,
                    receipt_no: receiptNo,
                    order_id: gatewayOrderId,
                    payment_id: gatewayPaymentId,
                    school_id: rec.school_id,
                    parent_id: rec.parent_id,
                    amount_paise: rec.amount_paise,
                    source: "online",
                  });
                }
              }
            } else if (activeTestHooks.subscriptionsStore) {
              activeTestHooks.subscriptionsStore.set(rec.school_id, {
                school_id: rec.school_id,
                plan_slug: rec.plan_slug,
                billing_cycle: rec.billing_cycle,
                status: "active",
                payment_status: "paid",
                amount_paise: rec.amount_paise,
                payment_id: gatewayPaymentId,
                activation_count: (activeTestHooks.subscriptionsStore.get(rec.school_id)?.activation_count || 0) + 1,
              });
            }
          }
        } else if (eventType === "payment.failed" && rec.status === "created") {
          rec.status = "failed";
        }
      }

      res.status(200).json({ status: "ok", duplicate: false, event_id: eventId });
      return;
    }

    const serviceClient = getServiceRoleClient();
    if (!serviceClient) {
      res.status(503).json({
        error: "Server billing persistence is unconfigured (missing SUPABASE_SERVICE_ROLE_KEY).",
      });
      return;
    }

    const { data: rpcData, error: rpcErr } = await serviceClient.rpc("process_razorpay_webhook_event", {
      p_event_id: eventId,
      p_event_type: eventType,
      p_gateway_order_id: gatewayOrderId || null,
      p_gateway_payment_id: gatewayPaymentId || null,
      p_amount_paise: paymentEntity?.amount ? Number(paymentEntity.amount) : null,
      p_currency: paymentEntity?.currency ? String(paymentEntity.currency).toUpperCase() : null,
      p_payment_method: paymentEntity?.method ? String(paymentEntity.method) : null,
      p_error_description: paymentEntity?.error_description ? String(paymentEntity.error_description) : null,
      p_payload: payload,
    });

    if (rpcErr) {
      console.error("Webhook persistence error:", rpcErr);
      res.status(500).json({ error: "Failed to persist webhook event." });
      return;
    }

    res.status(200).json(rpcData || { status: "ok" });
  } catch (err: any) {
    console.error("Webhook processing error:", err);
    res.status(500).json({ error: "Internal error processing webhook." });
  }
}

// Mount raw body parser specifically for Razorpay webhook
razorpayWebhookRouter.post(
  "/api/razorpay/webhook",
  express.raw({ type: "application/json", limit: "2mb" }),
  handleWebhook
);

// Protected Order & Verification endpoints
razorpayRouter.post("/api/create-order", authenticateOrderOrVerifyRequest, handleCreateOrder);
razorpayRouter.post("/api/verify-payment", authenticateOrderOrVerifyRequest, handleVerifyPayment);
razorpayRouter.post("/api/online-payments/create-order", handleCreateOnlineFeeOrder);
razorpayRouter.post("/api/razorpay/create-order", authenticateOrderOrVerifyRequest, handleCreateOrder);
razorpayRouter.post("/api/razorpay/verify-payment", authenticateOrderOrVerifyRequest, handleVerifyPayment);
razorpayRouter.post("/api/razorpay/webhook", handleWebhook);
