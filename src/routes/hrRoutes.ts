/**
 * Express API Routes for Staff & HR Management System (/api/hr)
 * Enforces requireSchoolContext (multi-tenant isolation), granular RBAC permissions,
 * Zod validation, sensitive PII checks, and append-only audit logs.
 */

import { Router, type Request, type Response } from "express";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSchoolContext } from "../middleware/auth";
import { getRequestPermissions, requireAnyPermission, requirePermission } from "../middleware/permissions";
import { createAuditLogEntry } from "../middleware/audit";
import { supabase as defaultSupabase } from "../lib/supabase";
import {
  hrAttendanceCorrectionCreateSchema,
  hrAttendanceSaveSchema,
  hrDepartmentSchema,
  hrDesignationSchema,
  hrLeaveRequestCreateSchema,
  hrLeaveTypeSchema,
  hrSalaryAssignmentSchema,
  hrSalaryComponentSchema,
  hrStaffCreateSchema,
  hrStaffUpdateSchema,
} from "../../packages/shared/src/schemas/hr";
import {
  addStaffExperience,
  addStaffQualification,
  archiveHrStaff,
  createHrStaff,
  deleteDepartment,
  deleteDesignation,
  deleteStaffExperience,
  deleteStaffQualification,
  generateStaffExcelTemplate,
  getHrSettings,
  getHrStaffDetail,
  importStaffRows,
  listDepartments,
  listDesignations,
  listHrStaff,
  type HrServiceResult,
  updateHrSettings,
  updateHrStaff,
  uploadStaffProfilePhoto,
  upsertDepartment,
  upsertDesignation,
} from "../services/hr/hrCoreService";
import {
  applyLeaveRequest,
  cancelLeaveRequest,
  createAttendanceCorrection,
  deleteHoliday,
  getMonthlyAttendanceRegister,
  getStaffAttendanceForDate,
  initializeLeaveBalancesForYear,
  listAttendanceCorrections,
  listHolidays,
  listLeaveBalances,
  listLeaveRequests,
  listLeaveTypes,
  reviewAttendanceCorrection,
  reviewLeaveRequest,
  saveStaffAttendanceBatch,
  upsertHoliday,
  upsertLeaveType,
} from "../services/hr/hrAttendanceLeaveService";
import {
  assignStaffSalary,
  generateMonthlyPayrollRun,
  generatePayrollBankAdviceExcel,
  generatePayslipHtml,
  getPayrollRunDetail,
  getPayslipDetail,
  listPayrollRuns,
  listSalaryComponents,
  listSalaryStructures,
  listStaffSalaryOverview,
  settlePayrollItemPayment,
  transitionPayrollRunStatus,
  updatePayrollItemAdjustment,
  upsertSalaryComponent,
  upsertSalaryStructure,
} from "../services/hr/hrPayrollService";
import {
  deleteStaffDocument,
  exportHrReportExcel,
  generateHrReport,
  getHrOverviewDashboard,
  getStaffDocumentSignedUrl,
  grantOrUpdateStaffPortalAccess,
  issueStaffIdCards,
  listStaffAccessOverview,
  listStaffDocuments,
  listStaffIdCards,
  revokeStaffPortalAccess,
  syncTransportStaffToHr,
  updateStaffIdCardStatus,
  uploadStaffDocument,
  verifyStaffDocument,
} from "../services/hr/hrDocsCardsAccessService";

const router = Router();
router.use(requireSchoolContext);

function getContext(req: Request): { schoolId: string; userId?: string; client: SupabaseClient } {
  const schoolId = req.schoolId || req.user?.school_id;
  if (!schoolId) throw new Error("Missing tenant school context.");
  return {
    schoolId,
    userId: req.user?.id,
    client: req.supabaseClient || defaultSupabase,
  };
}

function canViewSensitive(req: Request): boolean {
  const perms = getRequestPermissions(req);
  return perms.includes("hr.sensitive.view");
}

