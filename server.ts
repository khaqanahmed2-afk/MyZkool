import "dotenv/config";
import express, { Request, Response } from "express";
import http from "http";
import path from "path";
import fs from "fs";
import zlib from "zlib";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Modality } from "@google/genai";
import dotenv from "dotenv";
import { transportRouter } from "./src/routes/transportRoutes";
import attendanceRouter from "./src/routes/attendanceRoutes";
import { academicsRouter } from "./src/routes/academicsRoutes";
import { examinationsRouter } from "./src/routes/examinationsRoutes";
import { previousBalanceRouter } from "./src/routes/previousBalanceRoutes";
import { razorpayRouter } from "./src/routes/razorpayRoutes";
import { deletionRouter } from "./src/routes/deletionRoutes";
import { websiteRouter } from "./src/routes/websiteRoutes";
import { publicWebsiteRouter } from "./src/routes/publicWebsiteRoutes";
import { getSubdomainFromHost } from "./src/utils/subdomain";
import {
  resolvePublishedPublicWebsite,
  buildWebsiteSitemapXml,
  buildWebsiteRobotsTxt,
} from "./src/services/websiteBackendService";
import { masterAdminAuthRouter } from "./src/routes/api/masterAdminAuthRoutes";
import { masterAdminDashboardRouter } from "./src/routes/api/masterAdminDashboardRoutes";
import { masterAdminSchoolRouter } from "./src/routes/api/masterAdminSchoolRoutes";
import { masterAdminSubscriptionRouter } from "./src/routes/api/masterAdminSubscriptionRoutes";
import { masterAdminBillingRouter } from "./src/routes/api/masterAdminBillingRoutes";
import { masterAdminSupportRouter } from "./src/routes/api/masterAdminSupportRoutes";
import { masterAdminUserRouter } from "./src/routes/api/masterAdminUserRoutes";
import { masterAdminAnnouncementRouter } from "./src/routes/api/masterAdminAnnouncementRoutes";
import { masterAdminSettingsRouter } from "./src/routes/api/masterAdminSettingsRoutes";
import { masterAdminMonitoringRouter } from "./src/routes/api/masterAdminMonitoringRoutes";
import { schoolAuthRouter } from "./src/routes/schoolAuthRoutes";
import { getSchoolBySubdomain } from "./src/services/schoolService";
import { apiErrorHandler } from "./src/middleware/errorHandler";



dotenv.config({ path: ".env.local" });

const app = express();
app.disable("x-powered-by");
const PORT = parseInt(process.env.PORT || "3000", 10);

app.use(express.json({ limit: "25mb" }));
app.use(razorpayRouter);
app.use("/api/transport", transportRouter);
app.use("/api/attendance", attendanceRouter);
app.use("/api/academics", academicsRouter);
app.use("/api/examinations", examinationsRouter);
app.use("/api/fees/previous-balance", previousBalanceRouter);
app.use("/api/website", websiteRouter);
app.use("/api/schools", schoolAuthRouter);
app.use("/api/public/website", publicWebsiteRouter);
app.use("/api/deletion", deletionRouter);
app.use("/api/master-admin/auth", masterAdminAuthRouter);
app.use("/api/master-admin/dashboard", masterAdminDashboardRouter);
app.use("/api/master-admin/schools", masterAdminSchoolRouter);
app.use("/api/master-admin/subscriptions", masterAdminSubscriptionRouter);
app.use("/api/master-admin/billing", masterAdminBillingRouter);
app.use("/api/master-admin/support", masterAdminSupportRouter);
app.use("/api/master-admin/users", masterAdminUserRouter);
app.use("/api/master-admin/announcements", masterAdminAnnouncementRouter);
app.use("/api/master-admin/settings", masterAdminSettingsRouter);
app.use("/api/master-admin/monitoring", masterAdminMonitoringRouter);

// Lazy initialize Gemini AI SDK
let aiClient: GoogleGenAI | null = null;
function getAI(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    aiClient = new GoogleGenAI({
      apiKey: apiKey || "",
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return aiClient;
}

// In-memory demo requests storage
interface DemoRequest {
  id: string;
  schoolName: string;
  city: string;
  studentCount: string;
  board: string;
  contactName: string;
  phone: string;
  email: string;
  preferredDate?: string;
  createdAt: string;
}
const demoRequests: DemoRequest[] = [];

// API: Health check
app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// API: Public school resolution by subdomain (Server-side lookup, never trusts client-supplied school_id)
// API: Public student ID card verification by token
app.get("/api/public/verify/student/:token", async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    if (!token) {
      res.status(400).json({ is_valid: false, error: "Token is required." });
      return;
    }
    const { supabase } = await import("./src/lib/supabase");
    if (!process.env.VITE_SUPABASE_URL || !process.env.VITE_SUPABASE_ANON_KEY) {
      res.status(503).json({ is_valid: false, error: "Database not configured." });
      return;
    }
    const { data, error } = await supabase.rpc("verify_student_card_public", {
      p_token: token,
    });
    if (error || !data) {
      res.status(404).json({ is_valid: false, error: error?.message || "Invalid or expired verification token." });
      return;
    }
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ is_valid: false, error: err.message });
  }
});

