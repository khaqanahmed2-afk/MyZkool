/**
 * Website CBSE Appendix IX Disclosure, CBSE Template Provisioner, Annual Reports,
 * Privacy-Conscious Transfer Certificates, Navigation Menu Builder, and Admission Applications Router.
 */

import { Router, type Request, type Response } from "express";
import { requirePermission } from "../middleware/permissions";
import { createAuditLogEntry } from "../middleware/audit";
import { supabase as defaultSupabase } from "../lib/supabase";
import {
  cbseDisclosureUpdateSchema,
  annualReportSchema,
  annualReportUpdateSchema,
  publicTcCreateSchema,
  navigationItemSchema,
  navigationItemUpdateSchema,
  sanitizePlainText,
  sanitizeMultilineText,
  sanitizeSafeUrl,
} from "../../packages/shared/src/schemas/website";
import {
  CBSE_APPENDIX_IX_SCHEMA_VERSION,
  evaluateCbseDisclosureChecklist,
} from "../../packages/shared/src/cbseDisclosureCatalog";
import {
  CBSE_RECOMMENDED_PAGE_SLUGS,
  getWebsitePageTemplate,
} from "../../packages/shared/src/websitePageCatalog";
import { sanitizeSectionList, sectionsToHomeContent } from "../../packages/shared/src/websiteSections";
import {
  ensureSchoolWebsiteInitialized,
  getPublicSafeErpContext,
  listWebsiteDocuments,
  getWebsiteCbseDisclosureRow,
  listWebsiteAnnualReports,
  listWebsiteNavigationItems,
  isMissingSchemaError,
} from "../services/websiteBackendService";

export const websiteCbseRouter = Router();

// 1. CBSE Mandatory Public Disclosure (Appendix IX) & Dashboard Completeness Evaluation
websiteCbseRouter.get(
  "/cbse-disclosure",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { school, website } = await ensureSchoolWebsiteInitialized(req.schoolId!, client);
    const [{ disclosure, tableMissing }, { documents }, publicErp] = await Promise.all([
      getWebsiteCbseDisclosureRow(req.schoolId!, client, false),
      listWebsiteDocuments(req.schoolId!, client, false),
      getPublicSafeErpContext(req.schoolId!, client),
    ]);

    // Seed empty Part A fields strictly from authentic school/website record without fabricating statutory numbers
    const existingGen = disclosure?.general_info || {};
    const seededGeneral = {
      school_name: existingGen.school_name ?? school?.name ?? website?.site_name ?? "",
      affiliation_number: existingGen.affiliation_number ?? "",
      school_code: existingGen.school_code ?? "",
      address:
        existingGen.address ??
        ([school?.address || website?.address, school?.city || website?.city, school?.state || website?.state]
          .filter(Boolean)
          .join(", ") || ""),
      pin_code: existingGen.pin_code ?? school?.pin_code ?? website?.postal_code ?? "",
      principal_name: existingGen.principal_name ?? school?.principal_name ?? "",
      principal_qualification: existingGen.principal_qualification ?? "",
      official_email: existingGen.official_email ?? school?.official_email ?? website?.contact_email ?? "",
      contact_phone: existingGen.contact_phone ?? school?.contact_phone ?? website?.contact_phone ?? "",
    };

    const hydratedDisclosure = {
      ...(disclosure || {}),
      schema_version: disclosure?.schema_version || CBSE_APPENDIX_IX_SCHEMA_VERSION,
      academic_year:
        disclosure?.academic_year ||
        publicErp.academicCalendar?.find((y) => y.isCurrent)?.label ||
        "2026-27",
      is_applicable: disclosure?.is_applicable !== false,
      general_info: seededGeneral,
      academics_info: disclosure?.academics_info || {},
      staff_info: disclosure?.staff_info || {},
      infrastructure_info: disclosure?.infrastructure_info || {},
      checklist_applicability: disclosure?.checklist_applicability || {},
      is_published: disclosure?.is_published !== false,
    };

    const checklist = evaluateCbseDisclosureChecklist({
      disclosure: hydratedDisclosure,
      documents,
      hasPublicFeeStructure: (publicErp.feeSchedules?.length || 0) > 0,
      hasPublicAcademicCalendar: (publicErp.academicCalendar?.length || 0) > 0,
    });

    return res.json({
      data: {
        disclosure: hydratedDisclosure,
        documents,
        checklist,
        tableMissing,
        templatePreset: (website as any)?.template_preset || "general",
        isCbseLocked: Boolean((website as any)?.is_cbse_locked),
      },
    });
  }
);

