import React, { useCallback, useEffect, useState } from "react";
import {
  Users,
  Image as ImageIcon,
  Video,
  Award,
  MessageSquareQuote,
  FileCheck2,
  HelpCircle,
  Plus,
  Trash2,
  Save,
  Download,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Bus,
  CreditCard,
  Calendar,
} from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import { MediaPickerModal } from "../../../components/website/MediaPickerModal";
import { createSectionBlock } from "../../../../packages/shared/src/websiteSections";
import type { WebsiteSectionBlock, WebsiteSectionType } from "../../../../packages/shared/src/schemas/website";
import type { SchoolWebsite } from "../../../types/website";

type HubTab = "faculty" | "gallery" | "videos" | "testimonials" | "achievements" | "results" | "documents" | "reports" | "tc" | "faq" | "erp";

interface ErpContextResponse {
  staffProfiles: Array<{ id: string; name: string; designation: string }>;
  academicCalendar: Array<{ id: string; label: string; isCurrent?: boolean; startDate?: string | null; endDate?: string | null }>;
  feeSchedules: Array<{ id: string; name: string; className: string; amount: number }>;
  transportRoutes: Array<{ id: string; name: string; origin?: string; destination?: string; stops?: string[] }>;
}

export default function ContentHubPage() {
  const [activeTab, setActiveTab] = useState<HubTab>("faculty");
  const [website, setWebsite] = useState<SchoolWebsite | null>(null);
  const [school, setSchool] = useState<any>(null);
  const [pages, setPages] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [docsTableMissing, setDocsTableMissing] = useState(false);
  const [erpContext, setErpContext] = useState<ErpContextResponse>({
    staffProfiles: [],
    academicCalendar: [],
    feeSchedules: [],
    transportRoutes: [],
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Picker state
  const [pickerCallback, setPickerCallback] = useState<((url: string, name?: string) => void) | null>(null);

  // New Document form
  const [docTitle, setDocTitle] = useState("");
  const [docCategory, setDocCategory] = useState("mandatory_disclosure");
  const [docUrl, setDocUrl] = useState("");
  const [docYear, setDocYear] = useState("2026-27");
  const [docMandatory, setDocMandatory] = useState(true);

  // Annual Reports & Transfer Certificates
  const [annualReports, setAnnualReports] = useState<any[]>([]);
  const [repTitle, setRepTitle] = useState("");
  const [repYear, setRepYear] = useState("2025-26");
  const [repUrl, setRepUrl] = useState("");
  const [repDeadline, setRepDeadline] = useState("");

  const [tcRecords, setTcRecords] = useState<any[]>([]);
  const [erpTcCandidates, setErpTcCandidates] = useState<any[]>([]);
  const [tcNum, setTcNum] = useState("");
  const [tcAdmNum, setTcAdmNum] = useState("");
  const [tcStudentName, setTcStudentName] = useState("");
  const [tcClassLeft, setTcClassLeft] = useState("");
  const [tcIssueDate, setTcIssueDate] = useState(new Date().toISOString().split("T")[0]);
  const [tcUrl, setTcUrl] = useState("");

  const loadHub = useCallback(async () => {
    setIsLoading(true);
    try {
      const [boot, docsRes, erpRes, repRes, tcRes] = await Promise.all([
        websiteApiRequest<{ school: any; website: SchoolWebsite; pages: any[] }>("/bootstrap"),
        websiteApiRequest<{ documents: any[]; tableMissing?: boolean }>("/documents").catch(() => ({
          documents: [],
          tableMissing: false,
        })),
        websiteApiRequest<ErpContextResponse>("/erp-context").catch(() => ({
          staffProfiles: [],
          academicCalendar: [],
          feeSchedules: [],
          transportRoutes: [],
        })),
        websiteApiRequest<{ reports: any[] }>("/annual-reports").catch(() => ({ reports: [] })),
        websiteApiRequest<{ records: any[]; erpCandidates: any[] }>("/transfer-certificates").catch(() => ({
          records: [],
          erpCandidates: [],
        })),
      ]);
      setAnnualReports(repRes.reports || []);
      setTcRecords(tcRes.records || []);
      setErpTcCandidates(tcRes.erpCandidates || []);
      setSchool(boot.school);
      setWebsite(boot.website);
      setPages(boot.pages || []);
      setDocuments(docsRes.documents || []);
      setDocsTableMissing(Boolean(docsRes.tableMissing));
      setErpContext(erpRes);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to load Content Hub." });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  // Helper to locate a primary page holding a given section type (preferring dedicated page, falling back to Home)
  const findTargetPage = (sectionType: WebsiteSectionType) => {
    const withSection = pages.find(
      (p) => Array.isArray(p.draft_sections) && p.draft_sections.some((s: WebsiteSectionBlock) => s.type === sectionType)
    );
    return withSection || pages.find((p) => p.slug === "home") || pages[0];
  };

  const getSectionItems = (sectionType: WebsiteSectionType): any[] => {
    const page = findTargetPage(sectionType);
    const sec = (page?.draft_sections || []).find((s: WebsiteSectionBlock) => s.type === sectionType);
    return Array.isArray(sec?.settings?.items) ? sec.settings.items : [];
  };

  const updateSectionItems = async (sectionType: WebsiteSectionType, nextItems: any[], label?: string) => {
    const targetPage = findTargetPage(sectionType);
    if (!targetPage) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const existingSecs: WebsiteSectionBlock[] = Array.isArray(targetPage.draft_sections)
        ? [...targetPage.draft_sections]
        : [];
      const idx = existingSecs.findIndex((s) => s.type === sectionType);
      if (idx >= 0) {
        existingSecs[idx] = {
          ...existingSecs[idx],
          isEnabled: true,
          settings: {
            ...existingSecs[idx].settings,
            items: nextItems,
          },
        };
      } else {
        const block = createSectionBlock(sectionType, existingSecs.length, school, website ?? undefined);
        block.settings.items = nextItems;
        existingSecs.push(block);
      }

      const res = await websiteApiRequest<{ page: any }>(`/pages/${targetPage.id}`, {
        method: "PUT",
        body: { draft_sections: existingSecs },
      });
      setPages((prev) => prev.map((p) => (p.id === targetPage.id ? res.page : p)));
      setFeedback({
        type: "success",
        message: `${label || "Content"} saved to '${targetPage.title}'. Click Publish Live when ready.`,
      });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to save items." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleImportStaffToFaculty = async () => {
    const current = getSectionItems("faculty");
    const existingNames = new Set(current.map((i) => String(i.title || "").toLowerCase()));
    const imported = erpContext.staffProfiles
      .filter((st) => !existingNames.has(st.name.toLowerCase()))
      .map((st) => ({
        id: `fac-${st.id}`,
        title: st.name,
        role: st.designation,
        description: "",
      }));
    if (imported.length === 0) {
      setFeedback({ type: "success", message: "All active ERP staff profiles are already listed." });
      return;
    }
    await updateSectionItems("faculty", [...current, ...imported], "Imported Faculty");
  };

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim() || !docUrl.trim()) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await websiteApiRequest<{ document: any }>("/documents", {
        method: "POST",
        body: {
          title: docTitle.trim(),
          category: docCategory,
          file_url: docUrl.trim(),
          academic_year: docYear.trim() || undefined,
          is_mandatory_disclosure: docMandatory,
          is_published: true,
        },
      });
      setDocuments((prev) => [res.document, ...prev]);
      setDocTitle("");
      setDocUrl("");
      setFeedback({ type: "success", message: "Official document saved and published." });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to add document." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteDocument = async (id: string) => {
    try {
      await websiteApiRequest(`/documents/${id}`, { method: "DELETE" });
      setDocuments((prev) => prev.filter((d) => d.id !== id));
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to delete document." });
    }
  };

  const handleAddReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repTitle.trim() || !repUrl.trim()) return;
    setIsSaving(true);
    try {
      const res = await websiteApiRequest<{ report: any }>("/annual-reports", {
        method: "POST",
        body: {
          title: repTitle.trim(),
          academic_year: repYear.trim(),
          file_url: repUrl.trim(),
          submission_deadline: repDeadline || null,
          is_published: true,
        },
      });
      setAnnualReports((prev) => [res.report, ...prev]);
      setRepTitle("");
      setRepUrl("");
      setFeedback({ type: "success", message: "Annual Report published successfully." });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to publish annual report." });
    } finally {
      setIsSaving(false);
    }
  };

  const handlePublishTc = async (payload: any) => {
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await websiteApiRequest<{ record: any }>("/transfer-certificates", {
        method: "POST",
        body: payload,
      });
      setTcRecords((prev) => [res.record, ...prev.filter((r) => r.tc_number !== res.record.tc_number)]);
      setErpTcCandidates((prev) => prev.filter((c) => c.tc_number !== res.record.tc_number));
      setTcNum("");
      setTcAdmNum("");
      setTcStudentName("");
      setTcClassLeft("");
      setTcUrl("");
      setFeedback({ type: "success", message: `Transfer Certificate ${res.record.tc_number} published for verification.` });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to publish TC." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRevokeTc = async (id: string) => {
    try {
      const res = await websiteApiRequest<{ record: any }>(`/transfer-certificates/${id}/revoke`, {
        method: "PATCH",
        body: { reason: "Revoked from Website Content Hub" },
      });
      setTcRecords((prev) => prev.map((r) => (r.id === id ? res.record : r)));
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to revoke TC." });
    }
  };

  const TABS: Array<{ id: HubTab; label: string; icon: React.ReactNode }> = [
    { id: "faculty", label: "Faculty Directory", icon: <Users className="w-4 h-4" /> },
    { id: "gallery", label: "Photo Gallery", icon: <ImageIcon className="w-4 h-4" /> },
    { id: "videos", label: "Video Gallery", icon: <Video className="w-4 h-4" /> },
    { id: "testimonials", label: "Testimonials", icon: <MessageSquareQuote className="w-4 h-4" /> },
    { id: "achievements", label: "Achievements", icon: <Award className="w-4 h-4" /> },
    { id: "results", label: "Board Toppers", icon: <Sparkles className="w-4 h-4" /> },
    { id: "documents", label: "Documents & Disclosure", icon: <FileCheck2 className="w-4 h-4" /> },
    { id: "reports", label: "Annual Reports", icon: <Calendar className="w-4 h-4" /> },
    { id: "tc", label: "Transfer Certificates", icon: <FileCheck2 className="w-4 h-4" /> },
    { id: "faq", label: "FAQs", icon: <HelpCircle className="w-4 h-4" /> },
    { id: "erp", label: "ERP Sync Status", icon: <Sparkles className="w-4 h-4" /> },
  ];

  const renderSimpleItemEditor = (
    sectionType: WebsiteSectionType,
    label: string,
    defaultEntry: Record<string, any>,
    fields: Array<{ key: string; placeholder: string; kind?: "text" | "textarea" | "image" | "checkbox" }>
  ) => {
    const items = getSectionItems(sectionType);
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{label}</h2>
            <p className="text-xs text-slate-500">
              Empty sections stay automatically hidden on your public website until entries are added.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {sectionType === "faculty" && erpContext.staffProfiles.length > 0 && (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleImportStaffToFaculty}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Import Names & Roles from Staff ({erpContext.staffProfiles.length})
              </button>
            )}
            <button
              type="button"
              disabled={isSaving}
              onClick={() =>
                updateSectionItems(
                  sectionType,
                  [...items, { id: `${sectionType}-${Date.now().toString(36)}`, ...defaultEntry }],
                  label
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Entry
            </button>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="p-10 text-center border-2 border-dashed border-slate-200 rounded-2xl text-sm text-slate-500 bg-slate-50/50">
            No {label.toLowerCase()} added yet. Click &ldquo;Add Entry&rdquo; above to add real school records.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {items.map((item, idx) => (
              <div key={item.id || idx} className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400">#{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateSectionItems(
                        sectionType,
                        items.filter((_, i) => i !== idx),
                        label
                      )
                    }
                    className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                    aria-label="Delete entry"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                {fields.map((f) => {
                  if (f.kind === "textarea") {
                    return (
                      <textarea
                        key={f.key}
                        rows={2}
                        defaultValue={item[f.key] || ""}
                        placeholder={f.placeholder}
                        onBlur={(e) => {
                          if (e.target.value !== (item[f.key] || "")) {
                            const updated = items.map((it, i) => (i === idx ? { ...it, [f.key]: e.target.value } : it));
                            updateSectionItems(sectionType, updated, label);
                          }
                        }}
                        className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                      />
                    );
                  }
                  if (f.kind === "image") {
                    return (
                      <div key={f.key} className="flex items-center gap-2">
                        {item[f.key] && (
                          <img src={item[f.key]} alt={item.title || label} className="w-14 h-11 object-cover rounded border border-slate-200" />
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setPickerCallback(() => (url: string) => {
                              const updated = items.map((it, i) => (i === idx ? { ...it, [f.key]: url } : it));
                              updateSectionItems(sectionType, updated, label);
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50"
                        >
                          <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                          {item[f.key] ? "Change Image" : "Pick from Media Library"}
                        </button>
                      </div>
                    );
                  }
                  if (f.kind === "checkbox") {
                    return (
                      <label key={f.key} className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(item[f.key])}
                          onChange={(e) => {
                            const updated = items.map((it, i) => (i === idx ? { ...it, [f.key]: e.target.checked } : it));
                            updateSectionItems(sectionType, updated, label);
                          }}
                        />
                        {f.placeholder}
                      </label>
                    );
                  }
                  return (
                    <input
                      key={f.key}
                      type="text"
                      defaultValue={item[f.key] || ""}
                      placeholder={f.placeholder}
                      onBlur={(e) => {
                        if (e.target.value !== (item[f.key] || "")) {
                          const updated = items.map((it, i) => (i === idx ? { ...it, [f.key]: e.target.value } : it));
                          updateSectionItems(sectionType, updated, label);
                        }
                      }}
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                    />
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-12">
      <WebsiteHeader
        title="Content Hub & Collections"
        description="Manage faculty profiles, galleries, testimonials, achievements, statutory documents, FAQs, and live ERP integrations."
        website={website}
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

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
              activeTab === t.id
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs">
        {isLoading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading Content Hub...</div>
        ) : activeTab === "faculty" ? (
          renderSimpleItemEditor(
            "faculty",
            "Faculty Directory",
            { title: "Faculty Member Name", role: "PGT / Senior Educator", description: "" },
            [
              { key: "title", placeholder: "Full Name" },
              { key: "role", placeholder: "Designation & Qualification" },
              { key: "description", placeholder: "Subject specialization / experience", kind: "textarea" },
              { key: "imageUrl", placeholder: "Photo", kind: "image" },
            ]
          )
        ) : activeTab === "gallery" ? (
          renderSimpleItemEditor(
            "gallery",
            "Photo Gallery",
            { title: "Campus Event", category: "campus", imageUrl: "", consentConfirmed: false },
            [
              { key: "title", placeholder: "Photo Caption" },
              { key: "category", placeholder: "Category (campus, sports, labs, events)" },
              { key: "imageUrl", placeholder: "Photo", kind: "image" },
              { key: "consentConfirmed", placeholder: "Parental photo consent confirmed for student photos", kind: "checkbox" },
            ]
          )
        ) : activeTab === "videos" ? (
          renderSimpleItemEditor(
            "video_gallery",
            "Video Gallery",
            { title: "Campus Tour", videoUrl: "", category: "Campus", description: "" },
            [
              { key: "title", placeholder: "Video Title" },
              { key: "videoUrl", placeholder: "YouTube or Vimeo URL (https://...)" },
              { key: "category", placeholder: "Category" },
              { key: "description", placeholder: "Short description", kind: "textarea" },
            ]
          )
        ) : activeTab === "testimonials" ? (
          renderSimpleItemEditor(
            "testimonials",
            "Parent Testimonials",
            { author: "Parent Name", role: "Parent", quote: "" },
            [
              { key: "author", placeholder: "Author Name" },
              { key: "role", placeholder: "Relation / Class (e.g. Parent, Class VI)" },
              { key: "quote", placeholder: "Verified quote...", kind: "textarea" },
            ]
          )
        ) : activeTab === "achievements" ? (
          renderSimpleItemEditor(
            "achievements",
            "Achievements & Honours",
            { title: "Achievement Title", description: "", consentConfirmed: false },
            [
              { key: "title", placeholder: "Award or Achievement Title" },
              { key: "description", placeholder: "Verified details", kind: "textarea" },
              { key: "imageUrl", placeholder: "Photo", kind: "image" },
              { key: "consentConfirmed", placeholder: "Parental photo consent confirmed if depicting students", kind: "checkbox" },
            ]
          )
        ) : activeTab === "faq" ? (
          renderSimpleItemEditor(
            "faq",
            "Frequently Asked Questions",
            { question: "New Question?", answer: "" },
            [
              { key: "question", placeholder: "Parent / Visitor Question" },
              { key: "answer", placeholder: "Official Answer", kind: "textarea" },
            ]
          )
        ) : activeTab === "results" ? (
          renderSimpleItemEditor(
            "board_toppers",
            "Meritorious Board Toppers",
            { title: "Student Name", value: "98.4%", role: "Class XII Science", consentConfirmed: false },
            [
              { key: "title", placeholder: "Student Name" },
              { key: "value", placeholder: "Score / Distinction (e.g. 98.4% Aggregate)" },
              { key: "role", placeholder: "Class & Stream / Year" },
              { key: "imageUrl", placeholder: "Photo", kind: "image" },
              { key: "consentConfirmed", placeholder: "Parental photo consent confirmed", kind: "checkbox" },
            ]
          )
        ) : activeTab === "reports" ? (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Academic Year Annual Reports</h2>
              <p className="text-xs text-slate-500">
                Publish year-wise school annual reports with PDF previews and submission reminders.
              </p>
            </div>
            <form onSubmit={handleAddReport} className="grid grid-cols-1 md:grid-cols-6 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <input required value={repTitle} onChange={(e) => setRepTitle(e.target.value)} placeholder="Report Title (e.g. Annual Report 2025-26)" className="md:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white" />
              <input required value={repYear} onChange={(e) => setRepYear(e.target.value)} placeholder="Year (2025-26)" className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white" />
              <input type="date" value={repDeadline} onChange={(e) => setRepDeadline(e.target.value)} title="Target Review / Submission Date" className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white" />
              <div className="flex gap-1.5">
                <input required value={repUrl} onChange={(e) => setRepUrl(e.target.value)} placeholder="PDF URL" className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white" />
                <button type="button" onClick={() => setPickerCallback(() => (url: string) => setRepUrl(url))} className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white hover:bg-slate-100"><ImageIcon className="w-4 h-4 text-blue-600" /></button>
              </div>
              <button type="submit" disabled={isSaving} className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700">Publish Report</button>
            </form>
            <div className="space-y-2">
              {annualReports.map((r) => (
                <div key={r.id} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{r.title}</div>
                    <div className="text-xs text-slate-500">Session: {r.academic_year}{r.submission_deadline ? ` • Target Date: ${r.submission_deadline}` : ""}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <a href={r.file_url} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 text-xs font-semibold text-blue-600 bg-blue-50 rounded-lg">Open PDF</a>
                    <button type="button" onClick={() => websiteApiRequest(`/annual-reports/${r.id}`, { method: "DELETE" }).then(() => setAnnualReports((p) => p.filter((x) => x.id !== r.id)))} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : activeTab === "tc" ? (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Authorized Transfer Certificate Publication</h2>
              <p className="text-xs text-slate-500">
                Public visitors can only verify a certificate by entering exact matching TC Number and Admission Number. Bulk directory browsing is blocked.
              </p>
            </div>
            {erpTcCandidates.length > 0 && (
              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-blue-800">
                  Approved ERP Transfer Certificates Ready to Publish ({erpTcCandidates.length})
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {erpTcCandidates.map((cand) => (
                    <div key={cand.erp_tc_id} className="p-3 rounded-lg bg-white border border-blue-100 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-slate-900">{cand.tc_number} • {cand.student_name}</div>
                        <div className="text-slate-500">Adm No: {cand.admission_number} • Issued: {cand.issue_date}</div>
                      </div>
                      <button type="button" onClick={() => handlePublishTc(cand)} className="px-3 py-1.5 font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700">
                        Authorize Public
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handlePublishTc({
                  tc_number: tcNum,
                  admission_number: tcAdmNum,
                  student_name: tcStudentName,
                  class_left: tcClassLeft || null,
                  issue_date: tcIssueDate,
                  certificate_url: tcUrl || null,
                });
              }}
              className="grid grid-cols-1 md:grid-cols-6 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200"
            >
              <input required value={tcNum} onChange={(e) => setTcNum(e.target.value)} placeholder="TC No. (TC-2026-01)" className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white" />
              <input required value={tcAdmNum} onChange={(e) => setTcAdmNum(e.target.value)} placeholder="Admission No." className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white" />
              <input required value={tcStudentName} onChange={(e) => setTcStudentName(e.target.value)} placeholder="Student Name" className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white" />
              <input value={tcClassLeft} onChange={(e) => setTcClassLeft(e.target.value)} placeholder="Class Left" className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white" />
              <div className="flex gap-1.5">
                <input value={tcUrl} onChange={(e) => setTcUrl(e.target.value)} placeholder="TC PDF URL" className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white" />
                <button type="button" onClick={() => setPickerCallback(() => (url: string) => setTcUrl(url))} className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white hover:bg-slate-100"><ImageIcon className="w-4 h-4 text-blue-600" /></button>
              </div>
              <button type="submit" disabled={isSaving} className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700">Publish TC</button>
            </form>
            <div className="space-y-2">
              {tcRecords.map((rec) => (
                <div key={rec.id} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="font-bold text-sm text-slate-900">{rec.tc_number} — {rec.student_name}</div>
                    <div className="text-slate-500">Adm #: {rec.admission_number} • Issued: {rec.issue_date} • Status: <strong className="capitalize">{rec.status}</strong></div>
                  </div>
                  {rec.status === "published" && (
                    <button type="button" onClick={() => handleRevokeTc(rec.id)} className="px-3 py-1.5 font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100">
                      Revoke Public
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : activeTab === "documents" ? (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Downloads & Mandatory Public Disclosure</h2>
              <p className="text-xs text-slate-500">
                Upload school prospectus, CBSE/ICSE mandatory disclosures, NOCs, and academic calendars.
              </p>
            </div>

            {docsTableMissing && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                Database migration <code className="font-mono">20261204140000_website_multipage_and_collections_upgrade.sql</code> needs to be applied to store centralized documents, or you can add document items directly per page in the Visual Editor.
              </div>
            )}

            <form onSubmit={handleAddDocument} className="grid grid-cols-1 md:grid-cols-6 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <input
                type="text"
                required
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Document Title (e.g. CBSE Mandatory Disclosure 2026)"
                className="md:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
              <select
                value={docCategory}
                onChange={(e) => setDocCategory(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="mandatory_disclosure">Mandatory Disclosure</option>
                <option value="prospectus">Prospectus</option>
                <option value="admission_form">Admission Form</option>
                <option value="calendar">Academic Calendar</option>
                <option value="syllabus">Syllabus / Booklist</option>
                <option value="circular">Circular</option>
                <option value="other">Other</option>
              </select>
              <input
                type="text"
                value={docYear}
                onChange={(e) => setDocYear(e.target.value)}
                placeholder="Session (2026-27)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  required
                  value={docUrl}
                  onChange={(e) => setDocUrl(e.target.value)}
                  placeholder="File URL"
                  className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                />
                <button
                  type="button"
                  onClick={() => setPickerCallback(() => (url: string) => setDocUrl(url))}
                  className="px-2.5 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white hover:bg-slate-100"
                  title="Pick from Media Library"
                >
                  <ImageIcon className="w-4 h-4 text-blue-600" />
                </button>
              </div>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
              >
                <Save className="w-3.5 h-3.5" />
                Save File
              </button>
              <label className="md:col-span-6 flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={docMandatory}
                  onChange={(e) => setDocMandatory(e.target.checked)}
                />
                Show under Mandatory Public Disclosure section (unchecked = Downloads section)
              </label>
            </form>

            <div className="space-y-2.5">
              {documents.map((doc) => (
                <div key={doc.id} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">{doc.title}</span>
                      <span className="px-2 py-0.5 text-[10px] font-semibold uppercase rounded bg-slate-100 text-slate-600">
                        {doc.is_mandatory_disclosure ? "Mandatory Disclosure" : doc.category}
                      </span>
                    </div>
                    {doc.academic_year && <div className="text-xs text-slate-500">Session: {doc.academic_year}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={doc.file_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-600 bg-blue-50 rounded-lg"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Open
                    </a>
                    <button
                      type="button"
                      onClick={() => handleDeleteDocument(doc.id)}
                      className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Safe Public ERP Data Sync</h2>
              <p className="text-xs text-slate-500">
                Only approved non-PII public records (academic sessions, active fee plans, and route coverage) are shared cleanly with public Fee Structure, Transport, and Academic Calendar pages. Student records and personal phone numbers are strictly isolated.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                  <Calendar className="w-4 h-4 text-blue-600" />
                  Academic Sessions ({erpContext.academicCalendar.length})
                </div>
                {erpContext.academicCalendar.map((y) => (
                  <div key={y.id} className="text-xs text-slate-600">
                    {y.label} {y.isCurrent ? "(Active)" : ""}
                  </div>
                ))}
              </div>
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                  <CreditCard className="w-4 h-4 text-emerald-600" />
                  Public Fee Plans ({erpContext.feeSchedules.length})
                </div>
                {erpContext.feeSchedules.map((f) => (
                  <div key={f.id} className="text-xs text-slate-600">
                    {f.name} ({f.className}) — ₹{f.amount.toLocaleString("en-IN")}
                  </div>
                ))}
              </div>
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                  <Bus className="w-4 h-4 text-amber-600" />
                  Bus Routes ({erpContext.transportRoutes.length})
                </div>
                {erpContext.transportRoutes.map((r) => (
                  <div key={r.id} className="text-xs text-slate-600">
                    {r.name}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <MediaPickerModal
        isOpen={Boolean(pickerCallback)}
        onClose={() => setPickerCallback(null)}
        onSelect={(media) => {
          if (pickerCallback) {
            pickerCallback(media.file_url, media.file_name);
          }
          setPickerCallback(null);
        }}
      />
    </div>
  );
}
