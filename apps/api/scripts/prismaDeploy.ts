import { spawnSync } from 'node:child_process';
import { loadServerEnv } from '../src/config/env';

/**
 * Runs idempotent `prisma migrate deploy` using FinTrack's strict-TLS-normalized MySQL DATABASE_URL.
 * - Supports Oracle Cloud Always Free MySQL HeatWave (primary) and optional Aiven/MySQL 8.x providers.
 * - Supports inline `DATABASE_SSL_CA_CERT` (PEM or base64) and Render Secret File `DATABASE_SSL_CA_PATH`.
 * - Safe for Render Free (which does not support paid preDeployCommand):
 *   set `RUN_MIGRATIONS_ON_START=false` after initial schema deployment to avoid running Prisma CLI
 *   checks on every 15-minute cold start while keeping `npm run db:deploy && npm run start:api` intact.
 * - Retries transient network errors with bounded exponential backoff (up to 3 attempts).
 * - Never executes destructive commands and never logs database passwords or connection strings.
 */
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function main(): void {
  const runOnStart = process.env.RUN_MIGRATIONS_ON_START?.trim().toLowerCase();
  if (runOnStart === 'false' || runOnStart === '0') {
    console.log(
      '[FinTrack db:deploy] RUN_MIGRATIONS_ON_START=false — skipping startup migration check for fast cold start.'
    );
    process.exit(0);
  }

  const env = loadServerEnv();
  if (!env.databaseUrl) {
    console.error(
      `[FinTrack db:deploy] ${
        env.databaseInvalidReason || 'DATABASE_URL is not configured with a valid mysql:// URL.'
      }`
    );
    process.exit(1);
  }

  const maxAttempts = Math.max(
    1,
    Math.min(5, Number(process.env.DB_MIGRATE_MAX_ATTEMPTS || 3) || 3)
  );

  console.log(
    `[FinTrack db:deploy] Applying idempotent Prisma MySQL migrations (provider: ${
      env.databaseProviderHint
    }, database: ${env.databaseName}, TLS: ${
      env.databaseTlsEnabled ? 'strict' : 'standard'
    }, CA cert: ${env.databaseCaConfigured ? 'configured' : 'system-default'})...`
  );

  const prismaBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const result = spawnSync(
      prismaBin,
      ['prisma', 'migrate', 'deploy', '--schema=apps/api/prisma/schema.prisma'],
      {
        stdio: 'inherit',
        env: {
          ...process.env,
          DATABASE_URL: env.databaseUrl,
        },
      }
    );

    if (result.error) {
      console.error(
        `[FinTrack db:deploy] Attempt ${attempt}/${maxAttempts} failed to spawn Prisma CLI:`,
        result.error.message
      );
    } else if (result.status === 0) {
      console.log('[FinTrack db:deploy] Prisma MySQL migrations are up to date.');
      process.exit(0);
    } else {
      console.error(
        `[FinTrack db:deploy] Attempt ${attempt}/${maxAttempts} exited with status ${result.status ?? 1}.`
      );
    }

    if (attempt < maxAttempts) {
      const delayMs = 2000 * attempt;
      console.log(`[FinTrack db:deploy] Retrying in ${delayMs}ms...`);
      sleepSync(delayMs);
    }
  }

  process.exit(1);
}

main();
