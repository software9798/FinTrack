import type { NextFunction, Request, Response } from 'express';

/**
 * Applies hardened baseline HTTP security headers across API and web responses.
 * - Omits X-Frame-Options: DENY so embedded iframe previews remain functional.
 * - Emits HSTS over HTTPS requests (Render/Vercel proxy-aware via trust proxy + X-Forwarded-Proto).
 * - Disables proxy/CDN caching on dynamic `/api/` routes so Set-Cookie and authenticated
 *   financial payloads can never be cached at an edge proxy.
 */
export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');

  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (req.secure || forwardedProto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, max-age=0');
    res.setHeader('Pragma', 'no-cache');
  }

  next();
}
