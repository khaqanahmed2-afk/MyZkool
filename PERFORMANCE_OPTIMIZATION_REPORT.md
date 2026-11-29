# MyZkool — Production Performance Optimization & Lighthouse Audit Report

**Date:** 29 November 2026  
**Target Environment:** MyZkool Production Build (`dist/server.cjs`, Vite 6.4.3, React 19, Tailwind CSS v4)  
**Measurement Tool:** Lighthouse `13.6.0` (3 Desktop runs & 3 Mobile runs before and after optimizations against production `dist/server.cjs`)

---

## 1. Executive Summary

By isolating and eliminating critical-path dependency leaks, HTTP compression gaps, micro-chunk waterfalls, spinner-induced render delays, oversized legacy images, and main-thread offscreen layout overhead, public landing page performance improved as follows:

| Metric | Prompt Baseline (Prod) | Local Prod Baseline (Median of 3) | Final Optimized (Median of 3) | Target | Status |
|---|---:|---:|---:|---:|---|
| **Desktop Performance Score** | 43 / 100 | 74 / 100 | **100 / 100** | 95–100 | Achieved |
| **Desktop FCP** | 432 ms | 428 ms | **255 ms** | < 800 ms | Achieved |
| **Desktop Speed Index (SI)** | 1,876 ms | 1,123 ms | **362 ms** | < 1,200 ms | Achieved |
| **Desktop LCP** | 5,596 ms | 1,599 ms | **586 ms** | < 1,200 ms | Achieved |
| **Desktop TBT** | 2,107 ms | 472 ms | **0 ms** | < 100 ms | Achieved |
| **Desktop CLS** | 0.00 | 0.000 | **0.001** | 0.00–0.01 | Achieved |
| **Mobile Performance Score** | Not measured | 51 / 100 | **99 / 100** | 90+ | Achieved |
| **Mobile FCP** | Not measured | 1,822 ms | **909 ms** | < 1,800 ms | Achieved |
| **Mobile Speed Index (SI)** | Not measured | 2,856 ms | **909 ms** | — | Achieved |
| **Mobile LCP** | Not measured | 7,911 ms | **909 ms** | — | Achieved |
| **Mobile TBT** | Not measured | 1,151 ms | **100 ms** | — | Achieved |
| **Mobile CLS** | Not measured | 0.000 | **0.002** | 0.00–0.01 | Achieved |

---

## 2. Identified Root Causes & Bottlenecks

1. **Critical-Path Dependency Leak (`@supabase/supabase-js` & Admin Services on `/`):**
   - `src/App.tsx` imported a pure hostname helper (`getSubdomainFromHost`) directly from `src/services/websiteService.ts` (2,239 lines), which imported `schoolService.ts` and `src/lib/supabase.ts`.
   - `src/components/sections/Pricing.tsx` imported pure math/formatting helpers (`calculatePlanPricing`, `formatINR`) from `src/services/subscriptionService.ts`, also pulling `supabase.ts` and `schoolService.ts`.
   - **Impact:** Vite injected `<link rel="modulepreload" href="/assets/vendor-supabase-*.js">` (`227.03 kB` raw, `185.3 kB` wasted on `/`) plus `useLandingModals`/`websiteService`/`subscriptionService` directly onto the critical path, triggering a `78 ms` main-thread long task on mobile for code never executed on the landing page.

2. **Single Global Icon Chunk (`vendor-icons` `77.15 kB`) & Micro-Chunk Waterfall:**
   - `vite.config.ts` forced every `lucide-react` import across all ~80 admin, master-admin, fee, transport, and public routes into a single `vendor-icons` bundle (`77.15 kB`) eagerly preloaded by `index.html`.
   - Even after removing `vendor-icons`, cross-chunk shared icons initially exploded into ~45 separate `0.6–0.8 kB` HTTP requests on simulated mobile 4G (`150 ms` RTT queueing). Setting `experimentalMinChunkSize: 20000` consolidated landing icons cleanly.

