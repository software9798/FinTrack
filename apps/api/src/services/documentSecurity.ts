import crypto from 'node:crypto';
import path from 'node:path';

export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB default
export const DEFAULT_SIGNED_URL_TTL_SECONDS = 300; // 5 minutes

export function getMaxDocumentSizeBytes(): number {
  const rawMb = process.env.DOCUMENT_MAX_FILE_SIZE_MB?.trim();
  if (!rawMb) {
    return MAX_DOCUMENT_SIZE_BYTES;
  }
  const parsedMb = Number(rawMb);
  if (!Number.isFinite(parsedMb) || parsedMb <= 0) {
    return MAX_DOCUMENT_SIZE_BYTES;
  }
  const clampedMb = Math.max(1, Math.min(50, parsedMb));
  return Math.round(clampedMb * 1024 * 1024);
}

export const ALLOWED_DOCUMENT_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type AllowedDocumentMime = (typeof ALLOWED_DOCUMENT_MIMES)[number];

export type ReceiptProcessingStatus =
  | 'UPLOADED'
  | 'PROCESSING'
  | 'REVIEW_REQUIRED'
  | 'CONFIRMED'
  | 'FAILED';

export type DocumentKindValue =
  | 'RECEIPT_IMAGE'
  | 'SHOPPING_BILL'
  | 'EXPENSE_RECEIPT'
  | 'BUSINESS_PURCHASE_INVOICE'
  | 'PDF_DOCUMENT'
  | 'OTHER';

export type WorkspaceScopeValue = 'personal' | 'business';

export const CORE_SUGGESTED_CATEGORIES = [
  'Food',
  'Shopping',
  'Travel',
  'Utilities',
  'Office Expenses',
  'Purchases',
  'Transport',
  'Entertainment',
  'Marketing',
  'Salaries',
  'Others',
] as const;

export interface ValidatedFileMetadata {
  detectedMime: AllowedDocumentMime;
  extension: 'jpg' | 'png' | 'webp' | 'pdf';
  sanitizedFileName: string;
  fileSizeBytes: number;
  sha256Hash: string;
}

export class DocumentSecurityError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = 'DocumentSecurityError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Inspects binary magic-byte signatures so spoofed extensions or Content-Types
 * (e.g., HTML/SVG/executables renamed to .png or .pdf) are rejected.
 */
export function detectMagicMimeType(buffer: Buffer): AllowedDocumentMime | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // PDF: %PDF- (allow optional UTF-8 BOM or up to 16 leading whitespace bytes)
  const head = buffer.subarray(0, Math.min(buffer.length, 32)).toString('ascii');
  if (head.trimStart().startsWith('%PDF-')) {
    return 'application/pdf';
  }

  return null;
}

export function mimeToSafeExtension(mime: AllowedDocumentMime): 'jpg' | 'png' | 'webp' | 'pdf' {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'application/pdf':
      return 'pdf';
  }
}

/**
 * Strips path separators, null bytes, and unsafe control characters from display filenames.
 */
export function sanitizeDisplayFileName(rawName: string, fallbackExt: string): string {
  const base = path
    .basename(String(rawName || '').replace(/\\/g, '/'))
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  if (!base || base === '.' || base === '..') {
    return `document.${fallbackExt}`;
  }

  const trimmed = base.length > 160 ? base.slice(0, 160) : base;
  return trimmed;
}

/**
 * Validates file size, non-emptiness, binary magic bytes, and declared MIME compatibility.
 */
export function validateUploadedFileBuffer(params: {
  buffer: Buffer;
  originalName: string;
  declaredMime?: string;
  maxSizeBytes?: number;
}): ValidatedFileMetadata {
  const maxSize = params.maxSizeBytes ?? getMaxDocumentSizeBytes();

  if (!Buffer.isBuffer(params.buffer) || params.buffer.length === 0) {
    throw new DocumentSecurityError(
      'EMPTY_FILE',
      'Uploaded file is empty. Please choose a valid receipt image or PDF document.',
      400
    );
  }

  if (params.buffer.length > maxSize) {
    const mb = Math.round((maxSize / (1024 * 1024)) * 10) / 10;
    throw new DocumentSecurityError(
      'FILE_TOO_LARGE',
      `File exceeds the maximum allowed size of ${mb} MB.`,
      413
    );
  }

  const detectedMime = detectMagicMimeType(params.buffer);
  if (!detectedMime) {
    throw new DocumentSecurityError(
      'UNSUPPORTED_FILE_TYPE',
      'Unsupported or invalid file format. Only JPEG, PNG, WebP images and PDF documents are allowed.',
      400
    );
  }

  const normalizedDeclared = (params.declaredMime || '').toLowerCase().trim();
  if (
    normalizedDeclared &&
    normalizedDeclared !== 'application/octet-stream' &&
    normalizedDeclared !== detectedMime &&
    !(normalizedDeclared === 'image/jpg' && detectedMime === 'image/jpeg')
  ) {
    throw new DocumentSecurityError(
      'MIME_MISMATCH',
      `File content signature (${detectedMime}) does not match declared file type (${normalizedDeclared}).`,
      400
    );
  }

  const extension = mimeToSafeExtension(detectedMime);
  const sanitizedFileName = sanitizeDisplayFileName(params.originalName, extension);
  const sha256Hash = crypto.createHash('sha256').update(params.buffer).digest('hex');

  return {
    detectedMime,
    extension,
    sanitizedFileName,
    fileSizeBytes: params.buffer.length,
    sha256Hash,
  };
}

