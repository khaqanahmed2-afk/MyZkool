/**
 * Comprehensive Verification Suite: MyZkool Website Management Module (Production Upgrade)
 * Tests XSS sanitization, magic-byte file checks, 19-section schema, SEO sitemap/robots,
 * Express RBAC + multi-tenant cross-school isolation, public rate limiting, and domain checks.
 */

import http from "http";
import express from "express";
import {
  sanitizePlainText,
  sanitizeMultilineText,
  sanitizeSafeUrl,
  sanitizeSafeVideoUrl,
  sanitizeGoogleMapsEmbedUrl,
  sanitizeCustomCss,
  websiteDraftUpdateSchema,
  websitePageCreateSchema,
  publicEnquirySubmitSchema,
  publicContactSubmitSchema,
  publicAdmissionApplicationSchema,
  publicTcLookupSchema,
  navigationItemSchema,
  annualReportSchema,
  websiteDocumentSchema,
  SECTION_SCHEMA_VERSION,
} from "../packages/shared/src/schemas/website";
import {
  WEBSITE_SECTION_CATALOG,
  createSectionBlock,
  homeContentToSections,
  sectionsToHomeContent,
  sanitizeSectionList,
} from "../packages/shared/src/websiteSections";
import {
  WEBSITE_PAGE_TEMPLATES,
  CBSE_RECOMMENDED_PAGE_SLUGS,
  getWebsitePageTemplate,
} from "../packages/shared/src/websitePageCatalog";
import { evaluateCbseDisclosureChecklist } from "../packages/shared/src/cbseDisclosureCatalog";
import {
  verifyFileMagicBytes,
  BASIC_WEBSITE_QUOTA_BYTES,
  PRO_WEBSITE_QUOTA_BYTES,
  syncSchoolWebsiteMedia,
  getWebsiteStorageQuota,
  uploadWebsiteMediaAsset,
  extractTenantStorageKeyFromUrl,
  normalizeMediaCategory,
} from "../src/services/websiteMediaService";
import {
  isValidCustomDomainFormat,
  buildDomainDnsInstructions,
} from "../src/services/websiteDomainService";
import {
  buildWebsiteSitemapXml,
  buildWebsiteRobotsTxt,
  isBotUserAgent,
} from "../src/services/websiteBackendService";
import { websiteRouter } from "../src/routes/websiteRoutes";
import { checkEnquiryRateLimit } from "../src/routes/publicWebsiteRoutes";

let passed = 0;
let failed = 0;

