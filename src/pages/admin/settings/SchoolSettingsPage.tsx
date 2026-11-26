/**
 * School Settings Page
 * Routes: /admin/settings and /admin/settings/school
 *
 * Implements the 6 core School Settings sections:
 * 1. School Identity & Branding
 * 2. Board & Affiliation Details
 * 3. Official Contact Information
 * 4. Principal Information
 * 5. Campus Information
 * 6. Academic Configuration
 */

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  Building2,
  Award,
  PhoneCall,
  UserCheck,
  MapPin,
  Calendar,
  Upload,
  Trash2,
  Plus,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Save,
  Globe,
  FileText,
  ShieldCheck,
  RefreshCw,
  Image as ImageIcon,
  Lock,
} from "lucide-react";
import { useAuth } from "../../../hooks/useAuth";
import { checkSubdomainAvailability } from "../../../services/schoolService";
import { formatDefaultAcademicYearLabel } from "../../../services/academicService";
import {
  SCHOOL_LEVEL_OPTIONS,
  BOARD_OPTIONS,
  INDIAN_STATES_LIST,
  COUNTRY_OPTIONS,
  ACADEMIC_YEAR_FORMAT_OPTIONS,
  fetchSchoolSettings,
  saveSchoolSettings,
  uploadSchoolLogoAsset,
  uploadPrincipalSignatureAsset,
  removePrincipalSignatureAsset,
  validateSchoolSettings,
  type SchoolSettingsFormValues,
  type SchoolSettingsValidationErrors,
} from "../../../services/schoolSettingsService";
import type { School, SchoolType, SubdomainCheckResult } from "../../../types/school";
import type { AcademicYear, AcademicYearFormat } from "../../../types/academic";
import { SettingsSectionCard } from "../../../components/admin/settings/SettingsSectionCard";

function buildInitialFormValues(
  school: School | null,
  currentAY: AcademicYear | null
): SchoolSettingsFormValues {
  const currentYearNum = new Date().getFullYear();
  const defaultStart = `${currentYearNum}-04-01`;
  const defaultEnd = `${currentYearNum + 1}-03-31`;

  return {
    logo_url: school?.logo_url || null,
    name: school?.name || "",
    subdomain: school?.subdomain || "",
    school_type: (school?.school_type as SchoolType) || "secondary",

    affiliation_board: school?.affiliation_board || "cbse",
    affiliation_number: school?.affiliation_number || "",
    udise_code: school?.udise_code || "",

    official_email: school?.official_email || "",
    additional_emails: Array.isArray(school?.additional_emails)
      ? [...school.additional_emails]
      : [],
    contact_phone: school?.contact_phone || "",
    additional_phones: Array.isArray(school?.additional_phones)
      ? [...school.additional_phones]
      : [],

    principal_name: school?.principal_name || "",
    principal_signature_path: school?.principal_signature_path || null,

    campus_name: school?.campus_name || school?.name || "",
    address: school?.address || "",
    address_line_2: school?.address_line_2 || "",
    city: school?.city || "",
    district: school?.district || "",
    state: school?.state || "Uttar Pradesh",
    pin_code: school?.pin_code || "",
    country: school?.country || "India",

    academic_year_id: currentAY?.id || null,
    academic_year_label:
      currentAY?.label || formatDefaultAcademicYearLabel(currentYearNum, currentYearNum + 1),
    academic_year_start_date: currentAY?.start_date || defaultStart,
    academic_year_end_date: currentAY?.end_date || defaultEnd,
    academic_year_format: currentAY?.academic_year_format || "apr_mar",
  };
}

