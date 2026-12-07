# Stage 6 — Infrastructure, Deployment & Scalability Audit

**Generated:** 2026-12-06  
**Strict Labeling:** Runtime benchmarks and Supabase/Vercel account telemetry are **BLOCKED** (requires cloud dashboard / staging load tests). Every scaling number below is explicitly marked **ESTIMATE** with explicit assumptions, while repo config observations are **CONFIRMED / MEASURED**.

---

## 1. Current Deployment & Infrastructure Config (**CONFIRMED**)

- **Frontend Hosting & CDN (`vercel.json`):**
  - Static Vite build + 12 pre-rendered SEO marketing HTML routes (`scripts/prerender-public.mjs`, `npm run build` -> `dist/`).
  - Canonical domain redirects (`308` permanent) from `www.myzkool.in` and `my-zkool.vercel.app` -> `https://myzkool.in` (`vercel.json:4-48`).
  - Long-lived immutable asset caching (`max-age=31536000, immutable` on `/assets/*.js|css`, `vercel.json:52-59`), `noindex` headers on `/api/*`, `/admin/*`, `/master-admin/*`, `*.vercel.app` (`vercel.json:118-161`).
  - **Critical Gap (`vercel.json:179` + missing `api/` dir):** No Vercel serverless entrypoint exists for Express (`dist/server.cjs`), and `vercel.json` excludes `/api/` from rewrites. Unless an external Node origin proxies `/api/*`, production API calls fail on Vercel static hosting.
- **Database & Storage (Supabase):**
  - Project initialized via `supabase/migrations/*.sql` (`82` SQL files), no `supabase/config.toml` checked into repo (`NO_SUPABASE_CONFIG_TOML` check).
  - Connections use `@supabase/supabase-js` HTTP/PostgREST client (`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`, `src/lib/supabase.ts:13-14`) — meaning Supabase PgBouncer/PostgREST pools DB connections behind REST calls rather than raw `pg` sockets in Express.
  - Per-request `createClient` allocation in Express (`src/middleware/auth.ts:43-57`) instantiates lightweight HTTP wrappers without keeping open TCP DB sockets, though high concurrency increases TLS handshake / `auth.getUser(token)` roundtrips (`src/middleware/auth.ts:118`).
  - Storage quotas enforced softly in application logic (`schools.storage_limit_bytes` default 50GB `001`/500MB fallback in `storageService.ts:56`; 5MB object cap on `school-assets` & `school-private-assets`).
- **CI/CD & Observability:**
  - `.github/workflows/ci.yml`: Runs on push/PR to `main` (`npm ci`, `npm run lint`, `python scripts/run_all_tests.py`, `npm run build`). Notice `npm run lint` (`tsc --noEmit`) **currently fails with 46 errors** (`MEASURED`).
  - `.github/workflows/react-doctor.yml`: Advisory health scan.
  - **Zero production telemetry/APM:** No Sentry, OpenTelemetry, Pino/Winston structured log aggregation, or external uptime alerting configured in `server.ts` / `package.json`.
  - **Backups / PITR:** No automated DB backup verification or disaster recovery runbook in CI (`scripts/create_backup.cjs` is manual/ad-hoc; live Supabase PITR tier is **BLOCKED / NOT VERIFIED**).

---

## 2. Bottlenecks Under Multi-Tenant Growth (**CONFIRMED** Code Patterns -> **ESTIMATE** Thresholds)

1. **`auth.getUser(token)` Per Express Request (`src/middleware/auth.ts:118`):** Every authenticated `/api/*` call hits Supabase Auth over HTTP to validate the JWT, followed by up to 3 membership queries (`resolveVerifiedAuthorizedSchools` in `schoolAuthorization.ts`) instead of local stateless JWKS verification + short-TTL membership cache.
2. **Global `Sidebar.tsx:267` `30s` Polling:** Every open admin browser tab issues DB polling every `30s` regardless of tab visibility.
3. **`adminDashboardService.ts:157-200` + `studentService.ts` Read Amplification:** Dashboard triggers 12+ parallel Supabase queries per mount; `FeeStructuresPage.tsx:281-343` triggers N+1 queries per structure; `FeeDashboard.tsx` fires un-debounced searches + double mount fetches.
4. **Sequential Edge/SQL Loops (`admitStudentTransactional`, `executeAcademicPromotion`, `generateMonthlyPayrollRun`):** Unbounded loops risk Express request timeouts or Vercel 10s–60s serverless function limits if schools exceed ~200+ records in a batch.
5. **In-Memory Node State (`localOrdersRegistry`, `memoryAuditLogs`, `checkEnquiryRateLimit`, `precompressedCache`):** Breaks consistency if scaled beyond 1 Node instance or deployed on serverless functions.

