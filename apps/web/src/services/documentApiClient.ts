import { resolveApiUrl } from './apiBaseUrl';

export type DocumentProcessingStatus =
  | 'UPLOADED'
  | 'PROCESSING'
  | 'REVIEW_REQUIRED'
  | 'CONFIRMED'
  | 'FAILED';

export type DocumentKind =
  | 'RECEIPT_IMAGE'
  | 'SHOPPING_BILL'
  | 'EXPENSE_RECEIPT'
  | 'BUSINESS_PURCHASE_INVOICE'
  | 'PDF_DOCUMENT'
  | 'OTHER';

export interface DocumentLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface DocumentRecordDto {
  id: string;
  workspaceKey: string;
  workspaceScope: 'personal' | 'business';
  workspaceName: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  fileSizeBytes: number;
  sha256Hash: string;
  documentKind: DocumentKind;
  status: DocumentProcessingStatus;
  processingError: string | null;
  merchantName: string | null;
  transactionDate: string | null;
  totalAmount: number | null;
  taxAmount: number | null;
  currency: string;
  invoiceNumber: string | null;
  lineItems: DocumentLineItem[];
  suggestedCategory: string | null;
  suggestedWorkspaceScope: 'personal' | 'business' | null;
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
  previewUrl: string;
  previewExpiresAt: string;
}

export interface DocumentListSummary {
  totalActive: number;
  uploaded: number;
  processing: number;
  reviewRequired: number;
  confirmed: number;
  failed: number;
  archived: number;
}

export interface SignedDocumentLinkDto {
  documentId: string;
  fileName: string;
  mimeType: string;
  disposition: 'inline' | 'attachment';
  url: string;
  expiresAt: string;
  expiresInSeconds: number;
}

export interface WorkspaceDocumentHeaders {
  scope: 'personal' | 'business';
  workspaceKey: string;
  workspaceName: string;
  currency: string;
}

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
}

export class DocumentRequestError extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'DocumentRequestError';
    this.status = status;
    this.code = code;
  }
}

const DEFAULT_DOCUMENT_TIMEOUT_MS = 30_000;
const UPLOAD_DOCUMENT_TIMEOUT_MS = 45_000;
// Exceeds backend GEMINI_OCR_TIMEOUT_MS (90s default) so structured backend errors arrive cleanly
const OCR_EXTRACT_TIMEOUT_MS = 105_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutMessage: string
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  let didTimeout = false;
  const timer = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (didTimeout) {
      throw new DocumentRequestError(timeoutMessage, 504, 'CLIENT_TIMEOUT');
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function buildHeaders(ws: WorkspaceDocumentHeaders, isJson = false): HeadersInit {
  return {
    'X-Workspace-Scope': ws.scope,
    'X-Workspace-Key': ws.workspaceKey,
    'X-Workspace-Name': ws.workspaceName,
    'X-Workspace-Currency': ws.currency,
    'X-Requested-With': 'FinTrackWeb',
    ...(isJson ? { 'Content-Type': 'application/json' } : {}),
  };
}

async function parseEnvelope<T>(res: Response): Promise<T> {
  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await res.json()) as ApiEnvelope<T>;
  } catch {
    // non-json error fallback
  }
  if (!res.ok || !payload?.success || payload.data === undefined) {
    const message =
      payload?.error?.message || `Document request failed with status ${res.status}.`;
    throw new DocumentRequestError(message, res.status, payload?.error?.code);
  }
  return payload.data;
}

function normalizeDocumentUrls(doc: DocumentRecordDto): DocumentRecordDto {
  return {
    ...doc,
    previewUrl: doc.previewUrl ? resolveApiUrl(doc.previewUrl) : doc.previewUrl,
  };
}

/**
 * Fetches a private signed document over CORS into a same-origin Blob for reliable
 * inline PDF/image preview without cross-origin iframe PDF viewer issues.
 */
