import { spawnSync } from 'node:child_process';
import { loadServerEnv } from '../src/config/env';
import { classifyPrismaMigrateFailure } from './prismaDeployClassifier';

/**
 * Runs idempotent `prisma migrate deploy` using FinTrack's strict-TLS-normalized MySQL DATABASE_URL.
 * - Primary target: TiDB Cloud Starter (MySQL 8.0-compatible, port 4000, strict TLS with system ISRG Root X1 CA).
 * - Also supports custom CA certificates via `DATABASE_SSL_CA_CERT` (PEM/base64) or `DATABASE_SSL_CA_PATH`.
 * - Safe for Render Free (which does not support paid preDeployCommand):
 *   set `RUN_MIGRATIONS_ON_START=false` after initial schema deployment to avoid running Prisma CLI
 *   checks on every 15-minute cold start while keeping `npm run db:deploy && npm run start:api` intact.
 * - Retries ONLY transient database connectivity errors (e.g. P1001, P1002, ECONNREFUSED, TiDB wake)
 *   with bounded backoff.
 * - Fails IMMEDIATELY on permanent migration, schema, constraint, or auth errors (e.g. P3018, P3009,
 *   MySQL 1826/1060/1061/1091, TiDB 8200, P1000) to avoid masking failures or compounding failed migration state.
 * - Never runs `prisma migrate resolve`, `prisma migrate reset`, or destructive SQL, and never logs
 *   database passwords or connection strings.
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
        stdio: 'pipe',
        encoding: 'utf8',
        env: {
          ...process.env,
          DATABASE_URL: env.databaseUrl,
        },
      }
    );

    const stdout = result.stdout || '';
    const stderr = result.stderr || '';

    if (stdout) {
      process.stdout.write(stdout);
    }
    if (stderr) {
      process.stderr.write(stderr);
    }

    if (result.error) {
      console.error(
        `[FinTrack db:deploy] Attempt ${attempt}/${maxAttempts} failed to spawn Prisma CLI: ${result.error.message}`
      );
      process.exit(1);
    }

    if (result.status === 0) {
      console.log('[FinTrack db:deploy] Prisma MySQL migrations are up to date.');
      process.exit(0);
    }

    const exitCode = result.status ?? 1;
    const classification = classifyPrismaMigrateFailure(`${stdout}\n${stderr}`);

    if (!classification.retryable) {
      console.error(
        `[FinTrack db:deploy] Non-retryable ${classification.category} migration failure${
          classification.matchedCode ? ` (${classification.matchedCode})` : ''
        } on attempt ${attempt}/${maxAttempts}: ${classification.reason}`
      );
      console.error(`[FinTrack db:deploy] Guidance: ${classification.operatorGuidance}`);
      process.exit(exitCode);
    }

    console.error(
      `[FinTrack db:deploy] Transient database connectivity error${
        classification.matchedCode ? ` (${classification.matchedCode})` : ''
      } on attempt ${attempt}/${maxAttempts}: ${classification.reason}`
    );

    if (attempt < maxAttempts) {
      const delayMs = 2000 * attempt;
      console.log(`[FinTrack db:deploy] Retrying transient connectivity error in ${delayMs}ms...`);
      sleepSync(delayMs);
    } else {
      console.error(
        `[FinTrack db:deploy] Exhausted ${maxAttempts} connectivity attempts. Aborting.`
      );
      process.exit(exitCode);
    }
  }

  process.exit(1);
}

main();
