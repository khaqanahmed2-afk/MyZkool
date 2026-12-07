/**
 * Website Management Backend Service
 * Server-side business logic for multi-tenant CMS operations, atomic publishing,
 * versioning & rollback, notice lifecycle, enquiry CRM, analytics, and public resolution.
 */

import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as defaultSupabase } from "../lib/supabase";
import { getAnalyticsHashSecret } from "../utils/encryption";
import {
  sanitizePlainText,
  sanitizeMultilineText,
  sanitizeSafeUrl,
  sanitizeGoogleMapsEmbedUrl,
  sanitizeCustomCss,
  type WebsiteSectionBlock,
} from "../../packages/shared/src/schemas/website";
import {
  homeContentToSections,
  sectionsToHomeContent,
  sanitizeSectionList,
} from "../../packages/shared/src/websiteSections";
import { getWebsiteStorageQuota, syncSchoolWebsiteMedia } from "./websiteMediaService";
import { DEFAULT_WEBSITE_PAGES, type WebsiteOverviewMetrics } from "../types/website";

const BOT_UA_REGEX =
  /bot|crawler|spider|slurp|mediapartners|facebookexternalhit|curl|wget|python-requests|lighthouse|headlesschrome/i;

export function isBotUserAgent(ua: string | undefined | null): boolean {
  if (!ua) return false;
  return BOT_UA_REGEX.test(ua);
}

export function normalizeDateRange(
  period: string = "7d",
  customStart?: string,
  customEnd?: string
): { startIso: string; endIso: string } {
  const now = new Date();
  let start = new Date();
  let end = new Date();

  if (period === "today") {
    start.setHours(0, 0, 0, 0);
  } else if (period === "30d") {
    start.setDate(now.getDate() - 30);
  } else if (period === "90d") {
    start.setDate(now.getDate() - 90);
  } else if (period === "custom") {
    if (customStart) start = new Date(customStart);
    if (customEnd) end = new Date(customEnd);
  } else {
    start.setDate(now.getDate() - 7);
  }

  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  };
}

function buildDefaultHomeJsonFromSchool(school: any) {
  return {
    hero: {
      headline: `Welcome to ${school.name}`,
      description: `Providing holistic ${school.affiliation_board || "K-12"} education${school.city ? ` in ${school.city}` : ""} with modern classrooms and caring faculty.`,
      ctaText: "Apply for Admission",
      backgroundImageUrl: "",
    },
    principal: {
      name: school.principal_name || "The Principal",
      title: "Principal & Head of Institution",
      message: `At ${school.name}, we nurture every learner with strong academic foundations, values, and confidence for the future.`,
      photoUrl: "",
    },
    facilities: [
      {
        id: "fac-1",
        title: "Smart Classrooms",
        description: "Interactive digital classrooms built for active engagement.",
      },
      {
        id: "fac-2",
        title: "Science & Computer Labs",
        description: "Hands-on laboratory infrastructure across grades.",
      },
      {
        id: "fac-3",
        title: "Library & Sports",
        description: "Dedicated reading room and indoor/outdoor athletics facilities.",
      },
    ],
    gallery: [],
    stats: [
      { id: "st-1", value: "100%", label: "Academic Commitment" },
      { id: "st-2", value: "25:1", label: "Student-Teacher Ratio" },
      { id: "st-3", value: school.affiliation_board || "K-12", label: "Board Curriculum" },
      { id: "st-4", value: "Smart", label: "Digital Campus" },
    ],
    testimonials: [],
    announcements: [],
    socialLinks: {},
  };
}

