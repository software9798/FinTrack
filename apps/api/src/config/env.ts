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
  connectionLimit?: number;
  poolTimeoutSeconds?: number;
  connectTimeoutSeconds?: number;
  /** Optional override for system CA bundle auto-detection (used in unit tests). */
  systemCaFallbackPath?: string | null;
}

export type MysqlProviderHint =
  | 'tidb-cloud'
  | 'mysql'
  | 'aiven-mysql'
  | 'oracle-mysql-heatwave';

export interface ParsedDatabaseUrl {
  url: string | undefined;
  configured: boolean;
  tlsEnabled: boolean;
  caConfigured: boolean;
  databaseName: string;
  providerHint: MysqlProviderHint;
  invalidReason?: string;
}

let cachedCaHash: string | null = null;
let cachedCaPath: string | null = null;

const SYSTEM_CA_BUNDLE_CANDIDATES = [
  '/etc/ssl/certs/ca-certificates.crt', // Debian / Ubuntu / Render Linux (includes ISRG Root X1 for TiDB Cloud)
  '/etc/pki/tls/certs/ca-bundle.crt', // RHEL / Amazon Linux / Fedora
  '/etc/ssl/ca-bundle.pem', // openSUSE
  '/etc/ssl/cert.pem', // Alpine / macOS
];

/**
 * Resolves the host OS trusted root CA bundle for managed TLS databases signed by public CAs
 * such as TiDB Cloud Starter (Let's Encrypt ISRG Root X1).
 */
export function detectSystemCaBundlePath(): string | undefined {
  for (const candidate of SYSTEM_CA_BUNDLE_CANDIDATES) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore permission/stat issues and check next candidate
    }
  }
  return undefined;
}

/**
 * Decodes an inline PEM string (with real or escaped `\n` newlines) or base64-encoded PEM
 * certificate and materializes it to a private `0600` runtime file for Prisma MySQL TLS
 * (e.g. TiDB Cloud custom/Dedicated CA bundle or optional external MySQL CA stored in Render env).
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

function detectProviderHint(hostname: string): MysqlProviderHint {
  const host = hostname.toLowerCase();
  if (host.endsWith('.tidbcloud.com')) {
    return 'tidb-cloud';
  }
  if (host.endsWith('.aivencloud.com')) {
    return 'aiven-mysql';
  }
  if (
    host.endsWith('.oraclevcn.com') ||
    host.endsWith('.oraclecloud.com') ||
    host.endsWith('.oci.oraclecloud.com')
  ) {
    return 'oracle-mysql-heatwave';
  }
  return 'mysql';
}

function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === 'mysql' ||
    host === 'tidb'
  );
}

/**
 * Normalizes and validates DATABASE_URL strictly for Prisma's MySQL datasource (`mysql://`).
 * - Primary target: TiDB Cloud Starter (MySQL 8.0-compatible, port 4000, strict TLS with ISRG Root X1)
 * - Compatible with standard MySQL 8.0/8.4 and external managed MySQL providers
 * - Supports URL-encoded credentials safely
 * - Strips accidental wrapping quotes from Secrets panels or `.env` files
 * - Normalizes common MySQL aliases (`mysql2://`, `mariadb://`, `jdbc:mysql://`) to `mysql://`
 * - Translates standard MySQL TLS query parameters (`ssl-mode`, `sslmode`, `sslMode`, `ssl`)
 *   into Prisma-compatible strict TLS parameters (`sslaccept=strict`, `sslcert=<path>`)
 * - Automatically attaches the system CA trust bundle (e.g. `/etc/ssl/certs/ca-certificates.crt`
 *   on Render Linux) for TiDB Cloud Starter (`*.tidbcloud.com`) when no custom CA is supplied
 * - Enforces strict TLS certificate validation — refuses `accept_invalid_certs`, `ssl-mode=DISABLED`,
 *   or `DATABASE_SSL_REJECT_UNAUTHORIZED=false`
 * - Applies conservative Prisma pool/timeout parameters for Render Free (512 MB RAM) when remote
 */
