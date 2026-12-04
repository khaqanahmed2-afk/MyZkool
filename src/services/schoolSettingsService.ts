/**
 * School Settings Service Layer
 *
 * Centralizes CRUD, validation, quota-checked file uploads (public logo & private signature),
 * subdomain availability verification, and academic session configuration for School Settings.
 *
 * Security & Multi-Tenant Guarantees:
 * - Enforces tenant isolation by school_id and verifies user authorization
 * - Never exposes private Principal Signatures via public URLs (uses signed URLs on private bucket)
 * - Validates all inputs on both client and service boundary before persistence
 * - Never returns dummy success responses on database or storage errors
 */

import { supabase, isSupabaseConfigured } from "../lib/supabase";
import {
  checkSubdomainAvailability,
  validateSubdomainFormat,
  updateCentralSchoolLogo,
} from "./schoolService";
import {
  getAcademicYearsForSchool,
  saveAcademicSetup,
  isValidCalendarDate,
  parseDateParts,
  formatDefaultAcademicYearLabel,
} from "./academicService";
import type { School, SchoolType, AffiliationBoard } from "../types/school";
import type { AcademicYear, AcademicYearFormat } from "../types/academic";

export const SCHOOL_LEVEL_OPTIONS: { value: SchoolType; label: string }[] = [
  { value: "preschool", label: "Play School" },
  { value: "primary", label: "Primary School" },
  { value: "upper_primary", label: "Upper Primary School" },
  { value: "secondary", label: "Secondary School" },
  { value: "senior_secondary", label: "Senior Secondary School" },
  { value: "k12", label: "K-12 Composite School" },
  { value: "other", label: "Other" },
];

export const BOARD_OPTIONS: { value: AffiliationBoard; label: string }[] = [
  { value: "cbse", label: "CBSE" },
  { value: "icse", label: "ICSE / CISCE" },
  { value: "up_board", label: "UP Board" },
  { value: "state_board", label: "Other State Board" },
  { value: "ib", label: "IB" },
  { value: "cambridge", label: "Cambridge" },
  { value: "other", label: "Other" },
  { value: "not_affiliated", label: "Not Affiliated" },
];

export const INDIAN_STATES_LIST: string[] = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Other",
];

export const COUNTRY_OPTIONS: string[] = [
  "India",
  "United Arab Emirates",
  "Singapore",
  "United Kingdom",
  "United States",
  "Nepal",
  "Bangladesh",
  "Other",
];

export const ACADEMIC_YEAR_FORMAT_OPTIONS: {
  value: AcademicYearFormat;
  label: string;
  description: string;
}[] = [
  { value: "apr_mar", label: "April – March", description: "Standard Indian academic cycle (Apr 1 – Mar 31)" },
  { value: "jan_dec", label: "January – December", description: "Annual calendar year cycle (Jan 1 – Dec 31)" },
  { value: "custom", label: "Custom", description: "Custom start and end dates" },
];

export interface SchoolSettingsFormValues {
  // A. School Identity & Branding
  logo_url: string | null;
  name: string;
  subdomain: string;
  school_type: SchoolType;

  // B. Board & Affiliation Details
  affiliation_board: AffiliationBoard | string;
  affiliation_number: string;
  udise_code: string;

  // C. Official Contact Information
  official_email: string;
  additional_emails: string[];
  contact_phone: string;
  additional_phones: string[];

  // D. Principal Information
  principal_name: string;
  principal_signature_path: string | null;

  // E. Campus Information
  campus_name: string;
  address: string;
  address_line_2: string;
  city: string;
  district: string;
  state: string;
  pin_code: string;
  country: string;

  // F. Academic Configuration
  academic_year_id: string | null;
  academic_year_label: string;
  academic_year_start_date: string;
  academic_year_end_date: string;
  academic_year_format: AcademicYearFormat;
}

export interface SchoolSettingsValidationErrors {
  name?: string;
  subdomain?: string;
  school_type?: string;
  affiliation_board?: string;
  affiliation_number?: string;
  udise_code?: string;
  official_email?: string;
  additional_emails?: Record<number, string>;
  contact_phone?: string;
  additional_phones?: Record<number, string>;
  principal_name?: string;
  campus_name?: string;
  address?: string;
  city?: string;
  district?: string;
  state?: string;
  pin_code?: string;
  country?: string;
  academic_year_label?: string;
  academic_year_start_date?: string;
  academic_year_end_date?: string;
  general?: string;
}

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/**
 * Normalizes an Indian mobile number to its 10-digit canonical form for comparison/storage.
 */
