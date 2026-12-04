import React, { useState, useEffect, useRef } from "react";
import { X, Upload, Image as ImageIcon, Check, AlertCircle, Search, FileText, Eye } from "lucide-react";
import { websiteApiRequest, fileToBase64DataUrl } from "../../lib/websiteApi";
import type { WebsiteMediaItem, WebsiteStorageQuota } from "../../types/website";

const PICKER_CATEGORIES = ["all", "hero", "principal", "gallery", "facilities", "logo", "notices", "general"];

const BROKEN_THUMB_FALLBACK =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect width='18' height='18' x='3' y='3' rx='2' ry='2'%3E%3C/rect%3E%3Ccircle cx='9' cy='9' r='2'%3E%3C/circle%3E%3Cpath d='m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21'%3E%3C/path%3E%3C/svg%3E";

type PickerMediaItem = WebsiteMediaItem & {
  alt_text?: string | null;
  folder?: string | null;
  width?: number | null;
  height?: number | null;
};

interface MediaPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (media: WebsiteMediaItem) => void;
  accept?: "image" | "all";
  defaultCategory?: string;
}

function formatCompactSize(bytes?: number): string {
  const b = Number(bytes || 0);
  if (b <= 0) return "";
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export const MediaPickerModal: React.FC<MediaPickerModalProps> = ({
  isOpen,
  onClose,
  onSelect,
  accept = "image",
  defaultCategory = "general",
}) => {
  const [media, setMedia] = useState<PickerMediaItem[]>([]);
  const [quota, setQuota] = useState<WebsiteStorageQuota | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [previewItem, setPreviewItem] = useState<PickerMediaItem | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadMedia = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await websiteApiRequest<{ media: PickerMediaItem[]; quota: WebsiteStorageQuota }>("/media");
      setMedia(data.media || []);
      setQuota(data.quota || null);
    } catch (err: any) {
      setError(err?.message || "Failed to load media library.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setActiveCategory("all");
      setPreviewItem(null);
      loadMedia();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    setError(null);
    try {
      const base64 = await fileToBase64DataUrl(file);
      const targetCategory = activeCategory === "all" ? defaultCategory : activeCategory;
      const data = await websiteApiRequest<{ media: PickerMediaItem; quota: WebsiteStorageQuota }>(
        "/media/upload",
        {
          method: "POST",
          body: {
            file_name: file.name,
            mime_type: file.type,
            base64_content: base64,
            category: targetCategory,
            folder: targetCategory,
          },
        }
      );
      setMedia((prev) => [data.media, ...prev]);
      setQuota(data.quota);
      onSelect(data.media);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Upload failed.");
    } finally {
      setIsUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const filtered = media.filter((m) => {
    if (accept === "image" && m.mime_type === "application/pdf") return false;
    if (activeCategory !== "all" && m.category !== activeCategory && m.folder !== activeCategory) {
      return false;
    }
    const q = search.toLowerCase().trim();
    if (!q) return true;
    return (
      m.file_name.toLowerCase().includes(q) ||
      (m.alt_text || "").toLowerCase().includes(q) ||
      (m.category || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[88vh] flex flex-col shadow-xl overflow-hidden relative">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">Select from Media Library</h3>
            {quota && (
              <p className="text-xs text-slate-500">
                Storage: {(quota.usedBytes / (1024 * 1024)).toFixed(2)} MB /{" "}
                {quota.limitBytes >= 1024 * 1024 * 1024
                  ? `${(quota.limitBytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
                  : `${(quota.limitBytes / (1024 * 1024)).toFixed(0)} MB`}{" "}
                ({quota.planName} Plan)
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-100 space-y-3 bg-slate-50">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search uploaded files..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <input
              ref={fileRef}
              type="file"
              accept={accept === "all" ? "image/png,image/jpeg,image/webp,application/pdf" : "image/png,image/jpeg,image/webp"}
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
              {isUploading ? "Uploading..." : quota?.isExceeded ? "Quota Exceeded" : "Upload New File"}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PICKER_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold capitalize cursor-pointer ${
                  activeCategory === cat
                    ? "bg-slate-900 text-white"
                    : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="mx-4 mt-3 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          {isLoading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading & syncing media...</div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center space-y-2 text-slate-500">
              <ImageIcon className="w-8 h-8 mx-auto text-slate-400" />
              <p className="text-sm font-medium">No matching files in this folder.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  className="group relative rounded-xl border border-slate-200 overflow-hidden bg-slate-50 hover:border-blue-500 transition-all"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(item);
                      onClose();
                    }}
                    className="w-full text-left cursor-pointer"
                  >
                    <div className="aspect-square bg-slate-100 flex items-center justify-center overflow-hidden">
                      {item.mime_type === "application/pdf" ? (
                        <FileText className="w-10 h-10 text-rose-500" />
                      ) : (
                        <img
                          src={item.file_url}
                          alt={item.alt_text || item.file_name}
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = BROKEN_THUMB_FALLBACK;
                          }}
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="p-2 bg-white">
                      <div className="text-[11px] font-medium text-slate-700 truncate">{item.file_name}</div>
                      <div className="text-[10px] text-slate-400 flex items-center justify-between mt-0.5 capitalize">
                        <span>{item.category}</span>
                        <span>{formatCompactSize(item.file_size)}</span>
                      </div>
                    </div>
                  </button>
                  <span className="pointer-events-none absolute top-2 right-2 p-1 rounded-full bg-blue-600 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                    <Check className="w-3 h-3" />
                  </span>
                  {item.mime_type !== "application/pdf" && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPreviewItem(item);
                      }}
                      className="absolute top-2 left-2 p-1 rounded-md bg-slate-900/70 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                      title="Preview full image"
                    >
                      <Eye className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {previewItem && (
          <div
            className="absolute inset-0 z-10 bg-slate-900/85 flex flex-col items-center justify-center p-6 gap-4"
            onClick={() => setPreviewItem(null)}
          >
            <img
              src={previewItem.file_url}
              alt={previewItem.alt_text || previewItem.file_name}
              className="max-w-full max-h-[60vh] object-contain rounded-lg shadow-lg bg-white"
              onClick={(e) => e.stopPropagation()}
            />
            <div className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => {
                  onSelect(previewItem);
                  onClose();
                }}
                className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
              >
                Use This Image
              </button>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="px-4 py-2 text-xs font-semibold bg-white text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Back to Grid
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