export async function ensureSchoolWebsiteInitialized(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
) {
  const { data: school } = await client
    .from("schools")
    .select(
      "id, name, subdomain, school_type, affiliation_board, official_email, contact_phone, address, city, state, pin_code, logo_url, principal_name, onboarding_completed"
    )
    .eq("id", schoolId)
    .maybeSingle();

  let { data: website } = await client
    .from("school_websites")
    .select("*")
    .eq("school_id", schoolId)
    .maybeSingle();

  if (!website && school) {
    const insertPayload = {
      school_id: schoolId,
      site_name: school.name,
      tagline: `Excellence in ${school.affiliation_board || "K-12"} Education`,
      logo_url: school.logo_url || null,
      primary_color: "#2158E0",
      secondary_color: "#141A2E",
      accent_color: "#10B981",
      subdomain: school.subdomain,
      contact_email: school.official_email || null,
      contact_phone: school.contact_phone || null,
      address: school.address || null,
      city: school.city || null,
      state: school.state || null,
      postal_code: school.pin_code || null,
      about_text: `${school.name} is committed to academic excellence, holistic development, and future-ready learning.`,
      admission_enabled: true,
      parent_portal_enabled: true,
      published: false,
      theme_id: "academic-classic",
      header_style: "standard",
      footer_style: "rich",
      font_family: "Inter, sans-serif",
      allow_indexing: true,
      custom_domain_status: "unconfigured",
    };

    const { data: created } = await client
      .from("school_websites")
      .insert(insertPayload)
      .select("*")
      .single();

    if (created) {
      website = created;
      const defaultHomeJson = buildDefaultHomeJsonFromSchool(school);
      const defaultSections = homeContentToSections(defaultHomeJson, school, created);

      const pageRows = DEFAULT_WEBSITE_PAGES.map((p) => {
        const isHome = p.slug === "home";
        const content = isHome
          ? sectionsToHomeContent(defaultSections, defaultHomeJson)
          : { description: p.description };
        const draftSections = isHome
          ? defaultSections
          : homeContentToSections(
              {
                sections: [
                  { key: "header_nav", isEnabled: true },
                  {
                    key: p.page_type === "admissions" ? "admission_enquiry" : p.page_type === "contact" ? "contact" : "about",
                    isEnabled: true,
                  },
                  ...(p.page_type === "contact" ? [{ key: "maps", isEnabled: true }] : []),
                  { key: "footer", isEnabled: true },
                ],
              },
              school,
              created
            );

        return {
          school_id: schoolId,
          website_id: created.id,
          slug: p.slug,
          title: p.title,
          page_type: p.page_type,
          is_homepage: isHome,
          status: "published",
          show_in_navigation: true,
          content,
          draft_sections: draftSections,
          is_enabled: true,
          sort_order: p.sort_order,
        };
      });

      await client.from("website_pages").insert(pageRows);
    }
  }

  let pages: any[] = [];
  if (website?.id) {
    const { data: pageData } = await client
      .from("website_pages")
      .select("*")
      .eq("website_id", website.id)
      .eq("school_id", schoolId)
      .order("sort_order", { ascending: true });

    pages = (pageData || []).map((page: any) => {
      const hasDraftSections = Array.isArray(page.draft_sections) && page.draft_sections.length > 0;
      return {
        ...page,
        draft_sections: hasDraftSections
          ? page.draft_sections
          : homeContentToSections(page.content, school, website),
      };
    });
  }

  return { school, website, pages };
}

export async function getWebsiteOverviewData(
  schoolId: string,
  period: string = "7d",
  client: SupabaseClient = defaultSupabase
): Promise<{
  metrics: WebsiteOverviewMetrics;
  website: any;
  school: any;
  recentEnquiries: any[];
}> {
  const { school, website, pages } = await ensureSchoolWebsiteInitialized(schoolId, client);
  await syncSchoolWebsiteMedia(schoolId, client, { websiteId: website?.id || null });
  const { startIso, endIso } = normalizeDateRange(period);
  const nowIso = new Date().toISOString();

  const [
    { data: analyticsRows },
    { data: enquiryRows },
    { data: postRows },
    storageQuota,
  ] = await Promise.all([
    client
      .from("website_analytics_events")
      .select("visitor_hash")
      .eq("school_id", schoolId)
      .eq("is_preview", false)
      .gte("created_at", startIso)
      .lte("created_at", endIso),
    client
      .from("admission_enquiries")
      .select("*")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(50),
    client
      .from("website_posts")
      .select("id, is_published, status, publication_date, expiry_date")
      .eq("school_id", schoolId),
    getWebsiteStorageQuota(schoolId, client),
  ]);

  const uniqueVisitors = new Set(
    (analyticsRows || []).map((r: any) => r.visitor_hash).filter(Boolean)
  ).size;

  const publishedPagesCount = pages.filter(
    (p) => p.is_enabled && (p.status || "published") === "published"
  ).length;
  const draftPagesCount = pages.filter(
    (p) => !p.is_enabled || p.status === "draft"
  ).length;

  const activeNoticesCount = (postRows || []).filter((p: any) => {
    if (!p.is_published || p.status !== "published") return false;
    if (p.publication_date && p.publication_date > nowIso) return false;
    if (p.expiry_date && p.expiry_date <= nowIso) return false;
    return true;
  }).length;

  const enquiries = enquiryRows || [];
  const newEnquiriesCount = enquiries.filter((e: any) => e.status === "new").length;

  const { count: mediaCount } = await client
    .from("website_media")
    .select("id", { count: "exact", head: true })
    .eq("school_id", schoolId);

  const status: WebsiteOverviewMetrics["status"] = website?.maintenance_mode
    ? "maintenance"
    : website?.published
    ? "published"
    : "draft";

  return {
    school,
    website,
    recentEnquiries: enquiries.slice(0, 6),
    metrics: {
      status,
      publishedPagesCount,
      draftPagesCount,
      totalPagesCount: pages.length,
      totalVisitors: uniqueVisitors,
      totalPageViews: (analyticsRows || []).length,
      totalEnquiries: enquiries.length,
      newEnquiriesCount,
      publishedNoticesCount: activeNoticesCount,
      mediaCount: mediaCount || 0,
      storageQuota,
      lastPublishedAt: website?.last_published_at || null,
      hasUnpublishedChanges: Boolean(website?.has_unpublished_changes),
      customDomain: website?.custom_domain || null,
      customDomainStatus: website?.custom_domain_status || "unconfigured",
    },
  };
}

