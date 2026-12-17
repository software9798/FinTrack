import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { getPrismaClient } from '../config/database';
import { loadServerEnv } from '../config/env';
import {
  assertValidReceiptStatusTransition,
  buildSafeContentDisposition,
  createSignedDocumentToken,
  DocumentSecurityError,
  getMaxDocumentSizeBytes,
  validateUploadedFileBuffer,
  verifySignedDocumentToken,
  type AllowedDocumentMime,
  type DocumentKindValue,
  type ReceiptProcessingStatus,
  type WorkspaceScopeValue,
} from '../services/documentSecurity';
import { resolveGeminiOcrTimeoutMs } from '../services/geminiClient';
import {
  createWorkspaceDocumentRecord,
  getDocumentRecordByIdAndStorage,
  getWorkspaceDocumentRecord,
  listWorkspaceDocumentRecords,
  readPrivateFile,
  updateWorkspaceDocumentRecord,
  writePrivateFile,
  type ExtractedLineItem,
  type StoredDocumentRecord,
} from '../services/privateDocumentStorage';
import { extractReceiptWithGemini } from '../services/receiptScannerService';
import { recordWorkspaceAuditEvent } from '../services/systemPersistenceService';
import { sendSuccess } from '../utils/apiResponse';
import { AppError, BadRequestError, ForbiddenError, NotFoundError } from '../utils/appError';
import { decodeDecimalSedObject, roundMoney4 } from '../utils/ledgerMath';

function logDocumentEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  fields: Record<string, string | number | boolean | undefined>
): void {
  // Never log signed tokens, signed URLs, API keys, credentials, or receipt contents
  const payload = {
    component: 'documents',
    event,
    timestamp: new Date().toISOString(),
    ...fields,
  };
  const serialized = `[FinTrack:Documents] ${JSON.stringify(payload)}`;
  if (level === 'error') {
    console.error(serialized);
  } else if (level === 'warn') {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
}

function buildSignedDocumentCsp(mimeType: AllowedDocumentMime): string {
  const { corsAllowedOrigins } = loadServerEnv();
  const safeOrigins = corsAllowedOrigins.filter((origin) =>
    /^https?:\/\/[^\s;'"]+$/i.test(origin)
  );
  const frameAncestors = Array.from(new Set(["'self'", ...safeOrigins])).join(' ');

  if (mimeType === 'application/pdf') {
    // Compatible with native browser PDF viewers inside same-origin or allowlisted Vercel iframes
    return `default-src 'self' blob: data:; object-src 'self' blob: data:; script-src 'none'; frame-ancestors ${frameAncestors}`;
  }
  return `default-src 'none'; img-src 'self' data: blob:; frame-ancestors ${frameAncestors}`;
}

function isStaleProcessingState(updatedAt: Date | string): boolean {
  const updatedMs = typeof updatedAt === 'string' ? Date.parse(updatedAt) : updatedAt.getTime();
  if (!Number.isFinite(updatedMs)) return true;
  const staleThresholdMs = Math.max(60_000, resolveGeminiOcrTimeoutMs() + 5_000);
  return Date.now() - updatedMs >= staleThresholdMs;
}

function parsePositiveBigInt(raw: string | undefined, label: string): bigint {
  const value = String(raw ?? '').trim();
  if (!/^[1-9]\d{0,19}$/.test(value)) {
    throw new BadRequestError(`Invalid ${label}.`);
  }
  return BigInt(value);
}

function toNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return 0;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : 0;
  }
  if (val && typeof val === 'object') {
    if ('toFixed' in val && typeof (val as { toFixed?: unknown }).toFixed === 'function' && typeof (val as { toString?: unknown }).toString === 'function') {
      const n = Number((val as { toString: () => string }).toString());
      return Number.isFinite(n) ? n : 0;
    }
    const decoded = decodeDecimalSedObject(val);
    if (decoded !== null) {
      const n = Number(decoded);
      return Number.isFinite(n) ? n : 0;
    }
    if ('toNumber' in val && typeof (val as { toNumber: unknown }).toNumber === 'function') {
      const n = (val as { toNumber(): number }).toNumber();
      return Number.isFinite(n) ? n : 0;
    }
  }
  return Number(val) || 0;
}

export function documentUploadMiddleware(req: Request, res: Response, next: NextFunction): void {
  const maxBytes = getMaxDocumentSizeBytes();
  const memoryUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxBytes,
      files: 1,
      fields: 20,
    },
  });

  memoryUpload.single('file')(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
        next(
          new AppError(
            413,
            'FILE_TOO_LARGE',
            `File exceeds the maximum allowed size of ${mb} MB.`
          )
        );
        return;
      }
      next(new BadRequestError(`File upload rejected: ${err.message}`, undefined, 'UPLOAD_ERROR'));
      return;
    }
    next(err);
  });
}

function mapSecurityError(err: unknown): never {
  if (err instanceof DocumentSecurityError) {
    throw new AppError(err.statusCode, err.code, err.message);
  }
  throw err;
}

/**
 * Extracts and validates strict workspace isolation headers for live workspace document routes.
 * Enforces that personal scope ONLY accesses `personal:*` keys and business scope ONLY accesses `business:*` keys.
 */
function resolveStrictWorkspaceHeader(req: Request): {
  workspaceScope: WorkspaceScopeValue;
  workspaceKey: string;
  workspaceName: string;
  currency: string;
} {
  const rawScope = String(req.get('x-workspace-scope') ?? '').trim().toLowerCase();
  const rawKey = String(req.get('x-workspace-key') ?? '').trim();
  const rawName = String(req.get('x-workspace-name') ?? '').trim();
  const rawCurrency = String(req.get('x-workspace-currency') ?? 'INR').trim().toUpperCase();

  if (rawScope !== 'personal' && rawScope !== 'business') {
    throw new ForbiddenError(
      'Missing or invalid X-Workspace-Scope header (must be "personal" or "business").',
      'WORKSPACE_SCOPE_REQUIRED'
    );
  }

  if (!rawKey || !/^(personal|business):[a-zA-Z0-9_-]{1,64}$/.test(rawKey)) {
    throw new ForbiddenError(
      'Missing or invalid X-Workspace-Key header.',
      'WORKSPACE_KEY_REQUIRED'
    );
  }

  const expectedPrefix = `${rawScope}:`;
  if (!rawKey.startsWith(expectedPrefix)) {
    throw new ForbiddenError(
      'Workspace scope mismatch. Cross-workspace document access is strictly prohibited.',
      'CROSS_WORKSPACE_FORBIDDEN'
    );
  }

  const currency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : 'INR';
  const workspaceName =
    rawName.slice(0, 120) ||
    (rawScope === 'personal' ? 'Personal Finance' : 'Business Workspace');

  return {
    workspaceScope: rawScope,
    workspaceKey: rawKey,
    workspaceName,
    currency,
  };
}

function buildSignedAccessLink(params: {
  docId: string;
  workspaceKey: string;
  storageKey: string;
  disposition: 'inline' | 'attachment';
}): { url: string; expiresAt: string; expiresInSeconds: number } {
  const signed = createSignedDocumentToken({
    docId: params.docId,
    workspaceKey: params.workspaceKey,
    storageKey: params.storageKey,
    disposition: params.disposition,
  });
  return {
    url: `/api/v1/documents/signed/${signed.token}`,
    expiresAt: signed.expiresAtIso,
    expiresInSeconds: signed.expiresInSeconds,
  };
}

function decorateWorkspaceDoc(record: StoredDocumentRecord) {
  const previewLink = buildSignedAccessLink({
    docId: record.id,
    workspaceKey: record.workspaceKey,
    storageKey: record.storageKey,
    disposition: 'inline',
  });
  return {
    ...record,
    // Never expose raw private filesystem paths to clients; only expose short-lived signed URLs
    storageKey: undefined,
    previewUrl: previewLink.url,
    previewExpiresAt: previewLink.expiresAt,
  };
}

