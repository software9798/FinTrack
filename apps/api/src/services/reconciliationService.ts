import { getPrismaClient } from '../config/database';
import { NotFoundError } from '../utils/appError';
import { roundMoney4, toMoneyNumber } from '../utils/ledgerMath';

export interface ReconciliationAccountInput {
  id: string;
  name: string;
  accountType: string;
  currencyCode: string;
  openingBalance: number | string;
  currentBalance: number | string;
  isActive: boolean;
}

export interface ReconciliationTransactionInput {
  id: string;
  accountId: string;
  type: 'INCOME' | 'EXPENSE' | 'TRANSFER';
  amount: number | string;
  status: 'PENDING' | 'CLEARED' | 'RECONCILED' | 'VOID';
  isInternalTransfer: boolean;
  transactionDate: string;
}

export interface ReconciliationTransferInput {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number | string;
  feeAmount: number | string;
}

export interface ReconciliationDocumentInput {
  id: string;
  fileName: string;
  ocrStatus: string;
  transactionId: string | null;
  extractedAmount: number | string | null;
  confirmedAt: string | null;
  isArchived: boolean;
}

export interface AccountBalanceCheck {
  accountId: string;
  accountName: string;
  accountType: string;
  currencyCode: string;
  isActive: boolean;
  openingBalance: number;
  computedIncome: number;
  computedExpenses: number;
  computedTransferIn: number;
  computedTransferOut: number;
  expectedBalance: number;
  storedCurrentBalance: number;
  driftAmount: number;
  isConsistent: boolean;
  activeTransactionCount: number;
}

export interface DocumentConsistencyIssue {
  documentId: string;
  fileName: string;
  issueCode:
    | 'CONFIRMED_MISSING_TRANSACTION'
    | 'CONFIRMED_BROKEN_TRANSACTION_REF'
    | 'CONFIRMED_LINKED_TO_VOID_TRANSACTION'
    | 'CONFIRMED_AMOUNT_MISMATCH';
  transactionId: string | null;
  extractedAmount: number | null;
  linkedTransactionAmount: number | null;
  confirmedAt: string | null;
}

export interface TransactionLinkIssue {
  transactionId: string;
  accountId: string;
  issueCode: 'MISSING_ACCOUNT_REFERENCE';
}

export interface WorkspaceReconciliationReport {
  workspaceId: string;
  workspaceName: string;
  workspaceType: string;
  auditedAt: string;
  readOnly: true;
  isConsistent: boolean;
  driftTolerance: number;
  summary: {
    accountsChecked: number;
    accountsWithDrift: number;
    totalAbsoluteDrift: number;
    activeTransactionsChecked: number;
    confirmedDocumentsChecked: number;
    documentIssuesCount: number;
    transactionLinkIssuesCount: number;
  };
  accountChecks: AccountBalanceCheck[];
  documentIssues: DocumentConsistencyIssue[];
  transactionLinkIssues: TransactionLinkIssue[];
  recommendedManualSteps: string[];
}

const DRIFT_TOLERANCE = 0.005;

/**
 * Pure, read-only financial consistency evaluator.
 * Verifies:
 *   1. Every account's stored currentBalance matches:
 *      openingBalance + active non-transfer INCOME - active non-transfer EXPENSE
 *      + internal transfers IN - internal transfers OUT (including fees).
 *   2. Every CONFIRMED receipt document links to an active (non-VOID) persisted
 *      transaction with matching amount.
 *   3. Every active transaction references a valid account in the workspace.
 */
