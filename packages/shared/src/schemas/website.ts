import { z } from "zod";

export const SECTION_SCHEMA_VERSION = 1;

export const WEBSITE_SECTION_TYPES = [
  "header_nav",
  "hero",
  "admission_announcement",
  "quick_links",
  "about",
  "school_history",
  "vision_mission",
  "principal",
  "chairman",
  "management_committee",
  "board_affiliation",
  "stats",
  "programmes",
  "curriculum",
  "facilities",
  "infrastructure_showcase",
  "faculty",
  "achievements",
  "academic_results",
  "board_toppers",
  "academic_calendar",
  "school_timings",
  "school_houses",
  "clubs_activities",
  "student_council",
  "gallery",
  "video_gallery",
  "image_carousel",
  "image_with_text",
  "news",
  "events",
  "testimonials",
  "admission_cta_banner",
  "admission_process",
  "eligibility_criteria",
  "required_documents",
  "admission_enquiry",
  "online_admission_form",
  "fee_structure",
  "transport_info",
  "student_life",
  "faq",
  "downloads",
  "mandatory_disclosure",
  "tc_search",
  "annual_reports",
  "contact",
  "contact_form",
  "custom_cta",
  "divider_spacer",
  "maps",
  "rich_content",
  "footer",
  // Legacy keys preserved for backwards compatibility
  "academics",
  "admission_cta",
  "contact_footer",
] as const;

export type WebsiteSectionType = (typeof WEBSITE_SECTION_TYPES)[number];

/**
 * Strips script tags, event handlers, and unsafe HTML markup to prevent XSS.
 */
export function sanitizePlainText(value: unknown, maxLength = 5000): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/javascript:/gi, "")
    .replace(/on\w+\s*=/gi, "")
    .trim()
    .slice(0, maxLength);
}

/**
 * Sanitizes rich/multiline text while preserving line breaks and safe punctuation.
 */
export function sanitizeMultilineText(value: unknown, maxLength = 20000): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<\/?(?:object|embed|form|input|button|meta|link|base)[^>]*>/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .trim()
    .slice(0, maxLength);
}

/**
 * Allows only safe http(s), relative paths (/), mailto:, tel:, or data:image/... URLs.
 */
export function sanitizeSafeUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (["http:", "https:", "mailto:", "tel:"].includes(parsed.protocol)) {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}

/**
 * Validates and extracts a safe Google Maps embed URL from a direct URL or <iframe> embed snippet.
 */
export function sanitizeGoogleMapsEmbedUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  let raw = value.trim();
  if (!raw) return "";
  const iframeSrcMatch = raw.match(/src=["']([^"']+)["']/i);
  if (iframeSrcMatch?.[1]) {
    raw = iframeSrcMatch[1];
  }
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    const isGoogleMapsHost =
      host === "www.google.com" ||
      host === "maps.google.com" ||
      host === "google.com" ||
      host === "www.google.co.in" ||
      host === "maps.google.co.in";
    if (parsed.protocol === "https:" && isGoogleMapsHost) {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}

/**
 * Validates and normalizes YouTube / Vimeo URLs into safe embed/watch URLs.
 */
export function sanitizeSafeVideoUrl(value: unknown): { embedUrl: string; thumbnailUrl?: string } | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();

    // YouTube watch / short / embed
    if (host === "youtu.be") {
      const id = parsed.pathname.replace(/^\/+/, "").split("/")[0];
      if (/^[A-Za-z0-9_-]{6,20}$/.test(id)) {
        return {
          embedUrl: `https://www.youtube.com/embed/${id}`,
          thumbnailUrl: `https://img.youtube.com/vi/${id}/hqdefault.jpg`,
        };
      }
    }
    if (host === "www.youtube.com" || host === "youtube.com" || host === "www.youtube-nocookie.com") {
      let id = parsed.searchParams.get("v") || "";
      if (!id && parsed.pathname.startsWith("/embed/")) {
        id = parsed.pathname.slice(7).split("/")[0];
      } else if (!id && parsed.pathname.startsWith("/shorts/")) {
        id = parsed.pathname.slice(8).split("/")[0];
      }
      if (/^[A-Za-z0-9_-]{6,20}$/.test(id)) {
        return {
          embedUrl: `https://www.youtube.com/embed/${id}`,
          thumbnailUrl: `https://img.youtube.com/vi/${id}/hqdefault.jpg`,
        };
      }
    }
    // Vimeo
    if (host === "vimeo.com" || host === "www.vimeo.com" || host === "player.vimeo.com") {
      const match = parsed.pathname.match(/\/(?:video\/)?(\d{5,15})/);
      if (match?.[1]) {
        return { embedUrl: `https://player.vimeo.com/video/${match[1]}` };
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Sanitizes custom CSS to disallow @import external exfiltration, expression(), and javascript:.
 */
export function sanitizeCustomCss(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/@import[^;]+;?/gi, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/<\/?[^>]+>/g, "")
    .trim()
    .slice(0, 8000);
}

export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/, "Invalid hex color code (e.g. #2158E0)");

