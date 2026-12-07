import { Router, Request, Response } from "express";
import { z } from "zod";
import { requireSchoolContext } from "../middleware/auth";
import { requireAnyPermission, requirePermission } from "../middleware/permissions";
import { cleanAadhaar, maskAadhaar, validateAadhaar } from "../utils/aadhaarValidation";
import {
  protectAadhaarOnServer,
  hashAadhaarOnServer,
  decryptAadhaarOnServer,
} from "../services/serverSensitiveCrypto";

export const sensitiveIdentityRouter = Router();

const protectSchema = z.object({
  aadhaar: z.string().trim().min(12).max(20),
});

const revealSchema = z.object({
  reason: z.string().trim().min(3, "Reason must be at least 3 characters.").max(500),
});

export interface SensitiveTestHooks {
  studentSensitiveByKey?: Map<string, { aadhaar_enc: unknown; aadhaar_last4?: string | null }>;
  auditLogSink?: Array<Record<string, unknown>>;
}

let sensitiveTestHooks: SensitiveTestHooks | null = null;

export function setSensitiveIdentityTestHooks(hooks: SensitiveTestHooks | null) {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("setSensitiveIdentityTestHooks is strictly restricted to NODE_ENV=test.");
  }
  sensitiveTestHooks = hooks;
}

function isIsolatedTestMode(): boolean {
  return process.env.NODE_ENV === "test" && process.env.VERCEL !== "1";
}

function validateAndCleanAadhaarInput(raw: string): { ok: true; clean: string } | { ok: false; error: string } {
  const clean = cleanAadhaar(raw);
  if (!/^\d{12}$/.test(clean)) {
    return { ok: false, error: "Aadhaar must be exactly 12 numeric digits." };
  }
  const check = validateAadhaar(clean);
  if (!check.valid) {
    return { ok: false, error: check.error || "Invalid Aadhaar checksum." };
  }
  return { ok: true, clean };
}

/**
 * POST /api/sensitive/aadhaar/protect
 * Server-side AES-256-GCM encryption + HMAC hashing for authorized Student / Transport writes.
 */
sensitiveIdentityRouter.post(
  "/aadhaar/protect",
  requireSchoolContext,
  requireAnyPermission(["students.write", "transport.manage"]),
  (req: Request, res: Response) => {
    const parsed = protectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: "INVALID_INPUT", error: "Valid 12-digit Aadhaar is required." });
      return;
    }

    const validated = validateAndCleanAadhaarInput(parsed.data.aadhaar);
    if (!validated.ok) {
      res.status(400).json({ code: "INVALID_AADHAAR", error: (validated as { ok: false; error: string }).error });
      return;
    }

    try {
      const sealed = protectAadhaarOnServer((validated as { ok: true; clean: string }).clean);
      res.status(200).json(sealed);
    } catch {
      res.status(500).json({ code: "INTERNAL_ERROR", error: "Failed to protect sensitive identity data." });
    }
  }
);

/**
 * POST /api/sensitive/aadhaar/hash
 * Server-side deterministic HMAC-SHA256 hash lookup (never leaks raw HMAC key to browser).
 */
sensitiveIdentityRouter.post(
  "/aadhaar/hash",
  requireSchoolContext,
  requireAnyPermission(["students.read", "students.write"]),
  (req: Request, res: Response) => {
    const parsed = protectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: "INVALID_INPUT", error: "Valid 12-digit Aadhaar is required." });
      return;
    }

    const clean = cleanAadhaar(parsed.data.aadhaar);
    if (!/^\d{12}$/.test(clean)) {
      res.status(400).json({ code: "INVALID_AADHAAR", error: "Aadhaar must be exactly 12 numeric digits." });
      return;
    }

    try {
      const aadhaar_hash = hashAadhaarOnServer(clean);
      res.status(200).json({
        aadhaar_hash,
        aadhaar_last4: clean.slice(-4),
      });
    } catch {
      res.status(500).json({ code: "INTERNAL_ERROR", error: "Failed to hash identity identifier." });
    }
  }
);

