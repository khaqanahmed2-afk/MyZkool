/**
 * Phase 4 Service Layer: Examination Setup, Subject & Component Config,
 * Participant Snapshot, Rooms, Date Sheet Schedule, Invigilation & Admit Cards
 */

import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as defaultSupabase } from "../lib/supabase";
import { validateExamScheduleConflicts } from "../../packages/shared/src/schemas/examinations";
import type { ServiceResult } from "./academicsService";
import type {
  ExamTypeRecord,
  ExamRecord,
  ExamSubjectConfigRecord,
  ExamParticipantRecord,
  ExamRoomRecord,
  ExamScheduleEntryRecord,
  ExamAdmitCardRecord,
} from "../types/examinations";

function mapDbError(err: any, fallback: string): ServiceResult<never> {
  if (err?.code === "23505") {
    return { error: err.message || "Duplicate record or conflict detected.", code: "CONFLICT", statusCode: 409 };
  }
  if (err?.code === "23503") {
    return { error: err.message || "Referenced academic record not found.", code: "FK_VIOLATION", statusCode: 400 };
  }
  return { error: err?.message || fallback, code: err?.code || "DB_ERROR", statusCode: 500 };
}

// ============================================================================
// 1. EXAM TYPES & EXAMINATIONS
// ============================================================================