websiteCbseRouter.put(
  "/cbse-disclosure",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = cbseDisclosureUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid disclosure payload." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const { website } = await ensureSchoolWebsiteInitialized(req.schoolId!, client);
    const p = parsed.data;
    const now = new Date().toISOString();

    const payload: Record<string, any> = {
      school_id: req.schoolId!,
      website_id: website?.id || null,
      schema_version: CBSE_APPENDIX_IX_SCHEMA_VERSION,
      updated_at: now,
    };
    if (p.academic_year !== undefined) payload.academic_year = sanitizePlainText(p.academic_year, 40);
    if (p.is_applicable !== undefined) payload.is_applicable = p.is_applicable;
    if (p.general_info !== undefined) payload.general_info = p.general_info;
    if (p.academics_info !== undefined) payload.academics_info = p.academics_info;
    if (p.staff_info !== undefined) payload.staff_info = p.staff_info;
    if (p.infrastructure_info !== undefined) payload.infrastructure_info = p.infrastructure_info;
    if (p.checklist_applicability !== undefined) payload.checklist_applicability = p.checklist_applicability;
    if (p.is_published !== undefined) payload.is_published = p.is_published;
    if (p.mark_reviewed) {
      payload.last_reviewed_at = now;
      payload.reviewed_by = req.user?.id || null;
    }

    const { data, error } = await client
      .from("website_cbse_disclosures")
      .upsert(payload, { onConflict: "school_id" })
      .select("*")
      .single();

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.status(503).json({
          code: "MIGRATION_PENDING",
          error: "website_cbse_disclosures table requires applying pending SQL migration 20261204160000.",
        });
      }
      return res.status(500).json({ error: error.message });
    }

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.cbse_disclosure.update",
      entity: "website_cbse_disclosure",
      entityId: data.id,
    }).catch(() => {});

    return res.json({ data: { disclosure: data } });
  }
);

// 2. Optional Dedicated CBSE School Website Template Initializer
websiteCbseRouter.post(
  "/cbse-template/apply",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { school, website, pages } = await ensureSchoolWebsiteInitialized(req.schoolId!, client);
    if (!website) return res.status(404).json({ error: "Website not initialized." });

    const existingSlugs = new Set(pages.map((p) => p.slug.toLowerCase()));
    const createdPages: any[] = [];
    let maxSort = pages.reduce((m, item) => Math.max(m, Number(item.sort_order || 0)), 0);

    // Ensure parent pages are provisioned first so parent_page_id links cleanly
    const orderedSlugs = [
      ...CBSE_RECOMMENDED_PAGE_SLUGS.filter((s) => !s.includes("/")),
      ...CBSE_RECOMMENDED_PAGE_SLUGS.filter((s) => s.includes("/")),
    ];

    const pageIdBySlug = new Map<string, string>(
      pages.map((p) => [p.slug.toLowerCase(), p.id])
    );

    for (const slug of orderedSlugs) {
      if (existingSlugs.has(slug)) continue;
      const tpl = getWebsitePageTemplate(slug);
      if (!tpl) continue;
      maxSort += 1;
      const cleanSections = sanitizeSectionList(tpl.buildSections(school, website));
      const schoolName = school?.name || website.site_name || "School";
      const parentId = tpl.recommendedParentSlug
        ? pageIdBySlug.get(tpl.recommendedParentSlug.toLowerCase()) || null
        : null;

      const insertPayload: Record<string, any> = {
        school_id: req.schoolId!,
        website_id: website.id,
        title: tpl.title,
        slug: tpl.slug,
        page_type: tpl.pageType,
        is_homepage: tpl.slug === "home",
        is_enabled: true,
        status: "published",
        show_in_navigation: tpl.showInNavDefault,
        show_in_footer: tpl.showInFooterDefault,
        parent_page_id: parentId,
        seo_title: `${tpl.seoTitleSuffix} | ${schoolName}`.slice(0, 160),
        seo_description: tpl
          .seoDescriptionTemplate(schoolName, school?.city || website.city)
          .slice(0, 320),
        allow_indexing: true,
        sort_order: maxSort,
        draft_sections: cleanSections,
        published_sections: cleanSections,
        content: sectionsToHomeContent(cleanSections, {}),
      };

      let { data: created, error } = await client
        .from("website_pages")
        .insert(insertPayload)
        .select("*")
        .single();

      if (error && isMissingSchemaError(error)) {
        const { show_in_footer: _f, ...legacy } = insertPayload;
        ({ data: created } = await client
          .from("website_pages")
          .insert(legacy)
          .select("*")
          .single());
      }

      if (created) {
        createdPages.push(created);
        existingSlugs.add(tpl.slug.toLowerCase());
        pageIdBySlug.set(tpl.slug.toLowerCase(), created.id);
      }
    }

    // Mark website with CBSE template preset & lock protection (gracefully if column pending)
    try {
      await client
        .from("school_websites")
        .update({
          template_preset: "cbse",
          is_cbse_locked: true,
          has_unpublished_changes: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", website.id);
    } catch {}

    // Ensure disclosure record exists with verified school profile Part A (no fabricated values)
    try {
      await client
        .from("website_cbse_disclosures")
        .upsert(
          {
            school_id: req.schoolId!,
            website_id: website.id,
            schema_version: CBSE_APPENDIX_IX_SCHEMA_VERSION,
            general_info: {
              school_name: school?.name || website.site_name || "",
              address: [school?.address || website.address, school?.city || website.city, school?.state || website.state]
                .filter(Boolean)
                .join(", "),
              pin_code: school?.pin_code || website.postal_code || "",
              principal_name: school?.principal_name || "",
              official_email: school?.official_email || website.contact_email || "",
              contact_phone: school?.contact_phone || website.contact_phone || "",
            },
          },
          { onConflict: "school_id" }
        );
    } catch {}

    return res.json({
      data: {
        createdCount: createdPages.length,
        createdPages,
        templatePreset: "cbse",
      },
    });
  }
);

// 3. Year-Wise Annual Reports CRUD
websiteCbseRouter.get(
  "/annual-reports",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { reports, tableMissing } = await listWebsiteAnnualReports(req.schoolId!, client, false);
    return res.json({ data: { reports, tableMissing } });
  }
);