/**
 * POST /api/sensitive/students/:studentId/reveal-aadhaar
 * Server-side audited Aadhaar reveal requiring `students.reveal_sensitive` permission.
 */
sensitiveIdentityRouter.post(
  "/students/:studentId/reveal-aadhaar",
  requireSchoolContext,
  requirePermission("students.reveal_sensitive"),
  async (req: Request, res: Response) => {
    const schoolId = req.schoolId;
    const studentId = String(req.params.studentId || "").trim();
    const actorId = req.user?.id || "unknown";
    const actorRole = req.userRole || req.user?.role || "unknown";

    if (!schoolId || !studentId) {
      res.status(400).json({ code: "INVALID_INPUT", error: "School context and studentId are required." });
      return;
    }

    const parsed = revealSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: "INVALID_INPUT",
        error: parsed.error.issues[0]?.message || "Audit reason is required to reveal Aadhaar.",
      });
      return;
    }

    let encryptedPayload: unknown = null;
    let last4: string | undefined;

    if (isIsolatedTestMode() && sensitiveTestHooks?.studentSensitiveByKey) {
      const rec = sensitiveTestHooks.studentSensitiveByKey.get(`${schoolId}:${studentId}`);
      if (rec) {
        encryptedPayload = rec.aadhaar_enc;
        last4 = rec.aadhaar_last4 || undefined;
      }
    } else {
      const dbClient = req.supabaseClient;
      if (!dbClient) {
        res.status(401).json({ code: "UNAUTHORIZED", error: "Authenticated database session required." });
        return;
      }

      const { data: sensRow } = await dbClient
        .from("student_sensitive")
        .select("aadhaar_enc, aadhaar_last4")
        .eq("school_id", schoolId)
        .eq("student_id", studentId)
        .maybeSingle();

      if (sensRow?.aadhaar_enc) {
        encryptedPayload = sensRow.aadhaar_enc;
        last4 = sensRow.aadhaar_last4 || undefined;
      } else {
        const { data: studentRow } = await dbClient
          .from("students")
          .select("aadhaar_enc, aadhaar_last4")
          .eq("school_id", schoolId)
          .eq("id", studentId)
          .maybeSingle();

        if (studentRow?.aadhaar_enc) {
          encryptedPayload = studentRow.aadhaar_enc;
          last4 = studentRow.aadhaar_last4 || undefined;
        }
      }
    }

    if (!encryptedPayload) {
      res.status(404).json({ code: "NOT_FOUND", error: "No Aadhaar record found for student." });
      return;
    }

    let decrypted: ReturnType<typeof decryptAadhaarOnServer>;
    try {
      decrypted = decryptAadhaarOnServer(encryptedPayload);
    } catch {
      res.status(500).json({ code: "DECRYPTION_FAILED", error: "Failed to decrypt student identity record." });
      return;
    }

    const maskedLast4 = last4 || decrypted.aadhaar.slice(-4);
    const auditRecord = {
      school_id: schoolId,
      actor_id: actorId,
      actor_role: actorRole,
      entity_type: "student_sensitive",
      entity_id: studentId,
      action: "reveal_aadhaar",
      reason: parsed.data.reason,
      before_state: { masked: maskAadhaar(maskedLast4), format: decrypted.format },
      after_state: { revealed: true, needs_rotation: decrypted.needsRotation },
    };

    if (isIsolatedTestMode() && sensitiveTestHooks?.auditLogSink) {
      sensitiveTestHooks.auditLogSink.push(auditRecord);
    } else if (req.supabaseClient) {
      await req.supabaseClient
        .from("audit_logs")
        .insert({
          school_id: schoolId,
          actor_id: actorId,
          actor_role: actorRole,
          entity_type: "student_sensitive",
          entity_id: studentId,
          action: "reveal_aadhaar",
          reason: parsed.data.reason,
          before: auditRecord.before_state,
          after: auditRecord.after_state,
        })
        .then(() => undefined, () => undefined);
    }

    res.status(200).json({
      aadhaar: decrypted.aadhaar,
      last4: maskedLast4,
    });
  }
);
