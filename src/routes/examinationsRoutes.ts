/**
 * Examination API Routes (Independent Module mounted at /api/examinations)
 * Phase 4: Exam Types, Exams, Subject/Component Config, Participant Snapshot, Schedule, Invigilators, Admit Cards
 */

import { Router, type Request, type Response } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSchoolContext } from "../middleware/auth";
import { requirePermission } from "../middleware/permissions";
import { createAuditLogEntry } from "../middleware/audit";
import { supabase as defaultSupabase } from "../lib/supabase";
import {
  examTypeCreateSchema,
  examCreateSchema,
  examSubjectConfigSchema,
  examRoomCreateSchema,
  examScheduleEntryCreateSchema,
  examInvigilatorAssignSchema,
  admitCardGenerateSchema,
  admitCardStatusUpdateSchema,
  admitCardTemplateUpsertSchema,
} from "../../packages/shared/src/schemas/examinations";
import {
  listExamTypes,
  createExamType,
  archiveExamType,
  listExams,
  createExam,
  updateExamStatus,
  syncExamParticipants,
  listExamParticipants,
  updateParticipantEligibility,
  listExamSubjectConfigs,
  upsertExamSubjectConfig,
  listExamRooms,
  createExamRoom,
  listExamSchedule,
  upsertExamScheduleEntry,
  deleteExamScheduleEntry,
  assignExamInvigilator,
  listExamAdmitCards,
  generateExamAdmitCards,
  updateAdmitCardStatus,
  listAdmitCardTemplates,
  upsertAdmitCardTemplate,
} from "../services/examinationSetupService";
import {
  gradingSchemeCreateSchema,
  passingRuleUpsertSchema,
  weightageRulesSaveSchema,
  marksEntrySaveSchema,
} from "../../packages/shared/src/schemas/assessmentEngine";
import {
  getExamOverview,
  listGradingSchemes,
  createGradingScheme,
  listPassingRules,
  upsertPassingRule,
  listWeightageRules,
  saveWeightageRules,
  getMarksGrid,
  saveMarksBatch,
  transitionMarksBatchStatus,
  exportMarksTemplate,
  importMarksFromExcel,
  computeExamResults,
  listResultRuns,
  getResultRunDetails,
  publishResultRun,
  toggleResultWithhold,
  listResultCorrections,
} from "../services/assessmentEngineService";
import {
  reportCardTemplateUpsertSchema,
  reportCardRemarkUpsertSchema,
} from "../../packages/shared/src/schemas/completion";
import {
  listReportCardTemplates,
  upsertReportCardTemplate,
  upsertReportCardRemark,
  getReportCardsForExam,
  getExamAnalytics,
  exportExamAnalyticsWorkbook,
} from "../services/reportCardAndPromotionService";
import type { ServiceResult } from "../services/academicsService";

export const examinationsRouter = Router();

examinationsRouter.use(requireSchoolContext);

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

function sendResult<T>(res: Response, result: ServiceResult<T>, okStatus = 200) {
  if (result.error) {
    return res.status(result.statusCode || 400).json({
      success: false,
      error: result.error,
      code: result.code || "EXAM_ERROR",
    });
  }
  return res.status(okStatus).json({ success: true, data: result.data });
}

function parseBody<T>(schema: any, body: unknown, res: Response): T | null {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues?.[0];
    res.status(400).json({
      success: false,
      error: first?.message || "Invalid request payload",
      code: "VALIDATION_ERROR",
      details: parsed.error.issues,
    });
    return null;
  }
  return parsed.data as T;
}

// ============================================================================
// 1. EXAM TYPES & EXAMS
// ============================================================================

