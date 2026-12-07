import "dotenv/config";
import express, { Request, Response } from "express";
import http from "http";
import path from "path";
import fs from "fs";
import zlib from "zlib";
import { pathToFileURL } from "url";
import { createServer as createViteServer } from "vite";
import { createApiApp } from "./src/apiApp";
import { getSubdomainFromHost } from "./src/utils/subdomain";
import { resolvePublishedPublicWebsite } from "./src/services/websiteBackendService";

export { createApiApp };

export const app = createApiApp();
const PORT = parseInt(process.env.PORT || "3000", 10);

// Vite middleware & Static serving for standalone Node.js runtime (local dev & self-hosted prod)
export async function startServer() {
  const server = http.createServer(app);

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === "true" ? false : { server },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    const precompressedCache = new Map<string, { raw: Buffer; gzip?: Buffer; br?: Buffer; mime: string }>();
    const MIME_TYPES: Record<string, string> = {
      ".html": "text/html; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".mjs": "application/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml",
      ".ico": "image/x-icon",
      ".json": "application/json; charset=utf-8",
      ".webmanifest": "application/manifest+json; charset=utf-8",
      ".xml": "application/xml; charset=utf-8",
      ".txt": "text/plain; charset=utf-8",
      ".md": "text/markdown; charset=utf-8",
    };

    // Enforce permanent 308 canonical domain redirect (www.myzkool.in & my-zkool.vercel.app -> https://myzkool.in)
    // Preserves preview deployments (my-zkool-*.vercel.app) and school subdomains (*.myzkool.in)
    app.use((req: Request, res: Response, next) => {
      const host = String(req.headers.host || "").split(":")[0].toLowerCase();
      if (host === "www.myzkool.in" || host === "my-zkool.vercel.app") {
        return res.redirect(308, `https://myzkool.in${req.originalUrl}`);
      }
      next();
    });

    // Serve compressed & cache-controlled non-HTML static assets cleanly without external middleware
    app.use((req: Request, res: Response, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      if (req.path.startsWith("/api/")) return next();

      const cleanRel = req.path.replace(/^\/+/, "");
      if (!cleanRel || cleanRel.endsWith(".html")) return next();
      const ext = path.extname(cleanRel).toLowerCase();
      const mime = MIME_TYPES[ext];
      if (!mime) return next();

      const filePath = path.resolve(distPath, cleanRel);
      if (!filePath.startsWith(distPath) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        return next();
      }

      let entry = precompressedCache.get(filePath);
      if (!entry) {
        const raw = fs.readFileSync(filePath);
        entry = {
          raw,
          gzip: raw.length > 512 ? zlib.gzipSync(raw, { level: 6 }) : undefined,
          br: raw.length > 512 ? zlib.brotliCompressSync(raw, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
          }) : undefined,
          mime,
        };
        precompressedCache.set(filePath, entry);
      }

      res.setHeader("Content-Type", entry.mime);
      res.setHeader("Vary", "Accept-Encoding");
      if (req.path.startsWith("/assets/") && (ext === ".js" || ext === ".css")) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      } else if (ext === ".html") {
        res.setHeader("Cache-Control", "no-cache");
      } else if (ext === ".txt" || ext === ".xml" || ext === ".json" || ext === ".md") {
        res.setHeader("Cache-Control", "public, max-age=3600");
      } else {
        res.setHeader("Cache-Control", "public, max-age=86400");
      }

      const accept = String(req.headers["accept-encoding"] || "");
      if (entry.br && accept.includes("br")) {
        res.setHeader("Content-Encoding", "br");
        res.send(req.method === "HEAD" ? undefined : entry.br);
      } else if (entry.gzip && accept.includes("gzip")) {
        res.setHeader("Content-Encoding", "gzip");
        res.send(req.method === "HEAD" ? undefined : entry.gzip);
      } else {
        res.send(req.method === "HEAD" ? undefined : entry.raw);
      }
    });

    app.use(
      express.static(distPath, {
        index: false,
        redirect: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-cache");
          } else if (filePath.includes(`${path.sep}assets${path.sep}landing${path.sep}`) || /\.(webp|avif|jpg|jpeg|png|svg|ico|woff2)$/i.test(filePath)) {
            res.setHeader("Cache-Control", "public, max-age=604800");
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          }
        },
      })
    );

    // Return genuine 404 for missing static assets, discovery files, or .well-known paths instead of SPA HTML
    app.use((req: Request, res: Response, next) => {
      const reqPath = req.path.toLowerCase();
      const baseName = path.basename(reqPath);
      const isDiscoveryOrAsset =
        reqPath.startsWith("/.well-known/") || reqPath.startsWith("/assets/");
      const hasFileExtension = /\.[a-z0-9]{1,8}$/i.test(baseName);

      if (isDiscoveryOrAsset || hasFileExtension) {
        if (reqPath.endsWith(".json")) {
          return res
            .status(404)
            .type("application/json; charset=utf-8")
            .json({ error: "Resource not found." });
        }
        return res
          .status(404)
          .type("text/plain; charset=utf-8")
          .send("Not found");
      }
      next();
    });

    app.get("*", async (_req: Request, res: Response) => {
      const host = String(_req.headers.host || "").split(":")[0].toLowerCase();

      // Redirect www.myzkool.in -> https://myzkool.in permanently
      if (host === "www.myzkool.in") {
        return res.redirect(301, `https://myzkool.in${_req.originalUrl}`);
      }

      const hostSub = getSubdomainFromHost(host);
      const pathMatch = _req.path.match(/^\/(?:s|school)\/([a-z0-9-]+)/i);
      const targetSub = hostSub || pathMatch?.[1] || null;
      const isCustomHost =
        Boolean(host) &&
        !host.includes("localhost") &&
        !host.includes("127.0.0.1") &&
        !host.includes("myzkool") &&
        !host.endsWith(".vercel.app");

      const appShellPath = path.join(distPath, "app-shell.html");
      const baseIndexPath = path.join(distPath, "index.html");
      const cleanPath = _req.path.replace(/\/+$/, "") || "/";
      const lowerPath = cleanPath.toLowerCase();

      const sendCompressedHtml = (htmlString: string, statusCode = 200) => {
        const raw = Buffer.from(htmlString, "utf8");
        const accept = String(_req.headers["accept-encoding"] || "");
        res.status(statusCode);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Vary", "Accept-Encoding");
        if (accept.includes("br")) {
          res.setHeader("Content-Encoding", "br");
          res.send(zlib.brotliCompressSync(raw));
        } else if (accept.includes("gzip")) {
          res.setHeader("Content-Encoding", "gzip");
          res.send(zlib.gzipSync(raw));
        } else {
          res.send(raw);
        }
      };

      // 1. Multi-tenant school portals & custom school domains
      if (targetSub || isCustomHost) {
        let rawHtml = fs.readFileSync(
          fs.existsSync(appShellPath) ? appShellPath : baseIndexPath,
          "utf8"
        );
        try {
          const resolved = await resolvePublishedPublicWebsite({ subdomain: targetSub, host });
          if (resolved.published && resolved.website) {
            const w = resolved.website;
            const esc = (v: string) =>
              String(v || "")
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;");
            const pageSlug = (_req.path || "/").replace(/^\/(?:s|school)\/[^/]+/i, "").replace(/^\/+/, "") || "home";
            const matchedPage = (resolved.pages || []).find((p: any) => p.slug === pageSlug);
            const title = esc(matchedPage?.seo_title || w.seo_title || `${w.site_name} — Official School Website`);
            const description = esc(matchedPage?.seo_description || w.seo_description || w.tagline || w.about_text || w.site_name);
            const ogImg = esc(w.og_image_url || w.logo_url || "");
            const robots = w.allow_indexing === false || matchedPage?.allow_indexing === false ? "noindex, nofollow" : "index, follow";
            const canonical = esc(matchedPage?.canonical_url || `https://${host}${_req.path}`);
            const jsonLd = JSON.stringify({
              "@context": "https://schema.org",
              "@type": "EducationalOrganization",
              name: w.site_name,
              description,
              url: canonical,
              logo: w.logo_url || undefined,
              email: w.contact_email || undefined,
              telephone: w.contact_phone || undefined,
              address: w.address
                ? {
                    "@type": "PostalAddress",
                    streetAddress: w.address,
                    addressLocality: w.city || undefined,
                    addressRegion: w.state || undefined,
                    postalCode: w.postal_code || undefined,
                    addressCountry: "IN",
                  }
                : undefined,
            }).replace(/</g, "\\u003c");

            const headInjection = [
              `<title>${title}</title>`,
              `<meta name="description" content="${description}" />`,
              `<meta name="robots" content="${robots}" />`,
              `<link rel="canonical" href="${canonical}" />`,
              `<meta property="og:title" content="${title}" />`,
              `<meta property="og:description" content="${description}" />`,
              `<meta property="og:type" content="website" />`,
              ogImg ? `<meta property="og:image" content="${ogImg}" />` : "",
              w.favicon_url ? `<link rel="icon" href="${esc(w.favicon_url)}" />` : "",
              `<script type="application/ld+json">${jsonLd}</script>`,
            ]
              .filter(Boolean)
              .join("\n    ");

            rawHtml = rawHtml
              .replace(/<title>[\s\S]*?<\/title>/i, "")
              .replace(/<meta\s+name=["']robots["'][\s\S]*?>\s*/gi, "")
              .replace("</head>", `    ${headInjection}\n  </head>`);
            res.setHeader("X-Robots-Tag", robots);
          }
        } catch {
          // Serve standard SPA HTML cleanly if lookup fails
        }
        return sendCompressedHtml(rawHtml, 200);
      }

      // 2. Pre-rendered static public marketing & legal routes
      const prerenderedPath =
        lowerPath === "/"
          ? baseIndexPath
          : path.join(distPath, lowerPath.replace(/^\/+/, ""), "index.html");
      if (prerenderedPath.startsWith(distPath) && fs.existsSync(prerenderedPath)) {
        res.setHeader("X-Robots-Tag", "index, follow");
        return sendCompressedHtml(fs.readFileSync(prerenderedPath, "utf8"), 200);
      }

      // 3. Authenticated ERP, onboarding, verification, & payment SPA shell (explicit noindex)
      const isPrivateSpaRoute =
        lowerPath === "/login" ||
        lowerPath === "/register" ||
        lowerPath === "/reset-password" ||
        lowerPath === "/verify" ||
        lowerPath.startsWith("/verify/") ||
        lowerPath.startsWith("/pay/") ||
        lowerPath === "/admin" ||
        lowerPath.startsWith("/admin/") ||
        lowerPath === "/onboarding" ||
        lowerPath.startsWith("/onboarding/") ||
        lowerPath === "/master-admin" ||
        lowerPath.startsWith("/master-admin/");

      if (isPrivateSpaRoute) {
        res.setHeader("X-Robots-Tag", "noindex, nofollow");
        const shellFile = fs.existsSync(appShellPath) ? appShellPath : baseIndexPath;
        return sendCompressedHtml(fs.readFileSync(shellFile, "utf8"), 200);
      }

      // 4. Genuine 404 for unknown URLs (never Soft-404)
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      const notFoundPath = path.join(distPath, "404.html");
      const errHtml = fs.existsSync(notFoundPath)
        ? fs.readFileSync(notFoundPath, "utf8")
        : fs.readFileSync(fs.existsSync(appShellPath) ? appShellPath : baseIndexPath, "utf8");
      return sendCompressedHtml(errHtml, 404);
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`MyZkool Server running on http://localhost:${PORT}`);
  });

  server.on("clientError", (err: any, socket: any) => {
    if (err.code === "ECONNRESET" || !socket.writable) {
      return;
    }
    socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
  });

  server.on("error", (err: any) => {
    if (err.code === "EADDRINUSE") {
      console.warn(`Port ${PORT} is already in use. A dev server may already be running.`);
    } else {
      console.error("Server error:", err);
    }
  });

  return server;
}

process.on("uncaughtException", (err: any) => {
  if (err.code === "ECONNRESET" || err.code === "EBUSY") {
    return;
  }
  console.error("Server uncaughtException:", err);
});

const isDirectEntry =
  !process.env.VERCEL &&
  process.env.NODE_ENV !== "test" &&
  (typeof require !== "undefined"
    ? require.main === module
    : Boolean(process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href));

if (isDirectEntry) {
  startServer();
}
