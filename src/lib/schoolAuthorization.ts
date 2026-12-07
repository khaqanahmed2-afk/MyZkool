/**
 * Shared School Authorization & Membership Resolution
 *
 * Enforces strict school-level authorization using ONLY verified school
 * relationships (created_by, active school_members, or profiles.school_id).
 * Platform/Master Admin privileges NEVER leak into school-scoped access.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { School } from "../types/school";

export interface AuthorizedSchoolMembership {
  school: School;
  role: string;
  extraPermissions: string[];
  source: "owner" | "member" | "profile";
}

export interface VerifiedSchoolResolution {
  authorizedSchools: School[];
  allowedSchoolIds: Set<string>;
  membershipsBySchoolId: Map<string, AuthorizedSchoolMembership>;
  profileDefaultSchoolId: string | null;
  profileRole: string | null;
  profileExtraPermissions: string[];
}

export interface RequestedAccessParams {
  membershipsBySchoolId: Map<string, AuthorizedSchoolMembership>;
  allowedSchoolIds: Set<string>;
  authorizedSchools: School[];
  profileDefaultSchoolId: string | null;
  requestedHeaderSchoolId?: string | null;
  requestedBodySchoolId?: string | null;
  requestedQuerySchoolId?: string | null;
  requestedParamSchoolId?: string | null;
}

export type RequestedAccessResult =
  | {
      ok: true;
      schoolId: string;
      school: School;
      role: string;
      extraPermissions: string[];
    }
  | {
      ok: false;
      status: 403;
      code: "NO_SCHOOL_CONTEXT" | "CROSS_TENANT_FORBIDDEN";
      error: string;
    };

function normalizeId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Pure validator that checks all client-supplied school identifiers against the
 * user's verified school memberships and resolves the active school context.
 */
export function resolveRequestedSchoolAccess(params: RequestedAccessParams): RequestedAccessResult {
  const {
    membershipsBySchoolId,
    allowedSchoolIds,
    authorizedSchools,
    profileDefaultSchoolId,
    requestedHeaderSchoolId,
    requestedBodySchoolId,
    requestedQuerySchoolId,
    requestedParamSchoolId,
  } = params;

  if (allowedSchoolIds.size === 0 || authorizedSchools.length === 0) {
    return {
      ok: false,
      status: 403,
      code: "NO_SCHOOL_CONTEXT",
      error: "User does not have an active, authorized school membership.",
    };
  }

  const explicitRequests = [
    { source: "header", value: normalizeId(requestedHeaderSchoolId) },
    { source: "body", value: normalizeId(requestedBodySchoolId) },
    { source: "query", value: normalizeId(requestedQuerySchoolId) },
    { source: "param", value: normalizeId(requestedParamSchoolId) },
  ].filter((entry): entry is { source: string; value: string } => entry.value !== null);

  for (const reqEntry of explicitRequests) {
    if (!allowedSchoolIds.has(reqEntry.value)) {
      return {
        ok: false,
        status: 403,
        code: "CROSS_TENANT_FORBIDDEN",
        error: `Cross-tenant access denied: ${reqEntry.source} school is not authorized for this user.`,
      };
    }
  }

  const distinctRequestedIds = new Set(explicitRequests.map((entry) => entry.value));
  if (distinctRequestedIds.size > 1) {
    return {
      ok: false,
      status: 403,
      code: "CROSS_TENANT_FORBIDDEN",
      error: "Cross-tenant access denied: conflicting school identifiers in request.",
    };
  }

  const requestedSchoolId = explicitRequests[0]?.value ?? null;
  const selectedSchoolId =
    requestedSchoolId ||
    (profileDefaultSchoolId && allowedSchoolIds.has(profileDefaultSchoolId)
      ? profileDefaultSchoolId
      : authorizedSchools[0].id);

  const membership = membershipsBySchoolId.get(selectedSchoolId);
  if (!membership) {
    return {
      ok: false,
      status: 403,
      code: "CROSS_TENANT_FORBIDDEN",
      error: "Cross-tenant access denied: active membership missing for target school.",
    };
  }

  return {
    ok: true,
    schoolId: membership.school.id,
    school: membership.school,
    role: membership.role,
    extraPermissions: membership.extraPermissions,
  };
}

/**
 * Queries ONLY schools where the user is an explicit creator, active member,
 * or profile-linked user. Strictly ignores platform_admins rows.
 */
