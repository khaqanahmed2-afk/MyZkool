import React, { useCallback, useEffect, useState } from "react";
import {
  FileCheck2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Sparkles,
  Upload,
  Plus,
  Trash2,
  Save,
  Download,
  ShieldAlert,
} from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import { MediaPickerModal } from "../../../components/website/MediaPickerModal";
import {
  CBSE_MANDATORY_DOCUMENT_CATEGORIES,
  type CbseChecklistEvaluation,
} from "../../../../packages/shared/src/cbseDisclosureCatalog";
import type { SchoolWebsite } from "../../../types/website";

export default function CbseDisclosurePage() {
  const [website, setWebsite] = useState<SchoolWebsite | null>(null);
  const [disclosure, setDisclosure] = useState<any>({});
  const [documents, setDocuments] = useState<any[]>([]);
  const [checklist, setChecklist] = useState<CbseChecklistEvaluation | null>(null);
  const [templatePreset, setTemplatePreset] = useState<string>("general");
  const [tableMissing, setTableMissing] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isApplyingTemplate, setIsApplyingTemplate] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Document upload/replace modal state
  const [activeDocCategory, setActiveDocCategory] = useState<string | null>(null);
  const [docForm, setDocForm] = useState({
    title: "",
    file_url: "",
    certificate_number: "",
    issuing_authority: "",
    issue_date: "",
    expiry_date: "",
    verification_status: "pending",
    is_published: true,
  });
  const [pickerOpen, setPickerOpen] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [boot, res] = await Promise.all([
        websiteApiRequest<{ website: SchoolWebsite }>("/bootstrap"),
        websiteApiRequest<{
          disclosure: any;
          documents: any[];
          checklist: CbseChecklistEvaluation;
          tableMissing: boolean;
          templatePreset: string;
        }>("/cbse-disclosure"),
      ]);
      setWebsite(boot.website);
      setDisclosure(res.disclosure || {});
      setDocuments(res.documents || []);
      setChecklist(res.checklist || null);
      setTableMissing(Boolean(res.tableMissing));
      setTemplatePreset(res.templatePreset || "general");
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to load CBSE Disclosure." });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateNested = (sectionKey: string, field: string, value: any) => {
    setDisclosure((prev: any) => ({
      ...prev,
      [sectionKey]: {
        ...(prev?.[sectionKey] || {}),
        [field]: value,
      },
    }));
  };

  const handleSaveDisclosure = async (markReviewed = false) => {
    setIsSaving(true);
    setFeedback(null);
    try {
      await websiteApiRequest("/cbse-disclosure", {
        method: "PUT",
        body: {
          academic_year: disclosure.academic_year || "2026-27",
          is_applicable: disclosure.is_applicable !== false,
          general_info: disclosure.general_info || {},
          academics_info: disclosure.academics_info || {},
          staff_info: disclosure.staff_info || {},
          infrastructure_info: disclosure.infrastructure_info || {},
          checklist_applicability: disclosure.checklist_applicability || {},
          is_published: disclosure.is_published !== false,
          mark_reviewed: markReviewed,
        },
      });
      await loadData();
      setFeedback({
        type: "success",
        message: markReviewed
          ? "Disclosure saved and review timestamp updated."
          : "CBSE Mandatory Disclosure details saved.",
      });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to save disclosure." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleApplyCbseTemplate = async () => {
    setIsApplyingTemplate(true);
    setFeedback(null);
    try {
      const res = await websiteApiRequest<{ createdCount: number }>("/cbse-template/apply", {
        method: "POST",
      });
      await loadData();
      setFeedback({
        type: "success",
        message: `CBSE School Website Template applied (${res.createdCount} new standard pages added, existing pages preserved). Publish Live when ready.`,
      });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to apply CBSE template." });
    } finally {
      setIsApplyingTemplate(false);
    }
  };

  const openDocEditor = (catKey: string, catLabel: string) => {
    const existing = documents.find((d) => d.category === catKey);
    setActiveDocCategory(catKey);
    setDocForm({
      title: existing?.title || catLabel,
      file_url: existing?.file_url || "",
      certificate_number: existing?.certificate_number || "",
      issuing_authority: existing?.issuing_authority || "",
      issue_date: existing?.issue_date || "",
      expiry_date: existing?.expiry_date || "",
      verification_status: existing?.verification_status || "pending",
      is_published: existing?.is_published !== false,
    });
  };

  const handleSaveCategoryDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDocCategory || !docForm.file_url.trim()) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const existing = documents.find((d) => d.category === activeDocCategory);
      if (existing) {
        await websiteApiRequest(`/documents/${existing.id}`, {
          method: "PATCH",
          body: {
            ...docForm,
            is_mandatory_disclosure: true,
          },
        });
      } else {
        await websiteApiRequest("/documents", {
          method: "POST",
          body: {
            ...docForm,
            category: activeDocCategory,
            academic_year: disclosure.academic_year || "2026-27",
            is_mandatory_disclosure: true,
          },
        });
      }
      setActiveDocCategory(null);
      await loadData();
      setFeedback({ type: "success", message: "Statutory document updated and checklist recalculated." });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to save statutory document." });
    } finally {
      setIsSaving(false);
    }
  };

  const addResultRow = (key: "class10_results" | "class12_results") => {
    const current = Array.isArray(disclosure?.academics_info?.[key])
      ? [...disclosure.academics_info[key]]
      : [];
    current.push({ year: "2026", registered: "", passed: "", pass_percentage: "" });
    updateNested("academics_info", key, current);
  };

  const gen = disclosure.general_info || {};
  const acad = disclosure.academics_info || {};
  const staff = disclosure.staff_info || {};
  const infra = disclosure.infrastructure_info || {};

  return (
    <div className="space-y-6 pb-14">
      <WebsiteHeader
        title="CBSE Mandatory Public Disclosure"
        description="Manage Appendix IX disclosure details, statutory certificates with expiry tracking, and internal readiness checklist."
        website={website}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {templatePreset !== "cbse" && (
              <button
                type="button"
                disabled={isApplyingTemplate}
                onClick={handleApplyCbseTemplate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
              >
                <Sparkles className="w-4 h-4" />
                {isApplyingTemplate ? "Initializing..." : "Initialize CBSE Website Template"}
              </button>
            )}
            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleSaveDisclosure(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {isSaving ? "Saving..." : "Save & Mark Reviewed"}
            </button>
          </div>
        }
      />

      {tableMissing && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          Pending database migration <code className="font-mono">20261204160000_cbse_disclosure_tc_annual_reports_nav.sql</code> is required to persist centralized CBSE Appendix IX records.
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

      {isLoading ? (
        <div className="p-12 text-center text-sm text-slate-500">Loading CBSE Disclosure Dashboard...</div>
      ) : (
        <>
          {/* Phase 9: Internal CBSE Disclosure Completeness Dashboard */}
          {checklist && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
                    Appendix IX Internal Checklist ({checklist.academicYear})
                  </div>
                  <h2 className="text-xl font-bold text-slate-900 mt-0.5">
                    {checklist.completionPercent}% Complete ({checklist.completedCount} of {checklist.totalApplicable} applicable requirements)
                  </h2>
                  {checklist.lastReviewedAt && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      Last reviewed: {new Date(checklist.lastReviewedAt).toLocaleDateString("en-IN")}
                    </p>
                  )}
                </div>
                <div className="w-full sm:w-56">
                  <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        checklist.completionPercent >= 90 ? "bg-emerald-600" : checklist.completionPercent >= 50 ? "bg-blue-600" : "bg-amber-500"
                      }`}
                      style={{ width: `${checklist.completionPercent}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Missing Items</div>
                  <div className="text-lg font-bold text-slate-900">{checklist.missingCount}</div>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                  <div className="text-rose-700">Expired Certs</div>
                  <div className="text-lg font-bold text-rose-900">{checklist.expiredCount}</div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <div className="text-amber-700">Expiring (&lt;30d)</div>
                  <div className="text-lg font-bold text-amber-900">{checklist.expiringSoonCount}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Unpublished</div>
                  <div className="text-lg font-bold text-slate-900">{checklist.unpublishedCount}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Broken Links</div>
                  <div className="text-lg font-bold text-slate-900">{checklist.brokenLinkCount}</div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0" />
                <span>{checklist.disclaimer}</span>
              </div>
            </div>
          )}

          {/* Part A: General Information */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <h3 className="text-base font-bold text-slate-900">Part A: General Information</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
              {[
                ["School Name", "school_name"],
                ["CBSE Affiliation Number", "affiliation_number"],
                ["CBSE School Code", "school_code"],
                ["Complete Campus Address", "address"],
                ["PIN Code", "pin_code"],
                ["Principal Name", "principal_name"],
                ["Principal Qualification", "principal_qualification"],
                ["Official Email ID", "official_email"],
                ["Official Contact Number", "contact_phone"],
              ].map(([label, key]) => (
                <div key={key}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{label}</label>
                  <input
                    type="text"
                    value={gen[key] || ""}
                    onChange={(e) => updateNested("general_info", key, e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Part B & C: Mandatory Documents & Certificates */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Part B & C: Mandatory Documents & Statutory Certificates</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Part</th>
                    <th className="px-4 py-3">Required Document</th>
                    <th className="px-4 py-3">Status & Expiry</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {CBSE_MANDATORY_DOCUMENT_CATEGORIES.map((cat) => {
                    const doc = documents.find((d) => d.category === cat.key);
                    const chk = checklist?.items.find((i) => i.id === cat.key);
                    return (
                      <tr key={cat.key} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-bold text-xs text-slate-500">Part {cat.part}</td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{cat.label}</div>
                          {doc?.certificate_number && (
                            <div className="text-xs text-slate-500">Cert #: {doc.certificate_number}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold capitalize ${
                              chk?.status === "complete"
                                ? "bg-emerald-50 text-emerald-700"
                                : chk?.status === "expired"
                                ? "bg-rose-50 text-rose-700"
                                : chk?.status === "expiring_soon"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {chk?.status === "expiring_soon" && <AlertTriangle className="w-3 h-3" />}
                            {(chk?.status || "missing").replace(/_/g, " ")}
                          </span>
                          {doc?.expiry_date && <div className="text-slate-400 mt-0.5">Expires: {doc.expiry_date}</div>}
                        </td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          {doc?.file_url && (
                            <a
                              href={doc.file_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-600 bg-blue-50 rounded-lg"
                            >
                              <Download className="w-3.5 h-3.5" />
                              View
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => openDocEditor(cat.key, cat.label)}
                            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            {doc ? "Update" : "Upload"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Part C Board Results */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
            <h3 className="text-base font-bold text-slate-900">Part C: Class X & XII Board Examination Results</h3>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {([
                ["class10_results", "Class X Board Results"],
                ["class12_results", "Class XII Board Results"],
              ] as const).map(([key, title]) => {
                const rows: any[] = Array.isArray(acad[key]) ? acad[key] : [];
                return (
                  <div key={key} className="space-y-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm text-slate-900">{title}</span>
                      <button type="button" onClick={() => addResultRow(key)} className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-600 bg-white border border-slate-200 rounded-lg">
                        <Plus className="w-3.5 h-3.5" /> Add Year
                      </button>
                    </div>
                    {rows.map((r, idx) => (
                      <div key={idx} className="grid grid-cols-5 gap-2 items-center">
                        <input placeholder="Year" value={r.year || ""} onChange={(e) => { const next = [...rows]; next[idx] = { ...r, year: e.target.value }; updateNested("academics_info", key, next); }} className="px-2 py-1.5 text-xs border border-slate-300 rounded bg-white" />
                        <input placeholder="Registered" value={r.registered || ""} onChange={(e) => { const next = [...rows]; next[idx] = { ...r, registered: e.target.value }; updateNested("academics_info", key, next); }} className="px-2 py-1.5 text-xs border border-slate-300 rounded bg-white" />
                        <input placeholder="Passed" value={r.passed || ""} onChange={(e) => { const next = [...rows]; next[idx] = { ...r, passed: e.target.value }; updateNested("academics_info", key, next); }} className="px-2 py-1.5 text-xs border border-slate-300 rounded bg-white" />
                        <input placeholder="Pass %" value={r.pass_percentage || ""} onChange={(e) => { const next = [...rows]; next[idx] = { ...r, pass_percentage: e.target.value }; updateNested("academics_info", key, next); }} className="px-2 py-1.5 text-xs border border-slate-300 rounded bg-white" />
                        <button type="button" onClick={() => updateNested("academics_info", key, rows.filter((_, i) => i !== idx))} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded justify-self-end"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Part D & E: Staff & Infrastructure */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
              <h3 className="text-base font-bold text-slate-900">Part D: Staff (Teaching)</h3>
              <div className="grid grid-cols-2 gap-3 text-sm">
                {[
                  ["Total Teachers", "total_teachers"],
                  ["PGT Count", "pgt_count"],
                  ["TGT Count", "tgt_count"],
                  ["PRT Count", "prt_count"],
                  ["Teacher-Section Ratio", "teacher_section_ratio"],
                  ["Special Educator", "special_educator"],
                  ["Counsellor / Wellness", "counsellor"],
                ].map(([label, key]) => (
                  <div key={key}>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">{label}</label>
                    <input
                      type="text"
                      value={staff[key] ?? ""}
                      onChange={(e) => updateNested("staff_info", key, e.target.value)}
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
              <h3 className="text-base font-bold text-slate-900">Part E: School Infrastructure</h3>
              <div className="grid grid-cols-2 gap-3 text-sm">
                {[
                  ["Campus Area (sq. meters)", "campus_area_sqm"],
                  ["No. of Classrooms", "classrooms_count"],
                  ["Classroom Size (sq. m)", "classrooms_size"],
                  ["Labs Details & Size", "labs_details"],
                  ["Internet Facility (Yes/No)", "internet_facility"],
                  ["Girls Toilets", "girls_toilets"],
                  ["Boys Toilets", "boys_toilets"],
                  ["Inspection Video URL", "inspection_video_url"],
                ].map(([label, key]) => (
                  <div key={key}>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">{label}</label>
                    <input
                      type="text"
                      value={infra[key] ?? ""}
                      onChange={(e) => updateNested("infrastructure_info", key, e.target.value)}
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Statutory Document Modal */}
      {activeDocCategory && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveCategoryDoc} className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Upload / Update Statutory Document</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Document Title *</label>
              <input required value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Document PDF URL *</label>
              <div className="flex gap-2">
                <input required value={docForm.file_url} onChange={(e) => setDocForm({ ...docForm, file_url: e.target.value })} className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                <button type="button" onClick={() => setPickerOpen(true)} className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50">
                  Media Library
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Certificate / Ref Number</label>
                <input value={docForm.certificate_number} onChange={(e) => setDocForm({ ...docForm, certificate_number: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Issuing Authority</label>
                <input value={docForm.issuing_authority} onChange={(e) => setDocForm({ ...docForm, issuing_authority: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Issue Date</label>
                <input type="date" value={docForm.issue_date} onChange={(e) => setDocForm({ ...docForm, issue_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Expiry Date (If Any)</label>
                <input type="date" value={docForm.expiry_date} onChange={(e) => setDocForm({ ...docForm, expiry_date: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={docForm.is_published} onChange={(e) => setDocForm({ ...docForm, is_published: e.target.checked })} />
              Published on public Mandatory Disclosure page
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setActiveDocCategory(null)} className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" disabled={isSaving} className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700">Save Document</button>
            </div>
          </form>
        </div>
      )}

      <MediaPickerModal
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(m) => {
          setDocForm((prev) => ({ ...prev, file_url: m.file_url }));
          setPickerOpen(false);
        }}
      />
    </div>
  );
}
