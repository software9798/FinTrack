import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateWorkspaceConsistency,
  type ReconciliationAccountInput,
  type ReconciliationDocumentInput,
  type ReconciliationTransactionInput,
  type ReconciliationTransferInput,
} from './reconciliationService';

interface TestSnapshot {
  workspaceId: string;
  workspaceName: string;
  workspaceType: string;
  accounts: ReconciliationAccountInput[];
  transactions: ReconciliationTransactionInput[];
  transfers: ReconciliationTransferInput[];
  documents: ReconciliationDocumentInput[];
}

function buildBaseSnapshot(overrides?: Partial<TestSnapshot>): TestSnapshot {
  return {
    workspaceId: '10',
    workspaceName: 'Personal Finance',
    workspaceType: 'PERSONAL',
    accounts: [
      {
        id: '100',
        name: 'HDFC Savings',
        accountType: 'SAVINGS',
        currencyCode: 'INR',
        openingBalance: 10000,
        currentBalance: 13549.25,
        isActive: true,
      },
      {
        id: '101',
        name: 'Cash Wallet',
        accountType: 'CASH',
        currencyCode: 'INR',
        openingBalance: 500,
        currentBalance: 1490,
        isActive: true,
      },
    ],
    transactions: [
      {
        id: '200',
        accountId: '100',
        type: 'INCOME',
        amount: 5000,
        status: 'CLEARED',
        isInternalTransfer: false,
        transactionDate: '2026-12-01T00:00:00.000Z',
      },
      {
        id: '201',
        accountId: '100',
        type: 'EXPENSE',
        amount: 450.75,
        status: 'CLEARED',
        isInternalTransfer: false,
        transactionDate: '2026-12-05T00:00:00.000Z',
      },
      {
        // Voided transaction must be excluded from expected balance
        id: '202',
        accountId: '100',
        type: 'EXPENSE',
        amount: 9999,
        status: 'VOID',
        isInternalTransfer: false,
        transactionDate: '2026-12-06T00:00:00.000Z',
      },
      {
        // Internal transfer ledger legs must be excluded so transfers aren't double-counted
        id: '203',
        accountId: '100',
        type: 'TRANSFER',
        amount: 1000,
        status: 'CLEARED',
        isInternalTransfer: true,
        transactionDate: '2026-12-07T00:00:00.000Z',
      },
    ],
    transfers: [
      {
        id: '300',
        fromAccountId: '100',
        toAccountId: '101',
        amount: 1000,
        feeAmount: 0,
      },
      {
        id: '301',
        fromAccountId: '101',
        toAccountId: '100',
        amount: 0,
        feeAmount: 10,
      },
    ],
    documents: [
      {
        id: '400',
        fileName: 'shopping_bill.pdf',
        ocrStatus: 'CONFIRMED',
        extractedAmount: 450.75,
        transactionId: '201',
        confirmedAt: '2026-12-10T10:00:00.000Z',
        isArchived: false,
      },
      {
        id: '401',
        fileName: 'unconfirmed_draft.pdf',
        ocrStatus: 'REVIEW_REQUIRED',
        extractedAmount: 120,
        transactionId: null,
        confirmedAt: null,
        isArchived: false,
      },
    ],
    ...overrides,
  };
}

test('evaluateWorkspaceConsistency reports zero drift for balanced income, expenses, voided rows, transfers, fees, and confirmed receipts', () => {
  const report = evaluateWorkspaceConsistency(buildBaseSnapshot());
  assert.equal(report.readOnly, true);
  assert.equal(report.isConsistent, true);
  assert.equal(report.summary.accountsWithDrift, 0);
  assert.equal(report.summary.totalAbsoluteDrift, 0);
  assert.equal(report.summary.documentIssuesCount, 0);
  assert.equal(report.summary.transactionLinkIssuesCount, 0);
  assert.equal(report.accountChecks[0].expectedBalance, 13549.25);
  assert.equal(report.accountChecks[0].isConsistent, true);
  assert.equal(report.accountChecks[1].expectedBalance, 1490);
  assert.equal(report.accountChecks[1].isConsistent, true);
});

