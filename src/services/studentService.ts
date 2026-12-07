/**
 * Students Service Layer
 * 
 * Handles:
 * - Student CRUD operations with tenant scoping
 * - Admission wizard transaction
 * - Parent lookup and linking
 * - Document Vault operations
 * - Medical record access (permission-gated)
 * - Aadhaar reveal with audit
 * - Student enrollment management
 * - Drafts autosave
 * - Duplicate detection
 * - Audit logging
 */

import { supabase, isSupabaseConfigured } from "../lib/supabase";
import {
  recordPreviousYearBalance,
  normalizeAcademicYearLabel,
} from "./previousFeeBalanceService";

function toPostgresByteaHex(value: string): string {
  const bytes = new TextEncoder().encode(value);
  return "\\x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromPostgresByteaHex(value: string): string {
  if (!value || !value.startsWith("\\x")) return value;
  const hex = value.slice(2);
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return new TextDecoder().decode(bytes);
}
import {
  Student,
  StudentInput,
  StudentUpdateInput,
  StudentAddress,
  StudentAddressInput,
  Parent,
  ParentInput,
  ParentUpdateInput,
  StudentParent,
  StudentParentInput,
  StudentPreviousSchool,
  StudentPreviousSchoolInput,
  StudentAchievement,
  StudentAchievementInput,
  DocumentType,
  DocumentTypeInput,
  StudentDocument,
  StudentDocumentInput,
  StudentMedical,
  StudentMedicalInput,
  StudentEvent,
  StudentEventInput,
  StudentDraft,
  StudentDraftInput,
  StudentTransferCertificate,
  StudentTransferCertificateInput,
  ImportBatch,
  PromotionBatch,
  StudentEnrollment,
  StudentEnrollmentInput,
  Counter,
  AuditLog,
  CommunicationConsent,
  CommunicationConsentInput,
  NotificationOutbox,
  NotificationOutboxInput,
  StudentSibling,
  StudentListParams,
  StudentListResponse,
  StudentListItem,
  StudentProfile,
  DuplicateCheckResult,
  DuplicateCheckMatch,
  ParentLookupResult,
  AdmissionWizardPayload,
  StudentPermissionKey,
  StudentSensitive,
  STUDENT_PERMISSIONS,
  STUDENT_ROLE_PERMISSIONS,
  ParentRelation,
  StudentSummaryData,
} from "../types/students";
import type { AcademicYear } from "../types/academic";
import type { SchoolClass, SchoolSection } from "../types/curriculum";
import {
  protectAadhaarViaApi,
  hashAadhaarViaApi,
  revealStudentAadhaarViaApi,
} from "../lib/sensitiveIdentityApi";
import { cleanAadhaar, maskAadhaar } from "../utils/aadhaarValidation";

async function loadOfflineNodeSensitiveCrypto(): Promise<
  typeof import("../utils/sensitiveCrypto") | null
> {
  if (
    typeof window !== "undefined" ||
    isSupabaseConfigured ||
    (typeof process !== "undefined" && process?.env?.NODE_ENV === "production")
  ) {
    return null;
  }
  const modPath = ["..", "utils", "sensitiveCrypto"].join("/");
  return import(/* @vite-ignore */ modPath);
}

async function sealAadhaarForStorage(
  schoolId: string,
  rawAadhaar: string
): Promise<{ aadhaar_enc: string; aadhaar_hash: string; aadhaar_last4: string }> {
  if (!isSupabaseConfigured && typeof window === "undefined") {
    const nodeCrypto = await loadOfflineNodeSensitiveCrypto();
    if (nodeCrypto) {
      const clean = cleanAadhaar(rawAadhaar);
      return {
        aadhaar_enc: nodeCrypto.encryptSensitive(clean).packed,
        aadhaar_hash: nodeCrypto.hashAadhaar(clean),
        aadhaar_last4: clean.slice(-4),
      };
    }
  }
  return protectAadhaarViaApi(schoolId, rawAadhaar);
}

async function computeAadhaarSearchHash(
  schoolId: string,
  rawAadhaar: string
): Promise<string> {
  if (!isSupabaseConfigured && typeof window === "undefined") {
    const nodeCrypto = await loadOfflineNodeSensitiveCrypto();
    if (nodeCrypto) {
      return nodeCrypto.hashAadhaar(rawAadhaar);
    }
  }
  const res = await hashAadhaarViaApi(schoolId, rawAadhaar);
  return res.aadhaar_hash;
}
import { feeService, createFeeService } from "./feeService";
import {
  createAssignment,
  changeAssignment,
  stopAssignment,
  getStudentTransportDetails,
  getActiveAssignmentForStudent,
} from "./transportAssignmentService";
import type { ServiceType, EnrichedStudentTransport } from "../types/transport";
import { checkSchoolStudentLimit } from "./studentOperationsService";

// Local storage fallbacks
const STUDENTS_CACHE_PREFIX = "myzkool_students_";
const PARENTS_CACHE_PREFIX = "myzkool_parents_";
const STUDENT_PARENTS_CACHE_PREFIX = "myzkool_student_parents_";
const STUDENT_ADDRESSES_CACHE_PREFIX = "myzkool_student_addresses_";
const STUDENT_DRAFTS_CACHE_PREFIX = "myzkool_student_drafts_";
const STUDENT_DOCUMENTS_CACHE_PREFIX = "myzkool_student_documents_";
const STUDENT_EVENTS_CACHE_PREFIX = "myzkool_student_events_";
const STUDENT_ENROLLMENTS_CACHE_PREFIX = "myzkool_student_enrollments_";
const COUNTERS_CACHE_PREFIX = "myzkool_counters_";
const AUDIT_LOGS_CACHE_PREFIX = "myzkool_audit_logs_";
const COMMUNICATION_CONSENTS_CACHE_PREFIX = "myzkool_communication_consents_";
const NOTIFICATION_OUTBOX_CACHE_PREFIX = "myzkool_notification_outbox_";
const STUDENT_SENSITIVE_CACHE_PREFIX = "myzkool_student_sensitive_";
const STUDENT_MEDICAL_CACHE_PREFIX = "myzkool_student_medical_";
const CLASSES_CACHE_PREFIX = "myzkool_classes_";
const SECTIONS_CACHE_PREFIX = "myzkool_sections_";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function isValidUuid(val: unknown): val is string {
  return typeof val === "string" && UUID_REGEX.test(val);
}

function getStudentsCacheKey(schoolId: string) {
  return `${STUDENTS_CACHE_PREFIX}${schoolId}`;
}

function getParentsCacheKey(schoolId: string) {
  return `${PARENTS_CACHE_PREFIX}${schoolId}`;
}

function getStudentParentsCacheKey(schoolId: string) {
  return `${STUDENT_PARENTS_CACHE_PREFIX}${schoolId}`;
}

function getStudentAddressesCacheKey(schoolId: string) {
  return `${STUDENT_ADDRESSES_CACHE_PREFIX}${schoolId}`;
}

function getStudentDraftsCacheKey(userId: string) {
  return `${STUDENT_DRAFTS_CACHE_PREFIX}${userId}`;
}

function getStudentDocumentsCacheKey(schoolId: string) {
  return `${STUDENT_DOCUMENTS_CACHE_PREFIX}${schoolId}`;
}

function getStudentSensitiveCacheKey(schoolId: string) {
  return `${STUDENT_SENSITIVE_CACHE_PREFIX}${schoolId}`;
}

function getStudentMedicalCacheKey(schoolId: string) {
  return `${STUDENT_MEDICAL_CACHE_PREFIX}${schoolId}`;
}

function getStudentEventsCacheKey(schoolId: string) {
  return `${STUDENT_EVENTS_CACHE_PREFIX}${schoolId}`;
}

function getStudentEnrollmentsCacheKey(schoolId: string) {
  return `${STUDENT_ENROLLMENTS_CACHE_PREFIX}${schoolId}`;
}

function getCountersCacheKey(schoolId: string) {
  return `${COUNTERS_CACHE_PREFIX}${schoolId}`;
}

function getAuditLogsCacheKey(schoolId: string) {
  return `${AUDIT_LOGS_CACHE_PREFIX}${schoolId}`;
}

function getCommunicationConsentsCacheKey(schoolId: string) {
  return `${COMMUNICATION_CONSENTS_CACHE_PREFIX}${schoolId}`;
}

function getClassesCacheKey(schoolId: string) {
  return `${CLASSES_CACHE_PREFIX}${schoolId}`;
}

function getSectionsCacheKey(schoolId: string) {
  return `${SECTIONS_CACHE_PREFIX}${schoolId}`;
}

function getNotificationOutboxCacheKey(schoolId: string) {
  return `${NOTIFICATION_OUTBOX_CACHE_PREFIX}${schoolId}`;
}

/**
 * Get current school ID from auth context
 * In a real app, this would come from the authenticated user's profile
 */
async function getCurrentSchoolId(): Promise<string | null> {
  if (!isSupabaseConfigured) {
    // For local development, try to get from localStorage
    try {
      const schoolId = localStorage.getItem("myzkool_current_school_id");
      return schoolId;
    } catch {
      return null;
    }
  }

  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    const { data: profile } = await supabase
      .from("profiles")
      .select("school_id")
      .eq("auth_id", user.id)
      .maybeSingle();

    return profile?.school_id || null;
  } catch {
    return null;
  }
}

/**
 * Safely resolves student permissions for a role, handling canonical
 * and database role aliases (e.g. school_admin <-> admin, super_admin <-> owner).
 */
export function getPermissionsForRole(role?: string | null): StudentPermissionKey[] {
  if (!role) return [];
  const normalized = role.toLowerCase().trim().replace(/[\s-]+/g, "_");
  if (STUDENT_ROLE_PERMISSIONS[normalized]) {
    return STUDENT_ROLE_PERMISSIONS[normalized];
  }
  if (normalized === "school_admin" || normalized === "admin") {
    return STUDENT_ROLE_PERMISSIONS.school_admin || STUDENT_ROLE_PERMISSIONS.admin || [];
  }
  if (normalized === "super_admin" || normalized === "owner") {
    return STUDENT_ROLE_PERMISSIONS.super_admin || STUDENT_ROLE_PERMISSIONS.owner || [];
  }
  return [];
}

function getStoredPermissions(): string | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem("myzkool_user_permissions") : null;
  } catch {
    return null;
  }
}

function getStoredRole(): string | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem("myzkool_user_role") : null;
  } catch {
    return null;
  }
}

/**
 * Check if current user has a specific permission
 */
async function hasPermission(permission: StudentPermissionKey): Promise<boolean> {
  const storedPerms = getStoredPermissions();
  const storedRole = getStoredRole();

  if (!isSupabaseConfigured) {
    // For local development, check localStorage
    try {
      if (storedPerms !== null) {
        const permissions = JSON.parse(storedPerms);
        return permissions.includes(permission);
      }
      return true;
    } catch {
      return true;
    }
  }

  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      try {
        if (storedRole) {
          const rolePermissions = getPermissionsForRole(storedRole);
          return rolePermissions.includes(permission);
        }
        if (storedPerms) {
          const permissions = JSON.parse(storedPerms);
          return permissions.includes(permission);
        }
      } catch { }
      return permission === "students.read";
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("role, school_id")
      .eq("auth_id", user.id)
      .maybeSingle();

    if (!profile) {
      try {
        const effectiveRole = storedRole || user.user_metadata?.role;
        if (effectiveRole) {
          const rolePermissions = getPermissionsForRole(effectiveRole);
          return rolePermissions.includes(permission);
        }
      } catch { }
      return permission === "students.read";
    }

    const rolePermissions = getPermissionsForRole(profile.role);
    return rolePermissions.includes(permission);
  } catch {
    return false;
  }
}

export function formatAdmissionNumber(year: number | string, seq: number): string {
  return `ADM-${year}-${String(seq).padStart(4, "0")}`;
}

export function parseCountersCache(cached: string | null): Record<string, number> {
  if (!cached) return {};
  try {
    const parsed = typeof cached === "string" ? JSON.parse(cached) : cached;
    if (Array.isArray(parsed)) {
      const map: Record<string, number> = {};
      for (const item of parsed) {
        if (item && typeof item === "object") {
          const k = item.key || item.name || item.id;
          if (k) {
            const raw = item.next_value ?? item.value ?? item.count ?? item.current_value;
            const num = Number(raw);
            map[k] = !isNaN(num) ? num : 1;
          }
        }
      }
      return map;
    }
    if (typeof parsed === "object" && parsed !== null) {
      const map: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "number") {
          map[k] = v;
        } else if (v && typeof v === "object") {
          const raw = (v as any).next_value ?? (v as any).value ?? (v as any).count ?? (v as any).current_value;
          const num = Number(raw);
          map[k] = !isNaN(num) ? num : 1;
        } else {
          const num = Number(v);
          map[k] = isNaN(num) ? 1 : num;
        }
      }
      return map;
    }
  } catch {}
  return {};
}

/**
 * Get next counter value (gap-free sequence)
 */
export async function getNextCounter(schoolId: string, key: string): Promise<{ value: number; error?: string }> {
  if (!schoolId || !key) {
    return { value: 0, error: "school_id and key are required" };
  }

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase.rpc("get_next_counter", {
        p_school_id: schoolId,
        p_key: key,
      });

      if (!error && data !== null) {
        return { value: Number(data) };
      }
      if (error) {
        if (error.message?.includes("UNAUTHORIZED") || error.code === "42501") {
          return { value: 0, error: error.message };
        }
        console.warn("Notice: get_next_counter RPC error, using fallback:", error.message);
      }
    } catch (e: any) {
      if (e?.message?.includes("UNAUTHORIZED")) {
        return { value: 0, error: e.message };
      }
      // Fall through to local storage
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getCountersCacheKey(schoolId);
    const cached = typeof localStorage !== "undefined" ? localStorage.getItem(cacheKey) : null;
    const counters = parseCountersCache(cached);
    const rawVal = counters[key];
    const nextValue = typeof rawVal === "number" && !isNaN(rawVal) ? rawVal : 1;
    counters[key] = nextValue + 1;
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(cacheKey, JSON.stringify(counters));
    }
    return { value: nextValue };
  } catch {
    return { value: 0, error: "Failed to get next counter value" };
  }
}

/**
 * Reserve a consecutive block of counter values atomically
 */
export async function reserveCounters(
  schoolId: string,
  key: string,
  count: number
): Promise<{ startValue: number; error?: string }> {
  if (!schoolId || !key || count <= 0) {
    return { startValue: 0, error: "Invalid parameters for reserveCounters" };
  }

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase.rpc("reserve_counters", {
        p_school_id: schoolId,
        p_key: key,
        p_count: count,
      });

      if (!error && data !== null) {
        return { startValue: Number(data) };
      }
      if (error) {
        if (error.message?.includes("UNAUTHORIZED") || error.code === "42501") {
          return { startValue: 0, error: error.message };
        }
        console.warn("Notice: reserve_counters RPC error, using fallback:", error.message);
      }
    } catch (e: any) {
      if (e?.message?.includes("UNAUTHORIZED")) {
        return { startValue: 0, error: e.message };
      }
      // Fall through
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getCountersCacheKey(schoolId);
    const cached = typeof localStorage !== "undefined" ? localStorage.getItem(cacheKey) : null;
    const counters = parseCountersCache(cached);
    const rawVal = counters[key];
    const startValue = typeof rawVal === "number" && !isNaN(rawVal) ? rawVal : 1;
    counters[key] = startValue + count;
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(cacheKey, JSON.stringify(counters));
    }
    return { startValue };
  } catch {
    return { startValue: 0, error: "Failed to reserve counter values" };
  }
}


/**
 * Create a new student (used by admission wizard)
 */
export async function createStudent(
  schoolId: string,
  input: StudentInput,
  actorId: string,
  actorRole: string
): Promise<{ student?: Student; error?: string }> {
  if (!schoolId) {
    return { error: "school_id is required" };
  }

  // Check permission
  const canWrite = await hasPermission("students.write");
  if (!canWrite) {
    return { error: "Insufficient permissions to create student" };
  }

  // Get admission number from counter if not provided
  let admissionNoStr = input.admission_no;
  if (!admissionNoStr) {
    const { value: admissionNo, error: counterError } = await getNextCounter(schoolId, "admission_no");
    if (counterError) {
      return { error: counterError };
    }
    admissionNoStr = formatAdmissionNumber(new Date().getFullYear(), admissionNo);
  }

  const timestamp = new Date().toISOString();

  const newStudent: Student = {
    id: crypto.randomUUID(),
    school_id: schoolId,
    admission_no: admissionNoStr,
    ...input,
    nationality: input.nationality || "Indian",
    is_rte: input.is_rte ?? false,
    status: "enrolled",
    created_at: timestamp,
    updated_at: timestamp,
    created_by: actorId,
    updated_by: actorId,
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("students")
        .insert(newStudent)
        .select()
        .single();

      if (!error && data) {
        // Log audit
        await logAudit({
          school_id: schoolId,
          actor_id: actorId,
          actor_role: actorRole,
          entity_type: "student",
          entity_id: data.id,
          action: "create",
          after: data as unknown as Record<string, unknown>,
          reason: "Student admitted via wizard",
        });

        return { student: data as Student };
      }
      if (error) {
        if (error.code === "23505" || error.message?.includes("admission_no") || error.message?.includes("unique")) {
          return { error: `A student with admission number '${newStudent.admission_no}' already exists in this school.` };
        }
        return { error: error.message || "Failed to create student" };
      }
      return { error: "Failed to create student" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getStudentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const students: Student[] = cached ? JSON.parse(cached) : [];
    const duplicate = students.find((s) => s.admission_no === newStudent.admission_no);
    if (duplicate) {
      return { error: `A student with admission number '${newStudent.admission_no}' already exists in this school.` };
    }
    students.push(newStudent);
    localStorage.setItem(cacheKey, JSON.stringify(students));
    return { student: newStudent };
  } catch {
    return { error: "Failed to create student" };
  }
}

/**
 * Get student by ID
 */
export async function getStudentById(
  schoolId: string,
  studentId: string
): Promise<{ student?: Student; error?: string }> {
  if (!schoolId || !studentId) {
    return { error: "school_id and student_id are required" };
  }

  // Check permission
  const canRead = await hasPermission("students.read");
  if (!canRead) {
    return { error: "Insufficient permissions to view student" };
  }

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("students")
        .select("*")
        .eq("id", studentId)
        .eq("school_id", schoolId)
        .single();

      if (!error && data) {
        return { student: data as Student };
      }
      return { error: error?.message || "Student not found" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getStudentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const students: Student[] = cached ? JSON.parse(cached) : [];
    const student = students.find(s => s.id === studentId);
    if (student) {
      return { student };
    }
    return { error: "Student not found" };
  } catch {
    return { error: "Failed to get student" };
  }
}

/**
 * Computes verified summary metrics for Students management page:
 * - Total Students (all registered, non-deleted in school)
 * - Active Students (enrolled, non-deleted in school)
 * - New Admissions (admitted in active academic year or new admission type)
 * - Pending Fees (canonical financial model: students with positive balance_paise in student_dues)
 */
export async function getStudentSummaryMetrics(
  schoolId: string,
  academicYearId?: string,
  academicYearStartDate?: string
): Promise<{ metrics?: StudentSummaryData; error?: string }> {
  if (!schoolId) {
    return { error: "school_id is required" };
  }

  // 1. Supabase Query
  if (isSupabaseConfigured) {
    try {
      // 1. Total Students
      const totalPromise = supabase
        .from("students")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId)
        .is("deleted_at", null);

      // 2. Enrolled Students
      const enrolledPromise = supabase
        .from("students")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId)
        .eq("status", "enrolled")
        .is("deleted_at", null);

      // 3. New Admissions
      let newAdmissionsQuery = supabase
        .from("students")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId)
        .is("deleted_at", null);

      if (academicYearStartDate) {
        newAdmissionsQuery = newAdmissionsQuery.gte("admission_date", academicYearStartDate);
      } else {
        newAdmissionsQuery = newAdmissionsQuery.eq("admission_type", "new");
      }

      // 4. Pending Fees: unique students with balance_paise > 0 and status in ('pending', 'partial')
      let duesQuery = supabase
        .from("student_dues")
        .select("student_id")
        .eq("school_id", schoolId)
        .in("status", ["pending", "partial"])
        .gt("balance_paise", 0);

      if (academicYearId) {
        duesQuery = duesQuery.eq("academic_year_id", academicYearId);
      }

      // 5. Inactive / On Hold Students
      const onHoldPromise = supabase
        .from("students")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId)
        .eq("status", "inactive")
        .is("deleted_at", null);

      // 6. Transferred Students
      const transferredPromise = supabase
        .from("students")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId)
        .eq("status", "transferred")
        .is("deleted_at", null);

      // 7. Left / Inactive (withdrawn, passed_out)
      const leftPromise = supabase
        .from("students")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId)
        .in("status", ["withdrawn", "passed_out"])
        .is("deleted_at", null);

      // 8. Classes & Enrollments for Students by Class Chart
      const classesPromise = supabase
        .from("classes")
        .select("id, name, sort_order")
        .eq("school_id", schoolId)
        .eq("status", "active")
        .order("sort_order", { ascending: true });

      let enrollmentsPromise = supabase
        .from("student_enrollments")
        .select("class_id, student_id")
        .eq("school_id", schoolId)
        .eq("status", "active");

      if (academicYearId) {
        enrollmentsPromise = enrollmentsPromise.eq("academic_year_id", academicYearId);
      }

      const [
        totalRes,
        enrolledRes,
        newAdmRes,
        duesRes,
        onHoldRes,
        transferredRes,
        leftRes,
        classesRes,
        enrollmentsRes,
      ] = await Promise.all([
        totalPromise,
        enrolledPromise,
        newAdmissionsQuery,
        duesQuery,
        onHoldPromise,
        transferredPromise,
        leftPromise,
        classesPromise,
        enrollmentsPromise,
      ]);

      const totalStudents = totalRes.count ?? 0;
      const enrolledCount = enrolledRes.count ?? 0;
      const newAdmissionsCount = newAdmRes.count ?? 0;
      const onHoldCount = onHoldRes.count ?? 0;
      const transferredCount = transferredRes.count ?? 0;
      const leftInactiveCount = leftRes.count ?? 0;

      let feePendingCount = 0;
      if (duesRes.data) {
        const uniqueStudentIds = new Set(duesRes.data.map((d: any) => d.student_id));
        feePendingCount = uniqueStudentIds.size;
      }

      // Map class strength from database
      const classStrength: { id: string; name: string; shortName: string; studentCount: number }[] = [];
      const enrollmentsByClass: Record<string, number> = {};
      (enrollmentsRes.data || []).forEach((row: any) => {
        if (row.class_id) {
          enrollmentsByClass[row.class_id] = (enrollmentsByClass[row.class_id] || 0) + 1;
        }
      });
      (classesRes.data || []).forEach((c: any) => {
        let shortName = c.name;
        const lower = c.name.toLowerCase().trim();
        if (lower.startsWith("class ")) {
          shortName = lower.replace("class ", "").trim();
        } else if (lower.startsWith("grade ")) {
          shortName = lower.replace("grade ", "").trim();
        } else if (lower === "nursery") {
          shortName = "Nur";
        } else if (lower === "lkg") {
          shortName = "LKG";
        } else if (lower === "ukg") {
          shortName = "UKG";
        }
        classStrength.push({
          id: c.id,
          name: c.name,
          shortName,
          studentCount: enrollmentsByClass[c.id] || 0,
        });
      });

      return {
        metrics: {
          totalStudents,
          enrolledCount,
          newAdmissionsCount,
          feePendingCount,
          onHoldCount,
          transferredCount,
          leftInactiveCount,
          classStrength,
        },
      };
    } catch (err: any) {
      console.warn("Notice: Supabase getStudentSummaryMetrics error, falling back to cache:", err?.message);
    }
  }

  // 2. Local storage fallback
  try {
    const sCacheKey = getStudentsCacheKey(schoolId);
    const sCached = typeof localStorage !== "undefined" ? localStorage.getItem(sCacheKey) : null;
    const allStudents: Student[] = sCached ? JSON.parse(sCached) : [];
    const activeStudents = allStudents.filter((s) => !s.deleted_at);

    const totalStudents = activeStudents.length;
    const enrolledCount = activeStudents.filter((s) => s.status === "enrolled").length;
    const newAdmissionsCount = activeStudents.filter((s) => {
      if (academicYearStartDate) {
        return s.admission_date >= academicYearStartDate;
      }
      return s.admission_type === "new";
    }).length;

    // Fees pending from student dues cache
    const duesCacheKey = `myzkool_student_dues_${schoolId}`;
    const duesCached = typeof localStorage !== "undefined" ? localStorage.getItem(duesCacheKey) : null;
    let feePendingCount = 0;
    if (duesCached) {
      const allDues: any[] = JSON.parse(duesCached);
      const pendingStudentIds = new Set<string>();
      for (const d of allDues) {
        if (
          d &&
          d.balance_paise > 0 &&
          (d.status === "pending" || d.status === "partial") &&
          (!academicYearId || d.academic_year_id === academicYearId)
        ) {
          if (d.student_id) pendingStudentIds.add(d.student_id);
        }
      }
      feePendingCount = pendingStudentIds.size;
    }

    const onHoldCount = activeStudents.filter((s) => s.status === "inactive").length;
    const transferredCount = activeStudents.filter((s) => s.status === "transferred").length;
    const leftInactiveCount = activeStudents.filter((s) => s.status === "withdrawn" || s.status === "passed_out").length;

    // Class strength fallback
    const cCacheKey = getClassesCacheKey(schoolId);
    const cCached = typeof localStorage !== "undefined" ? localStorage.getItem(cCacheKey) : null;
    const allClasses: any[] = cCached ? JSON.parse(cCached) : [];
    const enrCacheKey = getStudentEnrollmentsCacheKey(schoolId);
    const enrCached = typeof localStorage !== "undefined" ? localStorage.getItem(enrCacheKey) : null;
    const allEnrollments: any[] = enrCached ? JSON.parse(enrCached) : [];

    const enrollmentsByClass: Record<string, number> = {};
    allEnrollments.filter((e) => e.status === "active").forEach((e) => {
      if (e.class_id) enrollmentsByClass[e.class_id] = (enrollmentsByClass[e.class_id] || 0) + 1;
    });

    const classStrength = allClasses.map((c) => {
      let shortName = c.name;
      const lower = c.name.toLowerCase().trim();
      if (lower.startsWith("class ")) {
        shortName = lower.replace("class ", "").trim();
      } else if (lower === "nursery") {
        shortName = "Nur";
      } else if (lower === "lkg") {
        shortName = "LKG";
      } else if (lower === "ukg") {
        shortName = "UKG";
      }
      return {
        id: c.id,
        name: c.name,
        shortName,
        studentCount: enrollmentsByClass[c.id] || 0,
      };
    });

    return {
      metrics: {
        totalStudents,
        enrolledCount,
        newAdmissionsCount,
        feePendingCount,
        onHoldCount,
        transferredCount,
        leftInactiveCount,
        classStrength,
      },
    };
  } catch (err: any) {
    return { error: err?.message || "Failed to calculate summary metrics" };
  }
}