export const pageSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((s) => s.replace(/^\/+|\/+$/g, ""))
  .refine(
    (s) => s === "home" || /^[a-z0-9][a-z0-9-]{0,40}(?:\/[a-z0-9][a-z0-9-]{0,40}){0,3}$/.test(s),
    "Slug must be lowercase letters, numbers, hyphens, or clean nested segments (e.g. about/history)."
  );

export const sectionSpacingSchema = z.enum(["compact", "normal", "spacious"]).default("normal");

export const heroSlideSchema = z
  .object({
    id: z.string().min(1).max(80),
    imageUrl: z.string().max(2000000).optional(),
    title: z.string().max(240).optional(),
    subtitle: z.string().max(400).optional(),
    badgeText: z.string().max(100).optional(),
    ctaText: z.string().max(100).optional(),
    ctaUrl: z.string().max(500).optional(),
  })
  .passthrough();

export const sectionItemSchema = z
  .object({
    id: z.string().min(1).max(80),
    title: z.string().max(200).optional(),
    subtitle: z.string().max(200).optional(),
    description: z.string().max(3000).optional(),
    value: z.string().max(200).optional(),
    label: z.string().max(150).optional(),
    role: z.string().max(150).optional(),
    author: z.string().max(150).optional(),
    quote: z.string().max(1500).optional(),
    question: z.string().max(300).optional(),
    answer: z.string().max(2500).optional(),
    category: z.string().max(80).optional(),
    imageUrl: z.string().max(2000000).optional(),
    videoUrl: z.string().max(1000).optional(),
    fileUrl: z.string().max(1000).optional(),
    linkUrl: z.string().max(1000).optional(),
    badge: z.string().max(80).optional(),
    dateLabel: z.string().max(100).optional(),
    amountLabel: z.string().max(120).optional(),
    consentConfirmed: z.boolean().optional(),
  })
  .passthrough();

export const websiteSectionBlockSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.enum(WEBSITE_SECTION_TYPES),
  label: z.string().min(1).max(120),
  description: z.string().max(300).optional(),
  isEnabled: z.boolean().default(true),
  canDisable: z.boolean().optional(),
  order: z.number().int().min(0).max(200).default(0),
  variant: z.string().max(60).optional(),
  settings: z
    .object({
      heading: z.string().max(240).optional(),
      subheading: z.string().max(400).optional(),
      description: z.string().max(12000).optional(),
      visionText: z.string().max(4000).optional(),
      missionText: z.string().max(4000).optional(),
      badgeText: z.string().max(100).optional(),
      ctaText: z.string().max(100).optional(),
      ctaUrl: z.string().max(500).optional(),
      secondaryCtaText: z.string().max(100).optional(),
      secondaryCtaUrl: z.string().max(500).optional(),
      imageUrl: z.string().max(2000000).optional(),
      personName: z.string().max(150).optional(),
      personTitle: z.string().max(150).optional(),
      backgroundColor: z.string().max(40).optional(),
      textColor: z.string().max(40).optional(),
      spacing: sectionSpacingSchema.optional(),
      mapEmbedUrl: z.string().max(2000).optional(),
      slides: z.array(heroSlideSchema).max(12).optional(),
      items: z.array(sectionItemSchema).max(100).optional(),
    })
    .passthrough()
    .default({}),
});

export type WebsiteSectionBlock = z.infer<typeof websiteSectionBlockSchema>;

export const socialLinksSchema = z.object({
  facebook: z.string().max(300).optional(),
  twitter: z.string().max(300).optional(),
  instagram: z.string().max(300).optional(),
  youtube: z.string().max(300).optional(),
  linkedin: z.string().max(300).optional(),
});

