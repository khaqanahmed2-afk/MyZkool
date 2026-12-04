/**
 * Phase 5 Service Layer: Assessment Engine
 * Grading Schemes, Passing Rules, Weightage Rules, Marks Entry & Approval/Locking,
 * Excel Template Import/Export, Result Computation, Versioning & Publication
 */

import ExcelJS from "exceljs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as defaultSupabase } from "../lib/supabase";
import { computeStudentExamResult, type PureBoundary } from "../../packages/shared/src/schemas/assessmentEngine";
import type { ServiceResult } from "./academicsService";
import type {
  GradingSchemeRecord,
  ExamPassingRuleRecord,
  MarksGridBundle,
  ExamResultRunRecord,
  ExamResultRowRecord,
  ExamOverviewData,
} from "../types/examinations";

function mapDbError(err: any, fallback: string): ServiceResult<never> {
  if (err?.code === "23505") {
    return { error: err.message || "Duplicate record exists.", code: "CONFLICT", statusCode: 409 };
  }
  return { error: err?.message || fallback, code: err?.code || "DB_ERROR", statusCode: 500 };
}

// ============================================================================
// 1. LIVE EXAMINATION OVERVIEW (/admin/examinations)
// ============================================================================

export async function getExamOverview(
  schoolId: string,
  academicYearId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamOverviewData>> {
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
        metrics: { totalExams: 0, upcomingExams: 0, marksEntryPending: 0, publishedResults: 0 },
        recentExams: [],
        warnings: [
          {
            code: "NO_ACADEMIC_SESSION",
            title: "No Academic Session Configured",
            description: "Set up an academic session first before creating examinations.",
            href: "/admin/academics/sessions",
          },
        ],
      },
    };
  }

  const todayIso = new Date().toISOString().split("T")[0];
  const [exRes, typesRes, subjectsRes, batchesRes, runsRes] = await Promise.all([
    client
      .from("exams")
      .select("*")
      .eq("school_id", schoolId)
      .eq("academic_year_id", sessionRow.id)
      .order("created_at", { ascending: false }),
    client.from("exam_types").select("id, name").eq("school_id", schoolId),
    client.from("exam_subjects").select("id, exam_id").eq("school_id", schoolId),
    client.from("marks_entry_batches").select("id, exam_id, status").eq("school_id", schoolId),
    client.from("exam_result_runs").select("id, exam_id, status").eq("school_id", schoolId).eq("status", "published"),
  ]);

  const exams = exRes.data || [];
  const examIds = new Set(exams.map((e: any) => e.id));
  const typeMap = new Map<string, string>((typesRes.data || []).map((t: any) => [t.id, t.name]));

  const upcomingExams = exams.filter(
    (e: any) => e.status !== "archived" && e.start_date && e.start_date >= todayIso
  ).length;

  const configuredCount = (subjectsRes.data || []).filter((s: any) => examIds.has(s.exam_id)).length;
  const completedBatches = (batchesRes.data || []).filter(
    (b: any) => examIds.has(b.exam_id) && ["submitted", "approved", "locked"].includes(b.status)
  ).length;
  const marksEntryPending = Math.max(0, configuredCount - completedBatches);

  const publishedExamIds = new Set(
    (runsRes.data || []).filter((r: any) => examIds.has(r.exam_id)).map((r: any) => r.exam_id)
  );
  const publishedResults = Math.max(
    publishedExamIds.size,
    exams.filter((e: any) => e.status === "published").length
  );

  const warnings: ExamOverviewData["warnings"] = [];
  if (exams.length === 0) {
    warnings.push({
      code: "NO_EXAMS",
      title: "No Examinations Created",
      description: "Configure exam types and create your first examination in Exam Setup.",
      href: "/admin/examinations/setup",
    });
  } else if (marksEntryPending > 0) {
    warnings.push({
      code: "MARKS_PENDING",
      title: "Marks Entry Pending",
      description: `${marksEntryPending} exam subject mark batches are still pending submission or approval.`,
      href: "/admin/examinations/marks-entry",
    });
  }

  return {
    data: {
      metrics: {
        totalExams: exams.length,
        upcomingExams,
        marksEntryPending,
        publishedResults,
      },
      recentExams: exams.slice(0, 6).map((e: any) => ({
        ...e,
        exam_type_name: typeMap.get(e.exam_type_id) || "Exam",
      })),
      warnings,
    },
  };
}

// ============================================================================
// 2. GRADING SCHEMES, PASSING RULES & WEIGHTAGE
// ============================================================================

