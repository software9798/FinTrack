import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApiApp } from '../server';
import { setGeminiClientForTesting } from '../services/geminiClient';
import { setPrivateStorageRootForTesting } from '../services/privateDocumentStorage';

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