function sendResult<T>(res: Response, result: HrServiceResult<T>, successStatus = 200) {
  if (result.error) {
    return res.status(result.statusCode || 400).json({
      success: false,
      code: result.code || "HR_ERROR",
      error: result.error,
    });
  }
  return res.status(successStatus).json({ success: true, data: result.data });
}

async function auditHr(req: Request, action: string, entity: string, entityId?: string, after?: any, reason?: string) {
  const { schoolId, userId, client } = getContext(req);
  await createAuditLogEntry({
    schoolId,
    actorId: userId,
    action,
    entity,
    entityId,
    after,
    reason,
    ip: req.ip || (req.headers["x-forwarded-for"] as string) || undefined,
    client,
  });
}

// ─── 1. Overview & Settings ─────────────────────────────────────────────────

router.get("/overview", requirePermission("hr.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await getHrOverviewDashboard(schoolId, client));
});

router.get("/settings", requirePermission("hr.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await getHrSettings(schoolId, client));
});

router.put("/settings", requirePermission("hr.settings.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const result = await updateHrSettings(schoolId, req.body || {}, client);
  if (!result.error) await auditHr(req, "hr.settings.update", "hr_settings", result.data?.id, req.body);
  sendResult(res, result);
});

// ─── 2. Organization (Departments & Designations) ───────────────────────────

router.get("/departments", requirePermission("hr.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await listDepartments(schoolId, client));
});

router.post("/departments", requirePermission("hr.organization.manage"), async (req, res) => {
  const parsed = hrDepartmentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, client } = getContext(req);
  const result = await upsertDepartment(schoolId, parsed.data, undefined, client);
  if (!result.error) await auditHr(req, "hr.department.create", "hr_departments", result.data?.id, result.data);
  sendResult(res, result, 201);
});

router.put("/departments/:id", requirePermission("hr.organization.manage"), async (req, res) => {
  const parsed = hrDepartmentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, client } = getContext(req);
  const result = await upsertDepartment(schoolId, parsed.data, String(req.params.id), client);
  if (!result.error) await auditHr(req, "hr.department.update", "hr_departments", String(req.params.id), result.data);
  sendResult(res, result);
});

router.delete("/departments/:id", requirePermission("hr.organization.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const result = await deleteDepartment(schoolId, String(req.params.id), client);
  if (!result.error) await auditHr(req, "hr.department.delete", "hr_departments", String(req.params.id));
  sendResult(res, result);
});

router.get("/designations", requirePermission("hr.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await listDesignations(schoolId, client));
});

router.post("/designations", requirePermission("hr.organization.manage"), async (req, res) => {
  const parsed = hrDesignationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, client } = getContext(req);
  const result = await upsertDesignation(schoolId, parsed.data, undefined, client);
  if (!result.error) await auditHr(req, "hr.designation.create", "hr_designations", result.data?.id, result.data);
  sendResult(res, result, 201);
});

router.put("/designations/:id", requirePermission("hr.organization.manage"), async (req, res) => {
  const parsed = hrDesignationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, client } = getContext(req);
  const result = await upsertDesignation(schoolId, parsed.data, String(req.params.id), client);
  if (!result.error) await auditHr(req, "hr.designation.update", "hr_designations", String(req.params.id), result.data);
  sendResult(res, result);
});

router.delete("/designations/:id", requirePermission("hr.organization.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const result = await deleteDesignation(schoolId, String(req.params.id), client);
  if (!result.error) await auditHr(req, "hr.designation.delete", "hr_designations", String(req.params.id));
  sendResult(res, result);
});

// ─── 3. Staff Directory, Wizard, Profile, Import/Export ─────────────────────

router.get("/staff", requirePermission("hr.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const result = await listHrStaff(
    schoolId,
    {
      search: req.query.search as string,
      department_id: req.query.department_id as string,
      staff_category: req.query.staff_category as string,
      employment_type: req.query.employment_type as string,
      status: req.query.status as string,
      role: req.query.role as string,
      includeArchived: req.query.includeArchived === "true",
    },
    canViewSensitive(req),
    client
  );
  sendResult(res, result);
});

