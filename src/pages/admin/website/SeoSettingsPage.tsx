import React, { useState, useEffect } from "react";
import { Save, Search, Globe, ExternalLink, Image as ImageIcon, CheckCircle2, AlertCircle } from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import { formatSchoolWebsiteUrl } from "../../../services/websiteService";
import { MediaPickerModal } from "../../../components/website/MediaPickerModal";
import type { SchoolWebsite } from "../../../types/website";

export default function SeoSettingsPage() {
  const [website, setWebsite] = useState<SchoolWebsite | null>(null);
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [ogImageUrl, setOgImageUrl] = useState("");
  const [allowIndexing, setAllowIndexing] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    (async () => {
      setIsLoading(true);
      try {
        const boot = await websiteApiRequest<{ website: SchoolWebsite }>("/bootstrap");
        if (boot.website) {
          const w = boot.website;
          setWebsite(w);
          setSeoTitle(w.seo_title || `${w.site_name} — Official School Portal`);
          setSeoDescription(
            w.seo_description ||
              w.tagline ||
              w.about_text?.slice(0, 160) ||
              "Explore academics, facilities, notices, and online admissions."
          );
          setOgImageUrl(w.og_image_url || w.logo_url || "");
          setAllowIndexing(w.allow_indexing ?? true);
        }
      } catch (err: any) {
        setFeedback({ type: "error", message: err?.message || "Failed to load SEO settings." });
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await websiteApiRequest<{ website: SchoolWebsite }>("/draft", {
        method: "PUT",
        body: {
          seo_title: seoTitle.trim() || null,
          seo_description: seoDescription.trim() || null,
          og_image_url: ogImageUrl || null,
          allow_indexing: allowIndexing,
        },
      });
      setWebsite(res.website);
      setFeedback({ type: "success", message: "SEO metadata saved to draft. Publish to update live meta tags & sitemap." });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to save SEO settings." });
    } finally {
      setIsSaving(false);
    }
  };

  const subdomain = website?.subdomain || "";
  const publicUrl = subdomain ? formatSchoolWebsiteUrl(subdomain) : "";

  return (
    <div className="space-y-6">
      <WebsiteHeader
        title="SEO Settings"
        description="Configure search engine titles, Open Graph social preview thumbnails, dynamic sitemap.xml, and crawler indexation."
        website={website}
        actions={
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {isSaving ? "Saving..." : "Save SEO Settings"}
          </button>
        }
      />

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

      {isLoading ? (
        <div className="p-10 text-center text-sm text-slate-500">Loading SEO settings...</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSave} className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-xs">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Meta Title ({seoTitle.length}/160)
              </label>
              <input
                type="text"
                maxLength={160}
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Meta Description ({seoDescription.length}/320)
              </label>
              <textarea
                rows={3}
                maxLength={320}
                value={seoDescription}
                onChange={(e) => setSeoDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Open Graph Social Preview Image
              </label>
              <div className="flex items-center gap-3">
                {ogImageUrl && (
                  <img src={ogImageUrl} alt="OG preview" className="w-20 h-12 rounded-lg object-cover border" />
                )}
                <button
                  type="button"
                  onClick={() => setIsPickerOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  <ImageIcon className="w-4 h-4 text-blue-600" />
                  {ogImageUrl ? "Change Social Image" : "Select Image"}
                </button>
                {ogImageUrl && (
                  <button type="button" onClick={() => setOgImageUrl("")} className="text-xs text-rose-600 hover:underline">
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-slate-900">Allow Search Engine Indexing</div>
                <div className="text-xs text-slate-500">Controls robots.txt and sitemap.xml inclusion</div>
              </div>
              <input
                type="checkbox"
                checked={allowIndexing}
                onChange={(e) => setAllowIndexing(e.target.checked)}
                className="w-4 h-4"
              />
            </div>
          </form>

          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-xs">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-blue-600" />
                Google Search Result Preview
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-xs text-emerald-700 truncate">{publicUrl || "https://school.myzkool.in"}</div>
                <div className="text-base font-semibold text-blue-700 leading-snug line-clamp-1">
                  {seoTitle || website?.site_name}
                </div>
                <div className="text-xs text-slate-600 line-clamp-2">{seoDescription}</div>
              </div>
            </div>

            {subdomain && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-xs">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-indigo-600" />
                  Dynamic Discovery Files
                </div>
                <p className="text-xs text-slate-600">
                  Generated automatically from your enabled pages and indexation controls:
                </p>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/api/public/website/${encodeURIComponent(subdomain)}/sitemap.xml`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 hover:bg-slate-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    View sitemap.xml
                  </a>
                  <a
                    href={`/api/public/website/${encodeURIComponent(subdomain)}/robots.txt`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 hover:bg-slate-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    View robots.txt
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <MediaPickerModal
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        defaultCategory="general"
        onSelect={(m) => setOgImageUrl(m.file_url)}
      />
    </div>
  );
}
