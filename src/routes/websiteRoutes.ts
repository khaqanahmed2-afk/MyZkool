/**
 * Authenticated School Website Management API Router (/api/website/*)
 * Enforces strict multi-tenant school_id isolation, RBAC permissions, Zod validation,
 * HTML/CSS XSS sanitization, storage quotas, atomic publishing & rollback, and audit logging.
 */

import { Router, type Request, type Response } from "express";
import { requireSchoolContext } from "../middleware/auth";
import { requirePermission, getRequestPermissions } from "../middleware/permissions";
import { createAuditLogEntry } from "../middleware/audit";
import { supabase as defaultSupabase } from "../lib/supabase";
import {
  websiteDraftUpdateSchema,
  websitePageCreateSchema,
  websitePageUpdateSchema,
  websitePageReorderSchema,
  websitePostSchema,
  websitePostUpdateSchema,
  enquiryStatusUpdateSchema,
  mediaUploadSchema,
  mediaUpdateSchema,
  websiteDocumentSchema,
  websiteDocumentUpdateSchema,
  domainUpdateSchema,
  sanitizePlainText,
  sanitizeMultilineText,
  sanitizeSafeUrl,
} from "../../packages/shared/src/schemas/website";
import {
  homeContentToSections,
  sectionsToHomeContent,
  sanitizeSectionList,
} from "../../packages/shared/src/websiteSections";
import { getWebsitePageTemplate, WEBSITE_PAGE_TEMPLATES } from "../../packages/shared/src/websitePageCatalog";
import {
  ensureSchoolWebsiteInitialized,
  getWebsiteOverviewData,
  saveWebsiteDraftFields,
  publishWebsiteAtomic,
  unpublishWebsiteRecord,
  rollbackWebsiteToVersion,
  getServerWebsiteAnalytics,
  getCmsSafeErpContext,
  listWebsiteDocuments,
  isMissingSchemaError,
} from "../services/websiteBackendService";
import {
  getWebsiteStorageQuota,
  uploadWebsiteMediaAsset,
  deleteWebsiteMediaAsset,
  findMediaReferences,
  syncSchoolWebsiteMedia,
  normalizeMediaCategory,
} from "../services/websiteMediaService";
import {
  buildDomainDnsInstructions,
  saveSchoolCustomDomain,
  verifySchoolCustomDomain,
} from "../services/websiteDomainService";
import { websiteCbseRouter } from "./websiteCbseRoutes";

export const websiteRouter = Router();

websiteRouter.use(requireSchoolContext);
websiteRouter.use("/", websiteCbseRouter);

// 1. Bootstrap (Website, Pages, School Info, Quota, Versions, Effective Permissions)
websiteRouter.get(
  "/bootstrap",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    try {
      const client = req.supabaseClient || defaultSupabase;
      const schoolId = req.schoolId!;
      const init = await ensureSchoolWebsiteInitialized(schoolId, client);
      await syncSchoolWebsiteMedia(schoolId, client, { websiteId: init.website?.id || null });
      const [storageQuota, { data: versions }, { data: staffMembers }] = await Promise.all([
        getWebsiteStorageQuota(schoolId, client),
        init.website?.id
          ? client
              .from("website_versions")
              .select("id, version_number, action, note, created_by, created_at")
              .eq("website_id", init.website.id)
              .eq("school_id", schoolId)
              .order("created_at", { ascending: false })
              .limit(20)
          : Promise.resolve({ data: [] }),
        client
          .from("profiles")
          .select("auth_id, full_name, role")
          .eq("school_id", schoolId)
          .in("role", ["owner", "admin", "school_admin", "super_admin", "staff"])
          .limit(30),
      ]);

      const permissions = getRequestPermissions(req);
      return res.json({
        data: {
          school: init.school,
          website: init.website,
          pages: init.pages,
          versions: versions || [],
          storageQuota,
          staffMembers: staffMembers || [],
          permissions: {
            canRead: permissions.includes("website.read"),
            canEdit: permissions.includes("website.edit"),
            canPublish: permissions.includes("website.publish"),
            canConvertEnquiry: permissions.includes("students.write"),
          },
        },
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to load website workspace." });
    }
  }
);

// 2. Website Overview Metrics
websiteRouter.get(
  "/overview",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    try {
      const client = req.supabaseClient || defaultSupabase;
      const period = (req.query.period as string) || "7d";
      const data = await getWebsiteOverviewData(req.schoolId!, period, client);
      return res.json({ data });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to fetch overview metrics." });
    }
  }
);

// 3. Save Draft Settings (identity, colors, theme, SEO, contact, maintenance, maps)
websiteRouter.put(
  "/draft",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = websiteDraftUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        error: parsed.error.issues[0]?.message || "Invalid website settings payload.",
        details: parsed.error.issues,
      });
    }

    const client = req.supabaseClient || defaultSupabase;
    const result = await saveWebsiteDraftFields({
      schoolId: req.schoolId!,
      input: parsed.data,
      client,
    });

    if (!result.success) {
      return res.status(result.statusCode || 400).json({ error: result.error });
    }

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.draft.update",
      entity: "school_website",
      entityId: result.website.id,
      after: parsed.data,
    }).catch(() => {});

    return res.json({ data: { website: result.website } });
  }
);

// 4. Publish & Unpublish (Requires website.publish)
websiteRouter.post(
  "/publish",
  requirePermission("website.publish"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const note = typeof req.body?.note === "string" ? req.body.note : undefined;
    const result = await publishWebsiteAtomic({
      schoolId: req.schoolId!,
      userId: req.user?.id || null,
      note,
      client,
    });

    if (!result.success) {
      return res.status((result as any).statusCode || 400).json({ error: (result as any).error || "Rollback failed." });
    }

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.publish",
      entity: "school_website",
      entityId: result.website.id,
      after: { version_number: (result as any).version?.version_number },
    }).catch(() => {});

    return res.json({ data: { website: result.website, version: (result as any).version } });
  }
);

