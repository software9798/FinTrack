import express, { type NextFunction, type Request, type Response } from 'express';
import { disconnectDatabase } from './config/database';
import { serverEnv } from './config/env';
import { csrfProtectionMiddleware } from './middleware/csrfMiddleware';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { securityHeadersMiddleware } from './middleware/securityHeadersMiddleware';
import { v1Router } from './routes/v1Router';

/**
 * Applies explicit-origin CORS policy with credentials support for HTTP-only cookies
 * (never wildcard `*` for authenticated API routes).
 */
function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (origin && serverEnv.corsAllowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type,Authorization,X-Workspace-Id,X-Workspace-Scope,X-Workspace-Key,X-Workspace-Name,X-Workspace-Currency,X-Workspace-Role,X-Requested-With'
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
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(corsMiddleware);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/v1', csrfProtectionMiddleware, v1Router);
  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const app = createApiApp();
  const server = app.listen(serverEnv.apiPort, '0.0.0.0', () => {
    console.log(`FinTrack REST API listening on http://localhost:${serverEnv.apiPort}/api/v1`);
  });

  const shutdown = async () => {
    await disconnectDatabase();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}
