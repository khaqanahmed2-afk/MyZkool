/**
 * Previous Year Balance Management Service
 *
 * Authoritative financial lifecycle for previous academic year balances:
 * - Single source of truth on `student_dues` (source = 'carry_forward') + `fee_ledger` (entry_type = 'PREVIOUS_YEAR_BALANCE')
 * - Never silently overwrites existing balances; edits happen via authorized adjustment workflow
 * - Synchronizes `students.previous_year_balance_paise` strictly as derived cache
 * - Supports Individual Entry, Bulk Class/Section Entry, Excel/CSV Import,
 *   Authorized Adjustments, Audit/Payment History, Carry-Forward, and Dedicated Reporting.
 */

import ExcelJS from "exceljs";
import { supabase, isSupabaseConfigured } from "../lib/supabase";
import { ensureSystemHeads, getFeeHeads } from "./feeSetupService";
import { formatPaise } from "../lib/amountInWords";
import type {
  PreviousBalanceEntrySource,
  StudentDue,
  FeeLedgerEntry,
} from "../types/fees";

const DUES_KEY = (s: string) => `myzkool_student_dues_${s}`;
const LEDGER_KEY = (s: string) => `myzkool_fee_ledger_${s}`;
const STUDENTS_KEY = (s: string) => `myzkool_students_${s}`;
const ADJ_KEY = (s: string) => `myzkool_pyb_adjustments_${s}`;
const AUDIT_KEY = (s: string) => `myzkool_fee_audit_log_${s}`;
const ENR_KEY = (s: string) => `myzkool_student_enrollments_${s}`;
const CLASSES_KEY = (s: string) => `myzkool_classes_${s}`;
const SECTIONS_KEY = (s: string) => `myzkool_sections_${s}`;
const AY_KEY = (s: string) => `myzkool_academic_years_${s}`;
const RECEIPTS_KEY = (s: string) => `myzkool_fee_receipts_${s}`;
const RECEIPT_ITEMS_KEY = (s: string) => `myzkool_fee_receipt_items_${s}`;
const PAYMENTS_KEY = (s: string) => `myzkool_fee_payments_${s}`;

function lsGet<T>(key: string): T[] {
  if (typeof localStorage === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
}

function lsSet<T>(key: string, data: T[]): void {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(key, JSON.stringify(data));
  }
}

function isValidUuid(v: unknown): v is string {
  return (
    typeof v === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
  );
}

function getTodayIST(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function normalizeAcademicYearLabel(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, "");
}

export function buildHistoricalYearOptions(
  configuredYears: Array<{ id: string; label: string; start_year?: number; is_current?: boolean }>,
  currentYearId?: string
): Array<{ id: string | null; label: string; isConfigured: boolean }> {
  const current =
    configuredYears.find((y) => (currentYearId ? y.id === currentYearId : y.is_current)) ||
    configuredYears[0];
  const currentStartYear = current?.start_year || new Date().getFullYear();

  const optionMap = new Map<string, { id: string | null; label: string; isConfigured: boolean }>();

  for (const ay of configuredYears) {
    if (current && ay.id === current.id) continue;
    if (current?.start_year && ay.start_year && ay.start_year >= current.start_year) continue;
    const key = normalizeAcademicYearLabel(ay.label);
    if (key) {
      optionMap.set(key, { id: ay.id, label: ay.label, isConfigured: true });
    }
  }

  for (let offset = 1; offset <= 10; offset++) {
    const sy = currentStartYear - offset;
    const ey = sy + 1;
    const label = `${sy}-${ey}`;
    const key = normalizeAcademicYearLabel(label);
    if (!optionMap.has(key)) {
      optionMap.set(key, { id: null, label, isConfigured: false });
    }
  }

  return Array.from(optionMap.values()).sort((a, b) => b.label.localeCompare(a.label));
}

