-- ============================================================================
-- MyZkool Media Library — Deduplication, Sync Indexes & Historical Backfill
-- 1. Safely deduplicates any pre-existing website_media rows.
-- 2. Enforces per-school uniqueness on (school_id, object_key) and (school_id, file_url).
-- 3. Backfills existing school website & branding assets from storage.objects
--    (bucket: 'school-assets') without duplicating files or breaking references.
-- ============================================================================

-- 1. Remove duplicate website_media rows if any exist (preserving earliest record)
WITH ranked_by_url AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY school_id, file_url
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM public.website_media
)
DELETE FROM public.website_media wm
USING ranked_by_url r
WHERE wm.id = r.id AND r.rn > 1;

WITH ranked_by_key AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY school_id, object_key
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM public.website_media
  WHERE object_key IS NOT NULL
)
DELETE FROM public.website_media wm
USING ranked_by_key r
WHERE wm.id = r.id AND r.rn > 1;

-- 2. Enforce tenant-scoped uniqueness to prevent duplicate synchronization
CREATE UNIQUE INDEX IF NOT EXISTS uq_website_media_school_object_key
  ON public.website_media (school_id, object_key)
  WHERE object_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_website_media_school_file_url
  ON public.website_media (school_id, file_url);

CREATE INDEX IF NOT EXISTS idx_website_media_school_folder_created
  ON public.website_media (school_id, folder, created_at DESC);

-- 3. Backfill historical uploads from storage.objects (school-assets bucket)
DO $$
DECLARE
  v_storage_base text;
BEGIN
  SELECT substring(logo_url FROM '^(https?://[^/]+/storage/v1/object/public/school-assets/)')
  INTO v_storage_base
  FROM public.schools
  WHERE logo_url LIKE '%/storage/v1/object/public/school-assets/%'
  LIMIT 1;

  IF v_storage_base IS NULL THEN
    SELECT substring(logo_url FROM '^(https?://[^/]+/storage/v1/object/public/school-assets/)')
    INTO v_storage_base
    FROM public.school_websites
    WHERE logo_url LIKE '%/storage/v1/object/public/school-assets/%'
    LIMIT 1;
  END IF;

  v_storage_base := COALESCE(v_storage_base, '/storage/v1/object/public/school-assets/');

  WITH parsed_objects AS (
    SELECT
      obj.id AS storage_id,
      obj.name AS object_key,
      COALESCE((obj.metadata->>'size')::integer, 0) AS file_size,
      COALESCE(
        NULLIF(obj.metadata->>'mimetype', ''),
        CASE
          WHEN LOWER(obj.name) LIKE '%.png' THEN 'image/png'
          WHEN LOWER(obj.name) LIKE '%.webp' THEN 'image/webp'
          WHEN LOWER(obj.name) LIKE '%.pdf' THEN 'application/pdf'
          ELSE 'image/jpeg'
        END
      ) AS mime_type,
      obj.created_at,
      CASE
        WHEN obj.name ~ '^logos/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+' THEN
          split_part(obj.name, '/', 2)::uuid
        WHEN obj.name ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+/.+' THEN
          split_part(obj.name, '/', 1)::uuid
        ELSE NULL
      END AS parsed_school_id,
      CASE
        WHEN obj.name ~ '^logos/[0-9a-fA-F]{8}-' THEN 'logo'
        WHEN obj.name ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/website/[^/]+/[^/]+' THEN
          LOWER(split_part(obj.name, '/', 3))
        WHEN obj.name ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[^/]+/[^/]+' THEN
          CASE
            WHEN LOWER(split_part(obj.name, '/', 2)) = 'logos' THEN 'logo'
            ELSE LOWER(split_part(obj.name, '/', 2))
          END
        ELSE 'general'
      END AS parsed_category,
      regexp_replace(obj.name, '^.*/', '') AS leaf_name
    FROM storage.objects obj
    WHERE obj.bucket_id = 'school-assets'
      AND COALESCE((obj.metadata->>'size')::bigint, 0) > 0
      AND obj.name NOT LIKE '%/.%'
      AND split_part(obj.name, '/', 1) <> 'signatures'
      AND split_part(obj.name, '/', 2) <> 'signatures'
  )
  INSERT INTO public.website_media (
    school_id,
    website_id,
    file_name,
    file_url,
    file_size,
    mime_type,
    category,
    folder,
    object_key,
    bucket,
    storage_provider,
    created_at
  )
  SELECT
    p.parsed_school_id,
    sw.id,
    COALESCE(
      NULLIF(regexp_replace(p.leaf_name, '^[0-9]{10,15}_(?:[0-9a-f]{6,12}_)?', ''), ''),
      p.leaf_name
    ),
    v_storage_base || p.object_key,
    p.file_size,
    p.mime_type,
    CASE
      WHEN p.parsed_category IN ('logo', 'hero', 'principal', 'gallery', 'facilities', 'notices', 'general')
        THEN p.parsed_category
      WHEN p.parsed_category IN ('notice', 'circulars', 'attachments', 'announcements')
        THEN 'notices'
      ELSE 'general'
    END,
    p.parsed_category,
    p.object_key,
    'school-assets',
    'supabase_storage',
    p.created_at
  FROM parsed_objects p
  INNER JOIN public.schools s ON s.id = p.parsed_school_id
  LEFT JOIN public.school_websites sw ON sw.school_id = p.parsed_school_id
  WHERE p.parsed_school_id IS NOT NULL
    AND LOWER(p.mime_type) IN ('image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf')
  ON CONFLICT DO NOTHING;
END $$;
