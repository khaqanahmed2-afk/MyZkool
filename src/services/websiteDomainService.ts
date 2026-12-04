/**
 * Website Domain & DNS Verification Service
 * Provides real DNS TXT/CNAME inspection using Node's dns/promises module
 * and optional Vercel Domains API registration/verification when VERCEL_API_TOKEN
 * and VERCEL_PROJECT_ID are configured on the backend. Never simulates DNS success.
 */

import dns from "dns/promises";
import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as defaultSupabase } from "../lib/supabase";
import { RESERVED_SUBDOMAINS } from "./schoolService";
import type {
  WebsiteDnsRecordInstruction,
  WebsiteDomainVerificationResult,
} from "../types/website";

const DEFAULT_CNAME_TARGET = process.env.WEBSITE_CNAME_TARGET || "cname.vercel-dns.com";

export function normalizeCustomDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
  return cleaned || null;
}

export function isValidCustomDomainFormat(domain: string): boolean {
  if (!domain || domain.length > 253) return false;
  if (
    domain.includes("myzkool.") ||
    domain.endsWith(".vercel.app") ||
    domain === "localhost"
  ) {
    return false;
  }
  return /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(domain);
}

export function buildDomainDnsInstructions(
  domain: string,
  verificationToken: string
): WebsiteDnsRecordInstruction[] {
  const parts = domain.split(".");
  const isApex = parts.length <= 2;
  const hostPrefix = isApex ? "@" : parts[0];

  return [
    {
      type: isApex ? "A" : "CNAME",
      host: hostPrefix,
      value: isApex ? "76.76.21.21" : DEFAULT_CNAME_TARGET,
      purpose: isApex
        ? "Point your root domain directly to MyZkool edge routing"
        : `Point ${domain} to MyZkool SSL routing`,
    },
    {
      type: "TXT",
      host: `_myzkool-verify${isApex ? "" : `.${parts[0]}`}`,
      value: verificationToken,
      purpose: "Verify school ownership of this custom domain",
    },
  ];
}

