import { NextRequest } from 'next/server';

interface RateLimitBucket {
  timestamps: number[];
}

const buckets = new Map<string, RateLimitBucket>();
const MAX_TRACKED_KEYS = 2000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

function getClientKey(
  req: NextRequest,
  scope: string,
  userKey?: string
): string {
  if (userKey && userKey.trim()) {
    return `${scope}:uid:${userKey.trim()}`;
  }
  const forwarded = req.headers.get('x-forwarded-for');
  const firstIp = forwarded?.split(',')[0]?.trim();
  const realIp = req.headers.get('x-real-ip')?.trim();
  const ip = firstIp || realIp || 'local';
  return `${scope}:ip:${ip}`;
}

function pruneOldBuckets(now: number, windowMs: number) {
  if (buckets.size <= MAX_TRACKED_KEYS) return;
  for (const [key, bucket] of buckets) {
    const fresh = bucket.timestamps.filter((t) => now - t < windowMs);
    if (fresh.length === 0) {
      buckets.delete(key);
    } else {
      bucket.timestamps = fresh;
    }
  }
}

/**
 * Lightweight in-memory sliding-window rate limiter supporting both per-IP
 * (pre-auth burst protection) and per-authenticated-user buckets (fair under shared NAT).
 */
export function checkRateLimit(
  req: NextRequest,
  options: {
    scope: string;
    maxRequests: number;
    windowMs: number;
    userKey?: string;
  }
): RateLimitResult {
  const now = Date.now();
  pruneOldBuckets(now, options.windowMs);

  const key = getClientKey(req, options.scope, options.userKey);
  const existing = buckets.get(key);
  const timestamps = (existing?.timestamps ?? []).filter(
    (t) => now - t < options.windowMs
  );

  if (timestamps.length >= options.maxRequests) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((options.windowMs - (now - oldest)) / 1000)
    );
    buckets.set(key, { timestamps });
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  timestamps.push(now);
  buckets.set(key, { timestamps });
  return {
    allowed: true,
    remaining: Math.max(0, options.maxRequests - timestamps.length),
    retryAfterSeconds: 0,
  };
}
