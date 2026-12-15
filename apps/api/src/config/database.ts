import { PrismaClient } from '@prisma/client';
import { loadServerEnv, type MysqlProviderHint } from './env';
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

const TRANSIENT_DB_ERROR_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

function isTransientDatabaseError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: string }).code;
  if (code && TRANSIENT_DB_ERROR_CODES.has(code)) return true;
  const msg = String((err as { message?: string }).message ?? '').toLowerCase();
  return (
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('econnrefused') ||
    msg.includes("can't reach database server") ||
    msg.includes('server has closed the connection') ||
    msg.includes('lost connection') ||
    msg.includes('connection pool') ||
    msg.includes('region is unavailable') ||
    msg.includes('tikv server timeout')
  );
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs a read/connect operation with bounded exponential backoff retries for transient
 * network blips during Render cold starts or TiDB Cloud Starter auto-wake handshakes.
 */
export async function withDatabaseRetry<T>(
  operation: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number } = {}
): Promise<T> {
  const maxAttempts = Math.max(1, Math.min(5, options.maxAttempts ?? 3));
  const baseDelayMs = Math.max(50, Math.min(2000, options.baseDelayMs ?? 250));
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts || !isTransientDatabaseError(err)) {
        throw err;
      }
      await sleep(baseDelayMs * Math.pow(2, attempt - 1));
    }
  }

  throw lastError;
}

/**
 * Lazily returns a singleton PrismaClient connected to TiDB Cloud Starter (MySQL 8.0-compatible) / MySQL 8.x.
 * Throws a structured 503 ServiceUnavailableError if DATABASE_URL is missing or invalid.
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
  providerHint: MysqlProviderHint;
  tlsEnabled: boolean;
  caConfigured: boolean;
  message: string;
}

export async function checkDatabaseHealth(options?: {
  retries?: number;
}): Promise<DatabaseHealthStatus> {
  const {
    databaseUrl,
    databaseInvalidReason,
    databaseTlsEnabled,
    databaseCaConfigured,
    databaseName,
    databaseProviderHint,
  } = loadServerEnv();

  if (!databaseUrl) {
    return {
      configured: false,
      connected: false,
      databaseName,
      provider: 'mysql',
      providerHint: databaseProviderHint,
      tlsEnabled: false,
      caConfigured: false,
      message:
        databaseInvalidReason ||
        'DATABASE_URL is not configured yet. Set a valid mysql:// DATABASE_URL in server environment variables and run Prisma migrations.',
    };
  }

  try {
    const prisma = getPrismaClient();
    await withDatabaseRetry(() => prisma.$queryRaw`SELECT 1`, {
      maxAttempts: options?.retries ?? 2,
      baseDelayMs: 250,
    });
    return {
      configured: true,
      connected: true,
      databaseName,
      provider: 'mysql',
      providerHint: databaseProviderHint,
      tlsEnabled: databaseTlsEnabled,
      caConfigured: databaseCaConfigured,
      message: `Connected to MySQL (${databaseName}) via Prisma ORM.`,
    };
  } catch {
    return {
      configured: true,
      connected: false,
      databaseName,
      provider: 'mysql',
      providerHint: databaseProviderHint,
      tlsEnabled: databaseTlsEnabled,
      caConfigured: databaseCaConfigured,
      message: 'DATABASE_URL is set, but MySQL server is unreachable or TLS/migrations require attention.',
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
