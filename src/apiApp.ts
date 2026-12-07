import "dotenv/config";
import express, { Express, Request, Response, NextFunction } from "express";
import dotenv from "dotenv";
import { GoogleGenAI, Modality } from "@google/genai";
import { transportRouter } from "./routes/transportRoutes";
import attendanceRouter from "./routes/attendanceRoutes";
import hrRouter from "./routes/hrRoutes";
import { academicsRouter } from "./routes/academicsRoutes";
import { examinationsRouter } from "./routes/examinationsRoutes";
import { previousBalanceRouter } from "./routes/previousBalanceRoutes";
import { razorpayRouter, razorpayWebhookRouter } from "./routes/razorpayRoutes";
import { deletionRouter } from "./routes/deletionRoutes";
import { websiteRouter } from "./routes/websiteRoutes";
import { publicWebsiteRouter } from "./routes/publicWebsiteRoutes";
import { getSubdomainFromHost } from "./utils/subdomain";
import {
  resolvePublishedPublicWebsite,
  buildWebsiteSitemapXml,
  buildWebsiteRobotsTxt,
} from "./services/websiteBackendService";
import { masterAdminAuthRouter } from "./routes/api/masterAdminAuthRoutes";
import { masterAdminDashboardRouter } from "./routes/api/masterAdminDashboardRoutes";
import { masterAdminSchoolRouter } from "./routes/api/masterAdminSchoolRoutes";
import { masterAdminSubscriptionRouter } from "./routes/api/masterAdminSubscriptionRoutes";
import { masterAdminBillingRouter } from "./routes/api/masterAdminBillingRoutes";
import { masterAdminSupportRouter } from "./routes/api/masterAdminSupportRoutes";
import { masterAdminUserRouter } from "./routes/api/masterAdminUserRoutes";
import { masterAdminAnnouncementRouter } from "./routes/api/masterAdminAnnouncementRoutes";
import { masterAdminSettingsRouter } from "./routes/api/masterAdminSettingsRoutes";
import { masterAdminMonitoringRouter } from "./routes/api/masterAdminMonitoringRoutes";
import { schoolAuthRouter } from "./routes/schoolAuthRoutes";
import { sensitiveIdentityRouter } from "./routes/sensitiveIdentityRoutes";
import { getSchoolBySubdomain } from "./services/schoolService";
import { apiErrorHandler } from "./middleware/errorHandler";
import { assertProductionEncryptionConfig } from "./utils/encryption";

dotenv.config({ path: ".env.local" });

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

// Note: process-local buffer; serverless deployments should persist demo leads to DB in Phase I-1/I-2.
const demoRequests: DemoRequest[] = [];

/**
 * Creates the Express API application without binding a listening TCP port.
 * Safe for both Vercel Serverless Functions (api/index.ts) and standalone Node (server.ts).
 */
