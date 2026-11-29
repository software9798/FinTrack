import { BadRequestError } from './appError';

export type LedgerTxType = 'INCOME' | 'EXPENSE' | 'TRANSFER';

export interface LedgerEntryLike {
  type: LedgerTxType;
  amount: number | string;
  isInternalTransfer?: boolean;
  status?: string;
}

export interface CashflowSummary {
  totalIncome: number;
  totalExpenses: number;
  netCashflow: number;
  internalTransferVolume: number;
  excludedTransferCount: number;
}

/**
 * Rounds a numeric value to 4 decimal places matching MySQL DECIMAL(19, 4).
 */
export function roundMoney4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

/**
 * Converts a Decimal-like or numeric value to a finite JS number.
 */
export function toMoneyNumber(value: number | string | { toString: () => string }): number {
  const num = typeof value === 'number' ? value : Number(value.toString());
  if (!Number.isFinite(num)) {
    throw new BadRequestError('Invalid monetary amount.');
  }
  return roundMoney4(num);
}

/**
 * Computes signed account balance delta for INCOME vs EXPENSE entries.
 * Internal transfers are handled via paired debit/credit operations inside $transaction.
 */
export function computeAccountBalanceDelta(
  type: 'INCOME' | 'EXPENSE',
  amount: number
): number {
  const clean = roundMoney4(Math.abs(amount));
  return type === 'INCOME' ? clean : -clean;
}

/**
 * Aggregates income and expenses strictly excluding internal transfers and VOID entries.
 * Enforces FinTrack's financial accounting rule: internal transfers MUST NOT inflate income or expenses.
 */
export function computeWorkspaceCashflowSummary(
  entries: LedgerEntryLike[]
): CashflowSummary {
  let totalIncome = 0;
  let totalExpenses = 0;
  let internalTransferVolume = 0;
  let excludedTransferCount = 0;

  for (const entry of entries) {
    if (entry.status === 'VOID') continue;
    const amount = Math.abs(toMoneyNumber(entry.amount));

    if (entry.type === 'TRANSFER' || entry.isInternalTransfer) {
      internalTransferVolume += amount;
      excludedTransferCount += 1;
      continue;
    }

    if (entry.type === 'INCOME') {
      totalIncome += amount;
    } else if (entry.type === 'EXPENSE') {
      totalExpenses += amount;
    }
  }

  const roundedIncome = roundMoney4(totalIncome);
  const roundedExpenses = roundMoney4(totalExpenses);

  return {
    totalIncome: roundedIncome,
    totalExpenses: roundedExpenses,
    netCashflow: roundMoney4(roundedIncome - roundedExpenses),
    internalTransferVolume: roundMoney4(internalTransferVolume),
    excludedTransferCount,
  };
}

export interface InvoiceLineInput {
  quantity: number;
  unitPrice: number;
  taxRatePct?: number;
}

export interface ComputedInvoiceTotals {
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  totalAmount: number;
  balanceDue: number;
  lineTotals: number[];
}

/**
 * Computes exact subtotal, tax, totalAmount, and lineTotals for an invoice (DECIMAL(19,4) safe).
 */
export function computeInvoiceTotals(
  items: InvoiceLineInput[],
  discountTotal = 0,
  amountPaid = 0
): ComputedInvoiceTotals {
  let subtotal = 0;
  let taxTotal = 0;
  const lineTotals: number[] = [];

  for (const item of items) {
    const base = roundMoney4(item.quantity * item.unitPrice);
    const tax = roundMoney4(base * ((item.taxRatePct ?? 0) / 100));
    const lineTotal = roundMoney4(base + tax);
    subtotal += base;
    taxTotal += tax;
    lineTotals.push(lineTotal);
  }

  const cleanDiscount = roundMoney4(Math.max(0, discountTotal));
  const totalAmount = roundMoney4(Math.max(0, subtotal + taxTotal - cleanDiscount));
  const cleanPaid = roundMoney4(Math.max(0, amountPaid));
  const balanceDue = roundMoney4(Math.max(0, totalAmount - cleanPaid));

  return {
    subtotal: roundMoney4(subtotal),
    taxTotal: roundMoney4(taxTotal),
    discountTotal: cleanDiscount,
    totalAmount,
    balanceDue,
    lineTotals,
  };
}