function filterAndSummarizeDocuments(
  docs: StoredDocumentRecord[],
  query: {
    search?: string;
    category?: string;
    status?: ReceiptProcessingStatus;
    archived?: 'true' | 'false' | 'all';
    from?: string;
    to?: string;
  }
) {
  const summary = {
    totalActive: docs.filter((d) => !d.isArchived).length,
    uploaded: docs.filter((d) => !d.isArchived && d.status === 'UPLOADED').length,
    processing: docs.filter((d) => !d.isArchived && d.status === 'PROCESSING').length,
    reviewRequired: docs.filter((d) => !d.isArchived && d.status === 'REVIEW_REQUIRED').length,
    confirmed: docs.filter((d) => !d.isArchived && d.status === 'CONFIRMED').length,
    failed: docs.filter((d) => !d.isArchived && d.status === 'FAILED').length,
    archived: docs.filter((d) => d.isArchived).length,
  };

  let filtered = docs;
  const archivedFilter = query.archived ?? 'false';
  if (archivedFilter === 'false') {
    filtered = filtered.filter((d) => !d.isArchived);
  } else if (archivedFilter === 'true') {
    filtered = filtered.filter((d) => d.isArchived);
  }

  if (query.status) {
    filtered = filtered.filter((d) => d.status === query.status);
  }

  if (query.category && query.category.toLowerCase() !== 'all') {
    const catLower = query.category.toLowerCase();
    filtered = filtered.filter(
      (d) =>
        (d.category ?? d.suggestedCategory ?? '').toLowerCase() === catLower
    );
  }

  if (query.search) {
    const q = query.search.toLowerCase();
    filtered = filtered.filter(
      (d) =>
        d.fileName.toLowerCase().includes(q) ||
        (d.merchantName ?? '').toLowerCase().includes(q) ||
        (d.invoiceNumber ?? '').toLowerCase().includes(q) ||
        (d.category ?? '').toLowerCase().includes(q) ||
        (d.suggestedCategory ?? '').toLowerCase().includes(q) ||
        (d.notes ?? '').toLowerCase().includes(q) ||
        (d.attachedTransactionLabel ?? '').toLowerCase().includes(q) ||
        (d.attachedInvoiceLabel ?? '').toLowerCase().includes(q)
    );
  }

  if (query.from) {
    filtered = filtered.filter((d) => {
      const effectiveDate = d.transactionDate ?? d.createdAt.slice(0, 10);
      return effectiveDate >= query.from!;
    });
  }

  if (query.to) {
    filtered = filtered.filter((d) => {
      const effectiveDate = d.transactionDate ?? d.createdAt.slice(0, 10);
      return effectiveDate <= query.to!;
    });
  }

  // Sort newest first by transaction date (fallback createdAt)
  filtered = [...filtered].sort((a, b) => {
    const aKey = a.transactionDate ?? a.createdAt.slice(0, 10);
    const bKey = b.transactionDate ?? b.createdAt.slice(0, 10);
    if (bKey !== aKey) return bKey.localeCompare(aKey);
    return b.createdAt.localeCompare(a.createdAt);
  });

  return { filtered, summary };
}

function parseAvailableCategories(raw: unknown): string[] | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .slice(0, 40);
    }
  } catch {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 40);
  }
  return undefined;
}

function parseDocumentKindInput(raw: unknown, mime: AllowedDocumentMime): DocumentKindValue {
  const valid: DocumentKindValue[] = [
    'RECEIPT_IMAGE',
    'SHOPPING_BILL',
    'EXPENSE_RECEIPT',
    'BUSINESS_PURCHASE_INVOICE',
    'PDF_DOCUMENT',
    'OTHER',
  ];
  if (typeof raw === 'string' && valid.includes(raw as DocumentKindValue)) {
    return raw as DocumentKindValue;
  }
  return mime === 'application/pdf' ? 'PDF_DOCUMENT' : 'RECEIPT_IMAGE';
}

/* ============================================================================
 * 1. SIGNED TEMPORARY DOWNLOAD / PREVIEW STREAM (HMAC-SHA256 Verified)
 * ========================================================================== */

export async function serveSignedDocument(req: Request, res: Response): Promise<void> {
  const token = String(req.params.token ?? '').trim();
  let payload;
  try {
    payload = verifySignedDocumentToken(token);
  } catch (err) {
    mapSecurityError(err);
  }

  let fileName = 'document';
  let mimeType: AllowedDocumentMime = 'application/pdf';

  // Verify the referenced document still exists and belongs to the signed workspaceKey
  if (payload.workspaceKey.startsWith('db:')) {
    const dbWorkspaceId = parsePositiveBigInt(payload.workspaceKey.slice(3), 'workspaceId');
    const dbDocId = parsePositiveBigInt(payload.docId, 'documentId');
    const doc = await getPrismaClient().receiptDocument.findFirst({
      where: {
        id: dbDocId,
        workspaceId: dbWorkspaceId,
        storageUrl: payload.storageKey,
      },
    });
    if (!doc) {
      throw new NotFoundError('Document not found or access revoked.');
    }
    fileName = doc.fileName;
    mimeType = doc.mimeType as AllowedDocumentMime;
  } else {
    const doc = await getDocumentRecordByIdAndStorage(
      payload.docId,
      payload.workspaceKey,
      payload.storageKey
    );
    if (!doc) {
      throw new NotFoundError('Document not found or access revoked.');
    }
    fileName = doc.fileName;
    mimeType = doc.mimeType;
  }

  let buffer: Buffer;
  try {
    buffer = await readPrivateFile(payload.storageKey);
  } catch (err) {
    logDocumentEvent('error', 'signed_document.read_failed', {
      documentId: payload.docId,
      disposition: payload.disposition,
      mimeType,
      errorCode: err instanceof DocumentSecurityError ? err.code : 'STORAGE_READ_ERROR',
    });
    mapSecurityError(err);
  }

  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader(
    'Content-Disposition',
    buildSafeContentDisposition(payload.disposition, fileName)
  );
  res.setHeader('Accept-Ranges', 'none');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Vary', 'Origin');
  res.setHeader('Content-Security-Policy', buildSignedDocumentCsp(mimeType));
  res.status(200).send(buffer);
}

/* ============================================================================
 * 2. LIVE WORKSPACE-SCOPED DOCUMENT & RECEIPT SCANNER ENDPOINTS
 *    (Strictly isolated by X-Workspace-Scope + X-Workspace-Key)
 * ========================================================================== */

