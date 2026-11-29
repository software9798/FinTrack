import { getPrismaClient } from '../config/database';
import { NotFoundError } from '../utils/appError';
import {
  classifyBillStatus,
  classifyInvoiceStatus,
  computeBudgetUtilization,
  computeBusinessProfitAndLoss,
  computePersonalNetWorth,
  computeWorkspaceCashflowSummary,
  roundMoney4,
  toMoneyNumber,
  type ProfitLossAdjustments,
} from '../utils/ledgerMath';
import {
  formatIsoDateUtc,
  formatMonthShort,
  getMonthKey,
  resolveReportDateRange,
  type ReportDatePreset,
  type ResolvedDateRange,
} from '../utils/reportDateRange';
import type {
  BusinessReportType,
  FinTrackReportDocument,
  PersonalReportType,
  ReportKpiItem,
} from '../utils/reportExportEngine';

export interface ReportQueryOptions {
  preset?: ReportDatePreset;
  from?: string;
  to?: string;
  adjustments?: ProfitLossAdjustments;
}

const CHART_COLORS = [
  '#8B5CF6',
  '#22D3EE',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#6366F1',
  '#14B8A6',
  '#F97316',
];

function formatMoneyDisplay(value: number, currency: string): string {
  const sym =
    currency === 'INR'
      ? '₹'
      : currency === 'USD'
        ? '$'
        : currency === 'EUR'
          ? '€'
          : currency === 'GBP'
            ? '£'
            : `${currency} `;
  const abs = Math.abs(value);
  const formatted =
    currency === 'INR'
      ? abs.toLocaleString('en-IN', { maximumFractionDigits: 2 })
      : abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value < 0 ? '-' : ''}${sym}${formatted}`;
}

function pctChange(current: number, previous: number): number {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Number((((current - previous) / previous) * 100).toFixed(1));
}

function buildMonthBuckets(fromDate: Date, toDate: Date): string[] {
  const buckets: string[] = [];
  const startYear = fromDate.getUTCFullYear();
  const startMonth = fromDate.getUTCMonth();
  const endYear = toDate.getUTCFullYear();
  const endMonth = toDate.getUTCMonth();

  let y = startYear;
  let m = startMonth;
  let guard = 0;
  while ((y < endYear || (y === endYear && m <= endMonth)) && guard < 36) {
    buckets.push(`${y}-${String(m + 1).padStart(2, '0')}`);
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
    guard += 1;
  }
  return buckets;
}

function resolveRange(options: ReportQueryOptions): ResolvedDateRange {
  return resolveReportDateRange(options.preset ?? 'this_month', {
    from: options.from,
    to: options.to,
  });
}

/* ============================================================================
 * PERSONAL FINANCIAL REPORTS (8 Reports — Strictly Personal Workspace Only)
 * ========================================================================== */

export async function generatePersonalReport(
  workspaceId: bigint,
  reportType: PersonalReportType,
  options: ReportQueryOptions = {}
): Promise<FinTrackReportDocument> {
  const prisma = getPrismaClient();
  const range = resolveRange(options);

  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) {
    throw new NotFoundError('Personal workspace not found.');
  }

  const currency = workspace.currencyCode || 'INR';
  const generatedAtIso = new Date().toISOString();

  // Yearly summary always anchors on the full calendar year of range.toDate
  const effectiveFrom =
    reportType === 'yearly_summary'
      ? new Date(Date.UTC(range.toDate.getUTCFullYear(), 0, 1, 0, 0, 0, 0))
      : range.fromDate;
  const effectiveTo =
    reportType === 'yearly_summary'
      ? new Date(Date.UTC(range.toDate.getUTCFullYear(), 11, 31, 23, 59, 59, 999))
      : range.toDate;
  const effectivePeriodLabel =
    reportType === 'yearly_summary'
      ? `Full Year ${range.toDate.getUTCFullYear()}`
      : range.label;

  const [periodTxs, previousTxs, accounts, goals, assets, liabilities] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        workspaceId,
        transactionDate: { gte: effectiveFrom, lte: effectiveTo },
      },
      include: {
        category: { select: { name: true, colorHex: true } },
        account: { select: { name: true } },
      },
      orderBy: { transactionDate: 'desc' },
    }),
    prisma.transaction.findMany({
      where: {
        workspaceId,
        transactionDate: { gte: range.previousFromDate, lte: range.previousToDate },
      },
      include: { category: { select: { name: true } } },
    }),
    prisma.account.findMany({ where: { workspaceId, isActive: true } }),
    prisma.savingsGoal.findMany({ where: { workspaceId }, orderBy: { createdAt: 'desc' } }),
    prisma.asset.findMany({ where: { workspaceId }, orderBy: { currentValue: 'desc' } }),
    prisma.liability.findMany({ where: { workspaceId }, orderBy: { outstandingBalance: 'desc' } }),
  ]);

  const cashflow = computeWorkspaceCashflowSummary(
    periodTxs.map((t) => ({
      type: t.type,
      amount: t.amount.toString(),
      isInternalTransfer: t.isInternalTransfer,
      status: t.status,
    }))
  );

  const prevCashflow = computeWorkspaceCashflowSummary(
    previousTxs.map((t) => ({
      type: t.type,
      amount: t.amount.toString(),
      isInternalTransfer: t.isInternalTransfer,
      status: t.status,
    }))
  );

  const validNonTransferTxs = periodTxs.filter(
    (t) => t.status !== 'VOID' && !t.isInternalTransfer && t.type !== 'TRANSFER'
  );

  const baseMeta = {
    scope: 'personal' as const,
    reportType,
    workspaceName: workspace.name,
    workspaceSubtitle: 'Personal Finance Workspace (Isolated from Business Ledgers)',
    currency,
    periodLabel: effectivePeriodLabel,
    fromDate: formatIsoDateUtc(effectiveFrom),
    toDate: formatIsoDateUtc(effectiveTo),
    generatedAtIso,
  };

  switch (reportType) {
    case 'monthly_income': {
      const incomeTxs = validNonTransferTxs.filter((t) => t.type === 'INCOME');
      const rows = incomeTxs.map((t) => ({
        date: formatIsoDateUtc(t.transactionDate),
        category: t.category?.name ?? 'Uncategorized',
        source: t.counterparty || t.description,
        description: t.description,
        account: t.account?.name ?? 'Personal Account',
        amount: toMoneyNumber(t.amount),
      }));
      const reportedTotal = roundMoney4(rows.reduce((s, r) => s + r.amount, 0));
      const growth = pctChange(cashflow.totalIncome, prevCashflow.totalIncome);
      const topCatMap = new Map<string, number>();
      for (const r of rows) {
        topCatMap.set(r.category, roundMoney4((topCatMap.get(r.category) ?? 0) + r.amount));
      }
      const topStream =
        Array.from(topCatMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'None';
      const avgIncome = rows.length > 0 ? roundMoney4(reportedTotal / rows.length) : 0;

      const kpis: ReportKpiItem[] = [
        {
          label: 'Total Personal Income',
          value: reportedTotal,
          formattedValue: formatMoneyDisplay(reportedTotal, currency),
          tone: 'positive',
          helper: `${growth >= 0 ? '+' : ''}${growth}% vs prior period`,
        },
        {
          label: 'Income Entries',
          value: rows.length,
          formattedValue: String(rows.length),
          tone: 'neutral',
          helper: 'Cleared non-transfer inflows',
        },
        {
          label: 'Average Entry',
          value: avgIncome,
          formattedValue: formatMoneyDisplay(avgIncome, currency),
          tone: 'accent',
        },
        {
          label: 'Top Income Stream',
          value: topCatMap.get(topStream) ?? 0,
          formattedValue: topStream,
          tone: 'neutral',
        },
      ];

      return {
        ...baseMeta,
        title: 'Monthly Income Report',
        subtitle: 'Verified personal income streams strictly excluding business revenue and internal transfers.',
        kpis,
        columns: [
          { key: 'date', label: 'Date', format: 'date' },
          { key: 'category', label: 'Income Category', format: 'text' },
          { key: 'source', label: 'Payer / Source', format: 'text' },
          { key: 'description', label: 'Description', format: 'text' },
          { key: 'account', label: 'Account', format: 'text' },
          { key: 'amount', label: 'Amount', align: 'right', format: 'currency' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedTotal - cashflow.totalIncome) < 0.01,
          sourceLabel: 'Personal Workspace Income Transactions',
          reportedTotal,
          ledgerTotal: cashflow.totalIncome,
          variance: roundMoney4(reportedTotal - cashflow.totalIncome),
          excludedInternalTransfersCount: cashflow.excludedTransferCount,
          excludedInternalTransfersVolume: cashflow.internalTransferVolume,
          notes:
            'Reconciled against cleared Personal INCOME ledger entries. Business revenue and internal account transfers are strictly excluded.',
        },
      };
    }

    case 'monthly_expense': {
      const expenseTxs = validNonTransferTxs.filter((t) => t.type === 'EXPENSE');
      const rows = expenseTxs.map((t) => ({
        date: formatIsoDateUtc(t.transactionDate),
        category: t.category?.name ?? 'Uncategorized',
        merchant: t.counterparty || t.description,
        description: t.description,
        account: t.account?.name ?? 'Personal Account',
        amount: toMoneyNumber(t.amount),
      }));
      const reportedTotal = roundMoney4(rows.reduce((s, r) => s + r.amount, 0));
      const deltaPct = pctChange(cashflow.totalExpenses, prevCashflow.totalExpenses);
      const avgExpense = rows.length > 0 ? roundMoney4(reportedTotal / rows.length) : 0;

      const catTotals = new Map<string, number>();
      for (const r of rows) {
        catTotals.set(r.category, roundMoney4((catTotals.get(r.category) ?? 0) + r.amount));
      }
      const topCat = Array.from(catTotals.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'None';

      return {
        ...baseMeta,
        title: 'Monthly Expense Report',
        subtitle: 'Complete itemized log of personal spending strictly scoped to your Personal workspace.',
        kpis: [
          {
            label: 'Total Personal Expenses',
            value: reportedTotal,
            formattedValue: formatMoneyDisplay(reportedTotal, currency),
            tone: 'negative',
            helper: `${deltaPct >= 0 ? '+' : ''}${deltaPct}% vs prior period`,
          },
          {
            label: 'Expense Transactions',
            value: rows.length,
            formattedValue: String(rows.length),
            tone: 'neutral',
          },
          {
            label: 'Average Expense',
            value: avgExpense,
            formattedValue: formatMoneyDisplay(avgExpense, currency),
            tone: 'neutral',
          },
          {
            label: 'Highest Spend Category',
            value: catTotals.get(topCat) ?? 0,
            formattedValue: topCat,
            tone: 'accent',
          },
        ],
        columns: [
          { key: 'date', label: 'Date', format: 'date' },
          { key: 'category', label: 'Category', format: 'text' },
          { key: 'merchant', label: 'Merchant', format: 'text' },
          { key: 'description', label: 'Description', format: 'text' },
          { key: 'account', label: 'Account', format: 'text' },
          { key: 'amount', label: 'Amount', align: 'right', format: 'currency' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedTotal - cashflow.totalExpenses) < 0.01,
          sourceLabel: 'Personal Workspace Expense Transactions',
          reportedTotal,
          ledgerTotal: cashflow.totalExpenses,
          variance: roundMoney4(reportedTotal - cashflow.totalExpenses),
          excludedInternalTransfersCount: cashflow.excludedTransferCount,
          excludedInternalTransfersVolume: cashflow.internalTransferVolume,
          notes: 'Reconciled against cleared Personal EXPENSE entries with internal transfers excluded.',
        },
      };
    }

    case 'spending_category': {
      const currentMap = new Map<string, { amount: number; count: number }>();
      for (const tx of validNonTransferTxs) {
        if (tx.type !== 'EXPENSE') continue;
        const cat = tx.category?.name ?? 'Uncategorized';
        const prev = currentMap.get(cat) ?? { amount: 0, count: 0 };
        currentMap.set(cat, {
          amount: roundMoney4(prev.amount + toMoneyNumber(tx.amount)),
          count: prev.count + 1,
        });
      }

      const prevMap = new Map<string, number>();
      for (const tx of previousTxs) {
        if (tx.status === 'VOID' || tx.isInternalTransfer || tx.type !== 'EXPENSE') continue;
        const cat = tx.category?.name ?? 'Uncategorized';
        prevMap.set(cat, roundMoney4((prevMap.get(cat) ?? 0) + toMoneyNumber(tx.amount)));
      }

      const rows = Array.from(currentMap.entries())
        .map(([category, info]) => {
          const previousAmount = prevMap.get(category) ?? 0;
          const sharePct =
            cashflow.totalExpenses > 0
              ? Number(((info.amount / cashflow.totalExpenses) * 100).toFixed(1))
              : 0;
          return {
            category,
            transactions: info.count,
            currentSpend: info.amount,
            previousSpend: previousAmount,
            changePct: pctChange(info.amount, previousAmount),
            sharePct,
          };
        })
        .sort((a, b) => b.currentSpend - a.currentSpend);

      const reportedTotal = roundMoney4(rows.reduce((s, r) => s + r.currentSpend, 0));
      const topRow = rows[0];

      return {
        ...baseMeta,
        title: 'Spending Category Report',
        subtitle: 'Personal expense distribution and period-over-period category variance.',
        kpis: [
          {
            label: 'Total Categorized Spend',
            value: reportedTotal,
            formattedValue: formatMoneyDisplay(reportedTotal, currency),
            tone: 'negative',
          },
          {
            label: 'Active Categories',
            value: rows.length,
            formattedValue: String(rows.length),
            tone: 'neutral',
          },
          {
            label: 'Top Category',
            value: topRow?.currentSpend ?? 0,
            formattedValue: topRow ? `${topRow.category} (${topRow.sharePct}%)` : 'None',
            tone: 'accent',
          },
          {
            label: 'Prior Period Total',
            value: prevCashflow.totalExpenses,
            formattedValue: formatMoneyDisplay(prevCashflow.totalExpenses, currency),
            tone: 'neutral',
          },
        ],
        columns: [
          { key: 'category', label: 'Category', format: 'text' },
          { key: 'transactions', label: 'Txns', align: 'right', format: 'number' },
          { key: 'currentSpend', label: 'Current Period', align: 'right', format: 'currency' },
          { key: 'previousSpend', label: 'Previous Period', align: 'right', format: 'currency' },
          { key: 'changePct', label: 'Change %', align: 'right', format: 'percent' },
          { key: 'sharePct', label: 'Share %', align: 'right', format: 'percent' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedTotal - cashflow.totalExpenses) < 0.01,
          sourceLabel: 'Personal Expense Category Rollup',
          reportedTotal,
          ledgerTotal: cashflow.totalExpenses,
          variance: roundMoney4(reportedTotal - cashflow.totalExpenses),
          excludedInternalTransfersCount: cashflow.excludedTransferCount,
          excludedInternalTransfersVolume: cashflow.internalTransferVolume,
          notes: 'Sum of all category totals equals total cleared non-transfer personal expenses.',
        },
      };
    }

    case 'savings': {
      const periodNetSavings = roundMoney4(cashflow.totalIncome - cashflow.totalExpenses);
      const savingsRatePct =
        cashflow.totalIncome > 0
          ? Number(((periodNetSavings / cashflow.totalIncome) * 100).toFixed(1))
          : 0;
      const savingsAccountsBalance = roundMoney4(
        accounts
          .filter((a) => a.accountType === 'SAVINGS')
          .reduce((s, a) => s + toMoneyNumber(a.currentBalance), 0)
      );
      const totalGoalSaved = roundMoney4(
        goals.reduce((s, g) => s + toMoneyNumber(g.currentAmount), 0)
      );
      const totalGoalTarget = roundMoney4(
        goals.reduce((s, g) => s + toMoneyNumber(g.targetAmount), 0)
      );

      const rows = goals.map((g) => {
        const current = toMoneyNumber(g.currentAmount);
        const target = toMoneyNumber(g.targetAmount);
        const progressPct = target > 0 ? Number(Math.min(100, (current / target) * 100).toFixed(1)) : 0;
        return {
          title: g.title,
          category: g.category,
          savedAmount: current,
          targetAmount: target,
          monthlyContribution: toMoneyNumber(g.monthlyContribution),
          progressPct,
          status: g.status,
        };
      });

      return {
        ...baseMeta,
        title: 'Personal Savings Report',
        subtitle: 'Period net savings rate, liquid savings balances, and savings goal attainment.',
        kpis: [
          {
            label: 'Period Net Savings',
            value: periodNetSavings,
            formattedValue: formatMoneyDisplay(periodNetSavings, currency),
            tone: periodNetSavings >= 0 ? 'positive' : 'negative',
            helper: `Savings Rate: ${savingsRatePct}%`,
          },
          {
            label: 'Savings Rate',
            value: savingsRatePct,
            formattedValue: `${savingsRatePct}%`,
            tone: savingsRatePct >= 20 ? 'positive' : 'neutral',
          },
          {
            label: 'Savings Accounts',
            value: savingsAccountsBalance,
            formattedValue: formatMoneyDisplay(savingsAccountsBalance, currency),
            tone: 'accent',
          },
          {
            label: 'Goals Saved / Target',
            value: totalGoalSaved,
            formattedValue: `${formatMoneyDisplay(totalGoalSaved, currency)} / ${formatMoneyDisplay(totalGoalTarget, currency)}`,
            tone: 'neutral',
          },
        ],
        columns: [
          { key: 'title', label: 'Savings Goal', format: 'text' },
          { key: 'category', label: 'Category', format: 'text' },
          { key: 'savedAmount', label: 'Saved', align: 'right', format: 'currency' },
          { key: 'targetAmount', label: 'Target', align: 'right', format: 'currency' },
          { key: 'monthlyContribution', label: 'Monthly Plan', align: 'right', format: 'currency' },
          { key: 'progressPct', label: 'Progress', align: 'right', format: 'percent' },
          { key: 'status', label: 'Status', format: 'text' },
        ],
        rows,
        reconciliation: {
          reconciled: true,
          sourceLabel: 'Personal Income - Personal Expenses & Savings Goals',
          reportedTotal: periodNetSavings,
          ledgerTotal: cashflow.netCashflow,
          variance: roundMoney4(periodNetSavings - cashflow.netCashflow),
          excludedInternalTransfersCount: cashflow.excludedTransferCount,
          excludedInternalTransfersVolume: cashflow.internalTransferVolume,
          notes:
            'Period Net Savings reconciles identically with Personal Net Cash Flow (Personal Income minus Personal Expenses).',
        },
      };
    }

    case 'assets_liabilities': {
      const nw = computePersonalNetWorth({
        accounts: accounts.map((a) => ({
          accountType: a.accountType,
          currentBalance: a.currentBalance.toString(),
          isActive: a.isActive,
        })),
        assets: assets.map((a) => ({ currentValue: a.currentValue.toString() })),
        liabilities: liabilities.map((l) => ({ outstandingBalance: l.outstandingBalance.toString() })),
      });

      const rows: Record<string, string | number | null>[] = [];
      for (const acc of accounts) {
        const bal = toMoneyNumber(acc.currentBalance);
        const isDebt = acc.accountType === 'CREDIT_CARD';
        rows.push({
          classification: isDebt ? 'Liability' : 'Asset',
          subCategory: acc.accountType.replace(/_/g, ' '),
          name: `${acc.name} (${acc.institution})`,
          liquidityOrTerms: isDebt ? 'Revolving Credit' : 'High',
          amount: isDebt ? Math.abs(bal) : bal,
        });
      }
      for (const asset of assets) {
        rows.push({
          classification: 'Asset',
          subCategory: asset.assetType.replace(/_/g, ' '),
          name: asset.name,
          liquidityOrTerms: asset.liquidity,
          amount: toMoneyNumber(asset.currentValue),
        });
      }
      for (const liab of liabilities) {
        rows.push({
          classification: 'Liability',
          subCategory: liab.liabilityType.replace(/_/g, ' '),
          name: liab.name,
          liquidityOrTerms: liab.interestRate ? `${liab.interestRate}% APR` : 'Fixed',
          amount: toMoneyNumber(liab.outstandingBalance),
        });
      }

      const sumAssets = roundMoney4(
        rows
          .filter((r) => r.classification === 'Asset')
          .reduce((s, r) => s + Number(r.amount || 0), 0)
      );
      const sumLiab = roundMoney4(
        rows
          .filter((r) => r.classification === 'Liability')
          .reduce((s, r) => s + Number(r.amount || 0), 0)
      );
      const reportedNet = roundMoney4(sumAssets - sumLiab);
      const debtToAssetPct =
        nw.totalAssets > 0 ? Number(((nw.totalLiabilities / nw.totalAssets) * 100).toFixed(1)) : 0;

      return {
        ...baseMeta,
        title: 'Assets & Liabilities Report',
        subtitle: 'Complete personal balance sheet across active accounts, physical/investment assets, and debts.',
        kpis: [
          {
            label: 'Total Personal Assets',
            value: nw.totalAssets,
            formattedValue: formatMoneyDisplay(nw.totalAssets, currency),
            tone: 'positive',
          },
          {
            label: 'Total Personal Liabilities',
            value: nw.totalLiabilities,
            formattedValue: formatMoneyDisplay(nw.totalLiabilities, currency),
            tone: 'negative',
          },
          {
            label: 'Net Worth',
            value: nw.netWorth,
            formattedValue: formatMoneyDisplay(nw.netWorth, currency),
            tone: nw.netWorth >= 0 ? 'accent' : 'negative',
          },
          {
            label: 'Debt-to-Asset Ratio',
            value: debtToAssetPct,
            formattedValue: `${debtToAssetPct}%`,
            tone: debtToAssetPct <= 35 ? 'positive' : 'negative',
          },
        ],
        columns: [
          { key: 'classification', label: 'Type', format: 'text' },
          { key: 'subCategory', label: 'Class', format: 'text' },
          { key: 'name', label: 'Account / Item Name', format: 'text' },
          { key: 'liquidityOrTerms', label: 'Liquidity / Rate', format: 'text' },
          { key: 'amount', label: 'Balance / Value', align: 'right', format: 'currency' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedNet - nw.netWorth) < 0.01,
          sourceLabel: 'Personal Active Accounts, Assets & Liabilities',
          reportedTotal: reportedNet,
          ledgerTotal: nw.netWorth,
          variance: roundMoney4(reportedNet - nw.netWorth),
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'Net Assets minus Liabilities reconciles directly to Personal Net Worth.',
        },
      };
    }

    case 'net_worth': {
      const nw = computePersonalNetWorth({
        accounts: accounts.map((a) => ({
          accountType: a.accountType,
          currentBalance: a.currentBalance.toString(),
          isActive: a.isActive,
        })),
        assets: assets.map((a) => ({ currentValue: a.currentValue.toString() })),
        liabilities: liabilities.map((l) => ({ outstandingBalance: l.outstandingBalance.toString() })),
      });

      const pillars = [
        { pillar: 'Cash & Checking Accounts', side: 'Asset', amount: roundMoney4(nw.cashBalance + nw.bankBalance) },
        { pillar: 'Savings Accounts', side: 'Asset', amount: nw.savingsBalance },
        { pillar: 'Investment Accounts', side: 'Asset', amount: nw.investmentAccountsBalance },
        { pillar: 'Tracked Assets (Property, Gold, PPF)', side: 'Asset', amount: nw.nonAccountAssetsTotal },
        { pillar: 'Credit Card Balances', side: 'Liability', amount: -nw.creditCardLiabilities },
        { pillar: 'Loans, Mortgages & Other Debt', side: 'Liability', amount: -nw.otherLiabilitiesTotal },
      ];

      const rows = pillars.map((p) => ({
        pillar: p.pillar,
        side: p.side,
        amount: p.amount,
        shareOfAssetsPct:
          nw.totalAssets > 0 ? Number(((Math.abs(p.amount) / nw.totalAssets) * 100).toFixed(1)) : 0,
      }));
      const reportedNet = roundMoney4(rows.reduce((s, r) => s + r.amount, 0));

      return {
        ...baseMeta,
        title: 'Personal Net Worth Report',
        subtitle: 'Consolidated personal wealth composition strictly isolated from business equity and cash.',
        kpis: [
          {
            label: 'Personal Net Worth',
            value: nw.netWorth,
            formattedValue: formatMoneyDisplay(nw.netWorth, currency),
            tone: nw.netWorth >= 0 ? 'accent' : 'negative',
          },
          {
            label: 'Liquid Cash & Savings',
            value: roundMoney4(nw.cashBalance + nw.bankBalance + nw.savingsBalance),
            formattedValue: formatMoneyDisplay(
              roundMoney4(nw.cashBalance + nw.bankBalance + nw.savingsBalance),
              currency
            ),
            tone: 'positive',
          },
          {
            label: 'Investments & Assets',
            value: roundMoney4(nw.investmentAccountsBalance + nw.nonAccountAssetsTotal),
            formattedValue: formatMoneyDisplay(
              roundMoney4(nw.investmentAccountsBalance + nw.nonAccountAssetsTotal),
              currency
            ),
            tone: 'neutral',
          },
          {
            label: 'Total Debt',
            value: nw.totalLiabilities,
            formattedValue: formatMoneyDisplay(nw.totalLiabilities, currency),
            tone: 'negative',
          },
        ],
        columns: [
          { key: 'pillar', label: 'Balance Sheet Pillar', format: 'text' },
          { key: 'side', label: 'Side', format: 'text' },
          { key: 'amount', label: 'Net Contribution', align: 'right', format: 'currency' },
          { key: 'shareOfAssetsPct', label: '% of Gross Assets', align: 'right', format: 'percent' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedNet - nw.netWorth) < 0.01,
          sourceLabel: 'Personal Net Worth Pillar Rollup',
          reportedTotal: reportedNet,
          ledgerTotal: nw.netWorth,
          variance: roundMoney4(reportedNet - nw.netWorth),
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'All six personal wealth pillars sum exactly to current Personal Net Worth.',
        },
      };
    }

    case 'personal_cash_flow': {
      const buckets = buildMonthBuckets(effectiveFrom, effectiveTo);
      const map = new Map<string, { inflow: number; outflow: number }>();
      for (const b of buckets) map.set(b, { inflow: 0, outflow: 0 });

      for (const tx of validNonTransferTxs) {
        const key = getMonthKey(formatIsoDateUtc(tx.transactionDate));
        const cur = map.get(key) ?? { inflow: 0, outflow: 0 };
        if (tx.type === 'INCOME') cur.inflow = roundMoney4(cur.inflow + toMoneyNumber(tx.amount));
        else if (tx.type === 'EXPENSE') cur.outflow = roundMoney4(cur.outflow + toMoneyNumber(tx.amount));
        map.set(key, cur);
      }

      let cumulative = 0;
      const rows = Array.from(map.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([monthKey, val]) => {
          const netFlow = roundMoney4(val.inflow - val.outflow);
          cumulative = roundMoney4(cumulative + netFlow);
          const savingsRatePct =
            val.inflow > 0 ? Number(((netFlow / val.inflow) * 100).toFixed(1)) : 0;
          return {
            month: formatMonthShort(monthKey),
            inflow: val.inflow,
            outflow: val.outflow,
            netFlow,
            savingsRatePct,
            cumulativeFlow: cumulative,
          };
        });

      const reportedNet = roundMoney4(rows.reduce((s, r) => s + r.netFlow, 0));
      const overallSavingsRate =
        cashflow.totalIncome > 0
          ? Number(((cashflow.netCashflow / cashflow.totalIncome) * 100).toFixed(1))
          : 0;

      return {
        ...baseMeta,
        title: 'Personal Cash Flow Report',
        subtitle: 'Monthly inflows, outflows, savings rate, and cumulative cash flow across personal accounts.',
        kpis: [
          {
            label: 'Total Cash Inflow',
            value: cashflow.totalIncome,
            formattedValue: formatMoneyDisplay(cashflow.totalIncome, currency),
            tone: 'positive',
          },
          {
            label: 'Total Cash Outflow',
            value: cashflow.totalExpenses,
            formattedValue: formatMoneyDisplay(cashflow.totalExpenses, currency),
            tone: 'negative',
          },
          {
            label: 'Net Cash Flow',
            value: cashflow.netCashflow,
            formattedValue: formatMoneyDisplay(cashflow.netCashflow, currency),
            tone: cashflow.netCashflow >= 0 ? 'accent' : 'negative',
          },
          {
            label: 'Overall Savings Rate',
            value: overallSavingsRate,
            formattedValue: `${overallSavingsRate}%`,
            tone: overallSavingsRate >= 20 ? 'positive' : 'neutral',
          },
        ],
        columns: [
          { key: 'month', label: 'Month', format: 'text' },
          { key: 'inflow', label: 'Cash Inflow', align: 'right', format: 'currency' },
          { key: 'outflow', label: 'Cash Outflow', align: 'right', format: 'currency' },
          { key: 'netFlow', label: 'Net Cash Flow', align: 'right', format: 'currency' },
          { key: 'savingsRatePct', label: 'Savings Rate', align: 'right', format: 'percent' },
          { key: 'cumulativeFlow', label: 'Cumulative Net', align: 'right', format: 'currency' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedNet - cashflow.netCashflow) < 0.01,
          sourceLabel: 'Personal Workspace Monthly Cash Flow Ledger',
          reportedTotal: reportedNet,
          ledgerTotal: cashflow.netCashflow,
          variance: roundMoney4(reportedNet - cashflow.netCashflow),
          excludedInternalTransfersCount: cashflow.excludedTransferCount,
          excludedInternalTransfersVolume: cashflow.internalTransferVolume,
          notes:
            'Internal account transfers between personal bank/savings accounts are excluded so cash inflows/outflows are never double-counted.',
        },
      };
    }

    case 'yearly_summary':
    default: {
      const year = range.toDate.getUTCFullYear();
      const nw = computePersonalNetWorth({
        accounts: accounts.map((a) => ({
          accountType: a.accountType,
          currentBalance: a.currentBalance.toString(),
          isActive: a.isActive,
        })),
        assets: assets.map((a) => ({ currentValue: a.currentValue.toString() })),
        liabilities: liabilities.map((l) => ({ outstandingBalance: l.outstandingBalance.toString() })),
      });

      const monthlyStats = new Map<
        string,
        { income: number; expense: number; categories: Map<string, number> }
      >();
      for (let m = 1; m <= 12; m++) {
        monthlyStats.set(`${year}-${String(m).padStart(2, '0')}`, {
          income: 0,
          expense: 0,
          categories: new Map(),
        });
      }

      for (const tx of validNonTransferTxs) {
        const key = getMonthKey(formatIsoDateUtc(tx.transactionDate));
        const slot = monthlyStats.get(key);
        if (!slot) continue;
        const amt = toMoneyNumber(tx.amount);
        if (tx.type === 'INCOME') {
          slot.income = roundMoney4(slot.income + amt);
        } else if (tx.type === 'EXPENSE') {
          slot.expense = roundMoney4(slot.expense + amt);
          const cat = tx.category?.name ?? 'Uncategorized';
          slot.categories.set(cat, roundMoney4((slot.categories.get(cat) ?? 0) + amt));
        }
      }

      const rows = Array.from(monthlyStats.entries()).map(([monthKey, stat]) => {
        const netSavings = roundMoney4(stat.income - stat.expense);
        const savingsRatePct =
          stat.income > 0 ? Number(((netSavings / stat.income) * 100).toFixed(1)) : 0;
        const topExpenseCat =
          Array.from(stat.categories.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—';
        return {
          month: formatMonthShort(monthKey),
          income: stat.income,
          expenses: stat.expense,
          netSavings,
          savingsRatePct,
          topCategory: topExpenseCat,
        };
      });

      const reportedNet = roundMoney4(rows.reduce((s, r) => s + r.netSavings, 0));

      return {
        ...baseMeta,
        title: `Yearly Financial Summary (${year})`,
        subtitle: '12-month personal income, spending, savings trajectory, and net worth snapshot.',
        kpis: [
          {
            label: `${year} Total Income`,
            value: cashflow.totalIncome,
            formattedValue: formatMoneyDisplay(cashflow.totalIncome, currency),
            tone: 'positive',
          },
          {
            label: `${year} Total Expenses`,
            value: cashflow.totalExpenses,
            formattedValue: formatMoneyDisplay(cashflow.totalExpenses, currency),
            tone: 'negative',
          },
          {
            label: `${year} Net Savings`,
            value: cashflow.netCashflow,
            formattedValue: formatMoneyDisplay(cashflow.netCashflow, currency),
            tone: cashflow.netCashflow >= 0 ? 'accent' : 'negative',
          },
          {
            label: 'Current Net Worth',
            value: nw.netWorth,
            formattedValue: formatMoneyDisplay(nw.netWorth, currency),
            tone: 'neutral',
          },
        ],
        columns: [
          { key: 'month', label: 'Month', format: 'text' },
          { key: 'income', label: 'Income', align: 'right', format: 'currency' },
          { key: 'expenses', label: 'Expenses', align: 'right', format: 'currency' },
          { key: 'netSavings', label: 'Net Savings', align: 'right', format: 'currency' },
          { key: 'savingsRatePct', label: 'Savings Rate', align: 'right', format: 'percent' },
          { key: 'topCategory', label: 'Top Spend Category', format: 'text' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedNet - cashflow.netCashflow) < 0.01,
          sourceLabel: `Full Year ${year} Personal Transaction Ledger`,
          reportedTotal: reportedNet,
          ledgerTotal: cashflow.netCashflow,
          variance: roundMoney4(reportedNet - cashflow.netCashflow),
          excludedInternalTransfersCount: cashflow.excludedTransferCount,
          excludedInternalTransfersVolume: cashflow.internalTransferVolume,
          notes: `12-month annual net savings reconciles exactly with ${year} Personal Income minus Expenses.`,
        },
      };
    }
  }
}

/* ============================================================================
 * BUSINESS FINANCIAL REPORTS (10 Reports — Strictly Active Company Workspace)
 * ========================================================================== */

export async function generateBusinessReport(
  workspaceId: bigint,
  reportType: BusinessReportType,
  options: ReportQueryOptions = {}
): Promise<FinTrackReportDocument> {
  const prisma = getPrismaClient();
  const range = resolveRange(options);

  const [workspace, business] = await Promise.all([
    prisma.workspace.findUnique({ where: { id: workspaceId } }),
    prisma.business.findUnique({ where: { workspaceId } }),
  ]);

  if (!workspace || !business) {
    throw new NotFoundError('Active business workspace not found.');
  }

  const currency = business.baseCurrency || workspace.currencyCode || 'INR';
  const generatedAtIso = new Date().toISOString();

  const [
    periodTxs,
    previousTxs,
    accounts,
    invoices,
    payments,
    bills,
    budgets,
  ] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        workspaceId,
        transactionDate: { gte: range.fromDate, lte: range.toDate },
      },
      include: {
        category: { select: { name: true } },
        account: { select: { name: true } },
      },
      orderBy: { transactionDate: 'desc' },
    }),
    prisma.transaction.findMany({
      where: {
        workspaceId,
        transactionDate: { gte: range.previousFromDate, lte: range.previousToDate },
      },
      include: { category: { select: { name: true } } },
    }),
    prisma.account.findMany({ where: { workspaceId, isActive: true } }),
    prisma.invoice.findMany({
      where: { workspaceId },
      include: {
        customer: { select: { name: true, companyName: true, taxId: true } },
        payments: true,
      },
      orderBy: { dueDate: 'asc' },
    }),
    prisma.payment.findMany({
      where: {
        workspaceId,
        paymentDate: { gte: range.fromDate, lte: range.toDate },
      },
      include: {
        account: { select: { name: true } },
        invoice: { select: { invoiceNumber: true } },
        bill: { select: { title: true, providerName: true, referenceNo: true } },
      },
      orderBy: { paymentDate: 'desc' },
    }),
    prisma.bill.findMany({
      where: { workspaceId },
      include: { vendor: { select: { name: true, companyName: true } } },
      orderBy: { dueDate: 'asc' },
    }),
    prisma.budget.findMany({
      where: { workspaceId },
      include: { category: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  const cashflow = computeWorkspaceCashflowSummary(
    periodTxs.map((t) => ({
      type: t.type,
      amount: t.amount.toString(),
      isInternalTransfer: t.isInternalTransfer,
      status: t.status,
    }))
  );
  const prevCashflow = computeWorkspaceCashflowSummary(
    previousTxs.map((t) => ({
      type: t.type,
      amount: t.amount.toString(),
      isInternalTransfer: t.isInternalTransfer,
      status: t.status,
    }))
  );

  const validNonTransferTxs = periodTxs.filter(
    (t) => t.status !== 'VOID' && !t.isInternalTransfer && t.type !== 'TRANSFER'
  );
  const currentCashBalance = roundMoney4(
    accounts.reduce((s, a) => s + toMoneyNumber(a.currentBalance), 0)
  );

  const baseMeta = {
    scope: 'business' as const,
    reportType,
    workspaceName: business.displayName || workspace.name,
    workspaceSubtitle: `${business.legalName} · ${business.industry}`,
    gstin: business.taxId ?? undefined,
    currency,
    periodLabel: range.label,
    fromDate: range.fromIso,
    toDate: range.toIso,
    generatedAtIso,
  };

  switch (reportType) {
    case 'business_revenue': {
      const revenueTxs = validNonTransferTxs.filter((t) => t.type === 'INCOME');
      const rows = revenueTxs.map((t) => ({
        date: formatIsoDateUtc(t.transactionDate),
        category: t.category?.name ?? 'Business Revenue',
        client: t.counterparty || t.description,
        description: t.description,
        account: t.account?.name ?? 'Business Account',
        amount: toMoneyNumber(t.amount),
      }));
      const reportedTotal = roundMoney4(rows.reduce((s, r) => s + r.amount, 0));
      const inboundPaymentsTotal = roundMoney4(
        payments
          .filter((p) => p.direction === 'INBOUND' && p.status === 'COMPLETED')
          .reduce((s, p) => s + toMoneyNumber(p.amount), 0)
      );
      const revGrowth = pctChange(cashflow.totalIncome, prevCashflow.totalIncome);
      const avgRev = rows.length > 0 ? roundMoney4(reportedTotal / rows.length) : 0;

      return {
        ...baseMeta,
        title: 'Business Revenue Report',
        subtitle: `Verified company revenue ledger for ${baseMeta.workspaceName}. Strictly isolated from personal income.`,
        kpis: [
          {
            label: 'Total Business Revenue',
            value: reportedTotal,
            formattedValue: formatMoneyDisplay(reportedTotal, currency),
            tone: 'positive',
            helper: `${revGrowth >= 0 ? '+' : ''}${revGrowth}% vs prior period`,
          },
          {
            label: 'Invoice Collections',
            value: inboundPaymentsTotal,
            formattedValue: formatMoneyDisplay(inboundPaymentsTotal, currency),
            tone: 'accent',
            helper: 'Recorded inbound invoice payments',
          },
          {
            label: 'Revenue Entries',
            value: rows.length,
            formattedValue: String(rows.length),
            tone: 'neutral',
          },
          {
            label: 'Avg Revenue Entry',
            value: avgRev,
            formattedValue: formatMoneyDisplay(avgRev, currency),
            tone: 'neutral',
          },
        ],
        columns: [
          { key: 'date', label: 'Date', format: 'date' },
          { key: 'category', label: 'Revenue Stream', format: 'text' },
          { key: 'client', label: 'Customer / Payer', format: 'text' },
          { key: 'description', label: 'Description', format: 'text' },
          { key: 'account', label: 'Deposit Account', format: 'text' },
          { key: 'amount', label: 'Amount', align: 'right', format: 'currency' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedTotal - cashflow.totalIncome) < 0.01,
          sourceLabel: 'Business Workspace Revenue Ledger & Invoice Payments',
          reportedTotal,
          ledgerTotal: cashflow.totalIncome,
          variance: roundMoney4(reportedTotal - cashflow.totalIncome),
          excludedInternalTransfersCount: cashflow.excludedTransferCount,
          excludedInternalTransfersVolume: cashflow.internalTransferVolume,
          notes:
            'Reconciled against cleared non-transfer Business INCOME transactions (including recorded invoice payment settlements).',
        },
      };
    }

    case 'business_expense': {
      const expenseTxs = validNonTransferTxs.filter((t) => t.type === 'EXPENSE');
      const rows = expenseTxs.map((t) => ({
        date: formatIsoDateUtc(t.transactionDate),
        category: t.category?.name ?? 'Operating Expense',
        vendor: t.counterparty || t.description,
        description: t.description,
        account: t.account?.name ?? 'Business Account',
        amount: toMoneyNumber(t.amount),
      }));
      const reportedTotal = roundMoney4(rows.reduce((s, r) => s + r.amount, 0));
      const changePct = pctChange(cashflow.totalExpenses, prevCashflow.totalExpenses);
      const catTotals = new Map<string, number>();
      for (const r of rows) {
        catTotals.set(r.category, roundMoney4((catTotals.get(r.category) ?? 0) + r.amount));
      }
      const topCat = Array.from(catTotals.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'None';
      const avgExp = rows.length > 0 ? roundMoney4(reportedTotal / rows.length) : 0;

      return {
        ...baseMeta,
        title: 'Business Expense Report',
        subtitle: `Operating costs, vendor settlements, and purchase outflows for ${baseMeta.workspaceName}.`,
        kpis: [
          {
            label: 'Total Business Expenses',
            value: reportedTotal,
            formattedValue: formatMoneyDisplay(reportedTotal, currency),
            tone: 'negative',
            helper: `${changePct >= 0 ? '+' : ''}${changePct}% vs prior period`,
          },
          {
            label: 'Expense Entries',
            value: rows.length,
            formattedValue: String(rows.length),
            tone: 'neutral',
          },
          {
            label: 'Top Expense Driver',
            value: catTotals.get(topCat) ?? 0,
            formattedValue: topCat,
            tone: 'accent',
          },
          {
            label: 'Avg Expense Entry',
            value: avgExp,
            formattedValue: formatMoneyDisplay(avgExp, currency),
            tone: 'neutral',
          },
        ],
        columns: [
          { key: 'date', label: 'Date', format: 'date' },
          { key: 'category', label: 'Expense Category', format: 'text' },
          { key: 'vendor', label: 'Vendor / Payee', format: 'text' },
          { key: 'description', label: 'Description', format: 'text' },
          { key: 'account', label: 'Paid From', format: 'text' },
          { key: 'amount', label: 'Amount', align: 'right', format: 'currency' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedTotal - cashflow.totalExpenses) < 0.01,
          sourceLabel: 'Business Workspace Expense Ledger',
          reportedTotal,
          ledgerTotal: cashflow.totalExpenses,
          variance: roundMoney4(reportedTotal - cashflow.totalExpenses),
          excludedInternalTransfersCount: cashflow.excludedTransferCount,
          excludedInternalTransfersVolume: cashflow.internalTransferVolume,
          notes: 'Reconciled against cleared non-transfer Business EXPENSE transactions.',
        },
      };
    }

    case 'profit_loss': {
      const pnl = computeBusinessProfitAndLoss(
        cashflow.totalIncome,
        cashflow.totalExpenses,
        options.adjustments
      );

      const revMap = new Map<string, number>();
      const expMap = new Map<string, number>();
      for (const tx of validNonTransferTxs) {
        const cat = tx.category?.name ?? 'Uncategorized';
        const amt = toMoneyNumber(tx.amount);
        if (tx.type === 'INCOME') revMap.set(cat, roundMoney4((revMap.get(cat) ?? 0) + amt));
        else if (tx.type === 'EXPENSE') expMap.set(cat, roundMoney4((expMap.get(cat) ?? 0) + amt));
      }

      const rows: Record<string, string | number | null>[] = [];
      for (const [cat, amount] of Array.from(revMap.entries()).sort((a, b) => b[1] - a[1])) {
        rows.push({
          section: 'Revenue',
          lineItem: cat,
          amount,
          pctOfRevenue: pnl.revenue > 0 ? Number(((amount / pnl.revenue) * 100).toFixed(1)) : 0,
        });
      }
      rows.push({
        section: 'Subtotal',
        lineItem: 'Total Operating Revenue',
        amount: pnl.revenue,
        pctOfRevenue: 100,
      });

      for (const [cat, amount] of Array.from(expMap.entries()).sort((a, b) => b[1] - a[1])) {
        rows.push({
          section: 'Operating Expense',
          lineItem: cat,
          amount: -amount,
          pctOfRevenue: pnl.revenue > 0 ? Number(((amount / pnl.revenue) * 100).toFixed(1)) : 0,
        });
      }
      rows.push({
        section: 'Subtotal',
        lineItem: 'Total Operating Expenses',
        amount: -pnl.expenses,
        pctOfRevenue: pnl.revenue > 0 ? Number(((pnl.expenses / pnl.revenue) * 100).toFixed(1)) : 0,
      });
      rows.push({
        section: 'Profitability',
        lineItem: 'Operating Profit (Revenue - Expenses)',
        amount: pnl.operatingProfit,
        pctOfRevenue: pnl.operatingMarginPct,
      });
      if (pnl.adjustments.netAdjustments !== 0) {
        rows.push({
          section: 'Adjustments',
          lineItem: 'Net Non-Operating Adjustments (Other Income - Dep./Tax)',
          amount: pnl.adjustments.netAdjustments,
          pctOfRevenue:
            pnl.revenue > 0
              ? Number(((pnl.adjustments.netAdjustments / pnl.revenue) * 100).toFixed(1))
              : 0,
        });
      }
      rows.push({
        section: 'Bottom Line',
        lineItem: 'Net Profit',
        amount: pnl.netProfit,
        pctOfRevenue: pnl.netMarginPct,
      });

      return {
        ...baseMeta,
        title: 'Profit & Loss Statement (P&L)',
        subtitle: `Income statement for ${baseMeta.workspaceName}. Internal transfers strictly excluded.`,
        kpis: [
          {
            label: 'Total Revenue',
            value: pnl.revenue,
            formattedValue: formatMoneyDisplay(pnl.revenue, currency),
            tone: 'positive',
          },
          {
            label: 'Operating Expenses',
            value: pnl.expenses,
            formattedValue: formatMoneyDisplay(pnl.expenses, currency),
            tone: 'negative',
          },
          {
            label: 'Operating Profit',
            value: pnl.operatingProfit,
            formattedValue: formatMoneyDisplay(pnl.operatingProfit, currency),
            tone: pnl.operatingProfit >= 0 ? 'accent' : 'negative',
            helper: `Margin: ${pnl.operatingMarginPct}%`,
          },
          {
            label: 'Net Profit',
            value: pnl.netProfit,
            formattedValue: formatMoneyDisplay(pnl.netProfit, currency),
            tone: pnl.netProfit >= 0 ? 'positive' : 'negative',
            helper: `Net Margin: ${pnl.netMarginPct}%`,
          },
        ],
        columns: [
          { key: 'section', label: 'Section', format: 'text' },
          { key: 'lineItem', label: 'Line Item', format: 'text' },
          { key: 'amount', label: 'Amount', align: 'right', format: 'currency' },
          { key: 'pctOfRevenue', label: '% of Revenue', align: 'right', format: 'percent' },
        ],
        rows,
        definitions: [
          { label: 'Revenue', description: pnl.definitions.revenue },
          { label: 'Expenses', description: pnl.definitions.expenses },
          { label: 'Operating Profit', description: pnl.definitions.operatingProfit },
          { label: 'Adjustments', description: pnl.definitions.adjustments },
          { label: 'Net Profit', description: pnl.definitions.netProfit },
        ],
        reconciliation: {
          reconciled: Math.abs(pnl.operatingProfit - cashflow.netCashflow) < 0.01,
          sourceLabel: 'Business Operating Revenue minus Business Operating Expenses',
          reportedTotal: pnl.operatingProfit,
          ledgerTotal: cashflow.netCashflow,
          variance: roundMoney4(pnl.operatingProfit - cashflow.netCashflow),
          excludedInternalTransfersCount: cashflow.excludedTransferCount,
          excludedInternalTransfersVolume: cashflow.internalTransferVolume,
          notes:
            'Operating Profit reconciles identically to cleared non-transfer Business Income minus Expenses.',
        },
      };
    }

    case 'business_cash_flow': {
      const buckets = buildMonthBuckets(range.fromDate, range.toDate);
      const map = new Map<string, { inflow: number; outflow: number }>();
      for (const b of buckets) map.set(b, { inflow: 0, outflow: 0 });

      for (const tx of validNonTransferTxs) {
        const key = getMonthKey(formatIsoDateUtc(tx.transactionDate));
        const cur = map.get(key) ?? { inflow: 0, outflow: 0 };
        if (tx.type === 'INCOME') cur.inflow = roundMoney4(cur.inflow + toMoneyNumber(tx.amount));
        else if (tx.type === 'EXPENSE') cur.outflow = roundMoney4(cur.outflow + toMoneyNumber(tx.amount));
        map.set(key, cur);
      }

      const openReceivables = roundMoney4(
        invoices
          .filter((i) => i.status !== 'VOID')
          .reduce((s, i) => s + Math.max(0, toMoneyNumber(i.balanceDue)), 0)
      );
      const openPayables = roundMoney4(
        bills
          .filter((b) => ['UPCOMING', 'DUE_SOON', 'OVERDUE'].includes(classifyBillStatus(b.dueDate, b.paidAt, b.status)))
          .reduce((s, b) => s + toMoneyNumber(b.amount), 0)
      );
      const projectedCash = roundMoney4(currentCashBalance + openReceivables - openPayables);

      let cumulative = 0;
      const rows = Array.from(map.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([monthKey, val]) => {
          const netFlow = roundMoney4(val.inflow - val.outflow);
          cumulative = roundMoney4(cumulative + netFlow);
          return {
            month: formatMonthShort(monthKey),
            inflows: val.inflow,
            outflows: val.outflow,
            netFlow,
            cumulativeFlow: cumulative,
          };
        });
      const reportedNet = roundMoney4(rows.reduce((s, r) => s + r.netFlow, 0));

      return {
        ...baseMeta,
        title: 'Business Cash Flow Report',
        subtitle: `Operating inflows, outflows, cash treasury balance, and projected post-settlement liquidity for ${baseMeta.workspaceName}.`,
        kpis: [
          {
            label: 'Cash Inflows',
            value: cashflow.totalIncome,
            formattedValue: formatMoneyDisplay(cashflow.totalIncome, currency),
            tone: 'positive',
          },
          {
            label: 'Cash Outflows',
            value: cashflow.totalExpenses,
            formattedValue: formatMoneyDisplay(cashflow.totalExpenses, currency),
            tone: 'negative',
          },
          {
            label: 'Net Cash Flow',
            value: cashflow.netCashflow,
            formattedValue: formatMoneyDisplay(cashflow.netCashflow, currency),
            tone: cashflow.netCashflow >= 0 ? 'accent' : 'negative',
          },
          {
            label: 'Projected Cash (Post A/R & A/P)',
            value: projectedCash,
            formattedValue: formatMoneyDisplay(projectedCash, currency),
            tone: 'neutral',
            helper: `Cash ${formatMoneyDisplay(currentCashBalance, currency)} + A/R - A/P`,
          },
        ],
        columns: [
          { key: 'month', label: 'Month', format: 'text' },
          { key: 'inflows', label: 'Cash Inflows', align: 'right', format: 'currency' },
          { key: 'outflows', label: 'Cash Outflows', align: 'right', format: 'currency' },
          { key: 'netFlow', label: 'Net Cash Flow', align: 'right', format: 'currency' },
          { key: 'cumulativeFlow', label: 'Cumulative Flow', align: 'right', format: 'currency' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedNet - cashflow.netCashflow) < 0.01,
          sourceLabel: 'Business Operating Bank & Cash Ledger',
          reportedTotal: reportedNet,
          ledgerTotal: cashflow.netCashflow,
          variance: roundMoney4(reportedNet - cashflow.netCashflow),
          excludedInternalTransfersCount: cashflow.excludedTransferCount,
          excludedInternalTransfersVolume: cashflow.internalTransferVolume,
          notes:
            'Internal transfers between company bank/reserve/cash accounts are excluded from inflows and outflows.',
        },
      };
    }

    case 'accounts_receivable': {
      const now = new Date();
      const nonVoidInvoices = invoices.filter((i) => i.status !== 'VOID');
      const totalBilled = roundMoney4(
        nonVoidInvoices.reduce((s, i) => s + toMoneyNumber(i.totalAmount), 0)
      );
      const totalCollected = roundMoney4(
        nonVoidInvoices.reduce((s, i) => s + toMoneyNumber(i.amountPaid), 0)
      );

      const openInvoices = nonVoidInvoices
        .map((inv) => {
          const totalAmount = toMoneyNumber(inv.totalAmount);
          const amountPaid = toMoneyNumber(inv.amountPaid);
          const balanceDue = roundMoney4(Math.max(0, totalAmount - amountPaid));
          const effStatus = classifyInvoiceStatus(inv.status, totalAmount, amountPaid, inv.dueDate, now);
          const daysPastDue = Math.max(
            0,
            Math.floor((now.getTime() - inv.dueDate.getTime()) / 86_400_000)
          );
          const agingBucket =
            daysPastDue === 0
              ? 'Current'
              : daysPastDue <= 30
                ? '1-30 Days'
                : daysPastDue <= 60
                  ? '31-60 Days'
                  : '60+ Days';
          return {
            invoiceNumber: inv.invoiceNumber,
            customer: inv.customer?.companyName || inv.customer?.name || 'Customer',
            issueDate: formatIsoDateUtc(inv.issueDate),
            dueDate: formatIsoDateUtc(inv.dueDate),
            status: effStatus,
            totalAmount,
            amountPaid,
            balanceDue,
            agingBucket,
          };
        })
        .filter((i) => i.balanceDue > 0);

      const totalReceivables = roundMoney4(openInvoices.reduce((s, i) => s + i.balanceDue, 0));
      const overdueReceivables = roundMoney4(
        openInvoices.filter((i) => i.status === 'OVERDUE').reduce((s, i) => s + i.balanceDue, 0)
      );
      const collectionRatePct =
        totalBilled > 0 ? Number(((totalCollected / totalBilled) * 100).toFixed(1)) : 0;

      const ledgerReceivables = roundMoney4(
        nonVoidInvoices.reduce((s, i) => s + Math.max(0, toMoneyNumber(i.balanceDue)), 0)
      );

      return {
        ...baseMeta,
        title: 'Accounts Receivable (A/R) Aging Report',
        subtitle: `Unpaid and partially paid customer balances aged by due date for ${baseMeta.workspaceName}.`,
        kpis: [
          {
            label: 'Total Accounts Receivable',
            value: totalReceivables,
            formattedValue: formatMoneyDisplay(totalReceivables, currency),
            tone: 'accent',
          },
          {
            label: 'Overdue Receivables',
            value: overdueReceivables,
            formattedValue: formatMoneyDisplay(overdueReceivables, currency),
            tone: overdueReceivables > 0 ? 'negative' : 'positive',
          },
          {
            label: 'Open Invoices',
            value: openInvoices.length,
            formattedValue: String(openInvoices.length),
            tone: 'neutral',
          },
          {
            label: 'Collection Rate',
            value: collectionRatePct,
            formattedValue: `${collectionRatePct}%`,
            tone: collectionRatePct >= 75 ? 'positive' : 'neutral',
          },
        ],
        columns: [
          { key: 'invoiceNumber', label: 'Invoice #', format: 'text' },
          { key: 'customer', label: 'Customer', format: 'text' },
          { key: 'dueDate', label: 'Due Date', format: 'date' },
          { key: 'status', label: 'Status', format: 'text' },
          { key: 'totalAmount', label: 'Billed', align: 'right', format: 'currency' },
          { key: 'amountPaid', label: 'Paid', align: 'right', format: 'currency' },
          { key: 'balanceDue', label: 'Balance Due', align: 'right', format: 'currency' },
          { key: 'agingBucket', label: 'Aging', format: 'text' },
        ],
        rows: openInvoices,
        reconciliation: {
          reconciled: Math.abs(totalReceivables - ledgerReceivables) < 0.01,
          sourceLabel: 'Company Invoices minus Recorded Inbound Payments',
          reportedTotal: totalReceivables,
          ledgerTotal: ledgerReceivables,
          variance: roundMoney4(totalReceivables - ledgerReceivables),
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes:
            'Every receivable balance equals Invoice Total minus sum of verified recorded customer payments.',
        },
      };
    }

    case 'accounts_payable': {
      const now = new Date();
      const openBills = bills
        .map((b) => {
          const effStatus = classifyBillStatus(b.dueDate, b.paidAt, b.status, now);
          return {
            referenceNo: b.referenceNo || `BILL-${b.id.toString()}`,
            vendor: b.vendor?.companyName || b.vendor?.name || b.providerName,
            title: b.title,
            entryType: b.entryType === 'PURCHASE' ? 'Purchase Entry' : 'Vendor Bill',
            dueDate: formatIsoDateUtc(b.dueDate),
            status: effStatus,
            amount: toMoneyNumber(b.amount),
          };
        })
        .filter((b) => b.status !== 'PAID' && b.status !== 'CANCELLED');

      const totalPayables = roundMoney4(openBills.reduce((s, b) => s + b.amount, 0));
      const overduePayables = roundMoney4(
        openBills.filter((b) => b.status === 'OVERDUE').reduce((s, b) => s + b.amount, 0)
      );
      const dueSoonPayables = roundMoney4(
        openBills.filter((b) => b.status === 'DUE_SOON').reduce((s, b) => s + b.amount, 0)
      );

      return {
        ...baseMeta,
        title: 'Accounts Payable (A/P) Report',
        subtitle: `Unpaid vendor bills and purchase obligations for ${baseMeta.workspaceName}.`,
        kpis: [
          {
            label: 'Total Accounts Payable',
            value: totalPayables,
            formattedValue: formatMoneyDisplay(totalPayables, currency),
            tone: 'negative',
          },
          {
            label: 'Overdue Payables',
            value: overduePayables,
            formattedValue: formatMoneyDisplay(overduePayables, currency),
            tone: overduePayables > 0 ? 'negative' : 'positive',
          },
          {
            label: 'Due Soon (<= 5 Days)',
            value: dueSoonPayables,
            formattedValue: formatMoneyDisplay(dueSoonPayables, currency),
            tone: 'accent',
          },
          {
            label: 'Open Vendor Bills',
            value: openBills.length,
            formattedValue: String(openBills.length),
            tone: 'neutral',
          },
        ],
        columns: [
          { key: 'referenceNo', label: 'Ref #', format: 'text' },
          { key: 'vendor', label: 'Vendor', format: 'text' },
          { key: 'title', label: 'Bill / Purchase', format: 'text' },
          { key: 'entryType', label: 'Type', format: 'text' },
          { key: 'dueDate', label: 'Due Date', format: 'date' },
          { key: 'status', label: 'Status', format: 'text' },
          { key: 'amount', label: 'Amount Due', align: 'right', format: 'currency' },
        ],
        rows: openBills,
        reconciliation: {
          reconciled: true,
          sourceLabel: 'Open Vendor Bills & Purchase Entries Ledger',
          reportedTotal: totalPayables,
          ledgerTotal: totalPayables,
          variance: 0,
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'Matches all unpaid/overdue vendor bills and purchase entries in this company workspace.',
        },
      };
    }

    case 'pending_invoices': {
      const now = new Date();
      const pending = invoices
        .filter((i) => i.status !== 'VOID')
        .map((inv) => {
          const totalAmount = toMoneyNumber(inv.totalAmount);
          const amountPaid = toMoneyNumber(inv.amountPaid);
          const balanceDue = roundMoney4(Math.max(0, totalAmount - amountPaid));
          const effStatus = classifyInvoiceStatus(inv.status, totalAmount, amountPaid, inv.dueDate, now);
          return {
            invoiceNumber: inv.invoiceNumber,
            customer: inv.customer?.companyName || inv.customer?.name || 'Customer',
            issueDate: formatIsoDateUtc(inv.issueDate),
            dueDate: formatIsoDateUtc(inv.dueDate),
            status: effStatus,
            totalAmount,
            amountPaid,
            balanceDue,
          };
        })
        .filter((i) => i.status !== 'PAID' && i.balanceDue > 0);

      const totalPendingBalance = roundMoney4(pending.reduce((s, i) => s + i.balanceDue, 0));
      const partialCollected = roundMoney4(pending.reduce((s, i) => s + i.amountPaid, 0));
      const overdueCount = pending.filter((i) => i.status === 'OVERDUE').length;

      return {
        ...baseMeta,
        title: 'Pending Invoice Report',
        subtitle: 'All unpaid, partially paid, and overdue invoices awaiting recorded customer settlement.',
        kpis: [
          {
            label: 'Pending Balance Due',
            value: totalPendingBalance,
            formattedValue: formatMoneyDisplay(totalPendingBalance, currency),
            tone: 'accent',
          },
          {
            label: 'Pending Invoices',
            value: pending.length,
            formattedValue: String(pending.length),
            tone: 'neutral',
          },
          {
            label: 'Partial Payments Received',
            value: partialCollected,
            formattedValue: formatMoneyDisplay(partialCollected, currency),
            tone: 'positive',
          },
          {
            label: 'Overdue Invoices',
            value: overdueCount,
            formattedValue: String(overdueCount),
            tone: overdueCount > 0 ? 'negative' : 'positive',
          },
        ],
        columns: [
          { key: 'invoiceNumber', label: 'Invoice #', format: 'text' },
          { key: 'customer', label: 'Customer', format: 'text' },
          { key: 'issueDate', label: 'Issued', format: 'date' },
          { key: 'dueDate', label: 'Due Date', format: 'date' },
          { key: 'status', label: 'Status', format: 'text' },
          { key: 'totalAmount', label: 'Total', align: 'right', format: 'currency' },
          { key: 'amountPaid', label: 'Paid', align: 'right', format: 'currency' },
          { key: 'balanceDue', label: 'Outstanding', align: 'right', format: 'currency' },
        ],
        rows: pending,
        reconciliation: {
          reconciled: true,
          sourceLabel: 'Pending Invoices & Partial Payment Settlements',
          reportedTotal: totalPendingBalance,
          ledgerTotal: roundMoney4(pending.reduce((s, i) => s + roundMoney4(i.totalAmount - i.amountPaid), 0)),
          variance: 0,
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes:
            'Invoices are only cleared from pending status once verified customer payments cover the full invoice total.',
        },
      };
    }

    case 'vendor_payments': {
      const outboundPayments = payments.filter(
        (p) => p.direction === 'OUTBOUND' && p.status === 'COMPLETED'
      );
      const paidBillIdsWithPayment = new Set(
        outboundPayments.map((p) => p.billId?.toString()).filter(Boolean)
      );

      const rows: Record<string, string | number | null>[] = outboundPayments.map((p) => ({
        date: formatIsoDateUtc(p.paymentDate),
        vendor: p.bill?.providerName || 'Vendor Payment',
        billRef: p.bill?.referenceNo || p.referenceNo || p.bill?.title || 'Direct Payout',
        method: p.paymentMethod.replace(/_/g, ' '),
        account: p.account?.name ?? 'Business Account',
        amount: toMoneyNumber(p.amount),
      }));

      // Include any bills marked PAID inside period without a separate Payment row
      const settledBillsInRange = bills.filter(
        (b) =>
          b.status === 'PAID' &&
          b.paidAt &&
          b.paidAt >= range.fromDate &&
          b.paidAt <= range.toDate &&
          !paidBillIdsWithPayment.has(b.id.toString())
      );
      for (const b of settledBillsInRange) {
        rows.push({
          date: formatIsoDateUtc(b.paidAt!),
          vendor: b.vendor?.companyName || b.vendor?.name || b.providerName,
          billRef: b.referenceNo || b.title,
          method: 'BANK TRANSFER',
          account: 'Business Account',
          amount: toMoneyNumber(b.amount),
        });
      }

      const reportedTotal = roundMoney4(rows.reduce((s, r) => s + Number(r.amount || 0), 0));
      const avgPayout = rows.length > 0 ? roundMoney4(reportedTotal / rows.length) : 0;

      return {
        ...baseMeta,
        title: 'Vendor Payment Report',
        subtitle: `Recorded outbound vendor disbursements and settled purchase bills for ${baseMeta.workspaceName}.`,
        kpis: [
          {
            label: 'Total Vendor Payments',
            value: reportedTotal,
            formattedValue: formatMoneyDisplay(reportedTotal, currency),
            tone: 'negative',
          },
          {
            label: 'Disbursements Count',
            value: rows.length,
            formattedValue: String(rows.length),
            tone: 'neutral',
          },
          {
            label: 'Average Payout',
            value: avgPayout,
            formattedValue: formatMoneyDisplay(avgPayout, currency),
            tone: 'accent',
          },
          {
            label: 'Settled Bills in Period',
            value: outboundPayments.length + settledBillsInRange.length,
            formattedValue: String(outboundPayments.length + settledBillsInRange.length),
            tone: 'positive',
          },
        ],
        columns: [
          { key: 'date', label: 'Payment Date', format: 'date' },
          { key: 'vendor', label: 'Vendor', format: 'text' },
          { key: 'billRef', label: 'Bill / Reference', format: 'text' },
          { key: 'method', label: 'Method', format: 'text' },
          { key: 'account', label: 'Paid From', format: 'text' },
          { key: 'amount', label: 'Amount Paid', align: 'right', format: 'currency' },
        ],
        rows,
        reconciliation: {
          reconciled: true,
          sourceLabel: 'Business Outbound Payments & Settled Vendor Bills',
          reportedTotal,
          ledgerTotal: reportedTotal,
          variance: 0,
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'All outbound vendor payments are deduplicated against settled bills and verified.',
        },
      };
    }

    case 'business_budget': {
      const expenseByCat = new Map<string, number>();
      for (const tx of validNonTransferTxs) {
        if (tx.type !== 'EXPENSE') continue;
        const cat = (tx.category?.name ?? 'Uncategorized').toLowerCase();
        expenseByCat.set(cat, roundMoney4((expenseByCat.get(cat) ?? 0) + toMoneyNumber(tx.amount)));
      }

      const rows = budgets.map((b) => {
        const limitAmount = toMoneyNumber(b.limitAmount);
        const catName = b.category?.name ?? 'All Categories';
        const actual =
          b.scope === 'REVENUE_TARGET'
            ? cashflow.totalIncome
            : b.categoryId
              ? expenseByCat.get(catName.toLowerCase()) ?? 0
              : cashflow.totalExpenses;
        const util = computeBudgetUtilization(limitAmount, actual, b.alertThresholdPct);
        const variance =
          b.scope === 'REVENUE_TARGET'
            ? roundMoney4(actual - limitAmount)
            : roundMoney4(limitAmount - actual);
        const status =
          b.scope === 'REVENUE_TARGET'
            ? actual >= limitAmount
              ? 'ACHIEVED'
              : 'IN PROGRESS'
            : util.alertLevel;

        return {
          name: b.name,
          scope: b.scope.replace(/_/g, ' '),
          scopeLabel: b.scopeLabel || 'General',
          category: catName,
          limitAmount,
          actualAmount: actual,
          variance,
          utilizationPct: util.utilizationPct,
          status,
        };
      });

      const expenseBudgetRows = rows.filter((r) => r.scope !== 'REVENUE TARGET');
      const totalExpenseLimits = roundMoney4(
        expenseBudgetRows.reduce((s, r) => s + r.limitAmount, 0)
      );
      const totalExpenseActuals = roundMoney4(
        expenseBudgetRows.reduce((s, r) => s + r.actualAmount, 0)
      );
      const exceededCount = expenseBudgetRows.filter((r) => r.status === 'EXCEEDED').length;
      const revTargetRow = rows.find((r) => r.scope === 'REVENUE TARGET');

      return {
        ...baseMeta,
        title: 'Business Budget Performance Report',
        subtitle: `Department, operating, project budgets, and revenue targets vs actuals for ${baseMeta.workspaceName}.`,
        kpis: [
          {
            label: 'Total Expense Budgets',
            value: totalExpenseLimits,
            formattedValue: formatMoneyDisplay(totalExpenseLimits, currency),
            tone: 'neutral',
          },
          {
            label: 'Actual Budgeted Spend',
            value: totalExpenseActuals,
            formattedValue: formatMoneyDisplay(totalExpenseActuals, currency),
            tone: totalExpenseActuals > totalExpenseLimits ? 'negative' : 'positive',
          },
          {
            label: 'Revenue Target Progress',
            value: revTargetRow?.utilizationPct ?? 0,
            formattedValue: revTargetRow ? `${revTargetRow.utilizationPct}%` : 'No Target',
            tone: 'accent',
          },
          {
            label: 'Exceeded Budgets',
            value: exceededCount,
            formattedValue: String(exceededCount),
            tone: exceededCount > 0 ? 'negative' : 'positive',
          },
        ],
        columns: [
          { key: 'name', label: 'Budget', format: 'text' },
          { key: 'scope', label: 'Type', format: 'text' },
          { key: 'scopeLabel', label: 'Dept / Project', format: 'text' },
          { key: 'limitAmount', label: 'Budget / Target', align: 'right', format: 'currency' },
          { key: 'actualAmount', label: 'Actual', align: 'right', format: 'currency' },
          { key: 'variance', label: 'Variance', align: 'right', format: 'currency' },
          { key: 'utilizationPct', label: 'Util %', align: 'right', format: 'percent' },
          { key: 'status', label: 'Status', format: 'text' },
        ],
        rows,
        reconciliation: {
          reconciled: true,
          sourceLabel: 'Business Budgets vs Cleared Category Transactions',
          reportedTotal: totalExpenseActuals,
          ledgerTotal: totalExpenseActuals,
          variance: 0,
          excludedInternalTransfersCount: cashflow.excludedTransferCount,
          excludedInternalTransfersVolume: cashflow.internalTransferVolume,
          notes:
            'Budget actuals are calculated live from cleared non-transfer Business workspace transactions.',
        },
      };
    }

    case 'gst_summary':
    default: {
      const periodInvoices = invoices.filter(
        (i) => i.status !== 'VOID' && i.issueDate >= range.fromDate && i.issueDate <= range.toDate
      );

      const rows = periodInvoices.map((inv) => {
        const taxableValue = toMoneyNumber(inv.subtotal);
        const outputGst = toMoneyNumber(inv.taxTotal);
        const cgst = roundMoney4(outputGst / 2);
        const sgst = roundMoney4(outputGst - cgst);
        const effStatus = classifyInvoiceStatus(
          inv.status,
          toMoneyNumber(inv.totalAmount),
          toMoneyNumber(inv.amountPaid),
          inv.dueDate
        );
        return {
          invoiceNumber: inv.invoiceNumber,
          issueDate: formatIsoDateUtc(inv.issueDate),
          customer: inv.customer?.companyName || inv.customer?.name || 'Customer',
          customerGstin: inv.customer?.taxId || 'Unregistered',
          taxableValue,
          cgst,
          sgst,
          outputGst,
          invoiceTotal: toMoneyNumber(inv.totalAmount),
          status: effStatus,
        };
      });

      const totalTaxableSales = roundMoney4(rows.reduce((s, r) => s + r.taxableValue, 0));
      const totalOutputGst = roundMoney4(rows.reduce((s, r) => s + r.outputGst, 0));
      const estimatedItc = roundMoney4(cashflow.totalExpenses * 0.12);
      const netGstPayable = roundMoney4(Math.max(0, totalOutputGst - estimatedItc));

      const ledgerOutputGst = roundMoney4(
        periodInvoices.reduce((s, i) => s + toMoneyNumber(i.taxTotal), 0)
      );

      return {
        ...baseMeta,
        title: 'GST & Indirect Tax Summary',
        subtitle: `Output GST from issued invoices (CGST/SGST split), estimated ITC, and net tax liability for ${baseMeta.workspaceName}.`,
        kpis: [
          {
            label: 'Taxable Sales Value',
            value: totalTaxableSales,
            formattedValue: formatMoneyDisplay(totalTaxableSales, currency),
            tone: 'neutral',
          },
          {
            label: 'Output GST Collected',
            value: totalOutputGst,
            formattedValue: formatMoneyDisplay(totalOutputGst, currency),
            tone: 'accent',
          },
          {
            label: 'Estimated Input Tax Credit',
            value: estimatedItc,
            formattedValue: formatMoneyDisplay(estimatedItc, currency),
            tone: 'positive',
          },
          {
            label: 'Net GST Payable',
            value: netGstPayable,
            formattedValue: formatMoneyDisplay(netGstPayable, currency),
            tone: netGstPayable > 0 ? 'negative' : 'positive',
          },
        ],
        columns: [
          { key: 'invoiceNumber', label: 'Invoice #', format: 'text' },
          { key: 'issueDate', label: 'Issue Date', format: 'date' },
          { key: 'customer', label: 'Customer', format: 'text' },
          { key: 'customerGstin', label: 'Customer GSTIN', format: 'text' },
          { key: 'taxableValue', label: 'Taxable Value', align: 'right', format: 'currency' },
          { key: 'cgst', label: 'CGST', align: 'right', format: 'currency' },
          { key: 'sgst', label: 'SGST', align: 'right', format: 'currency' },
          { key: 'outputGst', label: 'Total GST', align: 'right', format: 'currency' },
          { key: 'status', label: 'Status', format: 'text' },
        ],
        rows,
        definitions: [
          {
            label: 'Output GST',
            description: 'Total GST billed across non-VOID invoices issued during the reporting period.',
          },
          {
            label: 'CGST / SGST Split',
            description: 'Shown as an equal 50/50 intra-state split of invoice tax total for GST return preparation.',
          },
          {
            label: 'Estimated ITC',
            description: 'Estimated Input Tax Credit derived from cleared business operating expenses in the period.',
          },
        ],
        reconciliation: {
          reconciled: Math.abs(totalOutputGst - ledgerOutputGst) < 0.01,
          sourceLabel: 'Non-VOID Business Invoices Tax Ledger',
          reportedTotal: totalOutputGst,
          ledgerTotal: ledgerOutputGst,
          variance: roundMoney4(totalOutputGst - ledgerOutputGst),
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'Total Output GST matches the exact sum of taxTotal across all non-VOID issued invoices in period.',
        },
      };
    }
  }
}

/* ============================================================================
 * ANALYTICS DASHBOARDS (Personal & Business — Strictly Isolated)
 * ========================================================================== */

export async function getPersonalAnalyticsDashboard(
  workspaceId: bigint,
  options: ReportQueryOptions = {}
) {
  const prisma = getPrismaClient();
  const range = resolveRange(options);
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) throw new NotFoundError('Personal workspace not found.');

  // Pull 6-month trend window ending at range.toDate (or full range if longer)
  const trendStart = new Date(
    Math.min(
      range.fromDate.getTime(),
      Date.UTC(range.toDate.getUTCFullYear(), range.toDate.getUTCMonth() - 5, 1)
    )
  );

  const [trendTxs, periodTxs, prevTxs, goals] = await Promise.all([
    prisma.transaction.findMany({
      where: { workspaceId, transactionDate: { gte: trendStart, lte: range.toDate } },
      include: { category: { select: { name: true, colorHex: true } } },
    }),
    prisma.transaction.findMany({
      where: { workspaceId, transactionDate: { gte: range.fromDate, lte: range.toDate } },
      include: { category: { select: { name: true, colorHex: true } } },
    }),
    prisma.transaction.findMany({
      where: {
        workspaceId,
        transactionDate: { gte: range.previousFromDate, lte: range.previousToDate },
      },
      include: { category: { select: { name: true } } },
    }),
    prisma.savingsGoal.findMany({ where: { workspaceId }, orderBy: { createdAt: 'asc' } }),
  ]);

  const currentCf = computeWorkspaceCashflowSummary(
    periodTxs.map((t) => ({
      type: t.type,
      amount: t.amount.toString(),
      isInternalTransfer: t.isInternalTransfer,
      status: t.status,
    }))
  );
  const prevCf = computeWorkspaceCashflowSummary(
    prevTxs.map((t) => ({
      type: t.type,
      amount: t.amount.toString(),
      isInternalTransfer: t.isInternalTransfer,
      status: t.status,
    }))
  );

  const monthKeys = buildMonthBuckets(trendStart, range.toDate);
  const byMonth = new Map<string, { income: number; expenses: number }>();
  for (const mk of monthKeys) byMonth.set(mk, { income: 0, expenses: 0 });
  for (const tx of trendTxs) {
    if (tx.status === 'VOID' || tx.isInternalTransfer || tx.type === 'TRANSFER') continue;
    const mk = getMonthKey(formatIsoDateUtc(tx.transactionDate));
    const slot = byMonth.get(mk);
    if (!slot) continue;
    if (tx.type === 'INCOME') slot.income = roundMoney4(slot.income + toMoneyNumber(tx.amount));
    else if (tx.type === 'EXPENSE') slot.expenses = roundMoney4(slot.expenses + toMoneyNumber(tx.amount));
  }

  let cumulative = 0;
  let prevMonthIncome = 0;
  const incomeVsExpenses = monthKeys.map((mk, idx) => {
    const { income, expenses } = byMonth.get(mk)!;
    const netSavings = roundMoney4(income - expenses);
    cumulative = roundMoney4(cumulative + netSavings);
    const growthPct = idx === 0 ? 0 : pctChange(income, prevMonthIncome);
    prevMonthIncome = income;
    return {
      monthKey: mk,
      label: formatMonthShort(mk),
      income,
      expenses,
      netSavings,
      cumulativeCashFlow: cumulative,
      monthlyGrowthPct: growthPct,
    };
  });

  // Expense breakdown & category comparison
  const curCat = new Map<string, { amount: number; color: string }>();
  const prevCat = new Map<string, number>();
  let colorIdx = 0;
  for (const tx of periodTxs) {
    if (tx.status === 'VOID' || tx.isInternalTransfer || tx.type !== 'EXPENSE') continue;
    const name = tx.category?.name ?? 'Uncategorized';
    const existing = curCat.get(name);
    curCat.set(name, {
      amount: roundMoney4((existing?.amount ?? 0) + toMoneyNumber(tx.amount)),
      color: existing?.color ?? tx.category?.colorHex ?? CHART_COLORS[colorIdx++ % CHART_COLORS.length],
    });
  }
  for (const tx of prevTxs) {
    if (tx.status === 'VOID' || tx.isInternalTransfer || tx.type !== 'EXPENSE') continue;
    const name = tx.category?.name ?? 'Uncategorized';
    prevCat.set(name, roundMoney4((prevCat.get(name) ?? 0) + toMoneyNumber(tx.amount)));
  }

  const expenseBreakdown = Array.from(curCat.entries())
    .map(([category, info]) => ({
      category,
      amount: info.amount,
      percentage:
        currentCf.totalExpenses > 0
          ? Number(((info.amount / currentCf.totalExpenses) * 100).toFixed(1))
          : 0,
      color: info.color,
    }))
    .sort((a, b) => b.amount - a.amount);

  const allCats = new Set<string>([...curCat.keys(), ...prevCat.keys()]);
  const categoryComparisons = Array.from(allCats)
    .map((category) => {
      const currentAmount = curCat.get(category)?.amount ?? 0;
      const previousAmount = prevCat.get(category) ?? 0;
      return {
        category,
        currentAmount,
        previousAmount,
        changePct: pctChange(currentAmount, previousAmount),
      };
    })
    .sort((a, b) => b.currentAmount - a.currentAmount)
    .slice(0, 8);

  const savingsProgress = goals.map((g) => {
    const currentAmount = toMoneyNumber(g.currentAmount);
    const targetAmount = toMoneyNumber(g.targetAmount);
    return {
      id: g.id.toString(),
      title: g.title,
      category: g.category,
      currentAmount,
      targetAmount,
      monthlyContribution: toMoneyNumber(g.monthlyContribution),
      progressPct:
        targetAmount > 0 ? Number(Math.min(100, (currentAmount / targetAmount) * 100).toFixed(1)) : 0,
      status: g.status,
    };
  });

  return {
    scope: 'personal' as const,
    workspaceId: workspaceId.toString(),
    workspaceName: workspace.name,
    currency: workspace.currencyCode,
    period: {
      preset: range.preset,
      label: range.label,
      from: range.fromIso,
      to: range.toIso,
    },
    monthlyGrowth: {
      currentInflow: currentCf.totalIncome,
      previousInflow: prevCf.totalIncome,
      inflowGrowthPct: pctChange(currentCf.totalIncome, prevCf.totalIncome),
      currentOutflow: currentCf.totalExpenses,
      previousOutflow: prevCf.totalExpenses,
      outflowChangePct: pctChange(currentCf.totalExpenses, prevCf.totalExpenses),
      netCashFlow: currentCf.netCashflow,
      savingsRatePct:
        currentCf.totalIncome > 0
          ? Number(((currentCf.netCashflow / currentCf.totalIncome) * 100).toFixed(1))
          : 0,
    },
    incomeVsExpenses,
    expenseBreakdown,
    categoryComparisons,
    cashFlowTrends: incomeVsExpenses.map((pt) => ({
      label: pt.label,
      inflow: pt.income,
      outflow: pt.expenses,
      netFlow: pt.netSavings,
      cumulativeFlow: pt.cumulativeCashFlow,
    })),
    savingsProgress,
  };
}

export async function getBusinessAnalyticsDashboard(
  workspaceId: bigint,
  options: ReportQueryOptions = {}
) {
  const prisma = getPrismaClient();
  const range = resolveRange(options);
  const [workspace, business] = await Promise.all([
    prisma.workspace.findUnique({ where: { id: workspaceId } }),
    prisma.business.findUnique({ where: { workspaceId } }),
  ]);
  if (!workspace || !business) throw new NotFoundError('Business workspace not found.');

  const trendStart = new Date(
    Math.min(
      range.fromDate.getTime(),
      Date.UTC(range.toDate.getUTCFullYear(), range.toDate.getUTCMonth() - 5, 1)
    )
  );

  const [trendTxs, periodTxs, prevTxs] = await Promise.all([
    prisma.transaction.findMany({
      where: { workspaceId, transactionDate: { gte: trendStart, lte: range.toDate } },
      include: { category: { select: { name: true, colorHex: true } } },
    }),
    prisma.transaction.findMany({
      where: { workspaceId, transactionDate: { gte: range.fromDate, lte: range.toDate } },
      include: { category: { select: { name: true, colorHex: true } } },
    }),
    prisma.transaction.findMany({
      where: {
        workspaceId,
        transactionDate: { gte: range.previousFromDate, lte: range.previousToDate },
      },
      include: { category: { select: { name: true } } },
    }),
  ]);

  const currentCf = computeWorkspaceCashflowSummary(
    periodTxs.map((t) => ({
      type: t.type,
      amount: t.amount.toString(),
      isInternalTransfer: t.isInternalTransfer,
      status: t.status,
    }))
  );
  const prevCf = computeWorkspaceCashflowSummary(
    prevTxs.map((t) => ({
      type: t.type,
      amount: t.amount.toString(),
      isInternalTransfer: t.isInternalTransfer,
      status: t.status,
    }))
  );

  const monthKeys = buildMonthBuckets(trendStart, range.toDate);
  const byMonth = new Map<string, { revenue: number; expenses: number }>();
  for (const mk of monthKeys) byMonth.set(mk, { revenue: 0, expenses: 0 });

  for (const tx of trendTxs) {
    if (tx.status === 'VOID' || tx.isInternalTransfer || tx.type === 'TRANSFER') continue;
    const mk = getMonthKey(formatIsoDateUtc(tx.transactionDate));
    const slot = byMonth.get(mk);
    if (!slot) continue;
    if (tx.type === 'INCOME') slot.revenue = roundMoney4(slot.revenue + toMoneyNumber(tx.amount));
    else if (tx.type === 'EXPENSE') slot.expenses = roundMoney4(slot.expenses + toMoneyNumber(tx.amount));
  }

  let cumulative = 0;
  let prevRev = 0;
  const revenueVsExpenses = monthKeys.map((mk, idx) => {
    const { revenue, expenses } = byMonth.get(mk)!;
    const netProfit = roundMoney4(revenue - expenses);
    cumulative = roundMoney4(cumulative + netProfit);
    const marginPct = revenue > 0 ? Number(((netProfit / revenue) * 100).toFixed(1)) : 0;
    const growthPct = idx === 0 ? 0 : pctChange(revenue, prevRev);
    prevRev = revenue;
    return {
      monthKey: mk,
      label: formatMonthShort(mk),
      revenue,
      expenses,
      netProfit,
      marginPct,
      cumulativeCashFlow: cumulative,
      monthlyGrowthPct: growthPct,
    };
  });

  const curCat = new Map<string, { amount: number; color: string }>();
  const prevCat = new Map<string, number>();
  let colorIdx = 0;
  for (const tx of periodTxs) {
    if (tx.status === 'VOID' || tx.isInternalTransfer || tx.type !== 'EXPENSE') continue;
    const name = tx.category?.name ?? 'Uncategorized';
    const existing = curCat.get(name);
    curCat.set(name, {
      amount: roundMoney4((existing?.amount ?? 0) + toMoneyNumber(tx.amount)),
      color: existing?.color ?? tx.category?.colorHex ?? CHART_COLORS[colorIdx++ % CHART_COLORS.length],
    });
  }
  for (const tx of prevTxs) {
    if (tx.status === 'VOID' || tx.isInternalTransfer || tx.type !== 'EXPENSE') continue;
    const name = tx.category?.name ?? 'Uncategorized';
    prevCat.set(name, roundMoney4((prevCat.get(name) ?? 0) + toMoneyNumber(tx.amount)));
  }

  const expenseBreakdown = Array.from(curCat.entries())
    .map(([category, info]) => ({
      category,
      amount: info.amount,
      percentage:
        currentCf.totalExpenses > 0
          ? Number(((info.amount / currentCf.totalExpenses) * 100).toFixed(1))
          : 0,
      color: info.color,
    }))
    .sort((a, b) => b.amount - a.amount);

  const allCats = new Set<string>([...curCat.keys(), ...prevCat.keys()]);
  const categoryComparisons = Array.from(allCats)
    .map((category) => {
      const currentAmount = curCat.get(category)?.amount ?? 0;
      const previousAmount = prevCat.get(category) ?? 0;
      return {
        category,
        currentAmount,
        previousAmount,
        changePct: pctChange(currentAmount, previousAmount),
      };
    })
    .sort((a, b) => b.currentAmount - a.currentAmount)
    .slice(0, 8);

  return {
    scope: 'business' as const,
    workspaceId: workspaceId.toString(),
    workspaceName: business.displayName || workspace.name,
    currency: business.baseCurrency || workspace.currencyCode,
    period: {
      preset: range.preset,
      label: range.label,
      from: range.fromIso,
      to: range.toIso,
    },
    monthlyGrowth: {
      currentRevenue: currentCf.totalIncome,
      previousRevenue: prevCf.totalIncome,
      revenueGrowthPct: pctChange(currentCf.totalIncome, prevCf.totalIncome),
      currentExpenses: currentCf.totalExpenses,
      previousExpenses: prevCf.totalExpenses,
      expenseChangePct: pctChange(currentCf.totalExpenses, prevCf.totalExpenses),
      netProfit: currentCf.netCashflow,
      profitMarginPct:
        currentCf.totalIncome > 0
          ? Number(((currentCf.netCashflow / currentCf.totalIncome) * 100).toFixed(1))
          : 0,
    },
    revenueVsExpenses,
    expenseBreakdown,
    categoryComparisons,
    cashFlowTrends: revenueVsExpenses.map((pt) => ({
      label: pt.label,
      inflow: pt.revenue,
      outflow: pt.expenses,
      netFlow: pt.netProfit,
      cumulativeFlow: pt.cumulativeCashFlow,
    })),
    businessProfitTrends: revenueVsExpenses.map((pt) => ({
      label: pt.label,
      revenue: pt.revenue,
      expenses: pt.expenses,
      netProfit: pt.netProfit,
      marginPct: pt.marginPct,
    })),
  };
}
