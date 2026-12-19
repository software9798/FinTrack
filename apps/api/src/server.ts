import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { disconnectDatabase } from './config/database';
import { loadServerEnv, normalizeOrigin } from './config/env';
import { csrfProtectionMiddleware } from './middleware/csrfMiddleware';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { securityHeadersMiddleware } from './middleware/securityHeadersMiddleware';
import { v1Router } from './routes/v1Router';

/**
 * Attaches a unique correlation request ID to every HTTP request for safe
 * structured diagnostics without exposing sensitive payloads.
 */
function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id')?.trim();
  const requestId =
    incoming && /^[a-zA-Z0-9._-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}

/**
 * Applies explicit-origin CORS policy with credentials support for HTTP-only cookies
 * (never wildcard `*` for authenticated API routes).
 */
function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  const { corsAllowedOrigins } = loadServerEnv();
  if (origin && corsAllowedOrigins.includes(normalizeOrigin(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type,Authorization,X-Request-Id,X-FinTrack-Background,X-Workspace-Id,X-Workspace-Scope,X-Workspace-Key,X-Workspace-Name,X-Workspace-Currency,X-Workspace-Role,X-Requested-With'
    );
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Disposition,Content-Type,Content-Length,X-Request-Id'
    );
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

export function createApiApp() {
  const app = express();
  app.set('trust proxy', loadServerEnv().trustProxyHops);
  app.disable('x-powered-by');
  app.use(requestIdMiddleware);
  app.use(securityHeadersMiddleware);
  app.use(corsMiddleware);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/v1', csrfProtectionMiddleware, v1Router);
  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}

const isDirectEntry =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  const env = loadServerEnv();
  const app = createApiApp();
  const server = app.listen(env.apiPort, '0.0.0.0', () => {
    console.log(`FinTrack REST API listening on http://0.0.0.0:${env.apiPort}/api/v1`);
  });

  const shutdown = async () => {
    await disconnectDatabase();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
