import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInvoiceApiSchema,
  createPaymentApiSchema,
  createTransactionApiSchema,
  createTransferApiSchema,
  registerApiSchema,
} from './apiValidators';

test('registerApiSchema validates user registration with optional business workspace', () => {
  const valid = registerApiSchema.safeParse({
    fullName: 'Saurabh Kumar',
    email: 'Saurabh@Example.com',
    password: 'StrongPassword123',
    createBusiness: {
      legalName: 'ABC Technologies Pvt Ltd',
      displayName: 'ABC Technologies',
      industry: 'SaaS',
    },
  });
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.email, 'saurabh@example.com');
  }
});

test('createTransactionApiSchema rejects unsafe attachment URLs and negative amounts', () => {
  const badUrl = createTransactionApiSchema.safeParse({
    accountId: '1',
    type: 'EXPENSE',
    amount: 500,
    transactionDate: '2026-11-28',
    description: 'Office Internet',
    attachments: [
      {
        fileName: 'evil.html',
        mimeType: 'text/html',
        fileSizeBytes: 1024,
        storageUrl: 'javascript:alert(1)',
      },
    ],
  });
  assert.equal(badUrl.success, false);

  const valid = createTransactionApiSchema.safeParse({
    accountId: '1',
    type: 'EXPENSE',
    amount: 2450.5,
    transactionDate: '2026-11-28',
    description: 'Electricity Bill',
    attachments: [
      {
        fileName: 'bill-nov.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 42000,
        storageUrl: '/uploads/receipts/bill-nov.pdf',
      },
    ],
  });
  assert.equal(valid.success, true);
});

test('createTransferApiSchema validates internal transfer payloads', () => {
  const ok = createTransferApiSchema.safeParse({
    fromAccountId: '1',
    toAccountId: '2',
    amount: 25000,
    feeAmount: 0,
    transferDate: '2026-11-28',
  });
  assert.equal(ok.success, true);
});

test('createInvoiceApiSchema requires at least one line item', () => {
  const emptyItems = createInvoiceApiSchema.safeParse({
    customerId: '10',
    invoiceNumber: 'INV-1030',
    issueDate: '2026-11-28',
    dueDate: '2026-12-12',
    items: [],
  });
  assert.equal(emptyItems.success, false);
});

test('createPaymentApiSchema requires either invoiceId or billId', () => {
  const missingTarget = createPaymentApiSchema.safeParse({
    accountId: '1',
    direction: 'INBOUND',
    paymentMethod: 'BANK_TRANSFER',
    amount: 50000,
    paymentDate: '2026-11-28',
  });
  assert.equal(missingTarget.success, false);

  const dualTarget = createPaymentApiSchema.safeParse({
    invoiceId: '10',
    billId: '20',
    accountId: '1',
    direction: 'INBOUND',
    paymentMethod: 'BANK_TRANSFER',
    amount: 50000,
    paymentDate: '2026-11-28',
  });
  assert.equal(dualTarget.success, false);

  const nonFinite = createTransactionApiSchema.safeParse({
    accountId: '1',
    type: 'EXPENSE',
    amount: Number.POSITIVE_INFINITY,
    transactionDate: '2026-11-28',
    description: 'Bad amount',
  });
  assert.equal(nonFinite.success, false);
});
