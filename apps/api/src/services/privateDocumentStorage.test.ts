import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { DocumentSecurityError } from './documentSecurity';
import {
  buildObjectStorageKey,
  buildR2ObjectKey,
  deletePrivateFileIfExists,
  getConfiguredStorageDriver,
  getDocumentStorageStatus,
  readPrivateFile,
  resolveObjectStorageConfig,
  resolveR2StorageConfig,
  setS3ClientForTesting,
  writePrivateFile,
} from './privateDocumentStorage';

const ENV_KEYS = [
  'NODE_ENV',
  'ALLOW_LOCAL_STORAGE_IN_PRODUCTION',
  'DOCUMENT_STORAGE_DRIVER',
  'SUPABASE_PROJECT_REF',
  'CLOUDFLARE_R2_ACCOUNT_ID',
  'DOCUMENT_S3_BUCKET',
  'DOCUMENT_S3_REGION',
  'DOCUMENT_S3_ENDPOINT',
  'DOCUMENT_S3_FORCE_PATH_STYLE',
  'DOCUMENT_S3_ACCESS_KEY_ID',
  'DOCUMENT_S3_SECRET_ACCESS_KEY',
  'DOCUMENT_S3_PREFIX',
] as const;

function withEnv(overrides: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>, fn: () => Promise<void> | void) {
  const backup: Record<string, string | undefined> = {};
  for (const key of ENV_KEYS) {
    backup[key] = process.env[key];
    if (key in overrides) {
      const val = overrides[key];
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  }
  const restore = () => {
    setS3ClientForTesting(null);
    for (const key of ENV_KEYS) {
      if (backup[key] === undefined) delete process.env[key];
      else process.env[key] = backup[key];
    }
  };
  try {
    const result = fn();
    if (result && typeof (result as Promise<void>).then === 'function') {
      return (result as Promise<void>).finally(restore);
    }
    restore();
  } catch (err) {
    restore();
    throw err;
  }
}

test('Supabase Storage S3 config validates endpoint path, region, forcePathStyle, HTTPS, and requires no Cloudflare credentials', () => {
  withEnv(
    {
      NODE_ENV: 'production',
      DOCUMENT_STORAGE_DRIVER: 'supabase',
      CLOUDFLARE_R2_ACCOUNT_ID: undefined,
      DOCUMENT_S3_BUCKET: 'fintrack-documents',
      DOCUMENT_S3_REGION: 'ap-southeast-1',
      DOCUMENT_S3_ENDPOINT: 'https://proj123abc.storage.supabase.co/storage/v1/s3/',
      DOCUMENT_S3_FORCE_PATH_STYLE: 'true',
      DOCUMENT_S3_ACCESS_KEY_ID: 'supa_access_key',
      DOCUMENT_S3_SECRET_ACCESS_KEY: 'supa_secret_key',
      DOCUMENT_S3_PREFIX: 'documents',
    },
    () => {
      const cfg = resolveObjectStorageConfig();
      assert.equal(cfg.driver, 'supabase');
      assert.equal(cfg.bucket, 'fintrack-documents');
      assert.equal(cfg.region, 'ap-southeast-1');
      // Must preserve `/storage/v1/s3` path (and trim trailing slash)
      assert.equal(cfg.endpoint, 'https://proj123abc.storage.supabase.co/storage/v1/s3');
      assert.equal(cfg.forcePathStyle, true);
      assert.equal(cfg.keyPrefix, 'documents');

      const health = getDocumentStorageStatus();
      assert.equal(health.driver, 'supabase');
      assert.equal(health.configured, true);
      assert.equal(health.region, 'ap-southeast-1');
      assert.equal(health.forcePathStyle, true);
      assert.equal(health.bucketConfigured, true);
      assert.equal(health.endpointConfigured, true);
    }
  );

  // Supports optional SUPABASE_PROJECT_REF derivation without Cloudflare vars
  withEnv(
    {
      DOCUMENT_STORAGE_DRIVER: 'supabase',
      SUPABASE_PROJECT_REF: 'fintrackprodref',
      DOCUMENT_S3_BUCKET: 'fintrack-documents',
      DOCUMENT_S3_REGION: 'ap-southeast-1',
      DOCUMENT_S3_ENDPOINT: undefined,
      DOCUMENT_S3_ACCESS_KEY_ID: 'supa_key',
      DOCUMENT_S3_SECRET_ACCESS_KEY: 'supa_secret',
    },
    () => {
      const cfg = resolveObjectStorageConfig();
      assert.equal(cfg.endpoint, 'https://fintrackprodref.storage.supabase.co/storage/v1/s3');
    }
  );

  // Rejects region "auto" for Supabase (must be actual project region for AWS SigV4)
  withEnv(
    {
      DOCUMENT_STORAGE_DRIVER: 'supabase',
      DOCUMENT_S3_BUCKET: 'fintrack-documents',
      DOCUMENT_S3_REGION: 'auto',
      DOCUMENT_S3_ENDPOINT: 'https://proj123abc.storage.supabase.co/storage/v1/s3',
      DOCUMENT_S3_ACCESS_KEY_ID: 'supa_key',
      DOCUMENT_S3_SECRET_ACCESS_KEY: 'supa_secret',
    },
    () => {
      assert.throws(
        () => resolveObjectStorageConfig(),
        (err: unknown) => err instanceof DocumentSecurityError && err.code === 'STORAGE_NOT_CONFIGURED'
      );
    }
  );

  // Rejects Supabase project URL missing /storage/v1/s3 path
  withEnv(
    {
      DOCUMENT_STORAGE_DRIVER: 'supabase',
      DOCUMENT_S3_BUCKET: 'fintrack-documents',
      DOCUMENT_S3_REGION: 'ap-southeast-1',
      DOCUMENT_S3_ENDPOINT: 'https://proj123abc.storage.supabase.co',
      DOCUMENT_S3_ACCESS_KEY_ID: 'supa_key',
      DOCUMENT_S3_SECRET_ACCESS_KEY: 'supa_secret',
    },
    () => {
      assert.throws(
        () => resolveObjectStorageConfig(),
        (err: unknown) => err instanceof DocumentSecurityError && err.code === 'INVALID_STORAGE_ENDPOINT'
      );
    }
  );

  // Rejects forcePathStyle=false for Supabase S3
  withEnv(
    {
      DOCUMENT_STORAGE_DRIVER: 'supabase',
      DOCUMENT_S3_BUCKET: 'fintrack-documents',
      DOCUMENT_S3_REGION: 'ap-southeast-1',
      DOCUMENT_S3_ENDPOINT: 'https://proj123abc.storage.supabase.co/storage/v1/s3',
      DOCUMENT_S3_FORCE_PATH_STYLE: 'false',
      DOCUMENT_S3_ACCESS_KEY_ID: 'supa_key',
      DOCUMENT_S3_SECRET_ACCESS_KEY: 'supa_secret',
    },
    () => {
      assert.throws(
        () => resolveObjectStorageConfig(),
        (err: unknown) => err instanceof DocumentSecurityError && err.code === 'INVALID_STORAGE_CONFIG'
      );
    }
  );

  // Rejects insecure HTTP endpoint in production
  withEnv(
    {
      NODE_ENV: 'production',
      DOCUMENT_STORAGE_DRIVER: 'supabase',
      DOCUMENT_S3_BUCKET: 'fintrack-documents',
      DOCUMENT_S3_REGION: 'ap-southeast-1',
      DOCUMENT_S3_ENDPOINT: 'http://proj123abc.storage.supabase.co/storage/v1/s3',
      DOCUMENT_S3_ACCESS_KEY_ID: 'supa_key',
      DOCUMENT_S3_SECRET_ACCESS_KEY: 'supa_secret',
    },
    () => {
      assert.throws(
        () => resolveObjectStorageConfig(),
        (err: unknown) => err instanceof DocumentSecurityError && err.code === 'INSECURE_STORAGE_ENDPOINT'
      );
    }
  );
});

test('Production never silently falls back to ephemeral local filesystem storage', async () => {
  // Unset driver in production defaults to supabase and reports unconfigured instead of writing to local disk
  withEnv(
    {
      NODE_ENV: 'production',
      ALLOW_LOCAL_STORAGE_IN_PRODUCTION: undefined,
      DOCUMENT_STORAGE_DRIVER: undefined,
      DOCUMENT_S3_BUCKET: undefined,
      DOCUMENT_S3_REGION: undefined,
      DOCUMENT_S3_ENDPOINT: undefined,
      DOCUMENT_S3_ACCESS_KEY_ID: undefined,
      DOCUMENT_S3_SECRET_ACCESS_KEY: undefined,
    },
    () => {
      assert.equal(getConfiguredStorageDriver(), 'supabase');
      const health = getDocumentStorageStatus();
      assert.equal(health.driver, 'supabase');
      assert.equal(health.configured, false);
    }
  );

  // Explicit DOCUMENT_STORAGE_DRIVER=local in production is blocked with 503 EPHEMERAL_STORAGE_FORBIDDEN
  await withEnv(
    {
      NODE_ENV: 'production',
      ALLOW_LOCAL_STORAGE_IN_PRODUCTION: undefined,
      DOCUMENT_STORAGE_DRIVER: 'local',
    },
    async () => {
      const health = getDocumentStorageStatus();
      assert.equal(health.driver, 'local');
      assert.equal(health.configured, false);

      await assert.rejects(
        () =>
          writePrivateFile({
            workspaceKey: 'personal:default',
            extension: 'pdf',
            buffer: Buffer.from('%PDF-1.7\n'),
          }),
        (err: unknown) =>
          err instanceof DocumentSecurityError &&
          err.code === 'EPHEMERAL_STORAGE_FORBIDDEN' &&
          err.statusCode === 503
      );
    }
  );

  // Unknown driver fails explicitly instead of falling back to local
  withEnv(
    {
      DOCUMENT_STORAGE_DRIVER: 'unknown-provider',
    },
    () => {
      assert.throws(
        () => getConfiguredStorageDriver(),
        (err: unknown) => err instanceof DocumentSecurityError && err.code === 'INVALID_STORAGE_DRIVER'
      );
      const health = getDocumentStorageStatus();
      assert.equal(health.driver, 'invalid');
      assert.equal(health.configured, false);
      assert.equal(health.message.includes('unknown-provider'), false);
    }
  );
});

test('Supabase Storage S3 driver stores, reads, deletes private documents and maps upstream errors gracefully', async () => {
  await withEnv(
    {
      NODE_ENV: 'production',
      DOCUMENT_STORAGE_DRIVER: 'supabase',
      DOCUMENT_S3_BUCKET: 'fintrack-documents',
      DOCUMENT_S3_REGION: 'ap-southeast-1',
      DOCUMENT_S3_ENDPOINT: 'https://proj123abc.storage.supabase.co/storage/v1/s3',
      DOCUMENT_S3_FORCE_PATH_STYLE: 'true',
      DOCUMENT_S3_ACCESS_KEY_ID: 'supa_key_id',
      DOCUMENT_S3_SECRET_ACCESS_KEY: 'supa_secret_val',
      DOCUMENT_S3_PREFIX: 'documents',
    },
    async () => {
      const store = new Map<string, { body: Buffer; contentType?: string; cacheControl?: string; metadata?: Record<string, string> }>();

      setS3ClientForTesting({
        async send(command: unknown) {
          if (command instanceof PutObjectCommand) {
            const input = command.input;
            assert.equal(input.Bucket, 'fintrack-documents');
            assert.ok(input.Key?.startsWith('documents/personal_user-7/'));
            assert.equal(input.ACL, undefined, 'Must never set a public ACL on private Supabase bucket');
            store.set(input.Key!, {
              body: Buffer.from(input.Body as Uint8Array),
              contentType: input.ContentType,
              cacheControl: input.CacheControl,
              metadata: input.Metadata,
            });
            return {};
          }
          if (command instanceof GetObjectCommand) {
            const found = store.get(command.input.Key!);
            if (!found) {
              const err = new Error('NoSuchKey') as Error & { name: string; $metadata: { httpStatusCode: number } };
              err.name = 'NoSuchKey';
              err.$metadata = { httpStatusCode: 404 };
              throw err;
            }
            return {
              Body: {
                async transformToByteArray() {
                  return new Uint8Array(found.body);
                },
              },
            };
          }
          if (command instanceof DeleteObjectCommand) {
            store.delete(command.input.Key!);
            return {};
          }
          throw new Error('Unexpected S3 command');
        },
      });

      const samplePdf = Buffer.from('%PDF-1.7\nFinTrack Supabase Private Receipt\n', 'utf8');
      const written = await writePrivateFile({
        workspaceKey: 'personal:user-7',
        extension: 'pdf',
        mimeType: 'application/pdf',
        buffer: samplePdf,
      });

      assert.ok(written.absolutePath.startsWith('supabase://fintrack-documents/documents/'));
      const storedEntry = store.get(`documents/${written.storageKey}`);
      assert.ok(storedEntry);
      assert.equal(storedEntry.contentType, 'application/pdf');
      assert.equal(storedEntry.cacheControl, 'private, no-store, max-age=0');
      assert.equal(storedEntry.metadata?.workspacekey, 'personal:user-7');

      const fetched = await readPrivateFile(written.storageKey);
      assert.deepEqual(fetched, samplePdf);

      await deletePrivateFileIfExists(written.storageKey);
      await assert.rejects(
        () => readPrivateFile(written.storageKey),
        (err: unknown) => err instanceof DocumentSecurityError && err.code === 'FILE_NOT_FOUND'
      );

      // Traversal keys are strictly blocked before reaching Supabase S3
      assert.throws(
        () => buildObjectStorageKey('../secret.env', 'documents'),
        (err: unknown) => err instanceof DocumentSecurityError && err.code === 'PATH_TRAVERSAL_BLOCKED'
      );

      // Auth & connection failures map gracefully to 503 DocumentSecurityError without leaking secrets
      setS3ClientForTesting({
        async send() {
          const err = new Error('SignatureDoesNotMatch') as Error & { name: string; $metadata: { httpStatusCode: number } };
          err.name = 'SignatureDoesNotMatch';
          err.$metadata = { httpStatusCode: 403 };
          throw err;
        },
      });
      await assert.rejects(
        () =>
          writePrivateFile({
            workspaceKey: 'personal:user-7',
            extension: 'pdf',
            buffer: samplePdf,
          }),
        (err: unknown) =>
          err instanceof DocumentSecurityError &&
          err.code === 'STORAGE_AUTH_ERROR' &&
          err.statusCode === 503
      );

      setS3ClientForTesting({
        async send() {
          const err = new Error('connect ECONNREFUSED') as Error & { code: string };
          err.code = 'ECONNREFUSED';
          throw err;
        },
      });
      await assert.rejects(
        () =>
          writePrivateFile({
            workspaceKey: 'personal:user-7',
            extension: 'pdf',
            buffer: samplePdf,
          }),
        (err: unknown) =>
          err instanceof DocumentSecurityError &&
          err.code === 'STORAGE_UNAVAILABLE' &&
          err.statusCode === 503
      );
    }
  );
});

test('Cloudflare R2 config remains backward compatible: validates required fields, enforces HTTPS endpoint, and derives endpoint from account ID', () => {
  withEnv(
    {
      DOCUMENT_STORAGE_DRIVER: 'r2',
      CLOUDFLARE_R2_ACCOUNT_ID: 'acc123456789',
      DOCUMENT_S3_BUCKET: 'fintrack-private-docs',
      DOCUMENT_S3_REGION: undefined,
      DOCUMENT_S3_ENDPOINT: undefined,
      DOCUMENT_S3_ACCESS_KEY_ID: 'r2_access_key_test',
      DOCUMENT_S3_SECRET_ACCESS_KEY: 'r2_secret_key_test',
      DOCUMENT_S3_PREFIX: 'documents',
    },
    () => {
      const cfg = resolveR2StorageConfig();
      assert.equal(cfg.bucket, 'fintrack-private-docs');
      assert.equal(cfg.region, 'auto');
      assert.equal(cfg.endpoint, 'https://acc123456789.r2.cloudflarestorage.com');
      assert.equal(cfg.keyPrefix, 'documents');

      const health = getDocumentStorageStatus();
      assert.equal(health.driver, 'r2');
      assert.equal(health.configured, true);
      assert.equal(health.bucketConfigured, true);
      assert.equal(health.endpointConfigured, true);
    }
  );

  // Missing credentials must throw STORAGE_NOT_CONFIGURED (503)
  withEnv(
    {
      DOCUMENT_STORAGE_DRIVER: 'r2',
      CLOUDFLARE_R2_ACCOUNT_ID: undefined,
      DOCUMENT_S3_BUCKET: 'fintrack-private-docs',
      DOCUMENT_S3_ENDPOINT: undefined,
      DOCUMENT_S3_ACCESS_KEY_ID: undefined,
      DOCUMENT_S3_SECRET_ACCESS_KEY: undefined,
    },
    () => {
      assert.throws(
        () => resolveR2StorageConfig(),
        (err: unknown) => err instanceof DocumentSecurityError && err.code === 'STORAGE_NOT_CONFIGURED'
      );
      const health = getDocumentStorageStatus();
      assert.equal(health.driver, 'r2');
      assert.equal(health.configured, false);
    }
  );

  // Non-HTTPS public endpoint must be rejected
  withEnv(
    {
      DOCUMENT_STORAGE_DRIVER: 'r2',
      DOCUMENT_S3_BUCKET: 'fintrack-private-docs',
      DOCUMENT_S3_ENDPOINT: 'http://acc123.r2.cloudflarestorage.com',
      DOCUMENT_S3_ACCESS_KEY_ID: 'k',
      DOCUMENT_S3_SECRET_ACCESS_KEY: 's',
    },
    () => {
      assert.throws(
        () => resolveR2StorageConfig(),
        (err: unknown) => err instanceof DocumentSecurityError && err.code === 'INSECURE_STORAGE_ENDPOINT'
      );
    }
  );
});

test('Cloudflare R2 driver stores, reads, deletes private documents and blocks traversal object keys', async () => {
  await withEnv(
    {
      DOCUMENT_STORAGE_DRIVER: 'r2',
      DOCUMENT_S3_BUCKET: 'fintrack-private-docs',
      DOCUMENT_S3_REGION: 'auto',
      DOCUMENT_S3_ENDPOINT: 'https://acc123456789.r2.cloudflarestorage.com',
      DOCUMENT_S3_ACCESS_KEY_ID: 'r2_key_id',
      DOCUMENT_S3_SECRET_ACCESS_KEY: 'r2_secret_val',
      DOCUMENT_S3_PREFIX: 'vault',
    },
    async () => {
      const store = new Map<string, { body: Buffer; contentType?: string; cacheControl?: string; metadata?: Record<string, string> }>();

      setS3ClientForTesting({
        async send(command: unknown) {
          if (command instanceof PutObjectCommand) {
            const input = command.input;
            assert.equal(input.Bucket, 'fintrack-private-docs');
            assert.ok(input.Key?.startsWith('vault/business_biz-42/'));
            assert.equal(input.ACL, undefined, 'Must never set a public ACL on private R2 bucket');
            store.set(input.Key!, {
              body: Buffer.from(input.Body as Uint8Array),
              contentType: input.ContentType,
              cacheControl: input.CacheControl,
              metadata: input.Metadata,
            });
            return {};
          }
          if (command instanceof GetObjectCommand) {
            const found = store.get(command.input.Key!);
            if (!found) {
              const err = new Error('NoSuchKey') as Error & { name: string; $metadata: { httpStatusCode: number } };
              err.name = 'NoSuchKey';
              err.$metadata = { httpStatusCode: 404 };
              throw err;
            }
            return {
              Body: {
                async transformToByteArray() {
                  return new Uint8Array(found.body);
                },
              },
            };
          }
          if (command instanceof DeleteObjectCommand) {
            store.delete(command.input.Key!);
            return {};
          }
          throw new Error('Unexpected S3 command');
        },
      });

      const samplePdf = Buffer.from('%PDF-1.7\nFinTrack R2 Private Receipt\n', 'utf8');
      const written = await writePrivateFile({
        workspaceKey: 'business:biz-42',
        extension: 'pdf',
        mimeType: 'application/pdf',
        buffer: samplePdf,
      });

      assert.ok(written.absolutePath.startsWith('r2://fintrack-private-docs/vault/'));
      const storedEntry = store.get(`vault/${written.storageKey}`);
      assert.ok(storedEntry);
      assert.equal(storedEntry.contentType, 'application/pdf');
      assert.equal(storedEntry.cacheControl, 'private, no-store, max-age=0');
      assert.equal(storedEntry.metadata?.workspacekey, 'business:biz-42');

      const fetched = await readPrivateFile(written.storageKey);
      assert.deepEqual(fetched, samplePdf);

      await deletePrivateFileIfExists(written.storageKey);
      await assert.rejects(
        () => readPrivateFile(written.storageKey),
        (err: unknown) => err instanceof DocumentSecurityError && err.code === 'FILE_NOT_FOUND'
      );

      // Traversal keys are strictly blocked before reaching S3/R2
      assert.throws(
        () => buildR2ObjectKey('../secret.env', 'vault'),
        (err: unknown) => err instanceof DocumentSecurityError && err.code === 'PATH_TRAVERSAL_BLOCKED'
      );
    }
  );
});
