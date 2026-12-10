import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { DocumentSecurityError } from './documentSecurity';
import {
  buildR2ObjectKey,
  deletePrivateFileIfExists,
  getDocumentStorageStatus,
  readPrivateFile,
  resolveR2StorageConfig,
  setS3ClientForTesting,
  writePrivateFile,
} from './privateDocumentStorage';

const ENV_KEYS = [
  'DOCUMENT_STORAGE_DRIVER',
  'CLOUDFLARE_R2_ACCOUNT_ID',
  'DOCUMENT_S3_BUCKET',
  'DOCUMENT_S3_REGION',
  'DOCUMENT_S3_ENDPOINT',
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

test('Cloudflare R2 config validates required fields, enforces HTTPS endpoint, and derives endpoint from account ID', () => {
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
