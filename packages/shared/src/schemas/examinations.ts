/**
 * Shared Zod Validation Schemas & Pure Conflict Validator for Phase 4:
 * Examination Setup, Subject & Component Config, Timetable/Schedule, Rooms, Invigilators, Admit Cards
 */

import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const timeRegex = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export const examTypeCreateSchema = z.object({
  name: z.string().trim().min(2, "Exam type name is required").max(80),
  code: z.string().trim().max(20).optional().nullable(),
  description: z.string().trim().max(300).optional().nullable(),
  default_weightage_pct: z.coerce.number().min(0).max(100).default(100),
  sort_order: z.coerce.number().int().min(1).max(100).default(1),
});

export const examCreateSchema = z
  .object({
    academic_year_id: z.string().uuid(),
    term_id: z.string().uuid().optional().nullable(),
    exam_type_id: z.string().uuid(),
    name: z.string().trim().min(2, "Exam name is required").max(120),
    code: z.string().trim().max(24).optional().nullable(),
    start_date: z.string().regex(isoDateRegex).optional().nullable(),
    end_date: z.string().regex(isoDateRegex).optional().nullable(),
    instructions: z.string().trim().max(2000).optional().nullable(),
    class_ids: z.array(z.string().uuid()).min(1, "Select at least one class"),
  })
  .refine(
    (d) => !d.start_date || !d.end_date || d.end_date >= d.start_date,
    { message: "End date must be on or after start date", path: ["end_date"] }
  );

export const examSubjectConfigSchema = z
  .object({
    exam_id: z.string().uuid(),
    class_id: z.string().uuid(),
    subject_id: z.string().uuid(),
    max_marks: z.coerce.number().positive("Max marks must be positive").max(1000),
    passing_marks: z.coerce.number().min(0).max(1000),
    is_optional: z.boolean().default(false),
    include_in_result: z.boolean().default(true),
    components: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(60),
          component_type: z.enum(["theory", "practical", "internal", "oral", "project", "other"]).default("theory"),
          max_marks: z.coerce.number().positive().max(1000),
          passing_marks: z.coerce.number().min(0).max(1000).default(0),
          weightage_pct: z.coerce.number().positive().max(100).default(100),
        })
      )
      .optional()
      .default([]),
  })
  .refine((d) => d.passing_marks <= d.max_marks, {
    message: "Passing marks cannot exceed maximum marks",
    path: ["passing_marks"],
  })
  .refine(
    (d) =>
      d.components.length === 0 ||
      d.components.every((c) => c.passing_marks <= c.max_marks),
    {
      message: "Component passing marks cannot exceed component max marks",
      path: ["components"],
    }
  )
  .refine(
    (d) =>
      d.components.length === 0 ||
      Math.abs(d.components.reduce((sum, c) => sum + c.max_marks, 0) - d.max_marks) < 0.01,
    {
      message: "Sum of assessment component max marks must equal subject max marks",
      path: ["components"],
    }
  );

export const examRoomCreateSchema = z.object({
  name: z.string().trim().min(1, "Room name is required").max(80),
  code: z.string().trim().max(20).optional().nullable(),
  capacity: z.coerce.number().int().min(1).max(1000).default(30),
  building_floor: z.string().trim().max(60).optional().nullable(),
});

export const examScheduleEntryCreateSchema = z
  .object({
    exam_id: z.string().uuid(),
    exam_subject_id: z.string().uuid().optional().nullable(),
    class_id: z.string().uuid(),
    subject_id: z.string().uuid(),
    exam_date: z.string().regex(isoDateRegex, "Exam date must be YYYY-MM-DD"),
    start_time: z.string().regex(timeRegex, "Start time must be HH:MM"),
    end_time: z.string().regex(timeRegex, "End time must be HH:MM"),
    shift_name: z.string().trim().max(40).optional().nullable(),
    room_id: z.string().uuid().optional().nullable(),
    room_no: z.string().trim().max(40).optional().nullable(),
    notes: z.string().trim().max(240).optional().nullable(),
  })
  .refine((d) => d.end_time > d.start_time, {
    message: "End time must be after start time",
    path: ["end_time"],
  });

export const examInvigilatorAssignSchema = z.object({
  schedule_entry_id: z.string().uuid(),
  staff_id: z.string().uuid(),
  role: z.enum(["chief", "invigilator", "reliever"]).default("invigilator"),
});

export const admitCardGenerateSchema = z.object({
  exam_id: z.string().uuid(),
  roll_prefix: z.string().trim().max(16).optional().default(""),
  start_number: z.coerce.number().int().min(1).max(999999).default(1),
  template_id: z.string().uuid().optional().nullable(),
  class_id: z.string().uuid().optional().nullable(),
  room_id: z.string().uuid().optional().nullable(),
});

export const admitCardTemplateUpsertSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(100),
  show_photo: z.boolean().default(true),
  show_qr: z.boolean().default(true),
  show_instructions: z.boolean().default(true),
  instructions_text: z.string().trim().max(2000).optional().nullable(),
  header_note: z.string().trim().max(500).optional().nullable(),
  footer_note: z.string().trim().max(500).optional().nullable(),
  is_default: z.boolean().default(true),
});

export const admitCardStatusUpdateSchema = z.object({
  status: z.enum(["generated", "issued", "withheld", "revoked"]),
  withhold_reason: z.string().trim().max(300).optional().nullable(),
});

export interface ExamScheduleLike {
  id?: string;
  class_id: string;
  subject_id: string;
  exam_date: string;
  start_time: string;
  end_time: string;
  room_id?: string | null;
  room_no?: string | null;
}

export function validateExamScheduleConflicts(params: {
  candidate: ExamScheduleLike;
  existingEntries: ExamScheduleLike[];
}): { valid: boolean; conflicts: Array<{ code: string; message: string }> } {
  const { candidate, existingEntries } = params;
  const conflicts: Array<{ code: string; message: string }> = [];

  const toMin = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + m;
  };

  const cStart = toMin(candidate.start_time);
  const cEnd = toMin(candidate.end_time);

  for (const ex of existingEntries) {
    if (candidate.id && ex.id === candidate.id) continue;
    if (ex.exam_date !== candidate.exam_date) continue;

    const exStart = toMin(ex.start_time);
    const exEnd = toMin(ex.end_time);
    const overlaps = cStart < exEnd && exStart < cEnd;
    if (!overlaps) continue;

    if (ex.class_id === candidate.class_id) {
      conflicts.push({
        code: "CLASS_DATE_OVERLAP",
        message: "This class already has another exam scheduled during the same date and time.",
      });
    }

    if (candidate.room_id && ex.room_id && candidate.room_id === ex.room_id) {
      conflicts.push({
        code: "ROOM_CONFLICT",
        message: "Selected exam room is already allocated to another paper during this time.",
      });
    }
  }

  return { valid: conflicts.length === 0, conflicts };
}
