/**
 * Browser-Safe Sensitive Identity API Client (Stage F)
 *
 * Strictly zero encryption keys or cryptographic primitives live in frontend code.
 * All Aadhaar encryption, HMAC search hashing, and audited reveal calls execute over
 * authenticated Express endpoints (/api/sensitive/*).
 */

import { supabase, isSupabaseConfigured } from "./supabase";

export interface SealedAadhaarPayload {
  aadhaar_enc: string;
  aadhaar_hash: string;
  aadhaar_last4: string;
}

async function getApiHeaders(schoolId: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-school-id": schoolId,
  };
  if (isSupabaseConfigured) {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Unauthenticated requests are rejected cleanly by backend auth middleware
    }
  }
  return headers;
}

async function callSensitiveApi<T>(
  schoolId: string,
  path: string,
  body: Record<string, unknown>
): Promise<T> {
  const headers = await getApiHeaders(schoolId);
  const res = await fetch(`/api/sensitive${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      payload?.error || payload?.message || `Sensitive identity API failed (${res.status}).`
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = res.status;
    err.code = payload?.code;
    throw err;
  }
  return payload as T;
}

export async function protectAadhaarViaApi(
  schoolId: string,
  aadhaar: string
): Promise<SealedAadhaarPayload> {
  return callSensitiveApi<SealedAadhaarPayload>(schoolId, "/aadhaar/protect", { aadhaar });
}

export async function hashAadhaarViaApi(
  schoolId: string,
  aadhaar: string
): Promise<{ aadhaar_hash: string; aadhaar_last4: string }> {
  return callSensitiveApi<{ aadhaar_hash: string; aadhaar_last4: string }>(
    schoolId,
    "/aadhaar/hash",
    { aadhaar }
  );
}

export async function revealStudentAadhaarViaApi(
  schoolId: string,
  studentId: string,
  reason: string
): Promise<{ aadhaar: string; last4?: string }> {
  return callSensitiveApi<{ aadhaar: string; last4?: string }>(
    schoolId,
    `/students/${encodeURIComponent(studentId)}/reveal-aadhaar`,
    { reason }
  );
}
