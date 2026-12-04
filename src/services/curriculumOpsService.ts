/**
 * Phase 3 Service Layer:
 * Syllabus Setup & Progress Tracking, Lesson Plans, Homework & Submissions, Academic Reports (with ExcelJS export)
 */

import ExcelJS from "exceljs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as defaultSupabase } from "../lib/supabase";
import type { ServiceResult } from "./academicsService";
import { uploadAcademicAttachment, getSignedAcademicUrl } from "./storageService";
import type {
  SyllabusRecord,
  LessonPlanRecord,
  HomeworkRecord,
  HomeworkSubmissionRow,
  AcademicReportBundle,
} from "../types/academics";

function mapDbError(err: any, fallback: string): ServiceResult<never> {
  if (err?.code === "23505") {
    return { error: err.message || "Duplicate record exists.", code: "CONFLICT", statusCode: 409 };
  }
  if (err?.code === "23503") {
    return { error: err.message || "Referenced record not found.", code: "FK_VIOLATION", statusCode: 400 };
  }
  return { error: err?.message || fallback, code: err?.code || "DB_ERROR", statusCode: 500 };
}

// ============================================================================
// 1. SYLLABUS & SECTION PROGRESS TRACKING
// ============================================================================

export async function listSyllabi(
  schoolId: string,
  academicYearId: string,
  sectionId?: string,
  classId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<SyllabusRecord[]>> {
  let q = client
    .from("syllabi")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("created_at", { ascending: true });

  if (classId) q = q.eq("class_id", classId);

  const [sylRes, clsRes, subRes] = await Promise.all([
    q,
    client.from("classes").select("id, name").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    client.from("subjects").select("id, name").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
  ]);

  if (sylRes.error) return mapDbError(sylRes.error, "Failed to load syllabi.");

  const syllabiRows = sylRes.data || [];
  if (syllabiRows.length === 0) return { data: [] };

  const sylIds = syllabiRows.map((s: any) => s.id);
  const { data: unitRows } = await client
    .from("syllabus_units")
    .select("*")
    .eq("school_id", schoolId)
    .in("syllabus_id", sylIds)
    .order("sort_order", { ascending: true });

  const unitIds = (unitRows || []).map((u: any) => u.id);
  const { data: chapterRows } = unitIds.length
    ? await client
        .from("syllabus_chapters")
        .select("*")
        .eq("school_id", schoolId)
        .in("unit_id", unitIds)
        .order("sort_order", { ascending: true })
    : { data: [] as any[] };

  const chapterIds = (chapterRows || []).map((c: any) => c.id);
  const [topicRes, progressRes] = await Promise.all([
    chapterIds.length
      ? client
          .from("syllabus_topics")
          .select("*")
          .eq("school_id", schoolId)
          .in("chapter_id", chapterIds)
          .order("sort_order", { ascending: true })
      : Promise.resolve({ data: [] as any[] }),
    sectionId && chapterIds.length
      ? client
          .from("syllabus_progress")
          .select("*")
          .eq("school_id", schoolId)
          .eq("section_id", sectionId)
          .in("chapter_id", chapterIds)
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const classMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));
  const subMap = new Map<string, string>((subRes.data || []).map((s: any) => [s.id, s.name]));
  const progressMap = new Map<string, any>((progressRes.data || []).map((p: any) => [p.chapter_id, p]));

  const topicsByChapter = new Map<string, any[]>();
  for (const t of topicRes.data || []) {
    const arr = topicsByChapter.get(t.chapter_id) || [];
    arr.push(t);
    topicsByChapter.set(t.chapter_id, arr);
  }

  const chaptersByUnit = new Map<string, any[]>();
  for (const ch of chapterRows || []) {
    const prog = progressMap.get(ch.id) || null;
    const arr = chaptersByUnit.get(ch.unit_id) || [];
    arr.push({
      ...ch,
      topics: topicsByChapter.get(ch.id) || [],
      progress: prog,
    });
    chaptersByUnit.set(ch.unit_id, arr);
  }

  const unitsBySyl = new Map<string, any[]>();
  for (const u of unitRows || []) {
    const arr = unitsBySyl.get(u.syllabus_id) || [];
    arr.push({
      ...u,
      chapters: chaptersByUnit.get(u.id) || [],
    });
    unitsBySyl.set(u.syllabus_id, arr);
  }

  const result: SyllabusRecord[] = syllabiRows.map((s: any) => {
    const units = unitsBySyl.get(s.id) || [];
    const allChapters = units.flatMap((u: any) => u.chapters || []);
    const completed = allChapters.filter((ch: any) => ch.progress?.status === "completed").length;
    const completionPct = allChapters.length > 0 ? Math.round((completed / allChapters.length) * 100) : 0;
    return {
      ...s,
      class_name: classMap.get(s.class_id) || "Class",
      subject_name: subMap.get(s.subject_id) || "Subject",
      units,
      completion_pct: completionPct,
    };
  });

  return { data: result };
}

export async function createSyllabus(
  schoolId: string,
  userId: string | undefined,
  input: { academic_year_id: string; class_id: string; subject_id: string; title: string; description?: string | null },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data, error } = await client
    .from("syllabi")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      class_id: input.class_id,
      subject_id: input.subject_id,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      status: "active",
      created_by: userId || null,
    })
    .select("*")
    .single();
  if (error || !data) return mapDbError(error, "Failed to create syllabus.");
  return { data };
}

