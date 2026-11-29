import { getPrismaClient } from '../config/database';
import {
  computeWorkspaceCashflowSummary,
  roundMoney4,
  toMoneyNumber,
} from '../utils/ledgerMath';

export async function getWorkspaceAnalytics(
  workspaceId: bigint,
  range: { from?: Date; to?: Date }
) {
  const prisma = getPrismaClient();

  const dateFilter =
    range.from || range.to
      ? {
          transactionDate: {
            ...(range.from ? { gte: range.from } : {}),
            ...(range.to ? { lte: range.to } : {}),
          },
        }
      : {};

  const [accounts, transactions, assets, liabilities, openInvoices, unpaidBills, insights, anomalies] =
    await Promise.all([
      prisma.account.findMany({ where: { workspaceId, isActive: true } }),
      prisma.transaction.findMany({
        where: { workspaceId, ...dateFilter },
        include: { category: { select: { name: true, colorHex: true } } },
      }),
      prisma.asset.findMany({ where: { workspaceId } }),
      prisma.liability.findMany({ where: { workspaceId } }),
      prisma.invoice.findMany({
        where: { workspaceId, status: { in: ['SENT', 'PARTIALLY_PAID', 'OVERDUE'] } },
      }),
      prisma.bill.findMany({
        where: { workspaceId, status: { in: ['UPCOMING', 'DUE_SOON', 'OVERDUE'] } },
      }),
      prisma.aiInsight.findMany({
        where: { workspaceId, isDismissed: false },
        orderBy: { generatedAt: 'desc' },
        take: 5,
      }),
      prisma.anomalyAlert.findMany({
        where: { workspaceId, status: 'OPEN' },
        orderBy: { detectedAt: 'desc' },
        take: 5,
      }),
    ]);

  // Internal transfers are excluded by computeWorkspaceCashflowSummary
  const cashflow = computeWorkspaceCashflowSummary(
    transactions.map((t) => ({
      type: t.type,
      amount: t.amount.toString(),
      isInternalTransfer: t.isInternalTransfer,
      status: t.status,
    }))
  );

  const totalCashBalance = roundMoney4(
    accounts.reduce((sum, a) => sum + toMoneyNumber(a.currentBalance), 0)
  );
  const totalAssets = roundMoney4(
    totalCashBalance + assets.reduce((sum, a) => sum + toMoneyNumber(a.currentValue), 0)
  );
  const totalLiabilities = roundMoney4(
    liabilities.reduce((sum, l) => sum + toMoneyNumber(l.outstandingBalance), 0)
  );
  const netWorth = roundMoney4(totalAssets - totalLiabilities);

  // Category expense breakdown (strictly non-transfer expenses)
  const categoryTotals = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.status === 'VOID' || tx.isInternalTransfer || tx.type !== 'EXPENSE') continue;
    const label = tx.category?.name ?? 'Uncategorized';
    categoryTotals.set(label, roundMoney4((categoryTotals.get(label) ?? 0) + toMoneyNumber(tx.amount)));
  }

  const expenseBreakdown = Array.from(categoryTotals.entries())
    .map(([category, amount]) => ({
      category,
      amount,
      percentage:
        cashflow.totalExpenses > 0 ? Math.round((amount / cashflow.totalExpenses) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const pendingReceivables = roundMoney4(
    openInvoices.reduce((s, i) => s + toMoneyNumber(i.balanceDue), 0)
  );
  const upcomingPayables = roundMoney4(
    unpaidBills.reduce((s, b) => s + toMoneyNumber(b.amount), 0)
  );

  return {
    workspaceId,
    cashflow,
    balances: {
      totalCashBalance,
      totalAssets,
      totalLiabilities,
      netWorth,
      pendingReceivables,
      upcomingPayables,
    },
    expenseBreakdown,
    insights,
    openAnomalies: anomalies,
  };
}

export async function getProfitAndLossReport(
  workspaceId: bigint,
  range: { from?: Date; to?: Date }
) {
  const analytics = await getWorkspaceAnalytics(workspaceId, range);
  const grossProfit = analytics.cashflow.netCashflow;
  const profitMarginPct =
    analytics.cashflow.totalIncome > 0
      ? Number(((grossProfit / analytics.cashflow.totalIncome) * 100).toFixed(2))
      : 0;

  return {
    reportType: 'PROFIT_AND_LOSS',
    workspaceId,
    period: {
      from: range.from?.toISOString() ?? null,
      to: range.to?.toISOString() ?? null,
    },
    revenue: analytics.cashflow.totalIncome,
    expenses: analytics.cashflow.totalExpenses,
    netProfit: grossProfit,
    profitMarginPct,
    excludedInternalTransferVolume: analytics.cashflow.internalTransferVolume,
    expenseLines: analytics.expenseBreakdown,
  };
}

export async function getTaxGstReport(
  workspaceId: bigint,
  range: { from?: Date; to?: Date }
) {
  const prisma = getPrismaClient();
  const invoices = await prisma.invoice.findMany({
    where: {
      workspaceId,
      status: { not: 'VOID' },
      ...(range.from || range.to
        ? {
            issueDate: {
              ...(range.from ? { gte: range.from } : {}),
              ...(range.to ? { lte: range.to } : {}),
            },
          }
        : {}),
    },
  });

  const taxableSales = roundMoney4(invoices.reduce((s, i) => s + toMoneyNumber(i.subtotal), 0));
  const outputTaxCollected = roundMoney4(
    invoices.reduce((s, i) => s + toMoneyNumber(i.taxTotal), 0)
  );

  return {
    reportType: 'TAX_GST_SUMMARY',
    workspaceId,
    invoiceCount: invoices.length,
    taxableSales,
    outputTaxCollected,
  };
}
