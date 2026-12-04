/**
 * Phase 2 Service Layer: Timetable Management & Live Academic Overview
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as defaultSupabase } from "../lib/supabase";
import { validateTimetableEntryConflicts } from "../../packages/shared/src/schemas/timetable";
import type { ServiceResult } from "./academicsService";
import type {
  PeriodTemplate,
  TimetableVersion,
  TimetableEntryRecord,
  TeacherSubstitutionRecord,
  AcademicOverviewData,
  AcademicSessionRecord,
  AcademicCalendarEvent,
} from "../types/academics";

function mapDbError(err: any, fallback: string): ServiceResult<never> {
  if (err?.code === "23505") {
    return { error: err.message || "Schedule conflict or duplicate entry.", code: "CONFLICT", statusCode: 409 };
  }
  if (err?.code === "23514") {
    return { error: err.message || "Invalid schedule values.", code: "CHECK_VIOLATION", statusCode: 400 };
  }
  return { error: err?.message || fallback, code: err?.code || "DB_ERROR", statusCode: 500 };
}

// ============================================================================
// 1. LIVE AGGREGATED ACADEMIC OVERVIEW (/admin/academics)
// ============================================================================

export async function getAcademicOverview(
  schoolId: string,
  academicYearId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicOverviewData>> {
  const { data: sessions } = await client
    .from("academic_years")
    .select("*")
    .eq("school_id", schoolId)
    .order("start_year", { ascending: false });

  const sessionRow =
    (academicYearId ? (sessions || []).find((s: any) => s.id === academicYearId) : null) ||
    (sessions || []).find((s: any) => s.is_current || s.status === "active") ||
    (sessions || [])[0] ||
    null;

  if (!sessionRow) {
    return {
      data: {
        session: null,
        metrics: {
          totalClasses: 0,
          activeSections: 0,
          totalSubjects: 0,
          assignedTeachers: 0,
          enrolledStudents: 0,
          todaysClasses: 0,
          pendingLessonPlans: 0,
          activeHomework: 0,
          timetableConflicts: 0,
        },
        syllabusProgressByClass: [],
        todaysSchedule: [],
        upcomingEvents: [],
        warnings: [
          {
            code: "NO_ACADEMIC_SESSION",
            title: "No Academic Session Configured",
            description: "Create an academic session to start managing classes, timetable, and exams.",
            href: "/admin/academics/sessions",
          },
        ],
      },
    };
  }

  const ayId = sessionRow.id;
  const todayIso = new Date().toISOString().split("T")[0];
  const todayWeekday = new Date().getDay(); // 0=Sun..6=Sat

  const [
    classesRes,
    sectionsRes,
    subjectsRes,
    enrollmentsRes,
    teacherAssignRes,
    ctaRes,
    eventsRes,
    pubVersionsRes,
  ] = await Promise.all([
    client
      .from("classes")
      .select("id, name, sort_order")
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId)
      .eq("status", "active")
      .order("sort_order", { ascending: true }),
    client
      .from("sections")
      .select("id, class_id, name")
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId)
      .eq("status", "active"),
    client
      .from("subjects")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId)
      .eq("status", "active"),
    client
      .from("student_enrollments")
      .select("id, section_id", { count: "exact" })
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId)
      .eq("status", "active"),
    client
      .from("teacher_subject_assignments")
      .select("staff_id")
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId)
      .eq("status", "active"),
    client
      .from("class_teacher_assignments")
      .select("staff_id, section_id")
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId)
      .eq("status", "active"),
    client
      .from("academic_calendar_events")
      .select("*")
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId)
      .gte("end_date", todayIso)
      .order("start_date", { ascending: true })
      .limit(5),
    client
      .from("timetable_versions")
      .select("id")
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId)
      .eq("status", "published")
      .order("published_at", { ascending: false })
      .limit(1),
  ]);

  const classes = classesRes.data || [];
  const sections = sectionsRes.data || [];
  const uniqueTeachers = new Set<string>();
  (teacherAssignRes.data || []).forEach((r: any) => r.staff_id && uniqueTeachers.add(r.staff_id));
  (ctaRes.data || []).forEach((r: any) => r.staff_id && uniqueTeachers.add(r.staff_id));

  let todaysSchedule: TimetableEntryRecord[] = [];
  const pubVersionId = pubVersionsRes.data?.[0]?.id;
  if (pubVersionId) {
    const entriesRes = await listTimetableEntries(schoolId, ayId, pubVersionId, client);
    if (entriesRes.data) {
      todaysSchedule = entriesRes.data.filter((e) => e.weekday === todayWeekday);
    }
  }

  // Gracefully query Phase 3 tables if they already exist in DB
  let pendingLessonPlans = 0;
  let activeHomework = 0;
  const syllabusProgressByClass: AcademicOverviewData["syllabusProgressByClass"] = [];

  try {
    const lpRes = await client
      .from("lesson_plans")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId)
      .eq("status", "submitted");
    if (!lpRes.error && lpRes.count !== null) pendingLessonPlans = lpRes.count;
  } catch {}

  try {
    const hwRes = await client
      .from("homework_assignments")
      .select("id", { count: "exact", head: true })
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId)
      .eq("status", "published")
      .gte("due_date", todayIso);
    if (!hwRes.error && hwRes.count !== null) activeHomework = hwRes.count;
  } catch {}

  try {
    const syllRes = await client
      .from("syllabi")
      .select("id, class_id, syllabus_units(id, syllabus_chapters(id))")
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId);
    const progRes = await client
      .from("syllabus_progress")
      .select("chapter_id, status")
      .eq("school_id", schoolId)
      .eq("academic_year_id", ayId);

    if (!syllRes.error && syllRes.data && !progRes.error) {
      const completedSet = new Set(
        (progRes.data || []).filter((p: any) => p.status === "completed").map((p: any) => p.chapter_id)
      );
      const classChapterStats = new Map<string, { total: number; completed: number }>();
      for (const s of syllRes.data as any[]) {
        const units = s.syllabus_units || [];
        let total = 0;
        let completed = 0;
        for (const u of units) {
          for (const ch of u.syllabus_chapters || []) {
            total++;
            if (completedSet.has(ch.id)) completed++;
          }
        }
        const prev = classChapterStats.get(s.class_id) || { total: 0, completed: 0 };
        prev.total += total;
        prev.completed += completed;
        classChapterStats.set(s.class_id, prev);
      }
      for (const cls of classes) {
        const stat = classChapterStats.get(cls.id);
        if (stat && stat.total > 0) {
          syllabusProgressByClass.push({
            class_id: cls.id,
            class_name: cls.name,
            total_chapters: stat.total,
            completed_chapters: stat.completed,
            completion_pct: Math.round((stat.completed / stat.total) * 100),
          });
        }
      }
    }
  } catch {}

  // Configuration warnings
  const warnings: AcademicOverviewData["warnings"] = [];
  if (classes.length === 0) {
    warnings.push({
      code: "NO_CLASSES",
      title: "No classes configured",
      description: `No active classes exist in ${sessionRow.label}.`,
      href: "/admin/academics/classes",
    });
  }
  if ((subjectsRes.count || 0) === 0) {
    warnings.push({
      code: "NO_SUBJECTS",
      title: "No subjects configured",
      description: "Add subjects and map them to classes to enable timetable and exams.",
      href: "/admin/academics/subjects",
    });
  }
  const unassignedStudents = (enrollmentsRes.data || []).filter((e: any) => !e.section_id).length;
  if (unassignedStudents > 0) {
    warnings.push({
      code: "UNASSIGNED_STUDENTS",
      title: `${unassignedStudents} student(s) without section`,
      description: "Assign sections in Classes & Sections before generating timetables or exams.",
      href: "/admin/academics/classes",
    });
  }
  if (!pubVersionId) {
    warnings.push({
      code: "NO_PUBLISHED_TIMETABLE",
      title: "No published timetable",
      description: "Configure periods and publish a timetable version for this session.",
      href: "/admin/academics/timetable",
    });
  }

  return {
    data: {
      session: sessionRow as AcademicSessionRecord,
      metrics: {
        totalClasses: classes.length,
        activeSections: sections.length,
        totalSubjects: subjectsRes.count || 0,
        assignedTeachers: uniqueTeachers.size,
        enrolledStudents: enrollmentsRes.count || 0,
        todaysClasses: todaysSchedule.length,
        pendingLessonPlans,
        activeHomework,
        timetableConflicts: 0,
      },
      syllabusProgressByClass,
      todaysSchedule: todaysSchedule.slice(0, 12),
      upcomingEvents: (eventsRes.data || []) as AcademicCalendarEvent[],
      warnings,
    },
  };
}

// ============================================================================
// 2. PERIOD TEMPLATES
// ============================================================================

export async function listPeriodTemplates(
  schoolId: string,
  academicYearId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<PeriodTemplate[]>> {
  const { data, error } = await client
    .from("period_templates")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .eq("is_active", true)
    .order("period_order", { ascending: true });

  if (error) return mapDbError(error, "Failed to load period templates.");
  return { data: (data || []) as PeriodTemplate[] };
}

export async function createPeriodTemplate(
  schoolId: string,
  input: {
    academic_year_id: string;
    name: string;
    code?: string | null;
    period_order: number;
    start_time: string;
    end_time: string;
    period_type: PeriodTemplate["period_type"];
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<PeriodTemplate>> {
  // Check overlapping times with existing active periods
  const existing = await listPeriodTemplates(schoolId, input.academic_year_id, client);
  const toMin = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + m;
  };
  const sMin = toMin(input.start_time);
  const eMin = toMin(input.end_time);

  for (const p of existing.data || []) {
    const ps = toMin(p.start_time);
    const pe = toMin(p.end_time);
    if (sMin < pe && ps < eMin) {
      return {
        error: `Time ${input.start_time}–${input.end_time} overlaps with "${p.name}" (${p.start_time.slice(0, 5)}–${p.end_time.slice(0, 5)}).`,
        code: "PERIOD_OVERLAP",
        statusCode: 409,
      };
    }
  }

  const { data, error } = await client
    .from("period_templates")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      name: input.name.trim(),
      code: input.code?.trim().toUpperCase() || null,
      period_order: input.period_order,
      start_time: input.start_time,
      end_time: input.end_time,
      period_type: input.period_type,
      is_active: true,
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to create period.");
  return { data: data as PeriodTemplate };
}

export async function deletePeriodTemplate(
  schoolId: string,
  periodId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ deleted: boolean }>> {
  const { error } = await client
    .from("period_templates")
    .delete()
    .eq("school_id", schoolId)
    .eq("id", periodId);

  if (error) return mapDbError(error, "Failed to remove period.");
  return { data: { deleted: true } };
}

// ============================================================================
// 3. TIMETABLE VERSIONS & ENTRIES
// ============================================================================

export async function listTimetableVersions(
  schoolId: string,
  academicYearId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<TimetableVersion[]>> {
  const { data, error } = await client
    .from("timetable_versions")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("version_number", { ascending: false });

  if (error) return mapDbError(error, "Failed to load timetable versions.");
  return { data: (data || []) as TimetableVersion[] };
}

export async function createTimetableVersion(
  schoolId: string,
  input: {
    academic_year_id: string;
    name: string;
    effective_from?: string;
    notes?: string | null;
    copy_from_version_id?: string | null;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<TimetableVersion>> {
  const existing = await listTimetableVersions(schoolId, input.academic_year_id, client);
  const nextNum =
    (existing.data || []).length > 0
      ? Math.max(...(existing.data || []).map((v) => v.version_number)) + 1
      : 1;

  const { data: created, error } = await client
    .from("timetable_versions")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      name: input.name.trim(),
      version_number: nextNum,
      effective_from: input.effective_from || new Date().toISOString().split("T")[0],
      notes: input.notes?.trim() || null,
      status: "draft",
    })
    .select("*")
    .single();

  if (error || !created) return mapDbError(error, "Failed to create timetable version.");

  if (input.copy_from_version_id) {
    const { data: sourceEntries } = await client
      .from("timetable_entries")
      .select("section_id, subject_id, staff_id, weekday, period_id, room_no, notes")
      .eq("school_id", schoolId)
      .eq("version_id", input.copy_from_version_id);

    if (sourceEntries && sourceEntries.length > 0) {
      await client.from("timetable_entries").insert(
        sourceEntries.map((e: any) => ({
          school_id: schoolId,
          academic_year_id: input.academic_year_id,
          version_id: created.id,
          section_id: e.section_id,
          subject_id: e.subject_id,
          staff_id: e.staff_id,
          weekday: e.weekday,
          period_id: e.period_id,
          room_no: e.room_no,
          notes: e.notes,
        }))
      );
    }
  }

  return { data: created as TimetableVersion };
}

export async function publishTimetableVersion(
  schoolId: string,
  versionId: string,
  actorId: string | undefined,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<TimetableVersion>> {
  const { data: target, error: findErr } = await client
    .from("timetable_versions")
    .select("*")
    .eq("school_id", schoolId)
    .eq("id", versionId)
    .maybeSingle();

  if (findErr) return mapDbError(findErr, "Failed to verify timetable version.");
  if (!target) return { error: "Timetable version not found.", code: "NOT_FOUND", statusCode: 404 };

  // Archive previously published version in same session
  await client
    .from("timetable_versions")
    .update({ status: "archived" })
    .eq("school_id", schoolId)
    .eq("academic_year_id", target.academic_year_id)
    .eq("status", "published")
    .neq("id", versionId);

  const { data: published, error } = await client
    .from("timetable_versions")
    .update({
      status: "published",
      published_at: new Date().toISOString(),
      published_by: actorId || null,
    })
    .eq("school_id", schoolId)
    .eq("id", versionId)
    .select("*")
    .single();

  if (error || !published) return mapDbError(error, "Failed to publish timetable version.");
  return { data: published as TimetableVersion };
}

export async function listTimetableEntries(
  schoolId: string,
  academicYearId: string,
  versionId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<TimetableEntryRecord[]>> {
  const { data, error } = await client
    .from("timetable_entries")
    .select(
      `
      *,
      subject:subject_id(id, name, code),
      staff:staff_id(id, first_name, last_name),
      period:period_id(id, name, period_order, start_time, end_time),
      section:section_id(id, name, class_id, classes:class_id(id, name))
    `
    )
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .eq("version_id", versionId);

  if (error) return mapDbError(error, "Failed to load timetable entries.");

  const mapped: TimetableEntryRecord[] = (data || []).map((row: any) => {
    const sub = Array.isArray(row.subject) ? row.subject[0] : row.subject;
    const st = Array.isArray(row.staff) ? row.staff[0] : row.staff;
    const per = Array.isArray(row.period) ? row.period[0] : row.period;
    const sec = Array.isArray(row.section) ? row.section[0] : row.section;
    const cls = sec?.classes ? (Array.isArray(sec.classes) ? sec.classes[0] : sec.classes) : null;

    return {
      id: row.id,
      school_id: row.school_id,
      academic_year_id: row.academic_year_id,
      version_id: row.version_id,
      section_id: row.section_id,
      subject_id: row.subject_id,
      staff_id: row.staff_id || null,
      weekday: Number(row.weekday),
      period_id: row.period_id,
      room_no: row.room_no || null,
      notes: row.notes || null,
      subject_name: sub?.name,
      subject_code: sub?.code || null,
      teacher_name: st ? [st.first_name, st.last_name].filter(Boolean).join(" ") : null,
      section_name: sec?.name,
      class_id: sec?.class_id,
      class_name: cls?.name,
      period_name: per?.name,
    };
  });

  return { data: mapped };
}

export async function upsertTimetableEntry(
  schoolId: string,
  input: {
    academic_year_id: string;
    version_id: string;
    section_id: string;
    subject_id: string;
    staff_id?: string | null;
    weekday: number;
    period_id: string;
    room_no?: string | null;
    notes?: string | null;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<TimetableEntryRecord>> {
  const [periodsRes, existingEntriesRes, workingDaysRes, existingSlotRes] = await Promise.all([
    listPeriodTemplates(schoolId, input.academic_year_id, client),
    client
      .from("timetable_entries")
      .select("id, section_id, subject_id, staff_id, weekday, period_id, room_no")
      .eq("school_id", schoolId)
      .eq("version_id", input.version_id),
    client
      .from("school_working_days")
      .select("weekday, is_working")
      .eq("school_id", schoolId)
      .eq("academic_year_id", input.academic_year_id),
    client
      .from("timetable_entries")
      .select("id")
      .eq("school_id", schoolId)
      .eq("version_id", input.version_id)
      .eq("section_id", input.section_id)
      .eq("weekday", input.weekday)
      .eq("period_id", input.period_id)
      .maybeSingle(),
  ]);

  const workingWeekdays = (workingDaysRes.data || [])
    .filter((d: any) => d.is_working)
    .map((d: any) => Number(d.weekday));

  const existingId = existingSlotRes.data?.id;
  const conflictCheck = validateTimetableEntryConflicts({
    candidate: {
      id: existingId,
      section_id: input.section_id,
      subject_id: input.subject_id,
      staff_id: input.staff_id || null,
      weekday: input.weekday,
      period_id: input.period_id,
      room_no: input.room_no || null,
    },
    existingEntries: (existingEntriesRes.data || []) as any[],
    periods: periodsRes.data || [],
    workingWeekdays: workingWeekdays.length > 0 ? workingWeekdays : undefined,
  });

  if (!conflictCheck.valid) {
    return {
      error: conflictCheck.conflicts[0].message,
      code: conflictCheck.conflicts[0].code,
      statusCode: 409,
    };
  }

  const payload = {
    school_id: schoolId,
    academic_year_id: input.academic_year_id,
    version_id: input.version_id,
    section_id: input.section_id,
    subject_id: input.subject_id,
    staff_id: input.staff_id || null,
    weekday: input.weekday,
    period_id: input.period_id,
    room_no: input.room_no?.trim() || null,
    notes: input.notes?.trim() || null,
  };

  const query = existingId
    ? client.from("timetable_entries").update(payload).eq("id", existingId).eq("school_id", schoolId)
    : client.from("timetable_entries").insert(payload);

  const { data, error } = await query.select("*").single();
  if (error || !data) return mapDbError(error, "Failed to save timetable slot.");
  return { data: data as TimetableEntryRecord };
}

export async function deleteTimetableEntry(
  schoolId: string,
  entryId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ deleted: boolean }>> {
  const { error } = await client
    .from("timetable_entries")
    .delete()
    .eq("school_id", schoolId)
    .eq("id", entryId);

  if (error) return mapDbError(error, "Failed to delete timetable entry.");
  return { data: { deleted: true } };
}

// ============================================================================
// 4. TEACHER SUBSTITUTIONS
// ============================================================================

export async function listTeacherSubstitutions(
  schoolId: string,
  academicYearId: string,
  date?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<TeacherSubstitutionRecord[]>> {
  let query = client
    .from("teacher_substitutions")
    .select(
      `
      *,
      orig:original_staff_id(first_name, last_name),
      sub:substitute_staff_id(first_name, last_name),
      entry:timetable_entry_id(
        id, weekday,
        subject:subject_id(name),
        period:period_id(name),
        section:section_id(name, classes:class_id(name))
      )
    `
    )
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("substitution_date", { ascending: false });

  if (date) query = query.eq("substitution_date", date);

  const { data, error } = await query;
  if (error) return mapDbError(error, "Failed to load substitutions.");

  const mapped: TeacherSubstitutionRecord[] = (data || []).map((r: any) => {
    const orig = Array.isArray(r.orig) ? r.orig[0] : r.orig;
    const sub = Array.isArray(r.sub) ? r.sub[0] : r.sub;
    const entry = Array.isArray(r.entry) ? r.entry[0] : r.entry;
    const subj = entry?.subject ? (Array.isArray(entry.subject) ? entry.subject[0] : entry.subject) : null;
    const per = entry?.period ? (Array.isArray(entry.period) ? entry.period[0] : entry.period) : null;
    const sec = entry?.section ? (Array.isArray(entry.section) ? entry.section[0] : entry.section) : null;
    const cls = sec?.classes ? (Array.isArray(sec.classes) ? sec.classes[0] : sec.classes) : null;

    return {
      id: r.id,
      school_id: r.school_id,
      academic_year_id: r.academic_year_id,
      substitution_date: r.substitution_date,
      timetable_entry_id: r.timetable_entry_id,
      original_staff_id: r.original_staff_id,
      substitute_staff_id: r.substitute_staff_id,
      reason: r.reason,
      status: r.status,
      original_teacher_name: orig ? [orig.first_name, orig.last_name].filter(Boolean).join(" ") : null,
      substitute_teacher_name: sub ? [sub.first_name, sub.last_name].filter(Boolean).join(" ") : null,
      class_section_label: cls && sec ? `${cls.name} - ${sec.name}` : null,
      subject_name: subj?.name || null,
      period_name: per?.name || null,
    };
  });

  return { data: mapped };
}

export async function createTeacherSubstitution(
  schoolId: string,
  actorId: string | undefined,
  input: {
    academic_year_id: string;
    substitution_date: string;
    timetable_entry_id: string;
    substitute_staff_id: string;
    reason?: string | null;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<TeacherSubstitutionRecord>> {
  const { data: entry } = await client
    .from("timetable_entries")
    .select("id, staff_id, weekday, period_id, version_id")
    .eq("school_id", schoolId)
    .eq("id", input.timetable_entry_id)
    .maybeSingle();

  if (!entry) return { error: "Timetable entry not found.", code: "NOT_FOUND", statusCode: 404 };
  if (entry.staff_id === input.substitute_staff_id) {
    return { error: "Substitute teacher must be different from the assigned teacher.", code: "INVALID_SUBSTITUTE", statusCode: 400 };
  }

  // Check if substitute teacher already has a regular class in that same weekday/period
  const { data: subConflict } = await client
    .from("timetable_entries")
    .select("id")
    .eq("school_id", schoolId)
    .eq("version_id", entry.version_id)
    .eq("weekday", entry.weekday)
    .eq("period_id", entry.period_id)
    .eq("staff_id", input.substitute_staff_id)
    .maybeSingle();

  if (subConflict) {
    return {
      error: "Selected substitute teacher already has another class scheduled during this period.",
      code: "SUBSTITUTE_TEACHER_BUSY",
      statusCode: 409,
    };
  }

  const { data, error } = await client
    .from("teacher_substitutions")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      substitution_date: input.substitution_date,
      timetable_entry_id: input.timetable_entry_id,
      original_staff_id: entry.staff_id || null,
      substitute_staff_id: input.substitute_staff_id,
      reason: input.reason?.trim() || null,
      status: "assigned",
      created_by: actorId || null,
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to assign teacher substitution.");
  return { data: data as TeacherSubstitutionRecord };
}
