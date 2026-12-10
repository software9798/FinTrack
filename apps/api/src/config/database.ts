import { PrismaClient } from '@prisma/client';
import { loadServerEnv } from './env';
import { ServiceUnavailableError } from '../utils/appError';

const globalForPrisma = globalThis as unknown as {
  __fintrackPrisma?: PrismaClient;
  __fintrackPrismaUrl?: string;
  __fintrackTestPrisma?: PrismaClient | null;
};

/**
 * Allows automated integration tests to inject an isolated Prisma adapter without mutating
 * production MySQL connection behavior. Pass `null` to restore normal behavior.
 */
export function setPrismaClientForTesting(client: PrismaClient | null): void {
  globalForPrisma.__fintrackTestPrisma = client;
}

/**
 * Lazily returns a singleton PrismaClient connected to MySQL (fintrack_db).
 * Throws a structured 503 ServiceUnavailableError if DATABASE_URL is missing or not a valid mysql:// URL.
 */
export function getPrismaClient(): PrismaClient {
  if (globalForPrisma.__fintrackTestPrisma) {
    return globalForPrisma.__fintrackTestPrisma;
  }

  const { databaseUrl, databaseInvalidReason } = loadServerEnv();
  if (!databaseUrl) {
    throw new ServiceUnavailableError(
      databaseInvalidReason ||
        'MySQL database connection is not configured. Set a valid mysql:// DATABASE_URL in your server environment and run Prisma migrations.',
      'DATABASE_NOT_CONFIGURED'
    );
  }

  if (!globalForPrisma.__fintrackPrisma || globalForPrisma.__fintrackPrismaUrl !== databaseUrl) {
    globalForPrisma.__fintrackPrisma = new PrismaClient({
      datasources: {
        db: {
          url: databaseUrl,
        },
      },
      log: ['warn'],
    });
    globalForPrisma.__fintrackPrismaUrl = databaseUrl;
  }

  return globalForPrisma.__fintrackPrisma;
}

export interface DatabaseHealthStatus {
  configured: boolean;
  connected: boolean;
  databaseName: string;
  provider: 'mysql';
  tlsEnabled: boolean;
  caConfigured: boolean;
  message: string;
}

export async function checkDatabaseHealth(): Promise<DatabaseHealthStatus> {
  const { databaseUrl, databaseInvalidReason, databaseTlsEnabled, databaseCaConfigured } =
    loadServerEnv();
  if (!databaseUrl) {
    return {
      configured: false,
      connected: false,
      databaseName: 'fintrack_db',
      provider: 'mysql',
      tlsEnabled: false,
      caConfigured: false,
      message:
        databaseInvalidReason ||
        'DATABASE_URL is not configured yet. Set a valid mysql:// DATABASE_URL in server environment variables and run Prisma migrations.',
    };
  }

  try {
    const prisma = getPrismaClient();
    await prisma.$queryRaw`SELECT 1`;
    return {
      configured: true,
      connected: true,
      databaseName: 'fintrack_db',
      provider: 'mysql',
      tlsEnabled: databaseTlsEnabled,
      caConfigured: databaseCaConfigured,
      message: 'Connected to MySQL fintrack_db via Prisma ORM.',
    };
  } catch {
    return {
      configured: true,
      connected: false,
      databaseName: 'fintrack_db',
      provider: 'mysql',
      tlsEnabled: databaseTlsEnabled,
      caConfigured: databaseCaConfigured,
      message: 'DATABASE_URL is set, but MySQL server is unreachable or migrations are pending.',
    };
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (globalForPrisma.__fintrackPrisma) {
    await globalForPrisma.__fintrackPrisma.$disconnect();
    globalForPrisma.__fintrackPrisma = undefined;
    globalForPrisma.__fintrackPrismaUrl = undefined;
  }
}
