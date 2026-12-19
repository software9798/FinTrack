import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  createPrivateStorageKey,
  DocumentSecurityError,
  resolveConfinedStoragePath,
  type AllowedDocumentMime,
  type DocumentKindValue,
  type ReceiptProcessingStatus,
  type WorkspaceScopeValue,
} from './documentSecurity';

export interface ExtractedLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface StoredDocumentRecord {
  id: string;
  workspaceKey: string; // e.g. "personal:default" or "business:biz-abc-tech"
  workspaceScope: WorkspaceScopeValue;
  workspaceName: string;
  fileName: string;
  mimeType: AllowedDocumentMime;
  fileSizeBytes: number;
  sha256Hash: string;
  storageKey: string;
  documentKind: DocumentKindValue;
  status: ReceiptProcessingStatus;
  processingError: string | null;
  merchantName: string | null;
  transactionDate: string | null; // YYYY-MM-DD
  totalAmount: number | null;
  taxAmount: number | null;
  currency: string;
  invoiceNumber: string | null;
  lineItems: ExtractedLineItem[];
  suggestedCategory: string | null;
  suggestedWorkspaceScope: WorkspaceScopeValue | null;
  category: string | null;
  extractionConfidence: number | null;
  extractionSummary: string | null;
  notes: string | null;
  attachedTransactionId: string | null;
  attachedTransactionLabel: string | null;
  attachedInvoiceId: string | null;
  attachedInvoiceLabel: string | null;
  isArchived: boolean;
  archivedAt: string | null;
  confirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DocumentStorageDriver = 'supabase' | 'r2' | 's3' | 'local';
export type RemoteObjectStorageDriver = Exclude<DocumentStorageDriver, 'local'>;

export interface ObjectStorageConfig {
  driver: RemoteObjectStorageDriver;
  bucket: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  keyPrefix: string;
  forcePathStyle: boolean;
}

/** @deprecated Prefer ObjectStorageConfig (kept for backward compatibility). */
export type R2StorageConfig = ObjectStorageConfig;

export interface DocumentStorageHealthStatus {
  driver: DocumentStorageDriver | 'invalid';
  configured: boolean;
  region: string | null;
  bucketConfigured: boolean;
  endpointConfigured: boolean;
  forcePathStyle: boolean;
  message: string;
}

export interface MinimalS3Client {
  send(command: unknown): Promise<unknown>;
}

const DEFAULT_PRIVATE_STORAGE_DIR = path.resolve(
  process.cwd(),
  process.env.DOCUMENT_STORAGE_DIR?.trim() || path.join('private_storage', 'documents')
);

let storageRootOverride: string | null = null;
let s3ClientOverride: MinimalS3Client | null = null;
let cachedS3Client: S3Client | null = null;
let cachedS3Fingerprint: string | null = null;

export function setPrivateStorageRootForTesting(dirPath: string | null): void {
  storageRootOverride = dirPath ? path.resolve(dirPath) : null;
}

export function setS3ClientForTesting(client: MinimalS3Client | null): void {
  s3ClientOverride = client;
}

export function getPrivateStorageRoot(): string {
  return storageRootOverride ?? DEFAULT_PRIVATE_STORAGE_DIR;
}

function isProductionRuntime(): boolean {
  return (process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
}

function isLocalStorageExplicitlyAllowedInProduction(): boolean {
  return (process.env.ALLOW_LOCAL_STORAGE_IN_PRODUCTION || '').trim().toLowerCase() === 'true';
}

export function getConfiguredStorageDriver(): DocumentStorageDriver {
  const raw = (process.env.DOCUMENT_STORAGE_DRIVER || '').trim().toLowerCase();

  if (!raw) {
    // Never silently fall back to Render's ephemeral local filesystem in production
    if (isProductionRuntime() && !isLocalStorageExplicitlyAllowedInProduction()) {
      return 'supabase';
    }
    return 'local';
  }

  if (raw === 'supabase' || raw === 'supabase-s3' || raw === 'supabase-storage') {
    return 'supabase';
  }
  if (raw === 'r2' || raw === 'cloudflare-r2') {
    return 'r2';
  }
  if (raw === 's3') {
    return 's3';
  }
  if (raw === 'local') {
    return 'local';
  }

  throw new DocumentSecurityError(
    'INVALID_STORAGE_DRIVER',
    'Unsupported DOCUMENT_STORAGE_DRIVER value. Use "supabase" (recommended for production), "r2", "s3", or "local" (development only).',
    503
  );
}

function assertLocalStorageAllowed(): void {
  if (isProductionRuntime() && !isLocalStorageExplicitlyAllowedInProduction()) {
    throw new DocumentSecurityError(
      'EPHEMERAL_STORAGE_FORBIDDEN',
      'Local filesystem document storage is disabled in production to prevent data loss on ephemeral disks. Configure DOCUMENT_STORAGE_DRIVER=supabase (recommended) or r2.',
      503
    );
  }
}

function parseForcePathStyle(driver: RemoteObjectStorageDriver): boolean {
  const raw = (process.env.DOCUMENT_S3_FORCE_PATH_STYLE || '').trim().toLowerCase();
  if (!raw) {
    return true;
  }
  if (raw === 'true' || raw === '1' || raw === 'yes') {
    return true;
  }
  if (raw === 'false' || raw === '0' || raw === 'no') {
    if (driver === 'supabase') {
      throw new DocumentSecurityError(
        'INVALID_STORAGE_CONFIG',
        'Supabase Storage S3 API requires path-style addressing (DOCUMENT_S3_FORCE_PATH_STYLE=true).',
        503
      );
    }
    return false;
  }
  throw new DocumentSecurityError(
    'INVALID_STORAGE_CONFIG',
    'DOCUMENT_S3_FORCE_PATH_STYLE must be "true" or "false".',
    503
  );
}

function sanitizeKeyPrefix(rawPrefix: string | undefined): string {
  const trimmed = (rawPrefix ?? 'documents').trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) return '';
  if (trimmed.includes('..') || trimmed.includes('\\')) {
    throw new DocumentSecurityError('INVALID_STORAGE_PREFIX', 'Invalid object storage prefix.', 500);
  }
  return trimmed;
}

function formatProviderLabel(driver: RemoteObjectStorageDriver): string {
  switch (driver) {
    case 'supabase':
      return 'Supabase Storage (S3)';
    case 'r2':
      return 'Cloudflare R2 (S3)';
    case 's3':
      return 'S3-compatible object storage';
  }
}

function normalizeS3EndpointUrl(rawEndpoint: string, driver: RemoteObjectStorageDriver): string {
  let parsedEndpoint: URL;
  try {
    parsedEndpoint = new URL(rawEndpoint);
  } catch {
    const example =
      driver === 'supabase'
        ? 'https://<project_ref>.storage.supabase.co/storage/v1/s3'
        : 'https://<account_id>.r2.cloudflarestorage.com';
    throw new DocumentSecurityError(
      'INVALID_STORAGE_ENDPOINT',
      `DOCUMENT_S3_ENDPOINT must be a valid https:// URL (e.g. ${example}).`,
      503
    );
  }

  if (parsedEndpoint.username || parsedEndpoint.password) {
    throw new DocumentSecurityError(
      'INVALID_STORAGE_ENDPOINT',
      'DOCUMENT_S3_ENDPOINT must not embed credentials; supply DOCUMENT_S3_ACCESS_KEY_ID and DOCUMENT_S3_SECRET_ACCESS_KEY separately.',
      503
    );
  }

  if (parsedEndpoint.search || parsedEndpoint.hash) {
    throw new DocumentSecurityError(
      'INVALID_STORAGE_ENDPOINT',
      'DOCUMENT_S3_ENDPOINT must not contain query parameters or URL fragments.',
      503
    );
  }

  const isLocalDevEndpoint =
    !isProductionRuntime() &&
    (parsedEndpoint.hostname === 'localhost' || parsedEndpoint.hostname === '127.0.0.1');

  if (parsedEndpoint.protocol !== 'https:' && !isLocalDevEndpoint) {
    throw new DocumentSecurityError(
      'INSECURE_STORAGE_ENDPOINT',
      'DOCUMENT_S3_ENDPOINT must use HTTPS.',
      503
    );
  }

  // Preserve path segments such as `/storage/v1/s3` required by Supabase Storage S3 API
  const normalizedPath = parsedEndpoint.pathname.replace(/\/+$/, '');
  const hostnameLower = parsedEndpoint.hostname.toLowerCase();

  if (
    driver === 'supabase' &&
    (hostnameLower.endsWith('.supabase.co') || hostnameLower.endsWith('.supabase.in')) &&
    normalizedPath !== '/storage/v1/s3'
  ) {
    throw new DocumentSecurityError(
      'INVALID_STORAGE_ENDPOINT',
      'Supabase Storage S3 endpoint must end with /storage/v1/s3 (e.g. https://<project_ref>.storage.supabase.co/storage/v1/s3).',
      503
    );
  }

  return normalizedPath ? `${parsedEndpoint.origin}${normalizedPath}` : parsedEndpoint.origin;
}

export function resolveObjectStorageConfig(
  explicitDriver?: RemoteObjectStorageDriver
): ObjectStorageConfig {
  const configured = explicitDriver ?? getConfiguredStorageDriver();
  if (configured === 'local') {
    throw new DocumentSecurityError(
      'STORAGE_NOT_CONFIGURED',
      'Object storage configuration requested while DOCUMENT_STORAGE_DRIVER is set to local.',
      503
    );
  }

  const driver: RemoteObjectStorageDriver = configured;
  const providerLabel = formatProviderLabel(driver);
  const bucket = (process.env.DOCUMENT_S3_BUCKET || '').trim();
  const accessKeyId = (process.env.DOCUMENT_S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.DOCUMENT_S3_SECRET_ACCESS_KEY || '').trim();
  const rawRegion = (process.env.DOCUMENT_S3_REGION || '').trim();

  let endpoint = (process.env.DOCUMENT_S3_ENDPOINT || '').trim();
  if (!endpoint && driver === 'supabase') {
    const projectRef = (process.env.SUPABASE_PROJECT_REF || '').trim();
    if (projectRef) {
      if (!/^[a-z0-9-]+$/i.test(projectRef)) {
        throw new DocumentSecurityError(
          'INVALID_STORAGE_ENDPOINT',
          'SUPABASE_PROJECT_REF contains invalid characters.',
          503
        );
      }
      endpoint = `https://${projectRef}.storage.supabase.co/storage/v1/s3`;
    }
  } else if (!endpoint && driver === 'r2') {
    const accountId = (process.env.CLOUDFLARE_R2_ACCOUNT_ID || '').trim();
    if (accountId) {
      endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
    }
  }

  let region = rawRegion;
  if (driver === 'r2') {
    region = rawRegion || 'auto';
  } else if (driver === 'supabase') {
    if (!rawRegion || rawRegion.toLowerCase() === 'auto') {
      throw new DocumentSecurityError(
        'STORAGE_NOT_CONFIGURED',
        'Supabase Storage S3 requires DOCUMENT_S3_REGION to be set to your Supabase project region (e.g. ap-southeast-1 for Singapore), not "auto".',
        503
      );
    }
  } else if (!rawRegion) {
    throw new DocumentSecurityError(
      'STORAGE_NOT_CONFIGURED',
      'S3-compatible private storage requires DOCUMENT_S3_REGION to be configured.',
      503
    );
  }

  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) {
    const endpointHint =
      driver === 'supabase'
        ? 'DOCUMENT_S3_ENDPOINT (e.g. https://<project_ref>.storage.supabase.co/storage/v1/s3)'
        : driver === 'r2'
          ? 'DOCUMENT_S3_ENDPOINT (or CLOUDFLARE_R2_ACCOUNT_ID)'
          : 'DOCUMENT_S3_ENDPOINT';
    throw new DocumentSecurityError(
      'STORAGE_NOT_CONFIGURED',
      `${providerLabel} private storage is enabled, but DOCUMENT_S3_BUCKET, ${endpointHint}, DOCUMENT_S3_ACCESS_KEY_ID, or DOCUMENT_S3_SECRET_ACCESS_KEY is missing.`,
      503
    );
  }