app.get("/api/public/school/:subdomain", async (req: Request, res: Response) => {
  try {
    const { subdomain } = req.params;
    const result = await getSchoolBySubdomain(subdomain);
    if (!result.school) {
      res.status(404).json({ error: result.error || "School not found." });
      return;
    }
    const s = result.school;
    res.json({
      id: s.id,
      name: s.name,
      subdomain: s.subdomain,
      school_type: s.school_type,
      affiliation_board: s.affiliation_board,
      city: s.city,
      state: s.state,
      logo_url: s.logo_url,
      contact_phone: s.contact_phone,
      official_email: s.official_email,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// API: Book a demo
app.post("/api/demo", (req: Request, res: Response) => {
  const { schoolName, city, studentCount, board, contactName, phone, email, preferredDate } = req.body;
  if (!schoolName || !phone) {
    res.status(400).json({ error: "School name and phone number are required." });
    return;
  }
  const newBooking: DemoRequest = {
    id: `DEMO-${Date.now().toString(36).toUpperCase()}`,
    schoolName,
    city: city || "Not specified",
    studentCount: studentCount || "Up to 800",
    board: board || "CBSE",
    contactName: contactName || "Principal / Admin",
    phone,
    email: email || "",
    preferredDate: preferredDate || "Next available business day",
    createdAt: new Date().toISOString(),
  };
  demoRequests.push(newBooking);
  res.json({
    success: true,
    bookingId: newBooking.id,
    message: `Demo booked successfully for ${schoolName}! Our onboarding advisor will contact you on WhatsApp at ${phone}.`,
    details: newBooking,
  });
});

// API: Multi-turn chat with Gemini
app.post("/api/chat", async (req: Request, res: Response) => {
  try {
    const { messages, message } = req.body;
    const ai = getAI();
    
    // System instruction tuned specifically for MyZkool
    const systemInstruction = `You are the MyZkool Senior School Solutions Advisor.
MyZkool is an integrated School Website Builder + School Management ERP built specifically for small and mid-size K-12 schools in India, with high adoption across Tier-2 and Tier-3 cities (such as Lucknow, Indore, Jaipur, Nagpur, Coimbatore, Patna, Rajkot, etc.).
Core value proposition:
1. One login replaces 5 disconnected software tools (Website, Admissions, Fees & Payments, Attendance, Exams/Report Cards, Timetable, Staff/Student Records, Transport).
2. WhatsApp-First: All parent communication, fee reminders, daily attendance, and report cards go directly to WhatsApp without parents having to install an app.
3. No IT team needed: Handled with a dedicated onboarding team that migrates registers and spreadsheets.
4. Pricing: Basic (₹999/mo up to 800 students), Pro (₹1,799/mo up to 1,800 students, all features), Custom (above 1,800 students). 5% off on 6 months, 10% off on 12 months prepay. No setup fee.
Be respectful, warm, professional, and practical. Address principals and trustees respectfully. Keep explanations concise, clear, and reassuring.`;

    // Construct conversation history
    const contents: any[] = [];
    if (Array.isArray(messages)) {
      for (const m of messages) {
        contents.push({
          role: m.role === "user" ? "user" : "model",
          parts: [{ text: m.content }],
        });
      }
    }
    if (message) {
      contents.push({
        role: "user",
        parts: [{ text: message }],
      });
    }

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: contents.length > 0 ? contents : "Hello, how can MyZkool help our school?",
      config: {
        systemInstruction,
        temperature: 0.7,
      },
    });

    res.json({
      text: response.text || "I am glad to assist your school with MyZkool. How many students does your institution currently have?",
    });
  } catch (error: any) {
    console.error("Chat error:", error);
    res.status(500).json({
      error: "Failed to generate AI response",
      details: error.message,
      fallbackText: "MyZkool is built specifically for schools without an IT team. You get a ready website, online fees with automated WhatsApp reminders, daily attendance alerts, and term report cards in one single login.",
    });
  }
});

// API: Text-to-speech with gemini-3.1-flash-tts-preview
app.post("/api/tts", async (req: Request, res: Response) => {
  try {
    const { text, voiceName = "Kore" } = req.body;
    if (!text) {
      res.status(400).json({ error: "Text is required for TTS." });
      return;
    }

    const ai = getAI();
    const cleanText = text.replace(/[*_#`]/g, "").slice(0, 400); // Friendly TTS sample

    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: [{ parts: [{ text: cleanText }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voiceName || "Kore" },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (base64Audio) {
      res.json({
        audioBase64: base64Audio,
        sampleRate: 24000,
      });
    } else {
      res.status(500).json({ error: "No audio stream generated." });
    }
  } catch (error: any) {
    console.error("TTS error:", error);
    res.status(500).json({ error: "TTS generation failed", details: error.message });
  }
});

// API: Analyze School Document / Image (Fee slip, Timetable, Report card, Brochure)
app.post("/api/analyze-image", async (req: Request, res: Response) => {
  try {
    const { imageBase64, mimeType = "image/jpeg", prompt } = req.body;
    if (!imageBase64) {
      res.status(400).json({ error: "Image data is required" });
      return;
    }

    const ai = getAI();
    const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, "");

    const userPrompt = prompt || 
      "Analyze this school document (e.g. timetable, fee receipt, marks sheet, student list or brochure). Identify key elements, assess how MyZkool can digitize it automatically, and give a structured 3-point migration summary for the school principal.";

    // Use gemini-3.1-pro-preview (or fallback gracefully to gemini-3.8-flash if pro requires specific tier)
    let modelToUse = "gemini-3.1-pro-preview";
    let response;
    try {
      response = await ai.models.generateContent({
        model: modelToUse,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            {
              text: userPrompt,
            },
          ],
        },
      });
    } catch (proErr) {
      console.warn("Retrying with gemini-3.8-flash...", proErr);
      response = await ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: cleanBase64,
              },
            },
            {
              text: userPrompt,
            },
          ],
        },
      });
    }

    res.json({
      analysis: response.text || "Document scanned successfully. Ready for MyZkool ERP import.",
    });
  } catch (error: any) {
    console.error("Analyze image error:", error);
    res.status(500).json({ error: "Failed to analyze document", details: error.message });
  }
});

