/**
 * Authenticated Frontend API Client for /api/website/* and Public /api/public/website/*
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
      // Unauthenticated requests will be rejected cleanly by backend middleware
    }
  }
  return headers;
}

async function parseApiResponse<T>(res: Response): Promise<T> {
  const contentType = res.headers.get("content-type") || "";
  const payload = contentType.includes("application/json")
    ? await res.json().catch(() => ({}))
    : {};
  if (!res.ok || payload?.success === false) {
    const err = new Error(
      payload?.error ||
        payload?.message ||
        (!contentType.includes("application/json")
          ? `API endpoint unavailable (${res.status}). Ensure backend server is running.`
          : `Request failed (${res.status})`)
    ) as Error & {
      status?: number;
      details?: unknown;
    };
    err.status = res.status;
    err.details = payload;
    throw err;
  }
  return (payload.data !== undefined ? payload.data : payload) as T;
}

export async function websiteApiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/website${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return parseApiResponse<T>(res);
}

export async function publicWebsiteApiRequest<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const res = await fetch(`/api/public/website${path}`, {
    method: options.method || "GET",
    headers: { "Content-Type": "application/json" },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return parseApiResponse<T>(res);
}

export async function fileToBase64DataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsDataURL(file);
  });
}
