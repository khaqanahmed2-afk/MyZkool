/**
 * Previous Year Balance Management & Carry Forward API Routes
 * Mounted at /api/fees/previous-balance in server.ts.
 * Enforces requireSchoolContext, granular RBAC permissions, Zod validation, and audit logging.
 */

import { Router, type Request, type Response } from "express";
import { requireSchoolContext } from "../middleware/auth";
import { requirePermission, requireAnyPermission } from "../middleware/permissions";
import { createAuditLogEntry } from "../middleware/audit";
import {
  recordPreviousBalanceSchema,
  bulkPreviousBalanceEntrySchema,
  adjustPreviousBalanceSchema,
  carryForwardActionSchema,
} from "../../packages/shared/src/schemas/previousBalance";
import {
  getPreviousYearBalancesDashboard,
  recordPreviousYearBalance,
  bulkRecordPreviousYearBalances,
  adjustPreviousYearBalance,
  getPreviousYearBalanceDetails,
} from "../services/previousFeeBalanceService";
import { previewCarryForward, executeCarryForward } from "../services/yearCloseService";

export const previousBalanceRouter = Router();

previousBalanceRouter.use(requireSchoolContext);

previousBalanceRouter.get(
  "/",
  requireAnyPermission(["fees.read", "fees.reports_view", "fees.structure_manage"]),
  async (req: Request, res: Response) => {
    try {
      const schoolId = req.schoolId!;
      const data = await getPreviousYearBalancesDashboard(schoolId, {
        currentAcademicYearId: req.query.current_academic_year_id as string | undefined,
        sourceAcademicYearLabel: req.query.previous_academic_year as string | undefined,
        classId: req.query.class_id as string | undefined,
        sectionId: req.query.section_id as string | undefined,
        status: req.query.status as string | undefined,
        search: req.query.search as string | undefined,
      });
      return res.json({ data });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || "Failed to load previous year balances." });
    }
  }
);

previousBalanceRouter.post(
  "/",
  requireAnyPermission(["fees.structure_manage", "fees.policy_manage", "fees.concessions_approve"]),
  async (req: Request, res: Response) => {
    const parsed = recordPreviousBalanceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        error: parsed.error.issues[0]?.message || "Invalid payload",
        details: parsed.error.issues,
      });
    }

    const p = parsed.data;
    const amountPaise = Math.round(p.amount_rupees * 100);
    const result = await recordPreviousYearBalance({
      schoolId: req.schoolId!,
      studentId: p.student_id,
      currentAcademicYearId: p.current_academic_year_id,
      sourceAcademicYearId: p.source_academic_year_id ?? null,
      sourceAcademicYearLabel: p.source_academic_year_label,
      amountPaise,
      entrySource: p.entry_source,
      remarks: p.remarks ?? null,
      idempotencyKey: p.idempotency_key ?? null,
      actorId: req.user?.id ?? null,
    });

    if (!result.success) {
      const status = result.error?.includes("already exists") ? 409 : 400;
      return res.status(status).json({ error: result.error });
    }

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "previous_year_balance.create",
      entity: "student_due",
      entityId: result.due_id!,
      after: { ...p, amount_paise: amountPaise },
    }).catch(() => {});

    return res.status(result.idempotent ? 200 : 201).json({ data: result });
  }
);

