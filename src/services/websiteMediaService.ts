/**
 * Website Media & Quota Management Service
 * Handles server-side magic-byte validation, image optimization via sharp (optional/graceful),
 * plan-aware storage quota checks (Basic: 500MB, Pro: 1.5GB, Custom: configurable),
 * Cloudflare R2 / Supabase Storage persistence, usage reference detection, and cleanup.
 */

import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as defaultSupabase } from "../lib/supabase";
import { sanitizePlainText } from "../../packages/shared/src/schemas/website";
import type { WebsiteStorageQuota, WebsiteMediaItem } from "../types/website";

export const BASIC_WEBSITE_QUOTA_BYTES = 500 * 1024 * 1024; // 500 MB
export const PRO_WEBSITE_QUOTA_BYTES = Math.round(1.5 * 1024 * 1024 * 1024); // 1.5 GB
export const MAX_WEBSITE_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB per asset

export const VALID_MEDIA_CATEGORIES = new Set([
  "general",
  "hero",
  "principal",
  "gallery",
  "facilities",
  "logo",
  "notices",
]);

const ALLOWED_SYNC_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

export interface MediaReferenceLocation {
  sourceType: "school_setting" | "website_setting" | "page_section" | "post";
  sourceId: string;
  label: string;
}

export function normalizeMediaCategory(raw?: string | null): string {
  const cleaned = (raw || "").trim().toLowerCase();
  if (!cleaned) return "general";
  if (VALID_MEDIA_CATEGORIES.has(cleaned)) return cleaned;
  if (cleaned === "logos" || cleaned === "favicon" || cleaned === "branding") return "logo";
  if (cleaned === "chairman" || cleaned === "leadership") return "principal";
  if (cleaned === "notice" || cleaned === "circulars" || cleaned === "attachments" || cleaned === "announcements" || cleaned === "news" || cleaned === "events") {
    return "notices";
  }
  if (cleaned === "facility" || cleaned === "campus") return "facilities";
  return "general";
}

export function extractTenantStorageKeyFromUrl(
  publicUrl: string | null | undefined,
  schoolId: string
): string | null {
  if (!publicUrl || !schoolId) return null;
  const marker = "/storage/v1/object/public/school-assets/";
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  const rawPath = decodeURIComponent(publicUrl.slice(idx + marker.length).split("?")[0]).replace(/^\/+/, "");
  if (
    (rawPath.startsWith(`${schoolId}/`) && !rawPath.startsWith(`${schoolId}/signatures/`)) ||
    rawPath.startsWith(`logos/${schoolId}/`)
  ) {
    return rawPath;
  }
  return null;
}

function inferMimeTypeFromName(fileName: string, metadataMime?: string | null): string | null {
  const meta = (metadataMime || "").toLowerCase().trim();
  if (ALLOWED_SYNC_MIME_TYPES.has(meta)) return meta === "image/jpg" ? "image/jpeg" : meta;
  const ext = fileName.split(".").pop()?.toLowerCase() || "";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "pdf") return "application/pdf";
  return null;
}

function deriveCleanFileName(leafName: string): string {
  const cleaned = leafName.replace(/^\d{10,15}[_-](?:[0-9a-f]{6,12}[_-])?/i, "").trim();
  return sanitizePlainText(cleaned || leafName, 180) || "media-asset";
}

function deriveCategoryFromObjectKey(objectKey: string, schoolId: string): { category: string; folder: string } {
  if (objectKey.startsWith(`logos/${schoolId}/`)) {
    return { category: "logo", folder: "logo" };
  }
  const rel = objectKey.startsWith(`${schoolId}/`) ? objectKey.slice(schoolId.length + 1) : objectKey;
  const segments = rel.split("/").filter(Boolean);
  if (segments[0] === "website" && segments.length >= 3) {
    const folder = segments[1].toLowerCase();
    return { category: normalizeMediaCategory(folder), folder };
  }
  if (segments.length >= 2) {
    const folder = segments[0].toLowerCase();
    return { category: normalizeMediaCategory(folder), folder };
  }
  return { category: "general", folder: "general" };
}