export const websiteDraftUpdateSchema = z
  .object({
    site_name: z.string().trim().min(2, "Site name must be at least 2 characters").max(160).optional(),
    tagline: z.string().max(240).nullable().optional(),
    logo_url: z.string().max(2000000).nullable().optional(),
    favicon_url: z.string().max(2000000).nullable().optional(),
    primary_color: hexColorSchema.optional(),
    secondary_color: hexColorSchema.optional(),
    accent_color: hexColorSchema.optional(),
    about_text: z.string().max(10000).nullable().optional(),
    contact_email: z.union([z.string().email(), z.literal(""), z.null()]).optional(),
    contact_phone: z.string().max(40).nullable().optional(),
    address: z.string().max(500).nullable().optional(),
    city: z.string().max(120).nullable().optional(),
    state: z.string().max(120).nullable().optional(),
    postal_code: z.string().max(20).nullable().optional(),
    admission_enabled: z.boolean().optional(),
    parent_portal_enabled: z.boolean().optional(),
    theme_id: z.string().max(60).optional(),
    header_style: z.enum(["standard", "centered", "minimal"]).optional(),
    footer_style: z.enum(["standard", "rich", "compact"]).optional(),
    font_family: z.string().max(120).optional(),
    seo_title: z.string().max(160).nullable().optional(),
    seo_description: z.string().max(320).nullable().optional(),
    og_image_url: z.string().max(2000000).nullable().optional(),
    allow_indexing: z.boolean().optional(),
    maintenance_mode: z.boolean().optional(),
    maintenance_message: z.string().max(500).nullable().optional(),
    office_hours: z.string().max(200).nullable().optional(),
    google_maps_embed_url: z.string().max(2000).nullable().optional(),
    social_links: socialLinksSchema.optional(),
    custom_css: z.string().max(8000).nullable().optional(),
  })
  .strict();

export const websitePageCreateSchema = z.object({
  title: z.string().trim().min(1, "Page title is required").max(120),
  slug: pageSlugSchema,
  page_type: z.string().trim().min(1).max(60).default("standard"),
  is_enabled: z.boolean().default(true),
  status: z.enum(["draft", "published"]).default("published"),
  show_in_navigation: z.boolean().default(true),
  show_in_footer: z.boolean().default(false),
  parent_page_id: z.string().uuid().nullable().optional(),
  featured_image: z.string().max(2000000).nullable().optional(),
  seo_title: z.string().max(160).nullable().optional(),
  seo_description: z.string().max(320).nullable().optional(),
  allow_indexing: z.boolean().default(true),
  sort_order: z.number().int().min(0).max(500).optional(),
  draft_sections: z.array(websiteSectionBlockSchema).max(40).optional(),
  content: z.record(z.string(), z.unknown()).optional(),
});

export const websitePageUpdateSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  slug: pageSlugSchema.optional(),
  page_type: z.string().trim().min(1).max(60).optional(),
  is_enabled: z.boolean().optional(),
  status: z.enum(["draft", "published"]).optional(),
  show_in_navigation: z.boolean().optional(),
  show_in_footer: z.boolean().optional(),
  parent_page_id: z.string().uuid().nullable().optional(),
  featured_image: z.string().max(2000000).nullable().optional(),
  seo_title: z.string().max(160).nullable().optional(),
  seo_description: z.string().max(320).nullable().optional(),
  canonical_url: z.string().max(500).nullable().optional(),
  allow_indexing: z.boolean().optional(),
  sort_order: z.number().int().min(0).max(500).optional(),
  draft_sections: z.array(websiteSectionBlockSchema).max(40).optional(),
  content: z.record(z.string(), z.unknown()).optional(),
});

export const websitePageReorderSchema = z.object({
  orderedPageIds: z.array(z.string().uuid()).min(1).max(100),
});

