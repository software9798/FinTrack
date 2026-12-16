import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApiApp } from '../server';
import { setGeminiClientForTesting } from '../services/geminiClient';
import {
  setPrivateStorageRootForTesting,
  setS3ClientForTesting,
} from '../services/privateDocumentStorage';

// Minimal valid 1x1 PNG binary
const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
  'base64'
);
const VALID_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n',
  'ascii'
);

async function withTestServer(
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fintrack-docs-test-'));
  setPrivateStorageRootForTesting(tempDir);

  const app = createApiApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    await run(baseUrl);
  } finally {
    setGeminiClientForTesting(null);
    setPrivateStorageRootForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

test('Real multipart upload + Gemini extraction + review edits + confirmation + signed download + archive + strict workspace isolation', async () => {
  await withTestServer(async (baseUrl) => {
    setGeminiClientForTesting({
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              merchantName: 'GreenLeaf Organic Bistro',
              transactionDate: '2026-11-28',
              totalAmount: 1450.5,
              taxAmount: 69.07,
              currency: 'INR',
              invoiceNumber: 'RCP-8821',
              documentKind: 'EXPENSE_RECEIPT',
              suggestedCategory: 'Food',
              suggestedWorkspaceScope: 'personal',
              confidence: 0.94,
              summary: 'Dining receipt from GreenLeaf Organic Bistro totaling ₹1,450.50.',
              lineItems: [
                { description: 'Avocado Grain Bowl', quantity: 2, unitPrice: 540, lineTotal: 1080 },
                { description: 'Cold Brew Coffee', quantity: 2, unitPrice: 150.72, lineTotal: 301.43 },
              ],
            }),
          } as never;
        },
      },
    });

    const personalHeaders = {
      'X-Workspace-Scope': 'personal',
      'X-Workspace-Key': 'personal:user_a',
      'X-Workspace-Name': 'Personal Finance',
      'X-Workspace-Currency': 'INR',
      'X-Requested-With': 'FinTrackTest',
    };

    const bizAHeaders = {
      'X-Workspace-Scope': 'business',
      'X-Workspace-Key': 'business:biz_abc',
      'X-Workspace-Name': 'ABC Technologies',
      'X-Workspace-Currency': 'INR',
      'X-Requested-With': 'FinTrackTest',
    };

    const bizBHeaders = {
      'X-Workspace-Scope': 'business',
      'X-Workspace-Key': 'business:biz_nova',
      'X-Workspace-Name': 'Nova Retail Co',
      'X-Workspace-Currency': 'INR',
      'X-Requested-With': 'FinTrackTest',
    };

    // 1. Upload a real PNG receipt to Personal workspace
    const formData = new FormData();
    formData.append('file', new Blob([VALID_PNG], { type: 'image/png' }), 'bistro_receipt.png');
    formData.append('autoExtract', 'true');

    const uploadRes = await fetch(`${baseUrl}/api/v1/documents/workspace/upload`, {
      method: 'POST',
      headers: personalHeaders,
      body: formData,
    });
    assert.equal(uploadRes.status, 201);
    const uploadJson = (await uploadRes.json()) as {
      success: boolean;
      data: {
        statusTimeline: string[];
        document: {
          id: string;
          status: string;
          merchantName: string;
          totalAmount: number;
          taxAmount: number;
          invoiceNumber: string;
          suggestedCategory: string;
          lineItems: unknown[];
          previewUrl: string;
          storageKey?: string;
        };
      };
    };

    assert.equal(uploadJson.success, true);
    assert.deepEqual(uploadJson.data.statusTimeline, ['UPLOADED', 'PROCESSING', 'REVIEW_REQUIRED']);
    const doc = uploadJson.data.document;
    assert.equal(doc.status, 'REVIEW_REQUIRED');
    assert.equal(doc.merchantName, 'GreenLeaf Organic Bistro');
    assert.equal(doc.totalAmount, 1450.5);
    assert.equal(doc.taxAmount, 69.07);
    assert.equal(doc.invoiceNumber, 'RCP-8821');
    assert.equal(doc.suggestedCategory, 'Food');
    assert.equal(doc.lineItems.length, 2);
    assert.equal(doc.storageKey, undefined); // private path never leaked
    assert.ok(doc.previewUrl.startsWith('/api/v1/documents/signed/'));

    // 2. Manual review edit before confirming
    const patchRes = await fetch(`${baseUrl}/api/v1/documents/workspace/${doc.id}`, {
      method: 'PATCH',
      headers: { ...personalHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        merchantName: 'GreenLeaf Bistro (Verified)',
        totalAmount: 1480,
      }),
    });
    assert.equal(patchRes.status, 200);
    const patchJson = (await patchRes.json()) as {
      data: { document: { status: string; merchantName: string; totalAmount: number } };
    };
    assert.equal(patchJson.data.document.status, 'REVIEW_REQUIRED');
    assert.equal(patchJson.data.document.merchantName, 'GreenLeaf Bistro (Verified)');
    assert.equal(patchJson.data.document.totalAmount, 1480);

    // 3. Explicit user confirmation -> transitions to CONFIRMED
    const confirmRes = await fetch(`${baseUrl}/api/v1/documents/workspace/${doc.id}/confirm`, {
      method: 'POST',
      headers: { ...personalHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        merchantName: 'GreenLeaf Bistro (Verified)',
        transactionDate: '2026-11-28',
        totalAmount: 1480,
        taxAmount: 69.07,
        currency: 'INR',
        invoiceNumber: 'RCP-8821',
        category: 'Food',
        attachedTransactionId: 'tx_personal_901',
        attachedTransactionLabel: '2026-11-28 · GreenLeaf Bistro (₹1,480)',
      }),
    });
    assert.equal(confirmRes.status, 200);
    const confirmJson = (await confirmRes.json()) as {
      data: { document: { status: string; confirmedAt: string | null } };
    };
    assert.equal(confirmJson.data.document.status, 'CONFIRMED');
    assert.ok(confirmJson.data.document.confirmedAt);

    // 4. Temporary signed download URL works with security headers, tampered token fails 403
    const signRes = await fetch(`${baseUrl}/api/v1/documents/workspace/${doc.id}/signed-url`, {
      method: 'POST',
      headers: { ...personalHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ disposition: 'attachment' }),
    });
    assert.equal(signRes.status, 200);
    const signJson = (await signRes.json()) as { data: { url: string } };

    const downloadRes = await fetch(`${baseUrl}${signJson.data.url}`);
    assert.equal(downloadRes.status, 200);
    assert.equal(downloadRes.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(downloadRes.headers.get('cache-control')?.includes('no-store'));
    assert.ok(downloadRes.headers.get('content-disposition')?.startsWith('attachment;'));
    const downloadedBuf = Buffer.from(await downloadRes.arrayBuffer());
    assert.equal(downloadedBuf.equals(VALID_PNG), true);

    const tamperedRes = await fetch(`${baseUrl}${signJson.data.url}tampered`);
    assert.equal(tamperedRes.status, 403);

    // 5. Strict isolation: Business A CANNOT list or read Personal doc
    const bizAList = await fetch(`${baseUrl}/api/v1/documents/workspace`, {
      headers: bizAHeaders,
    });
    const bizAListJson = (await bizAList.json()) as { data: { documents: unknown[] } };
    assert.equal(bizAListJson.data.documents.length, 0);

    const crossRead = await fetch(`${baseUrl}/api/v1/documents/workspace/${doc.id}`, {
      headers: bizAHeaders,
    });
    assert.equal(crossRead.status, 404);

    // Scope header mismatch rejected with 403
    const mismatchRes = await fetch(`${baseUrl}/api/v1/documents/workspace`, {
      headers: {
        ...bizAHeaders,
        'X-Workspace-Key': 'personal:user_a',
      },
    });
    assert.equal(mismatchRes.status, 403);

    // 6. Business A uploads PDF invoice -> Business B CANNOT see it
    const bizForm = new FormData();
    bizForm.append('file', new Blob([VALID_PDF], { type: 'application/pdf' }), 'aws_invoice.pdf');
    bizForm.append('autoExtract', 'false');
    const bizUploadRes = await fetch(`${baseUrl}/api/v1/documents/workspace/upload`, {
      method: 'POST',
      headers: bizAHeaders,
      body: bizForm,
    });
    assert.equal(bizUploadRes.status, 201);
    const bizUploadJson = (await bizUploadRes.json()) as {
      data: { document: { id: string; status: string } };
    };
    assert.equal(bizUploadJson.data.document.status, 'UPLOADED');

    // Attach to a business invoice in Business A
    const attachRes = await fetch(
      `${baseUrl}/api/v1/documents/workspace/${bizUploadJson.data.document.id}/attach`,
      {
        method: 'POST',
        headers: { ...bizAHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: 'inv-1024',
          invoiceLabel: 'INV-1024 · Vertex Cloud',
        }),
      }
    );
    assert.equal(attachRes.status, 200);

    // Business B sees zero documents
    const bizBList = await fetch(`${baseUrl}/api/v1/documents/workspace`, {
      headers: bizBHeaders,
    });
    const bizBListJson = (await bizBList.json()) as { data: { documents: unknown[] } };
    assert.equal(bizBListJson.data.documents.length, 0);

    // 7. Personal cannot attach to business invoices
    const badAttach = await fetch(`${baseUrl}/api/v1/documents/workspace/${doc.id}/attach`, {
      method: 'POST',
      headers: { ...personalHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoiceId: 'inv-1024' }),
    });
    assert.equal(badAttach.status, 403);

    // 8. Archive Personal document
    const archiveRes = await fetch(`${baseUrl}/api/v1/documents/workspace/${doc.id}/archive`, {
      method: 'POST',
      headers: { ...personalHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ archived: true }),
    });
    assert.equal(archiveRes.status, 200);
    const activePersonal = await fetch(`${baseUrl}/api/v1/documents/workspace?archived=false`, {
      headers: personalHeaders,
    });
    const activeJson = (await activePersonal.json()) as { data: { documents: unknown[] } };
    assert.equal(activeJson.data.documents.length, 0);
  });
});