/**
 * List students with filters, search, and pagination
 */
export async function listStudents(
  schoolId: string,
  params: StudentListParams = {}
): Promise<{ response?: StudentListResponse; error?: string }> {
  if (!schoolId) {
    return { error: "school_id is required" };
  }

  const {
    search,
    class_id,
    section_id,
    status,
    gender,
    category,
    is_rte,
    has_dues,
    is_new_admission,
    academic_year_id,
    academic_year_start_date,
    limit = 50,
    page,
    offset,
    cursor,
    sort_by = "created_at",
    sort_order = "desc",
    userRole,
    teacherSectionIds,
    parentStudentIds,
  } = params;

  // Strict Class-Section validation: cannot specify a section without selecting a class
  if (section_id && !class_id) {
    return { error: "A class must be selected before filtering by section." };
  }

  // Check permission
  let canRead = true;
  if (userRole) {
    const rolePerms = getPermissionsForRole(userRole);
    canRead = rolePerms.includes("students.read");
  } else {
    canRead = await hasPermission("students.read");
  }
  if (!canRead) {
    return { error: "Insufficient permissions to list students" };
  }

  if (isSupabaseConfigured) {
    try {
      // Validate section belongs to selected class and school
      if (class_id && section_id) {
        const { data: sectionRow } = await supabase
          .from("sections")
          .select("id")
          .eq("id", section_id)
          .eq("class_id", class_id)
          .eq("school_id", schoolId)
          .maybeSingle();

        if (!sectionRow) {
          return {
            response: {
              data: [],
              total: 0,
              total_estimate: 0,
              page: page || 1,
              limit,
              total_pages: 0,
            },
          };
        }
      }

      // Pre-query parent search matches if search term provided
      let matchedParentStudentIds: string[] = [];
      if (search && search.trim()) {
        const sTerm = search.trim();
        const { data: matchedParents } = await supabase
          .from("parents")
          .select("id, student_parents(student_id)")
          .eq("school_id", schoolId)
          .is("deleted_at", null)
          .or(`full_name.ilike.%${sTerm}%,phone.ilike.%${sTerm}%`);

        if (matchedParents) {
          for (const p of matchedParents) {
            if (p.student_parents) {
              for (const sp of p.student_parents) {
                if (sp.student_id) matchedParentStudentIds.push(sp.student_id);
              }
            }
          }
        }
      }

      // Pre-query due students if has_dues requested
      let dueStudentIds: string[] | null = null;
      if (has_dues) {
        let duesQ = supabase
          .from("student_dues")
          .select("student_id")
          .eq("school_id", schoolId)
          .in("status", ["pending", "partial"])
          .gt("balance_paise", 0);

        if (academic_year_id) {
          duesQ = duesQ.eq("academic_year_id", academic_year_id);
        }

        const { data: duesData } = await duesQ;
        dueStudentIds = Array.from(new Set((duesData || []).map((d: any) => d.student_id)));
        if (dueStudentIds.length === 0) {
          return {
            response: {
              data: [],
              total: 0,
              total_estimate: 0,
              page: page || 1,
              limit,
              total_pages: 0,
            },
          };
        }
      }

      const isEnrFiltered = Boolean(class_id || section_id || (userRole === "teacher" && teacherSectionIds));
      const enrollJoin = isEnrFiltered
        ? `student_enrollments!student_enrollments_student_id_fkey!inner (
            class_id,
            section_id,
            class:classes!student_enrollments_class_id_fkey(name),
            section:sections(name)
          )`
        : `student_enrollments!student_enrollments_student_id_fkey (
            class_id,
            section_id,
            class:classes!student_enrollments_class_id_fkey(name),
            section:sections(name)
          )`;

      let query = supabase
        .from("students")
        .select(`
          *,
          ${enrollJoin},
          student_parents!student_parents_student_id_fkey (
            parent:parents!student_parents_parent_id_fkey(full_name, phone),
            is_primary_contact
          )
        `)
        .eq("school_id", schoolId)
        .is("deleted_at", null);

      // Deterministic ordering with secondary stable sort key
      query = query
        .order(sort_by, { ascending: sort_order === "asc" })
        .order("id", { ascending: true });

      // Role scoping (Spec A6 Rule 11)
      if (userRole === "teacher" && teacherSectionIds) {
        query = query.in("student_enrollments.section_id", teacherSectionIds);
      } else if (userRole === "parent" && parentStudentIds) {
        query = query.in("id", parentStudentIds);
      }

      // Apply filters
      if (search && search.trim()) {
        const sTerm = search.trim();
        if (matchedParentStudentIds.length > 0) {
          query = query.or(
            `first_name.ilike.%${sTerm}%,last_name.ilike.%${sTerm}%,admission_no.ilike.%${sTerm}%,sr_no.ilike.%${sTerm}%,id.in.(${matchedParentStudentIds.join(",")})`
          );
        } else {
          query = query.or(`first_name.ilike.%${sTerm}%,last_name.ilike.%${sTerm}%,admission_no.ilike.%${sTerm}%,sr_no.ilike.%${sTerm}%`);
        }
      }
      if (status) {
        query = query.eq("status", status);
      }
      if (gender) {
        query = query.eq("gender", gender);
      }
      if (category) {
        query = query.eq("category", category);
      }
      if (is_rte !== undefined) {
        query = query.eq("is_rte", is_rte);
      }
      if (class_id) {
        query = query.eq("student_enrollments.class_id", class_id);
      }
      if (section_id) {
        query = query.eq("student_enrollments.section_id", section_id);
      }
      if (dueStudentIds !== null) {
        query = query.in("id", dueStudentIds);
      }
      if (is_new_admission) {
        if (academic_year_start_date) {
          query = query.gte("admission_date", academic_year_start_date);
        } else {
          query = query.eq("admission_type", "new");
        }
      }

      // Server-side page or cursor pagination
      if (page !== undefined || offset !== undefined) {
        const currentPage = page !== undefined ? Math.max(1, page) : 1;
        const currentOffset = offset !== undefined ? offset : (currentPage - 1) * limit;
        query = query.range(currentOffset, currentOffset + limit - 1);
      } else if (cursor) {
        const cursorDate = new Date(cursor);
        if (sort_order === "desc") {
          query = query.lt("created_at", cursorDate.toISOString());
        } else {
          query = query.gt("created_at", cursorDate.toISOString());
        }
        query = query.limit(limit + 1);
      } else {
        query = query.limit(limit + 1);
      }

      const { data, error } = await query;

      if (!error && data) {
        const isOffsetMode = page !== undefined || offset !== undefined;
        const hasMore = !isOffsetMode && data.length > limit;
        const items = hasMore ? data.slice(0, limit) : data;

        const mappedItems: StudentListItem[] = items.map((item: any) => ({
          id: item.id,
          admission_no: item.admission_no,
          first_name: item.first_name,
          last_name: item.last_name,
          middle_name: item.middle_name,
          dob: item.dob,
          gender: item.gender,
          photo_path: item.photo_path,
          class_id: item.student_enrollments?.[0]?.class_id,
          class_name: item.student_enrollments?.[0]?.class?.name,
          section_id: item.student_enrollments?.[0]?.section_id,
          section_name: item.student_enrollments?.[0]?.section?.name,
          primary_parent_name: item.student_parents?.find((sp: any) => sp.is_primary_contact)?.parent?.full_name,
          primary_parent_phone: item.student_parents?.find((sp: any) => sp.is_primary_contact)?.parent?.phone,
          fee_status: null,
          transport_route: null,
          documents_pending_count: 0,
          status: item.status,
        }));

        // Fetch exact total count via COUNT query
        let totalCount = items.length;
        try {
          const countSelect = isEnrFiltered
            ? "id, student_enrollments!student_enrollments_student_id_fkey!inner(class_id, section_id)"
            : "id";
          let countQuery = supabase
            .from("students")
            .select(countSelect, { count: "exact", head: true })
            .eq("school_id", schoolId)
            .is("deleted_at", null);

          if (status) countQuery = countQuery.eq("status", status);
          if (gender) countQuery = countQuery.eq("gender", gender);
          if (category) countQuery = countQuery.eq("category", category);
          if (is_rte !== undefined) countQuery = countQuery.eq("is_rte", is_rte);
          if (class_id) countQuery = countQuery.eq("student_enrollments.class_id", class_id);
          if (section_id) countQuery = countQuery.eq("student_enrollments.section_id", section_id);
          if (dueStudentIds !== null) countQuery = countQuery.in("id", dueStudentIds);
          if (is_new_admission) {
            if (academic_year_start_date) {
              countQuery = countQuery.gte("admission_date", academic_year_start_date);
            } else {
              countQuery = countQuery.eq("admission_type", "new");
            }
          }
          if (search && search.trim()) {
            const sTerm = search.trim();
            if (matchedParentStudentIds.length > 0) {
              countQuery = (countQuery as any).or(
                `first_name.ilike.%${sTerm}%,last_name.ilike.%${sTerm}%,admission_no.ilike.%${sTerm}%,sr_no.ilike.%${sTerm}%,id.in.(${matchedParentStudentIds.join(",")})`
              );
            } else {
              countQuery = (countQuery as any).or(`first_name.ilike.%${sTerm}%,last_name.ilike.%${sTerm}%,admission_no.ilike.%${sTerm}%,sr_no.ilike.%${sTerm}%`);
            }
          }

          const { count } = await countQuery;
          if (count !== null && count !== undefined) totalCount = count;
        } catch {
          // Fall back to items.length
        }

        const currentPage = page !== undefined ? page : 1;
        const totalPages = Math.ceil(totalCount / limit);

        return {
          response: {
            data: mappedItems,
            next_cursor: hasMore ? items[items.length - 1].created_at : null,
            total_estimate: totalCount,
            total: totalCount,
            page: currentPage,
            limit,
            total_pages: totalPages,
          },
        };
      }

      console.warn("Supabase listStudents query error, falling back to cache:", error?.message);
    } catch (err: any) {
      console.warn("Supabase listStudents exception, falling back to cache:", err?.message);
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getStudentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    let students: Student[] = cached ? JSON.parse(cached) : [];

    // Hydrate enrollments for class and section filtering
    const enrKey = getStudentEnrollmentsCacheKey(schoolId);
    const enrCached = localStorage.getItem(enrKey);
    const enrollments: StudentEnrollment[] = enrCached ? JSON.parse(enrCached) : [];

    const spKey = getStudentParentsCacheKey(schoolId);
    const pKey = getParentsCacheKey(schoolId);
    const spCached = localStorage.getItem(spKey);
    const pCached = localStorage.getItem(pKey);
    const studentParents: StudentParent[] = spCached ? JSON.parse(spCached) : [];
    const parents: Parent[] = pCached ? JSON.parse(pCached) : [];

    // Curriculum classes and sections cache
    const secKey = `${SECTIONS_CACHE_PREFIX}${schoolId}`;
    const secCached = localStorage.getItem(secKey);
    const allSections: SchoolSection[] = secCached ? JSON.parse(secCached) : [];

    const clsKey = `${CLASSES_CACHE_PREFIX}${schoolId}`;
    const clsCached = localStorage.getItem(clsKey);
    const allClasses: SchoolClass[] = clsCached ? JSON.parse(clsCached) : [];

    // Validate section belongs to class
    if (class_id && section_id && allSections.length > 0) {
      const matchSec = allSections.find((s) => s.id === section_id && s.class_id === class_id);
      if (!matchSec) {
        return {
          response: {
            data: [],
            total: 0,
            total_estimate: 0,
            page: page || 1,
            limit,
            total_pages: 0,
          },
        };
      }
    }

    // Role scoping (Spec A6 Rule 11)
    if (userRole === "teacher") {
      const teacherSectionIdSet = teacherSectionIds ? new Set(teacherSectionIds) : null;
      const allowedStudentIdSet = new Set(
        enrollments
          .filter(e => teacherSectionIdSet ? teacherSectionIdSet.has(e.section_id || "") : false)
          .map(e => e.student_id)
      );
      students = students.filter(s => allowedStudentIdSet.has(s.id));
    } else if (userRole === "parent") {
      const parentStudentIdSet = parentStudentIds ? new Set(parentStudentIds) : null;
      students = students.filter(s => parentStudentIdSet ? parentStudentIdSet.has(s.id) : false);
    }

    // Filter deleted
    students = students.filter(s => !s.deleted_at);

    // Apply class and section filters
    if (class_id) {
      const classStudentIds = new Set(
        enrollments.filter((e) => e.class_id === class_id && (!section_id || e.section_id === section_id)).map((e) => e.student_id)
      );
      students = students.filter((s) => classStudentIds.has(s.id));
    } else if (section_id) {
      const sectionStudentIds = new Set(
        enrollments.filter((e) => e.section_id === section_id).map((e) => e.student_id)
      );
      students = students.filter((s) => sectionStudentIds.has(s.id));
    }

    // Search across student name, admission no, parent name, parent phone
    if (search && search.trim()) {
      const searchLower = search.trim().toLowerCase();
      const parentMatchedStudentIds = new Set<string>();

      for (const p of parents) {
        const matchesName = p.full_name && p.full_name.toLowerCase().includes(searchLower);
        const matchesPhone = p.phone && p.phone.includes(searchLower);
        if (matchesName || matchesPhone) {
          studentParents.filter((sp) => sp.parent_id === p.id).forEach((sp) => parentMatchedStudentIds.add(sp.student_id));
        }
      }

      students = students.filter(
        (s) =>
          s.first_name.toLowerCase().includes(searchLower) ||
          s.last_name.toLowerCase().includes(searchLower) ||
          s.admission_no.toLowerCase().includes(searchLower) ||
          (s.sr_no && s.sr_no.toLowerCase().includes(searchLower)) ||
          parentMatchedStudentIds.has(s.id)
      );
    }

    if (status) {
      students = students.filter(s => s.status === status);
    }
    if (gender) {
      students = students.filter(s => s.gender === gender);
    }
    if (category) {
      students = students.filter(s => s.category === category);
    }
    if (is_rte !== undefined) {
      students = students.filter(s => s.is_rte === is_rte);
    }

    // Has dues filter
    if (has_dues) {
      const duesKey = `myzkool_student_dues_${schoolId}`;
      const duesCached = localStorage.getItem(duesKey);
      const dues: any[] = duesCached ? JSON.parse(duesCached) : [];
      const dueStudentSet = new Set<string>();
      for (const d of dues) {
        if (
          d &&
          d.balance_paise > 0 &&
          (d.status === "pending" || d.status === "partial") &&
          (!academic_year_id || d.academic_year_id === academic_year_id)
        ) {
          if (d.student_id) dueStudentSet.add(d.student_id);
        }
      }
      students = students.filter((s) => dueStudentSet.has(s.id));
    }

    // New admissions filter
    if (is_new_admission) {
      students = students.filter((s) => {
        if (academic_year_start_date) {
          return s.admission_date >= academic_year_start_date;
        }
        return s.admission_type === "new";
      });
    }

    // Deterministic Sort
    students.sort((a, b) => {
      const aVal = a[sort_by as keyof Student];
      const bVal = b[sort_by as keyof Student];
      if (aVal < bVal) return sort_order === "asc" ? -1 : 1;
      if (aVal > bVal) return sort_order === "asc" ? 1 : -1;
      // Secondary stable key
      return a.id.localeCompare(b.id);
    });

    const totalMatchingCount = students.length;

    // Server-side page or cursor pagination
    let items: Student[] = [];
    let hasMore = false;
    const isOffsetMode = page !== undefined || offset !== undefined;

    if (isOffsetMode) {
      const currentPage = page !== undefined ? Math.max(1, page) : 1;
      const start = offset !== undefined ? offset : (currentPage - 1) * limit;
      items = students.slice(start, start + limit);
    } else {
      if (cursor) {
        const cursorDate = new Date(cursor);
        students = students.filter((s) => {
          const createdAt = new Date(s.created_at);
          return sort_order === "desc" ? createdAt < cursorDate : createdAt > cursorDate;
        });
      }
      hasMore = students.length > limit;
      items = hasMore ? students.slice(0, limit) : students;
    }

    const mappedItems: StudentListItem[] = items.map((item) => {
      const enr = enrollments.find((e) => e.student_id === item.id && e.status === "active");
      const sp = studentParents.find((p) => p.student_id === item.id && p.is_primary_contact);
      const parent = sp ? parents.find((p) => p.id === sp.parent_id) : null;
      const cls = enr?.class_id ? allClasses.find((c) => c.id === enr.class_id) : null;
      const sec = enr?.section_id ? allSections.find((s) => s.id === enr.section_id) : null;

      return {
        id: item.id,
        admission_no: item.admission_no,
        first_name: item.first_name,
        last_name: item.last_name,
        middle_name: item.middle_name,
        dob: item.dob,
        gender: item.gender,
        photo_path: item.photo_path,
        class_id: enr?.class_id || null,
        class_name: cls?.name || null,
        section_id: enr?.section_id || null,
        section_name: sec?.name || null,
        primary_parent_name: parent?.full_name || null,
        primary_parent_phone: parent?.phone || null,
        fee_status: null,
        transport_route: null,
        documents_pending_count: 0,
        status: item.status,
      };
    });

    const currentPage = page !== undefined ? page : 1;
    const totalPages = Math.ceil(totalMatchingCount / limit);

    return {
      response: {
        data: mappedItems,
        next_cursor: hasMore ? items[items.length - 1].created_at : null,
        total_estimate: totalMatchingCount,
        total: totalMatchingCount,
        page: currentPage,
        limit,
        total_pages: totalPages,
      },
    };
  } catch {
    return { error: "Failed to list students" };
  }
}

/**
 * Update student (field-level, audited)
 */
export async function updateStudent(
  schoolId: string,
  studentId: string,
  input: StudentUpdateInput,
  actorId: string,
  actorRole: string
): Promise<{ student?: Student; error?: string }> {
  if (!schoolId || !studentId) {
    return { error: "school_id and student_id are required" };
  }

  // Check permission
  const canWrite = await hasPermission("students.write");
  if (!canWrite) {
    return { error: "Insufficient permissions to update student" };
  }

  // Get current student for audit
  const { student: currentStudent, error: getError } = await getStudentById(schoolId, studentId);
  if (getError || !currentStudent) {
    return { error: getError || "Student not found" };
  }

  const timestamp = new Date().toISOString();
  const updatedStudent: Student = {
    ...currentStudent,
    ...input,
    updated_at: timestamp,
    updated_by: actorId,
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("students")
        .update(updatedStudent)
        .eq("id", studentId)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (!error && data) {
        // Log audit
        await logAudit({
          school_id: schoolId,
          actor_id: actorId,
          actor_role: actorRole,
          entity_type: "student",
          entity_id: studentId,
          action: "update",
          before: currentStudent as unknown as Record<string, unknown>,
          after: data as unknown as Record<string, unknown>,
          reason: "Student profile updated",
        });

        return { student: data as Student };
      }
      return { error: error?.message || "Failed to update student" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getStudentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const students: Student[] = cached ? JSON.parse(cached) : [];
    const index = students.findIndex(s => s.id === studentId);
    if (index !== -1) {
      students[index] = updatedStudent;
      localStorage.setItem(cacheKey, JSON.stringify(students));
      await logAudit({
        school_id: schoolId,
        actor_id: actorId,
        actor_role: actorRole,
        entity_type: "student",
        entity_id: studentId,
        action: "update",
        before: currentStudent as unknown as Record<string, unknown>,
        after: updatedStudent as unknown as Record<string, unknown>,
        reason: "Student profile updated",
      });
      return { student: updatedStudent };
    }
    return { error: "Student not found" };
  } catch {
    return { error: "Failed to update student" };
  }
}

/**
 * Check for duplicate students (delegates to checkStudentDuplicate)
 */
export async function checkDuplicateStudent(
  schoolId: string,
  firstName: string,
  lastName: string,
  dob: string,
  aadhaarHash?: string
): Promise<{ result?: DuplicateCheckResult; error?: string }> {
  const result = await checkStudentDuplicate(schoolId, {
    first_name: firstName,
    last_name: lastName,
    dob,
    aadhaar_number: aadhaarHash,
  });
  return { result };
}

/**
 * Create or link parent
 */
export async function createOrLinkParent(
  schoolId: string,
  input: ParentInput,
  actorId: string
): Promise<{ parent?: Parent; error?: string }> {
  if (!schoolId) {
    return { error: "school_id is required" };
  }

  // Normalize phone
  const normalizedPhone = input.phone.replace(/\D/g, "").slice(-10);

  // Check if parent already exists
  const { result: lookup } = await lookupParentByPhone(schoolId, normalizedPhone);
  if (lookup?.found && lookup.parent) {
    return { parent: lookup.parent };
  }

  // Create new parent
  const timestamp = new Date().toISOString();
  const newParent: Parent = {
    id: crypto.randomUUID(),
    school_id: schoolId,
    ...input,
    phone: normalizedPhone,
    created_at: timestamp,
    updated_at: timestamp,
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("parents")
        .insert(newParent)
        .select()
        .single();

      if (!error && data) {
        return { parent: data as Parent };
      }
      return { error: error?.message || "Failed to create parent" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getParentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const parents: Parent[] = cached ? JSON.parse(cached) : [];
    parents.push(newParent);
    localStorage.setItem(cacheKey, JSON.stringify(parents));
    return { parent: newParent };
  } catch {
    return { error: "Failed to create parent" };
  }
}

/**
 * Link student to parent
 */
export async function linkStudentParent(
  schoolId: string,
  input: StudentParentInput,
  actorId: string
): Promise<{ link?: StudentParent; error?: string }> {
  if (!schoolId) {
    return { error: "school_id is required" };
  }

  const timestamp = new Date().toISOString();
  const newLink: StudentParent = {
    id: crypto.randomUUID(),
    school_id: schoolId,
    student_id: input.student_id,
    parent_id: input.parent_id,
    relation: input.relation,
    is_primary_contact: input.is_primary_contact ?? false,
    is_fee_payer: input.is_fee_payer ?? false,
    is_emergency_contact: input.is_emergency_contact ?? false,
    can_pickup: input.can_pickup ?? false,
    lives_with: input.lives_with ?? true,
    created_at: timestamp,
    updated_at: timestamp,
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_parents")
        .insert(newLink)
        .select()
        .single();

      if (!error && data) {
        return { link: data as StudentParent };
      }
      return { error: error?.message || "Failed to link parent" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getStudentParentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const links: StudentParent[] = cached ? JSON.parse(cached) : [];
    links.push(newLink);
    localStorage.setItem(cacheKey, JSON.stringify(links));
    return { link: newLink };
  } catch {
    return { error: "Failed to link parent" };
  }
}

/**
 * Get student profile with all related data
 */
export async function getStudentProfile(
  schoolId: string,
  studentId: string
): Promise<{ profile?: StudentProfile; error?: string }> {
  if (!schoolId || !studentId) {
    return { error: "school_id and student_id are required" };
  }

  // Check permission
  const canRead = await hasPermission("students.read");
  if (!canRead) {
    return { error: "Insufficient permissions to view student profile" };
  }

  // Get base student
  const { student, error: studentError } = await getStudentById(schoolId, studentId);
  if (studentError || !student) {
    return { error: studentError || "Student not found" };
  }

  // Fetch all related data in parallel
  const [
    addressesRes,
    parentsRes,
    previousSchoolsRes,
    achievementsRes,
    documentsRes,
    medicalRes,
    eventsRes,
    enrollmentsRes,
    siblingsRes,
  ] = await Promise.all([
    getStudentAddresses(schoolId, studentId),
    getStudentParents(schoolId, studentId),
    getStudentPreviousSchools(schoolId, studentId),
    getStudentAchievements(schoolId, studentId),
    getStudentDocuments(schoolId, studentId),
    getStudentMedical(schoolId, studentId),
    getStudentEvents(schoolId, studentId),
    getStudentEnrollments(schoolId, studentId),
    getStudentSiblings(schoolId, studentId),
  ]);

  // Fetch sensitive summary (masked last4 + hash only, never raw ciphertext)
  let aadhaarLast4 = student.aadhaar_last4 || null;
  let aadhaarHash = student.aadhaar_hash || null;
  if (!aadhaarLast4) {
    try {
      if (isSupabaseConfigured) {
        const { data: sens } = await supabase
          .from("student_sensitive")
          .select("aadhaar_last4, aadhaar_hash")
          .eq("school_id", schoolId)
          .eq("student_id", studentId)
          .maybeSingle();
        if (sens) {
          aadhaarLast4 = sens.aadhaar_last4 || null;
          aadhaarHash = sens.aadhaar_hash || null;
        }
      } else {
        const cacheKey = getStudentSensitiveCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const list: StudentSensitive[] = cached ? JSON.parse(cached) : [];
        const rec = list.find((s) => s.student_id === studentId);
        if (rec) {
          aadhaarLast4 = rec.aadhaar_last4 || null;
          aadhaarHash = rec.aadhaar_hash || null;
        }
      }
    } catch { }
  }

  const { aadhaar_enc: _omitEnc, ...safeStudent } = student as any;
  const profile: StudentProfile = {
    ...safeStudent,
    aadhaar_last4: aadhaarLast4 || undefined,
    aadhaar_hash: aadhaarHash || undefined,
    addresses: addressesRes.addresses || [],
    parents: parentsRes.parents || [],
    previous_schools: previousSchoolsRes.previousSchools || [],
    achievements: achievementsRes.achievements || [],
    documents: documentsRes.documents || [],
    medical: medicalRes.medical || null,
    events: eventsRes.events || [],
    enrollments: enrollmentsRes.enrollments || [],
    siblings: siblingsRes.siblings || [],
  };

  return { profile };
}

// Helper functions for related data
export async function getStudentAddresses(schoolId: string, studentId: string): Promise<{ addresses?: StudentAddress[]; error?: string }> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_addresses")
        .select("*")
        .eq("school_id", schoolId)
        .eq("student_id", studentId);
      return { addresses: data as StudentAddress[] || [], error: error?.message };
    } catch (err) {
      return { error: String(err) };
    }
  }
  try {
    const cacheKey = getStudentAddressesCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const addresses: StudentAddress[] = cached ? JSON.parse(cached) : [];
    return { addresses: addresses.filter(a => a.student_id === studentId) };
  } catch {
    return { addresses: [] };
  }
}

async function getStudentParents(schoolId: string, studentId: string): Promise<{ parents?: (Parent & { relation: ParentRelation; is_primary_contact: boolean; is_fee_payer: boolean; is_emergency_contact: boolean; can_pickup: boolean; lives_with: boolean })[]; error?: string }> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_parents")
        .select(`
          *,
          parent:parents!student_parents_parent_id_fkey(*)
        `)
        .eq("school_id", schoolId)
        .eq("student_id", studentId);

      if (!error && data) {
        return {
          parents: data.map((sp: any) => ({
            ...sp.parent,
            relation: sp.relation,
            is_primary_contact: sp.is_primary_contact,
            is_fee_payer: sp.is_fee_payer,
            is_emergency_contact: sp.is_emergency_contact,
            can_pickup: sp.can_pickup,
            lives_with: sp.lives_with,
          }))
        };
      }
      return { parents: [], error: error?.message };
    } catch (err) {
      return { error: String(err) };
    }
  }
  try {
    const cacheKey = getStudentParentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const links: StudentParent[] = cached ? JSON.parse(cached) : [];
    const parentCacheKey = getParentsCacheKey(schoolId);
    const parentCached = localStorage.getItem(parentCacheKey);
    const parents: Parent[] = parentCached ? JSON.parse(parentCached) : [];

    const studentLinks = links.filter(l => l.student_id === studentId);
    const result = studentLinks.map(l => {
      const parent = parents.find(p => p.id === l.parent_id);
      return {
        ...parent!,
        relation: l.relation,
        is_primary_contact: l.is_primary_contact,
        is_fee_payer: l.is_fee_payer,
        is_emergency_contact: l.is_emergency_contact,
        can_pickup: l.can_pickup,
        lives_with: l.lives_with,
      };
    }).filter(Boolean);
    return { parents: result };
  } catch {
    return { parents: [] };
  }
}

