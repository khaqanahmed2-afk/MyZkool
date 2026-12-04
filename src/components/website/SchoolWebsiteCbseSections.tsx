/**
 * Phase 4 / 8 / 10 / 12 Specialized Renderer Components:
 * Quick Links Grid, Structured CBSE Appendix IX Disclosure Tables (Parts A-E),
 * Privacy-Conscious Transfer Certificate Lookup, Annual Reports Archive,
 * Online Admission Application Form, Timeline / Cards / CTA / Image+Text / Divider.
 */

import React, { useState } from "react";
import {
  ArrowRight,
  Award,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Clock,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  GraduationCap,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { WebsiteSectionBlock } from "../../../packages/shared/src/schemas/website";
import { sanitizeSafeUrl } from "../../../packages/shared/src/schemas/website";
import { CBSE_MANDATORY_DOCUMENT_CATEGORIES } from "../../../packages/shared/src/cbseDisclosureCatalog";
import type { PublicErpContextPayload } from "./SchoolWebsiteExtraSections";

export interface AdmissionApplicationPayload {
  academic_year: string;
  class_grade: string;
  student_name: string;
  date_of_birth: string;
  gender: string;
  parent_name: string;
  phone: string;
  email: string;
  previous_school: string;
  address: string;
  notes: string;
  privacy_consent: boolean;
  website_url_honeypot: string;
}

export interface TcLookupResult {
  found: boolean;
  tc_number?: string;
  student_name?: string;
  class_left?: string | null;
  academic_year?: string | null;
  issue_date?: string;
  status?: "published" | "revoked";
  certificate_url?: string | null;
  revoke_reason?: string | null;
  error?: string;
}

interface CommonProps {
  sec: WebsiteSectionBlock;
  primary: string;
  secondary: string;
  accent: string;
  siteTitle: string;
  isPreviewMode: boolean;
  padClass: string;
  customStyle: React.CSSProperties;
  onCtaClick: (e: React.MouseEvent, url?: string, fallbackSlug?: string) => void;
}

export const QuickLinksGridSection: React.FC<CommonProps> = ({
  sec,
  primary,
  isPreviewMode,
  padClass,
  customStyle,
  onCtaClick,
}) => {
  const s = sec.settings || {};
  const items = s.items || [];
  if (!isPreviewMode && items.length === 0) return null;

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8 bg-slate-50 border-b border-slate-200/70`} style={customStyle}>
      <div className="max-w-7xl mx-auto space-y-6">
        {s.heading && (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900">{s.heading}</h2>
              {s.subheading && <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{s.subheading}</p>}
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {items.map((item: any) => (
            <a
              key={item.id}
              href={sanitizeSafeUrl(item.linkUrl) || "#"}
              onClick={(e) => onCtaClick(e, item.linkUrl)}
              className="group p-5 rounded-2xl bg-white border border-slate-200 hover:border-slate-300 shadow-2xs hover:shadow-md transition-all flex items-start justify-between gap-3"
            >
              <div className="space-y-1">
                {item.badge && (
                  <span
                    className="inline-block px-2 py-0.5 text-[10px] font-bold uppercase rounded-full"
                    style={{ backgroundColor: `${primary}15`, color: primary }}
                  >
                    {item.badge}
                  </span>
                )}
                <h3 className="font-bold text-sm text-slate-900 group-hover:underline">{item.title}</h3>
                {item.description && <p className="text-xs text-slate-500">{item.description}</p>}
              </div>
              <span
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform group-hover:translate-x-0.5"
                style={{ backgroundColor: `${primary}12`, color: primary }}
              >
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </span>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
};

export const MandatoryCbseDisclosureSection: React.FC<
  CommonProps & { cbseDisclosure?: any; documents?: any[]; publicErp?: PublicErpContextPayload }
> = ({ sec, primary, isPreviewMode, padClass, customStyle, cbseDisclosure, documents = [], publicErp }) => {
  const s = sec.settings || {};
  const d = cbseDisclosure || {};
  const gen = d.general_info || {};
  const acad = d.academics_info || {};
  const staff = d.staff_info || {};
  const infra = d.infrastructure_info || {};

  const docRows = CBSE_MANDATORY_DOCUMENT_CATEGORIES.map((cat) => {
    const uploaded = documents.find((doc) => doc.category === cat.key && doc.is_published !== false);
    const manualFallback = (s.items || []).find((i: any) =>
      String(i.category || i.title || "").toLowerCase().includes(cat.key.replace(/_/g, " "))
    );
    const fileUrl = sanitizeSafeUrl(uploaded?.file_url || manualFallback?.fileUrl || manualFallback?.linkUrl);
    return {
      key: cat.key,
      label: uploaded?.title || cat.label,
      part: cat.part,
      fileUrl,
      expiryDate: uploaded?.expiry_date || null,
      certificateNumber: uploaded?.certificate_number || null,
      verified: uploaded?.verification_status === "verified",
    };
  });

  const extraDocs = documents
    .filter((doc) => doc.is_mandatory_disclosure && doc.is_published !== false)
    .filter((doc) => !CBSE_MANDATORY_DOCUMENT_CATEGORIES.some((c) => c.key === doc.category));

  const hasPartA = Boolean(gen.school_name || gen.affiliation_number || gen.school_code);
  const hasAnyDoc = docRows.some((r) => Boolean(r.fileUrl)) || extraDocs.length > 0 || (s.items || []).length > 0;
  const hasPartD = Boolean(staff.total_teachers !== undefined || staff.principal_details);
  const hasPartE = Boolean(infra.campus_area_sqm || infra.classrooms_count !== undefined);

  if (!isPreviewMode && !hasPartA && !hasAnyDoc && !hasPartD && !hasPartE) return null;

  return (
    <section id="mandatory-disclosure" className={`${padClass} px-4 sm:px-6 lg:px-8 bg-white`} style={customStyle}>
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="space-y-2 border-b border-slate-200 pb-4">
          <span
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold"
            style={{ backgroundColor: `${primary}15`, color: primary }}
          >
            <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
            Appendix IX Mandatory Public Disclosure
          </span>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            {s.heading || "Mandatory Public Disclosure"}
          </h2>
          {s.subheading && <p className="text-sm text-slate-600">{s.subheading}</p>}
        </div>

        {/* Part A: General Information */}
        {hasPartA && (
          <div className="rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="bg-slate-50 px-5 py-3 border-b border-slate-200 font-bold text-sm text-slate-900">
              A. General Information
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <tbody className="divide-y divide-slate-100">
                  {[
                    ["Name of the School", gen.school_name],
                    ["Affiliation No. (If Applicable)", gen.affiliation_number],
                    ["School Code (If Applicable)", gen.school_code],
                    ["Complete Address with PIN Code", [gen.address, gen.pin_code].filter(Boolean).join(" - ")],
                    ["Principal Name & Qualification", [gen.principal_name, gen.principal_qualification].filter(Boolean).join(" • ")],
                    ["School Official Email ID", gen.official_email],
                    ["Contact Details (Landline / Mobile)", gen.contact_phone],
                  ]
                    .filter(([, val]) => Boolean(val))
                    .map(([label, val], idx) => (
                      <tr key={idx} className="hover:bg-slate-50/60">
                        <th className="px-5 py-3 font-semibold text-slate-700 w-1/3">{label}</th>
                        <td className="px-5 py-3 text-slate-900">{val}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Part B & C: Documents & Certificates */}
        {(hasAnyDoc || isPreviewMode) && (
          <div className="rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="bg-slate-50 px-5 py-3 border-b border-slate-200 font-bold text-sm text-slate-900">
              B & C. Statutory Documents, Certificates & Academic Disclosures
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50/70 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Part</th>
                    <th className="px-5 py-3 font-semibold">Document / Certificate</th>
                    <th className="px-5 py-3 font-semibold">Ref / Validity</th>
                    <th className="px-5 py-3 font-semibold text-right">Document Link</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {docRows
                    .filter((row) => row.fileUrl || isPreviewMode)
                    .map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3 text-xs font-bold text-slate-500">Part {row.part}</td>
                        <td className="px-5 py-3 font-medium text-slate-900">{row.label}</td>
                        <td className="px-5 py-3 text-xs text-slate-500">
                          {row.certificateNumber ? `No: ${row.certificateNumber}` : ""}
                          {row.expiryDate ? ` (Valid till ${row.expiryDate})` : ""}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {row.fileUrl ? (
                            <a
                              href={row.fileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold text-white"
                              style={{ backgroundColor: primary }}
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                              View PDF
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400">Upload in CBSE Disclosure</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  {extraDocs.map((doc) => (
                    <tr key={doc.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3 text-xs font-bold text-slate-500">Disclosure</td>
                      <td className="px-5 py-3 font-medium text-slate-900">{doc.title}</td>
                      <td className="px-5 py-3 text-xs text-slate-500">{doc.academic_year || ""}</td>
                      <td className="px-5 py-3 text-right">
                        <a
                          href={sanitizeSafeUrl(doc.file_url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold text-white"
                          style={{ backgroundColor: primary }}
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          View PDF
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Board Results (Part C) */}
        {(Array.isArray(acad.class10_results) && acad.class10_results.length > 0) ||
        (Array.isArray(acad.class12_results) && acad.class12_results.length > 0) ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {[
              { title: "Class X Board Results", rows: acad.class10_results || [] },
              { title: "Class XII Board Results", rows: acad.class12_results || [] },
            ]
              .filter((grp) => grp.rows.length > 0)
              .map((grp) => (
                <div key={grp.title} className="rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                  <div className="bg-slate-50 px-5 py-3 border-b border-slate-200 font-bold text-sm text-slate-900">
                    {grp.title}
                  </div>
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50/70 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Year</th>
                        <th className="px-4 py-2.5">Registered</th>
                        <th className="px-4 py-2.5">Passed</th>
                        <th className="px-4 py-2.5 text-right">Pass %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {grp.rows.map((r: any, idx: number) => (
                        <tr key={idx}>
                          <td className="px-4 py-2.5 font-semibold text-slate-900">{r.year}</td>
                          <td className="px-4 py-2.5 text-slate-600">{r.registered}</td>
                          <td className="px-4 py-2.5 text-slate-600">{r.passed}</td>
                          <td className="px-4 py-2.5 text-right font-bold" style={{ color: primary }}>
                            {r.pass_percentage}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
          </div>
        ) : null}

        {/* Part D & E Summaries */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {hasPartD && (
            <div className="rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="bg-slate-50 px-5 py-3 border-b border-slate-200 font-bold text-sm text-slate-900">
                D. Staff (Teaching)
              </div>
              <table className="w-full text-sm text-left">
                <tbody className="divide-y divide-slate-100">
                  {[
                    ["Principal", staff.principal_details || gen.principal_name],
                    ["Total Number of Teachers", staff.total_teachers],
                    ["PGT Teachers", staff.pgt_count],
                    ["TGT Teachers", staff.tgt_count],
                    ["PRT Teachers", staff.prt_count],
                    ["Teacher-Section Ratio", staff.teacher_section_ratio],
                    ["Special Educator", staff.special_educator],
                    ["Counsellor & Wellness Teacher", staff.counsellor],
                  ]
                    .filter(([, v]) => v !== undefined && v !== null && String(v) !== "")
                    .map(([k, v], idx) => (
                      <tr key={idx}>
                        <th className="px-5 py-2.5 font-semibold text-slate-700 w-1/2">{k}</th>
                        <td className="px-5 py-2.5 text-slate-900">{String(v)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}

          {hasPartE && (
            <div className="rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="bg-slate-50 px-5 py-3 border-b border-slate-200 font-bold text-sm text-slate-900">
                E. School Infrastructure
              </div>
              <table className="w-full text-sm text-left">
                <tbody className="divide-y divide-slate-100">
                  {[
                    ["Total Campus Area (in Sq. Mtrs)", infra.campus_area_sqm],
                    ["No. & Size of Classrooms", infra.classrooms_count ? `${infra.classrooms_count} (${infra.classrooms_size || "Standard"})` : ""],
                    ["Laboratories (incl. Computer Lab)", infra.labs_details],
                    ["Internet Facility", infra.internet_facility],
                    ["No. of Girls Toilets", infra.girls_toilets],
                    ["No. of Boys Toilets", infra.boys_toilets],
                  ]
                    .filter(([, v]) => v !== undefined && v !== null && String(v) !== "")
                    .map(([k, v], idx) => (
                      <tr key={idx}>
                        <th className="px-5 py-2.5 font-semibold text-slate-700 w-1/2">{k}</th>
                        <td className="px-5 py-2.5 text-slate-900">{String(v)}</td>
                      </tr>
                    ))}
                  {infra.inspection_video_url && sanitizeSafeUrl(infra.inspection_video_url) && (
                    <tr>
                      <th className="px-5 py-2.5 font-semibold text-slate-700">School Inspection Video</th>
                      <td className="px-5 py-2.5">
                        <a
                          href={sanitizeSafeUrl(infra.inspection_video_url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold hover:underline"
                          style={{ color: primary }}
                        >
                          Watch Campus Video
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {(publicErp?.feeSchedules?.length || 0) > 0 && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center justify-between gap-2">
            <span>Public Fee Schedule & Academic Calendar records are linked cleanly with MyZkool ERP.</span>
          </div>
        )}
      </div>
    </section>
  );
};

export const TransferCertificateLookupSection: React.FC<
  CommonProps & { onLookupTc?: (tcNumber: string, admissionNumber: string) => Promise<TcLookupResult> }
> = ({ sec, primary, isPreviewMode, padClass, customStyle, onLookupTc }) => {
  const s = sec.settings || {};
  const [tcNumber, setTcNumber] = useState("");
  const [admissionNumber, setAdmissionNumber] = useState("");
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<TcLookupResult | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPreviewMode) {
      setResult({ found: false, error: "Preview mode: Live visitors verify TCs against published certificates." });
      return;
    }
    if (!onLookupTc) return;
    setSearching(true);
    setResult(null);
    try {
      const res = await onLookupTc(tcNumber.trim(), admissionNumber.trim());
      setResult(res);
    } finally {
      setSearching(false);
    }
  };

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8 bg-slate-50/70`} style={customStyle}>
      <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Exact-Match Verification (Student Privacy Protected)
          </div>
          <h2 className="text-2xl font-bold text-slate-900">
            {s.heading || "Transfer Certificate Verification"}
          </h2>
          {s.subheading && <p className="text-sm text-slate-600">{s.subheading}</p>}
        </div>

        <form onSubmit={handleSearch} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label htmlFor={`${sec.id}-tc`} className="block text-xs font-semibold text-slate-700 mb-1">
              TC Number *
            </label>
            <input
              id={`${sec.id}-tc`}
              required
              value={tcNumber}
              onChange={(e) => setTcNumber(e.target.value)}
              placeholder="e.g. TC-2026-0014"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label htmlFor={`${sec.id}-adm`} className="block text-xs font-semibold text-slate-700 mb-1">
              Admission Number *
            </label>
            <input
              id={`${sec.id}-adm`}
              required
              value={admissionNumber}
              onChange={(e) => setAdmissionNumber(e.target.value)}
              placeholder="e.g. ADM-1024"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold text-white disabled:opacity-60"
            style={{ backgroundColor: primary }}
          >
            <Search className="w-4 h-4" aria-hidden="true" />
            {searching ? "Checking..." : s.ctaText || "Verify TC"}
          </button>
        </form>

        {result && (
          <div
            className={`p-4 rounded-xl border ${
              result.found && result.status === "published"
                ? "bg-emerald-50 border-emerald-200 text-emerald-950"
                : "bg-amber-50 border-amber-200 text-amber-950"
            }`}
          >
            {result.found ? (
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>
                    {result.status === "revoked"
                      ? `Certificate ${result.tc_number} — REVOKED`
                      : `Verified Transfer Certificate: ${result.tc_number}`}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500">Student:</span> <strong>{result.student_name}</strong>
                  </div>
                  {result.class_left && (
                    <div>
                      <span className="text-slate-500">Class Left:</span> <strong>{result.class_left}</strong>
                    </div>
                  )}
                  <div>
                    <span className="text-slate-500">Issue Date:</span> <strong>{result.issue_date}</strong>
                  </div>
                </div>
                {result.status === "revoked" && result.revoke_reason && (
                  <p className="text-xs text-rose-700 font-medium">Reason: {result.revoke_reason}</p>
                )}
                {result.status === "published" && result.certificate_url && (
                  <a
                    href={sanitizeSafeUrl(result.certificate_url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white mt-1"
                    style={{ backgroundColor: primary }}
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Signed Copy
                  </a>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{result.error}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

export const AnnualReportsArchiveSection: React.FC<CommonProps & { annualReports?: any[] }> = ({
  sec,
  primary,
  isPreviewMode,
  padClass,
  customStyle,
  annualReports = [],
}) => {
  const s = sec.settings || {};
  const list = [
    ...annualReports
      .filter((r) => r.is_published !== false)
      .map((r) => ({
        id: r.id,
        title: r.title,
        year: r.academic_year,
        description: r.description || "",
        fileUrl: sanitizeSafeUrl(r.file_url),
        publishedAt: r.published_at || "",
      })),
    ...(s.items || []).map((it: any) => ({
      id: it.id,
      title: it.title || "Annual Report",
      year: it.dateLabel || "",
      description: it.description || "",
      fileUrl: sanitizeSafeUrl(it.fileUrl || it.linkUrl),
      publishedAt: "",
    })),
  ].filter((r) => r.fileUrl || isPreviewMode);

  if (!isPreviewMode && list.length === 0) return null;

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8`} style={customStyle}>
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            {s.heading || "Annual School Reports"}
          </h2>
          {s.subheading && <p className="text-sm text-slate-600">{s.subheading}</p>}
        </div>
        {list.length === 0 ? (
          <div className="text-center py-8 px-4 border-2 border-dashed border-slate-200 rounded-2xl text-sm text-slate-500">
            Upload year-wise Annual Reports in Website Content Hub → Annual Reports.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {list.map((rep) => (
              <article key={rep.id} className="p-5 bg-white rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  {rep.year && (
                    <span className="text-[11px] font-bold uppercase tracking-wide" style={{ color: primary }}>
                      Academic Year {rep.year}
                    </span>
                  )}
                  <h3 className="font-bold text-sm text-slate-900 truncate">{rep.title}</h3>
                  {rep.description && <p className="text-xs text-slate-600 line-clamp-2">{rep.description}</p>}
                </div>
                {rep.fileUrl && (
                  <a
                    href={rep.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white shrink-0"
                    style={{ backgroundColor: primary }}
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Report PDF
                  </a>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export const OnlineAdmissionApplicationSection: React.FC<
  CommonProps & {
    publicErp?: PublicErpContextPayload;
    onSubmitAdmissionApplication?: (
      payload: AdmissionApplicationPayload
    ) => Promise<{ success: boolean; referenceNo?: string; error?: string }>;
  }
> = ({ sec, primary, isPreviewMode, padClass, customStyle, publicErp, onSubmitAdmissionApplication }) => {
  const s = sec.settings || {};
  const sessions = publicErp?.academicCalendar || [];
  const [academicYear, setAcademicYear] = useState(
    sessions.find((y) => y.isCurrent)?.label || sessions[0]?.label || "2026-27"
  );
  const [classGrade, setClassGrade] = useState("Class I");
  const [studentName, setStudentName] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("Prefer not to say");
  const [parentName, setParentName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [prevSchool, setPrevSchool] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [consent, setConsent] = useState(true);
  const [honeypot, setHoneypot] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; text: string; refNo?: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPreviewMode || !onSubmitAdmissionApplication) {
      setStatus({ type: "success", text: "Preview check passed! Live visitors receive an application reference ID." });
      return;
    }
    setSubmitting(true);
    setStatus(null);
    try {
      const res = await onSubmitAdmissionApplication({
        academic_year: academicYear,
        class_grade: classGrade,
        student_name: studentName.trim(),
        date_of_birth: dob,
        gender,
        parent_name: parentName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        previous_school: prevSchool.trim(),
        address: address.trim(),
        notes: notes.trim(),
        privacy_consent: consent,
        website_url_honeypot: honeypot,
      });
      if (res.success) {
        setStatus({
          type: "success",
          text: "Your admission application has been submitted successfully.",
          refNo: res.referenceNo,
        });
        setStudentName("");
        setParentName("");
        setPhone("");
        setEmail("");
        setNotes("");
      } else {
        setStatus({ type: "error", text: res.error || "Unable to submit application." });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8 bg-slate-50/70`} style={customStyle}>
      <div className="max-w-4xl mx-auto bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-sm">
        <div className="space-y-1.5 mb-6">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            {s.heading || "Online Admission Application"}
          </h2>
          {s.subheading && <p className="text-sm text-slate-600">{s.subheading}</p>}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input type="text" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" aria-hidden="true" />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${sec.id}-yr`} className="block text-xs font-semibold text-slate-700 mb-1">Academic Session *</label>
              <input id={`${sec.id}-yr`} required value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label htmlFor={`${sec.id}-cls`} className="block text-xs font-semibold text-slate-700 mb-1">Applying for Class *</label>
              <select id={`${sec.id}-cls`} value={classGrade} onChange={(e) => setClassGrade(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 bg-white">
                {["Nursery", "LKG", "UKG", "Class I", "Class II", "Class III", "Class IV", "Class V", "Class VI", "Class VII", "Class VIII", "Class IX", "Class XI (Science)", "Class XI (Commerce)", "Class XI (Humanities)"].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-1">
              <label htmlFor={`${sec.id}-sname`} className="block text-xs font-semibold text-slate-700 mb-1">Student Full Name *</label>
              <input id={`${sec.id}-sname`} required value={studentName} onChange={(e) => setStudentName(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label htmlFor={`${sec.id}-dob`} className="block text-xs font-semibold text-slate-700 mb-1">Date of Birth</label>
              <input id={`${sec.id}-dob`} type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label htmlFor={`${sec.id}-gen`} className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
              <select id={`${sec.id}-gen`} value={gender} onChange={(e) => setGender(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 bg-white">
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
                <option value="Prefer not to say">Prefer not to say</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor={`${sec.id}-pname`} className="block text-xs font-semibold text-slate-700 mb-1">Parent / Guardian Name *</label>
              <input id={`${sec.id}-pname`} required value={parentName} onChange={(e) => setParentName(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label htmlFor={`${sec.id}-phone`} className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number *</label>
              <input id={`${sec.id}-phone`} type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label htmlFor={`${sec.id}-email`} className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
              <input id={`${sec.id}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${sec.id}-prev`} className="block text-xs font-semibold text-slate-700 mb-1">Previous School (If Applicable)</label>
              <input id={`${sec.id}-prev`} value={prevSchool} onChange={(e) => setPrevSchool(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label htmlFor={`${sec.id}-addr`} className="block text-xs font-semibold text-slate-700 mb-1">Residential Area / City</label>
              <input id={`${sec.id}-addr`} value={address} onChange={(e) => setAddress(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300" />
            </div>
          </div>

          <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer">
            <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
            <span>I confirm the above details are accurate and consent to the admissions office contacting us regarding this application.</span>
          </label>

          {status && (
            <div className={`p-4 rounded-xl border text-sm ${status.type === "success" ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-rose-50 border-rose-200 text-rose-900"}`}>
              <div className="flex items-center gap-2 font-semibold">
                {status.type === "success" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                <span>{status.text}</span>
              </div>
              {status.refNo && (
                <div className="mt-1.5 text-xs">
                  Application Reference Number: <strong className="font-mono text-sm">{status.refNo}</strong>
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold text-white shadow-sm disabled:opacity-60"
            style={{ backgroundColor: primary }}
          >
            {submitting ? "Submitting Application..." : s.ctaText || "Submit Application"}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </section>
  );
};

export const GenericPhase4Section: React.FC<CommonProps & { cbseDisclosure?: any }> = (props) => {
  const { sec, primary, secondary, isPreviewMode, padClass, customStyle, onCtaClick, cbseDisclosure } = props;
  const s = sec.settings || {};
  const items = s.items || [];
  const [carouselIdx, setCarouselIdx] = useState(0);

  if (sec.type === "divider_spacer") {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4" style={customStyle}>
        <hr className="border-slate-200" />
      </div>
    );
  }

  if (sec.type === "admission_cta_banner" || sec.type === "custom_cta") {
    if (!isPreviewMode && !s.heading && !s.ctaText) return null;
    return (
      <section className={`${padClass} px-4 sm:px-6 lg:px-8`} style={customStyle}>
        <div
          className="max-w-6xl mx-auto rounded-3xl p-8 sm:p-12 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-lg"
          style={{ background: s.backgroundColor || `linear-gradient(120deg, ${secondary} 0%, ${primary} 100%)` }}
        >
          <div className="space-y-2 max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white">{s.heading || sec.label}</h2>
            {s.subheading && <p className="text-sm sm:text-base text-white/85">{s.subheading}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {s.ctaText && (
              <a
                href={s.ctaUrl || "#enquiry"}
                onClick={(e) => onCtaClick(e, s.ctaUrl || "#enquiry", "admissions")}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-semibold text-sm bg-white text-slate-900 hover:bg-slate-100"
              >
                {s.ctaText}
                <ArrowRight className="w-4 h-4" />
              </a>
            )}
            {s.secondaryCtaText && (
              <a
                href={s.secondaryCtaUrl || "/contact"}
                onClick={(e) => onCtaClick(e, s.secondaryCtaUrl || "/contact")}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-semibold text-sm border border-white/40 text-white hover:bg-white/10"
              >
                {s.secondaryCtaText}
              </a>
            )}
          </div>
        </div>
      </section>
    );
  }

  if (sec.type === "image_with_text") {
    const img = sanitizeSafeUrl(s.imageUrl);
    if (!isPreviewMode && !img && !s.description) return null;
    return (
      <section className={`${padClass} px-4 sm:px-6 lg:px-8`} style={customStyle}>
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6 space-y-3">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">{s.heading}</h2>
            {s.subheading && <p className="text-sm font-medium text-slate-500">{s.subheading}</p>}
            {s.description && <p className="text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line">{s.description}</p>}
          </div>
          {img && (
            <div className="lg:col-span-6">
              <img src={img} alt={s.heading || "Campus visual"} loading="lazy" className="w-full h-72 sm:h-80 object-cover rounded-2xl border border-slate-200 shadow-sm" />
            </div>
          )}
        </div>
      </section>
    );
  }

  if (sec.type === "image_carousel") {
    const validImgs = items.filter((i: any) => sanitizeSafeUrl(i.imageUrl));
    if (!isPreviewMode && validImgs.length === 0) return null;
    const active = validImgs[carouselIdx % Math.max(1, validImgs.length)];
    return (
      <section className={`${padClass} px-4 sm:px-6 lg:px-8 bg-slate-50`} style={customStyle}>
        <div className="max-w-6xl mx-auto space-y-5">
          {s.heading && <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 text-center">{s.heading}</h2>}
          {validImgs.length === 0 ? (
            <div className="text-center py-8 border-2 border-dashed border-slate-200 rounded-2xl text-sm text-slate-500">
              Add carousel images in the Section Inspector.
            </div>
          ) : (
            <div className="relative rounded-2xl overflow-hidden bg-slate-900 aspect-[16/7] min-h-[260px]">
              <img src={sanitizeSafeUrl(active.imageUrl)} alt={active.title || "Carousel"} loading="lazy" className="w-full h-full object-cover" />
              {active.title && (
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-5 text-white">
                  <div className="font-bold">{active.title}</div>
                  {active.description && <div className="text-xs text-white/80">{active.description}</div>}
                </div>
              )}
              {validImgs.length > 1 && (
                <div className="absolute right-4 bottom-4 flex gap-2">
                  <button type="button" aria-label="Previous slide" onClick={() => setCarouselIdx((i) => (i - 1 + validImgs.length) % validImgs.length)} className="p-2 rounded-full bg-black/50 text-white hover:bg-black/70">
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button type="button" aria-label="Next slide" onClick={() => setCarouselIdx((i) => (i + 1) % validImgs.length)} className="p-2 rounded-full bg-black/50 text-white hover:bg-black/70">
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  // Academic results falls back seamlessly to CBSE Disclosure verified results if items empty
  const fallbackResultItems =
    sec.type === "academic_results" && items.length === 0 && cbseDisclosure?.academics_info?.class10_results
      ? [
          ...(cbseDisclosure.academics_info.class10_results || []).map((r: any, idx: number) => ({
            id: `res10-${idx}`,
            title: `Class X (${r.year})`,
            value: `${r.pass_percentage}% Pass`,
            description: `${r.passed || 0} passed out of ${r.registered || 0} registered students.`,
          })),
          ...(cbseDisclosure.academics_info.class12_results || []).map((r: any, idx: number) => ({
            id: `res12-${idx}`,
            title: `Class XII (${r.year})`,
            value: `${r.pass_percentage}% Pass`,
            description: `${r.passed || 0} passed out of ${r.registered || 0} registered students.`,
          })),
        ]
      : items;

  if (!isPreviewMode && fallbackResultItems.length === 0 && !s.description) return null;

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8`} style={customStyle}>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="max-w-3xl space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">{s.heading || sec.label}</h2>
          {s.subheading && <p className="text-sm sm:text-base text-slate-600">{s.subheading}</p>}
          {s.description && <p className="text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line">{s.description}</p>}
        </div>

        {fallbackResultItems.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {fallbackResultItems.map((item: any, idx: number) => {
              const img = sanitizeSafeUrl(item.imageUrl);
              return (
                <article key={item.id || idx} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs flex flex-col">
                  {img && <img src={img} alt={item.title || sec.label} loading="lazy" className="w-full h-44 object-cover" />}
                  <div className="p-5 space-y-1.5 flex-1">
                    {item.value && (
                      <div className="text-lg font-extrabold" style={{ color: primary }}>
                        {item.value}
                      </div>
                    )}
                    {item.badge && (
                      <span className="inline-block px-2 py-0.5 text-[10px] font-bold uppercase rounded bg-slate-100 text-slate-600">
                        {item.badge}
                      </span>
                    )}
                    {item.title && <h3 className="font-bold text-base text-slate-900">{item.title}</h3>}
                    {(item.role || item.subtitle) && (
                      <p className="text-xs font-semibold" style={{ color: primary }}>{item.role || item.subtitle}</p>
                    )}
                    {item.description && (
                      <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">{item.description}</p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