export async function createSyllabusUnit(
  schoolId: string,
  input: { syllabus_id: string; title: string; sort_order: number },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data, error } = await client
    .from("syllabus_units")
    .insert({
      school_id: schoolId,
      syllabus_id: input.syllabus_id,
      title: input.title.trim(),
      sort_order: input.sort_order,
    })
    .select("*")
    .single();
  if (error || !data) return mapDbError(error, "Failed to create syllabus unit.");
  return { data };
}

export async function createSyllabusChapter(
  schoolId: string,
  input: { unit_id: string; title: string; target_date?: string | null; planned_periods: number; sort_order: number },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data, error } = await client
    .from("syllabus_chapters")
    .insert({
      school_id: schoolId,
      unit_id: input.unit_id,
      title: input.title.trim(),
      target_date: input.target_date || null,
      planned_periods: input.planned_periods,
      sort_order: input.sort_order,
    })
    .select("*")
    .single();
  if (error || !data) return mapDbError(error, "Failed to create chapter.");
  return { data };
}

export async function createSyllabusTopic(
  schoolId: string,
  input: { chapter_id: string; title: string; description?: string | null; sort_order: number },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data, error } = await client
    .from("syllabus_topics")
    .insert({
      school_id: schoolId,
      chapter_id: input.chapter_id,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      sort_order: input.sort_order,
    })
    .select("*")
    .single();
  if (error || !data) return mapDbError(error, "Failed to create topic.");
  return { data };
}

export async function deleteSyllabusUnit(
  schoolId: string,
  unitId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ deleted: boolean }>> {
  const { error } = await client.from("syllabus_units").delete().eq("school_id", schoolId).eq("id", unitId);
  if (error) return mapDbError(error, "Failed to remove syllabus unit.");
  return { data: { deleted: true } };
}

export async function deleteSyllabusChapter(
  schoolId: string,
  chapterId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ deleted: boolean }>> {
  const { error } = await client.from("syllabus_chapters").delete().eq("school_id", schoolId).eq("id", chapterId);
  if (error) return mapDbError(error, "Failed to remove syllabus chapter.");
  return { data: { deleted: true } };
}

export async function deleteSyllabusTopic(
  schoolId: string,
  topicId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ deleted: boolean }>> {
  const { error } = await client.from("syllabus_topics").delete().eq("school_id", schoolId).eq("id", topicId);
  if (error) return mapDbError(error, "Failed to remove syllabus topic.");
  return { data: { deleted: true } };
}