examinationsRouter.get("/types", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await listExamTypes(schoolId, req.query.includeArchived === "true", client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/types", requirePermission("exams.setup.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(examTypeCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await createExamType(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/types/:id/archive", requirePermission("exams.setup.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await archiveExamType(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/exams", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await listExams(schoolId, academicYearId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/exams", requirePermission("exams.setup.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(examCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    const result = await createExam(schoolId, userId, input, client);
    if (!result.error && result.data) {
      await createAuditLogEntry({
        schoolId,
        actorId: userId,
        action: "exam_created",
        entity: "exam",
        entityId: result.data.id,
        after: result.data,
        ip: req.ip,
      });
    }
    return sendResult(res, result, 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.patch("/exams/:id/status", requirePermission("exams.setup.manage"), async (req: Request, res: Response) => {
  try {
    const { status } = req.body || {};
    if (!["draft", "scheduled", "marks_entry", "moderation", "published", "archived"].includes(status)) {
      return res.status(400).json({ success: false, error: "Invalid exam status." });
    }
    const { schoolId, userId, client } = getCtx(req);
    return sendResult(res, await updateExamStatus(schoolId, req.params.id, status, userId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/exams/:id/participants", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendResult(
      res,
      await listExamParticipants(schoolId, req.params.id, (req.query.classId as string) || undefined, client)
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/exams/:id/participants/sync", requirePermission("exams.setup.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await syncExamParticipants(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.patch("/participants/:id", requirePermission("exams.setup.manage"), async (req: Request, res: Response) => {
  try {
    const { eligibility_status, remarks } = req.body || {};
    if (!["eligible", "detained", "exempted", "withheld"].includes(eligibility_status)) {
      return res.status(400).json({ success: false, error: "Invalid eligibility status." });
    }
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await updateParticipantEligibility(schoolId, req.params.id, eligibility_status, remarks, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================================
// 2. SUBJECT CONFIGURATION & ASSESSMENT COMPONENTS
// ============================================================================

examinationsRouter.get("/subjects", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const examId = req.query.examId as string;
    if (!examId) return res.status(400).json({ success: false, error: "examId is required." });
    const { schoolId, client } = getCtx(req);
    return sendResult(
      res,
      await listExamSubjectConfigs(schoolId, examId, (req.query.classId as string) || undefined, client)
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.put("/subjects", requirePermission("exams.setup.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(examSubjectConfigSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await upsertExamSubjectConfig(schoolId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================================
// 3. EXAM ROOMS, DATE SHEET SCHEDULE & INVIGILATORS
// ============================================================================

examinationsRouter.get("/rooms", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await listExamRooms(schoolId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/rooms", requirePermission("exams.schedule.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(examRoomCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await createExamRoom(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/schedule", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const examId = req.query.examId as string;
    if (!examId) return res.status(400).json({ success: false, error: "examId is required." });
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await listExamSchedule(schoolId, examId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.put("/schedule", requirePermission("exams.schedule.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(examScheduleEntryCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await upsertExamScheduleEntry(schoolId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.delete("/schedule/:id", requirePermission("exams.schedule.manage"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await deleteExamScheduleEntry(schoolId, req.params.id, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/invigilators", requirePermission("exams.schedule.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(examInvigilatorAssignSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await assignExamInvigilator(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================================
// 4. ADMIT CARDS & EXAM ROLL NUMBERS
// ============================================================================

examinationsRouter.get("/admit-cards", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const examId = req.query.examId as string;
    if (!examId) return res.status(400).json({ success: false, error: "examId is required." });
    const { schoolId, client } = getCtx(req);
    return sendResult(
      res,
      await listExamAdmitCards(schoolId, examId, (req.query.classId as string) || undefined, client)
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/admit-cards/generate", requirePermission("exams.admit_cards.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(admitCardGenerateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await generateExamAdmitCards(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.patch("/admit-cards/:id/status", requirePermission("exams.admit_cards.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(admitCardStatusUpdateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await updateAdmitCardStatus(schoolId, req.params.id, input.status, input.withhold_reason, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/admit-cards/templates", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await listAdmitCardTemplates(schoolId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.put("/admit-cards/templates", requirePermission("exams.admit_cards.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(admitCardTemplateUpsertSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await upsertAdmitCardTemplate(schoolId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================================
// 5. PHASE 5: OVERVIEW, GRADING, MARKS ENTRY & RESULTS ENGINE
// ============================================================================

examinationsRouter.get("/overview", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendResult(
      res,
      await getExamOverview(schoolId, (req.query.academicYearId as string) || undefined, client)
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/grading-schemes", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await listGradingSchemes(schoolId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/grading-schemes", requirePermission("exams.grading.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(gradingSchemeCreateSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await createGradingScheme(schoolId, input, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/passing-rules", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const examId = req.query.examId as string;
    if (!examId) return res.status(400).json({ success: false, error: "examId is required." });
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await listPassingRules(schoolId, examId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.put("/passing-rules", requirePermission("exams.grading.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(passingRuleUpsertSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await upsertPassingRule(schoolId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/weightage-rules", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const academicYearId = req.query.academicYearId as string;
    if (!academicYearId) return res.status(400).json({ success: false, error: "academicYearId is required." });
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await listWeightageRules(schoolId, academicYearId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.put("/weightage-rules", requirePermission("exams.grading.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(weightageRulesSaveSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await saveWeightageRules(schoolId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/marks/grid", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const examId = req.query.examId as string;
    const classId = req.query.classId as string;
    const subjectId = req.query.subjectId as string;
    if (!examId || !classId || !subjectId) {
      return res.status(400).json({ success: false, error: "examId, classId and subjectId are required." });
    }
    const { schoolId, client } = getCtx(req);
    return sendResult(
      res,
      await getMarksGrid(
        schoolId,
        examId,
        classId,
        (req.query.sectionId as string) || undefined,
        subjectId,
        (req.query.componentId as string) || undefined,
        client
      )
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.put("/marks/save", requirePermission("exams.marks.enter"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(marksEntrySaveSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    return sendResult(res, await saveMarksBatch(schoolId, userId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/marks/batches/:id/transition", requirePermission("exams.marks.enter"), async (req: Request, res: Response) => {
  try {
    const { action, comments } = req.body || {};
    if (!["submitted", "approved", "rejected", "locked"].includes(action)) {
      return res.status(400).json({ success: false, error: "Invalid marks batch transition action." });
    }
    if (
      ["approved", "rejected", "locked"].includes(action) &&
      !["owner", "admin", "school_admin", "super_admin", "exam_controller"].includes(req.userRole || "")
    ) {
      return res.status(403).json({ success: false, error: "Only admins or exam controllers can approve or lock marks." });
    }
    const { schoolId, userId, client } = getCtx(req);
    return sendResult(res, await transitionMarksBatchStatus(schoolId, req.params.id, userId, action, comments, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/marks/template", requirePermission("exams.marks.enter"), async (req: Request, res: Response) => {
  try {
    const examId = req.query.examId as string;
    const classId = req.query.classId as string;
    const subjectId = req.query.subjectId as string;
    if (!examId || !classId || !subjectId) {
      return res.status(400).json({ success: false, error: "examId, classId and subjectId are required." });
    }
    const { schoolId, client } = getCtx(req);
    const result = await exportMarksTemplate(
      schoolId,
      examId,
      classId,
      (req.query.sectionId as string) || undefined,
      subjectId,
      (req.query.componentId as string) || undefined,
      client
    );
    if (result.error || !result.data) return sendResult(res, result);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="marks-template-${subjectId.slice(0, 8)}.xlsx"`);
    return res.send(result.data);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/marks/import", requirePermission("exams.marks.enter"), async (req: Request, res: Response) => {
  try {
    const { exam_id, class_id, section_id, subject_id, component_id, base64Content } = req.body || {};
    if (!exam_id || !class_id || !subject_id || !base64Content) {
      return res.status(400).json({ success: false, error: "exam_id, class_id, subject_id, base64Content required." });
    }
    const { schoolId, userId, client } = getCtx(req);
    return sendResult(
      res,
      await importMarksFromExcel(
        schoolId,
        userId,
        { exam_id, class_id, section_id, subject_id, component_id, base64Content },
        client
      )
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/results/compute", requirePermission("exams.results.publish"), async (req: Request, res: Response) => {
  try {
    const { exam_id, class_id, reason } = req.body || {};
    if (!exam_id || !class_id) return res.status(400).json({ success: false, error: "exam_id and class_id are required." });
    const { schoolId, userId, client } = getCtx(req);
    return sendResult(res, await computeExamResults(schoolId, userId, exam_id, class_id, reason, client), 201);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/results/runs", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const examId = req.query.examId as string;
    if (!examId) return res.status(400).json({ success: false, error: "examId is required." });
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await listResultRuns(schoolId, examId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/results/runs/:runId", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await getResultRunDetails(schoolId, req.params.runId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.post("/results/runs/:runId/publish", requirePermission("exams.results.publish"), async (req: Request, res: Response) => {
  try {
    const { schoolId, userId, client } = getCtx(req);
    const result = await publishResultRun(schoolId, userId, req.params.runId, req.body?.notes, client);
    if (!result.error && result.data) {
      await createAuditLogEntry({
        schoolId,
        actorId: userId,
        action: "exam_results_published",
        entity: "exam_result_run",
        entityId: req.params.runId,
        after: result.data,
        ip: req.ip,
      });
    }
    return sendResult(res, result);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.patch("/results/:resultId/withhold", requirePermission("exams.results.publish"), async (req: Request, res: Response) => {
  try {
    const { is_withheld, remarks } = req.body || {};
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await toggleResultWithhold(schoolId, req.params.resultId, Boolean(is_withheld), remarks, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/results/corrections", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const examId = req.query.examId as string;
    if (!examId) return res.status(400).json({ success: false, error: "examId is required." });
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await listResultCorrections(schoolId, examId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================================
// 6. PHASE 6: REPORT CARDS & EXAMINATION REPORTS
// ============================================================================

examinationsRouter.get("/report-cards/templates", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await listReportCardTemplates(schoolId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.put("/report-cards/templates", requirePermission("exams.report_cards.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(reportCardTemplateUpsertSchema, req.body, res);
    if (!input) return;
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await upsertReportCardTemplate(schoolId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.put("/report-cards/remarks", requirePermission("exams.report_cards.manage"), async (req: Request, res: Response) => {
  try {
    const input = parseBody<any>(reportCardRemarkUpsertSchema, req.body, res);
    if (!input) return;
    const { schoolId, userId, client } = getCtx(req);
    return sendResult(res, await upsertReportCardRemark(schoolId, userId, input, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/report-cards", requirePermission("exams.read"), async (req: Request, res: Response) => {
  try {
    const examId = req.query.examId as string;
    if (!examId) return res.status(400).json({ success: false, error: "examId is required." });
    const { schoolId, client } = getCtx(req);
    return sendResult(
      res,
      await getReportCardsForExam(
        schoolId,
        examId,
        (req.query.classId as string) || undefined,
        (req.query.sectionId as string) || undefined,
        client
      )
    );
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/reports/analytics", requirePermission("exams.reports.view"), async (req: Request, res: Response) => {
  try {
    const examId = req.query.examId as string;
    if (!examId) return res.status(400).json({ success: false, error: "examId is required." });
    const { schoolId, client } = getCtx(req);
    return sendResult(res, await getExamAnalytics(schoolId, examId, client));
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

examinationsRouter.get("/reports/export", requirePermission("exams.reports.view"), async (req: Request, res: Response) => {
  try {
    const examId = req.query.examId as string;
    if (!examId) return res.status(400).json({ success: false, error: "examId is required." });
    const { schoolId, client } = getCtx(req);
    const analytics = await getExamAnalytics(schoolId, examId, client);
    if (analytics.error || !analytics.data) return sendResult(res, analytics);
    const buf = await exportExamAnalyticsWorkbook(analytics.data);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="exam-report-${examId.slice(0, 8)}.xlsx"`);
    return res.send(buf);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});
