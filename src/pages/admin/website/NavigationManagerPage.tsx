import React, { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, ArrowUp, ArrowDown, Link2, CheckCircle2, AlertCircle } from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import type { SchoolWebsite } from "../../../types/website";

export default function NavigationManagerPage() {
  const [website, setWebsite] = useState<SchoolWebsite | null>(null);
  const [pages, setPages] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [tableMissing, setTableMissing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const [label, setLabel] = useState("");
  const [targetType, setTargetType] = useState<"page" | "external" | "anchor">("page");
  const [pageId, setPageId] = useState("");
  const [url, setUrl] = useState("");
  const [parentId, setParentId] = useState("");
  const [location, setLocation] = useState<"header" | "footer" | "both">("header");
  const [openNewTab, setOpenNewTab] = useState(false);

  const loadNav = useCallback(async () => {
    setIsLoading(true);
    try {
      const [boot, navRes] = await Promise.all([
        websiteApiRequest<{ website: SchoolWebsite; pages: any[] }>("/bootstrap"),
        websiteApiRequest<{ items: any[]; tableMissing?: boolean }>("/navigation").catch(() => ({
          items: [],
          tableMissing: false,
        })),
      ]);
      setWebsite(boot.website);
      setPages(boot.pages || []);
      setItems(navRes.items || []);
      setTableMissing(Boolean(navRes.tableMissing));
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to load navigation menu." });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNav();
  }, [loadNav]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedUrl =
      targetType === "page"
        ? `/${pages.find((p) => p.id === pageId)?.slug || ""}`
        : url.trim();
    if (!label.trim() || !resolvedUrl) return;
    setFeedback(null);
    try {
      const res = await websiteApiRequest<{ item: any }>("/navigation", {
        method: "POST",
        body: {
          label: label.trim(),
          target_type: targetType,
          page_id: targetType === "page" ? pageId || null : null,
          url: resolvedUrl,
          parent_id: parentId || null,
          location,
          sort_order: items.length + 1,
          open_in_new_tab: openNewTab,
          is_enabled: true,
        },
      });
      setItems((prev) => [...prev, res.item]);
      setLabel("");
      setUrl("");
      setFeedback({ type: "success", message: `Added '${res.item.label}' to custom navigation.` });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to add menu item." });
    }
  };

  const handleMove = async (idx: number, dir: -1 | 1) => {
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= items.length) return;
    const copy = [...items];
    const [moved] = copy.splice(idx, 1);
    copy.splice(swapIdx, 0, moved);
    setItems(copy);
    await websiteApiRequest("/navigation/reorder", {
      method: "PUT",
      body: { orderedIds: copy.map((i) => i.id) },
    }).catch(() => {});
  };

  const handleDelete = async (id: string) => {
    try {
      await websiteApiRequest(`/navigation/${id}`, { method: "DELETE" });
      setItems((prev) => prev.filter((i) => i.id !== id));
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to remove menu item." });
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <WebsiteHeader
        title="Navigation & Menu Builder"
        description="Configure custom header menus, dropdown sub-items, external links, anchors, and footer shortcuts."
        website={website}
      />

      {tableMissing && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          Pending database migration <code className="font-mono">20261204160000_cbse_disclosure_tc_annual_reports_nav.sql</code> enables custom menu items; until applied, header and footer automatically build menus from your enabled Pages.
        </div>
      )}

      {feedback && (
        <div className={`p-3.5 rounded-xl border flex items-center justify-between text-sm ${feedback.type === "success" ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-800"}`}>
          <span className="flex items-center gap-2">
            {feedback.type === "success" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {feedback.message}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs underline">Dismiss</button>
        </div>
      )}

      <form onSubmit={handleAdd} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Menu Label *</label>
          <input required value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Admissions" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Link Type</label>
          <select value={targetType} onChange={(e) => setTargetType(e.target.value as any)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
            <option value="page">Internal Page</option>
            <option value="external">External URL</option>
            <option value="anchor">Section Anchor (#id)</option>
          </select>
        </div>
        <div className="md:col-span-2">
          {targetType === "page" ? (
            <>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Select Page *</label>
              <select required value={pageId} onChange={(e) => { setPageId(e.target.value); const pg = pages.find((p) => p.id === e.target.value); if (pg && !label) setLabel(pg.title); }} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
                <option value="">Choose a page...</option>
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>{p.title} (/{p.slug})</option>
                ))}
              </select>
            </>
          ) : (
            <>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{targetType === "anchor" ? "Anchor (#section)" : "External URL (https://...)"} *</label>
              <input required value={url} onChange={(e) => setUrl(e.target.value)} placeholder={targetType === "anchor" ? "#enquiry" : "https://..."} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </>
          )}
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Location</label>
          <select value={location} onChange={(e) => setLocation(e.target.value as any)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white">
            <option value="header">Header</option>
            <option value="footer">Footer</option>
            <option value="both">Both</option>
          </select>
        </div>
        <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700">
          <Plus className="w-4 h-4" /> Add Item
        </button>

        <div className="md:col-span-3">
          <label className="block text-xs font-semibold text-slate-700 mb-1">Dropdown Parent (Optional)</label>
          <select value={parentId} onChange={(e) => setParentId(e.target.value)} className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white">
            <option value="">Top-level link</option>
            {items.filter((i) => !i.parent_id).map((i) => (
              <option key={i.id} value={i.id}>{i.label}</option>
            ))}
          </select>
        </div>
        <label className="md:col-span-3 flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={openNewTab} onChange={(e) => setOpenNewTab(e.target.checked)} />
          Open external links in a new browser tab
        </label>
      </form>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading menu items...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No custom menu overrides created yet — your public navbar and footer automatically stay synchronized with published pages in Pages Management.
          </div>
        ) : (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Label</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((it, idx) => (
                <tr key={it.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <button type="button" disabled={idx === 0} onClick={() => handleMove(idx, -1)} className="p-1 rounded hover:bg-slate-200 disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
                      <button type="button" disabled={idx === items.length - 1} onClick={() => handleMove(idx, 1)} className="p-1 rounded hover:bg-slate-200 disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-900">
                    {it.label}
                    {it.parent_id && (
                      <span className="ml-2 px-2 py-0.5 text-[10px] rounded bg-slate-100 text-slate-600">
                        Sub-item
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-slate-600 flex items-center gap-1">
                    <Link2 className="w-3.5 h-3.5 text-slate-400" />
                    {it.url}
                  </td>
                  <td className="px-4 py-3 text-xs capitalize text-slate-700">{it.location}</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => handleDelete(it.id)} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