export const websitePostSchema = z.object({
  title: z.string().trim().min(2, "Title is required").max(200),
  description: z.string().trim().min(2, "Description is required").max(20000),
  category: z.enum(["news", "notice", "event", "announcement"]),
  featured_image: z.string().max(2000000).nullable().optional(),
  attachment_url: z.string().max(2000).nullable().optional(),
  attachment_name: z.string().max(200).nullable().optional(),
  event_date: z.string().nullable().optional(),
  publication_date: z.string().optional(),
  expiry_date: z.string().nullable().optional(),
  priority: z.enum(["normal", "important", "urgent"]).default("normal"),
  is_featured: z.boolean().default(false),
  is_pinned: z.boolean().default(false),
  is_published: z.boolean().default(true),
  status: z.enum(["draft", "published", "archived"]).optional(),
});

export const websitePostUpdateSchema = websitePostSchema.partial();

export const publicEnquirySubmitSchema = z.object({
  student_name: z.string().trim().max(120).optional(),
  parent_name: z.string().trim().min(2, "Parent / guardian name is required").max(120),
  phone: z
    .string()
    .trim()
    .regex(/^[+\d][\d\s-]{7,18}$/, "Please enter a valid 10-digit contact phone number"),
  email: z.union([z.string().trim().email("Invalid email address"), z.literal("")]).optional(),
  class_grade: z.string().trim().min(1, "Seeking class is required").max(60),
  message: z.string().trim().max(2000).optional(),
  source_page: z.string().trim().max(120).optional(),
  privacy_consent: z.boolean().default(true),
  website_url_honeypot: z.string().max(200).optional(), // Spam trap (must stay empty)
});

export const enquiryStatusUpdateSchema = z.object({
  status: z.enum(["new", "contacted", "follow-up", "follow_up", "admission_in_progress", "converted", "closed"]),
  internal_notes: z.string().max(4000).nullable().optional(),
  assigned_to: z.string().uuid().nullable().optional(),
  follow_up_at: z.string().nullable().optional(),
});

export const mediaUploadSchema = z.object({
  file_name: z.string().trim().min(1).max(200),
  mime_type: z.enum(["image/jpeg", "image/jpg", "image/png", "image/webp", "application/pdf"]),
  base64_content: z.string().min(10).max(8_000_000),
  category: z.string().trim().max(60).default("general"),
  folder: z.string().trim().max(60).default("general"),
  alt_text: z.string().trim().max(240).optional(),
  website_id: z.string().uuid().nullable().optional(),
  contains_identifiable_students: z.boolean().optional(),
  photo_consent_confirmed: z.boolean().optional(),
});

export const mediaUpdateSchema = z.object({
  alt_text: z.string().trim().max(240).nullable().optional(),
  folder: z.string().trim().max(60).optional(),
  category: z.string().trim().max(60).optional(),
  contains_identifiable_students: z.boolean().optional(),
  photo_consent_confirmed: z.boolean().optional(),
});

export const publicContactSubmitSchema = z.object({
  sender_name: z.string().trim().min(2, "Your name is required").max(120),
  phone: z.string().trim().max(25).optional(),
  email: z.union([z.string().trim().email("Invalid email address"), z.literal("")]).optional(),
  subject: z.string().trim().min(2, "Subject is required").max(160).default("General Inquiry"),
  message: z.string().trim().min(5, "Please enter your message").max(3000),
  source_page: z.string().trim().max(120).optional(),
  privacy_consent: z.boolean().default(true),
  website_url_honeypot: z.string().max(200).optional(),
});

export const websiteDocumentSchema = z.object({
  title: z.string().trim().min(2, "Document title is required").max(200),
  description: z.string().trim().max(1000).nullable().optional(),
  category: z
    .enum([
      "circular",
      "prospectus",
      "disclosure",
      "mandatory_disclosure",
      "calendar",
      "form",
      "admission_form",
      "syllabus",
      "affiliation_letter",
      "society_registration",
      "noc_state",
      "rte_recognition",
      "building_safety",
      "fire_safety",
      "deo_self_certification",
      "water_health_sanitation",
      "fee_structure_pdf",
      "academic_calendar_pdf",
      "smc_list",
      "pta_list",
      "annual_report",
      "other",
    ])
    .default("circular"),
  file_url: z.string().trim().min(5).max(2000),
  file_name: z.string().trim().max(200).nullable().optional(),
  file_size: z.number().int().min(0).nullable().optional(),
  file_size_bytes: z.number().int().min(0).nullable().optional(),
  academic_year: z.string().trim().max(40).nullable().optional(),
  certificate_number: z.string().trim().max(120).nullable().optional(),
  issuing_authority: z.string().trim().max(200).nullable().optional(),
  issue_date: z.string().trim().max(40).nullable().optional(),
  expiry_date: z.string().trim().max(40).nullable().optional(),
  verification_status: z.enum(["pending", "verified", "expired"]).optional(),
  is_mandatory_disclosure: z.boolean().default(false),
  sort_order: z.number().int().min(0).max(500).default(0),
  is_published: z.boolean().default(true),
});

