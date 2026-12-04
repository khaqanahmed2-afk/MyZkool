import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Plus,
  Edit3,
  Trash2,
  Copy,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  X,
  FileText,
} from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import { normalizePageSlug } from "../../../services/websiteService";
import { WEBSITE_PAGE_TEMPLATES } from "../../../../packages/shared/src/websitePageCatalog";
import type { SchoolWebsite, WebsitePage } from "../../../types/website";

export default function PagesManagementPage() {
  const [website, setWebsite] = useState<SchoolWebsite | null>(null);
  const [pages, setPages] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Create / Edit Modal
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [editingPage, setEditingPage] = useState<any | null>(null);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [pageType, setPageType] = useState("standard");
  const [status, setStatus] = useState<"draft" | "published">("published");
  const [showInNav, setShowInNav] = useState(true);
  const [showInFooter, setShowInFooter] = useState(true);
  const [allowIndexing, setAllowIndexing] = useState(true);
  const [parentPageId, setParentPageId] = useState<string>("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  // 26-Page Catalog Provisioner
  const [showTemplateCatalog, setShowTemplateCatalog] = useState(false);
  const [provisioningSlug, setProvisioningSlug] = useState<string | null>(null);

  const loadPages = useCallback(async () => {
    setIsLoading(true);
    try {
      const boot = await websiteApiRequest<{ website: SchoolWebsite; pages: WebsitePage[] }>("/bootstrap");
      setWebsite(boot.website);
      setPages(boot.pages || []);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to load pages." });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPages();
  }, [loadPages]);

  const openCreate = () => {
    setModalMode("create");
    setEditingPage(null);
    setTitle("");
    setSlug("");
    setPageType("standard");
    setStatus("published");
    setShowInNav(true);
    setShowInFooter(true);
    setAllowIndexing(true);
    setParentPageId("");
    setSeoTitle("");
    setSeoDescription("");
  };

  const openEdit = (page: any) => {
    setModalMode("edit");
    setEditingPage(page);
    setTitle(page.title || "");
    setSlug(page.slug || "");
    setPageType(page.page_type || "standard");
    setStatus((page.status as "draft" | "published") || "published");
    setShowInNav(page.show_in_navigation !== false);
    setShowInFooter(page.show_in_footer !== false);
    setAllowIndexing(page.allow_indexing !== false);
    setParentPageId(page.parent_page_id || "");
    setSeoTitle(page.seo_title || "");
    setSeoDescription(page.seo_description || "");
  };

  const cleanNestedSlugInput = (val: string) =>
    val
      .toLowerCase()
      .replace(/[^a-z0-9/-]+/g, "")
      .replace(/\/+/g, "/")
      .replace(/^\/+|\/+$/g, "");

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      const cleanSlug =
        editingPage?.slug === "home"
          ? "home"
          : cleanNestedSlugInput(slug || normalizePageSlug(title));
      if (modalMode === "create") {
        const res = await websiteApiRequest<{ page: any }>("/pages", {
          method: "POST",
          body: {
            title: title.trim(),
            slug: cleanSlug,
            page_type: pageType,
            status,
            is_enabled: status === "published",
            show_in_navigation: showInNav,
            show_in_footer: showInFooter,
            allow_indexing: allowIndexing,
            parent_page_id: parentPageId || null,
            seo_title: seoTitle.trim() || null,
            seo_description: seoDescription.trim() || null,
          },
        });
        setPages((prev) => [...prev, res.page]);
        setFeedback({ type: "success", message: `Created page '${res.page.title}'.` });
      } else if (modalMode === "edit" && editingPage) {
        const res = await websiteApiRequest<{ page: any }>(`/pages/${editingPage.id}`, {
          method: "PUT",
          body: {
            title: title.trim(),
            slug: cleanSlug,
            page_type: pageType,
            status,
            is_enabled: status === "published",
            show_in_navigation: showInNav,
            show_in_footer: showInFooter,
            allow_indexing: allowIndexing,
            parent_page_id: parentPageId || null,
            seo_title: seoTitle.trim() || null,
            seo_description: seoDescription.trim() || null,
          },
        });
        setPages((prev) => prev.map((p) => (p.id === editingPage.id ? res.page : p)));
        setFeedback({ type: "success", message: `Updated '${res.page.title}'.` });
      }
      setModalMode(null);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to save page." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddFromTemplate = async (templateSlug: string) => {
    setProvisioningSlug(templateSlug);
    setFeedback(null);
    try {
      const res = await websiteApiRequest<{ page: any; alreadyExists?: boolean }>("/pages/from-template", {
        method: "POST",
        body: { templateSlug },
      });
      if (res.alreadyExists) {
        setFeedback({ type: "success", message: `Page '/${res.page.slug}' already exists in your menu.` });
      } else {
        setPages((prev) => [...prev, res.page]);
        setFeedback({ type: "success", message: `Added '${res.page.title}' (/ ${res.page.slug}) ready to customize and publish.` });
      }
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to add template page." });
    } finally {
      setProvisioningSlug(null);
    }
  };

  const handleDuplicate = async (pageId: string) => {
    try {
      const res = await websiteApiRequest<{ page: any }>(`/pages/${pageId}/duplicate`, {
        method: "POST",
      });
      setPages((prev) => [...prev, res.page]);
      setFeedback({ type: "success", message: `Duplicated page as '${res.page.title}'.` });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to duplicate page." });
    }
  };

  const handleToggleEnabled = async (page: any) => {
    const nextEnabled = !page.is_enabled;
    try {
      const res = await websiteApiRequest<{ page: any }>(`/pages/${page.id}`, {
        method: "PUT",
        body: {
          is_enabled: nextEnabled,
          status: nextEnabled ? "published" : "draft",
        },
      });
      setPages((prev) => prev.map((p) => (p.id === page.id ? res.page : p)));
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to toggle visibility." });
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= pages.length) return;
    const next = [...pages];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    setPages(next);
    try {
      await websiteApiRequest("/pages/reorder", {
        method: "PUT",
        body: { orderedPageIds: next.map((p) => p.id) },
      });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Reorder failed." });
      await loadPages();
    }
  };

  const handleDelete = async (page: any) => {
    if (!window.confirm(`Delete page '${page.title}'?`)) return;
    try {
      await websiteApiRequest(`/pages/${page.id}`, { method: "DELETE" });
      setPages((prev) => prev.filter((p) => p.id !== page.id));
      setFeedback({ type: "success", message: `Deleted page '${page.title}'.` });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Delete failed." });
    }
  };

  return (
    <div className="space-y-6">
      <WebsiteHeader
        title="Pages Management"
        description="Create, reorder, duplicate, configure per-page SEO, and control navigation visibility."
        website={website}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowTemplateCatalog(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <FileText className="w-4 h-4 text-blue-600" />
              Page Templates (26)
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
            >
              <Plus className="w-4 h-4" />
              Create Custom Page
            </button>
          </div>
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

      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading pages...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Page Title</th>
                  <th className="px-4 py-3">URL Slug</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Navbar</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {pages.map((page, idx) => (
                  <tr key={page.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMove(idx, -1)}
                          className="p-1 rounded hover:bg-slate-200 disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === pages.length - 1}
                          onClick={() => handleMove(idx, 1)}
                          className="p-1 rounded hover:bg-slate-200 disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      <div className="flex items-center gap-2 flex-wrap">
                        <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>{page.title}</span>
                        {page.slug === "home" && (
                          <span className="px-2 py-0.5 text-[10px] font-bold uppercase rounded bg-blue-100 text-blue-700">
                            Homepage
                          </span>
                        )}
                        {page.parent_page_id && (
                          <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-100 text-slate-600">
                            Under: {pages.find((p) => p.id === page.parent_page_id)?.title || "Parent"}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">/{page.slug}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleToggleEnabled(page)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                          page.is_enabled && page.status !== "draft"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {page.is_enabled ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        {page.is_enabled && page.status !== "draft" ? "Published" : "Draft"}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {page.show_in_navigation !== false ? "Visible" : "Hidden"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          to={`/admin/website/editor?page=${encodeURIComponent(page.id)}`}
                          className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50"
                          title="Edit sections in visual editor"
                        >
                          <Edit3 className="w-4 h-4" />
                        </Link>
                        {website?.subdomain && (
                          <a
                            href={page.slug === "home" ? `/s/${website.subdomain}` : `/s/${website.subdomain}/${page.slug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                            title="Open page"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(page)}
                          className="px-2 py-1 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-100"
                        >
                          Settings
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicate(page.id)}
                          className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                          title="Duplicate page"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        {page.slug !== "home" && (
                          <button
                            type="button"
                            onClick={() => handleDelete(page)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                            title="Delete page"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalMode && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {modalMode === "create" ? "Create Website Page" : `Edit Settings: ${editingPage?.title}`}
              </h3>
              <button type="button" onClick={() => setModalMode(null)} className="p-1 rounded hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveModal} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Page Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (modalMode === "create") setSlug(normalizePageSlug(e.target.value));
                  }}
                  placeholder="e.g. Fee Structure & Scholarships"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">URL Slug</label>
                  <input
                    type="text"
                    required
                    disabled={editingPage?.slug === "home"}
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9/-]+/g, ""))}
                    placeholder="e.g. about/history"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Visibility</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as "draft" | "published")}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="published">Published (Live)</option>
                    <option value="draft">Draft (Hidden)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Dropdown Parent Page (Navigation Menu Builder)
                </label>
                <select
                  value={parentPageId}
                  onChange={(e) => setParentPageId(e.target.value)}
                  disabled={editingPage?.slug === "home"}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                >
                  <option value="">Top-level menu link (No parent)</option>
                  {pages
                    .filter((p) => p.id !== editingPage?.id && !p.parent_page_id && p.slug !== "home")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        Inside Dropdown: {p.title} (/{p.slug})
                      </option>
                    ))}
                </select>
              </div>
              <div className="space-y-2 text-sm">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showInNav}
                    onChange={(e) => setShowInNav(e.target.checked)}
                  />
                  Show link in top navigation menu
                </label>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showInFooter}
                    onChange={(e) => setShowInFooter(e.target.checked)}
                  />
                  Show link in website footer
                </label>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowIndexing}
                    onChange={(e) => setAllowIndexing(e.target.checked)}
                  />
                  Allow search engines to index this page
                </label>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Page SEO Title (Optional)</label>
                <input
                  type="text"
                  value={seoTitle}
                  onChange={(e) => setSeoTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Page Meta Description</label>
                <textarea
                  rows={2}
                  value={seoDescription}
                  onChange={(e) => setSeoDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60"
                >
                  {isSaving ? "Saving..." : "Save Page"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showTemplateCatalog && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[85vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Standard School Page Catalog (26 Templates)</h3>
                <p className="text-xs text-slate-500">
                  Enable only the pages relevant to your school. Existing pages are marked and never overwritten.
                </p>
              </div>
              <button type="button" onClick={() => setShowTemplateCatalog(false)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {WEBSITE_PAGE_TEMPLATES.map((tpl) => {
                const exists = pages.some((p) => p.slug.toLowerCase() === tpl.slug.toLowerCase());
                return (
                  <div key={tpl.slug} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-slate-900">{tpl.title}</span>
                        <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                          {tpl.navGroup}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">/{tpl.slug}</div>
                      <p className="text-xs text-slate-600 mt-1.5">{tpl.description}</p>
                    </div>
                    {exists ? (
                      <span className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Added on Website
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={provisioningSlug === tpl.slug}
                        onClick={() => handleAddFromTemplate(tpl.slug)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {provisioningSlug === tpl.slug ? "Adding..." : "Add Page"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
