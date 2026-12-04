/**
 * Academics API Routes (Phase 1: Sessions, Classes & Sections, Subjects)
 * Mounted at /api/academics in server.ts.
 * Enforces requireSchoolContext, granular RBAC permissions, Zod validation, and RLS-scoped Supabase queries.
 */

import { Router, type Request, type Response } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSchoolContext } from "../middleware/auth";
import { requirePermission } from "../middleware/permissions";
import { createAuditLogEntry } from "../middleware/audit";
import { supabase as defaultSupabase } from "../lib/supabase";
import {
  academicSessionCreateSchema,
  academicSessionUpdateSchema,
  academicTermSchema,
  academicCalendarEventSchema,
  workingDaysUpdateSchema,
  classCreateSchema,
  classUpdateSchema,
  sectionCreateSchema,
  sectionUpdateSchema,
  classTeacherAssignSchema,
  studentSectionAllocationSchema,
  subjectCreateSchema,
  subjectUpdateSchema,
  classSubjectUpsertSchema,
  teacherSubjectAssignSchema,
  studentElectiveEnrollSchema,
} from "../../packages/shared/src/schemas/academics";
import {
  listAcademicSessions,
  createAcademicSession,
  updateAcademicSession,
  copyStructureBetweenSessions,
  listAcademicTerms,
  createAcademicTerm,
  updateAcademicTerm,
  listCalendarEvents,
  createCalendarEvent,
  deleteCalendarEvent,
  getWorkingDays,
  saveWorkingDays,
  listClassesAndSections,
  createAcademicClass,
  updateAcademicClass,
  archiveAcademicClass,
  createAcademicSection,
  updateAcademicSection,
  listTeacherStaff,
  assignClassTeacher,
  removeClassTeacher,
  listStudentAllocations,
  updateStudentSectionAllocation,
  listSubjects,
  createAcademicSubject,
  updateAcademicSubject,
  listClassSubjectMappings,
  upsertClassSubjectMapping,
  removeClassSubjectMapping,
  listTeacherSubjectAssignments,
  assignTeacherToSubject,
  removeTeacherSubjectAssignment,
  listStudentElectiveEnrollments,
  syncStudentElectives,
  type ServiceResult,
} from "../services/academicsService";
import {
  periodTemplateCreateSchema,
  timetableVersionCreateSchema,
  timetableEntryUpsertSchema,
  teacherSubstitutionCreateSchema,
} from "../../packages/shared/src/schemas/timetable";
import {
  getAcademicOverview,
  listPeriodTemplates,
  createPeriodTemplate,
  deletePeriodTemplate,
  listTimetableVersions,
  createTimetableVersion,
  publishTimetableVersion,
  listTimetableEntries,
  upsertTimetableEntry,
  deleteTimetableEntry,
  listTeacherSubstitutions,
  createTeacherSubstitution,
} from "../services/timetableService";
import {
  syllabusCreateSchema,
  syllabusUnitCreateSchema,
  syllabusChapterCreateSchema,
  syllabusTopicCreateSchema,
  syllabusProgressUpsertSchema,
  lessonPlanCreateSchema,
  lessonPlanReviewSchema,
  homeworkCreateSchema,
  homeworkSubmissionUpsertSchema,
} from "../../packages/shared/src/schemas/curriculumOps";
import {
  listSyllabi,
  createSyllabus,
  createSyllabusUnit,
  createSyllabusChapter,
  createSyllabusTopic,
  deleteSyllabusUnit,
  deleteSyllabusChapter,
  deleteSyllabusTopic,
  upsertSyllabusProgress,
  listLessonPlans,
  createLessonPlan,
  transitionLessonPlanStatus,
  attachFileToLessonPlan,
  listHomework,
  createHomework,
  updateHomeworkStatus,
  attachFileToHomework,
  getHomeworkSubmissionsRoster,
  saveHomeworkSubmissions,
  getAcademicReports,
  exportAcademicReportWorkbook,
} from "../services/curriculumOpsService";
import {
  promotionPreviewRequestSchema,
  promotionExecuteSchema,
} from "../../packages/shared/src/schemas/completion";
import {
  getAcademicPromotionPreview,
  executeAcademicPromotion,
  listPromotionHistory,
} from "../services/reportCardAndPromotionService";

export const academicsRouter = Router();