export async function listExamTypes(
  schoolId: string,
  includeArchived = false,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamTypeRecord[]>> {
  let q = client.from("exam_types").select("*").eq("school_id", schoolId).order("sort_order", { ascending: true });
  if (!includeArchived) q = q.eq("status", "active");
  const { data, error } = await q;
  if (error) return mapDbError(error, "Failed to load exam types.");
  return { data: (data || []) as ExamTypeRecord[] };
}

export async function createExamType(
  schoolId: string,
  input: { name: string; code?: string | null; description?: string | null; default_weightage_pct: number; sort_order: number },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamTypeRecord>> {
  const { data, error } = await client
    .from("exam_types")
    .insert({
      school_id: schoolId,
      name: input.name.trim(),
      code: input.code?.trim().toUpperCase() || null,
      description: input.description?.trim() || null,
      default_weightage_pct: input.default_weightage_pct,
      sort_order: input.sort_order,
      status: "active",
    })
    .select("*")
    .single();
  if (error || !data) return mapDbError(error, "Failed to create exam type.");
  return { data: data as ExamTypeRecord };
}

export async function archiveExamType(
  schoolId: string,
  id: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamTypeRecord>> {
  const { data, error } = await client
    .from("exam_types")
    .update({ status: "archived", updated_at: new Date().toISOString() })
    .eq("school_id", schoolId)
    .eq("id", id)
    .select("*")
    .single();
  if (error || !data) return mapDbError(error, "Failed to archive exam type.");
  return { data: data as ExamTypeRecord };
}

export async function listExams(
  schoolId: string,
  academicYearId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamRecord[]>> {
  const [exRes, typeRes, termRes, ecRes, clsRes, partRes] = await Promise.all([
    client.from("exams").select("*").eq("school_id", schoolId).eq("academic_year_id", academicYearId).order("created_at", { ascending: false }),
    client.from("exam_types").select("id, name").eq("school_id", schoolId),
    client.from("academic_terms").select("id, name").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    client.from("exam_classes").select("exam_id, class_id").eq("school_id", schoolId),
    client.from("classes").select("id, name").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    client.from("exam_participants").select("exam_id").eq("school_id", schoolId),
  ]);

  if (exRes.error) return mapDbError(exRes.error, "Failed to load examinations.");

  const typeMap = new Map<string, string>((typeRes.data || []).map((t: any) => [t.id, t.name]));
  const termMap = new Map<string, string>((termRes.data || []).map((t: any) => [t.id, t.name]));
  const clsMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));

  const classesByExam = new Map<string, string[]>();
  for (const row of ecRes.data || []) {
    const arr = classesByExam.get(row.exam_id) || [];
    arr.push(row.class_id);
    classesByExam.set(row.exam_id, arr);
  }

  const partCountByExam = new Map<string, number>();
  for (const p of partRes.data || []) {
    partCountByExam.set(p.exam_id, (partCountByExam.get(p.exam_id) || 0) + 1);
  }

  return {
    data: (exRes.data || []).map((e: any) => {
      const classIds = classesByExam.get(e.id) || [];
      return {
        ...e,
        exam_type_name: typeMap.get(e.exam_type_id) || "Exam",
        term_name: e.term_id ? termMap.get(e.term_id) || null : null,
        class_ids: classIds,
        class_names: classIds.map((id) => clsMap.get(id) || "Class"),
        participant_count: partCountByExam.get(e.id) || 0,
      };
    }),
  };
}

export async function createExam(
  schoolId: string,
  userId: string | undefined,
  input: {
    academic_year_id: string;
    term_id?: string | null;
    exam_type_id: string;
    name: string;
    code?: string | null;
    start_date?: string | null;
    end_date?: string | null;
    instructions?: string | null;
    class_ids: string[];
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamRecord>> {
  const { data: exam, error } = await client
    .from("exams")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      term_id: input.term_id || null,
      exam_type_id: input.exam_type_id,
      name: input.name.trim(),
      code: input.code?.trim().toUpperCase() || null,
      start_date: input.start_date || null,
      end_date: input.end_date || null,
      instructions: input.instructions?.trim() || null,
      status: "draft",
      created_by: userId || null,
    })
    .select("*")
    .single();

  if (error || !exam) return mapDbError(error, "Failed to create examination.");

  const uniqueClassIds = Array.from(new Set(input.class_ids));
  const { error: ecErr } = await client.from("exam_classes").insert(
    uniqueClassIds.map((cid) => ({
      school_id: schoolId,
      exam_id: exam.id,
      class_id: cid,
    }))
  );
  if (ecErr) return mapDbError(ecErr, "Failed to attach classes to examination.");

  // Automatically snapshot enrolled students into exam_participants
  await syncExamParticipants(schoolId, exam.id, client);

  return { data: exam as ExamRecord };
}

export async function updateExamStatus(
  schoolId: string,
  examId: string,
  status: string,
  userId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamRecord>> {
  const payload: Record<string, any> = { status, updated_at: new Date().toISOString() };
  if (status === "published") {
    payload.published_at = new Date().toISOString();
    payload.published_by = userId || null;
  }
  const { data, error } = await client
    .from("exams")
    .update(payload)
    .eq("school_id", schoolId)
    .eq("id", examId)
    .select("*")
    .single();
  if (error || !data) return mapDbError(error, "Failed to update exam status.");
  return { data: data as ExamRecord };
}

export async function syncExamParticipants(
  schoolId: string,
  examId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ synced: number }>> {
  const [{ data: exam }, { data: examClasses }] = await Promise.all([
    client.from("exams").select("id, academic_year_id").eq("school_id", schoolId).eq("id", examId).single(),
    client.from("exam_classes").select("class_id").eq("school_id", schoolId).eq("exam_id", examId),
  ]);

  if (!exam) return { error: "Exam not found.", statusCode: 404 };
  const classIds = (examClasses || []).map((c: any) => c.class_id);
  if (classIds.length === 0) return { data: { synced: 0 } };

  const { data: enrollments, error: enrErr } = await client
    .from("student_enrollments")
    .select("id, student_id, class_id, section_id")
    .eq("school_id", schoolId)
    .eq("academic_year_id", exam.academic_year_id)
    .in("class_id", classIds)
    .eq("status", "enrolled");

  if (enrErr) return mapDbError(enrErr, "Failed to fetch enrolled students.");
  if (!enrollments || enrollments.length === 0) return { data: { synced: 0 } };

  const rows = enrollments.map((e: any) => ({
    school_id: schoolId,
    exam_id: examId,
    student_id: e.student_id,
    student_enrollment_id: e.id,
    class_id: e.class_id,
    section_id: e.section_id || null,
    eligibility_status: "eligible",
  }));

  const { error: upErr } = await client
    .from("exam_participants")
    .upsert(rows, { onConflict: "school_id,exam_id,student_id", ignoreDuplicates: true });

  if (upErr) return mapDbError(upErr, "Failed to sync exam participants.");
  return { data: { synced: rows.length } };
}

export async function listExamParticipants(
  schoolId: string,
  examId: string,
  classId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamParticipantRecord[]>> {
  let q = client
    .from("exam_participants")
    .select("*, students(admission_no, first_name, middle_name, last_name), student_enrollments(roll_no)")
    .eq("school_id", schoolId)
    .eq("exam_id", examId);
  if (classId) q = q.eq("class_id", classId);

  const [partRes, clsRes, secRes] = await Promise.all([
    q,
    client.from("classes").select("id, name").eq("school_id", schoolId),
    client.from("sections").select("id, name").eq("school_id", schoolId),
  ]);

  if (partRes.error) return mapDbError(partRes.error, "Failed to load exam participants.");

  const clsMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));
  const secMap = new Map<string, string>((secRes.data || []).map((s: any) => [s.id, s.name]));

  return {
    data: (partRes.data || []).map((p: any) => {
      const st = Array.isArray(p.students) ? p.students[0] : p.students;
      const enr = Array.isArray(p.student_enrollments) ? p.student_enrollments[0] : p.student_enrollments;
      return {
        ...p,
        full_name: st ? [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" ").trim() : "Student",
        admission_no: st?.admission_no || "",
        class_name: clsMap.get(p.class_id) || "",
        section_name: p.section_id ? secMap.get(p.section_id) || null : null,
        class_roll_no: enr?.roll_no || null,
      };
    }),
  };
}

export async function updateParticipantEligibility(
  schoolId: string,
  participantId: string,
  eligibility_status: "eligible" | "detained" | "exempted" | "withheld",
  remarks?: string | null,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data, error } = await client
    .from("exam_participants")
    .update({ eligibility_status, remarks: remarks || null, updated_at: new Date().toISOString() })
    .eq("school_id", schoolId)
    .eq("id", participantId)
    .select("*")
    .single();
  if (error || !data) return mapDbError(error, "Failed to update eligibility.");
  return { data };
}

// ============================================================================
// 2. EXAM SUBJECTS & ASSESSMENT COMPONENTS
// ============================================================================

export async function listExamSubjectConfigs(
  schoolId: string,
  examId: string,
  classId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamSubjectConfigRecord[]>> {
  let q = client
    .from("exam_subjects")
    .select("*")
    .eq("school_id", schoolId)
    .eq("exam_id", examId)
    .order("sort_order", { ascending: true });
  if (classId) q = q.eq("class_id", classId);

  const [esRes, clsRes, subRes] = await Promise.all([
    q,
    client.from("classes").select("id, name").eq("school_id", schoolId),
    client.from("subjects").select("id, name, code").eq("school_id", schoolId),
  ]);

  if (esRes.error) return mapDbError(esRes.error, "Failed to load exam subject configurations.");
  const rows = esRes.data || [];
  if (rows.length === 0) return { data: [] };

  const esIds = rows.map((r: any) => r.id);
  const { data: compRows } = await client
    .from("exam_assessment_components")
    .select("*")
    .eq("school_id", schoolId)
    .in("exam_subject_id", esIds)
    .order("sort_order", { ascending: true });

  const clsMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));
  const subMap = new Map<string, any>((subRes.data || []).map((s: any) => [s.id, s]));
  const compMap = new Map<string, any[]>();
  for (const c of compRows || []) {
    const arr = compMap.get(c.exam_subject_id) || [];
    arr.push(c);
    compMap.set(c.exam_subject_id, arr);
  }

  return {
    data: rows.map((r: any) => {
      const sub = subMap.get(r.subject_id);
      return {
        ...r,
        class_name: clsMap.get(r.class_id) || "",
        subject_name: sub?.name || "",
        subject_code: sub?.code || null,
        components: compMap.get(r.id) || [],
      };
    }),
  };
}