export function sanitizeDecimalRupeesInput(raw: string): {
  display: string;
  rupees: number;
  valid: boolean;
} {
  if (raw === "") {
    return { display: "", rupees: 0, valid: true };
  }
  let cleaned = raw.replace(/[^0-9.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot !== -1) {
    const before = cleaned.slice(0, firstDot);
    const after = cleaned
      .slice(firstDot + 1)
      .replace(/\./g, "")
      .slice(0, 2);
    cleaned = `${before || "0"}.${after}`;
  } else {
    if (cleaned.length > 1 && cleaned.startsWith("0")) {
      cleaned = cleaned.replace(/^0+/, "") || "0";
    }
  }

  if (cleaned.includes(".")) {
    const [intPart, decPart] = cleaned.split(".");
    const normInt = intPart.length > 1 && intPart.startsWith("0") ? intPart.replace(/^0+/, "") || "0" : intPart;
    cleaned = `${normInt}.${decPart}`;
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    return { display: cleaned, rupees: 0, valid: false };
  }
  return { display: cleaned, rupees: Math.round(num * 100) / 100, valid: true };
}

export function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

// ─── Types ───────────────────────────────────────────────────────────────────

export interface PreviousBalanceImportRow {
  row_number: number;
  admission_no: string;
  student_id?: string;
  student_name?: string;
  academic_year_id?: string | null;
  academic_year_label: string;
  amount_rupees: number;
  remarks?: string;
  status: "valid" | "invalid" | "warning" | "duplicate";
  issues: string[];
  error?: string;
}

export interface PreviousBalanceImportReport {
  total_rows: number;
  valid_count: number;
  invalid_count: number;
  duplicate_count: number;
  error_count: number;
  total_valid_paise: number;
  rows: PreviousBalanceImportRow[];
}

export interface PreviousBalanceRecordItem {
  id: string;
  student_id: string;
  admission_no: string;
  student_name: string;
  class_id?: string | null;
  class_name: string;
  section_id?: string | null;
  section_name: string;
  current_academic_year_id: string;
  current_academic_year_label: string;
  source_academic_year_id?: string | null;
  source_academic_year_label: string;
  entry_source: PreviousBalanceEntrySource;
  original_amount_paise: number;
  adjustments_paise: number;
  net_amount_paise: number;
  paid_paise: number;
  outstanding_paise: number;
  status: "pending" | "partial" | "paid" | "waived" | "carried_forward" | "cancelled";
  description: string;
  due_date: string;
  created_at: string;
  updated_at?: string;
}

export interface PreviousBalanceSummaryMetrics {
  total_original_paise: number;
  total_adjustments_paise: number;
  total_net_paise: number;
  total_recovered_paise: number;
  total_outstanding_paise: number;
  students_with_outstanding_count: number;
  total_records_count: number;
  recovery_rate_pct: number;
}

export interface PreviousBalanceDashboardData {
  summary: PreviousBalanceSummaryMetrics;
  items: PreviousBalanceRecordItem[];
  sourceYears: string[];
}

export interface PreviousBalanceAdjustmentRecord {
  id: string;
  due_id: string;
  adjustment_type: "increase" | "decrease" | "waiver" | "write_off" | "correction";
  amount_paise: number;
  before_net_paise: number;
  after_net_paise: number;
  reason: string;
  created_by?: string | null;
  created_by_name?: string | null;
  created_at: string;
}

export interface PreviousBalancePaymentAllocationRecord {
  receipt_id: string;
  receipt_no: string;
  receipt_date: string;
  receipt_status: string;
  payment_mode: string;
  allocated_paise: number;
  remarks?: string | null;
}

export interface PreviousBalanceDetailsData {
  record: PreviousBalanceRecordItem;
  adjustments: PreviousBalanceAdjustmentRecord[];
  payments: PreviousBalancePaymentAllocationRecord[];
  auditLogs: Array<{
    id: string;
    event_type: string;
    actor_id?: string | null;
    before_json?: any;
    after_json?: any;
    created_at: string;
  }>;
  ledgerEntries: FeeLedgerEntry[];
}

// ─── Templates & File Parsing ────────────────────────────────────────────────

export function generatePreviousBalancesTemplateCSV(): { csv: string; filename: string } {
  const headers = [
    "Admission Number",
    "Student Name",
    "Previous Academic Year",
    "Previous Year Balance",
    "Remarks",
  ];
  const sample = [
    "ADM-2025-001,Aarav Sharma,2024-2025,4500.00,Pending term fees from previous session",
    "ADM-2025-002,Diya Patel,2024-2025,2800.50,Outstanding transport balance",
  ];
  return {
    csv: [headers.join(","), ...sample].join("\n"),
    filename: "myzkool_previous_fee_balances_template.csv",
  };
}

export async function generatePreviousBalancesTemplateXLSX(): Promise<{
  buffer: ArrayBuffer;
  filename: string;
}> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MyZkool";
  const sheet = workbook.addWorksheet("Previous Year Balances");

  sheet.columns = [
    { header: "Admission Number", key: "admission_no", width: 22 },
    { header: "Student Name", key: "student_name", width: 26 },
    { header: "Previous Academic Year", key: "prev_year", width: 24 },
    { header: "Previous Year Balance", key: "balance", width: 24 },
    { header: "Remarks", key: "remarks", width: 38 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF2158E0" },
  };

  sheet.addRow({
    admission_no: "ADM-2025-001",
    student_name: "Aarav Sharma",
    prev_year: "2024-2025",
    balance: 4500,
    remarks: "Pending tuition balance from 2024-25",
  });
  sheet.addRow({
    admission_no: "ADM-2025-002",
    student_name: "Diya Patel",
    prev_year: "2023-2024",
    balance: 2800.5,
    remarks: "Historical arrear prior to MyZkool",
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: buffer as ArrayBuffer,
    filename: "myzkool_previous_year_balances_template.xlsx",
  };
}

export async function parsePreviousBalanceUploadFile(file: File): Promise<{
  rows: Array<{
    row_number: number;
    admission_no: string;
    student_name: string;
    academic_year_label: string;
    amount_raw: string;
    remarks: string;
  }>;
}> {
  const nameLower = file.name.toLowerCase();
  if (nameLower.endsWith(".xlsx") || nameLower.endsWith(".xls")) {
    const ab = await file.arrayBuffer();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(ab);
    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.rowCount <= 1) {
      throw new Error("Excel worksheet is empty or contains only headers.");
    }

    const parsed: Array<{
      row_number: number;
      admission_no: string;
      student_name: string;
      academic_year_label: string;
      amount_raw: string;
      remarks: string;
    }> = [];

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const cellStr = (idx: number) => {
        const val = row.getCell(idx).value;
        if (val === null || val === undefined) return "";
        if (typeof val === "object" && "text" in (val as any)) return String((val as any).text || "").trim();
        if (typeof val === "object" && "result" in (val as any)) return String((val as any).result ?? "").trim();
        return String(val).trim();
      };
      const adm = cellStr(1);
      const stuName = cellStr(2);
      const ayLabel = cellStr(3);
      const amt = cellStr(4);
      const rem = cellStr(5);
      if (!adm && !stuName && !ayLabel && !amt && !rem) return;
      parsed.push({
        row_number: rowNumber,
        admission_no: adm,
        student_name: stuName,
        academic_year_label: ayLabel,
        amount_raw: amt,
        remarks: rem,
      });
    });

    if (parsed.length === 0) {
      throw new Error("Excel file has no data rows.");
    }
    return { rows: parsed };
  }

  const text = await file.text();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length <= 1) {
    throw new Error("CSV file is empty or contains only headers.");
  }

  const parsed: Array<{
    row_number: number;
    admission_no: string;
    student_name: string;
    academic_year_label: string;
    amount_raw: string;
    remarks: string;
  }> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.every((c) => c === "")) continue;
    parsed.push({
      row_number: i + 1,
      admission_no: cols[0] || "",
      student_name: cols[1] || "",
      academic_year_label: cols[2] || "",
      amount_raw: cols[3] || "",
      remarks: cols[4] || "",
    });
  }
  return { rows: parsed };
}

// ─── Validation (CSV / Excel) ────────────────────────────────────────────────

export async function validatePreviousBalancesImport(params: {
  schoolId: string;
  csvContent?: string;
  parsedRows?: Array<{
    row_number: number;
    admission_no: string;
    student_name?: string;
    academic_year_label: string;
    amount_raw: string;
    remarks?: string;
  }>;
  currentAcademicYearId?: string;
  currentStudent?: { id?: string; admission_no?: string; name?: string };
}): Promise<PreviousBalanceImportReport> {
  const { schoolId, csvContent, parsedRows, currentAcademicYearId, currentStudent } = params;

  let rawRows = parsedRows;
  if (!rawRows) {
    const lines = String(csvContent || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length <= 1) {
      throw new Error("CSV file is empty or contains only headers.");
    }

    rawRows = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      rawRows.push({
        row_number: i + 1,
        admission_no: cols[0] || "",
        student_name: cols[1] || "",
        academic_year_label: cols[2] || "",
        amount_raw: cols[3] || "",
        remarks: cols[4] || "",
      });
    }
  }

  let ayList: Array<{ id: string; label: string; is_current?: boolean }> = [];
  let schoolStudents: Array<{ id: string; admission_no: string; first_name: string; last_name: string }> = [];
  let existingCarryDues: Array<{
    student_id: string;
    academic_year_id: string;
    source_academic_year_label?: string | null;
    status: string;
  }> = [];

  if (isSupabaseConfigured) {
    const [ayRes, stuRes, dueRes] = await Promise.all([
      supabase
        .from("academic_years")
        .select("id, label, is_current")
        .eq("school_id", schoolId)
        .order("start_year", { ascending: false }),
      supabase
        .from("students")
        .select("id, admission_no, first_name, last_name")
        .eq("school_id", schoolId)
        .is("deleted_at", null),
      supabase
        .from("student_dues")
        .select("student_id, academic_year_id, source_academic_year_label, status")
        .eq("school_id", schoolId)
        .eq("source", "carry_forward")
        .neq("status", "cancelled"),
    ]);

    ayList = (ayRes.data || []).map((ay: any) => ({
      id: ay.id,
      label: String(ay.label || ""),
      is_current: Boolean(ay.is_current),
    }));
    schoolStudents = (stuRes.data || []) as any[];
    existingCarryDues = (dueRes.data || []) as any[];
  } else {
    ayList = lsGet<any>(AY_KEY(schoolId)).map((ay: any) => ({
      id: ay.id,
      label: String(ay.label || ay.name || ""),
      is_current: Boolean(ay.is_current),
    }));
    schoolStudents = lsGet<any>(STUDENTS_KEY(schoolId)).filter((s) => !s.deleted_at);
    existingCarryDues = lsGet<StudentDue>(DUES_KEY(schoolId)).filter(
      (d) => d.source === "carry_forward" && d.status !== "cancelled"
    );
  }

  const targetAyId =
    currentAcademicYearId ||
    ayList.find((a) => a.is_current)?.id ||
    ayList[0]?.id ||
    "";
  const targetAyLabel = ayList.find((a) => a.id === targetAyId)?.label || "";

  const studentByAdmNo = new Map<string, { id: string; admission_no: string; name: string }>();
  for (const s of schoolStudents) {
    studentByAdmNo.set(String(s.admission_no || "").trim().toLowerCase(), {
      id: s.id,
      admission_no: s.admission_no,
      name: `${s.first_name || ""} ${s.last_name || ""}`.trim(),
    });
  }

  const seenInFile = new Set<string>();
  const rows: PreviousBalanceImportRow[] = [];
  let validCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;
  let totalValidPaise = 0;

  for (const r of rawRows) {
    const admissionNo = (r.admission_no || currentStudent?.admission_no || "").trim();
    const ayLabelRaw = (r.academic_year_label || "").trim();
    const amountNum = Number(r.amount_raw);
    const issues: string[] = [];
    let isDuplicate = false;

    if (!admissionNo) {
      issues.push("Admission Number is required");
    }

    if (!r.amount_raw || Number.isNaN(amountNum) || !Number.isFinite(amountNum)) {
      issues.push("Balance must be a valid numeric amount");
    } else if (amountNum <= 0) {
      issues.push("Previous year balance must be greater than ₹0");
    } else if (Math.abs(amountNum * 100 - Math.round(amountNum * 100)) > 1e-4) {
      issues.push("Balance can have at most two decimal places");
    }

    if (!ayLabelRaw) {
      issues.push("Previous Academic Year is required (e.g. 2024-2025)");
    } else if (
      currentAcademicYearId &&
      targetAyLabel &&
      normalizeAcademicYearLabel(ayLabelRaw) === normalizeAcademicYearLabel(targetAyLabel)
    ) {
      issues.push(`Previous Academic Year cannot match current active session (${targetAyLabel})`);
    }

    const matchedAy = ayList.find(
      (ay) => normalizeAcademicYearLabel(ay.label) === normalizeAcademicYearLabel(ayLabelRaw)
    );

    const matchedStudent = admissionNo
      ? studentByAdmNo.get(admissionNo.toLowerCase())
      : undefined;

    if (admissionNo && !currentStudent?.admission_no && schoolStudents.length > 0 && !matchedStudent) {
      issues.push(`Student '${admissionNo}' not found in school directory`);
    }

    const fileKey = `${admissionNo.toLowerCase()}::${normalizeAcademicYearLabel(ayLabelRaw)}`;
    if (admissionNo && ayLabelRaw) {
      if (seenInFile.has(fileKey)) {
        isDuplicate = true;
        issues.push(`Duplicate row in file for ${admissionNo} (${ayLabelRaw})`);
      }
      seenInFile.add(fileKey);
    }

    if (matchedStudent && targetAyId && ayLabelRaw) {
      const existing = existingCarryDues.find(
        (d) =>
          d.student_id === matchedStudent.id &&
          d.academic_year_id === targetAyId &&
          normalizeAcademicYearLabel(d.source_academic_year_label || "") ===
            normalizeAcademicYearLabel(ayLabelRaw)
      );
      if (existing) {
        isDuplicate = true;
        issues.push(
          `Existing balance already recorded for ${ayLabelRaw}; use Adjust Balance for authorized edits`
        );
      }
    }

    const status: PreviousBalanceImportRow["status"] =
      isDuplicate && issues.length === 1
        ? "duplicate"
        : issues.length > 0
        ? "invalid"
        : "valid";

    if (status === "valid") {
      validCount++;
      totalValidPaise += Math.round(amountNum * 100);
    } else {
      invalidCount++;
      if (isDuplicate) duplicateCount++;
    }

    rows.push({
      row_number: r.row_number,
      admission_no: admissionNo,
      student_id: matchedStudent?.id || currentStudent?.id,
      student_name: matchedStudent?.name || r.student_name || currentStudent?.name || "",
      academic_year_id: matchedAy?.id ?? null,
      academic_year_label: ayLabelRaw,
      amount_rupees: Number.isFinite(amountNum) ? Math.round(amountNum * 100) / 100 : 0,
      remarks: (r.remarks || "").trim(),
      status,
      issues,
      error: issues.length > 0 ? issues.join("; ") : undefined,
    });
  }

  return {
    total_rows: rows.length,
    valid_count: validCount,
    invalid_count: invalidCount,
    duplicate_count: duplicateCount,
    error_count: invalidCount,
    total_valid_paise: totalValidPaise,
    rows,
  };
}