export async function upsertSyllabusProgress(
  schoolId: string,
  userId: string | undefined,
  input: {
    academic_year_id: string;
    section_id: string;
    chapter_id: string;
    status: "not_started" | "in_progress" | "completed";
    periods_taken: number;
    completed_date?: string | null;
    remarks?: string | null;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const completedDate =
    input.status === "completed" ? input.completed_date || new Date().toISOString().split("T")[0] : null;

  const { data, error } = await client
    .from("syllabus_progress")
    .upsert(
      {
        school_id: schoolId,
        academic_year_id: input.academic_year_id,
        section_id: input.section_id,
        chapter_id: input.chapter_id,
        status: input.status,
        periods_taken: input.periods_taken,
        completed_date: completedDate,
        remarks: input.remarks?.trim() || null,
        updated_by: userId || null,
      },
      { onConflict: "school_id,section_id,chapter_id" }
    )
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to update syllabus progress.");
  return { data };
}

// ============================================================================
// 2. LESSON PLANS & REVIEWS
// ============================================================================

export async function listLessonPlans(
  schoolId: string,
  academicYearId: string,
  filters: { status?: string; sectionId?: string; subjectId?: string; staffId?: string } = {},
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<LessonPlanRecord[]>> {
  let q = client
    .from("lesson_plans")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("teaching_date", { ascending: false });

  if (filters.status) q = q.eq("status", filters.status);
  if (filters.sectionId) q = q.eq("section_id", filters.sectionId);
  if (filters.subjectId) q = q.eq("subject_id", filters.subjectId);
  if (filters.staffId) q = q.eq("staff_id", filters.staffId);

  const [lpRes, secRes, clsRes, subRes, staffRes] = await Promise.all([
    q,
    client.from("sections").select("id, name, class_id").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    client.from("classes").select("id, name").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    client.from("subjects").select("id, name").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    client.from("staff").select("id, first_name, last_name").eq("school_id", schoolId),
  ]);

  if (lpRes.error) return mapDbError(lpRes.error, "Failed to load lesson plans.");

  const plans = lpRes.data || [];
  if (plans.length === 0) return { data: [] };

  const lpIds = plans.map((p: any) => p.id);
  const chapterIds = Array.from(new Set(plans.map((p: any) => p.chapter_id).filter(Boolean)));

  const [topicsRes, attachRes, revRes, chRes] = await Promise.all([
    client.from("lesson_plan_topics").select("lesson_plan_id, topic_id").eq("school_id", schoolId).in("lesson_plan_id", lpIds),
    client.from("lesson_plan_attachments").select("*").eq("school_id", schoolId).in("lesson_plan_id", lpIds),
    client.from("lesson_plan_reviews").select("*").eq("school_id", schoolId).in("lesson_plan_id", lpIds).order("reviewed_at", { ascending: false }),
    chapterIds.length ? client.from("syllabus_chapters").select("id, title").eq("school_id", schoolId).in("id", chapterIds) : Promise.resolve({ data: [] as any[] }),
  ]);

  const clsMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));
  const secMap = new Map<string, any>((secRes.data || []).map((s: any) => [s.id, s]));
  const subMap = new Map<string, string>((subRes.data || []).map((s: any) => [s.id, s.name]));
  const staffMap = new Map<string, string>(
    (staffRes.data || []).map((t: any) => [t.id, [t.first_name, t.last_name].filter(Boolean).join(" ").trim()])
  );
  const chMap = new Map<string, string>((chRes.data || []).map((c: any) => [c.id, c.title]));

  const topicsByLp = new Map<string, string[]>();
  for (const row of topicsRes.data || []) {
    const arr = topicsByLp.get(row.lesson_plan_id) || [];
    arr.push(row.topic_id);
    topicsByLp.set(row.lesson_plan_id, arr);
  }

  const attachByLp = new Map<string, any[]>();
  for (const att of attachRes.data || []) {
    const arr = attachByLp.get(att.lesson_plan_id) || [];
    const signedUrl = await getSignedAcademicUrl(att.storage_path, undefined, 3600, client).catch(() => null);
    arr.push({ ...att, signed_url: signedUrl });
    attachByLp.set(att.lesson_plan_id, arr);
  }

  const revByLp = new Map<string, any[]>();
  for (const r of revRes.data || []) {
    const arr = revByLp.get(r.lesson_plan_id) || [];
    arr.push(r);
    revByLp.set(r.lesson_plan_id, arr);
  }

  return {
    data: plans.map((p: any) => {
      const sec = secMap.get(p.section_id);
      return {
        ...p,
        class_name: sec ? clsMap.get(sec.class_id) || "" : "",
        section_name: sec?.name || "",
        subject_name: subMap.get(p.subject_id) || "",
        teacher_name: p.staff_id ? staffMap.get(p.staff_id) || null : null,
        chapter_title: p.chapter_id ? chMap.get(p.chapter_id) || null : null,
        topic_ids: topicsByLp.get(p.id) || [],
        attachments: attachByLp.get(p.id) || [],
        reviews: revByLp.get(p.id) || [],
      };
    }),
  };
}

export async function createLessonPlan(
  schoolId: string,
  userId: string | undefined,
  input: any,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data, error } = await client
    .from("lesson_plans")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      section_id: input.section_id,
      subject_id: input.subject_id,
      staff_id: input.staff_id || null,
      chapter_id: input.chapter_id || null,
      title: input.title.trim(),
      teaching_date: input.teaching_date,
      objectives: input.objectives || null,
      teaching_method: input.teaching_method || null,
      resources_needed: input.resources_needed || null,
      classroom_activities: input.classroom_activities || null,
      assessment_details: input.assessment_details || null,
      status: input.status || "draft",
      created_by: userId || null,
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to create lesson plan.");

  if (Array.isArray(input.topic_ids) && input.topic_ids.length > 0) {
    await client.from("lesson_plan_topics").insert(
      input.topic_ids.map((topicId: string) => ({
        school_id: schoolId,
        lesson_plan_id: data.id,
        topic_id: topicId,
      }))
    );
  }

  return { data };
}

export async function transitionLessonPlanStatus(
  schoolId: string,
  lessonPlanId: string,
  userId: string | undefined,
  action: "submitted" | "approved" | "rejected" | "delivered" | "completed",
  feedback?: string | null,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data, error } = await client
    .from("lesson_plans")
    .update({ status: action, updated_at: new Date().toISOString() })
    .eq("school_id", schoolId)
    .eq("id", lessonPlanId)
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to update lesson plan status.");

  if (action === "approved" || action === "rejected") {
    await client.from("lesson_plan_reviews").insert({
      school_id: schoolId,
      lesson_plan_id: lessonPlanId,
      reviewer_id: userId || null,
      decision: action,
      feedback: feedback || null,
    });
  }

  return { data };
}