websiteRouter.post(
  "/unpublish",
  requirePermission("website.publish"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const result = await unpublishWebsiteRecord({
      schoolId: req.schoolId!,
      userId: req.user?.id || null,
      client,
    });

    if (!result.success) {
      return res.status((result as any).statusCode || 400).json({ error: (result as any).error || "Rollback failed." });
    }

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.unpublish",
      entity: "school_website",
      entityId: result.website.id,
    }).catch(() => {});

    return res.json({ data: { website: result.website } });
  }
);

// 5. Version History & Rollback
websiteRouter.get(
  "/versions",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { data, error } = await client
      .from("website_versions")
      .select("id, version_number, action, note, created_by, created_at")
      .eq("school_id", req.schoolId!)
      .order("created_at", { ascending: false })
      .limit(30);

    if (error) return res.status(500).json({ error: error.message });
    return res.json({ data: { versions: data || [] } });
  }
);

websiteRouter.post(
  "/versions/:versionId/rollback",
  requirePermission("website.publish"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const publishImmediately = Boolean(req.body?.publishImmediately);
    const result = await rollbackWebsiteToVersion({
      schoolId: req.schoolId!,
      versionId: req.params.versionId,
      userId: req.user?.id || null,
      publishImmediately,
      client,
    });

    if (!result.success) {
      return res.status((result as any).statusCode || 400).json({ error: (result as any).error || "Rollback failed." });
    }

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.version.rollback",
      entity: "website_version",
      entityId: req.params.versionId,
      after: { publishImmediately },
    }).catch(() => {});

    return res.json({ data: result });
  }
);

// 6. Pages Management CRUD + Reorder + Duplicate
websiteRouter.get(
  "/pages",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { pages } = await ensureSchoolWebsiteInitialized(req.schoolId!, client);
    return res.json({ data: { pages } });
  }
);

websiteRouter.post(
  "/pages",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = websitePageCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        error: parsed.error.issues[0]?.message || "Invalid page data.",
      });
    }

    const client = req.supabaseClient || defaultSupabase;
    const { school, website, pages } = await ensureSchoolWebsiteInitialized(req.schoolId!, client);
    if (!website) return res.status(404).json({ error: "Website not initialized." });

    const p = parsed.data;
    if (pages.some((existing) => existing.slug.toLowerCase() === p.slug.toLowerCase())) {
      return res.status(409).json({ error: `A page with slug '/${p.slug}' already exists.` });
    }

    const nextSort =
      p.sort_order ??
      pages.reduce((max, item) => Math.max(max, Number(item.sort_order || 0)), 0) + 1;
    const cleanSections = p.draft_sections
      ? sanitizeSectionList(p.draft_sections)
      : homeContentToSections(
          {
            sections: [
              { key: "header_nav", isEnabled: true },
              { key: p.page_type === "admissions" ? "admission_enquiry" : p.page_type === "contact" ? "contact" : "about", isEnabled: true },
              { key: "footer", isEnabled: true },
            ],
          },
          school,
          website
        );

    const insertPayload: Record<string, any> = {
      school_id: req.schoolId!,
      website_id: website.id,
      title: sanitizePlainText(p.title, 120),
      slug: p.slug,
      page_type: p.page_type,
      is_homepage: p.slug === "home",
      is_enabled: p.is_enabled,
      status: p.status,
      show_in_navigation: p.show_in_navigation,
      show_in_footer: p.show_in_footer ?? true,
      parent_page_id: p.parent_page_id || null,
      featured_image: p.featured_image ? sanitizeSafeUrl(p.featured_image) : null,
      seo_title: p.seo_title ? sanitizePlainText(p.seo_title, 160) : null,
      seo_description: p.seo_description ? sanitizePlainText(p.seo_description, 320) : null,
      allow_indexing: p.allow_indexing,
      sort_order: nextSort,
      draft_sections: cleanSections,
      content: p.content || sectionsToHomeContent(cleanSections, {}),
    };

    let { data: created, error } = await client
      .from("website_pages")
      .insert(insertPayload)
      .select("*")
      .single();

    if (error && isMissingSchemaError(error)) {
      const { show_in_footer: _omitFooter, ...legacyInsert } = insertPayload;
      ({ data: created, error } = await client
        .from("website_pages")
        .insert(legacyInsert)
        .select("*")
        .single());
    }

    if (error || !created) return res.status(500).json({ error: error?.message || "Create failed." });

    await client
      .from("school_websites")
      .update({ has_unpublished_changes: true, updated_at: new Date().toISOString() })
      .eq("id", website.id);

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.page.create",
      entity: "website_page",
      entityId: created.id,
      after: { slug: created.slug, title: created.title },
    }).catch(() => {});

    return res.status(201).json({ data: { page: created } });
  }
);

websiteRouter.put(
  "/pages/reorder",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = websitePageReorderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid order payload." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const now = new Date().toISOString();
    for (let i = 0; i < parsed.data.orderedPageIds.length; i++) {
      await client
        .from("website_pages")
        .update({ sort_order: i + 1, updated_at: now })
        .eq("id", parsed.data.orderedPageIds[i])
        .eq("school_id", req.schoolId!);
    }
    await client
      .from("school_websites")
      .update({ has_unpublished_changes: true, updated_at: now })
      .eq("school_id", req.schoolId!);
    return res.json({ data: { success: true } });
  }
);