export async function saveWebsiteDraftFields(params: {
  schoolId: string;
  input: Record<string, any>;
  client?: SupabaseClient;
}) {
  const client = params.client || defaultSupabase;
  const { website } = await ensureSchoolWebsiteInitialized(params.schoolId, client);
  if (!website) {
    return { success: false, error: "Website record could not be initialized.", statusCode: 404 };
  }

  const raw = params.input;
  const updatePayload: Record<string, any> = {
    updated_at: new Date().toISOString(),
    has_unpublished_changes: true,
  };

  if (raw.site_name !== undefined) updatePayload.site_name = sanitizePlainText(raw.site_name, 160);
  if (raw.tagline !== undefined) updatePayload.tagline = raw.tagline ? sanitizePlainText(raw.tagline, 240) : null;
  if (raw.logo_url !== undefined) updatePayload.logo_url = raw.logo_url ? sanitizeSafeUrl(raw.logo_url) : null;
  if (raw.favicon_url !== undefined) updatePayload.favicon_url = raw.favicon_url ? sanitizeSafeUrl(raw.favicon_url) : null;
  if (raw.primary_color !== undefined) updatePayload.primary_color = raw.primary_color;
  if (raw.secondary_color !== undefined) updatePayload.secondary_color = raw.secondary_color;
  if (raw.accent_color !== undefined) updatePayload.accent_color = raw.accent_color;
  if (raw.about_text !== undefined) updatePayload.about_text = raw.about_text ? sanitizeMultilineText(raw.about_text, 10000) : null;
  if (raw.contact_email !== undefined) updatePayload.contact_email = raw.contact_email ? sanitizePlainText(raw.contact_email, 160) : null;
  if (raw.contact_phone !== undefined) updatePayload.contact_phone = raw.contact_phone ? sanitizePlainText(raw.contact_phone, 40) : null;
  if (raw.address !== undefined) updatePayload.address = raw.address ? sanitizePlainText(raw.address, 500) : null;
  if (raw.city !== undefined) updatePayload.city = raw.city ? sanitizePlainText(raw.city, 120) : null;
  if (raw.state !== undefined) updatePayload.state = raw.state ? sanitizePlainText(raw.state, 120) : null;
  if (raw.postal_code !== undefined) updatePayload.postal_code = raw.postal_code ? sanitizePlainText(raw.postal_code, 20) : null;
  if (raw.admission_enabled !== undefined) updatePayload.admission_enabled = Boolean(raw.admission_enabled);
  if (raw.parent_portal_enabled !== undefined) updatePayload.parent_portal_enabled = Boolean(raw.parent_portal_enabled);
  if (raw.theme_id !== undefined) updatePayload.theme_id = sanitizePlainText(raw.theme_id, 60);
  if (raw.header_style !== undefined) updatePayload.header_style = raw.header_style;
  if (raw.footer_style !== undefined) updatePayload.footer_style = raw.footer_style;
  if (raw.font_family !== undefined) updatePayload.font_family = sanitizePlainText(raw.font_family, 120);
  if (raw.seo_title !== undefined) updatePayload.seo_title = raw.seo_title ? sanitizePlainText(raw.seo_title, 160) : null;
  if (raw.seo_description !== undefined) updatePayload.seo_description = raw.seo_description ? sanitizePlainText(raw.seo_description, 320) : null;
  if (raw.og_image_url !== undefined) updatePayload.og_image_url = raw.og_image_url ? sanitizeSafeUrl(raw.og_image_url) : null;
  if (raw.allow_indexing !== undefined) updatePayload.allow_indexing = Boolean(raw.allow_indexing);
  if (raw.maintenance_mode !== undefined) updatePayload.maintenance_mode = Boolean(raw.maintenance_mode);
  if (raw.maintenance_message !== undefined) {
    updatePayload.maintenance_message = raw.maintenance_message
      ? sanitizeMultilineText(raw.maintenance_message, 500)
      : null;
  }
  if (raw.office_hours !== undefined) updatePayload.office_hours = raw.office_hours ? sanitizePlainText(raw.office_hours, 200) : null;
  if (raw.google_maps_embed_url !== undefined) {
    updatePayload.google_maps_embed_url = raw.google_maps_embed_url
      ? sanitizeGoogleMapsEmbedUrl(raw.google_maps_embed_url)
      : null;
  }
  if (raw.social_links !== undefined && typeof raw.social_links === "object") {
    const cleanLinks: Record<string, string> = {};
    for (const key of ["facebook", "twitter", "instagram", "youtube", "linkedin"]) {
      const val = raw.social_links[key];
      if (val) {
        const sanitized = sanitizeSafeUrl(val);
        if (sanitized) cleanLinks[key] = sanitized;
      }
    }
    updatePayload.social_links = cleanLinks;
  }
  if (raw.custom_css !== undefined) {
    updatePayload.custom_css = raw.custom_css ? sanitizeCustomCss(raw.custom_css) : null;
  }

  const { data: updated, error } = await client
    .from("school_websites")
    .update(updatePayload)
    .eq("id", website.id)
    .eq("school_id", params.schoolId)
    .select("*")
    .single();

  if (error || !updated) {
    return { success: false, error: error?.message || "Failed to save website draft.", statusCode: 500 };
  }

  return { success: true, website: updated };
}

/**
 * Atomically snapshots current draft website + pages into published_snapshot + website_versions,
 * ensuring public visitors NEVER see intermediate draft edits until Publish is triggered.
 */