websiteCbseRouter.post(
  "/annual-reports",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = annualReportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid annual report payload." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const { website } = await ensureSchoolWebsiteInitialized(req.schoolId!, client);
    const r = parsed.data;
    const fileUrl = sanitizeSafeUrl(r.file_url);
    if (!fileUrl) return res.status(400).json({ error: "Invalid file URL." });

    const { data, error } = await client
      .from("website_annual_reports")
      .insert({
        school_id: req.schoolId!,
        website_id: website?.id || null,
        academic_year: sanitizePlainText(r.academic_year, 40),
        title: sanitizePlainText(r.title, 200),
        description: r.description ? sanitizeMultilineText(r.description, 1000) : null,
        file_url: fileUrl,
        file_name: r.file_name ? sanitizePlainText(r.file_name, 200) : null,
        published_at: r.published_at || new Date().toISOString().split("T")[0],
        submission_deadline: r.submission_deadline || null,
        is_published: r.is_published !== false,
      })
      .select("*")
      .single();

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.status(503).json({
          code: "MIGRATION_PENDING",
          error: "website_annual_reports table requires applying pending SQL migration 20261204160000.",
        });
      }
      return res.status(500).json({ error: error.message });
    }
    return res.status(201).json({ data: { report: data } });
  }
);

websiteCbseRouter.patch(
  "/annual-reports/:reportId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = annualReportUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid update payload." });
    const client = req.supabaseClient || defaultSupabase;
    const r = parsed.data;
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (r.academic_year !== undefined) patch.academic_year = sanitizePlainText(r.academic_year, 40);
    if (r.title !== undefined) patch.title = sanitizePlainText(r.title, 200);
    if (r.description !== undefined) patch.description = r.description ? sanitizeMultilineText(r.description, 1000) : null;
    if (r.file_url !== undefined) patch.file_url = sanitizeSafeUrl(r.file_url);
    if (r.submission_deadline !== undefined) patch.submission_deadline = r.submission_deadline || null;
    if (r.is_published !== undefined) patch.is_published = Boolean(r.is_published);

    const { data, error } = await client
      .from("website_annual_reports")
      .update(patch)
      .eq("id", req.params.reportId)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();
    if (error || !data) return res.status(404).json({ error: error?.message || "Annual report not found." });
    return res.json({ data: { report: data } });
  }
);

websiteCbseRouter.delete(
  "/annual-reports/:reportId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { error } = await client
      .from("website_annual_reports")
      .delete()
      .eq("id", req.params.reportId)
      .eq("school_id", req.schoolId!);
    if (error) return res.status(500).json({ error: error.message });
    return res.json({ data: { success: true } });
  }
);

