/**
 * Phase 1 Academics Service Layer
 * Runs server-side (using per-request RLS-scoped SupabaseClient) or via explicit client.
 * Never trusts client-supplied school_id; always scoped by verified schoolId.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as defaultSupabase } from "../lib/supabase";
import type {
  AcademicSessionRecord,
  AcademicTerm,
  AcademicCalendarEvent,
  SchoolWorkingDay,
  AcademicClassRecord,
  AcademicSectionRecord,
  TeacherStaffOption,
  StudentAllocationRow,
  AcademicSubjectRecord,
  ClassSubjectMapping,
  TeacherSubjectAssignmentRecord,
  StudentElectiveEnrollmentRecord,
  AcademicYearStatus,
} from "../types/academics";

export interface ServiceResult<T> {
  data?: T;
  error?: string;
  code?: string;
  statusCode?: number;
}

const DEFAULT_WORKING_DAYS: Array<{ weekday: number; is_working: boolean; label: string }> = [
  { weekday: 1, is_working: true, label: "Monday" },
  { weekday: 2, is_working: true, label: "Tuesday" },
  { weekday: 3, is_working: true, label: "Wednesday" },
  { weekday: 4, is_working: true, label: "Thursday" },
  { weekday: 5, is_working: true, label: "Friday" },
  { weekday: 6, is_working: true, label: "Saturday" },
  { weekday: 0, is_working: false, label: "Sunday" },
];

function mapDbError(err: any, fallback: string): ServiceResult<never> {
  const code = err?.code;
  if (code === "23505") {
    return { error: err.message || "A duplicate record already exists.", code: "DUPLICATE", statusCode: 409 };
  }
  if (code === "23503") {
    return { error: "Referenced record not found or belongs to another school.", code: "FOREIGN_KEY", statusCode: 400 };
  }
  if (code === "23514") {
    return { error: err.message || "Input violates database validation rules.", code: "CHECK_VIOLATION", statusCode: 400 };
  }
  if (code === "42501") {
    return { error: "You do not have permission to perform this operation.", code: "FORBIDDEN", statusCode: 403 };
  }
  return { error: err?.message || fallback, code: code || "DB_ERROR", statusCode: 500 };
}

// ============================================================================
// 1. ACADEMIC SESSIONS, TERMS, CALENDAR & WORKING DAYS
// ============================================================================

export async function listAcademicSessions(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicSessionRecord[]>> {
  const { data, error } = await client
    .from("academic_years")
    .select("*")
    .eq("school_id", schoolId)
    .order("start_year", { ascending: false });

  if (error) return mapDbError(error, "Failed to load academic sessions.");
  const mapped: AcademicSessionRecord[] = (data || []).map((y: any) => ({
    id: y.id,
    school_id: y.school_id,
    start_year: Number(y.start_year),
    end_year: Number(y.end_year),
    label: y.label,
    start_date: y.start_date,
    end_date: y.end_date,
    is_current: Boolean(y.is_current),
    status: (y.status || (y.is_current ? "active" : "archived")) as AcademicYearStatus,
    academic_year_format: y.academic_year_format || "apr_mar",
    closed_at: y.closed_at || null,
    closed_by: y.closed_by || null,
    created_at: y.created_at,
    updated_at: y.updated_at,
  }));
  return { data: mapped };
}

export async function createAcademicSession(
  schoolId: string,
  input: {
    start_year: number;
    end_year: number;
    label: string;
    start_date: string;
    end_date: string;
    status?: AcademicYearStatus;
    is_current?: boolean;
    academic_year_format?: "apr_mar" | "jan_dec" | "custom";
    copy_from_year_id?: string | null;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ session: AcademicSessionRecord; copySummary?: any }>> {
  const status: AcademicYearStatus = input.is_current ? "active" : input.status || "draft";
  const isCurrent = status === "active";

  if (isCurrent) {
    await client
      .from("academic_years")
      .update({ is_current: false, status: "archived" })
      .eq("school_id", schoolId)
      .eq("is_current", true);
  }

  const { data: created, error } = await client
    .from("academic_years")
    .insert({
      school_id: schoolId,
      start_year: input.start_year,
      end_year: input.end_year,
      label: input.label.trim(),
      start_date: input.start_date,
      end_date: input.end_date,
      is_current: isCurrent,
      status,
      academic_year_format: input.academic_year_format || "apr_mar",
    })
    .select("*")
    .single();

  if (error || !created) {
    return mapDbError(error, "Failed to create academic session.");
  }

  let copySummary: any = undefined;
  if (input.copy_from_year_id) {
    const { data: copyRes, error: copyErr } = await client.rpc("copy_academic_structure_from_session", {
      p_school_id: schoolId,
      p_from_year_id: input.copy_from_year_id,
      p_to_year_id: created.id,
    });
    if (copyErr) {
      return {
        data: { session: created as AcademicSessionRecord, copySummary: { error: copyErr.message } },
      };
    }
    copySummary = copyRes;
  } else {
    // Seed default Mon-Sat working days for new session
    await client
      .from("school_working_days")
      .insert(
        DEFAULT_WORKING_DAYS.map((d) => ({
          school_id: schoolId,
          academic_year_id: created.id,
          weekday: d.weekday,
          is_working: d.is_working,
          label: d.label,
        }))
      )
      .select();
  }

  return { data: { session: created as AcademicSessionRecord, copySummary } };
}

export async function updateAcademicSession(
  schoolId: string,
  sessionId: string,
  actorId: string | undefined,
  input: {
    label?: string;
    start_date?: string;
    end_date?: string;
    status?: AcademicYearStatus;
    academic_year_format?: "apr_mar" | "jan_dec" | "custom";
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicSessionRecord>> {
  const { data: existing, error: findErr } = await client
    .from("academic_years")
    .select("*")
    .eq("school_id", schoolId)
    .eq("id", sessionId)
    .maybeSingle();

  if (findErr) return mapDbError(findErr, "Failed to verify academic session.");
  if (!existing) return { error: "Academic session not found.", code: "NOT_FOUND", statusCode: 404 };

  if (input.status === "active" && existing.status !== "active") {
    await client
      .from("academic_years")
      .update({ is_current: false, status: "archived" })
      .eq("school_id", schoolId)
      .neq("id", sessionId)
      .eq("is_current", true);
  }

  const updatePayload: Record<string, any> = {};
  if (input.label !== undefined) updatePayload.label = input.label.trim();
  if (input.start_date !== undefined) updatePayload.start_date = input.start_date;
  if (input.end_date !== undefined) updatePayload.end_date = input.end_date;
  if (input.academic_year_format !== undefined) {
    updatePayload.academic_year_format = input.academic_year_format;
  }
  if (input.status !== undefined) {
    updatePayload.status = input.status;
    updatePayload.is_current = input.status === "active";
    if (input.status === "archived") {
      updatePayload.closed_at = new Date().toISOString();
      updatePayload.closed_by = actorId || null;
    }
  }

  const { data: updated, error } = await client
    .from("academic_years")
    .update(updatePayload)
    .eq("school_id", schoolId)
    .eq("id", sessionId)
    .select("*")
    .single();

  if (error || !updated) return mapDbError(error, "Failed to update academic session.");
  return { data: updated as AcademicSessionRecord };
}

export async function copyStructureBetweenSessions(
  schoolId: string,
  fromYearId: string,
  toYearId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data, error } = await client.rpc("copy_academic_structure_from_session", {
    p_school_id: schoolId,
    p_from_year_id: fromYearId,
    p_to_year_id: toYearId,
  });
  if (error) return mapDbError(error, "Failed to copy academic structure.");
  return { data };
}

export async function listAcademicTerms(
  schoolId: string,
  academicYearId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicTerm[]>> {
  const { data, error } = await client
    .from("academic_terms")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("sort_order", { ascending: true });

  if (error) return mapDbError(error, "Failed to load academic terms.");
  return { data: (data || []) as AcademicTerm[] };
}

export async function createAcademicTerm(
  schoolId: string,
  input: {
    academic_year_id: string;
    name: string;
    code?: string | null;
    sort_order?: number;
    start_date: string;
    end_date: string;
    is_active?: boolean;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicTerm>> {
  const { data, error } = await client
    .from("academic_terms")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      name: input.name.trim(),
      code: input.code?.trim().toUpperCase() || null,
      sort_order: input.sort_order ?? 1,
      start_date: input.start_date,
      end_date: input.end_date,
      is_active: input.is_active ?? true,
      status: "active",
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to create academic term.");
  return { data: data as AcademicTerm };
}

export async function updateAcademicTerm(
  schoolId: string,
  termId: string,
  input: Partial<AcademicTerm>,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicTerm>> {
  const payload: Record<string, any> = {};
  if (input.name !== undefined) payload.name = input.name.trim();
  if (input.code !== undefined) payload.code = input.code ? input.code.trim().toUpperCase() : null;
  if (input.sort_order !== undefined) payload.sort_order = input.sort_order;
  if (input.start_date !== undefined) payload.start_date = input.start_date;
  if (input.end_date !== undefined) payload.end_date = input.end_date;
  if (input.is_active !== undefined) payload.is_active = input.is_active;
  if (input.status !== undefined) payload.status = input.status;

  const { data, error } = await client
    .from("academic_terms")
    .update(payload)
    .eq("school_id", schoolId)
    .eq("id", termId)
    .select("*")
    .maybeSingle();

  if (error) return mapDbError(error, "Failed to update academic term.");
  if (!data) return { error: "Academic term not found.", code: "NOT_FOUND", statusCode: 404 };
  return { data: data as AcademicTerm };
}

export async function listCalendarEvents(
  schoolId: string,
  academicYearId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicCalendarEvent[]>> {
  const { data, error } = await client
    .from("academic_calendar_events")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("start_date", { ascending: true });

  if (error) return mapDbError(error, "Failed to load academic calendar events.");
  return { data: (data || []) as AcademicCalendarEvent[] };
}

export async function createCalendarEvent(
  schoolId: string,
  actorId: string | undefined,
  input: {
    academic_year_id: string;
    term_id?: string | null;
    event_type: AcademicCalendarEvent["event_type"];
    title: string;
    description?: string | null;
    start_date: string;
    end_date: string;
    is_holiday?: boolean;
    applies_to_all_classes?: boolean;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicCalendarEvent>> {
  const { data, error } = await client
    .from("academic_calendar_events")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      term_id: input.term_id || null,
      event_type: input.event_type,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      start_date: input.start_date,
      end_date: input.end_date,
      is_holiday: input.is_holiday ?? input.event_type === "holiday",
      applies_to_all_classes: input.applies_to_all_classes ?? true,
      created_by: actorId || null,
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to create calendar event.");
  return { data: data as AcademicCalendarEvent };
}

export async function deleteCalendarEvent(
  schoolId: string,
  eventId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ deleted: boolean }>> {
  const { error } = await client
    .from("academic_calendar_events")
    .delete()
    .eq("school_id", schoolId)
    .eq("id", eventId);

  if (error) return mapDbError(error, "Failed to remove calendar event.");
  return { data: { deleted: true } };
}

export async function getWorkingDays(
  schoolId: string,
  academicYearId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<SchoolWorkingDay[]>> {
  const { data, error } = await client
    .from("school_working_days")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("weekday", { ascending: true });

  if (error) return mapDbError(error, "Failed to load working days.");
  if (!data || data.length === 0) {
    return {
      data: DEFAULT_WORKING_DAYS.map((d) => ({
        school_id: schoolId,
        academic_year_id: academicYearId,
        weekday: d.weekday,
        is_working: d.is_working,
        label: d.label,
      })),
    };
  }
  return { data: data as SchoolWorkingDay[] };
}

export async function saveWorkingDays(
  schoolId: string,
  academicYearId: string,
  days: Array<{ weekday: number; is_working: boolean; label?: string | null }>,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<SchoolWorkingDay[]>> {
  const payload = days.map((d) => ({
    school_id: schoolId,
    academic_year_id: academicYearId,
    weekday: d.weekday,
    is_working: d.is_working,
    label: d.label || DEFAULT_WORKING_DAYS.find((w) => w.weekday === d.weekday)?.label || null,
  }));

  const { data, error } = await client
    .from("school_working_days")
    .upsert(payload, { onConflict: "school_id,academic_year_id,weekday" })
    .select("*")
    .order("weekday", { ascending: true });

  if (error) return mapDbError(error, "Failed to save working days.");
  return { data: (data || []) as SchoolWorkingDay[] };
}

// ============================================================================
// 2. CLASSES, SECTIONS, CLASS TEACHERS & STUDENT ALLOCATION
// ============================================================================

export async function listClassesAndSections(
  schoolId: string,
  academicYearId: string,
  includeArchived = false,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicClassRecord[]>> {
  let classQuery = client
    .from("classes")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("sort_order", { ascending: true });

  let sectionQuery = client
    .from("sections")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("sort_order", { ascending: true });

  if (!includeArchived) {
    classQuery = classQuery.eq("status", "active");
    sectionQuery = sectionQuery.eq("status", "active");
  }

  const [classesRes, sectionsRes, enrollmentsRes, ctaRes] = await Promise.all([
    classQuery,
    sectionQuery,
    client
      .from("student_enrollments")
      .select("class_id, section_id")
      .eq("school_id", schoolId)
      .eq("academic_year_id", academicYearId)
      .eq("status", "active"),
    client
      .from("class_teacher_assignments")
      .select("id, section_id, staff_id, is_primary, status, staff:staff_id(id, first_name, last_name, employee_code, email, phone)")
      .eq("school_id", schoolId)
      .eq("academic_year_id", academicYearId)
      .eq("status", "active"),
  ]);

  if (classesRes.error) return mapDbError(classesRes.error, "Failed to load classes.");
  if (sectionsRes.error) return mapDbError(sectionsRes.error, "Failed to load sections.");

  const classCounts = new Map<string, number>();
  const sectionCounts = new Map<string, number>();
  for (const enr of enrollmentsRes.data || []) {
    if (enr.class_id) classCounts.set(enr.class_id, (classCounts.get(enr.class_id) || 0) + 1);
    if (enr.section_id) sectionCounts.set(enr.section_id, (sectionCounts.get(enr.section_id) || 0) + 1);
  }

  const ctaBySection = new Map<string, AcademicSectionRecord["class_teacher"]>();
  for (const row of (ctaRes.data || []) as any[]) {
    const st = Array.isArray(row.staff) ? row.staff[0] : row.staff;
    if (st && row.section_id) {
      ctaBySection.set(row.section_id, {
        assignment_id: row.id,
        staff_id: st.id,
        full_name: [st.first_name, st.last_name].filter(Boolean).join(" "),
        employee_code: st.employee_code || null,
        email: st.email || null,
        phone: st.phone || null,
      });
    }
  }

  const sectionList: AcademicSectionRecord[] = (sectionsRes.data || []).map((s: any) => ({
    id: s.id,
    school_id: s.school_id,
    academic_year_id: s.academic_year_id,
    class_id: s.class_id,
    name: s.name,
    display_name: s.display_name || null,
    sort_order: Number(s.sort_order ?? 0),
    capacity: Number(s.capacity ?? 40),
    room_no: s.room_no || null,
    class_teacher_id: s.class_teacher_id || null,
    status: s.status || "active",
    student_count: sectionCounts.get(s.id) || 0,
    class_teacher: ctaBySection.get(s.id) || null,
    created_at: s.created_at,
    updated_at: s.updated_at,
  }));

  const classes: AcademicClassRecord[] = (classesRes.data || []).map((c: any) => ({
    id: c.id,
    school_id: c.school_id,
    academic_year_id: c.academic_year_id,
    name: c.name,
    display_name: c.display_name || null,
    code: c.code || null,
    sort_order: Number(c.sort_order ?? 0),
    status: c.status || "active",
    student_count: classCounts.get(c.id) || 0,
    sections: sectionList.filter((s) => s.class_id === c.id),
    created_at: c.created_at,
    updated_at: c.updated_at,
  }));

  return { data: classes };
}

export async function createAcademicClass(
  schoolId: string,
  input: {
    academic_year_id: string;
    name: string;
    display_name?: string | null;
    code?: string | null;
    sort_order?: number;
    initial_sections?: string[];
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicClassRecord>> {
  const trimmedName = input.name.trim();
  const { data: existing } = await client
    .from("classes")
    .select("id, sort_order")
    .eq("school_id", schoolId)
    .eq("academic_year_id", input.academic_year_id);

  const nextOrder =
    input.sort_order ??
    ((existing || []).length > 0 ? Math.max(...(existing || []).map((c: any) => Number(c.sort_order || 0))) + 1 : 1);

  const { data: created, error } = await client
    .from("classes")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      name: trimmedName,
      display_name: input.display_name?.trim() || trimmedName,
      code: input.code?.trim().toUpperCase() || null,
      sort_order: nextOrder,
      status: "active",
    })
    .select("*")
    .single();

  if (error || !created) return mapDbError(error, "Failed to create class.");

  const sectionNames =
    input.initial_sections && input.initial_sections.length > 0 ? input.initial_sections : ["A"];

  const sectionsPayload = sectionNames.map((sec, idx) => {
    const clean = sec.trim().toUpperCase();
    return {
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      class_id: created.id,
      name: clean,
      display_name: `Section ${clean}`,
      sort_order: idx + 1,
      capacity: 40,
      status: "active",
    };
  });

  const { data: createdSections } = await client.from("sections").insert(sectionsPayload).select("*");

  return {
    data: {
      ...(created as AcademicClassRecord),
      student_count: 0,
      sections: (createdSections || []) as AcademicSectionRecord[],
    },
  };
}

export async function updateAcademicClass(
  schoolId: string,
  classId: string,
  input: {
    name?: string;
    display_name?: string | null;
    code?: string | null;
    sort_order?: number;
    status?: "active" | "archived";
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicClassRecord>> {
  const payload: Record<string, any> = {};
  if (input.name !== undefined) payload.name = input.name.trim();
  if (input.display_name !== undefined) payload.display_name = input.display_name?.trim() || null;
  if (input.code !== undefined) payload.code = input.code ? input.code.trim().toUpperCase() : null;
  if (input.sort_order !== undefined) payload.sort_order = input.sort_order;
  if (input.status !== undefined) payload.status = input.status;

  const { data, error } = await client
    .from("classes")
    .update(payload)
    .eq("school_id", schoolId)
    .eq("id", classId)
    .select("*")
    .maybeSingle();

  if (error) return mapDbError(error, "Failed to update class.");
  if (!data) return { error: "Class not found.", code: "NOT_FOUND", statusCode: 404 };
  return { data: data as AcademicClassRecord };
}

export async function archiveAcademicClass(
  schoolId: string,
  classId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ archived: boolean; studentCount: number }>> {
  const { count } = await client
    .from("student_enrollments")
    .select("id", { count: "exact", head: true })
    .eq("school_id", schoolId)
    .eq("class_id", classId)
    .eq("status", "active");

  if (count && count > 0) {
    return {
      error: `Cannot archive class with ${count} active student enrollment(s). Reassign or promote students first.`,
      code: "REFERENCED_BY_ENROLLMENTS",
      statusCode: 409,
    };
  }

  const { error } = await client
    .from("classes")
    .update({ status: "archived" })
    .eq("school_id", schoolId)
    .eq("id", classId);

  if (error) return mapDbError(error, "Failed to archive class.");

  await client
    .from("sections")
    .update({ status: "archived" })
    .eq("school_id", schoolId)
    .eq("class_id", classId);

  return { data: { archived: true, studentCount: 0 } };
}

export async function createAcademicSection(
  schoolId: string,
  input: {
    academic_year_id: string;
    class_id: string;
    name: string;
    display_name?: string | null;
    capacity?: number;
    room_no?: string | null;
    sort_order?: number;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicSectionRecord>> {
  const cleanName = input.name.trim().toUpperCase();
  const { data: existing } = await client
    .from("sections")
    .select("id, sort_order")
    .eq("school_id", schoolId)
    .eq("class_id", input.class_id);

  const nextOrder =
    input.sort_order ??
    ((existing || []).length > 0 ? Math.max(...(existing || []).map((s: any) => Number(s.sort_order || 0))) + 1 : 1);

  const { data, error } = await client
    .from("sections")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      class_id: input.class_id,
      name: cleanName,
      display_name: input.display_name?.trim() || `Section ${cleanName}`,
      capacity: input.capacity ?? 40,
      room_no: input.room_no?.trim() || null,
      sort_order: nextOrder,
      status: "active",
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to create section.");
  return { data: { ...(data as AcademicSectionRecord), student_count: 0 } };
}

export async function updateAcademicSection(
  schoolId: string,
  sectionId: string,
  input: {
    name?: string;
    display_name?: string | null;
    capacity?: number;
    room_no?: string | null;
    sort_order?: number;
    status?: "active" | "archived";
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicSectionRecord>> {
  const payload: Record<string, any> = {};
  if (input.name !== undefined) payload.name = input.name.trim().toUpperCase();
  if (input.display_name !== undefined) payload.display_name = input.display_name?.trim() || null;
  if (input.capacity !== undefined) payload.capacity = input.capacity;
  if (input.room_no !== undefined) payload.room_no = input.room_no?.trim() || null;
  if (input.sort_order !== undefined) payload.sort_order = input.sort_order;
  if (input.status !== undefined) payload.status = input.status;

  const { data, error } = await client
    .from("sections")
    .update(payload)
    .eq("school_id", schoolId)
    .eq("id", sectionId)
    .select("*")
    .maybeSingle();

  if (error) return mapDbError(error, "Failed to update section.");
  if (!data) return { error: "Section not found.", code: "NOT_FOUND", statusCode: 404 };
  return { data: data as AcademicSectionRecord };
}

export async function listTeacherStaff(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<TeacherStaffOption[]>> {
  const { data, error } = await client
    .from("staff")
    .select("id, school_id, user_id, employee_code, first_name, last_name, email, phone, designation, status")
    .eq("school_id", schoolId)
    .eq("role", "teacher")
    .eq("status", "active")
    .order("first_name", { ascending: true });

  if (error) return mapDbError(error, "Failed to load teaching staff.");
  return {
    data: (data || []).map((s: any) => ({
      ...s,
      full_name: [s.first_name, s.last_name].filter(Boolean).join(" "),
    })),
  };
}

export async function assignClassTeacher(
  schoolId: string,
  input: {
    academic_year_id: string;
    section_id: string;
    staff_id: string;
    is_primary?: boolean;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  // Deactivate previous active primary assignment for this section & session
  if (input.is_primary !== false) {
    await client
      .from("class_teacher_assignments")
      .update({ status: "inactive", assigned_to: new Date().toISOString().split("T")[0] })
      .eq("school_id", schoolId)
      .eq("academic_year_id", input.academic_year_id)
      .eq("section_id", input.section_id)
      .eq("is_primary", true)
      .eq("status", "active");
  }

  const { data, error } = await client
    .from("class_teacher_assignments")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      section_id: input.section_id,
      staff_id: input.staff_id,
      is_primary: input.is_primary ?? true,
      status: "active",
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to assign class teacher.");

  // Sync legacy sections.class_teacher_id if staff member has a linked user_id
  const { data: staffRow } = await client
    .from("staff")
    .select("user_id")
    .eq("school_id", schoolId)
    .eq("id", input.staff_id)
    .maybeSingle();

  await client
    .from("sections")
    .update({ class_teacher_id: staffRow?.user_id || null })
    .eq("school_id", schoolId)
    .eq("id", input.section_id);

  return { data };
}

export async function removeClassTeacher(
  schoolId: string,
  assignmentId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ removed: boolean }>> {
  const { data: existing } = await client
    .from("class_teacher_assignments")
    .select("id, section_id")
    .eq("school_id", schoolId)
    .eq("id", assignmentId)
    .maybeSingle();

  if (!existing) return { error: "Class teacher assignment not found.", code: "NOT_FOUND", statusCode: 404 };

  const { error } = await client
    .from("class_teacher_assignments")
    .update({ status: "inactive", assigned_to: new Date().toISOString().split("T")[0] })
    .eq("school_id", schoolId)
    .eq("id", assignmentId);

  if (error) return mapDbError(error, "Failed to remove class teacher.");

  await client
    .from("sections")
    .update({ class_teacher_id: null })
    .eq("school_id", schoolId)
    .eq("id", existing.section_id);

  return { data: { removed: true } };
}

export async function listStudentAllocations(
  schoolId: string,
  params: {
    academicYearId: string;
    classId?: string;
    sectionId?: string;
    search?: string;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<StudentAllocationRow[]>> {
  let query = client
    .from("student_enrollments")
    .select(
      `
      id,
      student_id,
      class_id,
      section_id,
      roll_no,
      status,
      students:student_id(id, admission_no, first_name, middle_name, last_name, gender, deleted_at),
      classes:class_id(id, name),
      sections:section_id(id, name)
    `
    )
    .eq("school_id", schoolId)
    .eq("academic_year_id", params.academicYearId)
    .eq("status", "active");

  if (params.classId) query = query.eq("class_id", params.classId);
  if (params.sectionId === "unassigned") {
    query = query.is("section_id", null);
  } else if (params.sectionId) {
    query = query.eq("section_id", params.sectionId);
  }

  const { data, error } = await query;
  if (error) return mapDbError(error, "Failed to load student allocations.");

  const searchNorm = (params.search || "").trim().toLowerCase();
  const rows: StudentAllocationRow[] = [];

  for (const r of (data || []) as any[]) {
    const st = Array.isArray(r.students) ? r.students[0] : r.students;
    if (!st || st.deleted_at) continue;
    const cls = Array.isArray(r.classes) ? r.classes[0] : r.classes;
    const sec = Array.isArray(r.sections) ? r.sections[0] : r.sections;
    const fullName = [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" ");

    if (
      searchNorm &&
      !fullName.toLowerCase().includes(searchNorm) &&
      !(st.admission_no || "").toLowerCase().includes(searchNorm) &&
      !(r.roll_no || "").toLowerCase().includes(searchNorm)
    ) {
      continue;
    }

    rows.push({
      enrollment_id: r.id,
      student_id: r.student_id,
      admission_no: st.admission_no,
      first_name: st.first_name,
      middle_name: st.middle_name || null,
      last_name: st.last_name,
      full_name: fullName,
      gender: st.gender || null,
      class_id: r.class_id,
      class_name: cls?.name || undefined,
      section_id: r.section_id || null,
      section_name: sec?.name || null,
      roll_no: r.roll_no || null,
      status: r.status,
    });
  }

  rows.sort((a, b) => {
    const rollA = parseInt(a.roll_no || "", 10);
    const rollB = parseInt(b.roll_no || "", 10);
    if (!isNaN(rollA) && !isNaN(rollB) && rollA !== rollB) return rollA - rollB;
    return a.full_name.localeCompare(b.full_name);
  });

  return { data: rows };
}

export async function updateStudentSectionAllocation(
  schoolId: string,
  input: {
    academic_year_id: string;
    enrollment_id: string;
    section_id: string | null;
    roll_no?: string | null;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ updated: boolean }>> {
  const payload: Record<string, any> = {
    section_id: input.section_id,
  };
  if (input.roll_no !== undefined) {
    payload.roll_no = input.roll_no ? input.roll_no.trim() : null;
  }

  const { data, error } = await client
    .from("student_enrollments")
    .update(payload)
    .eq("school_id", schoolId)
    .eq("academic_year_id", input.academic_year_id)
    .eq("id", input.enrollment_id)
    .select("id")
    .maybeSingle();

  if (error) return mapDbError(error, "Failed to update student section allocation.");
  if (!data) return { error: "Student enrollment not found.", code: "NOT_FOUND", statusCode: 404 };
  return { data: { updated: true } };
}

// ============================================================================
// 3. SUBJECTS, CLASS SUBJECTS, TEACHER ALLOCATION & STUDENT ELECTIVES
// ============================================================================

export async function listSubjects(
  schoolId: string,
  academicYearId: string,
  includeArchived = false,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicSubjectRecord[]>> {
  let query = client
    .from("subjects")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("sort_order", { ascending: true });

  if (!includeArchived) query = query.eq("status", "active");

  const { data, error } = await query;
  if (error) return mapDbError(error, "Failed to load subjects.");
  return { data: (data || []) as AcademicSubjectRecord[] };
}

export async function createAcademicSubject(
  schoolId: string,
  input: {
    academic_year_id: string;
    name: string;
    code?: string | null;
    subject_type?: AcademicSubjectRecord["subject_type"];
    theory_applicable?: boolean;
    practical_applicable?: boolean;
    sort_order?: number;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicSubjectRecord>> {
  const { data: existing } = await client
    .from("subjects")
    .select("id, sort_order")
    .eq("school_id", schoolId)
    .eq("academic_year_id", input.academic_year_id);

  const nextOrder =
    input.sort_order ??
    ((existing || []).length > 0 ? Math.max(...(existing || []).map((s: any) => Number(s.sort_order || 0))) + 1 : 1);

  const { data, error } = await client
    .from("subjects")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      name: input.name.trim(),
      code: input.code?.trim().toUpperCase() || null,
      subject_type: input.subject_type || "compulsory",
      theory_applicable: input.theory_applicable ?? true,
      practical_applicable: input.practical_applicable ?? false,
      status: "active",
      sort_order: nextOrder,
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to create subject.");
  return { data: data as AcademicSubjectRecord };
}

export async function updateAcademicSubject(
  schoolId: string,
  subjectId: string,
  input: Partial<AcademicSubjectRecord>,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicSubjectRecord>> {
  const payload: Record<string, any> = {};
  if (input.name !== undefined) payload.name = input.name.trim();
  if (input.code !== undefined) payload.code = input.code ? input.code.trim().toUpperCase() : null;
  if (input.subject_type !== undefined) payload.subject_type = input.subject_type;
  if (input.theory_applicable !== undefined) payload.theory_applicable = input.theory_applicable;
  if (input.practical_applicable !== undefined) payload.practical_applicable = input.practical_applicable;
  if (input.status !== undefined) payload.status = input.status;
  if (input.sort_order !== undefined) payload.sort_order = input.sort_order;

  const { data, error } = await client
    .from("subjects")
    .update(payload)
    .eq("school_id", schoolId)
    .eq("id", subjectId)
    .select("*")
    .maybeSingle();

  if (error) return mapDbError(error, "Failed to update subject.");
  if (!data) return { error: "Subject not found.", code: "NOT_FOUND", statusCode: 404 };
  return { data: data as AcademicSubjectRecord };
}

export async function listClassSubjectMappings(
  schoolId: string,
  academicYearId: string,
  classId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ClassSubjectMapping[]>> {
  let query = client
    .from("class_subjects")
    .select("*, subject:subject_id(*)")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("sort_order", { ascending: true });

  if (classId) query = query.eq("class_id", classId);

  const { data, error } = await query;
  if (error) return mapDbError(error, "Failed to load class subject mappings.");

  const mapped: ClassSubjectMapping[] = (data || []).map((row: any) => ({
    id: row.id,
    school_id: row.school_id,
    academic_year_id: row.academic_year_id,
    class_id: row.class_id,
    subject_id: row.subject_id,
    category: row.category || "compulsory",
    periods_per_week: Number(row.periods_per_week ?? 5),
    has_theory: row.has_theory ?? true,
    has_practical: row.has_practical ?? false,
    is_active: row.is_active ?? true,
    sort_order: Number(row.sort_order ?? 0),
    subject: Array.isArray(row.subject) ? row.subject[0] : row.subject,
  }));

  return { data: mapped };
}

export async function upsertClassSubjectMapping(
  schoolId: string,
  input: {
    academic_year_id: string;
    class_id: string;
    subject_id: string;
    category?: "compulsory" | "elective" | "co_scholastic";
    periods_per_week?: number;
    has_theory?: boolean;
    has_practical?: boolean;
    is_active?: boolean;
    sort_order?: number;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ClassSubjectMapping>> {
  const { data, error } = await client
    .from("class_subjects")
    .upsert(
      {
        school_id: schoolId,
        academic_year_id: input.academic_year_id,
        class_id: input.class_id,
        subject_id: input.subject_id,
        category: input.category || "compulsory",
        periods_per_week: input.periods_per_week ?? 5,
        has_theory: input.has_theory ?? true,
        has_practical: input.has_practical ?? false,
        is_active: input.is_active ?? true,
        sort_order: input.sort_order ?? 0,
      },
      { onConflict: "school_id,academic_year_id,class_id,subject_id" }
    )
    .select("*, subject:subject_id(*)")
    .single();

  if (error || !data) return mapDbError(error, "Failed to save class subject configuration.");
  return { data: data as ClassSubjectMapping };
}

export async function removeClassSubjectMapping(
  schoolId: string,
  mappingId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ removed: boolean }>> {
  const { error } = await client
    .from("class_subjects")
    .delete()
    .eq("school_id", schoolId)
    .eq("id", mappingId);

  if (error) return mapDbError(error, "Failed to remove subject from class.");
  return { data: { removed: true } };
}

export async function listTeacherSubjectAssignments(
  schoolId: string,
  academicYearId: string,
  sectionId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<TeacherSubjectAssignmentRecord[]>> {
  let query = client
    .from("teacher_subject_assignments")
    .select(
      `
      *,
      staff:staff_id(id, school_id, user_id, employee_code, first_name, last_name, email, phone, designation, status),
      subject:subject_id(*),
      section:section_id(id, name, class_id, classes:class_id(id, name))
    `
    )
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .eq("status", "active");

  if (sectionId) query = query.eq("section_id", sectionId);

  const { data, error } = await query;
  if (error) return mapDbError(error, "Failed to load teacher subject assignments.");

  const mapped: TeacherSubjectAssignmentRecord[] = (data || []).map((row: any) => {
    const st = Array.isArray(row.staff) ? row.staff[0] : row.staff;
    const sub = Array.isArray(row.subject) ? row.subject[0] : row.subject;
    const sec = Array.isArray(row.section) ? row.section[0] : row.section;
    const cls = sec?.classes ? (Array.isArray(sec.classes) ? sec.classes[0] : sec.classes) : null;
    return {
      id: row.id,
      school_id: row.school_id,
      academic_year_id: row.academic_year_id,
      section_id: row.section_id,
      subject_id: row.subject_id,
      staff_id: row.staff_id,
      periods_per_week: Number(row.periods_per_week ?? 5),
      status: row.status,
      staff: st ? { ...st, full_name: [st.first_name, st.last_name].filter(Boolean).join(" ") } : undefined,
      subject: sub || undefined,
      section_name: sec?.name,
      class_id: sec?.class_id,
      class_name: cls?.name,
    };
  });

  return { data: mapped };
}

export async function assignTeacherToSubject(
  schoolId: string,
  input: {
    academic_year_id: string;
    section_id: string;
    subject_id: string;
    staff_id: string;
    periods_per_week?: number;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<TeacherSubjectAssignmentRecord>> {
  const { data, error } = await client
    .from("teacher_subject_assignments")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      section_id: input.section_id,
      subject_id: input.subject_id,
      staff_id: input.staff_id,
      periods_per_week: input.periods_per_week ?? 5,
      status: "active",
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to assign teacher to subject.");
  return { data: data as TeacherSubjectAssignmentRecord };
}

export async function removeTeacherSubjectAssignment(
  schoolId: string,
  assignmentId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ removed: boolean }>> {
  const { error } = await client
    .from("teacher_subject_assignments")
    .update({ status: "inactive" })
    .eq("school_id", schoolId)
    .eq("id", assignmentId);

  if (error) return mapDbError(error, "Failed to remove teacher subject assignment.");
  return { data: { removed: true } };
}

export async function listStudentElectiveEnrollments(
  schoolId: string,
  academicYearId: string,
  studentEnrollmentId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<StudentElectiveEnrollmentRecord[]>> {
  let query = client
    .from("student_subject_enrollments")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .eq("status", "active");

  if (studentEnrollmentId) query = query.eq("student_enrollment_id", studentEnrollmentId);

  const { data, error } = await query;
  if (error) return mapDbError(error, "Failed to load student elective enrollments.");
  return { data: (data || []) as StudentElectiveEnrollmentRecord[] };
}

export async function syncStudentElectives(
  schoolId: string,
  input: {
    academic_year_id: string;
    student_enrollment_id: string;
    student_id: string;
    subject_ids: string[];
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ count: number }>> {
  await client
    .from("student_subject_enrollments")
    .update({ status: "dropped" })
    .eq("school_id", schoolId)
    .eq("student_enrollment_id", input.student_enrollment_id);

  if (input.subject_ids.length > 0) {
    const rows = input.subject_ids.map((subjectId) => ({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      student_enrollment_id: input.student_enrollment_id,
      student_id: input.student_id,
      subject_id: subjectId,
      status: "active",
    }));

    const { error } = await client
      .from("student_subject_enrollments")
      .upsert(rows, { onConflict: "school_id,student_enrollment_id,subject_id" });

    if (error) return mapDbError(error, "Failed to save student elective subjects.");
  }

  return { data: { count: input.subject_ids.length } };
}
