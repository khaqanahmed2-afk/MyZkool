/**
 * Authentication & School Context Middleware
 * Enforces strict multi-tenant data isolation at the backend boundary.
 * 
 * Rules:
 * 1. Resolves school_id ONLY from the authenticated session/JWT or user profile.
 * 2. Never trusts req.body, req.params, or req.query for tenant scoping.
 * 3. Never trusts unauthenticated headers like x-school-id.
 * 4. If an authenticated user attempts to pass a differing school_id in headers or body,
 *    it rejects with 403 Forbidden (cross-tenant access attempt).
 */

import type { Request, Response, NextFunction } from "express";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "../lib/supabase";
import {
  resolveRequestedSchoolAccess,
  resolveVerifiedAuthorizedSchools,
} from "../lib/schoolAuthorization";
import { resolveEffectivePermissions } from "../../packages/shared/src/permissions";

export interface AuthenticatedUser {
  id: string;
  email?: string;
  role?: string;
  school_id: string;
  extra_permissions?: string[];
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      schoolId?: string;
      userRole?: string;
      userPermissions?: string[];
      schoolPlan?: any;
      supabaseClient?: SupabaseClient;
    }
  }
}

function createScopedSupabaseClient(token: string): SupabaseClient {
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

/**
 * Middleware: requireSchoolContext
 * Resolves school_id once per request from the verified session/profile and attaches it to req.
 */
export async function requireSchoolContext(req: Request, res: Response, next: NextFunction) {
  try {
    // 1. Check if schoolId / user was already securely attached (e.g. by test runner or internal upstream)
    if (req.schoolId && req.user?.school_id) {
      const mismatchedSource = [
        req.headers["x-school-id"] as string | undefined,
        typeof req.body?.school_id === "string" ? req.body.school_id : undefined,
        typeof req.query?.school_id === "string" ? req.query.school_id : undefined,
        typeof req.params?.schoolId === "string" ? req.params.schoolId : undefined,
      ].find((val) => Boolean(val && val !== req.schoolId));

      if (mismatchedSource) {
        return res.status(403).json({
          code: "CROSS_TENANT_FORBIDDEN",
          error: "Cross-tenant access denied: requested school does not match authenticated school.",
        });
      }
      return next();
    }

    // 2. Extract Authorization Bearer token
    const authHeader = req.headers.authorization || (req.headers.Authorization as string);
    let token: string | null = null;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.slice(7).trim();
    }

    // 3. Fallback for test environments without real Supabase connection
    const isTestEnv = process.env.NODE_ENV === "test" || !isSupabaseConfigured;
    if (!token && isTestEnv) {
      // In test mode, if schoolId was directly injected on req or test auth header present
      const testSchoolId = (req as any).schoolId || (req as any).testSchoolId;
      if (testSchoolId) {
        req.schoolId = testSchoolId;
        const testRole = (req as any).testUserRole || "school_admin";
        req.user = {
          id: (req as any).testUserId || "test-user-id",
          role: testRole,
          school_id: testSchoolId,
        };
        req.userRole = req.user.role;
        req.userPermissions = resolveEffectivePermissions(testRole);
        (req as any).resolvedUserPermissions = true;
        return next();
      }

      // If test explicitly provides mock user in req
      if ((req as any).user?.school_id) {
        const mockRole = (req as any).user.role || "school_admin";
        const mockExtra = Array.isArray((req as any).user.extra_permissions)
          ? (req as any).user.extra_permissions
          : [];
        req.schoolId = (req as any).user.school_id;
        req.userRole = mockRole;
        req.userPermissions = resolveEffectivePermissions(mockRole, mockExtra);
        (req as any).resolvedUserPermissions = true;
        return next();
      }

      // If unauthenticated header was sent in test mode, check if explicitly allowed
      // Otherwise reject
      return res.status(401).json({
        code: "UNAUTHORIZED",
        error: "Authentication token required. Unauthenticated requests cannot access tenant data.",
      });
    }

    if (!token) {
      return res.status(401).json({
        code: "UNAUTHORIZED",
        error: "Missing Authorization Bearer token.",
      });
    }

    // 4. Verify token with Supabase Auth & create RLS-scoped client
    const reqClient = createScopedSupabaseClient(token);
    const { data: authData, error: authErr } = await reqClient.auth.getUser(token);
    if (authErr || !authData?.user) {
      return res.status(401).json({
        code: "INVALID_TOKEN",
        error: "Invalid or expired session token.",
      });
    }

    const authUser = authData.user;

    // 5. Resolve ONLY verified authorized schools for authUser.id (created_by, active school_members, profiles.school_id)
    const resolution = await resolveVerifiedAuthorizedSchools(reqClient, authUser.id);
    const access = resolveRequestedSchoolAccess({
      membershipsBySchoolId: resolution.membershipsBySchoolId,
      allowedSchoolIds: resolution.allowedSchoolIds,
      authorizedSchools: resolution.authorizedSchools,
      profileDefaultSchoolId: resolution.profileDefaultSchoolId,
      requestedHeaderSchoolId: req.headers["x-school-id"] as string | undefined,
      requestedBodySchoolId: typeof req.body?.school_id === "string" ? req.body.school_id : undefined,
      requestedQuerySchoolId: typeof req.query?.school_id === "string" ? req.query.school_id : undefined,
      requestedParamSchoolId: typeof req.params?.schoolId === "string" ? req.params.schoolId : undefined,
    });

    if ("status" in access) {
      return res.status(access.status).json({
        code: access.code,
        error: access.error,
      });
    }

    // 6. Attach verified context & RLS client to request
    req.supabaseClient = reqClient;
    req.user = {
      id: authUser.id,
      email: authUser.email,
      role: access.role,
      school_id: access.schoolId,
      extra_permissions: access.extraPermissions,
    };
    req.schoolId = access.schoolId;
    req.userRole = access.role;
    req.userPermissions = resolveEffectivePermissions(access.role, access.extraPermissions);
    (req as any).resolvedUserPermissions = true;

    next();
  } catch (error: any) {
    console.error("requireSchoolContext error:", error);
    return res.status(500).json({
      code: "INTERNAL_ERROR",
      error: "Failed to authenticate request context.",
    });
  }
}
