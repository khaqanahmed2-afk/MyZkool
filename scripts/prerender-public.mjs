/**
 * Build-Time Static Pre-Rendering & Sitemap Generator
 *
 * 1. Saves untouched Vite SPA shell as dist/app-shell.html (used for auth, admin, and school tenant hosts).
 * 2. Compiles src/entry-prerender.tsx via Vite SSR and renders real HTML into every public marketing route.
 * 3. Injects unique route-specific titles, descriptions, self-referencing canonicals, Open Graph metadata,
 *    robots directives, and Schema.org JSON-LD.
 * 4. Generates dist/404.html with noindex, nofollow for non-existent paths.
 * 5. Writes synchronized public/sitemap.xml & dist/sitemap.xml containing only canonical indexable URLs.
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

const ROOT_DIR = process.cwd();
const DIST_DIR = path.join(ROOT_DIR, "dist");
const SSR_OUT_DIR = path.join(DIST_DIR, ".prerender");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const SITE_URL = "https://myzkool.in";
const LASTMOD = new Date().toISOString().slice(0, 10);

function escapeHtmlAttr(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeJsonLd(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function buildHeadMarkup(routeSeo, structuredData, siteNameSchema) {
  const title = escapeHtmlAttr(routeSeo.title);
  const description = escapeHtmlAttr(routeSeo.description);
  const keywords = routeSeo.keywords ? escapeHtmlAttr(routeSeo.keywords) : "";
  const canonical = routeSeo.canonical ? escapeHtmlAttr(routeSeo.canonical) : "";
  const ogType = routeSeo.ogType || "website";
  const ogImage = `${SITE_URL}/assets/landing/og-preview.jpg`;
  const robots = routeSeo.noindex ? "noindex, nofollow" : "index, follow";

  const tags = [
    `<title>${routeSeo.title.replace(/</g, "&lt;")}</title>`,
    `<meta name="description" content="${description}" />`,
    keywords ? `<meta name="keywords" content="${keywords}" />` : "",
    `<meta name="robots" content="${robots}" />`,
    canonical && !routeSeo.noindex ? `<link rel="canonical" href="${canonical}" />` : "",
    routeSeo.path === "/"
      ? `<link rel="preload" as="image" type="image/avif" href="/assets/landing/myzkool-hero.avif" imageSrcSet="/assets/landing/myzkool-hero-480w.avif 480w, /assets/landing/myzkool-hero-720w.avif 720w, /assets/landing/myzkool-hero.avif 1024w" imageSizes="(max-width: 640px) 92vw, (max-width: 1024px) 90vw, 720px" fetchpriority="high" />`
      : "",
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:type" content="${ogType}" />`,
    canonical && !routeSeo.noindex ? `<meta property="og:url" content="${canonical}" />` : "",
    `<meta property="og:locale" content="en_IN" />`,
    `<meta property="og:site_name" content="MyZkool" />`,
    `<meta property="og:image" content="${ogImage}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="MyZkool School Management ERP and Website Builder preview" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${ogImage}" />`,
    siteNameSchema
      ? `<script id="jsonld-website-schema" type="application/ld+json">${escapeJsonLd(siteNameSchema)}</script>`
      : "",
    structuredData
      ? `<script id="jsonld-structured-data" type="application/ld+json">${escapeJsonLd(structuredData)}</script>`
      : "",
  ]
    .filter(Boolean)
    .join("\n  ");

  return tags;
}

function injectHeadAndBody(templateHtml, routeSeo, structuredData, renderedHtml, siteNameSchema = null) {
  let html = templateHtml;

  // Strip template SEO/OG/Twitter/Canonical/Robots/Preload/JSON-LD tags to avoid duplicate head tags
  html = html
    .replace(/<title>[\s\S]*?<\/title>\s*/gi, "")
    .replace(/<meta\s+name=["']description["'][\s\S]*?>\s*/gi, "")
    .replace(/<meta\s+name=["']keywords["'][\s\S]*?>\s*/gi, "")
    .replace(/<meta\s+name=["']robots["'][\s\S]*?>\s*/gi, "")
    .replace(/<link\s+rel=["']canonical["'][\s\S]*?>\s*/gi, "")
    .replace(/<link\s+rel=["']preload["'][^>]*as=["']image["'][\s\S]*?>\s*/gi, "")
    .replace(/<meta\s+property=["']og:[^"']+["'][\s\S]*?>\s*/gi, "")
    .replace(/<meta\s+name=["']twitter:[^"']+["'][\s\S]*?>\s*/gi, "")
    .replace(/<!--\s*(?:Schema\.org JSON-LD|Google Site Name WebSite)[\s\S]*?-->\s*/gi, "")
    .replace(/<script[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi, "");

  const headTags = buildHeadMarkup(routeSeo, structuredData, siteNameSchema);
  html = html.replace(
    /<meta\s+name=["']viewport["'][^>]*>/i,
    (match) => `${match}\n  ${headTags}`
  );

  html = html.replace(
    /<div\s+id=["']root["']><\/div>/i,
    `<div id="root" data-prerendered="true">${renderedHtml}</div>`
  );

  return html;
}

function buildSitemapXml(routes) {
  const entries = routes
    .map(
      (route) => `  <url>
    <loc>${route.canonical}</loc>
    <lastmod>${LASTMOD}</lastmod>
    <changefreq>${route.changefreq}</changefreq>
    <priority>${route.priority}</priority>
  </url>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

async function main() {
  const indexHtmlPath = path.join(DIST_DIR, "index.html");
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error("dist/index.html not found. Run vite build before prerender-public.mjs.");
  }

  const templateHtml = fs.readFileSync(indexHtmlPath, "utf8");

  // 1. Preserve clean SPA shell for authenticated/admin/school-tenant routes (marked noindex fallback)
  const appShellHtml = templateHtml.replace(
    /<meta\s+name=["']viewport["'][^>]*>/i,
    (match) => `${match}\n  <meta name="robots" content="noindex, nofollow" />`
  ).replace(/<link\s+rel=["']canonical["'][\s\S]*?>\s*/gi, "");
  fs.writeFileSync(path.join(DIST_DIR, "app-shell.html"), appShellHtml, "utf8");

  // 2. Compile SSR entry
  await build({
    logLevel: "silent",
    build: {
      ssr: path.resolve(ROOT_DIR, "src/entry-prerender.tsx"),
      outDir: SSR_OUT_DIR,
      emptyOutDir: true,
    },
  });

  const ssrEntryPath = path.join(SSR_OUT_DIR, "entry-prerender.js");
  const mod = await import(`${pathToFileURL(ssrEntryPath).href}?t=${Date.now()}`);
  const {
    PUBLIC_INDEXABLE_ROUTES,
    buildHomepageSiteNameSchema,
    getStructuredDataForPrerender,
    renderPublicRouteHtml,
  } = mod;

  // 3. Render every indexable public marketing & legal route
  for (const routeSeo of PUBLIC_INDEXABLE_ROUTES) {
    const renderedHtml = renderPublicRouteHtml(routeSeo.path);
    const structuredData = getStructuredDataForPrerender(routeSeo.path);
    const siteNameSchema = routeSeo.path === "/" ? buildHomepageSiteNameSchema() : null;
    const fullHtml = injectHeadAndBody(
      templateHtml,
      routeSeo,
      structuredData,
      renderedHtml,
      siteNameSchema
    );

    if (routeSeo.path === "/") {
      fs.writeFileSync(path.join(DIST_DIR, "index.html"), fullHtml, "utf8");
    } else {
      const slugDir = path.join(DIST_DIR, routeSeo.path.replace(/^\/+/, ""));
      fs.mkdirSync(slugDir, { recursive: true });
      fs.writeFileSync(path.join(slugDir, "index.html"), fullHtml, "utf8");
    }
  }

  // 4. Render clean 404.html (noindex, nofollow, no canonical)
  const notFoundHtml = renderPublicRouteHtml("/404");
  const full404Html = injectHeadAndBody(
    templateHtml,
    {
      path: "/404",
      title: "404 Page Not Found | MyZkool",
      description: "The requested page could not be found on MyZkool.",
      noindex: true,
    },
    null,
    notFoundHtml
  );
  fs.writeFileSync(path.join(DIST_DIR, "404.html"), full404Html, "utf8");

  // 5. Generate sitemap.xml containing strictly canonical indexable routes
  const sitemapXml = buildSitemapXml(PUBLIC_INDEXABLE_ROUTES);
  fs.writeFileSync(path.join(DIST_DIR, "sitemap.xml"), sitemapXml, "utf8");
  if (fs.existsSync(PUBLIC_DIR)) {
    fs.writeFileSync(path.join(PUBLIC_DIR, "sitemap.xml"), sitemapXml, "utf8");
  }

  // 6. Clean up temporary SSR compilation artifacts
  fs.rmSync(SSR_OUT_DIR, { recursive: true, force: true });

  console.log(
    `[prerender] Generated static HTML for ${PUBLIC_INDEXABLE_ROUTES.length} public routes + 404.html + app-shell.html + sitemap.xml`
  );
}

main().catch((err) => {
  console.error("[prerender] Failed:", err);
  process.exit(1);
});