export function evaluateWorkspaceConsistency(input: {
  workspaceId: string;
  workspaceName: string;
  workspaceType: string;
  accounts: ReconciliationAccountInput[];
  transactions: ReconciliationTransactionInput[];
  transfers: ReconciliationTransferInput[];
  documents: ReconciliationDocumentInput[];
  auditedAt?: string;
}): WorkspaceReconciliationReport {
  const accountIdSet = new Set(input.accounts.map((a) => a.id));
  const txById = new Map(input.transactions.map((t) => [t.id, t]));

  const incomeByAccount = new Map<string, number>();
  const expenseByAccount = new Map<string, number>();
  const txCountByAccount = new Map<string, number>();
  const transferInByAccount = new Map<string, number>();
  const transferOutByAccount = new Map<string, number>();

  const transactionLinkIssues: TransactionLinkIssue[] = [];
  let activeTransactionsChecked = 0;

  for (const tx of input.transactions) {
    if (tx.status === 'VOID') continue;
    activeTransactionsChecked += 1;

    if (!accountIdSet.has(tx.accountId)) {
      transactionLinkIssues.push({
        transactionId: tx.id,
        accountId: tx.accountId,
        issueCode: 'MISSING_ACCOUNT_REFERENCE',
      });
      continue;
    }

    if (tx.isInternalTransfer || tx.type === 'TRANSFER') {
      continue;
    }

    const amt = roundMoney4(toMoneyNumber(tx.amount));
    txCountByAccount.set(tx.accountId, (txCountByAccount.get(tx.accountId) ?? 0) + 1);
    if (tx.type === 'INCOME') {
      incomeByAccount.set(
        tx.accountId,
        roundMoney4((incomeByAccount.get(tx.accountId) ?? 0) + amt)
      );
    } else if (tx.type === 'EXPENSE') {
      expenseByAccount.set(
        tx.accountId,
        roundMoney4((expenseByAccount.get(tx.accountId) ?? 0) + amt)
      );
    }
  }

  for (const tr of input.transfers) {
    const amount = roundMoney4(toMoneyNumber(tr.amount));
    const fee = roundMoney4(toMoneyNumber(tr.feeAmount));
    const totalOut = roundMoney4(amount + fee);
    transferOutByAccount.set(
      tr.fromAccountId,
      roundMoney4((transferOutByAccount.get(tr.fromAccountId) ?? 0) + totalOut)
    );
    transferInByAccount.set(
      tr.toAccountId,
      roundMoney4((transferInByAccount.get(tr.toAccountId) ?? 0) + amount)
    );
  }

  const accountChecks: AccountBalanceCheck[] = input.accounts.map((acc) => {
    const opening = roundMoney4(toMoneyNumber(acc.openingBalance));
    const stored = roundMoney4(toMoneyNumber(acc.currentBalance));
    const computedIncome = incomeByAccount.get(acc.id) ?? 0;
    const computedExpenses = expenseByAccount.get(acc.id) ?? 0;
    const computedTransferIn = transferInByAccount.get(acc.id) ?? 0;
    const computedTransferOut = transferOutByAccount.get(acc.id) ?? 0;
    const expectedBalance = roundMoney4(
      opening + computedIncome - computedExpenses + computedTransferIn - computedTransferOut
    );
    const driftAmount = roundMoney4(stored - expectedBalance);
    const isConsistent = Math.abs(driftAmount) <= DRIFT_TOLERANCE;

    return {
      accountId: acc.id,
      accountName: acc.name,
      accountType: acc.accountType,
      currencyCode: acc.currencyCode,
      isActive: acc.isActive,
      openingBalance: opening,
      computedIncome,
      computedExpenses,
      computedTransferIn,
      computedTransferOut,
      expectedBalance,
      storedCurrentBalance: stored,
      driftAmount,
      isConsistent,
      activeTransactionCount: txCountByAccount.get(acc.id) ?? 0,
    };
  });

  const documentIssues: DocumentConsistencyIssue[] = [];
  let confirmedDocumentsChecked = 0;

  for (const doc of input.documents) {
    if (doc.ocrStatus !== 'CONFIRMED') continue;
    confirmedDocumentsChecked += 1;

    const extractedAmount =
      doc.extractedAmount !== null ? roundMoney4(toMoneyNumber(doc.extractedAmount)) : null;

    if (!doc.transactionId) {
      documentIssues.push({
        documentId: doc.id,
        fileName: doc.fileName,
        issueCode: 'CONFIRMED_MISSING_TRANSACTION',
        transactionId: null,
        extractedAmount,
        linkedTransactionAmount: null,
        confirmedAt: doc.confirmedAt,
      });
      continue;
    }

    const linkedTx = txById.get(doc.transactionId);
    if (!linkedTx) {
      documentIssues.push({
        documentId: doc.id,
        fileName: doc.fileName,
        issueCode: 'CONFIRMED_BROKEN_TRANSACTION_REF',
        transactionId: doc.transactionId,
        extractedAmount,
        linkedTransactionAmount: null,
        confirmedAt: doc.confirmedAt,
      });
      continue;
    }

    const linkedAmount = roundMoney4(toMoneyNumber(linkedTx.amount));
    if (linkedTx.status === 'VOID') {
      documentIssues.push({
        documentId: doc.id,
        fileName: doc.fileName,
        issueCode: 'CONFIRMED_LINKED_TO_VOID_TRANSACTION',
        transactionId: doc.transactionId,
        extractedAmount,
        linkedTransactionAmount: linkedAmount,
        confirmedAt: doc.confirmedAt,
      });
      continue;
    }

    if (extractedAmount !== null && Math.abs(extractedAmount - linkedAmount) > DRIFT_TOLERANCE) {
      documentIssues.push({
        documentId: doc.id,
        fileName: doc.fileName,
        issueCode: 'CONFIRMED_AMOUNT_MISMATCH',
        transactionId: doc.transactionId,
        extractedAmount,
        linkedTransactionAmount: linkedAmount,
        confirmedAt: doc.confirmedAt,
      });
    }
  }

  const driftedAccounts = accountChecks.filter((a) => !a.isConsistent);
  const totalAbsoluteDrift = roundMoney4(
    driftedAccounts.reduce((sum, a) => sum + Math.abs(a.driftAmount), 0)
  );
  const isConsistent =
    driftedAccounts.length === 0 &&
    documentIssues.length === 0 &&
    transactionLinkIssues.length === 0;

  const recommendedManualSteps: string[] = [];
  if (driftedAccounts.length > 0) {
    recommendedManualSteps.push(
      `Review ${driftedAccounts.length} account(s) with balance drift against bank statements and missing receipts before posting an explicit manual adjustment transaction. Do not overwrite historical rows in place.`
    );
  }
  if (documentIssues.some((i) => i.issueCode === 'CONFIRMED_MISSING_TRANSACTION')) {
    recommendedManualSteps.push(
      'Inspect confirmed receipt documents that lack a linked transactionId; verify whether the user should re-record the expense or reset the receipt to REVIEW_REQUIRED for atomic confirmation.'
    );
  }
  if (documentIssues.some((i) => i.issueCode === 'CONFIRMED_LINKED_TO_VOID_TRANSACTION')) {
    recommendedManualSteps.push(
      'Review confirmed receipt documents linked to VOID transactions and archive or re-link them manually if needed.'
    );
  }
  if (documentIssues.some((i) => i.issueCode === 'CONFIRMED_AMOUNT_MISMATCH')) {
    recommendedManualSteps.push(
      'Compare confirmed receipt extractedAmount vs linked transaction amount and reconcile any manual post-confirmation edits.'
    );
  }
  if (isConsistent) {
    recommendedManualSteps.push(
      'All account balances, persisted ledger transactions, and confirmed receipt linkages are strictly consistent. No repair action required.'
    );
  }

  return {
    workspaceId: input.workspaceId,
    workspaceName: input.workspaceName,
    workspaceType: input.workspaceType,
    auditedAt: input.auditedAt ?? new Date().toISOString(),
    readOnly: true,
    isConsistent,
    driftTolerance: DRIFT_TOLERANCE,
    summary: {
      accountsChecked: accountChecks.length,
      accountsWithDrift: driftedAccounts.length,
      totalAbsoluteDrift,
      activeTransactionsChecked,
      confirmedDocumentsChecked,
      documentIssuesCount: documentIssues.length,
      transactionLinkIssuesCount: transactionLinkIssues.length,
    },
    accountChecks,
    documentIssues,
    transactionLinkIssues,
    recommendedManualSteps,
  };
}

