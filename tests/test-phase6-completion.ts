/**
 * Phase 6 Test Suite: Report Cards, Exam Analytics & Student Promotion
 */

import express from "express";
import http from "http";
import ExcelJS from "exceljs";
import {
  reportCardTemplateUpsertSchema,
  reportCardRemarkUpsertSchema,
  promotionExecuteSchema,
} from "../packages/shared/src/schemas/completion";
import { exportExamAnalyticsWorkbook } from "../src/services/reportCardAndPromotionService";
import { academicsRouter } from "../src/routes/academicsRoutes";
import { examinationsRouter } from "../src/routes/examinationsRoutes";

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
  console.log("MYZKOOL PHASE 6: REPORT CARDS, EXAM ANALYTICS & PROMOTION SUITE");
  console.log("==================================================================\n");

  const ay1 = "11111111-1111-4111-8111-111111111111";
  const ay2 = "11111111-1111-4111-8111-111111111112";
  const cls1 = "22222222-2222-4222-8222-222222222221";
  const cls2 = "22222222-2222-4222-8222-222222222222";
  const stu1 = "33333333-3333-4333-8333-333333333331";
  const enr1 = "44444444-4444-4444-8444-444444444441";
  const ex1 = "55555555-5555-4555-8555-555555555551";

  console.log("1. Phase 6 Zod Schemas:");
  {
    assert(
      reportCardTemplateUpsertSchema.safeParse({ name: "Standard Report Card", show_attendance: true }).success === true,
      "Valid report card template passes"
    );

    assert(
      reportCardRemarkUpsertSchema.safeParse({
        exam_id: ex1,
        student_id: stu1,
        class_teacher_remark: "Consistent performer",
      }).success === true,
      "Valid report card remark passes"
    );

    assert(
      promotionExecuteSchema.safeParse({
        source_academic_year_id: ay1,
        target_academic_year_id: ay1,
        source_class_id: cls1,
        entries: [{ student_id: stu1, source_enrollment_id: enr1, decision: "promote", target_class_id: cls2 }],
      }).success === false,
      "Same source and target academic session rejected"
    );

    assert(
      promotionExecuteSchema.safeParse({
        source_academic_year_id: ay1,
        target_academic_year_id: ay2,
        source_class_id: cls1,
        carry_forward_fee_dues: true,
        entries: [{ student_id: stu1, source_enrollment_id: enr1, decision: "promote", target_class_id: cls2 }],
      }).success === true,
      "Valid cross-session promotion payload passes"
    );
  }

  console.log("\n2. Exam Analytics ExcelJS Export:");
  {
    const buf = await exportExamAnalyticsWorkbook({
      examName: "Half Yearly 2026",
      classStats: [{ class_name: "Class 10", total_students: 40, passed_count: 38, compartment_count: 2, failed_count: 0, pass_pct: 95, average_pct: 78.5, highest_pct: 97 }],
      subjectStats: [{ class_name: "Class 10", subject_name: "Math", appeared_count: 40, passed_count: 38, absent_count: 0, average_marks: 79, highest_marks: 99, pass_pct: 95 }],
      toppers: [{ rank: 1, student_name: "Aarav", admission_no: "ADM1", class_name: "Class 10", section_name: "A", percentage: 97, overall_grade: "A1" }],
    });
    assert(Buffer.isBuffer(buf) && buf.length > 500, "Exam analytics workbook buffer generated");

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    assert(wb.worksheets.length === 3, "Exam analytics workbook contains all 3 worksheets");
  }

  console.log("\n3. Phase 6 RBAC Route Guards:");
  {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      const role = req.headers["x-test-role"] as string | undefined;
      if (role) {
        req.user = { id: `u-${role}`, role, school_id: ay1 };
        req.schoolId = ay1;
        req.userRole = role;
      }
      next();
    });
    app.use("/api/academics", academicsRouter);
    app.use("/api/examinations", examinationsRouter);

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
      const teacherPromote = await callApi(
        `/api/academics/promotion/execute`,
        "POST",
        { "x-test-role": "teacher" },
        { source_academic_year_id: ay1, target_academic_year_id: ay2, source_class_id: cls1, entries: [] }
      );
      assert(teacherPromote.status === 403, "Teacher cannot execute student promotion (403)");

      const accExamReports = await callApi(`/api/examinations/reports/analytics?examId=${ex1}`, "GET", {
        "x-test-role": "accountant",
      });
      assert(accExamReports.status === 403, "Accountant cannot view examination analytics (403)");

      const adminBadPromote = await callApi(
        `/api/academics/promotion/execute`,
        "POST",
        { "x-test-role": "school_admin" },
        { source_academic_year_id: ay1, target_academic_year_id: ay1, source_class_id: cls1, entries: [] }
      );
      assert(adminBadPromote.status === 400, "Admin receives 400 when source and target years match");
    } finally {
      server.close();
    }
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Phase 6 test error:", err);
  process.exit(1);
});
