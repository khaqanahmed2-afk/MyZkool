/**
 * School Authorization & Context Switching API Routes (/api/schools)
 *
 * Provides server-enforced discovery of authorized schools and validated
 * active school switching without exposing unrelated tenant records.
 */

import { Router, type Request, type Response } from "express";
import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { resolveVerifiedAuthorizedSchools } from "../lib/schoolAuthorization";

export const schoolAuthRouter = Router();

function createBearerClient(token: string) {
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
    },
  });
}

async function authenticateBearerRequest(req: Request, res: Response) {
  const authHeader = req.headers.authorization || (req.headers.Authorization as string | undefined);
  const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (!token) {
    res.status(401).json({
      success: false,
      code: "UNAUTHORIZED",
      error: "Missing Authorization Bearer token.",
    });
    return null;
  }

  if (!isSupabaseConfigured) {
    res.status(503).json({
      success: false,
      code: "SUPABASE_UNCONFIGURED",
      error: "Authentication service is not configured.",
    });
    return null;
  }

  const reqClient = createBearerClient(token);
  const { data: authData, error: authErr } = await reqClient.auth.getUser(token);
  if (authErr || !authData?.user) {
    res.status(401).json({
      success: false,
      code: "INVALID_TOKEN",
      error: "Invalid or expired session token.",
    });
    return null;
  }

  return { reqClient, user: authData.user };
}

/**
 * GET /api/schools/authorized
 * Returns ONLY the schools for which the authenticated caller has verified access.
 */
schoolAuthRouter.get("/authorized", async (req: Request, res: Response) => {
  try {
    const auth = await authenticateBearerRequest(req, res);
    if (!auth) return;

    const resolution = await resolveVerifiedAuthorizedSchools(auth.reqClient, auth.user.id);
    const activeSchoolId =
      resolution.profileDefaultSchoolId && resolution.allowedSchoolIds.has(resolution.profileDefaultSchoolId)
        ? resolution.profileDefaultSchoolId
        : resolution.authorizedSchools[0]?.id || null;

    const memberships = resolution.authorizedSchools.map((school) => {
      const meta = resolution.membershipsBySchoolId.get(school.id);
      return {
        schoolId: school.id,
        role: meta?.role || "school_admin",
        source: meta?.source || "profile",
      };
    });

    res.json({
      success: true,
      data: {
        schools: resolution.authorizedSchools,
        authorizedCount: resolution.authorizedSchools.length,
        activeSchoolId,
        memberships,
      },
    });
  } catch (err: any) {
    console.error("GET /api/schools/authorized error:", err);
    res.status(500).json({
      success: false,
      error: "Failed to load authorized schools.",
    });
  }
});

/**
 * POST /api/schools/switch
 * Switches active school ONLY if caller holds verified membership in schoolId.
 */
schoolAuthRouter.post("/switch", async (req: Request, res: Response) => {
  try {
    const auth = await authenticateBearerRequest(req, res);
    if (!auth) return;

    const targetSchoolId = typeof req.body?.schoolId === "string" ? req.body.schoolId.trim() : "";
    if (!targetSchoolId) {
      res.status(400).json({
        success: false,
        code: "BAD_REQUEST",
        error: "schoolId is required.",
      });
      return;
    }

    const resolution = await resolveVerifiedAuthorizedSchools(auth.reqClient, auth.user.id);
    if (!resolution.allowedSchoolIds.has(targetSchoolId)) {
      res.status(403).json({
        success: false,
        code: "CROSS_TENANT_FORBIDDEN",
        error: "You are not authorized to access or switch to the requested school.",
      });
      return;
    }

    const membership = resolution.membershipsBySchoolId.get(targetSchoolId)!;

    const { error: updateErr } = await auth.reqClient
      .from("profiles")
      .update({ school_id: targetSchoolId, updated_at: new Date().toISOString() })
      .eq("auth_id", auth.user.id);

    if (updateErr) {
      res.status(500).json({
        success: false,
        error: "Failed to persist switched school selection.",
      });
      return;
    }

    res.json({
      success: true,
      data: {
        activeSchoolId: targetSchoolId,
        school: membership.school,
        role: membership.role,
        authorizedCount: resolution.authorizedSchools.length,
      },
    });
  } catch (err: any) {
    console.error("POST /api/schools/switch error:", err);
    res.status(500).json({
      success: false,
      error: "Failed to switch active school.",
    });
  }
});

/**
 * GET /api/schools/authorize/:schoolId
 * Verifies whether caller may access a specific school URL/route context.
 */
schoolAuthRouter.get("/authorize/:schoolId", async (req: Request, res: Response) => {
  try {
    const auth = await authenticateBearerRequest(req, res);
    if (!auth) return;

    const targetSchoolId = typeof req.params.schoolId === "string" ? req.params.schoolId.trim() : "";
    if (!targetSchoolId) {
      res.status(400).json({
        success: false,
        code: "BAD_REQUEST",
        error: "schoolId parameter is required.",
      });
      return;
    }

    const resolution = await resolveVerifiedAuthorizedSchools(auth.reqClient, auth.user.id);
    if (!resolution.allowedSchoolIds.has(targetSchoolId)) {
      res.status(403).json({
        success: false,
        code: "CROSS_TENANT_FORBIDDEN",
        error: "Access denied: you do not hold membership in this school.",
      });
      return;
    }

    const membership = resolution.membershipsBySchoolId.get(targetSchoolId)!;
    res.json({
      success: true,
      data: {
        school: membership.school,
        role: membership.role,
      },
    });
  } catch (err: any) {
    console.error("GET /api/schools/authorize/:schoolId error:", err);
    res.status(500).json({
      success: false,
      error: "Failed to verify school authorization.",
    });
  }
});
