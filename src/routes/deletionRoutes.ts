/**
 * Deletion API Routes
 * Mounted at /api/deletion in server.ts
 * 
 * Enforces:
 * - Server-side identity verification via Supabase Bearer token
 * - Strict tenant owner authorization
 * - Explicit confirmation payloads (confirmation phrase, school name, recent password verification)
 * - Safe transactional deletion and Storage purging
 * - Post-deletion verification and machine-readable audit reporting
 */

import { Router, Request, Response, NextFunction } from "express";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured, checkIsSupabaseConfigured } from "../lib/supabase";
import { requireSchoolContext } from "../middleware/auth";
import { requirePermission } from "../middleware/permissions";
import { normalizePermissionRole } from "../../packages/shared/src/permissions";
import {
  getAccountDeletionPreflight,
  purgeUserAccount,
  getSchoolDeletionPreflight,
  purgeSchoolData,
  transferSchoolOwnership,
  verifySchoolPurge,
} from "../services/deletionService";

export const deletionRouter = Router();

interface ScopedDeletionRequest extends Request {
  authToken?: string;
}

function createStatelessScopedClient(token: string): SupabaseClient {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return supabase;
  return createClient(url, key, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Request-scoped user authentication for personal account deletion routes
 * (does not require an active school membership, because users without schools
 * must still be able to delete their own personal account).
 */
async function requireAuthenticatedUser(req: ScopedDeletionRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || (req.headers.Authorization as string);
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        code: "UNAUTHORIZED",
        error: "Missing or invalid Authorization Bearer token.",
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({
        code: "UNAUTHORIZED",
        error: "Missing Authorization Bearer token.",
      });
    }

    if (!isSupabaseConfigured && !checkIsSupabaseConfigured()) {
      return res.status(503).json({
        code: "SUPABASE_UNCONFIGURED",
        error: "Authentication service is not configured.",
      });
    }

    const reqClient = createStatelessScopedClient(token);
    const { data: authData, error: authErr } = await reqClient.auth.getUser(token);

    if (authErr || !authData?.user) {
      return res.status(401).json({
        code: "INVALID_TOKEN",
        error: "Invalid or expired session. Please sign in again.",
      });
    }

    req.supabaseClient = reqClient;
    req.authToken = token;
    req.user = {
      id: authData.user.id,
      email: authData.user.email,
      school_id: "",
    };

    next();
  } catch (err: any) {
    console.error("requireAuthenticatedUser error:", err);
    return res.status(500).json({ code: "INTERNAL_ERROR", error: "Internal authentication error." });
  }
}

/**
 * Ensures only verified school owners can execute school-level deletion/transfer operations.
 */
function requireSchoolOwnerRole(req: Request, res: Response, next: NextFunction) {
  const role = normalizePermissionRole(req.userRole || req.user?.role);
  if (role !== "owner") {
    return res.status(403).json({
      code: "FORBIDDEN",
      error: "Only the verified school owner is authorized to perform school deletion or ownership transfer.",
    });
  }
  return next();
}

function getBearerToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization || (req.headers.Authorization as string);
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim() || undefined;
  }
  return undefined;
}

// ─── 1. Account Deletion Endpoints ──────────────────────────────────────────

/**
 * GET /api/deletion/account/preflight
 * Analyzes dependencies and owned schools for current authenticated user
 */
deletionRouter.get("/account/preflight", requireAuthenticatedUser, async (req: ScopedDeletionRequest, res: Response) => {
  try {
    const preflight = await getAccountDeletionPreflight(req.supabaseClient, req.authToken);
    res.json(preflight);
  } catch (err: any) {
    console.error("Account preflight error:", err);
    res.status(500).json({ error: "Failed to generate account preflight." });
  }
});

/**
 * POST /api/deletion/account/purge
 * Permanently deletes user account, drafts, sessions, and anonymizes retained records
 */
