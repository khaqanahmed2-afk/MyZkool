/**
 * Razorpay Standard Web Checkout Service (Frontend)
 *
 * Implements the official 3-step checkout workflow:
 * 1. Calls backend /api/create-order to create order_id (with amount in paise >= 100)
 * 2. Opens official Razorpay Standard Web Checkout Modal
 * 3. On success, sends { razorpay_order_id, razorpay_payment_id, razorpay_signature } to backend /api/verify-payment
 */

import { supabase, isSupabaseConfigured } from "../lib/supabase";

export interface CreateOrderRequest {
  amount: number; // in paise (e.g. 10000 = ₹100.00)
  currency?: string; // defaults to "INR"
  receipt?: string;
  notes?: Record<string, string>;
  parent_session_token?: string;
}

export interface CreateOrderResponse {
  order_id: string;
  amount: number;
  currency: string;
  id?: string;
  receipt?: string;
  status?: string;
  error?: string;
  details?: string;
}

export interface VerifyPaymentRequest {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
  parent_session_token?: string;
}

export interface VerifyPaymentResponse {
  success: boolean;
  verified?: boolean;
  already_processed?: boolean;
  message?: string;
  order_id?: string;
  payment_id?: string;
  payment_status?: string;
  receipt_ids?: string[];
  receipt_nos?: string[];
  advance_credit_ids?: string[];
  error?: string;
  details?: string;
}

export interface RazorpayCheckoutOptions {
  amount: number; // in paise
  currency?: string;
  receipt?: string;
  name?: string;
  description?: string;
  notes?: Record<string, string>;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  themeColor?: string;
  parentSessionToken?: string;
  onSuccess?: (verifyResult: VerifyPaymentResponse, paymentData: VerifyPaymentRequest) => void;
  onError?: (errorMessage: string, rawError?: any) => void;
  onDismiss?: () => void;
}

// Global Razorpay declaration for window object
declare global {
  interface Window {
    Razorpay: any;
  }
}

/**
 * Ensures Razorpay Checkout script (https://checkout.razorpay.com/v1/checkout.js) is loaded.
 */
export function loadRazorpayCheckoutScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(false);
      return;
    }

    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existingScript) {
      existingScript.addEventListener("load", () => resolve(true));
      existingScript.addEventListener("error", () => resolve(false));
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

/**
 * Resilient API POST helper with fallback for dev ports (e.g. Vite on 5173 -> backend on 3000)
 * and safe error parsing that never crashes with 'Unexpected end of JSON input'.
 */
async function postApiJson<T>(endpoint: string, payload: any): Promise<T> {
  let authHeader: string | undefined;
  if (isSupabaseConfigured) {
    try {
      const { data } = await supabase.auth.getSession();
      if (data?.session?.access_token) {
        authHeader = `Bearer ${data.session.access_token}`;
      }
    } catch {
      // Non-fatal for parent session token flows
    }
  }

  const tryFetch = async (url: string) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (authHeader) {
      headers.Authorization = authHeader;
    }
    return fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
  };

  let res: Response | null = null;
  let lastErr: any = null;

  try {
    res = await tryFetch(endpoint);
  } catch (netErr: any) {
    lastErr = netErr;
    res = null;
  }

  // If primary attempt failed, returned 404, or returned 405 (typical when hitting standalone Vite without proxy),
  // retry against port 3000 if running in a browser on a different port or localhost.
  if (!res || res.status === 404 || res.status === 405) {
    if (typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") && window.location.port !== "3000") {
      try {
        const fallbackUrl = `http://localhost:3000${endpoint}`;
        const fallbackRes = await tryFetch(fallbackUrl);
        if (fallbackRes.ok) {
          res = fallbackRes;
        } else if (!res) {
          res = fallbackRes;
        }
      } catch {
        // keep original response or error
      }
    }
  }

  if (!res) {
    throw new Error(lastErr?.message || "Failed to connect to API server. Please check your network connection.");
  }

  const rawText = await res.text().catch(() => "");
  let jsonBody: any = null;
  if (rawText && rawText.trim().length > 0) {
    try {
      jsonBody = JSON.parse(rawText);
    } catch {
      // Non-JSON response (e.g. HTML 404 or empty 405)
    }
  }

  if (!res.ok) {
    if (res.status === 405) {
      throw new Error(
        "Payment gateway endpoint returned HTTP 405 (Method Not Allowed). Please ensure the backend server is running on http://localhost:3000, or proceed using the 14-Day Free Trial."
      );
    }
    if (res.status === 404) {
      throw new Error(
        "Payment endpoint not found (HTTP 404). Please ensure the backend server is running on http://localhost:3000."
      );
    }
    const errMsg =
      jsonBody?.error ||
      jsonBody?.details ||
      jsonBody?.message ||
      `Request failed with status ${res.status}`;
    throw new Error(errMsg);
  }

  if (!jsonBody) {
    throw new Error("Empty response received from payment server.");
  }

  return jsonBody as T;
}