websiteRouter.put(
  "/pages/:pageId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = websitePageUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        error: parsed.error.issues[0]?.message || "Invalid page update.",
      });
    }

    const client = req.supabaseClient || defaultSupabase;
    const { data: existing, error: findErr } = await client
      .from("website_pages")
      .select("*")
      .eq("id", req.params.pageId)
      .eq("school_id", req.schoolId!)
      .maybeSingle();

    if (findErr || !existing) return res.status(404).json({ error: "Page not found." });

    const p = parsed.data;
    if (existing.slug === "home" && p.slug && p.slug !== "home") {
      return res.status(400).json({ error: "Home page slug cannot be changed from 'home'." });
    }
    if (existing.slug === "mandatory-disclosure" && (p.is_enabled === false || p.status === "draft")) {
      const { data: siteLock } = await client
        .from("school_websites")
        .select("is_cbse_locked")
        .eq("id", existing.website_id)
        .maybeSingle();
      if ((siteLock as any)?.is_cbse_locked) {
        return res.status(400).json({
          error: "Mandatory Public Disclosure cannot be hidden or unpublished while the CBSE template lock is active.",
        });
      }
    }
    if (p.slug && p.slug !== existing.slug) {
      const { data: dup } = await client
        .from("website_pages")
        .select("id")
        .eq("website_id", existing.website_id)
        .eq("slug", p.slug)
        .neq("id", existing.id)
        .maybeSingle();
      if (dup) return res.status(409).json({ error: `Slug '/${p.slug}' is already in use.` });

      // Record redirect for SEO continuity
      await client
        .from("website_page_redirects")
        .upsert(
          {
            school_id: req.schoolId!,
            website_id: existing.website_id,
            from_slug: existing.slug,
            to_slug: p.slug,
          },
          { onConflict: "website_id,from_slug" }
        );
    }

    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };
    if (p.title !== undefined) updatePayload.title = sanitizePlainText(p.title, 120);
    if (p.slug !== undefined) updatePayload.slug = p.slug;
    if (p.page_type !== undefined) updatePayload.page_type = p.page_type;
    if (p.is_enabled !== undefined) updatePayload.is_enabled = p.is_enabled;
    if (p.status !== undefined) updatePayload.status = p.status;
    if (p.show_in_navigation !== undefined) updatePayload.show_in_navigation = p.show_in_navigation;
    if (p.show_in_footer !== undefined) updatePayload.show_in_footer = p.show_in_footer;
    if (p.parent_page_id !== undefined) updatePayload.parent_page_id = p.parent_page_id;
    if (p.featured_image !== undefined) updatePayload.featured_image = p.featured_image ? sanitizeSafeUrl(p.featured_image) : null;
    if (p.seo_title !== undefined) updatePayload.seo_title = p.seo_title ? sanitizePlainText(p.seo_title, 160) : null;
    if (p.seo_description !== undefined) updatePayload.seo_description = p.seo_description ? sanitizePlainText(p.seo_description, 320) : null;
    if (p.canonical_url !== undefined) updatePayload.canonical_url = p.canonical_url ? sanitizeSafeUrl(p.canonical_url) : null;
    if (p.allow_indexing !== undefined) updatePayload.allow_indexing = p.allow_indexing;
    if (p.sort_order !== undefined) updatePayload.sort_order = p.sort_order;

    if (p.draft_sections !== undefined) {
      const cleanSections = sanitizeSectionList(p.draft_sections);
      updatePayload.draft_sections = cleanSections;
      updatePayload.content = sectionsToHomeContent(cleanSections, existing.content);
    } else if (p.content !== undefined) {
      updatePayload.content = p.content;
      updatePayload.draft_sections = homeContentToSections(p.content);
    }

    let { data: updated, error } = await client
      .from("website_pages")
      .update(updatePayload)
      .eq("id", existing.id)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();

    if (error && isMissingSchemaError(error) && "show_in_footer" in updatePayload) {
      const { show_in_footer: _omitFooter, ...legacyUpdate } = updatePayload;
      ({ data: updated, error } = await client
        .from("website_pages")
        .update(legacyUpdate)
        .eq("id", existing.id)
        .eq("school_id", req.schoolId!)
        .select("*")
        .single());
    }

    if (error || !updated) return res.status(500).json({ error: error?.message || "Update failed." });

    await client
      .from("school_websites")
      .update({ has_unpublished_changes: true, updated_at: new Date().toISOString() })
      .eq("id", existing.website_id);

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.page.update",
      entity: "website_page",
      entityId: existing.id,
      after: { slug: updated.slug, status: updated.status },
    }).catch(() => {});

    return res.json({ data: { page: updated } });
  }
);

websiteRouter.post(
  "/pages/:pageId/duplicate",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { data: existing } = await client
      .from("website_pages")
      .select("*")
      .eq("id", req.params.pageId)
      .eq("school_id", req.schoolId!)
      .maybeSingle();
    if (!existing) return res.status(404).json({ error: "Page not found." });

    const baseSlug = `${existing.slug === "home" ? "home-copy" : existing.slug}-copy`.slice(0, 42);
    const uniqueSlug = `${baseSlug}-${Date.now().toString(36).slice(-4)}`;

    const { data: duplicated, error } = await client
      .from("website_pages")
      .insert({
        school_id: req.schoolId!,
        website_id: existing.website_id,
        title: `${existing.title} (Copy)`.slice(0, 120),
        slug: uniqueSlug,
        page_type: existing.page_type === "home" ? "standard" : existing.page_type,
        is_homepage: false,
        is_enabled: false,
        status: "draft",
        show_in_navigation: false,
        featured_image: existing.featured_image,
        seo_title: existing.seo_title,
        seo_description: existing.seo_description,
        allow_indexing: true,
        sort_order: Number(existing.sort_order || 0) + 1,
        draft_sections: existing.draft_sections || [],
        content: existing.content || {},
      })
      .select("*")
      .single();

    if (error || !duplicated) return res.status(500).json({ error: error?.message || "Duplicate failed." });
    return res.status(201).json({ data: { page: duplicated } });
  }
);

