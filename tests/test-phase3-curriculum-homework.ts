/**
 * Phase 3 Test Suite: Syllabus, Lesson Plans, Homework & Academic Reports
 */

import express from "express";
import http from "http";
import ExcelJS from "exceljs";
import {
  syllabusCreateSchema,
  syllabusProgressUpsertSchema,
  lessonPlanCreateSchema,
  homeworkCreateSchema,
  homeworkSubmissionUpsertSchema,
} from "../packages/shared/src/schemas/curriculumOps";
import { exportAcademicReportWorkbook } from "../src/services/curriculumOpsService";
import { academicsRouter } from "../src/routes/academicsRoutes";

let passed = 0;
let failed = 0;

function assert(condition: boolean, name: string, detail?: string) {
  if (condition) {
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}${detail ? ` (${detail})` : ""}`);
    failed++;
  }
}

async function runTests() {
  console.log("==================================================================");
  console.log("MYZKOOL PHASE 3: CURRICULUM, HOMEWORK & REPORTS TEST SUITE");
  console.log("==================================================================\n");

  const ayId = "11111111-1111-4111-8111-111111111111";
  const clsId = "22222222-2222-4222-8222-222222222222";
  const secId = "33333333-3333-4333-8333-333333333333";
  const subId = "44444444-4444-4444-8444-444444444444";
  const chId = "55555555-5555-4555-8555-555555555555";
  const stuId = "66666666-6666-4666-8666-666666666666";
  const enrId = "77777777-7777-4777-8777-777777777777";

  console.log("1. Phase 3 Zod Schemas:");
  {
    assert(
      syllabusCreateSchema.safeParse({
        academic_year_id: ayId,
        class_id: clsId,
        subject_id: subId,
        title: "Class 10 Physics",
      }).success === true,
      "Valid syllabus payload passes"
    );

    assert(
      syllabusProgressUpsertSchema.safeParse({
        academic_year_id: ayId,
        section_id: secId,
        chapter_id: chId,
        status: "completed",
        periods_taken: 6,
      }).success === true,
      "Section-wise syllabus progress update passes"
    );

    assert(
      lessonPlanCreateSchema.safeParse({
        academic_year_id: ayId,
        section_id: secId,
        subject_id: subId,
        title: "Newton's Second Law",
        teaching_date: "2026-07-10",
        status: "submitted",
      }).success === true,
      "Valid lesson plan payload passes"
    );

    assert(
      homeworkCreateSchema.safeParse({
        academic_year_id: ayId,
        subject_id: subId,
        title: "Worksheet 1",
        instructions: "Solve Q1-Q10",
        assignment_date: "2026-07-15",
        due_date: "2026-07-10",
        targets: [{ class_id: clsId, section_id: secId }],
      }).success === false,
      "Homework with due_date before assignment_date is rejected"
    );

    assert(
      homeworkCreateSchema.safeParse({
        academic_year_id: ayId,
        subject_id: subId,
        title: "Worksheet 1",
        instructions: "Solve Q1-Q10",
        assignment_date: "2026-07-10",
        due_date: "2026-07-15",
        submission_mode: "offline",
        targets: [{ class_id: clsId, section_id: secId }],
      }).success === true,
      "Valid multi-section homework payload passes"
    );

    assert(
      homeworkSubmissionUpsertSchema.safeParse({
        homework_id: "88888888-8888-4888-8888-888888888888",
        entries: [{ student_id: stuId, student_enrollment_id: enrId, status: "reviewed", marks_obtained: 9.5 }],
      }).success === true,
      "Valid homework submission tracking payload passes"
    );
  }

  console.log("\n2. ExcelJS Academic Report Export:");
  {
    const buf = await exportAcademicReportWorkbook({
      classStrength: [{ class_name: "Class 10", section_name: "A", capacity: 40, enrolled_students: 36, occupancy_pct: 90, class_teacher: "Asha" }],
      teacherWorkload: [{ staff_id: "t1", teacher_name: "Asha", employee_code: "EMP01", assigned_subjects: 2, weekly_periods: 18 }],
      syllabusSummary: [{ class_name: "Class 10", section_name: "A", subject_name: "Physics", total_chapters: 10, completed_chapters: 5, in_progress_chapters: 2, completion_pct: 50 }],
      lessonPlanSummary: [{ teacher_name: "Asha", total_plans: 4, approved_or_completed: 3, pending_approval: 1 }],
      homeworkSummary: [{ title: "HW 1", subject_name: "Physics", due_date: "2026-08-01", status: "published", submitted_count: 30, total_target_students: 36 }],
      subjectAllocation: [{ class_name: "Class 10", section_name: "A", subject_name: "Physics", category: "compulsory", teacher_name: "Asha", periods_per_week: 6 }],
      promotionSummary: [{ batch_id: "b1", from_year_label: "2025-2026", to_year_label: "2026-2027", promoted: 35, retained: 1, graduated: 0, held: 0, created_at: "2026-04-01" }],
    });

    assert(Buffer.isBuffer(buf) && buf.length > 500, "ExcelJS returns non-empty XLSX buffer");

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    assert(wb.worksheets.length === 7, "Workbook contains all 7 academic report sheets");
    assert(wb.getWorksheet("Class Strength")?.rowCount === 2, "Class Strength sheet has header + data row");
  }

  console.log("\n3. Phase 3 Express Route Guards:");
  {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      const role = req.headers["x-test-role"] as string | undefined;
      if (role) {
        req.user = { id: `user-${role}`, role, school_id: ayId };
        req.schoolId = ayId;
        req.userRole = role;
      }
      next();
    });
    app.use("/api/academics", academicsRouter);

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const port = (server.address() as any).port;

    const callApi = async (path: string, method = "GET", headers: Record<string, string> = {}, body?: any) => {
      const r = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: { "Content-Type": "application/json", ...headers },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: r.status };
    };

    try {
      const accReports = await callApi(`/api/academics/reports?academicYearId=${ayId}`, "GET", {
        "x-test-role": "accountant",
      });
      assert(accReports.status === 403, "Accountant cannot view academic reports (403)");

      const teacherApproveLp = await callApi(
        `/api/academics/lesson-plans/${clsId}/transition`,
        "POST",
        { "x-test-role": "teacher" },
        { action: "approved" }
      );
      assert(teacherApproveLp.status === 403, "Teacher cannot approve lesson plans (403)");

      const teacherBadHw = await callApi(
        `/api/academics/homework`,
        "POST",
        { "x-test-role": "teacher" },
        { academic_year_id: ayId, title: "X" }
      );
      assert(teacherBadHw.status === 400, "Teacher sending invalid homework payload receives 400");
    } finally {
      server.close();
    }
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Phase 3 test runner error:", err);
  process.exit(1);
});