/**
 * Verifies real file magic bytes to prevent spoofed MIME extensions.
 */
export function verifyFileMagicBytes(buffer: Buffer, declaredMime: string): { valid: boolean; detectedExt?: string; error?: string } {
  if (buffer.length < 4) {
    return { valid: false, error: "File is empty or corrupted." };
  }
  const mime = declaredMime.toLowerCase();

  // JPEG: FF D8 FF
  if (mime === "image/jpeg" || mime === "image/jpg") {
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return { valid: true, detectedExt: "jpg" };
    }
    return { valid: false, error: "Invalid JPEG image signature." };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (mime === "image/png") {
    if (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return { valid: true, detectedExt: "png" };
    }
    return { valid: false, error: "Invalid PNG image signature." };
  }

  // WebP: RIFF....WEBP
  if (mime === "image/webp") {
    if (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    ) {
      return { valid: true, detectedExt: "webp" };
    }
    return { valid: false, error: "Invalid WebP image signature." };
  }

  // PDF: %PDF-
  if (mime === "application/pdf") {
    if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
      return { valid: true, detectedExt: "pdf" };
    }
    return { valid: false, error: "Invalid PDF document signature." };
  }

  return { valid: false, error: `Unsupported file type: ${declaredMime}` };
}

interface DiscoveredStorageAsset {
  objectKey: string;
  fileUrl: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  category: string;
  folder: string;
  createdAt: string;
}

async function listPrefixRecursively(
  client: SupabaseClient,
  prefix: string,
  schoolId: string,
  depth = 0
): Promise<DiscoveredStorageAsset[]> {
  if (depth > 4) return [];
  const storageBucket = client.storage?.from?.("school-assets");
  if (!storageBucket || typeof storageBucket.list !== "function") return [];

  const { data: entries, error } = await storageBucket.list(prefix, {
    limit: 1000,
    sortBy: { column: "created_at", order: "desc" },
  });
  if (error || !Array.isArray(entries) || entries.length === 0) return [];

  const discovered: DiscoveredStorageAsset[] = [];
  for (const entry of entries) {
    const name = entry?.name;
    if (!name || name.startsWith(".")) continue;

    const fullPath = prefix ? `${prefix}/${name}` : name;
    // Skip private/non-website signature directories
    if (fullPath.startsWith(`${schoolId}/signatures`) || fullPath.startsWith("signatures/")) {
      continue;
    }

    // Virtual folder in Supabase Storage has id === null or metadata === null
    if (!entry.id || !entry.metadata) {
      const nested = await listPrefixRecursively(client, fullPath, schoolId, depth + 1);
      discovered.push(...nested);
      continue;
    }

    const sizeBytes = Number((entry.metadata as any)?.size || 0);
    if (sizeBytes <= 0) continue;

    const mimeType = inferMimeTypeFromName(name, (entry.metadata as any)?.mimetype);
    if (!mimeType) continue;

    // Enforce strict tenant prefix guard
    if (!fullPath.startsWith(`${schoolId}/`) && !fullPath.startsWith(`logos/${schoolId}/`)) {
      continue;
    }

    const { data: pubData } = storageBucket.getPublicUrl(fullPath);
    const publicUrl = pubData?.publicUrl || "";
    if (!publicUrl) continue;

    const { category, folder } = deriveCategoryFromObjectKey(fullPath, schoolId);
    discovered.push({
      objectKey: fullPath,
      fileUrl: publicUrl,
      fileName: deriveCleanFileName(name),
      fileSize: sizeBytes,
      mimeType,
      category,
      folder,
      createdAt: entry.created_at || new Date().toISOString(),
    });
  }

  return discovered;
}

