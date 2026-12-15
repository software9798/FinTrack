import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  assertValidReceiptStatusTransition,
  buildSafeContentDisposition,
  canTransitionReceiptStatus,
  createPrivateStorageKey,
  createSignedDocumentToken,
  detectMagicMimeType,
  DocumentSecurityError,
  getMaxDocumentSizeBytes,
  MAX_DOCUMENT_SIZE_BYTES,
  normalizeSuggestedCategory,
  resolveConfinedStoragePath,
  validateUploadedFileBuffer,
  verifySignedDocumentToken,
} from './documentSecurity';

const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const WEBP_HEADER = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP', 'ascii'),
]);
const PDF_HEADER = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'ascii');

test('magic-byte detection identifies valid JPEG, PNG, WebP, and PDF buffers and rejects spoofed HTML/SVG/EXE', () => {
  assert.equal(detectMagicMimeType(PNG_HEADER), 'image/png');
  assert.equal(detectMagicMimeType(JPEG_HEADER), 'image/jpeg');
  assert.equal(detectMagicMimeType(WEBP_HEADER), 'image/webp');
  assert.equal(detectMagicMimeType(PDF_HEADER), 'application/pdf');

  assert.equal(detectMagicMimeType(Buffer.from('<svg onload=alert(1)></svg>', 'utf8')), null);
  assert.equal(detectMagicMimeType(Buffer.from('<html><script>x</script></html>', 'utf8')), null);
  assert.equal(detectMagicMimeType(Buffer.from('MZ\x90\x00\x03\x00', 'binary')), null);
});

test('validateUploadedFileBuffer rejects oversized files, empty files, spoofed types, and MIME mismatches', () => {
  const valid = validateUploadedFileBuffer({
    buffer: PNG_HEADER,
    originalName: '../../../etc/passwd\\receipt.png',
    declaredMime: 'image/png',
  });
  assert.equal(valid.detectedMime, 'image/png');
  assert.equal(valid.extension, 'png');
  assert.equal(valid.sanitizedFileName, 'receipt.png');
  assert.equal(valid.sha256Hash.length, 64);

  assert.throws(
    () =>
      validateUploadedFileBuffer({
        buffer: Buffer.alloc(0),
        originalName: 'empty.png',
        declaredMime: 'image/png',
      }),
    (err: unknown) => err instanceof DocumentSecurityError && err.code === 'EMPTY_FILE'
  );

  assert.throws(
    () =>
      validateUploadedFileBuffer({
        buffer: Buffer.concat([PNG_HEADER, Buffer.alloc(MAX_DOCUMENT_SIZE_BYTES + 16)]),
        originalName: 'huge.png',
        declaredMime: 'image/png',
      }),
    (err: unknown) => err instanceof DocumentSecurityError && err.code === 'FILE_TOO_LARGE'
  );

  assert.throws(
    () =>
      validateUploadedFileBuffer({
        buffer: Buffer.from('<svg><script>alert(1)</script></svg>', 'utf8'),
        originalName: 'fake.png',
        declaredMime: 'image/png',
      }),
    (err: unknown) => err instanceof DocumentSecurityError && err.code === 'UNSUPPORTED_FILE_TYPE'
  );

  assert.throws(
    () =>
      validateUploadedFileBuffer({
        buffer: PDF_HEADER,
        originalName: 'renamed.png',
        declaredMime: 'image/png',
      }),
    (err: unknown) => err instanceof DocumentSecurityError && err.code === 'MIME_MISMATCH'
  );
});

test('resolveConfinedStoragePath confines private files inside base directory and blocks path traversal', () => {
  const baseDir = path.resolve('/tmp/fintrack_private_test');
  const key = createPrivateStorageKey('business:biz-abc', 'pdf');
  const resolved = resolveConfinedStoragePath(baseDir, key);
  assert.ok(resolved.startsWith(`${baseDir}${path.sep}`));
  assert.ok(resolved.endsWith('.pdf'));

  assert.throws(
    () => resolveConfinedStoragePath(baseDir, '../secrets.env'),
    (err: unknown) => err instanceof DocumentSecurityError && err.code === 'PATH_TRAVERSAL_BLOCKED'
  );

  assert.throws(
    () => resolveConfinedStoragePath(baseDir, 'business_a/../../etc/passwd'),
    (err: unknown) => err instanceof DocumentSecurityError && err.code === 'PATH_TRAVERSAL_BLOCKED'
  );

  assert.throws(
    () => resolveConfinedStoragePath(baseDir, '/etc/passwd'),
    (err: unknown) => err instanceof DocumentSecurityError && err.code === 'INVALID_STORAGE_KEY'
  );
});

