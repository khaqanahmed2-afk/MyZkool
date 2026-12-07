import { Router, Response } from "express";
import {
  verifyMasterAdminToken,
  getAuthenticatedSupabaseClient,
  MasterAdminRequest,
} from "../../middleware/masterAdminAuth";
import { logPlatformAction } from "../../services/masterAdminAuditService";
import { isSupabaseConfigured, checkIsSupabaseConfigured } from "../../lib/supabase";

export const masterAdminAuthRouter = Router();

/**
 * GET /api/master-admin/auth/me
 * Returns authenticated platform admin profile & permissions
 */
masterAdminAuthRouter.get(
  "/me",
  verifyMasterAdminToken,
  async (req: MasterAdminRequest, res: Response) => {
    res.json({
      success: true,
      data: req.platformAdmin,
    });
  }
);

/**
 * POST /api/master-admin/auth/session
 * Records login event, updates last_login_at, and verifies platform admin status
 */
masterAdminAuthRouter.post(
  "/session",
  verifyMasterAdminToken,
  async (req: MasterAdminRequest, res: Response) => {
    const platformAdmin = req.platformAdmin!;
    const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || "127.0.0.1";
    const scopedClient = getAuthenticatedSupabaseClient(req);

    // Update last_login_at with authenticated scoped client
    if ((isSupabaseConfigured || checkIsSupabaseConfigured()) && platformAdmin.id) {
      try {
        await scopedClient
          .from("platform_admins")
          .update({
            last_login_at: new Date().toISOString(),
            last_login_ip: clientIp,
          })
          .eq("id", platformAdmin.id);
      } catch {}
    }

    // Record audit log
    await logPlatformAction({
      adminId: platformAdmin.id,
      adminEmail: platformAdmin.email,
      action: "admin.login",
      resourceType: "platform_admins",
      resourceId: platformAdmin.id,
      ipAddress: clientIp,
      userAgent: req.headers["user-agent"] || "unknown",
      details: { role: platformAdmin.role?.slug },
      client: scopedClient,
    });

    res.json({
      success: true,
      data: platformAdmin,
    });
  }
);

/**
 * POST /api/master-admin/auth/logout
 * Records logout audit event
 */
masterAdminAuthRouter.post(
  "/logout",
  verifyMasterAdminToken,
  async (req: MasterAdminRequest, res: Response) => {
    const admin = req.platformAdmin!;
    const clientIp = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || "127.0.0.1";
    const scopedClient = getAuthenticatedSupabaseClient(req);

    await logPlatformAction({
      adminId: admin.id,
      adminEmail: admin.email,
      action: "admin.logout",
      resourceType: "platform_admins",
      resourceId: admin.id,
      ipAddress: clientIp,
      userAgent: req.headers["user-agent"] || "unknown",
      details: {},
      client: scopedClient,
    });

    res.json({
      success: true,
      message: "Logged out successfully.",
    });
  }
);