websiteRouter.delete(
  "/pages/:pageId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { data: existing } = await client
      .from("website_pages")
      .select("id, slug, website_id, is_homepage")
      .eq("id", req.params.pageId)
      .eq("school_id", req.schoolId!)
      .maybeSingle();

    if (!existing) return res.status(404).json({ error: "Page not found." });
    if (existing.slug === "home" || existing.is_homepage) {
      return res.status(400).json({ error: "The homepage cannot be deleted." });
    }
    if (existing.slug === "mandatory-disclosure") {
      const { data: siteLock } = await client
        .from("school_websites")
        .select("is_cbse_locked")
        .eq("id", existing.website_id)
        .maybeSingle();
      if ((siteLock as any)?.is_cbse_locked) {
        return res.status(400).json({
          error: "Mandatory Public Disclosure is required under CBSE Appendix IX and cannot be deleted while the CBSE template is active.",
        });
      }
    }

    const { error } = await client
      .from("website_pages")
      .delete()
      .eq("id", existing.id)
      .eq("school_id", req.schoolId!);

    if (error) return res.status(500).json({ error: error.message });

    await client
      .from("school_websites")
      .update({ has_unpublished_changes: true, updated_at: new Date().toISOString() })
      .eq("id", existing.website_id);

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.page.delete",
      entity: "website_page",
      entityId: existing.id,
      before: { slug: existing.slug },
    }).catch(() => {});

    return res.json({ data: { success: true } });
  }
);

// 7. Media Library & Quota Endpoints
websiteRouter.get(
  "/media",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const rawCategory = (req.query.category as string | undefined)?.trim();
    const rawSearch = (req.query.search as string | undefined)?.trim().toLowerCase();

    const syncStats = await syncSchoolWebsiteMedia(req.schoolId!, client);

    let query = client
      .from("website_media")
      .select("*")
      .eq("school_id", req.schoolId!)
      .order("created_at", { ascending: false });

    if (rawCategory && rawCategory !== "all") {
      const safeCat = sanitizePlainText(rawCategory, 60).toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (safeCat) {
        query = query.or(`category.eq.${safeCat},folder.eq.${safeCat}`);
      }
    }

    const [{ data, error }, quota] = await Promise.all([
      query,
      getWebsiteStorageQuota(req.schoolId!, client),
    ]);

    if (error) return res.status(500).json({ error: error.message });

    let mediaList = data || [];
    if (rawSearch) {
      mediaList = mediaList.filter((m: any) =>
        String(m.file_name || "").toLowerCase().includes(rawSearch) ||
        String(m.alt_text || "").toLowerCase().includes(rawSearch) ||
        String(m.category || "").toLowerCase().includes(rawSearch)
      );
    }

    return res.json({
      data: {
        media: mediaList,
        quota,
        syncedCount: syncStats.syncedCount,
        repairedCount: syncStats.repairedCount,
      },
    });
  }
);

websiteRouter.post(
  "/media/sync",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const syncStats = await syncSchoolWebsiteMedia(req.schoolId!, client);
    const [{ data, error }, quota] = await Promise.all([
      client
        .from("website_media")
        .select("*")
        .eq("school_id", req.schoolId!)
        .order("created_at", { ascending: false }),
      getWebsiteStorageQuota(req.schoolId!, client),
    ]);
    if (error) return res.status(500).json({ error: error.message });
    return res.json({
      data: {
        media: data || [],
        quota,
        syncedCount: syncStats.syncedCount,
        repairedCount: syncStats.repairedCount,
      },
    });
  }
);

websiteRouter.post(
  "/media/upload",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = mediaUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        error: parsed.error.issues[0]?.message || "Invalid media upload request.",
      });
    }

    const client = req.supabaseClient || defaultSupabase;
    const result = await uploadWebsiteMediaAsset({
      schoolId: req.schoolId!,
      websiteId: parsed.data.website_id || null,
      userId: req.user?.id || null,
      fileName: parsed.data.file_name,
      mimeType: parsed.data.mime_type,
      base64Content: parsed.data.base64_content,
      category: parsed.data.category,
      folder: parsed.data.folder,
      altText: parsed.data.alt_text,
      client,
    });

    if (!result.success) {
      return res.status(result.statusCode || 400).json({ error: result.error, quota: result.quota });
    }

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.media.upload",
      entity: "website_media",
      entityId: result.media!.id,
      after: { file_name: result.media!.file_name, file_size: result.media!.file_size },
    }).catch(() => {});

    return res.status(201).json({ data: { media: result.media, quota: result.quota } });
  }
);

websiteRouter.patch(
  "/media/:mediaId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = mediaUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid metadata." });
    const client = req.supabaseClient || defaultSupabase;

    const nextCategory =
      parsed.data.category !== undefined ? normalizeMediaCategory(parsed.data.category) : undefined;
    const nextFolder =
      parsed.data.folder !== undefined
        ? sanitizePlainText(parsed.data.folder, 60).toLowerCase()
        : nextCategory;

    const updateFields: Record<string, any> = {
      ...(parsed.data.alt_text !== undefined
        ? { alt_text: parsed.data.alt_text ? sanitizePlainText(parsed.data.alt_text, 240) : null }
        : {}),
      ...(nextFolder !== undefined ? { folder: nextFolder } : {}),
      ...(nextCategory !== undefined ? { category: nextCategory } : {}),
      ...(parsed.data.contains_identifiable_students !== undefined
        ? { contains_identifiable_students: Boolean(parsed.data.contains_identifiable_students) }
        : {}),
      ...(parsed.data.photo_consent_confirmed !== undefined
        ? { photo_consent_confirmed: Boolean(parsed.data.photo_consent_confirmed) }
        : {}),
    };

    let { data: updated, error } = await client
      .from("website_media")
      .update(updateFields)
      .eq("id", req.params.mediaId)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();

    if (error && isMissingSchemaError(error)) {
      const { contains_identifiable_students: _c, photo_consent_confirmed: _p, ...legacyFields } = updateFields;
      ({ data: updated, error } = await client
        .from("website_media")
        .update(legacyFields)
        .eq("id", req.params.mediaId)
        .eq("school_id", req.schoolId!)
        .select("*")
        .single());
    }

    if (error || !updated) return res.status(404).json({ error: error?.message || "Media item not found." });
    return res.json({ data: { media: updated } });
  }
);

