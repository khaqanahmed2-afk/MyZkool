/**
 * Shared Zod Validation Schemas & Pure Conflict Engine for Phase 2: Timetable
 */

import { z } from "zod";

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const periodTypeEnum = z.enum(["teaching", "break", "assembly", "lunch"]);

export const periodTemplateCreateSchema = z
  .object({
    academic_year_id: z.string().uuid(),
    name: z.string().trim().min(1, "Period name is required").max(40),
    code: z.string().trim().max(16).optional().nullable(),
    period_order: z.coerce.number().int().min(1).max(30),
    start_time: z.string().regex(timeRegex, "Start time must be HH:MM"),
    end_time: z.string().regex(timeRegex, "End time must be HH:MM"),
    period_type: periodTypeEnum.default("teaching"),
  })
  .refine((d) => d.end_time > d.start_time, {
    message: "End time must be after start time",
    path: ["end_time"],
  });

export const timetableVersionCreateSchema = z.object({
  academic_year_id: z.string().uuid(),
  name: z.string().trim().min(2, "Version name is required").max(80),
  effective_from: z.string().regex(isoDateRegex).optional(),
  notes: z.string().trim().max(300).optional().nullable(),
  copy_from_version_id: z.string().uuid().optional().nullable(),
});

export const timetableEntryUpsertSchema = z.object({
  academic_year_id: z.string().uuid(),
  version_id: z.string().uuid(),
  section_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  staff_id: z.string().uuid().optional().nullable(),
  weekday: z.coerce.number().int().min(0).max(6),
  period_id: z.string().uuid(),
  room_no: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(200).optional().nullable(),
});

export const teacherSubstitutionCreateSchema = z.object({
  academic_year_id: z.string().uuid(),
  substitution_date: z.string().regex(isoDateRegex, "Date must be YYYY-MM-DD"),
  timetable_entry_id: z.string().uuid(),
  substitute_staff_id: z.string().uuid(),
  reason: z.string().trim().max(240).optional().nullable(),
});

export interface PeriodLike {
  id: string;
  name: string;
  start_time: string;
  end_time: string;
  period_type: string;
}

export interface TimetableEntryLike {
  id?: string;
  section_id: string;
  subject_id: string;
  staff_id?: string | null;
  weekday: number;
  period_id: string;
  room_no?: string | null;
}

export interface ConflictValidationResult {
  valid: boolean;
  conflicts: Array<{
    code:
      | "BREAK_PERIOD"
      | "NON_WORKING_DAY"
      | "PERIOD_OVERLAP"
      | "TEACHER_CONFLICT"
      | "SECTION_CONFLICT"
      | "ROOM_CONFLICT";
    message: string;
  }>;
}

/**
 * Deterministic timetable conflict validator (shared across client preview & backend enforcement)
 */
export function validateTimetableEntryConflicts(params: {
  candidate: TimetableEntryLike;
  existingEntries: TimetableEntryLike[];
  periods: PeriodLike[];
  workingWeekdays?: number[];
}): ConflictValidationResult {
  const { candidate, existingEntries, periods, workingWeekdays } = params;
  const conflicts: ConflictValidationResult["conflicts"] = [];

  const targetPeriod = periods.find((p) => p.id === candidate.period_id);
  if (targetPeriod && targetPeriod.period_type !== "teaching") {
    conflicts.push({
      code: "BREAK_PERIOD",
      message: `Cannot schedule a class during ${targetPeriod.name} (${targetPeriod.period_type}).`,
    });
  }

  if (workingWeekdays && workingWeekdays.length > 0 && !workingWeekdays.includes(candidate.weekday)) {
    conflicts.push({
      code: "NON_WORKING_DAY",
      message: "Selected weekday is configured as a non-working day for this academic session.",
    });
  }

  // Check overlapping time slots among periods if same weekday & section/teacher
  const toMinutes = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + m;
  };

  for (const ex of existingEntries) {
    if (candidate.id && ex.id === candidate.id) continue;
    if (ex.weekday !== candidate.weekday) continue;

    const exPeriod = periods.find((p) => p.id === ex.period_id);
    const samePeriodOrOverlap =
      ex.period_id === candidate.period_id ||
      (targetPeriod &&
        exPeriod &&
        toMinutes(targetPeriod.start_time) < toMinutes(exPeriod.end_time) &&
        toMinutes(exPeriod.start_time) < toMinutes(targetPeriod.end_time));

    if (!samePeriodOrOverlap) continue;

    if (ex.section_id === candidate.section_id) {
      conflicts.push({
        code: "SECTION_CONFLICT",
        message: "This class section already has a subject scheduled in this period/time slot.",
      });
    }

    if (candidate.staff_id && ex.staff_id === candidate.staff_id) {
      conflicts.push({
        code: "TEACHER_CONFLICT",
        message: "Assigned teacher is already scheduled in another class during this time slot.",
      });
    }

    if (
      candidate.room_no &&
      ex.room_no &&
      candidate.room_no.trim().toLowerCase() === ex.room_no.trim().toLowerCase()
    ) {
      conflicts.push({
        code: "ROOM_CONFLICT",
        message: `Room "${candidate.room_no}" is already occupied during this time slot.`,
      });
    }
  }

  return {
    valid: conflicts.length === 0,
    conflicts,
  };
}