test('evaluateWorkspaceConsistency detects account balance drift without mutating input data', () => {
  const snapshot = buildBaseSnapshot({
    accounts: [
      {
        id: '100',
        name: 'HDFC Savings',
        accountType: 'SAVINGS',
        currencyCode: 'INR',
        openingBalance: 10000,
        currentBalance: 12000, // Drifted by -1549.25 from expected 13549.25
        isActive: true,
      },
      {
        id: '101',
        name: 'Cash Wallet',
        accountType: 'CASH',
        currencyCode: 'INR',
        openingBalance: 500,
        currentBalance: 1490,
        isActive: true,
      },
    ],
  });

  const report = evaluateWorkspaceConsistency(snapshot);
  assert.equal(report.isConsistent, false);
  assert.equal(report.summary.accountsWithDrift, 1);
  assert.equal(report.summary.totalAbsoluteDrift, 1549.25);
  assert.equal(report.accountChecks[0].isConsistent, false);
  assert.equal(report.accountChecks[0].expectedBalance, 13549.25);
  assert.equal(report.accountChecks[0].driftAmount, -1549.25);
  assert.ok(report.recommendedManualSteps.length >= 1);
  // Ensure read-only: input snapshot was never mutated
  assert.equal(snapshot.accounts[0].currentBalance, 12000);
});

test('evaluateWorkspaceConsistency flags confirmed receipts missing a transaction, referencing void/missing transactions, or having amount mismatches', () => {
  const report = evaluateWorkspaceConsistency(
    buildBaseSnapshot({
      documents: [
        {
          id: '410',
          fileName: 'missing_tx.pdf',
          ocrStatus: 'CONFIRMED',
          extractedAmount: 350,
          transactionId: null,
          confirmedAt: '2026-12-10T10:00:00.000Z',
          isArchived: false,
        },
        {
          id: '411',
          fileName: 'broken_fk.pdf',
          ocrStatus: 'CONFIRMED',
          extractedAmount: 500,
          transactionId: '999999',
          confirmedAt: '2026-12-10T10:00:00.000Z',
          isArchived: false,
        },
        {
          id: '412',
          fileName: 'voided_tx.pdf',
          ocrStatus: 'CONFIRMED',
          extractedAmount: 9999,
          transactionId: '202',
          confirmedAt: '2026-12-10T10:00:00.000Z',
          isArchived: false,
        },
        {
          id: '413',
          fileName: 'amount_mismatch.pdf',
          ocrStatus: 'CONFIRMED',
          extractedAmount: 600,
          transactionId: '201', // actual transaction amount is 450.75
          confirmedAt: '2026-12-10T10:00:00.000Z',
          isArchived: false,
        },
      ],
    })
  );

  assert.equal(report.isConsistent, false);
  assert.equal(report.summary.confirmedDocumentsChecked, 4);
  assert.equal(report.summary.documentIssuesCount, 4);
  assert.ok(report.documentIssues.some((i) => i.issueCode === 'CONFIRMED_MISSING_TRANSACTION'));
  assert.ok(report.documentIssues.some((i) => i.issueCode === 'CONFIRMED_BROKEN_TRANSACTION_REF'));
  assert.ok(report.documentIssues.some((i) => i.issueCode === 'CONFIRMED_LINKED_TO_VOID_TRANSACTION'));
  assert.ok(report.documentIssues.some((i) => i.issueCode === 'CONFIRMED_AMOUNT_MISMATCH'));
});

test('evaluateWorkspaceConsistency flags orphaned transactions referencing unknown accounts and preserves DECIMAL(19,4) accuracy', () => {
  const report = evaluateWorkspaceConsistency({
    workspaceId: '22',
    workspaceName: 'Precision Check',
    workspaceType: 'PERSONAL',
    accounts: [
      {
        id: '1',
        name: 'Primary',
        accountType: 'CHECKING',
        currencyCode: 'INR',
        openingBalance: 1000.1234,
        currentBalance: 876.6667, // 1000.1234 - 123.4567 = 876.6667
        isActive: true,
      },
    ],
    transactions: [
      {
        id: '10',
        accountId: '1',
        type: 'EXPENSE',
        amount: 123.4567,
        status: 'CLEARED',
        isInternalTransfer: false,
        transactionDate: '2026-12-10T00:00:00.000Z',
      },
      {
        id: '11',
        accountId: '999',
        type: 'EXPENSE',
        amount: 50,
        status: 'CLEARED',
        isInternalTransfer: false,
        transactionDate: '2026-12-10T00:00:00.000Z',
      },
    ],
    transfers: [],
    documents: [],
  });

  assert.equal(report.accountChecks[0].isConsistent, true);
  assert.equal(report.accountChecks[0].expectedBalance, 876.6667);
  assert.equal(report.summary.transactionLinkIssuesCount, 1);
  assert.equal(report.isConsistent, false);
  assert.equal(report.transactionLinkIssues[0].issueCode, 'MISSING_ACCOUNT_REFERENCE');
});