function collectReferencedUrlsFromValue(
  val: unknown,
  hintCategory: string,
  out: Map<string, string>
): void {
  if (!val) return;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      if (!out.has(trimmed)) out.set(trimmed, hintCategory);
    }
    return;
  }
  if (Array.isArray(val)) {
    for (const item of val) collectReferencedUrlsFromValue(item, hintCategory, out);
    return;
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    let nextCategory = hintCategory;
    if (typeof obj.type === "string") {
      nextCategory = normalizeMediaCategory(obj.type);
    }
    for (const [key, child] of Object.entries(obj)) {
      const keyLower = key.toLowerCase();
      if (
        keyLower.includes("image") ||
        keyLower.includes("photo") ||
        keyLower.includes("logo") ||
        keyLower.includes("favicon") ||
        keyLower.includes("attachment") ||
        keyLower === "url"
      ) {
        const keyHint =
          keyLower.includes("logo") || keyLower.includes("favicon")
            ? "logo"
            : keyLower.includes("attachment")
            ? "notices"
            : keyLower.includes("photo") && nextCategory === "general"
            ? "principal"
            : nextCategory;
        collectReferencedUrlsFromValue(child, keyHint, out);
      } else if (typeof child === "object" && child !== null) {
        collectReferencedUrlsFromValue(child, nextCategory, out);
      }
    }
  }
}

/**
 * Synchronizes existing school storage objects and website image references into `website_media`
 * idempotently without creating duplicate files or violating tenant isolation.
 */