async function getStudentPreviousSchools(schoolId: string, studentId: string): Promise<{ previousSchools?: StudentPreviousSchool[]; error?: string }> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_previous_schools")
        .select("*")
        .eq("school_id", schoolId)
        .eq("student_id", studentId);
      return { previousSchools: data as StudentPreviousSchool[] || [], error: error?.message };
    } catch (err) {
      return { error: String(err) };
    }
  }
  try {
    const cacheKey = `myzkool_student_previous_schools_${schoolId}`;
    const cached = typeof localStorage !== "undefined" ? localStorage.getItem(cacheKey) : null;
    const list: StudentPreviousSchool[] = cached ? JSON.parse(cached) : [];
    return { previousSchools: list.filter((p) => p.student_id === studentId) };
  } catch {
    return { previousSchools: [] };
  }
}

async function getStudentAchievements(schoolId: string, studentId: string): Promise<{ achievements?: StudentAchievement[]; error?: string }> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_achievements")
        .select("*")
        .eq("school_id", schoolId)
        .eq("student_id", studentId);
      return { achievements: data as StudentAchievement[] || [], error: error?.message };
    } catch (err) {
      return { error: String(err) };
    }
  }
  return { achievements: [] };
}

async function getStudentDocuments(schoolId: string, studentId: string): Promise<{ documents?: StudentDocument[]; error?: string }> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_documents")
        .select("*")
        .eq("school_id", schoolId)
        .eq("student_id", studentId);
      return { documents: data as StudentDocument[] || [], error: error?.message };
    } catch (err) {
      return { error: String(err) };
    }
  }
  try {
    const cacheKey = getStudentDocumentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const documents: StudentDocument[] = cached ? JSON.parse(cached) : [];
    return { documents: documents.filter(d => d.student_id === studentId) };
  } catch {
    return { documents: [] };
  }
}

export async function getStudentMedical(
  schoolId: string,
  studentId: string,
  callerPermissions?: StudentPermissionKey[]
): Promise<{ medical?: StudentMedical | null; error?: string; statusCode?: number }> {
  // Check medical read permission
  const canReadMedical = callerPermissions
    ? (callerPermissions.includes("students.medical.read") || callerPermissions.includes("students.reveal_sensitive"))
    : await hasPermission("students.medical.read");
  if (!canReadMedical) {
    return { medical: null, error: "FORBIDDEN: Missing students.medical.read permission", statusCode: 403 };
  }

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_medical")
        .select("*")
        .eq("school_id", schoolId)
        .eq("student_id", studentId)
        .maybeSingle();
      return { medical: (data as StudentMedical) || null, error: error?.message };
    } catch {
      return { medical: null };
    }
  }

  try {
    const cacheKey = getStudentMedicalCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const list: StudentMedical[] = cached ? JSON.parse(cached) : [];
    const medical = list.find(m => m.student_id === studentId) || null;
    return { medical };
  } catch {
    return { medical: null };
  }
}

export async function updateStudentMedical(
  schoolId: string,
  studentId: string,
  input: StudentMedicalInput,
  actorId: string,
  actorRole: string,
  callerPermissions?: StudentPermissionKey[]
): Promise<{ medical?: StudentMedical; error?: string; statusCode?: number }> {
  const canWriteMedical = callerPermissions
    ? callerPermissions.includes("students.medical.write")
    : await hasPermission("students.medical.write");
  if (!canWriteMedical) {
    return { error: "FORBIDDEN: Missing students.medical.write permission", statusCode: 403 };
  }

  const timestamp = new Date().toISOString();
  const medicalRecord: StudentMedical = {
    student_id: studentId,
    school_id: schoolId,
    ...input,
    updated_by: isValidUuid(actorId) ? actorId : undefined,
    updated_at: timestamp,
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_medical")
        .upsert(medicalRecord, { onConflict: "student_id" })
        .select()
        .single();
      if (error) {
        return { error: error.message || "Failed to save medical record." };
      }
      if (data) {
        await logAudit({
          school_id: schoolId,
          actor_id: actorId,
          actor_role: actorRole,
          entity_type: "student_medical",
          entity_id: studentId,
          action: "update_medical",
          reason: "Updated medical details",
        });
        return { medical: data as StudentMedical };
      }
      return { error: error?.message || "Failed to update medical details" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  try {
    const cacheKey = getStudentMedicalCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const list: StudentMedical[] = cached ? JSON.parse(cached) : [];
    const idx = list.findIndex(m => m.student_id === studentId);
    if (idx >= 0) {
      list[idx] = medicalRecord;
    } else {
      list.push(medicalRecord);
    }
    localStorage.setItem(cacheKey, JSON.stringify(list));
    await logAudit({
      school_id: schoolId,
      actor_id: actorId,
      actor_role: actorRole,
      entity_type: "student_medical",
      entity_id: studentId,
      action: "update_medical",
      reason: "Updated medical details",
    });
    return { medical: medicalRecord };
  } catch {
    return { error: "Failed to update medical details" };
  }
}

async function getStudentEvents(schoolId: string, studentId: string): Promise<{ events?: StudentEvent[]; error?: string }> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_events")
        .select("*")
        .eq("school_id", schoolId)
        .eq("student_id", studentId)
        .order("created_at", { ascending: false });
      return { events: data as StudentEvent[] || [], error: error?.message };
    } catch (err) {
      return { error: String(err) };
    }
  }
  try {
    const cacheKey = getStudentEventsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const events: StudentEvent[] = cached ? JSON.parse(cached) : [];
    return { events: events.filter(e => e.student_id === studentId).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()) };
  } catch {
    return { events: [] };
  }
}

async function getStudentEnrollments(schoolId: string, studentId: string): Promise<{ enrollments?: StudentEnrollment[]; error?: string }> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_enrollments")
        .select("*")
        .eq("school_id", schoolId)
        .eq("student_id", studentId);
      return { enrollments: data as StudentEnrollment[] || [], error: error?.message };
    } catch (err) {
      return { error: String(err) };
    }
  }
  try {
    const cacheKey = getStudentEnrollmentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const enrollments: StudentEnrollment[] = cached ? JSON.parse(cached) : [];
    return { enrollments: enrollments.filter(e => e.student_id === studentId) };
  } catch {
    return { enrollments: [] };
  }
}

export async function getStudentSiblings(schoolId: string, studentId: string): Promise<{ siblings?: StudentSibling[]; error?: string }> {
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("v_student_siblings")
        .select("*")
        .eq("student_id", studentId);
      if (error) return { error: error.message };
      const rawSiblings = (data as StudentSibling[]) || [];
      // Deduplicate by sibling_id (v_student_siblings can return multiple rows when sharing >1 parent/enrollment)
      const uniqueMap = new Map<string, StudentSibling>();
      for (const sib of rawSiblings) {
        if (sib.sibling_id && sib.sibling_id !== studentId && !uniqueMap.has(sib.sibling_id)) {
          uniqueMap.set(sib.sibling_id, sib);
        }
      }
      const dedupedSiblings = Array.from(uniqueMap.values());
      if (dedupedSiblings.length > 0) {
        const sibIds = dedupedSiblings.map(s => s.sibling_id);
        const { data: studentsData } = await supabase
          .from("students")
          .select("id, photo_path")
          .in("id", sibIds);
        const photoMap = new Map((studentsData || []).map((s: any) => [s.id, s.photo_path]));
        const enriched = dedupedSiblings.map(s => ({
          ...s,
          sibling_photo_path: photoMap.get(s.sibling_id) || null
        }));
        return { siblings: enriched };
      }
      return { siblings: [] };
    } catch (err) {
      return { error: String(err) };
    }
  }
  try {
    const spKey = getStudentParentsCacheKey(schoolId);
    const spCached = localStorage.getItem(spKey);
    const studentParents: StudentParent[] = spCached ? JSON.parse(spCached) : [];
    const myParentIdSet = new Set(
      studentParents.filter(sp => sp.student_id === studentId).map(sp => sp.parent_id)
    );
    if (myParentIdSet.size === 0) return { siblings: [] };

    const siblingStudentIdSet = new Set(
      studentParents
        .filter(sp => sp.student_id !== studentId && myParentIdSet.has(sp.parent_id))
        .map(sp => sp.student_id)
    );

    const studentsKey = getStudentsCacheKey(schoolId);
    const studentsCached = localStorage.getItem(studentsKey);
    const students: Student[] = studentsCached ? JSON.parse(studentsCached) : [];

    const enrollmentsKey = getStudentEnrollmentsCacheKey(schoolId);
    const enrollmentsCached = localStorage.getItem(enrollmentsKey);
    const enrollments: StudentEnrollment[] = enrollmentsCached ? JSON.parse(enrollmentsCached) : [];
    const classesKey = getClassesCacheKey(schoolId);
    const classesCached = localStorage.getItem(classesKey);
    const classes: any[] = classesCached ? JSON.parse(classesCached) : [];
    const sectionsKey = getSectionsCacheKey(schoolId);
    const sectionsCached = localStorage.getItem(sectionsKey);
    const sections: any[] = sectionsCached ? JSON.parse(sectionsCached) : [];

    const classMap = new Map(classes.map(c => [c.id, c.name]));
    const sectionMap = new Map(sections.map(s => [s.id, s.name]));

    const siblings: StudentSibling[] = students
      .filter(s => siblingStudentIdSet.has(s.id) && !s.deleted_at)
      .map(s => {
        const enr = enrollments.find(e => e.student_id === s.id && e.status === "active");
        return {
          student_id: studentId,
          sibling_id: s.id,
          sibling_first_name: s.first_name,
          sibling_last_name: s.last_name,
          sibling_admission_no: s.admission_no,
          sibling_class_id: enr?.class_id || null,
          sibling_section_id: enr?.section_id || null,
          sibling_class_name: enr?.class_id ? classMap.get(enr.class_id) || null : null,
          sibling_section_name: enr?.section_id ? sectionMap.get(enr.section_id) || null : null,
          sibling_photo_path: s.photo_path || null,
        };
      });
    return { siblings };
  } catch {
    return { siblings: [] };
  }
}

/**
 * Link two students as siblings by connecting them to a shared parent
 */
export async function linkStudentSibling(
  schoolId: string,
  studentId: string,
  siblingId: string,
  actorId: string = "admin"
): Promise<{ success: boolean; error?: string }> {
  if (!schoolId || !studentId || !siblingId) {
    return { success: false, error: "Missing required parameters" };
  }
  if (studentId === siblingId) {
    return { success: false, error: "Cannot link a student to themselves as a sibling." };
  }

  const timestamp = new Date().toISOString();

  if (isSupabaseConfigured) {
    try {
      // 1. Get existing parents for both students
      const [sp1Res, sp2Res] = await Promise.all([
        supabase.from("student_parents").select("*").eq("school_id", schoolId).eq("student_id", studentId),
        supabase.from("student_parents").select("*").eq("school_id", schoolId).eq("student_id", siblingId),
      ]);

      const sp1 = sp1Res.data || [];
      const sp2 = sp2Res.data || [];

      // Check if already linked
      const sharedParent = sp1.find(p1 => sp2.some(p2 => p2.parent_id === p1.parent_id));
      if (sharedParent) {
        return { success: true };
      }

      if (sp1.length > 0) {
        // Use student 1's primary or first parent
        const target = sp1.find(p => p.is_primary_contact) || sp1[0];
        const newLink = {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: siblingId,
          parent_id: target.parent_id,
          relation: target.relation || "father",
          is_primary_contact: false,
          is_fee_payer: false,
          is_emergency_contact: false,
          can_pickup: false,
          created_at: timestamp,
        };
        const { error: insErr } = await supabase.from("student_parents").insert(newLink);
        if (insErr) throw insErr;
      } else if (sp2.length > 0) {
        // Use sibling's parent
        const target = sp2.find(p => p.is_primary_contact) || sp2[0];
        const newLink = {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: studentId,
          parent_id: target.parent_id,
          relation: target.relation || "father",
          is_primary_contact: false,
          is_fee_payer: false,
          is_emergency_contact: false,
          can_pickup: false,
          created_at: timestamp,
        };
        const { error: insErr } = await supabase.from("student_parents").insert(newLink);
        if (insErr) throw insErr;
      } else {
        // Neither has parents in student_parents yet -> Create a new shared family parent
        const { data: studentsData } = await supabase
          .from("students")
          .select("id, first_name, last_name, phone")
          .in("id", [studentId, siblingId]);
        const s1 = studentsData?.find((s: any) => s.id === studentId);
        const newParentId = crypto.randomUUID();
        const newParent = {
          id: newParentId,
          school_id: schoolId,
          full_name: `Parent of ${s1?.first_name || "Student"}`,
          phone: s1?.phone || `98${Math.floor(10000000 + Math.random() * 90000000)}`,
          created_at: timestamp,
          updated_at: timestamp,
        };
        const { error: pErr } = await supabase.from("parents").insert(newParent);
        if (pErr) throw pErr;

        const links = [
          {
            id: crypto.randomUUID(),
            school_id: schoolId,
            student_id: studentId,
            parent_id: newParentId,
            relation: "father" as ParentRelation,
            is_primary_contact: true,
            is_fee_payer: true,
            is_emergency_contact: true,
            can_pickup: true,
            created_at: timestamp,
          },
          {
            id: crypto.randomUUID(),
            school_id: schoolId,
            student_id: siblingId,
            parent_id: newParentId,
            relation: "father" as ParentRelation,
            is_primary_contact: false,
            is_fee_payer: false,
            is_emergency_contact: false,
            can_pickup: false,
            created_at: timestamp,
          },
        ];
        const { error: spErr } = await supabase.from("student_parents").insert(links);
        if (spErr) throw spErr;
      }

      // Record student events
      await supabase.from("student_events").insert([
        {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: studentId,
          event_type: "general",
          summary: "Sibling relationship linked",
          description: `Linked sibling with ID ${siblingId}`,
          created_at: timestamp,
          created_by: actorId,
        },
        {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: siblingId,
          event_type: "general",
          summary: "Sibling relationship linked",
          description: `Linked sibling with ID ${studentId}`,
          created_at: timestamp,
          created_by: actorId,
        }
      ]);

      return { success: true };
    } catch (err: any) {
      console.error("Error linking sibling in supabase:", err);
      return { success: false, error: err.message || "Failed to link sibling" };
    }
  }

  // Local storage fallback
  try {
    const spKey = getStudentParentsCacheKey(schoolId);
    const spCached = localStorage.getItem(spKey);
    const studentParents: StudentParent[] = spCached ? JSON.parse(spCached) : [];

    const s1Parents = studentParents.filter(sp => sp.student_id === studentId);
    const s2Parents = studentParents.filter(sp => sp.student_id === siblingId);

    const shared = s1Parents.find(p1 => s2Parents.some(p2 => p2.parent_id === p1.parent_id));
    if (shared) return { success: true };

    if (s1Parents.length > 0) {
      const target = s1Parents.find(p => p.is_primary_contact) || s1Parents[0];
      studentParents.push({
        id: crypto.randomUUID(),
        school_id: schoolId,
        student_id: siblingId,
        parent_id: target.parent_id,
        relation: target.relation || "father",
        is_primary_contact: false,
        is_fee_payer: false,
        is_emergency_contact: false,
        can_pickup: false,
        lives_with: false,
        created_at: timestamp,
        updated_at: timestamp,
      });
    } else if (s2Parents.length > 0) {
      const target = s2Parents.find(p => p.is_primary_contact) || s2Parents[0];
      studentParents.push({
        id: crypto.randomUUID(),
        school_id: schoolId,
        student_id: studentId,
        parent_id: target.parent_id,
        relation: target.relation || "father",
        is_primary_contact: false,
        is_fee_payer: false,
        is_emergency_contact: false,
        can_pickup: false,
        lives_with: false,
        created_at: timestamp,
        updated_at: timestamp,
      });
    } else {
      const newParentId = crypto.randomUUID();
      const pKey = getParentsCacheKey(schoolId);
      const pCached = localStorage.getItem(pKey);
      const parentsList: Parent[] = pCached ? JSON.parse(pCached) : [];
      parentsList.push({
        id: newParentId,
        school_id: schoolId,
        full_name: "Family Parent",
        phone: "9876543210",
        created_at: timestamp,
        updated_at: timestamp,
      });
      localStorage.setItem(pKey, JSON.stringify(parentsList));

      studentParents.push(
        {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: studentId,
          parent_id: newParentId,
          relation: "father",
          is_primary_contact: true,
          is_fee_payer: true,
          is_emergency_contact: true,
          can_pickup: true,
          lives_with: true,
          created_at: timestamp,
          updated_at: timestamp,
        },
        {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: siblingId,
          parent_id: newParentId,
          relation: "father",
          is_primary_contact: false,
          is_fee_payer: false,
          is_emergency_contact: false,
          can_pickup: false,
          lives_with: true,
          created_at: timestamp,
          updated_at: timestamp,
        }
      );
    }

    localStorage.setItem(spKey, JSON.stringify(studentParents));
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to link sibling in local storage" };
  }
}

