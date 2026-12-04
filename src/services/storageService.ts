/**
 * R2-Ready Storage Abstraction for Academic & Examination Modules
 * Default adapter uses Supabase Storage (`school-private-assets`) with school quota checks
 * and metadata persistence in `academic_file_objects`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as defaultSupabase } from "../lib/supabase";

const MAX_ACADEMIC_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB default matching bucket limits
const DEFAULT_PRIVATE_BUCKET = "school-private-assets";

export interface StoredFileObject {
  id: string;
  school_id: string;
  storage_provider: "supabase_storage" | "r2" | "external_url";
  bucket: string;
  object_key: string;
  file_name: string;
  mime_type: string | null;
  file_size_bytes: number;
  visibility: "private" | "public";
  signed_url?: string | null;
}

export async function uploadAcademicAttachment(params: {
  schoolId: string;
  userId?: string | null;
  folder: "lesson-plans" | "homework" | "submissions" | "exam-templates";
  fileName: string;
  mimeType: string;
  base64Content: string;
  client?: SupabaseClient;
}): Promise<{ data?: StoredFileObject; error?: string; statusCode?: number }> {
  const { schoolId, userId, folder, fileName, mimeType, base64Content } = params;
  const client = params.client || defaultSupabase;
  const storageClient = client;

  const cleanBase64 = base64Content.includes(",") ? base64Content.split(",")[1] : base64Content;
  const buffer = Buffer.from(cleanBase64, "base64");

  if (!buffer.length) {
    return { error: "Empty file content.", statusCode: 400 };
  }
  if (buffer.length > MAX_ACADEMIC_UPLOAD_BYTES) {
    return { error: "File exceeds maximum allowed size of 5 MB.", statusCode: 400 };
  }

  // Enforce school storage quota
  const { data: schoolRow } = await client
    .from("schools")
    .select("storage_limit_bytes, storage_used_bytes")
    .eq("id", schoolId)
    .maybeSingle();

  const limit = Number((schoolRow as any)?.storage_limit_bytes || 524288000); // 500MB fallback
  const used = Number((schoolRow as any)?.storage_used_bytes || 0);
  if (used + buffer.length > limit) {
    return { error: "School storage quota exceeded.", statusCode: 400 };
  }

  const sanitizedName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
  const objectKey = `schools/${schoolId}/academics/${folder}/${Date.now()}-${sanitizedName}`;

  const { error: uploadErr } = await storageClient.storage
    .from(DEFAULT_PRIVATE_BUCKET)
    .upload(objectKey, buffer, {
      contentType: mimeType || "application/octet-stream",
      upsert: false,
    });

  if (uploadErr) {
    return { error: uploadErr.message || "Storage upload failed.", statusCode: 500 };
  }

  const { data: meta, error: metaErr } = await client
    .from("academic_file_objects")
    .insert({
      school_id: schoolId,
      storage_provider: "supabase_storage",
      bucket: DEFAULT_PRIVATE_BUCKET,
      object_key: objectKey,
      file_name: fileName,
      mime_type: mimeType || null,
      file_size_bytes: buffer.length,
      visibility: "private",
      uploaded_by: userId || null,
    })
    .select("*")
    .single();

  if (metaErr || !meta) {
    return { error: metaErr?.message || "Failed to save attachment metadata.", statusCode: 500 };
  }

  // Update used storage counter best-effort
  await client
    .from("schools")
    .update({ storage_used_bytes: used + buffer.length })
    .eq("id", schoolId);

  const { data: signed } = await storageClient.storage
    .from(DEFAULT_PRIVATE_BUCKET)
    .createSignedUrl(objectKey, 3600);

  return {
    data: {
      ...(meta as any),
      signed_url: signed?.signedUrl || null,
    },
  };
}

export async function getSignedAcademicUrl(
  objectKey: string,
  bucket: string = DEFAULT_PRIVATE_BUCKET,
  expiresInSeconds = 3600,
  client: SupabaseClient = defaultSupabase
): Promise<string | null> {
  const { data } = await client.storage.from(bucket).createSignedUrl(objectKey, expiresInSeconds);
  return data?.signedUrl || null;
}