test('HMAC signed document tokens verify cleanly and reject tampered or expired tokens', () => {
  const now = 1_750_000_000_000;
  const signed = createSignedDocumentToken({
    docId: 'doc_123',
    workspaceKey: 'business:biz-abc',
    storageKey: 'business_biz-abc/file.pdf',
    disposition: 'attachment',
    ttlSeconds: 120,
    nowMs: now,
  });

  const verified = verifySignedDocumentToken(signed.token, now + 60_000);
  assert.equal(verified.docId, 'doc_123');
  assert.equal(verified.workspaceKey, 'business:biz-abc');
  assert.equal(verified.disposition, 'attachment');

  // Expired token rejected
  assert.throws(
    () => verifySignedDocumentToken(signed.token, now + 121_000),
    (err: unknown) => err instanceof DocumentSecurityError && err.code === 'SIGNED_LINK_EXPIRED'
  );

  // Tampered signature rejected
  const tampered = `${signed.token.slice(0, -3)}xyz`;
  assert.throws(
    () => verifySignedDocumentToken(tampered, now + 10_000),
    (err: unknown) => err instanceof DocumentSecurityError && err.code === 'INVALID_SIGNATURE'
  );
});

test('receipt processing status state machine enforces valid transitions', () => {
  assert.equal(canTransitionReceiptStatus('UPLOADED', 'PROCESSING'), true);
  assert.equal(canTransitionReceiptStatus('PROCESSING', 'REVIEW_REQUIRED'), true);
  assert.equal(canTransitionReceiptStatus('PROCESSING', 'FAILED'), true);
  assert.equal(canTransitionReceiptStatus('REVIEW_REQUIRED', 'CONFIRMED'), true);
  assert.equal(canTransitionReceiptStatus('FAILED', 'PROCESSING'), true);

  assert.equal(canTransitionReceiptStatus('UPLOADED', 'CONFIRMED'), false);
  assert.equal(canTransitionReceiptStatus('CONFIRMED', 'FAILED'), false);
  assert.throws(() => assertValidReceiptStatusTransition('CONFIRMED', 'PROCESSING'));
});

test('normalizeSuggestedCategory maps receipt categories and Content-Disposition sanitizes filenames', () => {
  assert.equal(normalizeSuggestedCategory('Restaurant & Coffee', 'personal'), 'Food');
  assert.equal(normalizeSuggestedCategory('Electricity & Broadband Bill', 'personal'), 'Utilities');
  assert.equal(normalizeSuggestedCategory('Cloud SaaS & Stationery', 'business'), 'Office Expenses');
  assert.equal(normalizeSuggestedCategory('Hardware Inventory Procurement', 'business'), 'Purchases');
  assert.equal(normalizeSuggestedCategory('Airline Flight Ticket', 'personal'), 'Travel');

  const cd = buildSafeContentDisposition('attachment', 'my "receipt"\r\n.pdf');
  assert.ok(cd.startsWith('attachment; filename="'));
  assert.equal(cd.includes('\r'), false);
  assert.equal(cd.includes('\n'), false);
});

test('getMaxDocumentSizeBytes defaults to 10 MB and honors DOCUMENT_MAX_FILE_SIZE_MB within 1..50 MB bounds', () => {
  const prev = process.env.DOCUMENT_MAX_FILE_SIZE_MB;
  try {
    delete process.env.DOCUMENT_MAX_FILE_SIZE_MB;
    assert.equal(getMaxDocumentSizeBytes(), 10 * 1024 * 1024);

    process.env.DOCUMENT_MAX_FILE_SIZE_MB = '15';
    assert.equal(getMaxDocumentSizeBytes(), 15 * 1024 * 1024);

    process.env.DOCUMENT_MAX_FILE_SIZE_MB = '200';
    assert.equal(getMaxDocumentSizeBytes(), 50 * 1024 * 1024);

    process.env.DOCUMENT_MAX_FILE_SIZE_MB = 'invalid';
    assert.equal(getMaxDocumentSizeBytes(), 10 * 1024 * 1024);
  } finally {
    if (prev === undefined) delete process.env.DOCUMENT_MAX_FILE_SIZE_MB;
    else process.env.DOCUMENT_MAX_FILE_SIZE_MB = prev;
  }
});