3. **Uncompressed Production Server Assets & Missing Caching Headers (`server.ts` & No `vercel.json`):**
   - `server.ts` served `express.static(distPath)` with no Brotli/Gzip compression (`transferSize === resourceSize`: `222 kB` JS, `218 kB` React, `211 kB` CSS) and no immutable asset caching headers. On simulated slow 4G mobile, transferring ~1 MB uncompressed assets pushed script execution past `6.2 s` and LCP to `7,911 ms`.
   - No `vercel.json` existed to enforce immutable caching on hashed Vite assets (`/assets/*.js`, `/assets/*.css`), image cache lifetimes, or `no-store` on `/api/*`.

4. **Spinner Roundtrip Delaying Hero LCP (`App.tsx` + Below-the-Fold Contention):**
   - `LandingPage` was wrapped in `React.lazy(...)`, forcing a 2-step JS waterfall (`index.js` → `<PageLoading />` spinner `"Loading..."` → `LandingPage.js` → `h1#hero-headline` & Hero image) and causing `1,455 ms` `elementRenderDelay` on mobile `<h1>` LCP.
   - `Footer.tsx`, `ContactSection.tsx`, and `DemoModal.tsx` imported `BUSINESS_LEGAL_INFO` from `src/data/legalPolicies.ts` (`34.8 kB`), dragging 941 lines of full legal document text into the landing bundle.
   - `DashboardPreview.tsx` used `loading="eager"` on `principal-overview.webp` (`68 kB`), competing with the Hero LCP image.
   - `index.html` loaded the `Caveat` Google Font stylesheet everywhere even though `Caveat` is used only in `/login`.

5. **Main-Thread Layout Cost & Multiple `IntersectionObserver` Instances:**
   - Synchronous initial mounting and eager layout calculation across 13 full-page sections produced `905 ms` `Style & Layout` work on mobile (`324 ms` on desktop).
   - `Reveal.tsx` created a separate `IntersectionObserver` instance per wrapped section instead of sharing one observer.

6. **Duplicate Oversized Legacy Images (`3.9 MB`):**
   - `AuthLayout.tsx`, `AboutPage.tsx`, and `DashboardWelcomeBanner.tsx` still referenced unoptimized `/hero-laptop.png` (`1.62 MB`), `/myzkoolp.png` (`1.40 MB`), `/dashboard-school-hero.jpg` (`766 kB`), and unreferenced `Khaqan Ahmad.jpg` / `Aqsa Ibrahim.jpg`.

---

## 3. Modified & Created Files