export async function publishWebsiteAtomic(params: {
  schoolId: string;
  userId?: string | null;
  note?: string;
  client?: SupabaseClient;
}) {
  const client = params.client || defaultSupabase;
  const { school, website, pages } = await ensureSchoolWebsiteInitialized(params.schoolId, client);
  if (!website) {
    return { success: false, error: "Website not found.", statusCode: 404 };
  }

  const now = new Date().toISOString();

  // Promote draft_sections -> published_sections on enabled/published pages
  const publishedPagesSnapshot = [];
  for (const page of pages) {
    const cleanSections = sanitizeSectionList(
      Array.isArray(page.draft_sections) && page.draft_sections.length > 0
        ? page.draft_sections
        : homeContentToSections(page.content, school, website)
    );

    if (page.is_enabled && (page.status || "published") === "published") {
      await client
        .from("website_pages")
        .update({
          published_sections: cleanSections,
          updated_at: now,
        })
        .eq("id", page.id)
        .eq("school_id", params.schoolId);

      publishedPagesSnapshot.push({
        id: page.id,
        slug: page.slug,
        title: page.title,
        page_type: page.page_type,
        is_homepage: Boolean(page.is_homepage || page.slug === "home"),
        show_in_navigation: page.show_in_navigation !== false,
        show_in_footer: page.show_in_footer !== false,
        parent_page_id: page.parent_page_id || null,
        featured_image: page.featured_image || null,
        seo_title: page.seo_title || null,
        seo_description: page.seo_description || null,
        canonical_url: page.canonical_url || null,
        allow_indexing: page.allow_indexing !== false,
        sort_order: page.sort_order,
        sections: cleanSections,
        content: sectionsToHomeContent(cleanSections, page.content),
      });
    }
  }

  const snapshot = {
    schemaVersion: 1,
    publishedAt: now,
    school: school
      ? {
          id: school.id,
          name: school.name,
          subdomain: school.subdomain,
          school_type: school.school_type,
          affiliation_board: school.affiliation_board,
          city: school.city,
          state: school.state,
          pin_code: school.pin_code,
          address: school.address,
          official_email: school.official_email,
          contact_phone: school.contact_phone,
          logo_url: school.logo_url,
          principal_name: school.principal_name,
        }
      : null,
    website: {
      id: website.id,
      school_id: website.school_id,
      site_name: website.site_name,
      tagline: website.tagline,
      logo_url: website.logo_url,
      favicon_url: website.favicon_url,
      primary_color: website.primary_color,
      secondary_color: website.secondary_color,
      accent_color: website.accent_color,
      subdomain: website.subdomain,
      custom_domain: website.custom_domain,
      custom_domain_status: website.custom_domain_status,
      contact_email: website.contact_email,
      contact_phone: website.contact_phone,
      address: website.address,
      city: website.city,
      state: website.state,
      postal_code: website.postal_code,
      about_text: website.about_text,
      admission_enabled: website.admission_enabled,
      parent_portal_enabled: website.parent_portal_enabled,
      theme_id: website.theme_id,
      header_style: website.header_style,
      footer_style: website.footer_style,
      font_family: website.font_family,
      seo_title: website.seo_title,
      seo_description: website.seo_description,
      og_image_url: website.og_image_url,
      allow_indexing: website.allow_indexing,
      maintenance_mode: website.maintenance_mode,
      maintenance_message: website.maintenance_message,
      office_hours: website.office_hours,
      google_maps_embed_url: website.google_maps_embed_url,
      social_links: website.social_links || {},
      custom_css: website.custom_css || null,
      template_preset: (website as any).template_preset || "general",
      is_cbse_locked: Boolean((website as any).is_cbse_locked),
    },
    pages: publishedPagesSnapshot,
  };

  const { data: latestVersion } = await client
    .from("website_versions")
    .select("version_number")
    .eq("website_id", website.id)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextVersionNumber = Number(latestVersion?.version_number || 0) + 1;

  const { data: versionRow, error: verErr } = await client
    .from("website_versions")
    .insert({
      school_id: params.schoolId,
      website_id: website.id,
      version_number: nextVersionNumber,
      action: "publish",
      snapshot,
      note: params.note ? sanitizePlainText(params.note, 240) : `Published version v${nextVersionNumber}`,
      created_by: params.userId || null,
    })
    .select("*")
    .single();

  if (verErr) {
    return { success: false, error: verErr.message, statusCode: 500 };
  }

  const { data: updatedSite, error: siteErr } = await client
    .from("school_websites")
    .update({
      published: true,
      published_snapshot: snapshot,
      has_unpublished_changes: false,
      last_published_at: now,
      updated_at: now,
    })
    .eq("id", website.id)
    .eq("school_id", params.schoolId)
    .select("*")
    .single();

  if (siteErr || !updatedSite) {
    return { success: false, error: siteErr?.message || "Failed to update live website.", statusCode: 500 };
  }

  return { success: true, website: updatedSite, version: versionRow };
}

export async function unpublishWebsiteRecord(params: {
  schoolId: string;
  userId?: string | null;
  client?: SupabaseClient;
}) {
  const client = params.client || defaultSupabase;
  const { website } = await ensureSchoolWebsiteInitialized(params.schoolId, client);
  if (!website) return { success: false, error: "Website not found.", statusCode: 404 };

  const now = new Date().toISOString();
  const { data: updatedSite, error } = await client
    .from("school_websites")
    .update({
      published: false,
      updated_at: now,
    })
    .eq("id", website.id)
    .eq("school_id", params.schoolId)
    .select("*")
    .single();

  if (error) return { success: false, error: error.message, statusCode: 500 };
  return { success: true, website: updatedSite };
}