router.get("/staff/import-template", requirePermission("hr.staff.manage"), async (req, res) => {
  try {
    const { schoolId, client } = getContext(req);
    const buffer = await generateStaffExcelTemplate(schoolId, client);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="myzkool-staff-import-template.xlsx"');
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || "Template generation failed." });
  }
});

router.post("/staff/bulk-import", requirePermission("hr.staff.manage"), async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) return res.status(400).json({ success: false, error: "No rows provided for import." });
  const { schoolId, userId, client } = getContext(req);
  const result = await importStaffRows(schoolId, userId, rows, client);
  if (!result.error) await auditHr(req, "hr.staff.bulk_import", "hr_staff", undefined, { importedCount: result.data?.importedCount });
  sendResult(res, result);
});

router.post("/staff/sync-transport", requirePermission("hr.staff.manage"), async (req, res) => {
  const { schoolId, userId, client } = getContext(req);
  const result = await syncTransportStaffToHr(schoolId, userId, client);
  sendResult(res, result);
});

router.get("/staff/:id", requirePermission("hr.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await getHrStaffDetail(schoolId, String(req.params.id), canViewSensitive(req), client));
});

router.post("/staff", requirePermission("hr.staff.manage"), async (req, res) => {
  const parsed = hrStaffCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, userId, client } = getContext(req);
  const result = await createHrStaff(schoolId, userId, parsed.data, client);
  if (result.error || !result.data) return sendResult(res, result);

  // Provision initial salary if basic_pay_paise specified
  if (parsed.data.basic_pay_paise !== undefined && parsed.data.basic_pay_paise > 0) {
    await assignStaffSalary(
      schoolId,
      userId,
      {
        staff_id: result.data.id,
        structure_id: parsed.data.salary_structure_id || null,
        basic_pay_paise: parsed.data.basic_pay_paise,
        earnings: [{ code: "BASIC", name: "Basic Pay", amount_paise: parsed.data.basic_pay_paise }],
        deductions: [],
      },
      client
    );
  }

  // Provision ERP access if enabled during wizard
  if (parsed.data.portal_access_enabled && result.data.email) {
    await grantOrUpdateStaffPortalAccess(
      schoolId,
      userId,
      {
        staff_id: result.data.id,
        email: result.data.email,
        erp_role: parsed.data.erp_role || (result.data.role === "accountant" ? "accountant" : "teacher"),
        extra_permissions: parsed.data.extra_permissions || [],
      },
      client
    );
  }

  await auditHr(req, "hr.staff.create", "hr_staff", result.data.id, { employee_code: result.data.employee_code, role: result.data.role });
  sendResult(res, result, 201);
});

router.put("/staff/:id", requirePermission("hr.staff.manage"), async (req, res) => {
  const parsed = hrStaffUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, client } = getContext(req);
  const result = await updateHrStaff(schoolId, String(req.params.id), parsed.data, client);
  if (!result.error) await auditHr(req, "hr.staff.update", "hr_staff", String(req.params.id), { fields: Object.keys(parsed.data) });
  sendResult(res, result);
});

router.delete("/staff/:id", requirePermission("hr.staff.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const result = await archiveHrStaff(schoolId, String(req.params.id), req.body?.reason, client);
  if (!result.error) await auditHr(req, "hr.staff.archive", "hr_staff", String(req.params.id), undefined, req.body?.reason);
  sendResult(res, result);
});

router.post("/staff/:id/photo", requirePermission("hr.staff.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const { file_name, mime_type, base64_content } = req.body || {};
  if (!file_name || !base64_content) return res.status(400).json({ success: false, error: "Image payload required." });
  sendResult(res, await uploadStaffProfilePhoto(schoolId, String(req.params.id), file_name, mime_type, base64_content, client));
});

router.post("/staff/:id/qualifications", requirePermission("hr.staff.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await addStaffQualification(schoolId, String(req.params.id), req.body, client), 201);
});

router.delete("/qualifications/:qualId", requirePermission("hr.staff.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await deleteStaffQualification(schoolId, String(req.params.qualId), client));
});

