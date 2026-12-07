# Phase I-0: Deployment Architecture (`ISS-004`)

## 1. Modular Monolith Runtime Split

Phase I-0 decouples Express application construction (`src/apiApp.ts`) from HTTP server binding (`server.ts`) so the same modular monolith API runs identically on:
1. **Vercel Serverless Functions (`api/index.ts`):** Lazy-initializes `getServerlessApp()` calling `createApiApp()` with zero `app.listen()` socket binding.
2. **Standalone Node / Local Development (`server.ts` -> `dist/server.cjs`):** Mounts `createApiApp()` and handles Vite middleware (dev) or static pre-rendered HTML, tenant custom-domain/subdomain HTML rewriting, and 301 canonical host redirects (`www.myzkool.in` -> `myzkool.in`).

---

## 2. Express Middleware & Webhook Ordering (`src/apiApp.ts`)

1. Startup guard `assertProductionEncryptionConfig()` checks `APP_MASTER_KEY` before registering API traffic in non-test environments.
2. `razorpayWebhookRouter` mounts at `/api/razorpay/webhook` **prior to** `express.json()` so `express.raw({ type: "application/json", limit: "2mb" })` preserves exact unparsed `Buffer` bytes required for HMAC-SHA256 verification.
3. Standard JSON parser (`express.json({ limit: "2mb" })`), cookie/header parsers, health probe (`GET /api/health` returning minimal status JSON without leaking environment secrets), feature API routers (`/api/schools`, `/api/students`, `/api/hr`, `/api/deletion`, `/api/master-admin`, Razorpay routes), and API-scoped 404 JSON fallback (`app.use("/api", ...)` preventing HTML fallbacks on unknown `/api/*` paths) + centralized `errorHandler`.

---

## 3. Vercel Routing & Function Configuration (`vercel.json`)

- Configured serverless runtime in `vercel.json`:
  - `functions["api/index.ts"]` with `maxDuration` / `memory` settings for Express API execution.
  - Added `/api/(.*)` -> `/api` rewrite ahead of frontend clean-URL / `/app-shell` SPA rewrites so API traffic never falls through to `/app-shell` HTML.
- Note: Verified locally via `tests/test-phase-i0-security-hardening.ts` (Group D7: 6/6) and `tests/test-technical-seo.ts` (live compiled `dist/server.cjs`). Live Vercel deployment was **not** executed per Phase I-0 boundary rules.
