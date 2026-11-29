import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMysqlDatabaseUrl } from './env';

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
