/**
 * Phase 4 Test Suite: Examination Setup, Schedule Conflicts & Admit Cards
 */

import express from "express";
import http from "http";
import {
  examTypeCreateSchema,
  examCreateSchema,
  examSubjectConfigSchema,
  examScheduleEntryCreateSchema,
  validateExamScheduleConflicts,
} from "../packages/shared/src/schemas/examinations";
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
  console.log("MYZKOOL PHASE 4: EXAMINATION FOUNDATION TEST SUITE");
  console.log("==================================================================\n");

  const ayId = "11111111-1111-4111-8111-111111111111";
  const etId = "22222222-2222-4222-8222-222222222222";
  const exId = "33333333-3333-4333-8333-333333333333";
  const cls1 = "44444444-4444-4444-8444-444444444441";
  const cls2 = "44444444-4444-4444-8444-444444444442";
  const sub1 = "55555555-5555-4555-8555-555555555551";
  const sub2 = "55555555-5555-4555-8555-555555555552";
  const room1 = "66666666-6666-4666-8666-666666666661";

  console.log("1. Examination Zod Schemas:");
  {
    assert(
      examTypeCreateSchema.safeParse({ name: "Half Yearly", code: "HY", default_weightage_pct: 50 }).success === true,
      "Valid exam type passes validation"
    );

    assert(
      examCreateSchema.safeParse({
        academic_year_id: ayId,
        exam_type_id: etId,
        name: "Annual Exam",
        start_date: "2027-03-20",
        end_date: "2027-03-10",
        class_ids: [cls1],
      }).success === false,
      "Exam with end_date < start_date is rejected"
    );

    assert(
      examSubjectConfigSchema.safeParse({
        exam_id: exId,
        class_id: cls1,
        subject_id: sub1,
        max_marks: 100,
        passing_marks: 33,
        components: [
          { name: "Theory", component_type: "theory", max_marks: 80, passing_marks: 27, weightage_pct: 100 },
          { name: "Practical", component_type: "practical", max_marks: 20, passing_marks: 6, weightage_pct: 100 },
        ],
      }).success === true,
      "Subject with matching Theory (80) + Practical (20) = 100 passes"
    );

    assert(
      examSubjectConfigSchema.safeParse({
        exam_id: exId,
        class_id: cls1,
        subject_id: sub1,
        max_marks: 100,
        passing_marks: 33,
        components: [
          { name: "Theory", component_type: "theory", max_marks: 70, passing_marks: 25, weightage_pct: 100 },
          { name: "Practical", component_type: "practical", max_marks: 20, passing_marks: 6, weightage_pct: 100 },
        ],
      }).success === false,
      "Subject where component sum != max_marks (90 != 100) is rejected"
    );

    assert(
      examScheduleEntryCreateSchema.safeParse({
        exam_id: exId,
        class_id: cls1,
        subject_id: sub1,
        exam_date: "2026-10-10",
        start_time: "12:00",
        end_time: "09:00",
      }).success === false,
      "Schedule entry with end_time <= start_time is rejected"
    );
  }

  console.log("\n2. Exam Schedule Conflict Detector:");
  {
    const existing = [
      {
        id: "sch-1",
        class_id: cls1,
        subject_id: sub1,
        exam_date: "2026-10-10",
        start_time: "09:00",
        end_time: "12:00",
        room_id: room1,
      },
    ];

    const classOverlap = validateExamScheduleConflicts({
      candidate: { class_id: cls1, subject_id: sub2, exam_date: "2026-10-10", start_time: "11:00", end_time: "13:00" },
      existingEntries: existing,
    });
    assert(
      !classOverlap.valid && classOverlap.conflicts.some((c) => c.code === "CLASS_DATE_OVERLAP"),
      "Blocks overlapping papers for same class on same date"
    );

    const roomOverlap = validateExamScheduleConflicts({
      candidate: { class_id: cls2, subject_id: sub2, exam_date: "2026-10-10", start_time: "10:00", end_time: "11:30", room_id: room1 },
      existingEntries: existing,
    });
    assert(
      !roomOverlap.valid && roomOverlap.conflicts.some((c) => c.code === "ROOM_CONFLICT"),
      "Blocks allocating same room to overlapping papers"
    );

    const cleanSlot = validateExamScheduleConflicts({
      candidate: { class_id: cls1, subject_id: sub2, exam_date: "2026-10-12", start_time: "09:00", end_time: "12:00", room_id: room1 },
      existingEntries: existing,
    });
    assert(cleanSlot.valid === true, "Allows paper on different date");
  }

  console.log("\n3. Examination Express Route RBAC Guards:");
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
      const unauth = await callApi(`/api/examinations/types`);
      assert(unauth.status === 401, "Unauthenticated request to /api/examinations/types returns 401");

      const teacherCreateExam = await callApi(
        `/api/examinations/exams`,
        "POST",
        { "x-test-role": "teacher" },
        { academic_year_id: ayId, exam_type_id: etId, name: "X", class_ids: [cls1] }
      );
      assert(teacherCreateExam.status === 403, "Teacher cannot create examinations (403)");

      const examControllerBadPayload = await callApi(
        `/api/examinations/exams`,
        "POST",
        { "x-test-role": "exam_controller" },
        { academic_year_id: ayId, name: "X" }
      );
      assert(examControllerBadPayload.status === 400, "exam_controller passes RBAC & gets 400 validation error");
    } finally {
      server.close();
    }
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Phase 4 test error:", err);
  process.exit(1);
});