export async function workspaceUploadDocument(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const file = req.file;
  if (!file || !file.buffer) {
    throw new BadRequestError(
      'No file uploaded. Attach a receipt image (JPEG/PNG/WebP) or PDF document in the "file" field.',
      'FILE_REQUIRED'
    );
  }

  let validated;
  try {
    validated = validateUploadedFileBuffer({
      buffer: file.buffer,
      originalName: file.originalname,
      declaredMime: file.mimetype,
    });
  } catch (err) {
    mapSecurityError(err);
  }

  const stored = await writePrivateFile({
    workspaceKey: ctx.workspaceKey,
    extension: validated.extension,
    mimeType: validated.detectedMime,
    buffer: file.buffer,
  });

  const nowIso = new Date().toISOString();
  const autoExtract = String(req.body?.autoExtract ?? 'true').toLowerCase() !== 'false';
  const documentKind = parseDocumentKindInput(req.body?.documentKind, validated.detectedMime);
  const initialCategory =
    typeof req.body?.category === 'string' && req.body.category.trim().length > 0
      ? req.body.category.trim().slice(0, 80)
      : null;
  const initialNotes =
    typeof req.body?.notes === 'string' && req.body.notes.trim().length > 0
      ? req.body.notes.trim().slice(0, 1000)
      : null;

  const initialRecord: StoredDocumentRecord = {
    id: `doc_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
    workspaceKey: ctx.workspaceKey,
    workspaceScope: ctx.workspaceScope,
    workspaceName: ctx.workspaceName,
    fileName: validated.sanitizedFileName,
    mimeType: validated.detectedMime,
    fileSizeBytes: validated.fileSizeBytes,
    sha256Hash: validated.sha256Hash,
    storageKey: stored.storageKey,
    documentKind,
    status: 'UPLOADED',
    processingError: null,
    merchantName: null,
    transactionDate: null,
    totalAmount: null,
    taxAmount: null,
    currency: ctx.currency,
    invoiceNumber: null,
    lineItems: [],
    suggestedCategory: initialCategory,
    suggestedWorkspaceScope: ctx.workspaceScope,
    category: initialCategory,
    extractionConfidence: null,
    extractionSummary: null,
    notes: initialNotes,
    attachedTransactionId: null,
    attachedTransactionLabel: null,
    attachedInvoiceId: null,
    attachedInvoiceLabel: null,
    isArchived: false,
    archivedAt: null,
    confirmedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await createWorkspaceDocumentRecord(initialRecord);

  await recordWorkspaceAuditEvent({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    action: 'DOCUMENT_UPLOADED',
    entityType: 'ReceiptDocument',
    entityId: initialRecord.id,
    summary: `Uploaded document "${initialRecord.fileName}" (${Math.round(initialRecord.fileSizeBytes / 1024)} KB) into private vault.`,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
    metadata: {
      documentId: initialRecord.id,
      fileName: initialRecord.fileName,
      mimeType: initialRecord.mimeType,
      documentKind: initialRecord.documentKind,
    },
  }).catch(() => undefined);

  if (!autoExtract) {
    sendSuccess(
      res,
      {
        document: decorateWorkspaceDoc(initialRecord),
        statusTimeline: ['UPLOADED'],
      },
      201
    );
    return;
  }

  // Transition UPLOADED -> PROCESSING
  const processingRecord = await updateWorkspaceDocumentRecord(
    ctx.workspaceKey,
    initialRecord.id,
    (existing) => ({
      ...existing,
      status: 'PROCESSING',
      processingError: null,
      updatedAt: new Date().toISOString(),
    })
  );

  const availableCategories = parseAvailableCategories(req.body?.availableCategories);

  try {
    const extraction = await extractReceiptWithGemini({
      fileBuffer: file.buffer,
      mimeType: validated.detectedMime,
      fileName: validated.sanitizedFileName,
      activeWorkspaceScope: ctx.workspaceScope,
      defaultCurrency: ctx.currency,
      availableCategories,
    });

    const reviewedRecord = await updateWorkspaceDocumentRecord(
      ctx.workspaceKey,
      initialRecord.id,
      (existing) => ({
        ...existing,
        status: 'REVIEW_REQUIRED',
        processingError: null,
        documentKind: extraction.documentKind,
        merchantName: extraction.merchantName,
        transactionDate: extraction.transactionDate,
        totalAmount: extraction.totalAmount,
        taxAmount: extraction.taxAmount,
        currency: extraction.currency,
        invoiceNumber: extraction.invoiceNumber,
        lineItems: extraction.lineItems,
        suggestedCategory: extraction.suggestedCategory,
        suggestedWorkspaceScope: extraction.suggestedWorkspaceScope,
        category: existing.category ?? extraction.suggestedCategory,
        extractionConfidence: extraction.confidence,
        extractionSummary: extraction.summary,
        updatedAt: new Date().toISOString(),
      })
    );

    sendSuccess(
      res,
      {
        document: decorateWorkspaceDoc(reviewedRecord ?? processingRecord ?? initialRecord),
        statusTimeline: ['UPLOADED', 'PROCESSING', 'REVIEW_REQUIRED'],
      },
      201
    );
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Receipt extraction failed. You can retry scanning or enter details manually.';

    const failedRecord = await updateWorkspaceDocumentRecord(
      ctx.workspaceKey,
      initialRecord.id,
      (existing) => ({
        ...existing,
        status: 'FAILED',
        processingError: message,
        updatedAt: new Date().toISOString(),
      })
    );

    sendSuccess(
      res,
      {
        document: decorateWorkspaceDoc(failedRecord ?? initialRecord),
        statusTimeline: ['UPLOADED', 'PROCESSING', 'FAILED'],
        extractionError: message,
      },
      201
    );
  }
}

export async function workspaceListDocuments(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const docs = await listWorkspaceDocumentRecords(ctx.workspaceKey);
  const query = req.query as unknown as {
    search?: string;
    category?: string;
    status?: ReceiptProcessingStatus;
    archived?: 'true' | 'false' | 'all';
    from?: string;
    to?: string;
  };

  const { filtered, summary } = filterAndSummarizeDocuments(docs, query);

  sendSuccess(res, {
    workspaceScope: ctx.workspaceScope,
    workspaceName: ctx.workspaceName,
    summary,
    documents: filtered.map(decorateWorkspaceDoc),
  });
}

export async function workspaceGetDocument(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const docId = String(req.params.id ?? '').trim();
  const doc = await getWorkspaceDocumentRecord(ctx.workspaceKey, docId);
  if (!doc) {
    throw new NotFoundError('Document not found in the active workspace.');
  }
  sendSuccess(res, { document: decorateWorkspaceDoc(doc) });
}

export async function workspaceExtractDocument(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const docId = String(req.params.id ?? '').trim();
  const doc = await getWorkspaceDocumentRecord(ctx.workspaceKey, docId);
  if (!doc) {
    throw new NotFoundError('Document not found in the active workspace.');
  }

  if (doc.status === 'PROCESSING') {
    if (!isStaleProcessingState(doc.updatedAt)) {
      throw new AppError(
        409,
        'DOCUMENT_PROCESSING',
        'AI extraction is already in progress for this document. Please wait a moment for it to finish.'
      );
    }
    logDocumentEvent('warn', 'document.stale_processing_recovered', {
      documentId: docId,
      mimeType: doc.mimeType,
    });
  } else {
    try {
      assertValidReceiptStatusTransition(doc.status, 'PROCESSING');
    } catch (err) {
      mapSecurityError(err);
    }
  }

  await updateWorkspaceDocumentRecord(ctx.workspaceKey, docId, (existing) => ({
    ...existing,
    status: 'PROCESSING',
    processingError: null,
    updatedAt: new Date().toISOString(),
  }));

  let buffer: Buffer;
  try {
    buffer = await readPrivateFile(doc.storageKey);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Unable to retrieve the stored document file for AI extraction.';
    logDocumentEvent('error', 'document.extract.storage_read_failed', {
      documentId: docId,
      mimeType: doc.mimeType,
      errorCode: err instanceof DocumentSecurityError ? err.code : 'STORAGE_READ_ERROR',
    });
    const failed = await updateWorkspaceDocumentRecord(ctx.workspaceKey, docId, (existing) => ({
      ...existing,
      status: 'FAILED',
      processingError: message,
      updatedAt: new Date().toISOString(),
    }));
    sendSuccess(res, {
      document: decorateWorkspaceDoc(failed ?? doc),
      extractionError: message,
    });
    return;
  }

  const availableCategories = parseAvailableCategories(req.body?.availableCategories);

  try {
    const extraction = await extractReceiptWithGemini({
      fileBuffer: buffer,
      mimeType: doc.mimeType,
      fileName: doc.fileName,
      activeWorkspaceScope: ctx.workspaceScope,
      defaultCurrency: ctx.currency,
      availableCategories,
    });

    const updated = await updateWorkspaceDocumentRecord(ctx.workspaceKey, docId, (existing) => ({
      ...existing,
      status: 'REVIEW_REQUIRED',
      processingError: null,
      documentKind: extraction.documentKind,
      merchantName: extraction.merchantName,
      transactionDate: extraction.transactionDate,
      totalAmount: extraction.totalAmount,
      taxAmount: extraction.taxAmount,
      currency: extraction.currency,
      invoiceNumber: extraction.invoiceNumber,
      lineItems: extraction.lineItems,
      suggestedCategory: extraction.suggestedCategory,
      suggestedWorkspaceScope: extraction.suggestedWorkspaceScope,
      category: extraction.suggestedCategory,
      extractionConfidence: extraction.confidence,
      extractionSummary: extraction.summary,
      updatedAt: new Date().toISOString(),
    }));

    sendSuccess(res, {
      document: decorateWorkspaceDoc(updated ?? doc),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Receipt extraction failed. Please try again.';
    const failed = await updateWorkspaceDocumentRecord(ctx.workspaceKey, docId, (existing) => ({
      ...existing,
      status: 'FAILED',
      processingError: message,
      updatedAt: new Date().toISOString(),
    }));
    sendSuccess(res, {
      document: decorateWorkspaceDoc(failed ?? doc),
      extractionError: message,
    });
  }
}

export async function workspaceUpdateDocumentReview(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const docId = String(req.params.id ?? '').trim();
  const existing = await getWorkspaceDocumentRecord(ctx.workspaceKey, docId);
  if (!existing) {
    throw new NotFoundError('Document not found in the active workspace.');
  }

  const body = req.body as {
    merchantName?: string | null;
    transactionDate?: string | null;
    totalAmount?: number | null;
    taxAmount?: number | null;
    currency?: string;
    invoiceNumber?: string | null;
    category?: string | null;
    documentKind?: DocumentKindValue;
    lineItems?: ExtractedLineItem[];
    notes?: string | null;
  };

  const nextStatus: ReceiptProcessingStatus =
    existing.status === 'FAILED' || existing.status === 'UPLOADED'
      ? 'REVIEW_REQUIRED'
      : existing.status;

  const updated = await updateWorkspaceDocumentRecord(ctx.workspaceKey, docId, (doc) => ({
    ...doc,
    status: nextStatus,
    merchantName: body.merchantName !== undefined ? body.merchantName : doc.merchantName,
    transactionDate: body.transactionDate !== undefined ? body.transactionDate : doc.transactionDate,
    totalAmount: body.totalAmount !== undefined ? body.totalAmount : doc.totalAmount,
    taxAmount: body.taxAmount !== undefined ? body.taxAmount : doc.taxAmount,
    currency: body.currency !== undefined ? body.currency : doc.currency,
    invoiceNumber: body.invoiceNumber !== undefined ? body.invoiceNumber : doc.invoiceNumber,
    category: body.category !== undefined ? body.category : doc.category,
    documentKind: body.documentKind !== undefined ? body.documentKind : doc.documentKind,
    lineItems: body.lineItems !== undefined ? body.lineItems : doc.lineItems,
    notes: body.notes !== undefined ? body.notes : doc.notes,
    updatedAt: new Date().toISOString(),
  }));

  sendSuccess(res, { document: decorateWorkspaceDoc(updated ?? existing) });
}

export async function workspaceConfirmDocument(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const docId = String(req.params.id ?? '').trim();
  const existing = await getWorkspaceDocumentRecord(ctx.workspaceKey, docId);
  if (!existing) {
    throw new NotFoundError('Document not found in the active workspace.');
  }

  if (existing.status === 'PROCESSING') {
    throw new BadRequestError(
      'Document is still processing. Wait for extraction to complete before confirming.',
      'DOCUMENT_PROCESSING'
    );
  }

  if (existing.status === 'CONFIRMED') {
    throw new AppError(
      409,
      'DOCUMENT_ALREADY_CONFIRMED',
      'This document has already been confirmed and posted to your ledger.'
    );
  }

  const body = req.body as {
    merchantName: string;
    transactionDate: string;
    totalAmount: number;
    taxAmount?: number | null;
    currency: string;
    invoiceNumber?: string | null;
    category: string;
    documentKind?: DocumentKindValue;
    lineItems?: ExtractedLineItem[];
    notes?: string | null;
    attachedTransactionId?: string | null;
    attachedTransactionLabel?: string | null;
    attachedInvoiceId?: string | null;
    attachedInvoiceLabel?: string | null;
  };

  if (ctx.workspaceScope === 'personal' && body.attachedInvoiceId) {
    throw new ForbiddenError(
      'Business invoices cannot be attached to personal workspace documents.',
      'CROSS_WORKSPACE_ATTACHMENT_FORBIDDEN'
    );
  }

  const nowIso = new Date().toISOString();
  const updated = await updateWorkspaceDocumentRecord(ctx.workspaceKey, docId, (doc) => ({
    ...doc,
    status: 'CONFIRMED',
    processingError: null,
    merchantName: body.merchantName,
    transactionDate: body.transactionDate,
    totalAmount: body.totalAmount,
    taxAmount: body.taxAmount !== undefined ? body.taxAmount : doc.taxAmount,
    currency: body.currency,
    invoiceNumber: body.invoiceNumber !== undefined ? body.invoiceNumber : doc.invoiceNumber,
    category: body.category,
    documentKind: body.documentKind ?? doc.documentKind,
    lineItems: body.lineItems ?? doc.lineItems,
    notes: body.notes !== undefined ? body.notes : doc.notes,
    attachedTransactionId:
      body.attachedTransactionId !== undefined
        ? body.attachedTransactionId
        : doc.attachedTransactionId,
    attachedTransactionLabel:
      body.attachedTransactionLabel !== undefined
        ? body.attachedTransactionLabel
        : doc.attachedTransactionLabel,
    attachedInvoiceId:
      body.attachedInvoiceId !== undefined ? body.attachedInvoiceId : doc.attachedInvoiceId,
    attachedInvoiceLabel:
      body.attachedInvoiceLabel !== undefined
        ? body.attachedInvoiceLabel
        : doc.attachedInvoiceLabel,
    confirmedAt: nowIso,
    updatedAt: nowIso,
  }));

  await recordWorkspaceAuditEvent({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    action: 'DOCUMENT_CONFIRMED',
    entityType: 'ReceiptDocument',
    entityId: docId,
    summary: `Confirmed receipt "${body.merchantName}" (${body.currency} ${body.totalAmount}) and saved financial record.`,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
    metadata: {
      documentId: docId,
      merchantName: body.merchantName,
      totalAmount: body.totalAmount,
      category: body.category,
    },
  }).catch(() => undefined);

  sendSuccess(res, { document: decorateWorkspaceDoc(updated ?? existing) });
}

export async function workspaceAttachDocument(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const docId = String(req.params.id ?? '').trim();
  const existing = await getWorkspaceDocumentRecord(ctx.workspaceKey, docId);
  if (!existing) {
    throw new NotFoundError('Document not found in the active workspace.');
  }

  const body = req.body as {
    transactionId?: string | null;
    transactionLabel?: string | null;
    invoiceId?: string | null;
    invoiceLabel?: string | null;
  };

  if (ctx.workspaceScope === 'personal' && body.invoiceId) {
    throw new ForbiddenError(
      'Personal documents cannot be attached to business invoices.',
      'CROSS_WORKSPACE_ATTACHMENT_FORBIDDEN'
    );
  }

  const updated = await updateWorkspaceDocumentRecord(ctx.workspaceKey, docId, (doc) => ({
    ...doc,
    attachedTransactionId:
      body.transactionId !== undefined ? body.transactionId : doc.attachedTransactionId,
    attachedTransactionLabel:
      body.transactionLabel !== undefined
        ? body.transactionLabel
        : body.transactionId === null
          ? null
          : doc.attachedTransactionLabel,
    attachedInvoiceId:
      body.invoiceId !== undefined ? body.invoiceId : doc.attachedInvoiceId,
    attachedInvoiceLabel:
      body.invoiceLabel !== undefined
        ? body.invoiceLabel
        : body.invoiceId === null
          ? null
          : doc.attachedInvoiceLabel,
    updatedAt: new Date().toISOString(),
  }));

  sendSuccess(res, { document: decorateWorkspaceDoc(updated ?? existing) });
}

export async function workspaceCreateSignedUrl(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const docId = String(req.params.id ?? '').trim();
  const existing = await getWorkspaceDocumentRecord(ctx.workspaceKey, docId);
  if (!existing) {
    throw new NotFoundError('Document not found in the active workspace.');
  }

  const disposition = (req.body?.disposition === 'attachment' ? 'attachment' : 'inline') as
    | 'inline'
    | 'attachment';

  const link = buildSignedAccessLink({
    docId: existing.id,
    workspaceKey: existing.workspaceKey,
    storageKey: existing.storageKey,
    disposition,
  });

  await recordWorkspaceAuditEvent({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    action: 'DOCUMENT_SIGNED_ACCESS',
    entityType: 'ReceiptDocument',
    entityId: existing.id,
    summary: `Issued temporary ${disposition} access link for "${existing.fileName}".`,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
    metadata: {
      documentId: existing.id,
      fileName: existing.fileName,
      disposition,
      expiresInSeconds: link.expiresInSeconds,
    },
  }).catch(() => undefined);

  sendSuccess(res, {
    documentId: existing.id,
    fileName: existing.fileName,
    mimeType: existing.mimeType,
    disposition,
    ...link,
  });
}

export async function workspaceArchiveDocument(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const docId = String(req.params.id ?? '').trim();
  const existing = await getWorkspaceDocumentRecord(ctx.workspaceKey, docId);
  if (!existing) {
    throw new NotFoundError('Document not found in the active workspace.');
  }

  const archived = Boolean(req.body?.archived ?? true);
  const nowIso = new Date().toISOString();

  const updated = await updateWorkspaceDocumentRecord(ctx.workspaceKey, docId, (doc) => ({
    ...doc,
    isArchived: archived,
    archivedAt: archived ? nowIso : null,
    updatedAt: nowIso,
  }));

  await recordWorkspaceAuditEvent({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    action: 'DOCUMENT_ARCHIVED',
    entityType: 'ReceiptDocument',
    entityId: existing.id,
    summary: archived
      ? `Archived document "${existing.fileName}".`
      : `Restored archived document "${existing.fileName}".`,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
    metadata: {
      documentId: existing.id,
      fileName: existing.fileName,
      archived,
    },
  }).catch(() => undefined);

  sendSuccess(res, { document: decorateWorkspaceDoc(updated ?? existing) });
}

/* ============================================================================
 * 3. AUTHENTICATED PRISMA MYSQL DOCUMENT ENDPOINTS (/api/v1/documents/*)
 *    Enforces requireAuth + requireWorkspaceAccess() on every file operation
 * ========================================================================== */

function serializePrismaDocument(
  doc: {
    id: bigint;
    workspaceId: bigint;
    transactionId: bigint | null;
    invoiceId: bigint | null;
    billId: bigint | null;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    sha256Hash: string | null;
    storageUrl: string;
    documentKind: string;
    ocrStatus: string;
    processingError: string | null;
    extractedVendor: string | null;
    extractedAmount: unknown;
    extractedTaxAmount: unknown;
    currencyCode: string;
    extractedDate: Date | null;
    invoiceNumber: string | null;
    suggestedCategory: string | null;
    suggestedWorkspaceScope: string | null;
    category: string | null;
    notes: string | null;
    extractionConfidence: unknown;
    extractedJson: unknown;
    isArchived: boolean;
    archivedAt: Date | null;
    confirmedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    transaction?: { id: bigint; description: string; amount: unknown; transactionDate: Date } | null;
    invoice?: { id: bigint; invoiceNumber: string; totalAmount: unknown } | null;
  },
  workspaceScope: WorkspaceScopeValue,
  workspaceName: string
) {
  const workspaceKey = `db:${doc.workspaceId.toString()}`;
  const previewLink = buildSignedAccessLink({
    docId: doc.id.toString(),
    workspaceKey,
    storageKey: doc.storageUrl,
    disposition: 'inline',
  });

  const jsonMeta =
    doc.extractedJson && typeof doc.extractedJson === 'object'
      ? (doc.extractedJson as { lineItems?: ExtractedLineItem[]; summary?: string })
      : {};

  const attachedTransactionLabel = doc.transaction
    ? `${doc.transaction.description} · ${doc.currencyCode} ${toNumber(doc.transaction.amount as never).toFixed(2)}`
    : null;
  const attachedInvoiceLabel = doc.invoice
    ? `${doc.invoice.invoiceNumber} · ${doc.currencyCode} ${toNumber(doc.invoice.totalAmount as never).toFixed(2)}`
    : null;

  return {
    id: doc.id.toString(),
    workspaceId: doc.workspaceId.toString(),
    workspaceKey,
    workspaceScope,
    workspaceName,
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    fileSizeBytes: doc.fileSizeBytes,
    sha256Hash: doc.sha256Hash,
    documentKind: doc.documentKind,
    status: doc.ocrStatus,
    processingError: doc.processingError,
    merchantName: doc.extractedVendor,
    transactionDate: doc.extractedDate ? doc.extractedDate.toISOString().slice(0, 10) : null,
    totalAmount: doc.extractedAmount !== null ? toNumber(doc.extractedAmount as never) : null,
    taxAmount: doc.extractedTaxAmount !== null ? toNumber(doc.extractedTaxAmount as never) : null,
    currency: doc.currencyCode,
    invoiceNumber: doc.invoiceNumber,
    lineItems: Array.isArray(jsonMeta.lineItems) ? jsonMeta.lineItems : [],
    extractionSummary: typeof jsonMeta.summary === 'string' ? jsonMeta.summary : null,
    suggestedCategory: doc.suggestedCategory,
    suggestedWorkspaceScope: doc.suggestedWorkspaceScope,
    category: doc.category,
    notes: doc.notes,
    extractionConfidence:
      doc.extractionConfidence !== null ? toNumber(doc.extractionConfidence as never) : null,
    attachedTransactionId: doc.transactionId ? doc.transactionId.toString() : null,
    attachedTransactionLabel,
    attachedInvoiceId: doc.invoiceId ? doc.invoiceId.toString() : null,
    attachedInvoiceLabel,
    attachedBillId: doc.billId ? doc.billId.toString() : null,
    isArchived: doc.isArchived,
    archivedAt: doc.archivedAt?.toISOString() ?? null,
    confirmedAt: doc.confirmedAt?.toISOString() ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    previewUrl: previewLink.url,
    previewExpiresAt: previewLink.expiresAt,
  };
}

export async function uploadAuthDocument(req: Request, res: Response): Promise<void> {
  const ws = req.workspaceContext!;
  const file = req.file;
  if (!file || !file.buffer) {
    throw new BadRequestError('No file uploaded.', 'FILE_REQUIRED');
  }

  let validated;
  try {
    validated = validateUploadedFileBuffer({
      buffer: file.buffer,
      originalName: file.originalname,
      declaredMime: file.mimetype,
    });
  } catch (err) {
    mapSecurityError(err);
  }

  const workspaceScope: WorkspaceScopeValue = ws.type === 'BUSINESS' ? 'business' : 'personal';
  const dbWorkspaceKey = `db_${ws.id.toString()}`;
  const stored = await writePrivateFile({
    workspaceKey: dbWorkspaceKey,
    extension: validated.extension,
    mimeType: validated.detectedMime,
    buffer: file.buffer,
  });

  const autoExtract = String(req.body?.autoExtract ?? 'true').toLowerCase() !== 'false';
  const documentKind = parseDocumentKindInput(req.body?.documentKind, validated.detectedMime);

  const created = await getPrismaClient().receiptDocument.create({
    data: {
      workspaceId: ws.id,
      uploadedById: req.authUser?.id ?? null,
      fileName: validated.sanitizedFileName,
      mimeType: validated.detectedMime,
      fileSizeBytes: validated.fileSizeBytes,
      sha256Hash: validated.sha256Hash,
      storageUrl: stored.storageKey,
      documentKind,
      ocrStatus: 'UPLOADED',
      currencyCode: ws.currencyCode,
      suggestedWorkspaceScope: workspaceScope,
      notes: typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 1000) : null,
    },
  });

  if (!autoExtract) {
    sendSuccess(
      res,
      { document: serializePrismaDocument(created, workspaceScope, ws.name) },
      201
    );
    return;
  }

  await getPrismaClient().receiptDocument.update({
    where: { id: created.id },
    data: { ocrStatus: 'PROCESSING', processingError: null },
  });

  const categories = await getPrismaClient().category.findMany({
    where: { workspaceId: ws.id, kind: 'EXPENSE' },
    select: { name: true },
  });

  try {
    const extraction = await extractReceiptWithGemini({
      fileBuffer: file.buffer,
      mimeType: validated.detectedMime,
      fileName: validated.sanitizedFileName,
      activeWorkspaceScope: workspaceScope,
      defaultCurrency: ws.currencyCode,
      availableCategories: categories.map((c) => c.name),
    });

    const updated = await getPrismaClient().receiptDocument.update({
      where: { id: created.id },
      data: {
        ocrStatus: 'REVIEW_REQUIRED',
        processingError: null,
        documentKind: extraction.documentKind,
        extractedVendor: extraction.merchantName,
        extractedAmount: extraction.totalAmount,
        extractedTaxAmount: extraction.taxAmount,
        currencyCode: extraction.currency,
        extractedDate: extraction.transactionDate ? new Date(`${extraction.transactionDate}T00:00:00Z`) : null,
        invoiceNumber: extraction.invoiceNumber,
        suggestedCategory: extraction.suggestedCategory,
        suggestedWorkspaceScope: extraction.suggestedWorkspaceScope,
        category: extraction.suggestedCategory,
        extractionConfidence: extraction.confidence,
        extractedJson: {
          lineItems: extraction.lineItems,
          summary: extraction.summary,
        } as never,
      },
    });

    sendSuccess(
      res,
      {
        document: serializePrismaDocument(updated, workspaceScope, ws.name),
        statusTimeline: ['UPLOADED', 'PROCESSING', 'REVIEW_REQUIRED'],
      },
      201
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Receipt extraction failed.';
    const failed = await getPrismaClient().receiptDocument.update({
      where: { id: created.id },
      data: { ocrStatus: 'FAILED', processingError: message },
    });

    sendSuccess(
      res,
      {
        document: serializePrismaDocument(failed, workspaceScope, ws.name),
        extractionError: message,
        statusTimeline: ['UPLOADED', 'PROCESSING', 'FAILED'],
      },
      201
    );
  }
}

export async function listAuthDocuments(req: Request, res: Response): Promise<void> {
  const ws = req.workspaceContext!;
  const workspaceScope: WorkspaceScopeValue = ws.type === 'BUSINESS' ? 'business' : 'personal';
  const query = req.query as unknown as {
    search?: string;
    category?: string;
    status?: ReceiptProcessingStatus;
    archived?: 'true' | 'false' | 'all';
    from?: string;
    to?: string;
  };

  const allWorkspaceDocs = await getPrismaClient().receiptDocument.findMany({
    where: { workspaceId: ws.id },
    include: {
      transaction: { select: { id: true, description: true, amount: true, transactionDate: true } },
      invoice: { select: { id: true, invoiceNumber: true, totalAmount: true } },
    },
    orderBy: [{ extractedDate: 'desc' }, { createdAt: 'desc' }],
    take: 500,
  });

  const serializedAll = allWorkspaceDocs.map((d) =>
    serializePrismaDocument(d, workspaceScope, ws.name)
  );

  const summary = {
    totalActive: serializedAll.filter((d) => !d.isArchived).length,
    uploaded: serializedAll.filter((d) => !d.isArchived && d.status === 'UPLOADED').length,
    processing: serializedAll.filter((d) => !d.isArchived && d.status === 'PROCESSING').length,
    reviewRequired: serializedAll.filter((d) => !d.isArchived && d.status === 'REVIEW_REQUIRED').length,
    confirmed: serializedAll.filter((d) => !d.isArchived && d.status === 'CONFIRMED').length,
    failed: serializedAll.filter((d) => !d.isArchived && d.status === 'FAILED').length,
    archived: serializedAll.filter((d) => d.isArchived).length,
  };

  let filtered = serializedAll;
  const archivedFilter = query.archived ?? 'false';
  if (archivedFilter === 'false') {
    filtered = filtered.filter((d) => !d.isArchived);
  } else if (archivedFilter === 'true') {
    filtered = filtered.filter((d) => d.isArchived);
  }

  if (query.status) {
    filtered = filtered.filter((d) => d.status === query.status);
  }
  if (query.category && query.category.toLowerCase() !== 'all') {
    const catLower = query.category.toLowerCase();
    filtered = filtered.filter(
      (d) => (d.category ?? d.suggestedCategory ?? '').toLowerCase() === catLower
    );
  }
  if (query.search) {
    const q = query.search.toLowerCase();
    filtered = filtered.filter(
      (d) =>
        d.fileName.toLowerCase().includes(q) ||
        (d.merchantName ?? '').toLowerCase().includes(q) ||
        (d.invoiceNumber ?? '').toLowerCase().includes(q) ||
        (d.category ?? '').toLowerCase().includes(q) ||
        (d.suggestedCategory ?? '').toLowerCase().includes(q) ||
        (d.notes ?? '').toLowerCase().includes(q) ||
        (d.attachedTransactionLabel ?? '').toLowerCase().includes(q) ||
        (d.attachedInvoiceLabel ?? '').toLowerCase().includes(q)
    );
  }
  if (query.from) {
    filtered = filtered.filter((d) => {
      const effectiveDate = d.transactionDate ?? d.createdAt.slice(0, 10);
      return effectiveDate >= query.from!;
    });
  }
  if (query.to) {
    filtered = filtered.filter((d) => {
      const effectiveDate = d.transactionDate ?? d.createdAt.slice(0, 10);
      return effectiveDate <= query.to!;
    });
  }

  sendSuccess(res, {
    workspaceId: ws.id.toString(),
    workspaceKey: `db:${ws.id.toString()}`,
    workspaceScope,
    workspaceName: ws.name,
    summary,
    documents: filtered.slice(0, 200),
  });
}

export async function getAuthDocument(req: Request, res: Response): Promise<void> {
  const ws = req.workspaceContext!;
  const workspaceScope: WorkspaceScopeValue = ws.type === 'BUSINESS' ? 'business' : 'personal';
  const docId = parsePositiveBigInt(req.params.id, 'documentId');

  const doc = await getPrismaClient().receiptDocument.findFirst({
    where: { id: docId, workspaceId: ws.id },
  });
  if (!doc) {
    throw new NotFoundError('Document not found in this workspace.');
  }

  sendSuccess(res, { document: serializePrismaDocument(doc, workspaceScope, ws.name) });
}

export async function updateAuthDocumentReview(req: Request, res: Response): Promise<void> {
  const ws = req.workspaceContext!;
  const workspaceScope: WorkspaceScopeValue = ws.type === 'BUSINESS' ? 'business' : 'personal';
  const docId = parsePositiveBigInt(req.params.id, 'documentId');

  const existing = await getPrismaClient().receiptDocument.findFirst({
    where: { id: docId, workspaceId: ws.id },
  });
  if (!existing) {
    throw new NotFoundError('Document not found in this workspace.');
  }

  const body = req.body as {
    merchantName?: string | null;
    transactionDate?: string | null;
    totalAmount?: number | null;
    taxAmount?: number | null;
    currency?: string;
    invoiceNumber?: string | null;
    category?: string | null;
    documentKind?: DocumentKindValue;
    lineItems?: ExtractedLineItem[];
    notes?: string | null;
  };

  const prevJson =
    existing.extractedJson && typeof existing.extractedJson === 'object'
      ? (existing.extractedJson as Record<string, unknown>)
      : {};

  const updated = await getPrismaClient().receiptDocument.update({
    where: { id: existing.id },
    data: {
      ocrStatus:
        existing.ocrStatus === 'FAILED' || existing.ocrStatus === 'UPLOADED'
          ? 'REVIEW_REQUIRED'
          : existing.ocrStatus,
      extractedVendor: body.merchantName !== undefined ? body.merchantName : existing.extractedVendor,
      extractedDate:
        body.transactionDate !== undefined
          ? body.transactionDate
            ? new Date(`${body.transactionDate}T00:00:00Z`)
            : null
          : existing.extractedDate,
      extractedAmount: body.totalAmount !== undefined ? body.totalAmount : existing.extractedAmount,
      extractedTaxAmount:
        body.taxAmount !== undefined ? body.taxAmount : existing.extractedTaxAmount,
      currencyCode: body.currency ?? existing.currencyCode,
      invoiceNumber: body.invoiceNumber !== undefined ? body.invoiceNumber : existing.invoiceNumber,
      category: body.category !== undefined ? body.category : existing.category,
      documentKind: body.documentKind ?? existing.documentKind,
      notes: body.notes !== undefined ? body.notes : existing.notes,
      extractedJson:
        body.lineItems !== undefined
          ? ({ ...prevJson, lineItems: body.lineItems } as never)
          : (existing.extractedJson as never),
    },
  });

  sendSuccess(res, { document: serializePrismaDocument(updated, workspaceScope, ws.name) });
}

export async function extractAuthDocument(req: Request, res: Response): Promise<void> {
  const ws = req.workspaceContext!;
  const workspaceScope: WorkspaceScopeValue = ws.type === 'BUSINESS' ? 'business' : 'personal';
  const docId = parsePositiveBigInt(req.params.id, 'documentId');

  const existing = await getPrismaClient().receiptDocument.findFirst({
    where: { id: docId, workspaceId: ws.id },
  });
  if (!existing) {
    throw new NotFoundError('Document not found in this workspace.');
  }

  const currentStatus = existing.ocrStatus as ReceiptProcessingStatus;
  if (currentStatus === 'PROCESSING') {
    if (!isStaleProcessingState(existing.updatedAt)) {
      throw new AppError(
        409,
        'DOCUMENT_PROCESSING',
        'AI extraction is already in progress for this document. Please wait a moment for it to finish.'
      );
    }
    logDocumentEvent('warn', 'auth_document.stale_processing_recovered', {
      documentId: existing.id.toString(),
      mimeType: existing.mimeType,
    });
  } else {
    try {
      assertValidReceiptStatusTransition(currentStatus, 'PROCESSING');
    } catch (err) {
      mapSecurityError(err);
    }
  }

  await getPrismaClient().receiptDocument.update({
    where: { id: existing.id },
    data: { ocrStatus: 'PROCESSING', processingError: null },
  });

  let buffer: Buffer;
  try {
    buffer = await readPrivateFile(existing.storageUrl);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Unable to retrieve the stored document file for AI extraction.';
    logDocumentEvent('error', 'auth_document.extract.storage_read_failed', {
      documentId: existing.id.toString(),
      mimeType: existing.mimeType,
      errorCode: err instanceof DocumentSecurityError ? err.code : 'STORAGE_READ_ERROR',
    });
    const failed = await getPrismaClient().receiptDocument.update({
      where: { id: existing.id },
      data: { ocrStatus: 'FAILED', processingError: message },
    });
    sendSuccess(res, {
      document: serializePrismaDocument(failed, workspaceScope, ws.name),
      extractionError: message,
    });
    return;
  }

  const categories = await getPrismaClient().category.findMany({
    where: { workspaceId: ws.id, kind: 'EXPENSE' },
    select: { name: true },
  });

  try {
    const extraction = await extractReceiptWithGemini({
      fileBuffer: buffer,
      mimeType: existing.mimeType as AllowedDocumentMime,
      fileName: existing.fileName,
      activeWorkspaceScope: workspaceScope,
      defaultCurrency: ws.currencyCode,
      availableCategories: categories.map((c) => c.name),
    });

    const updated = await getPrismaClient().receiptDocument.update({
      where: { id: existing.id },
      data: {
        ocrStatus: 'REVIEW_REQUIRED',
        processingError: null,
        documentKind: extraction.documentKind,
        extractedVendor: extraction.merchantName,
        extractedAmount: extraction.totalAmount,
        extractedTaxAmount: extraction.taxAmount,
        currencyCode: extraction.currency,
        extractedDate: extraction.transactionDate
          ? new Date(`${extraction.transactionDate}T00:00:00Z`)
          : null,
        invoiceNumber: extraction.invoiceNumber,
        suggestedCategory: extraction.suggestedCategory,
        suggestedWorkspaceScope: extraction.suggestedWorkspaceScope,
        category: extraction.suggestedCategory,
        extractionConfidence: extraction.confidence,
        extractedJson: {
          lineItems: extraction.lineItems,
          summary: extraction.summary,
        } as never,
      },
    });

    sendSuccess(res, {
      document: serializePrismaDocument(updated, workspaceScope, ws.name),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Receipt extraction failed.';
    const failed = await getPrismaClient().receiptDocument.update({
      where: { id: existing.id },
      data: { ocrStatus: 'FAILED', processingError: message },
    });

    sendSuccess(res, {
      document: serializePrismaDocument(failed, workspaceScope, ws.name),
      extractionError: message,
    });
  }
}

export async function confirmAuthDocument(req: Request, res: Response): Promise<void> {
  const ws = req.workspaceContext!;
  const workspaceScope: WorkspaceScopeValue = ws.type === 'BUSINESS' ? 'business' : 'personal';
  const docId = parsePositiveBigInt(req.params.id, 'documentId');

  const body = req.body as {
    merchantName: string;
    transactionDate: string;
    totalAmount: number;
    taxAmount?: number | null;
    currency: string;
    invoiceNumber?: string | null;
    category: string;
    documentKind?: DocumentKindValue;
    lineItems?: ExtractedLineItem[];
    notes?: string | null;
    accountId?: string;
    categoryId?: string;
  };

  const cleanAmount = roundMoney4(body.totalAmount);
  const cleanTaxAmount =
    body.taxAmount !== undefined && body.taxAmount !== null ? roundMoney4(body.taxAmount) : null;
  const parsedTxDate = new Date(`${body.transactionDate}T00:00:00Z`);
  if (Number.isNaN(parsedTxDate.getTime())) {
    throw new BadRequestError('Invalid transactionDate. Expected YYYY-MM-DD.', 'INVALID_DATE');
  }

  const safeMerchant = body.merchantName.trim().slice(0, 140);
  const safeInvoiceNo = body.invoiceNumber ? body.invoiceNumber.trim().slice(0, 64) : null;
  const safeDescription = (safeInvoiceNo ? `${safeMerchant} (${safeInvoiceNo})` : safeMerchant).slice(
    0,
    255
  );
  const safeCategoryName = body.category.trim().slice(0, 80);
  const safeNotes = body.notes ? body.notes.trim().slice(0, 1000) : null;

  const requestedAccountId = body.accountId
    ? parsePositiveBigInt(body.accountId, 'accountId')
    : undefined;
  const requestedCategoryId = body.categoryId
    ? parsePositiveBigInt(body.categoryId, 'categoryId')
    : undefined;

  const result = await getPrismaClient().$transaction(async (tx) => {
    const existing = await tx.receiptDocument.findFirst({
      where: { id: docId, workspaceId: ws.id },
    });
    if (!existing) {
      throw new NotFoundError('Document not found in this workspace.');
    }

    if (existing.ocrStatus === 'PROCESSING') {
      throw new BadRequestError(
        'Document is still processing. Wait for extraction to complete before confirming.',
        'DOCUMENT_PROCESSING'
      );
    }

    if (existing.ocrStatus === 'CONFIRMED' || existing.transactionId !== null) {
      throw new AppError(
        409,
        'DOCUMENT_ALREADY_CONFIRMED',
        'This document has already been confirmed and linked to a financial transaction.'
      );
    }

    // Atomic conditional lock inside $transaction guarantees concurrent duplicate
    // confirmation attempts cannot create duplicate transactions or double-deduct balances.
    const claimed = await tx.receiptDocument.updateMany({
      where: {
        id: existing.id,
        workspaceId: ws.id,
        ocrStatus: { not: 'CONFIRMED' },
        transactionId: null,
      },
      data: {
        ocrStatus: 'CONFIRMED',
        processingError: null,
        confirmedAt: new Date(),
      },
    });
    if (claimed.count !== 1) {
      throw new AppError(
        409,
        'DOCUMENT_ALREADY_CONFIRMED',
        'This document has already been confirmed and linked to a financial transaction.'
      );
    }

    // Resolve an authorized active account inside THIS workspace ONLY
    const account = requestedAccountId
      ? await tx.account.findFirst({
          where: { id: requestedAccountId, workspaceId: ws.id, isActive: true },
        })
      : await tx.account.findFirst({
          where: { workspaceId: ws.id, isActive: true },
          orderBy: { createdAt: 'asc' },
        });

    if (!account) {
      throw new BadRequestError(
        'An active account in this workspace is required to confirm and record the transaction.',
        'ACCOUNT_REQUIRED'
      );
    }

    // Resolve or safely create the expense category inside THIS workspace ONLY
    let category = requestedCategoryId
      ? await tx.category.findFirst({
          where: { id: requestedCategoryId, workspaceId: ws.id },
        })
      : await tx.category.findFirst({
          where: { workspaceId: ws.id, name: safeCategoryName, kind: 'EXPENSE' },
        });

    if (!category && !requestedCategoryId && safeCategoryName) {
      category = await tx.category.create({
        data: {
          workspaceId: ws.id,
          name: safeCategoryName,
          kind: 'EXPENSE',
          colorHex: '#8B5CF6',
          isSystem: false,
        },
      });
    }

    const createdTx = await tx.transaction.create({
      data: {
        workspaceId: ws.id,
        accountId: account.id,
        categoryId: category?.id ?? null,
        createdById: req.authUser?.id ?? null,
        type: 'EXPENSE',
        amount: cleanAmount,
        currencyCode: body.currency || account.currencyCode,
        transactionDate: parsedTxDate,
        description: safeDescription,
        counterparty: safeMerchant,
        referenceNo: safeInvoiceNo,
        status: 'CLEARED',
        isInternalTransfer: false,
        notes: safeNotes,
      },
      include: {
        account: { select: { id: true, name: true, accountType: true, currentBalance: true } },
        category: { select: { id: true, name: true, kind: true, colorHex: true } },
        attachments: true,
      },
    });

    const updatedAccount = await tx.account.update({
      where: { id: account.id },
      data: {
        currentBalance: { decrement: cleanAmount },
      },
    });

    const prevJson =
      existing.extractedJson && typeof existing.extractedJson === 'object'
        ? (existing.extractedJson as Record<string, unknown>)
        : {};

    const confirmedDoc = await tx.receiptDocument.update({
      where: { id: existing.id },
      data: {
        ocrStatus: 'CONFIRMED',
        processingError: null,
        transactionId: createdTx.id,
        extractedVendor: safeMerchant,
        extractedDate: parsedTxDate,
        extractedAmount: cleanAmount,
        extractedTaxAmount: cleanTaxAmount ?? existing.extractedTaxAmount,
        currencyCode: body.currency || account.currencyCode,
        invoiceNumber: safeInvoiceNo ?? existing.invoiceNumber,
        category: category?.name ?? safeCategoryName,
        documentKind: body.documentKind ?? existing.documentKind,
        notes: safeNotes ?? existing.notes,
        confirmedAt: new Date(),
        extractedJson:
          body.lineItems !== undefined
            ? ({ ...prevJson, lineItems: body.lineItems } as never)
            : (existing.extractedJson as never),
      },
    });

    await tx.auditLog.create({
      data: {
        workspaceId: ws.id,
        userId: req.authUser?.id ?? null,
        action: 'DOCUMENT_CONFIRMED',
        entityType: 'ReceiptDocument',
        entityId: existing.id.toString(),
        afterJson: {
          documentId: existing.id.toString(),
          transactionId: createdTx.id.toString(),
          accountId: account.id.toString(),
          amount: cleanAmount,
          currency: body.currency || account.currencyCode,
        },
      },
    });

    return {
      createdTx: {
        ...createdTx,
        account: {
          id: updatedAccount.id,
          name: updatedAccount.name,
          accountType: updatedAccount.accountType,
          currentBalance: updatedAccount.currentBalance,
        },
      },
      updatedAccount,
      confirmedDoc: {
        ...confirmedDoc,
        transaction: {
          id: createdTx.id,
          description: createdTx.description,
          amount: createdTx.amount,
          transactionDate: createdTx.transactionDate,
        },
      },
    };
  });

  logDocumentEvent('info', 'auth_document.confirmed', {
    documentId: result.confirmedDoc.id.toString(),
    transactionId: result.createdTx.id.toString(),
    workspaceId: ws.id.toString(),
    workspaceScope,
  });

  sendSuccess(res, {
    document: serializePrismaDocument(result.confirmedDoc, workspaceScope, ws.name),
    transactionId: result.createdTx.id.toString(),
    transaction: result.createdTx,
    account: result.updatedAccount,
  });
}

export async function attachAuthDocument(req: Request, res: Response): Promise<void> {
  const ws = req.workspaceContext!;
  const workspaceScope: WorkspaceScopeValue = ws.type === 'BUSINESS' ? 'business' : 'personal';
  const docId = parsePositiveBigInt(req.params.id, 'documentId');

  const existing = await getPrismaClient().receiptDocument.findFirst({
    where: { id: docId, workspaceId: ws.id },
  });
  if (!existing) {
    throw new NotFoundError('Document not found in this workspace.');
  }

  const body = req.body as {
    transactionId?: string | null;
    invoiceId?: string | null;
  };

  let transactionId: bigint | null | undefined = undefined;
  let invoiceId: bigint | null | undefined = undefined;

  if (body.transactionId !== undefined) {
    if (body.transactionId === null) {
      transactionId = null;
    } else {
      const txId = parsePositiveBigInt(body.transactionId, 'transactionId');
      const tx = await getPrismaClient().transaction.findFirst({
        where: { id: txId, workspaceId: ws.id },
        select: { id: true },
      });
      if (!tx) {
        throw new NotFoundError('Transaction not found in this workspace.');
      }
      transactionId = tx.id;
    }
  }

  if (body.invoiceId !== undefined) {
    if (body.invoiceId === null) {
      invoiceId = null;
    } else {
      if (ws.type !== 'BUSINESS') {
        throw new ForbiddenError('Invoices can only be attached inside a business workspace.');
      }
      const invId = parsePositiveBigInt(body.invoiceId, 'invoiceId');
      const inv = await getPrismaClient().invoice.findFirst({
        where: { id: invId, workspaceId: ws.id },
        select: { id: true },
      });
      if (!inv) {
        throw new NotFoundError('Invoice not found in this business workspace.');
      }
      invoiceId = inv.id;
    }
  }

  const updated = await getPrismaClient().receiptDocument.update({
    where: { id: existing.id },
    data: {
      ...(transactionId !== undefined ? { transactionId } : {}),
      ...(invoiceId !== undefined ? { invoiceId } : {}),
    },
  });

  sendSuccess(res, { document: serializePrismaDocument(updated, workspaceScope, ws.name) });
}

export async function createAuthSignedUrl(req: Request, res: Response): Promise<void> {
  const ws = req.workspaceContext!;
  const docId = parsePositiveBigInt(req.params.id, 'documentId');
  const existing = await getPrismaClient().receiptDocument.findFirst({
    where: { id: docId, workspaceId: ws.id },
  });
  if (!existing) {
    throw new NotFoundError('Document not found in this workspace.');
  }

  const disposition = (req.body?.disposition === 'attachment' ? 'attachment' : 'inline') as
    | 'inline'
    | 'attachment';

  const link = buildSignedAccessLink({
    docId: existing.id.toString(),
    workspaceKey: `db:${ws.id.toString()}`,
    storageKey: existing.storageUrl,
    disposition,
  });

  sendSuccess(res, {
    documentId: existing.id.toString(),
    fileName: existing.fileName,
    mimeType: existing.mimeType,
    disposition,
    ...link,
  });
}

export async function archiveAuthDocument(req: Request, res: Response): Promise<void> {
  const ws = req.workspaceContext!;
  const workspaceScope: WorkspaceScopeValue = ws.type === 'BUSINESS' ? 'business' : 'personal';
  const docId = parsePositiveBigInt(req.params.id, 'documentId');

  const existing = await getPrismaClient().receiptDocument.findFirst({
    where: { id: docId, workspaceId: ws.id },
  });
  if (!existing) {
    throw new NotFoundError('Document not found in this workspace.');
  }

  const archived = Boolean(req.body?.archived ?? true);
  const updated = await getPrismaClient().receiptDocument.update({
    where: { id: existing.id },
    data: {
      isArchived: archived,
      archivedAt: archived ? new Date() : null,
    },
  });

  sendSuccess(res, { document: serializePrismaDocument(updated, workspaceScope, ws.name) });
}