export interface TransferAccountSnapshot {
  id: bigint;
  workspaceId: bigint;
  currencyCode: string;
  isActive: boolean;
}

/**
 * Validates internal account transfer invariants:
 * - Both accounts must belong to the same workspace (never leak Personal <-> Business)
 * - Source and destination accounts must be distinct
 * - Both accounts must be active and share the same currency
 */
export function validateTransferAccounts(
  fromAccount: TransferAccountSnapshot | null,
  toAccount: TransferAccountSnapshot | null,
  expectedWorkspaceId: bigint
): void {
  if (!fromAccount || !toAccount) {
    throw new BadRequestError('Both source and destination accounts must exist in this workspace.');
  }
  if (
    fromAccount.workspaceId !== expectedWorkspaceId ||
    toAccount.workspaceId !== expectedWorkspaceId
  ) {
    throw new BadRequestError(
      'Internal transfers are restricted to accounts within the same workspace.'
    );
  }
  if (fromAccount.id === toAccount.id) {
    throw new BadRequestError('Source and destination accounts must be different.');
  }
  if (!fromAccount.isActive || !toAccount.isActive) {
    throw new BadRequestError('Cannot transfer funds using an inactive account.');
  }
  if (fromAccount.currencyCode !== toAccount.currencyCode) {
    throw new BadRequestError(
      `Currency mismatch: cannot transfer directly between ${fromAccount.currencyCode} and ${toAccount.currencyCode}.`
    );
  }
}

export interface TransactionEditSnapshot {
  accountId: bigint;
  type: 'INCOME' | 'EXPENSE';
  amount: number;
}

/**
 * Computes exact per-account balance deltas when an INCOME or EXPENSE transaction is edited
 * (handles amount changes, income<->expense flips, and moving between two accounts atomically).
 */
export function computeTransactionEditAccountDeltas(
  previous: TransactionEditSnapshot,
  next: TransactionEditSnapshot
): Map<bigint, number> {
  const deltas = new Map<bigint, number>();
  const oldDelta = computeAccountBalanceDelta(previous.type, previous.amount);
  const newDelta = computeAccountBalanceDelta(next.type, next.amount);

  if (previous.accountId === next.accountId) {
    const net = roundMoney4(newDelta - oldDelta);
    if (net !== 0) {
      deltas.set(previous.accountId, net);
    }
    return deltas;
  }

  const oldAccountAdjustment = roundMoney4(-oldDelta);
  const newAccountAdjustment = roundMoney4(newDelta);
  if (oldAccountAdjustment !== 0) {
    deltas.set(previous.accountId, oldAccountAdjustment);
  }
  if (newAccountAdjustment !== 0) {
    deltas.set(next.accountId, newAccountAdjustment);
  }
  return deltas;
}

export interface NetWorthCalculationInput {
  accounts: {
    accountType: string;
    currentBalance: number | string | { toString: () => string };
    isActive?: boolean;
  }[];
  assets: { currentValue: number | string | { toString: () => string } }[];
  liabilities: { outstandingBalance: number | string | { toString: () => string } }[];
}

export interface ComputedPersonalNetWorth {
  cashBalance: number;
  bankBalance: number;
  savingsBalance: number;
  investmentAccountsBalance: number;
  nonAccountAssetsTotal: number;
  creditCardLiabilities: number;
  otherLiabilitiesTotal: number;
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
}

/**
 * Computes exact DECIMAL(19,4)-safe Personal Net Worth from active accounts, assets, and liabilities.
 */