export async function attachFileToLessonPlan(
  schoolId: string,
  lessonPlanId: string,
  userId: string | undefined,
  file: { fileName: string; mimeType: string; base64Content: string },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const up = await uploadAcademicAttachment({
    schoolId,
    userId,
    folder: "lesson-plans",
    fileName: file.fileName,
    mimeType: file.mimeType,
    base64Content: file.base64Content,
    client,
  });
  if (up.error || !up.data) return { error: up.error || "Upload failed", statusCode: up.statusCode || 500 };

  const { data, error } = await client
    .from("lesson_plan_attachments")
    .insert({
      school_id: schoolId,
      lesson_plan_id: lessonPlanId,
      file_object_id: up.data.id,
      file_name: up.data.file_name,
      storage_path: up.data.object_key,
      mime_type: up.data.mime_type,
      file_size_bytes: up.data.file_size_bytes,
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to attach file to lesson plan.");
  return { data: { ...data, signed_url: up.data.signed_url } };
}

// ============================================================================
// 3. HOMEWORK & SUBMISSIONS
// ============================================================================

export async function listHomework(
  schoolId: string,
  academicYearId: string,
  filters: { status?: string; sectionId?: string; subjectId?: string } = {},
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<HomeworkRecord[]>> {
  let q = client
    .from("homework_assignments")
    .select("*")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .order("due_date", { ascending: false });

  if (filters.status) q = q.eq("status", filters.status);
  if (filters.subjectId) q = q.eq("subject_id", filters.subjectId);

  const [hwRes, subRes, staffRes, clsRes, secRes] = await Promise.all([
    q,
    client.from("subjects").select("id, name").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    client.from("staff").select("id, first_name, last_name").eq("school_id", schoolId),
    client.from("classes").select("id, name").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    client.from("sections").select("id, name").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
  ]);

  if (hwRes.error) return mapDbError(hwRes.error, "Failed to load homework.");
  const rows = hwRes.data || [];
  if (rows.length === 0) return { data: [] };

  const hwIds = rows.map((r: any) => r.id);
  const [targetsRes, attachRes, subsRes] = await Promise.all([
    client.from("homework_targets").select("*").eq("school_id", schoolId).in("homework_id", hwIds),
    client.from("homework_attachments").select("*").eq("school_id", schoolId).in("homework_id", hwIds),
    client.from("homework_submissions").select("homework_id, status").eq("school_id", schoolId).in("homework_id", hwIds),
  ]);

  const clsMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));
  const secMap = new Map<string, string>((secRes.data || []).map((s: any) => [s.id, s.name]));
  const subMap = new Map<string, string>((subRes.data || []).map((s: any) => [s.id, s.name]));
  const staffMap = new Map<string, string>(
    (staffRes.data || []).map((t: any) => [t.id, [t.first_name, t.last_name].filter(Boolean).join(" ").trim()])
  );

  const targetsByHw = new Map<string, any[]>();
  for (const t of targetsRes.data || []) {
    const arr = targetsByHw.get(t.homework_id) || [];
    arr.push({
      ...t,
      class_name: clsMap.get(t.class_id) || "",
      section_name: secMap.get(t.section_id) || "",
    });
    targetsByHw.set(t.homework_id, arr);
  }

  const attachByHw = new Map<string, any[]>();
  for (const a of attachRes.data || []) {
    const arr = attachByHw.get(a.homework_id) || [];
    const signedUrl = await getSignedAcademicUrl(a.storage_path, undefined, 3600, client).catch(() => null);
    arr.push({ ...a, signed_url: signedUrl });
    attachByHw.set(a.homework_id, arr);
  }

  const subsByHw = new Map<string, any[]>();
  for (const s of subsRes.data || []) {
    const arr = subsByHw.get(s.homework_id) || [];
    arr.push(s);
    subsByHw.set(s.homework_id, arr);
  }

  let mapped: HomeworkRecord[] = rows.map((h: any) => {
    const targets = targetsByHw.get(h.id) || [];
    const subs = subsByHw.get(h.id) || [];
    const submitted = subs.filter((x: any) => ["submitted", "late", "reviewed"].includes(x.status)).length;
    const reviewed = subs.filter((x: any) => x.status === "reviewed").length;
    return {
      ...h,
      subject_name: subMap.get(h.subject_id) || "",
      teacher_name: h.staff_id ? staffMap.get(h.staff_id) || null : null,
      targets,
      attachments: attachByHw.get(h.id) || [],
      submission_summary: {
        total_students: subs.length,
        submitted_count: submitted,
        reviewed_count: reviewed,
        pending_count: Math.max(0, subs.length - submitted),
      },
    };
  });

  if (filters.sectionId) {
    mapped = mapped.filter((m) => m.targets.some((t) => t.section_id === filters.sectionId));
  }

  return { data: mapped };
}

export async function createHomework(
  schoolId: string,
  userId: string | undefined,
  input: any,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data, error } = await client
    .from("homework_assignments")
    .insert({
      school_id: schoolId,
      academic_year_id: input.academic_year_id,
      subject_id: input.subject_id,
      staff_id: input.staff_id || null,
      title: input.title.trim(),
      instructions: input.instructions.trim(),
      assignment_date: input.assignment_date,
      due_date: input.due_date,
      submission_mode: input.submission_mode || "offline",
      max_marks: input.max_marks ?? null,
      status: input.status || "published",
      created_by: userId || null,
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to create homework assignment.");

  const targetRows = input.targets.map((t: any) => ({
    school_id: schoolId,
    homework_id: data.id,
    class_id: t.class_id,
    section_id: t.section_id,
  }));
  const { error: tErr } = await client.from("homework_targets").insert(targetRows);
  if (tErr) return mapDbError(tErr, "Failed to bind homework target sections.");

  return { data };
}

export async function updateHomeworkStatus(
  schoolId: string,
  homeworkId: string,
  status: "draft" | "published" | "closed" | "archived",
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data, error } = await client
    .from("homework_assignments")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("school_id", schoolId)
    .eq("id", homeworkId)
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to update homework status.");
  return { data };
}

export async function attachFileToHomework(
  schoolId: string,
  homeworkId: string,
  userId: string | undefined,
  file: { fileName: string; mimeType: string; base64Content: string },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const up = await uploadAcademicAttachment({
    schoolId,
    userId,
    folder: "homework",
    fileName: file.fileName,
    mimeType: file.mimeType,
    base64Content: file.base64Content,
    client,
  });
  if (up.error || !up.data) return { error: up.error || "Upload failed", statusCode: up.statusCode || 500 };

  const { data, error } = await client
    .from("homework_attachments")
    .insert({
      school_id: schoolId,
      homework_id: homeworkId,
      file_object_id: up.data.id,
      file_name: up.data.file_name,
      storage_path: up.data.object_key,
      mime_type: up.data.mime_type,
      file_size_bytes: up.data.file_size_bytes,
    })
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to attach file to homework.");
  return { data: { ...data, signed_url: up.data.signed_url } };
}

export async function getHomeworkSubmissionsRoster(
  schoolId: string,
  homeworkId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<HomeworkSubmissionRow[]>> {
  const [{ data: hw }, { data: targets }, { data: existingSubs }] = await Promise.all([
    client.from("homework_assignments").select("id, academic_year_id").eq("school_id", schoolId).eq("id", homeworkId).single(),
    client.from("homework_targets").select("section_id").eq("school_id", schoolId).eq("homework_id", homeworkId),
    client.from("homework_submissions").select("*").eq("school_id", schoolId).eq("homework_id", homeworkId),
  ]);

  if (!hw) return { error: "Homework not found.", statusCode: 404 };
  const sectionIds = (targets || []).map((t: any) => t.section_id);
  if (sectionIds.length === 0) return { data: [] };

  const { data: enrollments, error: enrErr } = await client
    .from("student_enrollments")
    .select("id, student_id, roll_no, students(id, admission_no, first_name, middle_name, last_name)")
    .eq("school_id", schoolId)
    .eq("academic_year_id", hw.academic_year_id)
    .in("section_id", sectionIds)
    .eq("status", "enrolled")
    .order("roll_no", { ascending: true });

  if (enrErr) return mapDbError(enrErr, "Failed to fetch enrolled students for homework.");

  const subByStudent = new Map<string, any>((existingSubs || []).map((s: any) => [s.student_id, s]));

  const roster: HomeworkSubmissionRow[] = (enrollments || []).map((enr: any) => {
    const st = Array.isArray(enr.students) ? enr.students[0] : enr.students;
    const sub = subByStudent.get(enr.student_id);
    const fullName = st
      ? [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" ").trim()
      : "Student";
    return {
      student_id: enr.student_id,
      student_enrollment_id: enr.id,
      full_name: fullName,
      admission_no: st?.admission_no || "",
      roll_no: enr.roll_no,
      status: sub?.status || "pending",
      submitted_at: sub?.submitted_at || null,
      marks_obtained: sub?.marks_obtained ?? null,
      feedback: sub?.feedback || null,
    };
  });

  return { data: roster };
}

export async function saveHomeworkSubmissions(
  schoolId: string,
  userId: string | undefined,
  input: {
    homework_id: string;
    entries: Array<{
      student_id: string;
      student_enrollment_id: string;
      status: "pending" | "submitted" | "late" | "reviewed" | "exempted";
      marks_obtained?: number | null;
      feedback?: string | null;
    }>;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ updated: number }>> {
  const now = new Date().toISOString();
  const payload = input.entries.map((e) => ({
    school_id: schoolId,
    homework_id: input.homework_id,
    student_id: e.student_id,
    student_enrollment_id: e.student_enrollment_id,
    status: e.status,
    submitted_at: ["submitted", "late", "reviewed"].includes(e.status) ? now : null,
    marks_obtained: e.marks_obtained ?? null,
    feedback: e.feedback || null,
    reviewed_by: e.status === "reviewed" ? userId || null : null,
    reviewed_at: e.status === "reviewed" ? now : null,
    updated_at: now,
  }));

  const { error } = await client
    .from("homework_submissions")
    .upsert(payload, { onConflict: "school_id,homework_id,student_id" });

  if (error) return mapDbError(error, "Failed to update homework submissions.");
  return { data: { updated: payload.length } };
}

// ============================================================================
// 4. ACADEMIC REPORTS & EXCEL EXPORT
// ============================================================================

export async function getAcademicReports(
  schoolId: string,
  academicYearId: string,
  filters: {
    classId?: string;
    sectionId?: string;
    subjectId?: string;
    staffId?: string;
    fromDate?: string;
    toDate?: string;
  } = {},
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<AcademicReportBundle>> {
  let lpQ = client
    .from("lesson_plans")
    .select("staff_id, status, section_id, subject_id, teaching_date")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId);
  if (filters.fromDate) lpQ = lpQ.gte("teaching_date", filters.fromDate);
  if (filters.toDate) lpQ = lpQ.lte("teaching_date", filters.toDate);

  let hwQ = client
    .from("homework_assignments")
    .select("id, title, subject_id, due_date, status")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId);
  if (filters.fromDate) hwQ = hwQ.gte("due_date", filters.fromDate);
  if (filters.toDate) hwQ = hwQ.lte("due_date", filters.toDate);

  const [
    clsRes,
    secRes,
    enrRes,
    ctRes,
    staffRes,
    tsaRes,
    ttRes,
    sylRes,
    unitRes,
    chRes,
    progRes,
    lpRes,
    hwRes,
    subRes,
    csRes,
    promoRes,
    yearsRes,
  ] = await Promise.all([
    client.from("classes").select("id, name, sort_order").eq("school_id", schoolId).eq("academic_year_id", academicYearId).eq("status", "active").order("sort_order", { ascending: true }),
    client.from("sections").select("id, class_id, name, capacity").eq("school_id", schoolId).eq("academic_year_id", academicYearId).eq("status", "active"),
    client.from("student_enrollments").select("section_id").eq("school_id", schoolId).eq("academic_year_id", academicYearId).eq("status", "enrolled"),
    client.from("class_teacher_assignments").select("section_id, staff_id").eq("school_id", schoolId).eq("academic_year_id", academicYearId).eq("status", "active"),
    client.from("staff").select("id, employee_code, first_name, last_name").eq("school_id", schoolId),
    client.from("teacher_subject_assignments").select("staff_id, section_id, subject_id, periods_per_week").eq("school_id", schoolId).eq("academic_year_id", academicYearId).eq("status", "active"),
    client.from("timetable_versions").select("id").eq("school_id", schoolId).eq("academic_year_id", academicYearId).eq("status", "published").maybeSingle(),
    client.from("syllabi").select("id, class_id, subject_id").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    client.from("syllabus_units").select("id, syllabus_id").eq("school_id", schoolId),
    client.from("syllabus_chapters").select("id, unit_id").eq("school_id", schoolId),
    client.from("syllabus_progress").select("section_id, chapter_id, status").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    lpQ,
    hwQ,
    client.from("subjects").select("id, name, subject_type").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    client.from("class_subjects").select("class_id, subject_id, category, periods_per_week").eq("school_id", schoolId).eq("academic_year_id", academicYearId),
    client.from("promotion_batches").select("*").eq("school_id", schoolId).eq("from_year_id", academicYearId).order("created_at", { ascending: false }),
    client.from("academic_years").select("id, label").eq("school_id", schoolId),
  ]);

  const clsMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));
  const subMap = new Map<string, string>((subRes.data || []).map((s: any) => [s.id, s.name]));
  const subTypeMap = new Map<string, string>((subRes.data || []).map((s: any) => [s.id, s.subject_type]));
  const secMetaMap = new Map<string, any>((secRes.data || []).map((s: any) => [s.id, s]));
  const yearMap = new Map<string, string>((yearsRes.data || []).map((y: any) => [y.id, y.label]));
  const staffMap = new Map<string, { name: string; code: string }>(
    (staffRes.data || []).map((t: any) => [
      t.id,
      {
        name: [t.first_name, t.last_name].filter(Boolean).join(" ").trim(),
        code: t.employee_code || "",
      },
    ])
  );

  const enrCountBySec = new Map<string, number>();
  for (const e of enrRes.data || []) {
    if (e.section_id) enrCountBySec.set(e.section_id, (enrCountBySec.get(e.section_id) || 0) + 1);
  }
  const ctBySec = new Map<string, string>(
    (ctRes.data || []).map((c: any) => [c.section_id, staffMap.get(c.staff_id)?.name || "Unassigned"])
  );

  // Class strength
  const classStrength = (secRes.data || [])
    .filter((sec: any) => (!filters.classId || sec.class_id === filters.classId) && (!filters.sectionId || sec.id === filters.sectionId))
    .map((sec: any) => {
      const enrolled = enrCountBySec.get(sec.id) || 0;
      const cap = sec.capacity || 40;
      return {
        class_name: clsMap.get(sec.class_id) || "Class",
        section_name: sec.name,
        capacity: cap,
        enrolled_students: enrolled,
        occupancy_pct: cap > 0 ? Math.round((enrolled / cap) * 100) : 0,
        class_teacher: ctBySec.get(sec.id) || "Unassigned",
      };
    });

  // Teacher workload (prefer published timetable entry count if available, else sum assigned periods)
  let ttEntries: any[] = [];
  if (ttRes.data?.id) {
    const { data: rows } = await client
      .from("timetable_entries")
      .select("staff_id, subject_id")
      .eq("school_id", schoolId)
      .eq("version_id", ttRes.data.id);
    ttEntries = rows || [];
  }

  const workloadMap = new Map<string, { subjects: Set<string>; periods: number }>();
  for (const a of tsaRes.data || []) {
    if (!a.staff_id) continue;
    if (filters.staffId && a.staff_id !== filters.staffId) continue;
    const entry = workloadMap.get(a.staff_id) || { subjects: new Set<string>(), periods: 0 };
    entry.subjects.add(a.subject_id);
    if (ttEntries.length === 0) entry.periods += a.periods_per_week || 0;
    workloadMap.set(a.staff_id, entry);
  }
  for (const e of ttEntries) {
    if (!e.staff_id) continue;
    if (filters.staffId && e.staff_id !== filters.staffId) continue;
    const entry = workloadMap.get(e.staff_id) || { subjects: new Set<string>(), periods: 0 };
    entry.subjects.add(e.subject_id);
    entry.periods += 1;
    workloadMap.set(e.staff_id, entry);
  }

  const teacherWorkload = Array.from(workloadMap.entries()).map(([staffId, info]) => ({
    staff_id: staffId,
    teacher_name: staffMap.get(staffId)?.name || "Staff",
    employee_code: staffMap.get(staffId)?.code || "",
    assigned_subjects: info.subjects.size,
    weekly_periods: info.periods,
  }));

  // Syllabus summary per section + subject
  const unitToSyl = new Map<string, string>((unitRes.data || []).map((u: any) => [u.id, u.syllabus_id]));
  const chaptersBySyl = new Map<string, string[]>();
  for (const ch of chRes.data || []) {
    const sId = unitToSyl.get(ch.unit_id);
    if (!sId) continue;
    const arr = chaptersBySyl.get(sId) || [];
    arr.push(ch.id);
    chaptersBySyl.set(sId, arr);
  }
  const progKeyMap = new Map<string, string>((progRes.data || []).map((p: any) => [`${p.section_id}__${p.chapter_id}`, p.status]));

  const syllabusSummary: AcademicReportBundle["syllabusSummary"] = [];
  for (const syl of sylRes.data || []) {
    if (filters.classId && syl.class_id !== filters.classId) continue;
    if (filters.subjectId && syl.subject_id !== filters.subjectId) continue;
    const chIds = chaptersBySyl.get(syl.id) || [];
    const matchingSecs = (secRes.data || []).filter((s: any) => s.class_id === syl.class_id && (!filters.sectionId || s.id === filters.sectionId));
    for (const sec of matchingSecs) {
      let comp = 0;
      let inProg = 0;
      for (const chId of chIds) {
        const st = progKeyMap.get(`${sec.id}__${chId}`);
        if (st === "completed") comp++;
        else if (st === "in_progress") inProg++;
      }
      syllabusSummary.push({
        class_name: clsMap.get(syl.class_id) || "Class",
        section_name: sec.name,
        subject_name: subMap.get(syl.subject_id) || "Subject",
        total_chapters: chIds.length,
        completed_chapters: comp,
        in_progress_chapters: inProg,
        completion_pct: chIds.length > 0 ? Math.round((comp / chIds.length) * 100) : 0,
      });
    }
  }

  // Lesson Plan Summary
  const lpByStaff = new Map<string, { total: number; done: number; pending: number }>();
  for (const lp of lpRes.data || []) {
    if (filters.sectionId && lp.section_id !== filters.sectionId) continue;
    if (filters.subjectId && lp.subject_id !== filters.subjectId) continue;
    const key = lp.staff_id || "unassigned";
    const cur = lpByStaff.get(key) || { total: 0, done: 0, pending: 0 };
    cur.total++;
    if (["approved", "delivered", "completed"].includes(lp.status)) cur.done++;
    if (lp.status === "submitted") cur.pending++;
    lpByStaff.set(key, cur);
  }
  const lessonPlanSummary = Array.from(lpByStaff.entries()).map(([staffId, stat]) => ({
    teacher_name: staffId === "unassigned" ? "Unassigned" : staffMap.get(staffId)?.name || "Teacher",
    total_plans: stat.total,
    approved_or_completed: stat.done,
    pending_approval: stat.pending,
  }));

  // Homework Summary
  const hwIds = (hwRes.data || []).map((h: any) => h.id);
  const { data: allHwSubs } = hwIds.length
    ? await client.from("homework_submissions").select("homework_id, status").eq("school_id", schoolId).in("homework_id", hwIds)
    : { data: [] as any[] };
  const hwSubMap = new Map<string, any[]>();
  for (const s of allHwSubs || []) {
    const arr = hwSubMap.get(s.homework_id) || [];
    arr.push(s);
    hwSubMap.set(s.homework_id, arr);
  }

  const homeworkSummary = (hwRes.data || [])
    .filter((h: any) => !filters.subjectId || h.subject_id === filters.subjectId)
    .map((h: any) => {
      const subs = hwSubMap.get(h.id) || [];
      const submittedCount = subs.filter((x: any) => ["submitted", "late", "reviewed"].includes(x.status)).length;
      return {
        title: h.title,
        subject_name: subMap.get(h.subject_id) || "Subject",
        due_date: h.due_date,
        status: h.status,
        submitted_count: submittedCount,
        total_target_students: subs.length,
      };
    });

  // Subject Allocation Report (teacher_subject_assignments + class_subjects category)
  const csCategoryMap = new Map<string, string>(
    (csRes.data || []).map((c: any) => [`${c.class_id}__${c.subject_id}`, c.category])
  );
  const subjectAllocation = (tsaRes.data || [])
    .filter((a: any) => {
      const sec = secMetaMap.get(a.section_id);
      if (filters.classId && sec?.class_id !== filters.classId) return false;
      if (filters.sectionId && a.section_id !== filters.sectionId) return false;
      if (filters.subjectId && a.subject_id !== filters.subjectId) return false;
      if (filters.staffId && a.staff_id !== filters.staffId) return false;
      return true;
    })
    .map((a: any) => {
      const sec = secMetaMap.get(a.section_id);
      const classId = sec?.class_id || "";
      return {
        class_name: clsMap.get(classId) || "Class",
        section_name: sec?.name || "Section",
        subject_name: subMap.get(a.subject_id) || "Subject",
        category: csCategoryMap.get(`${classId}__${a.subject_id}`) || subTypeMap.get(a.subject_id) || "compulsory",
        teacher_name: staffMap.get(a.staff_id)?.name || "Unassigned",
        periods_per_week: a.periods_per_week || 0,
      };
    });

  // Promotion Summary Report
  const promotionSummary = (promoRes.data || []).map((b: any) => ({
    batch_id: b.id,
    from_year_label: yearMap.get(b.from_year_id) || "",
    to_year_label: yearMap.get(b.to_year_id) || "",
    promoted: Number(b.summary?.promoted || 0),
    retained: Number(b.summary?.retained || 0),
    graduated: Number(b.summary?.graduated || 0),
    held: Number(b.summary?.held || 0),
    created_at: String(b.created_at || "").split("T")[0],
  }));

  return {
    data: {
      classStrength,
      teacherWorkload,
      syllabusSummary,
      lessonPlanSummary,
      homeworkSummary,
      subjectAllocation,
      promotionSummary,
    },
  };
}