router.post("/staff/:id/experience", requirePermission("hr.staff.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await addStaffExperience(schoolId, String(req.params.id), req.body, client), 201);
});

router.delete("/experience/:expId", requirePermission("hr.staff.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await deleteStaffExperience(schoolId, String(req.params.expId), client));
});

// ─── 4. Attendance & Holidays ───────────────────────────────────────────────

router.get("/holidays", requirePermission("hr.attendance.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await listHolidays(schoolId, req.query.year as string, client));
});

router.post("/holidays", requirePermission("hr.attendance.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await upsertHoliday(schoolId, req.body, undefined, client), 201);
});

router.delete("/holidays/:id", requirePermission("hr.attendance.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await deleteHoliday(schoolId, String(req.params.id), client));
});

router.get("/attendance", requirePermission("hr.attendance.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const date = (req.query.date as string) || new Date().toISOString().split("T")[0];
  sendResult(res, await getStaffAttendanceForDate(schoolId, date, req.query.department_id as string, client));
});

router.post("/attendance", requirePermission("hr.attendance.manage"), async (req, res) => {
  const parsed = hrAttendanceSaveSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, userId, client } = getContext(req);
  const result = await saveStaffAttendanceBatch(schoolId, userId, parsed.data.attendance_date, parsed.data.entries, client);
  if (!result.error) await auditHr(req, "hr.attendance.mark", "hr_attendance", undefined, { date: parsed.data.attendance_date, count: parsed.data.entries.length });
  sendResult(res, result);
});

router.get("/attendance/monthly", requirePermission("hr.attendance.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const month = Number(req.query.month) || new Date().getMonth() + 1;
  const year = Number(req.query.year) || new Date().getFullYear();
  sendResult(res, await getMonthlyAttendanceRegister(schoolId, month, year, req.query.department_id as string, client));
});

router.get("/attendance/corrections", requirePermission("hr.attendance.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await listAttendanceCorrections(schoolId, req.query.status as string, client));
});

router.post("/attendance/corrections", requireAnyPermission(["hr.attendance.read", "hr.attendance.manage"]), async (req, res) => {
  const parsed = hrAttendanceCorrectionCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, userId, client } = getContext(req);
  sendResult(res, await createAttendanceCorrection(schoolId, userId, parsed.data, client), 201);
});

router.put("/attendance/corrections/:id/review", requirePermission("hr.attendance.manage"), async (req, res) => {
  const decision = req.body?.decision === "approved" ? "approved" : "rejected";
  const { schoolId, userId, client } = getContext(req);
  const result = await reviewAttendanceCorrection(schoolId, String(req.params.id), decision, userId, req.body?.remarks, client);
  if (!result.error) await auditHr(req, `hr.attendance_correction.${decision}`, "hr_attendance_corrections", String(req.params.id));
  sendResult(res, result);
});

// ─── 5. Leaves & Balances ───────────────────────────────────────────────────

router.get("/leaves/types", requireAnyPermission(["hr.read", "hr.leaves.apply", "hr.leaves.approve"]), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await listLeaveTypes(schoolId, client));
});

router.post("/leaves/types", requirePermission("hr.settings.manage"), async (req, res) => {
  const parsed = hrLeaveTypeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, client } = getContext(req);
  sendResult(res, await upsertLeaveType(schoolId, parsed.data, undefined, client), 201);
});

router.put("/leaves/types/:id", requirePermission("hr.settings.manage"), async (req, res) => {
  const parsed = hrLeaveTypeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, client } = getContext(req);
  sendResult(res, await upsertLeaveType(schoolId, parsed.data, String(req.params.id), client));
});

router.get("/leaves/balances", requireAnyPermission(["hr.read", "hr.leaves.apply", "hr.leaves.approve"]), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const year = (req.query.year as string) || String(new Date().getFullYear());
  sendResult(res, await listLeaveBalances(schoolId, year, req.query.staff_id as string, client));
});

router.post("/leaves/balances/initialize", requirePermission("hr.leaves.approve"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const year = String(req.body?.year || new Date().getFullYear());
  sendResult(res, await initializeLeaveBalancesForYear(schoolId, year, client));
});

