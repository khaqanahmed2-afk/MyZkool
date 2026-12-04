/**
 * Phase 2 Test Suite: Timetable Management & Academic Overview
 */

import express from "express";
import http from "http";
import {
  periodTemplateCreateSchema,
  timetableVersionCreateSchema,
  timetableEntryUpsertSchema,
  teacherSubstitutionCreateSchema,
  validateTimetableEntryConflicts,
} from "../packages/shared/src/schemas/timetable";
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
  console.log("MYZKOOL PHASE 2: TIMETABLE & ACADEMIC OVERVIEW TEST SUITE");
  console.log("==================================================================\n");

  const ayId = "11111111-1111-4111-8111-111111111111";
  const verId = "22222222-2222-4222-8222-222222222222";
  const sec1 = "33333333-3333-4333-8333-333333333331";
  const sec2 = "33333333-3333-4333-8333-333333333332";
  const sub1 = "44444444-4444-4444-8444-444444444441";
  const sub2 = "44444444-4444-4444-8444-444444444442";
  const staff1 = "55555555-5555-4555-8555-555555555551";
  const staff2 = "55555555-5555-4555-8555-555555555552";
  const p1 = "66666666-6666-4666-8666-666666666661";
  const pOverlap = "66666666-6666-4666-8666-666666666662";
  const pBreak = "66666666-6666-4666-8666-666666666663";
  const p2 = "66666666-6666-4666-8666-666666666664";

  // 1. Zod Schemas
  console.log("1. Phase 2 Shared Zod Schemas:");
  {
    const goodPeriod = periodTemplateCreateSchema.safeParse({
      academic_year_id: ayId,
      name: "Period 1",
      code: "P1",
      period_order: 1,
      start_time: "08:00",
      end_time: "08:45",
      period_type: "teaching",
    });
    assert(goodPeriod.success === true, "Valid period template passes validation");

    const badTimePeriod = periodTemplateCreateSchema.safeParse({
      academic_year_id: ayId,
      name: "Invalid",
      period_order: 2,
      start_time: "09:00",
      end_time: "08:30",
      period_type: "teaching",
    });
    assert(badTimePeriod.success === false, "Period with end_time <= start_time is rejected");

    const goodVersion = timetableVersionCreateSchema.safeParse({
      academic_year_id: ayId,
      name: "Term 1 Schedule",
      effective_from: "2026-04-01",
    });
    assert(goodVersion.success === true, "Valid timetable version passes validation");

    const badEntry = timetableEntryUpsertSchema.safeParse({
      academic_year_id: ayId,
      version_id: verId,
      section_id: sec1,
      subject_id: sub1,
      weekday: 9,
      period_id: p1,
    });
    assert(badEntry.success === false, "Timetable entry with weekday > 6 is rejected");

    const goodSub = teacherSubstitutionCreateSchema.safeParse({
      academic_year_id: ayId,
      substitution_date: "2026-04-15",
      timetable_entry_id: "77777777-7777-4777-8777-777777777777",
      substitute_staff_id: staff2,
      reason: "Official training",
    });
    assert(goodSub.success === true, "Valid teacher substitution passes validation");
  }

  // 2. Conflict Engine
  console.log("\n2. Deterministic Timetable Conflict Engine:");
  {
    const periods = [
      { id: p1, name: "Period 1", start_time: "08:00", end_time: "08:45", period_type: "teaching" },
      { id: pOverlap, name: "Lab Overlap", start_time: "08:30", end_time: "09:15", period_type: "teaching" },
      { id: pBreak, name: "Break", start_time: "08:45", end_time: "09:05", period_type: "break" },
      { id: p2, name: "Period 2", start_time: "09:05", end_time: "09:50", period_type: "teaching" },
    ];
    const workingWeekdays = [1, 2, 3, 4, 5, 6];
    const existingEntries = [
      {
        id: "entry-1",
        section_id: sec1,
        subject_id: sub1,
        staff_id: staff1,
        weekday: 1,
        period_id: p1,
        room_no: "101",
      },
    ];

    const breakRes = validateTimetableEntryConflicts({
      candidate: { section_id: sec1, subject_id: sub1, staff_id: staff2, weekday: 1, period_id: pBreak },
      existingEntries,
      periods,
      workingWeekdays,
    });
    assert(!breakRes.valid && breakRes.conflicts.some((c) => c.code === "BREAK_PERIOD"), "Blocks scheduling during break periods");

    const sundayRes = validateTimetableEntryConflicts({
      candidate: { section_id: sec1, subject_id: sub1, staff_id: staff2, weekday: 0, period_id: p2 },
      existingEntries,
      periods,
      workingWeekdays,
    });
    assert(!sundayRes.valid && sundayRes.conflicts.some((c) => c.code === "NON_WORKING_DAY"), "Blocks scheduling on non-working day");

    const teacherConflict = validateTimetableEntryConflicts({
      candidate: { section_id: sec2, subject_id: sub2, staff_id: staff1, weekday: 1, period_id: pOverlap, room_no: "102" },
      existingEntries,
      periods,
      workingWeekdays,
    });
    assert(
      !teacherConflict.valid && teacherConflict.conflicts.some((c) => c.code === "TEACHER_CONFLICT"),
      "Detects teacher overlap across overlapping periods"
    );

    const sectionConflict = validateTimetableEntryConflicts({
      candidate: { section_id: sec1, subject_id: sub2, staff_id: staff2, weekday: 1, period_id: p1, room_no: "102" },
      existingEntries,
      periods,
      workingWeekdays,
    });
    assert(
      !sectionConflict.valid && sectionConflict.conflicts.some((c) => c.code === "SECTION_CONFLICT"),
      "Detects section double-booking"
    );

    const roomConflict = validateTimetableEntryConflicts({
      candidate: { section_id: sec2, subject_id: sub2, staff_id: staff2, weekday: 1, period_id: p1, room_no: "101" },
      existingEntries,
      periods,
      workingWeekdays,
    });
    assert(
      !roomConflict.valid && roomConflict.conflicts.some((c) => c.code === "ROOM_CONFLICT"),
      "Detects room conflict case-insensitively"
    );

    const selfUpdate = validateTimetableEntryConflicts({
      candidate: { id: "entry-1", section_id: sec1, subject_id: sub2, staff_id: staff1, weekday: 1, period_id: p1, room_no: "101" },
      existingEntries,
      periods,
      workingWeekdays,
    });
    assert(selfUpdate.valid === true, "Updating same entry ignores self-conflict");

    const cleanSlot = validateTimetableEntryConflicts({
      candidate: { section_id: sec2, subject_id: sub2, staff_id: staff2, weekday: 2, period_id: p2, room_no: "102" },
      existingEntries,
      periods,
      workingWeekdays,
    });
    assert(cleanSlot.valid === true && cleanSlot.conflicts.length === 0, "Conflict-free slot passes");
  }

  // 3. Express Route Guards
  console.log("\n3. Timetable & Overview Route Guards:");
  {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      if (req.headers["x-test-auth"] === "accountant") {
        req.user = { id: "user-acc", role: "accountant", school_id: ayId };
        req.schoolId = ayId;
        req.userRole = "accountant";
      } else if (req.headers["x-test-auth"] === "admin") {
        req.user = { id: "user-adm", role: "school_admin", school_id: ayId };
        req.schoolId = ayId;
        req.userRole = "school_admin";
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
      const json = await r.json().catch(() => ({}));
      return { status: r.status, json };
    };

    try {
      const unauth = await callApi("/api/academics/overview");
      assert(unauth.status === 401, "Unauthenticated request to /overview returns 401");

      const forbiddenPeriod = await callApi(
        "/api/academics/timetable/periods",
        "POST",
        { "x-test-auth": "accountant" },
        { academic_year_id: ayId, name: "P1", period_order: 1, start_time: "08:00", end_time: "08:45" }
      );
      assert(forbiddenPeriod.status === 403, "Accountant cannot manage timetable periods (403)");

      const badPayload = await callApi(
        "/api/academics/timetable/periods",
        "POST",
        { "x-test-auth": "admin" },
        { academic_year_id: ayId, name: "Bad", period_order: 1, start_time: "10:00", end_time: "09:00" }
      );
      assert(badPayload.status === 400, "Admin sending invalid time range receives 400");

      const missingEntriesQuery = await callApi("/api/academics/timetable/entries", "GET", {
        "x-test-auth": "admin",
      });
      assert(missingEntriesQuery.status === 400, "GET /timetable/entries without query params returns 400");
    } finally {
      server.close();
    }
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Test runner failed:", err);
  process.exit(1);
});
