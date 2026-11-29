import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyBillStatus,
  classifyInvoiceStatus,
  computeAccountBalanceDelta,
  computeBudgetUtilization,
  computeBusinessProfitAndLoss,
  computeInvoicePaymentTransition,
  computeInvoiceTotals,
  computePersonalNetWorth,
  computeTransactionEditAccountDeltas,
  computeWorkspaceCashflowSummary,
  validateTransferAccounts,
} from './ledgerMath';
import { serializeForJson } from './apiResponse';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  hashPassword,
  hashToken,
  isSafeStorageUrl,
  parseBigIntId,
  parseCookies,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from './security';

test('computeWorkspaceCashflowSummary excludes internal transfers and VOID rows from income/expenses', () => {
  const summary = computeWorkspaceCashflowSummary([
    { type: 'INCOME', amount: '150000.0000', isInternalTransfer: false, status: 'CLEARED' },
    { type: 'EXPENSE', amount: '42500.5000', isInternalTransfer: false, status: 'CLEARED' },
    { type: 'TRANSFER', amount: '90000.0000', isInternalTransfer: true, status: 'CLEARED' },
    { type: 'TRANSFER', amount: '90000.0000', isInternalTransfer: true, status: 'CLEARED' },
    { type: 'INCOME', amount: '50000.0000', isInternalTransfer: false, status: 'VOID' },
  ]);

  assert.equal(summary.totalIncome, 150000);
  assert.equal(summary.totalExpenses, 42500.5);
  assert.equal(summary.netCashflow, 107499.5);
  assert.equal(summary.internalTransferVolume, 180000);
  assert.equal(summary.excludedTransferCount, 2);
});

test('validateTransferAccounts enforces same-workspace, distinct-account, and currency invariants', () => {
  const accA = { id: 1n, workspaceId: 10n, currencyCode: 'INR', isActive: true };
  const accB = { id: 2n, workspaceId: 10n, currencyCode: 'INR', isActive: true };
  const foreignAcc = { id: 3n, workspaceId: 20n, currencyCode: 'INR', isActive: true };
  const usdAcc = { id: 4n, workspaceId: 10n, currencyCode: 'USD', isActive: true };

  assert.doesNotThrow(() => validateTransferAccounts(accA, accB, 10n));
  assert.throws(() => validateTransferAccounts(accA, accA, 10n), /different/);
  assert.throws(() => validateTransferAccounts(accA, foreignAcc, 10n), /same workspace/);
  assert.throws(() => validateTransferAccounts(accA, usdAcc, 10n), /Currency mismatch/);
});

test('computeInvoiceTotals calculates DECIMAL(19,4)-safe subtotal, tax, discount, and balance due', () => {
  const totals = computeInvoiceTotals(
    [
      { quantity: 2, unitPrice: 12500.25, taxRatePct: 18 },
      { quantity: 1, unitPrice: 5000, taxRatePct: 18 },
    ],
    1000,
    10000
  );

  assert.equal(totals.subtotal, 30000.5);
  assert.equal(totals.taxTotal, 5400.09);
  assert.equal(totals.totalAmount, 34400.59);
  assert.equal(totals.balanceDue, 24400.59);
  assert.equal(totals.lineTotals.length, 2);
});

test('computeAccountBalanceDelta returns positive for INCOME and negative for EXPENSE', () => {
  assert.equal(computeAccountBalanceDelta('INCOME', 1250.75), 1250.75);
  assert.equal(computeAccountBalanceDelta('EXPENSE', 1250.75), -1250.75);
});