/**
 * Step 1: Call Backend to Create Order
 */
export async function createOrder(
  data: CreateOrderRequest
): Promise<CreateOrderResponse> {
  return postApiJson<CreateOrderResponse>("/api/create-order", data);
}

/**
 * Step 3: Call Backend to Verify Payment Signature
 */
export async function verifyPayment(
  data: VerifyPaymentRequest
): Promise<VerifyPaymentResponse> {
  return postApiJson<VerifyPaymentResponse>("/api/verify-payment", data);
}

/**
 * Step 2: Open Razorpay Checkout Modal
 * Coordinates Step 1 (create order), modal display, and Step 3 (verify signature)
 */
export async function initiateRazorpayCheckout(
  options: RazorpayCheckoutOptions
): Promise<void> {
  const isScriptLoaded = await loadRazorpayCheckoutScript();
  if (!isScriptLoaded || !window.Razorpay) {
    const errorMsg = "Unable to load Razorpay Checkout SDK. Please check your internet connection.";
    options.onError?.(errorMsg);
    throw new Error(errorMsg);
  }

  // 1. Create order on backend (server also returns configured public Razorpay key_id)
  let orderData: CreateOrderResponse & { key_id?: string };
  try {
    orderData = await createOrder({
      amount: options.amount,
      currency: options.currency || "INR",
      receipt: options.receipt,
      notes: options.notes,
      parent_session_token: options.parentSessionToken,
    });
  } catch (err: any) {
    const msg = err.message || "Failed to create order on server.";
    options.onError?.(msg, err);
    return;
  }

  const keyId = orderData.key_id || import.meta.env.VITE_RAZORPAY_KEY_ID || "";
  if (!keyId) {
    const errorMsg = "Razorpay public Key ID is not configured in environment or server response.";
    options.onError?.(errorMsg);
    throw new Error(errorMsg);
  }

  // 2. Open Razorpay modal
  const rzpConfig = {
    key: keyId,
    amount: orderData.amount,
    currency: orderData.currency || "INR",
    name: options.name || "MyZkool School ERP",
    description: options.description || "Fee Payment",
    order_id: orderData.order_id,
    prefill: options.prefill || {},
    notes: options.notes || {},
    theme: {
      color: options.themeColor || "#2158E0",
    },
    handler: async (response: {
      razorpay_payment_id: string;
      razorpay_order_id: string;
      razorpay_signature: string;
    }) => {
      try {
        // 3. Verify signature on backend
        const verificationResult = await verifyPayment({
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
          parent_session_token: options.parentSessionToken,
        });

        if (verificationResult.success) {
          options.onSuccess?.(verificationResult, response);
        } else {
          options.onError?.(
            verificationResult.error || "Payment signature verification failed.",
            verificationResult
          );
        }
      } catch (verifyErr: any) {
        options.onError?.(
          verifyErr.message || "Failed to verify payment with server.",
          verifyErr
        );
      }
    },
    modal: {
      ondismiss: () => {
        options.onDismiss?.();
      },
      escape: true,
      backdropclose: false,
    },
  };

  const razorpayInstance = new window.Razorpay(rzpConfig);

  // Listen to payment.failed event
  razorpayInstance.on("payment.failed", (response: any) => {
    const reason =
      response?.error?.description ||
      response?.error?.reason ||
      "Payment failed. Please try a different card, UPI or bank.";
    options.onError?.(reason, response?.error);
  });

  razorpayInstance.open();
}

