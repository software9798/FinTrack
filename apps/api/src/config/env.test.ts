import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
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

  const quoted = parseMysqlDatabaseUrl('"mysql://fintrack:secret@127.0.0.1:3306/fintrack_db"');
  assert.equal(quoted.configured, true);
  assert.equal(quoted.url, 'mysql://fintrack:secret@127.0.0.1:3306/fintrack_db');
});

test('parseMysqlDatabaseUrl normalizes common MySQL scheme aliases to mysql://', () => {
  assert.equal(
    parseMysqlDatabaseUrl('mysql2://user:pass@db.example.com:3306/fintrack_db').url,
    'mysql://user:pass@db.example.com:3306/fintrack_db'
  );
  assert.equal(
    parseMysqlDatabaseUrl('mariadb://user:pass@db.example.com:3306/fintrack_db').url,
    'mysql://user:pass@db.example.com:3306/fintrack_db'
  );
  assert.equal(
    parseMysqlDatabaseUrl('jdbc:mysql://user:pass@db.example.com:3306/fintrack_db').url,
    'mysql://user:pass@db.example.com:3306/fintrack_db'
  );
});

test('parseMysqlDatabaseUrl translates Aiven MySQL 8 TLS parameters and materializes CA certs for Prisma', () => {
  const aivenUri =
    'mysql://avnadmin:secretpass@mysql-fintrack-demo.aivencloud.com:21850/defaultdb?ssl-mode=REQUIRED';
  const parsedAiven = parseMysqlDatabaseUrl(aivenUri);
  assert.equal(parsedAiven.configured, true);
  assert.equal(parsedAiven.tlsEnabled, true);
  assert.ok(parsedAiven.url?.includes('sslaccept=strict'));
  assert.equal(parsedAiven.url?.includes('ssl-mode='), false);

  // Render Secret File path support
  const withSecretPath = parseMysqlDatabaseUrl(aivenUri, {
    caCertPath: '/etc/secrets/aiven-ca.pem',
  });
  assert.equal(withSecretPath.caConfigured, true);
  assert.ok(withSecretPath.url?.includes('sslcert=%2Fetc%2Fsecrets%2Faiven-ca.pem'));
  assert.ok(withSecretPath.url?.includes('sslaccept=strict'));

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

  const pg = parseMysqlDatabaseUrl('postgresql://user:pass@localhost:5432/fintrack_db');
  assert.equal(pg.configured, false);
  assert.equal(pg.url, undefined);
  assert.match(pg.invalidReason ?? '', /mysql:\/\//);

  const bareHost = parseMysqlDatabaseUrl('localhost:3306/fintrack_db');
  assert.equal(bareHost.configured, false);
  assert.match(bareHost.invalidReason ?? '', /mysql:\/\//);
});
