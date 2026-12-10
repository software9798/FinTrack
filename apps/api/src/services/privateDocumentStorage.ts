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

export type DocumentStorageDriver = 'local' | 'r2';

export interface R2StorageConfig {
  bucket: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  keyPrefix: string;
}

export interface DocumentStorageHealthStatus {
  driver: DocumentStorageDriver;
  configured: boolean;
  region: string | null;
  bucketConfigured: boolean;
  endpointConfigured: boolean;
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

export function getConfiguredStorageDriver(): DocumentStorageDriver {
  const raw = (process.env.DOCUMENT_STORAGE_DRIVER || 'local').trim().toLowerCase();
  if (raw === 's3' || raw === 'r2' || raw === 'cloudflare-r2') {
    return 'r2';
  }
  return 'local';
}

function sanitizeKeyPrefix(rawPrefix: string | undefined): string {
  const trimmed = (rawPrefix ?? 'documents').trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) return '';
  if (trimmed.includes('..') || trimmed.includes('\\')) {
    throw new DocumentSecurityError('INVALID_STORAGE_PREFIX', 'Invalid S3/R2 storage prefix.', 500);
  }
  return trimmed;
}

export function resolveR2StorageConfig(): R2StorageConfig {
  const bucket = (process.env.DOCUMENT_S3_BUCKET || '').trim();
  const accessKeyId = (process.env.DOCUMENT_S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.DOCUMENT_S3_SECRET_ACCESS_KEY || '').trim();
  const region = (process.env.DOCUMENT_S3_REGION || 'auto').trim() || 'auto';
  const accountId = (process.env.CLOUDFLARE_R2_ACCOUNT_ID || '').trim();

  let endpoint = (process.env.DOCUMENT_S3_ENDPOINT || '').trim();
  if (!endpoint && accountId) {
    endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
  }

  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) {
    throw new DocumentSecurityError(
      'STORAGE_NOT_CONFIGURED',
      'Cloudflare R2 / S3 private storage is enabled, but DOCUMENT_S3_BUCKET, DOCUMENT_S3_ENDPOINT (or CLOUDFLARE_R2_ACCOUNT_ID), DOCUMENT_S3_ACCESS_KEY_ID, or DOCUMENT_S3_SECRET_ACCESS_KEY is missing.',
      503
    );
  }

  let parsedEndpoint: URL;
  try {
    parsedEndpoint = new URL(endpoint);
  } catch {
    throw new DocumentSecurityError(
      'INVALID_STORAGE_ENDPOINT',
      'DOCUMENT_S3_ENDPOINT must be a valid https:// URL (e.g. https://<account_id>.r2.cloudflarestorage.com).',
      503
    );
  }

  const isLocalDevEndpoint =
    parsedEndpoint.hostname === 'localhost' || parsedEndpoint.hostname === '127.0.0.1';
  if (parsedEndpoint.protocol !== 'https:' && !isLocalDevEndpoint) {
    throw new DocumentSecurityError(
      'INSECURE_STORAGE_ENDPOINT',
      'DOCUMENT_S3_ENDPOINT must use HTTPS in production.',
      503
    );
  }

  return {
    bucket,
    region,
    endpoint: parsedEndpoint.origin,
    accessKeyId,
    secretAccessKey,
    keyPrefix: sanitizeKeyPrefix(process.env.DOCUMENT_S3_PREFIX),
  };
}

export function buildR2ObjectKey(storageKey: string, keyPrefix: string): string {
  // Re-validate strict path confinement so traversal keys are never written to S3/R2
  resolveConfinedStoragePath('/fintrack-r2-virtual-root', storageKey);
  const cleanKey = storageKey.replace(/^\/+/, '');
  return keyPrefix ? `${keyPrefix}/${cleanKey}` : cleanKey;
}