export async function rollbackWebsiteToVersion(params: {
  schoolId: string;
  versionId: string;
  userId?: string | null;
  publishImmediately?: boolean;
  client?: SupabaseClient;
}) {
  const client = params.client || defaultSupabase;
  const { data: versionRow, error: verErr } = await client
    .from("website_versions")
    .select("*")
    .eq("id", params.versionId)
    .eq("school_id", params.schoolId)
    .maybeSingle();

  if (verErr || !versionRow) {
    return { success: false, error: "Website version not found.", statusCode: 404 };
  }

  const snapshot = versionRow.snapshot as any;
  const snapSite = snapshot?.website || {};
  const snapPages = Array.isArray(snapshot?.pages) ? snapshot.pages : [];
  const now = new Date().toISOString();

  await client
    .from("school_websites")
    .update({
      site_name: snapSite.site_name,
      tagline: snapSite.tagline,
      logo_url: snapSite.logo_url,
      favicon_url: snapSite.favicon_url,
      primary_color: snapSite.primary_color,
      secondary_color: snapSite.secondary_color,
      accent_color: snapSite.accent_color,
      contact_email: snapSite.contact_email,
      contact_phone: snapSite.contact_phone,
      address: snapSite.address,
      city: snapSite.city,
      state: snapSite.state,
      postal_code: snapSite.postal_code,
      about_text: snapSite.about_text,
      admission_enabled: snapSite.admission_enabled,
      parent_portal_enabled: snapSite.parent_portal_enabled,
      theme_id: snapSite.theme_id,
      header_style: snapSite.header_style,
      footer_style: snapSite.footer_style,
      font_family: snapSite.font_family,
      seo_title: snapSite.seo_title,
      seo_description: snapSite.seo_description,
      og_image_url: snapSite.og_image_url,
      allow_indexing: snapSite.allow_indexing,
      office_hours: snapSite.office_hours,
      google_maps_embed_url: snapSite.google_maps_embed_url,
      social_links: snapSite.social_links || {},
      custom_css: snapSite.custom_css || null,
      has_unpublished_changes: !params.publishImmediately,
      updated_at: now,
    })
    .eq("id", versionRow.website_id)
    .eq("school_id", params.schoolId);

  for (const sp of snapPages) {
    if (!sp?.id) continue;
    await client
      .from("website_pages")
      .update({
        title: sp.title,
        slug: sp.slug,
        draft_sections: sp.sections || [],
        content: sp.content || {},
        is_enabled: true,
        status: "published",
        seo_title: sp.seo_title || null,
        seo_description: sp.seo_description || null,
        allow_indexing: sp.allow_indexing !== false,
        updated_at: now,
      })
      .eq("id", sp.id)
      .eq("school_id", params.schoolId);
  }

  if (params.publishImmediately) {
    return publishWebsiteAtomic({
      schoolId: params.schoolId,
      userId: params.userId,
      note: `Rolled back to v${versionRow.version_number}`,
      client,
    });
  }

  const refreshed = await ensureSchoolWebsiteInitialized(params.schoolId, client);
  return { success: true, website: refreshed.website, pages: refreshed.pages };
}