// ─── Core Mutation: Record Previous Year Balance (Single Authoritative Path) ─

export async function recordPreviousYearBalance(params: {
  schoolId: string;
  studentId: string;
  currentAcademicYearId: string;
  sourceAcademicYearId?: string | null;
  sourceAcademicYearLabel: string;
  amountPaise: number;
  entrySource: PreviousBalanceEntrySource;
  remarks?: string | null;
  idempotencyKey?: string | null;
  actorId?: string | null;
}): Promise<{
  success: boolean;
  due_id?: string;
  idempotent?: boolean;
  error?: string;
}> {
  const {
    schoolId,
    studentId,
    currentAcademicYearId,
    sourceAcademicYearId,
    sourceAcademicYearLabel,
    amountPaise,
    entrySource,
    remarks,
    idempotencyKey,
    actorId,
  } = params;

  if (!schoolId || !studentId || !currentAcademicYearId) {
    return { success: false, error: "schoolId, studentId, and currentAcademicYearId are required." };
  }
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    return { success: false, error: "Amount must be a positive integer in paise." };
  }
  const cleanLabel = String(sourceAcademicYearLabel || "").trim();
  if (!cleanLabel) {
    return { success: false, error: "Previous academic year is required when balance > ₹0." };
  }

  const cleanRemarks = remarks ? String(remarks).trim() : null;
  const description = cleanRemarks
    ? `Previous Year Balance (${cleanLabel}) - ${cleanRemarks}`
    : `Previous Year Balance (${cleanLabel})`;
  const nowIso = new Date().toISOString();
  const todayIST = getTodayIST();

  if (isSupabaseConfigured) {
    // 1. Try atomic Postgres RPC (when 20261203000000 migration is applied)
    const rpcPayload = {
      p_school_id: schoolId,
      p_student_id: studentId,
      p_current_academic_year_id: currentAcademicYearId,
      p_source_academic_year_label: cleanLabel,
      p_amount_paise: amountPaise,
      p_source_academic_year_id: isValidUuid(sourceAcademicYearId) ? sourceAcademicYearId : null,
      p_entry_source: entrySource,
      p_remarks: cleanRemarks,
      p_idempotency_key: idempotencyKey || null,
      p_actor_id: isValidUuid(actorId) ? actorId : null,
    };

    const { data: rpcRes, error: rpcErr } = await supabase.rpc(
      "record_previous_year_balance",
      rpcPayload
    );

    if (!rpcErr && rpcRes) {
      return {
        success: true,
        due_id: (rpcRes as any).due_id,
        idempotent: Boolean((rpcRes as any).idempotent),
      };
    }

    const msg = rpcErr?.message || "";
    const rpcMissing =
      msg.includes("Could not find the function") ||
      msg.includes("record_previous_year_balance") && msg.includes("does not exist");

    if (!rpcMissing) {
      if (msg.includes("DUPLICATE_PREVIOUS_BALANCE")) {
        return {
          success: false,
          error: `An active previous year balance for ${cleanLabel} already exists for this student. Use Adjust Balance for authorized edits.`,
        };
      }
      return { success: false, error: msg || "Failed to record previous year balance." };
    }

    // Fallback when migration 20261203000000 is not yet applied to DB: clean direct write
    await ensureSystemHeads(schoolId);
    const { heads } = await getFeeHeads(schoolId, true);
    const prevHead =
      heads.find((h) => h.code === "prev_year_dues") ||
      heads.find((h) => h.name.toLowerCase().includes("previous year")) ||
      heads[0];
    if (!prevHead) {
      return { success: false, error: "Could not resolve Previous Year Dues fee head." };
    }

    // Duplicate check
    const { data: dupRows } = await supabase
      .from("student_dues")
      .select("id, description")
      .eq("school_id", schoolId)
      .eq("student_id", studentId)
      .eq("academic_year_id", currentAcademicYearId)
      .eq("source", "carry_forward")
      .neq("status", "cancelled");

    const hasSameYearDup = (dupRows || []).some((d: any) =>
      String(d.description || "").toLowerCase().includes(cleanLabel.toLowerCase())
    );
    if (hasSameYearDup) {
      return {
        success: false,
        error: `An active previous year balance for ${cleanLabel} already exists for this student.`,
      };
    }

    const dueId = crypto.randomUUID();
    const { error: insErr } = await supabase.from("student_dues").insert({
      id: dueId,
      school_id: schoolId,
      student_id: studentId,
      academic_year_id: currentAcademicYearId,
      fee_head_id: prevHead.id,
      term_id: null,
      source: "carry_forward",
      source_ref: null,
      description,
      gross_paise: amountPaise,
      concession_paise: 0,
      net_paise: amountPaise,
      paid_paise: 0,
      balance_paise: amountPaise,
      due_date: todayIST,
      status: "pending",
      created_by: isValidUuid(actorId) ? actorId : null,
      created_at: nowIso,
      updated_at: nowIso,
    });

    if (insErr) {
      return { success: false, error: insErr.message };
    }

    // Write ledger entry (use 'due_created' if older DB constraint doesn't have PREVIOUS_YEAR_BALANCE yet)
    const { error: legErr } = await supabase.from("fee_ledger").insert({
      id: crypto.randomUUID(),
      school_id: schoolId,
      student_id: studentId,
      academic_year_id: currentAcademicYearId,
      due_id: dueId,
      receipt_id: null,
      entry_type: "PREVIOUS_YEAR_BALANCE",
      amount_paise: amountPaise,
      note: description,
      created_by: isValidUuid(actorId) ? actorId : null,
      created_at: nowIso,
    });
    if (legErr) {
      await supabase.from("fee_ledger").insert({
        id: crypto.randomUUID(),
        school_id: schoolId,
        student_id: studentId,
        academic_year_id: currentAcademicYearId,
        due_id: dueId,
        receipt_id: null,
        entry_type: "due_created",
        amount_paise: amountPaise,
        note: `[PREVIOUS_YEAR_BALANCE] ${description}`,
        created_by: isValidUuid(actorId) ? actorId : null,
        created_at: nowIso,
      });
    }

    // Sync cached column on students
    const { data: activeCf } = await supabase
      .from("student_dues")
      .select("balance_paise")
      .eq("school_id", schoolId)
      .eq("student_id", studentId)
      .eq("source", "carry_forward")
      .in("status", ["pending", "partial"]);
    const sumBal = (activeCf || []).reduce((s: number, r: any) => s + Number(r.balance_paise || 0), 0);
    await supabase
      .from("students")
      .update({ previous_year_balance_paise: sumBal })
      .eq("school_id", schoolId)
      .eq("id", studentId);

    return { success: true, due_id: dueId, idempotent: false };
  }

  // ── Offline / Test localStorage path ──
  const allDues = lsGet<StudentDue>(DUES_KEY(schoolId));

  if (idempotencyKey) {
    const existingIdemp = allDues.find((d) => d.idempotency_key === idempotencyKey);
    if (existingIdemp) {
      return { success: true, due_id: existingIdemp.id, idempotent: true };
    }
  }

  const dup = allDues.find(
    (d) =>
      d.student_id === studentId &&
      d.academic_year_id === currentAcademicYearId &&
      d.source === "carry_forward" &&
      d.status !== "cancelled" &&
      normalizeAcademicYearLabel(d.source_academic_year_label || "") ===
        normalizeAcademicYearLabel(cleanLabel)
  );
  if (dup) {
    return {
      success: false,
      error: `DUPLICATE_PREVIOUS_BALANCE: An active previous year balance for ${cleanLabel} already exists for this student.`,
    };
  }

  await ensureSystemHeads(schoolId);
  const { heads } = await getFeeHeads(schoolId, true);
  const prevHead =
    heads.find((h) => h.code === "prev_year_dues") ||
    heads.find((h) => h.name.toLowerCase().includes("previous year")) ||
    heads[0];

  const dueId = crypto.randomUUID();
  const newDue: StudentDue = {
    id: dueId,
    school_id: schoolId,
    student_id: studentId,
    academic_year_id: currentAcademicYearId,
    fee_head_id: prevHead ? prevHead.id : "prev_year_dues",
    fee_head_name: prevHead ? prevHead.name : "Previous Year Dues",
    term_id: null,
    source: "carry_forward",
    source_ref: null,
    description,
    gross_paise: amountPaise,
    original_gross_paise: amountPaise,
    concession_paise: 0,
    net_paise: amountPaise,
    paid_paise: 0,
    balance_paise: amountPaise,
    due_date: todayIST,
    status: "pending",
    entry_source: entrySource,
    source_academic_year_id: sourceAcademicYearId || null,
    source_academic_year_label: cleanLabel,
    idempotency_key: idempotencyKey || null,
    created_by: actorId || null,
    created_at: nowIso,
    updated_at: nowIso,
  };
  allDues.push(newDue);
  lsSet(DUES_KEY(schoolId), allDues);

  const ledger = lsGet<FeeLedgerEntry>(LEDGER_KEY(schoolId));
  ledger.push({
    id: crypto.randomUUID(),
    school_id: schoolId,
    student_id: studentId,
    academic_year_id: currentAcademicYearId,
    due_id: dueId,
    receipt_id: null,
    entry_type: "PREVIOUS_YEAR_BALANCE",
    amount_paise: amountPaise,
    note: description,
    created_by: actorId || null,
    created_at: nowIso,
  });
  lsSet(LEDGER_KEY(schoolId), ledger);

  const audits = lsGet<any>(AUDIT_KEY(schoolId));
  audits.push({
    id: crypto.randomUUID(),
    school_id: schoolId,
    actor_id: actorId || null,
    event_type: "previous_year_balance_created",
    entity_type: "student_due",
    entity_id: dueId,
    before_json: null,
    after_json: {
      student_id: studentId,
      academic_year_id: currentAcademicYearId,
      source_academic_year_label: cleanLabel,
      amount_paise: amountPaise,
      entry_source: entrySource,
      remarks: cleanRemarks,
    },
    created_at: nowIso,
  });
  lsSet(AUDIT_KEY(schoolId), audits);

  syncLocalStudentPreviousYearCache(schoolId, studentId);

  return { success: true, due_id: dueId, idempotent: false };
}