export const websiteDocumentUpdateSchema = websiteDocumentSchema.partial();

export const cbseDisclosureUpdateSchema = z.object({
  academic_year: z.string().trim().max(40).optional(),
  is_applicable: z.boolean().optional(),
  general_info: z.record(z.string(), z.any()).optional(),
  academics_info: z.record(z.string(), z.any()).optional(),
  staff_info: z.record(z.string(), z.any()).optional(),
  infrastructure_info: z.record(z.string(), z.any()).optional(),
  checklist_applicability: z.record(z.string(), z.boolean()).optional(),
  is_published: z.boolean().optional(),
  mark_reviewed: z.boolean().optional(),
});

export const annualReportSchema = z.object({
  academic_year: z.string().trim().min(4).max(40),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(1000).nullable().optional(),
  file_url: z.string().trim().min(5).max(2000),
  file_name: z.string().trim().max(200).nullable().optional(),
  published_at: z.string().trim().max(40).optional(),
  submission_deadline: z.string().trim().max(40).nullable().optional(),
  is_published: z.boolean().default(true),
});

export const annualReportUpdateSchema = annualReportSchema.partial();

export const publicTcCreateSchema = z.object({
  erp_tc_id: z.string().uuid().nullable().optional(),
  tc_number: z.string().trim().min(2, "TC Number is required").max(80),
  admission_number: z.string().trim().min(1, "Admission Number is required").max(80),
  student_name: z.string().trim().min(2, "Student Name is required").max(160),
  class_left: z.string().trim().max(60).nullable().optional(),
  academic_year: z.string().trim().max(40).nullable().optional(),
  issue_date: z.string().trim().min(4).max(40),
  certificate_url: z.string().trim().max(2000).nullable().optional(),
});

export const publicTcLookupSchema = z.object({
  tc_number: z.string().trim().min(2, "Enter TC Number").max(80),
  admission_number: z.string().trim().min(1, "Enter Admission Number").max(80),
});

export const navigationItemSchema = z.object({
  label: z.string().trim().min(1, "Menu label is required").max(80),
  target_type: z.enum(["page", "external", "anchor"]).default("page"),
  page_id: z.string().uuid().nullable().optional(),
  url: z.string().trim().min(1).max(1000),
  parent_id: z.string().uuid().nullable().optional(),
  location: z.enum(["header", "footer", "both"]).default("header"),
  sort_order: z.number().int().min(0).max(500).default(0),
  open_in_new_tab: z.boolean().default(false),
  is_enabled: z.boolean().default(true),
});

export const navigationItemUpdateSchema = navigationItemSchema.partial();

export const publicAdmissionApplicationSchema = z.object({
  academic_year: z.string().trim().max(40).optional(),
  class_grade: z.string().trim().min(1, "Please select a class").max(60),
  student_name: z.string().trim().min(2, "Student name is required").max(120),
  date_of_birth: z.string().trim().max(40).optional(),
  gender: z.string().trim().max(30).optional(),
  parent_name: z.string().trim().min(2, "Parent/Guardian name is required").max(120),
  phone: z.string().trim().min(7, "Enter a valid phone number").max(25),
  email: z.union([z.string().trim().email("Invalid email address"), z.literal("")]).optional(),
  previous_school: z.string().trim().max(180).optional(),
  address: z.string().trim().max(400).optional(),
  notes: z.string().trim().max(1500).optional(),
  privacy_consent: z.boolean().refine((v) => v === true, "Consent is required to submit application"),
  website_url_honeypot: z.string().max(200).optional(),
});

export const domainUpdateSchema = z.object({
  custom_domain: z
    .string()
    .trim()
    .toLowerCase()
    .nullable()
    .refine(
      (val) =>
        !val ||
        /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(
          val.replace(/^https?:\/\//, "").replace(/\/+$/, "")
        ),
      "Enter a valid domain name such as www.greenwoodschool.in"
    ),
});
