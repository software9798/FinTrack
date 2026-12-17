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
  transferId?: string | null;
  invoiceId?: string | null;
  billId?: string | null;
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
  invoiceId?: string | null;
  billId?: string | null;
  sha256Hash?: string | null;
}

export interface ReconciliationInvoiceInput {
  id: string;
  invoiceNumber: string;
  status: string;
  totalAmount: number | string;
  amountPaid: number | string;
  balanceDue: number | string;
}

export interface ReconciliationPaymentInput {
  id: string;
  invoiceId: string | null;
  billId: string | null;
  accountId: string;
  transactionId: string | null;
  direction: 'INBOUND' | 'OUTBOUND';
  amount: number | string;
  status: string;
}

export interface ReconciliationBillInput {
  id: string;
  title: string;
  vendorId: string | null;
  accountId: string | null;
  status: string;
  amount: number | string;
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
    | 'CONFIRMED_AMOUNT_MISMATCH'
    | 'DUPLICATE_CONFIRMED_RECEIPT';
  transactionId: string | null;
  extractedAmount: number | null;
  linkedTransactionAmount: number | null;
  confirmedAt: string | null;
  duplicateOfDocumentId?: string | null;
}

export interface TransactionLinkIssue {
  transactionId: string;
  accountId: string;
  issueCode:
    | 'MISSING_ACCOUNT_REFERENCE'
    | 'BROKEN_TRANSFER_REF'
    | 'BROKEN_INVOICE_REF'
    | 'BROKEN_BILL_REF';
  referenceId?: string | null;
}

export interface PaymentLinkIssue {
  paymentId: string;
  accountId: string;
  issueCode:
    | 'MISSING_ACCOUNT_REFERENCE'
    | 'BROKEN_TRANSACTION_REF'
    | 'BROKEN_INVOICE_REF'
    | 'BROKEN_BILL_REF';
  referenceId?: string | null;
}

export interface InvoiceConsistencyIssue {
  invoiceId: string;
  invoiceNumber: string;
  issueCode:
    | 'INVOICE_PAYMENT_SUM_MISMATCH'
    | 'INVOICE_BALANCE_SUM_MISMATCH'
    | 'INVOICE_STATUS_MISMATCH';
  storedStatus: string;
  totalAmount: number;
  storedAmountPaid: number;
  computedPaymentSum: number;
  storedBalanceDue: number;
  expectedBalanceDue: number;
}

export interface DryRunRepairAction {
  actionCode:
    | 'POST_MANUAL_BALANCE_ADJUSTMENT'
    | 'RELINK_OR_RESET_CONFIRMED_RECEIPT'
    | 'REVIEW_DUPLICATE_CONFIRMED_RECEIPT'
    | 'RECOMPUTE_INVOICE_TOTALS_REVIEW'
    | 'RESOLVE_ORPHANED_PAYMENT_LINK'
    | 'RESOLVE_ORPHANED_TRANSACTION_LINK';
  targetType: 'ACCOUNT' | 'RECEIPT_DOCUMENT' | 'INVOICE' | 'PAYMENT' | 'TRANSACTION';
  targetId: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  description: string;
  suggestedDelta?: number;
  autoApplied: false;
  requiresManualReview: true;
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
    invoicesChecked: number;
    invoiceIssuesCount: number;
    paymentsChecked: number;
    paymentLinkIssuesCount: number;
    dryRunRepairActionsCount: number;
  };
  accountChecks: AccountBalanceCheck[];
  documentIssues: DocumentConsistencyIssue[];
  transactionLinkIssues: TransactionLinkIssue[];
  invoiceIssues: InvoiceConsistencyIssue[];
  paymentLinkIssues: PaymentLinkIssue[];
  dryRunRepairPlan: DryRunRepairAction[];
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
 *      transaction with matching amount and has no duplicate confirmed receipts.
 *   3. Every active transaction and payment references valid accounts, transfers, invoices, and bills.
 *   4. Every invoice's stored amountPaid, balanceDue, and status reconcile against completed payments.
 *
 * Strictly non-mutating: emits a dryRunRepairPlan without altering any record.
 */