academicsRouter.use(requireSchoolContext);

function getCtx(req: Request): { schoolId: string; userId?: string; client: SupabaseClient } {
  const schoolId = req.schoolId || req.user?.school_id;
  if (!schoolId) {
    throw new Error("Authenticated school context is missing.");
  }
  return {
    schoolId,
    userId: req.user?.id,
    client: req.supabaseClient || defaultSupabase,
  };
}

function sendServiceResult<T>(res: Response, result: ServiceResult<T>, successStatus = 200) {
  if (result.error) {
    return res.status(result.statusCode || 400).json({
      success: false,
      code: result.code || "BAD_REQUEST",
      error: result.error,
    });
  }
  return res.status(successStatus).json({
    success: true,
    data: result.data,
  });
}

function parseBody<T>(schema: { safeParse: (d: unknown) => any }, body: unknown, res: Response): T | null {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error?.issues?.[0];
    res.status(400).json({
      success: false,
      code: "VALIDATION_ERROR",
      error: firstIssue?.message || "Invalid request payload.",
      details: parsed.error?.flatten?.(),
    });
    return null;
  }
  return parsed.data as T;
}

// ============================================================================
// 1. ACADEMIC SESSIONS, TERMS, CALENDAR & WORKING DAYS
// ============================================================================

academicsRouter.get("/sessions", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    const result = await listAcademicSessions(schoolId, client);
    return sendServiceResult(res, result);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/sessions", requirePermission("academics.config.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(academicSessionCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    const result = await createAcademicSession(schoolId, input, client);
    if (!result.error && result.data) {
      await createAuditLogEntry({
        schoolId,
        actorId: userId,
        action: "academic_session_created",
        entity: "academic_year",
        entityId: result.data.session.id,
        after: result.data,
        ip: req.ip,
      });
    }
    return sendServiceResult(res, result, 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.patch("/sessions/:id", requirePermission("academics.config.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(academicSessionUpdateSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    const result = await updateAcademicSession(schoolId, req.params.id, userId, input, client);
    if (!result.error && result.data) {
      await createAuditLogEntry({
        schoolId,
        actorId: userId,
        action: `academic_session_${input.status || "updated"}`,
        entity: "academic_year",
        entityId: req.params.id,
        after: result.data,
        ip: req.ip,
      });
    }
    return sendServiceResult(res, result);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/sessions/:id/copy-structure", requirePermission("academics.config.manage"), async (req: Request, res: Response) => {
  try {
    const fromYearId = req.body?.from_year_id;
    if (!fromYearId || typeof fromYearId !== "string") {
      return res.status(400).json({ success: false, error: "from_year_id is required." });
    }
    const { schoolId, userId, client } = getCtx(req);
    const result = await copyStructureBetweenSessions(schoolId, fromYearId, req.params.id, client);
    if (!result.error) {
      await createAuditLogEntry({
        schoolId,
        actorId: userId,
        action: "academic_structure_copied",
        entity: "academic_year",
        entityId: req.params.id,
        after: { from_year_id: fromYearId, ...result.data },
        ip: req.ip,
      });
    }
    return sendServiceResult(res, result);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/terms", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await listAcademicTerms(schoolId, academicYearId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/terms", requirePermission("academics.config.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(academicTermSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await createAcademicTerm(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.patch("/terms/:id", requirePermission("academics.config.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await updateAcademicTerm(schoolId, req.params.id, req.body || {}, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/calendar-events", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await listCalendarEvents(schoolId, academicYearId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/calendar-events", requirePermission("academics.config.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(academicCalendarEventSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    return sendServiceResult(res, await createCalendarEvent(schoolId, userId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.delete("/calendar-events/:id", requirePermission("academics.config.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await deleteCalendarEvent(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/working-days", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await getWorkingDays(schoolId, academicYearId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.put("/working-days", requirePermission("academics.config.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(workingDaysUpdateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await saveWorkingDays(schoolId, input.academic_year_id, input.days, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================================
// 2. CLASSES, SECTIONS, CLASS TEACHERS & STUDENT ALLOCATION
// ============================================================================

academicsRouter.get("/classes", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    const includeArchived = req.query.includeArchived === "true";
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await listClassesAndSections(schoolId, academicYearId, includeArchived, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/classes", requirePermission("academics.classes.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(classCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await createAcademicClass(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.patch("/classes/:id", requirePermission("academics.classes.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(classUpdateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await updateAcademicClass(schoolId, req.params.id, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/classes/:id/archive", requirePermission("academics.classes.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, userId, client } = getCtx(req);
    const result = await archiveAcademicClass(schoolId, req.params.id, client);
    if (!result.error) {
      await createAuditLogEntry({
        schoolId,
        actorId: userId,
        action: "class_archived",
        entity: "class",
        entityId: req.params.id,
        ip: req.ip,
      });
    }
    return sendServiceResult(res, result);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/sections", requirePermission("academics.classes.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(sectionCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await createAcademicSection(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.patch("/sections/:id", requirePermission("academics.classes.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(sectionUpdateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await updateAcademicSection(schoolId, req.params.id, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/teachers", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await listTeacherStaff(schoolId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/class-teachers", requirePermission("academics.classes.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(classTeacherAssignSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    const result = await assignClassTeacher(schoolId, input, client);
    if (!result.error && result.data) {
      await createAuditLogEntry({
        schoolId,
        actorId: userId,
        action: "class_teacher_assigned",
        entity: "class_teacher_assignment",
        entityId: result.data.id,
        after: input,
        ip: req.ip,
      });
    }
    return sendServiceResult(res, result, 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.delete("/class-teachers/:id", requirePermission("academics.classes.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await removeClassTeacher(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/student-allocations", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await listStudentAllocations(
        schoolId,
        {
          academicYearId,
          classId: (req.query.classId as string) || undefined,
          sectionId: (req.query.sectionId as string) || undefined,
          search: (req.query.search as string) || undefined,
        },
        client
      )
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.patch("/student-allocations", requirePermission("academics.classes.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(studentSectionAllocationSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await updateStudentSectionAllocation(schoolId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================================
// 3. SUBJECTS, CLASS SUBJECTS, TEACHER ALLOCATION & STUDENT ELECTIVES
// ============================================================================

academicsRouter.get("/subjects", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    const includeArchived = req.query.includeArchived === "true";
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await listSubjects(schoolId, academicYearId, includeArchived, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/subjects", requirePermission("academics.subjects.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(subjectCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await createAcademicSubject(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.patch("/subjects/:id", requirePermission("academics.subjects.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(subjectUpdateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await updateAcademicSubject(schoolId, req.params.id, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/class-subjects", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await listClassSubjectMappings(schoolId, academicYearId, (req.query.classId as string) || undefined, client)
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.put("/class-subjects", requirePermission("academics.subjects.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(classSubjectUpsertSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await upsertClassSubjectMapping(schoolId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.delete("/class-subjects/:id", requirePermission("academics.subjects.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await removeClassSubjectMapping(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/teacher-subjects", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await listTeacherSubjectAssignments(schoolId, academicYearId, (req.query.sectionId as string) || undefined, client)
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/teacher-subjects", requirePermission("academics.subjects.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(teacherSubjectAssignSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    const result = await assignTeacherToSubject(schoolId, input, client);
    if (!result.error && result.data) {
      await createAuditLogEntry({
        schoolId,
        actorId: userId,
        action: "teacher_subject_assigned",
        entity: "teacher_subject_assignment",
        entityId: result.data.id,
        after: input,
        ip: req.ip,
      });
    }
    return sendServiceResult(res, result, 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.delete("/teacher-subjects/:id", requirePermission("academics.subjects.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await removeTeacherSubjectAssignment(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/student-electives", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await listStudentElectiveEnrollments(
        schoolId,
        academicYearId,
        (req.query.studentEnrollmentId as string) || undefined,
        client
      )
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.put("/student-electives", requirePermission("academics.subjects.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(studentElectiveEnrollSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await syncStudentElectives(schoolId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================================
// 4. PHASE 2: ACADEMIC OVERVIEW & TIMETABLE
// ============================================================================

academicsRouter.get("/overview", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    const academicYearId = (req.query.academicYearId as string) || undefined;
    return sendServiceResult(res, await getAcademicOverview(schoolId, academicYearId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/timetable/periods", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await listPeriodTemplates(schoolId, academicYearId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/timetable/periods", requirePermission("academics.timetable.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(periodTemplateCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await createPeriodTemplate(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.delete("/timetable/periods/:id", requirePermission("academics.timetable.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await deletePeriodTemplate(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/timetable/versions", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await listTimetableVersions(schoolId, academicYearId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/timetable/versions", requirePermission("academics.timetable.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(timetableVersionCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await createTimetableVersion(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/timetable/versions/:id/publish", requirePermission("academics.timetable.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, userId, client } = getCtx(req);
    const result = await publishTimetableVersion(schoolId, req.params.id, userId, client);
    if (!result.error && result.data) {
      await createAuditLogEntry({
        schoolId,
        actorId: userId,
        action: "timetable_published",
        entity: "timetable_version",
        entityId: req.params.id,
        after: result.data,
        ip: req.ip,
      });
    }
    return sendServiceResult(res, result);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/timetable/entries", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    const versionId = req.query.versionId as string;
    if (!academicYearId || !versionId) {
      return res.status(400).json({ success: false, error: "academicYearId and versionId are required." });
    }
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await listTimetableEntries(schoolId, academicYearId, versionId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.put("/timetable/entries", requirePermission("academics.timetable.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(timetableEntryUpsertSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await upsertTimetableEntry(schoolId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.delete("/timetable/entries/:id", requirePermission("academics.timetable.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await deleteTimetableEntry(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/timetable/substitutions", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await listTeacherSubstitutions(schoolId, academicYearId, (req.query.date as string) || undefined, client)
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/timetable/substitutions", requirePermission("academics.timetable.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(teacherSubstitutionCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    return sendServiceResult(res, await createTeacherSubstitution(schoolId, userId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================================
// 5. PHASE 3: SYLLABUS, LESSON PLANS, HOMEWORK & ACADEMIC REPORTS
// ============================================================================

academicsRouter.get("/syllabi", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await listSyllabi(
        schoolId,
        academicYearId,
        (req.query.sectionId as string) || undefined,
        (req.query.classId as string) || undefined,
        client
      )
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/syllabi", requirePermission("academics.syllabus.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(syllabusCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    return sendServiceResult(res, await createSyllabus(schoolId, userId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/syllabus-units", requirePermission("academics.syllabus.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(syllabusUnitCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await createSyllabusUnit(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/syllabus-chapters", requirePermission("academics.syllabus.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(syllabusChapterCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await createSyllabusChapter(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/syllabus-topics", requirePermission("academics.syllabus.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(syllabusTopicCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await createSyllabusTopic(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.delete("/syllabus-units/:id", requirePermission("academics.syllabus.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await deleteSyllabusUnit(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.delete("/syllabus-chapters/:id", requirePermission("academics.syllabus.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await deleteSyllabusChapter(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.delete("/syllabus-topics/:id", requirePermission("academics.syllabus.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await deleteSyllabusTopic(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.put("/syllabus-progress", requirePermission("academics.syllabus.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(syllabusProgressUpsertSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    return sendServiceResult(res, await upsertSyllabusProgress(schoolId, userId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/lesson-plans", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await listLessonPlans(
        schoolId,
        academicYearId,
        {
          status: (req.query.status as string) || undefined,
          sectionId: (req.query.sectionId as string) || undefined,
          subjectId: (req.query.subjectId as string) || undefined,
          staffId: (req.query.staffId as string) || undefined,
        },
        client
      )
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/lesson-plans", requirePermission("academics.lesson_plans.write"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(lessonPlanCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    return sendServiceResult(res, await createLessonPlan(schoolId, userId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/lesson-plans/:id/transition", requirePermission("academics.lesson_plans.write"), async (req: Request, res: Response) => {
  try {
    const { action, feedback } = req.body || {};
    if (!["submitted", "approved", "rejected", "delivered", "completed"].includes(action)) {
      return res.status(400).json({ success: false, error: "Invalid lesson plan transition action." });
    }
    const { schoolId, userId, client } = getCtx(req);
    if ((action === "approved" || action === "rejected") && !["owner", "admin", "school_admin", "super_admin"].includes(req.userRole || "")) {
      return res.status(403).json({ success: false, error: "Only school admins can approve or reject lesson plans." });
    }
    const parsedRev = action === "approved" || action === "rejected"
      ? parseBody<any>(lessonPlanReviewSchema, { decision: action, feedback }, res)
      : { feedback };
    if (!parsedRev) return;
    return sendServiceResult(res, await transitionLessonPlanStatus(schoolId, req.params.id, userId, action, feedback, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/lesson-plans/:id/attachments", requirePermission("academics.lesson_plans.write"), async (req: Request, res: Response) => {
  try {
    const { fileName, mimeType, base64Content } = req.body || {};
    if (!fileName || !base64Content) {
      return res.status(400).json({ success: false, error: "fileName and base64Content are required." });
    }
    const { schoolId, userId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await attachFileToLessonPlan(schoolId, req.params.id, userId, { fileName, mimeType: mimeType || "application/octet-stream", base64Content }, client),
      201
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/homework", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await listHomework(
        schoolId,
        academicYearId,
        {
          status: (req.query.status as string) || undefined,
          sectionId: (req.query.sectionId as string) || undefined,
          subjectId: (req.query.subjectId as string) || undefined,
        },
        client
      )
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/homework", requirePermission("academics.homework.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(homeworkCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    return sendServiceResult(res, await createHomework(schoolId, userId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.patch("/homework/:id/status", requirePermission("academics.homework.manage"), async (req: Request, res: Response) => {
  try {
    const { status } = req.body || {};
    if (!["draft", "published", "closed", "archived"].includes(status)) {
      return res.status(400).json({ success: false, error: "Invalid homework status." });
    }
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await updateHomeworkStatus(schoolId, req.params.id, status, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/homework/:id/attachments", requirePermission("academics.homework.manage"), async (req: Request, res: Response) => {
  try {
    const { fileName, mimeType, base64Content } = req.body || {};
    if (!fileName || !base64Content) {
      return res.status(400).json({ success: false, error: "fileName and base64Content are required." });
    }
    const { schoolId, userId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await attachFileToHomework(schoolId, req.params.id, userId, { fileName, mimeType: mimeType || "application/octet-stream", base64Content }, client),
      201
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/homework/:id/submissions", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await getHomeworkSubmissionsRoster(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.put("/homework/:id/submissions", requirePermission("academics.homework.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(homeworkSubmissionUpsertSchema, { homework_id: req.params.id, entries: req.body?.entries }, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    return sendServiceResult(res, await saveHomeworkSubmissions(schoolId, userId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/reports", requirePermission("academics.reports.view"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await getAcademicReports(
        schoolId,
        academicYearId,
        {
          classId: (req.query.classId as string) || undefined,
          sectionId: (req.query.sectionId as string) || undefined,
          subjectId: (req.query.subjectId as string) || undefined,
          staffId: (req.query.staffId as string) || undefined,
          fromDate: (req.query.fromDate as string) || undefined,
          toDate: (req.query.toDate as string) || undefined,
        },
        client
      )
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/reports/export", requirePermission("academics.reports.view"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    const result = await getAcademicReports(
      schoolId,
      academicYearId,
      {
        classId: (req.query.classId as string) || undefined,
        sectionId: (req.query.sectionId as string) || undefined,
        subjectId: (req.query.subjectId as string) || undefined,
        staffId: (req.query.staffId as string) || undefined,
        fromDate: (req.query.fromDate as string) || undefined,
        toDate: (req.query.toDate as string) || undefined,
      },
      client
    );
    if (result.error || !result.data) return sendServiceResult(res, result);
    const buf = await exportAcademicReportWorkbook(result.data);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="academic-reports-${academicYearId.slice(0, 8)}.xlsx"`);
    return res.send(buf);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================================
// 6. PHASE 6: ACADEMIC STUDENT PROMOTION & HISTORY
// ============================================================================

academicsRouter.post("/promotion/preview", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(promotionPreviewRequestSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(
      res,
      await getAcademicPromotionPreview(
        schoolId,
        input.source_academic_year_id,
        input.target_academic_year_id,
        input.source_class_id,
        input.exam_id || undefined,
        client
      )
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.post("/promotion/execute", requirePermission("academics.promotion.execute"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(promotionExecuteSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    const result = await executeAcademicPromotion(schoolId, userId, input, client);
    if (!result.error && result.data) {
      await createAuditLogEntry({
        schoolId,
        actorId: userId,
        action: "students_promoted",
        entity: "promotion_batch",
        entityId: result.data.batch_id,
        after: result.data,
        ip: req.ip,
      });
    }
    return sendServiceResult(res, result, 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

academicsRouter.get("/promotion/history", requirePermission("academics.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendServiceResult(res, await listPromotionHistory(schoolId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});