export interface SubscriptionCheckoutOptions {
  schoolId: string;
  schoolName: string;
  planSlug: string;
  planName: string;
  billingCycle: string;
  userEmail?: string;
  userPhone?: string;
  userName?: string;
  onSuccess: (verifyResult: VerifyPaymentResponse, paymentData: VerifyPaymentRequest) => void;
  onError: (errorMessage: string, rawError?: any) => void;
  onDismiss?: () => void;
}

/**
 * Dedicated helper for School Onboarding Subscription Payment via Razorpay Standard Checkout
 */
export async function initiateSubscriptionCheckout(
  options: SubscriptionCheckoutOptions
): Promise<void> {
  const isScriptLoaded = await loadRazorpayCheckoutScript();
  if (!isScriptLoaded || !window.Razorpay) {
    const errorMsg = "Unable to load Razorpay Checkout SDK. Please check your internet connection.";
    options.onError(errorMsg);
    throw new Error(errorMsg);
  }

  // 1. Create order on server using trusted server-side pricing
  let orderData: any;
  try {
    orderData = await postApiJson("/api/create-order", {
      school_id: options.schoolId,
      plan_slug: options.planSlug,
      billing_cycle: options.billingCycle,
    });
  } catch (err: any) {
    options.onError(err.message || "Failed to initialize subscription order on server.", err);
    return;
  }

  const keyId = orderData.key_id || import.meta.env.VITE_RAZORPAY_KEY_ID || "";
  if (!keyId) {
    const errorMsg = "Razorpay public Key ID is not configured in environment or server response.";
    options.onError(errorMsg);
    throw new Error(errorMsg);
  }

  // 2. Open official Razorpay modal
  const rzpConfig = {
    key: keyId,
    amount: orderData.amount,
    currency: orderData.currency || "INR",
    name: "MyZkool School ERP",
    description: `${options.planName} Plan (${options.billingCycle}) - ${options.schoolName}`,
    order_id: orderData.order_id,
    prefill: {
      email: options.userEmail || "",
      contact: options.userPhone || "",
      name: options.userName || "",
    },
    notes: {
      school_id: options.schoolId,
      plan_slug: options.planSlug,
      billing_cycle: options.billingCycle,
    },
    theme: {
      color: "#2158E0",
    },
    handler: async (response: {
      razorpay_payment_id: string;
      razorpay_order_id: string;
      razorpay_signature: string;
    }) => {
      try {
        // 3. Verify signature and activate subscription on backend
        const verifyData: any = await postApiJson("/api/verify-payment", {
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
          school_id: options.schoolId,
          plan_slug: options.planSlug,
          billing_cycle: options.billingCycle,
        });

        if (!verifyData.success) {
          options.onError(
            verifyData.error || "Payment signature verification failed.",
            verifyData
          );
          return;
        }

        options.onSuccess(verifyData, response);
      } catch (verifyErr: any) {
        options.onError(
          verifyErr.message || "Failed to verify subscription payment with server.",
          verifyErr
        );
      }
    },
    modal: {
      ondismiss: () => {
        options.onDismiss?.();
      },
      escape: true,
      backdropclose: false,
    },
  };

  const razorpayInstance = new window.Razorpay(rzpConfig);

  razorpayInstance.on("payment.failed", (response: any) => {
    const reason =
      response?.error?.description ||
      response?.error?.reason ||
      "Subscription payment failed. Please try a different card, UPI or NetBanking.";
    options.onError(reason, response?.error);
  });

  razorpayInstance.open();
}