export async function syncSchoolWebsiteMedia(
  schoolId: string,
  client: SupabaseClient = defaultSupabase,
  options?: { websiteId?: string | null }
): Promise<{ syncedCount: number; repairedCount: number }> {
  if (!schoolId) return { syncedCount: 0, repairedCount: 0 };

  let syncedCount = 0;
  let repairedCount = 0;

  try {
    const [existingRes, schoolRes, websiteRes, pagesRes, postsRes, storageSubAssets, storageLogoAssets] =
      await Promise.all([
        client
          .from("website_media")
          .select("id, website_id, file_url, file_size, object_key, category, folder")
          .eq("school_id", schoolId),
        client
          .from("schools")
          .select("id, logo_url")
          .eq("id", schoolId)
          .maybeSingle(),
        client
          .from("school_websites")
          .select("id, logo_url, favicon_url, og_image_url")
          .eq("school_id", schoolId)
          .maybeSingle(),
        client
          .from("website_pages")
          .select("id, slug, featured_image, content, draft_sections, published_sections")
          .eq("school_id", schoolId),
        client
          .from("website_posts")
          .select("id, featured_image, attachment_url")
          .eq("school_id", schoolId),
        listPrefixRecursively(client, schoolId, schoolId),
        listPrefixRecursively(client, `logos/${schoolId}`, schoolId),
      ]);

    const existingRows = (existingRes?.data || []) as any[];
    const websiteId = options?.websiteId ?? (websiteRes?.data as any)?.id ?? null;

    const existingByObjectKey = new Map<string, any>();
    const existingByUrl = new Map<string, any>();
    for (const row of existingRows) {
      if (row.object_key) existingByObjectKey.set(String(row.object_key), row);
      if (row.file_url) existingByUrl.set(String(row.file_url).split("?")[0], row);
    }

    const storageAssets = [...storageSubAssets, ...storageLogoAssets];
    const storageKeysSet = new Set(storageAssets.map((a) => a.objectKey));
    const pendingInserts: Record<string, any>[] = [];

    for (const asset of storageAssets) {
      const normalizedUrl = asset.fileUrl.split("?")[0];
      const existingMatch =
        existingByObjectKey.get(asset.objectKey) || existingByUrl.get(normalizedUrl);

      if (existingMatch) {
        // Backfill missing metadata on legacy DB rows without duplicating
        const patch: Record<string, any> = {};
        if (!existingMatch.object_key) patch.object_key = asset.objectKey;
        if (!existingMatch.file_size && asset.fileSize > 0) patch.file_size = asset.fileSize;
        if (!existingMatch.website_id && websiteId) patch.website_id = websiteId;
        if (!existingMatch.folder && asset.folder) patch.folder = asset.folder;
        if (Object.keys(patch).length > 0) {
          const { error: repairErr } = await client
            .from("website_media")
            .update(patch)
            .eq("id", existingMatch.id)
            .eq("school_id", schoolId);
          if (!repairErr) repairedCount++;
        }
        continue;
      }

      existingByObjectKey.set(asset.objectKey, true);
      existingByUrl.set(normalizedUrl, true);
      pendingInserts.push({
        school_id: schoolId,
        website_id: websiteId,
        file_name: asset.fileName,
        file_url: asset.fileUrl,
        file_size: asset.fileSize,
        mime_type: asset.mimeType,
        category: asset.category,
        folder: asset.folder,
        object_key: asset.objectKey,
        bucket: "school-assets",
        storage_provider: "supabase_storage",
        created_at: asset.createdAt,
      });
    }

    // Collect valid external/non-storage URLs referenced in the school's website records
    const referencedUrls = new Map<string, string>();
    if ((schoolRes?.data as any)?.logo_url) {
      collectReferencedUrlsFromValue((schoolRes.data as any).logo_url, "logo", referencedUrls);
    }
    if (websiteRes?.data) {
      const w = websiteRes.data as any;
      collectReferencedUrlsFromValue(w.logo_url, "logo", referencedUrls);
      collectReferencedUrlsFromValue(w.favicon_url, "logo", referencedUrls);
      collectReferencedUrlsFromValue(w.og_image_url, "general", referencedUrls);
    }
    for (const p of (pagesRes?.data || []) as any[]) {
      collectReferencedUrlsFromValue(p.featured_image, "general", referencedUrls);
      collectReferencedUrlsFromValue(p.content, "general", referencedUrls);
      collectReferencedUrlsFromValue(p.draft_sections, "general", referencedUrls);
      collectReferencedUrlsFromValue(p.published_sections, "general", referencedUrls);
    }
    for (const post of (postsRes?.data || []) as any[]) {
      collectReferencedUrlsFromValue(post.featured_image, "notices", referencedUrls);
      collectReferencedUrlsFromValue(post.attachment_url, "notices", referencedUrls);
    }

    for (const [refUrl, hintCat] of referencedUrls.entries()) {
      const cleanUrl = refUrl.split("?")[0];
      if (existingByUrl.has(cleanUrl) || existingByUrl.has(refUrl)) continue;

      // If it points to Supabase school-assets, only trust it if the storage object actually exists
      if (refUrl.includes("/storage/v1/object/public/school-assets/")) {
        const key = extractTenantStorageKeyFromUrl(refUrl, schoolId);
        if (!key || !storageKeysSet.has(key)) {
          continue;
        }
      }

      const rawLeaf = decodeURIComponent(cleanUrl.split("/").pop() || "image");
      const mimeType = inferMimeTypeFromName(rawLeaf) || "image/jpeg";
      const normCat = normalizeMediaCategory(hintCat);
      existingByUrl.set(cleanUrl, true);
      pendingInserts.push({
        school_id: schoolId,
        website_id: websiteId,
        file_name: deriveCleanFileName(rawLeaf),
        file_url: refUrl,
        file_size: 0,
        mime_type: mimeType,
        category: normCat,
        folder: normCat,
        object_key: null,
        bucket: "external",
        storage_provider: "external",
      });
    }

    if (pendingInserts.length > 0) {
      for (const row of pendingInserts) {
        const { error: insErr } = await client.from("website_media").insert(row);
        if (!insErr) {
          syncedCount++;
        }
      }
    }
  } catch {
    // Non-fatal: sync must never break read endpoints or unit tests with partial mocks
  }

  return { syncedCount, repairedCount };
}

/**
 * Resolves effective website storage quota from active subscription tier + school overrides.
 */
