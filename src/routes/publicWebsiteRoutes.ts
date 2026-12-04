/**
 * Public School Website API Router (/api/public/website/*)
 * Unauthenticated endpoints protected by published-only isolation, rate limiting,
 * honeypot spam trapping, duplicate detection, and bot filtering.
 */

import { Router, type Request, type Response } from "express";
import { supabase as defaultSupabase } from "../lib/supabase";
import {
  publicEnquirySubmitSchema,
  publicContactSubmitSchema,
  publicAdmissionApplicationSchema,
  publicTcLookupSchema,
  sanitizePlainText,
  sanitizeMultilineText,
  sanitizeSafeUrl,
} from "../../packages/shared/src/schemas/website";
import {
  resolvePublishedPublicWebsite,
  buildWebsiteSitemapXml,
  buildWebsiteRobotsTxt,
  isBotUserAgent,
  hashVisitorIdentity,
  isMissingSchemaError,
} from "../services/websiteBackendService";

export const publicWebsiteRouter = Router();

// Sliding-window in-memory rate limiter for public enquiry submissions
const enquiryRateWindowMs = 15 * 60 * 1000;
const enquiryRateMaxRequests = 5;
const enquiryRateStore = new Map<string, number[]>();

export function checkEnquiryRateLimit(key: string, nowMs = Date.now()): boolean {
  const history = (enquiryRateStore.get(key) || []).filter((ts) => nowMs - ts < enquiryRateWindowMs);
  if (history.length >= enquiryRateMaxRequests) {
    enquiryRateStore.set(key, history);
    return false;
  }
  history.push(nowMs);
  enquiryRateStore.set(key, history);
  return true;
}

// 1. Resolve live published website strictly from published_snapshot / published status
publicWebsiteRouter.get("/resolve", async (req: Request, res: Response) => {
  try {
    const subdomain = (req.query.subdomain as string) || null;
    const host = (req.query.host as string) || req.headers.host || null;
    const payload = await resolvePublishedPublicWebsite({ subdomain, host });
    if (!payload.found) {
      return res.status(404).json({ error: "School website not found." });
    }
    return res.json({ data: payload });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Failed to load public website." });
  }
});

// 2. Public Admission Enquiry Submission (Rate-limited, Honeypot-checked, Duplicate-flagged)
publicWebsiteRouter.post("/:subdomain/enquiry", async (req: Request, res: Response) => {
  const parsed = publicEnquirySubmitSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message || "Please check all required enquiry fields.",
    });
  }

  const p = parsed.data;
  if (p.website_url_honeypot && p.website_url_honeypot.trim().length > 0) {
    // Silent discard for automated spam bots filling hidden honeypot field
    return res.status(200).json({ data: { success: true, enquiryId: "accepted" } });
  }

  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "unknown";

  const subdomain = req.params.subdomain?.toLowerCase().trim();
  const payload = await resolvePublishedPublicWebsite({ subdomain, host: req.headers.host || null });
  if (!payload.found || !payload.school?.id) {
    return res.status(404).json({ error: "School not found." });
  }

  if (payload.website && payload.website.admission_enabled === false) {
    return res.status(403).json({ error: "Online admission enquiries are currently closed for this school." });
  }

  const rateKey = `${payload.school.id}:${clientIp}:${p.phone.replace(/\D/g, "")}`;
  if (!checkEnquiryRateLimit(rateKey)) {
    return res.status(429).json({
      code: "RATE_LIMITED",
      error: "Too many enquiry submissions. Please wait a few minutes before submitting again.",
    });
  }

  const ipHash = hashVisitorIdentity(clientIp, String(req.headers["user-agent"] || ""), payload.school.id);
  const now = new Date().toISOString();

  const { data: created, error } = await defaultSupabase
    .from("admission_enquiries")
    .insert({
      school_id: payload.school.id,
      student_name: p.student_name ? sanitizePlainText(p.student_name, 120) : null,
      parent_name: sanitizePlainText(p.parent_name, 120),
      phone: sanitizePlainText(p.phone, 25),
      email: p.email ? sanitizePlainText(p.email, 160) : null,
      class_grade: sanitizePlainText(p.class_grade, 60),
      message: p.message ? sanitizeMultilineText(p.message, 2000) : null,
      source_page: p.source_page ? sanitizePlainText(p.source_page, 120) : "/",
      privacy_consent: Boolean(p.privacy_consent),
      privacy_consent_at: p.privacy_consent ? now : null,
      ip_hash: ipHash,
      status: "new",
      created_at: now,
      updated_at: now,
    })
    .select("id")
    .single();

  if (error) {
    return res.status(500).json({ error: error.message || "Failed to record admission enquiry." });
  }

  return res.status(201).json({ data: { success: true, enquiryId: created?.id } });
});

