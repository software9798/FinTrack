import type { NextFunction, Request, Response } from 'express';
import { loadServerEnv, normalizeOrigin } from '../config/env';
import { ForbiddenError } from '../utils/appError';
import { parseCookies, SESSION_COOKIE_NAME } from '../utils/security';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function normalizeHost(raw?: string): string | null {
  if (!raw) return null;
  return raw.split(',')[0].trim().toLowerCase();
}

function isOriginAllowed(origin: string, expectedHost: string | null): boolean {
  const normalized = normalizeOrigin(origin);
  if (loadServerEnv().corsAllowedOrigins.includes(normalized)) {
    return true;
  }
  if (!expectedHost) return false;
  try {
    const parsed = new URL(normalized);
    return parsed.host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

/**
 * CSRF guard for cookie-authenticated state-changing requests (POST/PUT/PATCH/DELETE).
 * - Safe methods (GET/HEAD/OPTIONS) are exempt.
 * - Pure Authorization Bearer requests without a session cookie are exempt.
 * - When a session cookie is present on a mutation, requires EITHER:
 *   1. An Origin/Referer matching the server host or explicit CORS allowlist AND
 *      no untrusted cross-site Origin; OR
 *   2. A custom non-simple header (`X-Requested-With`) when Origin is absent (e.g. non-browser API clients).
 * - If an untrusted Origin header IS supplied, ALWAYS rejects with 403 CSRF_VALIDATION_FAILED.
 */
export function csrfProtectionMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const cookies = parseCookies(req.headers.cookie);
  const hasSessionCookie = Boolean(cookies[SESSION_COOKIE_NAME]);
  if (!hasSessionCookie) {
    next();
    return;
  }

  const expectedHost =
    normalizeHost(req.get('x-forwarded-host')) || normalizeHost(req.get('host'));
  const origin = req.get('origin');
  const referer = req.get('referer');
  const requestedWith = req.get('x-requested-with');

  if (origin) {
    if (!isOriginAllowed(origin, expectedHost)) {
      next(
        new ForbiddenError(
          'Cross-site request blocked by CSRF protection policy.',
          'CSRF_VALIDATION_FAILED'
        )
      );
      return;
    }
    next();
    return;
  }

  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (isOriginAllowed(refOrigin, expectedHost)) {
        next();
        return;
      }
    } catch {
      // fall through to rejection
    }
    next(
      new ForbiddenError(
        'Invalid referer blocked by CSRF protection policy.',
        'CSRF_VALIDATION_FAILED'
      )
    );
    return;
  }

  if (requestedWith && requestedWith.trim().length > 0) {
    next();
    return;
  }

  next(
    new ForbiddenError(
      'Missing Origin or X-Requested-With header on cookie-authenticated mutation.',
      'CSRF_VALIDATION_FAILED'
    )
  );
}
