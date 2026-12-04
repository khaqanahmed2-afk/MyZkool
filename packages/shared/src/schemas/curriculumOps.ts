/**
 * Shared Zod Validation Schemas for Phase 3:
 * Syllabus, Lesson Plans, Attachments, Homework & Submissions
 */

import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const syllabusCreateSchema = z.object({
  academic_year_id: z.string().uuid(),
  class_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  title: z.string().trim().min(2, "Syllabus title is required").max(160),
  description: z.string().trim().max(500).optional().nullable(),
});

export const syllabusUnitCreateSchema = z.object({
  syllabus_id: z.string().uuid(),
  title: z.string().trim().min(2, "Unit title is required").max(160),
  sort_order: z.coerce.number().int().min(1).max(200).default(1),
});

export const syllabusChapterCreateSchema = z.object({
  unit_id: z.string().uuid(),
  title: z.string().trim().min(2, "Chapter title is required").max(160),
  target_date: z.string().regex(isoDateRegex).optional().nullable(),
  planned_periods: z.coerce.number().int().min(0).max(200).default(4),
  sort_order: z.coerce.number().int().min(1).max(500).default(1),
});

export const syllabusTopicCreateSchema = z.object({
  chapter_id: z.string().uuid(),
  title: z.string().trim().min(2, "Topic title is required").max(200),
  description: z.string().trim().max(500).optional().nullable(),
  sort_order: z.coerce.number().int().min(1).max(500).default(1),
});

export const syllabusProgressUpsertSchema = z.object({
  academic_year_id: z.string().uuid(),
  section_id: z.string().uuid(),
  chapter_id: z.string().uuid(),
  status: z.enum(["not_started", "in_progress", "completed"]),
  periods_taken: z.coerce.number().int().min(0).max(500).default(0),
  completed_date: z.string().regex(isoDateRegex).optional().nullable(),
  remarks: z.string().trim().max(400).optional().nullable(),
});

export const lessonPlanCreateSchema = z.object({
  academic_year_id: z.string().uuid(),
  section_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  staff_id: z.string().uuid().optional().nullable(),
  chapter_id: z.string().uuid().optional().nullable(),
  topic_ids: z.array(z.string().uuid()).optional().default([]),
  title: z.string().trim().min(2, "Lesson plan title is required").max(160),
  teaching_date: z.string().regex(isoDateRegex, "Teaching date must be YYYY-MM-DD"),
  objectives: z.string().trim().max(2000).optional().nullable(),
  teaching_method: z.string().trim().max(2000).optional().nullable(),
  resources_needed: z.string().trim().max(1000).optional().nullable(),
  classroom_activities: z.string().trim().max(2000).optional().nullable(),
  assessment_details: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(["draft", "submitted", "approved", "delivered", "completed"]).default("draft"),
});

export const lessonPlanReviewSchema = z.object({
  decision: z.enum(["approved", "rejected", "changes_requested"]),
  feedback: z.string().trim().max(1000).optional().nullable(),
});

export const homeworkCreateSchema = z
  .object({
    academic_year_id: z.string().uuid(),
    subject_id: z.string().uuid(),
    staff_id: z.string().uuid().optional().nullable(),
    title: z.string().trim().min(2, "Homework title is required").max(160),
    instructions: z.string().trim().min(2, "Instructions are required").max(4000),
    assignment_date: z.string().regex(isoDateRegex),
    due_date: z.string().regex(isoDateRegex),
    submission_mode: z.enum(["offline", "online", "none"]).default("offline"),
    max_marks: z.coerce.number().min(0).max(1000).optional().nullable(),
    status: z.enum(["draft", "published", "closed", "archived"]).default("published"),
    targets: z
      .array(
        z.object({
          class_id: z.string().uuid(),
          section_id: z.string().uuid(),
        })
      )
      .min(1, "Select at least one class section"),
  })
  .refine((d) => d.due_date >= d.assignment_date, {
    message: "Due date must be on or after assignment date",
    path: ["due_date"],
  });

export const homeworkSubmissionUpsertSchema = z.object({
  homework_id: z.string().uuid(),
  entries: z
    .array(
      z.object({
        student_id: z.string().uuid(),
        student_enrollment_id: z.string().uuid(),
        status: z.enum(["pending", "submitted", "late", "reviewed", "exempted"]),
        marks_obtained: z.coerce.number().min(0).max(1000).optional().nullable(),
        feedback: z.string().trim().max(500).optional().nullable(),
      })
    )
    .min(1),
});
