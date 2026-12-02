import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

// Ephemeral in-memory fallback for signing when running without a configured signing key.
// Never hardcoded and never logged.
const EPHEMERAL_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

export interface ParsedDatabaseUrl {
  url: string | undefined;
  configured: boolean;
  invalidReason?: string;
}

/**
 * Normalizes and validates DATABASE_URL strictly for Prisma's MySQL datasource (`mysql://`).
 * - Strips accidental wrapping quotes from Secrets panels or `.env` files
 * - Normalizes common MySQL aliases (`mysql2://`, `mariadb://`, `jdbc:mysql://`) to `mysql://`
 * - Rejects placeholder values and non-MySQL protocols so Prisma never throws a datasource validation error
 */
export function parseMysqlDatabaseUrl(rawInput: string | undefined): ParsedDatabaseUrl {
  if (!rawInput) {
    return { url: undefined, configured: false };
  }

  let cleaned = rawInput.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  if (!cleaned) {
    return { url: undefined, configured: false };
  }

  const lower = cleaned.toLowerCase();
  const isPlaceholder =
    cleaned.includes('YOUR_MYSQL_USER') ||
    cleaned.includes('YOUR_MYSQL_PASSWORD') ||
    cleaned.includes('placeholder:placeholder') ||
    cleaned.includes('MY_DATABASE_URL') ||
    cleaned.includes('MY_MYSQL_URL') ||
    lower === 'undefined' ||
    lower === 'null';

  if (isPlaceholder) {
    return { url: undefined, configured: false };
  }

  // Normalize common MySQL driver schemes to Prisma's required `mysql://` protocol
  if (/^jdbc:mysql:\/\//i.test(cleaned)) {
    cleaned = `mysql://${cleaned.slice('jdbc:mysql://'.length)}`;
  } else if (/^mysql2:\/\//i.test(cleaned)) {
    cleaned = `mysql://${cleaned.slice('mysql2://'.length)}`;
  } else if (/^mariadb:\/\//i.test(cleaned)) {
    cleaned = `mysql://${cleaned.slice('mariadb://'.length)}`;
  } else if (/^mysql:\/\//i.test(cleaned)) {
    cleaned = `mysql://${cleaned.slice('mysql://'.length)}`;
  }

  if (!cleaned.startsWith('mysql://')) {
    return {
      url: undefined,
      configured: false,
      invalidReason: 'DATABASE_URL must start with the protocol mysql:// for Prisma MySQL datasource.',
    };
  }

  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'mysql:' || !parsed.hostname) {
      return {
        url: undefined,
        configured: false,
        invalidReason: 'DATABASE_URL is not a valid mysql:// connection URL.',
      };
    }
  } catch {
    return {
      url: undefined,
      configured: false,
      invalidReason: 'DATABASE_URL could not be parsed as a valid mysql:// URL.',
    };
  }

  return { url: cleaned, configured: true };
}

export interface ServerEnv {
  nodeEnv: string;
  apiPort: number;
  databaseUrl: string | undefined;
  databaseInvalidReason: string | undefined;
  appUrl: string | undefined;
  corsAllowedOrigins: string[];
  sessionSigningSecret: string;
  sessionTtlHours: number;
}

export function loadServerEnv(): ServerEnv {
  const parsedDb = parseMysqlDatabaseUrl(process.env.DATABASE_URL);

  const origins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (process.env.APP_URL) {
    origins.push(process.env.APP_URL.trim());
  }

  return {
    nodeEnv: process.env.NODE_ENV || 'development',
    apiPort: Number(process.env.API_PORT || process.env.PORT || 4000),
    databaseUrl: parsedDb.url,
    databaseInvalidReason: parsedDb.invalidReason,
    appUrl: process.env.APP_URL?.trim(),
    corsAllowedOrigins: Array.from(new Set(origins)),
    sessionSigningSecret:
      process.env.SESSION_SIGNING_SECRET?.trim() || EPHEMERAL_SIGNING_SECRET,
    sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 168), // 7 days
  };
}

export const serverEnv = loadServerEnv();

export function isDatabaseConfigured(): boolean {
  return Boolean(loadServerEnv().databaseUrl);
}