export async function getWebsiteStorageQuota(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<WebsiteStorageQuota> {
  let planSlug = "basic";
  let planName = "Basic";
  let limitBytes = BASIC_WEBSITE_QUOTA_BYTES;

  try {
    const [{ data: subs }, { data: siteRow }, { data: mediaRows }] = await Promise.all([
      client
        .from("school_subscriptions")
        .select("status, subscription_plans(slug, name)")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false })
        .limit(5),
      client
        .from("school_websites")
        .select("website_storage_limit_bytes")
        .eq("school_id", schoolId)
        .maybeSingle(),
      client
        .from("website_media")
        .select("file_size")
        .eq("school_id", schoolId),
    ]);

    const subList = Array.isArray(subs) ? subs : subs ? [subs] : [];
    const activeSub =
      subList.find((s: any) => s?.status === "active" || s?.status === "trialing") ||
      subList[0];

    const joinedPlan = (activeSub as any)?.subscription_plans;
    if (joinedPlan?.slug) {
      planSlug = String(joinedPlan.slug).toLowerCase();
      planName = joinedPlan.name || planSlug;
    }

    if (planSlug === "pro") {
      limitBytes = PRO_WEBSITE_QUOTA_BYTES;
    } else if (planSlug === "custom") {
      limitBytes = Number((siteRow as any)?.website_storage_limit_bytes || PRO_WEBSITE_QUOTA_BYTES * 2);
    } else if ((siteRow as any)?.website_storage_limit_bytes) {
      limitBytes = Number((siteRow as any).website_storage_limit_bytes);
    }

    const usedBytes = (mediaRows || []).reduce(
      (sum: number, row: any) => sum + Number(row.file_size || 0),
      0
    );
    const remainingBytes = Math.max(0, limitBytes - usedBytes);
    const percentUsed = limitBytes > 0 ? Math.min(100, Math.round((usedBytes / limitBytes) * 100)) : 0;

    return {
      planSlug,
      planName,
      limitBytes,
      usedBytes,
      remainingBytes,
      percentUsed,
      isExceeded: usedBytes >= limitBytes,
    };
  } catch {
    return {
      planSlug,
      planName,
      limitBytes,
      usedBytes: 0,
      remainingBytes: limitBytes,
      percentUsed: 0,
      isExceeded: false,
    };
  }
}