/**
 * Strictly read-only database reconciliation audit for a single authorized workspace.
 * Never mutates accounts, transactions, transfers, or documents.
 */
export async function auditWorkspaceConsistency(
  workspaceId: bigint
): Promise<WorkspaceReconciliationReport> {
  const prisma = getPrismaClient();

  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, name: true, type: true },
  });
  if (!workspace) {
    throw new NotFoundError('Workspace not found for reconciliation audit.');
  }

  const [accounts, transactions, transfers, documents] = await Promise.all([
    prisma.account.findMany({
      where: { workspaceId },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    }),
    prisma.transaction.findMany({
      where: { workspaceId },
      select: {
        id: true,
        accountId: true,
        type: true,
        amount: true,
        status: true,
        isInternalTransfer: true,
        transactionDate: true,
      },
    }),
    prisma.transfer.findMany({
      where: { workspaceId },
      select: {
        id: true,
        fromAccountId: true,
        toAccountId: true,
        amount: true,
        feeAmount: true,
      },
    }),
    prisma.receiptDocument.findMany({
      where: { workspaceId },
      select: {
        id: true,
        fileName: true,
        ocrStatus: true,
        transactionId: true,
        extractedAmount: true,
        confirmedAt: true,
        isArchived: true,
      },
    }),
  ]);

  return evaluateWorkspaceConsistency({
    workspaceId: workspace.id.toString(),
    workspaceName: workspace.name,
    workspaceType: workspace.type,
    accounts: accounts.map((a) => ({
      id: a.id.toString(),
      name: a.name,
      accountType: a.accountType,
      currencyCode: a.currencyCode,
      openingBalance: a.openingBalance.toString(),
      currentBalance: a.currentBalance.toString(),
      isActive: a.isActive,
    })),
    transactions: transactions.map((t) => ({
      id: t.id.toString(),
      accountId: t.accountId.toString(),
      type: t.type,
      amount: t.amount.toString(),
      status: t.status,
      isInternalTransfer: t.isInternalTransfer,
      transactionDate: t.transactionDate.toISOString(),
    })),
    transfers: transfers.map((tr) => ({
      id: tr.id.toString(),
      fromAccountId: tr.fromAccountId.toString(),
      toAccountId: tr.toAccountId.toString(),
      amount: tr.amount.toString(),
      feeAmount: tr.feeAmount.toString(),
    })),
    documents: documents.map((d) => ({
      id: d.id.toString(),
      fileName: d.fileName,
      ocrStatus: d.ocrStatus,
      transactionId: d.transactionId ? d.transactionId.toString() : null,
      extractedAmount: d.extractedAmount !== null ? d.extractedAmount.toString() : null,
      confirmedAt: d.confirmedAt ? d.confirmedAt.toISOString() : null,
      isArchived: d.isArchived,
    })),
  });
}
