import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Upload,
  Search,
  Trash2,
  Copy,
  Check,
  Image as ImageIcon,
  FileText,
  HardDrive,
  CheckCircle2,
  AlertCircle,
  Edit2,
  RefreshCw,
  Eye,
  ExternalLink,
  X,
  Link2,
} from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest, fileToBase64DataUrl } from "../../../lib/websiteApi";
import type { SchoolWebsite, WebsiteMediaItem, WebsiteStorageQuota } from "../../../types/website";

const MEDIA_CATEGORIES = [
  "all",
  "hero",
  "principal",
  "gallery",
  "facilities",
  "logo",
  "notices",
  "general",
] as const;

type ExtendedMediaItem = WebsiteMediaItem & {
  alt_text?: string | null;
  width?: number | null;
  height?: number | null;
  folder?: string | null;
  contains_identifiable_students?: boolean;
  photo_consent_confirmed?: boolean;
};

/**
 * Compresses large images client-side via Canvas before uploading to save storage quota and boost LCP/PageSpeed.
 */
async function compressImageBeforeUpload(file: File): Promise<{ dataUrl: string; mimeType: string }> {
  const rawDataUrl = await fileToBase64DataUrl(file);
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml" || file.size < 180 * 1024) {
    return { dataUrl: rawDataUrl, mimeType: file.type };
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1920;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve({ dataUrl: rawDataUrl, mimeType: file.type });
      ctx.drawImage(img, 0, 0, width, height);
      const outUrl = canvas.toDataURL("image/webp", 0.84);
      if (outUrl.startsWith("data:image/webp") && outUrl.length < rawDataUrl.length) {
        resolve({ dataUrl: outUrl, mimeType: "image/webp" });
      } else {
        resolve({ dataUrl: rawDataUrl, mimeType: file.type });
      }
    };
    img.onerror = () => resolve({ dataUrl: rawDataUrl, mimeType: file.type });
    img.src = rawDataUrl;
  });
}

interface UsageRef {
  sourceType: string;
  sourceId: string;
  label: string;
}

const BROKEN_IMG_FALLBACK =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect width='18' height='18' x='3' y='3' rx='2' ry='2'%3E%3C/rect%3E%3Ccircle cx='9' cy='9' r='2'%3E%3C/circle%3E%3Cpath d='m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21'%3E%3C/path%3E%3C/svg%3E";