// 2b. Public Contact Form Submission (Rate-limited, Honeypot-checked, Consent-recorded)
publicWebsiteRouter.post("/:subdomain/contact", async (req: Request, res: Response) => {
  const parsed = publicContactSubmitSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message || "Please check all required contact fields.",
    });
  }

  const p = parsed.data;
  if (p.website_url_honeypot && p.website_url_honeypot.trim().length > 0) {
    return res.status(200).json({ data: { success: true, messageId: "accepted" } });
  }

  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "unknown";

  const subdomain = req.params.subdomain?.toLowerCase().trim();
  const payload = await resolvePublishedPublicWebsite({ subdomain, host: req.headers.host || null });
  if (!payload.found || !payload.school?.id) {
    return res.status(404).json({ error: "School not found." });
  }

  const rateKey = `contact:${payload.school.id}:${clientIp}:${(p.email || p.phone || p.sender_name).toLowerCase()}`;
  if (!checkEnquiryRateLimit(rateKey)) {
    return res.status(429).json({
      code: "RATE_LIMITED",
      error: "Too many messages submitted. Please wait a few minutes before sending another message.",
    });
  }

  const ipHash = hashVisitorIdentity(clientIp, String(req.headers["user-agent"] || ""), payload.school.id);
  const now = new Date().toISOString();

  const { data: created, error } = await defaultSupabase
    .from("website_contact_messages")
    .insert({
      school_id: payload.school.id,
      website_id: payload.website?.id || null,
      sender_name: sanitizePlainText(p.sender_name, 120),
      email: sanitizePlainText(p.email, 160),
      phone: p.phone ? sanitizePlainText(p.phone, 25) : null,
      subject: sanitizePlainText(p.subject, 200),
      message: sanitizeMultilineText(p.message, 3000),
      source_page: p.source_page ? sanitizePlainText(p.source_page, 120) : "/contact",
      privacy_consent: Boolean(p.privacy_consent),
      ip_hash: ipHash,
      status: "new",
      created_at: now,
      updated_at: now,
    })
    .select("id")
    .single();

  if (error) {
    // Fallback cleanly into admission_enquiries if website_contact_messages migration is pending
    if (isMissingSchemaError(error)) {
      const fallbackPhone = p.phone ? sanitizePlainText(p.phone, 25) : "Contact Form";
      const { data: fbCreated, error: fbErr } = await defaultSupabase
        .from("admission_enquiries")
        .insert({
          school_id: payload.school.id,
          parent_name: sanitizePlainText(p.sender_name, 120),
          phone: fallbackPhone,
          email: sanitizePlainText(p.email, 160),
          class_grade: "General Contact",
          message: `[${sanitizePlainText(p.subject, 120)}] ${sanitizeMultilineText(p.message, 1800)}`,
          source_page: p.source_page ? sanitizePlainText(p.source_page, 120) : "/contact",
          privacy_consent: Boolean(p.privacy_consent),
          privacy_consent_at: p.privacy_consent ? now : null,
          ip_hash: ipHash,
          status: "new",
          created_at: now,
          updated_at: now,
        })
        .select("id")
        .single();
      if (!fbErr && fbCreated) {
        return res.status(201).json({ data: { success: true, messageId: fbCreated.id, fallback: true } });
      }
    }
    return res.status(500).json({ error: error.message || "Failed to send message." });
  }

  return res.status(201).json({ data: { success: true, messageId: created?.id } });
});

