/**
 * Permission Middleware
 * Checks permission keys, not role names, adhering to SPEC 4.4 matrix
 */

import type { Request, Response, NextFunction } from 'express';
import {
  filterValidPermissions,
  normalizePermissionRole,
  resolveEffectivePermissions,
} from '../../packages/shared/src/permissions';

/**
 * Resolves effective permissions for a request canonically from role + extra permissions.
 * Merges ROLE_DEFAULT_PERMISSIONS[role] with valid extraPermissions and honors explicit restrictions.
 * Never discards default role permissions when extraPermissions are present.
 */
export function getRequestPermissions(req: Request): string[] {
  const rawRole = ((req as any).userRole || (req as any).user?.role) as string | undefined;
  const role = normalizePermissionRole(rawRole);

  // If no role was attached (e.g. isolated unit tests mocking req.userPermissions directly),
  // validate explicit permissions against known tenant permission keys; otherwise fail closed.
  if (!rawRole) {
    if (Array.isArray((req as any).userPermissions)) {
      return filterValidPermissions((req as any).userPermissions);
    }
    return [];
  }

  // Unknown/unrecognized roles must always fail closed
  if (!role) {
    return [];
  }

  // If middleware already resolved canonical effective permissions (including explicit restrictions),
  // return the sanitized resolved set directly without re-seeding role defaults that would restore removals.
  if ((req as any).resolvedUserPermissions === true && Array.isArray((req as any).userPermissions)) {
    return filterValidPermissions((req as any).userPermissions);
  }

  const extraFromUser = Array.isArray((req as any).user?.extra_permissions)
    ? ((req as any).user.extra_permissions as string[])
    : [];
  if (extraFromUser.length > 0) {
    return resolveEffectivePermissions(role, extraFromUser);
  }

  const extraFromReq = Array.isArray((req as any).userPermissions)
    ? ((req as any).userPermissions as string[])
    : [];
  return resolveEffectivePermissions(role, extraFromReq);
}

/**
 * Middleware to check if user has a specific permission
 * Usage: requirePermission('students.write')
 */
export function requirePermission(permission: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawRole = ((req as any).userRole || (req as any).user?.role) as string | undefined;
      const role = normalizePermissionRole(rawRole);

      // Owner always has all permissions
      if (role === 'owner') {
        return next();
      }

      const permissions = getRequestPermissions(req);
      const isGranted = permissions.includes(permission);

      if (!isGranted) {
        return res.status(403).json({
          code: 'FORBIDDEN',
          message: `Permission required: ${permission}`,
          details: { required: permission },
        });
      }

      next();
    } catch {
      return res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Permission check failed',
      });
    }
  };
}

/**
 * Middleware to check if user has any of the given permissions
 */
export function requireAnyPermission(permissions: string[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const role = normalizePermissionRole((req as any).userRole || (req as any).user?.role);
      if (role === 'owner') {
        return next();
      }

      const effective = new Set(getRequestPermissions(req));
      const hasAny = permissions.some((p) => effective.has(p));

      if (!hasAny) {
        return res.status(403).json({
          code: 'FORBIDDEN',
          message: `One of these permissions required: ${permissions.join(', ')}`,
          details: { requiredAny: permissions },
        });
      }

      next();
    } catch {
      return res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Permission check failed',
      });
    }
  };
}

/**
 * Middleware to check if user has all of the given permissions
 */
export function requireAllPermissions(permissions: string[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const role = normalizePermissionRole((req as any).userRole || (req as any).user?.role);
      if (role === 'owner') {
        return next();
      }

      const effective = new Set(getRequestPermissions(req));
      const hasAll = permissions.every((p) => effective.has(p));

      if (!hasAll) {
        return res.status(403).json({
          code: 'FORBIDDEN',
          message: `All of these permissions required: ${permissions.join(', ')}`,
          details: { requiredAll: permissions },
        });
      }

      next();
    } catch {
      return res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Permission check failed',
      });
    }
  };
}