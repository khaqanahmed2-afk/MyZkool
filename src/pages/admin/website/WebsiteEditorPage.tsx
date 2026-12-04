import React, { useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Save,
  Undo2,
  Redo2,
  Eye,
  EyeOff,
  Monitor,
  Tablet,
  Smartphone,
  Plus,
  Trash2,
  Copy,
  GripVertical,
  Rocket,
  History,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  X,
} from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import {
  WEBSITE_SECTION_CATALOG,
  createSectionBlock,
  homeContentToSections,
} from "../../../../packages/shared/src/websiteSections";
import type { WebsiteSectionBlock, WebsiteSectionType } from "../../../../packages/shared/src/schemas/website";
import {
  SchoolWebsiteRenderer,
  type PublicErpContextPayload,
} from "../../../components/website/SchoolWebsiteRenderer";
import { SectionInspectorPanel } from "../../../components/website/SectionInspectorPanel";
import type { SchoolWebsite, WebsitePost, WebsiteVersionRecord } from "../../../types/website";

interface EditorBootstrap {
  school: any;
  website: SchoolWebsite;
  pages: any[];
  versions: WebsiteVersionRecord[];
  permissions: {
    canEdit: boolean;
    canPublish: boolean;
  };
}

export default function WebsiteEditorPage() {
  const [searchParams] = useSearchParams();
  const requestedPageId = searchParams.get("page") || "";

  const [bootstrap, setBootstrap] = useState<EditorBootstrap | null>(null);
  const [pages, setPages] = useState<any[]>([]);
  const [activePageId, setActivePageId] = useState<string>("");
  const [posts, setPosts] = useState<WebsitePost[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [publicErp, setPublicErp] = useState<PublicErpContextPayload | undefined>(undefined);
  const [cbseDisclosure, setCbseDisclosure] = useState<any>(undefined);
  const [annualReports, setAnnualReports] = useState<any[]>([]);
  const [navigationItems, setNavigationItems] = useState<any[]>([]);
  const [versions, setVersions] = useState<WebsiteVersionRecord[]>([]);

  const [sections, setSections] = useState<WebsiteSectionBlock[]>([]);
  const [history, setHistory] = useState<WebsiteSectionBlock[][]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);

  const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [lastSavedText, setLastSavedText] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const [showAddDrawer, setShowAddDrawer] = useState(false);
  const [showVersionDrawer, setShowVersionDrawer] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadWorkspace = useCallback(async () => {
    setIsLoading(true);
    try {
      const [boot, postsRes, docsRes, erpRes, cbseRes, repRes, navRes] = await Promise.all([
        websiteApiRequest<EditorBootstrap>("/bootstrap"),
        websiteApiRequest<{ posts: WebsitePost[] }>("/posts"),
        websiteApiRequest<{ documents: any[] }>("/documents").catch(() => ({ documents: [] })),
        websiteApiRequest<PublicErpContextPayload>("/erp-context").catch(() => undefined),
        websiteApiRequest<{ disclosure: any }>("/cbse-disclosure").catch(() => undefined),
        websiteApiRequest<{ reports: any[] }>("/annual-reports").catch(() => ({ reports: [] })),
        websiteApiRequest<{ items: any[] }>("/navigation").catch(() => ({ items: [] })),
      ]);
      setBootstrap(boot);
      setPages(boot.pages || []);
      setVersions(boot.versions || []);
      setPosts(postsRes.posts || []);
      setDocuments(docsRes?.documents || []);
      setPublicErp(erpRes);
      setCbseDisclosure(cbseRes?.disclosure);
      setAnnualReports(repRes?.reports || []);
      setNavigationItems(navRes?.items || []);

      const initialPage =
        (requestedPageId
          ? (boot.pages || []).find((p) => p.id === requestedPageId || p.slug === requestedPageId)
          : undefined) ||
        (boot.pages || []).find((p) => p.slug === "home") ||
        (boot.pages || [])[0];
      if (initialPage) {
        setActivePageId(initialPage.id);
        const initialSecs =
          Array.isArray(initialPage.draft_sections) && initialPage.draft_sections.length > 0
            ? initialPage.draft_sections
            : homeContentToSections(initialPage.content, boot.school, boot.website);
        setSections(initialSecs);
        setHistory([initialSecs]);
        setHistoryIndex(0);
        setSelectedSectionId(initialSecs[0]?.id || null);
      }
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to load website editor." });
    } finally {
      setIsLoading(false);
    }
  }, [requestedPageId]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // Warn user before leaving with unsaved changes
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hasUnsavedChanges]);

  const applySectionChange = useCallback(
    (nextSections: WebsiteSectionBlock[]) => {
      const indexed = nextSections.map((s, idx) => ({ ...s, order: idx }));
      setSections(indexed);
      setHasUnsavedChanges(true);
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        const updated = [...sliced, indexed].slice(-40);
        setHistoryIndex(updated.length - 1);
        return updated;
      });
    },
    [historyIndex]
  );

  const handleSaveDraft = useCallback(
    async (silent = false) => {
      if (!activePageId) return false;
      setIsSaving(true);
      if (!silent) setFeedback(null);
      try {
        const res = await websiteApiRequest<{ page: any }>(`/pages/${activePageId}`, {
          method: "PUT",
          body: { draft_sections: sections },
        });
        setPages((prev) => prev.map((p) => (p.id === activePageId ? res.page : p)));
        setHasUnsavedChanges(false);
        setLastSavedText(
          new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
        );
        if (!silent) {
          setFeedback({ type: "success", message: "Draft saved safely (live site remains unchanged until Publish)." });
        }
        return true;
      } catch (err: any) {
        setFeedback({ type: "error", message: err?.message || "Failed to save draft." });
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [activePageId, sections]
  );

  // Debounced autosave (3 seconds after edits stop)
  useEffect(() => {
    if (!hasUnsavedChanges || !activePageId) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      handleSaveDraft(true);
    }, 3000);
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [hasUnsavedChanges, sections, activePageId, handleSaveDraft]);

  const handleSwitchPage = async (pageId: string) => {
    if (pageId === activePageId) return;
    if (hasUnsavedChanges) {
      await handleSaveDraft(true);
    }
    const target = pages.find((p) => p.id === pageId);
    if (!target) return;
    setActivePageId(pageId);
    const secs =
      Array.isArray(target.draft_sections) && target.draft_sections.length > 0
        ? target.draft_sections
        : homeContentToSections(target.content, bootstrap?.school, bootstrap?.website);
    setSections(secs);
    setHistory([secs]);
    setHistoryIndex(0);
    setSelectedSectionId(secs[0]?.id || null);
    setHasUnsavedChanges(false);
  };

  const handleUndo = () => {
    if (historyIndex <= 0) return;
    const prevIdx = historyIndex - 1;
    setHistoryIndex(prevIdx);
    setSections(history[prevIdx]);
    setHasUnsavedChanges(true);
  };

  const handleRedo = () => {
    if (historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    setHistoryIndex(nextIdx);
    setSections(history[nextIdx]);
    setHasUnsavedChanges(true);
  };

  const handleAddSection = (type: WebsiteSectionType) => {
    const newBlock = createSectionBlock(type, sections.length, bootstrap?.school, bootstrap?.website);
    applySectionChange([...sections, newBlock]);
    setSelectedSectionId(newBlock.id);
    setShowAddDrawer(false);
  };

  const handleDuplicateSection = (idx: number) => {
    const src = sections[idx];
    if (!src) return;
    const copy: WebsiteSectionBlock = {
      ...JSON.parse(JSON.stringify(src)),
      id: `${src.type}-${Date.now().toString(36)}`,
      label: `${src.label} (Copy)`,
    };
    const next = [...sections];
    next.splice(idx + 1, 0, copy);
    applySectionChange(next);
    setSelectedSectionId(copy.id);
  };

  const handleDeleteSection = (id: string) => {
    const next = sections.filter((s) => s.id !== id);
    applySectionChange(next);
    if (selectedSectionId === id) {
      setSelectedSectionId(next[0]?.id || null);
    }
  };

  const handleToggleVisibility = (id: string) => {
    applySectionChange(
      sections.map((s) => (s.id === id ? { ...s, isEnabled: !s.isEnabled } : s))
    );
  };

  const handleDragDropReorder = (dropIndex: number) => {
    if (dragIndex === null || dragIndex === dropIndex) return;
    const next = [...sections];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(dropIndex, 0, moved);
    setDragIndex(null);
    applySectionChange(next);
  };

  const handlePublish = async () => {
    setIsPublishing(true);
    setFeedback(null);
    try {
      const saved = await handleSaveDraft(true);
      if (!saved) return;
      const res = await websiteApiRequest<{ website: SchoolWebsite; version: WebsiteVersionRecord }>(
        "/publish",
        { method: "POST" }
      );
      setBootstrap((prev) => (prev ? { ...prev, website: res.website } : prev));
      if (res.version) {
        setVersions((prev) => [res.version, ...prev]);
      }
      setFeedback({
        type: "success",
        message: `Published version v${res.version?.version_number || ""} live!`,
      });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to publish website." });
    } finally {
      setIsPublishing(false);
    }
  };

  const handleRollback = async (versionId: string) => {
    try {
      await websiteApiRequest(`/versions/${versionId}/rollback`, {
        method: "POST",
        body: { publishImmediately: false },
      });
      setShowVersionDrawer(false);
      await loadWorkspace();
      setFeedback({
        type: "success",
        message: "Previous version restored into draft. Review and click Publish when ready.",
      });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Rollback failed." });
    }
  };

  const selectedSection = sections.find((s) => s.id === selectedSectionId) || null;
  const activePage = pages.find((p) => p.id === activePageId);
  const canPublish = bootstrap?.permissions?.canPublish ?? false;
  const subdomain = bootstrap?.school?.subdomain || bootstrap?.website?.subdomain || "";

  return (
    <div className="space-y-4">
      <WebsiteHeader
        title="Visual Website Editor"
        description="Build and arrange sections visually. Draft changes stay isolated until you publish."
        website={bootstrap?.website}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowVersionDrawer(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <History className="w-3.5 h-3.5" />
              Versions ({versions.length})
            </button>
            <button
              type="button"
              onClick={() => handleSaveDraft(false)}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {isSaving ? "Saving..." : hasUnsavedChanges ? "Save Draft *" : "Saved"}
            </button>
            {canPublish && (
              <button
                type="button"
                onClick={handlePublish}
                disabled={isPublishing}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 shadow-xs disabled:opacity-60"
              >
                <Rocket className="w-3.5 h-3.5" />
                {isPublishing ? "Publishing..." : "Publish Live"}
              </button>
            )}
          </div>
        }
      />

      {feedback && (
        <div
          className={`p-3 rounded-xl border flex items-center justify-between text-xs font-medium ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600" />
            )}
            {feedback.message}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Editor Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Page:</span>
            <select
              value={activePageId}
              onChange={(e) => handleSwitchPage(e.target.value)}
              className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-900"
            >
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} (/{p.slug})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 border-l border-slate-200 pl-3">
            <button
              type="button"
              onClick={handleUndo}
              disabled={historyIndex <= 0}
              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40"
              title="Undo"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={historyIndex >= history.length - 1}
              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40"
              title="Redo"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          {lastSavedText && (
            <span className="text-[11px] text-slate-400 hidden md:inline">
              Autosaved at {lastSavedText}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setViewport("desktop")}
              className={`p-1.5 rounded-md ${viewport === "desktop" ? "bg-white shadow-xs text-blue-600" : "text-slate-500"}`}
              title="Desktop preview"
            >
              <Monitor className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewport("tablet")}
              className={`p-1.5 rounded-md ${viewport === "tablet" ? "bg-white shadow-xs text-blue-600" : "text-slate-500"}`}
              title="Tablet preview"
            >
              <Tablet className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewport("mobile")}
              className={`p-1.5 rounded-md ${viewport === "mobile" ? "bg-white shadow-xs text-blue-600" : "text-slate-500"}`}
              title="Mobile preview"
            >
              <Smartphone className="w-4 h-4" />
            </button>
          </div>

          {subdomain && (
            <a
              href={`/s/${subdomain}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Live View
            </a>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="py-16 text-center text-sm text-slate-500">Loading editor workspace...</div>
      ) : (
        /* 3-Pane Visual Builder Layout */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Sidebar: Section Structure + Drag-Drop + Add Section */}
          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-3 space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Page Sections ({sections.length})
              </span>
              <button
                type="button"
                onClick={() => setShowAddDrawer(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>

            <div className="space-y-1.5 max-h-[68vh] overflow-y-auto pr-1">
              {sections.map((sec, idx) => {
                const isSelected = sec.id === selectedSectionId;
                return (
                  <div
                    key={sec.id}
                    draggable
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDragDropReorder(idx)}
                    onClick={() => setSelectedSectionId(sec.id)}
                    className={`flex items-center justify-between gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? "border-blue-500 bg-blue-50/70 text-blue-900"
                        : "border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    } ${!sec.isEnabled ? "opacity-55" : ""}`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0 cursor-grab" />
                      <span className="font-semibold truncate">{sec.label}</span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {sec.canDisable !== false && (
                        <button
                          type="button"
                          onClick={() => handleToggleVisibility(sec.id)}
                          className="p-1 rounded hover:bg-slate-200"
                          title={sec.isEnabled ? "Hide section" : "Show section"}
                        >
                          {sec.isEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-slate-400" />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDuplicateSection(idx)}
                        className="p-1 rounded hover:bg-slate-200"
                        title="Duplicate section"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      {sec.canDisable !== false && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSection(sec.id)}
                          className="p-1 rounded hover:bg-rose-100 text-rose-600"
                          title="Remove section"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Center Canvas: Shared Live Website Preview */}
          <div className="lg:col-span-6 bg-slate-100 border border-slate-200 rounded-xl p-3 flex justify-center overflow-hidden">
            <div
              className={`bg-white rounded-xl border border-slate-300 shadow-sm overflow-y-auto transition-all ${
                viewport === "mobile"
                  ? "w-[390px]"
                  : viewport === "tablet"
                  ? "w-[768px] max-w-full"
                  : "w-full"
              }`}
              style={{ maxHeight: "74vh" }}
            >
              {bootstrap?.website && (
                <SchoolWebsiteRenderer
                  website={bootstrap.website}
                  schoolName={bootstrap.school?.name || bootstrap.website.site_name}
                  schoolSubdomain={subdomain}
                  affiliationBoard={bootstrap.school?.affiliation_board}
                  sections={sections}
                  pages={pages}
                  activeSlug={activePage?.slug || "home"}
                  posts={posts}
                  documents={documents}
                  publicErp={publicErp}
                  cbseDisclosure={cbseDisclosure}
                  annualReports={annualReports}
                  navigationItems={navigationItems}
                  isPreviewMode={true}
                  selectedSectionId={selectedSectionId}
                  onSelectSection={(id) => setSelectedSectionId(id)}
                  onNavigateSlug={(slug) => {
                    const found = pages.find((p) => p.slug === slug);
                    if (found) handleSwitchPage(found.id);
                  }}
                />
              )}
            </div>
          </div>

          {/* Right Sidebar: Selected Section Settings */}
          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-4 shadow-xs max-h-[76vh] overflow-y-auto">
            <SectionInspectorPanel
              section={selectedSection}
              onChange={(updated) =>
                applySectionChange(
                  sections.map((s) => (s.id === updated.id ? updated : s))
                )
              }
            />
          </div>
        </div>
      )}

      {/* Add Section Modal */}
      {showAddDrawer && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[82vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Add Section to Page</h3>
              <button type="button" onClick={() => setShowAddDrawer(false)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
              {WEBSITE_SECTION_CATALOG.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => handleAddSection(item.type)}
                  className="p-3.5 rounded-xl border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 text-left transition-all"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900">{item.label}</span>
                    <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                      {item.category}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">{item.description}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Version History & Rollback Modal */}
      {showVersionDrawer && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full max-h-[80vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Published Version History</h3>
              <button type="button" onClick={() => setShowVersionDrawer(false)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2.5">
              {versions.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">
                  No published snapshots yet. Click Publish Live to create version v1.
                </p>
              ) : (
                versions.map((v) => (
                  <div
                    key={v.id}
                    className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        Version v{v.version_number}
                      </div>
                      <div className="text-xs text-slate-500">
                        {new Date(v.created_at).toLocaleString("en-IN")}
                      </div>
                      {v.note && <div className="text-xs text-slate-600 mt-0.5">{v.note}</div>}
                    </div>
                    {canPublish && (
                      <button
                        type="button"
                        onClick={() => handleRollback(v.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100"
                      >
                        Restore Draft
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
