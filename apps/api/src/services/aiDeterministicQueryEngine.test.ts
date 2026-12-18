import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatDatabaseFallbackReply,
  runDeterministicFinancialQuery,
} from './aiDeterministicQueryEngine';
import type { BusinessWorkspaceContext, PersonalWorkspaceContext } from './aiFinanceTools';

const REF_DATE = new Date('2026-12-18T12:00:00.000Z');

const samplePersonalCtx: PersonalWorkspaceContext = {
  scope: 'personal',
  workspaceId: '1',
  workspaceName: 'Aarav Personal',
  currency: 'INR',
  accounts: [
    { id: 'acc-1', name: 'HDFC Savings', accountType: 'SAVINGS', balance: 150000 },
    { id: 'acc-2', name: 'ICICI Checking', accountType: 'CHECKING', balance: 50000 },
  ],
  transactions: [
    {
      id: 'tx-1',
      date: '2026-12-05',
      amount: 100000,
      type: 'income',
      category: 'Salary',
      merchant: 'Acme Corp',
      description: 'Monthly salary',
      isInternalTransfer: false,
    },
    {
      id: 'tx-2',
      date: '2026-12-10',
      amount: 18000,
      type: 'expense',
      category: 'Rent',
      merchant: 'Landlord',
      description: 'December rent',
      isInternalTransfer: false,
    },
    {
      id: 'tx-3',
      date: '2026-12-12',
      amount: 6000,
      type: 'expense',
      category: 'Food',
      merchant: 'FreshMart',
      description: 'Groceries',
      isInternalTransfer: false,
    },
    {
      id: 'tx-4',
      date: '2026-11-15',
      amount: 16000,
      type: 'expense',
      category: 'Rent',
      merchant: 'Landlord',
      description: 'November rent',
      isInternalTransfer: false,
    },
    {
      id: 'tx-5',
      date: '2026-11-20',
      amount: 4000,
      type: 'expense',
      category: 'Food',
      merchant: 'FreshMart',
      description: 'Groceries',
      isInternalTransfer: false,
    },
    {
      id: 'tx-xfer',
      date: '2026-12-14',
      amount: 25000,
      type: 'transfer',
      category: 'Transfer',
      merchant: 'Self',
      description: 'Internal transfer',
      isInternalTransfer: true,
    },
  ],
  budgets: [],
  goals: [
    {
      id: 'g-1',
      title: 'Emergency Fund',
      targetAmount: 300000,
      currentAmount: 120000,
      monthlyContribution: 10000,
      deadline: '2027-12-31',
    },
  ],
  assets: [{ name: 'Index Mutual Fund', value: 400000, category: 'MUTUAL_FUND' }],
  liabilities: [{ name: 'Car Loan', balance: 100000, category: 'AUTO_LOAN' }],
  upcomingBills: [
    { id: 'b-1', title: 'Electricity Bill', amount: 3200, dueDate: '2026-12-25', status: 'pending' },
    { id: 'b-2', title: 'Internet Bill', amount: 999, dueDate: '2026-12-20', status: 'paid' },
  ],
};

const sampleBusinessCtx: BusinessWorkspaceContext = {
  scope: 'business',
  workspaceId: '60001',
  workspaceName: 'Alpha Tech',
  legalName: 'Alpha Tech Pvt Ltd',
  currency: 'INR',
  gstin: '29AABCA1234F1Z5',
  accounts: [{ id: 'ba-1', name: 'Corporate Current', accountType: 'CHECKING', balance: 850000 }],
  transactions: [
    {
      id: 'btx-1',
      date: '2026-12-03',
      amount: 500000,
      type: 'income',
      category: 'SaaS Revenue',
      merchant: 'Enterprise Co',
      description: 'Annual retainer',
      isInternalTransfer: false,
    },
    {
      id: 'btx-2',
      date: '2026-12-08',
      amount: 120000,
      type: 'expense',
      category: 'Cloud Hosting',
      merchant: 'CloudProvider',
      description: 'Infra bill',
      isInternalTransfer: false,
    },
    {
      id: 'btx-3',
      date: '2026-11-08',
      amount: 80000,
      type: 'expense',
      category: 'Cloud Hosting',
      merchant: 'CloudProvider',
      description: 'Infra bill',
      isInternalTransfer: false,
    },
  ],
  invoices: [
    {
      id: 'inv-1',
      invoiceNumber: 'INV-ALPHA-101',
      customerName: 'Global Client Ltd',
      issueDate: '2026-10-01',
      dueDate: '2026-10-31',
      totalAmount: 275000,
      paidAmount: 0,
      balanceDue: 275000,
      status: 'OVERDUE',
    },
  ],
  vendorBills: [
    { id: 'vb-1', title: 'Office Lease', amount: 65000, dueDate: '2026-12-28', status: 'pending' },
  ],
  budgets: [],
};

