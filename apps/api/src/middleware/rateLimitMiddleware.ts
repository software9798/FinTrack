import type { NextFunction, Request, Response } from 'express';
import { TooManyRequestsError } from '../utils/appError';

interface RateLimitBucket {
  timestamps: number[];
}

export interface RateLimitOptions {
  name: string;
  windowMs: number;
  maxRequests: number;
  keyGenerator?: (req: Request) => string;
  message?: string;
}

const MAX_BUCKETS_PER_STORE = 5000;
const stores = new Map<string, Map<string, RateLimitBucket>>();

function getStore(name: string): Map<string, RateLimitBucket> {
  let store = stores.get(name);
  if (!store) {
    store = new Map();
    stores.set(name, store);
  }
  return store;
}

function pruneExpiredBuckets(store: Map<string, RateLimitBucket>, windowStart: number): void {
  if (store.size < MAX_BUCKETS_PER_STORE) return;
  for (const [k, bucket] of store.entries()) {
    const active = bucket.timestamps.filter((ts) => ts > windowStart);
    if (active.length === 0) {
      store.delete(k);
    } else {
      bucket.timestamps = active;
    }
  }
}

/**
 * Clears in-memory sliding-window rate limit stores (used in automated test suites).
 */
export function resetRateLimitersForTesting(): void {
  for (const store of stores.values()) {
    store.clear();
  }
}

/**
 * Extracts a normalized client identifier for rate limiting.
 */
export function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/**
 * Sliding-window rate limiter middleware emitting standard rate-limit headers and 429 responses.
 * Bounded in-memory pruning prevents unbounded heap growth on Render Free (512 MB RAM).
 */
export function createRateLimiter(options: RateLimitOptions) {
  const store = getStore(options.name);

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const windowStart = now - options.windowMs;
    pruneExpiredBuckets(store, windowStart);

    const key = options.keyGenerator ? options.keyGenerator(req) : getClientIp(req);

    const bucket = store.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > windowStart);

    if (bucket.timestamps.length >= options.maxRequests) {
      const oldestInWindow = bucket.timestamps[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', '0');
      next(
        new TooManyRequestsError(
          options.message ?? 'Too many authentication attempts. Please try again shortly.',
          { retryAfterSeconds }
        )
      );
      return;
    }

    bucket.timestamps.push(now);
    store.set(key, bucket);

    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - bucket.timestamps.length)));
    next();
  };
}

export const authRateLimiter = createRateLimiter({
  name: 'auth',
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 10,
  keyGenerator: (req) => {
    const ip = getClientIp(req);
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return email ? `${ip}:${email}` : ip;
  },
  message: 'Too many authentication requests from this client. Please wait and retry.',
});

export const passwordRecoveryRateLimiter = createRateLimiter({
  name: 'password-recovery',
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  keyGenerator: (req) => {
    const ip = getClientIp(req);
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return email ? `${ip}:${email}` : ip;
  },
  message: 'Too many password recovery or verification requests. Please wait before retrying.',
});

export const invitationRateLimiter = createRateLimiter({
  name: 'invitations',
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  keyGenerator: (req) => `${getClientIp(req)}:${req.authUser?.id.toString() ?? 'anon'}`,
  message: 'Too many invitation requests. Please try again later.',
});

export const aiRateLimiter = createRateLimiter({
  name: 'ai-intelligence',
  windowMs: 5 * 60 * 1000,
  maxRequests: 60,
  keyGenerator: (req) => `${getClientIp(req)}:${req.authUser?.id.toString() ?? 'gateway'}`,
  message: 'Too many AI Finance requests in a short period. Please pause a moment and try again.',
});

export const documentUploadRateLimiter = createRateLimiter({
  name: 'document-upload',
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 25,
  keyGenerator: (req) => `${getClientIp(req)}:${req.authUser?.id.toString() ?? 'workspace'}`,
  message: 'Too many document uploads in a short period. Please wait before uploading more files.',
});
