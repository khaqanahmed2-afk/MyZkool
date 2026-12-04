/**
 * Phase 5 Test Suite: Assessment Engine (Grading, Marks Entry, Result Computation)
 */

import express from "express";
import http from "http";
import {
  validateGradeBoundaries,
  gradingSchemeCreateSchema,
  weightageRulesSaveSchema,
  computeStudentExamResult,
} from "../packages/shared/src/schemas/assessmentEngine";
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
  console.log("MYZKOOL PHASE 5: ASSESSMENT ENGINE TEST SUITE");
  console.log("==================================================================\n");

  const ayId = "11111111-1111-4111-8111-111111111111";
  const ex1 = "22222222-2222-4222-8222-222222222221";
  const ex2 = "22222222-2222-4222-8222-222222222222";

  const boundaries = [
    { grade_label: "A1", min_percentage: 91, max_percentage: 100, grade_point: 10 },
    { grade_label: "A2", min_percentage: 81, max_percentage: 90, grade_point: 9 },
    { grade_label: "B", min_percentage: 61, max_percentage: 80, grade_point: 7 },
    { grade_label: "C", min_percentage: 33, max_percentage: 60, grade_point: 5 },
    { grade_label: "E", min_percentage: 0, max_percentage: 32, grade_point: 0 },
  ];

  console.log("1. Grade Scale & Weightage Validation:");
  {
    assert(validateGradeBoundaries(boundaries).valid === true, "Contiguous 0-100 grade boundaries pass");

    const overlap = validateGradeBoundaries([
      { grade_label: "A", min_percentage: 50, max_percentage: 100 },
      { grade_label: "B", min_percentage: 0, max_percentage: 55 },
    ]);
    assert(overlap.valid === false, "Overlapping grade boundaries rejected");

    const gap = validateGradeBoundaries([
      { grade_label: "A", min_percentage: 60, max_percentage: 100 },
      { grade_label: "B", min_percentage: 0, max_percentage: 40 },
    ]);
    assert(gap.valid === false, "Grade scale with gap (40-60) rejected");

    assert(
      gradingSchemeCreateSchema.safeParse({
        name: "Default CBSE-style",
        scheme_type: "percentage",
        boundaries,
      }).success === true,
      "Valid grading scheme schema passes"
    );

    assert(
      weightageRulesSaveSchema.safeParse({
        academic_year_id: ayId,
        rule_group_name: "Final",
        items: [
          { exam_id: ex1, weightage_pct: 40 },
          { exam_id: ex2, weightage_pct: 50 },
        ],
      }).success === false,
      "Weightage rules not summing to 100% rejected"
    );

    assert(
      weightageRulesSaveSchema.safeParse({
        academic_year_id: ayId,
        rule_group_name: "Final",
        items: [
          { exam_id: ex1, weightage_pct: 40 },
          { exam_id: ex2, weightage_pct: 60 },
        ],
      }).success === true,
      "Weightage rules summing to 100% pass"
    );
  }

  console.log("\n2. Deterministic Result Computation Engine:");
  {
    const baseRule = {
      min_overall_percentage: 33,
      require_subject_pass: true,
      require_component_pass: true,
      max_compartment_subjects: 2,
      grace_marks_limit: 0,
    };

    const passRes = computeStudentExamResult({
      student_id: "s-pass",
      eligibility_status: "eligible",
      subjects: [
        {
          subject_id: "sub-math",
          max_marks: 100,
          passing_marks: 33,
          is_optional: false,
          include_in_result: true,
          components: [],
          direct_marks_obtained: 92,
          direct_attendance_status: "present",
        },
        {
          subject_id: "sub-phy",
          max_marks: 100,
          passing_marks: 33,
          is_optional: false,
          include_in_result: true,
          components: [
            { component_id: "c1", name: "Theory", max_marks: 80, passing_marks: 27, marks_obtained: 68, attendance_status: "present" },
            { component_id: "c2", name: "Practical", max_marks: 20, passing_marks: 6, marks_obtained: 18, attendance_status: "present" },
          ],
          direct_marks_obtained: null,
          direct_attendance_status: "present",
        },
      ],
      passingRule: baseRule,
      boundaries,
    });
    assert(
      passRes.result_status === "pass" && passRes.total_obtained === 178 && passRes.percentage === 89 && passRes.overall_grade === "A2",
      "Computes Theory+Practical pass result, percentage, and grade accurately"
    );

    const compRes = computeStudentExamResult({
      student_id: "s-comp",
      eligibility_status: "eligible",
      subjects: [
        { subject_id: "s1", max_marks: 100, passing_marks: 33, is_optional: false, include_in_result: true, components: [], direct_marks_obtained: 80, direct_attendance_status: "present" },
        { subject_id: "s2", max_marks: 100, passing_marks: 33, is_optional: false, include_in_result: true, components: [], direct_marks_obtained: 20, direct_attendance_status: "present" },
      ],
      passingRule: baseRule,
      boundaries,
    });
    assert(compRes.result_status === "compartment", "Marks student as compartment when 1 required subject fails (<=2)");

    const graceRes = computeStudentExamResult({
      student_id: "s-grace",
      eligibility_status: "eligible",
      subjects: [
        { subject_id: "s1", max_marks: 100, passing_marks: 33, is_optional: false, include_in_result: true, components: [], direct_marks_obtained: 70, direct_attendance_status: "present" },
        { subject_id: "s2", max_marks: 100, passing_marks: 33, is_optional: false, include_in_result: true, components: [], direct_marks_obtained: 30, direct_attendance_status: "present" },
      ],
      passingRule: { ...baseRule, grace_marks_limit: 5 },
      boundaries,
    });
    assert(graceRes.result_status === "pass" && graceRes.subjects[1].marks_obtained === 33, "Applies grace marks pool to rescue borderline student");

    const absentRes = computeStudentExamResult({
      student_id: "s-absent",
      eligibility_status: "eligible",
      subjects: [
        { subject_id: "s1", max_marks: 100, passing_marks: 33, is_optional: false, include_in_result: true, components: [], direct_marks_obtained: null, direct_attendance_status: "absent" },
      ],
      passingRule: baseRule,
      boundaries,
    });
    assert(
      absentRes.result_status === "absent" && absentRes.subjects[0].marks_obtained === null,
      "Keeps absent distinct from numeric 0 marks"
    );

    const withheldRes = computeStudentExamResult({
      student_id: "s-wh",
      eligibility_status: "withheld",
      subjects: [
        { subject_id: "s1", max_marks: 100, passing_marks: 33, is_optional: false, include_in_result: true, components: [], direct_marks_obtained: 85, direct_attendance_status: "present" },
      ],
      passingRule: baseRule,
      boundaries,
    });
    assert(withheldRes.result_status === "withheld", "Withheld eligibility yields withheld result status");
  }

  console.log("\n3. Phase 5 Route RBAC & Approval Guards:");
  {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      const role = req.headers["x-test-role"] as string | undefined;
      if (role) {
        req.user = { id: `u-${role}`, role, school_id: ayId };
        req.schoolId = ayId;
        req.userRole = role;
      }
      next();
    });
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
      const teacherLock = await callApi(
        `/api/examinations/marks/batches/${ex1}/transition`,
        "POST",
        { "x-test-role": "teacher" },
        { action: "locked" }
      );
      assert(teacherLock.status === 403, "Teacher cannot lock marks batch (403)");

      const teacherPublish = await callApi(
        `/api/examinations/results/runs/${ex1}/publish`,
        "POST",
        { "x-test-role": "teacher" },
        {}
      );
      assert(teacherPublish.status === 403, "Teacher cannot publish exam results (403)");

      const ecBadCompute = await callApi(
        `/api/examinations/results/compute`,
        "POST",
        { "x-test-role": "exam_controller" },
        { exam_id: ex1 }
      );
      assert(ecBadCompute.status === 400, "exam_controller reaches result compute validation (400 when class_id missing)");
    } finally {
      server.close();
    }
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Phase 5 test error:", err);
  process.exit(1);
});