// 4. Privacy-Conscious Transfer Certificates (Admin Publish & Revoke + Safe ERP TC Read)
websiteCbseRouter.get(
  "/transfer-certificates",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const [pubRes, erpRes] = await Promise.allSettled([
      client
        .from("website_public_tc_records")
        .select("*")
        .eq("school_id", req.schoolId!)
        .order("created_at", { ascending: false })
        .limit(200),
      client
        .from("student_transfer_certificates")
        .select("id, tc_no, issued_on, status, student_id, students(admission_no, first_name, last_name)")
        .eq("school_id", req.schoolId!)
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    const tableMissing =
      pubRes.status === "fulfilled" && Boolean(pubRes.value.error) && isMissingSchemaError(pubRes.value.error);
    const records = pubRes.status === "fulfilled" && !pubRes.value.error ? pubRes.value.data || [] : [];
    const rawErpTcs = erpRes.status === "fulfilled" && !erpRes.value.error ? erpRes.value.data || [] : [];
    const publishedTcNums = new Set(records.map((r: any) => String(r.tc_number).toLowerCase()));

    const erpCandidates = rawErpTcs
      .filter((row: any) => row.tc_no && !publishedTcNums.has(String(row.tc_no).toLowerCase()))
      .map((row: any) => {
        const st = Array.isArray(row.students) ? row.students[0] : row.students;
        return {
          erp_tc_id: row.id,
          tc_number: row.tc_no,
          admission_number: st?.admission_no || "",
          student_name: [st?.first_name, st?.last_name].filter(Boolean).join(" ").trim(),
          issue_date: row.issued_on || new Date().toISOString().split("T")[0],
        };
      })
      .filter((c: any) => c.student_name && c.admission_number);

    return res.json({ data: { records, erpCandidates, tableMissing } });
  }
);

websiteCbseRouter.post(
  "/transfer-certificates",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = publicTcCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid TC payload." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const p = parsed.data;
    const certUrl = p.certificate_url ? sanitizeSafeUrl(p.certificate_url) : null;

    const { data, error } = await client
      .from("website_public_tc_records")
      .upsert(
        {
          school_id: req.schoolId!,
          erp_tc_id: p.erp_tc_id || null,
          tc_number: sanitizePlainText(p.tc_number, 80),
          admission_number: sanitizePlainText(p.admission_number, 80),
          student_name: sanitizePlainText(p.student_name, 160),
          class_left: p.class_left ? sanitizePlainText(p.class_left, 60) : null,
          academic_year: p.academic_year ? sanitizePlainText(p.academic_year, 40) : null,
          issue_date: p.issue_date,
          certificate_url: certUrl,
          status: "published",
          published_by: req.user?.id || null,
          published_at: new Date().toISOString(),
          revoked_at: null,
          revoke_reason: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "school_id,tc_number" }
      )
      .select("*")
      .single();

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.status(503).json({
          code: "MIGRATION_PENDING",
          error: "website_public_tc_records table requires applying pending SQL migration 20261204160000.",
        });
      }
      return res.status(500).json({ error: error.message });
    }

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.tc.publish",
      entity: "website_public_tc_record",
      entityId: data.id,
      after: { tc_number: data.tc_number },
    }).catch(() => {});

    return res.status(201).json({ data: { record: data } });
  }
);

websiteCbseRouter.patch(
  "/transfer-certificates/:recordId/revoke",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const reason = sanitizePlainText(req.body?.reason || "Revoked by school administration", 300);
    const { data, error } = await client
      .from("website_public_tc_records")
      .update({
        status: "revoked",
        revoke_reason: reason,
        revoked_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", req.params.recordId)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();

    if (error || !data) return res.status(404).json({ error: error?.message || "TC record not found." });

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "website.tc.revoke",
      entity: "website_public_tc_record",
      entityId: data.id,
      after: { tc_number: data.tc_number, reason },
    }).catch(() => {});

    return res.json({ data: { record: data } });
  }
);

// 5. Custom Navigation & Menu Builder CRUD
websiteCbseRouter.get(
  "/navigation",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { items, tableMissing } = await listWebsiteNavigationItems(req.schoolId!, client, false);
    return res.json({ data: { items, tableMissing } });
  }
);