function formatBytes(bytes?: number | null): string {
  const b = Number(bytes || 0);
  if (b <= 0) return "—";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatLimit(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${Number(gb.toFixed(1))} GB`;
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export default function MediaLibraryPage() {
  const [website, setWebsite] = useState<SchoolWebsite | null>(null);
  const [media, setMedia] = useState<ExtendedMediaItem[]>([]);
  const [quota, setQuota] = useState<WebsiteStorageQuota | null>(null);
  const [category, setCategory] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | "image" | "pdf">("all");
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingAlt, setEditingAlt] = useState<{ id: string; value: string } | null>(null);
  const [previewItem, setPreviewItem] = useState<ExtendedMediaItem | null>(null);
  const [previewRefs, setPreviewRefs] = useState<UsageRef[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadMedia = useCallback(async () => {
    setIsLoading(true);
    try {
      const [boot, mediaRes] = await Promise.all([
        websiteApiRequest<{ website: SchoolWebsite }>("/bootstrap"),
        websiteApiRequest<{ media: ExtendedMediaItem[]; quota: WebsiteStorageQuota }>(
          `/media?category=${encodeURIComponent(category)}`
        ),
      ]);
      setWebsite(boot.website);
      setMedia(mediaRes.media || []);
      setQuota(mediaRes.quota);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to load media library." });
    } finally {
      setIsLoading(false);
    }
  }, [category]);

  useEffect(() => {
    loadMedia();
  }, [loadMedia]);

  const handleSyncStorage = async () => {
    setIsSyncing(true);
    setFeedback(null);
    try {
      const res = await websiteApiRequest<{
        media: ExtendedMediaItem[];
        quota: WebsiteStorageQuota;
        syncedCount: number;
        repairedCount: number;
      }>("/media/sync", { method: "POST" });

      const nextList =
        category === "all"
          ? res.media || []
          : (res.media || []).filter(
              (m) => m.category === category || m.folder === category
            );
      setMedia(nextList);
      setQuota(res.quota);
      setFeedback({
        type: "success",
        message:
          res.syncedCount > 0 || res.repairedCount > 0
            ? `Synchronized ${res.syncedCount} existing file(s) from school storage.`
            : "Media Library is completely synchronized with school storage.",
      });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to synchronize storage." });
    } finally {
      setIsSyncing(false);
    }
  };

  const processUploadFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files || []);
    if (fileArray.length === 0) return;

    if (quota?.isExceeded) {
      setFeedback({
        type: "error",
        message: `Storage limit reached (${formatBytes(quota.usedBytes)} of ${formatLimit(quota.limitBytes)} on ${quota.planName} Plan). Delete unused files or upgrade your plan.`,
      });
      return;
    }

    setIsUploading(true);
    setFeedback(null);

    let uploadedCount = 0;
    let totalUploadedBytes = 0;
    const errors: string[] = [];

    try {
      const targetCat = category === "all" ? "general" : category;
      for (const file of fileArray) {
        try {
          const { dataUrl, mimeType } = await compressImageBeforeUpload(file);
          const res = await websiteApiRequest<{ media: ExtendedMediaItem; quota: WebsiteStorageQuota }>(
            "/media/upload",
            {
              method: "POST",
              body: {
                website_id: website?.id || null,
                file_name: file.name,
                mime_type: mimeType,
                base64_content: dataUrl,
                category: targetCat,
                folder: targetCat,
              },
            }
          );
          setQuota(res.quota);
          setMedia((prev) => {
            if (prev.some((item) => item.id === res.media.id)) return prev;
            return [res.media, ...prev];
          });
          uploadedCount++;
          totalUploadedBytes += Number(res.media.file_size || 0);
        } catch (err: any) {
          errors.push(`${file.name}: ${err?.message || "Upload failed"}`);
        }
      }

      if (uploadedCount > 0 && errors.length === 0) {
        setFeedback({
          type: "success",
          message:
            uploadedCount === 1
              ? `Uploaded 1 file (${formatBytes(totalUploadedBytes)}).`
              : `Uploaded ${uploadedCount} files (${formatBytes(totalUploadedBytes)}).`,
        });
      } else if (errors.length > 0) {
        setFeedback({
          type: "error",
          message:
            uploadedCount > 0
              ? `Uploaded ${uploadedCount} file(s). Failed: ${errors[0]}`
              : errors[0],
        });
      }
    } finally {
      setIsUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      await processUploadFiles(e.target.files);
    }
  };

  const handleSaveAlt = async (id: string, value: string) => {
    try {
      const res = await websiteApiRequest<{ media: ExtendedMediaItem }>(`/media/${id}`, {
        method: "PATCH",
        body: { alt_text: value },
      });
      setMedia((prev) => prev.map((m) => (m.id === id ? res.media : m)));
      if (previewItem?.id === id) setPreviewItem(res.media);
      setEditingAlt(null);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to update alt text." });
    }
  };

  const handleChangeCategory = async (id: string, nextCategory: string) => {
    try {
      const res = await websiteApiRequest<{ media: ExtendedMediaItem }>(`/media/${id}`, {
        method: "PATCH",
        body: { category: nextCategory, folder: nextCategory },
      });
      setMedia((prev) => {
        const updated = prev.map((m) => (m.id === id ? res.media : m));
        if (category !== "all") {
          return updated.filter((m) => m.category === category || m.folder === category);
        }
        return updated;
      });
      if (previewItem?.id === id) setPreviewItem(res.media);
      setFeedback({ type: "success", message: `Moved to '${nextCategory}' folder.` });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to update folder." });
    }
  };

  const handleUpdateConsent = async (id: string, patch: { contains_identifiable_students?: boolean; photo_consent_confirmed?: boolean }) => {
    try {
      const res = await websiteApiRequest<{ media: ExtendedMediaItem }>(`/media/${id}`, {
        method: "PATCH",
        body: patch,
      });
      setMedia((prev) => prev.map((m) => (m.id === id ? res.media : m)));
      if (previewItem?.id === id) setPreviewItem(res.media);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to update student consent status." });
    }
  };

  const handleCropAspectAndSave = async (item: ExtendedMediaItem, ratio: number, ratioLabel: string) => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      const dataUrl = await new Promise<string>((resolve, reject) => {
        img.onload = () => {
          const srcW = img.naturalWidth || 1200;
          const srcH = img.naturalHeight || 800;
          let cropW = srcW;
          let cropH = Math.round(cropW / ratio);
          if (cropH > srcH) {
            cropH = srcH;
            cropW = Math.round(cropH * ratio);
          }
          const sx = Math.round((srcW - cropW) / 2);
          const sy = Math.round((srcH - cropH) / 2);
          const outW = Math.min(cropW, 1600);
          const outH = Math.round(outW / ratio);
          const canvas = document.createElement("canvas");
          canvas.width = outW;
          canvas.height = outH;
          const ctx = canvas.getContext("2d");
          if (!ctx) return reject(new Error("Canvas not available."));
          ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, outW, outH);
          resolve(canvas.toDataURL("image/webp", 0.85));
        };
        img.onerror = () => reject(new Error("Image source does not allow cross-origin canvas cropping."));
        img.src = item.file_url;
      });
      const baseName = item.file_name.replace(/\.[^.]+$/, "");
      const res = await websiteApiRequest<{ media: ExtendedMediaItem; quota: WebsiteStorageQuota }>(
        "/media/upload",
        {
          method: "POST",
          body: {
            website_id: website?.id || null,
            file_name: `${baseName}-${ratioLabel}.webp`,
            mime_type: "image/webp",
            base64_content: dataUrl,
            category: item.category || "general",
            folder: item.folder || item.category || "general",
            alt_text: item.alt_text || undefined,
          },
        }
      );
      setQuota(res.quota);
      setMedia((prev) => [res.media, ...prev]);
      setPreviewItem(res.media);
      setFeedback({ type: "success", message: `Saved cropped ${ratioLabel} WebP variant.` });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to crop image." });
    }
  };

  const handleOpenPreview = async (item: ExtendedMediaItem) => {
    setPreviewItem(item);
    setPreviewRefs([]);
    setLoadingRefs(true);
    try {
      const res = await websiteApiRequest<{ references: UsageRef[] }>(`/media/${item.id}/usage`);
      setPreviewRefs(res.references || []);
    } catch {
      setPreviewRefs([]);
    } finally {
      setLoadingRefs(false);
    }
  };

  const handleDelete = async (item: ExtendedMediaItem) => {
    try {
      const res = await websiteApiRequest<{ quota: WebsiteStorageQuota }>(`/media/${item.id}`, {
        method: "DELETE",
      });
      setQuota(res.quota);
      setMedia((prev) => prev.filter((m) => m.id !== item.id));
      if (previewItem?.id === item.id) setPreviewItem(null);
      setFeedback({ type: "success", message: `Removed '${item.file_name}'.` });
    } catch (err: any) {
      if (err?.status === 409 && err?.details?.inUse) {
        const refs = (err.details.references || []).map((r: any) => r.label).join(", ");
        if (window.confirm(`Warning: '${item.file_name}' is used in (${refs}). Delete anyway?`)) {
          const forceRes = await websiteApiRequest<{ quota: WebsiteStorageQuota }>(
            `/media/${item.id}?force=true`,
            { method: "DELETE" }
          );
          setQuota(forceRes.quota);
          setMedia((prev) => prev.filter((m) => m.id !== item.id));
          if (previewItem?.id === item.id) setPreviewItem(null);
          setFeedback({ type: "success", message: `Removed '${item.file_name}'.` });
        }
      } else {
        setFeedback({ type: "error", message: err?.message || "Delete failed." });
      }
    }
  };

  const copyItemUrl = (item: ExtendedMediaItem) => {
    navigator.clipboard.writeText(item.file_url);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const filtered = media.filter((m) => {
    if (typeFilter === "image" && m.mime_type === "application/pdf") return false;
    if (typeFilter === "pdf" && m.mime_type !== "application/pdf") return false;
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      m.file_name.toLowerCase().includes(q) ||
      (m.alt_text || "").toLowerCase().includes(q) ||
      (m.category || "").toLowerCase().includes(q) ||
      (m.folder || "").toLowerCase().includes(q)
    );
  });

  const barWidth = quota
    ? quota.usedBytes > 0
      ? Math.max(1.5, Math.min(100, quota.percentUsed))
      : 0
    : 0;

  return (
    <div
      className="space-y-6"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        if (e.dataTransfer.files?.length) {
          processUploadFiles(e.dataTransfer.files);
        }
      }}
    >
      <WebsiteHeader
        title="Media Library"
        description="Manage all uploaded website images, logos, gallery photos, and circular PDFs with real-time storage quota tracking."
        website={website}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSyncing || isLoading}
              onClick={handleSyncStorage}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              title="Synchronize existing storage images with Media Library"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin" : ""}`} />
              {isSyncing ? "Syncing..." : "Sync Storage"}
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,application/pdf"
              onChange={handleUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={isUploading || Boolean(quota?.isExceeded)}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {isUploading ? "Uploading..." : quota?.isExceeded ? "Storage Full" : "Upload Files"}
            </button>
          </div>
        }
      />

      {quota && (
        <div
          className={`bg-white border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            quota.isExceeded ? "border-rose-300 bg-rose-50/40" : "border-slate-200"
          }`}
        >
          <div className="flex items-center gap-3">
            <HardDrive className={`w-5 h-5 ${quota.isExceeded ? "text-rose-600" : "text-blue-600"}`} />
            <div>
              <div className="text-sm font-bold text-slate-900">
                {formatBytes(quota.usedBytes)} used of {formatLimit(quota.limitBytes)} ({quota.planName} Plan)
              </div>
              <div className="text-xs text-slate-500">
                {formatBytes(quota.remainingBytes)} remaining • 5 MB max per file • Automatic WebP optimization
              </div>
            </div>
          </div>
          <div className="w-full sm:w-64 space-y-1">
            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  quota.percentUsed >= 90 ? "bg-rose-600" : "bg-blue-600"
                }`}
                style={{ width: `${barWidth}%` }}
              />
            </div>
            <div className="text-[11px] text-right font-medium text-slate-500">
              {((quota.usedBytes / (quota.limitBytes || 1)) * 100).toFixed(2)}% used
            </div>
          </div>
        </div>
      )}

      {isDragOver && (
        <div className="p-6 rounded-xl border-2 border-dashed border-blue-500 bg-blue-50/70 text-center text-sm font-semibold text-blue-700">
          Drop images or PDFs anywhere here to upload directly into{" "}
          <span className="capitalize">{category === "all" ? "general" : category}</span>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between text-sm ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === "success" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {feedback.message}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {MEDIA_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize cursor-pointer transition-colors ${
                category === cat ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            aria-label="Filter by file type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as "all" | "image" | "pdf")}
            className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-700"
          >
            <option value="all">All Types</option>
            <option value="image">Images Only</option>
            <option value="pdf">PDF Circulars</option>
          </select>
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, alt text, category..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="p-12 text-center text-sm text-slate-500">Loading & synchronizing media library...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-12 text-center space-y-3 text-slate-500">
          <ImageIcon className="w-8 h-8 mx-auto text-slate-400" />
          <p className="text-sm font-medium">
            {search.trim()
              ? "No uploaded files match your search criteria."
              : "No uploaded files found in this folder yet."}
          </p>
          <button
            type="button"
            disabled={isUploading || Boolean(quota?.isExceeded)}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload File Now
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {filtered.map((item) => (
            <div key={item.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs flex flex-col group">
              <div className="relative aspect-[4/3] bg-slate-100 flex items-center justify-center overflow-hidden">
                {item.mime_type === "application/pdf" ? (
                  <button
                    type="button"
                    onClick={() => handleOpenPreview(item)}
                    className="w-full h-full flex flex-col items-center justify-center gap-1.5 hover:bg-slate-200/60 transition-colors cursor-pointer"
                  >
                    <FileText className="w-12 h-12 text-rose-500" />
                    <span className="text-[11px] font-semibold text-slate-600">PDF Document</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleOpenPreview(item)}
                    className="w-full h-full block cursor-pointer"
                    aria-label={`Preview ${item.file_name}`}
                  >
                    <img
                      src={item.file_url}
                      alt={item.alt_text || item.file_name}
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = BROKEN_IMG_FALLBACK;
                      }}
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                    />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleOpenPreview(item)}
                  className="absolute top-2 right-2 p-1.5 rounded-lg bg-slate-900/75 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                  title="Preview & details"
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-semibold text-slate-900 truncate" title={item.file_name}>
                    {item.file_name}
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center justify-between mt-0.5">
                    <span className="capitalize">{item.category}</span>
                    <span>
                      {item.width && item.height ? `${item.width}×${item.height} • ` : ""}
                      {formatBytes(item.file_size)}
                    </span>
                  </div>
                  {editingAlt?.id === item.id ? (
                    <div className="mt-2 flex gap-1">
                      <input
                        type="text"
                        value={editingAlt.value}
                        onChange={(e) => setEditingAlt({ id: item.id, value: e.target.value })}
                        placeholder="Describe image (alt text)"
                        className="flex-1 px-2 py-1 text-[11px] border border-slate-300 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveAlt(editingAlt.id, editingAlt.value)}
                        className="px-2 py-1 text-[11px] bg-blue-600 text-white rounded cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingAlt({ id: item.id, value: item.alt_text || "" })}
                      className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-blue-600 cursor-pointer max-w-full truncate"
                    >
                      <Edit2 className="w-3 h-3 shrink-0" />
                      <span className="truncate">{item.alt_text || "Add alt text"}</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => copyItemUrl(item)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-blue-600 cursor-pointer"
                  >
                    {copiedId === item.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedId === item.id ? "Copied" : "Copy URL"}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleOpenPreview(item)}
                      className="p-1 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded cursor-pointer"
                      title="Inspect & preview"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                      title="Delete file"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Full-Size Preview & Asset Details Modal */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] overflow-hidden shadow-2xl grid grid-cols-1 md:grid-cols-12"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="md:col-span-7 bg-slate-100 flex items-center justify-center p-4 min-h-[280px] max-h-[70vh] md:max-h-[88vh] overflow-auto">
              {previewItem.mime_type === "application/pdf" ? (
                <div className="text-center space-y-3">
                  <FileText className="w-16 h-16 text-rose-500 mx-auto" />
                  <div className="text-sm font-semibold text-slate-800">{previewItem.file_name}</div>
                  <a
                    href={previewItem.file_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open PDF in New Tab
                  </a>
                </div>
              ) : (
                <img
                  src={previewItem.file_url}
                  alt={previewItem.alt_text || previewItem.file_name}
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = BROKEN_IMG_FALLBACK;
                  }}
                  className="max-w-full max-h-[65vh] object-contain rounded-lg shadow-xs"
                />
              )}
            </div>

            <div className="md:col-span-5 p-5 flex flex-col justify-between gap-4 overflow-y-auto border-t md:border-t-0 md:border-l border-slate-200">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 break-all">{previewItem.file_name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {previewItem.mime_type || "image"} • {formatBytes(previewItem.file_size)}
                      {previewItem.width && previewItem.height ? ` • ${previewItem.width}×${previewItem.height} px` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewItem(null)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                    aria-label="Close preview"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Folder / Category</label>
                  <select
                    value={previewItem.category || "general"}
                    onChange={(e) => handleChangeCategory(previewItem.id, e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white capitalize"
                  >
                    {MEDIA_CATEGORIES.filter((c) => c !== "all").map((c) => (
                      <option key={c} value={c} className="capitalize">
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Alt Text (Accessibility & SEO)</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      defaultValue={previewItem.alt_text || ""}
                      key={previewItem.id}
                      onBlur={(e) => {
                        if (e.target.value !== (previewItem.alt_text || "")) {
                          handleSaveAlt(previewItem.id, e.target.value);
                        }
                      }}
                      placeholder="Describe this image..."
                      className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                {!(previewItem.mime_type || "").includes("pdf") && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="text-xs font-semibold text-slate-700">Student Photo Consent</div>
                    <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(previewItem.contains_identifiable_students)}
                        onChange={(e) =>
                          handleUpdateConsent(previewItem.id, {
                            contains_identifiable_students: e.target.checked,
                          })
                        }
                      />
                      Photo depicts identifiable students
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(previewItem.photo_consent_confirmed)}
                        onChange={(e) =>
                          handleUpdateConsent(previewItem.id, {
                            photo_consent_confirmed: e.target.checked,
                          })
                        }
                      />
                      Parental media consent verified
                    </label>
                  </div>
                )}

                {!(previewItem.mime_type || "").includes("pdf") && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="text-xs font-semibold text-slate-700">Crop & Compress (WebP)</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCropAspectAndSave(previewItem, 16 / 9, "16x9")}
                        className="px-2 py-1.5 text-[11px] font-semibold bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                      >
                        16:9 Hero
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCropAspectAndSave(previewItem, 4 / 3, "4x3")}
                        className="px-2 py-1.5 text-[11px] font-semibold bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                      >
                        4:3 Gallery
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCropAspectAndSave(previewItem, 1, "1x1")}
                        className="px-2 py-1.5 text-[11px] font-semibold bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                      >
                        1:1 Portrait
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <div className="text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                    <Link2 className="w-3.5 h-3.5 text-blue-600" />
                    Website References
                  </div>
                  {loadingRefs ? (
                    <p className="text-xs text-slate-400">Checking usage...</p>
                  ) : previewRefs.length === 0 ? (
                    <p className="text-xs text-slate-500">Not currently referenced on website pages or settings.</p>
                  ) : (
                    <ul className="space-y-1">
                      {previewRefs.map((ref, idx) => (
                        <li key={idx} className="text-xs px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-800 font-medium">
                          {ref.label}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Public URL</label>
                  <input
                    type="text"
                    readOnly
                    value={previewItem.file_url}
                    onFocus={(e) => e.target.select()}
                    className="w-full px-2.5 py-1.5 text-[11px] font-mono border border-slate-200 rounded-lg bg-slate-50 text-slate-600"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyItemUrl(previewItem)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
                  >
                    {copiedId === previewItem.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedId === previewItem.id ? "Copied" : "Copy URL"}
                  </button>
                  <a
                    href={previewItem.file_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open
                  </a>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(previewItem)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-600 border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
