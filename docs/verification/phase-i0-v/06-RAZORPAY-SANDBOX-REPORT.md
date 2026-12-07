# Stage E — Razorpay Sandbox & Billing Verification Report

## 1. Sandbox Execution Status

- **External Razorpay Test Mode Checkout & Live Webhook Delivery:** **BLOCKED** (local Express server + mocked Razorpay SDK calls verified offline; live Razorpay API & Vercel webhook URL delivery require staging deployment + explicit approval).
- **Real Financial Transactions:** **ZERO** executed.

---

## 2. Payment State Correctness Verification (`Stage E3`)

- **Defect Discovered During Phase I-0.V:** `src/routes/razorpayRoutes.ts:579` previously allowed `"authorized"` payments (`["captured", "authorized"]`) to activate paid subscriptions (`status = "active"`, `payment_status = "paid"`) and return `verified: true` on student fee checkout.
- **Corrective Fix Applied:**
  1. `handleVerifyPayment` now strictly requires `rzpPayment.status.toLowerCase() === "captured"` for both Mode A (school subscriptions) and Mode B (parent fee payments).
  2. When Razorpay returns `authorized` / `authorised`, the endpoint returns HTTP `409` (`{ success: false, verified: false, pending_capture: true, payment_status: "authorized" }`), does **not** invoke activation, and leaves entitlement dormant until capture completes via webhook `payment.captured` / `order.paid` or re-verification after capture.
  3. Corrective migration `20261207050000` enforces `p_verified_status = 'captured'` at the PostgreSQL RPC boundary (`verify_and_activate_school_subscription`).
- **Automated Regression Evidence (Mock Razorpay SDK in D8):** Uncaptured `authorized` verification returned `409`, `verified: false`, `pending_capture: true`, with zero subscription activation (`PASS`).

---

## 3. Pricing & 18% GST Consistency Audit (`Stage E4`)

Cross-checked pricing definitions across [pricing.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/utils/pricing.ts), [subscription.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/types/subscription.ts), [004_subscriptions.sql](file:///d:/Users/KhaqanLife/Desktop/MyZkool/supabase/migrations/004_subscriptions.sql), and [razorpayRoutes.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/routes/razorpayRoutes.ts):

| Plan | Cycle | Subtotal (Tax-Exclusive) | Discount | 18% GST | Total Payable (`paise`) | Consistent Across UI / DB Seed / Server? |
|---|---|---|---|---|---|---|
| **Basic** | Monthly | ₹999 | 0% | ₹179.82 | ₹1,178.82 (`117882`) | **Yes** |
| **Basic** | 6 Months | ₹5,694 | 5% | ₹1,024.92 | ₹6,718.92 (`671892`) | **Yes** |
| **Basic** | Yearly | ₹10,789 | 10% | ₹1,942.02 | ₹12,731.02 (`1273102`) | **Yes** |
| **Pro** | Monthly | ₹1,799 | 0% | ₹323.82 | ₹2,122.82 (`212282`) | **Yes** |
| **Pro** | 6 Months | ₹10,254 | 5% | ₹1,845.72 | ₹12,099.72 (`1209972`) | **Yes** |
| **Pro** | Yearly | ₹19,429 | 10% | ₹3,497.22 | ₹22,926.22 (`2292622`) | **Yes** |

*(Both `Subscription.tsx` onboarding UI and `calculateServerSubscriptionPricing()` add 18% GST on top of base tax-exclusive plan rates, matching `004_subscriptions.sql` seed data and `gst_rate = 18.00` schema defaults. Also removed the stale hardcoded `"rzp_test_ToShb8lw8bsnC2"` fallback from `razorpayService.ts`.)*

---

## 4. Persistence, Concurrency & Active-Subscription Invariant (`Stage E5` & `E6`)

- **Defect Discovered & Fixed (`20261207050000`):** `school_subscriptions` previously had no unique active constraint per `school_id`. Added `pg_advisory_xact_lock(hashtext('sub:' || school_id))` + partial unique index `idx_school_subscriptions_one_active_per_school` (`WHERE status = 'active'`) after non-destructive superseding deduplication (`status = 'cancelled'`) so multi-instance serverless workers cannot create duplicate active subscriptions.
- **Offline Mock Verification (D3 — 13/13 PASS):** Tampered `₹1` rejected `400`, invalid signature rejected `400`, provider timeout fails closed `502`, provider amount mismatch rejected, concurrent verify requests activate once, cross-tenant verify rejected `403`, raw-body non-canonical JSON webhook HMAC verified, duplicate webhook idempotent, out-of-order `payment.failed` ignored after capture.
- **Note on Parent Fee Reconciliation (Mode B):** `ParentPayPage.tsx` still calls `finaliseOnlineOrderCapture` client-side (`onlinePaymentService.ts` — scheduled in Phase I-2 / M-4); server verification endpoints strictly prevent unauthenticated or uncaptured payment claims.