test('computeTransactionEditAccountDeltas handles same-account amount edits, type flips, and cross-account moves', () => {
  // Same account expense increased from 500 -> 800 => delta -300
  const d1 = computeTransactionEditAccountDeltas(
    { accountId: 1n, type: 'EXPENSE', amount: 500 },
    { accountId: 1n, type: 'EXPENSE', amount: 800 }
  );
  assert.equal(d1.get(1n), -300);

  // Same account flipped EXPENSE 500 -> INCOME 500 => delta +1000
  const d2 = computeTransactionEditAccountDeltas(
    { accountId: 1n, type: 'EXPENSE', amount: 500 },
    { accountId: 1n, type: 'INCOME', amount: 500 }
  );
  assert.equal(d2.get(1n), 1000);

  // Moved EXPENSE 1200 from Account 1 to Account 2 with new amount 1500 => Acc 1 +1200, Acc 2 -1500
  const d3 = computeTransactionEditAccountDeltas(
    { accountId: 1n, type: 'EXPENSE', amount: 1200 },
    { accountId: 2n, type: 'EXPENSE', amount: 1500 }
  );
  assert.equal(d3.get(1n), 1200);
  assert.equal(d3.get(2n), -1500);
});

test('computePersonalNetWorth computes exact totals excluding archived accounts and separating credit cards', () => {
  const nw = computePersonalNetWorth({
    accounts: [
      { accountType: 'CHECKING', currentBalance: '50000.2500', isActive: true },
      { accountType: 'CASH', currentBalance: '10000.0000', isActive: true },
      { accountType: 'SAVINGS', currentBalance: '75000.0000', isActive: true },
      { accountType: 'CREDIT_CARD', currentBalance: '12000.5000', isActive: true },
      { accountType: 'CHECKING', currentBalance: '99999.0000', isActive: false }, // archived
    ],
    assets: [{ currentValue: '200000.0000' }],
    liabilities: [{ outstandingBalance: '80000.0000' }],
  });

  assert.equal(nw.bankBalance, 50000.25);
  assert.equal(nw.cashBalance, 10000);
  assert.equal(nw.savingsBalance, 75000);
  assert.equal(nw.totalAssets, 335000.25);
  assert.equal(nw.totalLiabilities, 92000.5);
  assert.equal(nw.netWorth, 242999.75);
});

test('computeBudgetUtilization flags overspending and near-limit accurately', () => {
  const ok = computeBudgetUtilization(10000, 4000, 80);
  assert.equal(ok.utilizationPct, 40);
  assert.equal(ok.isNearLimit, false);
  assert.equal(ok.isOverspent, false);
  assert.equal(ok.remainingAmount, 6000);

  const near = computeBudgetUtilization(10000, 8500, 80);
  assert.equal(near.utilizationPct, 85);
  assert.equal(near.isNearLimit, true);
  assert.equal(near.isOverspent, false);

  const over = computeBudgetUtilization(10000, 12500, 80);
  assert.equal(over.utilizationPct, 125);
  assert.equal(over.isOverspent, true);
  assert.equal(over.remainingAmount, -2500);
});

test('classifyBillStatus categorizes PAID, OVERDUE, DUE_SOON, and UPCOMING deterministically', () => {
  const now = new Date('2026-11-20T12:00:00.000Z');
  assert.equal(classifyBillStatus(new Date('2026-11-10'), new Date('2026-11-09'), 'PAID', now), 'PAID');
  assert.equal(classifyBillStatus(new Date('2026-11-18'), null, 'UPCOMING', now), 'OVERDUE');
  assert.equal(classifyBillStatus(new Date('2026-11-23'), null, 'UPCOMING', now), 'DUE_SOON');
  assert.equal(classifyBillStatus(new Date('2026-12-05'), null, 'UPCOMING', now), 'UPCOMING');
});

test('hashPassword and verifyPassword use salted Argon2id hashes reliably', async () => {
  const hash1 = await hashPassword('FinTrack#Secure2026');
  const hash2 = await hashPassword('FinTrack#Secure2026');

  assert.ok(hash1.startsWith('$argon2id$'), 'Expected Argon2id PHC hash string');
  assert.notEqual(hash1, hash2);
  assert.equal(await verifyPassword('FinTrack#Secure2026', hash1), true);
  assert.equal(await verifyPassword('WrongPassword', hash1), false);
  assert.equal(hashToken('sample-token').length, 64);
});

