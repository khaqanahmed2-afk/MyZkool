/**
 * Fee Dues Service (Phase 2)
 *
 * Manages dues generation (idempotent, background-safe), single-student assignment,
 * auto-assignment on admission (replaces Phase 1b stub), manual dues,
 * balance queries, RTE concession application, and future-dues cancellation.
 *
 * Storage: Supabase when configured; localStorage as offline fallback.
 * All amounts in integer paise.
 */

import { supabase, isSupabaseConfigured } from "../lib/supabase";
import type {
  StudentDue,
  StudentFeeAssignment,
  FeeStructure,
  FeeStructureItem,
  FeeStructureItemTerm,
  FeeHead,
  FeeTerm,
  StudentConcession,
  ConcessionRule,
  FeeLedgerEntry,
  DuesGenerationPreview,
  DuesGenerationResult,
  DuesGenerationException,
  ProrateOption,
  ManualDueInput,
  LedgerEntryType,
  FeeCredit,
} from "../types/fees";
import {
  getFeeSettings,
  getStructureGrid,
  getFeeTerms,
  getFeeHeads,
  getFeeStructures,
  computeConcession,
  ensureSystemHeads,
  getTermBillingMonths,
} from "./feeSetupService";
import { checkSchoolFeature } from "../middleware/features";
import { getTransportSettings } from "./transportCoreService";

// ─── Cache keys ──────────────────────────────────────────────────────────────
const DUES_KEY = (s: string) => `myzkool_student_dues_${s}`;
const ASSIGNMENTS_KEY = (s: string) => `myzkool_fee_assignments_${s}`;
const LEDGER_KEY = (s: string) => `myzkool_fee_ledger_${s}`;
const STRUCTURES_KEY = (s: string) => `myzkool_fee_structures_${s}`;
const CONCESSION_RULES_KEY = (s: string) => `myzkool_concession_rules_${s}`;
const STUDENT_CONCESSIONS_KEY = (s: string) => `myzkool_student_concessions_${s}`;

function now() { return new Date().toISOString(); }
function uuid() { return crypto.randomUUID(); }