export function parseMysqlDatabaseUrl(
  rawInput: string | undefined,
  tlsOptions: MysqlTlsOptions = {}
): ParsedDatabaseUrl {
  const emptyResult: ParsedDatabaseUrl = {
    url: undefined,
    configured: false,
    tlsEnabled: false,
    caConfigured: false,
    databaseName: 'fintrack_db',
    providerHint: 'mysql',
  };

  if (!rawInput) {
    return emptyResult;
  }

  let cleaned = rawInput.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  if (!cleaned) {
    return emptyResult;
  }

  const lower = cleaned.toLowerCase();
  const isPlaceholder =
    cleaned.includes('YOUR_MYSQL_USER') ||
    cleaned.includes('YOUR_MYSQL_PASSWORD') ||
    cleaned.includes('YOUR_TIDB_USER') ||
    cleaned.includes('YOUR_TIDB_PASSWORD') ||
    cleaned.includes('YOUR_ORACLE_PASSWORD') ||
    cleaned.includes('YOUR_AIVEN_PASSWORD') ||
    cleaned.includes('placeholder:placeholder') ||
    cleaned.includes('MY_DATABASE_URL') ||
    cleaned.includes('MY_MYSQL_URL') ||
    lower === 'undefined' ||
    lower === 'null';

  if (isPlaceholder) {
    return emptyResult;
  }

  if (tlsOptions.rejectUnauthorized === false) {
    return {
      ...emptyResult,
      invalidReason:
        'DATABASE_SSL_REJECT_UNAUTHORIZED=false is prohibited. Strict TLS certificate validation is required; use system root CAs (automatic for TiDB Cloud Starter) or configure DATABASE_SSL_CA_CERT / DATABASE_SSL_CA_PATH.',
    };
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
      ...emptyResult,
      invalidReason: 'DATABASE_URL must start with the protocol mysql:// for Prisma MySQL datasource.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
    if (parsed.protocol !== 'mysql:' || !parsed.hostname) {
      return {
        ...emptyResult,
        invalidReason: 'DATABASE_URL is not a valid mysql:// connection URL.',
      };
    }
  } catch {
    return {
      ...emptyResult,
      invalidReason: 'DATABASE_URL could not be parsed as a valid mysql:// URL.',
    };
  }

  const explicitSslAccept = parsed.searchParams.get('sslaccept')?.trim().toLowerCase();
  if (explicitSslAccept === 'accept_invalid_certs') {
    return {
      ...emptyResult,
      invalidReason:
        'DATABASE_URL contains sslaccept=accept_invalid_certs, which disables TLS certificate validation. Use sslaccept=strict with a trusted CA bundle.',
    };
  }

  const rawSslParam = parsed.searchParams.get('ssl')?.trim();
  if (rawSslParam) {
    const normalizedSsl = rawSslParam.toLowerCase();
    if (
      normalizedSsl === 'false' ||
      normalizedSsl === '0' ||
      normalizedSsl.includes('"rejectunauthorized":false') ||
      normalizedSsl.includes("'rejectunauthorized':false")
    ) {
      return {
        ...emptyResult,
        invalidReason:
          'Disabling TLS or rejectUnauthorized via the `ssl` URL parameter is not permitted. Use strict TLS validation instead.',
      };
    }
  }

  const sslModeParam = (
    parsed.searchParams.get('ssl-mode') ||
    parsed.searchParams.get('sslmode') ||
    parsed.searchParams.get('sslMode') ||
    ''
  )
    .trim()
    .toUpperCase();

  if (sslModeParam === 'DISABLED' || sslModeParam === 'NONE' || sslModeParam === 'OFF') {
    return {
      ...emptyResult,
      invalidReason:
        'Disabling TLS via ssl-mode=DISABLED is not permitted for production database connections.',
    };
  }

  const providerHint = detectProviderHint(parsed.hostname);
  const databaseName = parsed.pathname.replace(/^\/+/, '').trim() || 'fintrack_db';

  const isManagedTlsHost =
    providerHint === 'tidb-cloud' ||
    providerHint === 'aiven-mysql' ||
    providerHint === 'oracle-mysql-heatwave' ||
    parsed.hostname.endsWith('.psdb.cloud');

  const explicitCaPath = tlsOptions.caCertPath?.trim() || undefined;
  const materializedCaPath = explicitCaPath
    ? explicitCaPath
    : materializeMysqlCaCert(tlsOptions.caCertPem);

  const wantsTls =
    Boolean(materializedCaPath) ||
    isManagedTlsHost ||
    Boolean(parsed.searchParams.get('sslcert')) ||
    Boolean(explicitSslAccept) ||
    Boolean(rawSslParam) ||
    ['REQUIRED', 'REQUIRE', 'VERIFY_CA', 'VERIFY_IDENTITY', 'VERIFY-CA', 'VERIFY-FULL'].includes(
      sslModeParam
    );

  let mutatedParams = false;

  // Strip generic MySQL CLI/JDBC/mysql2 SSL params because Prisma's MySQL driver uses `sslaccept` & `sslcert`
  for (const legacyKey of ['ssl-mode', 'sslmode', 'sslMode', 'ssl']) {
    if (parsed.searchParams.has(legacyKey)) {
      parsed.searchParams.delete(legacyKey);
      mutatedParams = true;
    }
  }

  let caConfigured = Boolean(parsed.searchParams.get('sslcert'));
  if (materializedCaPath && !parsed.searchParams.has('sslcert')) {
    parsed.searchParams.set('sslcert', materializedCaPath);
    caConfigured = true;
    mutatedParams = true;
  } else if (providerHint === 'tidb-cloud' && !parsed.searchParams.has('sslcert')) {
    const systemCaPath =
      tlsOptions.systemCaFallbackPath !== undefined
        ? tlsOptions.systemCaFallbackPath || undefined
        : detectSystemCaBundlePath();
    if (systemCaPath) {
      parsed.searchParams.set('sslcert', systemCaPath);
      caConfigured = true;
      mutatedParams = true;
    }
  }

  if (wantsTls && !parsed.searchParams.has('sslaccept')) {
    parsed.searchParams.set('sslaccept', 'strict');
    mutatedParams = true;
  }

  // Apply safe connection pooling and timeout parameters for remote / cloud MySQL hosts
  // (or when explicitly supplied via environment options) without altering simple local URLs.
  const shouldApplyPoolDefaults =
    !isLocalHostname(parsed.hostname) ||
    tlsOptions.connectionLimit !== undefined ||
    tlsOptions.poolTimeoutSeconds !== undefined ||
    tlsOptions.connectTimeoutSeconds !== undefined;

  if (shouldApplyPoolDefaults) {
    if (!parsed.searchParams.has('connection_limit')) {
      const limit = Math.max(
        1,
        Math.min(20, Math.round(tlsOptions.connectionLimit ?? 5))
      );
      parsed.searchParams.set('connection_limit', String(limit));
      mutatedParams = true;
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      const poolTimeout = Math.max(
        5,
        Math.min(60, Math.round(tlsOptions.poolTimeoutSeconds ?? 20))
      );
      parsed.searchParams.set('pool_timeout', String(poolTimeout));
      mutatedParams = true;
    }
    if (!parsed.searchParams.has('connect_timeout')) {
      const connectTimeout = Math.max(
        5,
        Math.min(60, Math.round(tlsOptions.connectTimeoutSeconds ?? 15))
      );
      parsed.searchParams.set('connect_timeout', String(connectTimeout));
      mutatedParams = true;
    }
  }

  const finalUrl = mutatedParams ? parsed.toString() : cleaned;

  return {
    url: finalUrl,
    configured: true,
    tlsEnabled: wantsTls,
    caConfigured,
    databaseName,
    providerHint,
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
  databaseName: string;
  databaseProviderHint: MysqlProviderHint;
  appUrl: string | undefined;
  corsAllowedOrigins: string[];
  sessionSigningSecret: string;
  sessionTtlHours: number;
  trustProxyHops: number;
  ipGeolocationProvider: 'none' | 'ipwho.is' | 'ipapi.co';
  ipGeolocationTimeoutMs: number;
  totpEncryptionKey: string;
  resendApiKey: string | undefined;
  emailFrom: string | undefined;
  twilioAccountSid: string | undefined;
  twilioAuthToken: string | undefined;
  twilioFromNumber: string | undefined;
  cronSecret: string | undefined;
}

function parseOptionalPositiveInt(raw: string | undefined): number | undefined {
  if (!raw?.trim()) return undefined;
  const n = Number(raw.trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

function parseTrustProxyHops(raw: string | undefined): number {
  if (!raw?.trim()) return 1;
  const n = Number(raw.trim());
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(5, Math.floor(n)));
}

function parseIpGeolocationProvider(raw: string | undefined): 'none' | 'ipwho.is' | 'ipapi.co' {
  const cleaned = (raw ?? 'none').trim().toLowerCase();
  if (cleaned === 'ipwho.is' || cleaned === 'ipwhois') return 'ipwho.is';
  if (cleaned === 'ipapi.co' || cleaned === 'ipapi') return 'ipapi.co';
  return 'none';
}

export function loadServerEnv(): ServerEnv {
  const rejectUnauthorizedEnv = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED?.trim().toLowerCase();
  const parsedDb = parseMysqlDatabaseUrl(process.env.DATABASE_URL, {
    caCertPath: process.env.DATABASE_SSL_CA_PATH,
    caCertPem: process.env.DATABASE_SSL_CA_CERT,
    rejectUnauthorized: rejectUnauthorizedEnv === 'false' ? false : true,
    connectionLimit: parseOptionalPositiveInt(process.env.DATABASE_CONNECTION_LIMIT),
    poolTimeoutSeconds: parseOptionalPositiveInt(process.env.DATABASE_POOL_TIMEOUT_SECONDS),
    connectTimeoutSeconds: parseOptionalPositiveInt(process.env.DATABASE_CONNECT_TIMEOUT_SECONDS),
  });

  const origins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean);

  const normalizedAppUrl = process.env.APP_URL ? normalizeOrigin(process.env.APP_URL) : undefined;
  if (normalizedAppUrl) {
    origins.push(normalizedAppUrl);
  }

  // Render injects PORT dynamically; always prioritize PORT over API_PORT
  const resolvedPort = Number(process.env.PORT || process.env.API_PORT || 4000);
  const geoTimeoutRaw = Number(process.env.IP_GEOLOCATION_TIMEOUT_MS ?? 1800);
  const ipGeolocationTimeoutMs = Number.isFinite(geoTimeoutRaw)
    ? Math.max(400, Math.min(4000, Math.round(geoTimeoutRaw)))
    : 1800;

  const sessionSigningSecret =
    process.env.SESSION_SIGNING_SECRET?.trim() || EPHEMERAL_SIGNING_SECRET;

  return {
    nodeEnv: process.env.NODE_ENV || 'development',
    apiPort: Number.isFinite(resolvedPort) && resolvedPort > 0 ? resolvedPort : 4000,
    databaseUrl: parsedDb.url,
    databaseInvalidReason: parsedDb.invalidReason,
    databaseTlsEnabled: parsedDb.tlsEnabled,
    databaseCaConfigured: parsedDb.caConfigured,
    databaseName: parsedDb.databaseName,
    databaseProviderHint: parsedDb.providerHint,
    appUrl: normalizedAppUrl,
    corsAllowedOrigins: Array.from(new Set(origins)),
    sessionSigningSecret,
    sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 168), // 7 days
    trustProxyHops: parseTrustProxyHops(process.env.TRUST_PROXY_HOPS),
    ipGeolocationProvider: parseIpGeolocationProvider(process.env.IP_GEOLOCATION_PROVIDER),
    ipGeolocationTimeoutMs,
    totpEncryptionKey: process.env.TOTP_ENCRYPTION_KEY?.trim() || sessionSigningSecret,
    resendApiKey: process.env.RESEND_API_KEY?.trim() || undefined,
    emailFrom: process.env.EMAIL_FROM?.trim() || undefined,
    twilioAccountSid: process.env.TWILIO_ACCOUNT_SID?.trim() || undefined,
    twilioAuthToken: process.env.TWILIO_AUTH_TOKEN?.trim() || undefined,
    twilioFromNumber: process.env.TWILIO_FROM_NUMBER?.trim() || undefined,
    cronSecret: process.env.CRON_SECRET?.trim() || undefined,
  };
}

export const serverEnv = loadServerEnv();

export function isDatabaseConfigured(): boolean {
  return Boolean(loadServerEnv().databaseUrl);
}
