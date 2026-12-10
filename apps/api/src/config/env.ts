import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

// Ephemeral in-memory fallback for signing when running without a configured signing key.
// Never hardcoded and never logged.
const EPHEMERAL_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

export interface MysqlTlsOptions {
  caCertPem?: string;
  caCertPath?: string;
  rejectUnauthorized?: boolean;
}

export interface ParsedDatabaseUrl {
  url: string | undefined;
  configured: boolean;
  tlsEnabled: boolean;
  caConfigured: boolean;
  invalidReason?: string;
}

let cachedCaHash: string | null = null;
let cachedCaPath: string | null = null;

/**
 * Decodes an inline PEM string (with real or escaped `\n` newlines) or base64-encoded PEM
 * certificate and materializes it to a private `0600` runtime file for Prisma MySQL TLS
 * (e.g. Aiven MySQL 8 `ca.pem` stored in a Render environment variable).
 */
export function materializeMysqlCaCert(rawInput: string | undefined): string | undefined {
  if (!rawInput) return undefined;
  let cleaned = rawInput.trim();
  if (!cleaned) return undefined;

  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  let pem = cleaned.replace(/\\n/g, '\n');
  if (!pem.includes('-----BEGIN CERTIFICATE-----')) {
    try {
      const decoded = Buffer.from(cleaned, 'base64').toString('utf8').trim();
      if (decoded.includes('-----BEGIN CERTIFICATE-----')) {
        pem = decoded;
      } else {
        return undefined;
      }
    } catch {
      return undefined;
    }
  }

  const digest = crypto.createHash('sha256').update(pem).digest('hex').slice(0, 16);
  const targetPath = path.join(os.tmpdir(), `fintrack-mysql-ca-${digest}.pem`);

  if (cachedCaHash !== digest || !fs.existsSync(targetPath)) {
    fs.writeFileSync(targetPath, `${pem.trim()}\n`, { encoding: 'utf8', mode: 0o600 });
    cachedCaHash = digest;
    cachedCaPath = targetPath;
  }

  return cachedCaPath ?? targetPath;
}

/**
 * Normalizes and validates DATABASE_URL strictly for Prisma's MySQL datasource (`mysql://`).
 * - Strips accidental wrapping quotes from Secrets panels or `.env` files
 * - Normalizes common MySQL aliases (`mysql2://`, `mariadb://`, `jdbc:mysql://`) to `mysql://`
 * - Translates Aiven MySQL TLS query parameters (`ssl-mode=REQUIRED`, `sslmode=require`)
 *   into Prisma-compatible TLS parameters (`sslaccept=strict`, `sslcert=<path>`)
 * - Rejects placeholder values and non-MySQL protocols so Prisma never throws a datasource validation error
 */
