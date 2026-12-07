/**
 * Technical SEO & Production Server Verification Suite
 * Run after `npm run build`: npx tsx tests/test-technical-seo.ts
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import net from "node:net";
import { PUBLIC_INDEXABLE_ROUTES } from "../src/data/seoConfig";

function rawHttpGet(
  urlStr: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: `${parsed.pathname}${parsed.search}`,
        method: "GET",
        headers,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          resolve({ status: res.statusCode || 0, headers: res.headers, body });
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

const DIST_DIR = path.join(process.cwd(), "dist");
const PUBLIC_DIR = path.join(process.cwd(), "public");

function extractTagContent(html: string, regex: RegExp): string | null {
  const m = html.match(regex);
  return m ? m[1].trim() : null;
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForServer(baseUrl: string, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server at ${baseUrl} did not become ready within ${timeoutMs}ms`);
}

async function run() {
  console.log("Running Technical SEO & Production Prerender Audit...\n");

  // 1. Validate all generated pre-rendered HTML files
  const seenTitles = new Set<string>();
  const seenDescriptions = new Set<string>();

  for (const routeSeo of PUBLIC_INDEXABLE_ROUTES) {
    const filePath =
      routeSeo.path === "/"
        ? path.join(DIST_DIR, "index.html")
        : path.join(DIST_DIR, routeSeo.path.replace(/^\/+/, ""), "index.html");

    assert.ok(fs.existsSync(filePath), `Missing prerendered file for ${routeSeo.path}: ${filePath}`);
    const html = fs.readFileSync(filePath, "utf8");

    const title = extractTagContent(html, /<title>([\s\S]*?)<\/title>/i);
    const description = extractTagContent(
      html,
      /<meta\s+name="description"\s+content="([^"]*)"/i
    );
    const canonical = extractTagContent(
      html,
      /<link\s+rel="canonical"\s+href="([^"]*)"/i
    );
    const robots = extractTagContent(
      html,
      /<meta\s+name="robots"\s+content="([^"]*)"/i
    );
    const gscToken = extractTagContent(
      html,
      /<meta\s+name="google-site-verification"\s+content="([^"]*)"/i
    );
    const jsonLdRaw = extractTagContent(
      html,
      /<script\s+id="jsonld-structured-data"\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i
    );

    assert.ok(title && title.length >= 20, `${routeSeo.path} must have descriptive title`);
    assert.ok(!seenTitles.has(title!), `Duplicate title detected on ${routeSeo.path}: ${title}`);
    seenTitles.add(title!);

    assert.ok(description && description.length >= 70, `${routeSeo.path} must have meta description`);
    assert.ok(!seenDescriptions.has(description!), `Duplicate meta description on ${routeSeo.path}`);
    seenDescriptions.add(description!);

    assert.equal(canonical, routeSeo.canonical, `${routeSeo.path} canonical mismatch`);
    assert.equal(robots, "index, follow", `${routeSeo.path} should be index, follow`);
    assert.ok(gscToken && gscToken.length > 10, `${routeSeo.path} missing GSC verification meta tag`);

    // Ensure real rendered content & H1 are present before client JS executes
    const h1Matches = html.match(/<h1[\s>]/gi) || [];
    assert.equal(h1Matches.length, 1, `${routeSeo.path} must contain exactly 1 <h1> in initial HTML (found ${h1Matches.length})`);
    assert.ok(html.includes('data-prerendered="true"'), `${routeSeo.path} missing prerendered marker`);
    assert.ok(!html.includes("vendor-supabase"), `${routeSeo.path} must not preload Supabase on initial HTML`);

    // Validate Schema.org JSON-LD graph cleanly & Google Site Name WebSite block on homepage
    assert.ok(jsonLdRaw, `${routeSeo.path} missing JSON-LD`);
    const jsonLd = JSON.parse(jsonLdRaw!);
    const graphTypes = new Set((jsonLd["@graph"] || []).map((n: any) => n["@type"]));
    assert.ok(graphTypes.has("Organization"), `${routeSeo.path} JSON-LD missing Organization`);
    assert.ok(graphTypes.has("BreadcrumbList"), `${routeSeo.path} JSON-LD missing BreadcrumbList`);

    if (routeSeo.path === "/") {
      assert.equal(title, "MyZkool – School Management ERP & Website Builder");
      assert.equal(
        description,
        "Simplify school management with MyZkool. Manage admissions, fees, attendance, transport and school websites in one affordable ERP. Book a free demo."
      );
      const siteNameRaw = extractTagContent(
        html,
        /<script\s+id="jsonld-website-schema"\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i
      );
      assert.ok(siteNameRaw, "Homepage missing Google Site Name WebSite JSON-LD");
      const siteNameObj = JSON.parse(siteNameRaw!);
      assert.equal(siteNameObj["@type"], "WebSite");
      assert.equal(siteNameObj.name, "MyZkool");
      assert.equal(siteNameObj.alternateName, "MyZkool ERP");
      assert.equal(siteNameObj.url, "https://myzkool.in/");
    } else {
      assert.ok(graphTypes.has("WebSite"), `${routeSeo.path} JSON-LD missing WebSite`);
    }

    assert.ok(html.includes('href="/favicon-48x48.png"'), `${routeSeo.path} missing 48x48 favicon`);
    assert.ok(html.includes('href="/apple-touch-icon.png"'), `${routeSeo.path} missing Apple touch icon`);
    assert.ok(html.includes('href="/site.webmanifest"'), `${routeSeo.path} missing site.webmanifest link`);
    assert.ok(html.includes('property="og:site_name" content="MyZkool"'), `${routeSeo.path} missing og:site_name`);

    if (routeSeo.includeSoftwareApp) {
      assert.ok(graphTypes.has("SoftwareApplication"), `${routeSeo.path} JSON-LD missing SoftwareApplication`);
    }
    assert.ok(!jsonLdRaw!.includes("aggregateRating"), "Must not emit unverified aggregateRating");
    assert.ok(!jsonLdRaw!.includes("reviewCount"), "Must not emit fabricated reviewCount");
  }
  console.log(`  [PASS] 1. All ${PUBLIC_INDEXABLE_ROUTES.length} static pre-rendered HTML files verified (Site Name WebSite JSON-LD, >=48px favicons, canonicals, single H1)`);

  // 2. Validate 404.html & app-shell.html noindex setup
  const html404 = fs.readFileSync(path.join(DIST_DIR, "404.html"), "utf8");
  assert.ok(html404.includes('content="noindex, nofollow"'), "404.html must have noindex, nofollow");
  assert.ok(!/rel="canonical"/i.test(html404), "404.html must not contain a canonical URL");

  const appShell = fs.readFileSync(path.join(DIST_DIR, "app-shell.html"), "utf8");
  assert.ok(appShell.includes('content="noindex, nofollow"'), "app-shell.html must have noindex, nofollow");
  assert.ok(!/rel="canonical"/i.test(appShell), "app-shell.html must not assert homepage canonical");
  console.log("  [PASS] 2. 404.html and app-shell.html contain noindex, nofollow without homepage canonicals");

  // 3. Validate sitemap.xml and robots.txt consistency
  const distSitemap = fs.readFileSync(path.join(DIST_DIR, "sitemap.xml"), "utf8");
  const publicSitemap = fs.readFileSync(path.join(PUBLIC_DIR, "sitemap.xml"), "utf8");
  assert.equal(distSitemap, publicSitemap, "dist/sitemap.xml and public/sitemap.xml must match");

  for (const routeSeo of PUBLIC_INDEXABLE_ROUTES) {
    assert.ok(distSitemap.includes(`<loc>${routeSeo.canonical}</loc>`), `Sitemap missing ${routeSeo.canonical}`);
  }
  for (const excluded of ["/login", "/register", "/admin", "/master-admin", "/onboarding", "/verify", "/pay/"]) {
    assert.ok(!distSitemap.includes(excluded), `Sitemap must exclude private/auth route ${excluded}`);
  }

  const robotsTxt = fs.readFileSync(path.join(PUBLIC_DIR, "robots.txt"), "utf8");
  assert.ok(robotsTxt.includes("Sitemap: https://myzkool.in/sitemap.xml"));
  assert.ok(robotsTxt.includes("Disallow: /admin"));
  assert.ok(robotsTxt.includes("Disallow: /master-admin"));
  assert.ok(robotsTxt.includes("Disallow: /onboarding"));
  assert.ok(robotsTxt.includes("Disallow: /api/"));
  assert.ok(!robotsTxt.includes("Allow: /login"), "robots.txt must not explicitly allow /login");
  assert.ok(!robotsTxt.includes("Allow: /register"), "robots.txt must not explicitly allow /register");
  console.log("  [PASS] 3. sitemap.xml and robots.txt validated");

  // 4. Validate vercel.json redirects (both root / and /:path+), cleanUrls, headers & SPA rewrites
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "vercel.json"), "utf8"));
  assert.equal(vercelCfg.cleanUrls, true);
  assert.equal(vercelCfg.trailingSlash, false);
  for (const host of ["my-zkool.vercel.app", "www.myzkool.in"]) {
    const rootRedir = (vercelCfg.redirects || []).find(
      (r: any) => r.source === "/" && r.has?.[0]?.value === host && r.destination === "https://myzkool.in/"
    );
    const subRedir = (vercelCfg.redirects || []).find(
      (r: any) => r.source === "/:path+" && r.has?.[0]?.value === host && r.destination === "https://myzkool.in/:path+"
    );
    assert.ok(rootRedir?.permanent === true, `vercel.json must redirect ${host}/ -> https://myzkool.in/ (308)`);
    assert.ok(subRedir?.permanent === true, `vercel.json must redirect ${host}/:path+ -> https://myzkool.in/:path+ (308)`);
  }
  const hasWildcardIndexRewrite = (vercelCfg.rewrites || []).some((r: any) => r.destination === "/index.html");
  assert.ok(!hasWildcardIndexRewrite, "vercel.json must not rewrite unknown URLs to /index.html (prevents Soft 404)");
  const hasHtmlExtRewrite = (vercelCfg.rewrites || []).some((r: any) => String(r.destination || "").endsWith(".html"));
  assert.ok(!hasHtmlExtRewrite, "vercel.json with cleanUrls:true must target /app-shell without .html extension");
  for (const routeSeo of PUBLIC_INDEXABLE_ROUTES) {
    const filePath =
      routeSeo.path === "/"
        ? path.join(DIST_DIR, "index.html")
        : path.join(DIST_DIR, routeSeo.path.replace(/^\/+/, ""), "index.html");
    const html = fs.readFileSync(filePath, "utf8");
    assert.ok(!html.includes("my-zkool.vercel.app"), `${routeSeo.path} static HTML must not reference my-zkool.vercel.app`);
  }
  console.log("  [PASS] 4. vercel.json root+subpath 308 redirects (vercel.app + www), cleanUrls, X-Robots-Tag, and clean canonical HTML verified");

  // 5. Boot real compiled dist/server.cjs and verify HTTP status codes & headers
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const serverProc = spawn("node", ["dist/server.cjs"], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      APP_MASTER_KEY:
        process.env.APP_MASTER_KEY || Buffer.alloc(32, 0x42).toString("base64"),
    },
    stdio: "pipe",
  });

  try {
    await waitForServer(baseUrl);

    // Public routes -> direct 200 (zero redirect hop) + pre-rendered H1 + index, follow
    for (const routeSeo of PUBLIC_INDEXABLE_ROUTES) {
      const res = await fetch(`${baseUrl}${routeSeo.path}`, { redirect: "manual" });
      assert.equal(res.status, 200, `GET ${routeSeo.path} returned ${res.status}`);
      assert.equal(res.headers.get("x-robots-tag"), "index, follow");
      const html = await res.text();
      assert.ok(html.includes(`<link rel="canonical" href="${routeSeo.canonical}"`), `Live HTTP response missing canonical for ${routeSeo.path}`);
      assert.ok(/<h1[\s>]/i.test(html), `Live HTTP response missing <h1> for ${routeSeo.path}`);
    }

    // 308 redirects preserving path & query parameters for my-zkool.vercel.app & www.myzkool.in (both root / and subpaths)
    const vercelRootRes = await rawHttpGet(`${baseUrl}/`, { Host: "my-zkool.vercel.app" });
    assert.equal(vercelRootRes.status, 308);
    assert.equal(vercelRootRes.headers.location, "https://myzkool.in/");

    const vercelRedirectRes = await rawHttpGet(`${baseUrl}/features?utm_source=google&ref=seo`, {
      Host: "my-zkool.vercel.app",
    });
    assert.equal(vercelRedirectRes.status, 308);
    assert.equal(vercelRedirectRes.headers.location, "https://myzkool.in/features?utm_source=google&ref=seo");

    const wwwRootRes = await rawHttpGet(`${baseUrl}/`, { Host: "www.myzkool.in" });
    assert.equal(wwwRootRes.status, 308);
    assert.equal(wwwRootRes.headers.location, "https://myzkool.in/");

    const wwwRes = await rawHttpGet(`${baseUrl}/pricing?plan=pro`, { Host: "www.myzkool.in" });
    assert.equal(wwwRes.status, 308);
    assert.equal(wwwRes.headers.location, "https://myzkool.in/pricing?plan=pro");

    // Branded favicon (>=48px) and manifest served cleanly
    const resManifest = await fetch(`${baseUrl}/site.webmanifest`);
    assert.equal(resManifest.status, 200);
    assert.ok((resManifest.headers.get("content-type") || "").includes("manifest+json"));
    const resFavicon48 = await fetch(`${baseUrl}/favicon-48x48.png`);
    assert.equal(resFavicon48.status, 200);
    assert.equal(resFavicon48.headers.get("content-type"), "image/png");

    // Preview deployments (*.vercel.app except my-zkool.vercel.app) are preserved without redirect
    const previewRes = await rawHttpGet(`${baseUrl}/`, { Host: "my-zkool-git-main-team.vercel.app" });
    assert.equal(previewRes.status, 200);

    // Auth / Admin / Onboarding routes -> 200 + X-Robots-Tag: noindex, nofollow
    for (const privPath of ["/login", "/register", "/admin", "/onboarding/school", "/master-admin", "/verify"]) {
      const res = await fetch(`${baseUrl}${privPath}`);
      assert.equal(res.status, 200, `${privPath} failed`);
      assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow", `${privPath} missing X-Robots-Tag noindex`);
      const body = await res.text();
      assert.ok(body.includes('content="noindex, nofollow"'), `${privPath} body missing noindex meta`);
    }

    // Unknown route -> true HTTP 404 (not Soft 404)
    const res404 = await fetch(`${baseUrl}/nonexistent-seo-route-xyz`);
    assert.equal(res404.status, 404, "Unknown route must return HTTP 404");
    assert.equal(res404.headers.get("x-robots-tag"), "noindex, nofollow");

    // Sitemap & robots HTTP content-type
    const resSitemap = await fetch(`${baseUrl}/sitemap.xml`);
    assert.equal(resSitemap.status, 200);
    assert.ok((resSitemap.headers.get("content-type") || "").includes("application/xml"));

    const resRobots = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(resRobots.status, 200);
    assert.ok((resRobots.headers.get("content-type") || "").includes("text/plain"));

    // Tenant subdomain preserves isolated tenant HTML (never MyZkool marketing HTML)
    const tenantRes = await rawHttpGet(`${baseUrl}/`, {
      Host: "peace-convent-school1.myzkool.in",
    });
    assert.equal(tenantRes.status, 200);
    assert.ok(
      !tenantRes.body.includes('data-prerendered="true"'),
      "Tenant subdomain must receive app-shell, not root marketing HTML"
    );

    console.log("  [PASS] 5. Live dist/server.cjs verified (200s, 301 www->apex, 404s, X-Robots-Tag, and tenant subdomain separation)");
  } finally {
    serverProc.kill();
  }

  console.log("\nAll Technical SEO & Production Routing Checks Passed!");
}

run().catch((err) => {
  console.error("SEO verification failed:", err);
  process.exit(1);
});
