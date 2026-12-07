import { Request, Response, NextFunction } from "express";
import { createClient } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured, checkIsSupabaseConfigured } from "../lib/supabase";
import type { PlatformAdmin, PlatformRoleSlug } from "../types/masterAdmin";

// Extend Express Request type to include platformAdmin and scoped client
export interface MasterAdminRequest extends Request {
  platformAdmin?: PlatformAdmin;
  authToken?: string;
  supabaseClient?: any;
}

function isIsolatedMasterAdminTestMode(): boolean {
  return (
    process.env.NODE_ENV === "test" &&
    process.env.MYZKOOL_ENABLE_TEST_TOKENS === "true" &&
    process.env.VERCEL !== "1"
  );
}

/**
 * Returns an authenticated Supabase client configured with the caller's JWT Bearer token.
 * Note: "x-myzkool-master-scope": "true" is purely contextual metadata for Postgres RLS
 * (is_master_admin_context() still independently requires public.is_platform_admin() = true).
 */
export function getAuthenticatedSupabaseClient(req: MasterAdminRequest): any {
  if (req.supabaseClient) {
    return req.supabaseClient;
  }

  const token = req.authToken || req.headers.authorization?.replace(/^Bearer\s+/i, "");
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;

  if (token && supabaseUrl && supabaseKey) {
    const client = createClient(supabaseUrl, supabaseKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-myzkool-master-scope": "true",
        },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    req.supabaseClient = client;
    return client;
  }

  return supabase;
}

// In-memory test registry of authorized platform administrators (strictly isolated to NODE_ENV === "test")
const mockPlatformAdminsRegistry = new Map<string, PlatformAdmin>();

export function registerMockPlatformAdmin(admin: PlatformAdmin) {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("registerMockPlatformAdmin is restricted to isolated test environments (NODE_ENV=test).");
  }
  mockPlatformAdminsRegistry.set(admin.auth_id, admin);
  if (admin.email) {
    mockPlatformAdminsRegistry.set(admin.email, admin);
  }
}

export function clearMockPlatformAdmins() {
  mockPlatformAdminsRegistry.clear();
}

/**
 * Resolves platform admin record and assigned permissions from Supabase (or test registry when NODE_ENV === "test")
 */
