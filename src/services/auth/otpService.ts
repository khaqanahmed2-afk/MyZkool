/**
 * OTP Service
 * Source of Truth: docs/SPEC.md Section 4.3 & 8.3
 */

import crypto from 'crypto';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { getSmsAdapter } from './smsAdapter';
import { AUTH_LIMITS } from '../../constants';

export interface OtpRecord {
  id: string;
  mobile: string;
  purpose: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
  verified_at: string | null;
  created_at: string;
  ip?: string;
}

// In-memory store for unit test resilience and offline fallback when Supabase is unconfigured
const memoryOtpStore: Map<string, OtpRecord> = new Map();
const ipRateLimitStore: Map<string, number[]> = new Map();
const mobileRateLimitStore: Map<string, number[]> = new Map();

const IP_WINDOW_MS = 15 * 60 * 1000;
const IP_MAX_OTP_REQUESTS = 10;
const MOBILE_WINDOW_MS = 15 * 60 * 1000;
const MOBILE_MAX_OTP_REQUESTS = 5;

export function normalizeClientIp(rawIp?: string | null): string | null {
  if (!rawIp || typeof rawIp !== 'string') return null;
  const firstHop = rawIp.split(',')[0]?.trim() || '';
  const cleaned = firstHop.replace(/^::ffff:/i, '');
  // Validate basic IPv4 or IPv6 format so Postgres INET cast never fails on untrusted headers
  const isIpv4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(cleaned);
  const isIpv6 = /^[0-9a-fA-F:]{2,45}$/.test(cleaned) && cleaned.includes(':');
  return isIpv4 || isIpv6 ? cleaned : null;
}

function getOtpSalt(): string {
  const explicitSalt = process.env.OTP_SALT?.trim();
  if (explicitSalt) {
    return explicitSalt;
  }

  const masterKey = process.env.APP_MASTER_KEY?.trim();
  if (masterKey) {
    // Domain-separated key derivation so OTP hashing never shares raw APP_MASTER_KEY directly
    return crypto
      .createHmac('sha256', Buffer.from(masterKey, 'utf8'))
      .update('myzkool-otp-domain-v1')
      .digest('hex');
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'FATAL SECURITY ERROR: OTP_SALT or APP_MASTER_KEY must be configured in production.'
    );
  }

  return 'myzkool-dev-otp-salt-nonprod';
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Creates SHA-256 HMAC/hash of (mobile + purpose + code) using server salt
 */
export function hashOtpCode(mobile: string, purpose: string, code: string): string {
  const salt = getOtpSalt();
  return crypto
    .createHmac('sha256', salt)
    .update(`${mobile}:${purpose}:${code}`)
    .digest('hex');
}

/**
 * Generates a cryptographically random 6-digit OTP code
 */
export function generateOtpCode(): string {
  const num = crypto.randomInt(100000, 1000000);
  return num.toString();
}

/**
 * Sends an OTP with rate limiting and resend throttle
 */