export async function fetchSignedDocumentBlob(
  signedUrl: string,
  expectedMimeType: string,
  signal?: AbortSignal
): Promise<Blob> {
  const res = await fetchWithTimeout(
    resolveApiUrl(signedUrl),
    {
      method: 'GET',
      credentials: 'include',
      signal,
    },
    DEFAULT_DOCUMENT_TIMEOUT_MS,
    'Document preview timed out while downloading from private storage. Click Retry Preview or Download.'
  );

  if (!res.ok) {
    let errorMessage = `Unable to load document preview (HTTP ${res.status}).`;
    let errorCode: string | undefined;
    try {
      const json = (await res.json()) as ApiEnvelope<unknown>;
      if (json?.error?.message) errorMessage = json.error.message;
      errorCode = json?.error?.code;
    } catch {
      // non-json error body
    }
    throw new DocumentRequestError(errorMessage, res.status, errorCode);
  }

  const buffer = await res.arrayBuffer();
  if (buffer.byteLength === 0) {
    throw new DocumentRequestError(
      'Received an empty document stream from private storage.',
      502,
      'EMPTY_DOCUMENT_STREAM'
    );
  }

  const headerType = res.headers.get('content-type')?.split(';')[0]?.trim();
  return new Blob([buffer], { type: headerType || expectedMimeType });
}

export async function listWorkspaceDocuments(
  ws: WorkspaceDocumentHeaders,
  filters?: {
    search?: string;
    category?: string;
    status?: DocumentProcessingStatus | '';
    archived?: 'true' | 'false' | 'all';
    from?: string;
    to?: string;
  }
): Promise<{
  workspaceScope: 'personal' | 'business';
  workspaceName: string;
  summary: DocumentListSummary;
  documents: DocumentRecordDto[];
}> {
  const params = new URLSearchParams();
  if (filters?.search?.trim()) params.set('search', filters.search.trim());
  if (filters?.category && filters.category !== 'all') params.set('category', filters.category);
  if (filters?.status) params.set('status', filters.status);
  if (filters?.archived) params.set('archived', filters.archived);
  if (filters?.from) params.set('from', filters.from);
  if (filters?.to) params.set('to', filters.to);

  const qs = params.toString();
  const res = await fetchWithTimeout(
    resolveApiUrl(`/api/v1/documents/workspace${qs ? `?${qs}` : ''}`),
    {
      method: 'GET',
      credentials: 'include',
      headers: buildHeaders(ws),
    },
    DEFAULT_DOCUMENT_TIMEOUT_MS,
    'Loading documents timed out. Please refresh to try again.'
  );
  const data = await parseEnvelope<{
    workspaceScope: 'personal' | 'business';
    workspaceName: string;
    summary: DocumentListSummary;
    documents: DocumentRecordDto[];
  }>(res);
  return { ...data, documents: data.documents.map(normalizeDocumentUrls) };
}

export async function uploadWorkspaceDocument(
  ws: WorkspaceDocumentHeaders,
  params: {
    file: File;
    autoExtract: boolean;
    documentKind?: DocumentKind;
    category?: string;
    notes?: string;
    availableCategories?: string[];
  }
): Promise<{
  document: DocumentRecordDto;
  statusTimeline: DocumentProcessingStatus[];
  extractionError?: string;
}> {
  const formData = new FormData();
  formData.append('file', params.file, params.file.name);
  formData.append('autoExtract', params.autoExtract ? 'true' : 'false');
  if (params.documentKind) formData.append('documentKind', params.documentKind);
  if (params.category) formData.append('category', params.category);
  if (params.notes) formData.append('notes', params.notes);
  if (params.availableCategories && params.availableCategories.length > 0) {
    formData.append('availableCategories', JSON.stringify(params.availableCategories));
  }

  const res = await fetchWithTimeout(
    resolveApiUrl('/api/v1/documents/workspace/upload'),
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(ws, false),
      body: formData,
    },
    params.autoExtract ? OCR_EXTRACT_TIMEOUT_MS : UPLOAD_DOCUMENT_TIMEOUT_MS,
    'Document upload timed out. Please check your connection and try again.'
  );
  const data = await parseEnvelope<{
    document: DocumentRecordDto;
    statusTimeline: DocumentProcessingStatus[];
    extractionError?: string;
  }>(res);
  return { ...data, document: normalizeDocumentUrls(data.document) };
}