test('Gemini failure transitions document to FAILED transparently (never fake extraction) and rejects spoofed files', async () => {
  await withTestServer(async (baseUrl) => {
    setGeminiClientForTesting({
      models: {
        async generateContent() {
          throw new Error('Upstream Gemini API error 503');
        },
      },
    });

    const headers = {
      'X-Workspace-Scope': 'personal',
      'X-Workspace-Key': 'personal:fail_test',
      'X-Workspace-Name': 'Personal Finance',
      'X-Workspace-Currency': 'INR',
      'X-Requested-With': 'FinTrackTest',
    };

    // Valid PNG -> Gemini fails -> status MUST be FAILED with no fabricated merchant/amount
    const form = new FormData();
    form.append('file', new Blob([VALID_PNG], { type: 'image/png' }), 'grocery.png');
    form.append('autoExtract', 'true');

    const res = await fetch(`${baseUrl}/api/v1/documents/workspace/upload`, {
      method: 'POST',
      headers,
      body: form,
    });
    assert.equal(res.status, 201);
    const json = (await res.json()) as {
      data: {
        statusTimeline: string[];
        extractionError?: string;
        document: { status: string; merchantName: string | null; totalAmount: number | null };
      };
    };
    assert.deepEqual(json.data.statusTimeline, ['UPLOADED', 'PROCESSING', 'FAILED']);
    assert.equal(json.data.document.status, 'FAILED');
    assert.equal(json.data.document.merchantName, null);
    assert.equal(json.data.document.totalAmount, null);
    assert.ok(json.data.extractionError);

    // Spoofed SVG disguised as PNG MUST be rejected 400
    const spoofForm = new FormData();
    spoofForm.append(
      'file',
      new Blob([Buffer.from('<svg onload="alert(1)"></svg>')], { type: 'image/png' }),
      'evil.png'
    );
    const spoofRes = await fetch(`${baseUrl}/api/v1/documents/workspace/upload`, {
      method: 'POST',
      headers,
      body: spoofForm,
    });
    assert.equal(spoofRes.status, 400);
  });
});