export async function exportAcademicReportWorkbook(bundle: AcademicReportBundle): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "MyZkool ERP";
  wb.created = new Date();

  const addSheet = (name: string, columns: Array<{ header: string; key: string; width: number }>, rows: any[]) => {
    const ws = wb.addWorksheet(name);
    ws.columns = columns;
    ws.getRow(1).font = { bold: true };
    for (const r of rows) ws.addRow(r);
  };

  addSheet(
    "Class Strength",
    [
      { header: "Class", key: "class_name", width: 18 },
      { header: "Section", key: "section_name", width: 14 },
      { header: "Enrolled", key: "enrolled_students", width: 12 },
      { header: "Capacity", key: "capacity", width: 12 },
      { header: "Occupancy %", key: "occupancy_pct", width: 14 },
      { header: "Class Teacher", key: "class_teacher", width: 24 },
    ],
    bundle.classStrength
  );

  addSheet(
    "Teacher Workload",
    [
      { header: "Employee Code", key: "employee_code", width: 16 },
      { header: "Teacher", key: "teacher_name", width: 26 },
      { header: "Assigned Subjects", key: "assigned_subjects", width: 18 },
      { header: "Weekly Periods", key: "weekly_periods", width: 16 },
    ],
    bundle.teacherWorkload
  );

  addSheet(
    "Syllabus Progress",
    [
      { header: "Class", key: "class_name", width: 16 },
      { header: "Section", key: "section_name", width: 12 },
      { header: "Subject", key: "subject_name", width: 22 },
      { header: "Total Chapters", key: "total_chapters", width: 15 },
      { header: "Completed", key: "completed_chapters", width: 13 },
      { header: "In Progress", key: "in_progress_chapters", width: 13 },
      { header: "Completion %", key: "completion_pct", width: 14 },
    ],
    bundle.syllabusSummary
  );

  addSheet(
    "Lesson Plans",
    [
      { header: "Teacher", key: "teacher_name", width: 26 },
      { header: "Total Plans", key: "total_plans", width: 14 },
      { header: "Approved / Completed", key: "approved_or_completed", width: 22 },
      { header: "Pending Approval", key: "pending_approval", width: 18 },
    ],
    bundle.lessonPlanSummary
  );

  addSheet(
    "Homework Summary",
    [
      { header: "Title", key: "title", width: 28 },
      { header: "Subject", key: "subject_name", width: 20 },
      { header: "Due Date", key: "due_date", width: 14 },
      { header: "Status", key: "status", width: 12 },
      { header: "Submitted", key: "submitted_count", width: 12 },
      { header: "Tracked Rows", key: "total_target_students", width: 14 },
    ],
    bundle.homeworkSummary
  );

  addSheet(
    "Subject Allocation",
    [
      { header: "Class", key: "class_name", width: 16 },
      { header: "Section", key: "section_name", width: 12 },
      { header: "Subject", key: "subject_name", width: 22 },
      { header: "Category", key: "category", width: 16 },
      { header: "Teacher", key: "teacher_name", width: 24 },
      { header: "Periods/Week", key: "periods_per_week", width: 14 },
    ],
    bundle.subjectAllocation
  );

  addSheet(
    "Promotion Summary",
    [
      { header: "From Session", key: "from_year_label", width: 16 },
      { header: "To Session", key: "to_year_label", width: 16 },
      { header: "Promoted", key: "promoted", width: 12 },
      { header: "Retained", key: "retained", width: 12 },
      { header: "Graduated", key: "graduated", width: 12 },
      { header: "Held", key: "held", width: 12 },
      { header: "Date", key: "created_at", width: 14 },
    ],
    bundle.promotionSummary
  );

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}
