/**
 * Frontend API client for /api/academics
 * Automatically attaches Supabase session Bearer token and parses structured responses.
 */

import { supabase, isSupabaseConfigured } from "./supabase";

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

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
      // Ignore session read error; API will return 401 if unauthenticated
    }
  }

  return headers;
}

export async function academicsRequest<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/academics${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload?.success === false) {
    throw new Error(payload?.error || payload?.message || `Request failed (${res.status})`);
  }
  return payload.data as T;
}

export async function academicsDownloadBlob(path: string, filename: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/academics${path}`, {
    method: "GET",
    headers,
  });
  if (!res.ok) {
    const errPayload = await res.json().catch(() => ({}));
    throw new Error(errPayload?.error || `Download failed (${res.status})`);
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
