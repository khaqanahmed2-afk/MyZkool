/**
 * Phase 1 Test Suite: Academic Foundation
 * Covers:
 * 1. Shared Zod validation schemas (sessions, terms, calendar events, working days, classes, sections, subjects, allocations)
 * 2. Granular RBAC permissions & role normalization (owner, admin/school_admin, exam_controller, teacher, accountant)
 * 3. Cross-tenant middleware isolation (requireSchoolContext 401/403 enforcement)
 * 4. Migration & route contract verification
 */

import express from "express";
import http from "http";
import {
  academicSessionCreateSchema,
  academicTermSchema,
  academicCalendarEventSchema,
  workingDaysUpdateSchema,
  classCreateSchema,
  sectionCreateSchema,
  subjectCreateSchema,
  classSubjectUpsertSchema,
  teacherSubjectAssignSchema,
} from "../packages/shared/src/schemas/academics";
import {
  hasPermission,
  normalizePermissionRole,
} from "../packages/shared/src/permissions";
import { requireSchoolContext } from "../src/middleware/auth";
import { requirePermission } from "../src/middleware/permissions";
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
  console.log("MYZKOOL PHASE 1: ACADEMIC FOUNDATION TEST SUITE");
  console.log("==================================================================\n");

  const validSchoolId = "11111111-1111-4111-8111-111111111111";
  const otherSchoolId = "22222222-2222-4222-8222-222222222222";
  const validYearId = "33333333-3333-4333-8333-333333333333";
  const validClassId = "44444444-4444-4444-8444-444444444444";
  const validSectionId = "55555555-5555-4555-8555-555555555555";
  const validSubjectId = "66666666-6666-4666-8666-666666666666";
  const validStaffId = "77777777-7777-4777-8777-777777777777";

  // 1. Zod Validation Schemas
  console.log("1. Shared Zod Validation Schemas:");
  {
    const validSession = academicSessionCreateSchema.safeParse({
      start_year: 2026,
      end_year: 2027,
      label: "2026–2027",
      start_date: "2026-04-01",
      end_date: "2027-03-31",
      status: "active",
      academic_year_format: "apr_mar",
    });
    assert(validSession.success === true, "Valid Apr-Mar academic session passes Zod validation");

    const invalidDateOrder = academicSessionCreateSchema.safeParse({
      start_year: 2026,
      end_year: 2027,
      label: "2026–2027",
      start_date: "2027-04-01",
      end_date: "2026-03-31",
    });
    assert(invalidDateOrder.success === false, "Session with end_date <= start_date is rejected");

    const invalidYearOrder = academicSessionCreateSchema.safeParse({
      start_year: 2027,
      end_year: 2026,
      label: "2027–2026",
      start_date: "2026-04-01",
      end_date: "2027-03-31",
    });
    assert(invalidYearOrder.success === false, "Session with end_year < start_year is rejected");

    const validTerm = academicTermSchema.safeParse({
      academic_year_id: validYearId,
      name: "Term 1",
      code: "T1",
      sort_order: 1,
      start_date: "2026-04-01",
      end_date: "2026-09-30",
    });
    assert(validTerm.success === true, "Valid academic term passes validation");

    const invalidTerm = academicTermSchema.safeParse({
      academic_year_id: validYearId,
      name: "Term 1",
      start_date: "2026-09-30",
      end_date: "2026-04-01",
    });
    assert(invalidTerm.success === false, "Term with end_date < start_date is rejected");

    const validEvent = academicCalendarEventSchema.safeParse({
      academic_year_id: validYearId,
      event_type: "holiday",
      title: "Independence Day",
      start_date: "2026-08-15",
      end_date: "2026-08-15",
      is_holiday: true,
    });
    assert(validEvent.success === true, "Valid calendar event passes validation");

    const validWorkingDays = workingDaysUpdateSchema.safeParse({
      academic_year_id: validYearId,
      days: [
        { weekday: 1, is_working: true, label: "Monday" },
        { weekday: 0, is_working: false, label: "Sunday" },
      ],
    });
    assert(validWorkingDays.success === true, "Valid working days payload passes validation");

    const validClass = classCreateSchema.safeParse({
      academic_year_id: validYearId,
      name: "Class 10",
      code: "C10",
      initial_sections: ["A", "B"],
    });
    assert(validClass.success === true, "Valid class creation payload passes validation");

    const validSection = sectionCreateSchema.safeParse({
      academic_year_id: validYearId,
      class_id: validClassId,
      name: "A",
      capacity: 45,
      room_no: "Room 101",
    });
    assert(validSection.success === true, "Valid section payload passes validation");

    const validSubject = subjectCreateSchema.safeParse({
      academic_year_id: validYearId,
      name: "Physics",
      code: "PHY",
      subject_type: "compulsory",
      theory_applicable: true,
      practical_applicable: true,
    });
    assert(validSubject.success === true, "Valid subject payload passes validation");

    const validClassSubject = classSubjectUpsertSchema.safeParse({
      academic_year_id: validYearId,
      class_id: validClassId,
      subject_id: validSubjectId,
      category: "elective",
      periods_per_week: 6,
    });
    assert(validClassSubject.success === true, "Valid class-subject mapping passes validation");

    const validTeacherAlloc = teacherSubjectAssignSchema.safeParse({
      academic_year_id: validYearId,
      section_id: validSectionId,
      subject_id: validSubjectId,
      staff_id: validStaffId,
      periods_per_week: 6,
    });
    assert(validTeacherAlloc.success === true, "Valid teacher-subject allocation passes validation");
  }

  // 2. RBAC & Role Normalization
  console.log("\n2. RBAC & Role Normalization:");
  {
    assert(normalizePermissionRole("school_admin") === "admin", "school_admin normalizes to admin");
    assert(normalizePermissionRole("super_admin") === "owner", "super_admin normalizes to owner");
    assert(normalizePermissionRole("exam_controller") === "exam_controller", "exam_controller role supported");

    assert(hasPermission("school_admin", "academics.classes.manage") === true, "school_admin can manage classes");
    assert(hasPermission("school_admin", "academics.subjects.manage") === true, "school_admin can manage subjects");
    assert(hasPermission("teacher", "academics.read") === true, "teacher can read academics");
    assert(hasPermission("teacher", "academics.classes.manage") === false, "teacher cannot manage classes");
    assert(hasPermission("teacher", "academics.config.manage") === false, "teacher cannot manage sessions");
    assert(hasPermission("exam_controller", "exams.results.publish") === true, "exam_controller can publish results");
    assert(hasPermission("exam_controller", "academics.classes.manage") === false, "exam_controller cannot manage classes");
    assert(hasPermission("accountant", "academics.classes.manage") === false, "accountant cannot manage classes");
  }

  // 3. Cross-Tenant Isolation & Permission Enforcement in Express Routes
  console.log("\n3. Cross-Tenant & RBAC Express Middleware Enforcement:");
  {
    const app = express();
    app.use(express.json());

    // Test harness injecting authenticated context only when header x-test-auth is set
    app.use((req, _res, next) => {
      const testAuth = req.headers["x-test-auth"];
      if (testAuth === "school_a_admin") {
        (req as any).schoolId = validSchoolId;
        (req as any).user = { id: "user-a", role: "school_admin", school_id: validSchoolId };
        (req as any).userRole = "school_admin";
      } else if (testAuth === "school_a_teacher") {
        (req as any).schoolId = validSchoolId;
        (req as any).user = { id: "teacher-a", role: "teacher", school_id: validSchoolId };
        (req as any).userRole = "teacher";
      }
      next();
    });

    app.use("/api/academics", academicsRouter);

    // Direct isolated test route for requireSchoolContext + requirePermission
    app.post(
      "/test-guard",
      requireSchoolContext,
      requirePermission("academics.classes.manage"),
      (_req, res) => res.json({ ok: true })
    );

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });

    try {
      const port = (server.address() as any).port;
      const baseUrl = `http://127.0.0.1:${port}`;

      // Unauthenticated request -> 401
      const unauthRes = await fetch(`${baseUrl}/api/academics/sessions`);
      assert(unauthRes.status === 401, "Unauthenticated request to /api/academics/sessions returns 401");

      // Cross-tenant x-school-id header mismatch -> 403
      const crossHeaderRes = await fetch(`${baseUrl}/api/academics/sessions`, {
        headers: {
          "x-test-auth": "school_a_admin",
          "x-school-id": otherSchoolId,
        },
      });
      assert(crossHeaderRes.status === 403, "Mismatched x-school-id header rejected with 403 CROSS_TENANT_FORBIDDEN");

      // Teacher attempting admin mutation -> 403 FORBIDDEN
      const teacherForbiddenRes = await fetch(`${baseUrl}/test-guard`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-test-auth": "school_a_teacher",
        },
        body: JSON.stringify({ name: "Class X" }),
      });
      assert(teacherForbiddenRes.status === 403, "Teacher attempting academics.classes.manage returns 403");

      // Admin passing guard -> 200
      const adminOkRes = await fetch(`${baseUrl}/test-guard`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-test-auth": "school_a_admin",
        },
        body: JSON.stringify({ name: "Class X" }),
      });
      assert(adminOkRes.status === 200, "Authenticated school_admin passes guard with 200");

      // Invalid Zod payload returns 400 VALIDATION_ERROR
      const badPayloadRes = await fetch(`${baseUrl}/api/academics/classes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-test-auth": "school_a_admin",
        },
        body: JSON.stringify({ academic_year_id: "not-a-uuid", name: "" }),
      });
      assert(badPayloadRes.status === 400, "Invalid class payload returns 400 VALIDATION_ERROR");
    } finally {
      server.close();
    }
  }

  console.log("\n==================================================================");
  console.log(`SUMMARY: ${passed} passed, ${failed} failed`);
  console.log("==================================================================\n");

  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Unhandled test error:", err);
  process.exit(1);
});
