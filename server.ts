import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { disconnectDatabase } from './apps/api/src/config/database';
import { loadServerEnv } from './apps/api/src/config/env';
import { csrfProtectionMiddleware } from './apps/api/src/middleware/csrfMiddleware';
import { errorHandler, notFoundHandler } from './apps/api/src/middleware/errorHandler';
import { securityHeadersMiddleware } from './apps/api/src/middleware/securityHeadersMiddleware';
import { v1Router } from './apps/api/src/routes/v1Router';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.FINTRACK_PORT || process.env.PORT || 3000);

  app.set('trust proxy', loadServerEnv().trustProxyHops);
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '1mb' }));

  // Mount FinTrack REST API v1 with CSRF guard for cookie-authenticated mutations
  app.use('/api/v1', csrfProtectionMiddleware, v1Router);
  app.use('/api', notFoundHandler);

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.use(errorHandler);

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`FinTrack server running on http://localhost:${port}`);
    console.log(`REST API mounted at http://localhost:${port}/api/v1`);
  });

  const shutdown = async () => {
    await disconnectDatabase();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void startServer();