function isR2Configured(): boolean {
  return Boolean(
    process.env.R2_ENDPOINT &&
      process.env.R2_BUCKET_NAME &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_PUBLIC_URL
  );
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

async function uploadToR2(params: {
  objectKey: string;
  body: Buffer;
  contentType: string;
}): Promise<{ publicUrl?: string; error?: string }> {
  const endpoint = (process.env.R2_ENDPOINT || "").replace(/\/+$/, "");
  const bucket = process.env.R2_BUCKET_NAME || "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID || "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || "";
  const publicBaseUrl = (process.env.R2_PUBLIC_URL || "").replace(/\/+$/, "");

  const targetUrl = `${endpoint}/${bucket}/${params.objectKey}`;
  const parsed = new URL(targetUrl);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(params.body);

  const canonicalHeaders = `host:${parsed.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    "PUT",
    parsed.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, "auto");
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const response = await fetch(targetUrl, {
    method: "PUT",
    headers: {
      "Content-Type": params.contentType,
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      Authorization: authorization,
    },
    body: new Uint8Array(params.body),
  });

  if (!response.ok) {
    return { error: `R2 upload failed (${response.status})` };
  }

  return { publicUrl: `${publicBaseUrl}/${params.objectKey}` };
}

async function deleteFromR2(objectKey: string): Promise<void> {
  if (!isR2Configured() || !objectKey) return;
  const endpoint = (process.env.R2_ENDPOINT || "").replace(/\/+$/, "");
  const bucket = process.env.R2_BUCKET_NAME || "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID || "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || "";

  const targetUrl = `${endpoint}/${bucket}/${objectKey}`;
  const parsed = new URL(targetUrl);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex("");

  const canonicalHeaders = `host:${parsed.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [
    "DELETE",
    parsed.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, credentialScope, sha256Hex(canonicalRequest)].join("\n");
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, "auto");
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  await fetch(targetUrl, {
    method: "DELETE",
    headers: {
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  }).catch(() => {});
}

async function optimizeImageIfApplicable(
  buffer: Buffer,
  mimeType: string
): Promise<{ buffer: Buffer; mimeType: string; ext: string; width: number | null; height: number | null }> {
  if (mimeType === "application/pdf") {
    return { buffer, mimeType, ext: "pdf", width: null, height: null };
  }

  try {
    const sharpMod = await import("sharp");
    const sharpFn = sharpMod.default;
    const instance = sharpFn(buffer, { failOn: "none" });
    const meta = await instance.metadata();
    const width = meta.width || null;
    const height = meta.height || null;

    // Resize oversized hero/gallery images cleanly (>1920px wide) & keep PNG alpha or optimize WebP/JPEG
    let pipeline = sharpFn(buffer, { failOn: "none" }).rotate();
    if (width && width > 1920) {
      pipeline = pipeline.resize({ width: 1920, withoutEnlargement: true });
    }

    if (mimeType === "image/png") {
      const optimized = await pipeline.png({ compressionLevel: 8, adaptiveFiltering: true }).toBuffer();
      const finalBuf = optimized.length < buffer.length ? optimized : buffer;
      return { buffer: finalBuf, mimeType: "image/png", ext: "png", width, height };
    }

    const webpBuf = await pipeline.webp({ quality: 84 }).toBuffer();
    if (webpBuf.length < buffer.length) {
      return { buffer: webpBuf, mimeType: "image/webp", ext: "webp", width, height };
    }

    return {
      buffer,
      mimeType,
      ext: mimeType === "image/webp" ? "webp" : "jpg",
      width,
      height,
    };
  } catch {
    const fallbackExt =
      mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
    return { buffer, mimeType, ext: fallbackExt, width: null, height: null };
  }
}

export async function uploadWebsiteMediaAsset(params: {
  schoolId: string;
  websiteId?: string | null;
  userId?: string | null;
  fileName: string;
  mimeType: string;
  base64Content: string;
  category?: string;
  folder?: string;
  altText?: string;
  client?: SupabaseClient;
}): Promise<{ success: boolean; media?: WebsiteMediaItem & Record<string, any>; quota?: WebsiteStorageQuota; error?: string; statusCode?: number }> {
  const client = params.client || defaultSupabase;
  const rawBase64 = params.base64Content.includes(",")
    ? params.base64Content.split(",")[1]
    : params.base64Content;

  const rawBuffer = Buffer.from(rawBase64, "base64");
  if (!rawBuffer.length) {
    return { success: false, error: "File payload is empty.", statusCode: 400 };
  }
  if (rawBuffer.length > MAX_WEBSITE_FILE_SIZE_BYTES) {
    return {
      success: false,
      error: `File size (${(rawBuffer.length / (1024 * 1024)).toFixed(2)} MB) exceeds 5 MB maximum upload limit.`,
      statusCode: 400,
    };
  }

  const magicCheck = verifyFileMagicBytes(rawBuffer, params.mimeType);
  if (!magicCheck.valid) {
    return { success: false, error: magicCheck.error || "Invalid file contents.", statusCode: 400 };
  }

  // Ensure previously uploaded storage assets count toward storage quota
  await syncSchoolWebsiteMedia(params.schoolId, client, { websiteId: params.websiteId });

  const quotaBefore = await getWebsiteStorageQuota(params.schoolId, client);
  const processed = await optimizeImageIfApplicable(rawBuffer, params.mimeType);

  if (quotaBefore.usedBytes + processed.buffer.length > quotaBefore.limitBytes) {
    return {
      success: false,
      error: `Storage quota exceeded (${(quotaBefore.usedBytes / (1024 * 1024)).toFixed(1)} MB used of ${(quotaBefore.limitBytes / (1024 * 1024)).toFixed(0)} MB allowed on ${quotaBefore.planName} plan).`,
      quota: quotaBefore,
      statusCode: 413,
    };
  }

  let resolvedWebsiteId = params.websiteId || null;
  if (!resolvedWebsiteId) {
    try {
      const { data: siteRow } = await client
        .from("school_websites")
        .select("id")
        .eq("school_id", params.schoolId)
        .maybeSingle();
      resolvedWebsiteId = (siteRow as any)?.id || null;
    } catch {
      // Non-fatal
    }
  }

  const normalizedCategory = normalizeMediaCategory(params.category || params.folder);
  const safeFolder =
    sanitizePlainText(params.folder || normalizedCategory || "general", 40)
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, "-") || "general";
  const cleanBaseName =
    sanitizePlainText(params.fileName.replace(/\.[^/.]+$/, ""), 50)
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, "-") || "asset";

  // MUST start with `${schoolId}/` to satisfy public.can_manage_school_storage() UUID folder rule!
  const objectKey = `${params.schoolId}/website/${safeFolder}/${Date.now()}-${cleanBaseName}.${processed.ext}`;

  let fileUrl = "";
  let storageProvider: "r2" | "supabase_storage" = "supabase_storage";
  const bucket = isR2Configured() ? process.env.R2_BUCKET_NAME || "myzkool-r2" : "school-assets";

  if (isR2Configured()) {
    const r2Res = await uploadToR2({
      objectKey,
      body: processed.buffer,
      contentType: processed.mimeType,
    });
    if (r2Res.error || !r2Res.publicUrl) {
      return { success: false, error: r2Res.error || "R2 storage upload failed.", statusCode: 500 };
    }
    fileUrl = r2Res.publicUrl;
    storageProvider = "r2";
  } else {
    const { error: uploadErr } = await client.storage
      .from("school-assets")
      .upload(objectKey, processed.buffer, {
        contentType: processed.mimeType,
        cacheControl: "3600",
        upsert: false,
      });

    if (uploadErr) {
      return { success: false, error: uploadErr.message || "Storage upload failed.", statusCode: 500 };
    }

    const { data: pubData } = client.storage.from("school-assets").getPublicUrl(objectKey);
    fileUrl = pubData.publicUrl;
  }

  const { data: inserted, error: insertErr } = await client
    .from("website_media")
    .insert({
      school_id: params.schoolId,
      website_id: resolvedWebsiteId,
      file_name: sanitizePlainText(params.fileName, 180) || `${cleanBaseName}.${processed.ext}`,
      file_url: fileUrl,
      file_size: processed.buffer.length,
      mime_type: processed.mimeType,
      category: normalizedCategory,
      folder: safeFolder,
      alt_text: params.altText ? sanitizePlainText(params.altText, 240) : null,
      width: processed.width,
      height: processed.height,
      object_key: objectKey,
      bucket,
      storage_provider: storageProvider,
      uploaded_by: params.userId || null,
    })
    .select("*")
    .single();

  if (insertErr || !inserted) {
    // Roll back uploaded object to avoid orphaned files outside Media Library
    if (storageProvider === "r2") {
      await deleteFromR2(objectKey).catch(() => {});
    } else {
      await client.storage.from("school-assets").remove([objectKey]).catch(() => {});
    }
    return { success: false, error: insertErr?.message || "Failed to record media asset.", statusCode: 500 };
  }

  const quotaAfter = await getWebsiteStorageQuota(params.schoolId, client);
  return { success: true, media: inserted, quota: quotaAfter };
}

