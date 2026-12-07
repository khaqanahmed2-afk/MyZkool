import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import http from "node:http";
import { hasPermission } from "../packages/shared/src/permissions";
import {
  maskAadhaar,
  maskBankAccount,
  maskPan,
  sanitizeStaffForReader,
} from "../src/services/hr/hrCoreService";
import { computeMonthlyPayslipPaise, generatePayslipHtml } from "../src/services/hr/hrPayrollService";
import { resolveRequestedSchoolAccess } from "../src/lib/schoolAuthorization";
import { requirePermission } from "../src/middleware/permissions";
import type { HrSettings, HrStaffSalaryAssignment } from "../src/types/hr";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

async function run() {
  // 1. Permission Matrix Tests
  await test("HR permissions follow strict RBAC defaults", () => {
    assert.equal(hasPermission("owner", "hr.payroll.pay"), true);
    assert.equal(hasPermission("school_admin", "hr.staff.manage"), true);
    assert.equal(hasPermission("accountant", "hr.payroll.manage"), true);
    assert.equal(hasPermission("accountant", "hr.staff.manage"), false);
    assert.equal(hasPermission("teacher", "hr.leaves.apply"), true);
    assert.equal(hasPermission("teacher", "hr.payroll.read"), false);
    assert.equal(hasPermission("teacher", "hr.sensitive.view"), false);
    assert.equal(hasPermission("driver", "hr.attendance.manage"), false);
  });

  // 2. PII Masking Tests
  await test("Sensitive PII identifiers are masked and restricted by permission", () => {
    assert.equal(maskAadhaar("1234 5678 9012"), "9012");
    assert.equal(maskPan("abcde1234f"), "AB*****34F");
    assert.equal(maskBankAccount("0001122334455"), "XXXX4455");

    const raw = {
      id: "st-1",
      school_id: "sch-1",
      first_name: "Priya",
      last_name: "Sharma",
      role: "teacher",
      status: "active",
      aadhaar_last4: "9012",
      pan_masked: "AB*****34F",
      bank_account_no_masked: "XXXX4455",
      uan_number: "100234567890",
      bank_account_enc: "SECRET_CIPHERTEXT",
      portal_access_enabled: true,
      created_at: "",
      updated_at: "",
    };

    const restricted = sanitizeStaffForReader(raw, false);
    assert.equal(restricted.aadhaar_last4, "XXXX-9012");
    assert.equal(restricted.pan_masked, "Restricted");
    assert.equal(restricted.bank_account_no_masked, "Restricted");
    assert.equal(restricted.uan_number, "Restricted");
    assert.equal((restricted as any).bank_account_enc, undefined);

    const privileged = sanitizeStaffForReader(raw, true);
    assert.equal(privileged.pan_masked, "AB*****34F");
    assert.equal(privileged.bank_account_no_masked, "XXXX4455");
  });

  // 3. Integer-Paise Payroll & Statutory Calculation Tests
  await test("Payroll calculator computes exact integer-paise earnings, LOP, PF cap, ESIC, PT, TDS", () => {
    const settings: HrSettings = {
      id: "set-1",
      school_id: "sch-1",
      employee_code_prefix: "EMP",
      employee_code_next_seq: 1,
      employee_code_padding: 4,
      auto_generate_employee_code: true,
      working_days: [1, 2, 3, 4, 5, 6],
      second_saturday_off: false,
      default_shift_start: "08:00",
      default_shift_end: "15:00",
      late_grace_minutes: 15,
      half_day_threshold_minutes: 240,
      attendance_lock_days: 7,
      allow_self_leave_apply: true,
      leave_approval_levels: 1,
      payroll_cycle_day: 1,
      pf_enabled: true,
      pf_employee_rate_bps: 1200,
      pf_employer_rate_bps: 1200,
      pf_wage_ceiling_paise: 1500000, // ₹15,000 cap
      esic_enabled: true,
      esic_employee_rate_bps: 75,
      esic_employer_rate_bps: 325,
      esic_wage_ceiling_paise: 2100000, // ₹21,000 cap
      pt_enabled: true,
      pt_default_amount_paise: 20000, // ₹200
      tds_enabled: true,
      lop_calculation_mode: "fixed_30",
      payslip_theme: "classic_blue",
    };

    const assignment: HrStaffSalaryAssignment = {
      id: "sal-1",
      school_id: "sch-1",
      staff_id: "st-1",
      effective_from: "2026-04-01",
      basic_pay_paise: 2000000, // ₹20,000 (above ₹15k PF ceiling)
      earnings: [
        { code: "BASIC", name: "Basic Pay", amount_paise: 2000000 },
        { code: "HRA", name: "HRA", amount_paise: 1000000 },
      ],
      deductions: [],
      gross_salary_paise: 3000000, // ₹30,000 (above ₹21k ESIC ceiling -> ESIC = 0)
      total_deductions_paise: 0,
      net_salary_paise: 3000000,
      pf_applicable: true,
      esic_applicable: true,
      pt_applicable: true,
      tds_monthly_paise: 50000, // ₹500
      payment_mode: "bank_transfer",
      is_current: true,
      created_at: "",
    };

    const fullMonth = computeMonthlyPayslipPaise({
      assignment,
      settings,
      calendarDays: 30,
      presentDays: 30,
      paidLeaveDays: 0,
      lopDays: 0,
      bonusPaise: 100000, // ₹1,000
    });

    assert.equal(fullMonth.gross_earnings_paise, 3100000);
    assert.equal(fullMonth.pf_employee_paise, 180000); // 12% of ₹15,000 cap = ₹1,800
    assert.equal(fullMonth.esic_employee_paise, 0); // Excluded because gross > ₹21,000
    assert.equal(fullMonth.pt_paise, 20000);
    assert.equal(fullMonth.tds_paise, 50000);
    assert.equal(fullMonth.total_deductions_paise, 250000);
    assert.equal(fullMonth.net_pay_paise, 2850000);

    // Proration with 1.5 LOP days out of 30
    const lopMonth = computeMonthlyPayslipPaise({
      assignment,
      settings,
      calendarDays: 30,
      presentDays: 28.5,
      paidLeaveDays: 0,
      lopDays: 1.5,
    });
    assert.equal(lopMonth.payable_days, 28.5);
    assert.equal(lopMonth.gross_earnings_paise, 2850000); // 95% of 30,000 INR = 28,500 INR
    assert.equal(lopMonth.lop_deduction_paise, 150000);
    assert.ok(Number.isInteger(lopMonth.net_pay_paise));
  });

  // 4. Payslip HTML Render XSS Escape Check
  await test("Payslip HTML escapes malicious HTML payloads safely", () => {
    const html = generatePayslipHtml({
      item: {
        id: "i1",
        school_id: "s1",
        payroll_run_id: "r1",
        staff_id: "st1",
        payslip_number: "PS-202604-0001",
        staff_snapshot: { full_name: '<script>alert("xss")</script>' },
        calendar_days: 30,
        payable_days: 30,
        present_days: 30,
        paid_leave_days: 0,
        lop_days: 0,
        basic_pay_paise: 100000,
        earnings_breakdown: [{ code: "BASIC", name: "Basic", amount_paise: 100000 }],
        deductions_breakdown: [],
        gross_earnings_paise: 100000,
        lop_deduction_paise: 0,
        pf_employee_paise: 0,
        pf_employer_paise: 0,
        esic_employee_paise: 0,
        esic_employer_paise: 0,
        pt_paise: 0,
        tds_paise: 0,
        bonus_paise: 0,
        other_deduction_paise: 0,
        total_deductions_paise: 0,
        net_pay_paise: 100000,
        payment_status: "pending",
      },
      run: { period_label: "April 2026" } as any,
      school: { name: "Peace Convent School" },
      settings: { payslip_theme: "classic_blue" } as any,
    });
    assert.equal(html.includes("<script>alert"), false);
    assert.equal(html.includes("&lt;script&gt;"), true);
    assert.equal(html.includes("Peace Convent School"), true);
  });

  // 5. Cross-Tenant Rejection & Middleware Permission Enforcement
  await test("Cross-tenant school IDs and unauthorized RBAC roles are blocked server-side", async () => {
    const allowedMap = new Map([
      ["school-A", { school: { id: "school-A", name: "School A" } as any, role: "admin", extraPermissions: [], source: "member" as const }],
    ]);
    const denied = resolveRequestedSchoolAccess({
      membershipsBySchoolId: allowedMap,
      allowedSchoolIds: new Set(["school-A"]),
      authorizedSchools: [{ id: "school-A", name: "School A" } as any],
      profileDefaultSchoolId: "school-A",
      requestedHeaderSchoolId: "school-B",
    });
    assert.equal(denied.ok, false);
    if (!denied.ok) {
      assert.equal(denied.status, 403);
      assert.equal(denied.code, "CROSS_TENANT_FORBIDDEN");
    }

    const app = express();
    app.use((req, _res, next) => {
      (req as any).userRole = (req.headers["x-test-role"] as string) || "teacher";
      next();
    });
    app.get("/payroll", requirePermission("hr.payroll.read"), (_req, res) => res.json({ ok: true }));
    app.post("/staff", requirePermission("hr.staff.manage"), (_req, res) => res.json({ ok: true }));

    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as any).port;
    try {
      const rTeacher = await fetch(`http://127.0.0.1:${port}/payroll`, { headers: { "x-test-role": "teacher" } });
      assert.equal(rTeacher.status, 403);

      const rAccPayroll = await fetch(`http://127.0.0.1:${port}/payroll`, { headers: { "x-test-role": "accountant" } });
      assert.equal(rAccPayroll.status, 200);

      const rAccStaffWrite = await fetch(`http://127.0.0.1:${port}/staff`, { method: "POST", headers: { "x-test-role": "accountant" } });
      assert.equal(rAccStaffWrite.status, 403);

      const rAdminStaffWrite = await fetch(`http://127.0.0.1:${port}/staff`, { method: "POST", headers: { "x-test-role": "school_admin" } });
      assert.equal(rAdminStaffWrite.status, 200);
    } finally {
      server.close();
    }
  });

  // 6. Exact Sidebar Structure Verification
  await test("Sidebar renders all 11 primary Staff & HR pages in exact order without internal wizard", () => {
    const sidebarSrc = fs.readFileSync(path.join(process.cwd(), "src/components/admin/Sidebar.tsx"), "utf8");
    const expectedOrder = [
      "/admin/hr\"",
      "/admin/hr/staff\"",
      "/admin/hr/organization\"",
      "/admin/hr/attendance\"",
      "/admin/hr/leaves\"",
      "/admin/hr/payroll\"",
      "/admin/hr/documents\"",
      "/admin/hr/id-cards\"",
      "/admin/hr/access\"",
      "/admin/hr/reports\"",
      "/admin/hr/settings\"",
    ];
    let lastIdx = -1;
    for (const token of expectedOrder) {
      const idx = sidebarSrc.indexOf(token, Math.max(0, lastIdx));
      assert.ok(idx > lastIdx, `Missing or out-of-order sidebar item: ${token}`);
      lastIdx = idx;
    }
    assert.equal(sidebarSrc.includes("/admin/hr/staff/new"), false);
    assert.equal(sidebarSrc.includes("/admin/library"), false);
    assert.equal(sidebarSrc.includes("/admin/communication"), false);
  });

  console.log(`\nALL HR TESTS PASSED (${passed}/${passed})`);
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