previousBalanceRouter.post(
  "/bulk",
  requireAnyPermission(["fees.structure_manage", "fees.policy_manage", "fees.concessions_approve"]),
  async (req: Request, res: Response) => {
    const parsed = bulkPreviousBalanceEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        error: parsed.error.issues[0]?.message || "Invalid bulk payload",
        details: parsed.error.issues,
      });
    }

    const p = parsed.data;
    const result = await bulkRecordPreviousYearBalances({
      schoolId: req.schoolId!,
      currentAcademicYearId: p.current_academic_year_id,
      sourceAcademicYearId: p.source_academic_year_id ?? null,
      sourceAcademicYearLabel: p.source_academic_year_label,
      defaultRemarks: p.default_remarks ?? null,
      entries: p.entries.map((e) => ({
        studentId: e.student_id,
        amountPaise: Math.round(e.amount_rupees * 100),
        remarks: e.remarks ?? null,
      })),
      actorId: req.user?.id ?? null,
    });

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "previous_year_balance.bulk_create",
      entity: "student_due_batch",
      entityId: req.schoolId!,
      after: {
        source_academic_year_label: p.source_academic_year_label,
        total: result.total,
        succeeded: result.succeeded,
        failed: result.failed,
      },
    }).catch(() => {});

    return res.status(200).json({ data: result });
  }
);

previousBalanceRouter.get(
  "/:dueId/details",
  requireAnyPermission(["fees.read", "fees.reports_view", "fees.structure_manage"]),
  async (req: Request, res: Response) => {
    const data = await getPreviousYearBalanceDetails(req.schoolId!, req.params.dueId);
    if (!data) {
      return res.status(404).json({ error: "Previous year balance record not found." });
    }
    return res.json({ data });
  }
);

previousBalanceRouter.post(
  "/:dueId/adjust",
  requireAnyPermission(["fees.policy_manage", "fees.structure_manage", "fees.concessions_approve"]),
  async (req: Request, res: Response) => {
    const parsed = adjustPreviousBalanceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        error: parsed.error.issues[0]?.message || "Invalid adjustment payload",
        details: parsed.error.issues,
      });
    }

    const p = parsed.data;
    const magnitudePaise = Math.round(p.amount_rupees * 100);
    const isAdd =
      p.adjustment_type === "increase" ||
      (p.adjustment_type === "correction" && p.direction === "add");
    const signedPaise = isAdd ? magnitudePaise : -magnitudePaise;

    const result = await adjustPreviousYearBalance({
      schoolId: req.schoolId!,
      dueId: req.params.dueId,
      adjustmentType: p.adjustment_type,
      signedAmountPaise: signedPaise,
      reason: p.reason,
      actorId: req.user?.id ?? null,
    });

    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "previous_year_balance.adjust",
      entity: "student_due",
      entityId: req.params.dueId,
      after: { ...p, signed_paise: signedPaise, after_net_paise: result.after_net_paise },
    }).catch(() => {});

    return res.json({ data: result });
  }
);

previousBalanceRouter.post(
  "/carry-forward/preview",
  requireAnyPermission(["fees.structure_manage", "fees.policy_manage", "academics.promotion.execute", "students.promote"]),
  async (req: Request, res: Response) => {
    const parsed = carryForwardActionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        error: parsed.error.issues[0]?.message || "Invalid preview payload",
      });
    }

    const data = await previewCarryForward(
      req.schoolId!,
      parsed.data.source_academic_year_id,
      parsed.data.target_academic_year_id,
      parsed.data.student_ids
    );
    return res.json({ data });
  }
);

previousBalanceRouter.post(
  "/carry-forward/execute",
  requireAnyPermission(["fees.policy_manage", "fees.structure_manage", "academics.promotion.execute", "students.promote"]),
  async (req: Request, res: Response) => {
    const parsed = carryForwardActionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        error: parsed.error.issues[0]?.message || "Invalid carry-forward payload",
      });
    }

    const result = await executeCarryForward(
      req.schoolId!,
      parsed.data.source_academic_year_id,
      parsed.data.target_academic_year_id,
      {
        studentIds: parsed.data.student_ids,
        actorId: req.user?.id ?? null,
      }
    );

    await createAuditLogEntry({
      schoolId: req.schoolId!,
      actorId: req.user?.id || "system",
      action: "previous_year_balance.carry_forward",
      entity: "carry_forward_batch",
      entityId: result.batch_id || req.schoolId!,
      after: result,
    }).catch(() => {});

    return res.json({ data: result });
  }
);
