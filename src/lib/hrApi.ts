/**
 * Frontend API Client for /api/hr
 * Attaches active school ID (`x-school-id`) and Supabase Bearer token automatically.
 */

import { supabase, isSupabaseConfigured } from "./supabase";

export async function getHrAuthHeaders(isJson = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (isJson) {
    headers["Content-Type"] = "application/json";
  }

  if (typeof localStorage !== "undefined") {
    const activeSchoolId = localStorage.getItem("myzkool_active_school_id");
    if (activeSchoolId) {
      headers["x-school-id"] = activeSchoolId;
    }
  }

  if (isSupabaseConfigured) {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Let API respond 401 cleanly
    }
  }

  return headers;
}

export async function hrRequest<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const headers = await getHrAuthHeaders(true);
  const res = await fetch(`/api/hr${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload?.success === false) {
    throw new Error(payload?.error || payload?.message || `HR API request failed (${res.status})`);
  }
  return payload.data as T;
}

export async function hrDownloadBlob(path: string, filename: string): Promise<void> {
  const headers = await getHrAuthHeaders(false);
  const res = await fetch(`/api/hr${path}`, {
    method: "GET",
    headers,
  });
  if (!res.ok) {
    const errPayload = await res.json().catch(() => ({}));
    throw new Error(errPayload?.error || errPayload?.message || `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