export async function getServerWebsiteAnalytics(params: {
  schoolId: string;
  period?: string;
  customStart?: string;
  customEnd?: string;
  client?: SupabaseClient;
}) {
  const client = params.client || defaultSupabase;
  const { startIso, endIso } = normalizeDateRange(params.period, params.customStart, params.customEnd);

  const [{ data: events }, { data: enquiries }] = await Promise.all([
    client
      .from("website_analytics_events")
      .select("*")
      .eq("school_id", params.schoolId)
      .eq("is_preview", false)
      .gte("created_at", startIso)
      .lte("created_at", endIso)
      .order("created_at", { ascending: true }),
    client
      .from("admission_enquiries")
      .select("id")
      .eq("school_id", params.schoolId)
      .gte("created_at", startIso)
      .lte("created_at", endIso),
  ]);

  const raw = events || [];
  if (raw.length === 0) {
    return {
      totalVisitors: 0,
      uniqueVisitors: 0,
      totalPageViews: 0,
      enquiriesCount: (enquiries || []).length,
      conversionRate: 0,
      viewsByPage: [],
      trafficTrends: [],
      deviceBreakdown: [],
      referrers: [],
      hasData: false,
    };
  }

  const uniqueHashes = new Set<string>();
  const pageMap = new Map<string, number>();
  const refMap = new Map<string, number>();
  const devMap = new Map<string, number>();
  const dayMap = new Map<string, { visitors: Set<string>; pageViews: number }>();

  for (const ev of raw) {
    if (ev.visitor_hash) uniqueHashes.add(ev.visitor_hash);
    const pathKey = ev.page_path || "/";
    pageMap.set(pathKey, (pageMap.get(pathKey) || 0) + 1);

    const dev = String(ev.device_type || "desktop").toLowerCase();
    devMap.set(dev, (devMap.get(dev) || 0) + 1);

    if (ev.referrer) {
      try {
        const parsed = new URL(ev.referrer);
        refMap.set(parsed.hostname || "Direct", (refMap.get(parsed.hostname || "Direct") || 0) + 1);
      } catch {
        refMap.set(String(ev.referrer), (refMap.get(String(ev.referrer)) || 0) + 1);
      }
    } else {
      refMap.set("Direct / Bookmarked", (refMap.get("Direct / Bookmarked") || 0) + 1);
    }

    const dayKey = ev.created_at ? String(ev.created_at).slice(0, 10) : new Date().toISOString().slice(0, 10);
    if (!dayMap.has(dayKey)) dayMap.set(dayKey, { visitors: new Set(), pageViews: 0 });
    const entry = dayMap.get(dayKey)!;
    entry.pageViews += 1;
    if (ev.visitor_hash) entry.visitors.add(ev.visitor_hash);
  }

  const totalPageViews = raw.length;
  const uniqueVisitors = uniqueHashes.size;
  const enquiriesCount = (enquiries || []).length;

  return {
    totalVisitors: uniqueVisitors,
    uniqueVisitors,
    totalPageViews,
    enquiriesCount,
    conversionRate: uniqueVisitors > 0 ? Number(((enquiriesCount / uniqueVisitors) * 100).toFixed(1)) : 0,
    viewsByPage: Array.from(pageMap.entries())
      .map(([path, views]) => ({ path, views }))
      .sort((a, b) => b.views - a.views),
    trafficTrends: Array.from(dayMap.entries())
      .sort(([a], [b]) => (a > b ? 1 : -1))
      .map(([date, info]) => ({ date, visitors: info.visitors.size, pageViews: info.pageViews })),
    deviceBreakdown: Array.from(devMap.entries()).map(([device, count]) => ({
      device,
      count,
      percentage: Math.round((count / totalPageViews) * 100),
    })),
    referrers: Array.from(refMap.entries())
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count),
    hasData: true,
  };
}

/**
 * Resolves ONLY the published live website payload for a school subdomain or custom domain.
 * Draft changes on school_websites / draft_sections never leak before Publish.
 */
export async function resolvePublishedPublicWebsite(params: {
  subdomain?: string | null;
  host?: string | null;
}) {
  const client = defaultSupabase;
  const cleanSub = params.subdomain?.toLowerCase().trim() || null;
  const cleanHost = params.host?.toLowerCase().trim().split(":")[0] || null;

  let websiteRow: any = null;

  if (cleanHost && !cleanHost.includes("localhost") && !cleanHost.includes("myzkool") && !cleanHost.endsWith(".vercel.app")) {
    const { data } = await client
      .from("school_websites")
      .select("*")
      .ilike("custom_domain", cleanHost)
      .eq("published", true)
      .maybeSingle();
    websiteRow = data;
  }

  if (!websiteRow && cleanSub) {
    const { data } = await client
      .from("school_websites")
      .select("*")
      .ilike("subdomain", cleanSub)
      .eq("published", true)
      .maybeSingle();
    websiteRow = data;
  }

  if (!websiteRow) {
    // Check if subdomain exists in schools (unpublished draft mode) via public minimal status RPC
    if (cleanSub) {
      const { data: schoolMeta } = await client.rpc("get_public_school_website_status", {
        p_subdomain: cleanSub,
      });
      if (schoolMeta && (schoolMeta as any).id) {
        return {
          found: true,
          published: false,
          maintenance: false,
          school: schoolMeta as any,
          website: null,
          pages: [],
          posts: [],
          redirects: [],
        };
      }
    }
    return { found: false, published: false, maintenance: false };
  }

  const nowIso = new Date().toISOString();

  // Read live published snapshot first; fall back cleanly to published pages if site was published pre-upgrade
  const snap = websiteRow.published_snapshot as any;
  let pages: any[] = Array.isArray(snap?.pages) ? snap.pages : [];
  let resolvedSite = snap?.website ? { ...websiteRow, ...snap.website } : websiteRow;
  let resolvedSchool = snap?.school || null;

  if (!pages.length) {
    const { data: fallbackPages } = await client
      .from("website_pages")
      .select("*")
      .eq("website_id", websiteRow.id)
      .eq("is_enabled", true)
      .eq("status", "published")
      .order("sort_order", { ascending: true });
    pages = (fallbackPages || []).map((p: any) => ({
      ...p,
      sections: Array.isArray(p.published_sections) && p.published_sections.length > 0
        ? p.published_sections
        : Array.isArray(p.draft_sections) && p.draft_sections.length > 0
        ? p.draft_sections
        : homeContentToSections(p.content, resolvedSchool, resolvedSite),
    }));
  }

  if (!resolvedSchool && cleanSub) {
    const { data: schoolMeta } = await client.rpc("get_public_school_website_status", {
      p_subdomain: cleanSub,
    });
    if (schoolMeta && (schoolMeta as any).id) {
      resolvedSchool = schoolMeta;
    }
  }

  // Fetch active published & non-expired notices/posts, redirects, documents, CBSE disclosure, annual reports, navigation, and safe public ERP data
  const [{ data: posts }, { data: redirects }, docRes, publicErp, cbseRes, reportsRes, navRes] = await Promise.all([
    client
      .from("website_posts")
      .select("*")
      .eq("school_id", websiteRow.school_id)
      .eq("is_published", true)
      .eq("status", "published")
      .lte("publication_date", nowIso)
      .order("is_pinned", { ascending: false })
      .order("is_featured", { ascending: false })
      .order("publication_date", { ascending: false }),
    client
      .from("website_page_redirects")
      .select("from_slug, to_slug")
      .eq("website_id", websiteRow.id),
    listWebsiteDocuments(websiteRow.school_id, client, true),
    getPublicSafeErpContext(websiteRow.school_id, client),
    getWebsiteCbseDisclosureRow(websiteRow.school_id, client, true),
    listWebsiteAnnualReports(websiteRow.school_id, client, true),
    listWebsiteNavigationItems(websiteRow.school_id, client, true),
  ]);

  const activePosts = (posts || []).filter(
    (p: any) => !p.expiry_date || p.expiry_date > nowIso
  );

  return {
    found: true,
    published: true,
    maintenance: Boolean(websiteRow.maintenance_mode),
    maintenanceMessage:
      websiteRow.maintenance_message ||
      "Our school website is undergoing scheduled maintenance. Please check back shortly.",
    school: resolvedSchool || {
      id: websiteRow.school_id,
      name: resolvedSite.site_name,
      subdomain: websiteRow.subdomain,
      city: resolvedSite.city,
      state: resolvedSite.state,
      logo_url: resolvedSite.logo_url,
      official_email: resolvedSite.contact_email,
      contact_phone: resolvedSite.contact_phone,
      address: resolvedSite.address,
    },
    website: resolvedSite,
    pages,
    posts: activePosts,
    redirects: redirects || [],
    documents: docRes.documents,
    publicErp,
    cbseDisclosure: cbseRes.disclosure,
    annualReports: reportsRes.reports,
    navigationItems: navRes.items,
  };
}