deletionRouter.post("/account/purge", requireAuthenticatedUser, async (req: ScopedDeletionRequest, res: Response) => {
  try {
    const { password, confirmationPhrase } = req.body || {};

    if (!confirmationPhrase || String(confirmationPhrase).trim() !== "DELETE MY ACCOUNT") {
      return res.status(400).json({
        error: "Explicit confirmation phrase 'DELETE MY ACCOUNT' is required.",
      });
    }

    if (!password) {
      return res.status(400).json({
        error: "Password is required for identity verification.",
      });
    }

    // Check preflight on server before proceeding
    const preflight = await getAccountDeletionPreflight(req.supabaseClient, req.authToken);
    if (!preflight.can_delete) {
      return res.status(400).json({
        error: preflight.blocking_reason || "Account cannot be deleted while owning active schools.",
        owned_schools: preflight.owned_schools,
      });
    }

    const result = await purgeUserAccount(String(password), req.supabaseClient, req.authToken);
    if (!result.success) {
      return res.status(400).json({ error: result.message });
    }

    res.json(result);
  } catch (err: any) {
    console.error("Account purge error:", err);
    res.status(500).json({ error: "Failed to purge account." });
  }
});

// ─── 2. School Deletion Endpoints ───────────────────────────────────────────

/**
 * GET /api/deletion/school/:schoolId/preflight
 * Itemized breakdown of all records in school tenant
 */
deletionRouter.get(
  "/school/:schoolId/preflight",
  requireSchoolContext,
  requirePermission("settings.manage"),
  requireSchoolOwnerRole,
  async (req: Request, res: Response) => {
    try {
      const schoolId = req.schoolId!;
      const token = getBearerToken(req);
      const preflight = await getSchoolDeletionPreflight(schoolId, req.supabaseClient, token);

      if (!preflight.is_owner) {
        return res.status(403).json({
          error: preflight.error || "Only the verified school owner is authorized to view deletion details.",
        });
      }

      res.json(preflight);
    } catch (err: any) {
      console.error("School preflight error:", err);
      res.status(500).json({ error: "Failed to fetch school preflight." });
    }
  }
);

/**
 * POST /api/deletion/school/:schoolId/transfer
 * Transfer ownership to another user email
 */
deletionRouter.post(
  "/school/:schoolId/transfer",
  requireSchoolContext,
  requirePermission("settings.manage"),
  requireSchoolOwnerRole,
  async (req: Request, res: Response) => {
    try {
      const schoolId = req.schoolId!;
      const { newOwnerEmail } = req.body || {};

      if (!newOwnerEmail) {
        return res.status(400).json({ error: "Target new owner email is required." });
      }

      const result = await transferSchoolOwnership(schoolId, String(newOwnerEmail), req.supabaseClient);
      if (!result.success) {
        return res.status(400).json({ error: result.message });
      }

      res.json(result);
    } catch (err: any) {
      console.error("Transfer ownership error:", err);
      res.status(500).json({ error: "Failed to transfer school ownership." });
    }
  }
);

/**
 * POST /api/deletion/school/:schoolId/purge
 * Complete tenant purge across all tables and Storage
 */
deletionRouter.post(
  "/school/:schoolId/purge",
  requireSchoolContext,
  requirePermission("settings.manage"),
  requireSchoolOwnerRole,
  async (req: Request, res: Response) => {
    try {
      const schoolId = req.schoolId!;
      const token = getBearerToken(req);
      const { schoolNameConfirmation, password, acknowledgedRisks } = req.body || {};

      if (!acknowledgedRisks || !acknowledgedRisks.all_data_lost || !acknowledgedRisks.no_recovery) {
        return res.status(400).json({
          error: "All critical risk acknowledgment checkboxes must be confirmed.",
        });
      }

      if (!schoolNameConfirmation) {
        return res.status(400).json({
          error: "Exact school name confirmation is required.",
        });
      }

      if (!password) {
        return res.status(400).json({
          error: "Owner password is required for identity verification.",
        });
      }

      const result = await purgeSchoolData(
        schoolId,
        String(schoolNameConfirmation),
        String(password),
        req.supabaseClient,
        token
      );
      if (!result.success) {
        return res.status(400).json({ error: result.message });
      }

      res.json(result);
    } catch (err: any) {
      console.error("School purge error:", err);
      res.status(500).json({ error: "Failed to purge school tenant." });
    }
  }
);

/**
 * GET /api/deletion/school/:schoolId/verify
 * Independent verification of zero remaining records
 */
deletionRouter.get(
  "/school/:schoolId/verify",
  requireSchoolContext,
  requirePermission("settings.manage"),
  requireSchoolOwnerRole,
  async (req: Request, res: Response) => {
    try {
      const schoolId = req.schoolId!;
      const result = await verifySchoolPurge(schoolId, req.supabaseClient);
      res.json(result);
    } catch (err: any) {
      console.error("School verification error:", err);
      res.status(500).json({ error: "Failed to verify school deletion." });
    }
  }
);