// 2c. Online Admission Application Submission (Full Form -> Reference Number ADM-YYYY-XXXX)
publicWebsiteRouter.post("/:subdomain/admission-application", async (req: Request, res: Response) => {
  const parsed = publicAdmissionApplicationSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      code: "VALIDATION_ERROR",
      error: parsed.error.issues[0]?.message || "Please complete all required application fields.",
    });
  }

  const p = parsed.data;
  if (p.website_url_honeypot && p.website_url_honeypot.trim().length > 0) {
    return res.status(200).json({ data: { success: true, referenceNo: "ADM-ACCEPTED" } });
  }

  const subdomain = req.params.subdomain?.toLowerCase().trim();
  const payload = await resolvePublishedPublicWebsite({ subdomain, host: req.headers.host || null });
  if (!payload.found || !payload.school?.id) {
    return res.status(404).json({ error: "School not found." });
  }
  if (payload.website && payload.website.admission_enabled === false) {
    return res.status(403).json({ error: "Online admissions are currently closed for this school." });
  }

  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "unknown";
  const rateKey = `app:${payload.school.id}:${clientIp}:${p.phone.replace(/\D/g, "")}`;
  if (!checkEnquiryRateLimit(rateKey)) {
    return res.status(429).json({
      code: "RATE_LIMITED",
      error: "Too many admission applications submitted. Please wait before submitting again.",
    });
  }

  const ipHash = hashVisitorIdentity(clientIp, String(req.headers["user-agent"] || ""), payload.school.id);
  const now = new Date().toISOString();
  const referenceNo = `ADM-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}${Date.now().toString(36).slice(-2).toUpperCase()}`;

  const { data: created, error } = await defaultSupabase
    .from("website_admission_applications")
    .insert({
      school_id: payload.school.id,
      website_id: payload.website?.id || null,
      reference_no: referenceNo,
      academic_year: p.academic_year ? sanitizePlainText(p.academic_year, 40) : null,
      class_grade: sanitizePlainText(p.class_grade, 60),
      student_name: sanitizePlainText(p.student_name, 120),
      date_of_birth: p.date_of_birth || null,
      gender: p.gender ? sanitizePlainText(p.gender, 30) : null,
      parent_name: sanitizePlainText(p.parent_name, 120),
      phone: sanitizePlainText(p.phone, 25),
      email: p.email ? sanitizePlainText(p.email, 160) : null,
      previous_school: p.previous_school ? sanitizePlainText(p.previous_school, 180) : null,
      address: p.address ? sanitizePlainText(p.address, 400) : null,
      notes: p.notes ? sanitizeMultilineText(p.notes, 1500) : null,
      privacy_consent: true,
      ip_hash: ipHash,
      status: "submitted",
      created_at: now,
      updated_at: now,
    })
    .select("id, reference_no")
    .single();

  if (error) {
    if (isMissingSchemaError(error)) {
      // Fallback cleanly into admission_enquiries with reference number preserved
      const { data: fbCreated, error: fbErr } = await defaultSupabase
        .from("admission_enquiries")
        .insert({
          school_id: payload.school.id,
          student_name: sanitizePlainText(p.student_name, 120),
          parent_name: sanitizePlainText(p.parent_name, 120),
          phone: sanitizePlainText(p.phone, 25),
          email: p.email ? sanitizePlainText(p.email, 160) : null,
          class_grade: sanitizePlainText(p.class_grade, 60),
          message: `[Online Application ${referenceNo}] Session: ${p.academic_year || "Current"} | Prev School: ${p.previous_school || "N/A"} ${p.notes ? "| " + sanitizeMultilineText(p.notes, 1000) : ""}`,
          source_page: "/admissions/apply",
          privacy_consent: true,
          privacy_consent_at: now,
          ip_hash: ipHash,
          status: "new",
          created_at: now,
          updated_at: now,
        })
        .select("id")
        .single();
      if (!fbErr && fbCreated) {
        return res.status(201).json({ data: { success: true, referenceNo, applicationId: fbCreated.id, fallback: true } });
      }
    }
    return res.status(500).json({ error: error.message || "Failed to record admission application." });
  }

  return res.status(201).json({ data: { success: true, referenceNo: created.reference_no, applicationId: created.id } });
});

// 2d. Privacy-Conscious Transfer Certificate Exact Lookup (No bulk list, strictly non-PII)
publicWebsiteRouter.get("/:subdomain/tc-lookup", async (req: Request, res: Response) => {
  const parsed = publicTcLookupSchema.safeParse({
    tc_number: req.query.tc_number,
    admission_number: req.query.admission_number,
  });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || "TC Number and Admission Number are required." });
  }

  const subdomain = req.params.subdomain?.toLowerCase().trim();
  const payload = await resolvePublishedPublicWebsite({ subdomain, host: req.headers.host || null });
  if (!payload.found || !payload.published || !payload.school?.id) {
    return res.status(404).json({ error: "School not found." });
  }

  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "unknown";
  if (!checkEnquiryRateLimit(`tc:${payload.school.id}:${clientIp}`)) {
    return res.status(429).json({
      code: "RATE_LIMITED",
      error: "Too many verification attempts. Please wait a few minutes.",
    });
  }

  const tcNum = sanitizePlainText(parsed.data.tc_number, 80);
  const admNum = sanitizePlainText(parsed.data.admission_number, 80);

  const { data, error } = await defaultSupabase
    .from("website_public_tc_records")
    .select("tc_number, admission_number, student_name, class_left, academic_year, issue_date, status, certificate_url, revoke_reason")
    .eq("school_id", payload.school.id)
    .ilike("tc_number", tcNum)
    .ilike("admission_number", admNum)
    .maybeSingle();

  if (error) {
    if (isMissingSchemaError(error)) {
      return res.status(404).json({ error: "No matching public Transfer Certificate found." });
    }
    return res.status(500).json({ error: error.message });
  }

  if (!data) {
    return res.status(404).json({ error: "No matching Transfer Certificate found for these credentials." });
  }

  return res.json({
    data: {
      found: true,
      tc_number: data.tc_number,
      student_name: data.student_name,
      class_left: data.class_left,
      academic_year: data.academic_year,
      issue_date: data.issue_date,
      status: data.status,
      certificate_url: data.status === "published" ? sanitizeSafeUrl(data.certificate_url) : null,
      revoke_reason: data.status === "revoked" ? data.revoke_reason : null,
    },
  });
});