test('buildSessionCookie, buildClearSessionCookie, and parseCookies enforce hardened HTTP-only cookies', () => {
  const setCookie = buildSessionCookie('ft_secret_123', 3600);
  assert.ok(setCookie.includes(`${SESSION_COOKIE_NAME}=ft_secret_123`));
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('Secure'));
  assert.ok(setCookie.includes('SameSite=None'));
  assert.ok(setCookie.includes('Partitioned'));

  const parsed = parseCookies(`other=1; ${SESSION_COOKIE_NAME}=ft_secret_123`);
  assert.equal(parsed[SESSION_COOKIE_NAME], 'ft_secret_123');

  const clearCookie = buildClearSessionCookie();
  assert.ok(clearCookie.includes('Max-Age=0'));
  assert.ok(clearCookie.includes('HttpOnly'));
});

test('isSafeStorageUrl blocks XSS and traversal URLs while permitting https and /uploads/', () => {
  assert.equal(isSafeStorageUrl('https://storage.example.com/receipts/inv-1024.pdf'), true);
  assert.equal(isSafeStorageUrl('/uploads/2026/receipt-42.png'), true);
  assert.equal(isSafeStorageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeStorageUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeStorageUrl('/uploads/../../etc/passwd'), false);
});

test('parseBigIntId and serializeForJson safely handle BIGINT primary keys', () => {
  assert.equal(parseBigIntId('42'), 42n);
  assert.throws(() => parseBigIntId('0'), /Invalid/);
  assert.throws(() => parseBigIntId('-5'), /Invalid/);
  assert.throws(() => parseBigIntId('abc'), /Invalid/);

  const serialized = serializeForJson({
    id: 9007199254740993n,
    nested: [{ workspaceId: 7n }],
  }) as { id: string; nested: { workspaceId: string }[] };

  assert.equal(serialized.id, '9007199254740993');
  assert.equal(serialized.nested[0].workspaceId, '7');
});

test('classifyInvoiceStatus and computeInvoicePaymentTransition enforce payment-backed settlement & overpayment guards', () => {
  const now = new Date('2026-11-28T12:00:00.000Z');
  assert.equal(classifyInvoiceStatus('SENT', 10000, 0, new Date('2026-11-20'), now), 'OVERDUE');
  assert.equal(
    classifyInvoiceStatus('SENT', 10000, 4000, new Date('2026-12-15'), now),
    'PARTIALLY_PAID'
  );

  const partial = computeInvoicePaymentTransition(
    { status: 'SENT', totalAmount: 10000, amountPaid: 0 },
    3500.25
  );
  assert.equal(partial.nextPaid, 3500.25);
  assert.equal(partial.nextDue, 6499.75);
  assert.equal(partial.nextStatus, 'PARTIALLY_PAID');

  const settled = computeInvoicePaymentTransition(
    { status: 'PARTIALLY_PAID', totalAmount: 10000, amountPaid: 3500.25 },
    6499.75
  );
  assert.equal(settled.nextPaid, 10000);
  assert.equal(settled.nextDue, 0);
  assert.equal(settled.nextStatus, 'PAID');

  assert.throws(
    () =>
      computeInvoicePaymentTransition(
        { status: 'PARTIALLY_PAID', totalAmount: 10000, amountPaid: 3500.25 },
        7000
      ),
    /exceeds/i
  );

  assert.throws(
    () =>
      computeInvoicePaymentTransition(
        { status: 'PAID', totalAmount: 10000, amountPaid: 10000 },
        100
      ),
    /already fully paid/i
  );
});

test('computeBusinessProfitAndLoss calculates operating profit, adjustments, net profit, and definitions', () => {
  const report = computeBusinessProfitAndLoss(500000, 300000, {
    depreciation: 15000,
    taxProvision: 40000,
    otherIncome: 10000,
    otherExpense: 5000,
  });

  assert.equal(report.operatingProfit, 200000);
  assert.equal(report.adjustments.netAdjustments, -50000);
  assert.equal(report.netProfit, 150000);
  assert.equal(report.operatingMarginPct, 40);
  assert.equal(report.netMarginPct, 30);
  assert.ok(report.definitions.netProfit.includes('Revenue - Expenses + Net Adjustments'));
});

