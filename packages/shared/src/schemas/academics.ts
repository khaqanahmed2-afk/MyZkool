/**
 * Shared Zod Validation Schemas for Phase 1: Academic Foundation
 * Used on both Express API boundaries and React forms.
 */

import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const academicYearStatusEnum = z.enum(["draft", "active", "closing", "archived"]);
export const academicYearFormatEnum = z.enum(["apr_mar", "jan_dec", "custom"]);

export const academicSessionCreateSchema = z
  .object({
    start_year: z.coerce.number().int().min(1990).max(2100),
    end_year: z.coerce.number().int().min(1990).max(2100),
    label: z.string().trim().min(2, "Session label is required").max(60),
    start_date: z.string().regex(isoDateRegex, "Start date must be YYYY-MM-DD"),
    end_date: z.string().regex(isoDateRegex, "End date must be YYYY-MM-DD"),
    status: academicYearStatusEnum.default("draft"),
    is_current: z.boolean().optional(),
    academic_year_format: academicYearFormatEnum.default("apr_mar"),
    copy_from_year_id: z.string().uuid().optional().nullable(),
  })
  .refine((d) => d.end_year >= d.start_year, {
    message: "End year cannot be earlier than start year",
    path: ["end_year"],
  })
  .refine((d) => d.end_date > d.start_date, {
    message: "End date must be after start date",
    path: ["end_date"],
  });

export const academicSessionUpdateSchema = z
  .object({
    label: z.string().trim().min(2).max(60).optional(),
    start_date: z.string().regex(isoDateRegex).optional(),
    end_date: z.string().regex(isoDateRegex).optional(),
    status: academicYearStatusEnum.optional(),
    academic_year_format: academicYearFormatEnum.optional(),
  })
  .refine(
    (d) => {
      if (d.start_date && d.end_date) return d.end_date > d.start_date;
      return true;
    },
    { message: "End date must be after start date", path: ["end_date"] }
  );

export const academicTermSchema = z
  .object({
    academic_year_id: z.string().uuid("Valid academic session is required"),
    name: z.string().trim().min(1, "Term name is required").max(80),
    code: z.string().trim().max(24).optional().nullable(),
    sort_order: z.coerce.number().int().min(1).max(20).default(1),
    start_date: z.string().regex(isoDateRegex, "Start date must be YYYY-MM-DD"),
    end_date: z.string().regex(isoDateRegex, "End date must be YYYY-MM-DD"),
    is_active: z.boolean().default(true),
  })
  .refine((d) => d.end_date >= d.start_date, {
    message: "Term end date cannot be before start date",
    path: ["end_date"],
  });

export const calendarEventTypeEnum = z.enum([
  "holiday",
  "exam",
  "event",
  "ptm",
  "vacation",
  "other",
]);

export const academicCalendarEventSchema = z
  .object({
    academic_year_id: z.string().uuid("Valid academic session is required"),
    term_id: z.string().uuid().optional().nullable(),
    event_type: calendarEventTypeEnum.default("event"),
    title: z.string().trim().min(2, "Event title is required").max(120),
    description: z.string().trim().max(500).optional().nullable(),
    start_date: z.string().regex(isoDateRegex, "Start date must be YYYY-MM-DD"),
    end_date: z.string().regex(isoDateRegex, "End date must be YYYY-MM-DD"),
    is_holiday: z.boolean().default(false),
    applies_to_all_classes: z.boolean().default(true),
  })
  .refine((d) => d.end_date >= d.start_date, {
    message: "End date cannot be before start date",
    path: ["end_date"],
  });

export const workingDaysUpdateSchema = z.object({
  academic_year_id: z.string().uuid("Valid academic session is required"),
  days: z
    .array(
      z.object({
        weekday: z.coerce.number().int().min(0).max(6),
        is_working: z.boolean(),
        label: z.string().trim().max(40).optional().nullable(),
      })
    )
    .min(1)
    .max(7),
});

