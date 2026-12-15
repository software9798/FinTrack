/**
 * Pure failure classifier for `prisma migrate deploy` output.
 *
 * Distinguishes transient database connectivity failures (safe to retry with
 * bounded backoff) from permanent Prisma/MySQL migration, schema, constraint,
 * or authentication errors (must fail immediately without retrying).
 *
 * Never triggers automatic `prisma migrate resolve`, `prisma migrate reset`,
 * or destructive SQL.
 */

export interface PrismaDeployFailureClassification {
  retryable: boolean;
  category: 'transient' | 'permanent' | 'unknown';
  matchedCode?: string;
  reason: string;
  operatorGuidance: string;
}

interface PatternRule {
  code: string;
  pattern: RegExp;
  reason: string;
  guidance?: string;
}

const PERMANENT_RULES: PatternRule[] = [
  {
    code: 'P3009',
    pattern: /\bP3009\b/i,
    reason: 'Target database contains a previously failed migration record in `_prisma_migrations`.',
    guidance:
      'Inspect `_prisma_migrations` and the database schema manually, reconcile the partially applied SQL safely, then resolve manually after verification. Never auto-reset production databases.',
  },
  {
    code: 'P3018',
    pattern: /\bP3018\b/i,
    reason: 'A Prisma migration failed to apply cleanly against MySQL.',
    guidance:
      'Inspect the failing SQL statement and MySQL error code above, fix the migration SQL cleanly, and verify on an isolated MySQL 8.4 database before redeploying.',
  },
  {
    code: 'P3005',
    pattern: /\bP3005\b/i,
    reason: 'The target database schema is not empty and lacks Prisma baseline history.',
  },
  {
    code: 'P3006',
    pattern: /\bP3006\b/i,
    reason: 'A migration failed to apply cleanly to the shadow database.',
  },
  {
    code: 'P3008',
    pattern: /\bP3008\b/i,
    reason: 'Migration is already recorded as applied in `_prisma_migrations`.',
  },
  {
    code: 'P3014',
    pattern: /\bP3014\b|\bP3015\b|\bP3016\b|\bP3019\b|\bP3020\b|\bP3021\b|\bP3022\b/i,
    reason: 'Prisma Migrate encountered a permanent migration configuration or provider error.',
  },
  {
    code: 'P1000',
    pattern: /\bP1000\b/i,
    reason: 'Database authentication failed (invalid username, password, or TLS credentials).',
    guidance: 'Verify `DATABASE_URL` credentials and TLS CA certificate configuration.',
  },
  {
    code: 'P1003',
    pattern: /\bP1003\b/i,
    reason: 'Target MySQL database does not exist on the server.',
    guidance: 'Verify the database name in `DATABASE_URL` exists on the MySQL server.',
  },
  {
    code: 'P1010',
    pattern: /\bP1010\b/i,
    reason: 'Database user was denied access to the target MySQL schema.',
    guidance: 'Verify GRANT privileges for the configured MySQL user.',
  },
  {
    code: 'P1012',
    pattern: /\bP1012\b/i,
    reason: 'Prisma schema validation error.',
  },
  {
    code: 'MYSQL_1826',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1826\b|Duplicate foreign key constraint name/i,
    reason: 'MySQL Error 1826: Duplicate foreign key constraint name.',
    guidance:
      'Ensure any replacement foreign key drops the existing constraint in a separate `ALTER TABLE` statement before adding the new constraint.',
  },
  {
    code: 'MYSQL_1050',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1050\b|Table\s+['"`][^'"`]+['"`]\s+already exists/i,
    reason: 'MySQL Error 1050: Table already exists.',
  },
  {
    code: 'MYSQL_1060',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1060\b|Duplicate column name/i,
    reason: 'MySQL Error 1060: Duplicate column name.',
  },
  {
    code: 'MYSQL_1061',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1061\b|Duplicate key name/i,
    reason: 'MySQL Error 1061: Duplicate index or key name.',
  },
  {
    code: 'MYSQL_1062',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1062\b|Duplicate entry/i,
    reason: 'MySQL Error 1062: Duplicate unique key entry.',
  },
  {
    code: 'MYSQL_1064',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1064\b|You have an error in your SQL syntax/i,
    reason: 'MySQL Error 1064: SQL syntax error in migration.',
  },
  {
    code: 'MYSQL_1091',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1091\b|Can't DROP\s+['"`][^'"`]+['"`]/i,
    reason: 'MySQL Error 1091: Cannot drop non-existent column, index, or foreign key.',
  },
  {
    code: 'MYSQL_1215',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1215\b|Cannot add foreign key constraint/i,
    reason: 'MySQL Error 1215: Cannot add foreign key constraint.',
  },
  {
    code: 'MYSQL_1265',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1265\b|Data truncated for column/i,
    reason: 'MySQL Error 1265: Data truncated during column type or ENUM conversion.',
  },
  {
    code: 'MYSQL_1553',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1553\b|needed in a foreign key constraint/i,
    reason: 'MySQL Error 1553: Cannot drop index required by an active foreign key constraint.',
  },
  {
    code: 'MYSQL_1822',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1822\b|Failed to add the foreign key constraint/i,
    reason: 'MySQL Error 1822: Missing index on referenced table for foreign key constraint.',
  },
  {
    code: 'MYSQL_3750',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)3750\b|without a primary key/i,
    reason: 'MySQL Error 3750: Table must define an explicit PRIMARY KEY (sql_require_primary_key).',
  },
  {
    code: 'MYSQL_3780',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)3780\b|are incompatible/i,
    reason: 'MySQL Error 3780: Referencing and referenced foreign key column types are incompatible.',
  },
  {
    code: 'TIDB_COMMON_HANDLE',
    pattern: /not supported in CommonHandle/i,
    reason:
      'TiDB storage engine rejected a CommonHandle clustered-index scan (typically mocktikv reading Prisma `_prisma_migrations` with VARCHAR(36) primary key).',
    guidance:
      'Use a real TiDB + TiKV + PD cluster (--store=tikv) or TiDB Cloud Starter instead of the legacy mocktikv storage engine. Do not weaken clustered-index settings or delete `_prisma_migrations`.',
  },
  {
    code: 'TIDB_8200',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)8200\b|Unsupported multi schema change|Unsupported modify column|Unsupported DDL/i,
    reason: 'TiDB Error 8200: Unsupported DDL or multi-schema change statement.',
    guidance:
      'Split multi-clause ALTER TABLE operations into single-operation statements and use column swaps instead of in-place ENUM shrinking/reordering.',
  },
  {
    code: 'MYSQL_1054',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1054\b|Unknown column\s+['"`][^'"`]+['"`]/i,
    reason: 'MySQL/TiDB Error 1054: Unknown column referenced in SQL migration.',
  },
  {
    code: 'MYSQL_1072',
    pattern: /\b(?:Error\s*code\s*:?\s*|errno\s*:?\s*|ERROR\s+)1072\b|Key column\s+['"`][^'"`]+['"`]\s+doesn't exist in table/i,
    reason: 'MySQL/TiDB Error 1072: Index references a column that does not yet exist in the table.',
  },
];

