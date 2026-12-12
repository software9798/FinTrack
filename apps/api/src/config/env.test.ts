import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { withDatabaseRetry } from './database';
import {
  loadServerEnv,
  materializeMysqlCaCert,
  normalizeOrigin,
  parseMysqlDatabaseUrl,
} from './env';

test('parseMysqlDatabaseUrl accepts valid mysql:// URLs and strips accidental surrounding quotes', () => {
  const plain = parseMysqlDatabaseUrl('mysql://fintrack:secret@127.0.0.1:3306/fintrack_db');
  assert.equal(plain.configured, true);
  assert.equal(plain.url, 'mysql://fintrack:secret@127.0.0.1:3306/fintrack_db');
  assert.equal(plain.databaseName, 'fintrack_db');
  assert.equal(plain.providerHint, 'mysql');

  const quoted = parseMysqlDatabaseUrl('"mysql://fintrack:secret@127.0.0.1:3306/fintrack_db"');
  assert.equal(quoted.configured, true);
  assert.equal(quoted.url, 'mysql://fintrack:secret@127.0.0.1:3306/fintrack_db');
});

test('parseMysqlDatabaseUrl normalizes common MySQL scheme aliases to mysql://', () => {
  assert.equal(
    parseMysqlDatabaseUrl('mysql2://user:pass@localhost:3306/fintrack_db').url,
    'mysql://user:pass@localhost:3306/fintrack_db'
  );
  assert.equal(
    parseMysqlDatabaseUrl('mariadb://user:pass@localhost:3306/fintrack_db').url,
    'mysql://user:pass@localhost:3306/fintrack_db'
  );
  assert.equal(
    parseMysqlDatabaseUrl('jdbc:mysql://user:pass@localhost:3306/fintrack_db').url,
    'mysql://user:pass@localhost:3306/fintrack_db'
  );
});

test('parseMysqlDatabaseUrl supports Oracle Cloud MySQL HeatWave URLs, URL-encoded credentials, strict TLS, CA certs, and pool defaults', () => {
  const oracleUri =
    'mysql://fintrack_app:P%40ss%23w0rd%21@mysql-nlb.sub123.vcn456.oraclevcn.com:3306/fintrack_prod?ssl-mode=VERIFY_IDENTITY';
  const parsedOracle = parseMysqlDatabaseUrl(oracleUri, {
    caCertPath: '/etc/secrets/oracle-mysql-ca.pem',
    connectionLimit: 5,
  });

  assert.equal(parsedOracle.configured, true);
  assert.equal(parsedOracle.providerHint, 'oracle-mysql-heatwave');
  assert.equal(parsedOracle.databaseName, 'fintrack_prod');
  assert.equal(parsedOracle.tlsEnabled, true);
  assert.equal(parsedOracle.caConfigured, true);
  assert.ok(parsedOracle.url?.includes('P%40ss%23w0rd%21'));
  assert.ok(parsedOracle.url?.includes('sslaccept=strict'));
  assert.ok(parsedOracle.url?.includes('sslcert=%2Fetc%2Fsecrets%2Foracle-mysql-ca.pem'));
  assert.ok(parsedOracle.url?.includes('connection_limit=5'));
  assert.ok(parsedOracle.url?.includes('pool_timeout=20'));
  assert.ok(parsedOracle.url?.includes('connect_timeout=15'));
  assert.equal(parsedOracle.url?.includes('ssl-mode='), false);
});

test('parseMysqlDatabaseUrl preserves optional Aiven MySQL 8 compatibility and materializes inline/base64 PEM CA certs', () => {
  const aivenUri =
    'mysql://avnadmin:secretpass@mysql-fintrack-demo.aivencloud.com:21850/defaultdb?ssl-mode=REQUIRED';
  const parsedAiven = parseMysqlDatabaseUrl(aivenUri);
  assert.equal(parsedAiven.configured, true);
  assert.equal(parsedAiven.providerHint, 'aiven-mysql');
  assert.equal(parsedAiven.databaseName, 'defaultdb');
  assert.equal(parsedAiven.tlsEnabled, true);
  assert.ok(parsedAiven.url?.includes('sslaccept=strict'));
  assert.equal(parsedAiven.url?.includes('ssl-mode='), false);

  // Inline / Base64 PEM CA certificate support
  const samplePem = '-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A\n-----END CERTIFICATE-----';
  const base64Pem = Buffer.from(samplePem, 'utf8').toString('base64');
  const caPath = materializeMysqlCaCert(base64Pem);
  assert.ok(caPath && fs.existsSync(caPath));
  assert.ok(fs.readFileSync(caPath, 'utf8').includes('-----BEGIN CERTIFICATE-----'));

  const withInlineCa = parseMysqlDatabaseUrl(aivenUri, { caCertPem: base64Pem });
  assert.equal(withInlineCa.tlsEnabled, true);
  assert.equal(withInlineCa.caConfigured, true);
  assert.ok(withInlineCa.url?.includes('sslcert='));
});