websiteRouter.get(
  "/media/:mediaId/usage",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { data: mediaRow } = await client
      .from("website_media")
      .select("file_url")
      .eq("id", req.params.mediaId)
      .eq("school_id", req.schoolId!)
      .maybeSingle();
    if (!mediaRow) return res.status(404).json({ error: "Media not found." });

    const references = await findMediaReferences(req.schoolId!, mediaRow.file_url, client);
    return res.json({ data: { references } });
  }
);

websiteRouter.delete(
  "/media/:mediaId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const force = req.query.force === "true";
    const result = await deleteWebsiteMediaAsset({
      schoolId: req.schoolId!,
      mediaId: req.params.mediaId,
      force,
      client,
    });

    if (!result.success) {
      return res.status(result.statusCode || 400).json({
        error: result.error,
        inUse: result.inUse,
        references: result.references,
      });
    }

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.media.delete",
      entity: "website_media",
      entityId: req.params.mediaId,
    }).catch(() => {});

    return res.json({ data: { success: true, quota: result.quota } });
  }
);

// 8. News, Notices & Events CRUD
websiteRouter.get(
  "/posts",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    let query = client
      .from("website_posts")
      .select("*")
      .eq("school_id", req.schoolId!)
      .order("is_pinned", { ascending: false })
      .order("publication_date", { ascending: false });

    const cat = req.query.category as string | undefined;
    if (cat && cat !== "all") query = query.eq("category", cat);

    const { data, error } = await query;
    if (error) return res.status(500).json({ error: error.message });
    return res.json({ data: { posts: data || [] } });
  }
);

websiteRouter.post(
  "/posts",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = websitePostSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid notice payload." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const { website } = await ensureSchoolWebsiteInitialized(req.schoolId!, client);
    const p = parsed.data;
    const now = new Date().toISOString();

    const { data: created, error } = await client
      .from("website_posts")
      .insert({
        school_id: req.schoolId!,
        website_id: website?.id || null,
        title: sanitizePlainText(p.title, 200),
        description: sanitizeMultilineText(p.description, 20000),
        category: p.category,
        featured_image: p.featured_image ? sanitizeSafeUrl(p.featured_image) : null,
        attachment_url: p.attachment_url ? sanitizeSafeUrl(p.attachment_url) : null,
        attachment_name: p.attachment_name ? sanitizePlainText(p.attachment_name, 200) : null,
        event_date: p.event_date || null,
        publication_date: p.publication_date || now,
        expiry_date: p.expiry_date || null,
        priority: p.priority,
        is_featured: p.is_featured,
        is_pinned: p.is_pinned,
        is_published: p.is_published,
        status: p.status || (p.is_published ? "published" : "draft"),
        created_by: req.user?.id || null,
        updated_by: req.user?.id || null,
        created_at: now,
        updated_at: now,
      })
      .select("*")
      .single();

    if (error || !created) return res.status(500).json({ error: error?.message || "Failed to create post." });

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.post.create",
      entity: "website_post",
      entityId: created.id,
      after: { title: created.title, category: created.category, status: created.status },
    }).catch(() => {});

    return res.status(201).json({ data: { post: created } });
  }
);

websiteRouter.put(
  "/posts/:postId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = websitePostUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid update." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const p = parsed.data;
    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
      updated_by: req.user?.id || null,
    };

    if (p.title !== undefined) updatePayload.title = sanitizePlainText(p.title, 200);
    if (p.description !== undefined) updatePayload.description = sanitizeMultilineText(p.description, 20000);
    if (p.category !== undefined) updatePayload.category = p.category;
    if (p.featured_image !== undefined) updatePayload.featured_image = p.featured_image ? sanitizeSafeUrl(p.featured_image) : null;
    if (p.attachment_url !== undefined) updatePayload.attachment_url = p.attachment_url ? sanitizeSafeUrl(p.attachment_url) : null;
    if (p.attachment_name !== undefined) updatePayload.attachment_name = p.attachment_name ? sanitizePlainText(p.attachment_name, 200) : null;
    if (p.event_date !== undefined) updatePayload.event_date = p.event_date;
    if (p.publication_date !== undefined) updatePayload.publication_date = p.publication_date;
    if (p.expiry_date !== undefined) updatePayload.expiry_date = p.expiry_date;
    if (p.priority !== undefined) updatePayload.priority = p.priority;
    if (p.is_featured !== undefined) updatePayload.is_featured = p.is_featured;
    if (p.is_pinned !== undefined) updatePayload.is_pinned = p.is_pinned;
    if (p.is_published !== undefined) {
      updatePayload.is_published = p.is_published;
      if (p.status === undefined) updatePayload.status = p.is_published ? "published" : "draft";
    }
    if (p.status !== undefined) updatePayload.status = p.status;

    const { data: updated, error } = await client
      .from("website_posts")
      .update(updatePayload)
      .eq("id", req.params.postId)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();

    if (error || !updated) return res.status(404).json({ error: error?.message || "Post not found." });

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.post.update",
      entity: "website_post",
      entityId: updated.id,
      after: { title: updated.title, status: updated.status },
    }).catch(() => {});

    return res.json({ data: { post: updated } });
  }
);

websiteRouter.delete(
  "/posts/:postId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { error } = await client
      .from("website_posts")
      .delete()
      .eq("id", req.params.postId)
      .eq("school_id", req.schoolId!);

    if (error) return res.status(500).json({ error: error.message });

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.post.delete",
      entity: "website_post",
      entityId: req.params.postId,
    }).catch(() => {});

    return res.json({ data: { success: true } });
  }
);