export async function retryWorkspaceDocumentExtraction(
  ws: WorkspaceDocumentHeaders,
  documentId: string,
  availableCategories?: string[]
): Promise<{ document: DocumentRecordDto; extractionError?: string }> {
  const res = await fetchWithTimeout(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}/extract`),
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify({
        availableCategories: availableCategories ? JSON.stringify(availableCategories) : undefined,
      }),
    },
    OCR_EXTRACT_TIMEOUT_MS,
    'Gemini AI extraction timed out waiting for the server. Your uploaded document is saved — you can retry scanning or enter details manually.'
  );
  const data = await parseEnvelope<{ document: DocumentRecordDto; extractionError?: string }>(res);
  return { ...data, document: normalizeDocumentUrls(data.document) };
}

export async function updateWorkspaceDocumentReview(
  ws: WorkspaceDocumentHeaders,
  documentId: string,
  patch: {
    merchantName?: string | null;
    transactionDate?: string | null;
    totalAmount?: number | null;
    taxAmount?: number | null;
    currency?: string;
    invoiceNumber?: string | null;
    category?: string | null;
    documentKind?: DocumentKind;
    lineItems?: DocumentLineItem[];
    notes?: string | null;
  }
): Promise<{ document: DocumentRecordDto }> {
  const res = await fetchWithTimeout(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}`),
    {
      method: 'PATCH',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify(patch),
    },
    DEFAULT_DOCUMENT_TIMEOUT_MS,
    'Saving draft edits timed out. Please try again.'
  );
  const data = await parseEnvelope<{ document: DocumentRecordDto }>(res);
  return { document: normalizeDocumentUrls(data.document) };
}

export async function confirmWorkspaceDocument(
  ws: WorkspaceDocumentHeaders,
  documentId: string,
  payload: {
    merchantName: string;
    transactionDate: string;
    totalAmount: number;
    taxAmount?: number | null;
    currency: string;
    invoiceNumber?: string | null;
    category: string;
    documentKind?: DocumentKind;
    lineItems?: DocumentLineItem[];
    notes?: string | null;
    attachedTransactionId?: string | null;
    attachedTransactionLabel?: string | null;
    attachedInvoiceId?: string | null;
    attachedInvoiceLabel?: string | null;
  }
): Promise<{ document: DocumentRecordDto }> {
  const res = await fetchWithTimeout(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}/confirm`),
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify(payload),
    },
    DEFAULT_DOCUMENT_TIMEOUT_MS,
    'Confirming document timed out. Refresh your document list before retrying to avoid duplicates.'
  );
  const data = await parseEnvelope<{ document: DocumentRecordDto }>(res);
  return { document: normalizeDocumentUrls(data.document) };
}

export async function attachWorkspaceDocument(
  ws: WorkspaceDocumentHeaders,
  documentId: string,
  payload: {
    transactionId?: string | null;
    transactionLabel?: string | null;
    invoiceId?: string | null;
    invoiceLabel?: string | null;
  }
): Promise<{ document: DocumentRecordDto }> {
  const res = await fetchWithTimeout(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}/attach`),
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify(payload),
    },
    DEFAULT_DOCUMENT_TIMEOUT_MS,
    'Attaching document timed out. Please try again.'
  );
  const data = await parseEnvelope<{ document: DocumentRecordDto }>(res);
  return { document: normalizeDocumentUrls(data.document) };
}

export async function requestSignedDocumentLink(
  ws: WorkspaceDocumentHeaders,
  documentId: string,
  disposition: 'inline' | 'attachment'
): Promise<SignedDocumentLinkDto> {
  const res = await fetchWithTimeout(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}/signed-url`),
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify({ disposition }),
    },
    DEFAULT_DOCUMENT_TIMEOUT_MS,
    'Requesting a temporary document access link timed out. Please try again.'
  );
  const data = await parseEnvelope<SignedDocumentLinkDto>(res);
  return { ...data, url: resolveApiUrl(data.url) };
}

export async function archiveWorkspaceDocument(
  ws: WorkspaceDocumentHeaders,
  documentId: string,
  archived: boolean
): Promise<{ document: DocumentRecordDto }> {
  const res = await fetchWithTimeout(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}/archive`),
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify({ archived }),
    },
    DEFAULT_DOCUMENT_TIMEOUT_MS,
    'Updating archive status timed out. Please try again.'
  );
  const data = await parseEnvelope<{ document: DocumentRecordDto }>(res);
  return { document: normalizeDocumentUrls(data.document) };
}