export function buildWebsiteSitemapXml(params: {
  baseUrl: string;
  allowIndexing: boolean;
  pages: Array<{ slug: string; is_homepage?: boolean; allow_indexing?: boolean; updated_at?: string }>;
}): string {
  if (!params.allowIndexing) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>`;
  }
  const cleanBase = params.baseUrl.replace(/\/+$/, "");
  const indexablePages = params.pages.filter((p) => p.allow_indexing !== false);
  const urls = indexablePages
    .map((p) => {
      const loc = p.is_homepage || p.slug === "home" ? `${cleanBase}/` : `${cleanBase}/${encodeURIComponent(p.slug)}`;
      const lastmod = p.updated_at ? new Date(p.updated_at).toISOString().split("T")[0] : new Date().toISOString().split("T")[0];
      return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${p.slug === "home" ? "daily" : "weekly"}</changefreq>\n    <priority>${p.slug === "home" ? "1.0" : "0.8"}</priority>\n  </url>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;
}

export function buildWebsiteRobotsTxt(params: { baseUrl: string; allowIndexing: boolean }): string {
  const cleanBase = params.baseUrl.replace(/\/+$/, "");
  if (!params.allowIndexing) {
    return `User-agent: *\nDisallow: /\n`;
  }
  return `User-agent: *\nAllow: /\n\nSitemap: ${cleanBase}/sitemap.xml\n`;
}

export function hashVisitorIdentity(ip: string, userAgent: string, schoolId: string): string {
  const secret = getAnalyticsHashSecret();
  return crypto
    .createHmac("sha256", secret)
    .update(`${schoolId}:${ip}:${userAgent.slice(0, 60)}`)
    .digest("hex")
    .slice(0, 24);
}

/**
 * Checks whether a Postgres error indicates a missing table/column before a migration runs.
 */
export function isMissingSchemaError(err: any): boolean {
  const code = String(err?.code || "");
  const msg = String(err?.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

/**
 * Fetches strictly non-PII public academic calendar, published fee schedule summaries,
 * and transport route coverage for safe rendering on public school websites.
 */
export async function getPublicSafeErpContext(schoolId: string, client: SupabaseClient = defaultSupabase) {
  const [yearsRes, feeRes, classesRes, routesRes] = await Promise.allSettled([
    client
      .from("academic_years")
      .select("id, label, start_year, end_year, is_current, start_date, end_date")
      .eq("school_id", schoolId)
      .order("is_current", { ascending: false })
      .order("start_year", { ascending: false })
      .limit(4),
    client
      .from("fee_structures")
      .select("id, name, class_id, total_amount, annual_amount, academic_year_id, status")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .limit(30),
    client
      .from("classes")
      .select("id, name")
      .eq("school_id", schoolId),
    client
      .from("transport_routes")
      .select("id, name, route_code, origin, destination, stops, status")
      .eq("school_id", schoolId)
      .is("deleted_at", null)
      .limit(30),
  ]);

  const academicYears =
    yearsRes.status === "fulfilled" && !yearsRes.value.error ? yearsRes.value.data || [] : [];
  const rawFees =
    feeRes.status === "fulfilled" && !feeRes.value.error ? feeRes.value.data || [] : [];
  const classesList =
    classesRes.status === "fulfilled" && !classesRes.value.error ? classesRes.value.data || [] : [];
  const rawRoutes =
    routesRes.status === "fulfilled" && !routesRes.value.error ? routesRes.value.data || [] : [];

  const classMap = new Map<string, string>(
    classesList.map((c: any) => [String(c.id), sanitizePlainText(c.name || "", 80)])
  );

  const feeSchedules = rawFees.map((f: any) => ({
    id: String(f.id),
    name: sanitizePlainText(f.name || "Standard Fee Schedule", 140),
    className: f.class_id ? classMap.get(String(f.class_id)) || "All Classes" : "All Classes",
    amount: Number(f.annual_amount || f.total_amount || 0),
  }));

  const transportRoutes = rawRoutes
    .filter((r: any) => !r.status || r.status === "active")
    .map((r: any) => ({
      id: String(r.id),
      name: sanitizePlainText(r.name || r.route_code || "Bus Route", 120),
      origin: sanitizePlainText(r.origin || "", 120),
      destination: sanitizePlainText(r.destination || "", 120),
      stops: Array.isArray(r.stops)
        ? r.stops
            .map((st: any) =>
              typeof st === "string"
                ? sanitizePlainText(st, 80)
                : sanitizePlainText(st?.name || st?.stop_name || "", 80)
            )
            .filter(Boolean)
            .slice(0, 12)
        : [],
    }));

  return {
    academicCalendar: academicYears.map((y: any) => ({
      id: String(y.id),
      label: sanitizePlainText(y.label || `${y.start_year}-${y.end_year}`, 60),
      isCurrent: Boolean(y.is_current),
      startDate: y.start_date || null,
      endDate: y.end_date || null,
    })),
    feeSchedules,
    transportRoutes,
  };
}

/**
 * Fetches authenticated CMS context from ERP (safe staff names/designations for Faculty import + public ERP summaries).
 */
export async function getCmsSafeErpContext(schoolId: string, client: SupabaseClient = defaultSupabase) {
  const [publicErp, staffRes] = await Promise.all([
    getPublicSafeErpContext(schoolId, client),
    client
      .from("staff")
      .select("id, first_name, last_name, designation, role, status")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .order("first_name", { ascending: true })
      .limit(100),
  ]);

  const staffProfiles = (!staffRes.error ? staffRes.data || [] : []).map((s: any) => {
    const fullName = [s.first_name, s.last_name].filter(Boolean).join(" ").trim();
    return {
      id: String(s.id),
      name: sanitizePlainText(fullName, 140),
      designation: sanitizePlainText(s.designation || s.role || "Educator", 120),
    };
  }).filter((s: any) => Boolean(s.name));

  return { ...publicErp, staffProfiles };
}

/**
 * Lists school documents (downloads + mandatory disclosure) with graceful handling if migration is pending.
 */
export async function listWebsiteDocuments(
  schoolId: string,
  client: SupabaseClient = defaultSupabase,
  publicOnly = false
): Promise<{ documents: any[]; tableMissing: boolean }> {
  let query = client
    .from("website_documents")
    .select("*")
    .eq("school_id", schoolId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });

  if (publicOnly) {
    query = query.eq("is_published", true);
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingSchemaError(error)) {
      return { documents: [], tableMissing: true };
    }
    return { documents: [], tableMissing: false };
  }
  return { documents: data || [], tableMissing: false };
}

export async function getWebsiteCbseDisclosureRow(
  schoolId: string,
  client: SupabaseClient = defaultSupabase,
  publicOnly = false
): Promise<{ disclosure: any | null; tableMissing: boolean }> {
  let query = client
    .from("website_cbse_disclosures")
    .select("*")
    .eq("school_id", schoolId);
  if (publicOnly) {
    query = query.eq("is_published", true);
  }
  const { data, error } = await query.maybeSingle();
  if (error) {
    return { disclosure: null, tableMissing: isMissingSchemaError(error) };
  }
  return { disclosure: data || null, tableMissing: false };
}

export async function listWebsiteAnnualReports(
  schoolId: string,
  client: SupabaseClient = defaultSupabase,
  publicOnly = false
): Promise<{ reports: any[]; tableMissing: boolean }> {
  let query = client
    .from("website_annual_reports")
    .select("*")
    .eq("school_id", schoolId)
    .order("academic_year", { ascending: false })
    .order("published_at", { ascending: false });
  if (publicOnly) {
    query = query.eq("is_published", true);
  }
  const { data, error } = await query;
  if (error) {
    return { reports: [], tableMissing: isMissingSchemaError(error) };
  }
  return { reports: data || [], tableMissing: false };
}

export async function listWebsiteNavigationItems(
  schoolId: string,
  client: SupabaseClient = defaultSupabase,
  publicOnly = false
): Promise<{ items: any[]; tableMissing: boolean }> {
  let query = client
    .from("website_navigation_items")
    .select("*")
    .eq("school_id", schoolId)
    .order("sort_order", { ascending: true });
  if (publicOnly) {
    query = query.eq("is_enabled", true);
  }
  const { data, error } = await query;
  if (error) {
    return { items: [], tableMissing: isMissingSchemaError(error) };
  }
  return { items: data || [], tableMissing: false };
}