export function parseMysqlDatabaseUrl(
  rawInput: string | undefined,
  tlsOptions: MysqlTlsOptions = {}
): ParsedDatabaseUrl {
  if (!rawInput) {
    return { url: undefined, configured: false, tlsEnabled: false, caConfigured: false };
  }

  let cleaned = rawInput.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  if (!cleaned) {
    return { url: undefined, configured: false, tlsEnabled: false, caConfigured: false };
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
    return { url: undefined, configured: false, tlsEnabled: false, caConfigured: false };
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
      tlsEnabled: false,
      caConfigured: false,
      invalidReason: 'DATABASE_URL must start with the protocol mysql:// for Prisma MySQL datasource.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
    if (parsed.protocol !== 'mysql:' || !parsed.hostname) {
      return {
        url: undefined,
        configured: false,
        tlsEnabled: false,
        caConfigured: false,
        invalidReason: 'DATABASE_URL is not a valid mysql:// connection URL.',
      };
    }
  } catch {
    return {
      url: undefined,
      configured: false,
      tlsEnabled: false,
      caConfigured: false,
      invalidReason: 'DATABASE_URL could not be parsed as a valid mysql:// URL.',
    };
  }

  // Handle Aiven & managed MySQL TLS parameters cleanly for Prisma MySQL connector
  const sslModeParam = (
    parsed.searchParams.get('ssl-mode') ||
    parsed.searchParams.get('sslmode') ||
    ''
  )
    .trim()
    .toUpperCase();

  const isManagedTlsHost =
    parsed.hostname.endsWith('.aivencloud.com') ||
    parsed.hostname.endsWith('.psdb.cloud') ||
    parsed.hostname.endsWith('.tidbcloud.com');

  const explicitCaPath = tlsOptions.caCertPath?.trim() || undefined;
  const materializedCaPath = explicitCaPath
    ? explicitCaPath
    : materializeMysqlCaCert(tlsOptions.caCertPem);

  const wantsTls =
    Boolean(materializedCaPath) ||
    isManagedTlsHost ||
    Boolean(parsed.searchParams.get('sslcert')) ||
    Boolean(parsed.searchParams.get('sslaccept')) ||
    ['REQUIRED', 'REQUIRE', 'VERIFY_CA', 'VERIFY_IDENTITY', 'VERIFY-CA', 'VERIFY-FULL'].includes(
      sslModeParam
    );

  // Strip Aiven's `ssl-mode` / `sslmode` param because Prisma's MySQL driver uses `sslaccept` & `sslcert`
  if (parsed.searchParams.has('ssl-mode') || parsed.searchParams.has('sslmode')) {
    parsed.searchParams.delete('ssl-mode');
    parsed.searchParams.delete('sslmode');
  }

  let caConfigured = Boolean(parsed.searchParams.get('sslcert'));
  if (materializedCaPath && !parsed.searchParams.has('sslcert')) {
    parsed.searchParams.set('sslcert', materializedCaPath);
    caConfigured = true;
  }

  if (wantsTls && !parsed.searchParams.has('sslaccept')) {
    const acceptMode =
      tlsOptions.rejectUnauthorized === false ? 'accept_invalid_certs' : 'strict';
    parsed.searchParams.set('sslaccept', acceptMode);
  }

  // Preserve exact URL string when no TLS query rewriting was needed
  const finalUrl =
    wantsTls || cleaned.includes('ssl-mode') || cleaned.includes('sslmode')
      ? parsed.toString()
      : cleaned;

  return {
    url: finalUrl,
    configured: true,
    tlsEnabled: wantsTls,
    caConfigured,
  };
}

export function normalizeOrigin(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export interface ServerEnv {
  nodeEnv: string;
  apiPort: number;
  databaseUrl: string | undefined;
  databaseInvalidReason: string | undefined;
  databaseTlsEnabled: boolean;
  databaseCaConfigured: boolean;
  appUrl: string | undefined;
  corsAllowedOrigins: string[];
  sessionSigningSecret: string;
  sessionTtlHours: number;
}

export function loadServerEnv(): ServerEnv {
  const rejectUnauthorizedEnv = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED?.trim().toLowerCase();
  const parsedDb = parseMysqlDatabaseUrl(process.env.DATABASE_URL, {
    caCertPath: process.env.DATABASE_SSL_CA_PATH,
    caCertPem: process.env.DATABASE_SSL_CA_CERT,
    rejectUnauthorized: rejectUnauthorizedEnv === 'false' ? false : true,
  });

  const origins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean);

  const normalizedAppUrl = process.env.APP_URL ? normalizeOrigin(process.env.APP_URL) : undefined;
  if (normalizedAppUrl) {
    origins.push(normalizedAppUrl);
  }

  // Render & Railway inject PORT dynamically; always prioritize PORT over API_PORT
  const resolvedPort = Number(process.env.PORT || process.env.API_PORT || 4000);

  return {
    nodeEnv: process.env.NODE_ENV || 'development',
    apiPort: Number.isFinite(resolvedPort) && resolvedPort > 0 ? resolvedPort : 4000,
    databaseUrl: parsedDb.url,
    databaseInvalidReason: parsedDb.invalidReason,
    databaseTlsEnabled: parsedDb.tlsEnabled,
    databaseCaConfigured: parsedDb.caConfigured,
    appUrl: normalizedAppUrl,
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
