# Stage H — Vercel Preview Validation & Deployment Readiness Report

## 1. Local & Serverless Express Verification (`ISS-004`)

- **Vercel `/api/(.*)` Path Preservation Defect Found & Fixed:**
  - In `vercel.json:184`, `"source": "/api/(.*)", "destination": "/api"` risked passing stripped `/api` paths (`req.url`) inside Vercel's `@vercel/node` wrapper depending on rewrite routing.
  - Updated `vercel.json` to `"destination": "/api?__vercel_path=$1"` and implemented `normalizeServerlessRequestUrl()` in [api/index.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/api/index.ts), which reconstructs `/api/<subpath>?<originalQuery>` while stripping `__vercel_path`, and preserves direct `/api/<subpath>` requests cleanly.
- **Verified Local Serverless & Standalone Results:**
  - `getServerlessApp()` initializes Express without opening a listening port (`PASS`).
  - `/api/health` returns `{ status: "ok", timestamp }` (`200`), zero secrets (`PASS`).
  - Rewritten `/api?__vercel_path=health` routes to Express `/api/health` (`200`, `PASS`).
  - Unknown `/api/*` (both direct and rewritten `/api?__vercel_path=nonexistent/path`) returns `404` JSON `{ code: "NOT_FOUND" }` instead of SPA HTML (`PASS`).
  - Protected `/api/hr/overview` returns `401` when unauthenticated (`PASS`).
  - `npm run build` produces `dist/` (12 prerendered routes, `404.html`, `app-shell.html`, `sitemap.xml`) + `dist/server.cjs` (`PASS`).
  - `tests/test-technical-seo.ts` boots compiled `dist/server.cjs` (`NODE_ENV=production` with test `APP_MASTER_KEY`) and verifies `200` public HTML, `301` www->apex canonical redirect, `404`, `X-Robots-Tag`, and subdomain separation (`PASS`).

---

## 2. Vercel Plan Function Limits Inspection (`Stage H2`)

- `vercel.json` declares `"functions": { "api/index.ts": { "maxDuration": 30 } }`.
- Current Vercel documentation confirms Fluid Compute provides up to 300s default/max function duration across plans (including Hobby), whereas legacy non-Fluid Hobby deployments cap serverless functions at 10s–60s. Verify Fluid Compute is enabled on the target Vercel project before deploying `maxDuration: 30` (or keep heavy batch jobs below 10s–30s).
- `*.vercel.app` headers include `"X-Robots-Tag": "noindex, nofollow"`, preventing preview indexing.

---

## 3. Approval Package Required Before Creating Vercel Preview (`Stage H3` — `APPROVAL REQUIRED`)

No preview deployment was created and no remote branch was pushed. Explicit owner approval is required with the following isolated target specification:

| Field | Proposed Preview Target |
|---|---|
| **Intended Vercel Project** | Dedicated non-production / preview project linked to MyZkool repo |
| **Deployment Environment** | Vercel `Preview` (isolated from `Production`) |
| **Intended Branch** | `verify/phase-i0-validation` |
| **Target Database Identity** | Dedicated non-production **staging Supabase project** *(strictly excluding `nzphjfsgtkbvfrevduek`)* |
| **Payment Mode** | **Razorpay Test Mode** (`rzp_test_*` credentials only) |
| **Required Preview Environment Variable Names** | `NODE_ENV=production`, `APP_MASTER_KEY`, `OTP_SALT`, `ANALYTICS_HASH_SECRET`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `VITE_RAZORPAY_KEY_ID`, `VITE_PUBLIC_DOMAIN` (preview domain). Confirm `MYZKOOL_ENABLE_TEST_TOKENS` is **UNSET**. |
| **Expected Costs** | Free tier if staging Supabase & Vercel Hobby/Preview quotas remain within free limits (confirm before provisioning). |
| **Production Isolation Guarantee** | Production domains (`myzkool.in`, `www.myzkool.in`), production database `nzphjfsgtkbvfrevduek`, live Razorpay keys, and `Production` env vars remain completely untouched and uninherited. |

Preview smoke tests (`Stage H4`) and serverless cold-start/concurrency probes (`Stage H5`) remain **BLOCKED / APPROVAL REQUIRED** until preview deployment approval is granted.