export function syncLocalStudentPreviousYearCache(schoolId: string, studentId: string): number {
  const allDues = lsGet<StudentDue>(DUES_KEY(schoolId));
  const total = allDues
    .filter(
      (d) =>
        d.student_id === studentId &&
        d.source === "carry_forward" &&
        (d.status === "pending" || d.status === "partial")
    )
    .reduce((s, d) => s + Number(d.balance_paise || 0), 0);

  const students = lsGet<any>(STUDENTS_KEY(schoolId));
  let updated = false;
  for (const s of students) {
    if (s.id === studentId) {
      s.previous_year_balance_paise = Math.max(0, total);
      updated = true;
    }
  }
  if (updated) {
    lsSet(STUDENTS_KEY(schoolId), students);
  }
  return total;
}

// ─── Bulk Import Apply (No Silent Overwrites) ────────────────────────────────

export async function applyPreviousBalancesImport(params: {
  schoolId: string;
  rows: PreviousBalanceImportRow[];
  currentAcademicYearId?: string;
  actorId?: string;
  actorRole?: string;
}): Promise<{
  success: boolean;
  appliedCount: number;
  skippedCount: number;
  errors: string[];
}> {
  const { schoolId, rows, currentAcademicYearId, actorId } = params;
  const validRows = rows.filter((r) => r.status === "valid");
  let appliedCount = 0;
  let skippedCount = rows.length - validRows.length;
  const errors: string[] = [];

  if (validRows.length === 0) {
    return {
      success: false,
      appliedCount: 0,
      skippedCount,
      errors: ["No valid rows available to import."],
    };
  }

  let targetAyId = currentAcademicYearId;
  if (!targetAyId) {
    if (isSupabaseConfigured) {
      const { data: curAy } = await supabase
        .from("academic_years")
        .select("id")
        .eq("school_id", schoolId)
        .order("is_current", { ascending: false })
        .order("start_year", { ascending: false })
        .limit(1)
        .maybeSingle();
      targetAyId = curAy?.id;
    } else {
      const ays = lsGet<any>(AY_KEY(schoolId));
      targetAyId = (ays.find((a) => a.is_current) || ays[0])?.id;
    }
  }

  if (!targetAyId) {
    return {
      success: false,
      appliedCount: 0,
      skippedCount,
      errors: ["Target current academic year could not be resolved for school."],
    };
  }

  for (const r of validRows) {
    let resolvedStudentId = r.student_id;
    if (!resolvedStudentId) {
      if (isSupabaseConfigured) {
        const { data: st } = await supabase
          .from("students")
          .select("id")
          .eq("school_id", schoolId)
          .eq("admission_no", r.admission_no)
          .is("deleted_at", null)
          .maybeSingle();
        resolvedStudentId = st?.id;
      } else {
        const st = lsGet<any>(STUDENTS_KEY(schoolId)).find(
          (s) =>
            !s.deleted_at &&
            String(s.admission_no || "").trim().toLowerCase() === r.admission_no.toLowerCase()
        );
        resolvedStudentId = st?.id;
      }
    }

    if (!resolvedStudentId) {
      errors.push(`Row ${r.row_number}: Student with Admission No ${r.admission_no} not found.`);
      skippedCount++;
      continue;
    }

    const amountPaise = Math.round((r.amount_rupees || 0) * 100);
    const idempKey = `import:${schoolId}:${resolvedStudentId}:${targetAyId}:${normalizeAcademicYearLabel(
      r.academic_year_label
    )}`;

    const res = await recordPreviousYearBalance({
      schoolId,
      studentId: resolvedStudentId,
      currentAcademicYearId: targetAyId,
      sourceAcademicYearId: r.academic_year_id || null,
      sourceAcademicYearLabel: r.academic_year_label,
      amountPaise,
      entrySource: "EXCEL_IMPORT",
      remarks: r.remarks || null,
      idempotencyKey: idempKey,
      actorId,
    });

    if (res.success && !res.idempotent) {
      appliedCount++;
    } else if (res.idempotent) {
      skippedCount++;
    } else {
      errors.push(`Row ${r.row_number} (${r.admission_no}): ${res.error || "Import failed"}`);
      skippedCount++;
    }
  }

  return {
    success: errors.length === 0 && appliedCount > 0,
    appliedCount,
    skippedCount,
    errors,
  };
}

