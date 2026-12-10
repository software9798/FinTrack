import { spawnSync } from 'node:child_process';
import { loadServerEnv } from '../src/config/env';

/**
 * Runs `prisma migrate deploy` using FinTrack's TLS-normalized MySQL DATABASE_URL.
 * Supports Aiven MySQL 8 (`?ssl-mode=REQUIRED`), inline `DATABASE_SSL_CA_CERT` (PEM or base64),
 * and Render Secret File `DATABASE_SSL_CA_PATH` (e.g. `/etc/secrets/aiven-ca.pem`).
 * Never logs database passwords or connection strings.
 */
function main(): void {
  const env = loadServerEnv();
  if (!env.databaseUrl) {
    console.error(
      `[FinTrack db:deploy] ${
        env.databaseInvalidReason || 'DATABASE_URL is not configured with a valid mysql:// URL.'
      }`
    );
    process.exit(1);
  }

  console.log(
    `[FinTrack db:deploy] Applying Prisma MySQL migrations (TLS: ${
      env.databaseTlsEnabled ? 'enabled' : 'standard'
    }, CA cert: ${env.databaseCaConfigured ? 'configured' : 'default'})...`
  );

  const prismaBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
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
    console.error('[FinTrack db:deploy] Failed to spawn Prisma CLI:', result.error.message);
    process.exit(1);
  }

  process.exit(result.status ?? 0);
}

main();