---

## 3. Capacity Estimates Across School Tiers (**ESTIMATE** — Explicit Assumptions)

### Explicit Workload Assumptions (Indian K-12 Multi-Tenant SaaS Baseline)
- **Average school size:** `800` enrolled students, `45` staff, `~850` parents/guardians.
- **Peak concurrency (8:00 AM–10:30 AM IST attendance/fee window):** `~3%` of active ecosystem concurrent -> `~25` concurrent users/school (`1–2` admins + `10–15` teachers marking attendance + `8–10` parents/clerks).
- **Request rate:** `~0.5 req/s` average per active school during school hours (`~1.5 req/s` burst during attendance/fee peak); after Stage 2 fixes remove 30s sidebar polling & N+1 loops, drops ~40% (**ESTIMATE**).
- **Storage per school:** `~400 MB` structured DB + docs/photos initially (`~1.2 GB/year` growth with student/staff PDFs, photos, attendance/fee ledgers).

| Scale Tier | Schools | Est. Students | Est. Peak Concurrent Users (**EST.**) | Est. Peak API/PostgREST Req/s (**EST.**) | Est. Yearly Storage (**EST.**) | Current Architecture Fit & Required Bottleneck Fixes (**ESTIMATE / RECOMMENDATION**) |
|---|---|---|---|---|---|---|
| **10 Schools** | 10 | ~8,000 | ~250 | ~15 req/s | ~12 GB | **Single Express Node + Supabase Pro suffices**, provided P0 Vercel `/api/*` hosting gap is fixed and `localOrdersRegistry` moved to Postgres. |
| **50 Schools** | 50 | ~40,000 | ~1,250 | ~75 req/s | ~60 GB | **Supabase Pro OK if N+1 fixed:** Must remove `Sidebar` 30s polling, add composite `(school_id, ...)` indexes, and cache JWT/school memberships (`30s` TTL or JWKS verification) so `auth.getUser` does not throttle Auth API. |
| **100 Schools** | 100 | ~80,000 | ~2,500 | ~150 req/s | ~120 GB | **Transition Point:** Supabase egress/storage exceeds base Pro included quota (`100 GB` storage/egress -> move bulk files/ID photos to **Cloudflare R2** with zero-egress signed URLs). Batch operations (`Promotion`, `Payroll`, `Bulk Import`) must move into single Postgres RPCs or background job queues. |
| **500 Schools** | 500 | ~400,000 | ~12,500 | ~750 req/s | ~600 GB | **Stateless Scaling Mandatory:** Multi-instance Express/Serverless behind load balancer (eliminate ALL in-memory maps: rate limits -> Upstash/Redis or Postgres, audit/cache -> DB/Redis); add **TanStack Query** client caching; partition high-volume ledger/attendance tables or move read-heavy reports to read replica; R2 mandatory for cost control. |
| **1,000 Schools** | 1,000 | ~800,000 | ~25,000 | ~1,500 req/s | ~1.2 TB | **Enterprise Compute + Partitioning:** Dedicated Postgres compute (`>= 4–8 vCPU`, Supavisor transaction pooling tuned), range partitioning on `attendance` & `fee_ledger` by `school_id` / `academic_year_id`, async queue (`pgmq` / BullMQ) for bulk WhatsApp reminders, report PDFs, payroll, and yearly promotions, plus CDN + R2 storage. |

---

## 4. Infrastructure & Database Checks Marked BLOCKED

- Live Postgres `pg_stat_statements` top slow queries, live table row counts, dead-tuple bloat, active index hit ratios, live Vercel function logs, and live Supabase plan limits/PITR retention are **BLOCKED** pending explicit non-production/staging access confirmation.