router.get("/leaves/requests", requireAnyPermission(["hr.read", "hr.leaves.apply", "hr.leaves.approve"]), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await listLeaveRequests(schoolId, { status: req.query.status as string, staff_id: req.query.staff_id as string }, client));
});

router.post("/leaves/requests", requireAnyPermission(["hr.leaves.apply", "hr.leaves.approve"]), async (req, res) => {
  const parsed = hrLeaveRequestCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, userId, client } = getContext(req);
  const perms = getRequestPermissions(req);
  const canManageOthers = perms.includes("hr.leaves.approve") || perms.includes("hr.staff.manage");
  const result = await applyLeaveRequest(schoolId, userId, parsed.data, client, { canApplyForOthers: canManageOthers });
  if (!result.error) await auditHr(req, "hr.leave.apply", "hr_leave_requests", result.data?.id, result.data);
  sendResult(res, result, 201);
});

router.post("/leaves/requests/:id/cancel", requireAnyPermission(["hr.leaves.apply", "hr.leaves.approve"]), async (req, res) => {
  const { schoolId, userId, client } = getContext(req);
  const perms = getRequestPermissions(req);
  const canCancelOthers = perms.includes("hr.leaves.approve");
  const result = await cancelLeaveRequest(schoolId, String(req.params.id), userId, req.body?.comment, client, { canCancelOthers });
  if (!result.error) await auditHr(req, "hr.leave.cancelled", "hr_leave_requests", String(req.params.id), undefined, req.body?.comment);
  sendResult(res, result);
});

router.put("/leaves/requests/:id/review", requirePermission("hr.leaves.approve"), async (req, res) => {
  const decision = req.body?.decision;
  if (!["approved", "rejected", "cancelled"].includes(decision)) {
    return res.status(400).json({ success: false, error: "Decision must be approved, rejected, or cancelled." });
  }
  const { schoolId, userId, client } = getContext(req);
  const result = await reviewLeaveRequest(
    schoolId,
    String(req.params.id),
    decision,
    userId,
    req.body?.comment,
    client,
    { callerRole: req.userRole }
  );
  if (!result.error) await auditHr(req, `hr.leave.${decision}`, "hr_leave_requests", String(req.params.id), undefined, req.body?.comment);
  sendResult(res, result);
});

// ─── 6. Payroll & Salary Structures ─────────────────────────────────────────

router.get("/payroll/components", requirePermission("hr.payroll.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await listSalaryComponents(schoolId, client));
});

router.post("/payroll/components", requirePermission("hr.payroll.manage"), async (req, res) => {
  const parsed = hrSalaryComponentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, client } = getContext(req);
  sendResult(res, await upsertSalaryComponent(schoolId, parsed.data, undefined, client), 201);
});

router.get("/payroll/structures", requirePermission("hr.payroll.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await listSalaryStructures(schoolId, client));
});

router.post("/payroll/structures", requirePermission("hr.payroll.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await upsertSalaryStructure(schoolId, req.body, undefined, client), 201);
});

router.put("/payroll/structures/:id", requirePermission("hr.payroll.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await upsertSalaryStructure(schoolId, req.body, String(req.params.id), client));
});

router.get("/payroll/staff-salaries", requirePermission("hr.payroll.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await listStaffSalaryOverview(schoolId, client));
});

router.post("/payroll/staff-salaries", requirePermission("hr.payroll.manage"), async (req, res) => {
  const parsed = hrSalaryAssignmentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message });
  const { schoolId, userId, client } = getContext(req);
  const result = await assignStaffSalary(schoolId, userId, parsed.data, client);
  if (!result.error) await auditHr(req, "hr.salary.assign", "hr_salary_assignment", parsed.data.staff_id, { net_salary_paise: result.data?.net_salary_paise });
  sendResult(res, result, 201);
});

router.get("/payroll/runs", requirePermission("hr.payroll.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await listPayrollRuns(schoolId, client));
});