export function evaluateWorkspaceConsistency(input: {
  workspaceId: string;
  workspaceName: string;
  workspaceType: string;
  accounts: ReconciliationAccountInput[];
  transactions: ReconciliationTransactionInput[];
  transfers: ReconciliationTransferInput[];
  documents: ReconciliationDocumentInput[];
  invoices?: ReconciliationInvoiceInput[];
  payments?: ReconciliationPaymentInput[];
  bills?: ReconciliationBillInput[];
  auditedAt?: string;
}): WorkspaceReconciliationReport {
  const accountIdSet = new Set(input.accounts.map((a) => a.id));
  const transferIdSet = new Set(input.transfers.map((tr) => tr.id));
  const txById = new Map(input.transactions.map((t) => [t.id, t]));
  const invoicesList = input.invoices ?? [];
  const paymentsList = input.payments ?? [];
  const billsList = input.bills ?? [];
  const invoiceIdSet = new Set(invoicesList.map((inv) => inv.id));
  const billIdSet = new Set(billsList.map((b) => b.id));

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
        referenceId: tx.accountId,
      });
      continue;
    }

    if (tx.transferId && !transferIdSet.has(tx.transferId)) {
      transactionLinkIssues.push({
        transactionId: tx.id,
        accountId: tx.accountId,
        issueCode: 'BROKEN_TRANSFER_REF',
        referenceId: tx.transferId,
      });
    }
    if (input.invoices !== undefined && tx.invoiceId && !invoiceIdSet.has(tx.invoiceId)) {
      transactionLinkIssues.push({
        transactionId: tx.id,
        accountId: tx.accountId,
        issueCode: 'BROKEN_INVOICE_REF',
        referenceId: tx.invoiceId,
      });
    }
    if (input.bills !== undefined && tx.billId && !billIdSet.has(tx.billId)) {
      transactionLinkIssues.push({
        transactionId: tx.id,
        accountId: tx.accountId,
        issueCode: 'BROKEN_BILL_REF',
        referenceId: tx.billId,
      });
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
  const firstConfirmedByTx = new Map<string, string>();
  const firstConfirmedByHash = new Map<string, string>();
  const duplicateFlaggedDocIds = new Set<string>();

  for (const doc of input.documents) {
    if (doc.ocrStatus !== 'CONFIRMED') continue;
    confirmedDocumentsChecked += 1;

    const extractedAmount =
      doc.extractedAmount !== null ? roundMoney4(toMoneyNumber(doc.extractedAmount)) : null;

    if (!doc.isArchived && doc.sha256Hash) {
      const normalizedHash = doc.sha256Hash.trim().toLowerCase();
      const firstId = firstConfirmedByHash.get(normalizedHash);
      if (firstId) {
        duplicateFlaggedDocIds.add(doc.id);
        documentIssues.push({
          documentId: doc.id,
          fileName: doc.fileName,
          issueCode: 'DUPLICATE_CONFIRMED_RECEIPT',
          transactionId: doc.transactionId,
          extractedAmount,
          linkedTransactionAmount: doc.transactionId && txById.has(doc.transactionId)
            ? roundMoney4(toMoneyNumber(txById.get(doc.transactionId)!.amount))
            : null,
          confirmedAt: doc.confirmedAt,
          duplicateOfDocumentId: firstId,
        });
      } else {
        firstConfirmedByHash.set(normalizedHash, doc.id);
      }
    }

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
    if (!doc.isArchived && !duplicateFlaggedDocIds.has(doc.id)) {
      const existingOwnerDoc = firstConfirmedByTx.get(doc.transactionId);
      if (existingOwnerDoc) {
        duplicateFlaggedDocIds.add(doc.id);
        documentIssues.push({
          documentId: doc.id,
          fileName: doc.fileName,
          issueCode: 'DUPLICATE_CONFIRMED_RECEIPT',
          transactionId: doc.transactionId,
          extractedAmount,
          linkedTransactionAmount: linkedAmount,
          confirmedAt: doc.confirmedAt,
          duplicateOfDocumentId: existingOwnerDoc,
        });
      } else {
        firstConfirmedByTx.set(doc.transactionId, doc.id);
      }
    }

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

  const paymentLinkIssues: PaymentLinkIssue[] = [];
  const paidSumByInvoice = new Map<string, number>();

  for (const pay of paymentsList) {
    if (!accountIdSet.has(pay.accountId)) {
      paymentLinkIssues.push({
        paymentId: pay.id,
        accountId: pay.accountId,
        issueCode: 'MISSING_ACCOUNT_REFERENCE',
        referenceId: pay.accountId,
      });
    }
    if (pay.transactionId && !txById.has(pay.transactionId)) {
      paymentLinkIssues.push({
        paymentId: pay.id,
        accountId: pay.accountId,
        issueCode: 'BROKEN_TRANSACTION_REF',
        referenceId: pay.transactionId,
      });
    }
    if (pay.invoiceId && !invoiceIdSet.has(pay.invoiceId)) {
      paymentLinkIssues.push({
        paymentId: pay.id,
        accountId: pay.accountId,
        issueCode: 'BROKEN_INVOICE_REF',
        referenceId: pay.invoiceId,
      });
    }
    if (pay.billId && input.bills !== undefined && !billIdSet.has(pay.billId)) {
      paymentLinkIssues.push({
        paymentId: pay.id,
        accountId: pay.accountId,
        issueCode: 'BROKEN_BILL_REF',
        referenceId: pay.billId,
      });
    }

    if (
      pay.invoiceId &&
      pay.direction === 'INBOUND' &&
      pay.status !== 'FAILED' &&
      pay.status !== 'REFUNDED'
    ) {
      const amt = roundMoney4(toMoneyNumber(pay.amount));
      paidSumByInvoice.set(
        pay.invoiceId,
        roundMoney4((paidSumByInvoice.get(pay.invoiceId) ?? 0) + amt)
      );
    }
  }

  const invoiceIssues: InvoiceConsistencyIssue[] = [];
  for (const inv of invoicesList) {
    const totalAmount = roundMoney4(toMoneyNumber(inv.totalAmount));
    const storedAmountPaid = roundMoney4(toMoneyNumber(inv.amountPaid));
    const storedBalanceDue = roundMoney4(toMoneyNumber(inv.balanceDue));
    const computedPaymentSum = paidSumByInvoice.get(inv.id) ?? 0;
    const expectedBalanceDue = roundMoney4(Math.max(0, totalAmount - computedPaymentSum));

    const commonPayload = {
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      storedStatus: inv.status,
      totalAmount,
      storedAmountPaid,
      computedPaymentSum,
      storedBalanceDue,
      expectedBalanceDue,
    };

    if (Math.abs(storedAmountPaid - computedPaymentSum) > DRIFT_TOLERANCE) {
      invoiceIssues.push({
        ...commonPayload,
        issueCode: 'INVOICE_PAYMENT_SUM_MISMATCH',
      });
    }

    if (Math.abs(storedBalanceDue - expectedBalanceDue) > DRIFT_TOLERANCE) {
      invoiceIssues.push({
        ...commonPayload,
        issueCode: 'INVOICE_BALANCE_SUM_MISMATCH',
      });
    }

    const statusUpper = inv.status.toUpperCase();
    const hasPayments = computedPaymentSum > DRIFT_TOLERANCE || storedAmountPaid > DRIFT_TOLERANCE;
    const isPaidWithGap =
      statusUpper === 'PAID' &&
      ((totalAmount > 0 && computedPaymentSum + DRIFT_TOLERANCE < totalAmount) ||
        storedBalanceDue > DRIFT_TOLERANCE);
    const isVoidWithPayments = statusUpper === 'VOID' && hasPayments;
    const isUnpaidStateWithPayments =
      (statusUpper === 'DRAFT' || statusUpper === 'SENT' || statusUpper === 'OVERDUE') &&
      hasPayments;
    const isPartialInvalid =
      statusUpper === 'PARTIALLY_PAID' &&
      (computedPaymentSum <= DRIFT_TOLERANCE || expectedBalanceDue <= DRIFT_TOLERANCE);

    if (isPaidWithGap || isVoidWithPayments || isUnpaidStateWithPayments || isPartialInvalid) {
      invoiceIssues.push({
        ...commonPayload,
        issueCode: 'INVOICE_STATUS_MISMATCH',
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
    transactionLinkIssues.length === 0 &&
    invoiceIssues.length === 0 &&
    paymentLinkIssues.length === 0;

  const dryRunRepairPlan: DryRunRepairAction[] = [];
  for (const acc of driftedAccounts) {
    dryRunRepairPlan.push({
      actionCode: 'POST_MANUAL_BALANCE_ADJUSTMENT',
      targetType: 'ACCOUNT',
      targetId: acc.accountId,
      severity: 'HIGH',
      description: `Verify statement for "${acc.accountName}" before posting an explicit compensating ledger adjustment (stored=${acc.storedCurrentBalance}, expected=${acc.expectedBalance}, drift=${acc.driftAmount}). Never mutate historical rows.`,
      suggestedDelta: roundMoney4(acc.expectedBalance - acc.storedCurrentBalance),
      autoApplied: false,
      requiresManualReview: true,
    });
  }
  for (const docIssue of documentIssues) {
    if (docIssue.issueCode === 'DUPLICATE_CONFIRMED_RECEIPT') {
      dryRunRepairPlan.push({
        actionCode: 'REVIEW_DUPLICATE_CONFIRMED_RECEIPT',
        targetType: 'RECEIPT_DOCUMENT',
        targetId: docIssue.documentId,
        severity: 'MEDIUM',
        description: `Document "${docIssue.fileName}" duplicates confirmed receipt ${docIssue.duplicateOfDocumentId ?? 'record'}; archive redundant receipt or void duplicate transaction manually.`,
        autoApplied: false,
        requiresManualReview: true,
      });
    } else {
      dryRunRepairPlan.push({
        actionCode: 'RELINK_OR_RESET_CONFIRMED_RECEIPT',
        targetType: 'RECEIPT_DOCUMENT',
        targetId: docIssue.documentId,
        severity: docIssue.issueCode === 'CONFIRMED_BROKEN_TRANSACTION_REF' ? 'HIGH' : 'MEDIUM',
        description: `Inspect confirmed receipt "${docIssue.fileName}" (${docIssue.issueCode}) and manually reconcile its linked transaction.`,
        autoApplied: false,
        requiresManualReview: true,
      });
    }
  }
  for (const invIssue of invoiceIssues) {
    dryRunRepairPlan.push({
      actionCode: 'RECOMPUTE_INVOICE_TOTALS_REVIEW',
      targetType: 'INVOICE',
      targetId: invIssue.invoiceId,
      severity: 'HIGH',
      description: `Review invoice ${invIssue.invoiceNumber} (${invIssue.issueCode}): storedPaid=${invIssue.storedAmountPaid}, paymentsSum=${invIssue.computedPaymentSum}, expectedDue=${invIssue.expectedBalanceDue}.`,
      suggestedDelta: roundMoney4(invIssue.computedPaymentSum - invIssue.storedAmountPaid),
      autoApplied: false,
      requiresManualReview: true,
    });
  }
  for (const payIssue of paymentLinkIssues) {
    dryRunRepairPlan.push({
      actionCode: 'RESOLVE_ORPHANED_PAYMENT_LINK',
      targetType: 'PAYMENT',
      targetId: payIssue.paymentId,
      severity: 'HIGH',
      description: `Inspect payment #${payIssue.paymentId} (${payIssue.issueCode}${payIssue.referenceId ? ` ref=${payIssue.referenceId}` : ''}) and reconcile missing parent entity.`,
      autoApplied: false,
      requiresManualReview: true,
    });
  }
  for (const txIssue of transactionLinkIssues) {
    dryRunRepairPlan.push({
      actionCode: 'RESOLVE_ORPHANED_TRANSACTION_LINK',
      targetType: 'TRANSACTION',
      targetId: txIssue.transactionId,
      severity: 'HIGH',
      description: `Inspect transaction #${txIssue.transactionId} (${txIssue.issueCode}${txIssue.referenceId ? ` ref=${txIssue.referenceId}` : ''}) in account #${txIssue.accountId}.`,
      autoApplied: false,
      requiresManualReview: true,
    });
  }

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
  if (documentIssues.some((i) => i.issueCode === 'DUPLICATE_CONFIRMED_RECEIPT')) {
    recommendedManualSteps.push(
      'Inspect duplicate confirmed receipt documents sharing the same transaction or SHA-256 content hash and archive duplicate entries cleanly.'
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
  if (invoiceIssues.length > 0 || paymentLinkIssues.length > 0) {
    recommendedManualSteps.push(
      `Audit ${invoiceIssues.length} invoice invariant issue(s) and ${paymentLinkIssues.length} payment linkage issue(s) against recorded settlement history before posting corrective entries.`
    );
  }
  if (transactionLinkIssues.length > 0) {
    recommendedManualSteps.push(
      `Inspect ${transactionLinkIssues.length} transaction foreign-key linkage anomaly(ies) referencing missing accounts, transfers, invoices, or bills.`
    );
  }
  if (isConsistent) {
    recommendedManualSteps.push(
      'All account balances, persisted ledger transactions, invoices, payments, and confirmed receipt linkages are strictly consistent. No repair action required.'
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
      invoicesChecked: invoicesList.length,
      invoiceIssuesCount: invoiceIssues.length,
      paymentsChecked: paymentsList.length,
      paymentLinkIssuesCount: paymentLinkIssues.length,
      dryRunRepairActionsCount: dryRunRepairPlan.length,
    },
    accountChecks,
    documentIssues,
    transactionLinkIssues,
    invoiceIssues,
    paymentLinkIssues,
    dryRunRepairPlan,
    recommendedManualSteps,
  };
}

/**
 * Strictly read-only database reconciliation audit for a single authorized workspace.
 * Never mutates accounts, transactions, transfers, invoices, payments, bills, or documents.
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

  const [accounts, transactions, transfers, documents, invoices, payments, bills] =
    await Promise.all([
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
          transferId: true,
          invoiceId: true,
          billId: true,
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
          invoiceId: true,
          billId: true,
          sha256Hash: true,
          extractedAmount: true,
          confirmedAt: true,
          isArchived: true,
        },
      }),
      prisma.invoice.findMany({
        where: { workspaceId },
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          totalAmount: true,
          amountPaid: true,
          balanceDue: true,
        },
      }),
      prisma.payment.findMany({
        where: { workspaceId },
        select: {
          id: true,
          invoiceId: true,
          billId: true,
          accountId: true,
          transactionId: true,
          direction: true,
          amount: true,
          status: true,
        },
      }),
      prisma.bill.findMany({
        where: { workspaceId },
        select: {
          id: true,
          title: true,
          vendorId: true,
          accountId: true,
          status: true,
          amount: true,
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
      transferId: t.transferId ? t.transferId.toString() : null,
      invoiceId: t.invoiceId ? t.invoiceId.toString() : null,
      billId: t.billId ? t.billId.toString() : null,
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
      invoiceId: d.invoiceId ? d.invoiceId.toString() : null,
      billId: d.billId ? d.billId.toString() : null,
      sha256Hash: d.sha256Hash ?? null,
      extractedAmount: d.extractedAmount !== null ? d.extractedAmount.toString() : null,
      confirmedAt: d.confirmedAt ? d.confirmedAt.toISOString() : null,
      isArchived: d.isArchived,
    })),
    invoices: invoices.map((inv) => ({
      id: inv.id.toString(),
      invoiceNumber: inv.invoiceNumber,
      status: inv.status,
      totalAmount: inv.totalAmount.toString(),
      amountPaid: inv.amountPaid.toString(),
      balanceDue: inv.balanceDue.toString(),
    })),
    payments: payments.map((p) => ({
      id: p.id.toString(),
      invoiceId: p.invoiceId ? p.invoiceId.toString() : null,
      billId: p.billId ? p.billId.toString() : null,
      accountId: p.accountId.toString(),
      transactionId: p.transactionId ? p.transactionId.toString() : null,
      direction: p.direction,
      amount: p.amount.toString(),
      status: p.status,
    })),
    bills: bills.map((b) => ({
      id: b.id.toString(),
      title: b.title,
      vendorId: b.vendorId ? b.vendorId.toString() : null,
      accountId: b.accountId ? b.accountId.toString() : null,
      status: b.status,
      amount: b.amount.toString(),
    })),
  });
}
