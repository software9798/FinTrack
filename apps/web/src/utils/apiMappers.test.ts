import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeNetWorthSummary,
  computeSpendingBreakdown,
  parseMonetaryValue,
  parseOptionalMonetaryValue,
  roundMoney,
} from './financeCalculations';
import {
  mapApiAccount,
  mapApiBusinessAccount,
  mapApiBusinessPayment,
  mapApiCompanyInvoice,
  mapApiTransaction,
  mapPersonalDashboardPayload,
} from './apiMappers';

test('parseMonetaryValue parses canonical decimal strings, numbers, and defensive {s,e,d} Decimal objects accurately', () => {
  assert.equal(parseMonetaryValue('197750'), 197750);
  assert.equal(parseMonetaryValue('197750.0000'), 197750);
  assert.equal(parseMonetaryValue('-450.75'), -450.75);
  assert.equal(parseMonetaryValue('0.0001'), 0.0001);
  assert.equal(parseMonetaryValue('0'), 0);
  assert.equal(parseMonetaryValue(100000), 100000);
  assert.equal(parseMonetaryValue({ s: 1, e: 5, d: [100000] }), 100000);
  assert.equal(parseMonetaryValue({ s: 1, e: 5, d: [197750] }), 197750);
  assert.equal(parseMonetaryValue({ s: -1, e: 2, d: [450, 7500000] }), -450.75);
  assert.equal(parseMonetaryValue({ s: 1, e: -4, d: [1000] }), 0.0001);
  assert.equal(parseOptionalMonetaryValue(null, 80, 'alertThresholdPct'), 80);
  assert.equal(parseOptionalMonetaryValue(undefined, 0, 'openingBalance'), 0);
  assert.equal(parseOptionalMonetaryValue('', 0, 'openingBalance'), 0);
});

test('parseMonetaryValue throws explicit errors on malformed payloads instead of silently returning 0', () => {
  assert.throws(() => parseMonetaryValue('not-a-number', 'amount'), /Malformed monetary value/);
  assert.throws(() => parseMonetaryValue('', 'amount'), /Missing monetary value/);
  assert.throws(() => parseMonetaryValue(NaN, 'amount'), /Invalid monetary value/);
  assert.throws(() => parseMonetaryValue({ foo: 'bar' }, 'amount'), /Unsupported monetary payload/);
  assert.throws(
    () => parseOptionalMonetaryValue('corrupted-decimal', 0, 'limitAmount'),
    /Malformed monetary value/
  );
});

test('mapPersonalDashboardPayload hydrates string-serialized API responses including INVESTMENT accounts and receipts', () => {
  const dashboardPayload = {
    accounts: [
      {
        id: '1',
        name: 'Primary Wealth Account',
        institution: 'Test Bank',
        accountType: 'INVESTMENT',
        maskedNumber: '•••• 9001',
        openingBalance: '100000',
        currentBalance: '197750',
        currencyCode: 'INR',
        isActive: true,
      },
    ],
    categories: [
      { id: '1', name: 'Salary', kind: 'INCOME', colorHex: '#10B981', isSystem: true },
      { id: '2', name: 'Shopping', kind: 'EXPENSE', colorHex: '#A855F7', isSystem: true },
    ],
    budgets: [
      {
        id: '1',
        name: 'Shopping',
        periodStart: '2026-12-01T00:00:00.000Z',
        limitAmount: '5000',
        alertThresholdPct: 80,
        category: { name: 'Shopping' },
      },
    ],
    goals: [
      {
        id: '1',
        title: 'Emergency Reserve',
        targetAmount: '100000',
        currentAmount: '0',
        monthlyContribution: '5000',
        targetDate: '2027-06-01T00:00:00.000Z',
        category: 'emergency',
        featured: true,
        status: 'ACTIVE',
      },
    ],
    assets: [],
    liabilities: [],
    bills: [],
    recentTransactions: [
      {
        id: '1',
        accountId: '1',
        type: 'INCOME',
        amount: '100000',
        transactionDate: '2026-12-01T00:00:00.000Z',
        description: 'Monthly Payroll Credit',
        counterparty: 'Employer Corp',
        status: 'CLEARED',
        isInternalTransfer: false,
        category: { name: 'Salary' },
        account: { name: 'Primary Wealth Account' },
        attachments: [],
        receiptDocuments: [],
      },
      {
        id: '2',
        accountId: '1',
        type: 'EXPENSE',
        amount: '2250',
        transactionDate: '2026-12-10T00:00:00.000Z',
        description: 'Shopping Receipt',
        counterparty: 'Retail Store',
        status: 'CLEARED',
        isInternalTransfer: false,
        category: { name: 'Shopping' },
        account: { name: 'Primary Wealth Account' },
        attachments: [],
        receiptDocuments: [
          {
            id: '10',
            fileName: 'shopping-bill.pdf',
            mimeType: 'application/pdf',
            fileSizeBytes: 42000,
            storageUrl: '/api/v1/documents/10/download',
            createdAt: '2026-12-10T00:00:00.000Z',
          },
        ],
      },
    ],
  };

  const mapped = mapPersonalDashboardPayload(dashboardPayload);
  assert.equal(mapped.accounts.length, 1);
  assert.equal(mapped.accounts[0].accountType, 'investment');
  assert.equal(mapped.accounts[0].openingBalance, 100000);
  assert.equal(mapped.accounts[0].balance, 197750);

  assert.equal(mapped.recentTransactions.length, 2);
  assert.equal(mapped.recentTransactions[0].amount, 100000);
  assert.equal(mapped.recentTransactions[1].amount, 2250);
  assert.equal(mapped.recentTransactions[1].attachments?.length, 1);

  assert.equal(mapped.budgets[0].monthlyLimit, 5000);
  assert.equal(mapped.goals[0].targetAmount, 100000);
  assert.equal(mapped.goals[0].monthlyContribution, 5000);

  const nw = computeNetWorthSummary(mapped.accounts, mapped.assetsLiabilities);
  assert.equal(nw.investmentBalance, 197750);
  assert.equal(nw.totalAssets, 197750);
  assert.equal(nw.netWorth, 197750);

  const { totalExpenses } = computeSpendingBreakdown(mapped.recentTransactions, mapped.categories);
  const totalIncome = roundMoney(
    mapped.recentTransactions
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + t.amount, 0)
  );
  assert.equal(totalIncome, 100000);
  assert.equal(totalExpenses, 2250);
  assert.equal(roundMoney(totalIncome - totalExpenses), 97750);
});