router.post("/payroll/runs/generate", requirePermission("hr.payroll.manage"), async (req, res) => {
  const month = Number(req.body?.pay_month);
  const year = Number(req.body?.pay_year);
  if (!month || month < 1 || month > 12 || !year || year < 2000) {
    return res.status(400).json({ success: false, error: "Valid pay_month (1-12) and pay_year are required." });
  }
  const { schoolId, userId, client } = getContext(req);
  const result = await generateMonthlyPayrollRun(schoolId, userId, month, year, client);
  if (!result.error) await auditHr(req, "hr.payroll.generate", "hr_payroll_runs", result.data?.run?.id, { month, year });
  sendResult(res, result, 201);
});

router.get("/payroll/runs/:runId", requirePermission("hr.payroll.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await getPayrollRunDetail(schoolId, String(req.params.runId), client));
});

router.put("/payroll/runs/:runId/status", requirePermission("hr.payroll.manage"), async (req, res) => {
  const targetStatus = req.body?.status;
  if (!["reviewed", "finalized", "paid"].includes(targetStatus)) {
    return res.status(400).json({ success: false, error: "Invalid payroll transition status." });
  }
  if (targetStatus === "paid") {
    const perms = getRequestPermissions(req);
    if (!perms.includes("hr.payroll.pay")) {
      return res.status(403).json({ success: false, code: "FORBIDDEN", error: "Permission required: hr.payroll.pay" });
    }
  }
  const { schoolId, userId, client } = getContext(req);
  const result = await transitionPayrollRunStatus(schoolId, String(req.params.runId), targetStatus, userId, req.body?.payment_reference, client);
  if (!result.error) await auditHr(req, `hr.payroll.${targetStatus}`, "hr_payroll_runs", String(req.params.runId));
  sendResult(res, result);
});

router.get("/payroll/runs/:runId/bank-advice", requirePermission("hr.payroll.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const result = await generatePayrollBankAdviceExcel(schoolId, String(req.params.runId), client);
  if (result.error || !result.data) return sendResult(res, result);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="salary-bank-advice-${req.params.runId}.xlsx"`);
  res.send(result.data);
});

router.put("/payroll/items/:itemId", requirePermission("hr.payroll.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await updatePayrollItemAdjustment(schoolId, String(req.params.itemId), req.body || {}, client));
});

router.put("/payroll/items/:itemId/payment", requirePermission("hr.payroll.pay"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const result = await settlePayrollItemPayment(schoolId, String(req.params.itemId), req.body || {}, client);
  if (!result.error) await auditHr(req, "hr.payroll.item_pay", "hr_payroll_items", String(req.params.itemId), req.body);
  sendResult(res, result);
});

router.get("/payroll/payslips/:payslipId", requirePermission("hr.payroll.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await getPayslipDetail(schoolId, String(req.params.payslipId), client));
});

router.get("/payroll/payslips/:payslipId/html", requirePermission("hr.payroll.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const detail = await getPayslipDetail(schoolId, String(req.params.payslipId), client);
  if (detail.error || !detail.data) return sendResult(res, detail);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(generatePayslipHtml(detail.data));
});

// ─── 7. Documents, ID Cards, Access Management, Reports ─────────────────────

router.get("/documents", requirePermission("hr.documents.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(
    res,
    await listStaffDocuments(
      schoolId,
      {
        staff_id: req.query.staff_id as string,
        doc_category: req.query.doc_category as string,
        verification_status: req.query.verification_status as string,
        expiring_soon_days: req.query.expiring_soon_days ? Number(req.query.expiring_soon_days) : undefined,
      },
      client
    )
  );
});

router.post("/documents", requirePermission("hr.documents.manage"), async (req, res) => {
  const { schoolId, userId, client } = getContext(req);
  if (!req.body?.staff_id || !req.body?.doc_type || !req.body?.title) {
    return res.status(400).json({ success: false, error: "staff_id, doc_type, and title are required." });
  }
  const result = await uploadStaffDocument(schoolId, userId, req.body, client);
  if (!result.error) await auditHr(req, "hr.document.upload", "hr_staff_documents", result.data?.id, { doc_type: req.body.doc_type });
  sendResult(res, result, 201);
});

router.get("/documents/:id/signed-url", requirePermission("hr.documents.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await getStaffDocumentSignedUrl(schoolId, String(req.params.id), client));
});

router.put("/documents/:id/verify", requirePermission("hr.documents.manage"), async (req, res) => {
  const status = req.body?.verification_status || "verified";
  const { schoolId, userId, client } = getContext(req);
  const result = await verifyStaffDocument(schoolId, String(req.params.id), status, userId, req.body?.notes, client);
  if (!result.error) await auditHr(req, `hr.document.${status}`, "hr_staff_documents", String(req.params.id));
  sendResult(res, result);
});

router.delete("/documents/:id", requirePermission("hr.documents.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const result = await deleteStaffDocument(schoolId, String(req.params.id), client);
  if (!result.error) await auditHr(req, "hr.document.delete", "hr_staff_documents", String(req.params.id));
  sendResult(res, result);
});

router.get("/id-cards", requirePermission("hr.read"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "https";
  const host = (req.headers["x-forwarded-host"] as string) || req.get("host") || "myzkool.in";
  sendResult(res, await listStaffIdCards(schoolId, `${proto}://${host}`, client));
});