test('parseMysqlDatabaseUrl strictly prohibits disabling TLS certificate validation', () => {
  const withDisabledFlag = parseMysqlDatabaseUrl(
    'mysql://fintrack_app:secret@db.oraclecloud.com:3306/fintrack_db?ssl-mode=REQUIRED',
    { rejectUnauthorized: false }
  );
  assert.equal(withDisabledFlag.configured, false);
  assert.match(withDisabledFlag.invalidReason ?? '', /prohibited|strict TLS/i);

  const withAcceptInvalid = parseMysqlDatabaseUrl(
    'mysql://fintrack_app:secret@db.oraclecloud.com:3306/fintrack_db?sslaccept=accept_invalid_certs'
  );
  assert.equal(withAcceptInvalid.configured, false);
  assert.match(withAcceptInvalid.invalidReason ?? '', /accept_invalid_certs/i);

  const withSslDisabled = parseMysqlDatabaseUrl(
    'mysql://fintrack_app:secret@db.oraclecloud.com:3306/fintrack_db?ssl-mode=DISABLED'
  );
  assert.equal(withSslDisabled.configured, false);
  assert.match(withSslDisabled.invalidReason ?? '', /Disabling TLS/i);
});

test('loadServerEnv prioritizes Render PORT over API_PORT and normalizes CORS origins', () => {
  const origPort = process.env.PORT;
  const origApiPort = process.env.API_PORT;
  const origCors = process.env.CORS_ALLOWED_ORIGINS;
  const origAppUrl = process.env.APP_URL;

  try {
    process.env.PORT = '10000';
    process.env.API_PORT = '4000';
    process.env.CORS_ALLOWED_ORIGINS = 'https://fintrack.vercel.app/, https://app.fintrack.io/';
    process.env.APP_URL = 'https://fintrack.vercel.app/';

    const env = loadServerEnv();
    assert.equal(env.apiPort, 10000);
    assert.equal(normalizeOrigin('https://fintrack.vercel.app///'), 'https://fintrack.vercel.app');
    assert.deepEqual(env.corsAllowedOrigins, [
      'https://fintrack.vercel.app',
      'https://app.fintrack.io',
    ]);
  } finally {
    if (origPort === undefined) delete process.env.PORT;
    else process.env.PORT = origPort;
    if (origApiPort === undefined) delete process.env.API_PORT;
    else process.env.API_PORT = origApiPort;
    if (origCors === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
    else process.env.CORS_ALLOWED_ORIGINS = origCors;
    if (origAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = origAppUrl;
  }
});

test('parseMysqlDatabaseUrl rejects missing, placeholder, and non-mysql protocols safely', () => {
  assert.equal(parseMysqlDatabaseUrl(undefined).configured, false);
  assert.equal(parseMysqlDatabaseUrl('').configured, false);
  assert.equal(parseMysqlDatabaseUrl('MY_DATABASE_URL').configured, false);
  assert.equal(
    parseMysqlDatabaseUrl('mysql://YOUR_MYSQL_USER:YOUR_MYSQL_PASSWORD@localhost:3306/fintrack_db')
      .configured,
    false
  );
  assert.equal(
    parseMysqlDatabaseUrl('mysql://fintrack_app:YOUR_ORACLE_PASSWORD@host.oraclecloud.com:3306/fintrack_db')
      .configured,
    false
  );

  const pg = parseMysqlDatabaseUrl('postgresql://user:pass@localhost:5432/fintrack_db');
  assert.equal(pg.configured, false);
  assert.equal(pg.url, undefined);
  assert.match(pg.invalidReason ?? '', /mysql:\/\//);

  const bareHost = parseMysqlDatabaseUrl('localhost:3306/fintrack_db');
  assert.equal(bareHost.configured, false);
  assert.match(bareHost.invalidReason ?? '', /mysql:\/\//);
});

test('withDatabaseRetry retries transient MySQL connectivity errors and succeeds with bounded backoff', async () => {
  let attempts = 0;
  const result = await withDatabaseRetry(
    async () => {
      attempts += 1;
      if (attempts < 3) {
        const err = Object.assign(new Error("Can't reach database server"), { code: 'P1001' });
        throw err;
      }
      return 'connected';
    },
    { maxAttempts: 3, baseDelayMs: 50 }
  );
  assert.equal(result, 'connected');
  assert.equal(attempts, 3);

  // Non-transient errors fail immediately without unnecessary retries
  let fatalAttempts = 0;
  await assert.rejects(
    () =>
      withDatabaseRetry(
        async () => {
          fatalAttempts += 1;
          throw new Error('Access denied for user');
        },
        { maxAttempts: 3, baseDelayMs: 50 }
      ),
    /Access denied/
  );
  assert.equal(fatalAttempts, 1);
});

test('normalizeApiOrigin accepts valid http(s) origins and safely falls back to same-origin on invalid values', async () => {
  const { normalizeApiOrigin } = await import('../../../web/src/services/apiBaseUrl');

  assert.equal(normalizeApiOrigin('https://fintrack-api.onrender.com'), 'https://fintrack-api.onrender.com');
  assert.equal(normalizeApiOrigin('https://fintrack-api.onrender.com///'), 'https://fintrack-api.onrender.com');
  assert.equal(normalizeApiOrigin('http://localhost:4000/'), 'http://localhost:4000');
  assert.equal(normalizeApiOrigin('https://api.example.com/v1/'), 'https://api.example.com/v1');
  assert.equal(normalizeApiOrigin(''), '');
  assert.equal(normalizeApiOrigin(undefined), '');
  assert.equal(normalizeApiOrigin('invalid-not-a-url'), '');
  assert.equal(normalizeApiOrigin('javascript:alert(1)'), '');
});