export const classCreateSchema = z.object({
  academic_year_id: z.string().uuid("Valid academic session is required"),
  name: z.string().trim().min(1, "Class name is required").max(60),
  display_name: z.string().trim().max(80).optional().nullable(),
  code: z.string().trim().max(24).optional().nullable(),
  sort_order: z.coerce.number().int().min(0).max(200).optional(),
  initial_sections: z.array(z.string().trim().min(1).max(30)).optional(),
});

export const classUpdateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  display_name: z.string().trim().max(80).optional().nullable(),
  code: z.string().trim().max(24).optional().nullable(),
  sort_order: z.coerce.number().int().min(0).max(200).optional(),
  status: z.enum(["active", "archived"]).optional(),
});

export const sectionCreateSchema = z.object({
  academic_year_id: z.string().uuid("Valid academic session is required"),
  class_id: z.string().uuid("Valid class is required"),
  name: z.string().trim().min(1, "Section name is required").max(30),
  display_name: z.string().trim().max(60).optional().nullable(),
  capacity: z.coerce.number().int().min(1).max(500).default(40),
  room_no: z.string().trim().max(40).optional().nullable(),
  sort_order: z.coerce.number().int().min(0).max(200).optional(),
});

export const sectionUpdateSchema = z.object({
  name: z.string().trim().min(1).max(30).optional(),
  display_name: z.string().trim().max(60).optional().nullable(),
  capacity: z.coerce.number().int().min(1).max(500).optional(),
  room_no: z.string().trim().max(40).optional().nullable(),
  sort_order: z.coerce.number().int().min(0).max(200).optional(),
  status: z.enum(["active", "archived"]).optional(),
});

export const classTeacherAssignSchema = z.object({
  academic_year_id: z.string().uuid(),
  section_id: z.string().uuid(),
  staff_id: z.string().uuid(),
  is_primary: z.boolean().default(true),
});

export const studentSectionAllocationSchema = z.object({
  academic_year_id: z.string().uuid(),
  enrollment_id: z.string().uuid(),
  section_id: z.string().uuid().nullable(),
  roll_no: z.string().trim().max(24).optional().nullable(),
});

export const subjectCategoryEnum = z.enum(["compulsory", "elective", "co_scholastic"]);
export const subjectTypeEnum = z.enum([
  "core",
  "compulsory",
  "elective",
  "co_scholastic",
  "activity",
  "other",
]);

export const subjectCreateSchema = z.object({
  academic_year_id: z.string().uuid("Valid academic session is required"),
  name: z.string().trim().min(1, "Subject name is required").max(80),
  code: z.string().trim().max(24).optional().nullable(),
  subject_type: subjectTypeEnum.default("compulsory"),
  theory_applicable: z.boolean().default(true),
  practical_applicable: z.boolean().default(false),
  sort_order: z.coerce.number().int().min(0).max(500).optional(),
});

export const subjectUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  code: z.string().trim().max(24).optional().nullable(),
  subject_type: subjectTypeEnum.optional(),
  theory_applicable: z.boolean().optional(),
  practical_applicable: z.boolean().optional(),
  status: z.enum(["active", "archived"]).optional(),
  sort_order: z.coerce.number().int().min(0).max(500).optional(),
});

export const classSubjectUpsertSchema = z.object({
  academic_year_id: z.string().uuid(),
  class_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  category: subjectCategoryEnum.default("compulsory"),
  periods_per_week: z.coerce.number().int().min(0).max(60).default(5),
  has_theory: z.boolean().default(true),
  has_practical: z.boolean().default(false),
  is_active: z.boolean().default(true),
  sort_order: z.coerce.number().int().min(0).max(500).optional(),
});

export const teacherSubjectAssignSchema = z.object({
  academic_year_id: z.string().uuid(),
  section_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  staff_id: z.string().uuid(),
  periods_per_week: z.coerce.number().int().min(0).max(60).default(5),
});

export const studentElectiveEnrollSchema = z.object({
  academic_year_id: z.string().uuid(),
  student_enrollment_id: z.string().uuid(),
  student_id: z.string().uuid(),
  subject_ids: z.array(z.string().uuid()),
});