export interface VerifiedFeeCheckoutOptions {
  parentSessionToken: string;
  selectedDueIds: string[];
  schoolId: string;
  schoolName?: string;
  description?: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  themeColor?: string;
  onSuccess: (verifyResult: VerifyPaymentResponse & { total_paise?: number }, paymentData: VerifyPaymentRequest) => void;
  onError: (errorMessage: string, rawError?: any) => void;
  onDismiss?: () => void;
}

/**
 * Authoritative Parent Online Fee Checkout Flow:
 * 1. Server computes dues + convenience fee via POST /api/online-payments/create-order
 *    and creates the gateway order + online_payment_orders row via service_role RPC.
 * 2. Opens Razorpay Standard Web Checkout modal.
 * 3. Server verifies HMAC + fetches payment status='captured' + calls collect_fees
 *    via POST /api/verify-payment -> reconcile_online_fee_payment (zero client DB writes).
 */
export async function initiateVerifiedFeeCheckout(
  options: VerifiedFeeCheckoutOptions
): Promise<void> {
  const isScriptLoaded = await loadRazorpayCheckoutScript();
  if (!isScriptLoaded || !window.Razorpay) {
    const errorMsg = "Unable to load Razorpay Checkout SDK. Please check your internet connection.";
    options.onError(errorMsg);
    throw new Error(errorMsg);
  }

  let orderData: any;
  try {
    orderData = await postApiJson("/api/online-payments/create-order", {
      parent_session_token: options.parentSessionToken,
      selected_due_ids: options.selectedDueIds,
    });
  } catch (err: any) {
    options.onError(err?.message || "Failed to initialize verified fee order on server.", err);
    return;
  }

  if (!orderData?.success || !orderData?.gateway_order_id) {
    options.onError(orderData?.error || "Server fee order creation failed.", orderData);
    return;
  }

  const keyId = orderData.key_id || import.meta.env.VITE_RAZORPAY_KEY_ID || "";
  if (!keyId) {
    const errorMsg = "Razorpay public Key ID is not configured in environment or server response.";
    options.onError(errorMsg);
    throw new Error(errorMsg);
  }

  const totalPaise = Number(orderData.total_paise || 0);

  const rzpConfig = {
    key: keyId,
    amount: totalPaise,
    currency: orderData.order?.currency || "INR",
    name: options.schoolName || "MyZkool School ERP",
    description: options.description || `School Fee Payment (${options.selectedDueIds.length} dues)`,
    order_id: orderData.gateway_order_id,
    prefill: options.prefill || {},
    notes: {
      school_id: options.schoolId,
      order_id: orderData.order?.id || "",
    },
    theme: {
      color: options.themeColor || "#2158E0",
    },
    handler: async (response: {
      razorpay_payment_id: string;
      razorpay_order_id: string;
      razorpay_signature: string;
    }) => {
      try {
        const verificationResult = await verifyPayment({
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
          parent_session_token: options.parentSessionToken,
        });

        if (verificationResult.success && verificationResult.verified) {
          options.onSuccess({ ...verificationResult, total_paise: totalPaise }, response);
        } else {
          options.onError(
            verificationResult.error || "Payment verification and receipt generation failed.",
            verificationResult
          );
        }
      } catch (verifyErr: any) {
        options.onError(
          verifyErr?.message || "Failed to verify fee payment with server.",
          verifyErr
        );
      }
    },
    modal: {
      ondismiss: () => {
        options.onDismiss?.();
      },
      escape: true,
      backdropclose: false,
    },
  };

  const razorpayInstance = new window.Razorpay(rzpConfig);
  razorpayInstance.on("payment.failed", (response: any) => {
    const reason =
      response?.error?.description ||
      response?.error?.reason ||
      "Payment failed. Please try a different card, UPI or bank.";
    options.onError(reason, response?.error);
  });

  razorpayInstance.open();
}