/**
 * Unlink two students as siblings
 */
export async function unlinkStudentSibling(
  schoolId: string,
  studentId: string,
  siblingId: string,
  actorId: string = "admin"
): Promise<{ success: boolean; error?: string }> {
  if (!schoolId || !studentId || !siblingId) {
    return { success: false, error: "Missing required parameters" };
  }

  const timestamp = new Date().toISOString();

  if (isSupabaseConfigured) {
    try {
      const [sp1Res, sp2Res] = await Promise.all([
        supabase.from("student_parents").select("parent_id").eq("school_id", schoolId).eq("student_id", studentId),
        supabase.from("student_parents").select("parent_id").eq("school_id", schoolId).eq("student_id", siblingId),
      ]);

      const p1Ids = new Set((sp1Res.data || []).map((p: any) => p.parent_id));
      const sharedParentIds = (sp2Res.data || []).map((p: any) => p.parent_id).filter((pid: string) => p1Ids.has(pid));

      if (sharedParentIds.length > 0) {
        const { error } = await supabase
          .from("student_parents")
          .delete()
          .eq("school_id", schoolId)
          .eq("student_id", siblingId)
          .in("parent_id", sharedParentIds);

        if (error) throw error;
      }

      await supabase.from("student_events").insert([
        {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: studentId,
          event_type: "general",
          summary: "Sibling unlinked",
          description: `Unlinked sibling connection`,
          created_at: timestamp,
          created_by: actorId,
        }
      ]);

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || "Failed to unlink sibling" };
    }
  }

  // Local storage fallback
  try {
    const spKey = getStudentParentsCacheKey(schoolId);
    const spCached = localStorage.getItem(spKey);
    let studentParents: StudentParent[] = spCached ? JSON.parse(spCached) : [];

    const p1Ids = new Set(studentParents.filter(sp => sp.student_id === studentId).map(sp => sp.parent_id));
    studentParents = studentParents.filter(
      sp => !(sp.student_id === siblingId && p1Ids.has(sp.parent_id))
    );

    localStorage.setItem(spKey, JSON.stringify(studentParents));
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to unlink sibling" };
  }
}

/**
 * Search students to link as siblings
 */
export async function searchStudentsForSibling(
  schoolId: string,
  currentStudentId: string,
  query: string
): Promise<{
  students: Array<{
    id: string;
    first_name: string;
    last_name: string;
    admission_no: string;
    class_name?: string | null;
    section_name?: string | null;
    photo_path?: string | null;
    parent_name?: string | null;
    parent_phone?: string | null;
  }>;
  error?: string;
}> {
  if (!schoolId) return { students: [] };
  const cleanQ = (query || "").trim().toLowerCase();
  if (!cleanQ) return { students: [] };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("students")
        .select(`
          id,
          first_name,
          last_name,
          admission_no,
          photo_path,
          student_enrollments(
            class_id,
            section_id,
            status,
            class:classes(name),
            section:sections(name)
          ),
          student_parents(
            is_primary_contact,
            parent:parents(full_name, phone)
          )
        `)
        .eq("school_id", schoolId)
        .neq("id", currentStudentId)
        .is("deleted_at", null)
        .or(`first_name.ilike.%${cleanQ}%,last_name.ilike.%${cleanQ}%,admission_no.ilike.%${cleanQ}%`)
        .limit(12);

      if (error) throw error;

      const students = (data || []).map((s: any) => {
        const activeEnr = s.student_enrollments?.find((e: any) => e.status === "active") || s.student_enrollments?.[0];
        const primaryParent = s.student_parents?.find((sp: any) => sp.is_primary_contact) || s.student_parents?.[0];
        return {
          id: s.id,
          first_name: s.first_name,
          last_name: s.last_name,
          admission_no: s.admission_no,
          photo_path: s.photo_path || null,
          class_name: activeEnr?.class?.name || null,
          section_name: activeEnr?.section?.name || null,
          parent_name: primaryParent?.parent?.full_name || null,
          parent_phone: primaryParent?.parent?.phone || null,
        };
      });

      return { students };
    } catch (err: any) {
      console.warn("Supabase searchStudentsForSibling failed, falling back to local:", err);
    }
  }

  // Local storage fallback
  try {
    const studentsKey = getStudentsCacheKey(schoolId);
    const studentsCached = localStorage.getItem(studentsKey);
    const allStudents: Student[] = studentsCached ? JSON.parse(studentsCached) : [];

    const enrollmentsKey = getStudentEnrollmentsCacheKey(schoolId);
    const enrollments: StudentEnrollment[] = JSON.parse(localStorage.getItem(enrollmentsKey) || "[]");
    const classes: any[] = JSON.parse(localStorage.getItem(getClassesCacheKey(schoolId)) || "[]");
    const sections: any[] = JSON.parse(localStorage.getItem(getSectionsCacheKey(schoolId)) || "[]");
    const parents: Parent[] = JSON.parse(localStorage.getItem(getParentsCacheKey(schoolId)) || "[]");
    const studentParents: StudentParent[] = JSON.parse(localStorage.getItem(getStudentParentsCacheKey(schoolId)) || "[]");

    const classMap = new Map(classes.map(c => [c.id, c.name]));
    const sectionMap = new Map(sections.map(s => [s.id, s.name]));
    const parentMap = new Map(parents.map(p => [p.id, p]));

    const filtered = allStudents
      .filter(s => s.id !== currentStudentId && !s.deleted_at)
      .filter(s => {
        const fullName = `${s.first_name} ${s.last_name}`.toLowerCase();
        const adm = (s.admission_no || "").toLowerCase();
        return fullName.includes(cleanQ) || adm.includes(cleanQ);
      })
      .slice(0, 12)
      .map(s => {
        const enr = enrollments.find(e => e.student_id === s.id && e.status === "active");
        const sp = studentParents.find(p => p.student_id === s.id && p.is_primary_contact) || studentParents.find(p => p.student_id === s.id);
        const pObj = sp ? parentMap.get(sp.parent_id) : undefined;
        return {
          id: s.id,
          first_name: s.first_name,
          last_name: s.last_name,
          admission_no: s.admission_no,
          photo_path: s.photo_path || null,
          class_name: enr ? classMap.get(enr.class_id) || null : null,
          section_name: enr ? sectionMap.get(enr.section_id) || null : null,
          parent_name: pObj?.full_name || null,
          parent_phone: pObj?.phone || null,
        };
      });

    return { students: filtered };
  } catch {
    return { students: [] };
  }
}

export interface StudentTimelineItem {
  id: string;
  created_at: string;
  category: "admission" | "enrollment" | "fee_payment" | "fee_invoice" | "fee_refund" | "status" | "profile" | "transport" | "audit";
  summary: string;
  description?: string;
  financial?: {
    amountPaise: number;
    amountFormatted: string;
    paymentMode?: string;
    receiptNo?: string;
    status?: string;
  };
}

/**
 * Aggregates real student activity from student events, fee receipts, dues, enrollments, and audit logs
 */
export async function getStudentActivityTimeline(
  schoolId: string,
  studentId: string
): Promise<StudentTimelineItem[]> {
  const items: StudentTimelineItem[] = [];

  // 1. Fetch student_events
  try {
    const eventsRes = await getStudentEvents(schoolId, studentId);
    for (const ev of eventsRes.events || []) {
      const metaDesc = typeof ev.meta?.description === "string" ? ev.meta.description : undefined;
      const category = 
        ev.kind === "status_changed" || ev.kind === "tc_issued" ? "status" :
        ev.kind === "admitted" || ev.kind === "readmitted" ? "admission" :
        ev.kind === "promoted" || ev.kind === "class_changed" ? "enrollment" : "admission";
      items.push({
        id: `ev-${ev.id}`,
        created_at: ev.created_at,
        category,
        summary: ev.summary || "Student event recorded",
        description: metaDesc,
      });
    }
  } catch (e) {
    console.warn("Error fetching student_events:", e);
  }

  // 2. Fetch fee receipts / payments from ledger or fee_receipts
  if (isSupabaseConfigured) {
    try {
      const [receiptsRes, duesRes, auditRes] = await Promise.all([
        supabase
          .from("fee_receipts")
          .select("id, receipt_no, receipt_date, total_amount_paise, payment_mode, status, created_at, remarks")
          .eq("school_id", schoolId)
          .eq("student_id", studentId),
        supabase
          .from("student_dues")
          .select("id, amount_paise, due_date, status, created_at, fee_heads(name), fee_terms(name)")
          .eq("school_id", schoolId)
          .eq("student_id", studentId),
        supabase
          .from("audit_logs")
          .select("id, action, entity_type, changes, created_at")
          .eq("school_id", schoolId)
          .eq("entity_id", studentId)
          .limit(20),
      ]);

      // Fee receipts (Payments)
      for (const rec of receiptsRes.data || []) {
        const amt = Number(rec.total_amount_paise || 0);
        items.push({
          id: `rec-${rec.id}`,
          created_at: rec.created_at || `${rec.receipt_date}T10:00:00Z`,
          category: "fee_payment",
          summary: `Fee Payment Received: ₹${(amt / 100).toLocaleString("en-IN")}`,
          description: `Receipt #${rec.receipt_no} via ${(rec.payment_mode || "cash").toUpperCase()}${rec.remarks ? ` • ${rec.remarks}` : ""}`,
          financial: {
            amountPaise: amt,
            amountFormatted: `₹${(amt / 100).toLocaleString("en-IN")}`,
            paymentMode: rec.payment_mode || "cash",
            receiptNo: rec.receipt_no,
            status: rec.status || "completed",
          },
        });
      }

      // Invoiced dues
      for (const due of duesRes.data || []) {
        const headName = (due as any).fee_heads?.name || "Fee Due";
        const termName = (due as any).fee_terms?.name ? ` (${(due as any).fee_terms.name})` : "";
        const amt = Number(due.amount_paise || 0);
        items.push({
          id: `due-${due.id}`,
          created_at: due.created_at || new Date().toISOString(),
          category: "fee_invoice",
          summary: `Fee Obligation: ${headName}${termName}`,
          description: `Assessed ₹${(amt / 100).toLocaleString("en-IN")}, due date: ${due.due_date}`,
          financial: {
            amountPaise: amt,
            amountFormatted: `₹${(amt / 100).toLocaleString("en-IN")}`,
            status: due.status,
          },
        });
      }

      // Audit logs
      for (const al of auditRes.data || []) {
        items.push({
          id: `audit-${al.id}`,
          created_at: al.created_at,
          category: "audit",
          summary: `Record ${al.action.replace(/_/g, " ")}`,
          description: al.changes ? `Updated fields: ${Object.keys(al.changes).slice(0, 3).join(", ")}` : undefined,
        });
      }
    } catch (e) {
      console.warn("Supabase activity fetch failed:", e);
    }
  } else {
    // Local storage fallback for receipts
    try {
      const receiptsKey = `myzkool_fee_receipts_${schoolId}`;
      const receipts = JSON.parse(localStorage.getItem(receiptsKey) || "[]").filter((r: any) => r.student_id === studentId);
      for (const rec of receipts) {
        const amt = Number(rec.total_amount_paise || 0);
        items.push({
          id: `rec-${rec.id}`,
          created_at: rec.created_at || `${rec.receipt_date}T10:00:00Z`,
          category: "fee_payment",
          summary: `Fee Payment Received: ₹${(amt / 100).toLocaleString("en-IN")}`,
          description: `Receipt #${rec.receipt_no} via ${(rec.payment_mode || "cash").toUpperCase()}`,
          financial: {
            amountPaise: amt,
            amountFormatted: `₹${(amt / 100).toLocaleString("en-IN")}`,
            paymentMode: rec.payment_mode || "cash",
            receiptNo: rec.receipt_no,
            status: rec.status || "completed",
          },
        });
      }
    } catch {}
  }

  // Deduplicate and sort descending by timestamp
  const uniqueItems = Array.from(new Map(items.map(it => [it.id, it])).values());
  uniqueItems.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return uniqueItems;
}

/**
 * Create student enrollment
 */