// ─── Bulk Class-Section Manual Entry ─────────────────────────────────────────

export async function bulkRecordPreviousYearBalances(params: {
  schoolId: string;
  currentAcademicYearId: string;
  sourceAcademicYearId?: string | null;
  sourceAcademicYearLabel: string;
  defaultRemarks?: string | null;
  entries: Array<{ studentId: string; studentName?: string; amountPaise: number; remarks?: string | null }>;
  actorId?: string | null;
}): Promise<{
  total: number;
  succeeded: number;
  failed: number;
  errors: Array<{ studentId: string; studentName?: string; message: string }>;
}> {
  const {
    schoolId,
    currentAcademicYearId,
    sourceAcademicYearId,
    sourceAcademicYearLabel,
    defaultRemarks,
    entries,
    actorId,
  } = params;

  let succeeded = 0;
  let failed = 0;
  const errors: Array<{ studentId: string; studentName?: string; message: string }> = [];

  for (const e of entries) {
    const res = await recordPreviousYearBalance({
      schoolId,
      studentId: e.studentId,
      currentAcademicYearId,
      sourceAcademicYearId,
      sourceAcademicYearLabel,
      amountPaise: e.amountPaise,
      entrySource: "BULK_ENTRY",
      remarks: e.remarks || defaultRemarks || null,
      actorId,
    });

    if (res.success) {
      succeeded++;
    } else {
      failed++;
      errors.push({
        studentId: e.studentId,
        studentName: e.studentName,
        message: res.error || "Failed to record balance",
      });
    }
  }

  return {
    total: entries.length,
    succeeded,
    failed,
    errors,
  };
}

// ─── Authorized Adjustment Workflow ──────────────────────────────────────────

