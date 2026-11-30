import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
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

const DEFAULT_PRIVATE_STORAGE_DIR = path.resolve(
  process.cwd(),
  process.env.DOCUMENT_STORAGE_DIR?.trim() || path.join('private_storage', 'documents')
);

let storageRootOverride: string | null = null;

export function setPrivateStorageRootForTesting(dirPath: string | null): void {
  storageRootOverride = dirPath ? path.resolve(dirPath) : null;
}

export function getPrivateStorageRoot(): string {
  return storageRootOverride ?? DEFAULT_PRIVATE_STORAGE_DIR;
}

function getMetadataIndexPath(): string {
  return path.join(getPrivateStorageRoot(), '_workspace_documents_index.json');
}

export async function writePrivateFile(params: {
  workspaceKey: string;
  extension: 'jpg' | 'png' | 'webp' | 'pdf';
  buffer: Buffer;
}): Promise<{ storageKey: string; absolutePath: string }> {
  const rootDir = getPrivateStorageRoot();
  const storageKey = createPrivateStorageKey(params.workspaceKey, params.extension);
  const absolutePath = resolveConfinedStoragePath(rootDir, storageKey);

  await fs.mkdir(path.dirname(absolutePath), { recursive: true, mode: 0o700 });
  await fs.writeFile(absolutePath, params.buffer, { mode: 0o600 });

  return { storageKey, absolutePath };
}

export async function readPrivateFile(storageKey: string): Promise<Buffer> {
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