// 9. Admission Enquiries CRM & Conversion to Student Admission
websiteRouter.get(
  "/enquiries",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    let query = client
      .from("admission_enquiries")
      .select("*")
      .eq("school_id", req.schoolId!)
      .order("created_at", { ascending: false });

    const status = req.query.status as string | undefined;
    if (status && status !== "all") query = query.eq("status", status);

    const { data, error } = await query;
    if (error) return res.status(500).json({ error: error.message });

    const search = (req.query.search as string | undefined)?.toLowerCase().trim();
    const list = (data || []).filter((e: any) => {
      if (!search) return true;
      return (
        e.parent_name?.toLowerCase().includes(search) ||
        e.student_name?.toLowerCase().includes(search) ||
        e.phone?.toLowerCase().includes(search) ||
        e.class_grade?.toLowerCase().includes(search) ||
        e.email?.toLowerCase().includes(search)
      );
    });

    return res.json({ data: { enquiries: list } });
  }
);

websiteRouter.get(
  "/enquiries/:enquiryId/activities",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { data, error } = await client
      .from("admission_enquiry_activities")
      .select("*")
      .eq("enquiry_id", req.params.enquiryId)
      .eq("school_id", req.schoolId!)
      .order("created_at", { ascending: false });

    if (error) return res.status(500).json({ error: error.message });
    return res.json({ data: { activities: data || [] } });
  }
);

websiteRouter.patch(
  "/enquiries/:enquiryId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = enquiryStatusUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid update." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const { data: existing } = await client
      .from("admission_enquiries")
      .select("*")
      .eq("id", req.params.enquiryId)
      .eq("school_id", req.schoolId!)
      .maybeSingle();

    if (!existing) return res.status(404).json({ error: "Enquiry not found." });

    const p = parsed.data;
    const normalizedStatus = p.status === "follow-up" ? "follow_up" : p.status;
    const now = new Date().toISOString();

    const { data: updated, error } = await client
      .from("admission_enquiries")
      .update({
        status: normalizedStatus,
        internal_notes: p.internal_notes !== undefined ? (p.internal_notes ? sanitizeMultilineText(p.internal_notes, 4000) : null) : existing.internal_notes,
        assigned_to: p.assigned_to !== undefined ? p.assigned_to : existing.assigned_to,
        follow_up_at: p.follow_up_at !== undefined ? p.follow_up_at : existing.follow_up_at,
        updated_at: now,
      })
      .eq("id", existing.id)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();

    if (error || !updated) return res.status(500).json({ error: error?.message || "Update failed." });

    await client.from("admission_enquiry_activities").insert({
      school_id: req.schoolId!,
      enquiry_id: existing.id,
      actor_id: req.user?.id || null,
      activity_type: existing.status !== normalizedStatus ? "status_change" : "note",
      previous_status: existing.status,
      new_status: normalizedStatus,
      note: p.internal_notes ? sanitizePlainText(p.internal_notes, 500) : `Updated status to ${normalizedStatus}`,
    });

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.enquiry.update",
      entity: "admission_enquiry",
      entityId: existing.id,
      before: { status: existing.status },
      after: { status: normalizedStatus },
    }).catch(() => {});

    return res.json({ data: { enquiry: updated } });
  }
);

websiteRouter.post(
  "/enquiries/:enquiryId/convert",
  requirePermission("students.write"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { data: existing } = await client
      .from("admission_enquiries")
      .select("*")
      .eq("id", req.params.enquiryId)
      .eq("school_id", req.schoolId!)
      .maybeSingle();

    if (!existing) return res.status(404).json({ error: "Enquiry not found." });

    if (existing.converted_student_id) {
      return res.status(409).json({
        error: "This enquiry has already been converted to an admitted student.",
        converted_student_id: existing.converted_student_id,
      });
    }

    const nextStatus = existing.status === "converted" ? "converted" : "admission_in_progress";
    const { data: updated, error } = await client
      .from("admission_enquiries")
      .update({
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();

    if (error || !updated) return res.status(500).json({ error: error?.message || "Conversion prep failed." });

    await client.from("admission_enquiry_activities").insert({
      school_id: req.schoolId!,
      enquiry_id: existing.id,
      actor_id: req.user?.id || null,
      activity_type: "conversion_started",
      previous_status: existing.status,
      new_status: nextStatus,
      note: "Opened pre-filled Student Admission Wizard from enquiry.",
    });

    const queryParams = new URLSearchParams({
      enquiryId: existing.id,
      studentName: existing.student_name || "",
      parentName: existing.parent_name || "",
      phone: existing.phone || "",
      email: existing.email || "",
      classGrade: existing.class_grade || "",
    });

    return res.json({
      data: {
        enquiry: updated,
        wizardUrl: `/admin/students/new?${queryParams.toString()}`,
      },
    });
  }
);

websiteRouter.post(
  "/enquiries/:enquiryId/complete-conversion",
  requirePermission("students.write"),
  async (req: Request, res: Response) => {
    const studentId = typeof req.body?.studentId === "string" ? req.body.studentId : null;
    if (!studentId) {
      return res.status(400).json({ error: "studentId is required." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const now = new Date().toISOString();

    const { data: updated, error } = await client
      .from("admission_enquiries")
      .update({
        status: "converted",
        converted_student_id: studentId,
        converted_at: now,
        updated_at: now,
      })
      .eq("id", req.params.enquiryId)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();

    if (error || !updated) {
      return res.status(404).json({ error: error?.message || "Enquiry not found." });
    }

    await client.from("admission_enquiry_activities").insert({
      school_id: req.schoolId!,
      enquiry_id: req.params.enquiryId,
      actor_id: req.user?.id || null,
      activity_type: "converted",
      new_status: "converted",
      note: `Student admission completed (Student ID: ${studentId}).`,
    });

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.enquiry.convert_complete",
      entity: "admission_enquiry",
      entityId: req.params.enquiryId,
      after: { converted_student_id: studentId },
    }).catch(() => {});

    return res.json({ data: { enquiry: updated } });
  }
);

// 10. Server-side Analytics Summary
websiteRouter.get(
  "/analytics",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    try {
      const client = req.supabaseClient || defaultSupabase;
      const summary = await getServerWebsiteAnalytics({
        schoolId: req.schoolId!,
        period: (req.query.period as string) || "7d",
        customStart: req.query.start as string | undefined,
        customEnd: req.query.end as string | undefined,
        client,
      });
      return res.json({ data: { summary } });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to load analytics." });
    }
  }
);

// 11. Custom Domain Configuration & Real DNS / Vercel Verification
websiteRouter.get(
  "/domain",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { website } = await ensureSchoolWebsiteInitialized(req.schoolId!, client);
    const domain = website?.custom_domain || null;
    const token = website?.custom_domain_verification_token || "myzkool-verify-pending";
    const instructions = domain ? buildDomainDnsInstructions(domain, token) : [];
    return res.json({
      data: {
        subdomain: website?.subdomain,
        customDomain: domain,
        status: website?.custom_domain_status || "unconfigured",
        verificationToken: website?.custom_domain_verification_token || null,
        verifiedAt: website?.custom_domain_verified_at || null,
        lastCheckedAt: website?.custom_domain_last_checked_at || null,
        lastError: website?.custom_domain_error || null,
        vercelConfigured: Boolean(process.env.VERCEL_API_TOKEN && process.env.VERCEL_PROJECT_ID),
        instructions,
      },
    });
  }
);

websiteRouter.put(
  "/domain",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = domainUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid domain format." });
    }

    const client = req.supabaseClient || defaultSupabase;
    const result = await saveSchoolCustomDomain({
      schoolId: req.schoolId!,
      customDomain: parsed.data.custom_domain,
      client,
    });

    if (!result.success) {
      return res.status(result.statusCode || 400).json({ error: result.error });
    }

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.domain.update",
      entity: "school_website",
      entityId: req.schoolId!,
      after: { custom_domain: result.customDomain, status: result.status },
    }).catch(() => {});

    return res.json({ data: result });
  }
);