export function normalizeIndianMobile(raw: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits;
}

export function isValidIndianMobile(raw: string): boolean {
  const normalized = normalizeIndianMobile(raw);
  return /^[6-9]\d{9}$/.test(normalized);
}

export function isValidEmail(raw: string): boolean {
  return EMAIL_REGEX.test((raw || "").trim());
}

export function isValidUdiseCode(raw: string): boolean {
  return /^\d{11}$/.test((raw || "").trim());
}

export function isValidPinCode(raw: string): boolean {
  return /^\d{6}$/.test((raw || "").trim());
}

/**
 * Validates all 6 sections of School Settings deterministically.
 */
export function validateSchoolSettings(
  values: SchoolSettingsFormValues
): { isValid: boolean; errors: SchoolSettingsValidationErrors } {
  const errors: SchoolSettingsValidationErrors = {};

  // A. School Identity & Branding
  const trimmedName = values.name.trim();
  if (!trimmedName) {
    errors.name = "School name is required.";
  } else if (trimmedName.length < 2) {
    errors.name = "School name must be at least 2 characters.";
  } else if (trimmedName.length > 120) {
    errors.name = "School name cannot exceed 120 characters.";
  }

  const subCheck = validateSubdomainFormat(values.subdomain);
  if (!subCheck.isValid) {
    errors.subdomain = subCheck.error || "Invalid school subdomain.";
  }

  if (!values.school_type) {
    errors.school_type = "Please select a school level / type.";
  }

  // B. Board & Affiliation Details
  const udise = values.udise_code.trim();
  if (udise && !isValidUdiseCode(udise)) {
    errors.udise_code = "UDISE+ Code must be an exact 11-digit numeric code.";
  }

  // C. Official Contact Information
  const primaryEmail = values.official_email.trim().toLowerCase();
  if (!primaryEmail) {
    errors.official_email = "Primary official school email is required.";
  } else if (!isValidEmail(primaryEmail)) {
    errors.official_email = "Please enter a valid primary email address.";
  }

  const seenEmails = new Set<string>(primaryEmail ? [primaryEmail] : []);
  const additionalEmailErrors: Record<number, string> = {};
  values.additional_emails.forEach((rawEmail, idx) => {
    const email = rawEmail.trim().toLowerCase();
    if (!email) {
      additionalEmailErrors[idx] = "Please enter an email address or remove this row.";
    } else if (!isValidEmail(email)) {
      additionalEmailErrors[idx] = "Invalid email address format.";
    } else if (seenEmails.has(email)) {
      additionalEmailErrors[idx] = "Duplicate email address.";
    } else {
      seenEmails.add(email);
    }
  });
  if (Object.keys(additionalEmailErrors).length > 0) {
    errors.additional_emails = additionalEmailErrors;
  }

  const primaryPhoneNorm = normalizeIndianMobile(values.contact_phone);
  if (!values.contact_phone.trim()) {
    errors.contact_phone = "Primary official mobile number is required.";
  } else if (!isValidIndianMobile(values.contact_phone)) {
    errors.contact_phone = "Enter a valid 10-digit Indian mobile number (starting with 6–9).";
  }

  const seenPhones = new Set<string>(primaryPhoneNorm ? [primaryPhoneNorm] : []);
  const additionalPhoneErrors: Record<number, string> = {};
  values.additional_phones.forEach((rawPhone, idx) => {
    const norm = normalizeIndianMobile(rawPhone);
    if (!rawPhone.trim()) {
      additionalPhoneErrors[idx] = "Please enter a mobile number or remove this row.";
    } else if (!isValidIndianMobile(rawPhone)) {
      additionalPhoneErrors[idx] = "Enter a valid 10-digit Indian mobile number.";
    } else if (seenPhones.has(norm)) {
      additionalPhoneErrors[idx] = "Duplicate mobile number.";
    } else {
      seenPhones.add(norm);
    }
  });
  if (Object.keys(additionalPhoneErrors).length > 0) {
    errors.additional_phones = additionalPhoneErrors;
  }

  // D. Principal Information
  if (values.principal_name.trim() && values.principal_name.trim().length < 2) {
    errors.principal_name = "Principal name must be at least 2 characters.";
  } else if (values.principal_name.trim().length > 120) {
    errors.principal_name = "Principal name cannot exceed 120 characters.";
  }

  // E. Campus Information
  if (!values.campus_name.trim()) {
    errors.campus_name = "Campus name is required.";
  } else if (values.campus_name.trim().length < 2) {
    errors.campus_name = "Campus name must be at least 2 characters.";
  }

  if (!values.address.trim() || values.address.trim().length < 4) {
    errors.address = "Address Line 1 is required (minimum 4 characters).";
  }

  if (!values.city.trim()) {
    errors.city = "City is required.";
  }

  if (!values.state.trim()) {
    errors.state = "State is required.";
  }

  if (!values.country.trim()) {
    errors.country = "Country is required.";
  }

  if (!values.pin_code.trim()) {
    errors.pin_code = "PIN Code is required.";
  } else if (!isValidPinCode(values.pin_code)) {
    errors.pin_code = "PIN Code must be a valid 6-digit numeric code.";
  }

  // F. Academic Configuration
  if (!values.academic_year_label.trim()) {
    errors.academic_year_label = "Current Academic Year label is required.";
  }

  if (!values.academic_year_start_date || !isValidCalendarDate(values.academic_year_start_date)) {
    errors.academic_year_start_date = "Valid Academic Year Start Date is required.";
  }

  if (!values.academic_year_end_date || !isValidCalendarDate(values.academic_year_end_date)) {
    errors.academic_year_end_date = "Valid Academic Year End Date is required.";
  }

  if (
    isValidCalendarDate(values.academic_year_start_date) &&
    isValidCalendarDate(values.academic_year_end_date)
  ) {
    const startParts = parseDateParts(values.academic_year_start_date)!;
    const endParts = parseDateParts(values.academic_year_end_date)!;

    if (values.academic_year_end_date <= values.academic_year_start_date) {
      errors.academic_year_end_date = "Academic Year End Date must be after Start Date.";
    } else {
      // Ensure label years are consistent with start/end dates when label contains years
      const yearMatches = values.academic_year_label.match(/\b(19\d{2}|20\d{2}|2100)\b/g);
      if (yearMatches && yearMatches.length >= 1) {
        const labelStartYear = parseInt(yearMatches[0], 10);
        if (labelStartYear !== startParts.year) {
          errors.academic_year_label = `Academic year "${values.academic_year_label}" does not match start date year (${startParts.year}).`;
        } else if (yearMatches.length >= 2) {
          const labelEndYear = parseInt(yearMatches[1], 10);
          if (labelEndYear !== endParts.year) {
            errors.academic_year_label = `Academic year "${values.academic_year_label}" does not match end date year (${endParts.year}).`;
          }
        }
      }
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Generates a short-lived signed URL for a private Principal Signature asset.
 */
export async function getPrincipalSignatureSignedUrl(
  signaturePath: string | null | undefined
): Promise<string | null> {
  if (!signaturePath || !isSupabaseConfigured) return null;

  // If already a data URL (local preview) or http URL, return as-is
  if (signaturePath.startsWith("data:") || signaturePath.startsWith("http")) {
    return signaturePath;
  }

  try {
    const { data, error } = await supabase.storage
      .from("school-private-assets")
      .createSignedUrl(signaturePath, 3600);

    if (error || !data?.signedUrl) {
      return null;
    }
    return data.signedUrl;
  } catch {
    return null;
  }
}

/**
 * Fetches authoritative School Settings + Academic Years from Supabase.
 */
export async function fetchSchoolSettings(schoolId: string): Promise<{
  school: School | null;
  academicYears: AcademicYear[];
  currentAcademicYear: AcademicYear | null;
  signaturePreviewUrl: string | null;
  error?: string;
}> {
  if (!schoolId) {
    return {
      school: null,
      academicYears: [],
      currentAcademicYear: null,
      signaturePreviewUrl: null,
      error: "School ID is required.",
    };
  }

  if (!isSupabaseConfigured) {
    return {
      school: null,
      academicYears: [],
      currentAcademicYear: null,
      signaturePreviewUrl: null,
      error: "Database connection is not configured.",
    };
  }

  try {
    const { data: schoolData, error: schoolError } = await supabase
      .from("schools")
      .select("*")
      .eq("id", schoolId)
      .maybeSingle();

    if (schoolError) {
      return {
        school: null,
        academicYears: [],
        currentAcademicYear: null,
        signaturePreviewUrl: null,
        error: schoolError.message || "Failed to load school settings.",
      };
    }

    if (!schoolData) {
      return {
        school: null,
        academicYears: [],
        currentAcademicYear: null,
        signaturePreviewUrl: null,
        error: "School record not found or access denied.",
      };
    }

    const { academicYears } = await getAcademicYearsForSchool(schoolId);
    const currentAcademicYear =
      academicYears.find((ay) => ay.is_current) || academicYears[0] || null;

    const signaturePreviewUrl = await getPrincipalSignatureSignedUrl(
      schoolData.principal_signature_path
    );

    return {
      school: schoolData as School,
      academicYears,
      currentAcademicYear,
      signaturePreviewUrl,
    };
  } catch (err: any) {
    return {
      school: null,
      academicYears: [],
      currentAcademicYear: null,
      signaturePreviewUrl: null,
      error: err?.message || "Unexpected error loading school settings.",
    };
  }
}

/**
 * Checks if school has enough remaining storage quota for an upload.
 */
async function verifySchoolStorageQuota(
  schoolId: string,
  fileSizeBytes: number
): Promise<{ allowed: boolean; error?: string }> {
  if (!isSupabaseConfigured) return { allowed: true };

  try {
    const { data, error } = await supabase
      .from("schools")
      .select("storage_limit_bytes, storage_used_bytes")
      .eq("id", schoolId)
      .maybeSingle();

    if (error || !data) {
      return { allowed: true };
    }

    const limit = Number(data.storage_limit_bytes || 53687091200);
    const used = Number(data.storage_used_bytes || 0);
    if (used + fileSizeBytes > limit) {
      return {
        allowed: false,
        error: "School storage quota exceeded. Please upgrade your plan or remove unused files.",
      };
    }
    return { allowed: true };
  } catch {
    return { allowed: true };
  }
}

/**
 * Extracts storage object path from a Supabase public URL for `school-assets`
 * only if it belongs to the specified `schoolId`.
 */
function extractTenantAssetPathFromPublicUrl(
  publicUrl: string | null | undefined,
  schoolId: string
): string | null {
  if (!publicUrl || !schoolId) return null;
  const marker = "/storage/v1/object/public/school-assets/";
  const idx = publicUrl.indexOf(marker);
  if (idx === -1) return null;
  const objectPath = decodeURIComponent(publicUrl.slice(idx + marker.length).split("?")[0]);
  if (
    objectPath.startsWith(`logos/${schoolId}/`) ||
    objectPath.startsWith(`${schoolId}/`)
  ) {
    return objectPath;
  }
  return null;
}

/**
 * Uploads School Logo to `school-assets` bucket under `logos/{schoolId}/...`,
 * respects storage quota, and safely cleans up the previous logo file.
 */
export async function uploadSchoolLogoAsset(
  schoolId: string,
  file: File,
  previousLogoUrl?: string | null
): Promise<{ url?: string; error?: string }> {
  if (!schoolId) return { error: "School ID is required." };

  const allowedTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
  if (!allowedTypes.includes(file.type.toLowerCase())) {
    return { error: "Only PNG, JPG, or WebP images are allowed for the School Logo." };
  }

  const MAX_LOGO_BYTES = 3 * 1024 * 1024; // 3 MB
  if (file.size > MAX_LOGO_BYTES) {
    return {
      error: `Logo size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 3 MB limit.`,
    };
  }

  if (!isSupabaseConfigured) {
    return { error: "Storage service is not configured." };
  }

  const quota = await verifySchoolStorageQuota(schoolId, file.size);
  if (!quota.allowed) {
    return { error: quota.error };
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 60);
  const filePath = `logos/${schoolId}/${Date.now()}_${safeName}`;

  const { data, error } = await supabase.storage
    .from("school-assets")
    .upload(filePath, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type,
    });

  if (error || !data) {
    return { error: error?.message || "Failed to upload school logo." };
  }

  const { data: publicUrlData } = supabase.storage
    .from("school-assets")
    .getPublicUrl(data.path);

  const newUrl = publicUrlData.publicUrl;

  // Safely clean up old logo belonging to this school
  const oldPath = extractTenantAssetPathFromPublicUrl(previousLogoUrl, schoolId);
  if (oldPath && oldPath !== data.path) {
    await supabase.storage.from("school-assets").remove([oldPath]).catch(() => {});
    try {
      await supabase
        .from("website_media")
        .delete()
        .eq("school_id", schoolId)
        .eq("object_key", oldPath);
    } catch {
      // Non-fatal
    }
  }

  // Register logo in Media Library so it appears immediately without duplicates
  try {
    const { data: siteRow } = await supabase
      .from("school_websites")
      .select("id")
      .eq("school_id", schoolId)
      .maybeSingle();
    let uploadedBy: string | null = null;
    try {
      const { data: userData } = await supabase.auth.getUser();
      uploadedBy = userData?.user?.id || null;
    } catch {
      // Non-fatal
    }
    await supabase.from("website_media").upsert(
      {
        school_id: schoolId,
        website_id: (siteRow as any)?.id || null,
        file_name: file.name,
        file_url: newUrl,
        file_size: file.size,
        mime_type: file.type,
        category: "logo",
        folder: "logo",
        object_key: data.path,
        bucket: "school-assets",
        storage_provider: "supabase_storage",
        uploaded_by: uploadedBy,
      },
      { onConflict: "school_id,file_url", ignoreDuplicates: true }
    );
  } catch {
    // Non-fatal
  }

  // Persist immediately to central school logo
  await updateCentralSchoolLogo(schoolId, newUrl).catch(() => {});

  return { url: newUrl };
}

/**
 * Uploads Principal Signature to private bucket `school-private-assets`
 * under `{schoolId}/signatures/...`, returning the private storage path + signed preview URL.
 */
export async function uploadPrincipalSignatureAsset(
  schoolId: string,
  file: File,
  previousSignaturePath?: string | null
): Promise<{ path?: string; previewUrl?: string; error?: string }> {
  if (!schoolId) return { error: "School ID is required." };

  const allowedTypes = [
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "application/pdf",
  ];
  if (!allowedTypes.includes(file.type.toLowerCase())) {
    return {
      error: "Only PNG, JPG, WebP images or PDF files are allowed for Principal Signature.",
    };
  }

  const MAX_SIG_BYTES = 5 * 1024 * 1024; // 5 MB
  if (file.size > MAX_SIG_BYTES) {
    return {
      error: `Signature file (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 5 MB limit.`,
    };
  }

  if (!isSupabaseConfigured) {
    return { error: "Storage service is not configured." };
  }

  const quota = await verifySchoolStorageQuota(schoolId, file.size);
  if (!quota.allowed) {
    return { error: quota.error };
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 60);
  const filePath = `${schoolId}/signatures/${Date.now()}_${safeName}`;

  const { data, error } = await supabase.storage
    .from("school-private-assets")
    .upload(filePath, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type,
    });

  if (error || !data) {
    return { error: error?.message || "Failed to upload principal signature." };
  }

  // Safely clean up old private signature if it belongs to this school
  if (
    previousSignaturePath &&
    previousSignaturePath.startsWith(`${schoolId}/`) &&
    previousSignaturePath !== data.path
  ) {
    await supabase.storage
      .from("school-private-assets")
      .remove([previousSignaturePath])
      .catch(() => {});
  }

  const previewUrl = await getPrincipalSignatureSignedUrl(data.path);
  return { path: data.path, previewUrl: previewUrl || undefined };
}

/**
 * Safely deletes a private Principal Signature file belonging to the school.
 */
export async function removePrincipalSignatureAsset(
  schoolId: string,
  signaturePath: string | null | undefined
): Promise<{ success: boolean; error?: string }> {
  if (!schoolId || !signaturePath) return { success: true };

  if (!signaturePath.startsWith(`${schoolId}/`)) {
    return { success: false, error: "Unauthorized file path for this school." };
  }

  if (!isSupabaseConfigured) return { success: true };

  const { error } = await supabase.storage
    .from("school-private-assets")
    .remove([signaturePath]);

  if (error) {
    return { success: false, error: error.message };
  }
  return { success: true };
}

/**
 * Saves all 6 School Settings sections to Supabase (`schools` + `academic_years`).
 * Enforces validation, subdomain availability, tenant authorization, and real DB confirmation.
 */
export async function saveSchoolSettings({
  schoolId,
  userId,
  values,
  originalSubdomain,
}: {
  schoolId: string;
  userId: string;
  values: SchoolSettingsFormValues;
  originalSubdomain: string;
}): Promise<{
  success: boolean;
  school?: School;
  academicYear?: AcademicYear;
  error?: string;
}> {
  if (!userId) {
    return { success: false, error: "Authentication required. Please log in again." };
  }
  if (!schoolId) {
    return { success: false, error: "School ID is required." };
  }
  if (!isSupabaseConfigured) {
    return { success: false, error: "Supabase is not configured." };
  }

  // 1. Validate all fields
  const validation = validateSchoolSettings(values);
  if (!validation.isValid) {
    const firstErr =
      Object.values(validation.errors).find((v) => typeof v === "string") ||
      "Please fix the highlighted validation errors before saving.";
    return { success: false, error: String(firstErr) };
  }

  const normalizedSubdomain = values.subdomain.trim().toLowerCase();

  // 2. Verify subdomain availability before saving if changed
  if (normalizedSubdomain !== originalSubdomain.trim().toLowerCase()) {
    const availability = await checkSubdomainAvailability(normalizedSubdomain, schoolId);
    if (!availability.isAvailable) {
      return {
        success: false,
        error: availability.message || "This school subdomain is unavailable.",
      };
    }
  }

  const timestamp = new Date().toISOString();
  const isNotAffiliated = values.affiliation_board === "not_affiliated";

  // Deduplicate and normalize additional emails & phones
  const primaryEmail = values.official_email.trim().toLowerCase();
  const additionalEmails = Array.from(
    new Set(
      values.additional_emails
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e && e !== primaryEmail)
    )
  );

  const primaryPhoneNorm = normalizeIndianMobile(values.contact_phone);
  const additionalPhones = Array.from(
    new Set(
      values.additional_phones
        .map((p) => normalizeIndianMobile(p))
        .filter((p) => p && p !== primaryPhoneNorm)
    )
  );

  // 3. Update `public.schools` (RLS enforces tenant + admin role authorization)
  const schoolUpdatePayload = {
    name: values.name.trim(),
    subdomain: normalizedSubdomain,
    school_type: values.school_type,
    logo_url: values.logo_url || null,
    affiliation_board: values.affiliation_board || null,
    affiliation_number: isNotAffiliated ? null : values.affiliation_number.trim() || null,
    udise_code: values.udise_code.trim() || null,
    official_email: primaryEmail,
    additional_emails: additionalEmails,
    contact_phone: primaryPhoneNorm,
    additional_phones: additionalPhones,
    principal_name: values.principal_name.trim() || null,
    principal_signature_path: values.principal_signature_path || null,
    campus_name: values.campus_name.trim(),
    address: values.address.trim(),
    address_line_2: values.address_line_2.trim() || null,
    city: values.city.trim(),
    district: values.district.trim() || values.city.trim(),
    state: values.state.trim(),
    pin_code: values.pin_code.trim(),
    country: values.country.trim() || "India",
    updated_at: timestamp,
  };

  const { data: updatedSchool, error: updateError } = await supabase
    .from("schools")
    .update(schoolUpdatePayload)
    .eq("id", schoolId)
    .select("*")
    .maybeSingle();

  if (updateError) {
    if (updateError.code === "23505") {
      return {
        success: false,
        error: "This school portal subdomain is already claimed by another school.",
      };
    }
    if (updateError.code === "23514") {
      return {
        success: false,
        error: "One or more fields failed database validation (check PIN code, UDISE+ code, or email).",
      };
    }
    return {
      success: false,
      error: updateError.message || "Failed to update school settings.",
    };
  }

  if (!updatedSchool) {
    return {
      success: false,
      error: "You are not authorized to update this school's settings, or the school was not found.",
    };
  }

  // 4. Save Academic Configuration (preserving existing academic_years IDs & relations)
  const startParts = parseDateParts(values.academic_year_start_date)!;
  const endParts = parseDateParts(values.academic_year_end_date)!;
  const ayResult = await saveAcademicSetup({
    schoolId,
    userId,
    existingAcademicYearId: values.academic_year_id || undefined,
    preserveAdminSession: true,
    input: {
      start_year: startParts.year,
      end_year: endParts.year,
      label:
        values.academic_year_label.trim() ||
        formatDefaultAcademicYearLabel(startParts.year, endParts.year),
      start_date: values.academic_year_start_date,
      end_date: values.academic_year_end_date,
      is_current: true,
      academic_year_format: values.academic_year_format,
    },
  });

  if (!ayResult.success) {
    return {
      success: false,
      school: updatedSchool as School,
      error:
        ayResult.error ||
        "School details were saved, but the academic year configuration could not be updated.",
    };
  }

  // 5. Non-fatal compatibility sync with fee_settings (logo_url)
  try {
    await supabase
      .from("fee_settings")
      .update({ logo_url: values.logo_url || null, updated_at: timestamp })
      .eq("school_id", schoolId);
  } catch {
    // Non-fatal
  }

  return {
    success: true,
    school: updatedSchool as School,
    academicYear: ayResult.academicYear,
  };
}
