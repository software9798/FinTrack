import type { NextFunction, Request, Response } from 'express';

/**
 * Applies hardened baseline HTTP security headers across API and web responses.
 * Omits X-Frame-Options: DENY so embedded iframe previews remain functional.
 */
export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  next();
}
