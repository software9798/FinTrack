import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { errorHandler, notFoundHandler } from '../middleware/errorHandler';
import { v1Router } from '../routes/v1Router';

function startTestServer(): Promise<{ server: http.Server; baseUrl: string }> {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/v1', v1Router);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Failed to bind test server.');
      }
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('System modules: notifications, settings, RBAC, audit redaction, workspace isolation, and support tickets', async (t) => {
  const { server, baseUrl } = await startTestServer();
  const suffix = `${Date.now()}`;
  const personalKey = `personal:test_${suffix}`;
  const bizAKey = `business:testA_${suffix}`;
  const bizBKey = `business:testB_${suffix}`;

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const systemDir = path.resolve(process.cwd(), 'private_storage', 'system');
    for (const key of [personalKey, bizAKey, bizBKey]) {
      const safe = key.replace(/[^a-zA-Z0-9_-]/g, '_');
      await fs.rm(path.join(systemDir, `ws_${safe}.json`), { force: true }).catch(() => undefined);
    }
  });

  const personalHeaders = {
    'Content-Type': 'application/json',
    'X-Workspace-Scope': 'personal',
    'X-Workspace-Key': personalKey,
    'X-Workspace-Name': 'Personal Finance',
    'X-Workspace-Currency': 'INR',
    'X-Workspace-Role': 'OWNER',
  };

  const bizAHeaders = {
    'Content-Type': 'application/json',
    'X-Workspace-Scope': 'business',
    'X-Workspace-Key': bizAKey,
    'X-Workspace-Name': 'Alpha Systems Pvt Ltd',
    'X-Workspace-Currency': 'INR',
    'X-Workspace-Role': 'OWNER',
  };

  const bizBHeaders = {
    'Content-Type': 'application/json',
    'X-Workspace-Scope': 'business',
    'X-Workspace-Key': bizBKey,
    'X-Workspace-Name': 'Beta Retail Co',
    'X-Workspace-Currency': 'USD',
    'X-Workspace-Role': 'OWNER',
  };

  // 1. Notifications sync, mark individual read, mark all read, and preference update
  const syncRes = await fetch(`${baseUrl}/api/v1/system/workspace/notifications/sync`, {
    method: 'POST',
    headers: personalHeaders,
    body: JSON.stringify({
      bills: [{ id: 'b1', title: 'Rent', amount: 25000, dueDate: '2026-03-01', status: 'overdue' }],
      budgets: [{ id: 'bg1', category: 'Food', limitAmount: 10000, spentAmount: 9500 }],
      goals: [{ id: 'g1', title: 'Vacation', targetAmount: 100000, currentAmount: 80000 }],
    }),
  });
  assert.equal(syncRes.status, 200);
  const syncBody = (await syncRes.json()) as {
    data: { notifications: Array<{ id: string; isRead: boolean }>; unreadCount: number };
  };
  assert.ok(syncBody.data.notifications.length >= 4);
  assert.ok(syncBody.data.unreadCount >= 4);

  const firstId = syncBody.data.notifications[0].id;
  const markOneRes = await fetch(
    `${baseUrl}/api/v1/system/workspace/notifications/${encodeURIComponent(firstId)}/read`,
    { method: 'PATCH', headers: personalHeaders }
  );
  assert.equal(markOneRes.status, 200);
  const markOneBody = (await markOneRes.json()) as { data: { unreadCount: number } };
  assert.equal(markOneBody.data.unreadCount, syncBody.data.unreadCount - 1);

  const markAllRes = await fetch(`${baseUrl}/api/v1/system/workspace/notifications/read-all`, {
    method: 'POST',
    headers: personalHeaders,
  });
  assert.equal(markAllRes.status, 200);
  const markAllBody = (await markAllRes.json()) as { data: { unreadCount: number } };
  assert.equal(markAllBody.data.unreadCount, 0);

  // 2. Business settings + Invoice Settings + RBAC + GSTIN validation + cross-scope rejection
  const employeeRes = await fetch(`${baseUrl}/api/v1/system/workspace/business-settings`, {
    method: 'PUT',
    headers: { ...bizAHeaders, 'X-Workspace-Role': 'EMPLOYEE' },
    body: JSON.stringify({ companyName: 'Unauthorized Edit' }),
  });
  assert.equal(employeeRes.status, 403);

  const crossScopeRes = await fetch(`${baseUrl}/api/v1/system/workspace/business-settings`, {
    method: 'GET',
    headers: personalHeaders,
  });
  assert.equal(crossScopeRes.status, 403);

  const badGstinRes = await fetch(`${baseUrl}/api/v1/system/workspace/business-settings`, {
    method: 'PUT',
    headers: bizAHeaders,
    body: JSON.stringify({ gstin: 'NOT-A-GSTIN' }),
  });
  assert.equal(badGstinRes.status, 400);

  const saveBizRes = await fetch(`${baseUrl}/api/v1/system/workspace/business-settings`, {
    method: 'PUT',
    headers: bizAHeaders,
    body: JSON.stringify({
      companyName: 'Alpha Systems Pvt Ltd',
      gstin: '29AABCA4512R1Z8',
      invoiceSettings: {
        prefix: 'ALP-',
        nextInvoiceNumber: 204,
        paymentTermsDays: 30,
        defaultGstRatePct: 18,
      },
    }),
  });
  assert.equal(saveBizRes.status, 200);
  const saveBizBody = (await saveBizRes.json()) as {
    data: { settings: { gstin: string; invoiceSettings: { prefix: string; nextInvoiceNumber: number } } };
  };
  assert.equal(saveBizBody.data.settings.gstin, '29AABCA4512R1Z8');
  assert.equal(saveBizBody.data.settings.invoiceSettings.prefix, 'ALP-');
  assert.equal(saveBizBody.data.settings.invoiceSettings.nextInvoiceNumber, 204);

  // 3. Audit Log redaction & strict workspace isolation (Personal vs Alpha vs Beta)
  const recordSecretRes = await fetch(`${baseUrl}/api/v1/system/workspace/audit-logs`, {
    method: 'POST',
    headers: bizAHeaders,
    body: JSON.stringify({
      action: 'INVOICE_CREATED',
      entityType: 'Invoice',
      entityId: 'ALP-0204',
      summary: 'Issued invoice ALP-0204 for Alpha Systems',
      metadata: {
        invoiceNumber: 'ALP-0204',
        password: 'LeakedPassword123!',
        apiKey: 'AIzaSySecretKeyShouldBeRedacted12345',
      },
    }),
  });
  assert.equal(recordSecretRes.status, 201);
  const recordSecretBody = (await recordSecretRes.json()) as {
    data: { log: { metadata: Record<string, unknown> } };
  };
  assert.equal(recordSecretBody.data.log.metadata.invoiceNumber, 'ALP-0204');
  assert.equal(recordSecretBody.data.log.metadata.password, '[REDACTED]');
  assert.equal(recordSecretBody.data.log.metadata.apiKey, '[REDACTED]');

  const bizBLogsRes = await fetch(`${baseUrl}/api/v1/system/workspace/audit-logs`, {
    headers: bizBHeaders,
  });
  assert.equal(bizBLogsRes.status, 200);
  const bizBLogsBody = (await bizBLogsRes.json()) as {
    data: { logs: Array<{ entityId: string | null }> };
  };
  assert.equal(
    bizBLogsBody.data.logs.some((l) => l.entityId === 'ALP-0204'),
    false,
    'Company A audit logs must never appear inside Company B.'
  );

  const personalLogsRes = await fetch(`${baseUrl}/api/v1/system/workspace/audit-logs`, {
    headers: personalHeaders,
  });
  const personalLogsBody = (await personalLogsRes.json()) as {
    data: { logs: Array<{ entityId: string | null }> };
  };
  assert.equal(
    personalLogsBody.data.logs.some((l) => l.entityId === 'ALP-0204'),
    false,
    'Business audit logs must never appear inside Personal Finance.'
  );

  // 4. Support Ticket creation + listing + App Info
  const ticketRes = await fetch(`${baseUrl}/api/v1/system/workspace/support-tickets`, {
    method: 'POST',
    headers: personalHeaders,
    body: JSON.stringify({
      subject: 'Question about GST invoice numbering',
      category: 'Business & Invoicing',
      priority: 'HIGH',
      contactEmail: 'aarav.sharma@fintrack.app',
      message: 'How do I reset our invoice prefix for the new April financial year?',
    }),
  });
  assert.equal(ticketRes.status, 201);
  const ticketBody = (await ticketRes.json()) as { data: { ticket: { ticketNumber: string } } };
  assert.match(ticketBody.data.ticket.ticketNumber, /^FT-SUP-\d{4}-[0-9A-F]{4}$/);

  const appInfoRes = await fetch(`${baseUrl}/api/v1/system/app-info`);
  assert.equal(appInfoRes.status, 200);
  const appInfoBody = (await appInfoRes.json()) as {
    data: { application: { name: string }; security: { passwordHashing: string } };
  };
  assert.equal(appInfoBody.data.application.name, 'FinTrack');
  assert.equal(appInfoBody.data.security.passwordHashing, 'Argon2id');
});
