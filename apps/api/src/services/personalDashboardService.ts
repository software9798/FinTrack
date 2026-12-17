import { getPrismaClient } from '../config/database';
import {
  classifyBillStatus,
  computeBudgetUtilization,
  computePersonalNetWorth,
  computeWorkspaceCashflowSummary,
  roundMoney4,
  toMoneyNumber,
} from '../utils/ledgerMath';

/**
 * Aggregates real database metrics exclusively for the authenticated user's Personal Finance workspace.
 * Never returns hardcoded demonstration records — reflects actual MySQL rows (zeros/empty lists when fresh).
 */
export async function getPersonalDashboardSummary(workspaceId: bigint) {
  const prisma = getPrismaClient();

  const [accounts, categories, transactions, budgets, goals, assets, liabilities, bills] =
    await Promise.all([
      prisma.account.findMany({
        where: { workspaceId },
        orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
      }),
      prisma.category.findMany({
        where: { workspaceId },
        orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      }),
      prisma.transaction.findMany({
        where: { workspaceId, status: { not: 'VOID' } },
        include: {
          account: { select: { id: true, name: true, accountType: true } },
          category: { select: { id: true, name: true, kind: true, colorHex: true } },
          attachments: true,
          receiptDocuments: {
            select: {
              id: true,
              fileName: true,
              mimeType: true,
              fileSizeBytes: true,
              ocrStatus: true,
              extractedVendor: true,
              extractedAmount: true,
              confirmedAt: true,
            },
          },
        },
        orderBy: [{ transactionDate: 'desc' }, { id: 'desc' }],
      }),
      prisma.budget.findMany({
        where: { workspaceId },
        include: { category: { select: { id: true, name: true, colorHex: true } } },
        orderBy: [{ periodStart: 'desc' }, { id: 'desc' }],
      }),
      prisma.savingsGoal.findMany({
        where: { workspaceId },
        include: { linkedAccount: { select: { id: true, name: true } } },
        orderBy: [{ featured: 'desc' }, { targetDate: 'asc' }],
      }),
      prisma.asset.findMany({
        where: { workspaceId },
        orderBy: { currentValue: 'desc' },
      }),
      prisma.liability.findMany({
        where: { workspaceId },
        orderBy: { outstandingBalance: 'desc' },
      }),
      prisma.bill.findMany({
        where: { workspaceId, status: { not: 'CANCELLED' } },
        include: {
          category: { select: { id: true, name: true } },
          account: { select: { id: true, name: true } },
        },
        orderBy: [{ dueDate: 'asc' }],
      }),
    ]);

  // 1. Net Worth (Active Accounts + Assets - Liabilities)
  const netWorth = computePersonalNetWorth({ accounts, assets, liabilities });

  // 2. Cashflow Summary (STRICTLY excludes internal transfers and VOID rows)
  const cashflow = computeWorkspaceCashflowSummary(
    transactions.map((t) => ({
      type: t.type,
      amount: t.amount.toString(),
      isInternalTransfer: t.isInternalTransfer,
      status: t.status,
    }))
  );

  // 3. Spending Breakdown by Category (non-transfer EXPENSE rows only)
  const categorySpendMap = new Map<
    string,
    { categoryId: string | null; categoryName: string; colorHex: string; amount: number }
  >();
  for (const tx of transactions) {
    if (tx.type !== 'EXPENSE' || tx.isInternalTransfer) continue;
    const catName = tx.category?.name ?? 'Uncategorized';
    const key = tx.categoryId ? tx.categoryId.toString() : catName;
    const existing = categorySpendMap.get(key) ?? {
      categoryId: tx.categoryId ? tx.categoryId.toString() : null,
      categoryName: catName,
      colorHex: tx.category?.colorHex ?? '#8B5CF6',
      amount: 0,
    };
    existing.amount = roundMoney4(existing.amount + toMoneyNumber(tx.amount));
    categorySpendMap.set(key, existing);
  }

  const spendingBreakdown = Array.from(categorySpendMap.values())
    .sort((a, b) => b.amount - a.amount)
    .map((entry) => ({
      ...entry,
      percentage:
        cashflow.totalExpenses > 0
          ? Math.round((entry.amount / cashflow.totalExpenses) * 1000) / 10
          : 0,
    }));

  // 4. Monthly Income vs Expense Time Series (computed from actual DB dates)
  const monthlySeriesMap = new Map<string, { label: string; income: number; expenses: number }>();
  for (const tx of transactions) {
    if (tx.isInternalTransfer || tx.type === 'TRANSFER') continue;
    const d = tx.transactionDate;
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-US', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const bucket = monthlySeriesMap.get(key) ?? { label, income: 0, expenses: 0 };
    const amt = toMoneyNumber(tx.amount);
    if (tx.type === 'INCOME') bucket.income = roundMoney4(bucket.income + amt);
    if (tx.type === 'EXPENSE') bucket.expenses = roundMoney4(bucket.expenses + amt);
    monthlySeriesMap.set(key, bucket);
  }

  const monthlySeries = Array.from(monthlySeriesMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, val]) => ({
      ...val,
      savings: roundMoney4(val.income - val.expenses),
    }));

  // 5. Budget Utilization & Overspending Alerts
  const budgetsWithUtilization = budgets.map((b) => {
    const spent = transactions
      .filter(
        (t) =>
          t.type === 'EXPENSE' &&
          !t.isInternalTransfer &&
          t.categoryId === b.categoryId &&
          t.transactionDate.getTime() >= b.periodStart.getTime() &&
          t.transactionDate.getTime() <= b.periodEnd.getTime()
      )
      .reduce((sum, t) => roundMoney4(sum + toMoneyNumber(t.amount)), 0);
    const metrics = computeBudgetUtilization(
      toMoneyNumber(b.limitAmount),
      spent,
      b.alertThresholdPct
    );
    return { ...b, ...metrics };
  });

  const overspendingAlerts = budgetsWithUtilization
    .filter((b) => b.isOverspent || b.isNearLimit)
    .map((b) => ({
      budgetId: b.id.toString(),
      name: b.name,
      categoryName: b.category?.name ?? 'Category',
      alertLevel: b.alertLevel,
      utilizationPct: b.utilizationPct,
      spentAmount: b.spentAmount,
      limitAmount: b.limitAmount,
      overBy: b.isOverspent ? roundMoney4(b.spentAmount - b.limitAmount) : 0,
    }));

  // 6. Bills & Upcoming Reminders
  const now = new Date();
  const billsWithStatus = bills.map((bill) => ({
    ...bill,
    computedStatus: classifyBillStatus(bill.dueDate, bill.paidAt, bill.status, now),
  }));
  const upcomingBills = billsWithStatus.filter((b) => b.computedStatus !== 'PAID');

  return {
    netWorth,
    cashflow,
    spendingBreakdown,
    monthlySeries,
    accounts,
    categories,
    budgets: budgetsWithUtilization,
    overspendingAlerts,
    goals,
    assets,
    liabilities,
    bills: billsWithStatus,
    upcomingBillCount: upcomingBills.length,
    upcomingBillTotal: roundMoney4(
      upcomingBills.reduce((sum, b) => sum + toMoneyNumber(b.amount), 0)
    ),
    recentTransactions: transactions.slice(0, 10),
    transactionCount: transactions.length,
  };
}