websiteRouter.post(
  "/domain/verify",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const result = await verifySchoolCustomDomain({
      schoolId: req.schoolId!,
      client,
    });

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.domain.verify",
      entity: "school_website",
      entityId: req.schoolId!,
      after: { domain: result.domain, status: result.status, sslStatus: result.sslStatus },
    }).catch(() => {});

    return res.json({ data: result });
  }
);

// 12. Provision a standard page directly from the 26-page Website Catalog
websiteRouter.post(
  "/pages/from-template",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const slug = String(req.body?.templateSlug || req.body?.slug || "").trim().toLowerCase();
    const tpl = getWebsitePageTemplate(slug);
    if (!tpl) {
      return res.status(404).json({
        error: "Unknown page template.",
        availableTemplates: WEBSITE_PAGE_TEMPLATES.map((t) => ({ slug: t.slug, title: t.title })),
      });
    }

    const client = req.supabaseClient || defaultSupabase;
    const { school, website, pages } = await ensureSchoolWebsiteInitialized(req.schoolId!, client);
    if (!website) return res.status(404).json({ error: "Website not initialized." });

    const existing = pages.find((p) => p.slug.toLowerCase() === tpl.slug.toLowerCase());
    if (existing) {
      return res.json({ data: { page: existing, alreadyExists: true } });
    }

    const parentPage = tpl.recommendedParentSlug
      ? pages.find((p) => p.slug.toLowerCase() === tpl.recommendedParentSlug?.toLowerCase())
      : undefined;

    const cleanSections = sanitizeSectionList(tpl.buildSections(school, website));
    const schoolName = school?.name || website.site_name || "School";
    const seoTitle = `${tpl.seoTitleSuffix} | ${schoolName}`.slice(0, 160);
    const seoDescription = tpl.seoDescriptionTemplate(schoolName, school?.city || website.city).slice(0, 320);

    const insertPayload: Record<string, any> = {
      school_id: req.schoolId!,
      website_id: website.id,
      title: tpl.title,
      slug: tpl.slug,
      page_type: tpl.pageType,
      is_homepage: tpl.slug === "home",
      is_enabled: req.body?.is_enabled !== false,
      status: req.body?.status === "draft" ? "draft" : "published",
      show_in_navigation: tpl.showInNavDefault,
      show_in_footer: tpl.showInFooterDefault,
      parent_page_id: parentPage?.id || null,
      seo_title: seoTitle,
      seo_description: seoDescription,
      allow_indexing: true,
      sort_order: pages.reduce((max, item) => Math.max(max, Number(item.sort_order || 0)), 0) + 1,
      draft_sections: cleanSections,
      published_sections: req.body?.status === "draft" ? [] : cleanSections,
      content: sectionsToHomeContent(cleanSections, {}),
    };

    let { data: created, error } = await client
      .from("website_pages")
      .insert(insertPayload)
      .select("*")
      .single();

    if (error && isMissingSchemaError(error)) {
      const { show_in_footer: _omitFooter, ...legacyInsert } = insertPayload;
      ({ data: created, error } = await client
        .from("website_pages")
        .insert(legacyInsert)
        .select("*")
        .single());
    }

    if (error || !created) {
      return res.status(500).json({ error: error?.message || "Failed to add page from template." });
    }

    await client
      .from("school_websites")
      .update({ has_unpublished_changes: true, updated_at: new Date().toISOString() })
      .eq("id", website.id);

    return res.status(201).json({ data: { page: created, alreadyExists: false } });
  }
);