export async function upsertExamSubjectConfig(
  schoolId: string,
  input: {
    exam_id: string;
    class_id: string;
    subject_id: string;
    max_marks: number;
    passing_marks: number;
    is_optional: boolean;
    include_in_result: boolean;
    components: Array<{
      name: string;
      component_type: string;
      max_marks: number;
      passing_marks: number;
      weightage_pct: number;
    }>;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamSubjectConfigRecord>> {
  const { data: es, error } = await client
    .from("exam_subjects")
    .upsert(
      {
        school_id: schoolId,
        exam_id: input.exam_id,
        class_id: input.class_id,
        subject_id: input.subject_id,
        max_marks: input.max_marks,
        passing_marks: input.passing_marks,
        is_optional: input.is_optional,
        include_in_result: input.include_in_result,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "school_id,exam_id,class_id,subject_id" }
    )
    .select("*")
    .single();

  if (error || !es) return mapDbError(error, "Failed to save exam subject configuration.");

  // Replace components
  await client.from("exam_assessment_components").delete().eq("school_id", schoolId).eq("exam_subject_id", es.id);
  let insertedComponents: any[] = [];
  if (input.components && input.components.length > 0) {
    const { data: compData, error: cErr } = await client
      .from("exam_assessment_components")
      .insert(
        input.components.map((c, idx) => ({
          school_id: schoolId,
          exam_subject_id: es.id,
          name: c.name.trim(),
          component_type: c.component_type,
          max_marks: c.max_marks,
          passing_marks: c.passing_marks,
          weightage_pct: c.weightage_pct,
          sort_order: idx + 1,
        }))
      )
      .select("*");
    if (cErr) return mapDbError(cErr, "Failed to save assessment components.");
    insertedComponents = compData || [];
  }

  return { data: { ...(es as any), components: insertedComponents } };
}

// ============================================================================
// 3. EXAM ROOMS, DATE SHEET SCHEDULE & INVIGILATORS
// ============================================================================

export async function listExamRooms(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamRoomRecord[]>> {
  const { data, error } = await client
    .from("exam_rooms")
    .select("*")
    .eq("school_id", schoolId)
    .eq("status", "active")
    .order("name", { ascending: true });
  if (error) return mapDbError(error, "Failed to load exam rooms.");
  return { data: (data || []) as ExamRoomRecord[] };
}

export async function createExamRoom(
  schoolId: string,
  input: { name: string; code?: string | null; capacity: number; building_floor?: string | null },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamRoomRecord>> {
  const { data, error } = await client
    .from("exam_rooms")
    .insert({
      school_id: schoolId,
      name: input.name.trim(),
      code: input.code?.trim().toUpperCase() || null,
      capacity: input.capacity,
      building_floor: input.building_floor?.trim() || null,
      status: "active",
    })
    .select("*")
    .single();
  if (error || !data) return mapDbError(error, "Failed to create exam room.");
  return { data: data as ExamRoomRecord };
}

export async function listExamSchedule(
  schoolId: string,
  examId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamScheduleEntryRecord[]>> {
  const [schedRes, clsRes, subRes, roomRes] = await Promise.all([
    client
      .from("exam_schedule_entries")
      .select("*")
      .eq("school_id", schoolId)
      .eq("exam_id", examId)
      .order("exam_date", { ascending: true })
      .order("start_time", { ascending: true }),
    client.from("classes").select("id, name").eq("school_id", schoolId),
    client.from("subjects").select("id, name").eq("school_id", schoolId),
    client.from("exam_rooms").select("id, name").eq("school_id", schoolId),
  ]);

  if (schedRes.error) return mapDbError(schedRes.error, "Failed to load exam schedule.");
  const rows = schedRes.data || [];
  if (rows.length === 0) return { data: [] };

  const schedIds = rows.map((r: any) => r.id);
  const { data: invRows } = await client
    .from("exam_invigilator_assignments")
    .select("id, schedule_entry_id, staff_id, role, staff(first_name, last_name)")
    .eq("school_id", schoolId)
    .in("schedule_entry_id", schedIds);

  const clsMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));
  const subMap = new Map<string, string>((subRes.data || []).map((s: any) => [s.id, s.name]));
  const roomMap = new Map<string, string>((roomRes.data || []).map((r: any) => [r.id, r.name]));

  const invBySched = new Map<string, any[]>();
  for (const inv of invRows || []) {
    const st = Array.isArray(inv.staff) ? inv.staff[0] : inv.staff;
    const arr = invBySched.get(inv.schedule_entry_id) || [];
    arr.push({
      id: inv.id,
      staff_id: inv.staff_id,
      staff_name: st ? [st.first_name, st.last_name].filter(Boolean).join(" ").trim() : "Staff",
      role: inv.role,
    });
    invBySched.set(inv.schedule_entry_id, arr);
  }

  return {
    data: rows.map((r: any) => ({
      ...r,
      class_name: clsMap.get(r.class_id) || "",
      subject_name: subMap.get(r.subject_id) || "",
      room_name: r.room_id ? roomMap.get(r.room_id) || r.room_no || null : r.room_no || null,
      invigilators: invBySched.get(r.id) || [],
    })),
  };
}

export async function upsertExamScheduleEntry(
  schoolId: string,
  input: {
    exam_id: string;
    exam_subject_id?: string | null;
    class_id: string;
    subject_id: string;
    exam_date: string;
    start_time: string;
    end_time: string;
    shift_name?: string | null;
    room_id?: string | null;
    room_no?: string | null;
    notes?: string | null;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data: existingAll } = await client
    .from("exam_schedule_entries")
    .select("*")
    .eq("school_id", schoolId)
    .eq("exam_id", input.exam_id);

  const matchingCurrent = (existingAll || []).find(
    (e: any) => e.class_id === input.class_id && e.subject_id === input.subject_id
  );

  const conflictCheck = validateExamScheduleConflicts({
    candidate: {
      id: matchingCurrent?.id,
      class_id: input.class_id,
      subject_id: input.subject_id,
      exam_date: input.exam_date,
      start_time: input.start_time,
      end_time: input.end_time,
      room_id: input.room_id || null,
      room_no: input.room_no || null,
    },
    existingEntries: (existingAll || []) as any[],
  });

  if (!conflictCheck.valid) {
    return {
      error: conflictCheck.conflicts.map((c) => c.message).join(" "),
      code: conflictCheck.conflicts[0]?.code || "SCHEDULE_CONFLICT",
      statusCode: 409,
    };
  }

  const { data, error } = await client
    .from("exam_schedule_entries")
    .upsert(
      {
        school_id: schoolId,
        exam_id: input.exam_id,
        exam_subject_id: input.exam_subject_id || null,
        class_id: input.class_id,
        subject_id: input.subject_id,
        exam_date: input.exam_date,
        start_time: input.start_time,
        end_time: input.end_time,
        shift_name: input.shift_name || null,
        room_id: input.room_id || null,
        room_no: input.room_no || null,
        notes: input.notes || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "school_id,exam_id,class_id,subject_id" }
    )
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to save exam schedule entry.");
  return { data };
}

export async function deleteExamScheduleEntry(
  schoolId: string,
  entryId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ deleted: boolean }>> {
  const { error } = await client.from("exam_schedule_entries").delete().eq("school_id", schoolId).eq("id", entryId);
  if (error) return mapDbError(error, "Failed to remove schedule entry.");
  return { data: { deleted: true } };
}

export async function assignExamInvigilator(
  schoolId: string,
  input: { schedule_entry_id: string; staff_id: string; role: "chief" | "invigilator" | "reliever" },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data: targetEntry } = await client
    .from("exam_schedule_entries")
    .select("*")
    .eq("school_id", schoolId)
    .eq("id", input.schedule_entry_id)
    .single();

  if (!targetEntry) return { error: "Schedule entry not found.", statusCode: 404 };

  // Check overlapping invigilation duty on same exam_date
  const { data: sameDayEntries } = await client
    .from("exam_schedule_entries")
    .select("id, start_time, end_time")
    .eq("school_id", schoolId)
    .eq("exam_date", targetEntry.exam_date);

  const overlappingIds = (sameDayEntries || [])
    .filter((e: any) => e.id !== targetEntry.id && e.start_time < targetEntry.end_time && targetEntry.start_time < e.end_time)
    .map((e: any) => e.id);

  if (overlappingIds.length > 0) {
    const { data: existingDuty } = await client
      .from("exam_invigilator_assignments")
      .select("id")
      .eq("school_id", schoolId)
      .eq("staff_id", input.staff_id)
      .in("schedule_entry_id", overlappingIds)
      .limit(1);

    if (existingDuty && existingDuty.length > 0) {
      return {
        error: "Teacher is already assigned invigilation duty in an overlapping exam slot on this date.",
        code: "INVIGILATOR_CONFLICT",
        statusCode: 409,
      };
    }
  }

  const { data, error } = await client
    .from("exam_invigilator_assignments")
    .upsert(
      {
        school_id: schoolId,
        schedule_entry_id: input.schedule_entry_id,
        staff_id: input.staff_id,
        role: input.role,
      },
      { onConflict: "school_id,schedule_entry_id,staff_id" }
    )
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to assign invigilator.");
  return { data };
}

// ============================================================================
// 4. EXAM ROLL NUMBERS & ADMIT CARDS
// ============================================================================

export async function listExamAdmitCards(
  schoolId: string,
  examId: string,
  classId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamAdmitCardRecord[]>> {
  const [acRes, partRes, rollRes, clsRes, secRes, roomRes] = await Promise.all([
    client.from("exam_admit_cards").select("*").eq("school_id", schoolId).eq("exam_id", examId),
    client
      .from("exam_participants")
      .select("student_id, class_id, section_id, students(admission_no, first_name, middle_name, last_name, father_name, photo_url)")
      .eq("school_id", schoolId)
      .eq("exam_id", examId),
    client.from("exam_roll_numbers").select("*").eq("school_id", schoolId).eq("exam_id", examId),
    client.from("classes").select("id, name").eq("school_id", schoolId),
    client.from("sections").select("id, name").eq("school_id", schoolId),
    client.from("exam_rooms").select("id, name").eq("school_id", schoolId),
  ]);

  if (acRes.error) return mapDbError(acRes.error, "Failed to load admit cards.");

  const partMap = new Map<string, any>((partRes.data || []).map((p: any) => [p.student_id, p]));
  const rollMap = new Map<string, any>((rollRes.data || []).map((r: any) => [r.student_id, r]));
  const clsMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));
  const secMap = new Map<string, string>((secRes.data || []).map((s: any) => [s.id, s.name]));
  const roomMap = new Map<string, string>((roomRes.data || []).map((r: any) => [r.id, r.name]));

  let list: ExamAdmitCardRecord[] = (acRes.data || []).map((ac: any) => {
    const part = partMap.get(ac.student_id);
    const roll = rollMap.get(ac.student_id);
    const st = part ? (Array.isArray(part.students) ? part.students[0] : part.students) : null;
    return {
      ...ac,
      roll_number: roll?.roll_number || "—",
      seat_number: roll?.seat_number || null,
      room_name: roll?.room_id ? roomMap.get(roll.room_id) || null : null,
      student_name: st ? [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" ").trim() : "Student",
      admission_no: st?.admission_no || "",
      father_name: st?.father_name || null,
      photo_url: st?.photo_url || null,
      class_id: part?.class_id,
      class_name: part?.class_id ? clsMap.get(part.class_id) || "" : "",
      section_name: part?.section_id ? secMap.get(part.section_id) || null : null,
    };
  });

  if (classId) list = list.filter((x) => x.class_id === classId);
  list.sort((a, b) => (a.roll_number || "").localeCompare(b.roll_number || "", undefined, { numeric: true }));
  return { data: list };
}

export async function generateExamAdmitCards(
  schoolId: string,
  input: {
    exam_id: string;
    roll_prefix: string;
    start_number: number;
    template_id?: string | null;
    class_id?: string | null;
    room_id?: string | null;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ generated: number }>> {
  let partQ = client
    .from("exam_participants")
    .select("student_id, class_id, section_id, eligibility_status")
    .eq("school_id", schoolId)
    .eq("exam_id", input.exam_id)
    .in("eligibility_status", ["eligible", "withheld"]);

  if (input.class_id) partQ = partQ.eq("class_id", input.class_id);

  const [{ data: participants, error: pErr }, { data: existingRolls }] = await Promise.all([
    partQ,
    client.from("exam_roll_numbers").select("*").eq("school_id", schoolId).eq("exam_id", input.exam_id),
  ]);

  if (pErr) return mapDbError(pErr, "Failed to fetch eligible participants.");
  if (!participants || participants.length === 0) {
    return { error: "No eligible students found in this exam snapshot.", statusCode: 400 };
  }

  const existingRollByStudent = new Map<string, any>((existingRolls || []).map((r: any) => [r.student_id, r]));
  const usedRollNumbers = new Set<string>((existingRolls || []).map((r: any) => r.roll_number));

  let seq = input.start_number;
  let seatIdx = (existingRolls || []).length + 1;
  const rollsToInsert: any[] = [];

  for (const p of participants) {
    if (existingRollByStudent.has(p.student_id)) continue;
    let candidate = `${input.roll_prefix}${String(seq).padStart(4, "0")}`;
    while (usedRollNumbers.has(candidate)) {
      seq++;
      candidate = `${input.roll_prefix}${String(seq).padStart(4, "0")}`;
    }
    usedRollNumbers.add(candidate);
    seq++;
    rollsToInsert.push({
      school_id: schoolId,
      exam_id: input.exam_id,
      student_id: p.student_id,
      roll_number: candidate,
      room_id: input.room_id || null,
      seat_number: input.room_id ? `S-${String(seatIdx++).padStart(3, "0")}` : null,
    });
  }

  if (rollsToInsert.length > 0) {
    const { error: rErr } = await client.from("exam_roll_numbers").insert(rollsToInsert);
    if (rErr) return mapDbError(rErr, "Failed to allocate exam roll numbers.");
  }

  const { data: allRolls } = await client
    .from("exam_roll_numbers")
    .select("id, student_id")
    .eq("school_id", schoolId)
    .eq("exam_id", input.exam_id);
  const rollIdByStudent = new Map<string, string>((allRolls || []).map((r: any) => [r.student_id, r.id]));

  const admitPayload = participants.map((p: any) => ({
    school_id: schoolId,
    exam_id: input.exam_id,
    student_id: p.student_id,
    exam_roll_number_id: rollIdByStudent.get(p.student_id) || null,
    template_id: input.template_id || null,
    verification_code: crypto.randomBytes(6).toString("hex").toUpperCase(),
    status: p.eligibility_status === "withheld" ? "withheld" : "generated",
    withhold_reason: p.eligibility_status === "withheld" ? "Withheld by eligibility policy" : null,
  }));

  const { error: acErr } = await client
    .from("exam_admit_cards")
    .upsert(admitPayload, { onConflict: "school_id,exam_id,student_id", ignoreDuplicates: true });

  if (acErr) return mapDbError(acErr, "Failed to generate admit cards.");
  return { data: { generated: admitPayload.length } };
}

export async function updateAdmitCardStatus(
  schoolId: string,
  admitCardId: string,
  status: "generated" | "issued" | "withheld" | "revoked",
  withholdReason?: string | null,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const payload: Record<string, any> = {
    status,
    withhold_reason: status === "withheld" ? withholdReason || "Withheld by exam controller" : null,
  };
  if (status === "issued") payload.issued_at = new Date().toISOString();

  const { data, error } = await client
    .from("exam_admit_cards")
    .update(payload)
    .eq("school_id", schoolId)
    .eq("id", admitCardId)
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to update admit card status.");
  return { data };
}

export async function listAdmitCardTemplates(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any[]>> {
  const { data, error } = await client
    .from("admit_card_templates")
    .select("*")
    .eq("school_id", schoolId)
    .order("is_default", { ascending: false });
  if (error) return mapDbError(error, "Failed to load admit card templates.");
  return { data: data || [] };
}

export async function upsertAdmitCardTemplate(
  schoolId: string,
  input: any,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  if (input.is_default) {
    await client.from("admit_card_templates").update({ is_default: false }).eq("school_id", schoolId);
  }
  const payload = {
    school_id: schoolId,
    name: input.name.trim(),
    show_photo: Boolean(input.show_photo),
    show_qr: Boolean(input.show_qr),
    show_instructions: Boolean(input.show_instructions),
    instructions_text: input.instructions_text || null,
    header_note: input.header_note || null,
    footer_note: input.footer_note || null,
    is_default: Boolean(input.is_default),
  };
  const q = input.id
    ? client.from("admit_card_templates").update(payload).eq("school_id", schoolId).eq("id", input.id).select("*").single()
    : client.from("admit_card_templates").insert(payload).select("*").single();
  const { data, error } = await q;
  if (error || !data) return mapDbError(error, "Failed to save admit card template.");
  return { data };
}