export default function SchoolSettingsPage() {
  const { user, schoolId, profile, refreshSchool } = useAuth();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [schoolRecord, setSchoolRecord] = useState<School | null>(null);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [form, setForm] = useState<SchoolSettingsFormValues>(() =>
    buildInitialFormValues(null, null)
  );
  const [savedSnapshot, setSavedSnapshot] = useState<string>("");
  const [errors, setErrors] = useState<SchoolSettingsValidationErrors>({});

  // Subdomain availability check state
  const [subdomainCheck, setSubdomainCheck] = useState<SubdomainCheckResult | null>(null);
  const [checkingSubdomain, setCheckingSubdomain] = useState(false);
  const subdomainTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Upload states
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [uploadingSignature, setUploadingSignature] = useState(false);
  const [signaturePreviewUrl, setSignaturePreviewUrl] = useState<string | null>(null);
  const [signatureError, setSignatureError] = useState<string | null>(null);
  const signatureInputRef = useRef<HTMLInputElement | null>(null);

  // Notification banner
  const [toast, setToast] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Authorization check for editing subdomain & settings
  const canEditSchoolSettings = useMemo(() => {
    const role = (profile?.role || "").toLowerCase();
    return (
      Boolean(user?.id) &&
      (schoolRecord?.created_by === user?.id ||
        ["school_admin", "super_admin", "owner", "admin"].includes(role))
    );
  }, [user?.id, profile?.role, schoolRecord?.created_by]);

  const isDirty = useMemo(() => {
    if (!savedSnapshot) return false;
    return JSON.stringify(form) !== savedSnapshot;
  }, [form, savedSnapshot]);

  // Warn on browser tab close / reload when unsaved changes exist
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  const loadSettings = useCallback(async () => {
    if (!schoolId) {
      setLoading(false);
      setLoadError("No active school is selected for your account.");
      return;
    }

    setLoading(true);
    setLoadError(null);
    const res = await fetchSchoolSettings(schoolId);
    if (res.error || !res.school) {
      setLoadError(res.error || "Unable to load school settings.");
      setLoading(false);
      return;
    }

    const initial = buildInitialFormValues(res.school, res.currentAcademicYear);
    setSchoolRecord(res.school);
    setAcademicYears(res.academicYears);
    setForm(initial);
    setSavedSnapshot(JSON.stringify(initial));
    setSignaturePreviewUrl(res.signaturePreviewUrl);
    setErrors({});
    setSubdomainCheck(null);
    setLoading(false);
  }, [schoolId]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // Debounced subdomain availability check when subdomain changes
  useEffect(() => {
    if (!schoolRecord) return;
    const trimmed = form.subdomain.trim().toLowerCase();
    const original = schoolRecord.subdomain.trim().toLowerCase();

    if (subdomainTimerRef.current) {
      clearTimeout(subdomainTimerRef.current);
    }

    if (!trimmed || trimmed === original) {
      setSubdomainCheck(null);
      setCheckingSubdomain(false);
      return;
    }

    setCheckingSubdomain(true);
    subdomainTimerRef.current = setTimeout(async () => {
      const result = await checkSubdomainAvailability(trimmed, schoolRecord.id);
      setSubdomainCheck(result);
      setCheckingSubdomain(false);
    }, 450);

    return () => {
      if (subdomainTimerRef.current) clearTimeout(subdomainTimerRef.current);
    };
  }, [form.subdomain, schoolRecord]);

  const updateField = <K extends keyof SchoolSettingsFormValues>(
    field: K,
    value: SchoolSettingsFormValues[K]
  ) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setToast(null);
    if (field in errors) {
      setErrors((prev) => {
        const next = { ...prev };
        delete (next as any)[field];
        return next;
      });
    }
  };

  // Logo Upload Handler
  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !schoolId) return;

    setLogoError(null);
    setUploadingLogo(true);
    const res = await uploadSchoolLogoAsset(schoolId, file, form.logo_url);
    setUploadingLogo(false);

    if (res.error || !res.url) {
      setLogoError(res.error || "Failed to upload school logo.");
      return;
    }

    updateField("logo_url", res.url);
    setSavedSnapshot((prev) => {
      if (!prev) return prev;
      try {
        const parsed = JSON.parse(prev);
        parsed.logo_url = res.url;
        return JSON.stringify(parsed);
      } catch {
        return prev;
      }
    });
    await refreshSchool().catch(() => {});
  };

  // Principal Signature Upload Handler
  const handleSignatureFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !schoolId) return;

    setSignatureError(null);
    setUploadingSignature(true);
    const res = await uploadPrincipalSignatureAsset(
      schoolId,
      file,
      form.principal_signature_path
    );
    setUploadingSignature(false);

    if (res.error || !res.path) {
      setSignatureError(res.error || "Failed to upload principal signature.");
      return;
    }

    updateField("principal_signature_path", res.path);
    setSignaturePreviewUrl(res.previewUrl || null);
  };

  const handleRemoveSignature = async () => {
    if (!schoolId) return;
    setSignatureError(null);
    if (form.principal_signature_path) {
      const res = await removePrincipalSignatureAsset(
        schoolId,
        form.principal_signature_path
      );
      if (!res.success) {
        setSignatureError(res.error || "Failed to remove signature file.");
        return;
      }
    }
    updateField("principal_signature_path", null);
    setSignaturePreviewUrl(null);
  };

  // Additional Email Helpers
  const handleAddEmail = () => {
    updateField("additional_emails", [...form.additional_emails, ""]);
  };

  const handleUpdateAdditionalEmail = (index: number, value: string) => {
    const next = [...form.additional_emails];
    next[index] = value;
    updateField("additional_emails", next);
    if (errors.additional_emails?.[index]) {
      setErrors((prev) => {
        const nextEmailErrs = { ...(prev.additional_emails || {}) };
        delete nextEmailErrs[index];
        return { ...prev, additional_emails: nextEmailErrs };
      });
    }
  };

  const handleRemoveAdditionalEmail = (index: number) => {
    updateField(
      "additional_emails",
      form.additional_emails.filter((_, i) => i !== index)
    );
  };

  // Additional Phone Helpers
  const handleAddPhone = () => {
    updateField("additional_phones", [...form.additional_phones, ""]);
  };

  const handleUpdateAdditionalPhone = (index: number, value: string) => {
    const next = [...form.additional_phones];
    next[index] = value;
    updateField("additional_phones", next);
    if (errors.additional_phones?.[index]) {
      setErrors((prev) => {
        const nextPhoneErrs = { ...(prev.additional_phones || {}) };
        delete nextPhoneErrs[index];
        return { ...prev, additional_phones: nextPhoneErrs };
      });
    }
  };

  const handleRemoveAdditionalPhone = (index: number) => {
    updateField(
      "additional_phones",
      form.additional_phones.filter((_, i) => i !== index)
    );
  };

  // Academic Year selection & format helpers
  const handleSelectExistingAcademicYear = (ayId: string) => {
    if (ayId === "__new__") {
      const baseYear = new Date().getFullYear();
      setForm((prev) => ({
        ...prev,
        academic_year_id: null,
        academic_year_label: formatDefaultAcademicYearLabel(baseYear, baseYear + 1),
        academic_year_start_date: `${baseYear}-04-01`,
        academic_year_end_date: `${baseYear + 1}-03-31`,
        academic_year_format: "apr_mar",
      }));
      return;
    }

    const matched = academicYears.find((y) => y.id === ayId);
    if (!matched) return;
    setForm((prev) => ({
      ...prev,
      academic_year_id: matched.id,
      academic_year_label: matched.label,
      academic_year_start_date: matched.start_date,
      academic_year_end_date: matched.end_date,
      academic_year_format: matched.academic_year_format || "apr_mar",
    }));
  };

  const handleAcademicFormatChange = (format: AcademicYearFormat) => {
    const currentStartYear =
      parseInt(form.academic_year_start_date.slice(0, 4), 10) || new Date().getFullYear();

    if (format === "apr_mar") {
      const endYear = currentStartYear + 1;
      setForm((prev) => ({
        ...prev,
        academic_year_format: format,
        academic_year_start_date: `${currentStartYear}-04-01`,
        academic_year_end_date: `${endYear}-03-31`,
        academic_year_label: formatDefaultAcademicYearLabel(currentStartYear, endYear),
      }));
    } else if (format === "jan_dec") {
      setForm((prev) => ({
        ...prev,
        academic_year_format: format,
        academic_year_start_date: `${currentStartYear}-01-01`,
        academic_year_end_date: `${currentStartYear}-12-31`,
        academic_year_label: `${currentStartYear}`,
      }));
    } else {
      updateField("academic_year_format", format);
    }
  };

  // Save Changes Submit Handler
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !schoolId || !user?.id || !schoolRecord) return;

    setToast(null);
    const validation = validateSchoolSettings(form);
    if (!validation.isValid) {
      setErrors(validation.errors);
      setToast({
        type: "error",
        message: "Please fix the highlighted validation errors before saving.",
      });
      return;
    }

    if (
      form.subdomain.trim().toLowerCase() !== schoolRecord.subdomain.trim().toLowerCase() &&
      subdomainCheck &&
      !subdomainCheck.isAvailable
    ) {
      setErrors((prev) => ({
        ...prev,
        subdomain: subdomainCheck.message || "Subdomain is unavailable.",
      }));
      setToast({
        type: "error",
        message: subdomainCheck.message || "Selected subdomain is unavailable.",
      });
      return;
    }

    setSaving(true);
    const result = await saveSchoolSettings({
      schoolId,
      userId: user.id,
      values: form,
      originalSubdomain: schoolRecord.subdomain,
    });
    setSaving(false);

    if (!result.success || !result.school) {
      setToast({
        type: "error",
        message: result.error || "Failed to save school settings. Please try again.",
      });
      return;
    }

    // Re-sync state from persisted DB record
    const updatedAY = result.academicYear || null;
    const refreshedForm = buildInitialFormValues(result.school, updatedAY);
    setSchoolRecord(result.school);
    if (updatedAY) {
      setAcademicYears((prev) => {
        const exists = prev.some((y) => y.id === updatedAY.id);
        const mapped = exists
          ? prev.map((y) =>
              y.id === updatedAY.id ? updatedAY : { ...y, is_current: false }
            )
          : [updatedAY, ...prev.map((y) => ({ ...y, is_current: false }))];
        return mapped;
      });
    }
    setForm(refreshedForm);
    setSavedSnapshot(JSON.stringify(refreshedForm));
    setErrors({});
    setSubdomainCheck(null);
    setToast({
      type: "success",
      message: "School settings saved successfully.",
    });

    await refreshSchool().catch(() => {});
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto py-12 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 text-[#2158E0] animate-spin" />
        <p className="text-sm font-medium text-[#64748B]">Loading school settings...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-3xl mx-auto py-8">
        <div className="bg-white rounded-2xl border border-rose-200 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-bold text-[#141A2E]">
                Unable to Load School Settings
              </h2>
              <p className="text-sm text-[#64748B] mt-1">{loadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadSettings}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2158E0] text-white text-sm font-semibold hover:bg-[#1A47B8] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  const isNotAffiliated = form.affiliation_board === "not_affiliated";
  const isPdfSignature =
    form.principal_signature_path?.toLowerCase().endsWith(".pdf") || false;

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white rounded-2xl border border-[#E6EAF3] p-5 sm:p-6 shadow-2xs">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-[#141A2E] tracking-tight">
              School Settings
            </h1>
            {isDirty && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                Unsaved changes
              </span>
            )}
          </div>
          <p className="text-sm text-[#64748B] mt-1">
            Manage your institution&apos;s official identity, affiliation, contact details, campus address, and active academic session.
          </p>
        </div>

        <button
          type="submit"
          form="school-settings-form"
          disabled={saving || !canEditSchoolSettings || checkingSubdomain}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#2158E0] hover:bg-[#1A47B8] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer shrink-0"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Saving Changes...
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              Save Changes
            </>
          )}
        </button>
      </div>

      {/* Feedback Banner */}
      {toast && (
        <div
          role="alert"
          className={`rounded-2xl border p-4 flex items-center gap-3 ${
            toast.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-rose-50 border-rose-200 text-rose-900"
          }`}
        >
          {toast.type === "success" ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          )}
          <p className="text-sm font-medium">{toast.message}</p>
        </div>
      )}

      {!canEditSchoolSettings && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-center gap-3 text-amber-900">
          <Lock className="w-5 h-5 text-amber-600 shrink-0" />
          <p className="text-sm font-medium">
            You have read-only access to School Settings. Only authorized school administrators can modify these settings.
          </p>
        </div>
      )}

      <form id="school-settings-form" onSubmit={handleSave} className="space-y-6" noValidate>
        {/* 1. School Identity & Branding */}
        <SettingsSectionCard
          id="section-identity"
          title="School Identity & Branding"
          description="Official school logo, institution name, portal subdomain, and school level."
          icon={Building2}
        >
          <div className="space-y-6">
            {/* School Logo Upload */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-5 p-4 rounded-xl bg-slate-50/70 border border-[#E6EAF3]">
              <div className="w-20 h-20 rounded-2xl bg-white border border-[#E6EAF3] flex items-center justify-center overflow-hidden shrink-0 shadow-2xs">
                {form.logo_url ? (
                  <img
                    src={form.logo_url}
                    alt={`${form.name || "School"} Logo`}
                    className="w-full h-full object-contain p-1.5"
                  />
                ) : (
                  <ImageIcon className="w-8 h-8 text-slate-300" />
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-2">
                <div>
                  <h3 className="text-sm font-bold text-[#141A2E]">School Logo</h3>
                  <p className="text-xs text-[#64748B]">
                    Used on ID cards, fee receipts, admission forms, and your public school portal. PNG, JPG, or WebP (max 3 MB).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogoFileChange}
                    className="hidden"
                    disabled={!canEditSchoolSettings || uploadingLogo}
                  />
                  <button
                    type="button"
                    disabled={!canEditSchoolSettings || uploadingLogo}
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white border border-[#E6EAF3] hover:border-blue-300 text-xs font-semibold text-[#141A2E] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {uploadingLogo ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2158E0]" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-[#2158E0]" />
                    )}
                    {form.logo_url ? "Replace Logo" : "Upload Logo"}
                  </button>

                  {form.logo_url && (
                    <button
                      type="button"
                      disabled={!canEditSchoolSettings || uploadingLogo}
                      onClick={() => updateField("logo_url", null)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}
                </div>
                {logoError && (
                  <p className="text-xs font-medium text-rose-600">{logoError}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* School Name */}
              <div>
                <label
                  htmlFor="school-name"
                  className="block text-xs font-bold text-[#141A2E] mb-1.5"
                >
                  School Name <span className="text-rose-500">*</span>
                </label>
                <input
                  id="school-name"
                  type="text"
                  value={form.name}
                  disabled={!canEditSchoolSettings}
                  onChange={(e) => updateField("name", e.target.value)}
                  placeholder="e.g., Delhi Public School"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                    errors.name ? "border-rose-400" : "border-[#E6EAF3]"
                  }`}
                />
                {errors.name && (
                  <p className="text-xs text-rose-600 mt-1">{errors.name}</p>
                )}
              </div>

              {/* School Level / Type */}
              <div>
                <label
                  htmlFor="school-type"
                  className="block text-xs font-bold text-[#141A2E] mb-1.5"
                >
                  School Level / Type <span className="text-rose-500">*</span>
                </label>
                <select
                  id="school-type"
                  value={form.school_type}
                  disabled={!canEditSchoolSettings}
                  onChange={(e) => updateField("school_type", e.target.value as SchoolType)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                    errors.school_type ? "border-rose-400" : "border-[#E6EAF3]"
                  }`}
                >
                  {SCHOOL_LEVEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {errors.school_type && (
                  <p className="text-xs text-rose-600 mt-1">{errors.school_type}</p>
                )}
              </div>

              {/* School Portal Subdomain */}
              <div className="md:col-span-2">
                <label
                  htmlFor="school-subdomain"
                  className="block text-xs font-bold text-[#141A2E] mb-1.5"
                >
                  School Portal Subdomain <span className="text-rose-500">*</span>
                </label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="flex-1 flex items-center rounded-xl border border-[#E6EAF3] bg-white overflow-hidden focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-[#2158E0]">
                    <span className="px-3 py-2.5 bg-slate-50 border-r border-[#E6EAF3] text-xs font-semibold text-[#64748B] flex items-center gap-1.5 shrink-0">
                      <Globe className="w-3.5 h-3.5 text-[#2158E0]" />
                      https://
                    </span>
                    <input
                      id="school-subdomain"
                      type="text"
                      value={form.subdomain}
                      disabled={!canEditSchoolSettings}
                      onChange={(e) =>
                        updateField(
                          "subdomain",
                          e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")
                        )
                      }
                      placeholder="your-school"
                      className="flex-1 px-3 py-2.5 text-sm font-medium text-[#141A2E] focus:outline-none min-w-0"
                    />
                    <span className="px-3 py-2.5 bg-slate-50 border-l border-[#E6EAF3] text-xs font-semibold text-[#64748B] shrink-0">
                      .myzkool.in
                    </span>
                  </div>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[#64748B]">
                    Complete Portal URL:{" "}
                    <span className="font-semibold text-[#2158E0]">
                      https://{form.subdomain || "school"}.myzkool.in
                    </span>
                  </p>
                  {checkingSubdomain && (
                    <span className="inline-flex items-center gap-1 text-xs text-[#64748B]">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Checking availability...
                    </span>
                  )}
                  {!checkingSubdomain && subdomainCheck && (
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold ${
                        subdomainCheck.isAvailable ? "text-emerald-600" : "text-rose-600"
                      }`}
                    >
                      {subdomainCheck.isAvailable ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5" />
                      )}
                      {subdomainCheck.message}
                    </span>
                  )}
                </div>
                {errors.subdomain && (
                  <p className="text-xs text-rose-600 mt-1">{errors.subdomain}</p>
                )}
              </div>
            </div>
          </div>
        </SettingsSectionCard>

        {/* 2. Board & Affiliation Details */}
        <SettingsSectionCard
          id="section-board"
          title="Board & Affiliation Details"
          description="Educational board affiliation, affiliation number, and UDISE+ code."
          icon={Award}
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <label
                htmlFor="affiliation-board"
                className="block text-xs font-bold text-[#141A2E] mb-1.5"
              >
                Affiliation Board
              </label>
              <select
                id="affiliation-board"
                value={form.affiliation_board}
                disabled={!canEditSchoolSettings}
                onChange={(e) => {
                  const val = e.target.value;
                  updateField("affiliation_board", val);
                  if (val === "not_affiliated") {
                    updateField("affiliation_number", "");
                  }
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6EAF3] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0]"
              >
                {BOARD_OPTIONS.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="affiliation-number"
                className="block text-xs font-bold text-[#141A2E] mb-1.5"
              >
                Affiliation Number{" "}
                <span className="font-normal text-[#64748B]">(Optional)</span>
              </label>
              <input
                id="affiliation-number"
                type="text"
                value={isNotAffiliated ? "" : form.affiliation_number}
                disabled={!canEditSchoolSettings || isNotAffiliated}
                onChange={(e) => updateField("affiliation_number", e.target.value)}
                placeholder={
                  isNotAffiliated ? "Not applicable" : "e.g., 2130456 or UP-1234"
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6EAF3] text-sm bg-white disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0]"
              />
              {isNotAffiliated && (
                <p className="text-[11px] text-[#64748B] mt-1">
                  Affiliation number is cleared when &ldquo;Not Affiliated&rdquo; is selected.
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="udise-code"
                className="block text-xs font-bold text-[#141A2E] mb-1.5"
              >
                UDISE+ Code{" "}
                <span className="font-normal text-[#64748B]">(Optional, 11 digits)</span>
              </label>
              <input
                id="udise-code"
                type="text"
                inputMode="numeric"
                maxLength={11}
                value={form.udise_code}
                disabled={!canEditSchoolSettings}
                onChange={(e) =>
                  updateField("udise_code", e.target.value.replace(/\D/g, "").slice(0, 11))
                }
                placeholder="11-digit UDISE+ code"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                  errors.udise_code ? "border-rose-400" : "border-[#E6EAF3]"
                }`}
              />
              {errors.udise_code && (
                <p className="text-xs text-rose-600 mt-1">{errors.udise_code}</p>
              )}
            </div>
          </div>
        </SettingsSectionCard>

        {/* 3. Official Contact Information */}
        <SettingsSectionCard
          id="section-contact"
          title="Official Contact Information"
          description="Primary and secondary official email addresses and Indian mobile numbers."
          icon={PhoneCall}
        >
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Emails Column */}
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="official-email"
                    className="text-xs font-bold text-[#141A2E]"
                  >
                    Official School Email <span className="text-rose-500">*</span>
                  </label>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-blue-50 text-[#2158E0] border border-blue-100">
                    Primary
                  </span>
                </div>
                <input
                  id="official-email"
                  type="email"
                  value={form.official_email}
                  disabled={!canEditSchoolSettings}
                  onChange={(e) => updateField("official_email", e.target.value)}
                  placeholder="info@school.edu.in"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                    errors.official_email ? "border-rose-400" : "border-[#E6EAF3]"
                  }`}
                />
                {errors.official_email && (
                  <p className="text-xs text-rose-600 mt-1">{errors.official_email}</p>
                )}
              </div>

              {form.additional_emails.map((email, idx) => (
                <div key={`email-${idx}`} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <input
                      type="email"
                      value={email}
                      disabled={!canEditSchoolSettings}
                      onChange={(e) => handleUpdateAdditionalEmail(idx, e.target.value)}
                      placeholder={`Additional email #${idx + 1}`}
                      className={`flex-1 px-3.5 py-2 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                        errors.additional_emails?.[idx]
                          ? "border-rose-400"
                          : "border-[#E6EAF3]"
                      }`}
                    />
                    <button
                      type="button"
                      disabled={!canEditSchoolSettings}
                      onClick={() => handleRemoveAdditionalEmail(idx)}
                      aria-label={`Remove additional email ${idx + 1}`}
                      className="p-2 rounded-xl text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {errors.additional_emails?.[idx] && (
                    <p className="text-xs text-rose-600">{errors.additional_emails[idx]}</p>
                  )}
                </div>
              ))}

              <button
                type="button"
                disabled={!canEditSchoolSettings}
                onClick={handleAddEmail}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2158E0] hover:text-[#1A47B8] cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Add More Email
              </button>
            </div>

            {/* Mobile Numbers Column */}
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="contact-phone"
                    className="text-xs font-bold text-[#141A2E]"
                  >
                    Official Mobile Number <span className="text-rose-500">*</span>
                  </label>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-blue-50 text-[#2158E0] border border-blue-100">
                    Primary
                  </span>
                </div>
                <div className="flex items-center rounded-xl border border-[#E6EAF3] bg-white overflow-hidden focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-[#2158E0]">
                  <span className="px-3 py-2.5 bg-slate-50 border-r border-[#E6EAF3] text-xs font-bold text-[#64748B]">
                    +91
                  </span>
                  <input
                    id="contact-phone"
                    type="tel"
                    inputMode="numeric"
                    value={form.contact_phone}
                    disabled={!canEditSchoolSettings}
                    onChange={(e) => updateField("contact_phone", e.target.value)}
                    placeholder="9876543210"
                    className="flex-1 px-3.5 py-2.5 text-sm bg-white focus:outline-none"
                  />
                </div>
                {errors.contact_phone && (
                  <p className="text-xs text-rose-600 mt-1">{errors.contact_phone}</p>
                )}
              </div>

              {form.additional_phones.map((phone, idx) => (
                <div key={`phone-${idx}`} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <div className="flex-1 flex items-center rounded-xl border border-[#E6EAF3] bg-white overflow-hidden focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-[#2158E0]">
                      <span className="px-3 py-2 bg-slate-50 border-r border-[#E6EAF3] text-xs font-bold text-[#64748B]">
                        +91
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        value={phone}
                        disabled={!canEditSchoolSettings}
                        onChange={(e) => handleUpdateAdditionalPhone(idx, e.target.value)}
                        placeholder={`Additional mobile #${idx + 1}`}
                        className="flex-1 px-3 py-2 text-sm bg-white focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!canEditSchoolSettings}
                      onClick={() => handleRemoveAdditionalPhone(idx)}
                      aria-label={`Remove additional mobile ${idx + 1}`}
                      className="p-2 rounded-xl text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {errors.additional_phones?.[idx] && (
                    <p className="text-xs text-rose-600">{errors.additional_phones[idx]}</p>
                  )}
                </div>
              ))}

              <button
                type="button"
                disabled={!canEditSchoolSettings}
                onClick={handleAddPhone}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2158E0] hover:text-[#1A47B8] cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Add More Number
              </button>
            </div>
          </div>
        </SettingsSectionCard>

        {/* 4. Principal Information */}
        <SettingsSectionCard
          id="section-principal"
          title="Principal Information"
          description="Principal's name and authorized signature for official certificates and documents."
          icon={UserCheck}
          badge={
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-[11px] font-semibold text-[#5B6478]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Private Storage
            </span>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
            <div>
              <label
                htmlFor="principal-name"
                className="block text-xs font-bold text-[#141A2E] mb-1.5"
              >
                Principal Name
              </label>
              <input
                id="principal-name"
                type="text"
                value={form.principal_name}
                disabled={!canEditSchoolSettings}
                onChange={(e) => updateField("principal_name", e.target.value)}
                placeholder="e.g., Dr. Sunita Sharma"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                  errors.principal_name ? "border-rose-400" : "border-[#E6EAF3]"
                }`}
              />
              {errors.principal_name && (
                <p className="text-xs text-rose-600 mt-1">{errors.principal_name}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-[#141A2E] mb-1.5">
                Principal Signature{" "}
                <span className="font-normal text-[#64748B]">(Optional, PNG/JPG/WebP/PDF)</span>
              </label>

              <div className="p-4 rounded-xl border border-dashed border-[#CBD5E1] bg-slate-50/70 space-y-3">
                {form.principal_signature_path ? (
                  <div className="flex items-center gap-4">
                    {isPdfSignature ? (
                      <div className="w-24 h-14 rounded-lg bg-white border border-[#E6EAF3] flex items-center justify-center gap-1.5 px-2 text-xs font-semibold text-[#2158E0]">
                        <FileText className="w-4 h-4 shrink-0" />
                        <span>PDF</span>
                      </div>
                    ) : signaturePreviewUrl ? (
                      <div className="w-32 h-14 rounded-lg bg-white border border-[#E6EAF3] flex items-center justify-center overflow-hidden p-1">
                        <img
                          src={signaturePreviewUrl}
                          alt="Principal Signature Preview"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                    ) : (
                      <div className="w-32 h-14 rounded-lg bg-white border border-[#E6EAF3] flex items-center justify-center text-xs text-[#64748B]">
                        Signature saved
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {signaturePreviewUrl && isPdfSignature && (
                        <a
                          href={signaturePreviewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E6EAF3] text-xs font-semibold text-[#2158E0] hover:bg-blue-50"
                        >
                          View PDF
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={!canEditSchoolSettings || uploadingSignature}
                        onClick={() => signatureInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-white border border-[#E6EAF3] hover:border-blue-300 text-xs font-semibold text-[#141A2E] cursor-pointer"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        disabled={!canEditSchoolSettings || uploadingSignature}
                        onClick={handleRemoveSignature}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-[#64748B]">
                      Upload a transparent PNG, image, or PDF (max 5 MB). Stored securely in private tenant storage.
                    </p>
                    <button
                      type="button"
                      disabled={!canEditSchoolSettings || uploadingSignature}
                      onClick={() => signatureInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-[#E6EAF3] hover:border-blue-300 text-xs font-semibold text-[#141A2E] shrink-0 cursor-pointer"
                    >
                      {uploadingSignature ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2158E0]" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-[#2158E0]" />
                      )}
                      Upload
                    </button>
                  </div>
                )}

                <input
                  ref={signatureInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={handleSignatureFileChange}
                  className="hidden"
                  disabled={!canEditSchoolSettings || uploadingSignature}
                />

                {signatureError && (
                  <p className="text-xs font-medium text-rose-600">{signatureError}</p>
                )}
              </div>
            </div>
          </div>
        </SettingsSectionCard>

        {/* 5. Campus Information */}
        <SettingsSectionCard
          id="section-campus"
          title="Campus Information"
          description="Primary campus location and official postal address."
          icon={MapPin}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="md:col-span-2">
              <label
                htmlFor="campus-name"
                className="block text-xs font-bold text-[#141A2E] mb-1.5"
              >
                Campus Name <span className="text-rose-500">*</span>
              </label>
              <input
                id="campus-name"
                type="text"
                value={form.campus_name}
                disabled={!canEditSchoolSettings}
                onChange={(e) => updateField("campus_name", e.target.value)}
                placeholder="e.g., Main Campus"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                  errors.campus_name ? "border-rose-400" : "border-[#E6EAF3]"
                }`}
              />
              {errors.campus_name && (
                <p className="text-xs text-rose-600 mt-1">{errors.campus_name}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="address-line-1"
                className="block text-xs font-bold text-[#141A2E] mb-1.5"
              >
                Address Line 1 <span className="text-rose-500">*</span>
              </label>
              <input
                id="address-line-1"
                type="text"
                value={form.address}
                disabled={!canEditSchoolSettings}
                onChange={(e) => updateField("address", e.target.value)}
                placeholder="Street, Plot No., Building"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                  errors.address ? "border-rose-400" : "border-[#E6EAF3]"
                }`}
              />
              {errors.address && (
                <p className="text-xs text-rose-600 mt-1">{errors.address}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="address-line-2"
                className="block text-xs font-bold text-[#141A2E] mb-1.5"
              >
                Address Line 2{" "}
                <span className="font-normal text-[#64748B]">(Optional)</span>
              </label>
              <input
                id="address-line-2"
                type="text"
                value={form.address_line_2}
                disabled={!canEditSchoolSettings}
                onChange={(e) => updateField("address_line_2", e.target.value)}
                placeholder="Area, Sector, Landmark"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6EAF3] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0]"
              />
            </div>

            <div>
              <label
                htmlFor="campus-city"
                className="block text-xs font-bold text-[#141A2E] mb-1.5"
              >
                City <span className="text-rose-500">*</span>
              </label>
              <input
                id="campus-city"
                type="text"
                value={form.city}
                disabled={!canEditSchoolSettings}
                onChange={(e) => updateField("city", e.target.value)}
                placeholder="City"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                  errors.city ? "border-rose-400" : "border-[#E6EAF3]"
                }`}
              />
              {errors.city && (
                <p className="text-xs text-rose-600 mt-1">{errors.city}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="campus-district"
                className="block text-xs font-bold text-[#141A2E] mb-1.5"
              >
                District
              </label>
              <input
                id="campus-district"
                type="text"
                value={form.district}
                disabled={!canEditSchoolSettings}
                onChange={(e) => updateField("district", e.target.value)}
                placeholder="District"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6EAF3] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0]"
              />
            </div>

            <div>
              <label
                htmlFor="campus-state"
                className="block text-xs font-bold text-[#141A2E] mb-1.5"
              >
                State <span className="text-rose-500">*</span>
              </label>
              <select
                id="campus-state"
                value={form.state}
                disabled={!canEditSchoolSettings}
                onChange={(e) => updateField("state", e.target.value)}
                className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                  errors.state ? "border-rose-400" : "border-[#E6EAF3]"
                }`}
              >
                {!INDIAN_STATES_LIST.includes(form.state) && form.state && (
                  <option value={form.state}>{form.state}</option>
                )}
                {INDIAN_STATES_LIST.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              {errors.state && (
                <p className="text-xs text-rose-600 mt-1">{errors.state}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="campus-pin"
                  className="block text-xs font-bold text-[#141A2E] mb-1.5"
                >
                  PIN Code <span className="text-rose-500">*</span>
                </label>
                <input
                  id="campus-pin"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={form.pin_code}
                  disabled={!canEditSchoolSettings}
                  onChange={(e) =>
                    updateField("pin_code", e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="6-digit PIN"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                    errors.pin_code ? "border-rose-400" : "border-[#E6EAF3]"
                  }`}
                />
                {errors.pin_code && (
                  <p className="text-xs text-rose-600 mt-1">{errors.pin_code}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="campus-country"
                  className="block text-xs font-bold text-[#141A2E] mb-1.5"
                >
                  Country <span className="text-rose-500">*</span>
                </label>
                <select
                  id="campus-country"
                  value={form.country}
                  disabled={!canEditSchoolSettings}
                  onChange={(e) => updateField("country", e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6EAF3] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0]"
                >
                  {COUNTRY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </SettingsSectionCard>

        {/* 6. Academic Configuration */}
        <SettingsSectionCard
          id="section-academic"
          title="Academic Configuration"
          description="Configure the active academic session, start/end dates, and calendar format."
          icon={Calendar}
        >
          <div className="space-y-5">
            {academicYears.length > 0 && (
              <div>
                <label
                  htmlFor="academic-year-select"
                  className="block text-xs font-bold text-[#141A2E] mb-1.5"
                >
                  Select Academic Session
                </label>
                <select
                  id="academic-year-select"
                  value={form.academic_year_id || "__new__"}
                  disabled={!canEditSchoolSettings}
                  onChange={(e) => handleSelectExistingAcademicYear(e.target.value)}
                  className="w-full sm:w-80 px-3.5 py-2.5 rounded-xl border border-[#E6EAF3] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0]"
                >
                  {academicYears.map((ay) => (
                    <option key={ay.id} value={ay.id}>
                      {ay.label} {ay.is_current ? "(Current)" : ""}
                    </option>
                  ))}
                  <option value="__new__">+ Create New Academic Session</option>
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor="current-academic-year"
                  className="block text-xs font-bold text-[#141A2E] mb-1.5"
                >
                  Current Academic Year <span className="text-rose-500">*</span>
                </label>
                <input
                  id="current-academic-year"
                  type="text"
                  value={form.academic_year_label}
                  disabled={!canEditSchoolSettings}
                  onChange={(e) => updateField("academic_year_label", e.target.value)}
                  placeholder="e.g., 2026–2027"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                    errors.academic_year_label ? "border-rose-400" : "border-[#E6EAF3]"
                  }`}
                />
                {errors.academic_year_label && (
                  <p className="text-xs text-rose-600 mt-1">
                    {errors.academic_year_label}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="academic-year-format"
                  className="block text-xs font-bold text-[#141A2E] mb-1.5"
                >
                  Academic Year Format <span className="text-rose-500">*</span>
                </label>
                <select
                  id="academic-year-format"
                  value={form.academic_year_format}
                  disabled={!canEditSchoolSettings}
                  onChange={(e) =>
                    handleAcademicFormatChange(e.target.value as AcademicYearFormat)
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6EAF3] text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0]"
                >
                  {ACADEMIC_YEAR_FORMAT_OPTIONS.map((fmt) => (
                    <option key={fmt.value} value={fmt.value}>
                      {fmt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="ay-start-date"
                  className="block text-xs font-bold text-[#141A2E] mb-1.5"
                >
                  Academic Year Start Date <span className="text-rose-500">*</span>
                </label>
                <input
                  id="ay-start-date"
                  type="date"
                  value={form.academic_year_start_date}
                  disabled={!canEditSchoolSettings}
                  onChange={(e) => updateField("academic_year_start_date", e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                    errors.academic_year_start_date ? "border-rose-400" : "border-[#E6EAF3]"
                  }`}
                />
                {errors.academic_year_start_date && (
                  <p className="text-xs text-rose-600 mt-1">
                    {errors.academic_year_start_date}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="ay-end-date"
                  className="block text-xs font-bold text-[#141A2E] mb-1.5"
                >
                  Academic Year End Date <span className="text-rose-500">*</span>
                </label>
                <input
                  id="ay-end-date"
                  type="date"
                  value={form.academic_year_end_date}
                  disabled={!canEditSchoolSettings}
                  onChange={(e) => updateField("academic_year_end_date", e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#2158E0] ${
                    errors.academic_year_end_date ? "border-rose-400" : "border-[#E6EAF3]"
                  }`}
                />
                {errors.academic_year_end_date && (
                  <p className="text-xs text-rose-600 mt-1">
                    {errors.academic_year_end_date}
                  </p>
                )}
              </div>
            </div>
          </div>
        </SettingsSectionCard>

        {/* Bottom Sticky / Prominent Save Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-white rounded-2xl border border-[#E6EAF3] p-4 sm:px-6 shadow-2xs">
          <p className="text-xs text-[#64748B]">
            Changes saved here immediately update official school details across receipts, ID cards, admission forms, and your school portal.
          </p>
          <button
            type="submit"
            disabled={saving || !canEditSchoolSettings || checkingSubdomain}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#2158E0] hover:bg-[#1A47B8] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer shrink-0"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Saving Changes...
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                Save Changes
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