websiteCbseRouter.post(
  "/navigation",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = navigationItemSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid menu item." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const { website } = await ensureSchoolWebsiteInitialized(req.schoolId!, client);
    const n = parsed.data;
    const safeUrl = n.url.startsWith("#") ? n.url : sanitizeSafeUrl(n.url);
    if (!safeUrl) return res.status(400).json({ error: "Invalid link URL." });

    const { data, error } = await client
      .from("website_navigation_items")
      .insert({
        school_id: req.schoolId!,
        website_id: website?.id || null,
        label: sanitizePlainText(n.label, 80),
        target_type: n.target_type,
        page_id: n.page_id || null,
        url: safeUrl,
        parent_id: n.parent_id || null,
        location: n.location,
        sort_order: n.sort_order ?? 0,
        open_in_new_tab: Boolean(n.open_in_new_tab),
        is_enabled: n.is_enabled !== false,
      })
      .select("*")
      .single();

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.status(503).json({
          code: "MIGRATION_PENDING",
          error: "website_navigation_items table requires applying pending SQL migration 20261204160000.",
        });
      }
      return res.status(500).json({ error: error.message });
    }
    return res.status(201).json({ data: { item: data } });
  }
);

websiteCbseRouter.patch(
  "/navigation/:itemId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const parsed = navigationItemUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid menu update." });
    const client = req.supabaseClient || defaultSupabase;
    const n = parsed.data;
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (n.label !== undefined) patch.label = sanitizePlainText(n.label, 80);
    if (n.target_type !== undefined) patch.target_type = n.target_type;
    if (n.page_id !== undefined) patch.page_id = n.page_id;
    if (n.url !== undefined) patch.url = n.url.startsWith("#") ? n.url : sanitizeSafeUrl(n.url);
    if (n.parent_id !== undefined) patch.parent_id = n.parent_id;
    if (n.location !== undefined) patch.location = n.location;
    if (n.sort_order !== undefined) patch.sort_order = n.sort_order;
    if (n.open_in_new_tab !== undefined) patch.open_in_new_tab = Boolean(n.open_in_new_tab);
    if (n.is_enabled !== undefined) patch.is_enabled = Boolean(n.is_enabled);

    const { data, error } = await client
      .from("website_navigation_items")
      .update(patch)
      .eq("id", req.params.itemId)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();
    if (error || !data) return res.status(404).json({ error: error?.message || "Menu item not found." });
    return res.json({ data: { item: data } });
  }
);

websiteCbseRouter.put(
  "/navigation/reorder",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const ids: string[] = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds : [];
    const client = req.supabaseClient || defaultSupabase;
    const now = new Date().toISOString();
    for (let i = 0; i < ids.length; i++) {
      await client
        .from("website_navigation_items")
        .update({ sort_order: i + 1, updated_at: now })
        .eq("id", ids[i])
        .eq("school_id", req.schoolId!);
    }
    return res.json({ data: { success: true } });
  }
);

websiteCbseRouter.delete(
  "/navigation/:itemId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { error } = await client
      .from("website_navigation_items")
      .delete()
      .eq("id", req.params.itemId)
      .eq("school_id", req.schoolId!);
    if (error) return res.status(500).json({ error: error.message });
    return res.json({ data: { success: true } });
  }
);

// 6. Online Admission Applications List & Status Update
websiteCbseRouter.get(
  "/applications",
  requirePermission("website.read"),
  async (req: Request, res: Response) => {
    const client = req.supabaseClient || defaultSupabase;
    const { data, error } = await client
      .from("website_admission_applications")
      .select("*")
      .eq("school_id", req.schoolId!)
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) {
      return res.json({ data: { applications: [], tableMissing: isMissingSchemaError(error) } });
    }
    return res.json({ data: { applications: data || [], tableMissing: false } });
  }
);

websiteCbseRouter.patch(
  "/applications/:appId",
  requirePermission("website.edit"),
  async (req: Request, res: Response) => {
    const status = String(req.body?.status || "").trim();
    if (!["submitted", "under_review", "shortlisted", "converted", "rejected"].includes(status)) {
      return res.status(400).json({ error: "Invalid application status." });
    }
    const client = req.supabaseClient || defaultSupabase;
    const { data, error } = await client
      .from("website_admission_applications")
      .update({
        status,
        converted_student_id: req.body?.converted_student_id || undefined,
        updated_at: new Date().toISOString(),
      })
      .eq("id", req.params.appId)
      .eq("school_id", req.schoolId!)
      .select("*")
      .single();
    if (error || !data) return res.status(404).json({ error: error?.message || "Application not found." });
    return res.json({ data: { application: data } });
  }
);
