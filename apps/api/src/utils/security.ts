import crypto from 'node:crypto';
import argon2 from 'argon2';
import { BadRequestError } from './appError';

export const SESSION_COOKIE_NAME = 'fintrack_sid';

const ARGON2ID_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456, // 19 MiB (OWASP recommended minimum for Argon2id)
  timeCost: 2,
  parallelism: 1,
} as const;

/**
 * Hashes a user password with Argon2id (OWASP-recommended memory-hard KDF).
 */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2ID_OPTIONS);
}

/**
 * Verifies a plaintext password against a stored Argon2id hash (with legacy scrypt fallback
 * for seamless migration of pre-existing accounts).
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;

  if (storedHash.startsWith('$argon2')) {
    try {
      return await argon2.verify(storedHash, password);
    } catch {
      return false;
    }
  }

  // Legacy scrypt$salt$hex verification fallback
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexKey] = parts;
  const expected = Buffer.from(hexKey, 'hex');
  const actual = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, expected.length, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

/**
 * Generates an opaque cryptographically random session token.
 */
export function generateSessionToken(): string {
  return `ft_${crypto.randomBytes(32).toString('base64url')}`;
}

/**
 * Generates an opaque cryptographically random token with a domain prefix
 * (e.g. `ver_`, `rst_`, `inv_`).
 */
export function generateOpaqueToken(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(24).toString('base64url')}`;
}

/**
 * Produces a SHA-256 hex digest of a session, verification, reset, or invitation token
 * for safe storage in MySQL (raw tokens are never persisted).
 */
export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Parses an HTTP Cookie header into a key-value map.
 */
export function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;

  for (const segment of cookieHeader.split(';')) {
    const idx = segment.indexOf('=');
    if (idx <= 0) continue;
    const key = segment.slice(0, idx).trim();
    const rawVal = segment.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export interface SessionCookieOptions {
  insecureLocalhost?: boolean;
}

/**
 * Builds a hardened HTTP-only session cookie header compatible with HTTPS iframe previews
 * (`HttpOnly; Secure; SameSite=None; Partitioned; Path=/`).
 * Only omits `Secure`/`SameSite=None`/`Partitioned` when `insecureLocalhost: true` is explicitly passed.
 */
export function buildSessionCookie(
  rawToken: string,
  maxAgeSeconds: number,
  options: SessionCookieOptions = {}
): string {
  const safeMaxAge = Math.max(60, Math.floor(maxAgeSeconds));
  if (options.insecureLocalhost === true) {
    return [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
      'Path=/',
      `Max-Age=${safeMaxAge}`,
      'HttpOnly',
      'SameSite=Lax',
    ].join('; ');
  }
  return [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    `Max-Age=${safeMaxAge}`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ].join('; ');
}

/**
 * Builds an expired Set-Cookie header that clears the FinTrack session cookie immediately.
 */
export function buildClearSessionCookie(options: SessionCookieOptions = {}): string {
  if (options.insecureLocalhost === true) {
    return [
      `${SESSION_COOKIE_NAME}=`,
      'Path=/',
      'Max-Age=0',
      'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
      'HttpOnly',
      'SameSite=Lax',
    ].join('; ');
  }
  return [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
  ].join('; ');
}

/**
 * Parses an unsigned positive BIGINT route/query identifier safely.
 */
export function parseBigIntId(raw: unknown, fieldName = 'id'): bigint {
  const str = typeof raw === 'string' ? raw.trim() : String(raw ?? '').trim();
  if (!/^[1-9]\d{0,19}$/.test(str)) {
    throw new BadRequestError(`Invalid ${fieldName}: expected a positive integer identifier.`);
  }
  return BigInt(str);
}

/**
 * Validates receipt/transaction attachment URLs against XSS/path-traversal payloads.
 * Allows https://, http://, or clean /uploads/... relative keys without '..'.
 */
export function isSafeStorageUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return false;
  if (trimmed.includes('..') || trimmed.includes('\\')) return false;

  if (trimmed.startsWith('/uploads/')) {
    return /^\/uploads\/[a-zA-Z0-9/_\-.]+$/.test(trimmed);
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Creates a clean URL-safe workspace slug with random entropy suffix.
 */
export function buildWorkspaceSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'workspace'}-${suffix}`;
}