function lsGet<T>(key: string): T[] {
  if (typeof localStorage === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch { return []; }
}
function lsSet<T>(key: string, data: T[]) {
  if (typeof localStorage !== "undefined") localStorage.setItem(key, JSON.stringify(data));
}

// ─── Ledger helpers ──────────────────────────────────────────────────────────

async function writeLedger(
  schoolId: string,
  entry: Omit<FeeLedgerEntry, "id" | "created_at">
): Promise<void> {
  const row: FeeLedgerEntry = { ...entry, id: uuid(), created_at: now() };
  if (isSupabaseConfigured) {
    await supabase.from("fee_ledger").insert(row);
  } else {
    const all = lsGet<FeeLedgerEntry>(LEDGER_KEY(schoolId));
    lsSet(LEDGER_KEY(schoolId), [...all, row]);
  }
}

// ─── Public: get dues ────────────────────────────────────────────────────────

export async function getStudentDues(
  schoolId: string,
  studentId: string,
  yearId?: string
): Promise<{ dues: StudentDue[]; error?: string }> {
  if (!schoolId || !studentId) return { dues: [] };

  const cleanYearId = yearId && yearId !== "all" && yearId !== "" ? yearId : undefined;

  if (isSupabaseConfigured) {
    try {
      let q = supabase.from("student_dues").select(`
        *,
        fee_heads(name),
        fee_terms(name)
      `).eq("school_id", schoolId).eq("student_id", studentId).order("due_date");
      if (cleanYearId) q = q.eq("academic_year_id", cleanYearId);
      const { data, error } = await q;

      if (!error && data && data.length > 0) {
        return {
          dues: ((data || []) as any[]).map(d => ({
            ...d,
            fee_head_name: d.fee_heads?.name || d.fee_head_name,
            term_name: d.fee_terms?.name || d.term_name,
          })) as StudentDue[],
        };
      }

      // If embedded query failed or returned empty, attempt flat select with manual enrichment
      if (error) {
        console.warn("Supabase getStudentDues embedded query error, trying flat query:", error.message);
        let flatQ = supabase
          .from("student_dues")
          .select("*")
          .eq("school_id", schoolId)
          .eq("student_id", studentId)
          .order("due_date");
        if (cleanYearId) flatQ = flatQ.eq("academic_year_id", cleanYearId);
        const { data: flatData, error: flatError } = await flatQ;

        if (!flatError && flatData && flatData.length > 0) {
          const [{ data: headsData }, { data: termsData }] = await Promise.all([
            supabase.from("fee_heads").select("id, name").eq("school_id", schoolId),
            supabase.from("fee_terms").select("id, name").eq("school_id", schoolId),
          ]);
          const headMap = new Map((headsData || []).map((h: any) => [h.id, h.name]));
          const termMap = new Map((termsData || []).map((t: any) => [t.id, t.name]));

          return {
            dues: (flatData as any[]).map(d => ({
              ...d,
              fee_head_name: headMap.get(d.fee_head_id) || d.fee_head_name || "Fee Due",
              term_name: termMap.get(d.term_id) || d.term_name || "Term Fee",
            })) as StudentDue[],
          };
        }
      }
    } catch (e: any) {
      console.warn("Supabase getStudentDues notice, falling back to local storage:", e.message);
    }
  }

  // Fallback to local storage (for offline, demo schools, mock testing, or cached records)
  let dues = lsGet<StudentDue>(DUES_KEY(schoolId)).filter(d => d.student_id === studentId);
  if (cleanYearId) {
    const yearFiltered = dues.filter(d => d.academic_year_id === cleanYearId);
    if (yearFiltered.length > 0) {
      dues = yearFiltered;
    }
  }
  dues.sort((a, b) => (a.due_date || "").localeCompare(b.due_date || ""));

  // Enrich with cached head and term names
  const cachedHeads = lsGet<any>(`myzkool_fee_heads_${schoolId}`);
  const cachedTerms = lsGet<any>(`myzkool_fee_terms_${schoolId}`);
  const headMap = new Map(cachedHeads.map((h: any) => [h.id, h.name]));
  const termMap = new Map(cachedTerms.map((t: any) => [t.id, t.name]));

  const enrichedDues = dues.map(d => ({
    ...d,
    fee_head_name: d.fee_head_name || headMap.get(d.fee_head_id) || d.fee_head_id || "Fee Due",
    term_name: d.term_name || termMap.get(d.term_id) || "Regular Term",
  }));

  return { dues: enrichedDues };
}

export async function getStudentBalance(
  schoolId: string,
  studentId: string,
  yearId?: string
): Promise<{ balance: number; error?: string }> {
  const { dues, error } = await getStudentDues(schoolId, studentId, yearId);
  if (error) return { balance: 0, error };
  const balance = dues
    .filter(d => d.status === "pending" || d.status === "partial")
    .reduce((sum, d) => sum + d.balance_paise, 0);
  return { balance };
}

// ─── Internal: resolve active structure for student ──────────────────────────

async function getActiveAssignments(
  schoolId: string,
  studentId: string,
  yearId: string
): Promise<StudentFeeAssignment[]> {
  if (isSupabaseConfigured) {
    const { data } = await supabase.from("student_fee_assignments")
      .select("*")
      .eq("school_id", schoolId).eq("student_id", studentId)
      .eq("academic_year_id", yearId).eq("status", "active");
    return (data || []) as StudentFeeAssignment[];
  }
  return lsGet<StudentFeeAssignment>(ASSIGNMENTS_KEY(schoolId))
    .filter(a => a.student_id === studentId && a.academic_year_id === yearId && a.status === "active");
}

async function getStructuresForSchool(schoolId: string): Promise<FeeStructure[]> {
  const { structures } = await getFeeStructures(schoolId);
  return structures;
}

export function resolveStructureForStudent(
  structures: FeeStructure[],
  yearId: string,
  student: { id: string; class_id?: string | null; section_id?: string | null }
): FeeStructure | null {
  const active = structures.filter(s => s.academic_year_id === yearId && s.status === "active");

  // 1. Specific student override
  const studentMatch = active.find(s => s.target_type === "specific_students" && s.student_ids?.includes(student.id));
  if (studentMatch) return studentMatch;

  // 2. Specific section override
  if (student.section_id) {
    const sectionMatch = active.find(s => s.target_type === "specific_sections" && s.section_ids?.includes(student.section_id!));
    if (sectionMatch) return sectionMatch;
  }

  // 3. Specific class match
  if (student.class_id) {
    const classMatch = active.find(s =>
      (s.target_type === "specific_classes" && (s.class_ids?.includes(student.class_id!) || s.class_id === student.class_id)) ||
      (!s.target_type && s.class_id === student.class_id)
    );
    if (classMatch) return classMatch;
  }

  // 4. All classes
  const allMatch = active.find(s => s.target_type === "all_classes");
  if (allMatch) return allMatch;

  // 5. Fallback for legacy structures
  if (student.class_id) {
    const legacy = active.find(s => s.class_id === student.class_id || !s.class_id);
    if (legacy) return legacy;
  }

  return null;
}

async function getAutoApplyConcessions(
  schoolId: string,
  studentId: string,
  yearId: string
): Promise<{ rules: ConcessionRule[]; studentConcessions: StudentConcession[] }> {
  let rules: ConcessionRule[] = [];
  let studentConcessions: StudentConcession[] = [];
  if (isSupabaseConfigured) {
    const { data: rd } = await supabase.from("concession_rules")
      .select("*").eq("school_id", schoolId).eq("auto_apply", true).eq("is_active", true);
    rules = (rd || []) as ConcessionRule[];
    const { data: sd } = await supabase.from("student_concessions")
      .select("*").eq("student_id", studentId).eq("academic_year_id", yearId).eq("status", "active");
    studentConcessions = (sd || []) as StudentConcession[];
  } else {
    rules = lsGet<ConcessionRule>(CONCESSION_RULES_KEY(schoolId)).filter(r => r.auto_apply && r.is_active);
    studentConcessions = lsGet<StudentConcession>(STUDENT_CONCESSIONS_KEY(schoolId))
      .filter(c => c.student_id === studentId && c.academic_year_id === yearId && c.status === "active");
  }
  return { rules, studentConcessions };
}

// ─── Internal: check if due already exists (idempotency) ────────────────────

function dueExists(
  existingDues: StudentDue[],
  studentId: string,
  yearId: string,
  headId: string,
  termId: string | null
): boolean {
  return existingDues.some(d =>
    d.student_id === studentId &&
    d.academic_year_id === yearId &&
    d.fee_head_id === headId &&
    d.term_id === termId &&
    d.source === "structure"
  );
}

// ─── Internal: generate dues for one student ─────────────────────────────────

async function generateDuesForStudent(
  schoolId: string,
  studentId: string,
  yearId: string,
  isRte: boolean,
  assignments: StudentFeeAssignment[],
  existingDues: StudentDue[],
  feeHeads: FeeHead[],
  terms: FeeTerm[],
  actorId?: string,
  prorateFrom?: string,  // term_id: generate only from this term onward
): Promise<{ created: number; skipped: number }> {
  let created = 0;
  let skipped = 0;

  const { settings } = await getFeeSettings(schoolId);
  const roundToRupee = settings.round_to_rupee;
  const feeHeadMap = new Map<string, FeeHead>(feeHeads.map(h => [h.id, h]));
  const termMap = new Map<string, FeeTerm>(terms.map(t => [t.id, t]));
  const fromTerm = prorateFrom ? termMap.get(prorateFrom) : undefined;

  for (const assignment of assignments) {
    const { items, terms: itemTerms } = await getStructureGrid(schoolId, assignment.structure_id);

    for (const item of items) {
      const head = feeHeadMap.get(item.fee_head_id);
      let itemTermAmounts = itemTerms.filter(it => it.item_id === item.id);
      if (itemTermAmounts.length === 0 && item.amount_paise && item.amount_paise > 0) {
        itemTermAmounts = terms
          .filter(term => {
            const order = term.sort_order;
            if (item.frequency === "monthly") return true;
            if (item.frequency === "quarterly") return order % 3 === 0 && order < 12;
            if (item.frequency === "half_yearly") return order === 0 || order === 6;
            if (item.frequency === "yearly" || item.frequency === "one_time") return order === 0;
            return false;
          })
          .map(term => ({
            item_id: item.id,
            term_id: term.id,
            amount_paise: item.amount_paise,
          }));
      }

      for (const termAmount of itemTermAmounts) {
        const term = termMap.get(termAmount.term_id);
        if (!term) continue;

        // Prorate: skip terms before the requested start
        if (prorateFrom) {
          if (fromTerm && term.sort_order < fromTerm.sort_order) { skipped++; continue; }
        }

        if (dueExists(existingDues, studentId, yearId, item.fee_head_id, termAmount.term_id)) {
          skipped++;
          continue;
        }

        const grossPaise = termAmount.amount_paise;
        if (grossPaise <= 0) { skipped++; continue; }

        // Compute concession
        let concessionPaise = 0;
        if (isRte && head?.rte_waivable) {
          concessionPaise = grossPaise; // 100% concession
        }
        const netPaise = grossPaise - concessionPaise;

        const due: StudentDue = {
          id: uuid(),
          school_id: schoolId,
          student_id: studentId,
          academic_year_id: yearId,
          fee_head_id: item.fee_head_id,
          term_id: termAmount.term_id,
          source: "structure",
          source_ref: assignment.id,
          description: null,
          gross_paise: grossPaise,
          concession_paise: concessionPaise,
          net_paise: netPaise,
          paid_paise: 0,
          balance_paise: netPaise,
          due_date: term.due_date,
          status: netPaise === 0 ? "waived" : "pending",
          created_at: now(),
          updated_at: now(),
          created_by: actorId ?? null,
        };

        if (isSupabaseConfigured) {
          const { error: dueErr } = await supabase.from("student_dues").insert(due);
          if (dueErr) {
            throw new Error(`Failed to insert due: ${dueErr.message}`);
          }
        } else {
          const all = lsGet<StudentDue>(DUES_KEY(schoolId));
          lsSet(DUES_KEY(schoolId), [...all, due]);
        }

        // Write ledger row
        await writeLedger(schoolId, {
          school_id: schoolId,
          student_id: studentId,
          academic_year_id: yearId,
          due_id: due.id,
          receipt_id: null,
          entry_type: "due_created",
          amount_paise: grossPaise,
          note: `Due created: ${head?.name ?? "Unknown"} ${term.name}`,
          created_by: actorId ?? null,
        });

        if (concessionPaise > 0) {
          await writeLedger(schoolId, {
            school_id: schoolId,
            student_id: studentId,
            academic_year_id: yearId,
            due_id: due.id,
            receipt_id: null,
            entry_type: "concession",
            amount_paise: -concessionPaise,
            note: `RTE concession: ${head?.name ?? "Unknown"}`,
            created_by: actorId ?? null,
          });
        }

        created++;
      }
    }
  }

  return { created, skipped };
}

// ─── Dues generation (bulk) ──────────────────────────────────────────────────

export async function previewDuesGeneration(
  schoolId: string,
  yearId: string,
  classIds?: string[]
): Promise<{ preview: DuesGenerationPreview; error?: string }> {
  // Fetch students for the given classes
  const classIdSet = classIds?.length ? new Set(classIds) : null;
  let students: Array<{ id: string; first_name: string; last_name: string; admission_no: string; is_rte: boolean; class_id?: string | null; section_id?: string | null }> = [];
  let existingDues: StudentDue[] = [];

  if (isSupabaseConfigured) {
    const [{ data: rawStudents, error: stErr }, { data: rawEnrollments }, { data: dbDues, error: duesErr }] = await Promise.all([
      supabase
        .from("students")
        .select("id, first_name, last_name, admission_no, is_rte, admission_class_id, status")
        .eq("school_id", schoolId)
        .is("deleted_at", null),
      supabase
        .from("student_enrollments")
        .select("student_id, class_id, section_id, status, created_at")
        .eq("school_id", schoolId)
        .eq("academic_year_id", yearId)
        .in("status", ["active", "enrolled"])
        .order("created_at", { ascending: false }),
      supabase
        .from("student_dues")
        .select("*")
        .eq("school_id", schoolId)
        .eq("academic_year_id", yearId)
        .neq("status", "cancelled"),
    ]);
    if (stErr) return { preview: { student_count: 0, due_line_count: 0, total_demand_paise: 0, already_generated_count: 0, exceptions: [] }, error: stErr.message };
    if (duesErr) return { preview: { student_count: 0, due_line_count: 0, total_demand_paise: 0, already_generated_count: 0, exceptions: [] }, error: duesErr.message };

    const enrByStudent = new Map<string, { class_id?: string | null; section_id?: string | null }>();
    for (const e of rawEnrollments || []) {
      if (!enrByStudent.has((e as any).student_id)) {
        enrByStudent.set((e as any).student_id, e as any);
      }
    }

    students = (rawStudents || [])
      .filter((s: any) => !s.status || s.status === "active" || s.status === "enrolled")
      .map((s: any) => {
        const enr = enrByStudent.get(s.id);
        return {
          ...s,
          class_id: enr?.class_id || s.admission_class_id || null,
          section_id: enr?.section_id || null,
        };
      })
      .filter((s: any) => (classIdSet ? classIdSet.has(s.class_id) : true));

    existingDues = (dbDues || []) as StudentDue[];
  } else {
    const cached = lsGet<any>(`myzkool_students_${schoolId}`);
    students = cached.filter((s: any) => !s.deleted_at && (classIdSet ? classIdSet.has(s.class_id) : true));
    existingDues = lsGet<StudentDue>(DUES_KEY(schoolId));
  }

  const structures = await getStructuresForSchool(schoolId);

  const exceptions: DuesGenerationException[] = [];
  let dueLineCount = 0;
  let totalDemandPaise = 0;
  let alreadyGeneratedCount = 0;

  for await (const student of students) {
    const matchedStructure = resolveStructureForStudent(structures, yearId, student);
    if (!matchedStructure) {
      exceptions.push({
        student_id: student.id,
        student_name: `${student.first_name} ${student.last_name}`,
        admission_no: student.admission_no,
        reason: "No active fee structure for this class/student",
      });
      continue;
    }
    const studentExistingDues = existingDues.filter(d => d.student_id === student.id && d.academic_year_id === yearId && d.source === "structure");
    if (studentExistingDues.length > 0) {
      alreadyGeneratedCount++;
      continue;
    }
    // Count expected dues
    const { terms: itemTerms } = await getStructureGrid(schoolId, matchedStructure.id);
    dueLineCount += itemTerms.length;
    totalDemandPaise += itemTerms.reduce((sum, it) => sum + it.amount_paise, 0);
  }

  return {
    preview: {
      student_count: students.length - exceptions.length - alreadyGeneratedCount,
      due_line_count: dueLineCount,
      total_demand_paise: totalDemandPaise,
      already_generated_count: alreadyGeneratedCount,
      exceptions,
    },
  };
}

export async function generateDues(
  schoolId: string,
  yearId: string,
  classIds?: string[],
  actorId?: string
): Promise<{ result: DuesGenerationResult; error?: string }> {
  const classIdSet = classIds?.length ? new Set(classIds) : null;
  let students: Array<{ id: string; first_name: string; last_name: string; admission_no: string; is_rte: boolean; class_id?: string | null; section_id?: string | null }> = [];
  let allSchoolYearDues: StudentDue[] = [];
  let existingAssignments: StudentFeeAssignment[] = [];

  if (isSupabaseConfigured) {
    const [
      { data: rawStudents, error: stErr },
      { data: rawEnrollments },
      { data: dbDues, error: duesErr },
      { data: dbAssigns },
    ] = await Promise.all([
      supabase
        .from("students")
        .select("id, first_name, last_name, admission_no, is_rte, admission_class_id, status")
        .eq("school_id", schoolId)
        .is("deleted_at", null),
      supabase
        .from("student_enrollments")
        .select("student_id, class_id, section_id, status, created_at")
        .eq("school_id", schoolId)
        .eq("academic_year_id", yearId)
        .in("status", ["active", "enrolled"])
        .order("created_at", { ascending: false }),
      supabase
        .from("student_dues")
        .select("*")
        .eq("school_id", schoolId)
        .eq("academic_year_id", yearId)
        .neq("status", "cancelled"),
      supabase
        .from("student_fee_assignments")
        .select("*")
        .eq("school_id", schoolId)
        .eq("academic_year_id", yearId)
        .eq("status", "active"),
    ]);

    if (stErr) return { result: { created_count: 0, skipped_count: 0, exceptions: [] }, error: stErr.message };
    if (duesErr) return { result: { created_count: 0, skipped_count: 0, exceptions: [] }, error: duesErr.message };

    const enrByStudent = new Map<string, { class_id?: string | null; section_id?: string | null }>();
    for (const e of rawEnrollments || []) {
      if (!enrByStudent.has((e as any).student_id)) {
        enrByStudent.set((e as any).student_id, e as any);
      }
    }

    students = (rawStudents || [])
      .filter((s: any) => !s.status || s.status === "active" || s.status === "enrolled")
      .map((s: any) => {
        const enr = enrByStudent.get(s.id);
        return {
          ...s,
          class_id: enr?.class_id || s.admission_class_id || null,
          section_id: enr?.section_id || null,
        };
      })
      .filter((s: any) => (classIdSet ? classIdSet.has(s.class_id) : true));

    allSchoolYearDues = (dbDues || []) as StudentDue[];
    existingAssignments = (dbAssigns || []) as StudentFeeAssignment[];
  } else {
    const cached = lsGet<any>(`myzkool_students_${schoolId}`);
    students = cached.filter((s: any) => !s.deleted_at && (classIdSet ? classIdSet.has(s.class_id) : true));
    allSchoolYearDues = lsGet<StudentDue>(DUES_KEY(schoolId)).filter(d => d.academic_year_id === yearId);
    existingAssignments = lsGet<StudentFeeAssignment>(ASSIGNMENTS_KEY(schoolId)).filter(
      a => a.academic_year_id === yearId && a.status === "active"
    );
  }

  const [structures, { terms: allTerms }, { heads: feeHeads }] = await Promise.all([
    getStructuresForSchool(schoolId),
    getFeeTerms(schoolId, yearId),
    getFeeHeads(schoolId, true),
  ]);

  let totalCreated = 0;
  let totalSkipped = 0;
  const exceptions: DuesGenerationException[] = [];

  for await (const student of students) {
    const matchedStructure = resolveStructureForStudent(structures, yearId, student);
    if (!matchedStructure) {
      exceptions.push({
        student_id: student.id,
        student_name: `${student.first_name} ${student.last_name}`,
        admission_no: student.admission_no,
        reason: "No active fee structure for this class/student",
      });
      continue;
    }

    const existingDues = allSchoolYearDues.filter(d => d.student_id === student.id && d.academic_year_id === yearId);
    let assignment = existingAssignments.find(
      a => a.student_id === student.id && a.academic_year_id === yearId && a.status === "active"
    );

    if (!assignment) {
      assignment = {
        id: uuid(),
        school_id: schoolId,
        student_id: student.id,
        academic_year_id: yearId,
        structure_id: matchedStructure.id,
        structure_version: matchedStructure.version,
        assigned_at: now(),
        assigned_by: actorId ?? null,
        status: "active",
      };
      if (isSupabaseConfigured) {
        const { error: aErr } = await supabase.from("student_fee_assignments").insert(assignment);
        if (aErr) {
          exceptions.push({
            student_id: student.id,
            student_name: `${student.first_name} ${student.last_name}`,
            admission_no: student.admission_no,
            reason: `Failed to create fee assignment: ${aErr.message}`,
          });
          continue;
        }
      }
      existingAssignments.push(assignment);
    }

    const assignments: StudentFeeAssignment[] = [assignment];

    const { created, skipped } = await generateDuesForStudent(
      schoolId, student.id, yearId, student.is_rte,
      assignments, existingDues, feeHeads, allTerms, actorId
    );
    totalCreated += created;
    totalSkipped += skipped;
  }

  return { result: { created_count: totalCreated, skipped_count: totalSkipped, exceptions } };
}

// ─── Single-student assignment ────────────────────────────────────────────────

export async function assignFeeStructure(
  schoolId: string,
  studentId: string,
  yearId: string,
  structureId: string,
  prorateOption?: ProrateOption,
  actorId?: string,
  isRte: boolean = false,
  _admissionDate?: string
): Promise<{ assignment?: StudentFeeAssignment; error?: string; createdDuesCount?: number }> {
  // Get structure info
  const structures = await getStructuresForSchool(schoolId);
  const structure = structures.find(s => s.id === structureId);
  if (!structure) return { error: "Structure not found" };

  // Resolve effective academic year
  let effectiveYearId = yearId;
  if (!effectiveYearId) {
    if (structure.academic_year_id) {
      effectiveYearId = structure.academic_year_id;
    } else if (isSupabaseConfigured) {
      const { data } = await supabase.from("academic_years").select("id").eq("school_id", schoolId).eq("is_current", true).maybeSingle();
      effectiveYearId = data?.id ?? "";
    } else {
      const years = lsGet<any>(`myzkool_academic_years_${schoolId}`);
      effectiveYearId = years.find((y: any) => y.is_current)?.id ?? "";
    }
  }

  // Mark any existing assignment as replaced
  if (isSupabaseConfigured) {
    await supabase.from("student_fee_assignments")
      .update({ status: "replaced", updated_at: now() })
      .eq("student_id", studentId).eq("academic_year_id", effectiveYearId).eq("status", "active");
  } else {
    const all = lsGet<StudentFeeAssignment>(ASSIGNMENTS_KEY(schoolId));
    lsSet(ASSIGNMENTS_KEY(schoolId), all.map(a =>
      a.student_id === studentId && a.academic_year_id === effectiveYearId && a.status === "active"
        ? { ...a, status: "replaced" as const }
        : a
    ));
  }

  const assignment: StudentFeeAssignment = {
    id: uuid(), school_id: schoolId, student_id: studentId,
    academic_year_id: effectiveYearId, structure_id: structureId,
    structure_version: structure.version, assigned_at: now(),
    assigned_by: actorId ?? null, status: "active",
  };

  if (isSupabaseConfigured) {
    const { error: insErr } = await supabase.from("student_fee_assignments").insert(assignment);
    if (insErr) return { error: insErr.message };
  } else {
    const all = lsGet<StudentFeeAssignment>(ASSIGNMENTS_KEY(schoolId));
    lsSet(ASSIGNMENTS_KEY(schoolId), [...all, assignment]);
  }

  // Generate dues
  const [{ heads: feeHeads }, { terms }] = await Promise.all([
    getFeeHeads(schoolId, true),
    getFeeTerms(schoolId, effectiveYearId),
  ]);

  let existingDues: StudentDue[] = [];
  if (isSupabaseConfigured) {
    const { data } = await supabase.from("student_dues").select("*").eq("school_id", schoolId).eq("student_id", studentId).eq("academic_year_id", effectiveYearId);
    existingDues = (data || []) as StudentDue[];
  } else {
    existingDues = lsGet<StudentDue>(DUES_KEY(schoolId)).filter(d => d.student_id === studentId && d.academic_year_id === effectiveYearId);
  }

  const prorateFrom = prorateOption?.mode === "from_term" ? prorateOption.from_term_id
    : prorateOption?.mode === "from_current_term" ? terms.find(t => new Date(t.due_date) >= new Date())?.id
    : undefined;

  const { created } = await generateDuesForStudent(
    schoolId, studentId, effectiveYearId, isRte,
    [assignment], existingDues, feeHeads, terms, actorId, prorateFrom
  );

  return { assignment, createdDuesCount: created };
}

// ─── Auto-assign on admission (replaces Phase 1b stub) ──────────────────────

export async function autoAssignOnAdmission(
  schoolId: string,
  studentId: string,
  isRte: boolean,
  classId: string,
  admissionType: "new" | "re_admission" | "transfer_in",
  actorId?: string,
  academicYearId?: string
): Promise<{ assigned: boolean; error?: string; assignmentIds?: string[] }> {
  const { settings } = await getFeeSettings(schoolId);
  if (!settings.auto_assign_fee_on_admission) return { assigned: false };

  // Get current academic year
  let yearId: string | null = academicYearId || null;
  if (!yearId) {
    if (isSupabaseConfigured) {
      const { data } = await supabase.from("academic_years").select("id").eq("school_id", schoolId).eq("is_current", true).maybeSingle();
      yearId = data?.id ?? null;
    } else {
      const years = lsGet<any>(`myzkool_academic_years_${schoolId}`);
      yearId = years.find((y: any) => y.is_current)?.id ?? null;
    }
  }
  if (!yearId) return { assigned: false, error: "No current academic year" };

  const structures = await getStructuresForSchool(schoolId);
  const appliesToMap: Array<"all" | "new_admission"> = ["all"];
  if (admissionType === "new") appliesToMap.push("new_admission");

  const matching = structures.filter(s =>
    s.class_id === classId && s.academic_year_id === yearId &&
    s.status === "active" && appliesToMap.includes(s.applies_to as "all" | "new_admission")
  );

  if (!matching.length) return { assigned: false };

  const [{ heads: feeHeads }, { terms }] = await Promise.all([
    getFeeHeads(schoolId, true),
    getFeeTerms(schoolId, yearId),
  ]);
  const createdAssignmentIds: string[] = [];

  for (const structure of matching) {
    const assignment: StudentFeeAssignment = {
      id: uuid(), school_id: schoolId, student_id: studentId,
      academic_year_id: yearId, structure_id: structure.id,
      structure_version: structure.version, assigned_at: now(),
      assigned_by: actorId ?? null, status: "active",
    };
    if (isSupabaseConfigured) {
      await supabase.from("student_fee_assignments").insert(assignment);
    } else {
      const all = lsGet<StudentFeeAssignment>(ASSIGNMENTS_KEY(schoolId));
      lsSet(ASSIGNMENTS_KEY(schoolId), [...all, assignment]);
    }
    createdAssignmentIds.push(assignment.id);

    let existingDues: StudentDue[] = [];
    if (isSupabaseConfigured) {
      const { data } = await supabase.from("student_dues").select("*").eq("school_id", schoolId).eq("student_id", studentId).eq("academic_year_id", yearId);
      existingDues = (data || []) as StudentDue[];
    } else {
      existingDues = lsGet<StudentDue>(DUES_KEY(schoolId)).filter(d => d.student_id === studentId && d.academic_year_id === yearId);
    }

    await generateDuesForStudent(
      schoolId, studentId, yearId, isRte,
      [assignment], existingDues, feeHeads, terms, actorId
    );
  }

  return { assigned: true, assignmentIds: createdAssignmentIds };
}

// ─── Manual due ───────────────────────────────────────────────────────────────

export async function addManualDue(
  schoolId: string,
  studentId: string,
  yearId: string,
  input: ManualDueInput,
  actorId?: string
): Promise<{ due?: StudentDue; error?: string }> {
  if (!input.fee_head_id || input.gross_paise <= 0) return { error: "fee_head_id and positive gross_paise required" };

  const due: StudentDue = {
    id: uuid(),
    school_id: schoolId,
    student_id: studentId,
    academic_year_id: yearId,
    fee_head_id: input.fee_head_id,
    term_id: input.term_id ?? null,
    source: "manual",
    source_ref: null,
    description: input.description ?? null,
    gross_paise: input.gross_paise,
    concession_paise: 0,
    net_paise: input.gross_paise,
    paid_paise: 0,
    balance_paise: input.gross_paise,
    due_date: input.due_date,
    status: "pending",
    created_at: now(),
    updated_at: now(),
    created_by: actorId ?? null,
  };

  if (isSupabaseConfigured) {
    const { data, error } = await supabase.from("student_dues").insert(due).select().single();
    if (error) return { error: error.message };
    await writeLedger(schoolId, {
      school_id: schoolId, student_id: studentId, academic_year_id: yearId,
      due_id: due.id, receipt_id: null,
      entry_type: "due_created", amount_paise: due.gross_paise,
      note: `Manual due: ${input.description || "One-off charge"}`, created_by: actorId ?? null,
    });
    return { due: data as StudentDue };
  }
  const all = lsGet<StudentDue>(DUES_KEY(schoolId));
  lsSet(DUES_KEY(schoolId), [...all, due]);
  await writeLedger(schoolId, {
    school_id: schoolId, student_id: studentId, academic_year_id: yearId,
    due_id: due.id, receipt_id: null,
    entry_type: "due_created", amount_paise: due.gross_paise,
    note: `Manual due: ${input.description || "One-off charge"}`, created_by: actorId ?? null,
  });
  return { due };
}

// ─── Cancel future dues ───────────────────────────────────────────────────────

export async function cancelFutureDues(
  schoolId: string,
  studentId: string,
  effectiveDate: string,
  actorId?: string
): Promise<{ cancelled: number; totalCreditPaise: number; error?: string }> {
  const { dues } = await getStudentDues(schoolId, studentId);
  const toCancel = dues.filter(d =>
    d.due_date >= effectiveDate &&
    d.source !== "transport" &&
    d.status !== "cancelled" &&
    d.status !== "waived"
  );

  let cancelled = 0;
  let totalCreditPaise = 0;

  for await (const due of toCancel) {
    if (due.paid_paise === 0) {
      // 1. Unpaid future due: cancel due and write cancel_due entry to reduce ledger balance
      if (isSupabaseConfigured) {
        await supabase
          .from("student_dues")
          .update({ status: "cancelled", balance_paise: 0, updated_at: now() })
          .eq("id", due.id);
      } else {
        const all = lsGet<StudentDue>(DUES_KEY(schoolId));
        lsSet(
          DUES_KEY(schoolId),
          all.map(d => (d.id === due.id ? { ...d, status: "cancelled" as const, balance_paise: 0, updated_at: now() } : d))
        );
      }

      await writeLedger(schoolId, {
        school_id: schoolId,
        student_id: studentId,
        academic_year_id: due.academic_year_id,
        due_id: due.id,
        receipt_id: null,
        entry_type: "cancel_due",
        amount_paise: -due.balance_paise,
        note: `Academic due cancelled (status change effective ${effectiveDate})`,
        created_by: actorId ?? null,
      });
      cancelled++;
    } else {
      // 2. Partially paid or prepaid future due:
      // Convert collected future fees to FeeCredit advance balance so it can be refunded or reallocated
      const creditPaise = due.paid_paise;
      totalCreditPaise += creditPaise;

      const creditRecord: FeeCredit = {
        id: uuid(),
        school_id: schoolId,
        student_id: due.student_id,
        academic_year_id: due.academic_year_id,
        amount_paise: creditPaise,
        remaining_paise: creditPaise,
        created_at: now(),
      };

      if (isSupabaseConfigured) {
        await supabase.from("fee_credits").insert(creditRecord);
        await supabase
          .from("student_dues")
          .update({ status: "cancelled", balance_paise: 0, updated_at: now() })
          .eq("id", due.id);
      } else {
        const credits = lsGet<FeeCredit>(`myzkool_fee_credits_${schoolId}`);
        lsSet(`myzkool_fee_credits_${schoolId}`, [...credits, creditRecord]);

        const all = lsGet<StudentDue>(DUES_KEY(schoolId));
        lsSet(
          DUES_KEY(schoolId),
          all.map(d => (d.id === due.id ? { ...d, status: "cancelled" as const, balance_paise: 0, updated_at: now() } : d))
        );
      }

      // If there was an unpaid remaining portion, cancel that balance in ledger
      if (due.balance_paise > 0) {
        await writeLedger(schoolId, {
          school_id: schoolId,
          student_id: due.student_id,
          academic_year_id: due.academic_year_id,
          due_id: due.id,
          receipt_id: null,
          entry_type: "cancel_due",
          amount_paise: -due.balance_paise,
          note: `Future academic due balance cancelled on withdrawal (effective ${effectiveDate})`,
          created_by: actorId ?? null,
        });
      }

      // Record adjustment entry reflecting advance credit creation
      await writeLedger(schoolId, {
        school_id: schoolId,
        student_id: due.student_id,
        academic_year_id: due.academic_year_id,
        due_id: due.id,
        receipt_id: null,
        entry_type: "adjustment",
        amount_paise: 0,
        note: `Future paid fee of ₹${(creditPaise / 100).toFixed(2)} converted to credit advance (withdrawal effective ${effectiveDate})`,
        created_by: actorId ?? null,
      });

      cancelled++;
    }
  }

  return { cancelled, totalCreditPaise };
}

// ─── Apply RTE concession ─────────────────────────────────────────────────────

export async function applyRteConcession(
  schoolId: string,
  studentId: string,
  yearId: string,
  actorId?: string
): Promise<{ updated: number; error?: string }> {
  const [{ dues }, { heads }] = await Promise.all([
    getStudentDues(schoolId, studentId, yearId),
    getFeeHeads(schoolId, true),
  ]);
  const headMap = new Map(heads.map(h => [h.id, h]));

  const toUpdate = dues.filter(d => {
    const head = headMap.get(d.fee_head_id);
    return head?.rte_waivable && d.concession_paise < d.gross_paise && d.status === "pending";
  });

  let updated = 0;
  for await (const due of toUpdate) {
    const newConcession = due.gross_paise;
    const newNet = 0;
    if (isSupabaseConfigured) {
      await supabase.from("student_dues").update({
        concession_paise: newConcession, net_paise: newNet, balance_paise: 0,
        status: "waived", updated_at: now(),
      }).eq("id", due.id);
    } else {
      const all = lsGet<StudentDue>(DUES_KEY(schoolId));
      lsSet(DUES_KEY(schoolId), all.map(d =>
        d.id === due.id
          ? { ...d, concession_paise: newConcession, net_paise: newNet, balance_paise: 0, status: "waived" as const, updated_at: now() }
          : d
      ));
    }
    await writeLedger(schoolId, {
      school_id: schoolId, student_id: studentId, academic_year_id: yearId,
      due_id: due.id, receipt_id: null,
      entry_type: "concession", amount_paise: -(newConcession - due.concession_paise),
      note: `RTE concession applied`, created_by: actorId ?? null,
    });
    updated++;
  }
  return { updated };
}

// ─── Ledger query ─────────────────────────────────────────────────────────────

export async function getLedger(
  schoolId: string,
  studentId: string,
  yearId?: string
): Promise<{ entries: FeeLedgerEntry[]; error?: string }> {
  if (isSupabaseConfigured) {
    try {
      let q = supabase.from("fee_ledger").select("*")
        .eq("school_id", schoolId).eq("student_id", studentId).order("created_at");
      if (yearId) q = q.eq("academic_year_id", yearId);
      const { data, error } = await q;
      if (error) throw error;
      return { entries: (data || []) as FeeLedgerEntry[] };
    } catch (e: any) { return { entries: [], error: e.message }; }
  }
  let entries = lsGet<FeeLedgerEntry>(LEDGER_KEY(schoolId)).filter(e => e.student_id === studentId);
  if (yearId) entries = entries.filter(e => e.academic_year_id === yearId);
  return { entries: entries.sort((a, b) => a.created_at.localeCompare(b.created_at)) };
}

// ─── Transport Dues (Spec B6 Rule 15, C7, D1) ────────────────────────────────

export async function createTransportDues(
  schoolId: string,
  assignmentId: string
): Promise<{ success: boolean; error?: string; count?: number }> {
  // 1. Check feature gating
  const hasTransport = await checkSchoolFeature(schoolId, "transport");
  if (!hasTransport) {
    return { success: false, error: "PLAN_REQUIRED" };
  }

  // 2. Fetch assignment
  let assignment: any = null;
  if (isSupabaseConfigured) {
    const { data, error } = await supabase
      .from("transport_assignments")
      .select("*")
      .eq("id", assignmentId)
      .single();
    if (error || !data) {
      return { success: false, error: error?.message || "Assignment not found" };
    }
    assignment = data;
  } else {
    const all = lsGet<any>(`myzkool_transport_assignments_${schoolId}`);
    assignment = all.find((a: any) => a.id === assignmentId);
    if (!assignment) {
      return { success: false, error: "Assignment not found" };
    }
  }

  // 1. Charge only students with a valid active transport assignment (Requirement 1)
  if (assignment.status !== "active") {
    return {
      success: false,
      error: `ASSIGNMENT_NOT_ACTIVE: Transport assignment '${assignmentId}' is '${assignment.status}'. Only active assignments can be billed.`,
    };
  }

  // 2. Fetch transport settings
  const settings = await getTransportSettings(schoolId);
  const billingMonths = settings.billing_months || [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
  const partialRule = settings.partial_month_rule || "full_month";

  // 3. Ensure system heads exist and find "Transport Fee"
  await ensureSystemHeads(schoolId);
  const { heads } = await getFeeHeads(schoolId, true);
  const transportHead = heads.find(
    (h) => h.code === "transport_fee" || h.name.toLowerCase() === "transport fee"
  );
  if (!transportHead) {
    return { success: false, error: "Transport Fee head not found" };
  }

  // 4. Calculate starting month for billing based on effective_from and partialRule
  const [effY, effM, effD] = String(assignment.effective_from).split("-").map(Number);
  let startYear = effY;
  let startMonth = effM;
  if (partialRule === "from_next_month" && effD > 1) {
    startMonth += 1;
    if (startMonth > 12) {
      startMonth = 1;
      startYear += 1;
    }
  }

  let endYear: number | null = null;
  let endMonth: number | null = null;
  if (assignment.effective_to) {
    const [toY, toM] = String(assignment.effective_to).split("-").map(Number);
    endYear = toY;
    endMonth = toM;
  }

  // 5. Fetch terms for academic year
  const { terms } = await getFeeTerms(schoolId, assignment.academic_year_id);
  const monthlyFeePaise = Number(assignment.monthly_fee_paise) || 0;

  if (monthlyFeePaise <= 0) {
    return { success: true, count: 0 };
  }

  // Resolve academic year start year from terms or effective start
  let ayStartYear = effY;
  if (terms && terms.length > 0 && terms[0].period_start) {
    ayStartYear = Number(terms[0].period_start.split("-")[0]);
  } else if (terms && terms.length > 0 && terms[0].due_date) {
    const dYear = Number(terms[0].due_date.split("-")[0]);
    const dMonth = Number(terms[0].due_date.split("-")[1]);
    ayStartYear = dMonth < 4 ? dYear - 1 : dYear;
  }

  // Fetch existing transport dues for this student in the academic year to prevent duplicates (Requirement 6)
  let existingAssignDues: StudentDue[] = [];
  if (isSupabaseConfigured) {
    const { data } = await supabase
      .from("student_dues")
      .select("id, term_id, status, student_id, academic_year_id")
      .eq("school_id", schoolId)
      .eq("student_id", assignment.student_id)
      .eq("academic_year_id", assignment.academic_year_id)
      .eq("source", "transport")
      .neq("status", "cancelled");
    existingAssignDues = (data || []) as StudentDue[];
  } else {
    const all = lsGet<StudentDue>(DUES_KEY(schoolId));
    existingAssignDues = all.filter(
      (d) =>
        d.school_id === schoolId &&
        d.student_id === assignment.student_id &&
        d.academic_year_id === assignment.academic_year_id &&
        d.source === "transport" &&
        d.status !== "cancelled"
    );
  }

  let createdCount = 0;

  if (terms && terms.length > 0) {
    // If all terms already have active dues, return existing count idempotently
    const allTermsCovered = terms.every((t) =>
      existingAssignDues.some((d) => d.term_id === t.id)
    );
    if (allTermsCovered && existingAssignDues.length > 0) {
      return { success: true, count: existingAssignDues.length };
    }

    for await (const [idx, term] of terms.entries()) {

      // Check if active due already exists for this term (Requirement 6)
      if (existingAssignDues.some((d) => d.term_id === term.id)) {
        continue;
      }

      const termBillingMonths = getTermBillingMonths(
        term,
        ayStartYear,
        billingMonths,
        terms.length,
        idx
      );

      const activeMonths = termBillingMonths.filter((bm) => {
        const afterStart = bm.year > startYear || (bm.year === startYear && bm.month >= startMonth);
        const beforeEnd = !endYear || bm.year < endYear || (bm.year === endYear && bm.month <= endMonth!);
        return afterStart && beforeEnd;
      });

      if (activeMonths.length === 0) continue;

      const grossPaise = monthlyFeePaise * activeMonths.length;

      const due: StudentDue = {
        id: crypto.randomUUID(),
        school_id: schoolId,
        student_id: assignment.student_id,
        academic_year_id: assignment.academic_year_id,
        fee_head_id: transportHead.id,
        term_id: term.id,
        source: "transport",
        source_ref: assignment.id,
        description: `Transport Fee - ${term.name}`,
        gross_paise: grossPaise,
        concession_paise: 0,
        net_paise: grossPaise,
        paid_paise: 0,
        balance_paise: grossPaise,
        due_date: term.due_date || assignment.effective_from,
        status: "pending",
        created_at: now(),
        updated_at: now(),
      };

      if (isSupabaseConfigured) {
        await supabase.from("student_dues").insert(due);
      } else {
        const allDues = lsGet<StudentDue>(DUES_KEY(schoolId));
        lsSet(DUES_KEY(schoolId), [...allDues, due]);
      }

      await writeLedger(schoolId, {
        school_id: schoolId,
        student_id: assignment.student_id,
        academic_year_id: assignment.academic_year_id,
        due_id: due.id,
        receipt_id: null,
        entry_type: "due_created",
        amount_paise: grossPaise,
        note: `Due created: Transport Fee ${term.name}`,
        created_by: assignment.created_by || null,
      });

      createdCount++;
    }
  } else {
    // If no terms defined, check if due already exists
    if (!existingAssignDues.some((d) => d.term_id === null && d.status !== "cancelled")) {
      let totalMonths = 0;
      for (const m of billingMonths) {
        const year = m < 4 ? ayStartYear + 1 : ayStartYear;
        const afterStart = year > startYear || (year === startYear && m >= startMonth);
        const beforeEnd = !endYear || year < endYear || (year === endYear && m <= endMonth!);
        if (afterStart && beforeEnd) {
          totalMonths++;
        }
      }
      if (totalMonths > 0) {
        const grossPaise = monthlyFeePaise * totalMonths;
        const due: StudentDue = {
          id: crypto.randomUUID(),
          school_id: schoolId,
          student_id: assignment.student_id,
          academic_year_id: assignment.academic_year_id,
          fee_head_id: transportHead.id,
          term_id: null,
          source: "transport",
          source_ref: assignment.id,
          description: `Transport Fee (${totalMonths} mo)`,
          gross_paise: grossPaise,
          concession_paise: 0,
          net_paise: grossPaise,
          paid_paise: 0,
          balance_paise: grossPaise,
          due_date: assignment.effective_from,
          status: "pending",
          created_at: now(),
          updated_at: now(),
        };

        if (isSupabaseConfigured) {
          await supabase.from("student_dues").insert(due);
        } else {
          const allDues = lsGet<StudentDue>(DUES_KEY(schoolId));
          lsSet(DUES_KEY(schoolId), [...allDues, due]);
        }

        await writeLedger(schoolId, {
          school_id: schoolId,
          student_id: assignment.student_id,
          academic_year_id: assignment.academic_year_id,
          due_id: due.id,
          receipt_id: null,
          entry_type: "due_created",
          amount_paise: grossPaise,
          note: `Due created: Transport Fee`,
          created_by: assignment.created_by || null,
        });
        createdCount++;
      }
    }
  }

  return { success: true, count: createdCount };
}

export async function cancelTransportDues(
  schoolId: string,
  assignmentId: string,
  effectiveDate: string,
  actorId?: string
): Promise<{ success: boolean; error?: string; cancelled?: number; creditCreated?: number }> {
  const hasTransport = await checkSchoolFeature(schoolId, "transport");
  if (!hasTransport) {
    return { success: false, error: "PLAN_REQUIRED" };
  }

  let dues: StudentDue[] = [];
  if (isSupabaseConfigured) {
    const { data } = await supabase
      .from("student_dues")
      .select("*")
      .eq("school_id", schoolId)
      .eq("source", "transport")
      .eq("source_ref", assignmentId);
    dues = (data || []) as StudentDue[];
  } else {
    const all = lsGet<StudentDue>(DUES_KEY(schoolId));
    dues = all.filter(
      (d) => d.source === "transport" && d.source_ref === assignmentId
    );
  }

  let cancelled = 0;
  let totalCreditPaise = 0;

  for await (const due of dues) {
    if (due.due_date >= effectiveDate && due.status !== "cancelled" && due.status !== "waived") {
      if (due.paid_paise === 0) {
        if (isSupabaseConfigured) {
          await supabase
            .from("student_dues")
            .update({ status: "cancelled", balance_paise: 0, updated_at: now() })
            .eq("id", due.id);
        } else {
          const all = lsGet<StudentDue>(DUES_KEY(schoolId));
          lsSet(
            DUES_KEY(schoolId),
            all.map((d) => (d.id === due.id ? { ...d, status: "cancelled" as const, balance_paise: 0, updated_at: now() } : d))
          );
        }

        await writeLedger(schoolId, {
          school_id: schoolId,
          student_id: due.student_id,
          academic_year_id: due.academic_year_id,
          due_id: due.id,
          receipt_id: null,
          entry_type: "cancel_due",
          amount_paise: -due.balance_paise,
          note: `Transport due cancelled (stop effective ${effectiveDate})`,
          created_by: actorId ?? null,
        });
        cancelled++;
      } else if (due.paid_paise > 0 && due.due_date >= effectiveDate) {
        const creditPaise = due.paid_paise;
        totalCreditPaise += creditPaise;

        const creditRecord: FeeCredit = {
          id: uuid(),
          school_id: schoolId,
          student_id: due.student_id,
          academic_year_id: due.academic_year_id,
          amount_paise: creditPaise,
          remaining_paise: creditPaise,
          created_at: now(),
        };

        if (isSupabaseConfigured) {
          await supabase.from("fee_credits").insert(creditRecord);
          await supabase
            .from("student_dues")
            .update({ status: "cancelled", balance_paise: 0, updated_at: now() })
            .eq("id", due.id);
        } else {
          const credits = lsGet<FeeCredit>(`myzkool_fee_credits_${schoolId}`);
          lsSet(`myzkool_fee_credits_${schoolId}`, [...credits, creditRecord]);

          const all = lsGet<StudentDue>(DUES_KEY(schoolId));
          lsSet(
            DUES_KEY(schoolId),
            all.map((d) => (d.id === due.id ? { ...d, status: "cancelled" as const, balance_paise: 0, updated_at: now() } : d))
          );
        }

        // If there was an unpaid remaining portion, cancel that balance in ledger
        if (due.balance_paise > 0) {
          await writeLedger(schoolId, {
            school_id: schoolId,
            student_id: due.student_id,
            academic_year_id: due.academic_year_id,
            due_id: due.id,
            receipt_id: null,
            entry_type: "cancel_due",
            amount_paise: -due.balance_paise,
            note: `Transport due balance cancelled on stop (effective ${effectiveDate})`,
            created_by: actorId ?? null,
          });
        }

        await writeLedger(schoolId, {
          school_id: schoolId,
          student_id: due.student_id,
          academic_year_id: due.academic_year_id,
          due_id: due.id,
          receipt_id: null,
          entry_type: "reversal",
          amount_paise: creditPaise,
          note: `Transport future paid amount of ₹${(creditPaise / 100).toFixed(2)} converted to credit on stop (${effectiveDate})`,
          created_by: actorId ?? null,
        });
        cancelled++;
      }
    }
  }

  return { success: true, cancelled, creditCreated: totalCreditPaise };
}

export async function changeTransportDues(
  schoolId: string,
  oldAssignmentId: string,
  newAssignmentId: string,
  actorId?: string
): Promise<{ success: boolean; error?: string }> {
  const hasTransport = await checkSchoolFeature(schoolId, "transport");
  if (!hasTransport) {
    return { success: false, error: "PLAN_REQUIRED" };
  }

  let newAssignment: any = null;
  if (isSupabaseConfigured) {
    const { data } = await supabase
      .from("transport_assignments")
      .select("*")
      .eq("id", newAssignmentId)
      .single();
    newAssignment = data;
  } else {
    const all = lsGet<any>(`myzkool_transport_assignments_${schoolId}`);
    newAssignment = all.find((a: any) => a.id === newAssignmentId);
  }

  if (!newAssignment) {
    return { success: false, error: "New assignment not found" };
  }

  // Cancel unpaid transport dues from effective date of new assignment
  const cancelRes = await cancelTransportDues(schoolId, oldAssignmentId, newAssignment.effective_from, actorId);
  if (!cancelRes.success) return cancelRes;

  const createRes = await createTransportDues(schoolId, newAssignmentId);
  if (!createRes.success) return createRes;

  return { success: true };
}

export { assignFeeStructureToEligibleStudents } from "./feeSetupService";
