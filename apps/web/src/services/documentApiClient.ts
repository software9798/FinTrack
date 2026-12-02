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
    throw new Error(message);
  }
  return payload.data;
}

function normalizeDocumentUrls(doc: DocumentRecordDto): DocumentRecordDto {
  return {
    ...doc,
    previewUrl: doc.previewUrl ? resolveApiUrl(doc.previewUrl) : doc.previewUrl,
  };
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
  const res = await fetch(resolveApiUrl(`/api/v1/documents/workspace${qs ? `?${qs}` : ''}`), {
    method: 'GET',
    credentials: 'include',
    headers: buildHeaders(ws),
  });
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

  const res = await fetch(resolveApiUrl('/api/v1/documents/workspace/upload'), {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(ws, false),
    body: formData,
  });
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
  const res = await fetch(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}/extract`),
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify({
        availableCategories: availableCategories ? JSON.stringify(availableCategories) : undefined,
      }),
    }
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
  const res = await fetch(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}`),
    {
      method: 'PATCH',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify(patch),
    }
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
  const res = await fetch(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}/confirm`),
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify(payload),
    }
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
  const res = await fetch(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}/attach`),
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify(payload),
    }
  );
  const data = await parseEnvelope<{ document: DocumentRecordDto }>(res);
  return { document: normalizeDocumentUrls(data.document) };
}

export async function requestSignedDocumentLink(
  ws: WorkspaceDocumentHeaders,
  documentId: string,
  disposition: 'inline' | 'attachment'
): Promise<SignedDocumentLinkDto> {
  const res = await fetch(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}/signed-url`),
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify({ disposition }),
    }
  );
  const data = await parseEnvelope<SignedDocumentLinkDto>(res);
  return { ...data, url: resolveApiUrl(data.url) };
}

export async function archiveWorkspaceDocument(
  ws: WorkspaceDocumentHeaders,
  documentId: string,
  archived: boolean
): Promise<{ document: DocumentRecordDto }> {
  const res = await fetch(
    resolveApiUrl(`/api/v1/documents/workspace/${encodeURIComponent(documentId)}/archive`),
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders(ws, true),
      body: JSON.stringify({ archived }),
    }
  );
  const data = await parseEnvelope<{ document: DocumentRecordDto }>(res);
  return { document: normalizeDocumentUrls(data.document) };
}