  const normalizedEndpoint = normalizeS3EndpointUrl(endpoint, driver);
  const forcePathStyle = parseForcePathStyle(driver);

  return {
    driver,
    bucket,
    region,
    endpoint: normalizedEndpoint,
    accessKeyId,
    secretAccessKey,
    keyPrefix: sanitizeKeyPrefix(process.env.DOCUMENT_S3_PREFIX),
    forcePathStyle,
  };
}

/** Backward-compatible alias for resolving configured S3/R2/Supabase object storage config. */
export function resolveR2StorageConfig(): ObjectStorageConfig {
  return resolveObjectStorageConfig();
}

export function buildObjectStorageKey(storageKey: string, keyPrefix: string): string {
  // Re-validate strict path confinement so traversal keys are never written to remote object storage
  resolveConfinedStoragePath('/fintrack-object-storage-virtual-root', storageKey);
  const cleanKey = storageKey.replace(/^\/+/, '');
  return keyPrefix ? `${keyPrefix}/${cleanKey}` : cleanKey;
}

/** Backward-compatible alias for buildObjectStorageKey. */
export function buildR2ObjectKey(storageKey: string, keyPrefix: string): string {
  return buildObjectStorageKey(storageKey, keyPrefix);
}

export function getDocumentStorageStatus(): DocumentStorageHealthStatus {
  let driver: DocumentStorageDriver;
  try {
    driver = getConfiguredStorageDriver();
  } catch (err) {
    return {
      driver: 'invalid',
      configured: false,
      region: (process.env.DOCUMENT_S3_REGION || '').trim() || null,
      bucketConfigured: Boolean(process.env.DOCUMENT_S3_BUCKET?.trim()),
      endpointConfigured: Boolean(process.env.DOCUMENT_S3_ENDPOINT?.trim()),
      forcePathStyle: true,
      message: err instanceof Error ? err.message : 'Invalid document storage driver configuration.',
    };
  }

  if (driver === 'local') {
    try {
      assertLocalStorageAllowed();
      return {
        driver: 'local',
        configured: true,
        region: null,
        bucketConfigured: false,
        endpointConfigured: false,
        forcePathStyle: false,
        message: 'Private confined local filesystem storage active (development mode).',
      };
    } catch (err) {
      return {
        driver: 'local',
        configured: false,
        region: null,
        bucketConfigured: false,
        endpointConfigured: false,
        forcePathStyle: false,
        message:
          err instanceof Error
            ? err.message
            : 'Local filesystem storage is disabled in production.',
      };
    }
  }

  try {
    const cfg = resolveObjectStorageConfig(driver);
    return {
      driver: cfg.driver,
      configured: true,
      region: cfg.region,
      bucketConfigured: Boolean(cfg.bucket),
      endpointConfigured: Boolean(cfg.endpoint),
      forcePathStyle: cfg.forcePathStyle,
      message: `${formatProviderLabel(cfg.driver)} private object storage configured.`,
    };
  } catch (err) {
    const fallbackEndpointConfigured =
      driver === 'supabase'
        ? Boolean(process.env.DOCUMENT_S3_ENDPOINT?.trim() || process.env.SUPABASE_PROJECT_REF?.trim())
        : driver === 'r2'
          ? Boolean(process.env.DOCUMENT_S3_ENDPOINT?.trim() || process.env.CLOUDFLARE_R2_ACCOUNT_ID?.trim())
          : Boolean(process.env.DOCUMENT_S3_ENDPOINT?.trim());

    return {
      driver,
      configured: false,
      region: (process.env.DOCUMENT_S3_REGION || '').trim() || (driver === 'r2' ? 'auto' : null),
      bucketConfigured: Boolean(process.env.DOCUMENT_S3_BUCKET?.trim()),
      endpointConfigured: fallbackEndpointConfigured,
      forcePathStyle: (process.env.DOCUMENT_S3_FORCE_PATH_STYLE || 'true').trim().toLowerCase() !== 'false',
      message:
        err instanceof Error
          ? err.message
          : `${formatProviderLabel(driver)} storage credentials are incomplete.`,
    };
  }
}