/**
 * Sanitizes a workspace identifier into a strict filesystem-safe folder segment.
 */
export function buildSafeWorkspaceSegment(workspaceKey: string): string {
  const cleaned = workspaceKey
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
  if (!cleaned || cleaned.length > 80) {
    throw new DocumentSecurityError('INVALID_WORKSPACE_KEY', 'Invalid workspace identifier.', 400);
  }
  return cleaned;
}

/**
 * Builds a randomized private storage key that never incorporates user-controlled filenames.
 */
export function createPrivateStorageKey(
  workspaceKey: string,
  extension: 'jpg' | 'png' | 'webp' | 'pdf'
): string {
  const segment = buildSafeWorkspaceSegment(workspaceKey);
  const randomId = crypto.randomUUID();
  return `${segment}/${randomId}.${extension}`;
}

/**
 * Resolves a storage key within the private base directory and enforces strict path confinement
 * (blocking `../`, absolute paths, null bytes, and prefix collisions).
 */
export function resolveConfinedStoragePath(baseDir: string, storageKey: string): string {
  if (!storageKey || storageKey.includes('\0') || storageKey.startsWith('/') || storageKey.startsWith('\\')) {
    throw new DocumentSecurityError('INVALID_STORAGE_KEY', 'Invalid document storage key.', 400);
  }

  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, storageKey);
  const confinedPrefix = resolvedBase.endsWith(path.sep)
    ? resolvedBase
    : `${resolvedBase}${path.sep}`;

  if (!resolvedTarget.startsWith(confinedPrefix)) {
    throw new DocumentSecurityError(
      'PATH_TRAVERSAL_BLOCKED',
      'Access outside private document storage is forbidden.',
      403
    );
  }

  return resolvedTarget;
}