const TRANSIENT_RULES: PatternRule[] = [
  {
    code: 'P1001',
    pattern: /\bP1001\b|Can't reach database server/i,
    reason: 'Database server is temporarily unreachable (P1001).',
  },
  {
    code: 'P1002',
    pattern: /\bP1002\b|database server.*timed out/i,
    reason: 'Connection to the database server timed out (P1002).',
  },
  {
    code: 'P1008',
    pattern: /\bP1008\b|Operations timed out/i,
    reason: 'Database operation timed out (P1008).',
  },
  {
    code: 'P1017',
    pattern: /\bP1017\b|Server has closed the connection/i,
    reason: 'Database server closed the connection unexpectedly (P1017).',
  },
  {
    code: 'P2024',
    pattern: /\bP2024\b|Timed out fetching a new connection from the connection pool/i,
    reason: 'Connection pool timeout (P2024).',
  },
  {
    code: 'NETWORK_ERROR',
    pattern:
      /\b(?:ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|EPIPE|EHOSTUNREACH|ENETUNREACH)\b|Can't connect to MySQL server|Lost connection to MySQL server|MySQL server has gone away|Too many connections|Connection timed out|region is unavailable|TiKV server timeout|TLS handshake/i,
    reason: 'Transient network, TLS handshake, or TiDB Cloud Starter cold-wake interruption.',
  },
];

const DEFAULT_PERMANENT_GUIDANCE =
  'Automatic retries and automatic `prisma migrate resolve` / `prisma migrate reset` are disabled to protect data integrity. Inspect the error output above and fix the root cause before redeploying.';

export function classifyPrismaMigrateFailure(
  combinedOutput: string
): PrismaDeployFailureClassification {
  const normalized = combinedOutput || '';

  // Always check permanent migration/schema/constraint/auth errors first so they
  // fail immediately and are never masked by generic messages or retried.
  for (const rule of PERMANENT_RULES) {
    if (rule.pattern.test(normalized)) {
      return {
        retryable: false,
        category: 'permanent',
        matchedCode: rule.code,
        reason: rule.reason,
        operatorGuidance: rule.guidance || DEFAULT_PERMANENT_GUIDANCE,
      };
    }
  }

  for (const rule of TRANSIENT_RULES) {
    if (rule.pattern.test(normalized)) {
      return {
        retryable: true,
        category: 'transient',
        matchedCode: rule.code,
        reason: rule.reason,
        operatorGuidance: 'Will retry with bounded backoff up to the configured attempt limit.',
      };
    }
  }

  return {
    retryable: false,
    category: 'unknown',
    reason: 'Unrecognized Prisma migration error; failing immediately instead of blindly retrying.',
    operatorGuidance: DEFAULT_PERMANENT_GUIDANCE,
  };
}