export async function saveSchoolCustomDomain(params: {
  schoolId: string;
  customDomain: string | null;
  client?: SupabaseClient;
}): Promise<{
  success: boolean;
  customDomain: string | null;
  status: string;
  verificationToken: string | null;
  instructions: WebsiteDnsRecordInstruction[];
  error?: string;
  statusCode?: number;
}> {
  const client = params.client || defaultSupabase;
  const normalized = normalizeCustomDomain(params.customDomain);

  if (!normalized) {
    const { error } = await client
      .from("school_websites")
      .update({
        custom_domain: null,
        custom_domain_status: "unconfigured",
        custom_domain_verification_token: null,
        custom_domain_verified_at: null,
        custom_domain_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("school_id", params.schoolId);

    if (error) {
      return {
        success: false,
        customDomain: null,
        status: "unconfigured",
        verificationToken: null,
        instructions: [],
        error: error.message,
        statusCode: 500,
      };
    }

    return {
      success: true,
      customDomain: null,
      status: "unconfigured",
      verificationToken: null,
      instructions: [],
    };
  }

  if (!isValidCustomDomainFormat(normalized)) {
    return {
      success: false,
      customDomain: normalized,
      status: "failed",
      verificationToken: null,
      instructions: [],
      error: "Please enter a valid school domain such as www.greenwoodschool.in (platform domains cannot be claimed).",
      statusCode: 400,
    };
  }

  // Prevent duplicate domain claims across schools
  const { data: existingClaim } = await client
    .from("school_websites")
    .select("school_id")
    .ilike("custom_domain", normalized)
    .neq("school_id", params.schoolId)
    .maybeSingle();

  if (existingClaim) {
    return {
      success: false,
      customDomain: normalized,
      status: "failed",
      verificationToken: null,
      instructions: [],
      error: "This custom domain is already linked to another school.",
      statusCode: 409,
    };
  }

  const verificationToken = `myzkool-verify=${crypto.randomBytes(12).toString("hex")}`;
  const instructions = buildDomainDnsInstructions(normalized, verificationToken);

  // Best-effort Vercel registration if configured
  let vercelNote: string | null = null;
  if (process.env.VERCEL_API_TOKEN && process.env.VERCEL_PROJECT_ID) {
    try {
      const teamQuery = process.env.VERCEL_TEAM_ID
        ? `?teamId=${encodeURIComponent(process.env.VERCEL_TEAM_ID)}`
        : "";
      const vRes = await fetch(
        `https://api.vercel.com/v10/projects/${encodeURIComponent(process.env.VERCEL_PROJECT_ID)}/domains${teamQuery}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.VERCEL_API_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ name: normalized }),
        }
      );
      if (!vRes.ok) {
        const body = await vRes.json().catch(() => ({}));
        vercelNote = (body as any)?.error?.message || `Vercel registration returned HTTP ${vRes.status}`;
      }
    } catch (err: any) {
      vercelNote = err?.message || "Vercel API request failed";
    }
  }

  const { error } = await client
    .from("school_websites")
    .update({
      custom_domain: normalized,
      custom_domain_status: "pending_verification",
      custom_domain_verification_token: verificationToken,
      custom_domain_verified_at: null,
      custom_domain_error: vercelNote,
      updated_at: new Date().toISOString(),
    })
    .eq("school_id", params.schoolId);

  if (error) {
    return {
      success: false,
      customDomain: normalized,
      status: "failed",
      verificationToken,
      instructions,
      error: error.message,
      statusCode: 500,
    };
  }

  return {
    success: true,
    customDomain: normalized,
    status: "pending_verification",
    verificationToken,
    instructions,
  };
}

export async function verifySchoolCustomDomain(params: {
  schoolId: string;
  client?: SupabaseClient;
}): Promise<WebsiteDomainVerificationResult> {
  const client = params.client || defaultSupabase;
  const checkedAt = new Date().toISOString();

  const { data: site } = await client
    .from("school_websites")
    .select("custom_domain, custom_domain_status, custom_domain_verification_token")
    .eq("school_id", params.schoolId)
    .maybeSingle();

  const domain = normalizeCustomDomain(site?.custom_domain);
  const token = site?.custom_domain_verification_token || "";

  if (!domain) {
    return {
      domain: "",
      status: "unconfigured",
      cnameVerified: false,
      txtVerified: false,
      sslStatus: "not_configured",
      vercelConfigured: Boolean(process.env.VERCEL_API_TOKEN && process.env.VERCEL_PROJECT_ID),
      message: "No custom domain is configured yet.",
      instructions: [],
      checkedAt,
    };
  }

  const instructions = buildDomainDnsInstructions(domain, token || "myzkool-verify-token");
  let cnameVerified = false;
  let txtVerified = false;
  const dnsErrors: string[] = [];

  try {
    const cnames = await dns.resolveCname(domain);
    cnameVerified = cnames.some(
      (c) =>
        c.toLowerCase().includes("vercel") ||
        c.toLowerCase().includes("myzkool") ||
        c.toLowerCase() === DEFAULT_CNAME_TARGET.toLowerCase()
    );
    if (!cnameVerified) {
      dnsErrors.push(`CNAME currently resolves to ${cnames.join(", ")}, expected ${DEFAULT_CNAME_TARGET}.`);
    }
  } catch {
    // Root domains may use A record 76.76.21.21 instead of CNAME
    try {
      const ips = await dns.resolve4(domain);
      if (ips.includes("76.76.21.21")) {
        cnameVerified = true;
      } else {
        dnsErrors.push(`A record resolves to ${ips.join(", ")}, expected 76.76.21.21 or CNAME ${DEFAULT_CNAME_TARGET}.`);
      }
    } catch {
      dnsErrors.push(`No matching CNAME (${DEFAULT_CNAME_TARGET}) or A record found for ${domain}.`);
    }
  }

  if (token) {
    try {
      const txtHost = `_myzkool-verify.${domain.replace(/^www\./, "")}`;
      const [rootTxt, prefixTxt] = await Promise.allSettled([
        dns.resolveTxt(txtHost),
        dns.resolveTxt(`_myzkool-verify.${domain}`),
      ]);
      const allRecords = [
        ...(rootTxt.status === "fulfilled" ? rootTxt.value : []),
        ...(prefixTxt.status === "fulfilled" ? prefixTxt.value : []),
      ].map((chunks) => chunks.join(""));

      txtVerified = allRecords.some((r) => r.includes(token));
      if (!txtVerified) {
        dnsErrors.push(`Verification TXT record not yet detected at ${txtHost}.`);
      }
    } catch {
      dnsErrors.push("TXT verification record lookup returned NXDOMAIN / pending propagation.");
    }
  }

  const vercelConfigured = Boolean(process.env.VERCEL_API_TOKEN && process.env.VERCEL_PROJECT_ID);
  let vercelDomainState: string | null = null;
  let vercelVerified = false;

  if (vercelConfigured) {
    try {
      const teamQuery = process.env.VERCEL_TEAM_ID
        ? `?teamId=${encodeURIComponent(process.env.VERCEL_TEAM_ID)}`
        : "";
      const vRes = await fetch(
        `https://api.vercel.com/v9/projects/${encodeURIComponent(process.env.VERCEL_PROJECT_ID!)}/domains/${encodeURIComponent(domain)}${teamQuery}`,
        {
          headers: {
            Authorization: `Bearer ${process.env.VERCEL_API_TOKEN}`,
          },
        }
      );
      if (vRes.ok) {
        const vJson = (await vRes.json()) as any;
        vercelVerified = Boolean(vJson?.verified);
        vercelDomainState = vercelVerified ? "verified" : "pending_configuration";
      } else {
        vercelDomainState = `http_${vRes.status}`;
      }
    } catch {
      vercelDomainState = "unreachable";
    }
  }

  const fullyVerified = cnameVerified && (txtVerified || vercelVerified);
  const newStatus: "verified" | "pending_verification" = fullyVerified
    ? "verified"
    : "pending_verification";
  const sslStatus: WebsiteDomainVerificationResult["sslStatus"] = fullyVerified
    ? vercelConfigured
      ? "active"
      : "pending"
    : "requires_dns";

  const message = fullyVerified
    ? vercelConfigured
      ? "Domain DNS records verified and SSL routing is active."
      : "DNS records verified! Connect VERCEL_API_TOKEN & VERCEL_PROJECT_ID in deployment settings to automate edge SSL provisioning."
    : dnsErrors[0] || "DNS propagation is still pending. Ensure the CNAME and TXT records are saved at your registrar.";

  await client
    .from("school_websites")
    .update({
      custom_domain_status: newStatus,
      custom_domain_verified_at: fullyVerified ? checkedAt : null,
      custom_domain_last_checked_at: checkedAt,
      custom_domain_error: fullyVerified ? null : message,
      updated_at: checkedAt,
    })
    .eq("school_id", params.schoolId);

  return {
    domain,
    status: newStatus,
    cnameVerified,
    txtVerified,
    sslStatus,
    vercelConfigured,
    vercelDomainState,
    message,
    instructions,
    checkedAt,
  };
}
