import assert from 'node:assert/strict';
import test from 'node:test';
import { ThinkingLevel } from '@google/genai';
import {
  classifyGeminiError,
  FINTRACK_GEMINI_MODEL,
  GeminiServiceError,
  generateGeminiStructuredJsonWithRetry,
  getGeminiHealthStatus,
  resolveGeminiModel,
  resolveGeminiOcrTimeoutMs,
  resolveGeminiTimeoutMs,
  resolveThinkingLevelForModel,
  sanitizeUpstreamReason,
  setGeminiClientForTesting,
  supportsThinkingLevel,
} from './geminiClient';
import { extractReceiptWithGemini } from './receiptScannerService';
import type { AllowedDocumentMime } from './documentSecurity';

const SAMPLE_BUFFERS: Record<AllowedDocumentMime, Buffer> = {
  'application/pdf': Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n', 'ascii'),
  'image/jpeg': Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]),
  'image/png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]),
  'image/webp': Buffer.concat([
    Buffer.from('RIFF', 'ascii'),
    Buffer.from([0x24, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP', 'ascii'),
  ]),
};

function withGeminiEnv(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<void> | void
): Promise<void> | void {
  const keys = [
    'GEMINI_TIMEOUT_MS',
    'GEMINI_OCR_TIMEOUT_MS',
    'GEMINI_MODEL',
    'GEMINI_OCR_MODEL',
    'AI_ANALYTICS_TIMEOUT_MS',
  ];
  const backup: Record<string, string | undefined> = {};
  for (const k of keys) {
    backup[k] = process.env[k];
    if (k in overrides) {
      if (overrides[k] === undefined) delete process.env[k];
      else process.env[k] = overrides[k];
    }
  }
  const restore = () => {
    setGeminiClientForTesting(null);
    for (const k of keys) {
      if (backup[k] === undefined) delete process.env[k];
      else process.env[k] = backup[k];
    }
  };
  try {
    const res = fn();
    if (res && typeof (res as Promise<void>).then === 'function') {
      return (res as Promise<void>).finally(restore);
    }
    restore();
  } catch (err) {
    restore();
    throw err;
  }
}

test('Gemini OCR timeout is configurable and kept separate from chat and Python analytics timeouts', () => {
  withGeminiEnv(
    {
      GEMINI_TIMEOUT_MS: undefined,
      GEMINI_OCR_TIMEOUT_MS: undefined,
      AI_ANALYTICS_TIMEOUT_MS: '15000',
    },
    () => {
      assert.equal(resolveGeminiTimeoutMs(), 25_000);
      assert.equal(resolveGeminiOcrTimeoutMs(), 90_000);

      process.env.GEMINI_TIMEOUT_MS = '12000';
      process.env.GEMINI_OCR_TIMEOUT_MS = '105000';
      assert.equal(resolveGeminiTimeoutMs(), 12_000);
      assert.equal(resolveGeminiOcrTimeoutMs(), 105_000);

      // Bounds clamping
      process.env.GEMINI_OCR_TIMEOUT_MS = '250000';
      assert.equal(resolveGeminiOcrTimeoutMs(), 120_000);
      process.env.GEMINI_OCR_TIMEOUT_MS = '500';
      assert.equal(resolveGeminiOcrTimeoutMs(), 10_000);
    }
  );
});

test('Gemini model resolution defaults to gemini-helium, supports env overrides, and blocks deprecated 1.5/2.0 models', () => {
  withGeminiEnv({ GEMINI_MODEL: undefined, GEMINI_OCR_MODEL: undefined }, () => {
    assert.equal(resolveGeminiModel('chat'), FINTRACK_GEMINI_MODEL);
    assert.equal(resolveGeminiModel('ocr'), FINTRACK_GEMINI_MODEL);
    assert.equal(supportsThinkingLevel('gemini-helium'), true);
    assert.equal(supportsThinkingLevel('gemini-4-hydrogen'), true);
    assert.equal(supportsThinkingLevel('gemini-3-flash-preview'), true);
    assert.equal(supportsThinkingLevel('gemini-2.5-flash'), false);

    // gemini-helium and gemini-3.5-flash-lite support ThinkingLevel.MINIMAL
    assert.equal(
      resolveThinkingLevelForModel('gemini-helium', ThinkingLevel.MINIMAL),
      ThinkingLevel.MINIMAL
    );
    // Gemini 4 models reject ThinkingLevel.MINIMAL (400); verify automatic LOW mapping
    assert.equal(
      resolveThinkingLevelForModel('gemini-4-hydrogen', ThinkingLevel.MINIMAL),
      ThinkingLevel.LOW
    );
    assert.equal(
      resolveThinkingLevelForModel('gemini-3.5-flash-lite', ThinkingLevel.MINIMAL),
      ThinkingLevel.MINIMAL
    );
    assert.equal(
      resolveThinkingLevelForModel('gemini-2.5-flash', ThinkingLevel.LOW),
      undefined
    );

    // Upstream error redaction strips API keys and Bearer tokens before logging
    const scrubbed = sanitizeUpstreamReason(
      new Error('Request failed for https://example.test?key=AIzaSySecretKey1234567890 with Bearer tok_abc123')
    );
    assert.ok(scrubbed);
    assert.equal(scrubbed.includes('AIzaSySecretKey1234567890'), false);
    assert.equal(scrubbed.includes('tok_abc123'), false);

    process.env.GEMINI_OCR_MODEL = 'gemini-3.5-flash-lite';
    assert.equal(resolveGeminiModel('ocr'), 'gemini-3.5-flash-lite');
    assert.equal(resolveGeminiModel('chat'), FINTRACK_GEMINI_MODEL);

    for (const deprecated of ['gemini-1.5-flash', 'gemini-2.0-flash', 'gemini-pro']) {
      process.env.GEMINI_OCR_MODEL = deprecated;
      assert.throws(
        () => resolveGeminiModel('ocr'),
        (err: unknown) => err instanceof GeminiServiceError && err.code === 'GEMINI_MODEL_UNAVAILABLE'
      );
    }

    // getGeminiHealthStatus reports active models & timeouts safely without leaking secrets
    process.env.GEMINI_OCR_MODEL = 'gemini-helium';
    const health = getGeminiHealthStatus();
    assert.equal(health.model, 'gemini-helium');
    assert.equal(health.ocrModel, 'gemini-helium');
    assert.equal(health.timeoutMs, 25_000);
    assert.equal(health.ocrTimeoutMs, 90_000);
    assert.equal(health.configError, undefined);

    process.env.GEMINI_OCR_MODEL = 'gemini-pro';
    const badHealth = getGeminiHealthStatus();
    assert.equal(badHealth.ocrModel, null);
    assert.ok(badHealth.configError?.includes('deprecated'));
  });
});

test('classifyGeminiError accurately separates auth, quota, model unavailable, timeout, invalid request, and upstream failures', () => {
  const authErr = classifyGeminiError(Object.assign(new Error('API_KEY_INVALID'), { status: 403 }));
  assert.equal(authErr.code, 'GEMINI_PERMISSION_DENIED');
  assert.equal(authErr.statusCode, 502);

  const modelErr = classifyGeminiError(
    Object.assign(new Error('models/foo is not found for API version v1beta'), { status: 404 }),
    'foo'
  );
  assert.equal(modelErr.code, 'GEMINI_MODEL_UNAVAILABLE');
  assert.equal(modelErr.upstreamStatus, 404);

  const quotaErr = classifyGeminiError(
    Object.assign(new Error('RESOURCE_EXHAUSTED: Quota exceeded'), { status: 429 })
  );
  assert.equal(quotaErr.code, 'GEMINI_QUOTA_EXCEEDED');
  assert.equal(quotaErr.statusCode, 429);

  const timeoutErr = classifyGeminiError(Object.assign(new Error('Request timed out'), { name: 'AbortError' }));
  assert.equal(timeoutErr.code, 'GEMINI_TIMEOUT');
  assert.equal(timeoutErr.statusCode, 504);

  const badReqErr = classifyGeminiError(
    Object.assign(new Error('INVALID_ARGUMENT: Document has no pages'), { status: 400 })
  );
  assert.equal(badReqErr.code, 'GEMINI_INVALID_REQUEST');
  assert.equal(badReqErr.statusCode, 400);

  const upstreamErr = classifyGeminiError(Object.assign(new Error('Service Unavailable'), { status: 503 }));
  assert.equal(upstreamErr.code, 'GEMINI_UPSTREAM_ERROR');
  assert.equal(upstreamErr.upstreamStatus, 503);
});

test('extractReceiptWithGemini sends exact binary payload & MIME type for PDF, JPEG, PNG, and WebP and never fabricates missing fields', async () => {
  for (const [mimeType, buffer] of Object.entries(SAMPLE_BUFFERS) as [
    AllowedDocumentMime,
    Buffer,
  ][]) {
    let capturedMime: string | undefined;
    let capturedBase64: string | undefined;
    let capturedModel: string | undefined;
    let capturedThinkingLevel: ThinkingLevel | undefined;

    setGeminiClientForTesting({
      models: {
        async generateContent(params) {
          capturedModel = params.model;
          capturedThinkingLevel = params.config?.thinkingConfig?.thinkingLevel;
          const firstContent = Array.isArray(params.contents) ? params.contents[0] : undefined;
          const firstPart = firstContent?.parts?.[0] as
            | { inlineData?: { mimeType?: string; data?: string } }
            | undefined;
          capturedMime = firstPart?.inlineData?.mimeType;
          capturedBase64 = firstPart?.inlineData?.data;

          return {
            text: JSON.stringify({
              merchantName: mimeType === 'application/pdf' ? 'Acme Cloud Pvt Ltd' : null,
              transactionDate: '2026-12-01',
              totalAmount: 2499.75,
              taxAmount: null,
              currency: 'INR',
              invoiceNumber: mimeType === 'application/pdf' ? 'INV-2026-099' : null,
              documentKind:
                mimeType === 'application/pdf' ? 'BUSINESS_PURCHASE_INVOICE' : 'RECEIPT_IMAGE',
              suggestedCategory: 'Office Expenses',
              suggestedWorkspaceScope: mimeType === 'application/pdf' ? 'business' : 'personal',
              confidence: 0.91,
              summary: 'Scanned financial document.',
              lineItems: [
                { description: 'Cloud Compute Plan', quantity: 1, unitPrice: 2499.75, lineTotal: 2499.75 },
              ],
            }),
          } as never;
        },
      },
    });

    try {
      const result = await extractReceiptWithGemini({
        fileBuffer: buffer,
        mimeType,
        fileName: `sample.${mimeType.split('/')[1]}`,
        activeWorkspaceScope: mimeType === 'application/pdf' ? 'business' : 'personal',
        defaultCurrency: 'INR',
        timeoutMs: 5_000,
        retryBaseDelayMs: 10,
      });

      assert.equal(capturedModel, FINTRACK_GEMINI_MODEL);
      assert.equal(capturedThinkingLevel, ThinkingLevel.MINIMAL);
      assert.equal(capturedMime, mimeType);
      assert.equal(capturedBase64, buffer.toString('base64'));
      assert.equal(result.totalAmount, 2499.75);
      assert.equal(result.taxAmount, null); // missing field preserved as null, never fabricated
      assert.equal(result.transactionDate, '2026-12-01');
      assert.equal(result.lineItems.length, 1);
      if (mimeType !== 'application/pdf') {
        assert.equal(result.merchantName, null); // missing merchant never fabricated
        assert.equal(result.invoiceNumber, null);
      }
    } finally {
      setGeminiClientForTesting(null);
    }
  }
});

test('bounded retry recovers transient 503 and timeout errors, does not retry 403/404, and rejects malformed JSON cleanly', async () => {
  // 1. Transient 503 -> retries and succeeds on attempt 2
  let attempts = 0;
  setGeminiClientForTesting({
    models: {
      async generateContent() {
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(new Error('Upstream 503 overloaded'), { status: 503 });
        }
        return {
          text: JSON.stringify({
            merchantName: 'Recovered Store',
            transactionDate: '2026-12-02',
            totalAmount: 199.5,
            taxAmount: 10,
            currency: 'INR',
            invoiceNumber: null,
            documentKind: 'EXPENSE_RECEIPT',
            suggestedCategory: 'Shopping',
            suggestedWorkspaceScope: 'personal',
            confidence: 0.88,
            summary: 'Receipt recovered after transient error.',
            lineItems: [],
          }),
        } as never;
      },
    },
  });

  try {
    const recovered = await extractReceiptWithGemini({
      fileBuffer: SAMPLE_BUFFERS['application/pdf'],
      mimeType: 'application/pdf',
      fileName: 'retry_test.pdf',
      activeWorkspaceScope: 'personal',
      timeoutMs: 5_000,
      maxRetries: 2,
      retryBaseDelayMs: 10,
    });
    assert.equal(attempts, 2);
    assert.equal(recovered.merchantName, 'Recovered Store');
    assert.equal(recovered.totalAmount, 199.5);
  } finally {
    setGeminiClientForTesting(null);
  }

  // 2. Non-retryable 404 model unavailable fails immediately without retry
  let modelFailAttempts = 0;
  setGeminiClientForTesting({
    models: {
      async generateContent() {
        modelFailAttempts += 1;
        throw Object.assign(new Error('NOT_FOUND: model unavailable'), { status: 404 });
      },
    },
  });
  try {
    await assert.rejects(
      () =>
        extractReceiptWithGemini({
          fileBuffer: SAMPLE_BUFFERS['application/pdf'],
          mimeType: 'application/pdf',
          fileName: 'model_fail.pdf',
          activeWorkspaceScope: 'personal',
          timeoutMs: 5_000,
          maxRetries: 2,
          retryBaseDelayMs: 10,
        }),
      (err: unknown) => err instanceof GeminiServiceError && err.code === 'GEMINI_MODEL_UNAVAILABLE'
    );
    assert.equal(modelFailAttempts, 1);
  } finally {
    setGeminiClientForTesting(null);
  }

  // 3. Timeout triggers AbortSignal and returns GEMINI_TIMEOUT (504)
  let signalAborted = false;
  setGeminiClientForTesting({
    models: {
      async generateContent(params) {
        return await new Promise((_resolve, reject) => {
          params.config?.abortSignal?.addEventListener('abort', () => {
            signalAborted = true;
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        });
      },
    },
  });
  try {
    await assert.rejects(
      () =>
        generateGeminiStructuredJsonWithRetry({
          contents: [{ role: 'user', parts: [{ text: 'scan' }] }],
          systemInstruction: 'test',
          responseSchema: {} as never,
          timeoutMs: 120,
          maxRetries: 0,
          retryBaseDelayMs: 10,
        }),
      (err: unknown) => err instanceof GeminiServiceError && err.code === 'GEMINI_TIMEOUT'
    );
    assert.equal(signalAborted, true);
  } finally {
    setGeminiClientForTesting(null);
  }

  // 4. Malformed non-JSON response fails with GEMINI_MALFORMED_RESPONSE
  setGeminiClientForTesting({
    models: {
      async generateContent() {
        return { text: 'not-valid-json-response' } as never;
      },
    },
  });
  try {
    await assert.rejects(
      () =>
        extractReceiptWithGemini({
          fileBuffer: SAMPLE_BUFFERS['image/png'],
          mimeType: 'image/png',
          fileName: 'malformed.png',
          activeWorkspaceScope: 'personal',
          timeoutMs: 5_000,
          maxRetries: 0,
        }),
      (err: unknown) =>
        err instanceof GeminiServiceError && err.code === 'GEMINI_MALFORMED_RESPONSE'
    );
  } finally {
    setGeminiClientForTesting(null);
  }
});

test('structured Gemini and OCR diagnostic logs never leak API keys, base64 payloads, or sensitive merchant/financial data', async () => {
  const capturedLogs: string[] = [];
  const origInfo = console.info;
  const origWarn = console.warn;
  const origError = console.error;

  console.info = (...args: unknown[]) => capturedLogs.push(args.map(String).join(' '));
  console.warn = (...args: unknown[]) => capturedLogs.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => capturedLogs.push(args.map(String).join(' '));

  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'SUPER_SECRET_GEMINI_API_KEY_12345';

  setGeminiClientForTesting({
    models: {
      async generateContent() {
        return {
          text: JSON.stringify({
            merchantName: 'Confidential Private Clinic LLC',
            transactionDate: '2026-12-03',
            totalAmount: 98765.43,
            taxAmount: 1234.56,
            currency: 'INR',
            invoiceNumber: 'SECRET-INV-9988',
            documentKind: 'PDF_DOCUMENT',
            suggestedCategory: 'Others',
            suggestedWorkspaceScope: 'personal',
            confidence: 0.95,
            summary: 'Confidential medical bill.',
            lineItems: [],
          }),
        } as never;
      },
    },
  });

  try {
    await extractReceiptWithGemini({
      fileBuffer: SAMPLE_BUFFERS['application/pdf'],
      mimeType: 'application/pdf',
      fileName: 'confidential_receipt.pdf',
      activeWorkspaceScope: 'personal',
      timeoutMs: 5_000,
    });

    const combinedLogs = capturedLogs.join('\n');
    assert.ok(combinedLogs.includes('[FinTrack:Gemini]'));
    assert.ok(combinedLogs.includes('[FinTrack:OCR]'));
    assert.ok(combinedLogs.includes(FINTRACK_GEMINI_MODEL));
    assert.equal(combinedLogs.includes('SUPER_SECRET_GEMINI_API_KEY_12345'), false);
    assert.equal(combinedLogs.includes('Confidential Private Clinic LLC'), false);
    assert.equal(combinedLogs.includes('SECRET-INV-9988'), false);
    assert.equal(combinedLogs.includes('98765.43'), false);
    assert.equal(combinedLogs.includes(SAMPLE_BUFFERS['application/pdf'].toString('base64')), false);
  } finally {
    console.info = origInfo;
    console.warn = origWarn;
    console.error = origError;
    setGeminiClientForTesting(null);
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test('production gemini-3.5-flash and gemini-3.5-flash-lite model overrides are preserved cleanly and OCR defaults to 1 bounded retry', async () => {
  await withGeminiEnv(
    {
      GEMINI_MODEL: 'gemini-3.5-flash',
      GEMINI_OCR_MODEL: 'gemini-3.5-flash-lite',
    },
    async () => {
      assert.equal(resolveGeminiModel('chat'), 'gemini-3.5-flash');
      assert.equal(resolveGeminiModel('ocr'), 'gemini-3.5-flash-lite');

      const health = getGeminiHealthStatus();
      assert.equal(health.model, 'gemini-3.5-flash');
      assert.equal(health.ocrModel, 'gemini-3.5-flash-lite');
      assert.equal(health.configError, undefined);

      // Verify default OCR maxRetries is 1 (total 2 attempts on retryable 503)
      let attemptCount = 0;
      let usedModel: string | undefined;
      setGeminiClientForTesting({
        models: {
          async generateContent(params) {
            attemptCount += 1;
            usedModel = params.model;
            throw Object.assign(new Error('Service temporarily overloaded'), { status: 503 });
          },
        },
      });

      await assert.rejects(
        () =>
          extractReceiptWithGemini({
            fileBuffer: SAMPLE_BUFFERS['application/pdf'],
            mimeType: 'application/pdf',
            fileName: 'shopping_bill.pdf',
            activeWorkspaceScope: 'personal',
            timeoutMs: 2_000,
            retryBaseDelayMs: 5,
          }),
        (err: unknown) => err instanceof GeminiServiceError && err.code === 'GEMINI_UPSTREAM_ERROR'
      );

      assert.equal(usedModel, 'gemini-3.5-flash-lite');
      assert.equal(attemptCount, 2);
    }
  );
});

