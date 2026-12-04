/**
 * Phase 6 Service Layer: Report Cards, Exam Reports Analytics & Academic Student Promotion
 */

import ExcelJS from "exceljs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as defaultSupabase } from "../lib/supabase";
import type { ServiceResult } from "./academicsService";
import type {
  ReportCardTemplateRecord,
  StudentReportCardBundle,
  ExamAnalyticsBundle,
  PromotionCandidateRow,
} from "../types/examinations";

function mapDbError(err: any, fallback: string): ServiceResult<never> {
  if (err?.code === "23505") {
    return { error: err.message || "Duplicate record exists.", code: "CONFLICT", statusCode: 409 };
  }
  return { error: err?.message || fallback, code: err?.code || "DB_ERROR", statusCode: 500 };
}

// ============================================================================
// 1. REPORT CARDS (Published Results + Live Attendance Summary + Remarks)
// ============================================================================

export async function listReportCardTemplates(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ReportCardTemplateRecord[]>> {
  const { data, error } = await client
    .from("report_card_templates")
    .select("*")
    .eq("school_id", schoolId)
    .order("is_default", { ascending: false });
  if (error) return mapDbError(error, "Failed to load report card templates.");
  return { data: (data || []) as ReportCardTemplateRecord[] };
}

export async function upsertReportCardTemplate(
  schoolId: string,
  input: any,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ReportCardTemplateRecord>> {
  if (input.is_default) {
    await client.from("report_card_templates").update({ is_default: false }).eq("school_id", schoolId);
  }
  const payload = {
    school_id: schoolId,
    name: input.name.trim(),
    show_attendance: Boolean(input.show_attendance),
    show_rank: Boolean(input.show_rank),
    show_class_teacher_remark: Boolean(input.show_class_teacher_remark),
    show_principal_remark: Boolean(input.show_principal_remark),
    show_grading_legend: Boolean(input.show_grading_legend),
    header_note: input.header_note || null,
    footer_note: input.footer_note || null,
    is_default: Boolean(input.is_default),
    updated_at: new Date().toISOString(),
  };

  const q = input.id
    ? client.from("report_card_templates").update(payload).eq("school_id", schoolId).eq("id", input.id).select("*").single()
    : client.from("report_card_templates").insert(payload).select("*").single();

  const { data, error } = await q;
  if (error || !data) return mapDbError(error, "Failed to save report card template.");
  return { data: data as ReportCardTemplateRecord };
}

export async function upsertReportCardRemark(
  schoolId: string,
  userId: string | undefined,
  input: {
    exam_id: string;
    student_id: string;
    class_teacher_remark?: string | null;
    principal_remark?: string | null;
    promoted_to_class_label?: string | null;
    conduct_grade?: string | null;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any>> {
  const { data, error } = await client
    .from("report_card_remarks")
    .upsert(
      {
        school_id: schoolId,
        exam_id: input.exam_id,
        student_id: input.student_id,
        class_teacher_remark: input.class_teacher_remark?.trim() || null,
        principal_remark: input.principal_remark?.trim() || null,
        promoted_to_class_label: input.promoted_to_class_label?.trim() || null,
        conduct_grade: input.conduct_grade?.trim() || null,
        updated_by: userId || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "school_id,exam_id,student_id" }
    )
    .select("*")
    .single();
  if (error || !data) return mapDbError(error, "Failed to save report card remarks.");
  return { data };
}

export async function getReportCardsForExam(
  schoolId: string,
  examId: string,
  classId?: string,
  sectionId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<StudentReportCardBundle[]>> {
  const { data: exam } = await client.from("exams").select("*").eq("school_id", schoolId).eq("id", examId).single();
  if (!exam) return { error: "Examination not found.", statusCode: 404 };

  const { data: session } = await client
    .from("academic_years")
    .select("label")
    .eq("school_id", schoolId)
    .eq("id", exam.academic_year_id)
    .maybeSingle();

  let runsQ = client
    .from("exam_result_runs")
    .select("*")
    .eq("school_id", schoolId)
    .eq("exam_id", examId)
    .order("version_number", { ascending: false });
  if (classId) runsQ = runsQ.eq("class_id", classId);
  const { data: runs } = await runsQ;

  // Prefer published run per class, fallback to latest computed run
  const chosenRunByClass = new Map<string, any>();
  for (const r of runs || []) {
    const cur = chosenRunByClass.get(r.class_id);
    if (!cur || (cur.status !== "published" && r.status === "published")) {
      chosenRunByClass.set(r.class_id, r);
    }
  }
  const runIds = Array.from(chosenRunByClass.values()).map((r) => r.id);
  if (runIds.length === 0) return { data: [] };

  let resQ = client
    .from("exam_results")
    .select("*, students(admission_no, first_name, middle_name, last_name, father_name, mother_name, dob)")
    .eq("school_id", schoolId)
    .in("run_id", runIds);
  if (sectionId) resQ = resQ.eq("section_id", sectionId);

  const [resRes, clsRes, secRes, subRes, rollsRes, remRes, attSessRes] = await Promise.all([
    resQ,
    client.from("classes").select("id, name").eq("school_id", schoolId),
    client.from("sections").select("id, name").eq("school_id", schoolId),
    client.from("subjects").select("id, name").eq("school_id", schoolId),
    client.from("exam_roll_numbers").select("student_id, roll_number").eq("school_id", schoolId).eq("exam_id", examId),
    client.from("report_card_remarks").select("*").eq("school_id", schoolId).eq("exam_id", examId),
    client
      .from("attendance_sessions")
      .select("id")
      .eq("school_id", schoolId)
      .eq("academic_year_id", exam.academic_year_id),
  ]);

  if (resRes.error) return mapDbError(resRes.error, "Failed to load exam results for report cards.");
  const results = resRes.data || [];
  if (results.length === 0) return { data: [] };

  const resultIds = results.map((r: any) => r.id);
  const studentIds = results.map((r: any) => r.student_id);
  const attSessIds = (attSessRes.data || []).map((a: any) => a.id);

  const [ersRes, attRecRes] = await Promise.all([
    client.from("exam_result_subjects").select("*").eq("school_id", schoolId).in("result_id", resultIds),
    attSessIds.length && studentIds.length
      ? client
          .from("student_attendance_records")
          .select("student_id, status")
          .eq("school_id", schoolId)
          .in("session_id", attSessIds)
          .in("student_id", studentIds)
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const clsMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));
  const secMap = new Map<string, string>((secRes.data || []).map((s: any) => [s.id, s.name]));
  const subMap = new Map<string, string>((subRes.data || []).map((s: any) => [s.id, s.name]));
  const rollMap = new Map<string, string>((rollsRes.data || []).map((r: any) => [r.student_id, r.roll_number]));
  const remMap = new Map<string, any>((remRes.data || []).map((r: any) => [r.student_id, r]));

  const attByStudent = new Map<string, { total: number; present: number }>();
  for (const a of attRecRes.data || []) {
    const stat = attByStudent.get(a.student_id) || { total: 0, present: 0 };
    stat.total += 1;
    if (a.status === "present" || a.status === "late") stat.present += 1;
    attByStudent.set(a.student_id, stat);
  }

  const subjectsByResult = new Map<string, any[]>();
  for (const s of ersRes.data || []) {
    const arr = subjectsByResult.get(s.result_id) || [];
    arr.push({
      ...s,
      subject_name: subMap.get(s.subject_id) || "Subject",
    });
    subjectsByResult.set(s.result_id, arr);
  }

  return {
    data: results.map((r: any) => {
      const st = Array.isArray(r.students) ? r.students[0] : r.students;
      const att = attByStudent.get(r.student_id) || { total: 0, present: 0 };
      const rem = remMap.get(r.student_id) || {};
      return {
        student_id: r.student_id,
        student_name: st ? [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" ").trim() : "Student",
        admission_no: st?.admission_no || "",
        father_name: st?.father_name || null,
        mother_name: st?.mother_name || null,
        dob: st?.dob || null,
        class_name: clsMap.get(r.class_id) || "",
        section_name: r.section_id ? secMap.get(r.section_id) || null : null,
        roll_number: rollMap.get(r.student_id) || null,
        exam_name: exam.name,
        session_label: session?.label || "",
        total_obtained: Number(r.total_obtained),
        total_max: Number(r.total_max),
        percentage: Number(r.percentage),
        gpa: r.gpa !== null && r.gpa !== undefined ? Number(r.gpa) : null,
        overall_grade: r.overall_grade || null,
        result_status: r.result_status,
        rank_in_class: r.rank_in_class || null,
        attendance_summary: {
          total_days: att.total,
          present_days: att.present,
          attendance_pct: att.total > 0 ? Math.round((att.present / att.total) * 100) : 0,
        },
        subjects: subjectsByResult.get(r.id) || [],
        remarks: {
          class_teacher_remark: rem.class_teacher_remark || null,
          principal_remark: rem.principal_remark || null,
          promoted_to_class_label: rem.promoted_to_class_label || null,
          conduct_grade: rem.conduct_grade || null,
        },
      };
    }),
  };
}

// ============================================================================
// 2. EXAMINATION ANALYTICS & EXCEL EXPORT
// ============================================================================

export async function getExamAnalytics(
  schoolId: string,
  examId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<ExamAnalyticsBundle>> {
  const { data: exam } = await client.from("exams").select("name").eq("school_id", schoolId).eq("id", examId).single();
  if (!exam) return { error: "Exam not found.", statusCode: 404 };

  const { data: runs } = await client
    .from("exam_result_runs")
    .select("*")
    .eq("school_id", schoolId)
    .eq("exam_id", examId)
    .in("status", ["published", "computed"])
    .order("version_number", { ascending: false });

  const chosenRuns = new Map<string, any>();
  for (const r of runs || []) {
    const cur = chosenRuns.get(r.class_id);
    if (!cur || (cur.status !== "published" && r.status === "published")) {
      chosenRuns.set(r.class_id, r);
    }
  }
  const activeRuns = Array.from(chosenRuns.values());
  const [clsRes, secRes, subRes] = await Promise.all([
    client.from("classes").select("id, name").eq("school_id", schoolId),
    client.from("sections").select("id, name").eq("school_id", schoolId),
    client.from("subjects").select("id, name").eq("school_id", schoolId),
  ]);

  const clsMap = new Map<string, string>((clsRes.data || []).map((c: any) => [c.id, c.name]));
  const secMap = new Map<string, string>((secRes.data || []).map((s: any) => [s.id, s.name]));
  const subMap = new Map<string, string>((subRes.data || []).map((s: any) => [s.id, s.name]));

  const classStats = activeRuns.map((r: any) => ({
    class_name: clsMap.get(r.class_id) || "Class",
    total_students: r.total_students,
    passed_count: r.passed_count,
    compartment_count: r.compartment_count,
    failed_count: r.failed_count,
    pass_pct: r.total_students > 0 ? Math.round((r.passed_count / r.total_students) * 100) : 0,
    average_pct: Number(r.average_percentage),
    highest_pct: Number(r.highest_percentage),
  }));

  const runIds = activeRuns.map((r: any) => r.id);
  const { data: resRows } = runIds.length
    ? await client
        .from("exam_results")
        .select("id, class_id, section_id, percentage, overall_grade, result_status, rank_in_class, students(admission_no, first_name, middle_name, last_name)")
        .eq("school_id", schoolId)
        .in("run_id", runIds)
    : { data: [] as any[] };

  const rIds = (resRows || []).map((r: any) => r.id);
  const resClassMap = new Map<string, string>((resRows || []).map((r: any) => [r.id, r.class_id]));
  const { data: ersRows } = rIds.length
    ? await client.from("exam_result_subjects").select("*").eq("school_id", schoolId).in("result_id", rIds)
    : { data: [] as any[] };

  const subjAgg = new Map<
    string,
    { classId: string; subjectId: string; appeared: number; passed: number; absent: number; marksSum: number; highest: number }
  >();
  for (const ers of ersRows || []) {
    const classId = resClassMap.get(ers.result_id) || "";
    const key = `${classId}__${ers.subject_id}`;
    const cur = subjAgg.get(key) || {
      classId,
      subjectId: ers.subject_id,
      appeared: 0,
      passed: 0,
      absent: 0,
      marksSum: 0,
      highest: 0,
    };
    if (ers.attendance_status === "present" && ers.marks_obtained !== null) {
      const m = Number(ers.marks_obtained);
      cur.appeared++;
      if (ers.is_pass) cur.passed++;
      cur.marksSum += m;
      if (m > cur.highest) cur.highest = m;
    } else if (ers.attendance_status === "absent") {
      cur.absent++;
    }
    subjAgg.set(key, cur);
  }

  const subjectStats = Array.from(subjAgg.values()).map((a) => ({
    class_name: clsMap.get(a.classId) || "Class",
    subject_name: subMap.get(a.subjectId) || "Subject",
    appeared_count: a.appeared,
    passed_count: a.passed,
    absent_count: a.absent,
    average_marks: a.appeared > 0 ? Number((a.marksSum / a.appeared).toFixed(2)) : 0,
    highest_marks: a.highest,
    pass_pct: a.appeared > 0 ? Math.round((a.passed / a.appeared) * 100) : 0,
  }));

  const toppers = (resRows || [])
    .filter((r: any) => r.result_status === "pass")
    .sort((a: any, b: any) => Number(b.percentage) - Number(a.percentage))
    .slice(0, 15)
    .map((r: any, idx: number) => {
      const st = Array.isArray(r.students) ? r.students[0] : r.students;
      return {
        rank: r.rank_in_class || idx + 1,
        student_name: st ? [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" ").trim() : "Student",
        admission_no: st?.admission_no || "",
        class_name: clsMap.get(r.class_id) || "",
        section_name: r.section_id ? secMap.get(r.section_id) || "" : "",
        percentage: Number(r.percentage),
        overall_grade: r.overall_grade || "—",
      };
    });

  return {
    data: {
      examName: exam.name,
      classStats,
      subjectStats,
      toppers,
    },
  };
}

export async function exportExamAnalyticsWorkbook(bundle: ExamAnalyticsBundle): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const s1 = wb.addWorksheet("Class Summary");
  s1.columns = [
    { header: "Class", key: "class_name", width: 18 },
    { header: "Total Students", key: "total_students", width: 15 },
    { header: "Passed", key: "passed_count", width: 12 },
    { header: "Compartment", key: "compartment_count", width: 14 },
    { header: "Failed", key: "failed_count", width: 12 },
    { header: "Pass %", key: "pass_pct", width: 12 },
    { header: "Average %", key: "average_pct", width: 14 },
    { header: "Highest %", key: "highest_pct", width: 14 },
  ];
  s1.getRow(1).font = { bold: true };
  for (const r of bundle.classStats) s1.addRow(r);

  const s2 = wb.addWorksheet("Subject Analysis");
  s2.columns = [
    { header: "Class", key: "class_name", width: 16 },
    { header: "Subject", key: "subject_name", width: 22 },
    { header: "Appeared", key: "appeared_count", width: 12 },
    { header: "Passed", key: "passed_count", width: 12 },
    { header: "Absent", key: "absent_count", width: 12 },
    { header: "Avg Marks", key: "average_marks", width: 14 },
    { header: "Highest Marks", key: "highest_marks", width: 15 },
    { header: "Pass %", key: "pass_pct", width: 12 },
  ];
  s2.getRow(1).font = { bold: true };
  for (const r of bundle.subjectStats) s2.addRow(r);

  const s3 = wb.addWorksheet("Toppers");
  s3.columns = [
    { header: "Rank", key: "rank", width: 10 },
    { header: "Admission No", key: "admission_no", width: 16 },
    { header: "Student Name", key: "student_name", width: 26 },
    { header: "Class", key: "class_name", width: 14 },
    { header: "Section", key: "section_name", width: 12 },
    { header: "Percentage", key: "percentage", width: 14 },
    { header: "Grade", key: "overall_grade", width: 10 },
  ];
  s3.getRow(1).font = { bold: true };
  for (const r of bundle.toppers) s3.addRow(r);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

// ============================================================================
// 3. ACADEMICS PROMOTION WORKFLOW (Exam Result Eligibility + Dues Carry-Forward)
// ============================================================================

export async function getAcademicPromotionPreview(
  schoolId: string,
  sourceYearId: string,
  targetYearId: string,
  sourceClassId: string,
  examId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ candidates: PromotionCandidateRow[]; isHighestClass: boolean }>> {
  const [enrRes, clsRes, secRes, duesRes] = await Promise.all([
    client
      .from("student_enrollments")
      .select("id, student_id, class_id, section_id, roll_no, students(admission_no, first_name, middle_name, last_name)")
      .eq("school_id", schoolId)
      .eq("academic_year_id", sourceYearId)
      .eq("class_id", sourceClassId)
      .in("status", ["enrolled", "active"]),
    client
      .from("classes")
      .select("id, name, sort_order")
      .eq("school_id", schoolId)
      .eq("academic_year_id", sourceYearId)
      .order("sort_order", { ascending: true }),
    client.from("sections").select("id, name").eq("school_id", schoolId).eq("academic_year_id", sourceYearId),
    client
      .from("student_dues")
      .select("student_id, balance_paise")
      .eq("school_id", schoolId)
      .eq("academic_year_id", sourceYearId)
      .gt("balance_paise", 0),
  ]);

  if (enrRes.error) return mapDbError(enrRes.error, "Failed to load source class students.");

  const allClasses = clsRes.data || [];
  const maxSortOrder = allClasses.length ? Math.max(...allClasses.map((c: any) => c.sort_order ?? 0)) : 0;
  const srcClassObj = allClasses.find((c: any) => c.id === sourceClassId);
  const isHighestClass = Boolean(srcClassObj && srcClassObj.sort_order === maxSortOrder && allClasses.length > 1);

  const secMap = new Map<string, string>((secRes.data || []).map((s: any) => [s.id, s.name]));
  const duesMap = new Map<string, number>();
  for (const d of duesRes.data || []) {
    duesMap.set(d.student_id, (duesMap.get(d.student_id) || 0) + Number(d.balance_paise || 0));
  }

  // Fetch published exam results if examId given
  const resultByStudent = new Map<string, { status: string; pct: number }>();
  if (examId) {
    const { data: run } = await client
      .from("exam_result_runs")
      .select("id")
      .eq("school_id", schoolId)
      .eq("exam_id", examId)
      .eq("class_id", sourceClassId)
      .eq("status", "published")
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (run?.id) {
      const { data: rRows } = await client
        .from("exam_results")
        .select("student_id, result_status, percentage")
        .eq("school_id", schoolId)
        .eq("run_id", run.id);
      for (const r of rRows || []) {
        resultByStudent.set(r.student_id, { status: r.result_status, pct: Number(r.percentage) });
      }
    }
  }

  const candidates: PromotionCandidateRow[] = (enrRes.data || []).map((enr: any) => {
    const st = Array.isArray(enr.students) ? enr.students[0] : enr.students;
    const examRes = resultByStudent.get(enr.student_id);
    let recommended: PromotionCandidateRow["recommended_decision"] = isHighestClass ? "graduate" : "promote";
    if (examRes) {
      if (examRes.status === "fail") recommended = "retain";
      else if (examRes.status === "withheld" || examRes.status === "absent") recommended = "hold";
      else recommended = isHighestClass ? "graduate" : "promote";
    }
    return {
      student_id: enr.student_id,
      source_enrollment_id: enr.id,
      admission_no: st?.admission_no || "",
      full_name: st ? [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" ").trim() : "Student",
      current_class_id: enr.class_id,
      current_class_name: srcClassObj?.name || "",
      current_section_id: enr.section_id || null,
      current_section_name: enr.section_id ? secMap.get(enr.section_id) || null : null,
      roll_no: enr.roll_no || null,
      exam_result_status: examRes?.status || null,
      exam_percentage: examRes?.pct ?? null,
      recommended_decision: recommended,
      outstanding_dues_paise: duesMap.get(enr.student_id) || 0,
    };
  });

  return { data: { candidates, isHighestClass } };
}

export async function executeAcademicPromotion(
  schoolId: string,
  userId: string | undefined,
  input: {
    source_academic_year_id: string;
    target_academic_year_id: string;
    source_class_id: string;
    carry_forward_fee_dues: boolean;
    entries: Array<{
      student_id: string;
      source_enrollment_id: string;
      decision: "promote" | "retain" | "graduate" | "hold";
      target_class_id?: string | null;
      target_section_id?: string | null;
      target_roll_no?: string | null;
      override_reason?: string | null;
    }>;
  },
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<{ batch_id: string; processed: number }>> {
  if (!userId) {
    return { error: "Authenticated user ID is required to record promotion batch.", statusCode: 401 };
  }

  // Validate target classes belong to target academic year when promote/retain
  for (const e of input.entries) {
    if ((e.decision === "promote" || e.decision === "retain") && !e.target_class_id) {
      return { error: `Target class is required for student ${e.student_id}.`, statusCode: 400 };
    }
  }

  const summary = {
    source_class_id: input.source_class_id,
    promoted: input.entries.filter((e) => e.decision === "promote").length,
    retained: input.entries.filter((e) => e.decision === "retain").length,
    graduated: input.entries.filter((e) => e.decision === "graduate").length,
    held: input.entries.filter((e) => e.decision === "hold").length,
  };

  const { data: batch, error: bErr } = await client
    .from("promotion_batches")
    .insert({
      school_id: schoolId,
      from_year_id: input.source_academic_year_id,
      to_year_id: input.target_academic_year_id,
      status: "completed",
      summary,
      created_by: userId,
    })
    .select("*")
    .single();

  if (bErr || !batch) return mapDbError(bErr, "Failed to create promotion batch.");

  // Check if a fee head exists for carry-forward (only needed when carry_forward_fee_dues is true)
  const { data: carryHead } = input.carry_forward_fee_dues
    ? await client.from("fee_heads").select("id").eq("school_id", schoolId).limit(1).maybeSingle()
    : { data: null };

  const recordsToInsert: any[] = [];
  for (const entry of input.entries) {
    let targetEnrollmentId: string | null = null;
    let duesCarried = 0;

    if (entry.decision === "promote" || entry.decision === "retain") {
      const { data: newEnr, error: eErr } = await client
        .from("student_enrollments")
        .upsert(
          {
            school_id: schoolId,
            student_id: entry.student_id,
            academic_year_id: input.target_academic_year_id,
            class_id: entry.target_class_id!,
            section_id: entry.target_section_id || null,
            roll_no: entry.target_roll_no || null,
            status: "enrolled",
          },
          { onConflict: "student_id,academic_year_id" }
        )
        .select("id")
        .single();

      if (eErr) return mapDbError(eErr, "Failed to create target session enrollment.");
      targetEnrollmentId = newEnr?.id || null;

      await client
        .from("student_enrollments")
        .update({ status: entry.decision === "promote" ? "promoted" : "retained" })
        .eq("school_id", schoolId)
        .eq("id", entry.source_enrollment_id);
    } else if (entry.decision === "graduate") {
      await client
        .from("student_enrollments")
        .update({ status: "completed" })
        .eq("school_id", schoolId)
        .eq("id", entry.source_enrollment_id);
      await client.from("students").update({ status: "alumni" }).eq("school_id", schoolId).eq("id", entry.student_id);
    }

    // Idempotent carry-forward fee balance into target session
    if (input.carry_forward_fee_dues && (entry.decision === "promote" || entry.decision === "retain") && carryHead?.id) {
      const [{ data: oldDues }, { data: alreadyCarried }] = await Promise.all([
        client
          .from("student_dues")
          .select("id, balance_paise")
          .eq("school_id", schoolId)
          .eq("student_id", entry.student_id)
          .eq("academic_year_id", input.source_academic_year_id)
          .in("status", ["pending", "partial"])
          .gt("balance_paise", 0),
        client
          .from("student_dues")
          .select("id")
          .eq("school_id", schoolId)
          .eq("student_id", entry.student_id)
          .eq("academic_year_id", input.target_academic_year_id)
          .eq("source", "carry_forward")
          .neq("status", "cancelled")
          .limit(1),
      ]);

      const totalBalance = (oldDues || []).reduce((sum: number, d: any) => sum + Number(d.balance_paise || 0), 0);
      if (totalBalance > 0 && (!alreadyCarried || alreadyCarried.length === 0)) {
        const [{ data: prevHeadRow }, { data: srcAyRow }] = await Promise.all([
          client.from("fee_heads").select("id").eq("school_id", schoolId).eq("code", "prev_year_dues").maybeSingle(),
          client.from("academic_years").select("label").eq("school_id", schoolId).eq("id", input.source_academic_year_id).maybeSingle(),
        ]);
        const resolvedHeadId = prevHeadRow?.id || carryHead.id;
        const srcLabel = srcAyRow?.label || "Previous Session";
        duesCarried = totalBalance;
        const newCfDueId = crypto.randomUUID();
        const nowIso = new Date().toISOString();

        const { error: cfErr } = await client.from("student_dues").insert({
          id: newCfDueId,
          school_id: schoolId,
          student_id: entry.student_id,
          academic_year_id: input.target_academic_year_id,
          fee_head_id: resolvedHeadId,
          source: "carry_forward",
          source_ref: batch.id,
          description: `Previous Academic Session Carried Forward Balance (${srcLabel})`,
          gross_paise: totalBalance,
          concession_paise: 0,
          net_paise: totalBalance,
          paid_paise: 0,
          balance_paise: totalBalance,
          due_date: nowIso.split("T")[0],
          status: "pending",
          created_by: userId,
          created_at: nowIso,
          updated_at: nowIso,
        });

        if (!cfErr) {
          await client
            .from("student_dues")
            .update({ status: "carried_forward", updated_at: nowIso })
            .eq("school_id", schoolId)
            .in("id", (oldDues || []).map((d: any) => d.id));

          await client.from("fee_ledger").insert([
            {
              id: crypto.randomUUID(),
              school_id: schoolId,
              student_id: entry.student_id,
              academic_year_id: input.source_academic_year_id,
              due_id: (oldDues || [])[0]?.id || null,
              entry_type: "carry_forward",
              amount_paise: -totalBalance,
              note: `Carried forward via Promotion (${srcLabel})`,
              created_by: userId,
              created_at: nowIso,
            },
            {
              id: crypto.randomUUID(),
              school_id: schoolId,
              student_id: entry.student_id,
              academic_year_id: input.target_academic_year_id,
              due_id: newCfDueId,
              entry_type: "due_created",
              amount_paise: totalBalance,
              note: `[PREVIOUS_YEAR_BALANCE] Carried forward via Promotion from ${srcLabel}`,
              created_by: userId,
              created_at: nowIso,
            },
          ]);

          await client
            .from("students")
            .update({ previous_year_balance_paise: totalBalance })
            .eq("school_id", schoolId)
            .eq("id", entry.student_id);
        }
      }
    }

    recordsToInsert.push({
      school_id: schoolId,
      batch_id: batch.id,
      student_id: entry.student_id,
      source_academic_year_id: input.source_academic_year_id,
      target_academic_year_id: input.target_academic_year_id,
      source_enrollment_id: entry.source_enrollment_id,
      target_enrollment_id: targetEnrollmentId,
      source_class_id: input.source_class_id,
      target_class_id: entry.target_class_id || null,
      target_section_id: entry.target_section_id || null,
      decision: entry.decision,
      override_reason: entry.override_reason || null,
      carry_forward_dues_paise: duesCarried,
      decided_by: userId,
    });
  }

  if (recordsToInsert.length > 0) {
    await client.from("promotion_records").insert(recordsToInsert);
  }

  return { data: { batch_id: batch.id, processed: recordsToInsert.length } };
}

export async function listPromotionHistory(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<ServiceResult<any[]>> {
  const [batchesRes, yearsRes] = await Promise.all([
    client.from("promotion_batches").select("*").eq("school_id", schoolId).order("created_at", { ascending: false }),
    client.from("academic_years").select("id, label").eq("school_id", schoolId),
  ]);
  if (batchesRes.error) return mapDbError(batchesRes.error, "Failed to load promotion history.");
  const yMap = new Map<string, string>((yearsRes.data || []).map((y: any) => [y.id, y.label]));
  return {
    data: (batchesRes.data || []).map((b: any) => ({
      ...b,
      from_year_label: yMap.get(b.from_year_id) || "",
      to_year_label: yMap.get(b.to_year_id) || "",
    })),
  };
}
