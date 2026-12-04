/**
 * Shared Zod Validation Schemas & Pure Result/Grading Engine for Phase 5:
 * Grading Schemes (overlap/gap checks), Passing Rules, Weightage Rules,
 * Marks Entry & Result Computation
 */

import { z } from "zod";

export const gradeBoundaryInputSchema = z
  .object({
    grade_label: z.string().trim().min(1, "Grade label is required").max(16),
    min_percentage: z.coerce.number().min(0).max(100),
    max_percentage: z.coerce.number().min(0).max(100),
    grade_point: z.coerce.number().min(0).max(10).optional().nullable(),
    remarks: z.string().trim().max(120).optional().nullable(),
  })
  .refine((d) => d.max_percentage >= d.min_percentage, {
    message: "max_percentage must be >= min_percentage",
    path: ["max_percentage"],
  });

export function validateGradeBoundaries(
  boundaries: Array<{ grade_label: string; min_percentage: number; max_percentage: number }>
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (boundaries.length === 0) {
    return { valid: false, errors: ["At least one grade boundary is required."] };
  }

  const sorted = [...boundaries].sort((a, b) => a.min_percentage - b.min_percentage);
  if (sorted[0].min_percentage > 0) {
    errors.push(`Grade scale has a lower gap below ${sorted[0].min_percentage}%. Lowest min_percentage should be 0.`);
  }
  if (sorted[sorted.length - 1].max_percentage < 100) {
    errors.push(
      `Grade scale has an upper gap above ${sorted[sorted.length - 1].max_percentage}%. Highest max_percentage should reach 100.`
    );
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const cur = sorted[i];
    const next = sorted[i + 1];
    if (cur.max_percentage >= next.min_percentage) {
      errors.push(
        `Overlap between "${cur.grade_label}" (${cur.min_percentage}–${cur.max_percentage}%) and "${next.grade_label}" (${next.min_percentage}–${next.max_percentage}%).`
      );
    } else if (next.min_percentage - cur.max_percentage > 1.01) {
      errors.push(
        `Gap between "${cur.grade_label}" (ends at ${cur.max_percentage}%) and "${next.grade_label}" (starts at ${next.min_percentage}%).`
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

export const gradingSchemeCreateSchema = z
  .object({
    name: z.string().trim().min(2, "Scheme name is required").max(100),
    scheme_type: z.enum(["percentage", "gpa", "marks_band"]).default("percentage"),
    description: z.string().trim().max(300).optional().nullable(),
    is_default: z.boolean().default(false),
    boundaries: z.array(gradeBoundaryInputSchema).min(1),
  })
  .superRefine((d, ctx) => {
    const check = validateGradeBoundaries(d.boundaries);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.errors[0],
        path: ["boundaries"],
      });
    }
  });

export const passingRuleUpsertSchema = z.object({
  exam_id: z.string().uuid(),
  class_id: z.string().uuid(),
  grading_scheme_id: z.string().uuid().optional().nullable(),
  min_overall_percentage: z.coerce.number().min(0).max(100).default(33),
  require_subject_pass: z.boolean().default(true),
  require_component_pass: z.boolean().default(true),
  max_compartment_subjects: z.coerce.number().int().min(0).max(15).default(2),
  grace_marks_limit: z.coerce.number().min(0).max(50).default(0),
});

export const weightageRulesSaveSchema = z
  .object({
    academic_year_id: z.string().uuid(),
    term_id: z.string().uuid().optional().nullable(),
    rule_group_name: z.string().trim().min(2).max(100),
    items: z
      .array(
        z.object({
          exam_id: z.string().uuid(),
          weightage_pct: z.coerce.number().positive().max(100),
        })
      )
      .min(1),
  })
  .refine(
    (d) => Math.abs(d.items.reduce((s, x) => s + x.weightage_pct, 0) - 100) < 0.01,
    {
      message: "Total exam weightage percentages must sum to exactly 100%",
      path: ["items"],
    }
  );

export const marksEntrySaveSchema = z.object({
  exam_id: z.string().uuid(),
  class_id: z.string().uuid(),
  section_id: z.string().uuid().optional().nullable(),
  subject_id: z.string().uuid(),
  component_id: z.string().uuid().optional().nullable(),
  reason: z.string().trim().max(300).optional().nullable(),
  entries: z
    .array(
      z.object({
        student_id: z.string().uuid(),
        attendance_status: z.enum(["present", "absent", "exempted", "not_assessed", "pending"]),
        marks_obtained: z.coerce.number().min(0).max(1000).optional().nullable(),
        remarks: z.string().trim().max(240).optional().nullable(),
      })
    )
    .min(1),
});

export interface PureBoundary {
  grade_label: string;
  min_percentage: number;
  max_percentage: number;
  grade_point?: number | null;
}

export function resolveGradeForPercentage(
  percentage: number,
  boundaries: PureBoundary[]
): { grade: string | null; grade_point: number | null } {
  const clamped = Math.max(0, Math.min(100, percentage));
  const sorted = [...boundaries].sort((a, b) => b.min_percentage - a.min_percentage);
  for (const b of sorted) {
    if (clamped >= b.min_percentage && clamped <= b.max_percentage + 0.9999) {
      return { grade: b.grade_label, grade_point: b.grade_point ?? null };
    }
  }
  return { grade: null, grade_point: null };
}

export interface StudentSubjectInput {
  subject_id: string;
  max_marks: number;
  passing_marks: number;
  is_optional: boolean;
  include_in_result: boolean;
  components: Array<{
    component_id: string;
    name: string;
    max_marks: number;
    passing_marks: number;
    marks_obtained: number | null;
    attendance_status: "present" | "absent" | "exempted" | "not_assessed" | "pending";
  }>;
  direct_marks_obtained: number | null;
  direct_attendance_status: "present" | "absent" | "exempted" | "not_assessed" | "pending";
}

export interface ComputedSubjectOutcome {
  subject_id: string;
  marks_obtained: number | null;
  max_marks: number;
  percentage: number | null;
  grade: string | null;
  grade_point: number | null;
  attendance_status: "present" | "absent" | "exempted" | "not_assessed" | "pending";
  is_pass: boolean;
  is_optional: boolean;
  component_breakdown: Array<{
    component_id: string;
    name: string;
    marks_obtained: number | null;
    max_marks: number;
    attendance_status: string;
    is_pass: boolean;
  }>;
}

export interface ComputedStudentResult {
  student_id: string;
  total_obtained: number;
  total_max: number;
  percentage: number;
  gpa: number | null;
  overall_grade: string | null;
  result_status: "pass" | "compartment" | "fail" | "withheld" | "absent";
  subjects: ComputedSubjectOutcome[];
}

export function computeStudentExamResult(params: {
  student_id: string;
  eligibility_status: "eligible" | "detained" | "exempted" | "withheld";
  subjects: StudentSubjectInput[];
  passingRule: {
    min_overall_percentage: number;
    require_subject_pass: boolean;
    require_component_pass: boolean;
    max_compartment_subjects: number;
    grace_marks_limit: number;
  };
  boundaries: PureBoundary[];
}): ComputedStudentResult {
  const { student_id, eligibility_status, subjects, passingRule, boundaries } = params;

  const subjectOutcomes: ComputedSubjectOutcome[] = [];
  let totalObtained = 0;
  let totalMax = 0;
  let failedRequiredCount = 0;
  let presentCount = 0;
  let absentCount = 0;
  let remainingGrace = passingRule.grace_marks_limit;

  for (const sub of subjects) {
    if (sub.components.length > 0) {
      let compTotal = 0;
      let anyPresent = false;
      let allExempted = true;
      let anyComponentFailed = false;
      const breakdown = [];

      for (const comp of sub.components) {
        if (comp.attendance_status === "present") {
          anyPresent = true;
          allExempted = false;
          const val = comp.marks_obtained ?? 0;
          compTotal += val;
          const compPass = val >= comp.passing_marks;
          if (!compPass) anyComponentFailed = true;
          breakdown.push({
            component_id: comp.component_id,
            name: comp.name,
            marks_obtained: val,
            max_marks: comp.max_marks,
            attendance_status: comp.attendance_status,
            is_pass: compPass,
          });
        } else {
          if (comp.attendance_status !== "exempted") allExempted = false;
          if (comp.attendance_status === "absent") anyComponentFailed = true;
          breakdown.push({
            component_id: comp.component_id,
            name: comp.name,
            marks_obtained: null,
            max_marks: comp.max_marks,
            attendance_status: comp.attendance_status,
            is_pass: comp.attendance_status === "exempted",
          });
        }
      }

      const aggStatus = anyPresent ? "present" : allExempted ? "exempted" : "absent";
      if (aggStatus === "present") presentCount++;
      else if (aggStatus === "absent") absentCount++;

      let finalMarks: number | null = anyPresent ? compTotal : null;
      let subPass = false;
      if (aggStatus === "exempted") {
        subPass = true;
      } else if (finalMarks !== null) {
        const deficit = sub.passing_marks - finalMarks;
        if (deficit <= 0 && (!passingRule.require_component_pass || !anyComponentFailed)) {
          subPass = true;
        } else if (deficit > 0 && deficit <= remainingGrace && (!passingRule.require_component_pass || !anyComponentFailed)) {
          finalMarks += deficit;
          remainingGrace -= deficit;
          subPass = true;
        }
      }

      const pct = finalMarks !== null && sub.max_marks > 0 ? Number(((finalMarks / sub.max_marks) * 100).toFixed(2)) : null;
      const graded = pct !== null ? resolveGradeForPercentage(pct, boundaries) : { grade: null, grade_point: null };

      if (sub.include_in_result && aggStatus !== "exempted") {
        totalMax += sub.max_marks;
        if (finalMarks !== null) totalObtained += finalMarks;
        if (!sub.is_optional && !subPass) failedRequiredCount++;
      }

      subjectOutcomes.push({
        subject_id: sub.subject_id,
        marks_obtained: finalMarks,
        max_marks: sub.max_marks,
        percentage: pct,
        grade: graded.grade,
        grade_point: graded.grade_point,
        attendance_status: aggStatus,
        is_pass: subPass,
        is_optional: sub.is_optional,
        component_breakdown: breakdown,
      });
    } else {
      const st = sub.direct_attendance_status;
      if (st === "present") presentCount++;
      else if (st === "absent") absentCount++;

      let finalMarks = st === "present" ? sub.direct_marks_obtained ?? 0 : null;
      let subPass = false;

      if (st === "exempted") {
        subPass = true;
      } else if (finalMarks !== null) {
        const deficit = sub.passing_marks - finalMarks;
        if (deficit <= 0) {
          subPass = true;
        } else if (deficit <= remainingGrace) {
          finalMarks += deficit;
          remainingGrace -= deficit;
          subPass = true;
        }
      }

      const pct = finalMarks !== null && sub.max_marks > 0 ? Number(((finalMarks / sub.max_marks) * 100).toFixed(2)) : null;
      const graded = pct !== null ? resolveGradeForPercentage(pct, boundaries) : { grade: null, grade_point: null };

      if (sub.include_in_result && st !== "exempted") {
        totalMax += sub.max_marks;
        if (finalMarks !== null) totalObtained += finalMarks;
        if (!sub.is_optional && !subPass) failedRequiredCount++;
      }

      subjectOutcomes.push({
        subject_id: sub.subject_id,
        marks_obtained: finalMarks,
        max_marks: sub.max_marks,
        percentage: pct,
        grade: graded.grade,
        grade_point: graded.grade_point,
        attendance_status: st,
        is_pass: subPass,
        is_optional: sub.is_optional,
        component_breakdown: [],
      });
    }
  }

  const overallPct = totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(2)) : 0;
  const overallGraded = resolveGradeForPercentage(overallPct, boundaries);

  const validGps = subjectOutcomes.map((s) => s.grade_point).filter((g): g is number => g !== null);
  const gpa =
    validGps.length > 0
      ? Number((validGps.reduce((sum, g) => sum + g, 0) / validGps.length).toFixed(2))
      : overallGraded.grade_point;

  let resultStatus: ComputedStudentResult["result_status"] = "pass";
  if (eligibility_status === "withheld" || eligibility_status === "detained") {
    resultStatus = "withheld";
  } else if (presentCount === 0 && absentCount > 0) {
    resultStatus = "absent";
  } else if (overallPct < passingRule.min_overall_percentage) {
    resultStatus =
      failedRequiredCount > 0 && failedRequiredCount <= passingRule.max_compartment_subjects
        ? "compartment"
        : "fail";
  } else if (passingRule.require_subject_pass && failedRequiredCount > 0) {
    resultStatus = failedRequiredCount <= passingRule.max_compartment_subjects ? "compartment" : "fail";
  }

  return {
    student_id,
    total_obtained: Number(totalObtained.toFixed(2)),
    total_max: Number(totalMax.toFixed(2)),
    percentage: overallPct,
    gpa,
    overall_grade: overallGraded.grade,
    result_status: resultStatus,
    subjects: subjectOutcomes,
  };
}