// Ephemeral fallback secret per server process when DOCUMENT_SIGNING_SECRET is not set
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const configured = process.env.DOCUMENT_SIGNING_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  const sessionSecret = process.env.SESSION_SIGNING_SECRET?.trim();
  if (sessionSecret && sessionSecret.length >= 16) {
    return sessionSecret;
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

export interface SignedDocumentTokenPayload {
  docId: string;
  workspaceKey: string;
  storageKey: string;
  disposition: 'inline' | 'attachment';
  exp: number; // epoch ms
}

/**
 * Generates an HMAC-SHA256 signed, time-limited token bound to a specific document & workspace.
 */
export function createSignedDocumentToken(
  params: Omit<SignedDocumentTokenPayload, 'exp'> & { ttlSeconds?: number; nowMs?: number }
): { token: string; expiresAtIso: string; expiresInSeconds: number } {
  const ttlSeconds = Math.max(
    30,
    Math.min(
      900,
      params.ttlSeconds ??
        (Number(process.env.DOCUMENT_SIGNED_URL_TTL_SECONDS) || DEFAULT_SIGNED_URL_TTL_SECONDS)
    )
  );
  const now = params.nowMs ?? Date.now();
  const exp = now + ttlSeconds * 1000;

  const payload: SignedDocumentTokenPayload = {
    docId: params.docId,
    workspaceKey: params.workspaceKey,
    storageKey: params.storageKey,
    disposition: params.disposition,
    exp,
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  return {
    token: `${payloadB64}.${signature}`,
    expiresAtIso: new Date(exp).toISOString(),
    expiresInSeconds: ttlSeconds,
  };
}

/**
 * Verifies signature using timingSafeEqual and checks expiration.
 */
export function verifySignedDocumentToken(
  token: string,
  nowMs: number = Date.now()
): SignedDocumentTokenPayload {
  if (!token || typeof token !== 'string') {
    throw new DocumentSecurityError('INVALID_SIGNED_LINK', 'Missing document access token.', 403);
  }

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new DocumentSecurityError('INVALID_SIGNED_LINK', 'Malformed document access token.', 403);
  }

  const [payloadB64, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    throw new DocumentSecurityError(
      'INVALID_SIGNATURE',
      'Document download link signature is invalid.',
      403
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new DocumentSecurityError('INVALID_SIGNED_LINK', 'Corrupted document access token.', 403);
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new DocumentSecurityError('INVALID_SIGNED_LINK', 'Invalid document access payload.', 403);
  }

  const record = parsed as Partial<SignedDocumentTokenPayload>;
  if (
    typeof record.docId !== 'string' ||
    typeof record.workspaceKey !== 'string' ||
    typeof record.storageKey !== 'string' ||
    (record.disposition !== 'inline' && record.disposition !== 'attachment') ||
    typeof record.exp !== 'number'
  ) {
    throw new DocumentSecurityError('INVALID_SIGNED_LINK', 'Incomplete document access payload.', 403);
  }

  if (record.exp <= nowMs) {
    throw new DocumentSecurityError(
      'SIGNED_LINK_EXPIRED',
      'This temporary document link has expired. Request a new preview or download link.',
      403
    );
  }

  return {
    docId: record.docId,
    workspaceKey: record.workspaceKey,
    storageKey: record.storageKey,
    disposition: record.disposition,
    exp: record.exp,
  };
}

const ALLOWED_STATUS_TRANSITIONS: Record<ReceiptProcessingStatus, ReceiptProcessingStatus[]> = {
  UPLOADED: ['PROCESSING', 'FAILED', 'REVIEW_REQUIRED'],
  PROCESSING: ['REVIEW_REQUIRED', 'FAILED'],
  REVIEW_REQUIRED: ['CONFIRMED', 'PROCESSING', 'FAILED'],
  CONFIRMED: ['CONFIRMED'],
  FAILED: ['PROCESSING', 'REVIEW_REQUIRED'],
};

export function canTransitionReceiptStatus(
  from: ReceiptProcessingStatus,
  to: ReceiptProcessingStatus
): boolean {
  return ALLOWED_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidReceiptStatusTransition(
  from: ReceiptProcessingStatus,
  to: ReceiptProcessingStatus
): void {
  if (!canTransitionReceiptStatus(from, to)) {
    throw new DocumentSecurityError(
      'INVALID_STATUS_TRANSITION',
      `Cannot transition receipt status from ${from} to ${to}.`,
      409
    );
  }
}

/**
 * Normalizes AI-suggested categories onto FinTrack's canonical personal/business categories.
 */
export function normalizeSuggestedCategory(
  rawCategory: string | null | undefined,
  workspaceScope: WorkspaceScopeValue,
  availableCategories?: string[]
): string {
  const cleaned = (rawCategory ?? '').trim();
  if (!cleaned) {
    return workspaceScope === 'business' ? 'Office Expenses' : 'Others';
  }

  const lower = cleaned.toLowerCase();

  // Direct match against workspace's own available categories if supplied
  if (availableCategories && availableCategories.length > 0) {
    const exact = availableCategories.find((c) => c.toLowerCase() === lower);
    if (exact) return exact;
  }

  if (/(food|dining|restaurant|cafe|coffee|grocery|groceries|meal|bakery|swiggy|zomato)/.test(lower)) {
    return 'Food';
  }
  if (/(shopping|retail|apparel|clothing|electronics|amazon|flipkart|store|mall)/.test(lower)) {
    return 'Shopping';
  }
  if (/(travel|flight|hotel|airlines|train|taxi|uber|ola|fuel|petrol|lodging|transport)/.test(lower)) {
    return 'Travel';
  }
  if (/(utilit|electric|water|gas|internet|broadband|telecom|phone|power|bill)/.test(lower)) {
    return 'Utilities';
  }
  if (/(office|stationery|software|saas|cloud|hosting|workspace|coworking|printer|supplies)/.test(lower)) {
    return 'Office Expenses';
  }
  if (/(purchase|inventory|hardware|vendor|procurement|wholesale|equipment|raw material)/.test(lower)) {
    return 'Purchases';
  }
  if (/(marketing|ads|advertising|campaign|seo|social media)/.test(lower)) {
    return 'Marketing';
  }
  if (/(salary|payroll|wages|contractor)/.test(lower)) {
    return 'Salaries';
  }

  return cleaned.length <= 60 ? cleaned : cleaned.slice(0, 60);
}

/**
 * Safe Content-Disposition header value preventing header injection.
 */
export function buildSafeContentDisposition(
  disposition: 'inline' | 'attachment',
  fileName: string
): string {
  const asciiFallback = fileName.replace(/[^a-zA-Z0-9._ -]/g, '_').replace(/"/g, '') || 'document';
  const encoded = encodeURIComponent(fileName);
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