export async function findMediaReferences(
  schoolId: string,
  fileUrl: string,
  client: SupabaseClient = defaultSupabase
): Promise<MediaReferenceLocation[]> {
  if (!fileUrl) return [];
  const refs: MediaReferenceLocation[] = [];

  const [{ data: schoolRow }, { data: site }, { data: pages }, { data: posts }] = await Promise.all([
    client
      .from("schools")
      .select("id, logo_url")
      .eq("id", schoolId)
      .maybeSingle(),
    client
      .from("school_websites")
      .select("id, logo_url, favicon_url, og_image_url, published_snapshot")
      .eq("school_id", schoolId)
      .maybeSingle(),
    client
      .from("website_pages")
      .select("id, title, slug, featured_image, draft_sections, published_sections, content")
      .eq("school_id", schoolId),
    client
      .from("website_posts")
      .select("id, title, featured_image, attachment_url")
      .eq("school_id", schoolId),
  ]);

  if (schoolRow && (schoolRow as any).logo_url === fileUrl) {
    refs.push({ sourceType: "school_setting", sourceId: schoolId, label: "School Profile Logo" });
  }

  if (site) {
    if (site.logo_url === fileUrl) {
      refs.push({ sourceType: "website_setting", sourceId: site.id, label: "Website Header Logo" });
    }
    if (site.favicon_url === fileUrl) {
      refs.push({ sourceType: "website_setting", sourceId: site.id, label: "Website Favicon" });
    }
    if (site.og_image_url === fileUrl) {
      refs.push({ sourceType: "website_setting", sourceId: site.id, label: "SEO Social Share Image" });
    }
    if ((site as any).published_snapshot && JSON.stringify((site as any).published_snapshot).includes(fileUrl)) {
      refs.push({ sourceType: "website_setting", sourceId: site.id, label: "Published Live Website" });
    }
  }

  for (const page of pages || []) {
    const serialized = JSON.stringify({
      featured_image: page.featured_image,
      draft_sections: page.draft_sections,
      published_sections: (page as any).published_sections,
      content: page.content,
    });
    if (serialized.includes(fileUrl)) {
      refs.push({
        sourceType: "page_section",
        sourceId: page.id,
        label: `Page: ${page.title} (/${page.slug})`,
      });
    }
  }

  for (const post of posts || []) {
    if (post.featured_image === fileUrl || post.attachment_url === fileUrl) {
      refs.push({
        sourceType: "post",
        sourceId: post.id,
        label: `Notice/Post: ${post.title}`,
      });
    }
  }

  return refs;
}