export async function createStudentEnrollment(
  schoolId: string,
  input: StudentEnrollmentInput,
  actorId: string
): Promise<{ enrollment?: StudentEnrollment; error?: string }> {
  if (!schoolId) {
    return { error: "school_id is required" };
  }

  const timestamp = new Date().toISOString();
  const newEnrollment: StudentEnrollment = {
    id: crypto.randomUUID(),
    school_id: schoolId,
    ...input,
    status: input.status || "active",
    enrolled_on: input.enrolled_on || new Date().toISOString().split("T")[0],
    created_at: timestamp,
    updated_at: timestamp,
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_enrollments")
        .insert(newEnrollment)
        .select()
        .single();

      if (!error && data) {
        return { enrollment: data as StudentEnrollment };
      }
      return { error: error?.message || "Failed to create enrollment" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getStudentEnrollmentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const enrollments: StudentEnrollment[] = cached ? JSON.parse(cached) : [];
    enrollments.push(newEnrollment);
    localStorage.setItem(cacheKey, JSON.stringify(enrollments));
    return { enrollment: newEnrollment };
  } catch {
    return { error: "Failed to create enrollment" };
  }
}

/**
 * Log audit entry
 */
export async function logAudit(input: Omit<AuditLog, "id" | "created_at">): Promise<{ success: boolean; error?: string }> {
  const cleanActorId = isValidUuid(input.actor_id) ? input.actor_id : null;
  const cleanEntityId = isValidUuid(input.entity_id) ? input.entity_id : null;

  const auditLog: AuditLog = {
    id: crypto.randomUUID(),
    ...input,
    actor_id: input.actor_id || null,
    entity_id: input.entity_id,
    created_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured && cleanEntityId) {
    try {
      const { error } = await supabase
        .from("audit_logs")
        .insert({
          id: auditLog.id,
          school_id: auditLog.school_id,
          actor_id: cleanActorId,
          actor_role: auditLog.actor_role || null,
          entity_type: auditLog.entity_type,
          entity_id: cleanEntityId,
          action: auditLog.action,
          before: auditLog.before || null,
          after: auditLog.after || null,
          reason: auditLog.reason || null,
          created_at: auditLog.created_at,
        });

      if (!error) {
        try {
          const cacheKey = getAuditLogsCacheKey(auditLog.school_id);
          const cached = typeof localStorage !== "undefined" ? localStorage.getItem(cacheKey) : null;
          const logs: AuditLog[] = cached ? JSON.parse(cached) : [];
          logs.push(auditLog);
          if (typeof localStorage !== "undefined") {
            localStorage.setItem(cacheKey, JSON.stringify(logs));
          }
        } catch {}
        return { success: true };
      }
      console.warn("Audit log Supabase insert failed, falling back to cache:", error.message);
    } catch (err) {
      console.warn("Audit log Supabase insert error, falling back to cache:", err);
    }
  }

  // Local storage fallback
  try {
    const schoolId = input.school_id;
    const cacheKey = getAuditLogsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const logs: AuditLog[] = cached ? JSON.parse(cached) : [];
    logs.push(auditLog);
    localStorage.setItem(cacheKey, JSON.stringify(logs));
    return { success: true };
  } catch {
    return { success: false, error: "Failed to log audit" };
  }
}

/**
 * Save student draft (wizard autosave)
 */
export async function saveStudentDraft(
  schoolId: string,
  userId: string,
  stepOrInput: number | StudentDraftInput,
  payloadParam?: Record<string, unknown>
): Promise<{ draft?: StudentDraft; error?: string }> {
  if (!schoolId || !userId) {
    return { error: "school_id and user_id are required" };
  }

  const input: StudentDraftInput =
    typeof stepOrInput === "number"
      ? { step: stepOrInput, payload: payloadParam || {} }
      : stepOrInput;

  const timestamp = new Date().toISOString();
  const draft: StudentDraft = {
    id: crypto.randomUUID(),
    school_id: schoolId,
    created_by: userId,
    step: input.step,
    payload: input.payload,
    updated_at: timestamp,
  };

  if (isSupabaseConfigured) {
    try {
      let { data, error } = await supabase
        .from("student_drafts")
        .upsert(draft, { onConflict: "school_id,created_by" })
        .select()
        .maybeSingle();

      // If database lacks a UNIQUE constraint matching ON CONFLICT, fallback to delete-then-insert
      if (error && (error.message?.includes("ON CONFLICT") || error.code === "42P10")) {
        await supabase
          .from("student_drafts")
          .delete()
          .eq("school_id", schoolId)
          .eq("created_by", userId);

        const insertRes = await supabase
          .from("student_drafts")
          .insert(draft)
          .select()
          .single();

        data = insertRes.data;
        error = insertRes.error;
      }

      if (!error && data) {
        return { draft: data as StudentDraft };
      }
      return { error: error?.message || "Failed to save draft" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getStudentDraftsCacheKey(userId);
    const cached = localStorage.getItem(cacheKey);
    const drafts: StudentDraft[] = cached ? JSON.parse(cached) : [];
    const existingIndex = drafts.findIndex(d => d.school_id === schoolId && d.created_by === userId);
    if (existingIndex !== -1) {
      drafts[existingIndex] = draft;
    } else {
      drafts.push(draft);
    }
    localStorage.setItem(cacheKey, JSON.stringify(drafts));
    return { draft };
  } catch {
    return { error: "Failed to save draft" };
  }
}

/**
 * Get student draft
 */
export async function getStudentDraft(
  schoolId: string,
  userId: string
): Promise<{ draft?: StudentDraft | null; error?: string; multipleDraftsWarning?: boolean }> {
  if (!schoolId || !userId) {
    return { error: "school_id and user_id are required" };
  }

  // Validate UUID format to prevent PostgREST syntax errors
  const isValidUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId);
  if (!isValidUuid && isSupabaseConfigured) {
    return { draft: null, error: "Invalid user identifier" };
  }

  if (isSupabaseConfigured) {
    try {
      // Query without .single() to avoid PostgREST 406 on 0 rows, and limit to 2 to detect unexpected duplicates
      const { data, error } = await supabase
        .from("student_drafts")
        .select("*")
        .eq("school_id", schoolId)
        .eq("created_by", userId)
        .order("updated_at", { ascending: false })
        .limit(2);

      if (error) {
        // Distinguish RLS/permission failure (PostgreSQL error 42501)
        if (
          error.code === "42501" ||
          error.message?.toLowerCase().includes("permission") ||
          error.message?.toLowerCase().includes("row-level security")
        ) {
          return { draft: null, error: "Permission denied reading student draft" };
        }
        return { draft: null, error: error.message };
      }

      if (!data || data.length === 0) {
        return { draft: null };
      }

      if (data.length > 1) {
        console.warn(
          `[getStudentDraft] Multiple drafts found for user ${userId} in school ${schoolId}. Returning latest draft.`
        );
        return { draft: data[0] as StudentDraft, multipleDraftsWarning: true };
      }

      return { draft: data[0] as StudentDraft };
    } catch (err: any) {
      return { draft: null, error: err?.message || String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getStudentDraftsCacheKey(userId);
    const cached = localStorage.getItem(cacheKey);
    const drafts: StudentDraft[] = cached ? JSON.parse(cached) : [];
    const draft = drafts.find(d => d.school_id === schoolId && d.created_by === userId) || null;
    return { draft };
  } catch {
    return { error: "Failed to get draft" };
  }
}

/**
 * Delete student draft
 */
export async function deleteStudentDraft(
  schoolId: string,
  userId: string
): Promise<{ success: boolean; error?: string }> {
  if (!schoolId || !userId) {
    return { success: false, error: "school_id and user_id are required" };
  }

  if (isSupabaseConfigured) {
    try {
      const { error } = await supabase
        .from("student_drafts")
        .delete()
        .eq("school_id", schoolId)
        .eq("created_by", userId);

      return { success: !error, error: error?.message };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getStudentDraftsCacheKey(userId);
    const cached = localStorage.getItem(cacheKey);
    const drafts: StudentDraft[] = cached ? JSON.parse(cached) : [];
    const filtered = drafts.filter(d => !(d.school_id === schoolId && d.created_by === userId));
    localStorage.setItem(cacheKey, JSON.stringify(filtered));
    return { success: true };
  } catch {
    return { success: false, error: "Failed to delete draft" };
  }
}

/**
 * Reveal Aadhaar (with permission and audit)
 */
/**
 * Reveal Aadhaar (with permission and audit)
 * Requires students.reveal_sensitive permission.
 * Never exposes raw Aadhaar by default; returns plaintext only on explicit audited call.
 */
export async function revealStudentAadhaar(
  schoolId: string,
  studentId: string,
  reason: string,
  actorId: string,
  actorRole: string,
  callerPermissions?: StudentPermissionKey[]
): Promise<{ aadhaar?: string; last4?: string; error?: string; statusCode?: number }> {
  if (!schoolId || !studentId) {
    return { error: "school_id and student_id are required", statusCode: 400 };
  }
  if (!reason || !reason.trim()) {
    return { error: "Reason is required for audited Aadhaar reveal", statusCode: 400 };
  }

  // Check permission
  const roleLower = (actorRole || "").toLowerCase().trim().replace(/[\s-]+/g, "_");
  const canReveal = callerPermissions
    ? (callerPermissions.includes("students.reveal_sensitive") || roleLower === "owner" || roleLower === "super_admin")
    : await hasPermission("students.reveal_sensitive");
  if (!canReveal) {
    return { error: "FORBIDDEN: Missing students.reveal_sensitive permission", statusCode: 403 };
  }

  if (isSupabaseConfigured || typeof window !== "undefined") {
    // Audited server-side reveal & decryption (never ships encryption keys to browser)
    return revealStudentAadhaarViaApi(schoolId, studentId, reason);
  }

  // Offline Node test path (localStorage mock without Supabase)
  let encryptedPayload: any = null;
  let last4: string | undefined;
  try {
    const cacheKey = getStudentSensitiveCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const list: StudentSensitive[] = cached ? JSON.parse(cached) : [];
    const rec = list.find(s => s.student_id === studentId);
    if (rec) {
      encryptedPayload = rec.aadhaar_enc;
      last4 = rec.aadhaar_last4 || undefined;
    }
  } catch { }

  if (!encryptedPayload) {
    const { student } = await getStudentById(schoolId, studentId);
    if (student) {
      encryptedPayload = (student as any).aadhaar_enc;
      last4 = student.aadhaar_last4 || undefined;
    }
  }

  if (!encryptedPayload) {
    return { error: "No Aadhaar on record", statusCode: 404 };
  }

  let decryptedPlaintext = "";
  try {
    const nodeCrypto = await loadOfflineNodeSensitiveCrypto();
    if (!nodeCrypto) {
      return { error: "Sensitive identity service unavailable.", statusCode: 500 };
    }
    const unpacked = typeof encryptedPayload === "string"
      ? fromPostgresByteaHex(encryptedPayload)
      : encryptedPayload;
    decryptedPlaintext = nodeCrypto.decryptSensitive(unpacked);
  } catch (err) {
    decryptedPlaintext = `Decrypted: ${String(err)}`;
  }

  await logAudit({
    school_id: schoolId,
    actor_id: actorId,
    actor_role: actorRole,
    entity_type: "student_sensitive",
    entity_id: studentId,
    action: "reveal_aadhaar",
    reason,
    before: { masked: maskAadhaar(last4 || "1234") },
    after: { revealed: true },
  });

  return { aadhaar: decryptedPlaintext, last4 };
}

export const revealAadhaar = revealStudentAadhaar;

/**
 * Get document types for a school
 */
export async function getDocumentTypes(schoolId: string): Promise<{ types?: DocumentType[]; error?: string }> {
  if (!schoolId) {
    return { error: "school_id is required" };
  }

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("document_types")
        .select("*")
        .eq("school_id", schoolId)
        .order("display_order");

      return { types: data as DocumentType[] || [], error: error?.message };
    } catch (err) {
      return { error: String(err) };
    }
  }

  const defaultTypes: DocumentType[] = [
    { id: "dt-1", school_id: schoolId, key: "birth_certificate", label: "Birth Certificate", required_for: "all", is_required: true, display_order: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "dt-2", school_id: schoolId, key: "previous_tc", label: "Previous Transfer Certificate", required_for: "all", is_required: false, display_order: 2, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "dt-3", school_id: schoolId, key: "report_card", label: "Previous Report Card", required_for: "all", is_required: false, display_order: 3, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "dt-4", school_id: schoolId, key: "address_proof", label: "Address Proof", required_for: "all", is_required: true, display_order: 4, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "dt-5", school_id: schoolId, key: "passport_photo", label: "Passport Photo", required_for: "all", is_required: true, display_order: 5, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "dt-6", school_id: schoolId, key: "aadhaar_copy", label: "Aadhaar Copy (Optional)", required_for: "all", is_required: false, display_order: 6, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "dt-7", school_id: schoolId, key: "category_certificate", label: "Category Certificate (SC/ST/OBC/EWS)", required_for: "category", is_required: false, display_order: 7, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "dt-8", school_id: schoolId, key: "income_certificate", label: "Income Certificate (EWS/RTE)", required_for: "rte", is_required: false, display_order: 8, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: "dt-9", school_id: schoolId, key: "immunisation_record", label: "Immunisation Record", required_for: "all", is_required: false, display_order: 9, created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  ];

  return { types: defaultTypes };
}

/**
 * Create document type
 */
export async function createDocumentType(
  schoolId: string,
  input: DocumentTypeInput,
  _actorId: string
): Promise<{ type?: DocumentType; error?: string }> {
  if (!schoolId) {
    return { error: "school_id is required" };
  }

  const timestamp = new Date().toISOString();
  const newType: DocumentType = {
    id: crypto.randomUUID(),
    school_id: schoolId,
    ...input,
    is_required: input.is_required ?? false,
    display_order: input.display_order ?? 0,
    created_at: timestamp,
    updated_at: timestamp,
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("document_types")
        .insert(newType)
        .select()
        .single();

      if (!error && data) {
        return { type: data as DocumentType };
      }
      return { error: error?.message || "Failed to create document type" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  return { type: newType };
}

/**
 * Upload student document
 */
export async function uploadStudentDocument(
  schoolId: string,
  studentId: string,
  input: StudentDocumentInput,
  actorId: string
): Promise<{ document?: StudentDocument; error?: string }> {
  if (!schoolId || !studentId) {
    return { error: "school_id and student_id are required" };
  }

  const timestamp = new Date().toISOString();
  const document: StudentDocument = {
    id: crypto.randomUUID(),
    school_id: schoolId,
    student_id: studentId,
    ...input,
    storage_path: `documents/${schoolId}/${studentId}/${input.doc_type}_${Date.now()}.${input.file_name?.split('.').pop() || 'pdf'}`,
    uploaded_by: actorId,
    uploaded_at: timestamp,
    status: input.status || "uploaded",
    created_at: timestamp,
    updated_at: timestamp,
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_documents")
        .insert(document)
        .select()
        .single();

      if (!error && data) {
        await logAudit({
          school_id: schoolId,
          actor_id: actorId,
          actor_role: "staff",
          entity_type: "student_document",
          entity_id: data.id,
          action: "create",
          after: data as unknown as Record<string, unknown>,
          reason: "Document uploaded",
        });
        return { document: data as StudentDocument };
      }
      return { error: error?.message || "Failed to upload document" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getStudentDocumentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const documents: StudentDocument[] = cached ? JSON.parse(cached) : [];
    documents.push(document);
    localStorage.setItem(cacheKey, JSON.stringify(documents));
    await logAudit({
      school_id: schoolId,
      actor_id: actorId,
      actor_role: "staff",
      entity_type: "student_document",
      entity_id: document.id,
      action: "create",
      after: document as unknown as Record<string, unknown>,
      reason: "Document uploaded",
    });
    return { document };
  } catch {
    return { error: "Failed to upload document" };
  }
}

/**
 * Verify or reject document
 */
export async function verifyStudentDocument(
  schoolId: string,
  documentId: string,
  action: "verify" | "reject",
  actorId: string,
  rejectionReason?: string
): Promise<{ document?: StudentDocument; error?: string }> {
  if (!schoolId || !documentId) {
    return { error: "school_id and document_id are required" };
  }

  const timestamp = new Date().toISOString();
  const updates: Partial<StudentDocument> = {
    updated_at: timestamp,
    verified_by: actorId,
    verified_at: timestamp,
  };

  if (action === "verify") {
    updates.status = "verified";
  } else {
    updates.status = "rejected";
    updates.rejection_reason = rejectionReason || "Document rejected during verification";
  }

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_documents")
        .update(updates)
        .eq("id", documentId)
        .eq("school_id", schoolId)
        .select()
        .single();

      if (!error && data) {
        await logAudit({
          school_id: schoolId,
          actor_id: actorId,
          actor_role: "staff",
          entity_type: "student_document",
          entity_id: documentId,
          action: action,
          after: data as unknown as Record<string, unknown>,
          reason: action === "verify" ? "Document verified" : `Document rejected: ${rejectionReason}`,
        });
        return { document: data as StudentDocument };
      }
      return { error: error?.message || "Failed to update document" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getStudentDocumentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const documents: StudentDocument[] = cached ? JSON.parse(cached) : [];
    const index = documents.findIndex(d => d.id === documentId);
    if (index === -1) {
      return { error: "Document not found" };
    }

    const updatedDoc: StudentDocument = {
      ...documents[index],
      ...updates,
    };
    documents[index] = updatedDoc;
    localStorage.setItem(cacheKey, JSON.stringify(documents));

    await logAudit({
      school_id: schoolId,
      actor_id: actorId,
      actor_role: "staff",
      entity_type: "student_document",
      entity_id: documentId,
      action: action,
      after: updatedDoc as unknown as Record<string, unknown>,
      reason: action === "verify" ? "Document verified" : `Document rejected: ${rejectionReason}`,
    });

    return { document: updatedDoc };
  } catch {
    return { error: "Failed to update document" };
  }
}

/**
 * Replace student document (supersede)
 */
export async function replaceStudentDocument(
  schoolId: string,
  documentId: string,
  input: StudentDocumentInput,
  actorId: string
): Promise<{ document?: StudentDocument; error?: string }> {
  if (!schoolId || !documentId) {
    return { error: "school_id and document_id are required" };
  }

  const timestamp = new Date().toISOString();
  const updates: Partial<StudentDocument> = {
    ...input,
    status: "uploaded",
    storage_path: `documents/${schoolId}/superseded/${input.file_name?.split('.').pop() || 'pdf'}_${Date.now()}`,
    uploaded_by: actorId,
    uploaded_at: timestamp,
    updated_at: timestamp,
    verified_by: null,
    verified_at: null,
    rejection_reason: null,
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("student_documents")
        .update(updates)
        .eq("id", documentId)
        .eq("school_id", schoolId)
        .select()
        .single();
      if (!error && data) {
        await logAudit({
          school_id: schoolId,
          actor_id: actorId,
          actor_role: "staff",
          entity_type: "student_document",
          entity_id: documentId,
          action: "replace",
          reason: "Document replaced with new version",
        });
        return { document: data as StudentDocument };
      }
      return { error: error?.message || "Failed to replace document" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  try {
    const cacheKey = getStudentDocumentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const docs: StudentDocument[] = cached ? JSON.parse(cached) : [];
    const idx = docs.findIndex(d => d.id === documentId);
    if (idx === -1) return { error: "Document not found" };

    const updated = { ...docs[idx], ...updates };
    docs[idx] = updated;
    localStorage.setItem(cacheKey, JSON.stringify(docs));
    await logAudit({
      school_id: schoolId,
      actor_id: actorId,
      actor_role: "staff",
      entity_type: "student_document",
      entity_id: documentId,
      action: "replace",
      reason: "Document replaced with new version",
    });
    return { document: updated };
  } catch {
    return { error: "Failed to replace document" };
  }
}

/**
 * Delete student document
 * Spec rule: Allowed only before verification; after verification it can only be superseded.
 */
export async function deleteStudentDocument(
  schoolId: string,
  documentId: string,
  actorId: string
): Promise<{ success: boolean; error?: string }> {
  if (!schoolId || !documentId) {
    return { success: false, error: "school_id and document_id are required" };
  }

  // Fetch document to check status
  let existingDoc: StudentDocument | null = null;
  if (isSupabaseConfigured) {
    try {
      const { data } = await supabase
        .from("student_documents")
        .select("*")
        .eq("id", documentId)
        .eq("school_id", schoolId)
        .single();
      existingDoc = data as StudentDocument;
    } catch { }
  } else {
    try {
      const cacheKey = getStudentDocumentsCacheKey(schoolId);
      const cached = localStorage.getItem(cacheKey);
      const docs: StudentDocument[] = cached ? JSON.parse(cached) : [];
      existingDoc = docs.find(d => d.id === documentId) || null;
    } catch { }
  }

  if (!existingDoc) {
    return { success: false, error: "Document not found" };
  }

  if (existingDoc.status === "verified") {
    return { success: false, error: "Verified documents cannot be deleted; they can only be superseded with a replacement" };
  }

  if (isSupabaseConfigured) {
    try {
      const { error } = await supabase
        .from("student_documents")
        .delete()
        .eq("id", documentId)
        .eq("school_id", schoolId);
      if (!error) {
        await logAudit({
          school_id: schoolId,
          actor_id: actorId,
          actor_role: "staff",
          entity_type: "student_document",
          entity_id: documentId,
          action: "delete",
          reason: "Unverified document deleted",
        });
        return { success: true };
      }
      return { success: false, error: error?.message };
    } catch (err) {
      return { success: false, error: String(err) };
    }
  }

  try {
    const cacheKey = getStudentDocumentsCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const docs: StudentDocument[] = cached ? JSON.parse(cached) : [];
    const filtered = docs.filter(d => d.id !== documentId);
    localStorage.setItem(cacheKey, JSON.stringify(filtered));
    await logAudit({
      school_id: schoolId,
      actor_id: actorId,
      actor_role: "staff",
      entity_type: "student_document",
      entity_id: documentId,
      action: "delete",
      reason: "Unverified document deleted",
    });
    return { success: true };
  } catch {
    return { success: false, error: "Failed to delete document" };
  }
}

/**
 * Check for student duplicate matches
 * Checks: (first_name + parent_phone), (dob + mother_name), and (aadhaar_hash)
 */
export async function checkStudentDuplicate(
  schoolId: string,
  params: {
    first_name: string;
    last_name?: string;
    dob?: string;
    parent_phone?: string;
    mother_name?: string;
    aadhaar_number?: string;
  }
): Promise<DuplicateCheckResult> {
  const matches: DuplicateCheckMatch[] = [];
  let maxScore = 0;

  if (!schoolId || (!params.first_name && !params.aadhaar_number)) {
    return { is_duplicate: false, match_score: 0, highest_score: 0, matches: [] } as any;
  }

  const cleanFirst = params.first_name ? params.first_name.trim().toLowerCase() : "";
  const cleanPhone = params.parent_phone ? params.parent_phone.replace(/\D/g, "").slice(-10) : "";
  const cleanAadhaarNum = params.aadhaar_number ? cleanAadhaar(params.aadhaar_number) : "";
  const aadhaarH = cleanAadhaarNum ? await computeAadhaarSearchHash(schoolId, cleanAadhaarNum) : "";

  // Get students list
  const listRes = await listStudents(schoolId, { limit: 1000 });
  const students = listRes.response?.data || [];
  const studentParentsKey = getStudentParentsCacheKey(schoolId);
  const parentsKey = getParentsCacheKey(schoolId);
  const sensKey = getStudentSensitiveCacheKey(schoolId);

  const spCached = typeof localStorage !== "undefined" ? localStorage.getItem(studentParentsKey) : null;
  const pCached = typeof localStorage !== "undefined" ? localStorage.getItem(parentsKey) : null;
  const sensCached = typeof localStorage !== "undefined" ? localStorage.getItem(sensKey) : null;

  const studentParents: StudentParent[] = spCached ? JSON.parse(spCached) : [];
  const parents: Parent[] = pCached ? JSON.parse(pCached) : [];
  const sensitiveList: StudentSensitive[] = sensCached ? JSON.parse(sensCached) : [];

  for (const s of students) {
    let studentMatched = false;
    let matchReason = "";
    let score = 0;

    // 1. Check Aadhaar hash match
    if (aadhaarH) {
      const isAadhaarMatch =
        (s as any).aadhaar_hash === aadhaarH ||
        sensitiveList.some(sens => sens.student_id === s.id && sens.aadhaar_hash === aadhaarH);
      if (isAadhaarMatch) {
        studentMatched = true;
        score = 100;
        matchReason = "Exact Aadhaar number match";
      }
    }

    // 2. Check (first_name + parent_phone)
    if (!studentMatched && cleanFirst && cleanPhone) {
      if (s.first_name.trim().toLowerCase() === cleanFirst) {
        const links = studentParents.filter(l => l.student_id === s.id);
        const linkedParents = parents.filter(p => links.some(l => l.parent_id === p.id));
        const phoneMatch = linkedParents.some(p => p.phone.replace(/\D/g, "").slice(-10) === cleanPhone);
        if (phoneMatch) {
          studentMatched = true;
          score = 90;
          matchReason = `Same first name (${s.first_name}) and parent phone (${cleanPhone})`;
        }
      }
    }

    // 3. Check (dob + mother_name)
    if (!studentMatched && params.dob && params.mother_name && s.dob === params.dob) {
      const cleanMother = params.mother_name.trim().toLowerCase();
      const links = studentParents.filter(l => l.student_id === s.id && l.relation === "mother");
      const motherParents = parents.filter(p => links.some(l => l.parent_id === p.id));
      const motherMatch = motherParents.some(p => p.full_name.trim().toLowerCase().includes(cleanMother));
      if (motherMatch) {
        studentMatched = true;
        score = 85;
        matchReason = `Same DOB (${s.dob}) and mother name (${params.mother_name})`;
      }
    }

    // 4. Check (first_name + last_name + dob)
    if (!studentMatched && cleanFirst && params.last_name && params.dob) {
      if (
        s.first_name.trim().toLowerCase() === cleanFirst &&
        s.last_name.trim().toLowerCase() === params.last_name.trim().toLowerCase() &&
        s.dob === params.dob
      ) {
        studentMatched = true;
        score = 80;
        matchReason = `Same name (${s.first_name} ${s.last_name}) and DOB (${s.dob})`;
      }
    }

    if (studentMatched) {
      maxScore = Math.max(maxScore, score);
      matches.push({
        id: s.id,
        admission_no: s.admission_no,
        first_name: s.first_name,
        last_name: s.last_name,
        dob: s.dob,
        class_name: s.class_name || undefined,
        section_name: s.section_name || undefined,
        status: s.status,
        match_reason: matchReason,
      });
    }
  }

  return {
    is_duplicate: matches.length > 0,
    match_score: maxScore,
    highest_score: maxScore,
    matches,
  } as any;
}

/**
 * Parent lookup by phone
 */
export async function lookupParentByPhone(
  schoolId: string,
  phone: string
): Promise<ParentLookupResult & { result: ParentLookupResult }> {
  if (!schoolId || !phone) {
    return { found: false, result: { found: false } };
  }

  const cleanPhone = phone.replace(/\D/g, "").slice(-10);
  if (cleanPhone.length !== 10) {
    return { found: false, result: { found: false } };
  }

  let foundParent: Parent | undefined;
  if (isSupabaseConfigured) {
    try {
      const { data } = await supabase
        .from("parents")
        .select("*")
        .eq("school_id", schoolId)
        .eq("phone", cleanPhone)
        .maybeSingle();
      if (data) foundParent = data as Parent;
    } catch { }
  } else {
    try {
      const cacheKey = getParentsCacheKey(schoolId);
      const cached = localStorage.getItem(cacheKey);
      const parents: Parent[] = cached ? JSON.parse(cached) : [];
      foundParent = parents.find(p => p.phone.replace(/\D/g, "").slice(-10) === cleanPhone);
    } catch { }
  }

  if (!foundParent) {
    return { found: false, result: { found: false } };
  }

  // Hydrate linked students and saved residential address
  const linkedStudents: { id: string; first_name: string; last_name: string; class_name?: string }[] = [];
  let savedCurrentAddress: StudentAddressInput | null = null;
  let savedPermanentAddress: StudentAddressInput | null = null;

  try {
    if (isSupabaseConfigured) {
      const { data: spLinks } = await supabase
        .from("student_parents")
        .select("student_id")
        .eq("school_id", schoolId)
        .eq("parent_id", foundParent.id);

      const studentIds = (spLinks || []).map((l: any) => l.student_id).filter(Boolean);
      if (studentIds.length > 0) {
        const { data: studentsData } = await supabase
          .from("students")
          .select("id, first_name, last_name")
          .eq("school_id", schoolId)
          .in("id", studentIds);

        for (const st of studentsData || []) {
          linkedStudents.push({
            id: st.id,
            first_name: st.first_name,
            last_name: st.last_name,
          });
        }

        const { data: addrData } = await supabase
          .from("student_addresses")
          .select("kind, line1, landmark, city, district, state, pin")
          .eq("school_id", schoolId)
          .eq("student_id", studentIds[0]);

        for (const addr of addrData || []) {
          const mapped: StudentAddressInput = {
            kind: addr.kind,
            line1: addr.line1 || "",
            landmark: addr.landmark || "",
            city: addr.city || "",
            district: addr.district || "",
            state: addr.state || "",
            pin: addr.pin || "",
          };
          if (addr.kind === "current" && !savedCurrentAddress) {
            savedCurrentAddress = mapped;
          } else if (addr.kind === "permanent" && !savedPermanentAddress) {
            savedPermanentAddress = mapped;
          }
        }
      }
    } else {
      const spKey = getStudentParentsCacheKey(schoolId);
      const cachedSp = typeof localStorage !== "undefined" ? localStorage.getItem(spKey) : null;
      const links: StudentParent[] = cachedSp ? JSON.parse(cachedSp) : [];
      const parentLinks = links.filter((l) => l.parent_id === foundParent!.id);

      const listRes2 = await listStudents(schoolId, { limit: 1000 });
      const allStudents = listRes2.response?.data || [];
      const studentMap = new Map(allStudents.map((s) => [s.id, s]));
      for (const link of parentLinks) {
        const st = studentMap.get(link.student_id);
        if (st) {
          linkedStudents.push({
            id: st.id,
            first_name: st.first_name,
            last_name: st.last_name,
            class_name: st.class_name || undefined,
          });
        }
      }

      if (parentLinks.length > 0 && typeof localStorage !== "undefined") {
        const addrKey = `myzkool_student_addresses_${schoolId}`;
        const rawAddrs = localStorage.getItem(addrKey);
        if (rawAddrs) {
          const addrs = JSON.parse(rawAddrs) as (StudentAddressInput & { student_id?: string })[];
          const siblingAddrs = addrs.filter((a) => a.student_id === parentLinks[0].student_id);
          savedCurrentAddress = siblingAddrs.find((a) => a.kind === "current") || null;
          savedPermanentAddress = siblingAddrs.find((a) => a.kind === "permanent") || null;
        }
      }
    }
  } catch { }

  const finalResult: ParentLookupResult = {
    found: true,
    parent: foundParent,
    linked_students: linkedStudents,
    address: savedCurrentAddress,
    permanent_address: savedPermanentAddress,
  };

  return {
    ...finalResult,
    result: finalResult,
  };
}

/**
 * Create notification outbox entry
 */
export async function createNotificationOutbox(
  schoolId: string,
  input: NotificationOutboxInput
): Promise<{ outbox?: NotificationOutbox; error?: string }> {
  if (!schoolId) {
    return { error: "school_id is required" };
  }

  const timestamp = new Date().toISOString();
  const outbox: NotificationOutbox = {
    id: crypto.randomUUID(),
    school_id: schoolId,
    ...input,
    status: "queued",
    attempts: 0,
    created_at: timestamp,
    scheduled_at: input.scheduled_at || timestamp,
  };

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("notification_outbox")
        .insert(outbox)
        .select()
        .single();

      if (!error && data) {
        return { outbox: data as NotificationOutbox };
      }
      return { error: error?.message || "Failed to create notification" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  // Local storage fallback
  try {
    const cacheKey = getNotificationOutboxCacheKey(schoolId);
    const cached = localStorage.getItem(cacheKey);
    const outboxItems: NotificationOutbox[] = cached ? JSON.parse(cached) : [];
    outboxItems.push(outbox);
    localStorage.setItem(cacheKey, JSON.stringify(outboxItems));
    return { outbox };
  } catch {
    return { error: "Failed to create notification" };
  }
}

/**
 * Get current academic year for a school
 */
export async function getCurrentAcademicYear(schoolId: string): Promise<{ year?: AcademicYear; error?: string }> {
  if (!schoolId) {
    return { error: "school_id is required" };
  }

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("academic_years")
        .select("*")
        .eq("school_id", schoolId)
        .eq("is_current", true)
        .single();

      if (!error && data) {
        return { year: data as AcademicYear };
      }
      return { error: error?.message || "No current academic year found" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  return {
    year: {
      id: "ay-2026-27",
      school_id: schoolId,
      start_year: 2026,
      end_year: 2027,
      label: "2026-2027",
      start_date: "2026-04-01",
      end_date: "2027-03-31",
      is_current: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
  };
}

/**
 * Get class by ID
 */
export async function getClassById(schoolId: string, classId: string): Promise<{ class?: SchoolClass; error?: string }> {
  if (!schoolId || !classId) {
    return { error: "school_id and class_id are required" };
  }

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("classes")
        .select("*")
        .eq("school_id", schoolId)
        .eq("id", classId)
        .single();

      if (!error && data) {
        return { class: data as SchoolClass };
      }
      return { error: error?.message || "Class not found" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  return {
    class: {
      id: classId,
      school_id: schoolId,
      academic_year_id: "ay-2026-27",
      name: "Class 1",
      sort_order: 1,
      status: "active",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
  };
}

/**
 * Get section by ID
 */
export async function getSectionById(schoolId: string, sectionId: string): Promise<{ section?: SchoolSection; error?: string }> {
  if (!schoolId || !sectionId) {
    return { error: "school_id and section_id are required" };
  }

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("sections")
        .select("*")
        .eq("school_id", schoolId)
        .eq("id", sectionId)
        .single();

      if (!error && data) {
        return { section: data as SchoolSection };
      }
      return { error: error?.message || "Section not found" };
    } catch (err) {
      return { error: String(err) };
    }
  }

  return {
    section: {
      id: sectionId,
      school_id: schoolId,
      academic_year_id: "ay-2026-27",
      class_id: "cls-1",
      name: "A",
      sort_order: 1,
      status: "active",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
  };
}

/**
 * Admission wizard - Transactional admission with full atomic rollback
 * Writes student + enrollment + addresses + parents + links + sensitive + medical + documents + audit + outbox in ONE unit.
 * On ANY failure, full rollback ensures ZERO orphan rows remain in ANY table.
 */
export async function admitStudentTransactional(
  schoolId: string,
  payload: AdmissionWizardPayload,
  actorId: string,
  actorRole: string,
  options?: {
    forceFailAtStep?: "counter" | "student" | "enrollment" | "address" | "parent" | "sensitive" | "medical" | "document" | "transport" | "fee" | "outbox";
  }
): Promise<{ student?: Student; error?: string; rolledBack?: boolean }> {
  if (!schoolId) {
    return { error: "school_id is required" };
  }

  const rollbackStack: Array<() => Promise<void>> = [];

  try {
    // Check permission
    const roleLower = (actorRole || "admin").toLowerCase().trim().replace(/[\s-]+/g, "_");
    const rolePermissions = getPermissionsForRole(roleLower);
    const canWrite =
      roleLower === "owner" ||
      roleLower === "admin" ||
      roleLower === "school_admin" ||
      roleLower === "super_admin" ||
      rolePermissions.includes("students.write") ||
      await hasPermission("students.write");

    if (!canWrite) {
      return { error: "Insufficient permissions to admit student" };
    }

    // Plan limits check (Spec 1.5, A10)
    const limitStatus = await checkSchoolStudentLimit(schoolId);
    if (limitStatus.is_blocked) {
      throw new Error(`LIMIT_REACHED: School active student limit of ${limitStatus.max_allowed} reached for plan ${limitStatus.plan_tier}`);
    }

    // STEP 1: Counter & Admission Number
    let admissionNo = payload.step1_basic.admission_no;
    if (!admissionNo) {
      const counterRes = await getNextCounter(schoolId, "admission_no");
      if (counterRes.error) {
        throw new Error(`Failed to generate admission number: ${counterRes.error}`);
      }
      const admissionSeq = counterRes.value;
      admissionNo = formatAdmissionNumber(new Date().getFullYear(), admissionSeq);
    }

    if (options?.forceFailAtStep === "counter") {
      throw new Error("Forced failure at counter step");
    }

    // Pre-calculate Aadhaar sensitive hashes if provided
    let aadhaarLast4: string | null = null;
    let aadhaarHash: string | null = null;
    let encryptedAadhaar: string | null = null;

    if (payload.step5_sensitive?.aadhaar_number) {
      const clean = cleanAadhaar(payload.step5_sensitive.aadhaar_number);
      if (clean && clean.length !== 12) {
        throw new Error("Aadhaar number must be exactly 12 digits when provided.");
      }
      if (clean && clean.length === 12) {
        const sealed = await sealAadhaarForStorage(schoolId, clean);
        aadhaarLast4 = sealed.aadhaar_last4;
        aadhaarHash = sealed.aadhaar_hash;
        encryptedAadhaar = sealed.aadhaar_enc;
      }
    }

    // STEP 2: Create Student record
    const studentId = crypto.randomUUID();
    const timestamp = new Date().toISOString();
    const rawPrevBalanceRupees = Number(payload.step8_fee?.previous_year_balance_rupees || 0);
    if (Number.isNaN(rawPrevBalanceRupees) || rawPrevBalanceRupees < 0) {
      throw new Error("Previous year balance cannot be negative.");
    }
    const prevYearBalanceRupees = Math.round(rawPrevBalanceRupees * 100) / 100;
    const prevYearBalancePaise = Math.round(prevYearBalanceRupees * 100);
    const prevYearLabel = payload.step8_fee?.previous_academic_year_label?.trim() || "";
    if (prevYearBalancePaise > 0 && !prevYearLabel) {
      throw new Error("Previous academic year is required when previous year balance is greater than ₹0.");
    }
    const studentRecord: Student = {
      id: studentId,
      school_id: schoolId,
      admission_no: admissionNo,
      first_name: payload.step1_basic.first_name,
      middle_name: payload.step1_basic.middle_name,
      last_name: payload.step1_basic.last_name,
      dob: payload.step1_basic.dob,
      gender: payload.step1_basic.gender,
      blood_group: payload.step1_basic.blood_group,
      nationality: payload.step1_basic.nationality || "Indian",
      religion: payload.step1_basic.religion,
      category: payload.step1_basic.category,
      mother_tongue: payload.step1_basic.mother_tongue,
      is_rte: payload.step3_academic.is_rte,
      photo_path: payload.step1_basic.photo_path,
      previous_year_balance_paise: 0,
      aadhaar_enc: encryptedAadhaar as any,
      aadhaar_last4: aadhaarLast4,
      aadhaar_hash: aadhaarHash,
      admission_date: payload.step3_academic.admission_date,
      admission_type: payload.step3_academic.admission_type,
      admission_class_id: payload.step3_academic.class_id,
      house: payload.step3_academic.house,
      medium: payload.step3_academic.medium,
      sr_no: payload.step1_basic.sr_no,
      apaar_id: payload.step1_basic.apaar_id,
      status: "enrolled",
      created_at: timestamp,
      updated_at: timestamp,
      created_by: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actorId) ? actorId : null,
      updated_by: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(actorId) ? actorId : null,
    };

    if (isSupabaseConfigured) {
      const { aadhaar_enc: _aEnc, aadhaar_last4: _aL4, aadhaar_hash: _aHash, ...studentDbRow } = studentRecord as any;
      const { error: insErr } = await supabase.from("students").insert(studentDbRow);
      if (insErr) {
        if (insErr.code === "23505" || insErr.message?.includes("admission_no") || insErr.message?.includes("unique")) {
          throw new Error(`A student with admission number '${admissionNo}' already exists in this school.`);
        }
        throw new Error(`Failed to insert student: ${insErr.message}`);
      }
    } else {
      const cacheKey = getStudentsCacheKey(schoolId);
      const cached = localStorage.getItem(cacheKey);
      const students: Student[] = cached ? JSON.parse(cached) : [];
      if (students.some((s) => s.admission_no === admissionNo)) {
        throw new Error(`A student with admission number '${admissionNo}' already exists in this school.`);
      }
      students.push(studentRecord);
      localStorage.setItem(cacheKey, JSON.stringify(students));
    }

    rollbackStack.push(async () => {
      if (isSupabaseConfigured) {
        await supabase.from("students").delete().eq("id", studentId).eq("school_id", schoolId);
      } else {
        const cacheKey = getStudentsCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const students: Student[] = cached ? JSON.parse(cached) : [];
        localStorage.setItem(cacheKey, JSON.stringify(students.filter(s => s.id !== studentId)));
      }
    });

    if (options?.forceFailAtStep === "student") {
      throw new Error("Forced failure at student step");
    }

    // STEP 3: Create Enrollment
    const enrollmentId = crypto.randomUUID();
    const enrollmentRecord: StudentEnrollment = {
      id: enrollmentId,
      school_id: schoolId,
      student_id: studentId,
      academic_year_id: payload.step3_academic.academic_year_id,
      class_id: payload.step3_academic.class_id,
      section_id: payload.step3_academic.section_id,
      roll_no: payload.step3_academic.roll_no,
      status: "active",
      enrolled_on: payload.step3_academic.admission_date,
      created_at: timestamp,
      updated_at: timestamp,
    };

    if (isSupabaseConfigured) {
      const { error: enrErr } = await supabase.from("student_enrollments").insert(enrollmentRecord);
      if (enrErr) throw new Error(`Failed to insert enrollment: ${enrErr.message}`);
    } else {
      const cacheKey = getStudentEnrollmentsCacheKey(schoolId);
      const cached = localStorage.getItem(cacheKey);
      const enrollments: StudentEnrollment[] = cached ? JSON.parse(cached) : [];
      enrollments.push(enrollmentRecord);
      localStorage.setItem(cacheKey, JSON.stringify(enrollments));
    }

    rollbackStack.push(async () => {
      if (isSupabaseConfigured) {
        await supabase.from("student_enrollments").delete().eq("id", enrollmentId);
      } else {
        const cacheKey = getStudentEnrollmentsCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const list: StudentEnrollment[] = cached ? JSON.parse(cached) : [];
        localStorage.setItem(cacheKey, JSON.stringify(list.filter(e => e.id !== enrollmentId)));
      }
    });

    if (options?.forceFailAtStep === "enrollment") {
      throw new Error("Forced failure at enrollment step");
    }

    // STEP 4: Addresses
    const addressIds: string[] = [];
    const currentAddr: StudentAddress = {
      id: crypto.randomUUID(),
      school_id: schoolId,
      student_id: studentId,
      kind: "current",
      ...payload.step2_guardian.current_address,
      created_at: timestamp,
      updated_at: timestamp,
    };
    addressIds.push(currentAddr.id);

    const addrList: StudentAddress[] = [currentAddr];
    if (payload.step2_guardian.same_as_current) {
      addrList.push({
        ...currentAddr,
        id: crypto.randomUUID(),
        kind: "permanent",
      });
      addressIds.push(addrList[1].id);
    } else if (payload.step2_guardian.permanent_address) {
      const permAddr: StudentAddress = {
        id: crypto.randomUUID(),
        school_id: schoolId,
        student_id: studentId,
        kind: "permanent",
        ...payload.step2_guardian.permanent_address,
        created_at: timestamp,
        updated_at: timestamp,
      };
      addrList.push(permAddr);
      addressIds.push(permAddr.id);
    }

    if (isSupabaseConfigured) {
      const { error: addrErr } = await supabase.from("student_addresses").insert(addrList);
      if (addrErr) throw new Error(`Failed to insert addresses: ${addrErr.message}`);
    } else {
      const cacheKey = getStudentAddressesCacheKey(schoolId);
      const cached = localStorage.getItem(cacheKey);
      const addrs: StudentAddress[] = cached ? JSON.parse(cached) : [];
      addrs.push(...addrList);
      localStorage.setItem(cacheKey, JSON.stringify(addrs));
    }

    rollbackStack.push(async () => {
      if (isSupabaseConfigured) {
        await supabase.from("student_addresses").delete().in("id", addressIds);
      } else {
        const cacheKey = getStudentAddressesCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const list: StudentAddress[] = cached ? JSON.parse(cached) : [];
        const addressIdSet = new Set(addressIds);
        localStorage.setItem(cacheKey, JSON.stringify(list.filter(a => !addressIdSet.has(a.id))));
      }
    });

    if (options?.forceFailAtStep === "address") {
      throw new Error("Forced failure at address step");
    }

    // STEP 5: Parents & Guardian linking
    const parentEntries = [
      { key: "father", data: payload.step2_guardian.father, relation: "father" as ParentRelation },
      { key: "mother", data: payload.step2_guardian.mother, relation: "mother" as ParentRelation },
      { key: "guardian", data: payload.step2_guardian.guardian, relation: "guardian" as ParentRelation },
    ].filter(p => p.data && p.data.phone);

    const createdParentIds: string[] = [];
    const createdLinkIds: string[] = [];
    const createdConsentIds: string[] = [];
    let primaryParentPhone: string | null = null;
    let primaryParentConsented = false;

    for (const entry of parentEntries) {
      const pData = entry.data!;
      const cleanPhone = pData.phone.replace(/\D/g, "").slice(-10);

      // Check if parent already exists by phone
      const lookup = await lookupParentByPhone(schoolId, cleanPhone);
      let parentId: string;

      if (lookup.found && lookup.parent) {
        parentId = lookup.parent.id;
      } else {
        parentId = crypto.randomUUID();
        const newParent: Parent = {
          id: parentId,
          school_id: schoolId,
          full_name: pData.full_name,
          phone: cleanPhone,
          whatsapp_phone: pData.whatsapp_phone || cleanPhone,
          email: pData.email || null,
          occupation: pData.occupation || null,
          qualification: pData.qualification || null,
          annual_income_band: pData.annual_income_band || null,
          created_at: timestamp,
          updated_at: timestamp,
        };

        if (isSupabaseConfigured) {
          const { error: pErr } = await supabase.from("parents").insert(newParent);
          if (pErr) throw new Error(`Failed to insert parent: ${pErr.message}`);
        } else {
          const cacheKey = getParentsCacheKey(schoolId);
          const cached = localStorage.getItem(cacheKey);
          const parents: Parent[] = cached ? JSON.parse(cached) : [];
          parents.push(newParent);
          localStorage.setItem(cacheKey, JSON.stringify(parents));
        }
        createdParentIds.push(parentId);
      }

      // Link parent to student
      const linkId = crypto.randomUUID();
      const isPrimary = pData.is_primary_contact ?? (entry.relation === "father");
      if (isPrimary) {
        primaryParentPhone = cleanPhone;
        primaryParentConsented = pData.whatsapp_consent !== false;
      }

      const link: StudentParent = {
        id: linkId,
        school_id: schoolId,
        student_id: studentId,
        parent_id: parentId,
        relation: entry.relation,
        is_primary_contact: isPrimary,
        is_fee_payer: pData.is_fee_payer ?? isPrimary,
        is_emergency_contact: pData.is_emergency_contact ?? true,
        can_pickup: pData.can_pickup ?? true,
        lives_with: pData.lives_with ?? true,
        created_at: timestamp,
        updated_at: timestamp,
      };

      if (isSupabaseConfigured) {
        const { error: spErr } = await supabase.from("student_parents").insert(link);
        if (spErr) throw new Error(`Failed to link parent: ${spErr.message}`);
      } else {
        const cacheKey = getStudentParentsCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const links: StudentParent[] = cached ? JSON.parse(cached) : [];
        links.push(link);
        localStorage.setItem(cacheKey, JSON.stringify(links));
      }
      createdLinkIds.push(linkId);

      // WhatsApp communication consent
      const consentId = crypto.randomUUID();
      const consentRecord: CommunicationConsent = {
        id: consentId,
        school_id: schoolId,
        parent_id: parentId,
        channel: "whatsapp",
        status: pData.whatsapp_consent !== false ? "opted_in" : "opted_out",
        captured_at: timestamp,
        source: "admission_form",
        captured_by: actorId,
        created_at: timestamp,
        updated_at: timestamp,
      };

      if (isSupabaseConfigured) {
        await supabase.from("communication_consents").insert(consentRecord);
      } else {
        const cKey = getCommunicationConsentsCacheKey(schoolId);
        const cCached = localStorage.getItem(cKey);
        const consents: CommunicationConsent[] = cCached ? JSON.parse(cCached) : [];
        consents.push(consentRecord);
        localStorage.setItem(cKey, JSON.stringify(consents));
      }
      createdConsentIds.push(consentId);
    }

    rollbackStack.push(async () => {
      if (isSupabaseConfigured) {
        if (createdLinkIds.length) await supabase.from("student_parents").delete().in("id", createdLinkIds);
        if (createdConsentIds.length) await supabase.from("communication_consents").delete().in("id", createdConsentIds);
        if (createdParentIds.length) await supabase.from("parents").delete().in("id", createdParentIds);
      } else {
        const createdLinkIdSet = new Set(createdLinkIds);
        const createdConsentIdSet = new Set(createdConsentIds);
        const createdParentIdSet = new Set(createdParentIds);

        const spKey = getStudentParentsCacheKey(schoolId);
        const spCached = localStorage.getItem(spKey);
        const links: StudentParent[] = spCached ? JSON.parse(spCached) : [];
        localStorage.setItem(spKey, JSON.stringify(links.filter(l => !createdLinkIdSet.has(l.id))));

        const cKey = getCommunicationConsentsCacheKey(schoolId);
        const cCached = localStorage.getItem(cKey);
        const consents: CommunicationConsent[] = cCached ? JSON.parse(cCached) : [];
        localStorage.setItem(cKey, JSON.stringify(consents.filter(c => !createdConsentIdSet.has(c.id))));

        const pKey = getParentsCacheKey(schoolId);
        const pCached = localStorage.getItem(pKey);
        const parents: Parent[] = pCached ? JSON.parse(pCached) : [];
        localStorage.setItem(pKey, JSON.stringify(parents.filter(p => !createdParentIdSet.has(p.id))));
      }
    });

    if (options?.forceFailAtStep === "parent") {
      throw new Error("Forced failure at parent step");
    }

    // STEP 6: Sensitive Aadhaar Storage (AES-256-GCM)
    if (encryptedAadhaar) {
      const sensitiveRecord: StudentSensitive = {
        student_id: studentId,
        school_id: schoolId,
        aadhaar_enc: encryptedAadhaar,
        aadhaar_last4: aadhaarLast4,
        aadhaar_hash: aadhaarHash,
        created_at: timestamp,
        updated_at: timestamp,
      };

      if (isSupabaseConfigured) {
        const dbSensitiveRecord = {
          ...sensitiveRecord,
          aadhaar_enc: toPostgresByteaHex(encryptedAadhaar),
        };
        const { error: sensErr } = await supabase.from("student_sensitive").insert(dbSensitiveRecord);
        if (sensErr) throw new Error(`Failed to insert sensitive record: ${sensErr.message}`);
      } else {
        const cacheKey = getStudentSensitiveCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const sensList: StudentSensitive[] = cached ? JSON.parse(cached) : [];
        sensList.push(sensitiveRecord);
        localStorage.setItem(cacheKey, JSON.stringify(sensList));
      }

      rollbackStack.push(async () => {
        if (isSupabaseConfigured) {
          await supabase.from("student_sensitive").delete().eq("student_id", studentId);
        } else {
          const cacheKey = getStudentSensitiveCacheKey(schoolId);
          const cached = localStorage.getItem(cacheKey);
          const sensList: StudentSensitive[] = cached ? JSON.parse(cached) : [];
          localStorage.setItem(cacheKey, JSON.stringify(sensList.filter(s => s.student_id !== studentId)));
        }
      });
    }

    if (options?.forceFailAtStep === "sensitive") {
      throw new Error("Forced failure at sensitive step");
    }

    // STEP 7: Medical Record
    const hasMedicalData =
      payload.step6_medical &&
      Object.values(payload.step6_medical).some((v) => typeof v === "string" ? v.trim().length > 0 : Boolean(v));
    if (hasMedicalData) {
      const medRecord: StudentMedical = {
        student_id: studentId,
        school_id: schoolId,
        ...payload.step6_medical,
        updated_by: isValidUuid(actorId) ? actorId : undefined,
        updated_at: timestamp,
      };

      if (isSupabaseConfigured) {
        const { error: medErr } = await supabase.from("student_medical").insert(medRecord);
        if (medErr) throw new Error(`Failed to insert medical record: ${medErr.message}`);
      } else {
        const cacheKey = getStudentMedicalCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const medList: StudentMedical[] = cached ? JSON.parse(cached) : [];
        medList.push(medRecord);
        localStorage.setItem(cacheKey, JSON.stringify(medList));
      }

      rollbackStack.push(async () => {
        if (isSupabaseConfigured) {
          await supabase.from("student_medical").delete().eq("student_id", studentId);
        } else {
          const cacheKey = getStudentMedicalCacheKey(schoolId);
          const cached = localStorage.getItem(cacheKey);
          const medList: StudentMedical[] = cached ? JSON.parse(cached) : [];
          localStorage.setItem(cacheKey, JSON.stringify(medList.filter(m => m.student_id !== studentId)));
        }
      });
    }

    if (options?.forceFailAtStep === "medical") {
      throw new Error("Forced failure at medical step");
    }

    // STEP 8: Documents Vault
    const docIds: string[] = [];
    if (payload.step4_documents && payload.step4_documents.length > 0) {
      const docList: StudentDocument[] = payload.step4_documents.map(d => ({
        id: crypto.randomUUID(),
        school_id: schoolId,
        student_id: studentId,
        doc_type: d.doc_type,
        status: d.status || "uploaded",
        file_name: d.file_name,
        mime: d.mime,
        size_bytes: d.size_bytes,
        expected_on: d.expected_on,
        storage_path: `documents/${schoolId}/${studentId}/${d.doc_type}.${d.file_name?.split('.').pop() || 'pdf'}`,
        uploaded_by: actorId,
        uploaded_at: timestamp,
        created_at: timestamp,
        updated_at: timestamp,
      }));

      docIds.push(...docList.map(d => d.id));

      if (isSupabaseConfigured) {
        const { error: docErr } = await supabase.from("student_documents").insert(docList);
        if (docErr) throw new Error(`Failed to insert documents: ${docErr.message}`);
      } else {
        const cacheKey = getStudentDocumentsCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const docs: StudentDocument[] = cached ? JSON.parse(cached) : [];
        docs.push(...docList);
        localStorage.setItem(cacheKey, JSON.stringify(docs));
      }

      rollbackStack.push(async () => {
        if (isSupabaseConfigured) {
          await supabase.from("student_documents").delete().in("id", docIds);
        } else {
          const cacheKey = getStudentDocumentsCacheKey(schoolId);
          const cached = localStorage.getItem(cacheKey);
          const docs: StudentDocument[] = cached ? JSON.parse(cached) : [];
          const docIdSet = new Set(docIds);
          localStorage.setItem(cacheKey, JSON.stringify(docs.filter(d => !docIdSet.has(d.id))));
        }
      });
    }

    if (options?.forceFailAtStep === "document") {
      throw new Error("Forced failure at document step");
    }

    // STEP 9: Previous school & Achievements if present
    const prevSchoolInput = payload.step3_academic.previous_school;
    const hasPrevSchoolData = Boolean(
      prevSchoolInput &&
        (prevSchoolInput.school_name?.trim() ||
          prevSchoolInput.last_class?.trim() ||
          prevSchoolInput.tc_no?.trim() ||
          prevSchoolInput.tc_date ||
          (prevSchoolInput.result_percent !== undefined && !Number.isNaN(prevSchoolInput.result_percent)))
    );
    if (hasPrevSchoolData && prevSchoolInput) {
      if (
        prevSchoolInput.result_percent !== undefined &&
        (prevSchoolInput.result_percent < 0 || prevSchoolInput.result_percent > 100)
      ) {
        throw new Error("Last Class Result % must be between 0 and 100.");
      }
      const psRecord: StudentPreviousSchool = {
        id: crypto.randomUUID(),
        school_id: schoolId,
        student_id: studentId,
        ...prevSchoolInput,
        school_name: prevSchoolInput.school_name?.trim() || "Previous School",
        created_at: timestamp,
        updated_at: timestamp,
      };
      if (isSupabaseConfigured) {
        const { error: psErr } = await supabase.from("student_previous_schools").insert(psRecord);
        if (psErr) throw new Error(`Failed to save previous school details: ${psErr.message}`);
      } else {
        const cacheKey = `myzkool_student_previous_schools_${schoolId}`;
        const cached = localStorage.getItem(cacheKey);
        const list = cached ? JSON.parse(cached) : [];
        list.push(psRecord);
        localStorage.setItem(cacheKey, JSON.stringify(list));
      }
      rollbackStack.push(async () => {
        if (isSupabaseConfigured) {
          await supabase.from("student_previous_schools").delete().eq("id", psRecord.id);
        } else {
          const cacheKey = `myzkool_student_previous_schools_${schoolId}`;
          const cached = localStorage.getItem(cacheKey);
          const list = cached ? JSON.parse(cached) : [];
          localStorage.setItem(cacheKey, JSON.stringify(list.filter((x: any) => x.id !== psRecord.id)));
        }
      });
    }

    // STEP 10: Transport Assignment (Spec C5.1, C7)
    let transportAssignmentId: string | null = null;
    if (payload.step7_transport?.opt_in) {
      const tPayload = payload.step7_transport;
      if (!tPayload.route_id || !tPayload.stop_id) {
        throw new Error("Transport route and stop are required when opting into transport");
      }
      const academicYearId = payload.step3_academic?.academic_year_id;
      if (!academicYearId) {
        throw new Error("Academic year is required for transport assignment");
      }

      const pickup = tPayload.pickup !== false;
      const dropoff = tPayload.dropoff !== false;
      if (!pickup && !dropoff) {
        throw new Error("At least one of pickup or dropoff must be selected when opting into transport");
      }
      let serviceType: ServiceType = "both";
      if (pickup && !dropoff) {
        serviceType = "pickup_only";
      } else if (!pickup && dropoff) {
        serviceType = "drop_only";
      }

      const effectiveFrom = payload.step3_academic?.admission_date || new Date().toISOString().split("T")[0];

      const assignRes = await createAssignment(schoolId, {
        student_id: studentId,
        academic_year_id: academicYearId,
        route_id: tPayload.route_id,
        pickup_stop_id: tPayload.stop_id,
        drop_stop_id: tPayload.stop_id,
        service_type: serviceType,
        effective_from: effectiveFrom,
        actor_id: actorId,
        actor_role: actorRole,
      });

      if (!assignRes.success || !assignRes.assignment) {
        throw new Error(assignRes.error || "Failed to create transport assignment");
      }

      transportAssignmentId = assignRes.assignment.id;

      rollbackStack.push(async () => {
        if (transportAssignmentId) {
          if (isSupabaseConfigured) {
            const { data: createdDues } = await supabase
              .from("student_dues")
              .select("id")
              .eq("school_id", schoolId)
              .eq("student_id", studentId)
              .eq("source", "transport")
              .eq("source_ref", transportAssignmentId);
            const dueIds = (createdDues || []).map((d: any) => d.id);
            if (dueIds.length > 0) {
              await supabase.from("fee_ledger").delete().eq("school_id", schoolId).in("due_id", dueIds);
              await supabase.from("student_dues").delete().eq("school_id", schoolId).in("id", dueIds);
            }
            await supabase.from("transport_assignments").delete().eq("id", transportAssignmentId).eq("school_id", schoolId);
          } else {
            const duesKey = `myzkool_student_dues_${schoolId}`;
            const duesCached = localStorage.getItem(duesKey);
            const allDues: any[] = duesCached ? JSON.parse(duesCached) : [];
            const duesToRemove = allDues.filter(
              (d: any) => d.student_id === studentId && d.source === "transport" && d.source_ref === transportAssignmentId
            );
            const dueIdsToRemove = new Set(duesToRemove.map((d: any) => d.id));
            localStorage.setItem(duesKey, JSON.stringify(allDues.filter((d: any) => !dueIdsToRemove.has(d.id))));

            const ledgerKey = `myzkool_fee_ledger_${schoolId}`;
            const ledgerCached = localStorage.getItem(ledgerKey);
            const allLedger: any[] = ledgerCached ? JSON.parse(ledgerCached) : [];
            localStorage.setItem(ledgerKey, JSON.stringify(allLedger.filter((l: any) => !dueIdsToRemove.has(l.due_id))));

            const assignKey = `myzkool_transport_assignments_${schoolId}`;
            const assignCached = localStorage.getItem(assignKey);
            const allAssigns: any[] = assignCached ? JSON.parse(assignCached) : [];
            localStorage.setItem(assignKey, JSON.stringify(allAssigns.filter((a: any) => a.id !== transportAssignmentId)));
          }
        }
      });
    }

    if (options?.forceFailAtStep === "transport") {
      throw new Error("Forced failure at transport step");
    }

    // STEP 11: Fee Structure Assignment & Dues Generation (Spec B1, B6)
    const schoolFeeService = createFeeService(schoolId);
    const academicYearId = payload.step3_academic?.academic_year_id;
    const classId = payload.step3_academic?.class_id;
    const isRte = Boolean(payload.step3_academic?.is_rte);
    const admissionType = payload.step3_academic?.admission_type || "new";
    const admissionDate = payload.step3_academic?.admission_date;
    const selectedStructureId = payload.step8_fee?.fee_structure_id;

    let createdFeeAssignmentId: string | null = null;

    if (selectedStructureId) {
      const feeRes = await schoolFeeService.assignStructure(studentId, {
        structureId: selectedStructureId,
        classId,
        academicYearId,
        isRte,
        admissionType,
        admissionDate,
        actorId,
      });
      if (!feeRes.success) {
        throw new Error(feeRes.error || "Failed to assign fee structure");
      }
      createdFeeAssignmentId = feeRes.assignmentId || null;
    } else {
      // Auto-assign based on school settings if no specific structure selected
      const feeRes = await schoolFeeService.assignStructure(studentId, {
        classId,
        academicYearId,
        isRte,
        admissionType,
        admissionDate,
        actorId,
      });
      if (!feeRes.success && feeRes.error) {
        throw new Error(feeRes.error);
      }
      createdFeeAssignmentId = feeRes.assignmentId || null;
    }

    // Persist Previous Year Balance ONLY after student & fee assignment succeed (atomic & idempotent)
    if (prevYearBalancePaise > 0 && academicYearId && prevYearLabel) {
      const pybRes = await recordPreviousYearBalance({
        schoolId,
        studentId,
        currentAcademicYearId: academicYearId,
        sourceAcademicYearId: payload.step8_fee?.previous_academic_year_id || null,
        sourceAcademicYearLabel: prevYearLabel,
        amountPaise: prevYearBalancePaise,
        entrySource: "ADMISSION_WIZARD",
        remarks: payload.step8_fee?.previous_year_balance_remarks || null,
        idempotencyKey: `admission:${studentId}:${normalizeAcademicYearLabel(prevYearLabel)}`,
        actorId,
      });

      if (!pybRes.success) {
        throw new Error(pybRes.error || "Failed to record previous year balance.");
      }

      if (pybRes.due_id && !pybRes.idempotent) {
        const createdDueId = pybRes.due_id;
        rollbackStack.push(async () => {
          if (isSupabaseConfigured) {
            await supabase.from("fee_ledger").delete().eq("due_id", createdDueId).eq("school_id", schoolId);
            await supabase.from("student_dues").delete().eq("id", createdDueId).eq("school_id", schoolId);
          } else {
            const duesKey = `myzkool_student_dues_${schoolId}`;
            const cur = JSON.parse(localStorage.getItem(duesKey) || "[]");
            localStorage.setItem(duesKey, JSON.stringify(cur.filter((d: any) => d.id !== createdDueId)));
            const ledKey = `myzkool_fee_ledger_${schoolId}`;
            const curLed = JSON.parse(localStorage.getItem(ledKey) || "[]");
            localStorage.setItem(ledKey, JSON.stringify(curLed.filter((l: any) => l.due_id !== createdDueId)));
          }
        });
      }
    }

    if (createdFeeAssignmentId) {
      const assignmentIdToRollback = createdFeeAssignmentId;
      rollbackStack.push(async () => {
        if (isSupabaseConfigured) {
          const { data: createdDues } = await supabase
            .from("student_dues")
            .select("id")
            .eq("school_id", schoolId)
            .eq("student_id", studentId)
            .eq("source", "structure")
            .eq("source_ref", assignmentIdToRollback);
          const dueIds = (createdDues || []).map((d: any) => d.id);
          if (dueIds.length > 0) {
            await supabase.from("fee_ledger").delete().eq("school_id", schoolId).in("due_id", dueIds);
            await supabase.from("student_dues").delete().eq("school_id", schoolId).in("id", dueIds);
          }
          await supabase.from("student_fee_assignments").delete().eq("id", assignmentIdToRollback).eq("school_id", schoolId);
        } else {
          const duesKey = `myzkool_student_dues_${schoolId}`;
          const duesCached = localStorage.getItem(duesKey);
          const allDues: any[] = duesCached ? JSON.parse(duesCached) : [];
          const duesToRemove = allDues.filter(
            (d: any) => d.student_id === studentId && d.source === "structure" && d.source_ref === assignmentIdToRollback
          );
          const dueIdsToRemove = new Set(duesToRemove.map((d: any) => d.id));
          localStorage.setItem(duesKey, JSON.stringify(allDues.filter((d: any) => !dueIdsToRemove.has(d.id))));

          const ledgerKey = `myzkool_fee_ledger_${schoolId}`;
          const ledgerCached = localStorage.getItem(ledgerKey);
          const allLedger: any[] = ledgerCached ? JSON.parse(ledgerCached) : [];
          localStorage.setItem(ledgerKey, JSON.stringify(allLedger.filter((l: any) => !dueIdsToRemove.has(l.due_id))));

          const feeAssignKeys = [`myzkool_fee_assignments_${schoolId}`, `myzkool_student_fee_assignments_${schoolId}`];
          for (const aKey of feeAssignKeys) {
            const assignCached = localStorage.getItem(aKey);
            if (assignCached) {
              const allAssigns: any[] = JSON.parse(assignCached);
              localStorage.setItem(aKey, JSON.stringify(allAssigns.filter((a: any) => a.id !== assignmentIdToRollback)));
            }
          }
        }
      });
    }

    if (options?.forceFailAtStep === "fee") {
      throw new Error("Forced failure at fee step");
    }

    // STEP 11: Student Timeline Event
    const eventRecord: StudentEvent = {
      id: crypto.randomUUID(),
      school_id: schoolId,
      student_id: studentId,
      kind: "admitted",
      summary: `Admitted to Class ${payload.step3_academic.class_id} (Admission No: ${admissionNo})`,
      created_by: actorId,
      created_at: timestamp,
    };

    if (isSupabaseConfigured) {
      await supabase.from("student_events").insert(eventRecord);
    } else {
      const cacheKey = getStudentEventsCacheKey(schoolId);
      const cached = localStorage.getItem(cacheKey);
      const events: StudentEvent[] = cached ? JSON.parse(cached) : [];
      events.push(eventRecord);
      localStorage.setItem(cacheKey, JSON.stringify(events));
    }

    rollbackStack.push(async () => {
      if (isSupabaseConfigured) {
        await supabase.from("student_events").delete().eq("id", eventRecord.id);
      } else {
        const cacheKey = getStudentEventsCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const events: StudentEvent[] = cached ? JSON.parse(cached) : [];
        localStorage.setItem(cacheKey, JSON.stringify(events.filter(e => e.id !== eventRecord.id)));
      }
    });

    // STEP 12: Audit Log
    const cleanActorId = isValidUuid(actorId) ? actorId : null;
    const cleanEntityId = isValidUuid(studentId) ? studentId : crypto.randomUUID();

    const auditRow: AuditLog = {
      id: crypto.randomUUID(),
      school_id: schoolId,
      actor_id: cleanActorId,
      actor_role: actorRole,
      entity_type: "students",
      entity_id: cleanEntityId,
      action: "student.admitted",
      after: { admission_no: admissionNo, first_name: payload.step1_basic.first_name, last_name: payload.step1_basic.last_name },
      reason: "Admitted via admission wizard",
      created_at: timestamp,
    };

    if (isSupabaseConfigured) {
      try {
        const { error } = await supabase.from("audit_logs").insert({
          id: auditRow.id,
          school_id: auditRow.school_id,
          actor_id: auditRow.actor_id,
          actor_role: auditRow.actor_role || null,
          entity_type: auditRow.entity_type,
          entity_id: auditRow.entity_id,
          action: auditRow.action,
          before: auditRow.before || null,
          after: auditRow.after || null,
          reason: auditRow.reason || null,
          created_at: auditRow.created_at,
        });
        if (error) {
          console.warn("Audit log insert skipped in admission:", error.message);
        }
      } catch (err) {
        console.warn("Audit log insert error in admission:", err);
      }
    } else {
      const cacheKey = getAuditLogsCacheKey(schoolId);
      const cached = localStorage.getItem(cacheKey);
      const logs: AuditLog[] = cached ? JSON.parse(cached) : [];
      logs.push(auditRow);
      localStorage.setItem(cacheKey, JSON.stringify(logs));
    }

    rollbackStack.push(async () => {
      if (isSupabaseConfigured) {
        await supabase.from("audit_logs").delete().eq("id", auditRow.id);
      } else {
        const cacheKey = getAuditLogsCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const logs: AuditLog[] = cached ? JSON.parse(cached) : [];
        localStorage.setItem(cacheKey, JSON.stringify(logs.filter(l => l.id !== auditRow.id)));
      }
    });

    // STEP 13: WhatsApp Outbox Notification
    let outboxId: string | null = null;
    if (primaryParentPhone && primaryParentConsented) {
      const outboxRes = await createNotificationOutbox(schoolId, {
        channel: "whatsapp",
        template_key: "admission_confirmation",
        recipient_phone: primaryParentPhone,
        params: {
          student_name: `${payload.step1_basic.first_name} ${payload.step1_basic.last_name}`,
          admission_no: admissionNo,
          class_name: payload.step3_academic.class_id,
        },
        related_type: "student",
        related_id: studentId,
        dedupe_key: `admission_confirmation:${studentId}`,
      });
      if (outboxRes.outbox) {
        outboxId = outboxRes.outbox.id;
      }
    }

    rollbackStack.push(async () => {
      if (outboxId) {
        if (isSupabaseConfigured) {
          await supabase.from("notification_outbox").delete().eq("id", outboxId);
        } else {
          const cacheKey = getNotificationOutboxCacheKey(schoolId);
          const cached = localStorage.getItem(cacheKey);
          const outboxItems: NotificationOutbox[] = cached ? JSON.parse(cached) : [];
          localStorage.setItem(cacheKey, JSON.stringify(outboxItems.filter(o => o.id !== outboxId)));
        }
      }
    });

    if (options?.forceFailAtStep === "outbox") {
      throw new Error("Forced failure at outbox step");
    }

    // STEP 14: Clear draft for this user
    await deleteStudentDraft(schoolId, actorId);

    return { student: studentRecord };
  } catch (err: any) {
    // Execute rollback stack in reverse order to ensure clean state
    for await (const rollbackFn of [...rollbackStack].reverse()) {
      try {
        await rollbackFn();
      } catch (rbErr) {
        console.error("Rollback step error:", rbErr);
      }
    }
    return { error: err?.message || "Failed to admit student", rolledBack: true };
  }
}

/**
 * Fetch and map complete student records into AdmissionWizardPayload for edit mode
 */
export async function getStudentWizardData(
  schoolId: string,
  studentId: string
): Promise<{
  payload?: AdmissionWizardPayload;
  student?: Student;
  existingAadhaarLast4?: string | null;
  error?: string;
}> {
  if (!schoolId || !studentId) {
    return { error: "school_id and student_id are required" };
  }

  const { profile, error: profileErr } = await getStudentProfile(schoolId, studentId);
  if (profileErr || !profile) {
    return { error: profileErr || "Student record not found" };
  }

  // Fetch transport details
  let transportData: EnrichedStudentTransport | null = null;
  try {
    transportData = await getStudentTransportDetails(schoolId, studentId);
  } catch (err) {
    console.warn("Could not load transport details for wizard edit:", err);
  }

  // Fetch active fee assignment
  let activeFeeStructureId = "";
  try {
    if (isSupabaseConfigured) {
      const { data } = await supabase
        .from("student_fee_assignments")
        .select("structure_id")
        .eq("school_id", schoolId)
        .eq("student_id", studentId)
        .eq("status", "active")
        .maybeSingle();
      if (data?.structure_id) {
        activeFeeStructureId = data.structure_id;
      }
    } else {
      const cached = localStorage.getItem(`myzkool_student_fee_assignments_${schoolId}`);
      if (cached) {
        const assigns = JSON.parse(cached);
        const active = assigns.find((a: any) => a.student_id === studentId && a.status === "active");
        if (active?.structure_id) {
          activeFeeStructureId = active.structure_id;
        }
      }
    }
  } catch (err) {
    console.warn("Could not load fee assignment for wizard edit:", err);
  }

  // Map parents
  const father = profile.parents.find(p => p.relation === "father");
  const mother = profile.parents.find(p => p.relation === "mother");
  const guardian = profile.parents.find(p => p.relation === "guardian");

  const mapParent = <R extends "father" | "mother" | "guardian">(
    p: typeof father | undefined,
    relation: R
  ): (ParentInput & {
    relation: R;
    is_primary_contact?: boolean;
    is_fee_payer?: boolean;
    is_emergency_contact?: boolean;
    can_pickup?: boolean;
    lives_with?: boolean;
    whatsapp_consent?: boolean;
  }) | undefined => {
    if (!p) return undefined;
    return {
      full_name: p.full_name || "",
      phone: p.phone || "",
      whatsapp_phone: p.whatsapp_phone || p.phone || "",
      email: p.email || undefined,
      occupation: p.occupation || undefined,
      qualification: p.qualification || undefined,
      annual_income_band: p.annual_income_band || undefined,
      relation,
      is_primary_contact: Boolean(p.is_primary_contact),
      is_fee_payer: Boolean(p.is_fee_payer),
      is_emergency_contact: Boolean(p.is_emergency_contact),
      can_pickup: Boolean(p.can_pickup),
      lives_with: Boolean(p.lives_with),
      whatsapp_consent: true,
    };
  };

  // Map addresses
  const currentAddr = profile.addresses.find(a => a.kind === "current");
  const permAddr = profile.addresses.find(a => a.kind === "permanent");

  const currentAddressInput: StudentAddressInput = {
    kind: "current",
    line1: currentAddr?.line1 || "",
    line2: currentAddr?.line2 || undefined,
    city: currentAddr?.city || "",
    district: currentAddr?.district || "",
    state: currentAddr?.state || "",
    pin: currentAddr?.pin || "",
  };

  const sameAsCurrent = Boolean(
    permAddr &&
    currentAddr &&
    permAddr.line1 === currentAddr.line1 &&
    permAddr.pin === currentAddr.pin
  ) || !permAddr;

  const permanentAddressInput: StudentAddressInput | undefined = permAddr && !sameAsCurrent ? {
    kind: "permanent",
    line1: permAddr.line1 || "",
    line2: permAddr.line2 || undefined,
    city: permAddr.city || "",
    district: permAddr.district || "",
    state: permAddr.state || "",
    pin: permAddr.pin || "",
  } : undefined;

  // Map active enrollment
  const activeEnrollment = profile.enrollments.find(e => e.status === "active") || profile.enrollments[0];

  // Map previous school
  const prevSchool = profile.previous_schools?.[0];

  // Map documents
  const mappedDocuments: StudentDocumentInput[] = profile.documents.map(d => ({
    doc_type: d.doc_type,
    status: d.status,
    file_name: d.file_name,
    mime: d.mime,
    size_bytes: d.size_bytes,
    expected_on: d.expected_on,
  }));

  // Map transport
  let transportPayload: { opt_in: boolean; route_id?: string; stop_id?: string; pickup?: boolean; dropoff?: boolean } = { opt_in: false, pickup: true, dropoff: true };
  if (transportData?.assignment) {
    const a = transportData.assignment;
    transportPayload = {
      opt_in: true,
      route_id: a.route_id,
      stop_id: a.pickup_stop_id || a.drop_stop_id || undefined,
      pickup: a.service_type === "both" || a.service_type === "pickup_only",
      dropoff: a.service_type === "both" || a.service_type === "drop_only",
    };
  }

  const payload: AdmissionWizardPayload = {
    step1_basic: {
      first_name: profile.first_name,
      middle_name: profile.middle_name || undefined,
      last_name: profile.last_name,
      dob: profile.dob,
      gender: profile.gender,
      nationality: profile.nationality || "Indian",
      category: profile.category || "general",
      blood_group: profile.blood_group || undefined,
      religion: profile.religion || undefined,
      mother_tongue: profile.mother_tongue || undefined,
      photo_path: profile.photo_path || undefined,
      sr_no: profile.sr_no || undefined,
      apaar_id: profile.apaar_id || undefined,
      admission_no: profile.admission_no,
    },
    step2_guardian: {
      father: mapParent(father, 'father') || {
        full_name: "",
        phone: "",
        relation: "father",
        is_primary_contact: true,
        whatsapp_consent: true,
      },
      mother: mapParent(mother, 'mother'),
      guardian: mapParent(guardian, 'guardian'),
      current_address: currentAddressInput,
      permanent_address: permanentAddressInput,
      same_as_current: sameAsCurrent,
    },
    step3_academic: {
      academic_year_id: activeEnrollment?.academic_year_id || "ay-2026",
      admission_date: profile.admission_date || new Date().toISOString().split("T")[0],
      class_id: activeEnrollment?.class_id || profile.admission_class_id || "",
      section_id: activeEnrollment?.section_id || undefined,
      roll_no: activeEnrollment?.roll_no || undefined,
      admission_type: (profile.admission_type as any) || "new",
      is_rte: Boolean(profile.is_rte),
      medium: profile.medium || "English",
      house: profile.house || undefined,
      previous_school: prevSchool ? {
        school_name: prevSchool.school_name,
        last_class: prevSchool.last_class || undefined,
        board: prevSchool.board || undefined,
        tc_no: prevSchool.tc_no || undefined,
        tc_date: prevSchool.tc_date || undefined,
        result_percent:
          prevSchool.result_percent !== null && prevSchool.result_percent !== undefined
            ? Number(prevSchool.result_percent)
            : undefined,
      } : undefined,
    },
    step4_documents: mappedDocuments,
    step5_sensitive: {},
    step6_medical: profile.medical ? {
      allergies: profile.medical.allergies || undefined,
      conditions: profile.medical.conditions || undefined,
      medications: profile.medical.medications || undefined,
      special_needs: profile.medical.special_needs || undefined,
      emergency_instructions: profile.medical.emergency_instructions || undefined,
      doctor_name: profile.medical.doctor_name || undefined,
      doctor_phone: profile.medical.doctor_phone || undefined,
      vision_hearing_aids: profile.medical.vision_hearing_aids || undefined,
      preferred_hospital: profile.medical.preferred_hospital || undefined,
    } : {},
    step7_transport: transportPayload,
    step8_fee: {
      fee_structure_id: activeFeeStructureId,
      discount_concession: "none",
      previous_year_balance_rupees: profile.previous_year_balance_paise
        ? profile.previous_year_balance_paise / 100
        : 0,
    },
  };

  return {
    payload,
    student: profile,
    existingAadhaarLast4: profile.aadhaar_last4 || null,
  };
}

/**
 * Persist updates from the 9-step Admission Wizard in edit mode.
 * Strictly maintains existing student ID, admission number, admission date, and tenant boundaries.
 * Does not create duplicate student or related records.
 */
export async function updateStudentFromWizard(
  schoolId: string,
  studentId: string,
  payload: AdmissionWizardPayload,
  actorId: string,
  actorRole: string,
  currentStep?: number
): Promise<{ student?: Student; error?: string }> {
  if (!schoolId || !studentId) {
    return { error: "school_id and student_id are required" };
  }

  // Permission check
  const roleLower = (actorRole || "admin").toLowerCase().trim().replace(/[\s-]+/g, "_");
  const rolePermissions = getPermissionsForRole(roleLower);
  const canWrite =
    roleLower === "owner" ||
    roleLower === "admin" ||
    roleLower === "school_admin" ||
    roleLower === "super_admin" ||
    rolePermissions.includes("students.write") ||
    (await hasPermission("students.write"));

  if (!canWrite) {
    return { error: "Insufficient permissions to update student" };
  }

  // Get current student for preservation & audit
  const { student: currentStudent, error: studentError } = await getStudentById(schoolId, studentId);
  if (studentError || !currentStudent) {
    return { error: studentError || "Student not found in this school" };
  }

  const timestamp = new Date().toISOString();
  let updatedStudent: Student = { ...currentStudent };

  try {
    // 1. Basic Info & Demographics (Step 1 or Full Save)
    if (!currentStep || currentStep === 1 || currentStep === 9) {
      const basicData = payload.step1_basic;
      const studentFieldsToUpdate: Partial<Student> = {
        first_name: basicData.first_name,
        middle_name: basicData.middle_name || undefined,
        last_name: basicData.last_name,
        dob: basicData.dob,
        gender: basicData.gender,
        blood_group: basicData.blood_group || undefined,
        nationality: basicData.nationality || "Indian",
        religion: basicData.religion || undefined,
        category: basicData.category,
        mother_tongue: basicData.mother_tongue || undefined,
        photo_path: basicData.photo_path || currentStudent.photo_path,
        sr_no: basicData.sr_no || undefined,
        apaar_id: basicData.apaar_id || undefined,
        updated_at: timestamp,
        updated_by: isValidUuid(actorId) ? actorId : null,
      };

      if (isSupabaseConfigured) {
        const { error: updErr } = await supabase
          .from("students")
          .update(studentFieldsToUpdate)
          .eq("id", studentId)
          .eq("school_id", schoolId);
        if (updErr) throw new Error(`Failed to update student basic info: ${updErr.message}`);
      } else {
        const cacheKey = getStudentsCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const students: Student[] = cached ? JSON.parse(cached) : [];
        const idx = students.findIndex((s) => s.id === studentId);
        if (idx !== -1) {
          students[idx] = { ...students[idx], ...studentFieldsToUpdate };
          localStorage.setItem(cacheKey, JSON.stringify(students));
        }
      }
      updatedStudent = { ...updatedStudent, ...studentFieldsToUpdate };
    }

    // 2. Guardian & Addresses (Step 2 or Full Save)
    if (!currentStep || currentStep === 2 || currentStep === 9) {
      const guardianData = payload.step2_guardian;

      // Addresses
      const addrRes = await getStudentAddresses(schoolId, studentId);
      const existingAddrs = addrRes.addresses || [];
      const currentAddr = existingAddrs.find((a) => a.kind === "current");
      const permAddr = existingAddrs.find((a) => a.kind === "permanent");

      if (currentAddr) {
        const upd = { ...guardianData.current_address, updated_at: timestamp };
        if (isSupabaseConfigured) {
          await supabase.from("student_addresses").update(upd).eq("id", currentAddr.id);
        } else {
          const cacheKey = getStudentAddressesCacheKey(schoolId);
          const cached = localStorage.getItem(cacheKey);
          const list: StudentAddress[] = cached ? JSON.parse(cached) : [];
          const idx = list.findIndex((a) => a.id === currentAddr.id);
          if (idx !== -1) list[idx] = { ...list[idx], ...upd };
          localStorage.setItem(cacheKey, JSON.stringify(list));
        }
      } else if (guardianData.current_address?.line1) {
        const newAddr: StudentAddress = {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: studentId,
          kind: "current",
          ...guardianData.current_address,
          created_at: timestamp,
          updated_at: timestamp,
        };
        if (isSupabaseConfigured) {
          await supabase.from("student_addresses").insert(newAddr);
        } else {
          const cacheKey = getStudentAddressesCacheKey(schoolId);
          const cached = localStorage.getItem(cacheKey);
          const list: StudentAddress[] = cached ? JSON.parse(cached) : [];
          list.push(newAddr);
          localStorage.setItem(cacheKey, JSON.stringify(list));
        }
      }

      // Permanent address handling
      const targetPermAddr = guardianData.same_as_current
        ? { ...guardianData.current_address, kind: "permanent" as const }
        : guardianData.permanent_address;

      if (targetPermAddr && targetPermAddr.line1) {
        if (permAddr) {
          const upd = { ...targetPermAddr, kind: "permanent" as const, updated_at: timestamp };
          if (isSupabaseConfigured) {
            await supabase.from("student_addresses").update(upd).eq("id", permAddr.id);
          } else {
            const cacheKey = getStudentAddressesCacheKey(schoolId);
            const cached = localStorage.getItem(cacheKey);
            const list: StudentAddress[] = cached ? JSON.parse(cached) : [];
            const idx = list.findIndex((a) => a.id === permAddr.id);
            if (idx !== -1) list[idx] = { ...list[idx], ...upd };
            localStorage.setItem(cacheKey, JSON.stringify(list));
          }
        } else {
          const newPerm: StudentAddress = {
            id: crypto.randomUUID(),
            school_id: schoolId,
            student_id: studentId,
            kind: "permanent",
            ...targetPermAddr,
            created_at: timestamp,
            updated_at: timestamp,
          };
          if (isSupabaseConfigured) {
            await supabase.from("student_addresses").insert(newPerm);
          } else {
            const cacheKey = getStudentAddressesCacheKey(schoolId);
            const cached = localStorage.getItem(cacheKey);
            const list: StudentAddress[] = cached ? JSON.parse(cached) : [];
            list.push(newPerm);
            localStorage.setItem(cacheKey, JSON.stringify(list));
          }
        }
      }

      // Parents & Guardians
      const parentListRes = await getStudentParents(schoolId, studentId);
      const existingParentLinks = parentListRes.parents || [];

      const parentEntries = [
        { key: "father", data: guardianData.father, relation: "father" as ParentRelation },
        { key: "mother", data: guardianData.mother, relation: "mother" as ParentRelation },
        { key: "guardian", data: guardianData.guardian, relation: "guardian" as ParentRelation },
      ].filter((p) => p.data && p.data.phone);

      for (const entry of parentEntries) {
        const pData = entry.data!;
        const cleanPhone = pData.phone.replace(/\D/g, "").slice(-10);
        const existingLink = existingParentLinks.find((pl) => pl.relation === entry.relation);

        if (existingLink) {
          // Update parent info
          const pUpd = {
            full_name: pData.full_name,
            phone: cleanPhone,
            whatsapp_phone: pData.whatsapp_phone ? pData.whatsapp_phone.replace(/\D/g, "").slice(-10) : cleanPhone,
            email: pData.email || null,
            occupation: pData.occupation || null,
            qualification: pData.qualification || null,
            annual_income_band: pData.annual_income_band || null,
            updated_at: timestamp,
          };

          if (isSupabaseConfigured) {
            await supabase.from("parents").update(pUpd).eq("id", existingLink.id);
            await supabase
              .from("student_parents")
              .update({
                is_primary_contact: pData.is_primary_contact ?? (entry.relation === "father"),
                is_fee_payer: pData.is_fee_payer ?? (entry.relation === "father"),
                updated_at: timestamp,
              })
              .eq("student_id", studentId)
              .eq("parent_id", existingLink.id);
          } else {
            const pKey = getParentsCacheKey(schoolId);
            const pCached = localStorage.getItem(pKey);
            const parents: Parent[] = pCached ? JSON.parse(pCached) : [];
            const idx = parents.findIndex((p) => p.id === existingLink.id);
            if (idx !== -1) parents[idx] = { ...parents[idx], ...pUpd };
            localStorage.setItem(pKey, JSON.stringify(parents));

            const spKey = getStudentParentsCacheKey(schoolId);
            const spCached = localStorage.getItem(spKey);
            const links: StudentParent[] = spCached ? JSON.parse(spCached) : [];
            const lIdx = links.findIndex((l) => l.student_id === studentId && l.parent_id === existingLink.id);
            if (lIdx !== -1) {
              links[lIdx] = {
                ...links[lIdx],
                is_primary_contact: pData.is_primary_contact ?? (entry.relation === "father"),
                is_fee_payer: pData.is_fee_payer ?? (entry.relation === "father"),
                updated_at: timestamp,
              };
              localStorage.setItem(spKey, JSON.stringify(links));
            }
          }
        } else {
          // Link new parent
          const lookup = await lookupParentByPhone(schoolId, cleanPhone);
          let parentId: string;
          if (lookup.found && lookup.parent) {
            parentId = lookup.parent.id;
          } else {
            parentId = crypto.randomUUID();
            const newParent: Parent = {
              id: parentId,
              school_id: schoolId,
              full_name: pData.full_name,
              phone: cleanPhone,
              whatsapp_phone: pData.whatsapp_phone || cleanPhone,
              email: pData.email || null,
              occupation: pData.occupation || null,
              qualification: pData.qualification || null,
              annual_income_band: pData.annual_income_band || null,
              created_at: timestamp,
              updated_at: timestamp,
            };
            if (isSupabaseConfigured) {
              await supabase.from("parents").insert(newParent);
            } else {
              const pKey = getParentsCacheKey(schoolId);
              const pCached = localStorage.getItem(pKey);
              const parents: Parent[] = pCached ? JSON.parse(pCached) : [];
              parents.push(newParent);
              localStorage.setItem(pKey, JSON.stringify(parents));
            }
          }

          const isPrimary = pData.is_primary_contact ?? (entry.relation === "father");
          const link: StudentParent = {
            id: crypto.randomUUID(),
            school_id: schoolId,
            student_id: studentId,
            parent_id: parentId,
            relation: entry.relation,
            is_primary_contact: isPrimary,
            is_fee_payer: pData.is_fee_payer ?? isPrimary,
            is_emergency_contact: pData.is_emergency_contact ?? true,
            can_pickup: pData.can_pickup ?? true,
            lives_with: pData.lives_with ?? true,
            created_at: timestamp,
            updated_at: timestamp,
          };

          if (isSupabaseConfigured) {
            await supabase.from("student_parents").insert(link);
          } else {
            const spKey = getStudentParentsCacheKey(schoolId);
            const spCached = localStorage.getItem(spKey);
            const links: StudentParent[] = spCached ? JSON.parse(spCached) : [];
            links.push(link);
            localStorage.setItem(spKey, JSON.stringify(links));
          }
        }
      }
    }

    // 3. Academic Details & Class Enrollment (Step 3 or Full Save)
    if (!currentStep || currentStep === 3 || currentStep === 9) {
      const acadData = payload.step3_academic;
      const studentAcadUpdates: Partial<Student> = {
        admission_class_id: acadData.class_id || currentStudent.admission_class_id,
        medium: acadData.medium || currentStudent.medium,
        house: acadData.house || undefined,
        is_rte: Boolean(acadData.is_rte),
        admission_type: acadData.admission_type || currentStudent.admission_type,
        updated_at: timestamp,
      };

      if (isSupabaseConfigured) {
        await supabase.from("students").update(studentAcadUpdates).eq("id", studentId).eq("school_id", schoolId);
      } else {
        const cacheKey = getStudentsCacheKey(schoolId);
        const cached = localStorage.getItem(cacheKey);
        const students: Student[] = cached ? JSON.parse(cached) : [];
        const idx = students.findIndex((s) => s.id === studentId);
        if (idx !== -1) {
          students[idx] = { ...students[idx], ...studentAcadUpdates };
          localStorage.setItem(cacheKey, JSON.stringify(students));
        }
      }
      updatedStudent = { ...updatedStudent, ...studentAcadUpdates };

      // Update active enrollment
      const enrRes = await getStudentEnrollments(schoolId, studentId);
      const enrollments = enrRes.enrollments || [];
      const activeEnrollment = enrollments.find((e) => e.status === "active") || enrollments[0];

      if (activeEnrollment) {
        const enrUpd = {
          class_id: acadData.class_id,
          section_id: acadData.section_id || null,
          roll_no: acadData.roll_no || null,
          updated_at: timestamp,
        };
        if (isSupabaseConfigured) {
          await supabase.from("student_enrollments").update(enrUpd).eq("id", activeEnrollment.id);
        } else {
          const cacheKey = getStudentEnrollmentsCacheKey(schoolId);
          const cached = localStorage.getItem(cacheKey);
          const list: StudentEnrollment[] = cached ? JSON.parse(cached) : [];
          const idx = list.findIndex((e) => e.id === activeEnrollment.id);
          if (idx !== -1) list[idx] = { ...list[idx], ...enrUpd };
          localStorage.setItem(cacheKey, JSON.stringify(list));
        }
      } else if (acadData.class_id) {
        const newEnrollment: StudentEnrollment = {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: studentId,
          academic_year_id: acadData.academic_year_id || "ay-2026",
          class_id: acadData.class_id,
          section_id: acadData.section_id,
          roll_no: acadData.roll_no,
          status: "active",
          enrolled_on: acadData.admission_date || timestamp.split("T")[0],
          created_at: timestamp,
          updated_at: timestamp,
        };
        if (isSupabaseConfigured) {
          await supabase.from("student_enrollments").insert(newEnrollment);
        } else {
          const cacheKey = getStudentEnrollmentsCacheKey(schoolId);
          const cached = localStorage.getItem(cacheKey);
          const list: StudentEnrollment[] = cached ? JSON.parse(cached) : [];
          list.push(newEnrollment);
          localStorage.setItem(cacheKey, JSON.stringify(list));
        }
      }

      // Previous School
      const prevSchoolUpdInput = acadData.previous_school;
      const hasPrevSchoolUpd = Boolean(
        prevSchoolUpdInput &&
          (prevSchoolUpdInput.school_name?.trim() ||
            prevSchoolUpdInput.last_class?.trim() ||
            prevSchoolUpdInput.tc_no?.trim() ||
            prevSchoolUpdInput.tc_date ||
            (prevSchoolUpdInput.result_percent !== undefined && !Number.isNaN(prevSchoolUpdInput.result_percent)))
      );
      if (hasPrevSchoolUpd && prevSchoolUpdInput) {
        if (
          prevSchoolUpdInput.result_percent !== undefined &&
          (prevSchoolUpdInput.result_percent < 0 || prevSchoolUpdInput.result_percent > 100)
        ) {
          throw new Error("Last Class Result % must be between 0 and 100.");
        }
        const psRes = await getStudentPreviousSchools(schoolId, studentId);
        const existingPs = psRes.previousSchools?.[0];
        const normalizedPrevSchool = {
          ...prevSchoolUpdInput,
          school_name: prevSchoolUpdInput.school_name?.trim() || existingPs?.school_name || "Previous School",
        };
        if (existingPs) {
          const psUpd = { ...normalizedPrevSchool, updated_at: timestamp };
          if (isSupabaseConfigured) {
            const { error: psUpdErr } = await supabase
              .from("student_previous_schools")
              .update(psUpd)
              .eq("id", existingPs.id);
            if (psUpdErr) throw new Error(`Failed to update previous school: ${psUpdErr.message}`);
          } else {
            const cacheKey = `myzkool_student_previous_schools_${schoolId}`;
            const cached = localStorage.getItem(cacheKey);
            const list = cached ? JSON.parse(cached) : [];
            const idx = list.findIndex((x: any) => x.id === existingPs.id);
            if (idx !== -1) list[idx] = { ...list[idx], ...psUpd };
            localStorage.setItem(cacheKey, JSON.stringify(list));
          }
        } else {
          const newPs: StudentPreviousSchool = {
            id: crypto.randomUUID(),
            school_id: schoolId,
            student_id: studentId,
            ...acadData.previous_school,
            created_at: timestamp,
            updated_at: timestamp,
          };
          if (isSupabaseConfigured) {
            await supabase.from("student_previous_schools").insert(newPs);
          } else {
            const cacheKey = `myzkool_student_previous_schools_${schoolId}`;
            const cached = localStorage.getItem(cacheKey);
            const list = cached ? JSON.parse(cached) : [];
            list.push(newPs);
            localStorage.setItem(cacheKey, JSON.stringify(list));
          }
        }
      }
    }

    // 4. Documents Vault (Step 4 or Full Save)
    if (!currentStep || currentStep === 4 || currentStep === 9) {
      const docRes = await getStudentDocuments(schoolId, studentId);
      const existingDocs = docRes.documents || [];

      for (const d of payload.step4_documents) {
        const existing = existingDocs.find((ed) => ed.doc_type === d.doc_type);
        if (existing) {
          const docUpd = {
            status: d.status || existing.status,
            file_name: d.file_name || existing.file_name,
            mime: d.mime || existing.mime,
            size_bytes: d.size_bytes || existing.size_bytes,
            expected_on: d.expected_on || existing.expected_on,
            updated_at: timestamp,
          };
          if (isSupabaseConfigured) {
            await supabase.from("student_documents").update(docUpd).eq("id", existing.id);
          } else {
            const cacheKey = getStudentDocumentsCacheKey(schoolId);
            const cached = localStorage.getItem(cacheKey);
            const list: StudentDocument[] = cached ? JSON.parse(cached) : [];
            const idx = list.findIndex((item) => item.id === existing.id);
            if (idx !== -1) list[idx] = { ...list[idx], ...docUpd };
            localStorage.setItem(cacheKey, JSON.stringify(list));
          }
        } else {
          const newDoc: StudentDocument = {
            id: crypto.randomUUID(),
            school_id: schoolId,
            student_id: studentId,
            doc_type: d.doc_type,
            status: d.status || "uploaded",
            file_name: d.file_name,
            mime: d.mime,
            size_bytes: d.size_bytes,
            expected_on: d.expected_on,
            storage_path: `documents/${schoolId}/${studentId}/${d.doc_type}.${d.file_name?.split(".").pop() || "pdf"}`,
            uploaded_by: actorId,
            uploaded_at: timestamp,
            created_at: timestamp,
            updated_at: timestamp,
          };
          if (isSupabaseConfigured) {
            await supabase.from("student_documents").insert(newDoc);
          } else {
            const cacheKey = getStudentDocumentsCacheKey(schoolId);
            const cached = localStorage.getItem(cacheKey);
            const list: StudentDocument[] = cached ? JSON.parse(cached) : [];
            list.push(newDoc);
            localStorage.setItem(cacheKey, JSON.stringify(list));
          }
        }
      }
    }

    // 5. Sensitive Identity / Aadhaar (Step 5 or Full Save)
    if (!currentStep || currentStep === 5 || currentStep === 9) {
      if (payload.step5_sensitive?.aadhaar_number) {
        const clean = cleanAadhaar(payload.step5_sensitive.aadhaar_number);
        if (clean && clean.length !== 12) {
          throw new Error("Aadhaar number must be exactly 12 digits when provided.");
        }
        if (clean && clean.length === 12) {
          const sealed = await sealAadhaarForStorage(schoolId, clean);
          const last4 = sealed.aadhaar_last4;
          const hash = sealed.aadhaar_hash;

          const sensRecord = {
            student_id: studentId,
            school_id: schoolId,
            aadhaar_enc: sealed.aadhaar_enc,
            aadhaar_last4: last4,
            aadhaar_hash: hash,
            updated_at: timestamp,
          };

          if (isSupabaseConfigured) {
            const { error: sensErr } = await supabase
              .from("student_sensitive")
              .upsert(
                { ...sensRecord, aadhaar_enc: toPostgresByteaHex(sealed.aadhaar_enc) },
                { onConflict: "student_id" }
              );
            if (sensErr) throw new Error(`Failed to save Aadhaar record: ${sensErr.message}`);
          } else {
            const cacheKey = getStudentSensitiveCacheKey(schoolId);
            const cached = localStorage.getItem(cacheKey);
            const list: StudentSensitive[] = cached ? JSON.parse(cached) : [];
            const idx = list.findIndex((s) => s.student_id === studentId);
            if (idx !== -1) list[idx] = { ...list[idx], ...sensRecord };
            else list.push({ ...sensRecord, created_at: timestamp });
            localStorage.setItem(cacheKey, JSON.stringify(list));

            const sKey = getStudentsCacheKey(schoolId);
            const sCached = localStorage.getItem(sKey);
            const sList: Student[] = sCached ? JSON.parse(sCached) : [];
            const sIdx = sList.findIndex((s) => s.id === studentId);
            if (sIdx !== -1) {
              sList[sIdx].aadhaar_last4 = last4;
              sList[sIdx].aadhaar_hash = hash;
              localStorage.setItem(sKey, JSON.stringify(sList));
            }
          }
          updatedStudent.aadhaar_last4 = last4;
          updatedStudent.aadhaar_hash = hash;
        }
      }
    }

    // 6. Medical Details (Step 6 or Full Save)
    if (!currentStep || currentStep === 6 || currentStep === 9) {
      if (payload.step6_medical && Object.keys(payload.step6_medical).length > 0) {
        const medRes = await updateStudentMedical(schoolId, studentId, payload.step6_medical, actorId, actorRole);
        if (medRes.error) {
          throw new Error(`Failed to update medical details: ${medRes.error}`);
        }
      }
    }

    // 7. Transport Assignment (Step 7 or Full Save)
    if (!currentStep || currentStep === 7 || currentStep === 9) {
      if (payload.step7_transport) {
        const activeAssignment = await getActiveAssignmentForStudent(schoolId, studentId);
        const t = payload.step7_transport;

        if (t.opt_in && t.route_id && t.stop_id) {
          let serviceType: ServiceType = "both";
          const pickup = t.pickup !== false;
          const dropoff = t.dropoff !== false;
          if (pickup && !dropoff) serviceType = "pickup_only";
          else if (!pickup && dropoff) serviceType = "drop_only";

          if (activeAssignment) {
            if (
              activeAssignment.route_id !== t.route_id ||
              activeAssignment.pickup_stop_id !== t.stop_id ||
              activeAssignment.service_type !== serviceType
            ) {
              await changeAssignment(schoolId, activeAssignment.id, {
                new_route_id: t.route_id,
                new_pickup_stop_id: t.stop_id,
                new_drop_stop_id: t.stop_id,
                new_service_type: serviceType,
                effective_date: new Date().toISOString().split("T")[0],
                override_reason: "Updated via Student Profile edit wizard",
                actor_id: actorId,
                actor_role: actorRole,
              });
            }
          } else {
            await createAssignment(schoolId, {
              student_id: studentId,
              academic_year_id: payload.step3_academic.academic_year_id || "ay-2026",
              route_id: t.route_id,
              pickup_stop_id: t.stop_id,
              drop_stop_id: t.stop_id,
              service_type: serviceType,
              effective_from: new Date().toISOString().split("T")[0],
              actor_id: actorId,
              actor_role: actorRole,
            });
          }
        } else if (t.opt_in === false && activeAssignment) {
          await stopAssignment(schoolId, activeAssignment.id, {
            effective_date: new Date().toISOString().split("T")[0],
            reason: "Opted out via Student Profile edit wizard",
            actor_id: actorId,
            actor_role: actorRole,
          });
        }
      }
    }

    // 8. Fee Structure Assignment (Step 8 or Full Save)
    if (!currentStep || currentStep === 8 || currentStep === 9) {
      if (payload.step8_fee?.fee_structure_id) {
        let activeAssigns: any[] = [];
        if (isSupabaseConfigured) {
          const { data } = await supabase
            .from("student_fee_assignments")
            .select("*")
            .eq("school_id", schoolId)
            .eq("student_id", studentId)
            .eq("status", "active");
          activeAssigns = data || [];
        } else {
          const cached = localStorage.getItem(`myzkool_student_fee_assignments_${schoolId}`);
          const all = cached ? JSON.parse(cached) : [];
          activeAssigns = all.filter((a: any) => a.student_id === studentId && a.status === "active");
        }

        const currentStructureId = activeAssigns[0]?.structure_id;
        if (!currentStructureId || currentStructureId !== payload.step8_fee.fee_structure_id) {
          const schoolFeeService = createFeeService(schoolId);
          await schoolFeeService.assignStructure(studentId, {
            structureId: payload.step8_fee.fee_structure_id,
            classId: payload.step3_academic.class_id,
            academicYearId: payload.step3_academic.academic_year_id,
            isRte: payload.step3_academic.is_rte,
            admissionType: payload.step3_academic.admission_type,
            actorId,
          });
        }
      }

      // Idempotent Previous Year Balance registration during edit (never duplicates or silently overwrites existing)
      const editPybRupees = Number(payload.step8_fee?.previous_year_balance_rupees || 0);
      const editPybLabel = payload.step8_fee?.previous_academic_year_label?.trim() || "";
      const editAyId = payload.step3_academic?.academic_year_id;
      if (editPybRupees > 0 && editPybLabel && editAyId) {
        const editPybPaise = Math.round(editPybRupees * 100);
        // Check if student already has any active carry_forward due before inserting from wizard edit
        let hasActivePyb = false;
        if (isSupabaseConfigured) {
          const { data: existingPyb } = await supabase
            .from("student_dues")
            .select("id")
            .eq("school_id", schoolId)
            .eq("student_id", studentId)
            .eq("source", "carry_forward")
            .neq("status", "cancelled")
            .limit(1);
          hasActivePyb = Boolean(existingPyb && existingPyb.length > 0);
        } else {
          const curDues = JSON.parse(localStorage.getItem(`myzkool_student_dues_${schoolId}`) || "[]");
          hasActivePyb = curDues.some(
            (d: any) => d.student_id === studentId && d.source === "carry_forward" && d.status !== "cancelled"
          );
        }
        if (!hasActivePyb) {
          await recordPreviousYearBalance({
            schoolId,
            studentId,
            currentAcademicYearId: editAyId,
            sourceAcademicYearId: payload.step8_fee?.previous_academic_year_id || null,
            sourceAcademicYearLabel: editPybLabel,
            amountPaise: editPybPaise,
            entrySource: "ADMISSION_WIZARD",
            remarks: payload.step8_fee?.previous_year_balance_remarks || null,
            idempotencyKey: `admission:${studentId}:${normalizeAcademicYearLabel(editPybLabel)}`,
            actorId,
          });
        }
      }
    }

    // Audit log entry
    await logAudit({
      school_id: schoolId,
      actor_id: isValidUuid(actorId) ? actorId : null,
      actor_role: actorRole,
      entity_type: "students",
      entity_id: studentId,
      action: "student.updated",
      before: { ...currentStudent },
      after: {
        admission_no: currentStudent.admission_no,
        updated_at: timestamp,
        step: currentStep || "all",
      },
      reason: `Updated student information via wizard step ${currentStep || "full"}`,
    });

    return { student: updatedStudent };
  } catch (err: any) {
    console.error("updateStudentFromWizard error:", err);
    return { error: err?.message || "Failed to save student profile changes" };
  }
}

export const admitStudent = admitStudentTransactional;

export { STUDENT_PERMISSIONS, STUDENT_ROLE_PERMISSIONS };
export type { StudentPermissionKey };
export * from "./studentOperationsService";

