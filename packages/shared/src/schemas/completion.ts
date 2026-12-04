/**
 * Shared Zod Validation Schemas for Phase 6:
 * Report Cards, Exam Reports, Promotion Setup, Eligibility & Execution
 */

import { z } from "zod";

export const reportCardTemplateUpsertSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(100),
  show_attendance: z.boolean().default(true),
  show_rank: z.boolean().default(true),
  show_class_teacher_remark: z.boolean().default(true),
  show_principal_remark: z.boolean().default(true),
  show_grading_legend: z.boolean().default(true),
  header_note: z.string().trim().max(500).optional().nullable(),
  footer_note: z.string().trim().max(500).optional().nullable(),
  is_default: z.boolean().default(true),
});

export const reportCardRemarkUpsertSchema = z.object({
  exam_id: z.string().uuid(),
  student_id: z.string().uuid(),
  class_teacher_remark: z.string().trim().max(500).optional().nullable(),
  principal_remark: z.string().trim().max(500).optional().nullable(),
  promoted_to_class_label: z.string().trim().max(80).optional().nullable(),
  conduct_grade: z.string().trim().max(24).optional().nullable(),
});

export const promotionPreviewRequestSchema = z.object({
  source_academic_year_id: z.string().uuid(),
  target_academic_year_id: z.string().uuid(),
  source_class_id: z.string().uuid(),
  exam_id: z.string().uuid().optional().nullable(),
});

export const promotionExecuteSchema = z
  .object({
    source_academic_year_id: z.string().uuid(),
    target_academic_year_id: z.string().uuid(),
    source_class_id: z.string().uuid(),
    carry_forward_fee_dues: z.boolean().default(true),
    entries: z
      .array(
        z.object({
          student_id: z.string().uuid(),
          source_enrollment_id: z.string().uuid(),
          decision: z.enum(["promote", "retain", "graduate", "hold"]),
          target_class_id: z.string().uuid().optional().nullable(),
          target_section_id: z.string().uuid().optional().nullable(),
          target_roll_no: z.string().trim().max(24).optional().nullable(),
          override_reason: z.string().trim().max(300).optional().nullable(),
        })
      )
      .min(1, "At least one student decision is required"),
  })
  .refine((d) => d.source_academic_year_id !== d.target_academic_year_id, {
    message: "Source and target academic sessions must be different",
    path: ["target_academic_year_id"],
  });