### Created
- [src/utils/subdomain.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/utils/subdomain.ts) — Dependency-free `getSubdomainFromHost` extracted from `websiteService.ts`.
- [src/utils/pricing.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/utils/pricing.ts) — Dependency-free `calculatePlanPricing`, `formatINR`, and `formatINRCents` extracted from `subscriptionService.ts`.
- [src/data/businessInfo.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/data/businessInfo.ts) — Lightweight `BUSINESS_LEGAL_INFO` constants separated from full legal policy text.
- [src/components/sections/LandingBelowFold.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/components/sections/LandingBelowFold.tsx) — Consolidated lazy chunk for sections below `TrustStrip`, wrapped in `.below-fold-section` (`content-visibility: auto`).
- [vercel.json](file:///d:/Users/KhaqanLife/Desktop/MyZkool/vercel.json) — Immutable asset cache headers (`/assets/*.js|css`), image caching, security headers, API `no-store`, and SPA rewrites.
- Optimized Media Variants:
  - `public/assets/landing/myzkool-hero-480w.avif` (`10.7 KB`), `myzkool-hero-720w.avif` (`18.7 KB`), `myzkool-hero.avif` (`37.4 KB`)
  - `public/assets/landing/myzkool-hero-480w.webp` (`14.8 KB`), `myzkool-hero-720w.webp` (`25.0 KB`)
  - `public/dashboard-school-hero.webp` (converted from `766 KB` JPG)
  - Removed duplicate unoptimized `public/hero-laptop.png`, `public/myzkoolp.png`, `public/dashboard-school-hero.jpg`, `public/Khaqan Ahmad.jpg`, `public/Aqsa Ibrahim.jpg`.

### Modified
- [vite.config.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/vite.config.ts) — Removed forced `vendor-icons` manual chunk; added `experimentalMinChunkSize: 20000`.
- [src/App.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/App.tsx) — Switched `getSubdomainFromHost` import to `./utils/subdomain` and statically imported lightweight `LandingPage` shell to eliminate initial spinner roundtrip on `/`.
- [src/pages/LandingPage.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/pages/LandingPage.tsx) — Eagerly renders `Navbar`, `Hero`, and `TrustStrip`; code-splits below-the-fold sections into `LandingBelowFold`.
- [src/components/sections/Hero.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/components/sections/Hero.tsx) & [src/assets/index.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/assets/index.ts) — Responsive `<picture>` with `AVIF` + `WebP` `480w`/`720w`/`1024w` variants and `fetchPriority="high"`.
- [index.html](file:///d:/Users/KhaqanLife/Desktop/MyZkool/index.html) — Updated Hero preload to responsive `AVIF` (`imageSrcSet`, `fetchpriority="high"`) and removed unused `Caveat` font from landing requests.
- [src/pages/auth/Login.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/pages/auth/Login.tsx) — Lazy-loads `Caveat` Google Font only when `/login` mounts.
- [src/components/sections/DashboardPreview.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/components/sections/DashboardPreview.tsx) — Changed tab screenshot to `loading="lazy"` so below-the-fold previews do not compete with Hero LCP.
- [src/components/sections/Pricing.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/components/sections/Pricing.tsx) — Imports pure pricing helpers from `../../utils/pricing`.
- [src/services/websiteService.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/services/websiteService.ts), [src/services/subscriptionService.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/services/subscriptionService.ts), [src/data/legalPolicies.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/data/legalPolicies.ts), [src/components/layout/Footer.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/components/layout/Footer.tsx), [src/components/sections/ContactSection.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/components/sections/ContactSection.tsx), [src/components/ui/DemoModal.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/components/ui/DemoModal.tsx) — Decoupled pure utilities/business constants with full re-exports preserved.
- [src/components/common/Reveal.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/components/common/Reveal.tsx) — Consolidated into a single shared `IntersectionObserver` honoring `prefers-reduced-motion`.
- [src/styles/globals.css](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/styles/globals.css) — Added `.below-fold-section` (`content-visibility: auto; contain-intrinsic-size: auto 640px`).
- [src/components/layout/Navbar.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/components/layout/Navbar.tsx) — Removed expensive sticky header `backdrop-blur-md`.
- [src/components/admin/dashboard/DashboardWelcomeBanner.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/components/admin/dashboard/DashboardWelcomeBanner.tsx), [src/components/auth/AuthLayout.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/components/auth/AuthLayout.tsx), [src/pages/AboutPage.tsx](file:///d:/Users/KhaqanLife/Desktop/MyZkool/src/pages/AboutPage.tsx) — Migrated remaining PNG/JPG image references to WebP.
- [server.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/server.ts) — Added pre-compressed Brotli/Gzip static response cache and `Cache-Control` headers (`immutable` for `/assets/*.js|css`, `no-cache` for HTML, never caching `/api/*`).

---

## 4. Before & After Bundle & Network Transfer Comparison

| Resource / Group | Before (Raw / Transfer) | After (Raw / Transfer via Brotli) | Improvement |
|---|---:|---:|---|
| **`vendor-supabase` on `/`** | 221.7 kB / 222.0 kB | **0 kB (Not loaded on `/`)** | **100% eliminated** |
| **`vendor-icons` on `/`** | 75.3 kB / 75.6 kB | **0 kB global icon chunk** | **100% eliminated** |
| **`legalPolicies` on `/`** | 34.8 kB (`legalPolicies` in Landing) | **0 kB (`businessInfo.ts` inlined)** | **100% eliminated** |
| **`LandingPage` + Entry JS** | 157.3 kB / 157.6 kB (`index` + `Landing` + `useLandingModals`) | **75.4 kB / 21.2 kB** (`index` entry) + **74.4 kB / 15.1 kB** (`LandingBelowFold`) | **77% transfer reduction** |
| **CSS (`index.css`)** | 211.1 kB / 211.4 kB | **206.6 kB / 24.8 kB** | **88% transfer reduction** |
| **`vendor-react`** | 218.0 kB / 218.3 kB | **218.0 kB / 64.5 kB** | **70% transfer reduction** |
| **Hero LCP Image** | 66.4 kB (`myzkool-hero.webp`) | **18.6 kB (`myzkool-hero-720w.avif` on LH) / 10.7 kB (`480w`)** | **72%–84% smaller** |

---

## 5. Individual Run Lighthouse Logs (Median Highlighted)

### Desktop (`--preset=desktop`)
- **Baseline Runs:** `72` (FCP 451, SI 1266, LCP 1631, TBT 495), **`74`** (FCP 424, SI 1123, LCP 1559, TBT 472), `81` (FCP 428, SI 991, LCP 1599, TBT 316) → Median **74**
- **Optimized Runs:** `99` (FCP 272, SI 419, LCP 852, TBT 12), `100` (FCP 254, SI 289, LCP 574, TBT 0), **`100`** (FCP 255, SI 362, LCP 586, TBT 0, CLS 0.001) → Median **100**

### Mobile (Lighthouse Default Emulation)
- **Baseline Runs:** `66` (FCP 1822, SI 2331, LCP 8012, TBT 373), **`51`** (FCP 1837, SI 2856, LCP 7826, TBT 1151), `48` (FCP 1821, SI 3096, LCP 7911, TBT 1415) → Median **51**
- **Optimized Runs:** **`99`** (FCP 912, SI 912, LCP 912, TBT 100), `99` (FCP 908, SI 908, LCP 908, TBT 96), `99` (FCP 909, SI 909, LCP 909, TBT 112, CLS 0.002) → Median **99**

---

## 6. Verification & Automated Test Results

- **Filtered TypeScript Check** (`npx tsc --noEmit` across modified performance files): **0 errors** (note: pre-existing unrelated `tsc` errors remain in untouched admin/master-admin files).
- **ESLint:** No `.eslintrc` / `eslint.config.*` configuration file exists in the repository; `npm run lint` maps to `tsc --noEmit`.
- **Production Build** (`npm run build`): Exited **0** (`dist/server.cjs` 428.3 kB + Vite chunks).
- **Automated Tests:**
  - `npx tsx scripts/verify_landing_ctas.ts`: **Passed**
  - `npx tsx tests/test-render-components.tsx`: **12 passed, 0 failed**
  - `npx tsx tests/test-subscription.ts`: **84 passed, 0 failed**
- **Headless Chrome Layout & Interactive Regression Check** (`verify_landing_full.mjs`):
  - Zero horizontal overflow and `10/10` loaded images across `1440×900`, `1280×800`, `1024×768`, `768×1024`, `390×844`, and `360×800`.
  - All interactive checks passed (`productDropdownOpen`, `roleSwitched`, `showcaseSwitched`, `yearlyPriceVisible`, `faqToggled`, `demoModalOpened`, `demoPlanSynced`, `demoValidationVisible`, `contactValidationVisible`, `hasFaqJsonLd`, and `/about`).
  - Zero console errors and zero failed network requests.

---

## 7. Remaining Limitations & Recommendations

1. **Admin Bundle (`studentService` `1,086 kB` / `307 kB` gzip):** Loaded strictly inside authenticated `/admin` routes, not on `/`. Splitting `exceljs` export helpers behind dynamic `import("exceljs")` inside `studentExcelImportService.ts` will shrink `/admin/students/import` when users visit Students.
2. **External Font CSS (`fonts.googleapis.com`):** Google Fonts CSS loads fonts via `media="print" onload="this.media='all'"`. Self-hosting `Inter` and `Plus Jakarta Sans` WOFF2 subsets inside `public/fonts/` with `<link rel="preload" as="font" crossorigin>` can eliminate external DNS/TLS handshakes entirely on cold connections.
3. **Tailwind CSS Bundle (`206.6 kB` raw / `24.8 kB` Brotli):** Tailwind scans the full 80-page admin ERP alongside the landing page into one CSS sheet; per-route CSS splitting or critical inline styles for `/` could shrink initial CSS parsing further if desired.
4. **Repository-Wide `tsc --noEmit` & ESLint Setup:** Adding an `eslint.config.js` and resolving pre-existing TypeScript errors in unrelated admin modules would allow strict CI gating across the whole repo.