// Host-aware dynamic sitemap.xml & robots.txt for public school websites
app.get("/sitemap.xml", async (req: Request, res: Response, next) => {
  const host = String(req.headers.host || "").split(":")[0];
  const hostSub = getSubdomainFromHost(host);
  const isCustomHost =
    Boolean(host) &&
    !host.includes("localhost") &&
    !host.includes("127.0.0.1") &&
    !host.includes("myzkool") &&
    !host.endsWith(".vercel.app");

  if (!hostSub && !isCustomHost) return next();

  try {
    const resolved = await resolvePublishedPublicWebsite({ subdomain: hostSub, host });
    const proto = req.headers["x-forwarded-proto"] || "https";
    const xml = buildWebsiteSitemapXml({
      baseUrl: `${proto}://${host}`,
      allowIndexing: Boolean(resolved.published && resolved.website?.allow_indexing !== false),
      pages: resolved.pages || [],
    });
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    return res.send(xml);
  } catch {
    return next();
  }
});

app.get("/robots.txt", async (req: Request, res: Response, next) => {
  const host = String(req.headers.host || "").split(":")[0];
  const hostSub = getSubdomainFromHost(host);
  const isCustomHost =
    Boolean(host) &&
    !host.includes("localhost") &&
    !host.includes("127.0.0.1") &&
    !host.includes("myzkool") &&
    !host.endsWith(".vercel.app");

  if (!hostSub && !isCustomHost) return next();

  try {
    const resolved = await resolvePublishedPublicWebsite({ subdomain: hostSub, host });
    const proto = req.headers["x-forwarded-proto"] || "https";
    const txt = buildWebsiteRobotsTxt({
      baseUrl: `${proto}://${host}`,
      allowIndexing: Boolean(resolved.published && resolved.website?.allow_indexing !== false),
    });
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    return res.send(txt);
  } catch {
    return next();
  }
});

// Catch-all 404 for unmatched API routes
app.all("/api/*", (_req: Request, res: Response) => {
  res.status(404).json({ error: "API endpoint not found." });
});

// Standard API Error Handling Middleware
app.use(apiErrorHandler);

// Vite middleware & Static serving
async function startServer() {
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
}

process.on("uncaughtException", (err: any) => {
  if (err.code === "ECONNRESET" || err.code === "EBUSY") {
    return;
  }
  console.error("Server uncaughtException:", err);
});

startServer();