export async function resolveVerifiedAuthorizedSchools(
  client: SupabaseClient,
  userId: string
): Promise<VerifiedSchoolResolution> {
  const emptyResult: VerifiedSchoolResolution = {
    authorizedSchools: [],
    allowedSchoolIds: new Set(),
    membershipsBySchoolId: new Map(),
    profileDefaultSchoolId: null,
    profileRole: null,
    profileExtraPermissions: [],
  };

  if (!userId) return emptyResult;

  const [ownedRes, memberRes, profileRes] = await Promise.allSettled([
    client.from("schools").select("*").eq("created_by", userId),
    client
      .from("school_members")
      .select("school_id, role, extra_permissions, active")
      .eq("user_id", userId),
    client
      .from("profiles")
      .select("school_id, role, custom_permissions")
      .eq("auth_id", userId)
      .maybeSingle(),
  ]);

  const schoolById = new Map<string, School>();
  const roleBySchoolId = new Map<string, { role: string; extra: string[]; source: "owner" | "member" | "profile" }>();
  const verifiedSchoolIds = new Set<string>();
  const revokedSchoolIds = new Set<string>();

  if (ownedRes.status === "fulfilled" && !ownedRes.value.error && Array.isArray(ownedRes.value.data)) {
    for (const row of ownedRes.value.data as School[]) {
      if (row?.id && row.created_by === userId) {
        verifiedSchoolIds.add(row.id);
        schoolById.set(row.id, row);
        roleBySchoolId.set(row.id, { role: "owner", extra: [], source: "owner" });
      }
    }
  }

  if (memberRes.status === "fulfilled" && !memberRes.value.error && Array.isArray(memberRes.value.data)) {
    for (const row of memberRes.value.data as Array<{
      school_id?: string;
      role?: string;
      extra_permissions?: string[];
      active?: boolean;
    }>) {
      if (!row?.school_id) continue;
      if (row.active === false) {
        // Explicit revocation in school_members must block fallback to profiles.school_id
        revokedSchoolIds.add(row.school_id);
        continue;
      }
      if (row.active === true) {
        verifiedSchoolIds.add(row.school_id);
        if (!roleBySchoolId.has(row.school_id)) {
          roleBySchoolId.set(row.school_id, {
            role: row.role || "admin",
            extra: Array.isArray(row.extra_permissions) ? row.extra_permissions : [],
            source: "member",
          });
        }
      }
    }
  }

  let profileDefaultSchoolId: string | null = null;
  let profileRole: string | null = null;
  let profileExtraPermissions: string[] = [];

  if (profileRes.status === "fulfilled" && !profileRes.value.error && profileRes.value.data) {
    const profile = profileRes.value.data as {
      school_id?: string | null;
      role?: string | null;
      custom_permissions?: string[] | null;
    };
    profileRole = profile.role || null;
    profileExtraPermissions = Array.isArray(profile.custom_permissions)
      ? profile.custom_permissions
      : [];
    if (profile.school_id && !revokedSchoolIds.has(profile.school_id)) {
      profileDefaultSchoolId = profile.school_id;
      verifiedSchoolIds.add(profile.school_id);
      if (!roleBySchoolId.has(profile.school_id)) {
        roleBySchoolId.set(profile.school_id, {
          role: profile.role || "school_admin",
          extra: profileExtraPermissions,
          source: "profile",
        });
      }
    }
  }

  const missingIds = Array.from(verifiedSchoolIds).filter((id) => !schoolById.has(id));
  if (missingIds.length > 0) {
    const { data: fetchedSchools } = await client
      .from("schools")
      .select("*")
      .in("id", missingIds);

    if (Array.isArray(fetchedSchools)) {
      for (const row of fetchedSchools as School[]) {
        if (row?.id && verifiedSchoolIds.has(row.id)) {
          schoolById.set(row.id, row);
        }
      }
    }
  }

  const membershipsBySchoolId = new Map<string, AuthorizedSchoolMembership>();
  const authorizedSchools: School[] = [];

  for (const id of verifiedSchoolIds) {
    const school = schoolById.get(id);
    if (!school) continue;
    const roleMeta = roleBySchoolId.get(id) || {
      role: profileRole || "school_admin",
      extra: profileExtraPermissions,
      source: "profile" as const,
    };
    membershipsBySchoolId.set(id, {
      school,
      role: roleMeta.role,
      extraPermissions: roleMeta.extra,
      source: roleMeta.source,
    });
    authorizedSchools.push(school);
  }

  authorizedSchools.sort((a, b) => (a.name || "").localeCompare(b.name || ""));

  return {
    authorizedSchools,
    allowedSchoolIds: new Set(authorizedSchools.map((s) => s.id)),
    membershipsBySchoolId,
    profileDefaultSchoolId,
    profileRole,
    profileExtraPermissions,
  };
}
