import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  generateWorkspaceNotifications,
  sanitizeAuditMetadata,
  validateGstinFormat,
} from './systemSecurityService';

test('sanitizeAuditMetadata recursively redacts sensitive keys and secret patterns', () => {
  const input = {
    actor: 'Aarav Sharma',
    password: 'SuperSecretPassword123!',
    apiKey: 'AIzaSyD1234567890ABCDEFGHIJKLMNO',
    nested: {
      authToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.signature123',
      signedUrl: '/api/v1/documents/signed/abc.def',
      safeNote: 'Bearer supersecretjwtvalue12345',
      keepCount: 42,
    },
    items: [
      { cookie: 'fintrack_sid=xyz', ok: true },
    ],
  };

  const result = sanitizeAuditMetadata(input) as Record<string, unknown>;
  assert.equal(result.actor, 'Aarav Sharma');
  assert.equal(result.password, '[REDACTED]');
  assert.equal(result.apiKey, '[REDACTED]');

  const nested = result.nested as Record<string, unknown>;
  assert.equal(nested.authToken, '[REDACTED]');
  assert.equal(nested.signedUrl, '[REDACTED]');
  assert.equal(nested.safeNote, '[REDACTED]');
  assert.equal(nested.keepCount, 42);

  const items = result.items as Array<Record<string, unknown>>;
  assert.equal(items[0].cookie, '[REDACTED]');
  assert.equal(items[0].ok, true);
});

test('generateWorkspaceNotifications produces all personal event types and excludes business invoice alerts', () => {
  const generated = generateWorkspaceNotifications({
    scope: 'personal',
    workspaceKey: 'personal:test',
    workspaceName: 'Personal Finance',
    currency: 'INR',
    referenceDateIso: '2026-03-10T10:00:00.000Z',
    bills: [
      { id: 'b1', title: 'Electricity Bill', amount: 3400, dueDate: '2026-03-13', status: 'due_soon' },
      { id: 'b2', title: 'Broadband', amount: 1200, dueDate: '2026-03-05', status: 'overdue' },
    ],
    invoices: [
      {
        id: 'inv1',
        invoiceNumber: 'INV-999',
        customerName: 'Should Never Leak',
        totalAmount: 50000,
        paidAmount: 0,
        balanceDue: 50000,
        dueDate: '2026-03-12',
        status: 'sent',
      },
    ],
    budgets: [{ id: 'bg1', category: 'Dining', limitAmount: 10000, spentAmount: 9200 }],
    goals: [{ id: 'g1', title: 'Emergency Fund', targetAmount: 200000, currentAmount: 160000 }],
    anomalies: [{ id: 'an1', title: 'Unusual Electronics Spend', amount: 65000, severity: 'HIGH' }],
    recentPayments: [{ id: 'rp1', label: 'Salary Credit', amount: 150000, date: '2026-03-01' }],
  });

  const types = new Set(generated.map((n) => n.type));
  assert.equal(types.has('BILL_REMINDER'), true);
  assert.equal(types.has('OVERDUE_PAYMENT'), true);
  assert.equal(types.has('PAYMENT_RECEIVED'), true);
  assert.equal(types.has('BUDGET_THRESHOLD'), true);
  assert.equal(types.has('SAVINGS_GOAL'), true);
  assert.equal(types.has('AI_ANOMALY'), true);
  assert.equal(types.has('MONTHLY_REPORT'), true);
  assert.equal(types.has('INVOICE_DUE'), false);
});

test('generateWorkspaceNotifications produces business invoice alerts and respects user preferences', () => {
  const generated = generateWorkspaceNotifications(
    {
      scope: 'business',
      workspaceKey: 'business:co-1',
      workspaceName: 'ABC Technologies',
      currency: 'INR',
      referenceDateIso: '2026-03-10T10:00:00.000Z',
      invoices: [
        {
          id: 'inv1',
          invoiceNumber: 'INV-101',
          customerName: 'Acme Corp',
          totalAmount: 120000,
          paidAmount: 50000,
          balanceDue: 70000,
          dueDate: '2026-03-14',
          status: 'partially_paid',
        },
        {
          id: 'inv2',
          invoiceNumber: 'INV-102',
          customerName: 'Beta Ltd',
          totalAmount: 80000,
          paidAmount: 0,
          balanceDue: 80000,
          dueDate: '2026-03-01',
          status: 'overdue',
        },
      ],
      goals: [{ id: 'g1', title: 'Personal Goal Must Not Appear', targetAmount: 100, currentAmount: 90 }],
    },
    {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      monthlyReportAlerts: false,
    }
  );

  const types = new Set(generated.map((n) => n.type));
  assert.equal(types.has('INVOICE_DUE'), true);
  assert.equal(types.has('PAYMENT_RECEIVED'), true);
  assert.equal(types.has('OVERDUE_PAYMENT'), true);
  assert.equal(types.has('SAVINGS_GOAL'), false);
  assert.equal(types.has('MONTHLY_REPORT'), false);
});

test('validateGstinFormat accepts valid Indian GSTIN and rejects malformed values', () => {
  assert.equal(validateGstinFormat('29aabca4512r1z8').valid, true);
  assert.equal(validateGstinFormat('29aabca4512r1z8').normalized, '29AABCA4512R1Z8');
  assert.equal(validateGstinFormat('').valid, true);
  assert.equal(validateGstinFormat('INVALID123').valid, false);
});