test('Private PDF preview serves cross-origin CSP frame-ancestors, CORP, CORS, and supports Retry AI Scan without duplicates + duplicate confirm protection + manual entry fallback', async () => {
  const prevAppUrl = process.env.APP_URL;
  const prevCors = process.env.CORS_ALLOWED_ORIGINS;
  process.env.APP_URL = 'https://fintrack-demo.vercel.app';
  process.env.CORS_ALLOWED_ORIGINS = 'https://fintrack-demo.vercel.app';

  try {
    await withTestServer(async (baseUrl) => {
      let ocrCallCount = 0;
      setGeminiClientForTesting({
        models: {
          async generateContent() {
            ocrCallCount += 1;
            if (ocrCallCount === 1) {
              throw Object.assign(new Error('Request timed out'), { name: 'AbortError' });
            }
            return {
              text: JSON.stringify({
                merchantName: 'CloudScale Hosting Pvt Ltd',
                transactionDate: '2026-12-05',
                totalAmount: 4200,
                taxAmount: 756,
                currency: 'INR',
                invoiceNumber: 'INV-CS-402',
                documentKind: 'BUSINESS_PURCHASE_INVOICE',
                suggestedCategory: 'Office Expenses',
                suggestedWorkspaceScope: 'business',
                confidence: 0.93,
                summary: 'Monthly hosting invoice from CloudScale Hosting Pvt Ltd.',
                lineItems: [
                  { description: 'Managed Database Cluster', quantity: 1, unitPrice: 3444, lineTotal: 3444 },
                ],
              }),
            } as never;
          },
        },
      });

      const bizHeaders = {
        'X-Workspace-Scope': 'business',
        'X-Workspace-Key': 'business:biz_retry_pdf',
        'X-Workspace-Name': 'Retry PDF Corp',
        'X-Workspace-Currency': 'INR',
        'X-Requested-With': 'FinTrackTest',
      };

      // 1. Upload private PDF (autoExtract=false, matching production two-step flow)
      const uploadForm = new FormData();
      uploadForm.append('file', new Blob([VALID_PDF], { type: 'application/pdf' }), 'cloudscale_inv.pdf');
      uploadForm.append('autoExtract', 'false');

      const uploadRes = await fetch(`${baseUrl}/api/v1/documents/workspace/upload`, {
        method: 'POST',
        headers: bizHeaders,
        body: uploadForm,
      });
      assert.equal(uploadRes.status, 201);
      const uploadJson = (await uploadRes.json()) as {
        data: { document: { id: string; status: string; previewUrl: string } };
      };
      const docId = uploadJson.data.document.id;
      assert.equal(uploadJson.data.document.status, 'UPLOADED');

      // 2. Verify private PDF inline preview headers allow Vercel origin (never wildcard *)
      const previewRes = await fetch(`${baseUrl}${uploadJson.data.document.previewUrl}`, {
        headers: { Origin: 'https://fintrack-demo.vercel.app' },
      });
      assert.equal(previewRes.status, 200);
      assert.equal(previewRes.headers.get('content-type'), 'application/pdf');
      assert.ok(previewRes.headers.get('content-disposition')?.startsWith('inline;'));
      assert.equal(previewRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(previewRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
      assert.equal(
        previewRes.headers.get('access-control-allow-origin'),
        'https://fintrack-demo.vercel.app'
      );
      const csp = previewRes.headers.get('content-security-policy') || '';
      assert.ok(csp.includes("frame-ancestors 'self' https://fintrack-demo.vercel.app"));
      assert.equal(csp.includes('*'), false);
      const previewBytes = Buffer.from(await previewRes.arrayBuffer());
      assert.equal(previewBytes.equals(VALID_PDF), true);

      // 3. First AI extract fails with timeout -> preserved in FAILED state (no duplicate docs)
      //    Note: geminiClient retries transient timeout within budget; call with single-shot failure mock
      //    so first extract fails then Retry AI Scan succeeds on the same document ID.
      ocrCallCount = 0;
      let shouldFailExtract = true;
      setGeminiClientForTesting({
        models: {
          async generateContent() {
            if (shouldFailExtract) {
              throw Object.assign(new Error('API_KEY_INVALID'), { status: 403 });
            }
            return {
              text: JSON.stringify({
                merchantName: 'CloudScale Hosting Pvt Ltd',
                transactionDate: '2026-12-05',
                totalAmount: 4200,
                taxAmount: 756,
                currency: 'INR',
                invoiceNumber: 'INV-CS-402',
                documentKind: 'BUSINESS_PURCHASE_INVOICE',
                suggestedCategory: 'Office Expenses',
                suggestedWorkspaceScope: 'business',
                confidence: 0.93,
                summary: 'Monthly hosting invoice from CloudScale Hosting Pvt Ltd.',
                lineItems: [
                  { description: 'Managed Database Cluster', quantity: 1, unitPrice: 3444, lineTotal: 3444 },
                ],
              }),
            } as never;
          },
        },
      });

      const failExtractRes = await fetch(`${baseUrl}/api/v1/documents/workspace/${docId}/extract`, {
        method: 'POST',
        headers: { ...bizHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(failExtractRes.status, 200);
      const failExtractJson = (await failExtractRes.json()) as {
        data: { document: { id: string; status: string; processingError: string | null }; extractionError?: string };
      };
      assert.equal(failExtractJson.data.document.id, docId);
      assert.equal(failExtractJson.data.document.status, 'FAILED');
      assert.ok(failExtractJson.data.extractionError);

      // 4. Retry AI Scan reuses the SAME document ID (no duplicate document created) and succeeds
      shouldFailExtract = false;
      const retryRes = await fetch(`${baseUrl}/api/v1/documents/workspace/${docId}/extract`, {
        method: 'POST',
        headers: { ...bizHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(retryRes.status, 200);
      const retryJson = (await retryRes.json()) as {
        data: {
          document: {
            id: string;
            status: string;
            merchantName: string;
            totalAmount: number;
            invoiceNumber: string;
          };
        };
      };
      assert.equal(retryJson.data.document.id, docId);
      assert.equal(retryJson.data.document.status, 'REVIEW_REQUIRED');
      assert.equal(retryJson.data.document.merchantName, 'CloudScale Hosting Pvt Ltd');
      assert.equal(retryJson.data.document.totalAmount, 4200);
      assert.equal(retryJson.data.document.invoiceNumber, 'INV-CS-402');

      const listAfterRetry = await fetch(`${baseUrl}/api/v1/documents/workspace`, {
        headers: bizHeaders,
      });
      const listAfterRetryJson = (await listAfterRetry.json()) as { data: { documents: unknown[] } };
      assert.equal(listAfterRetryJson.data.documents.length, 1);

      // 5. Confirm once succeeds; re-confirming the same document is blocked with 409 (prevents duplicate transactions)
      const confirmPayload = {
        merchantName: 'CloudScale Hosting Pvt Ltd',
        transactionDate: '2026-12-05',
        totalAmount: 4200,
        taxAmount: 756,
        currency: 'INR',
        invoiceNumber: 'INV-CS-402',
        category: 'Office Expenses',
        attachedTransactionId: 'biz-tx-402',
      };
      const firstConfirm = await fetch(`${baseUrl}/api/v1/documents/workspace/${docId}/confirm`, {
        method: 'POST',
        headers: { ...bizHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify(confirmPayload),
      });
      assert.equal(firstConfirm.status, 200);

      const dupConfirm = await fetch(`${baseUrl}/api/v1/documents/workspace/${docId}/confirm`, {
        method: 'POST',
        headers: { ...bizHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify(confirmPayload),
      });
      assert.equal(dupConfirm.status, 409);
      const dupJson = (await dupConfirm.json()) as { error?: { code?: string } };
      assert.equal(dupJson.error?.code, 'DOCUMENT_ALREADY_CONFIRMED');

      // 6. Manual entry fallback when OCR fails remains fully functional
      shouldFailExtract = true;
      const manualForm = new FormData();
      manualForm.append('file', new Blob([VALID_PDF], { type: 'application/pdf' }), 'manual_bill.pdf');
      manualForm.append('autoExtract', 'true');
      const manualUpload = await fetch(`${baseUrl}/api/v1/documents/workspace/upload`, {
        method: 'POST',
        headers: bizHeaders,
        body: manualForm,
      });
      assert.equal(manualUpload.status, 201);
      const manualUploadJson = (await manualUpload.json()) as {
        data: { document: { id: string; status: string } };
      };
      assert.equal(manualUploadJson.data.document.status, 'FAILED');

      const manualPatch = await fetch(
        `${baseUrl}/api/v1/documents/workspace/${manualUploadJson.data.document.id}`,
        {
          method: 'PATCH',
          headers: { ...bizHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            merchantName: 'Manual Entry Vendor',
            transactionDate: '2026-12-06',
            totalAmount: 850,
            category: 'Purchases',
          }),
        }
      );
      assert.equal(manualPatch.status, 200);
      const manualPatchJson = (await manualPatch.json()) as {
        data: { document: { status: string; merchantName: string; totalAmount: number } };
      };
      assert.equal(manualPatchJson.data.document.status, 'REVIEW_REQUIRED');
      assert.equal(manualPatchJson.data.document.merchantName, 'Manual Entry Vendor');
      assert.equal(manualPatchJson.data.document.totalAmount, 850);
    });
  } finally {
    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;
    if (prevCors === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
    else process.env.CORS_ALLOWED_ORIGINS = prevCors;
  }
});

test('Isolated mocked Supabase S3 storage read failure transitions document cleanly to FAILED (never wedged in PROCESSING), recovers on retry, and /api/v1/health exposes safe Gemini diagnostics', async () => {
  const envBackup: Record<string, string | undefined> = {
    DOCUMENT_STORAGE_DRIVER: process.env.DOCUMENT_STORAGE_DRIVER,
    DOCUMENT_S3_BUCKET: process.env.DOCUMENT_S3_BUCKET,
    DOCUMENT_S3_REGION: process.env.DOCUMENT_S3_REGION,
    DOCUMENT_S3_ENDPOINT: process.env.DOCUMENT_S3_ENDPOINT,
    DOCUMENT_S3_FORCE_PATH_STYLE: process.env.DOCUMENT_S3_FORCE_PATH_STYLE,
    DOCUMENT_S3_ACCESS_KEY_ID: process.env.DOCUMENT_S3_ACCESS_KEY_ID,
    DOCUMENT_S3_SECRET_ACCESS_KEY: process.env.DOCUMENT_S3_SECRET_ACCESS_KEY,
    GEMINI_OCR_TIMEOUT_MS: process.env.GEMINI_OCR_TIMEOUT_MS,
  };

  process.env.DOCUMENT_STORAGE_DRIVER = 'supabase';
  process.env.DOCUMENT_S3_BUCKET = 'fintrack-documents';
  process.env.DOCUMENT_S3_REGION = 'ap-southeast-1';
  process.env.DOCUMENT_S3_ENDPOINT = 'https://mockproj.storage.supabase.co/storage/v1/s3';
  process.env.DOCUMENT_S3_FORCE_PATH_STYLE = 'true';
  process.env.DOCUMENT_S3_ACCESS_KEY_ID = 'mock_access_key';
  process.env.DOCUMENT_S3_SECRET_ACCESS_KEY = 'mock_secret_key';
  process.env.GEMINI_OCR_TIMEOUT_MS = '90000';

  const memoryObjects = new Map<string, Buffer>();
  let failNextS3Read = false;

  setS3ClientForTesting({
    async send(cmd: unknown) {
      const command = cmd as {
        constructor?: { name?: string };
        input?: { Key?: string; Body?: Buffer };
      };
      const name = command.constructor?.name ?? '';
      if (name === 'PutObjectCommand') {
        assert.ok(command.input?.Key);
        assert.ok(command.input?.Body);
        memoryObjects.set(command.input.Key, Buffer.from(command.input.Body));
        return {};
      }
      if (name === 'GetObjectCommand') {
        if (failNextS3Read) {
          failNextS3Read = false;
          throw Object.assign(new Error('Temporary S3 timeout'), { code: 'ETIMEDOUT' });
        }
        const stored = command.input?.Key ? memoryObjects.get(command.input.Key) : undefined;
        if (!stored) {
          throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
        }
        return { Body: stored };
      }
      return {};
    },
  });

  try {
    await withTestServer(async (baseUrl) => {
      // 1. /api/v1/health exposes non-secret Gemini OCR diagnostics without exposing API keys
      const healthRes = await fetch(`${baseUrl}/api/v1/health`);
      assert.equal(healthRes.status, 200);
      const healthJson = (await healthRes.json()) as {
        data: {
          storage: { driver: string; configured: boolean };
          gemini: {
            configured: boolean;
            model: string;
            ocrModel: string;
            timeoutMs: number;
            ocrTimeoutMs: number;
          };
        };
      };
      assert.equal(healthJson.data.storage.driver, 'supabase');
      assert.equal(healthJson.data.storage.configured, true);
      assert.equal(healthJson.data.gemini.model, 'gemini-4-hydrogen');
      assert.equal(healthJson.data.gemini.ocrModel, 'gemini-4-hydrogen');
      assert.equal(healthJson.data.gemini.ocrTimeoutMs, 90_000);

      setGeminiClientForTesting({
        models: {
          async generateContent() {
            return {
              text: JSON.stringify({
                merchantName: 'Supabase Recovered Invoice Co',
                transactionDate: '2026-12-10',
                totalAmount: 1950,
                taxAmount: 150,
                currency: 'INR',
                invoiceNumber: 'SUPA-771',
                documentKind: 'PDF_DOCUMENT',
                suggestedCategory: 'Utilities',
                suggestedWorkspaceScope: 'personal',
                confidence: 0.92,
                summary: 'Recovered PDF invoice from mocked Supabase S3 storage.',
                lineItems: [],
              }),
            } as never;
          },
        },
      });

      const headers = {
        'X-Workspace-Scope': 'personal',
        'X-Workspace-Key': 'personal:s3_recovery',
        'X-Workspace-Name': 'Personal Finance',
        'X-Workspace-Currency': 'INR',
        'X-Requested-With': 'FinTrackTest',
      };

      const form = new FormData();
      form.append('file', new Blob([VALID_PDF], { type: 'application/pdf' }), 'utility_bill.pdf');
      form.append('autoExtract', 'false');

      const uploadRes = await fetch(`${baseUrl}/api/v1/documents/workspace/upload`, {
        method: 'POST',
        headers,
        body: form,
      });
      assert.equal(uploadRes.status, 201);
      const uploadJson = (await uploadRes.json()) as { data: { document: { id: string } } };
      const docId = uploadJson.data.document.id;

      // 2. Simulate transient Supabase S3 read error during extract -> must transition to FAILED (not stuck in PROCESSING)
      failNextS3Read = true;
      const s3FailExtract = await fetch(`${baseUrl}/api/v1/documents/workspace/${docId}/extract`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(s3FailExtract.status, 200);
      const s3FailJson = (await s3FailExtract.json()) as {
        data: { document: { status: string; processingError: string | null }; extractionError?: string };
      };
      assert.equal(s3FailJson.data.document.status, 'FAILED');
      assert.ok(s3FailJson.data.extractionError);

      // 3. Subsequent retry succeeds cleanly on the same document ID once S3 read recovers
      const recoverExtract = await fetch(`${baseUrl}/api/v1/documents/workspace/${docId}/extract`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(recoverExtract.status, 200);
      const recoverJson = (await recoverExtract.json()) as {
        data: { document: { id: string; status: string; merchantName: string; totalAmount: number } };
      };
      assert.equal(recoverJson.data.document.id, docId);
      assert.equal(recoverJson.data.document.status, 'REVIEW_REQUIRED');
      assert.equal(recoverJson.data.document.merchantName, 'Supabase Recovered Invoice Co');
      assert.equal(recoverJson.data.document.totalAmount, 1950);
    });
  } finally {
    setS3ClientForTesting(null);
    for (const [key, val] of Object.entries(envBackup)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  }
});
