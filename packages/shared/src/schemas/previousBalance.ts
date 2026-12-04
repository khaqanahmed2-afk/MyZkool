import { z } from "zod";

export const twoDecimalRupeesSchema = z
  .number({ message: "Amount must be a valid number" })
  .finite("Amount must be finite")
  .nonnegative("Amount cannot be negative")
  .refine(
    (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6,
    "Amount can have at most two decimal places"
  );

export const previousBalanceEntrySourceSchema = z.enum([
  "ADMISSION_WIZARD",
  "MANUAL_ENTRY",
  "BULK_ENTRY",
  "EXCEL_IMPORT",
  "CARRY_FORWARD",
  "LEGACY_MIGRATION",
]);

export const recordPreviousBalanceSchema = z.object({
  student_id: z.string().uuid("Valid student ID is required"),
  current_academic_year_id: z.string().uuid("Current academic year is required"),
  source_academic_year_id: z.string().uuid().nullable().optional(),
  source_academic_year_label: z
    .string()
    .trim()
    .min(4, "Previous academic year is required (e.g. 2024-2025)")
    .max(32, "Academic year label is too long"),
  amount_rupees: twoDecimalRupeesSchema.refine((v) => v > 0, {
    message: "Amount must be greater than zero",
  }),
  entry_source: previousBalanceEntrySourceSchema.default("MANUAL_ENTRY"),
  remarks: z.string().trim().max(500).optional().nullable(),
  idempotency_key: z.string().trim().max(180).optional().nullable(),
});

export const bulkPreviousBalanceEntrySchema = z.object({
  current_academic_year_id: z.string().uuid("Current academic year is required"),
  source_academic_year_id: z.string().uuid().nullable().optional(),
  source_academic_year_label: z
    .string()
    .trim()
    .min(4, "Previous academic year is required")
    .max(32),
  default_remarks: z.string().trim().max(500).optional().nullable(),
  entries: z
    .array(
      z.object({
        student_id: z.string().uuid(),
        amount_rupees: twoDecimalRupeesSchema.refine((v) => v > 0, "Balance must be > 0"),
        remarks: z.string().trim().max(500).optional().nullable(),
      })
    )
    .min(1, "Select at least one student with a valid balance"),
});

export const adjustPreviousBalanceSchema = z.object({
  adjustment_type: z.enum(["increase", "decrease", "waiver", "write_off", "correction"]),
  direction: z.enum(["add", "deduct"]).optional(),
  amount_rupees: twoDecimalRupeesSchema.refine((v) => v > 0, {
    message: "Adjustment amount must be greater than zero",
  }),
  reason: z.string().trim().min(3, "Reason is required (minimum 3 characters)").max(500),
});

export const carryForwardActionSchema = z
  .object({
    source_academic_year_id: z.string().uuid("Source academic year is required"),
    target_academic_year_id: z.string().uuid("Destination academic year is required"),
    student_ids: z.array(z.string().uuid()).optional(),
  })
  .refine((v) => v.source_academic_year_id !== v.target_academic_year_id, {
    message: "Source and destination academic years must be different",
  });