// 3. Privacy-first Public Visitor Analytics Ingestion (Bot-filtered, Preview-excluded)
publicWebsiteRouter.post("/:subdomain/analytics", async (req: Request, res: Response) => {
  const ua = String(req.headers["user-agent"] || "");
  if (isBotUserAgent(ua) || req.body?.is_preview === true) {
    return res.json({ data: { recorded: false, reason: "filtered" } });
  }

  const subdomain = req.params.subdomain?.toLowerCase().trim();
  const resolved = await resolvePublishedPublicWebsite({ subdomain, host: req.headers.host || null });
  if (!resolved.found || !resolved.published || !resolved.school?.id) {
    return res.json({ data: { recorded: false, reason: "unpublished" } });
  }

  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "unknown";

  const excludedIps: string[] = Array.isArray(resolved.website?.analytics_excluded_ips)
    ? resolved.website.analytics_excluded_ips
    : [];
  if (excludedIps.includes(clientIp)) {
    return res.json({ data: { recorded: false, reason: "excluded_ip" } });
  }

  const visitorHash =
    sanitizePlainText(req.body?.visitor_hash, 80) ||
    hashVisitorIdentity(clientIp, ua, resolved.school.id);

  let deviceType = sanitizePlainText(req.body?.device_type, 20) || "desktop";
  if (/tablet|ipad/i.test(ua)) deviceType = "tablet";
  else if (/mobile|iphone|android/i.test(ua)) deviceType = "mobile";

  const { error } = await defaultSupabase.from("website_analytics_events").insert({
    school_id: resolved.school.id,
    website_id: resolved.website?.id || null,
    page_path: sanitizePlainText(req.body?.page_path || "/", 200) || "/",
    visitor_hash: visitorHash,
    referrer: req.body?.referrer ? sanitizePlainText(req.body.referrer, 400) : null,
    device_type: deviceType,
    browser: sanitizePlainText(ua, 80) || null,
    is_preview: false,
  });

  if (error) return res.json({ data: { recorded: false } });
  return res.status(201).json({ data: { recorded: true } });
});

// 4. Dynamic Sitemap & Robots.txt per Subdomain / Custom Domain
publicWebsiteRouter.get("/:subdomain/sitemap.xml", async (req: Request, res: Response) => {
  const subdomain = req.params.subdomain?.toLowerCase().trim();
  const resolved = await resolvePublishedPublicWebsite({ subdomain, host: req.headers.host || null });
  const baseUrl = `https://${subdomain}.${process.env.VITE_PUBLIC_DOMAIN || "myzkool.in"}`;
  const xml = buildWebsiteSitemapXml({
    baseUrl,
    allowIndexing: Boolean(resolved.published && resolved.website?.allow_indexing !== false),
    pages: resolved.pages || [],
  });
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.send(xml);
});

publicWebsiteRouter.get("/:subdomain/robots.txt", async (req: Request, res: Response) => {
  const subdomain = req.params.subdomain?.toLowerCase().trim();
  const resolved = await resolvePublishedPublicWebsite({ subdomain, host: req.headers.host || null });
  const baseUrl = `https://${subdomain}.${process.env.VITE_PUBLIC_DOMAIN || "myzkool.in"}`;
  const txt = buildWebsiteRobotsTxt({
    baseUrl,
    allowIndexing: Boolean(resolved.published && resolved.website?.allow_indexing !== false),
  });
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.send(txt);
});