router.post("/id-cards/issue", requirePermission("hr.id_cards.manage"), async (req, res) => {
  const staffIds = Array.isArray(req.body?.staff_ids) ? req.body.staff_ids : [];
  if (staffIds.length === 0) return res.status(400).json({ success: false, error: "Select at least one staff member." });
  const { schoolId, client } = getContext(req);
  const result = await issueStaffIdCards(schoolId, { staff_ids: staffIds, theme_id: req.body?.theme_id, valid_until: req.body?.valid_until }, client);
  if (!result.error) await auditHr(req, "hr.id_card.issue", "hr_staff_id_cards", undefined, { count: staffIds.length });
  sendResult(res, result);
});

router.put("/id-cards/:cardId/status", requirePermission("hr.id_cards.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const result = await updateStaffIdCardStatus(schoolId, String(req.params.cardId), req.body, client);
  if (!result.error) await auditHr(req, "hr.id_card.status", "hr_staff_id_cards", String(req.params.cardId), req.body);
  sendResult(res, result);
});

router.get("/access", requirePermission("hr.access.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  sendResult(res, await listStaffAccessOverview(schoolId, client));
});

router.post("/access/grant", requirePermission("hr.access.manage"), async (req, res) => {
  const { schoolId, userId, client } = getContext(req);
  if (!req.body?.staff_id || !req.body?.erp_role) {
    return res.status(400).json({ success: false, error: "staff_id and erp_role are required." });
  }
  const result = await grantOrUpdateStaffPortalAccess(schoolId, userId, req.body, client);
  if (!result.error) await auditHr(req, "hr.access.grant", "hr_access", req.body.staff_id, { erp_role: req.body.erp_role });
  sendResult(res, result);
});

router.post("/access/revoke", requirePermission("hr.access.manage"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  if (!req.body?.staff_id) return res.status(400).json({ success: false, error: "staff_id is required." });
  const result = await revokeStaffPortalAccess(schoolId, String(req.body.staff_id), client);
  if (!result.error) await auditHr(req, "hr.access.revoke", "hr_access", String(req.body.staff_id));
  sendResult(res, result);
});

router.get("/reports/:reportKey", requirePermission("hr.reports.view"), async (req, res) => {
  const { schoolId, client } = getContext(req);
  const result = await generateHrReport(
    schoolId,
    String(req.params.reportKey),
    {
      month: req.query.month ? Number(req.query.month) : undefined,
      year: req.query.year ? Number(req.query.year) : undefined,
      department_id: req.query.department_id as string,
    },
    client
  );
  if (req.query.format === "xlsx" && result.data) {
    const buf = await exportHrReportExcel(result.data.title, result.data.columns, result.data.rows);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="hr-report-${req.params.reportKey}.xlsx"`);
    return res.send(buf);
  }
  sendResult(res, result);
});

export default router;