export function computePersonalNetWorth(
  input: NetWorthCalculationInput
): ComputedPersonalNetWorth {
  let cashBalance = 0;
  let bankBalance = 0;
  let savingsBalance = 0;
  let investmentAccountsBalance = 0;
  let creditCardLiabilities = 0;

  for (const acc of input.accounts) {
    if (acc.isActive === false) continue;
    const bal = toMoneyNumber(acc.currentBalance);
    switch (acc.accountType) {
      case 'CASH':
        cashBalance += bal;
        break;
      case 'CHECKING':
      case 'BUSINESS_CURRENT':
      case 'MERCHANT':
        bankBalance += bal;
        break;
      case 'SAVINGS':
      case 'BUSINESS_RESERVE':
        savingsBalance += bal;
        break;
      case 'INVESTMENT':
        investmentAccountsBalance += bal;
        break;
      case 'CREDIT_CARD':
        // Credit card debt can be stored as negative balance or positive owed balance
        creditCardLiabilities += bal < 0 ? Math.abs(bal) : bal;
        break;
      default:
        bankBalance += bal;
        break;
    }
  }

  let nonAccountAssetsTotal = 0;
  for (const asset of input.assets) {
    nonAccountAssetsTotal += Math.max(0, toMoneyNumber(asset.currentValue));
  }

  let otherLiabilitiesTotal = 0;
  for (const liab of input.liabilities) {
    otherLiabilitiesTotal += Math.max(0, toMoneyNumber(liab.outstandingBalance));
  }

  const totalAssets = roundMoney4(
    cashBalance + bankBalance + savingsBalance + investmentAccountsBalance + nonAccountAssetsTotal
  );
  const totalLiabilities = roundMoney4(creditCardLiabilities + otherLiabilitiesTotal);
  const netWorth = roundMoney4(totalAssets - totalLiabilities);

  return {
    cashBalance: roundMoney4(cashBalance),
    bankBalance: roundMoney4(bankBalance),
    savingsBalance: roundMoney4(savingsBalance),
    investmentAccountsBalance: roundMoney4(investmentAccountsBalance),
    nonAccountAssetsTotal: roundMoney4(nonAccountAssetsTotal),
    creditCardLiabilities: roundMoney4(creditCardLiabilities),
    otherLiabilitiesTotal: roundMoney4(otherLiabilitiesTotal),
    totalAssets,
    totalLiabilities,
    netWorth,
  };
}

export interface BudgetUtilizationMetrics {
  spentAmount: number;
  limitAmount: number;
  remainingAmount: number;
  utilizationPct: number;
  isOverspent: boolean;
  isNearLimit: boolean;
  alertLevel: 'OK' | 'WARNING' | 'EXCEEDED';
}

export function computeBudgetUtilization(
  limitAmount: number,
  spentAmount: number,
  alertThresholdPct = 80
): BudgetUtilizationMetrics {
  const cleanLimit = roundMoney4(Math.max(0, limitAmount));
  const cleanSpent = roundMoney4(Math.max(0, spentAmount));
  const remainingAmount = roundMoney4(cleanLimit - cleanSpent);
  const utilizationPct =
    cleanLimit > 0 ? Math.round((cleanSpent / cleanLimit) * 1000) / 10 : 0;
  const isOverspent = cleanSpent > cleanLimit && cleanLimit > 0;
  const isNearLimit = !isOverspent && utilizationPct >= alertThresholdPct;
  const alertLevel = isOverspent ? 'EXCEEDED' : isNearLimit ? 'WARNING' : 'OK';

  return {
    spentAmount: cleanSpent,
    limitAmount: cleanLimit,
    remainingAmount,
    utilizationPct,
    isOverspent,
    isNearLimit,
    alertLevel,
  };
}

export function classifyBillStatus(
  dueDate: Date,
  paidAt: Date | null | undefined,
  currentStatus?: string,
  now: Date = new Date()
): 'PAID' | 'CANCELLED' | 'OVERDUE' | 'DUE_SOON' | 'UPCOMING' {
  if (currentStatus === 'CANCELLED') return 'CANCELLED';
  if (paidAt || currentStatus === 'PAID') return 'PAID';

  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dueStart = new Date(
    Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate())
  );
  const diffDays = Math.floor((dueStart.getTime() - todayStart.getTime()) / 86_400_000);

  if (diffDays < 0) return 'OVERDUE';
  if (diffDays <= 5) return 'DUE_SOON';
  return 'UPCOMING';
}