export async function adjustPreviousYearBalance(params: {
  schoolId: string;
  dueId: string;
  adjustmentType: "increase" | "decrease" | "waiver" | "write_off" | "correction";
  signedAmountPaise: number;
  reason: string;
  actorId?: string | null;
}): Promise<{
  success: boolean;
  adjustment_id?: string;
  after_net_paise?: number;
  balance_paise?: number;
  status?: string;
  error?: string;
}> {
  const { schoolId, dueId, adjustmentType, signedAmountPaise, reason, actorId } = params;

  if (!reason || reason.trim().length < 3) {
    return { success: false, error: "Adjustment reason is required (min 3 characters)." };
  }
  if (!Number.isInteger(signedAmountPaise) || signedAmountPaise === 0) {
    return { success: false, error: "Adjustment amount must be non-zero." };
  }

  if (isSupabaseConfigured) {
    const { data, error } = await supabase.rpc("adjust_previous_year_balance", {
      p_school_id: schoolId,
      p_due_id: dueId,
      p_adjustment_type: adjustmentType,
      p_signed_amount_paise: signedAmountPaise,
      p_reason: reason.trim(),
      p_actor_id: isValidUuid(actorId) ? actorId : null,
    });

    if (!error && data) {
      return {
        success: true,
        adjustment_id: (data as any).adjustment_id,
        after_net_paise: Number((data as any).after_net_paise),
        balance_paise: Number((data as any).balance_paise),
        status: (data as any).status,
      };
    }

    const msg = error?.message || "";
    const rpcMissing =
      msg.includes("Could not find the function") ||
      (msg.includes("adjust_previous_year_balance") && msg.includes("does not exist"));

    if (!rpcMissing) {
      return { success: false, error: msg || "Failed to apply adjustment." };
    }

    // Fallback when DB migration 20261203000000 isn't applied yet
    const { data: due, error: fetchErr } = await supabase
      .from("student_dues")
      .select("*")
      .eq("school_id", schoolId)
      .eq("id", dueId)
      .eq("source", "carry_forward")
      .maybeSingle();

    if (fetchErr || !due) {
      return { success: false, error: fetchErr?.message || "Balance record not found." };
    }
    if (due.status === "cancelled" || due.status === "carried_forward") {
      return { success: false, error: `Cannot adjust a ${due.status} receivable.` };
    }

    let newGross = Number(due.gross_paise || 0);
    let newConcession = Number(due.concession_paise || 0);
    if (adjustmentType === "increase" || (adjustmentType === "correction" && signedAmountPaise > 0)) {
      newGross += Math.abs(signedAmountPaise);
    } else if (adjustmentType === "waiver" || adjustmentType === "write_off") {
      newConcession += Math.abs(signedAmountPaise);
    } else {
      newGross -= Math.abs(signedAmountPaise);
    }
    const newNet = newGross - newConcession;
    const paid = Number(due.paid_paise || 0);
    if (newGross < newConcession || newNet < 0) {
      return { success: false, error: "Adjustment would result in a negative receivable balance." };
    }
    if (newNet < paid) {
      return {
        success: false,
        error: `Adjusted net (${formatPaise(newNet)}) cannot be less than already paid (${formatPaise(paid)}).`,
      };
    }
    const newBal = newNet - paid;
    const newStatus =
      newBal === 0 && paid === 0 && (adjustmentType === "waiver" || adjustmentType === "write_off")
        ? "waived"
        : newBal === 0
        ? "paid"
        : paid > 0
        ? "partial"
        : "pending";

    const { error: updErr } = await supabase
      .from("student_dues")
      .update({
        gross_paise: newGross,
        concession_paise: newConcession,
        net_paise: newNet,
        balance_paise: newBal,
        status: newStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("school_id", schoolId)
      .eq("id", dueId);

    if (updErr) return { success: false, error: updErr.message };

    await supabase.from("fee_ledger").insert({
      id: crypto.randomUUID(),
      school_id: schoolId,
      student_id: due.student_id,
      academic_year_id: due.academic_year_id,
      due_id: due.id,
      entry_type: "adjustment",
      amount_paise: signedAmountPaise,
      note: `PYB ${adjustmentType}: ${reason.trim()}`,
      created_by: isValidUuid(actorId) ? actorId : null,
      created_at: new Date().toISOString(),
    });

    await supabase.from("fee_audit_log").insert({
      id: crypto.randomUUID(),
      school_id: schoolId,
      actor_id: isValidUuid(actorId) ? actorId : null,
      event_type: "previous_year_balance_adjusted",
      entity_type: "student_due",
      entity_id: due.id,
      before_json: { net_paise: due.net_paise, balance_paise: due.balance_paise, status: due.status },
      after_json: {
        adjustment_type: adjustmentType,
        amount_paise: signedAmountPaise,
        reason: reason.trim(),
        net_paise: newNet,
        balance_paise: newBal,
        status: newStatus,
      },
      created_at: new Date().toISOString(),
    });

    return { success: true, after_net_paise: newNet, balance_paise: newBal, status: newStatus };
  }

  // ── Offline / Test localStorage path ──
  const allDues = lsGet<StudentDue>(DUES_KEY(schoolId));
  const idx = allDues.findIndex((d) => d.id === dueId && d.source === "carry_forward");
  if (idx < 0) return { success: false, error: "Previous year balance receivable not found." };

  const due = allDues[idx];
  if (due.status === "cancelled" || due.status === "carried_forward") {
    return { success: false, error: `Cannot adjust a ${due.status} receivable.` };
  }

  let newGross = Number(due.gross_paise || 0);
  let newConcession = Number(due.concession_paise || 0);

  if (adjustmentType === "increase" || (adjustmentType === "correction" && signedAmountPaise > 0)) {
    if (signedAmountPaise < 0) {
      return { success: false, error: "Increase amount must be positive." };
    }
    newGross += signedAmountPaise;
  } else if (adjustmentType === "waiver" || adjustmentType === "write_off") {
    if (signedAmountPaise > 0) {
      return { success: false, error: "Waiver or write-off amount delta must be negative." };
    }
    newConcession += Math.abs(signedAmountPaise);
  } else {
    if (signedAmountPaise > 0) {
      return { success: false, error: "Decrease amount delta must be negative." };
    }
    newGross += signedAmountPaise;
  }

  const newNet = newGross - newConcession;
  const paid = Number(due.paid_paise || 0);
  if (newGross < newConcession || newNet < 0) {
    return { success: false, error: "Adjustment would result in a negative receivable balance." };
  }
  if (newNet < paid) {
    return {
      success: false,
      error: `Adjusted net (${formatPaise(newNet)}) cannot be less than paid amount (${formatPaise(paid)}).`,
    };
  }

  const newBal = newNet - paid;
  const newStatus: StudentDue["status"] =
    newBal === 0 && paid === 0 && (adjustmentType === "waiver" || adjustmentType === "write_off")
      ? "waived"
      : newBal === 0
      ? "paid"
      : paid > 0
      ? "partial"
      : "pending";

  const beforeNet = Number(due.net_paise || 0);
  const nowIso = new Date().toISOString();

  allDues[idx] = {
    ...due,
    original_gross_paise: due.original_gross_paise ?? due.gross_paise,
    gross_paise: newGross,
    concession_paise: newConcession,
    net_paise: newNet,
    balance_paise: newBal,
    status: newStatus,
    updated_at: nowIso,
  };
  lsSet(DUES_KEY(schoolId), allDues);

  const adjId = crypto.randomUUID();
  const adjustments = lsGet<any>(ADJ_KEY(schoolId));
  adjustments.push({
    id: adjId,
    school_id: schoolId,
    student_id: due.student_id,
    due_id: due.id,
    academic_year_id: due.academic_year_id,
    adjustment_type: adjustmentType,
    amount_paise: signedAmountPaise,
    before_gross_paise: due.gross_paise,
    after_gross_paise: newGross,
    before_concession_paise: due.concession_paise,
    after_concession_paise: newConcession,
    before_net_paise: beforeNet,
    after_net_paise: newNet,
    reason: reason.trim(),
    created_by: actorId || null,
    created_at: nowIso,
  });
  lsSet(ADJ_KEY(schoolId), adjustments);

  const ledger = lsGet<FeeLedgerEntry>(LEDGER_KEY(schoolId));
  ledger.push({
    id: crypto.randomUUID(),
    school_id: schoolId,
    student_id: due.student_id,
    academic_year_id: due.academic_year_id,
    due_id: due.id,
    receipt_id: null,
    entry_type: "adjustment",
    amount_paise: signedAmountPaise,
    note: `PYB ${adjustmentType}: ${reason.trim()}`,
    created_by: actorId || null,
    created_at: nowIso,
  });
  lsSet(LEDGER_KEY(schoolId), ledger);

  const audits = lsGet<any>(AUDIT_KEY(schoolId));
  audits.push({
    id: crypto.randomUUID(),
    school_id: schoolId,
    actor_id: actorId || null,
    event_type: "previous_year_balance_adjusted",
    entity_type: "student_due",
    entity_id: due.id,
    before_json: { net_paise: beforeNet, balance_paise: due.balance_paise, status: due.status },
    after_json: {
      adjustment_id: adjId,
      adjustment_type: adjustmentType,
      amount_paise: signedAmountPaise,
      reason: reason.trim(),
      net_paise: newNet,
      balance_paise: newBal,
      status: newStatus,
    },
    created_at: nowIso,
  });
  lsSet(AUDIT_KEY(schoolId), audits);

  syncLocalStudentPreviousYearCache(schoolId, due.student_id);

  return {
    success: true,
    adjustment_id: adjId,
    after_net_paise: newNet,
    balance_paise: newBal,
    status: newStatus,
  };
}

// ─── Management Dashboard & Reporting Query ──────────────────────────────────

function extractSourceYearLabel(due: any, ayMap: Map<string, string>): string {
  if (due.source_academic_year_label) return String(due.source_academic_year_label);
  if (due.source_academic_year_id && ayMap.has(due.source_academic_year_id)) {
    return ayMap.get(due.source_academic_year_id)!;
  }
  const desc = String(due.description || "");
  const m = desc.match(/\(([^)]+)\)/);
  if (m && /\d{4}/.test(m[1])) {
    return m[1].split("→")[0].trim();
  }
  return "Previous Session";
}

export async function getPreviousYearBalancesDashboard(
  schoolId: string,
  filters?: {
    currentAcademicYearId?: string;
    sourceAcademicYearLabel?: string;
    classId?: string;
    sectionId?: string;
    status?: string;
    search?: string;
  }
): Promise<PreviousBalanceDashboardData> {
  let duesRows: any[] = [];
  let studentsRows: any[] = [];
  let enrollmentsRows: any[] = [];
  let classesRows: any[] = [];
  let sectionsRows: any[] = [];
  let ayRows: any[] = [];

  if (isSupabaseConfigured) {
    let duesQ = supabase
      .from("student_dues")
      .select("*")
      .eq("school_id", schoolId)
      .eq("source", "carry_forward")
      .neq("status", "cancelled")
      .order("created_at", { ascending: false });

    if (filters?.currentAcademicYearId && filters.currentAcademicYearId !== "all") {
      duesQ = duesQ.eq("academic_year_id", filters.currentAcademicYearId);
    }

    const [duesRes, stuRes, enrRes, clsRes, secRes, ayRes] = await Promise.all([
      duesQ,
      supabase
        .from("students")
        .select("id, admission_no, first_name, middle_name, last_name, admission_class_id, status")
        .eq("school_id", schoolId)
        .is("deleted_at", null),
      supabase
        .from("student_enrollments")
        .select("student_id, academic_year_id, class_id, section_id, created_at")
        .eq("school_id", schoolId)
        .order("created_at", { ascending: false }),
      supabase.from("classes").select("id, name").eq("school_id", schoolId),
      supabase.from("class_sections").select("id, name").eq("school_id", schoolId),
      supabase.from("academic_years").select("id, label, is_current, start_year").eq("school_id", schoolId),
    ]);

    duesRows = duesRes.data || [];
    studentsRows = stuRes.data || [];
    enrollmentsRows = enrRes.data || [];
    classesRows = clsRes.data || [];
    sectionsRows = secRes.data || [];
    ayRows = ayRes.data || [];
  } else {
    duesRows = lsGet<StudentDue>(DUES_KEY(schoolId)).filter(
      (d) =>
        d.source === "carry_forward" &&
        d.status !== "cancelled" &&
        (!filters?.currentAcademicYearId ||
          filters.currentAcademicYearId === "all" ||
          d.academic_year_id === filters.currentAcademicYearId)
    );
    studentsRows = lsGet<any>(STUDENTS_KEY(schoolId)).filter((s) => !s.deleted_at);
    enrollmentsRows = lsGet<any>(ENR_KEY(schoolId));
    classesRows = lsGet<any>(CLASSES_KEY(schoolId));
    sectionsRows = lsGet<any>(SECTIONS_KEY(schoolId));
    ayRows = lsGet<any>(AY_KEY(schoolId));
  }

  const stuMap = new Map<string, any>(studentsRows.map((s) => [s.id, s]));
  const clsMap = new Map<string, string>(classesRows.map((c) => [c.id, c.name]));
  const secMap = new Map<string, string>(sectionsRows.map((sec) => [sec.id, sec.name]));
  const ayMap = new Map<string, string>(ayRows.map((a) => [a.id, a.label || a.name || ""]));

  const latestEnrByStudent = new Map<string, { class_id?: string; section_id?: string }>();
  for (const enr of enrollmentsRows) {
    if (
      filters?.currentAcademicYearId &&
      filters.currentAcademicYearId !== "all" &&
      enr.academic_year_id !== filters.currentAcademicYearId
    ) {
      continue;
    }
    if (!latestEnrByStudent.has(enr.student_id)) {
      latestEnrByStudent.set(enr.student_id, {
        class_id: enr.class_id,
        section_id: enr.section_id,
      });
    }
  }

  const allSourceYears = new Set<string>();
  let items: PreviousBalanceRecordItem[] = [];

  for (const d of duesRows) {
    const stu = stuMap.get(d.student_id);
    if (!stu) continue;

    const enr = latestEnrByStudent.get(d.student_id);
    const classId = enr?.class_id || stu.admission_class_id || null;
    const sectionId = enr?.section_id || null;
    const srcLabel = extractSourceYearLabel(d, ayMap);
    allSourceYears.add(srcLabel);

    const origPaise = Number(d.original_gross_paise ?? d.gross_paise ?? 0);
    const netPaise = Number(d.net_paise ?? d.gross_paise ?? 0);
    const adjPaise = netPaise - origPaise;
    const paidPaise = Number(d.paid_paise || 0);
    const outstandingPaise =
      d.status === "waived" || d.status === "carried_forward"
        ? 0
        : Math.max(0, Number(d.balance_paise ?? netPaise - paidPaise));

    const item: PreviousBalanceRecordItem = {
      id: d.id,
      student_id: d.student_id,
      admission_no: stu.admission_no || "—",
      student_name: `${stu.first_name || ""} ${stu.middle_name ? stu.middle_name + " " : ""}${
        stu.last_name || ""
      }`.trim(),
      class_id: classId,
      class_name: classId ? clsMap.get(classId) || "—" : "—",
      section_id: sectionId,
      section_name: sectionId ? secMap.get(sectionId) || "" : "",
      current_academic_year_id: d.academic_year_id,
      current_academic_year_label: ayMap.get(d.academic_year_id) || "—",
      source_academic_year_id: d.source_academic_year_id || null,
      source_academic_year_label: srcLabel,
      entry_source: (d.entry_source || "MANUAL_ENTRY") as PreviousBalanceEntrySource,
      original_amount_paise: origPaise,
      adjustments_paise: adjPaise,
      net_amount_paise: netPaise,
      paid_paise: paidPaise,
      outstanding_paise: outstandingPaise,
      status: d.status,
      description: d.description || `Previous Year Balance (${srcLabel})`,
      due_date: d.due_date || "",
      created_at: d.created_at,
      updated_at: d.updated_at,
    };

    items.push(item);
  }

  // Apply UI filters
  if (filters?.sourceAcademicYearLabel && filters.sourceAcademicYearLabel !== "all") {
    const targetNorm = normalizeAcademicYearLabel(filters.sourceAcademicYearLabel);
    items = items.filter(
      (it) => normalizeAcademicYearLabel(it.source_academic_year_label) === targetNorm
    );
  }
  if (filters?.classId && filters.classId !== "all") {
    items = items.filter((it) => it.class_id === filters.classId);
  }
  if (filters?.sectionId && filters.sectionId !== "all") {
    items = items.filter((it) => it.section_id === filters.sectionId);
  }
  if (filters?.status && filters.status !== "all") {
    items = items.filter((it) => it.status === filters.status);
  }
  if (filters?.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    items = items.filter(
      (it) =>
        it.student_name.toLowerCase().includes(q) ||
        it.admission_no.toLowerCase().includes(q) ||
        it.source_academic_year_label.toLowerCase().includes(q)
    );
  }

  const studentsWithOut = new Set<string>();
  let totalOrig = 0;
  let totalAdj = 0;
  let totalNet = 0;
  let totalPaid = 0;
  let totalOut = 0;

  for (const it of items) {
    totalOrig += it.original_amount_paise;
    totalAdj += it.adjustments_paise;
    totalNet += it.net_amount_paise;
    totalPaid += it.paid_paise;
    totalOut += it.outstanding_paise;
    if (it.outstanding_paise > 0) studentsWithOut.add(it.student_id);
  }

  const rate =
    totalNet > 0 ? Math.min(100, Math.round((totalPaid / totalNet) * 1000) / 10) : 0;

  return {
    summary: {
      total_original_paise: totalOrig,
      total_adjustments_paise: totalAdj,
      total_net_paise: totalNet,
      total_recovered_paise: totalPaid,
      total_outstanding_paise: totalOut,
      students_with_outstanding_count: studentsWithOut.size,
      total_records_count: items.length,
      recovery_rate_pct: rate,
    },
    items,
    sourceYears: Array.from(allSourceYears).sort((a, b) => b.localeCompare(a)),
  };
}

// ─── Detailed View: Adjustment History, Payments & Audit Trail ───────────────

export async function getPreviousYearBalanceDetails(
  schoolId: string,
  dueId: string
): Promise<PreviousBalanceDetailsData | null> {
  const dash = await getPreviousYearBalancesDashboard(schoolId);
  const record = dash.items.find((it) => it.id === dueId);
  if (!record) return null;

  let adjustments: PreviousBalanceAdjustmentRecord[] = [];
  let payments: PreviousBalancePaymentAllocationRecord[] = [];
  let auditLogs: PreviousBalanceDetailsData["auditLogs"] = [];
  let ledgerEntries: FeeLedgerEntry[] = [];

  if (isSupabaseConfigured) {
    const [adjRes, itemsRes, auditRes, ledgerRes] = await Promise.all([
      supabase
        .from("previous_year_balance_adjustments")
        .select("*")
        .eq("school_id", schoolId)
        .eq("due_id", dueId)
        .order("created_at", { ascending: false }),
      supabase
        .from("fee_receipt_items")
        .select(
          "amount_paise, receipt_id, fee_receipts(id, receipt_no, receipt_date, status, remarks, fee_payments(mode))"
        )
        .eq("due_id", dueId),
      supabase
        .from("fee_audit_log")
        .select("*")
        .eq("school_id", schoolId)
        .eq("entity_id", dueId)
        .order("created_at", { ascending: false }),
      supabase
        .from("fee_ledger")
        .select("*")
        .eq("school_id", schoolId)
        .eq("due_id", dueId)
        .order("created_at", { ascending: false }),
    ]);

    adjustments = (adjRes.data || []) as PreviousBalanceAdjustmentRecord[];
    payments = (itemsRes.data || []).map((ri: any) => {
      const r = ri.fee_receipts || {};
      const pmts = r.fee_payments || [];
      return {
        receipt_id: r.id || ri.receipt_id,
        receipt_no: r.receipt_no || "—",
        receipt_date: r.receipt_date || "",
        receipt_status: r.status || "active",
        payment_mode: pmts[0]?.mode || "cash",
        allocated_paise: Number(ri.amount_paise || 0),
        remarks: r.remarks || null,
      };
    });
    auditLogs = (auditRes.data || []) as any[];
    ledgerEntries = (ledgerRes.data || []) as FeeLedgerEntry[];
  } else {
    adjustments = lsGet<PreviousBalanceAdjustmentRecord>(ADJ_KEY(schoolId))
      .filter((a) => a.due_id === dueId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const rItems = lsGet<any>(RECEIPT_ITEMS_KEY(schoolId)).filter((ri) => ri.due_id === dueId);
    const receiptsMap = new Map<string, any>(
      lsGet<any>(RECEIPTS_KEY(schoolId)).map((r) => [r.id, r])
    );
    const paymentsList = lsGet<any>(PAYMENTS_KEY(schoolId));

    payments = rItems.map((ri) => {
      const r = receiptsMap.get(ri.receipt_id) || {};
      const pmt = paymentsList.find((p) => p.receipt_id === ri.receipt_id);
      return {
        receipt_id: ri.receipt_id,
        receipt_no: r.receipt_no || "—",
        receipt_date: r.receipt_date || "",
        receipt_status: r.status || "active",
        payment_mode: pmt?.mode || "cash",
        allocated_paise: Number(ri.amount_paise || 0),
        remarks: r.remarks || null,
      };
    });

    auditLogs = lsGet<any>(AUDIT_KEY(schoolId))
      .filter((a) => a.entity_id === dueId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    ledgerEntries = lsGet<FeeLedgerEntry>(LEDGER_KEY(schoolId))
      .filter((l) => l.due_id === dueId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  return { record, adjustments, payments, auditLogs, ledgerEntries };
}

// ─── Excel Export & Print HTML (Previous Year Balance Report) ────────────────

export async function exportPreviousYearBalanceReportExcel(
  data: PreviousBalanceDashboardData,
  schoolName: string
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MyZkool";
  const sheet = workbook.addWorksheet("Previous Year Balance Report");

  sheet.mergeCells("A1:I1");
  sheet.getCell("A1").value = `${schoolName} — Previous Year Balance Report`;
  sheet.getCell("A1").font = { bold: true, size: 14, color: { argb: "FF141A2E" } };

  sheet.mergeCells("A2:I2");
  sheet.getCell("A2").value = `Generated: ${getTodayIST()} | Total Original: ${formatPaise(
    data.summary.total_original_paise
  )} | Recovered: ${formatPaise(data.summary.total_recovered_paise)} | Outstanding: ${formatPaise(
    data.summary.total_outstanding_paise
  )}`;
  sheet.getCell("A2").font = { size: 10, color: { argb: "FF5B6478" } };

  sheet.addRow([]);
  const headerRow = sheet.addRow([
    "Admission No",
    "Student Name",
    "Class & Section",
    "Previous Year",
    "Original Balance (₹)",
    "Adjustments (₹)",
    "Amount Paid (₹)",
    "Outstanding (₹)",
    "Status",
  ]);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF2158E0" },
  };

  sheet.columns = [
    { width: 18 },
    { width: 24 },
    { width: 18 },
    { width: 16 },
    { width: 20 },
    { width: 16 },
    { width: 18 },
    { width: 18 },
    { width: 14 },
  ];

  for (const item of data.items) {
    sheet.addRow([
      item.admission_no,
      item.student_name,
      item.section_name ? `${item.class_name} - ${item.section_name}` : item.class_name,
      item.source_academic_year_label,
      Number((item.original_amount_paise / 100).toFixed(2)),
      Number((item.adjustments_paise / 100).toFixed(2)),
      Number((item.paid_paise / 100).toFixed(2)),
      Number((item.outstanding_paise / 100).toFixed(2)),
      item.status.toUpperCase(),
    ]);
  }

  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
}

export function generatePreviousYearReportPrintHTML(
  data: PreviousBalanceDashboardData,
  schoolName: string,
  sessionLabel?: string
): string {
  const esc = (s: string) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const rowsHtml = data.items
    .map(
      (it) => `<tr>
      <td>${esc(it.admission_no)}</td>
      <td>${esc(it.student_name)}</td>
      <td>${esc(it.section_name ? `${it.class_name} - ${it.section_name}` : it.class_name)}</td>
      <td>${esc(it.source_academic_year_label)}</td>
      <td class="num">${esc(formatPaise(it.original_amount_paise))}</td>
      <td class="num">${esc(formatPaise(it.adjustments_paise))}</td>
      <td class="num">${esc(formatPaise(it.paid_paise))}</td>
      <td class="num bold">${esc(formatPaise(it.outstanding_paise))}</td>
      <td>${esc(it.status.toUpperCase())}</td>
    </tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Previous Year Balance Report - ${esc(schoolName)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm; }
  body { font-family: Arial, sans-serif; color: #141A2E; font-size: 11px; }
  h1 { font-size: 16px; margin: 0 0 4px; }
  .sub { color: #5B6478; font-size: 11px; margin-bottom: 12px; }
  .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .card { border: 1px solid #E2E8F0; border-radius: 6px; padding: 8px; background: #F8FAFC; }
  .card .lbl { font-size: 9px; text-transform: uppercase; color: #64748B; }
  .card .val { font-size: 14px; font-weight: bold; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #2158E0; color: #fff; text-align: left; padding: 6px; font-size: 10px; }
  td { border-bottom: 1px solid #E2E8F0; padding: 6px; font-size: 10px; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .bold { font-weight: bold; }
</style>
</head>
<body>
  <h1>${esc(schoolName)} — Previous Year Balance Report</h1>
  <div class="sub">${sessionLabel ? `Session: ${esc(sessionLabel)} · ` : ""}Generated on ${getTodayIST()}</div>
  <div class="cards">
    <div class="card"><div class="lbl">Original Balance</div><div class="val">${esc(formatPaise(data.summary.total_original_paise))}</div></div>
    <div class="card"><div class="lbl">Adjustments</div><div class="val">${esc(formatPaise(data.summary.total_adjustments_paise))}</div></div>
    <div class="card"><div class="lbl">Recovered</div><div class="val">${esc(formatPaise(data.summary.total_recovered_paise))}</div></div>
    <div class="card"><div class="lbl">Outstanding</div><div class="val">${esc(formatPaise(data.summary.total_outstanding_paise))}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Adm No</th>
        <th>Student Name</th>
        <th>Class</th>
        <th>Prev Year</th>
        <th class="num">Original</th>
        <th class="num">Adjustments</th>
        <th class="num">Paid</th>
        <th class="num">Outstanding</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>${rowsHtml || '<tr><td colspan="9" style="text-align:center">No records found.</td></tr>'}</tbody>
  </table>
</body>
</html>`;
}
