import { isReservedSubdomain } from "../constants/subdomains";

/**
 * Resolves a tenant school subdomain from a browser hostname.
 * Pure, dependency-free helper safe for critical-path routing.
 */
export function getSubdomainFromHost(hostname: string): string | null {
  if (!hostname) return null;

  const host = hostname.toLowerCase().split(":")[0].trim();
  if (!host || host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") {
    return null;
  }

  const envBaseDomain =
    typeof import.meta !== "undefined" && import.meta.env?.VITE_PUBLIC_DOMAIN
      ? import.meta.env.VITE_PUBLIC_DOMAIN.toLowerCase().split(":")[0].trim()
      : null;

  if (envBaseDomain) {
    if (host === envBaseDomain) return null;
    if (host.endsWith("." + envBaseDomain)) {
      const prefix = host.slice(0, -(envBaseDomain.length + 1));
      const candidate = prefix.split(".")[0];
      if (candidate && !isReservedSubdomain(candidate)) {
        return candidate;
      }
      return null;
    }
  }

  const multiLevelPlatforms = [
    "vercel.app",
    "netlify.app",
    "pages.dev",
    "onrender.com",
    "github.io",
    "up.railway.app",
  ];

  for (const platform of multiLevelPlatforms) {
    if (host.endsWith("." + platform)) {
      const platformParts = platform.split(".");
      const hostParts = host.split(".");
      if (hostParts.length <= platformParts.length + 1) {
        return null;
      }
      const candidate = hostParts[0];
      if (candidate && !isReservedSubdomain(candidate)) {
        return candidate;
      }
      return null;
    }
  }

  if (
    host.endsWith(".run.app") ||
    host.endsWith(".aistudio.dev") ||
    host.endsWith(".web.app") ||
    host.endsWith(".firebaseapp.com")
  ) {
    return null;
  }

  const parts = host.split(".");
  const twoLevelCcTlds = ["co.in", "org.in", "ac.in", "net.in", "edu.in", "gov.in"];
  const lastTwo = parts.slice(-2).join(".");
  if (twoLevelCcTlds.includes(lastTwo)) {
    if (parts.length <= 3) return null;
    const candidate = parts[0];
    if (candidate && !isReservedSubdomain(candidate)) {
      return candidate;
    }
    return null;
  }

  if (parts.length <= 2) {
    return null;
  }

  const candidate = parts[0];
  if (candidate && !isReservedSubdomain(candidate)) {
    return candidate;
  }

  return null;
}