function assert(cond: boolean, name: string, detail?: string) {
  if (cond) {
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

async function runTests() {
  console.log("\n=== MYZKOOL WEBSITE MANAGEMENT PRODUCTION VERIFICATION ===\n");

  // 1. XSS & URL Sanitization
  const dirtyText = `Hello <script>alert("xss")</script><img src=x onerror=alert(1)> World`;
  const cleanText = sanitizePlainText(dirtyText);
  assert(!cleanText.includes("<script") && !cleanText.includes("onerror"), "Strips script/onerror tags from plain text");

  const dirtyMulti = `<p>Notice</p><iframe src="https://evil.com"></iframe><script>evil()</script>javascript:void(0)`;
  const cleanMulti = sanitizeMultilineText(dirtyMulti);
  assert(!cleanMulti.includes("<iframe") && !cleanMulti.includes("<script") && !cleanMulti.includes("javascript:"), "Strips iframe/script/javascript: from multiline text");

  assert(sanitizeSafeUrl("javascript:alert(1)") === "", "Rejects javascript: URLs");
  assert(sanitizeSafeUrl("https://cdn.example.com/logo.png") === "https://cdn.example.com/logo.png", "Allows valid HTTPS URLs");
  assert(sanitizeSafeUrl("/s/greenwood/about") === "/s/greenwood/about", "Allows safe relative paths");
  assert(
    sanitizeGoogleMapsEmbedUrl(`<iframe src="https://www.google.com/maps/embed?pb=!1m18"></iframe>`).startsWith("https://www.google.com/maps/"),
    "Extracts and validates Google Maps embed URL"
  );
  assert(sanitizeGoogleMapsEmbedUrl("https://evil.example.com/embed") === "", "Rejects non-Google Maps iframe URLs");

  const cleanCss = sanitizeCustomCss(`@import url("https://evil.com/x.css"); .hero { color: red; width: expression(alert(1)); }`);
  assert(!cleanCss.includes("@import") && !cleanCss.includes("expression"), "Strips @import and CSS expression()");

  // 2. Versioned 53-Section Schema, Video Sanitization, 43-Page Catalog & CBSE Disclosure Engine
  assert(SECTION_SCHEMA_VERSION === 1, "Section JSON schema is versioned (v1)");
  assert(WEBSITE_SECTION_CATALOG.length === 53, `Supports all 53 section types (got ${WEBSITE_SECTION_CATALOG.length})`);
  assert(WEBSITE_PAGE_TEMPLATES.length === 43, `Provides all 43 school website page templates (got ${WEBSITE_PAGE_TEMPLATES.length})`);
  assert(CBSE_RECOMMENDED_PAGE_SLUGS.includes("mandatory-disclosure"), "CBSE template recommends mandatory-disclosure page");
  const disclosureTpl = getWebsitePageTemplate("mandatory-disclosure");
  assert(Boolean(disclosureTpl && disclosureTpl.buildSections({ name: "Test Academy" }).length >= 3), "Mandatory disclosure template generates valid header, disclosure, and footer sections");
  const legacyAliasTpl = getWebsitePageTemplate("school-history");
  assert(legacyAliasTpl?.slug === "about/history", "Maps legacy slug 'school-history' cleanly to nested 'about/history'");
  const homeTpl = getWebsitePageTemplate("home");
  assert(Boolean(homeTpl && homeTpl.buildSections({ name: "Test Academy" }).length === 22), "Homepage template provides all 22 configured Phase 3 sections");

  const nowTestMs = new Date("2026-06-01T00:00:00Z").getTime();
  const checklistRes = evaluateCbseDisclosureChecklist({
    nowMs: nowTestMs,
    disclosure: {
      general_info: {
        school_name: "Test Academy",
        affiliation_number: "2130001",
        school_code: "60001",
        address: "MG Road",
        pin_code: "110001",
        principal_name: "Dr. Rao",
        principal_qualification: "Ph.D., M.Ed.",
        official_email: "info@test.in",
        contact_phone: "011-22334455",
      },
      checklist_applicability: { noc_state: false, c_class12_results: false },
    },
    documents: [
      { category: "fire_safety", file_url: "https://cdn.example.com/fire.pdf", is_published: true, expiry_date: "2025-01-01" },
      { category: "building_safety", file_url: "https://cdn.example.com/bldg.pdf", is_published: true, expiry_date: "2026-06-15" },
      { category: "affiliation_letter", file_url: "https://cdn.example.com/aff.pdf", is_published: true },
    ],
    hasPublicFeeStructure: true,
    hasPublicAcademicCalendar: true,
  });
  assert(checklistRes.expiredCount === 1, "Detects expired statutory fire safety certificate");
  assert(checklistRes.expiringSoonCount === 1, "Detects building safety certificate expiring within 30 days");
  assert(
    checklistRes.items.length === 24 && checklistRes.totalApplicable === 22,
    `Excludes non-applicable items from denominator (${checklistRes.totalApplicable} of ${checklistRes.items.length})`
  );
  assert(checklistRes.disclaimer.includes("Does not constitute official CBSE certification"), "Includes mandatory non-certification disclaimer");

  const yt = sanitizeSafeVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert(yt?.embedUrl === "https://www.youtube.com/embed/dQw4w9WgXcQ", "Normalizes YouTube watch URLs to safe embed URLs");
  assert(sanitizeSafeVideoUrl("javascript:alert(1)") === null && sanitizeSafeVideoUrl("https://evil.example/video.mp4") === null, "Rejects unsafe or untrusted video URLs");

  const heroWithSlides = sanitizeSectionList([
    {
      ...createSectionBlock("hero", 0, { name: "Test Academy" }),
      settings: {
        heading: "Main Banner",
        slides: [{ id: "s1", title: "<script>bad</script>Campus Tour", imageUrl: "https://cdn.example.com/hero.jpg" }],
      },
    },
  ]);
  assert(
    heroWithSlides[0].settings.slides?.[0]?.title === "Campus Tour" &&
      heroWithSlides[0].settings.slides?.[0]?.imageUrl === "https://cdn.example.com/hero.jpg",
    "Sanitizes Hero slider slides without stripping valid image URLs"
  );

  const builtHero = createSectionBlock("hero", 0, { name: "Test Academy", city: "Jaipur", affiliation_board: "CBSE" });
  assert(builtHero.settings.heading?.includes("Test Academy") ?? false, "Seeds section headline from school record without dummy data");

  const sections = homeContentToSections(
    {
      hero: { headline: "Custom Hero", description: "Desc", ctaText: "Join" },
      facilities: [{ id: "f1", title: "Robotics Lab", description: "Modern lab" }],
    },
    { name: "Test Academy" }
  );
  assert(sections.some((s) => s.type === "hero" && s.settings.heading === "Custom Hero"), "Upgrades legacy hero content into section block");
  const roundTrip = sectionsToHomeContent(sanitizeSectionList(sections));
  assert(roundTrip.hero.headline === "Custom Hero" && roundTrip.facilities[0].title === "Robotics Lab", "Round-trips section blocks back to HomePageContent losslessly");

  // 3. Zod Validation & Honeypot
  const badDraft = websiteDraftUpdateSchema.safeParse({ primary_color: "not-hex" });
  assert(!badDraft.success, "Rejects invalid hex color in draft schema");
  const nestedPageOk = websitePageCreateSchema.safeParse({ title: "History", slug: "about/history" });
  assert(nestedPageOk.success, "Accepts nested multi-segment slug 'about/history'");
  const badSlug = websitePageCreateSchema.safeParse({ title: "Test", slug: "INVALID SLUG!" });
  assert(!badSlug.success, "Rejects invalid page slug format");

  const validApp = publicAdmissionApplicationSchema.safeParse({
    academic_year: "2026-27",
    class_grade: "Class I",
    student_name: "Aarav Verma",
    parent_name: "Amit Verma",
    phone: "+91 9876543210",
    privacy_consent: true,
  });
  assert(validApp.success, "Accepts valid online admission application payload");

  const validTcLookup = publicTcLookupSchema.safeParse({ tc_number: "TC-2026-01", admission_number: "ADM-101" });
  assert(validTcLookup.success && !publicTcLookupSchema.safeParse({ tc_number: "TC-2026-01" }).success, "Requires both TC Number & Admission Number for privacy-conscious lookup");

  const validNav = navigationItemSchema.safeParse({ label: "History", target_type: "page", url: "/about/history", location: "header" });
  assert(validNav.success, "Validates custom navigation builder item schema");

  const validRep = annualReportSchema.safeParse({ academic_year: "2025-26", title: "Annual Report 2025-26", file_url: "https://cdn.example.com/report.pdf" });
  assert(validRep.success, "Validates annual report upload schema");
  const goodEnq = publicEnquirySubmitSchema.safeParse({
    parent_name: "Amit Verma",
    phone: "+91 9876543210",
    class_grade: "Class 5",
    privacy_consent: true,
  });
  assert(goodEnq.success, "Accepts valid admission enquiry payload");

  const goodContact = publicContactSubmitSchema.safeParse({
    sender_name: "Neha Sharma",
    email: "neha@example.com",
    subject: "Bus Route Enquiry",
    message: "Please share bus availability for Sector 14.",
    privacy_consent: true,
  });
  assert(goodContact.success, "Accepts valid contact form payload");

  const validDoc = websiteDocumentSchema.safeParse({
    title: "CBSE Appendix IX Disclosure",
    category: "mandatory_disclosure",
    file_url: "https://cdn.example.com/disclosure.pdf",
    is_mandatory_disclosure: true,
  });
  assert(validDoc.success, "Accepts valid statutory disclosure document schema");

  // 4. Media Magic-Byte Signatures & Plan Quotas
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const validJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const validPdf = Buffer.from("%PDF-1.7\n1 0 obj", "ascii");
  const fakeExePng = Buffer.from("MZ\x90\x00ThisIsAnExe", "ascii");

  assert(verifyFileMagicBytes(validPng, "image/png").valid, "Accepts real PNG magic bytes");
  assert(verifyFileMagicBytes(validJpg, "image/jpeg").valid, "Accepts real JPEG magic bytes");
  assert(verifyFileMagicBytes(validPdf, "application/pdf").valid, "Accepts real PDF magic bytes");
  assert(!verifyFileMagicBytes(fakeExePng, "image/png").valid, "Rejects spoofed executable masquerading as PNG");
  assert(BASIC_WEBSITE_QUOTA_BYTES === 500 * 1024 * 1024, "Basic tier quota is 500 MB");
  assert(PRO_WEBSITE_QUOTA_BYTES > BASIC_WEBSITE_QUOTA_BYTES * 2.5, "Pro tier quota is 1.5 GB");

  // 5. Dynamic SEO Sitemap & Robots + Bot Filter
  const sitemapOn = buildWebsiteSitemapXml({
    baseUrl: "https://greenwood.myzkool.in",
    allowIndexing: true,
    pages: [
      { slug: "home", is_homepage: true, allow_indexing: true },
      { slug: "admissions", allow_indexing: true },
      { slug: "private-draft", allow_indexing: false },
    ],
  });
  assert(sitemapOn.includes("<loc>https://greenwood.myzkool.in/</loc>"), "Sitemap includes homepage");
  assert(sitemapOn.includes("/admissions</loc>") && !sitemapOn.includes("private-draft"), "Sitemap includes indexable pages and excludes noindex pages");
  assert(buildWebsiteRobotsTxt({ baseUrl: "https://greenwood.myzkool.in", allowIndexing: false }).includes("Disallow: /"), "Robots.txt outputs Disallow: / when indexing disabled");
  assert(isBotUserAgent("Googlebot/2.1 (+http://www.google.com/bot.html)"), "Detects search crawlers for analytics exclusion");

  // 6. Domain Validation & Instructions
  assert(!isValidCustomDomainFormat("app.myzkool.in"), "Blocks claiming platform subdomains");
  assert(isValidCustomDomainFormat("www.greenwoodschool.in"), "Accepts valid school custom domain");
  const dnsRecs = buildDomainDnsInstructions("www.greenwoodschool.in", "myzkool-verify=abc");
  assert(dnsRecs.some((r) => r.type === "CNAME") && dnsRecs.some((r) => r.type === "TXT"), "Generates CNAME + TXT DNS verification instructions");

  // 7. Public Enquiry Rate Limiter
  const key = `test-rate-${Date.now()}`;
  let allowedCount = 0;
  for (let i = 0; i < 6; i++) {
    if (checkEnquiryRateLimit(key)) allowedCount++;
  }
  assert(allowedCount === 5, `Rate-limits excessive public enquiry submissions cleanly (allowed ${allowedCount}/6)`);

  // 8. Express RBAC & Multi-Tenant Route Protection
  process.env.NODE_ENV = "test";
  const testApp = express();
  testApp.use(express.json());
  testApp.use("/api/website-unauth", websiteRouter);

  const teacherApp = express();
  teacherApp.use(express.json());
  teacherApp.use((req: any, _res, next) => {
    req.schoolId = "00000000-0000-0000-0000-000000000001";
    req.user = { id: "u-teacher", role: "teacher", school_id: "00000000-0000-0000-0000-000000000001" };
    req.userRole = "teacher";
    next();
  });
  teacherApp.use("/api/website", websiteRouter);

  const adminApp = express();
  adminApp.use(express.json());
  adminApp.use((req: any, _res, next) => {
    req.schoolId = "00000000-0000-0000-0000-000000000001";
    req.user = { id: "u-admin", role: "admin", school_id: "00000000-0000-0000-0000-000000000001" };
    req.userRole = "admin";
    next();
  });
  adminApp.use("/api/website", websiteRouter);

  const srvUnauth = http.createServer(testApp).listen(0);
  const portUnauth = (srvUnauth.address() as any).port;
  const r401 = await fetch(`http://127.0.0.1:${portUnauth}/api/website-unauth/overview`);
  assert(r401.status === 401, `Unauthenticated request blocked with 401 (got ${r401.status})`);
  srvUnauth.close();

  const srvTeacher = http.createServer(teacherApp).listen(0);
  const portTeacher = (srvTeacher.address() as any).port;
  const rTeacherEdit = await fetch(`http://127.0.0.1:${portTeacher}/api/website/draft`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ site_name: "Hijack" }),
  });
  assert(rTeacherEdit.status === 403, `Teacher blocked from editing website without website.edit (got ${rTeacherEdit.status})`);
  srvTeacher.close();

  const srvAdmin = http.createServer(adminApp).listen(0);
  const portAdmin = (srvAdmin.address() as any).port;
  const rCrossTenant = await fetch(`http://127.0.0.1:${portAdmin}/api/website/overview`, {
    headers: { "x-school-id": "00000000-0000-0000-0000-999999999999" },
  });
  assert(rCrossTenant.status === 403, `Cross-tenant x-school-id mismatch rejected with 403 (got ${rCrossTenant.status})`);

  const rAdminPublish = await fetch(`http://127.0.0.1:${portAdmin}/api/website/publish`, {
    method: "POST",
  });
  assert(rAdminPublish.status === 403, `Admin without website.publish blocked from publishing (got ${rAdminPublish.status})`);
  srvAdmin.close();

  // 9. Media Library Sync, Deduplication, Tenant Isolation & Quota Enforcement
  const schoolAId = "b70261ef-37f1-46c8-a148-2c496a9d33a8";
  const schoolBId = "420fe0cf-adb4-4ff6-8f6f-d2aa1b407974";

  assert(normalizeMediaCategory("logos") === "logo", "Normalizes logos folder -> logo");
  assert(normalizeMediaCategory("chairman") === "principal", "Normalizes leadership -> principal");
  assert(
    extractTenantStorageKeyFromUrl(
      `https://example.supabase.co/storage/v1/object/public/school-assets/${schoolAId}/hero/banner.jpg`,
      schoolAId
    ) === `${schoolAId}/hero/banner.jpg`,
    "Extracts valid tenant storage object key"
  );
  assert(
    extractTenantStorageKeyFromUrl(
      `https://example.supabase.co/storage/v1/object/public/school-assets/${schoolBId}/hero/banner.jpg`,
      schoolAId
    ) === null,
    "Blocks extracting cross-tenant storage object key"
  );
  assert(
    extractTenantStorageKeyFromUrl(
      `https://example.supabase.co/storage/v1/object/public/school-assets/${schoolAId}/signatures/sig.png`,
      schoolAId
    ) === null,
    "Excludes private receipt signature paths from Media Library"
  );

  // Stateful mock Supabase client to test storage sync, dedup, and quota enforcement
  const mockDb: Record<string, any[]> = {
    website_media: [],
    schools: [{ id: schoolAId, logo_url: null }],
    school_websites: [{ id: "web-a", school_id: schoolAId, website_storage_limit_bytes: null }],
    website_pages: [],
    website_posts: [],
    school_subscriptions: [{ school_id: schoolAId, status: "active", subscription_plans: { slug: "pro", name: "Pro" }, created_at: new Date().toISOString() }],
  };
  const mockStorageObjects: Record<string, any[]> = {
    [schoolAId]: [
      { id: null, name: "hero", metadata: null },
      { id: null, name: "gallery", metadata: null },
      { id: null, name: "signatures", metadata: null },
    ],
    [`${schoolAId}/hero`]: [
      { id: "obj-1", name: "1791835387781_campus-hero.jpg", metadata: { size: 131685, mimetype: "image/jpeg" }, created_at: "2026-10-12T20:03:10Z" },
      { id: "obj-empty", name: ".emptyFolderPlaceholder", metadata: { size: 0, mimetype: "application/octet-stream" }, created_at: "2026-10-12T20:02:23Z" },
    ],
    [`${schoolAId}/gallery`]: [
      { id: "obj-2", name: "1791835405344_annual-day.jpg", metadata: { size: 180510, mimetype: "image/jpeg" }, created_at: "2026-10-12T20:03:28Z" },
    ],
    [`${schoolAId}/signatures`]: [
      { id: "obj-sig", name: "principal-sig.png", metadata: { size: 20000, mimetype: "image/png" }, created_at: "2026-10-12T20:04:00Z" },
    ],
    [`logos/${schoolAId}`]: [
      { id: "obj-logo", name: "1793105817393_ae5e1abf_School_Emblem.png", metadata: { size: 1196715, mimetype: "image/png" }, created_at: "2026-10-27T12:56:59Z" },
    ],
  };

  function makeQuery(table: string) {
    const filters: Record<string, any> = {};
    const q: any = {
      select: () => q,
      eq: (col: string, val: any) => {
        filters[col] = val;
        return q;
      },
      order: () => q,
      limit: () => q,
      maybeSingle: async () => {
        const rows = (mockDb[table] || []).filter((r) =>
          Object.entries(filters).every(([k, v]) => r[k] === v)
        );
        return { data: rows[0] || null, error: null };
      },
      insert: (payload: any) => {
        const row = { id: `m-${mockDb[table].length + 1}`, created_at: new Date().toISOString(), ...payload };
        const duplicate =
          table === "website_media" &&
          mockDb.website_media.some((r) => r.school_id === row.school_id && (r.file_url === row.file_url || (row.object_key && r.object_key === row.object_key)));
        if (duplicate) {
          return {
            select: () => ({ single: async () => ({ data: null, error: { message: "duplicate", code: "23505" } }) }),
            then: (res: any) => res({ data: null, error: { message: "duplicate", code: "23505" } }),
          };
        }
        mockDb[table].push(row);
        return {
          select: () => ({ single: async () => ({ data: row, error: null }) }),
          then: (res: any) => res({ data: [row], error: null }),
        };
      },
      update: (patch: any) => ({
        eq: (col1: string, val1: any) => ({
          eq: async (col2: string, val2: any) => {
            for (const r of mockDb[table] || []) {
              if (r[col1] === val1 && r[col2] === val2) Object.assign(r, patch);
            }
            return { data: null, error: null };
          },
        }),
      }),
      then: (res: any) => {
        const rows = (mockDb[table] || []).filter((r) =>
          Object.entries(filters).every(([k, v]) => r[k] === v)
        );
        return res({ data: rows, error: null });
      },
    };
    return q;
  }

  const mockClient: any = {
    from: (table: string) => makeQuery(table),
    storage: {
      from: () => ({
        list: async (prefix: string) => ({ data: mockStorageObjects[prefix] || [], error: null }),
        getPublicUrl: (path: string) => ({
          data: { publicUrl: `https://mock.supabase.co/storage/v1/object/public/school-assets/${path}` },
        }),
        upload: async (objectKey: string, buf: Buffer, opts: any) => {
          const folder = objectKey.split("/").slice(0, -1).join("/");
          const leaf = objectKey.split("/").pop()!;
          mockStorageObjects[folder] = mockStorageObjects[folder] || [];
          mockStorageObjects[folder].push({ id: `u-${Date.now()}`, name: leaf, metadata: { size: buf.length, mimetype: opts?.contentType } });
          return { data: { path: objectKey }, error: null };
        },
        remove: async () => ({ data: null, error: null }),
      }),
    },
  };

  const sync1 = await syncSchoolWebsiteMedia(schoolAId, mockClient);
  assert(sync1.syncedCount === 3, `First sync registers 3 real media assets excluding .emptyFolderPlaceholder & signatures (got ${sync1.syncedCount})`);
  const sync2 = await syncSchoolWebsiteMedia(schoolAId, mockClient);
  assert(sync2.syncedCount === 0 && mockDb.website_media.length === 3, `Second sync is idempotent with 0 duplicates (total=${mockDb.website_media.length})`);

  const quotaAfterSync = await getWebsiteStorageQuota(schoolAId, mockClient);
  const expectedUsed = 131685 + 180510 + 1196715;
  assert(quotaAfterSync.usedBytes === expectedUsed, `Quota accurately sums synced assets (${quotaAfterSync.usedBytes} === ${expectedUsed})`);
  assert(quotaAfterSync.limitBytes === PRO_WEBSITE_QUOTA_BYTES, "Resolves Pro subscription 1.5 GB quota limit");

  // Upload a valid tiny PNG -> should appear immediately in website_media & update quota
  const tinyPngB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]).toString("base64");
  const upOk = await uploadWebsiteMediaAsset({
    schoolId: schoolAId,
    fileName: "new-banner.png",
    mimeType: "image/png",
    base64Content: tinyPngB64,
    category: "hero",
    client: mockClient,
  });
  assert(upOk.success && mockDb.website_media.length === 4, "Newly uploaded asset immediately appears in website_media");

  // Enforce storage quota limit when remaining bytes exceeded
  mockDb.school_websites[0].website_storage_limit_bytes = expectedUsed + 5;
  mockDb.school_subscriptions[0].subscription_plans = { slug: "custom", name: "Custom" };
  const upOverQuota = await uploadWebsiteMediaAsset({
    schoolId: schoolAId,
    fileName: "too-big.png",
    mimeType: "image/png",
    base64Content: tinyPngB64,
    category: "hero",
    client: mockClient,
  });
  assert(!upOverQuota.success && upOverQuota.statusCode === 413, `Rejects upload exceeding storage quota with 413 (got ${upOverQuota.statusCode})`);

  console.log(`\nSummary: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
