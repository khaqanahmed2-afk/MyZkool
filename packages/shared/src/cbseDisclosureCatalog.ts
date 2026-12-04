/**
 * Official CBSE Mandatory Public Disclosure (Appendix IX / Circular 01/2026) Schema & Checklist Engine.
 * Designed as versioned, configurable metadata so future CBSE SARAS updates are additive.
 */

export const CBSE_APPENDIX_IX_SCHEMA_VERSION = "2026.1";

export interface CbseMandatoryDocCategory {
  key: string;
  label: string;
  part: "B" | "C";
  requiredByDefault: boolean;
  canMarkNotApplicable: boolean;
  description: string;
}

export const CBSE_MANDATORY_DOCUMENT_CATEGORIES: CbseMandatoryDocCategory[] = [
  {
    key: "affiliation_letter",
    label: "Copies of Affiliation / Upgradation Letter & Recent Extension",
    part: "B",
    requiredByDefault: true,
    canMarkNotApplicable: false,
    description: "Official CBSE affiliation / upgradation / extension letter.",
  },
  {
    key: "society_registration",
    label: "Trust / Society / Company Registration & Renewal Certificate",
    part: "B",
    requiredByDefault: true,
    canMarkNotApplicable: false,
    description: "Registration certificate of the sponsoring Trust, Society, or Section 8 Company.",
  },
  {
    key: "noc_state",
    label: "No Objection Certificate (NOC) from State Govt. / UT",
    part: "B",
    requiredByDefault: true,
    canMarkNotApplicable: true,
    description: "State Government / UT Education Department NOC where applicable.",
  },
  {
    key: "rte_recognition",
    label: "Recognition Certificate under RTE Act, 2009 & Renewal",
    part: "B",
    requiredByDefault: true,
    canMarkNotApplicable: false,
    description: "Valid RTE Recognition Certificate issued by the Competent Authority.",
  },
  {
    key: "building_safety",
    label: "Valid Building Safety Certificate (National Building Code)",
    part: "B",
    requiredByDefault: true,
    canMarkNotApplicable: false,
    description: "Structural / Building Safety certificate with expiry tracking.",
  },
  {
    key: "fire_safety",
    label: "Valid Fire Safety Certificate",
    part: "B",
    requiredByDefault: true,
    canMarkNotApplicable: false,
    description: "Valid Fire Safety NOC issued by Competent Local Fire Authority.",
  },
  {
    key: "deo_self_certification",
    label: "DEO Certificate or Self-Certification Proforma",
    part: "B",
    requiredByDefault: true,
    canMarkNotApplicable: false,
    description: "DEO Certificate or signed Self-Certification submitted for affiliation.",
  },
  {
    key: "water_health_sanitation",
    label: "Valid Water, Health & Sanitation Certificates",
    part: "B",
    requiredByDefault: true,
    canMarkNotApplicable: false,
    description: "Safe drinking water and sanitary condition certificates.",
  },
  {
    key: "fee_structure_pdf",
    label: "Fee Structure of the School (Current Session)",
    part: "C",
    requiredByDefault: true,
    canMarkNotApplicable: false,
    description: "Approved public fee schedule PDF for the active academic session.",
  },
  {
    key: "academic_calendar_pdf",
    label: "Annual Academic Calendar",
    part: "C",
    requiredByDefault: true,
    canMarkNotApplicable: false,
    description: "Session academic calendar showing holidays, exams, and terms.",
  },
  {
    key: "smc_list",
    label: "School Management Committee (SMC) List",
    part: "C",
    requiredByDefault: true,
    canMarkNotApplicable: false,
    description: "Official list of School Management Committee members.",
  },
  {
    key: "pta_list",
    label: "Parent-Teacher Association (PTA) Members List",
    part: "C",
    requiredByDefault: true,
    canMarkNotApplicable: false,
    description: "Current session PTA members register.",
  },
];

export interface CbseChecklistItemResult {
  id: string;
  part: "A" | "B" | "C" | "D" | "E";
  label: string;
  applicable: boolean;
  status: "complete" | "missing" | "expired" | "expiring_soon" | "unpublished" | "broken_link";
  detail?: string;
  expiryDate?: string | null;
}