export async function deleteWebsiteMediaAsset(params: {
  schoolId: string;
  mediaId: string;
  force?: boolean;
  client?: SupabaseClient;
}): Promise<{
  success: boolean;
  inUse?: boolean;
  references?: MediaReferenceLocation[];
  quota?: WebsiteStorageQuota;
  error?: string;
  statusCode?: number;
}> {
  const client = params.client || defaultSupabase;

  const { data: mediaRow, error: fetchErr } = await client
    .from("website_media")
    .select("*")
    .eq("id", params.mediaId)
    .eq("school_id", params.schoolId)
    .maybeSingle();

  if (fetchErr || !mediaRow) {
    return { success: false, error: "Media file not found.", statusCode: 404 };
  }

  const references = await findMediaReferences(params.schoolId, mediaRow.file_url, client);
  if (references.length > 0 && !params.force) {
    return {
      success: false,
      inUse: true,
      references,
      error: `Media is currently used in ${references.length} place(s) (${references[0].label}). Confirm deletion to remove anyway.`,
      statusCode: 409,
    };
  }

  const resolvedObjectKey =
    mediaRow.object_key || extractTenantStorageKeyFromUrl(mediaRow.file_url, params.schoolId);

  if (resolvedObjectKey) {
    if (mediaRow.storage_provider === "r2") {
      await deleteFromR2(resolvedObjectKey);
    } else if (
      resolvedObjectKey.startsWith(`${params.schoolId}/`) ||
      resolvedObjectKey.startsWith(`logos/${params.schoolId}/`)
    ) {
      await client.storage
        .from(mediaRow.bucket && mediaRow.bucket !== "external" ? mediaRow.bucket : "school-assets")
        .remove([resolvedObjectKey])
        .catch(() => {});
    }
  }

  const { error: delErr } = await client
    .from("website_media")
    .delete()
    .eq("id", params.mediaId)
    .eq("school_id", params.schoolId);

  if (delErr) {
    return { success: false, error: delErr.message, statusCode: 500 };
  }

  const quota = await getWebsiteStorageQuota(params.schoolId, client);
  return { success: true, references, quota };
}
