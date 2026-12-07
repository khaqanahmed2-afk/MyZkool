/**
 * Positive Environment Identity & Production Isolation Guard (Stage C5)
 *
 * Shared by migration runners, isolated verification harnesses, fixture seeders,
 * cleanup scripts, and DB integration suites to ensure zero operations can ever
 * touch production Supabase (`nzphjfsgtkbvfrevduek`) or `myzkool.in`.
 */

export const KNOWN_PRODUCTION_PROJECT_REFS = new Set<string>([
  "nzphjfsgtkbvfrevduek",
]);

export const KNOWN_PRODUCTION_HOSTS = new Set<string>([
  "nzphjfsgtkbvfrevduek.supabase.co",
  "db.nzphjfsgtkbvfrevduek.supabase.co",
  "myzkool.in",
  "www.myzkool.in",
]);

export interface IsolatedTargetValidationInput {
  targetUrl?: string;
  anonKey?: string;
  serviceRoleKey?: string;
  allowedStagingRef?: string;
  confirmed?: boolean;
  operationName?: string;
  requireRazorpayTestMode?: boolean;
}

export type IsolatedTargetResult =
  | {
      ok: true;
      targetType: "local-supabase" | "staging-supabase";
      host: string;
      projectRef: string | null;
      url: string;
    }
  | {
      ok: false;
      reason: string;
    };

export function validateIsolatedTarget(
  input: IsolatedTargetValidationInput
): IsolatedTargetResult {
  const op = input.operationName || "Database verification";
  const targetUrl = input.targetUrl?.trim();
  const anonKey = input.anonKey?.trim();
  const serviceKey = input.serviceRoleKey?.trim();
  const allowedStagingRef = input.allowedStagingRef?.trim().toLowerCase();
  const confirmed = Boolean(input.confirmed);

  if (!targetUrl || !anonKey || !serviceKey || !confirmed) {
    return {
      ok: false,
      reason:
        `[BLOCKED] ${op} requires MYZKOOL_ISOLATED_SUPABASE_URL, ` +
        "MYZKOOL_ISOLATED_SUPABASE_ANON_KEY, MYZKOOL_ISOLATED_SUPABASE_SERVICE_ROLE_KEY, " +
        "and MYZKOOL_ISOLATED_ENV_CONFIRMED=true. Skipping live DB execution.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return {
      ok: false,
      reason: `[BLOCKED] Target URL for ${op} is not a valid URL.`,
    };
  }

  const host = parsed.hostname.toLowerCase();
  const lowerUrl = targetUrl.toLowerCase();

  for (const prodRef of KNOWN_PRODUCTION_PROJECT_REFS) {
    if (host.includes(prodRef) || lowerUrl.includes(prodRef)) {
      throw new Error(
        `SAFETY ABORT: ${op} target URL references protected production Supabase project '${prodRef}'.`
      );
    }
  }

  if (KNOWN_PRODUCTION_HOSTS.has(host)) {
    throw new Error(
      `SAFETY ABORT: ${op} host '${host}' is a protected production endpoint.`
    );
  }

  if (
    allowedStagingRef &&
    KNOWN_PRODUCTION_PROJECT_REFS.has(allowedStagingRef)
  ) {
    throw new Error(
      `SAFETY ABORT: MYZKOOL_ALLOWED_STAGING_PROJECT_REF cannot specify protected production project '${allowedStagingRef}'.`
    );
  }

  const prodEnvUrl = process.env.VITE_SUPABASE_URL?.trim();
  if (
    prodEnvUrl &&
    prodEnvUrl === targetUrl &&
    !allowedStagingRef
  ) {
    throw new Error(
      `SAFETY ABORT: ${op} target matches configured VITE_SUPABASE_URL without explicit MYZKOOL_ALLOWED_STAGING_PROJECT_REF.`
    );
  }

  if (input.requireRazorpayTestMode) {
    const rzpKey = (process.env.RAZORPAY_KEY_ID || process.env.VITE_RAZORPAY_KEY_ID || "").trim();
    if (rzpKey && rzpKey.startsWith("rzp_live_")) {
      throw new Error(
        `SAFETY ABORT: ${op} detected live Razorpay key ('rzp_live_*'). Only Test Mode ('rzp_test_*') is permitted.`
      );
    }
  }

  const isLocal =
    host === "127.0.0.1" ||
    host === "localhost" ||
    host === "::1" ||
    host === "host.docker.internal";

  if (isLocal) {
    return {
      ok: true,
      targetType: "local-supabase",
      host,
      projectRef: null,
      url: targetUrl,
    };
  }

  if (!allowedStagingRef) {
    return {
      ok: false,
      reason:
        `[BLOCKED] Non-local target for ${op} requires explicit MYZKOOL_ALLOWED_STAGING_PROJECT_REF matching the staging host.`,
    };
  }

  if (
    host !== `${allowedStagingRef}.supabase.co` &&
    !host.startsWith(`${allowedStagingRef}.`)
  ) {
    throw new Error(
      `SAFETY ABORT: Target host '${host}' does not match MYZKOOL_ALLOWED_STAGING_PROJECT_REF='${allowedStagingRef}'.`
    );
  }

  return {
    ok: true,
    targetType: "staging-supabase",
    host,
    projectRef: allowedStagingRef,
    url: targetUrl,
  };
}