test('Personal deterministic engine answers all 7 core questions with exact verified math', () => {
  const spent = runDeterministicFinancialQuery(samplePersonalCtx, 'How much did I spend this month?', REF_DATE);
  assert.ok(spent);
  assert.equal(spent.intent, 'monthly_spending');
  assert.ok(spent.reply.includes('24,000'), `Expected 24,000 (excluding internal transfer): ${spent.reply}`);
  assert.ok(!spent.reply.includes('25,000'));

  const cats = runDeterministicFinancialQuery(samplePersonalCtx, 'What are my highest expense categories?', REF_DATE);
  assert.ok(cats);
  assert.equal(cats.intent, 'top_categories');
  assert.ok(cats.reply.includes('Rent'));
  assert.ok(cats.reply.includes('Food'));

  const compare = runDeterministicFinancialQuery(samplePersonalCtx, 'Compare my expenses with last month.', REF_DATE);
  assert.ok(compare);
  assert.equal(compare.intent, 'expense_comparison');
  assert.ok(compare.reply.includes('24,000'));
  assert.ok(compare.reply.includes('20,000'));
  assert.ok(compare.reply.includes('20%'));

  const position = runDeterministicFinancialQuery(samplePersonalCtx, 'Summarize my financial position.', REF_DATE);
  assert.ok(position);
  assert.equal(position.intent, 'financial_position');
  assert.ok(position.reply.includes('5,00,000'), `Expected net worth 5,00,000: ${position.reply}`);

  const upcoming = runDeterministicFinancialQuery(samplePersonalCtx, 'Show my upcoming payments.', REF_DATE);
  assert.ok(upcoming);
  assert.equal(upcoming.intent, 'upcoming_payments');
  assert.ok(upcoming.reply.includes('Electricity Bill'));
  assert.ok(!upcoming.reply.includes('Internet Bill'), 'Paid bill must not appear in upcoming unpaid payments');

  const budget = runDeterministicFinancialQuery(samplePersonalCtx, 'Suggest a monthly budget.', REF_DATE);
  assert.ok(budget);
  assert.equal(budget.intent, 'budget_suggestion');
  assert.ok(budget.reply.includes('50,000'));
  assert.ok(budget.proposedAction?.requiresConfirmation === true);

  const savings = runDeterministicFinancialQuery(samplePersonalCtx, 'How can I improve my savings?', REF_DATE);
  assert.ok(savings);
  assert.equal(savings.intent, 'savings_improvement');
  assert.ok(savings.reply.includes('76,000'));
  assert.ok(savings.reply.includes('76%'));
});

test('Business deterministic engine computes strictly isolated CFO metrics', () => {
  const pnl = runDeterministicFinancialQuery(sampleBusinessCtx, 'What is my business profit this month?', REF_DATE);
  assert.ok(pnl);
  assert.equal(pnl.intent, 'business_pnl');
  assert.ok(pnl.reply.includes('5,00,000'));
  assert.ok(pnl.reply.includes('1,20,000'));
  assert.ok(pnl.reply.includes('3,80,000'));
  assert.ok(!pnl.reply.includes('FreshMart'));

  const changes = runDeterministicFinancialQuery(sampleBusinessCtx, 'Which expense category increased?', REF_DATE);
  assert.ok(changes);
  assert.equal(changes.intent, 'business_expense_changes');
  assert.ok(changes.reply.includes('Cloud Hosting'));
  assert.ok(changes.reply.includes('+₹40,000'));

  const receivables = runDeterministicFinancialQuery(sampleBusinessCtx, 'Which invoices are overdue?', REF_DATE);
  assert.ok(receivables);
  assert.equal(receivables.intent, 'business_receivables');
  assert.ok(receivables.reply.includes('INV-ALPHA-101'));
  assert.ok(receivables.reply.includes('2,75,000'));

  const payables = runDeterministicFinancialQuery(sampleBusinessCtx, 'Show upcoming vendor bills.', REF_DATE);
  assert.ok(payables);
  assert.equal(payables.intent, 'business_upcoming_payables');
  assert.ok(payables.reply.includes('Office Lease'));
});

test('Deterministic engine returns null for advanced/unsupported prompts and formats honest fallback disclosure', () => {
  assert.equal(
    runDeterministicFinancialQuery(
      samplePersonalCtx,
      'Should I invest in index funds vs gold over the next decade?',
      REF_DATE
    ),
    null
  );
  assert.equal(
    runDeterministicFinancialQuery(
      sampleBusinessCtx,
      'Draft a board memo analyzing macro interest rate risk on our Series A valuation.',
      REF_DATE
    ),
    null
  );

  const match = runDeterministicFinancialQuery(samplePersonalCtx, 'How much did I spend this month?', REF_DATE);
  assert.ok(match);
  const formatted = formatDatabaseFallbackReply(match);
  assert.match(formatted, /not AI-generated/i);
  assert.match(formatted, /FinTrack ledger records/i);
});

test('Deterministic engine handles empty workspace data honestly without fabricating numbers', () => {
  const emptyPersonal: PersonalWorkspaceContext = {
    ...samplePersonalCtx,
    accounts: [],
    transactions: [],
    assets: [],
    liabilities: [],
    upcomingBills: [],
    goals: [],
  };
  const spent = runDeterministicFinancialQuery(emptyPersonal, 'How much did I spend this month?', REF_DATE);
  assert.ok(spent);
  assert.ok(spent.reply.includes('₹0'));
  assert.match(spent.reply, /No categorized expenses/i);
});