export interface CbseChecklistEvaluation {
  schemaVersion: string;
  academicYear: string;
  lastReviewedAt: string | null;
  totalApplicable: number;
  completedCount: number;
  completionPercent: number;
  missingCount: number;
  expiredCount: number;
  expiringSoonCount: number;
  unpublishedCount: number;
  brokenLinkCount: number;
  items: CbseChecklistItemResult[];
  disclaimer: string;
}

function isValidHttpOrRelativeUrl(url: unknown): boolean {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Evaluates completion, expiry, publication, and link integrity for CBSE Appendix IX requirements
 * without fabricating missing values or claiming official regulatory certification.
 */
export function evaluateCbseDisclosureChecklist(params: {
  disclosure: any;
  documents: any[];
  hasPublicFeeStructure?: boolean;
  hasPublicAcademicCalendar?: boolean;
  nowMs?: number;
}): CbseChecklistEvaluation {
  const nowMs = params.nowMs ?? Date.now();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const d = params.disclosure || {};
  const applicability: Record<string, boolean> = d.checklist_applicability || {};
  const general = d.general_info || {};
  const academics = d.academics_info || {};
  const staff = d.staff_info || {};
  const infra = d.infrastructure_info || {};
  const docs = Array.isArray(params.documents) ? params.documents : [];

  const items: CbseChecklistItemResult[] = [];

  // Part A: General Information
  const partAFields: Array<[string, string, unknown]> = [
    ["a_school_name", "School Name", general.school_name],
    ["a_affiliation_no", "CBSE Affiliation Number", general.affiliation_number],
    ["a_school_code", "CBSE School Code", general.school_code],
    ["a_address", "Complete Address & PIN Code", general.address && general.pin_code],
    ["a_principal", "Principal Name & Qualification", general.principal_name && general.principal_qualification],
    ["a_contact", "Official Email & Contact Number", general.official_email && general.contact_phone],
  ];
  for (const [id, label, val] of partAFields) {
    items.push({
      id,
      part: "A",
      label,
      applicable: applicability[id] !== false,
      status: val && String(val).trim() ? "complete" : "missing",
    });
  }

  // Part B & C Documents
  for (const cat of CBSE_MANDATORY_DOCUMENT_CATEGORIES) {
    const isApplicable = cat.canMarkNotApplicable ? applicability[cat.key] !== false : true;
    const matched = docs.find((doc) => doc.category === cat.key);

    // Special ERP fallback for Fee Structure & Academic Calendar PDFs
    if (!matched && cat.key === "fee_structure_pdf" && params.hasPublicFeeStructure) {
      items.push({
        id: cat.key,
        part: cat.part,
        label: cat.label,
        applicable: isApplicable,
        status: "complete",
        detail: "Synced from published Fee Structure",
      });
      continue;
    }
    if (!matched && cat.key === "academic_calendar_pdf" && params.hasPublicAcademicCalendar) {
      items.push({
        id: cat.key,
        part: cat.part,
        label: cat.label,
        applicable: isApplicable,
        status: "complete",
        detail: "Synced from published Academic Calendar",
      });
      continue;
    }

    if (!matched) {
      items.push({ id: cat.key, part: cat.part, label: cat.label, applicable: isApplicable, status: "missing" });
      continue;
    }

    if (!isValidHttpOrRelativeUrl(matched.file_url)) {
      items.push({
        id: cat.key,
        part: cat.part,
        label: cat.label,
        applicable: isApplicable,
        status: "broken_link",
        detail: "Invalid or empty file URL",
      });
      continue;
    }

    if (matched.is_published === false) {
      items.push({
        id: cat.key,
        part: cat.part,
        label: cat.label,
        applicable: isApplicable,
        status: "unpublished",
      });
      continue;
    }

    if (matched.expiry_date) {
      const expMs = new Date(matched.expiry_date).getTime();
      if (!Number.isNaN(expMs)) {
        if (expMs < nowMs) {
          items.push({
            id: cat.key,
            part: cat.part,
            label: cat.label,
            applicable: isApplicable,
            status: "expired",
            expiryDate: matched.expiry_date,
          });
          continue;
        }
        if (expMs - nowMs <= thirtyDaysMs) {
          items.push({
            id: cat.key,
            part: cat.part,
            label: cat.label,
            applicable: isApplicable,
            status: "expiring_soon",
            expiryDate: matched.expiry_date,
          });
          continue;
        }
      }
    }

    items.push({
      id: cat.key,
      part: cat.part,
      label: cat.label,
      applicable: isApplicable,
      status: "complete",
      expiryDate: matched.expiry_date || null,
    });
  }

  // Part C Board Results (optional applicability for non-Class 10/12 schools)
  const res10Applicable = applicability["c_class10_results"] !== false;
  const res10Rows = Array.isArray(academics.class10_results) ? academics.class10_results : [];
  items.push({
    id: "c_class10_results",
    part: "C",
    label: "Previous Years Class 10 Board Results",
    applicable: res10Applicable,
    status: res10Rows.length > 0 ? "complete" : "missing",
  });

  const res12Applicable = applicability["c_class12_results"] !== false;
  const res12Rows = Array.isArray(academics.class12_results) ? academics.class12_results : [];
  items.push({
    id: "c_class12_results",
    part: "C",
    label: "Previous Years Class 12 Board Results",
    applicable: res12Applicable,
    status: res12Rows.length > 0 ? "complete" : "missing",
  });

  // Part D: Teaching Staff
  items.push({
    id: "d_staff_counts",
    part: "D",
    label: "Teaching Staff Counts (Principal, PGT, TGT, PRT, Ratio)",
    applicable: applicability["d_staff_counts"] !== false,
    status:
      staff.total_teachers !== undefined && staff.teacher_section_ratio
        ? "complete"
        : "missing",
  });
  items.push({
    id: "d_special_wellness",
    part: "D",
    label: "Special Educator & Counsellor / Wellness Teacher Details",
    applicable: applicability["d_special_wellness"] !== false,
    status: staff.special_educator || staff.counsellor ? "complete" : "missing",
  });

  // Part E: Infrastructure
  items.push({
    id: "e_campus_classrooms",
    part: "E",
    label: "Campus Area, Classrooms, Labs & Computer Lab Details",
    applicable: applicability["e_campus_classrooms"] !== false,
    status:
      infra.campus_area_sqm && infra.classrooms_count !== undefined
        ? "complete"
        : "missing",
  });
  items.push({
    id: "e_toilets_internet",
    part: "E",
    label: "Boys & Girls Toilets, Internet & Inspection Video URL",
    applicable: applicability["e_toilets_internet"] !== false,
    status:
      infra.boys_toilets !== undefined && infra.girls_toilets !== undefined && infra.internet_facility
        ? "complete"
        : "missing",
  });

  const applicableItems = items.filter((i) => i.applicable);
  const completedCount = applicableItems.filter(
    (i) => i.status === "complete" || i.status === "expiring_soon"
  ).length;
  const totalApplicable = applicableItems.length;
  const completionPercent =
    totalApplicable > 0 ? Math.round((completedCount / totalApplicable) * 100) : 100;

  return {
    schemaVersion: d.schema_version || CBSE_APPENDIX_IX_SCHEMA_VERSION,
    academicYear: d.academic_year || "2026-27",
    lastReviewedAt: d.last_reviewed_at || null,
    totalApplicable,
    completedCount,
    completionPercent,
    missingCount: applicableItems.filter((i) => i.status === "missing").length,
    expiredCount: applicableItems.filter((i) => i.status === "expired").length,
    expiringSoonCount: applicableItems.filter((i) => i.status === "expiring_soon").length,
    unpublishedCount: applicableItems.filter((i) => i.status === "unpublished").length,
    brokenLinkCount: applicableItems.filter((i) => i.status === "broken_link").length,
    items,
    disclaimer:
      "Internal completeness checklist for school self-review against CBSE Appendix IX structure. Does not constitute official CBSE certification or legal compliance verification.",
  };
}