export function createApiApp(): Express {
  // Fail fast in production if required encryption/hashing secrets are missing or invalid
  assertProductionEncryptionConfig();

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  // IMPORTANT: Mount Razorpay raw-body webhook router BEFORE express.json() so HMAC-SHA256
  // is always computed over the exact unparsed UTF-8 request body bytes.
  app.use(razorpayWebhookRouter);

  app.use(express.json({ limit: "25mb" }));

  // Malformed JSON request bodies must return JSON 400 rather than HTML stack traces
  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && "body" in err) {
      if (req.path.startsWith("/api/")) {
        return res.status(400).json({
          code: "INVALID_JSON",
          error: "Malformed JSON request body.",
        });
      }
    }
    return next(err);
  });

  app.use(razorpayRouter);
  app.use("/api/transport", transportRouter);
  app.use("/api/attendance", attendanceRouter);
  app.use("/api/hr", hrRouter);
  app.use("/api/academics", academicsRouter);
  app.use("/api/examinations", examinationsRouter);
  app.use("/api/fees/previous-balance", previousBalanceRouter);
  app.use("/api/website", websiteRouter);
  app.use("/api/schools", schoolAuthRouter);
  app.use("/api/sensitive", sensitiveIdentityRouter);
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

  // Minimal health check (never exposes env vars, keys, or internal config)
  app.get("/api/health", (_req: Request, res: Response) => {
    res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // Public student ID card verification by token
  app.get("/api/public/verify/student/:token", async (req: Request, res: Response) => {
    try {
      const { token } = req.params;
      if (!token) {
        res.status(400).json({ is_valid: false, error: "Token is required." });
        return;
      }
      const { supabase } = await import("./lib/supabase");
      if (!process.env.VITE_SUPABASE_URL || !process.env.VITE_SUPABASE_ANON_KEY) {
        res.status(503).json({ is_valid: false, error: "Database not configured." });
        return;
      }
      const { data, error } = await supabase.rpc("verify_student_card_public", {
        p_token: token,
      });
      if (error || !data) {
        res.status(404).json({ is_valid: false, error: "Invalid or expired verification token." });
        return;
      }
      res.json(data);
    } catch {
      res.status(500).json({ is_valid: false, error: "Failed to verify student card." });
    }
  });

  // Public staff ID card verification by token
  app.get("/api/public/verify/staff/:token", async (req: Request, res: Response) => {
    try {
      const { token } = req.params;
      if (!token) {
        res.status(400).json({ is_valid: false, error: "Token is required." });
        return;
      }
      const { supabase } = await import("./lib/supabase");
      if (!process.env.VITE_SUPABASE_URL || !process.env.VITE_SUPABASE_ANON_KEY) {
        res.status(503).json({ is_valid: false, error: "Database not configured." });
        return;
      }
      const { data, error } = await supabase.rpc("verify_staff_card_public", {
        p_token: token,
      });
      if (error || !data) {
        res.status(404).json({ is_valid: false, error: "Invalid or expired verification token." });
        return;
      }
      res.json(data);
    } catch {
      res.status(500).json({ is_valid: false, error: "Failed to verify staff card." });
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
    } catch {
      res.status(500).json({ error: "Failed to resolve school." });
    }
  });

  // Book a demo
  app.post("/api/demo", (req: Request, res: Response) => {
    const { schoolName, city, studentCount, board, contactName, phone, email, preferredDate } = req.body || {};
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

  // Multi-turn chat with Gemini
  app.post("/api/chat", async (req: Request, res: Response) => {
    try {
      const { messages, message } = req.body || {};
      const ai = getAI();

      const systemInstruction = `You are the MyZkool Senior School Solutions Advisor.
MyZkool is an integrated School Website Builder + School Management ERP built specifically for small and mid-size K-12 schools in India, with high adoption across Tier-2 and Tier-3 cities (such as Lucknow, Indore, Jaipur, Nagpur, Coimbatore, Patna, Rajkot, etc.).
Core value proposition:
1. One login replaces 5 disconnected software tools (Website, Admissions, Fees & Payments, Attendance, Exams/Report Cards, Timetable, Staff/Student Records, Transport).
2. WhatsApp-First: All parent communication, fee reminders, daily attendance, and report cards go directly to WhatsApp without parents having to install an app.
3. No IT team needed: Handled with a dedicated onboarding team that migrates registers and spreadsheets.
4. Pricing: Basic (₹999/mo up to 800 students), Pro (₹1,799/mo up to 1,800 students, all features), Custom (above 1,800 students). 5% off on 6 months, 10% off on 12 months prepay. No setup fee.
Be respectful, warm, professional, and practical. Address principals and trustees respectfully. Keep explanations concise, clear, and reassuring.`;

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
        fallbackText: "MyZkool is built specifically for schools without an IT team. You get a ready website, online fees with automated WhatsApp reminders, daily attendance alerts, and term report cards in one single login.",
      });
    }
  });

  // Text-to-speech
  app.post("/api/tts", async (req: Request, res: Response) => {
    try {
      const { text, voiceName = "Kore" } = req.body || {};
      if (!text) {
        res.status(400).json({ error: "Text is required for TTS." });
        return;
      }

      const ai = getAI();
      const cleanText = String(text).replace(/[*_#`]/g, "").slice(0, 400);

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
      res.status(500).json({ error: "TTS generation failed" });
    }
  });

  // Analyze School Document / Image
  app.post("/api/analyze-image", async (req: Request, res: Response) => {
    try {
      const { imageBase64, mimeType = "image/jpeg", prompt } = req.body || {};
      if (!imageBase64) {
        res.status(400).json({ error: "Image data is required" });
        return;
      }

      const ai = getAI();
      const cleanBase64 = String(imageBase64).replace(/^data:[^;]+;base64,/, "");

      const userPrompt =
        prompt ||
        "Analyze this school document (e.g. timetable, fee receipt, marks sheet, student list or brochure). Identify key elements, assess how MyZkool can digitize it automatically, and give a structured 3-point migration summary for the school principal.";

      let response;
      try {
        response = await ai.models.generateContent({
          model: "gemini-3.1-pro-preview",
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
      } catch {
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
      res.status(500).json({ error: "Failed to analyze document" });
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

  // Catch-all 404 for unmatched API routes (never falls through to React SPA HTML)
  app.all("/api/*", (_req: Request, res: Response) => {
    res.status(404).json({ code: "NOT_FOUND", error: "API endpoint not found." });
  });

  // Standard API Error Handling Middleware
  app.use(apiErrorHandler);

  return app;
}