export function getDocumentStorageStatus(): DocumentStorageHealthStatus {
  const driver = getConfiguredStorageDriver();
  if (driver === 'local') {
    return {
      driver: 'local',
      configured: true,
      region: null,
      bucketConfigured: false,
      endpointConfigured: false,
      message: 'Private confined local filesystem storage active.',
    };
  }

  try {
    const cfg = resolveR2StorageConfig();
    return {
      driver: 'r2',
      configured: true,
      region: cfg.region,
      bucketConfigured: Boolean(cfg.bucket),
      endpointConfigured: Boolean(cfg.endpoint),
      message: 'Cloudflare R2 / S3-compatible private object storage configured.',
    };
  } catch (err) {
    return {
      driver: 'r2',
      configured: false,
      region: (process.env.DOCUMENT_S3_REGION || 'auto').trim() || 'auto',
      bucketConfigured: Boolean(process.env.DOCUMENT_S3_BUCKET?.trim()),
      endpointConfigured: Boolean(
        process.env.DOCUMENT_S3_ENDPOINT?.trim() || process.env.CLOUDFLARE_R2_ACCOUNT_ID?.trim()
      ),
      message:
        err instanceof Error
          ? err.message
          : 'Cloudflare R2 / S3-compatible storage credentials are incomplete.',
    };
  }
}

function getS3Client(cfg: R2StorageConfig): MinimalS3Client {
  if (s3ClientOverride) {
    return s3ClientOverride;
  }

  const fingerprint = crypto
    .createHash('sha256')
    .update(`${cfg.endpoint}|${cfg.region}|${cfg.bucket}|${cfg.accessKeyId}`)
    .digest('hex');

  if (!cachedS3Client || cachedS3Fingerprint !== fingerprint) {
    cachedS3Client = new S3Client({
      region: cfg.region,
      endpoint: cfg.endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
    cachedS3Fingerprint = fingerprint;
  }

  return cachedS3Client;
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

export async function writePrivateFile(params: {
  workspaceKey: string;
  extension: 'jpg' | 'png' | 'webp' | 'pdf';
  buffer: Buffer;
  mimeType?: AllowedDocumentMime;
}): Promise<{ storageKey: string; absolutePath: string }> {
  const storageKey = createPrivateStorageKey(params.workspaceKey, params.extension);

  if (getConfiguredStorageDriver() === 'r2') {
    const cfg = resolveR2StorageConfig();
    const objectKey = buildR2ObjectKey(storageKey, cfg.keyPrefix);
    const client = getS3Client(cfg);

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

    return {
      storageKey,
      absolutePath: `r2://${cfg.bucket}/${objectKey}`,
    };
  }

  const rootDir = getPrivateStorageRoot();
  const absolutePath = resolveConfinedStoragePath(rootDir, storageKey);

  await fs.mkdir(path.dirname(absolutePath), { recursive: true, mode: 0o700 });
  await fs.writeFile(absolutePath, params.buffer, { mode: 0o600 });

  return { storageKey, absolutePath };
}

export async function readPrivateFile(storageKey: string): Promise<Buffer> {
  if (getConfiguredStorageDriver() === 'r2') {
    const cfg = resolveR2StorageConfig();
    const objectKey = buildR2ObjectKey(storageKey, cfg.keyPrefix);
    const client = getS3Client(cfg);

    try {
      const response = (await client.send(
        new GetObjectCommand({
          Bucket: cfg.bucket,
          Key: objectKey,
        })
      )) as { Body?: unknown };
      return await bodyToBuffer(response.Body);
    } catch (err) {
      const s3Err = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
      if (
        s3Err?.name === 'NoSuchKey' ||
        s3Err?.Code === 'NoSuchKey' ||
        s3Err?.$metadata?.httpStatusCode === 404
      ) {
        throw new DocumentSecurityError(
          'FILE_NOT_FOUND',
          'Document file could not be found in private object storage.',
          404
        );
      }
      if (err instanceof DocumentSecurityError) throw err;
      throw new DocumentSecurityError(
        'STORAGE_READ_ERROR',
        'Could not retrieve document from private object storage.',
        502
      );
    }
  }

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
  if (getConfiguredStorageDriver() === 'r2') {
    const cfg = resolveR2StorageConfig();
    const objectKey = buildR2ObjectKey(storageKey, cfg.keyPrefix);
    const client = getS3Client(cfg);

    try {
      await client.send(
        new DeleteObjectCommand({
          Bucket: cfg.bucket,
          Key: objectKey,
        })
      );
    } catch (err) {
      const s3Err = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (s3Err?.name !== 'NoSuchKey' && s3Err?.$metadata?.httpStatusCode !== 404) {
        throw err;
      }
    }
    return;
  }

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