// 13. Non-PII ERP Context (Active Staff names/roles for Faculty import, Fee Schedule summaries, Calendar, Transport Routes)
websiteRouter.get(
  "/erp-context",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    try {
      const client = req.supabaseClient || defaultSupabase;
      const context = await getCmsSafeErpContext(req.schoolId!, client);
      return res.json({ data: context });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to load ERP context." });
    }
  }
);

// 14. School Documents & Mandatory Public Disclosure CRUD
websiteRouter.get(
  "/documents",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { documents, tableMissing } = await listWebsiteDocuments(req.schoolId!, client, false);
    return res.json({ data: { documents, tableMissing } });
  }
);

websiteRouter.post(
  "/documents",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = websiteDocumentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid document payload." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const { website } = await ensureSchoolWebsiteInitialized(req.schoolId!, client);
    const d = parsed.data;
    const fileUrl = sanitizeSafeUrl(d.file_url);
    if (!fileUrl) return res.status(400).json({ error: "Invalid file URL." });

    const insertDoc: Record<string, any> = {
      school_id: req.schoolId!,
      website_id: website?.id || null,
      title: sanitizePlainText(d.title, 200),
      category: d.category,
      description: d.description ? sanitizeMultilineText(d.description, 1000) : null,
      file_url: fileUrl,
      file_name: d.file_name ? sanitizePlainText(d.file_name, 200) : null,
      file_size_bytes: d.file_size_bytes ?? null,
      academic_year: d.academic_year ? sanitizePlainText(d.academic_year, 40) : null,
      certificate_number: d.certificate_number ? sanitizePlainText(d.certificate_number, 120) : null,
      issuing_authority: d.issuing_authority ? sanitizePlainText(d.issuing_authority, 200) : null,
      issue_date: d.issue_date || null,
      expiry_date: d.expiry_date || null,
      verification_status: d.verification_status || "pending",
      is_mandatory_disclosure: Boolean(d.is_mandatory_disclosure),
      is_published: d.is_published !== false,
      sort_order: d.sort_order ?? 0,
    };

    let { data: created, error } = await client
      .from("website_documents")
      .insert(insertDoc)
      .select("*")
      .single();

    if (error && isMissingSchemaError(error)) {
      const {
        certificate_number: _c,
        issuing_authority: _a,
        issue_date: _id,
        expiry_date: _ed,
        verification_status: _v,
        ...baseDoc
      } = insertDoc;
      ({ data: created, error } = await client
        .from("website_documents")
        .insert(baseDoc)
        .select("*")
        .single());
    }

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.status(503).json({
          code: "MIGRATION_PENDING",
          error: "website_documents table requires applying pending SQL migration 20261204140000.",
        });
      }
      return res.status(500).json({ error: error.message });
    }
    return res.status(201).json({ data: { document: created } });
  }
);

websiteRouter.patch(
  "/documents/:docId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = websiteDocumentUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid document update." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const d = parsed.data;
    const updatePayload: Record<string, any> = { updated_at: new Date().toISOString() };
    if (d.title !== undefined) updatePayload.title = sanitizePlainText(d.title, 200);
    if (d.category !== undefined) updatePayload.category = d.category;
    if (d.description !== undefined) updatePayload.description = d.description ? sanitizeMultilineText(d.description, 1000) : null;
    if (d.file_url !== undefined) updatePayload.file_url = sanitizeSafeUrl(d.file_url);
    if (d.certificate_number !== undefined) updatePayload.certificate_number = d.certificate_number ? sanitizePlainText(d.certificate_number, 120) : null;
    if (d.issuing_authority !== undefined) updatePayload.issuing_authority = d.issuing_authority ? sanitizePlainText(d.issuing_authority, 200) : null;
    if (d.issue_date !== undefined) updatePayload.issue_date = d.issue_date || null;
    if (d.expiry_date !== undefined) updatePayload.expiry_date = d.expiry_date || null;
    if (d.verification_status !== undefined) updatePayload.verification_status = d.verification_status;
    if (d.is_mandatory_disclosure !== undefined) updatePayload.is_mandatory_disclosure = Boolean(d.is_mandatory_disclosure);
    if (d.is_published !== undefined) updatePayload.is_published = Boolean(d.is_published);
    if (d.sort_order !== undefined) updatePayload.sort_order = d.sort_order;

    const { data: updated, error } = await client
      .from("website_documents")
      .update(updatePayload)
      .eq("id", req.params.docId)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();

    if (error || !updated) {
      return res.status(404).json({ error: error?.message || "Document not found." });
    }
    return res.json({ data: { document: updated } });
  }
);

websiteRouter.delete(
  "/documents/:docId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { error } = await client
      .from("website_documents")
      .delete()
      .eq("id", req.params.docId)
      .eq("school_id", req.schoolId!);
    if (error) return res.status(500).json({ error: error.message });
    return res.json({ data: { success: true } });
  }
);

// 15. General Contact Form Inbox Messages
websiteRouter.get(
  "/contact-messages",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { data, error } = await client
      .from("website_contact_messages")
      .select("*")
      .eq("school_id", req.schoolId!)
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.json({ data: { messages: [], tableMissing: true } });
      }
      return res.status(500).json({ error: error.message });
    }
    return res.json({ data: { messages: data || [], tableMissing: false } });
  }
);

websiteRouter.patch(
  "/contact-messages/:messageId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const status = String(req.body?.status || "").trim();
    if (!["new", "in_progress", "resolved", "spam"].includes(status)) {
      return res.status(400).json({ error: "Invalid message status." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const { data, error } = await client
      .from("website_contact_messages")
      .update({
        status,
        staff_notes: req.body?.staff_notes ? sanitizeMultilineText(req.body.staff_notes, 2000) : undefined,
        updated_at: new Date().toISOString(),
      })
      .eq("id", req.params.messageId)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();

    if (error || !data) return res.status(404).json({ error: error?.message || "Message not found." });
    return res.json({ data: { message: data } });
  }
);
