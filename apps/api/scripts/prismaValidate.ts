import { spawnSync } from 'node:child_process';
import { loadServerEnv } from '../src/config/env';

/**
 * Validates `apps/api/prisma/schema.prisma` cleanly both in CI/local shells without `.env`
 * and in environments that set TiDB Cloud Starter / MySQL `DATABASE_URL` with TLS parameters.
 * Never opens a live database connection and never prints credentials.
 */
function main(): void {
  const env = loadServerEnv();
  const validationUrl =
    env.databaseUrl || 'mysql://validate_user:validate_pass@127.0.0.1:3306/fintrack_db';

  const prismaBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const result = spawnSync(
    prismaBin,
    ['prisma', 'validate', '--schema=apps/api/prisma/schema.prisma'],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: validationUrl,
      },
    }
  );

  if (result.error) {
    console.error('[FinTrack db:validate] Failed to spawn Prisma CLI:', result.error.message);
    process.exit(1);
  }

  process.exit(result.status ?? 1);
}

main();