function getS3Client(cfg: ObjectStorageConfig): MinimalS3Client {
  if (s3ClientOverride) {
    return s3ClientOverride;
  }

  const fingerprint = crypto
    .createHash('sha256')
    .update(
      `${cfg.driver}|${cfg.endpoint}|${cfg.region}|${cfg.bucket}|${cfg.accessKeyId}|${cfg.secretAccessKey}|${cfg.forcePathStyle}`
    )
    .digest('hex');

  if (!cachedS3Client || cachedS3Fingerprint !== fingerprint) {
    cachedS3Client = new S3Client({
      region: cfg.region,
      endpoint: cfg.endpoint,
      forcePathStyle: cfg.forcePathStyle,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
    cachedS3Fingerprint = fingerprint;
  }

  return cachedS3Client;
}

function mapObjectStorageError(
  err: unknown,
  operation: 'write' | 'read' | 'delete',
  driver: RemoteObjectStorageDriver
): DocumentSecurityError {
  if (err instanceof DocumentSecurityError) {
    return err;
  }

  const providerLabel = formatProviderLabel(driver);
  const s3Err = err as {
    name?: string;
    Code?: string;
    code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  const errName = s3Err?.name || s3Err?.Code || '';
  const httpStatus = s3Err?.$metadata?.httpStatusCode;
  const netCode = s3Err?.code || '';

  if (operation === 'read' && (errName === 'NoSuchKey' || httpStatus === 404)) {
    return new DocumentSecurityError(
      'FILE_NOT_FOUND',
      'Document file could not be found in private object storage.',
      404
    );
  }

  if (errName === 'NoSuchBucket') {
    return new DocumentSecurityError(
      'STORAGE_BUCKET_NOT_FOUND',
      `Configured private bucket was not found in ${providerLabel}. Verify DOCUMENT_S3_BUCKET exists and is accessible.`,
      503
    );
  }

  if (
    errName === 'InvalidAccessKeyId' ||
    errName === 'SignatureDoesNotMatch' ||
    errName === 'AccessDenied' ||
    httpStatus === 401 ||
    httpStatus === 403
  ) {
    return new DocumentSecurityError(
      'STORAGE_AUTH_ERROR',
      `${providerLabel} rejected storage credentials or bucket permissions. Verify S3 access keys, region, and endpoint.`,
      503
    );
  }

  if (errName === 'EntityTooLarge' || httpStatus === 413) {
    return new DocumentSecurityError(
      'FILE_TOO_LARGE',
      'Uploaded file exceeds the private object storage size limit.',
      413
    );
  }

  if (
    netCode === 'ECONNREFUSED' ||
    netCode === 'ENOTFOUND' ||
    netCode === 'ETIMEDOUT' ||
    netCode === 'ECONNRESET' ||
    errName === 'TimeoutError'
  ) {
    return new DocumentSecurityError(
      'STORAGE_UNAVAILABLE',
      `Unable to reach ${providerLabel} endpoint. Please retry shortly.`,
      503
    );
  }

  if (operation === 'read') {
    return new DocumentSecurityError(
      'STORAGE_READ_ERROR',
      `Could not retrieve document from ${providerLabel}.`,
      502
    );
  }
  if (operation === 'delete') {
    return new DocumentSecurityError(
      'STORAGE_DELETE_ERROR',
      `Could not delete document from ${providerLabel}.`,
      502
    );
  }
  return new DocumentSecurityError(
    'STORAGE_WRITE_ERROR',
    `Could not store document in ${providerLabel}.`,
    502
  );
}

function extensionToMime(extension: 'jpg' | 'png' | 'webp' | 'pdf'): AllowedDocumentMime {
  switch (extension) {
    case 'jpg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'pdf':
      return 'application/pdf';
  }
}

async function bodyToBuffer(body: unknown): Promise<Buffer> {
  if (!body) {
    throw new DocumentSecurityError(
      'FILE_NOT_FOUND',
      'Document body is empty in private object storage.',
      404
    );
  }
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (typeof (body as { transformToByteArray?: () => Promise<Uint8Array> }).transformToByteArray === 'function') {
    const bytes = await (body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
    return Buffer.from(bytes);
  }
  if (Symbol.asyncIterator in (body as object)) {
    const chunks: Buffer[] = [];
    for await (const chunk of body as AsyncIterable<Uint8Array | Buffer | string>) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
  throw new DocumentSecurityError(
    'STORAGE_READ_ERROR',
    'Unsupported response stream received from private object storage.',
    502
  );
}

function getMetadataIndexPath(): string {
  return path.join(getPrivateStorageRoot(), '_workspace_documents_index.json');
}

function logStorageEvent(
  level: 'info' | 'error',
  event: string,
  fields: Record<string, string | number | boolean | undefined>
): void {
  // Never log S3 access keys, secret keys, signed URLs, or file contents
  const payload = {
    component: 'document_storage',
    event,
    timestamp: new Date().toISOString(),
    ...fields,
  };
  const serialized = `[FinTrack:Storage] ${JSON.stringify(payload)}`;
  if (level === 'error') {
    console.error(serialized);
  } else {
    console.info(serialized);
  }
}

export async function writePrivateFile(params: {
  workspaceKey: string;
  extension: 'jpg' | 'png' | 'webp' | 'pdf';
  buffer: Buffer;
  mimeType?: AllowedDocumentMime;
}): Promise<{ storageKey: string; absolutePath: string }> {
  const storageKey = createPrivateStorageKey(params.workspaceKey, params.extension);
  const driver = getConfiguredStorageDriver();

  if (driver !== 'local') {
    const cfg = resolveObjectStorageConfig(driver);
    const objectKey = buildObjectStorageKey(storageKey, cfg.keyPrefix);
    const client = getS3Client(cfg);
    const startedAt = Date.now();

    try {
      await client.send(
        new PutObjectCommand({
          Bucket: cfg.bucket,
          Key: objectKey,
          Body: params.buffer,
          ContentType: params.mimeType ?? extensionToMime(params.extension),
          CacheControl: 'private, no-store, max-age=0',
          Metadata: {
            workspacekey: params.workspaceKey,
          },
        })
      );
      logStorageEvent('info', 'storage.write.success', {
        driver: cfg.driver,
        region: cfg.region,
        durationMs: Date.now() - startedAt,
        bytes: params.buffer.length,
        mimeType: params.mimeType ?? extensionToMime(params.extension),
      });
    } catch (err) {
      const mapped = mapObjectStorageError(err, 'write', cfg.driver);
      const s3Err = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
      logStorageEvent('error', 'storage.write.failed', {
        driver: cfg.driver,
        region: cfg.region,
        durationMs: Date.now() - startedAt,
        bytes: params.buffer.length,
        errorCode: mapped.code,
        httpStatus: mapped.statusCode,
        upstreamStatus: s3Err?.$metadata?.httpStatusCode,
        s3ErrorName: s3Err?.name || s3Err?.Code,
      });
      throw mapped;
    }

    return {
      storageKey,
      absolutePath: `${cfg.driver}://${cfg.bucket}/${objectKey}`,
    };
  }

  assertLocalStorageAllowed();
  const rootDir = getPrivateStorageRoot();
  const absolutePath = resolveConfinedStoragePath(rootDir, storageKey);

  await fs.mkdir(path.dirname(absolutePath), { recursive: true, mode: 0o700 });
  await fs.writeFile(absolutePath, params.buffer, { mode: 0o600 });

  return { storageKey, absolutePath };
}

export async function readPrivateFile(storageKey: string): Promise<Buffer> {
  const driver = getConfiguredStorageDriver();

  if (driver !== 'local') {
    const cfg = resolveObjectStorageConfig(driver);
    const objectKey = buildObjectStorageKey(storageKey, cfg.keyPrefix);
    const client = getS3Client(cfg);
    const startedAt = Date.now();

    try {
      const response = (await client.send(
        new GetObjectCommand({
          Bucket: cfg.bucket,
          Key: objectKey,
        })
      )) as { Body?: unknown };
      const buf = await bodyToBuffer(response.Body);
      logStorageEvent('info', 'storage.read.success', {
        driver: cfg.driver,
        region: cfg.region,
        durationMs: Date.now() - startedAt,
        bytes: buf.length,
      });
      return buf;
    } catch (err) {
      const mapped = mapObjectStorageError(err, 'read', cfg.driver);
      const s3Err = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
      logStorageEvent('error', 'storage.read.failed', {
        driver: cfg.driver,
        region: cfg.region,
        durationMs: Date.now() - startedAt,
        errorCode: mapped.code,
        httpStatus: mapped.statusCode,
        upstreamStatus: s3Err?.$metadata?.httpStatusCode,
        s3ErrorName: s3Err?.name || s3Err?.Code,
      });
      throw mapped;
    }
  }

  assertLocalStorageAllowed();
  const rootDir = getPrivateStorageRoot();
  const absolutePath = resolveConfinedStoragePath(rootDir, storageKey);

  try {
    return await fs.readFile(absolutePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      throw new DocumentSecurityError(
        'FILE_NOT_FOUND',
        'Document file could not be found in private storage.',
        404
      );
    }
    throw err;
  }
}

export async function deletePrivateFileIfExists(storageKey: string): Promise<void> {
  const driver = getConfiguredStorageDriver();

  if (driver !== 'local') {
    const cfg = resolveObjectStorageConfig(driver);
    const objectKey = buildObjectStorageKey(storageKey, cfg.keyPrefix);
    const client = getS3Client(cfg);
    const startedAt = Date.now();

    try {
      await client.send(
        new DeleteObjectCommand({
          Bucket: cfg.bucket,
          Key: objectKey,
        })
      );
    } catch (err) {
      const s3Err = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
      if (
        s3Err?.name !== 'NoSuchKey' &&
        s3Err?.Code !== 'NoSuchKey' &&
        s3Err?.$metadata?.httpStatusCode !== 404
      ) {
        const mapped = mapObjectStorageError(err, 'delete', cfg.driver);
        logStorageEvent('error', 'storage.delete.failed', {
          driver: cfg.driver,
          region: cfg.region,
          durationMs: Date.now() - startedAt,
          errorCode: mapped.code,
          httpStatus: mapped.statusCode,
          upstreamStatus: s3Err?.$metadata?.httpStatusCode,
          s3ErrorName: s3Err?.name || s3Err?.Code,
        });
        throw mapped;
      }
    }
    return;
  }

  assertLocalStorageAllowed();
  const rootDir = getPrivateStorageRoot();
  const absolutePath = resolveConfinedStoragePath(rootDir, storageKey);
  try {
    await fs.unlink(absolutePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      throw err;
    }
  }
}

// ============================================================================
// STRICTLY WORKSPACE-PARTITIONED METADATA INDEX (for live preview & non-DB runs)
// ============================================================================

let indexWriteQueue: Promise<void> = Promise.resolve();

async function readIndexUnlocked(): Promise<StoredDocumentRecord[]> {
  const indexPath = getMetadataIndexPath();
  try {
    const raw = await fs.readFile(indexPath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredDocumentRecord[]) : [];
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
}

async function writeIndexUnlocked(records: StoredDocumentRecord[]): Promise<void> {
  const rootDir = getPrivateStorageRoot();
  const indexPath = getMetadataIndexPath();
  await fs.mkdir(rootDir, { recursive: true, mode: 0o700 });
  const tempPath = `${indexPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(records, null, 2), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(tempPath, indexPath);
}

function withIndexLock<T>(task: () => Promise<T>): Promise<T> {
  const run = indexWriteQueue.then(task, task);
  indexWriteQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function createWorkspaceDocumentRecord(
  record: StoredDocumentRecord
): Promise<StoredDocumentRecord> {
  return withIndexLock(async () => {
    const all = await readIndexUnlocked();
    all.unshift(record);
    await writeIndexUnlocked(all);
    return record;
  });
}

export async function listWorkspaceDocumentRecords(
  workspaceKey: string
): Promise<StoredDocumentRecord[]> {
  const all = await readIndexUnlocked();
  // Strict workspace partition: NEVER return documents belonging to another workspaceKey
  return all.filter((item) => item.workspaceKey === workspaceKey);
}

export async function getWorkspaceDocumentRecord(
  workspaceKey: string,
  docId: string
): Promise<StoredDocumentRecord | null> {
  const all = await readIndexUnlocked();
  const found = all.find((item) => item.id === docId && item.workspaceKey === workspaceKey);
  return found ?? null;
}

export async function getDocumentRecordByIdAndStorage(
  docId: string,
  workspaceKey: string,
  storageKey: string
): Promise<StoredDocumentRecord | null> {
  const all = await readIndexUnlocked();
  const found = all.find(
    (item) =>
      item.id === docId &&
      item.workspaceKey === workspaceKey &&
      item.storageKey === storageKey
  );
  return found ?? null;
}

export async function updateWorkspaceDocumentRecord(
  workspaceKey: string,
  docId: string,
  updater: (existing: StoredDocumentRecord) => StoredDocumentRecord
): Promise<StoredDocumentRecord | null> {
  return withIndexLock(async () => {
    const all = await readIndexUnlocked();
    const idx = all.findIndex((item) => item.id === docId && item.workspaceKey === workspaceKey);
    if (idx === -1) return null;
    const updated = updater(all[idx]);
    // Enforce immutable workspace ownership
    updated.workspaceKey = all[idx].workspaceKey;
    updated.workspaceScope = all[idx].workspaceScope;
    all[idx] = updated;
    await writeIndexUnlocked(all);
    return updated;
  });
}