export async function resolvePlatformAdminByAuthId(
  authId: string,
  authToken?: string,
  authEmail?: string | null
): Promise<PlatformAdmin | null> {
  if (!authId) return null;

  // Check mock registry strictly in isolated test mode
  if (process.env.NODE_ENV === "test" && process.env.VERCEL !== "1") {
    if (mockPlatformAdminsRegistry.has(authId)) {
      return mockPlatformAdminsRegistry.get(authId)!;
    }
    if (authEmail && mockPlatformAdminsRegistry.has(authEmail)) {
      return mockPlatformAdminsRegistry.get(authEmail)!;
    }
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;

  if (isSupabaseConfigured || checkIsSupabaseConfigured()) {
    // Require a verified caller JWT in non-test environments
    if (!authToken) {
      return null;
    }

    try {
      // Use user's JWT client with explicit contextual master scope so PostgreSQL RLS passes cleanly
      const client = supabaseUrl && supabaseKey
        ? createClient(supabaseUrl, supabaseKey, {
            global: {
              headers: {
                Authorization: `Bearer ${authToken}`,
                "x-myzkool-master-scope": "true",
              },
            },
            auth: {
              persistSession: false,
              autoRefreshToken: false,
            },
          })
        : supabase;

      // 1. Fetch authoritative platform admin record
      const { data: adminRecord, error: adminErr } = await client
        .from("platform_admins")
        .select(`
          id,
          auth_id,
          email,
          full_name,
          phone,
          avatar_url,
          role_id,
          is_active,
          last_login_at,
          last_login_ip,
          created_at,
          updated_at,
          platform_roles (
            id,
            slug,
            name,
            description,
            is_system
          )
        `)
        .eq("auth_id", authId)
        .maybeSingle();

      if (!adminErr && adminRecord && adminRecord.auth_id === authId) {
        const role = (adminRecord as any).platform_roles;

        // 2. Fetch permissions for the authoritative role
        const permSet = new Set<string>();
        if (adminRecord.role_id) {
          const { data: rolePerms } = await client
            .from("platform_role_permissions")
            .select(`
              platform_permissions (
                code
              )
            `)
            .eq("role_id", adminRecord.role_id);

          if (rolePerms) {
            for (const rp of rolePerms as any[]) {
              const code = rp?.platform_permissions?.code;
              if (typeof code === "string" && code.length > 0) {
                permSet.add(code);
              }
            }
          }
        }

        // Super admin inherently holds all permissions (derived strictly from DB role slug)
        if (role?.slug === "super_admin") {
          permSet.add("*");
        }

        return {
          id: adminRecord.id,
          auth_id: adminRecord.auth_id,
          email: adminRecord.email,
          full_name: adminRecord.full_name,
          phone: adminRecord.phone,
          avatar_url: adminRecord.avatar_url,
          role_id: adminRecord.role_id,
          role: role,
          permissions: Array.from(permSet),
          is_active: Boolean(adminRecord.is_active),
          last_login_at: adminRecord.last_login_at,
          last_login_ip: adminRecord.last_login_ip,
          created_at: adminRecord.created_at,
          updated_at: adminRecord.updated_at,
        };
      }
    } catch (err) {
      console.warn("Exception resolving platform admin:", err);
    }
  }

  return null;
}

/**
 * Express Middleware: Verifies Bearer JWT and confirms active Master Admin identity
 */
export async function verifyMasterAdminToken(
  req: MasterAdminRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      success: false,
      code: "UNAUTHENTICATED",
      error: "Authorization Bearer token is missing or malformed.",
    });
    return;
  }

  const token = authHeader.split(" ")[1]?.trim();
  if (!token) {
    res.status(401).json({
      success: false,
      code: "INVALID_TOKEN",
      error: "Authentication token is missing.",
    });
    return;
  }

  let authUserId: string | null = null;
  let authEmail: string | null = null;

  // Test tokens are strictly disabled outside isolated test mode (NODE_ENV=test + MYZKOOL_ENABLE_TEST_TOKENS=true)
  if (token.startsWith("test-token-")) {
    if (!isIsolatedMasterAdminTestMode()) {
      res.status(401).json({
        success: false,
        code: "INVALID_TOKEN",
        error: "Invalid or unsupported platform authentication token.",
      });
      return;
    }
    const parts = token.replace("test-token-", "").split(":");
    authUserId = parts[0] || null;
    authEmail = parts[1] || null;
  } else if (isSupabaseConfigured || checkIsSupabaseConfigured()) {
    try {
      const supabaseUrl = process.env.VITE_SUPABASE_URL;
      const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
      const authClient = supabaseUrl && supabaseKey
        ? createClient(supabaseUrl, supabaseKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          })
        : supabase;
      const { data, error } = await authClient.auth.getUser(token);
      if (error || !data.user) {
        res.status(401).json({
          success: false,
          code: "EXPIRED_SESSION",
          error: "Platform authentication session has expired or is invalid.",
        });
        return;
      }
      authUserId = data.user.id;
      authEmail = data.user.email || null;
    } catch {
      res.status(401).json({
        success: false,
        code: "AUTH_VERIFICATION_FAILED",
        error: "Failed to verify session token.",
      });
      return;
    }
  } else {
    res.status(503).json({
      success: false,
      code: "AUTH_SERVICE_UNCONFIGURED",
      error: "Platform authentication service is not configured.",
    });
    return;
  }

  if (!authUserId) {
    res.status(401).json({
      success: false,
      code: "UNAUTHORIZED_IDENTITY",
      error: "Could not resolve identity from authorization token.",
    });
    return;
  }

  // Resolve platform administrator record
  const platformAdmin = await resolvePlatformAdminByAuthId(authUserId, token, authEmail);

  if (!platformAdmin) {
    res.status(403).json({
      success: false,
      code: "NOT_PLATFORM_ADMIN",
      error: "Access denied: Account is not registered as a MyZkool Platform Administrator.",
    });
    return;
  }

  if (!platformAdmin.is_active) {
    res.status(403).json({
      success: false,
      code: "ACCOUNT_DEACTIVATED",
      error: "Access denied: Platform Administrator account is suspended or inactive.",
    });
    return;
  }

  // Attach verified platformAdmin and contextual master-scoped client to request object
  req.platformAdmin = platformAdmin;
  req.authToken = token;
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (token && supabaseUrl && supabaseKey) {
    req.supabaseClient = createClient(supabaseUrl, supabaseKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-myzkool-master-scope": "true",
        },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  next();
}

/**
 * Express Middleware: Requires specific platform role(s)
 */
export function requirePlatformRole(allowedRoles: PlatformRoleSlug[]) {
  return (req: MasterAdminRequest, res: Response, next: NextFunction): void => {
    if (!req.platformAdmin) {
      res.status(401).json({
        success: false,
        code: "UNAUTHENTICATED",
        error: "Unauthenticated request.",
      });
      return;
    }

    const currentRole = req.platformAdmin.role?.slug;
    if (!currentRole || !allowedRoles.includes(currentRole)) {
      res.status(403).json({
        success: false,
        code: "ROLE_UNAUTHORIZED",
        error: `Action requires one of the following platform roles: ${allowedRoles.join(", ")}. Current role: '${currentRole || "none"}'.`,
      });
      return;
    }

    next();
  };
}

/**
 * Express Middleware: Requires specific granular platform permission
 */
export function requirePlatformPermission(requiredPermission: string) {
  return (req: MasterAdminRequest, res: Response, next: NextFunction): void => {
    if (!req.platformAdmin) {
      res.status(401).json({
        success: false,
        code: "UNAUTHENTICATED",
        error: "Unauthenticated request.",
      });
      return;
    }

    const userPerms = req.platformAdmin.permissions || [];
    const [reqModule] = requiredPermission.split(".");

    const hasPermission =
      userPerms.includes("*") ||
      userPerms.includes(requiredPermission) ||
      userPerms.includes(`${reqModule}.*`);

    if (!hasPermission) {
      res.status(403).json({
        success: false,
        code: "INSUFFICIENT_PERMISSIONS",
        error: `Access denied: Missing required permission '${requiredPermission}'.`,
      });
      return;
    }

    next();
  };
}

