# Phase I-0: Payment & Subscription Security Report (`ISS-003`)

## 1. Vulnerabilities Identified & Resolved

| Vulnerability | Pre-I-0 State | Phase I-0 Remediation |
|---|---|---|
| Unauthenticated payment endpoints | `/api/create-order` and `/api/verify-payment` lacked authentication and school authorization. | Subscriptions (`Mode A`) enforce `requireSchoolContext` + `canManageSchoolBilling` (`owner`/`admin` or `settings.manage`/`fees.policy_manage`); Fee checkout (`Mode B`) validates `x-parent-session-token` (`parent_pay_sessions`) + DB `online_payment_orders`. |
| Client-supplied payment amount tampering | Route trusted client `amount` (`₹1` Pro plan attack). | Server derives authoritative plan price + 18% GST from canonical plan pricing (`Basic`: `99900`, `Pro`: `179900` paise + GST) and rejects tampered client amounts with `400`. |
| In-memory `localOrdersRegistry` & broken `.upsert` | Orders lived in Node process memory (`localOrdersRegistry`) and `.upsert(..., { onConflict: "school_id" })` targeted a non-unique column. | Removed `localOrdersRegistry` from non-test runtimes; backed order creation, capture verification, and webhook fulfillment by transactional PostgreSQL RPCs locking the latest `school_subscriptions` row (`ORDER BY created_at DESC FOR UPDATE`). |
| Missing provider fetch & concurrency guard | Signature verification did not verify `payments.fetch()` status/amount with Razorpay API or guard concurrent verify calls. | Enforced `razorpay.payments.fetch()` status (`captured`/`authorized`) and exact paise match; failed closed `502` on provider errors; added `withOrderLock` in-process serialization + DB `FOR UPDATE` row locking. |
| Missing webhook endpoint & raw-body verification | No server webhook route existed for asynchronous Razorpay capture events. | Added `razorpayWebhookRouter` mounted **before** `express.json()` with `express.raw({ type: "application/json", limit: "2mb" })`, validating `x-razorpay-signature` via `crypto.timingSafeEqual` over raw `Buffer` bytes using `RAZORPAY_WEBHOOK_SECRET`. |
| Post-payment client overwrite | `src/pages/onboarding/Subscription.tsx` called `selectSchoolPlan(..., 'trialing')` even after paid `pro` verification. | Guarded onboarding UI so paid verification uses server-activated state directly (`active`), calling `selectSchoolPlan` only for uncharged `trialing` plans. |

---

## 2. Idempotency & Out-of-Order Event Handling

- `razorpay_webhook_events` (`20261207040000`) records `event_id` uniquely so duplicate Razorpay deliveries return cleanly without duplicate subscription extensions or payment rows.
- Verified in `tests/test-phase-i0-security-hardening.ts` (Group D3 — 13/13 checks passing offline):
  - Tampered `₹1` order rejected (`400`)
  - Provider fetch outage fails closed (`502`) without subscription activation
  - Provider amount mismatch rejected without activation
  - Concurrent `verify-payment` calls activate exactly once
  - Cross-tenant verification (`School B` claiming `School A` order) rejected (`403`)
  - Raw-body HMAC verified with non-canonical JSON whitespace
  - Duplicate webhook event causes zero duplicate activations
  - Out-of-order `payment.failed` webhook does not downgrade an already captured order