export async function listGradingSchemes(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<GradingSchemeRecord[]>> {
  const { data: schemes, error } = await client
    .from("grading_schemes")
    .select("*")
    .eq("school_id", schoolId)
    .eq("status", "active")
    .order("is_default", { ascending: false })
    .order("name", { ascending: true });

  if (error) return mapDbError(error, "Failed to load grading schemes.");
  if (!schemes || schemes.length === 0) return { data: [] };

  const ids = schemes.map((s: any) => s.id);
  const { data: bounds } = await client
    .from("grade_boundaries")
    .select("*")
    .eq("school_id", schoolId)
    .in("grading_scheme_id", ids)
    .order("sort_order", { ascending: true });

  const bMap = new Map<string, any[]>();
  for (const b of bounds || []) {
    const arr = bMap.get(b.grading_scheme_id) || [];
    arr.push(b);
    bMap.set(b.grading_scheme_id, arr);
  }

  return {
    data: schemes.map((s: any) => ({
      ...s,
      boundaries: bMap.get(s.id) || [],
    })),
  };
}

export async function createGradingScheme(
  schoolId: string,
  input: {
    name: string;
    scheme_type: "percentage" | "gpa" | "marks_band";
    description?: string | null;
    is_default: boolean;
    boundaries: Array<{
      grade_label: string;
      min_percentage: number;
      max_percentage: number;
      grade_point?: number | null;
      remarks?: string | null;
    }>;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<GradingSchemeRecord>> {
  if (input.is_default) {
    await client.from("grading_schemes").update({ is_default: false }).eq("school_id", schoolId);
  }

  const { data: scheme, error } = await client
    .from("grading_schemes")
    .insert({
      school_id: schoolId,
      name: input.name.trim(),
      scheme_type: input.scheme_type,
      description: input.description?.trim() || null,
      is_default: input.is_default,
      status: "active",
    })
    .select("*")
    .single();

  if (error || !scheme) return mapDbError(error, "Failed to create grading scheme.");

  const sortedBounds = [...input.boundaries].sort((a, b) => b.min_percentage - a.min_percentage);
  const { data: bounds, error: bErr } = await client
    .from("grade_boundaries")
    .insert(
      sortedBounds.map((b, idx) => ({
        school_id: schoolId,
        grading_scheme_id: scheme.id,
        grade_label: b.grade_label.trim(),
        min_percentage: b.min_percentage,
        max_percentage: b.max_percentage,
        grade_point: b.grade_point ?? null,
        remarks: b.remarks?.trim() || null,
        sort_order: idx + 1,
      }))
    )
    .select("*");

  if (bErr) return mapDbError(bErr, "Failed to save grade boundaries.");
  return { data: { ...(scheme as any), boundaries: bounds || [] } };
}

export async function listPassingRules(
  schoolId: string,
  examId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamPassingRuleRecord[]>> {
  const { data, error } = await client
    .from("exam_passing_rules")
    .select("*")
    .eq("school_id", schoolId)
    .eq("exam_id", examId);
  if (error) return mapDbError(error, "Failed to load passing rules.");
  return { data: (data || []) as ExamPassingRuleRecord[] };
}

export async function upsertPassingRule(
  schoolId: string,
  input: any,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamPassingRuleRecord>> {
  const { data, error } = await client
    .from("exam_passing_rules")
    .upsert(
      {
        school_id: schoolId,
        exam_id: input.exam_id,
        class_id: input.class_id,
        grading_scheme_id: input.grading_scheme_id || null,
        min_overall_percentage: input.min_overall_percentage,
        require_subject_pass: input.require_subject_pass,
        require_component_pass: input.require_component_pass,
        max_compartment_subjects: input.max_compartment_subjects,
        grace_marks_limit: input.grace_marks_limit,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "school_id,exam_id,class_id" }
    )
    .select("*")
    .single();
  if (error || !data) return mapDbError(error, "Failed to save passing rule.");
  return { data: data as ExamPassingRuleRecord };
}

export async function listWeightageRules(
  schoolId: string,
  academicYearId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any[]>> {
  const { data, error } = await client
    .from("result_weightage_rules")
    .select("*, exams(name)")
    .eq("school_id", schoolId)
    .eq("academic_year_id", academicYearId)
    .eq("is_active", true);
  if (error) return mapDbError(error, "Failed to load weightage rules.");
  return { data: data || [] };
}

export async function saveWeightageRules(
  schoolId: string,
  input: { academic_year_id: string; term_id?: string | null; rule_group_name: string; items: Array<{ exam_id: string; weightage_pct: number }> },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any[]>> {
  await client
    .from("result_weightage_rules")
    .delete()
    .eq("school_id", schoolId)
    .eq("academic_year_id", input.academic_year_id)
    .eq("rule_group_name", input.rule_group_name.trim());

  const { data, error } = await client
    .from("result_weightage_rules")
    .insert(
      input.items.map((item) => ({
        school_id: schoolId,
        academic_year_id: input.academic_year_id,
        term_id: input.term_id || null,
        rule_group_name: input.rule_group_name.trim(),
        exam_id: item.exam_id,
        weightage_pct: item.weightage_pct,
        is_active: true,
      }))
    )
    .select("*");

  if (error) return mapDbError(error, "Failed to save weightage rules.");
  return { data: data || [] };
}

// ============================================================================
// 3. MARKS ENTRY, EXCEL IMPORT/EXPORT & APPROVAL WORKFLOW
// ============================================================================

async function resolveSubjectMaxMarks(
  schoolId: string,
  examId: string,
  classId: string,
  subjectId: string,
  componentId: string | null | undefined,
  client: SupabaseClient
): Promise<{ max_marks: number; passing_marks: number } | null> {
  const { data: es } = await client
    .from("exam_subjects")
    .select("id, max_marks, passing_marks")
    .eq("school_id", schoolId)
    .eq("exam_id", examId)
    .eq("class_id", classId)
    .eq("subject_id", subjectId)
    .maybeSingle();

  if (!es) return null;

  if (componentId) {
    const { data: comp } = await client
      .from("exam_assessment_components")
      .select("max_marks, passing_marks")
      .eq("school_id", schoolId)
      .eq("exam_subject_id", es.id)
      .eq("id", componentId)
      .maybeSingle();
    if (!comp) return null;
    return { max_marks: Number(comp.max_marks), passing_marks: Number(comp.passing_marks) };
  }

  return { max_marks: Number(es.max_marks), passing_marks: Number(es.passing_marks) };
}

export async function getMarksGrid(
  schoolId: string,
  examId: string,
  classId: string,
  sectionId: string | null | undefined,
  subjectId: string,
  componentId: string | null | undefined,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<MarksGridBundle>> {
  const marksSpec = await resolveSubjectMaxMarks(schoolId, examId, classId, subjectId, componentId, client);
  if (!marksSpec) {
    return { error: "Selected subject/component is not configured in Exam Setup for this class.", statusCode: 400 };
  }

  let partQ = client
    .from("exam_participants")
    .select("student_id, section_id, eligibility_status, students(admission_no, first_name, middle_name, last_name)")
    .eq("school_id", schoolId)
    .eq("exam_id", examId)
    .eq("class_id", classId);
  if (sectionId) partQ = partQ.eq("section_id", sectionId);

  let batchQ = client
    .from("marks_entry_batches")
    .select("*")
    .eq("school_id", schoolId)
    .eq("exam_id", examId)
    .eq("class_id", classId)
    .eq("subject_id", subjectId);
  batchQ = sectionId ? batchQ.eq("section_id", sectionId) : batchQ.is("section_id", null);
  batchQ = componentId ? batchQ.eq("component_id", componentId) : batchQ.is("component_id", null);

  let marksQ = client
    .from("exam_marks")
    .select("*")
    .eq("school_id", schoolId)
    .eq("exam_id", examId)
    .eq("class_id", classId)
    .eq("subject_id", subjectId);
  marksQ = componentId ? marksQ.eq("component_id", componentId) : marksQ.is("component_id", null);

  const [partRes, batchRes, marksRes, rollsRes, secRes] = await Promise.all([
    partQ,
    batchQ.maybeSingle(),
    marksQ,
    client.from("exam_roll_numbers").select("student_id, roll_number").eq("school_id", schoolId).eq("exam_id", examId),
    client.from("sections").select("id, name").eq("school_id", schoolId),
  ]);

  if (partRes.error) return mapDbError(partRes.error, "Failed to load exam roster.");

  const markByStudent = new Map<string, any>((marksRes.data || []).map((m: any) => [m.student_id, m]));
  const rollByStudent = new Map<string, string>((rollsRes.data || []).map((r: any) => [r.student_id, r.roll_number]));
  const secMap = new Map<string, string>((secRes.data || []).map((s: any) => [s.id, s.name]));

  const rows = (partRes.data || []).map((p: any) => {
    const st = Array.isArray(p.students) ? p.students[0] : p.students;
    const mk = markByStudent.get(p.student_id);
    return {
      student_id: p.student_id,
      student_name: st ? [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" ").trim() : "Student",
      admission_no: st?.admission_no || "",
      roll_number: rollByStudent.get(p.student_id) || null,
      section_id: p.section_id || null,
      section_name: p.section_id ? secMap.get(p.section_id) || null : null,
      eligibility_status: p.eligibility_status,
      attendance_status: mk?.attendance_status || "pending",
      marks_obtained: mk?.marks_obtained ?? null,
      max_marks: marksSpec.max_marks,
      remarks: mk?.remarks || null,
    };
  });

  rows.sort((a, b) => (a.roll_number || a.admission_no).localeCompare(b.roll_number || b.admission_no, undefined, { numeric: true }));

  return {
    data: {
      batch: batchRes.data ? { id: batchRes.data.id, status: batchRes.data.status } : null,
      max_marks: marksSpec.max_marks,
      passing_marks: marksSpec.passing_marks,
      rows,
    },
  };
}

export async function saveMarksBatch(
  schoolId: string,
  userId: string | undefined,
  input: {
    exam_id: string;
    class_id: string;
    section_id?: string | null;
    subject_id: string;
    component_id?: string | null;
    reason?: string | null;
    entries: Array<{
      student_id: string;
      attendance_status: "present" | "absent" | "exempted" | "not_assessed" | "pending";
      marks_obtained?: number | null;
      remarks?: string | null;
    }>;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ batch_id: string; saved: number }>> {
  const marksSpec = await resolveSubjectMaxMarks(
    schoolId,
    input.exam_id,
    input.class_id,
    input.subject_id,
    input.component_id,
    client
  );
  if (!marksSpec) {
    return { error: "Subject/component not configured for this exam and class.", statusCode: 400 };
  }

  // Validate marks bounds server-side
  for (const row of input.entries) {
    if (row.attendance_status === "present") {
      if (row.marks_obtained === null || row.marks_obtained === undefined) {
        return { error: "Present students require numeric marks.", statusCode: 400 };
      }
      if (row.marks_obtained < 0 || row.marks_obtained > marksSpec.max_marks) {
        return {
          error: `Marks (${row.marks_obtained}) must be between 0 and configured max marks (${marksSpec.max_marks}).`,
          statusCode: 400,
        };
      }
    }
  }

  let batchQ = client
    .from("marks_entry_batches")
    .select("*")
    .eq("school_id", schoolId)
    .eq("exam_id", input.exam_id)
    .eq("class_id", input.class_id)
    .eq("subject_id", input.subject_id);
  batchQ = input.section_id ? batchQ.eq("section_id", input.section_id) : batchQ.is("section_id", null);
  batchQ = input.component_id ? batchQ.eq("component_id", input.component_id) : batchQ.is("component_id", null);

  let { data: batch } = await batchQ.maybeSingle();
  if (batch?.status === "locked") {
    return { error: "This marks batch is locked. Unlock or raise a correction request.", statusCode: 409 };
  }

  if (!batch) {
    const { data: createdBatch, error: bErr } = await client
      .from("marks_entry_batches")
      .insert({
        school_id: schoolId,
        exam_id: input.exam_id,
        class_id: input.class_id,
        section_id: input.section_id || null,
        subject_id: input.subject_id,
        component_id: input.component_id || null,
        status: "draft",
        entered_by: userId || null,
      })
      .select("*")
      .single();
    if (bErr || !createdBatch) return mapDbError(bErr, "Failed to create marks batch.");
    batch = createdBatch;
  }

  let existingQ = client
    .from("exam_marks")
    .select("*")
    .eq("school_id", schoolId)
    .eq("exam_id", input.exam_id)
    .eq("subject_id", input.subject_id);
  existingQ = input.component_id ? existingQ.eq("component_id", input.component_id) : existingQ.is("component_id", null);
  const { data: existingMarks } = await existingQ;
  const oldByStudent = new Map<string, any>((existingMarks || []).map((m: any) => [m.student_id, m]));

  const now = new Date().toISOString();
  const upsertRows = input.entries.map((row) => ({
    school_id: schoolId,
    batch_id: batch.id,
    exam_id: input.exam_id,
    student_id: row.student_id,
    class_id: input.class_id,
    section_id: input.section_id || null,
    subject_id: input.subject_id,
    component_id: input.component_id || null,
    marks_obtained: row.attendance_status === "present" ? row.marks_obtained ?? 0 : null,
    max_marks: marksSpec.max_marks,
    attendance_status: row.attendance_status,
    remarks: row.remarks?.trim() || null,
    entered_by: userId || null,
    updated_by: userId || null,
    updated_at: now,
  }));

  const { data: savedRows, error: mErr } = await client
    .from("exam_marks")
    .upsert(upsertRows, { onConflict: "school_id,exam_id,student_id,subject_id,component_id" })
    .select("*");

  if (mErr) return mapDbError(mErr, "Failed to save student marks.");

  // Audit changes in marks_change_history
  const historyRows: any[] = [];
  for (const s of savedRows || []) {
    const old = oldByStudent.get(s.student_id);
    if (old && (Number(old.marks_obtained) !== Number(s.marks_obtained) || old.attendance_status !== s.attendance_status)) {
      historyRows.push({
        school_id: schoolId,
        exam_mark_id: s.id,
        exam_id: input.exam_id,
        student_id: s.student_id,
        subject_id: input.subject_id,
        previous_marks: old.marks_obtained,
        new_marks: s.marks_obtained,
        previous_status: old.attendance_status,
        new_status: s.attendance_status,
        reason: input.reason || null,
        changed_by: userId || null,
      });
    }
  }
  if (historyRows.length > 0) {
    await client.from("marks_change_history").insert(historyRows);
  }

  return { data: { batch_id: batch.id, saved: upsertRows.length } };
}

export async function transitionMarksBatchStatus(
  schoolId: string,
  batchId: string,
  userId: string | undefined,
  action: "submitted" | "approved" | "rejected" | "locked",
  comments?: string | null,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const now = new Date().toISOString();
  const nextStatus = action === "rejected" ? "draft" : action;
  const payload: Record<string, any> = { status: nextStatus, updated_at: now };

  if (action === "submitted") payload.submitted_at = now;
  if (action === "approved") {
    payload.approved_by = userId || null;
    payload.approved_at = now;
  }
  if (action === "locked") {
    payload.locked_by = userId || null;
    payload.locked_at = now;
  }

  const { data, error } = await client
    .from("marks_entry_batches")
    .update(payload)
    .eq("school_id", schoolId)
    .eq("id", batchId)
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to update batch status.");

  if (action === "approved" || action === "rejected" || action === "locked") {
    await client.from("marks_approvals").insert({
      school_id: schoolId,
      batch_id: batchId,
      reviewer_id: userId || null,
      decision: action,
      comments: comments || null,
    });
  }

  return { data };
}

export async function exportMarksTemplate(
  schoolId: string,
  examId: string,
  classId: string,
  sectionId: string | undefined,
  subjectId: string,
  componentId: string | undefined,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<Buffer>> {
  const grid = await getMarksGrid(schoolId, examId, classId, sectionId, subjectId, componentId, client);
  if (grid.error || !grid.data) return { error: grid.error || "Failed to load marks roster.", statusCode: grid.statusCode };

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Marks Entry");
  ws.columns = [
    { header: "Admission No", key: "admission_no", width: 18 },
    { header: "Exam Roll No", key: "roll_number", width: 16 },
    { header: "Student Name", key: "student_name", width: 28 },
    { header: "Attendance (present/absent/exempted)", key: "attendance_status", width: 28 },
    { header: `Marks Obtained (Max ${grid.data.max_marks})`, key: "marks_obtained", width: 24 },
    { header: "Remarks", key: "remarks", width: 24 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of grid.data.rows) {
    ws.addRow({
      admission_no: r.admission_no,
      roll_number: r.roll_number || "",
      student_name: r.student_name,
      attendance_status: r.attendance_status === "pending" ? "present" : r.attendance_status,
      marks_obtained: r.marks_obtained ?? "",
      remarks: r.remarks || "",
    });
  }
  const buf = await wb.xlsx.writeBuffer();
  return { data: Buffer.from(buf) };
}

export async function importMarksFromExcel(
  schoolId: string,
  userId: string | undefined,
  input: {
    exam_id: string;
    class_id: string;
    section_id?: string | null;
    subject_id: string;
    component_id?: string | null;
    base64Content: string;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ imported: number }>> {
  const grid = await getMarksGrid(
    schoolId,
    input.exam_id,
    input.class_id,
    input.section_id,
    input.subject_id,
    input.component_id,
    client
  );
  if (grid.error || !grid.data) return { error: grid.error || "Roster unavailable.", statusCode: grid.statusCode };

  const studentByAdm = new Map<string, string>(
    grid.data.rows.map((r) => [r.admission_no.trim().toLowerCase(), r.student_id])
  );

  const clean = input.base64Content.includes(",") ? input.base64Content.split(",")[1] : input.base64Content;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(clean, "base64") as any);
  const ws = wb.worksheets[0];
  if (!ws) return { error: "Excel workbook has no sheets.", statusCode: 400 };

  const entries: any[] = [];
  ws.eachRow((row, rowIdx) => {
    if (rowIdx === 1) return;
    const adm = String(row.getCell(1).value || "").trim().toLowerCase();
    const studentId = studentByAdm.get(adm);
    if (!studentId) return;
    const rawAtt = String(row.getCell(4).value || "present").trim().toLowerCase();
    const att = ["present", "absent", "exempted", "not_assessed", "pending"].includes(rawAtt)
      ? (rawAtt as any)
      : "present";
    const rawMarks = row.getCell(5).value;
    const marksNum = rawMarks !== null && rawMarks !== undefined && rawMarks !== "" ? Number(rawMarks) : null;
    const remarks = String(row.getCell(6).value || "").trim() || null;

    entries.push({
      student_id: studentId,
      attendance_status: att,
      marks_obtained: att === "present" ? marksNum ?? 0 : null,
      remarks,
    });
  });

  if (entries.length === 0) {
    return { error: "No matching admission numbers found in uploaded sheet.", statusCode: 400 };
  }

  const saved = await saveMarksBatch(
    schoolId,
    userId,
    {
      exam_id: input.exam_id,
      class_id: input.class_id,
      section_id: input.section_id,
      subject_id: input.subject_id,
      component_id: input.component_id,
      reason: "Excel marks import",
      entries,
    },
    client
  );
  if (saved.error || !saved.data) return { error: saved.error || "Import failed", statusCode: saved.statusCode };
  return { data: { imported: saved.data.saved } };
}

// ============================================================================
// 4. RESULT COMPUTATION, VERSIONING & PUBLICATION
// ============================================================================

export async function computeExamResults(
  schoolId: string,
  userId: string | undefined,
  examId: string,
  classId: string,
  correctionReason?: string | null,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamResultRunRecord>> {
  const [partRes, subRes, marksRes, ruleRes, schemesRes, prevRunsRes] = await Promise.all([
    client
      .from("exam_participants")
      .select("student_id, section_id, eligibility_status")
      .eq("school_id", schoolId)
      .eq("exam_id", examId)
      .eq("class_id", classId),
    client
      .from("exam_subjects")
      .select("*")
      .eq("school_id", schoolId)
      .eq("exam_id", examId)
      .eq("class_id", classId)
      .order("sort_order", { ascending: true }),
    client.from("exam_marks").select("*").eq("school_id", schoolId).eq("exam_id", examId).eq("class_id", classId),
    client
      .from("exam_passing_rules")
      .select("*")
      .eq("school_id", schoolId)
      .eq("exam_id", examId)
      .eq("class_id", classId)
      .maybeSingle(),
    listGradingSchemes(schoolId, client),
    client
      .from("exam_result_runs")
      .select("*")
      .eq("school_id", schoolId)
      .eq("exam_id", examId)
      .eq("class_id", classId)
      .order("version_number", { ascending: false }),
  ]);

  const participants = partRes.data || [];
  const examSubjects = subRes.data || [];
  if (participants.length === 0) return { error: "No participants found for this exam and class.", statusCode: 400 };
  if (examSubjects.length === 0) return { error: "No exam subjects configured for this class.", statusCode: 400 };

  const esIds = examSubjects.map((s: any) => s.id);
  const { data: allComponents } = await client
    .from("exam_assessment_components")
    .select("*")
    .eq("school_id", schoolId)
    .in("exam_subject_id", esIds)
    .order("sort_order", { ascending: true });

  const compsByEs = new Map<string, any[]>();
  for (const c of allComponents || []) {
    const arr = compsByEs.get(c.exam_subject_id) || [];
    arr.push(c);
    compsByEs.set(c.exam_subject_id, arr);
  }

  const rule = ruleRes.data || {
    id: null,
    grading_scheme_id: null,
    min_overall_percentage: 33,
    require_subject_pass: true,
    require_component_pass: true,
    max_compartment_subjects: 2,
    grace_marks_limit: 0,
  };

  const schemes = schemesRes.data || [];
  const chosenScheme =
    (rule.grading_scheme_id ? schemes.find((s) => s.id === rule.grading_scheme_id) : null) || schemes[0] || null;
  const boundaries: PureBoundary[] = chosenScheme ? chosenScheme.boundaries : [];

  const markMap = new Map<string, any>();
  for (const m of marksRes.data || []) {
    markMap.set(`${m.student_id}__${m.subject_id}__${m.component_id || "NONE"}`, m);
  }

  const computedList = participants.map((p: any) => {
    const subInputs = examSubjects.map((es: any) => {
      const comps = compsByEs.get(es.id) || [];
      const directMark = markMap.get(`${p.student_id}__${es.subject_id}__NONE`);
      return {
        subject_id: es.subject_id,
        max_marks: Number(es.max_marks),
        passing_marks: Number(es.passing_marks),
        is_optional: Boolean(es.is_optional),
        include_in_result: Boolean(es.include_in_result),
        components: comps.map((c: any) => {
          const cm = markMap.get(`${p.student_id}__${es.subject_id}__${c.id}`);
          return {
            component_id: c.id,
            name: c.name,
            max_marks: Number(c.max_marks),
            passing_marks: Number(c.passing_marks),
            marks_obtained: cm?.marks_obtained !== null && cm?.marks_obtained !== undefined ? Number(cm.marks_obtained) : null,
            attendance_status: cm?.attendance_status || "pending",
          };
        }),
        direct_marks_obtained:
          directMark?.marks_obtained !== null && directMark?.marks_obtained !== undefined
            ? Number(directMark.marks_obtained)
            : null,
        direct_attendance_status: directMark?.attendance_status || "pending",
      };
    });

    return {
      section_id: p.section_id || null,
      eligibility_status: p.eligibility_status,
      computed: computeStudentExamResult({
        student_id: p.student_id,
        eligibility_status: p.eligibility_status,
        subjects: subInputs,
        passingRule: {
          min_overall_percentage: Number(rule.min_overall_percentage),
          require_subject_pass: Boolean(rule.require_subject_pass),
          require_component_pass: Boolean(rule.require_component_pass),
          max_compartment_subjects: Number(rule.max_compartment_subjects),
          grace_marks_limit: Number(rule.grace_marks_limit),
        },
        boundaries,
      }),
    };
  });

  // Assign dense rank among passing non-withheld students
  const passingForRank = computedList
    .filter((x) => x.computed.result_status === "pass")
    .sort((a, b) => b.computed.percentage - a.computed.percentage);

  const classRankMap = new Map<string, number>();
  let currentRank = 0;
  let lastPct = -1;
  for (const item of passingForRank) {
    if (item.computed.percentage !== lastPct) {
      currentRank++;
      lastPct = item.computed.percentage;
    }
    classRankMap.set(item.computed.student_id, currentRank);
  }

  const prevRuns = prevRunsRes.data || [];
  const nextVersion = (prevRuns[0]?.version_number || 0) + 1;

  const passedCount = computedList.filter((x) => x.computed.result_status === "pass").length;
  const compartmentCount = computedList.filter((x) => x.computed.result_status === "compartment").length;
  const failedCount = computedList.filter((x) => x.computed.result_status === "fail").length;
  const withheldCount = computedList.filter((x) => x.computed.result_status === "withheld").length;
  const activePcts = computedList.filter((x) => x.computed.result_status !== "absent").map((x) => x.computed.percentage);
  const highestPct = activePcts.length ? Math.max(...activePcts) : 0;
  const avgPct = activePcts.length ? Number((activePcts.reduce((a, b) => a + b, 0) / activePcts.length).toFixed(2)) : 0;

  const { data: run, error: runErr } = await client
    .from("exam_result_runs")
    .insert({
      school_id: schoolId,
      exam_id: examId,
      class_id: classId,
      version_number: nextVersion,
      grading_scheme_id: chosenScheme?.id || null,
      passing_rule_id: rule.id || null,
      total_students: computedList.length,
      passed_count: passedCount,
      compartment_count: compartmentCount,
      failed_count: failedCount,
      withheld_count: withheldCount,
      highest_percentage: highestPct,
      average_percentage: avgPct,
      status: "computed",
      computed_by: userId || null,
    })
    .select("*")
    .single();

  if (runErr || !run) return mapDbError(runErr, "Failed to create exam result run.");

  const resultRows = computedList.map((item) => ({
    school_id: schoolId,
    run_id: run.id,
    exam_id: examId,
    student_id: item.computed.student_id,
    class_id: classId,
    section_id: item.section_id,
    total_obtained: item.computed.total_obtained,
    total_max: item.computed.total_max,
    percentage: item.computed.percentage,
    gpa: item.computed.gpa,
    overall_grade: item.computed.overall_grade,
    result_status: item.computed.result_status,
    rank_in_class: classRankMap.get(item.computed.student_id) || null,
    is_withheld: item.computed.result_status === "withheld",
  }));

  const { data: insertedResults, error: resErr } = await client.from("exam_results").insert(resultRows).select("*");
  if (resErr || !insertedResults) return mapDbError(resErr, "Failed to persist student results.");

  const resultIdByStudent = new Map<string, string>(insertedResults.map((r: any) => [r.student_id, r.id]));
  const subjectRows: any[] = [];
  for (const item of computedList) {
    const resultId = resultIdByStudent.get(item.computed.student_id);
    if (!resultId) continue;
    for (const s of item.computed.subjects) {
      subjectRows.push({
        school_id: schoolId,
        result_id: resultId,
        subject_id: s.subject_id,
        marks_obtained: s.marks_obtained,
        max_marks: s.max_marks,
        percentage: s.percentage,
        grade: s.grade,
        grade_point: s.grade_point,
        attendance_status: s.attendance_status,
        is_pass: s.is_pass,
        is_optional: s.is_optional,
        component_breakdown: s.component_breakdown,
      });
    }
  }
  if (subjectRows.length > 0) {
    await client.from("exam_result_subjects").insert(subjectRows);
  }

  const prevPublished = prevRuns.find((r: any) => r.status === "published");
  if (prevPublished && correctionReason) {
    await client.from("result_corrections").insert({
      school_id: schoolId,
      exam_id: examId,
      previous_run_id: prevPublished.id,
      new_run_id: run.id,
      reason: correctionReason.trim(),
      corrected_by: userId || null,
    });
  }

  return { data: run as ExamResultRunRecord };
}

export async function listResultRuns(
  schoolId: string,
  examId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamResultRunRecord[]>> {
  const [runsRes, clsRes] = await Promise.all([
    client
      .from("exam_result_runs")
      .select("*")
      .eq("school_id", schoolId)
      .eq("exam_id", examId)
      .order("version_number", { ascending: false }),
    client.from("classes").select("id, name").eq("school_id", schoolId),
  ]);
  if (runsRes.error) return mapDbError(runsRes.error, "Failed to load result runs.");
  const clsMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));
  return {
    data: (runsRes.data || []).map((r: any) => ({
      ...r,
      class_name: clsMap.get(r.class_id) || "Class",
    })),
  };
}

export async function getResultRunDetails(
  schoolId: string,
  runId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamResultRowRecord[]>> {
  const { data: run } = await client.from("exam_result_runs").select("*").eq("school_id", schoolId).eq("id", runId).single();
  if (!run) return { error: "Result run not found.", statusCode: 404 };

  const [resRows, subRows, secRes, rollsRes] = await Promise.all([
    client
      .from("exam_results")
      .select("*, students(admission_no, first_name, middle_name, last_name)")
      .eq("school_id", schoolId)
      .eq("run_id", runId),
    client.from("subjects").select("id, name").eq("school_id", schoolId),
    client.from("sections").select("id, name").eq("school_id", schoolId),
    client.from("exam_roll_numbers").select("student_id, roll_number").eq("school_id", schoolId).eq("exam_id", run.exam_id),
  ]);

  if (resRows.error) return mapDbError(resRows.error, "Failed to load exam results.");
  const rIds = (resRows.data || []).map((r: any) => r.id);
  const { data: ersRows } = rIds.length
    ? await client.from("exam_result_subjects").select("*").eq("school_id", schoolId).in("result_id", rIds)
    : { data: [] as any[] };

  const subMap = new Map<string, string>((subRows.data || []).map((s: any) => [s.id, s.name]));
  const secMap = new Map<string, string>((secRes.data || []).map((s: any) => [s.id, s.name]));
  const rollMap = new Map<string, string>((rollsRes.data || []).map((r: any) => [r.student_id, r.roll_number]));

  const ersByRes = new Map<string, any[]>();
  for (const s of ersRows || []) {
    const arr = ersByRes.get(s.result_id) || [];
    arr.push({ ...s, subject_name: subMap.get(s.subject_id) || "Subject" });
    ersByRes.set(s.result_id, arr);
  }

  return {
    data: (resRows.data || []).map((r: any) => {
      const st = Array.isArray(r.students) ? r.students[0] : r.students;
      return {
        ...r,
        student_name: st ? [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" ").trim() : "Student",
        admission_no: st?.admission_no || "",
        roll_number: rollMap.get(r.student_id) || null,
        section_name: r.section_id ? secMap.get(r.section_id) || null : null,
        subjects: ersByRes.get(r.id) || [],
      };
    }),
  };
}

export async function publishResultRun(
  schoolId: string,
  userId: string | undefined,
  runId: string,
  notes?: string | null,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamResultRunRecord>> {
  const { data: run } = await client.from("exam_result_runs").select("*").eq("school_id", schoolId).eq("id", runId).single();
  if (!run) return { error: "Result run not found.", statusCode: 404 };

  const now = new Date().toISOString();
  // Supersede previous published runs for same exam + class (immutability preserved!)
  await client
    .from("exam_result_runs")
    .update({ status: "superseded" })
    .eq("school_id", schoolId)
    .eq("exam_id", run.exam_id)
    .eq("class_id", run.class_id)
    .eq("status", "published");

  const { data: published, error } = await client
    .from("exam_result_runs")
    .update({ status: "published", published_by: userId || null, published_at: now })
    .eq("school_id", schoolId)
    .eq("id", runId)
    .select("*")
    .single();

  if (error || !published) return mapDbError(error, "Failed to publish result run.");

  await client.from("result_publications").insert({
    school_id: schoolId,
    exam_id: run.exam_id,
    run_id: run.id,
    version_number: run.version_number,
    published_by: userId || null,
    published_at: now,
    notes: notes?.trim() || null,
    status: "published",
  });

  await client
    .from("exams")
    .update({ status: "published", published_at: now, published_by: userId || null })
    .eq("school_id", schoolId)
    .eq("id", run.exam_id);

  return { data: published as ExamResultRunRecord };
}

export async function toggleResultWithhold(
  schoolId: string,
  resultId: string,
  isWithheld: boolean,
  remarks?: string | null,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data: existing } = await client
    .from("exam_results")
    .select("id, percentage, result_status")
    .eq("school_id", schoolId)
    .eq("id", resultId)
    .single();
  if (!existing) return { error: "Result record not found.", statusCode: 404 };

  const nextStatus = isWithheld ? "withheld" : Number(existing.percentage) >= 33 ? "pass" : "compartment";
  const { data, error } = await client
    .from("exam_results")
    .update({
      is_withheld: isWithheld,
      result_status: nextStatus,
      remarks: remarks?.trim() || null,
    })
    .eq("school_id", schoolId)
    .eq("id", resultId)
    .select("*")
    .single();

  if (error || !data) return mapDbError(error, "Failed to update result withhold status.");
  return { data };
}

export async function listResultCorrections(
  schoolId: string,
  examId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any[]>> {
  const { data, error } = await client
    .from("result_corrections")
    .select("*")
    .eq("school_id", schoolId)
    .eq("exam_id", examId)
    .order("corrected_at", { ascending: false });
  if (error) return mapDbError(error, "Failed to load result correction audit trail.");
  return { data: data || [] };
}