test('mapPersonalDashboardPayload also parses defensive unserialized {s,e,d} objects accurately', () => {
  const acc = mapApiAccount({
    id: '2',
    name: 'Legacy Fallback Account',
    institution: 'Bank',
    accountType: 'CHECKING',
    openingBalance: { s: 1, e: 5, d: [100000] },
    currentBalance: { s: 1, e: 5, d: [197750] },
    currencyCode: 'INR',
  });
  assert.equal(acc.openingBalance, 100000);
  assert.equal(acc.balance, 197750);

  const tx = mapApiTransaction({
    id: '9',
    accountId: '2',
    type: 'EXPENSE',
    amount: { s: 1, e: 3, d: [2250] },
    transactionDate: '2026-12-10T00:00:00.000Z',
    description: 'Receipt',
    status: 'CLEARED',
  });
  assert.equal(tx.amount, 2250);
});

test('Business API mappers preserve decimal accuracy across invoices, payments, and accounts', () => {
  const bizAcc = mapApiBusinessAccount(
    {
      id: '3',
      name: 'Operating Account',
      institution: 'Corporate Bank',
      accountType: 'BUSINESS_CURRENT',
      openingBalance: '250000.5000',
      currentBalance: '500000.7500',
    },
    '60001'
  );
  assert.equal(bizAcc.openingBalance, 250000.5);
  assert.equal(bizAcc.balance, 500000.75);

  const inv = mapApiCompanyInvoice(
    {
      id: '15',
      invoiceNumber: 'INV-2026-001',
      issueDate: '2026-12-01T00:00:00.000Z',
      dueDate: '2026-12-31T00:00:00.000Z',
      subtotal: '10000.0000',
      discountTotal: '0',
      taxTotal: '1800.0000',
      totalAmount: '11800.0000',
      amountPaid: '11800.0000',
      balanceDue: '0',
      status: 'PAID',
      items: [
        {
          id: '101',
          description: 'Advisory Retainer',
          quantity: '2',
          unitPrice: '5000',
          taxRatePct: '18',
          lineTotal: '11800',
        },
      ],
    },
    '60001'
  );
  assert.equal(inv.subtotal, 10000);
  assert.equal(inv.taxTotal, 1800);
  assert.equal(inv.amount, 11800);
  assert.equal(inv.amountPaid, 11800);
  assert.equal(inv.balanceDue, 0);
  assert.equal(inv.items[0].lineTotal, 11800);

  const pay = mapApiBusinessPayment(
    {
      id: '20',
      direction: 'INBOUND',
      amount: '11800.0000',
      paymentDate: '2026-12-05T00:00:00.000Z',
      paymentMethod: 'BANK_TRANSFER',
    },
    '60001'
  );
  assert.equal(pay.amount, 11800);
});