export async function sendOtp(
  mobile: string,
  purpose: string,
  ip?: string
): Promise<{ success: boolean; id: string; message: string; codeForTest?: string }> {
  const now = Date.now();
  const normalizedIp = normalizeClientIp(ip);

  // 0. Per-IP abuse throttling (defense-in-depth alongside distributed PostgreSQL create_otp_request limits)
  if (normalizedIp) {
    const recent = (ipRateLimitStore.get(normalizedIp) || []).filter((ts) => now - ts < IP_WINDOW_MS);
    if (recent.length >= IP_MAX_OTP_REQUESTS) {
      throw {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many OTP requests from this network. Please try again later.',
      };
    }
    recent.push(now);
    ipRateLimitStore.set(normalizedIp, recent);
  }

  // 0b. Per-mobile burst protection (mitigates distributed multi-IP / serverless cold-start abuse)
  const mobileKey = mobile.trim();
  const recentMobile = (mobileRateLimitStore.get(mobileKey) || []).filter((ts) => now - ts < MOBILE_WINDOW_MS);
  if (recentMobile.length >= MOBILE_MAX_OTP_REQUESTS) {
    throw {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many OTP requests for this mobile number. Please try again later.',
    };
  }

  // 1. Resend throttle check (60 seconds)
  const existing = Array.from(memoryOtpStore.values())
    .filter((r) => r.mobile === mobile && r.purpose === purpose && !r.verified_at)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];

  if (existing) {
    const elapsed = now - new Date(existing.created_at).getTime();
    if (elapsed < AUTH_LIMITS.OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((AUTH_LIMITS.OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
      throw {
        code: 'RESEND_THROTTLED',
        message: `Please wait ${waitSec} seconds before requesting a new OTP.`,
      };
    }
  }

  // 2. Generate code and hash
  const code = generateOtpCode();
  const codeHash = hashOtpCode(mobile, purpose, code);
  const expiresAt = new Date(now + AUTH_LIMITS.OTP_EXPIRY_MS).toISOString();
  const id = crypto.randomUUID();

  // If Supabase is connected, persist via privileged SECURITY DEFINER RPC (enforces distributed limits in Postgres)
  if (isSupabaseConfigured) {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('create_otp_request', {
      p_id: id,
      p_mobile: mobile,
      p_purpose: purpose,
      p_code_hash: codeHash,
      p_expires_at: expiresAt,
      p_ip: normalizedIp,
    });
    if (rpcErr) {
      if (rpcErr.message?.includes('RESEND_THROTTLED')) {
        throw {
          code: 'RESEND_THROTTLED',
          message: 'Please wait before requesting a new OTP.',
        };
      }
      if (rpcErr.message?.includes('RATE_LIMIT_EXCEEDED')) {
        throw {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many OTP requests. Please try again later.',
        };
      }
      throw new Error(`Failed to persist OTP challenge: ${rpcErr.message}`);
    }
    if (rpcData && (rpcData as any).success === false) {
      throw {
        code: (rpcData as any).code || 'OTP_ERROR',
        message: (rpcData as any).message || 'Failed to create OTP challenge.',
      };
    }
  }

  const record: OtpRecord = {
    id,
    mobile,
    purpose,
    code_hash: codeHash,
    attempts: 0,
    expires_at: expiresAt,
    verified_at: null,
    created_at: new Date(now).toISOString(),
    ip: normalizedIp || undefined,
  };

  recentMobile.push(now);
  mobileRateLimitStore.set(mobileKey, recentMobile);
  memoryOtpStore.set(id, record);

  // 3. Dispatch via SMS Adapter
  const adapter = getSmsAdapter();
  await adapter.sendOtp(mobile, code, purpose);

  return {
    success: true,
    id,
    message: 'OTP sent successfully',
    // codeForTest is only provided in non-production test mode for test assertions
    codeForTest: process.env.NODE_ENV === 'test' ? code : undefined,
  };
}

/**
 * Verifies an OTP code
 */
export async function verifyOtp(
  mobile: string,
  purpose: string,
  code: string
): Promise<{ success: boolean; message: string; attemptsRemaining?: number }> {
  const now = Date.now();
  const expectedHash = hashOtpCode(mobile, purpose, code);

  if (isSupabaseConfigured) {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('verify_otp_request', {
      p_mobile: mobile,
      p_purpose: purpose,
      p_code_hash: expectedHash,
    });

    if (rpcErr) {
      throw {
        code: 'OTP_VERIFICATION_ERROR',
        message: 'Failed to verify OTP challenge.',
      };
    }

    const result = rpcData as { success?: boolean; code?: string; message?: string; attempts_remaining?: number } | null;
    if (!result?.success) {
      throw {
        code: result?.code || 'INVALID_OTP',
        message: result?.message || 'OTP verification failed.',
        attemptsRemaining: result?.attempts_remaining,
      };
    }

    return {
      success: true,
      message: result.message || 'OTP verified successfully',
    };
  }

  // Find most recent unverified request (offline/test mode)
  const record = Array.from(memoryOtpStore.values())
    .filter((r) => r.mobile === mobile && r.purpose === purpose && !r.verified_at)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];

  if (!record) {
    throw {
      code: 'OTP_NOT_FOUND',
      message: 'No pending OTP request found. Please request a new OTP.',
    };
  }

  // Check expiration
  if (new Date(record.expires_at).getTime() < now) {
    throw {
      code: 'OTP_EXPIRED',
      message: 'This OTP has expired. Please request a new one.',
    };
  }

  // Check max attempts
  if (record.attempts >= AUTH_LIMITS.OTP_MAX_ATTEMPTS) {
    throw {
      code: 'MAX_ATTEMPTS_EXCEEDED',
      message: 'Maximum verification attempts exceeded. Please request a new OTP.',
    };
  }

  // Increment attempts
  record.attempts += 1;

  // Constant-time hash comparison
  if (!timingSafeHexEqual(record.code_hash, expectedHash)) {
    const remaining = Math.max(0, AUTH_LIMITS.OTP_MAX_ATTEMPTS - record.attempts);
    if (remaining === 0) {
      throw {
        code: 'MAX_ATTEMPTS_EXCEEDED',
        message: 'Maximum verification attempts exceeded. Please request a new OTP.',
      };
    }
    throw {
      code: 'INVALID_OTP',
      message: `Invalid OTP code. ${remaining} attempts remaining.`,
      attemptsRemaining: remaining,
    };
  }

  // Mark verified (single-use replay protection)
  record.verified_at = new Date(now).toISOString();

  return {
    success: true,
    message: 'OTP verified successfully',
  };
}
