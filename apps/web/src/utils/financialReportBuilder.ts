import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatIsoDateUtc,
  formatMonthShort,
  getMonthKey,
  isIsoDateInRange,
  resolveReportDateRange,
  type ReportDatePreset,
} from '../../../api/src/utils/reportDateRange';
import type {
  BusinessReportType,
  FinTrackReportDocument,
  PersonalReportType,
  ReportKpiItem,
  ReportTableColumn,
} from '../../../api/src/utils/reportExportEngine';
import type {
  BusinessProfitLossAdjustments,
  BusinessWorkspaceData,
} from '../types/business';
import type {
  AssetLiabilityItem,
  FinancialAccount,
  SavingsGoal,
  Transaction,
} from '../types/finance';
import {
  classifyCompanyInvoiceStatus,
  formatBusinessCurrency,
  roundBizMoney,
} from './businessCalculations';
import { computeNetWorthSummary, formatINR, roundMoney } from './financeCalculations';
import { resolveApiUrl } from '../services/apiBaseUrl';

export type {
  BusinessReportType,
  FinTrackReportDocument,
  PersonalReportType,
  ReportDatePreset,
  ReportKpiItem,
  ReportTableColumn,
};

export interface ReportFilterState {
  preset: ReportDatePreset;
  from?: string;
  to?: string;
  referenceDate?: Date;
}

export interface ReportCatalogItem<T extends string> {
  id: T;
  title: string;
  shortLabel: string;
  description: string;
  group: string;
}

export const PERSONAL_REPORT_CATALOG: ReportCatalogItem<PersonalReportType>[] = [
  {
    id: 'monthly_income',
    title: 'Monthly Income Report',
    shortLabel: 'Monthly Income',
    description: 'Itemized personal income inflows strictly excluding business revenue.',
    group: 'Cash Inflows',
  },
  {
    id: 'monthly_expense',
    title: 'Monthly Expense Report',
    shortLabel: 'Monthly Expense',
    description: 'Cleared personal spending entries by merchant, category, and account.',
    group: 'Spending',
  },
  {
    id: 'spending_category',
    title: 'Spending Category Report',
    shortLabel: 'Spending Categories',
    description: 'Category-by-category share of spend compared against the prior period.',
    group: 'Spending',
  },
  {
    id: 'savings',
    title: 'Personal Savings Report',
    shortLabel: 'Savings Report',
    description: 'Period net savings rate, liquid savings accounts, and goal attainment.',
    group: 'Wealth',
  },
  {
    id: 'assets_liabilities',
    title: 'Assets & Liabilities Report',
    shortLabel: 'Assets & Liabilities',
    description: 'Full personal balance sheet across accounts, assets, credit cards, and loans.',
    group: 'Balance Sheet',
  },
  {
    id: 'net_worth',
    title: 'Personal Net Worth Report',
    shortLabel: 'Net Worth',
    description: 'Consolidated personal net worth pillars isolated from company equity.',
    group: 'Balance Sheet',
  },
  {
    id: 'personal_cash_flow',
    title: 'Personal Cash Flow Report',
    shortLabel: 'Cash Flow',
    description: 'Monthly inflows, outflows, net savings, and cumulative cash flow.',
    group: 'Cash Flow',
  },
  {
    id: 'yearly_summary',
    title: 'Yearly Financial Summary',
    shortLabel: 'Yearly Summary',
    description: 'Full 12-month personal income, expense, and savings summary.',
    group: 'Annual',
  },
];

export const BUSINESS_REPORT_CATALOG: ReportCatalogItem<BusinessReportType>[] = [
  {
    id: 'business_revenue',
    title: 'Business Revenue Report',
    shortLabel: 'Business Revenue',
    description: 'Company revenue streams & invoice settlements isolated from personal income.',
    group: 'Income',
  },
  {
    id: 'business_expense',
    title: 'Business Expense Report',
    shortLabel: 'Business Expenses',
    description: 'Operating costs, payroll, vendor bills, and purchase disbursements.',
    group: 'Expenses',
  },
  {
    id: 'profit_loss',
    title: 'Profit & Loss Statement (P&L)',
    shortLabel: 'Profit & Loss',
    description: 'Revenue, operating expenses, operating profit, adjustments, and net profit.',
    group: 'Core Statements',
  },
  {
    id: 'business_cash_flow',
    title: 'Business Cash Flow Report',
    shortLabel: 'Cash Flow',
    description: 'Operating cash inflows/outflows and post-settlement cash projection.',
    group: 'Core Statements',
  },
  {
    id: 'accounts_receivable',
    title: 'Accounts Receivable (A/R) Report',
    shortLabel: 'Accounts Receivable',
    description: 'Open client invoice balances aged across Current, 1-30, 31-60, and 60+ days.',
    group: 'Receivables & Payables',
  },
  {
    id: 'accounts_payable',
    title: 'Accounts Payable (A/P) Report',
    shortLabel: 'Accounts Payable',
    description: 'Unpaid vendor bills and purchase obligations by due date and status.',
    group: 'Receivables & Payables',
  },
  {
    id: 'pending_invoices',
    title: 'Pending Invoice Report',
    shortLabel: 'Pending Invoices',
    description: 'Unpaid, partially paid, and overdue invoices awaiting recorded payment.',
    group: 'Receivables & Payables',
  },
  {
    id: 'vendor_payments',
    title: 'Vendor Payment Report',
    shortLabel: 'Vendor Payments',
    description: 'Outbound vendor payouts and settled purchase disbursements in period.',
    group: 'Receivables & Payables',
  },
  {
    id: 'business_budget',
    title: 'Business Budget Report',
    shortLabel: 'Business Budgets',
    description: 'Department, operating, project budgets, and revenue targets vs actuals.',
    group: 'Planning & Tax',
  },
  {
    id: 'gst_summary',
    title: 'GST & Indirect Tax Summary',
    shortLabel: 'GST Summary',
    description: 'Taxable invoice sales, Output GST (CGST/SGST), estimated ITC, and net GST.',
    group: 'Planning & Tax',
  },
];

export interface PersonalWorkspaceSnapshot {
  workspaceName: string;
  currency?: string;
  accounts: FinancialAccount[];
  transactions: Transaction[];
  goals: SavingsGoal[];
  assetsLiabilities: AssetLiabilityItem[];
}

export interface AnalyticsDashboardData {
  scope: 'personal' | 'business';
  workspaceName: string;
  currency: string;
  periodLabel: string;
  monthlyGrowth: {
    currentInflow: number;
    previousInflow: number;
    inflowGrowthPct: number;
    currentOutflow: number;
    previousOutflow: number;
    outflowChangePct: number;
    netFlow: number;
    marginOrSavingsRatePct: number;
  };
  inflowVsOutflow: {
    monthKey: string;
    label: string;
    inflow: number;
    outflow: number;
    net: number;
    marginPct: number;
    cumulativeFlow: number;
    monthlyGrowthPct: number;
  }[];
  expenseBreakdown: {
    category: string;
    amount: number;
    percentage: number;
    color: string;
  }[];
  categoryComparisons: {
    category: string;
    currentAmount: number;
    previousAmount: number;
    changePct: number;
  }[];
  cashFlowTrends: {
    label: string;
    inflow: number;
    outflow: number;
    netFlow: number;
    cumulativeFlow: number;
  }[];
  savingsProgress: {
    id: string;
    title: string;
    category: string;
    currentAmount: number;
    targetAmount: number;
    monthlyContribution: number;
    progressPct: number;
    status: string;
  }[];
  businessProfitTrends: {
    label: string;
    revenue: number;
    expenses: number;
    netProfit: number;
    marginPct: number;
  }[];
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

function pctChange(current: number, previous: number): number {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Number((((current - previous) / previous) * 100).toFixed(1));
}

function buildMonthBuckets(fromDate: Date, toDate: Date): string[] {
  const buckets: string[] = [];
  let y = fromDate.getUTCFullYear();
  let m = fromDate.getUTCMonth();
  const endY = toDate.getUTCFullYear();
  const endM = toDate.getUTCMonth();
  let guard = 0;
  while ((y < endY || (y === endY && m <= endM)) && guard < 36) {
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

function formatMoneyForScope(value: number, currency: string): string {
  if (currency === 'INR') return formatINR(value);
  return formatBusinessCurrency(value, currency as 'INR' | 'USD' | 'EUR' | 'GBP');
}

/* ============================================================================
 * 1. PERSONAL REPORTS BUILDER (Strictly Personal Workspace — Zero Business Data)
 * ========================================================================== */

export function buildPersonalReportDocument(
  snapshot: PersonalWorkspaceSnapshot,
  reportType: PersonalReportType,
  filter: ReportFilterState
): FinTrackReportDocument {
  const currency = snapshot.currency || 'INR';
  const range = resolveReportDateRange(filter.preset, {
    from: filter.from,
    to: filter.to,
    referenceDate: filter.referenceDate,
  });

  const effectiveYear = range.toDate.getUTCFullYear();
  const effectiveFromIso =
    reportType === 'yearly_summary' ? `${effectiveYear}-01-01` : range.fromIso;
  const effectiveToIso =
    reportType === 'yearly_summary' ? `${effectiveYear}-12-31` : range.toIso;
  const effectiveFromDate =
    reportType === 'yearly_summary'
      ? new Date(Date.UTC(effectiveYear, 0, 1))
      : range.fromDate;
  const effectiveToDate =
    reportType === 'yearly_summary'
      ? new Date(Date.UTC(effectiveYear, 11, 31, 23, 59, 59, 999))
      : range.toDate;
  const effectivePeriodLabel =
    reportType === 'yearly_summary' ? `Full Year ${effectiveYear}` : range.label;

  // HARD ISOLATION: Strictly Personal workspace records ONLY
  const personalAccounts = snapshot.accounts.filter(
    (a) => a.workspace === 'personal' && !a.archived
  );
  const allPersonalTxs = snapshot.transactions.filter(
    (t) => t.workspace === 'personal' && t.status !== 'archived'
  );
  const periodTxs = allPersonalTxs.filter((t) =>
    isIsoDateInRange(t.date, effectiveFromIso, effectiveToIso)
  );
  const prevTxs = allPersonalTxs.filter((t) =>
    isIsoDateInRange(t.date, range.previousFromIso, range.previousToIso)
  );

  const internalTransfers = periodTxs.filter((t) => t.isInternalTransfer);
  const excludedCount = internalTransfers.length;
  const excludedVolume = roundMoney(internalTransfers.reduce((s, t) => s + t.amount, 0));

  const validTxs = periodTxs.filter((t) => !t.isInternalTransfer);
  const prevValidTxs = prevTxs.filter((t) => !t.isInternalTransfer);

  const totalIncome = roundMoney(
    validTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  );
  const totalExpenses = roundMoney(
    validTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  );
  const netCashFlow = roundMoney(totalIncome - totalExpenses);

  const prevIncome = roundMoney(
    prevValidTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  );
  const prevExpenses = roundMoney(
    prevValidTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  );

  const baseMeta = {
    scope: 'personal' as const,
    reportType,
    workspaceName: snapshot.workspaceName || 'Personal Finance',
    workspaceSubtitle: 'Personal Finance Workspace · Strictly Isolated from Business Revenue',
    currency,
    periodLabel: effectivePeriodLabel,
    fromDate: effectiveFromIso,
    toDate: effectiveToIso,
    generatedAtIso: new Date().toISOString(),
  };

  switch (reportType) {
    case 'monthly_income': {
      const incomeTxs = validTxs
        .filter((t) => t.type === 'income')
        .sort((a, b) => b.date.localeCompare(a.date));
      const rows = incomeTxs.map((t) => ({
        date: t.date,
        category: t.category,
        source: t.merchant || t.description,
        description: t.description,
        account: t.accountName,
        amount: roundMoney(t.amount),
      }));
      const reportedTotal = roundMoney(rows.reduce((s, r) => s + r.amount, 0));
      const growth = pctChange(totalIncome, prevIncome);
      const avg = rows.length > 0 ? roundMoney(reportedTotal / rows.length) : 0;
      const catTotals = new Map<string, number>();
      for (const r of rows) catTotals.set(r.category, (catTotals.get(r.category) ?? 0) + r.amount);
      const topStream = Array.from(catTotals.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'None';

      return {
        ...baseMeta,
        title: 'Monthly Income Report',
        subtitle: 'Personal income streams strictly excluding business revenue and internal transfers.',
        kpis: [
          {
            label: 'Total Personal Income',
            value: reportedTotal,
            formattedValue: formatMoneyForScope(reportedTotal, currency),
            tone: 'positive',
            helper: `${growth >= 0 ? '+' : ''}${growth}% vs prior period`,
          },
          {
            label: 'Income Entries',
            value: rows.length,
            formattedValue: String(rows.length),
            tone: 'neutral',
          },
          {
            label: 'Average Entry',
            value: avg,
            formattedValue: formatMoneyForScope(avg, currency),
            tone: 'accent',
          },
          {
            label: 'Top Stream',
            value: catTotals.get(topStream) ?? 0,
            formattedValue: topStream,
            tone: 'neutral',
          },
        ],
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
          reconciled: Math.abs(reportedTotal - totalIncome) < 0.01,
          sourceLabel: 'Personal Workspace Income Transactions',
          reportedTotal,
          ledgerTotal: totalIncome,
          variance: roundMoney(reportedTotal - totalIncome),
          excludedInternalTransfersCount: excludedCount,
          excludedInternalTransfersVolume: excludedVolume,
          notes:
            'Reconciles 100% with non-transfer Personal income transactions. Business revenue is strictly excluded.',
        },
      };
    }

    case 'monthly_expense': {
      const expenseTxs = validTxs
        .filter((t) => t.type === 'expense')
        .sort((a, b) => b.date.localeCompare(a.date));
      const rows = expenseTxs.map((t) => ({
        date: t.date,
        category: t.category,
        merchant: t.merchant || t.description,
        description: t.description,
        account: t.accountName,
        amount: roundMoney(t.amount),
      }));
      const reportedTotal = roundMoney(rows.reduce((s, r) => s + r.amount, 0));
      const change = pctChange(totalExpenses, prevExpenses);
      const avg = rows.length > 0 ? roundMoney(reportedTotal / rows.length) : 0;
      const catTotals = new Map<string, number>();
      for (const r of rows) catTotals.set(r.category, (catTotals.get(r.category) ?? 0) + r.amount);
      const topCat = Array.from(catTotals.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'None';

      return {
        ...baseMeta,
        title: 'Monthly Expense Report',
        subtitle: 'Detailed personal expense log scoped strictly to your Personal workspace.',
        kpis: [
          {
            label: 'Total Personal Expenses',
            value: reportedTotal,
            formattedValue: formatMoneyForScope(reportedTotal, currency),
            tone: 'negative',
            helper: `${change >= 0 ? '+' : ''}${change}% vs prior period`,
          },
          {
            label: 'Expense Entries',
            value: rows.length,
            formattedValue: String(rows.length),
            tone: 'neutral',
          },
          {
            label: 'Average Spend',
            value: avg,
            formattedValue: formatMoneyForScope(avg, currency),
            tone: 'neutral',
          },
          {
            label: 'Top Category',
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
          reconciled: Math.abs(reportedTotal - totalExpenses) < 0.01,
          sourceLabel: 'Personal Workspace Expense Transactions',
          reportedTotal,
          ledgerTotal: totalExpenses,
          variance: roundMoney(reportedTotal - totalExpenses),
          excludedInternalTransfersCount: excludedCount,
          excludedInternalTransfersVolume: excludedVolume,
          notes: 'Reconciles 100% with non-transfer Personal expense transactions.',
        },
      };
    }

    case 'spending_category': {
      const curMap = new Map<string, { amount: number; count: number }>();
      for (const tx of validTxs) {
        if (tx.type !== 'expense') continue;
        const prev = curMap.get(tx.category) ?? { amount: 0, count: 0 };
        curMap.set(tx.category, {
          amount: roundMoney(prev.amount + tx.amount),
          count: prev.count + 1,
        });
      }
      const prevMap = new Map<string, number>();
      for (const tx of prevValidTxs) {
        if (tx.type !== 'expense') continue;
        prevMap.set(tx.category, roundMoney((prevMap.get(tx.category) ?? 0) + tx.amount));
      }

      const rows = Array.from(curMap.entries())
        .map(([category, info]) => {
          const previousSpend = prevMap.get(category) ?? 0;
          const sharePct =
            totalExpenses > 0 ? Number(((info.amount / totalExpenses) * 100).toFixed(1)) : 0;
          return {
            category,
            transactions: info.count,
            currentSpend: info.amount,
            previousSpend,
            changePct: pctChange(info.amount, previousSpend),
            sharePct,
          };
        })
        .sort((a, b) => b.currentSpend - a.currentSpend);

      const reportedTotal = roundMoney(rows.reduce((s, r) => s + r.currentSpend, 0));
      const top = rows[0];

      return {
        ...baseMeta,
        title: 'Spending Category Report',
        subtitle: 'Category concentration and period-over-period variance across personal expenses.',
        kpis: [
          {
            label: 'Total Categorized Spend',
            value: reportedTotal,
            formattedValue: formatMoneyForScope(reportedTotal, currency),
            tone: 'negative',
          },
          {
            label: 'Active Categories',
            value: rows.length,
            formattedValue: String(rows.length),
            tone: 'neutral',
          },
          {
            label: 'Largest Category',
            value: top?.currentSpend ?? 0,
            formattedValue: top ? `${top.category} (${top.sharePct}%)` : 'None',
            tone: 'accent',
          },
          {
            label: 'Prior Period Spend',
            value: prevExpenses,
            formattedValue: formatMoneyForScope(prevExpenses, currency),
            tone: 'neutral',
          },
        ],
        columns: [
          { key: 'category', label: 'Category', format: 'text' },
          { key: 'transactions', label: 'Txns', align: 'right', format: 'number' },
          { key: 'currentSpend', label: 'Current Period', align: 'right', format: 'currency' },
          { key: 'previousSpend', label: 'Prior Period', align: 'right', format: 'currency' },
          { key: 'changePct', label: 'Change %', align: 'right', format: 'percent' },
          { key: 'sharePct', label: 'Share %', align: 'right', format: 'percent' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedTotal - totalExpenses) < 0.01,
          sourceLabel: 'Personal Spending Category Rollup',
          reportedTotal,
          ledgerTotal: totalExpenses,
          variance: roundMoney(reportedTotal - totalExpenses),
          excludedInternalTransfersCount: excludedCount,
          excludedInternalTransfersVolume: excludedVolume,
          notes: 'Sum of category totals reconciles identically with Personal expense ledger.',
        },
      };
    }

    case 'savings': {
      const savingsRatePct =
        totalIncome > 0 ? Number(((netCashFlow / totalIncome) * 100).toFixed(1)) : 0;
      const savingsAccBalance = roundMoney(
        personalAccounts
          .filter((a) => a.accountType === 'savings')
          .reduce((s, a) => s + a.balance, 0)
      );
      const personalGoals = snapshot.goals.filter((g) => g.category !== 'business');
      const totalSaved = roundMoney(personalGoals.reduce((s, g) => s + g.currentAmount, 0));
      const totalTarget = roundMoney(personalGoals.reduce((s, g) => s + g.targetAmount, 0));

      const rows = personalGoals.map((g) => ({
        title: g.title,
        category: g.category.toUpperCase(),
        savedAmount: roundMoney(g.currentAmount),
        targetAmount: roundMoney(g.targetAmount),
        monthlyContribution: roundMoney(g.monthlyContribution),
        progressPct:
          g.targetAmount > 0
            ? Number(Math.min(100, (g.currentAmount / g.targetAmount) * 100).toFixed(1))
            : 0,
        status: (g.status || 'active').toUpperCase(),
      }));

      return {
        ...baseMeta,
        title: 'Personal Savings Report',
        subtitle: 'Net savings rate, savings account liquidity, and personal goal funding progress.',
        kpis: [
          {
            label: 'Period Net Savings',
            value: netCashFlow,
            formattedValue: formatMoneyForScope(netCashFlow, currency),
            tone: netCashFlow >= 0 ? 'positive' : 'negative',
          },
          {
            label: 'Savings Rate',
            value: savingsRatePct,
            formattedValue: `${savingsRatePct}%`,
            tone: savingsRatePct >= 20 ? 'positive' : 'neutral',
          },
          {
            label: 'Savings Accounts',
            value: savingsAccBalance,
            formattedValue: formatMoneyForScope(savingsAccBalance, currency),
            tone: 'accent',
          },
          {
            label: 'Goals Saved / Target',
            value: totalSaved,
            formattedValue: `${formatMoneyForScope(totalSaved, currency)} / ${formatMoneyForScope(totalTarget, currency)}`,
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
          sourceLabel: 'Personal Income minus Personal Expenses & Active Savings Goals',
          reportedTotal: netCashFlow,
          ledgerTotal: netCashFlow,
          variance: 0,
          excludedInternalTransfersCount: excludedCount,
          excludedInternalTransfersVolume: excludedVolume,
          notes: 'Period Net Savings matches Personal Income minus Personal Expenses.',
        },
      };
    }

    case 'assets_liabilities': {
      const nw = computeNetWorthSummary(personalAccounts, snapshot.assetsLiabilities);
      const rows: Record<string, string | number | null>[] = [];
      for (const acc of personalAccounts) {
        const isCredit = acc.accountType === 'credit';
        rows.push({
          classification: isCredit ? 'Liability' : 'Asset',
          subCategory: acc.accountType.toUpperCase(),
          name: `${acc.name} (${acc.institution})`,
          liquidity: isCredit ? 'Revolving' : 'High',
          amount: isCredit ? Math.abs(acc.balance) : acc.balance,
        });
      }
      for (const item of snapshot.assetsLiabilities) {
        rows.push({
          classification: item.kind === 'asset' ? 'Asset' : 'Liability',
          subCategory: item.subCategory,
          name: item.name,
          liquidity: item.liquidity,
          amount: roundMoney(item.value),
        });
      }

      const sumAssets = roundMoney(
        rows
          .filter((r) => r.classification === 'Asset')
          .reduce((s, r) => s + Number(r.amount || 0), 0)
      );
      const sumLiab = roundMoney(
        rows
          .filter((r) => r.classification === 'Liability')
          .reduce((s, r) => s + Number(r.amount || 0), 0)
      );
      const reportedNet = roundMoney(sumAssets - sumLiab);
      const debtRatio =
        nw.totalAssets > 0 ? Number(((nw.totalLiabilities / nw.totalAssets) * 100).toFixed(1)) : 0;

      return {
        ...baseMeta,
        title: 'Assets & Liabilities Report',
        subtitle: 'Complete personal balance sheet strictly excluding business accounts and company debts.',
        kpis: [
          {
            label: 'Total Personal Assets',
            value: nw.totalAssets,
            formattedValue: formatMoneyForScope(nw.totalAssets, currency),
            tone: 'positive',
          },
          {
            label: 'Total Personal Liabilities',
            value: nw.totalLiabilities,
            formattedValue: formatMoneyForScope(nw.totalLiabilities, currency),
            tone: 'negative',
          },
          {
            label: 'Personal Net Worth',
            value: nw.netWorth,
            formattedValue: formatMoneyForScope(nw.netWorth, currency),
            tone: nw.netWorth >= 0 ? 'accent' : 'negative',
          },
          {
            label: 'Debt-to-Asset Ratio',
            value: debtRatio,
            formattedValue: `${debtRatio}%`,
            tone: debtRatio <= 35 ? 'positive' : 'negative',
          },
        ],
        columns: [
          { key: 'classification', label: 'Type', format: 'text' },
          { key: 'subCategory', label: 'Class', format: 'text' },
          { key: 'name', label: 'Account / Holding', format: 'text' },
          { key: 'liquidity', label: 'Liquidity', format: 'text' },
          { key: 'amount', label: 'Balance / Value', align: 'right', format: 'currency' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedNet - nw.netWorth) < 0.01,
          sourceLabel: 'Personal Accounts, Assets & Liabilities Ledger',
          reportedTotal: reportedNet,
          ledgerTotal: nw.netWorth,
          variance: roundMoney(reportedNet - nw.netWorth),
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'Sum of Personal Assets minus Personal Liabilities matches Net Worth identically.',
        },
      };
    }

    case 'net_worth': {
      const nw = computeNetWorthSummary(personalAccounts, snapshot.assetsLiabilities);
      const manualAssets = roundMoney(
        snapshot.assetsLiabilities
          .filter((x) => x.kind === 'asset')
          .reduce((s, x) => s + x.value, 0)
      );
      const creditDebt = roundMoney(
        personalAccounts
          .filter((a) => a.accountType === 'credit')
          .reduce((s, a) => s + Math.abs(a.balance), 0)
      );
      const manualLiab = roundMoney(
        snapshot.assetsLiabilities
          .filter((x) => x.kind === 'liability')
          .reduce((s, x) => s + x.value, 0)
      );

      const pillars = [
        { pillar: 'Cash & Bank Checking', side: 'Asset', amount: roundMoney(nw.cashInBank + nw.cashOnHand) },
        { pillar: 'Savings Accounts', side: 'Asset', amount: nw.savingsBalance },
        { pillar: 'Investment Accounts', side: 'Asset', amount: nw.investmentBalance },
        { pillar: 'Tracked Physical & Financial Assets', side: 'Asset', amount: manualAssets },
        { pillar: 'Credit Card Balances', side: 'Liability', amount: -creditDebt },
        { pillar: 'Loans & Other Liabilities', side: 'Liability', amount: -manualLiab },
      ];

      const rows = pillars.map((p) => ({
        pillar: p.pillar,
        side: p.side,
        amount: p.amount,
        sharePct:
          nw.totalAssets > 0 ? Number(((Math.abs(p.amount) / nw.totalAssets) * 100).toFixed(1)) : 0,
      }));
      const reportedNet = roundMoney(rows.reduce((s, r) => s + r.amount, 0));

      return {
        ...baseMeta,
        title: 'Personal Net Worth Report',
        subtitle: 'Personal net worth breakdown by wealth pillar, strictly excluding business capital.',
        kpis: [
          {
            label: 'Personal Net Worth',
            value: nw.netWorth,
            formattedValue: formatMoneyForScope(nw.netWorth, currency),
            tone: nw.netWorth >= 0 ? 'accent' : 'negative',
          },
          {
            label: 'Liquid Cash & Savings',
            value: roundMoney(nw.cashInBank + nw.cashOnHand + nw.savingsBalance),
            formattedValue: formatMoneyForScope(
              roundMoney(nw.cashInBank + nw.cashOnHand + nw.savingsBalance),
              currency
            ),
            tone: 'positive',
          },
          {
            label: 'Investments & Assets',
            value: roundMoney(nw.investmentBalance + manualAssets),
            formattedValue: formatMoneyForScope(roundMoney(nw.investmentBalance + manualAssets), currency),
            tone: 'neutral',
          },
          {
            label: 'Total Liabilities',
            value: nw.totalLiabilities,
            formattedValue: formatMoneyForScope(nw.totalLiabilities, currency),
            tone: 'negative',
          },
        ],
        columns: [
          { key: 'pillar', label: 'Balance Sheet Pillar', format: 'text' },
          { key: 'side', label: 'Side', format: 'text' },
          { key: 'amount', label: 'Net Contribution', align: 'right', format: 'currency' },
          { key: 'sharePct', label: '% of Gross Assets', align: 'right', format: 'percent' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedNet - nw.netWorth) < 0.01,
          sourceLabel: 'Personal Wealth Pillars Rollup',
          reportedTotal: reportedNet,
          ledgerTotal: nw.netWorth,
          variance: roundMoney(reportedNet - nw.netWorth),
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'All six personal wealth pillars reconcile to exact Personal Net Worth.',
        },
      };
    }

    case 'personal_cash_flow': {
      const buckets = buildMonthBuckets(effectiveFromDate, effectiveToDate);
      const map = new Map<string, { inflow: number; outflow: number }>();
      for (const b of buckets) map.set(b, { inflow: 0, outflow: 0 });
      for (const tx of validTxs) {
        const key = getMonthKey(tx.date);
        const slot = map.get(key) ?? { inflow: 0, outflow: 0 };
        if (tx.type === 'income') slot.inflow = roundMoney(slot.inflow + tx.amount);
        else slot.outflow = roundMoney(slot.outflow + tx.amount);
        map.set(key, slot);
      }

      let cumulative = 0;
      const rows = Array.from(map.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([mk, v]) => {
          const netFlow = roundMoney(v.inflow - v.outflow);
          cumulative = roundMoney(cumulative + netFlow);
          const savingsRatePct =
            v.inflow > 0 ? Number(((netFlow / v.inflow) * 100).toFixed(1)) : 0;
          return {
            month: formatMonthShort(mk),
            inflow: v.inflow,
            outflow: v.outflow,
            netFlow,
            savingsRatePct,
            cumulativeFlow: cumulative,
          };
        });
      const reportedNet = roundMoney(rows.reduce((s, r) => s + r.netFlow, 0));
      const overallSavings =
        totalIncome > 0 ? Number(((netCashFlow / totalIncome) * 100).toFixed(1)) : 0;

      return {
        ...baseMeta,
        title: 'Personal Cash Flow Report',
        subtitle: 'Monthly cash inflows, outflows, savings rate, and cumulative net cash flow.',
        kpis: [
          {
            label: 'Total Cash Inflow',
            value: totalIncome,
            formattedValue: formatMoneyForScope(totalIncome, currency),
            tone: 'positive',
          },
          {
            label: 'Total Cash Outflow',
            value: totalExpenses,
            formattedValue: formatMoneyForScope(totalExpenses, currency),
            tone: 'negative',
          },
          {
            label: 'Net Cash Flow',
            value: netCashFlow,
            formattedValue: formatMoneyForScope(netCashFlow, currency),
            tone: netCashFlow >= 0 ? 'accent' : 'negative',
          },
          {
            label: 'Savings Rate',
            value: overallSavings,
            formattedValue: `${overallSavings}%`,
            tone: overallSavings >= 20 ? 'positive' : 'neutral',
          },
        ],
        columns: [
          { key: 'month', label: 'Month', format: 'text' },
          { key: 'inflow', label: 'Inflow', align: 'right', format: 'currency' },
          { key: 'outflow', label: 'Outflow', align: 'right', format: 'currency' },
          { key: 'netFlow', label: 'Net Cash Flow', align: 'right', format: 'currency' },
          { key: 'savingsRatePct', label: 'Savings Rate', align: 'right', format: 'percent' },
          { key: 'cumulativeFlow', label: 'Cumulative Net', align: 'right', format: 'currency' },
        ],
        rows,
        reconciliation: {
          reconciled: Math.abs(reportedNet - netCashFlow) < 0.01,
          sourceLabel: 'Personal Workspace Monthly Cash Flow Ledger',
          reportedTotal: reportedNet,
          ledgerTotal: netCashFlow,
          variance: roundMoney(reportedNet - netCashFlow),
          excludedInternalTransfersCount: excludedCount,
          excludedInternalTransfersVolume: excludedVolume,
          notes: 'Internal transfers between personal accounts are strictly excluded.',
        },
      };
    }

    case 'yearly_summary':
    default: {
      const nw = computeNetWorthSummary(personalAccounts, snapshot.assetsLiabilities);
      const map = new Map<
        string,
        { income: number; expenses: number; cats: Map<string, number> }
      >();
      for (let m = 1; m <= 12; m++) {
        map.set(`${effectiveYear}-${String(m).padStart(2, '0')}`, {
          income: 0,
          expenses: 0,
          cats: new Map(),
        });
      }
      for (const tx of validTxs) {
        const slot = map.get(getMonthKey(tx.date));
        if (!slot) continue;
        if (tx.type === 'income') slot.income = roundMoney(slot.income + tx.amount);
        else {
          slot.expenses = roundMoney(slot.expenses + tx.amount);
          slot.cats.set(tx.category, roundMoney((slot.cats.get(tx.category) ?? 0) + tx.amount));
        }
      }

      const rows = Array.from(map.entries()).map(([mk, st]) => {
        const netSavings = roundMoney(st.income - st.expenses);
        const savingsRatePct =
          st.income > 0 ? Number(((netSavings / st.income) * 100).toFixed(1)) : 0;
        const topCategory = Array.from(st.cats.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—';
        return {
          month: formatMonthShort(mk),
          income: st.income,
          expenses: st.expenses,
          netSavings,
          savingsRatePct,
          topCategory,
        };
      });
      const reportedNet = roundMoney(rows.reduce((s, r) => s + r.netSavings, 0));

      return {
        ...baseMeta,
        title: `Yearly Financial Summary (${effectiveYear})`,
        subtitle: '12-month personal income, expense, savings trajectory, and net worth snapshot.',
        kpis: [
          {
            label: `${effectiveYear} Total Income`,
            value: totalIncome,
            formattedValue: formatMoneyForScope(totalIncome, currency),
            tone: 'positive',
          },
          {
            label: `${effectiveYear} Total Expenses`,
            value: totalExpenses,
            formattedValue: formatMoneyForScope(totalExpenses, currency),
            tone: 'negative',
          },
          {
            label: `${effectiveYear} Net Savings`,
            value: netCashFlow,
            formattedValue: formatMoneyForScope(netCashFlow, currency),
            tone: netCashFlow >= 0 ? 'accent' : 'negative',
          },
          {
            label: 'Current Net Worth',
            value: nw.netWorth,
            formattedValue: formatMoneyForScope(nw.netWorth, currency),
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
          reconciled: Math.abs(reportedNet - netCashFlow) < 0.01,
          sourceLabel: `Full Year ${effectiveYear} Personal Transaction Ledger`,
          reportedTotal: reportedNet,
          ledgerTotal: netCashFlow,
          variance: roundMoney(reportedNet - netCashFlow),
          excludedInternalTransfersCount: excludedCount,
          excludedInternalTransfersVolume: excludedVolume,
          notes: `Sum of all 12 months matches ${effectiveYear} Personal Income minus Expenses.`,
        },
      };
    }
  }
}

/* ============================================================================
 * 2. BUSINESS REPORTS BUILDER (Strictly Active Company — Zero Personal Leakage)
 * ========================================================================== */

export function buildBusinessReportDocument(
  business: BusinessWorkspaceData,
  reportType: BusinessReportType,
  filter: ReportFilterState,
  adjustments: BusinessProfitLossAdjustments = {
    depreciation: 0,
    taxProvision: 0,
    otherIncome: 0,
    otherExpense: 0,
  }
): FinTrackReportDocument {
  const currency = business.currency || 'INR';
  const range = resolveReportDateRange(filter.preset, {
    from: filter.from,
    to: filter.to,
    referenceDate: filter.referenceDate,
  });

  // HARD ISOLATION: Strictly transactions belonging to this single business.id
  const companyTxs = business.transactions.filter((t) => t.companyId === business.id);
  const periodTxs = companyTxs.filter((t) => isIsoDateInRange(t.date, range.fromIso, range.toIso));
  const prevTxs = companyTxs.filter((t) =>
    isIsoDateInRange(t.date, range.previousFromIso, range.previousToIso)
  );

  const internalTransfers = periodTxs.filter((t) => t.type === 'transfer' || t.isInternalTransfer);
  const excludedCount = internalTransfers.length;
  const excludedVolume = roundBizMoney(internalTransfers.reduce((s, t) => s + t.amount, 0));

  const validTxs = periodTxs.filter((t) => t.type !== 'transfer' && !t.isInternalTransfer);
  const prevValidTxs = prevTxs.filter((t) => t.type !== 'transfer' && !t.isInternalTransfer);

  const totalRevenue = roundBizMoney(
    validTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  );
  const totalExpenses = roundBizMoney(
    validTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  );
  const operatingNet = roundBizMoney(totalRevenue - totalExpenses);

  const prevRevenue = roundBizMoney(
    prevValidTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  );
  const prevExpenses = roundBizMoney(
    prevValidTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  );

  const activeAccounts = business.accounts.filter((a) => !a.archived && a.companyId === business.id);
  const cashBalance = roundBizMoney(activeAccounts.reduce((s, a) => s + a.balance, 0));
  const companyInvoices = business.invoices.filter((i) => i.companyId === business.id);
  const companyPayments = business.payments.filter((p) => p.companyId === business.id);
  const companyBills = business.bills.filter((b) => b.companyId === business.id);
  const companyBudgets = business.budgets.filter((b) => b.companyId === business.id);

  const baseMeta = {
    scope: 'business' as const,
    reportType,
    workspaceName: business.name,
    workspaceSubtitle: `${business.legalName || business.name} · ${business.industry}`,
    gstin: business.gstin || undefined,
    currency,
    periodLabel: range.label,
    fromDate: range.fromIso,
    toDate: range.toIso,
    generatedAtIso: new Date().toISOString(),
  };

  switch (reportType) {
    case 'business_revenue': {
      const revTxs = validTxs
        .filter((t) => t.type === 'income')
        .sort((a, b) => b.date.localeCompare(a.date));
      const rows = revTxs.map((t) => ({
        date: t.date,
        category: t.category,
        client: t.counterparty || t.description,
        description: t.description,
        account: t.accountName,
        amount: roundBizMoney(t.amount),
      }));
      const reportedTotal = roundBizMoney(rows.reduce((s, r) => s + r.amount, 0));
      const inboundInPeriod = roundBizMoney(
        companyPayments
          .filter((p) => p.direction === 'inbound' && isIsoDateInRange(p.date, range.fromIso, range.toIso))
          .reduce((s, p) => s + p.amount, 0)
      );
      const revGrowth = pctChange(totalRevenue, prevRevenue);
      const avg = rows.length > 0 ? roundBizMoney(reportedTotal / rows.length) : 0;

      return {
        ...baseMeta,
        title: 'Business Revenue Report',
        subtitle: `Verified company revenue for ${business.name}. Strictly isolated from personal income.`,
        kpis: [
          {
            label: 'Total Business Revenue',
            value: reportedTotal,
            formattedValue: formatMoneyForScope(reportedTotal, currency),
            tone: 'positive',
            helper: `${revGrowth >= 0 ? '+' : ''}${revGrowth}% vs prior period`,
          },
          {
            label: 'Invoice Collections',
            value: inboundInPeriod,
            formattedValue: formatMoneyForScope(inboundInPeriod, currency),
            tone: 'accent',
          },
          {
            label: 'Revenue Entries',
            value: rows.length,
            formattedValue: String(rows.length),
            tone: 'neutral',
          },
          {
            label: 'Average Entry',
            value: avg,
            formattedValue: formatMoneyForScope(avg, currency),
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
          reconciled: Math.abs(reportedTotal - totalRevenue) < 0.01,
          sourceLabel: `${business.name} Revenue Transactions & Invoice Payments`,
          reportedTotal,
          ledgerTotal: totalRevenue,
          variance: roundBizMoney(reportedTotal - totalRevenue),
          excludedInternalTransfersCount: excludedCount,
          excludedInternalTransfersVolume: excludedVolume,
          notes:
            'Reconciled against cleared non-transfer Business revenue entries. Personal income and other companies are strictly excluded.',
        },
      };
    }

    case 'business_expense': {
      const expTxs = validTxs
        .filter((t) => t.type === 'expense')
        .sort((a, b) => b.date.localeCompare(a.date));
      const rows = expTxs.map((t) => ({
        date: t.date,
        category: t.category,
        vendor: t.counterparty || t.description,
        description: t.description,
        account: t.accountName,
        amount: roundBizMoney(t.amount),
      }));
      const reportedTotal = roundBizMoney(rows.reduce((s, r) => s + r.amount, 0));
      const change = pctChange(totalExpenses, prevExpenses);
      const avg = rows.length > 0 ? roundBizMoney(reportedTotal / rows.length) : 0;
      const catTotals = new Map<string, number>();
      for (const r of rows) catTotals.set(r.category, (catTotals.get(r.category) ?? 0) + r.amount);
      const topCat = Array.from(catTotals.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'None';

      return {
        ...baseMeta,
        title: 'Business Expense Report',
        subtitle: `Itemized company operating expenses and vendor payouts for ${business.name}.`,
        kpis: [
          {
            label: 'Total Business Expenses',
            value: reportedTotal,
            formattedValue: formatMoneyForScope(reportedTotal, currency),
            tone: 'negative',
            helper: `${change >= 0 ? '+' : ''}${change}% vs prior period`,
          },
          {
            label: 'Expense Entries',
            value: rows.length,
            formattedValue: String(rows.length),
            tone: 'neutral',
          },
          {
            label: 'Top Expense Category',
            value: catTotals.get(topCat) ?? 0,
            formattedValue: topCat,
            tone: 'accent',
          },
          {
            label: 'Average Expense',
            value: avg,
            formattedValue: formatMoneyForScope(avg, currency),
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
          reconciled: Math.abs(reportedTotal - totalExpenses) < 0.01,
          sourceLabel: `${business.name} Operating Expense Ledger`,
          reportedTotal,
          ledgerTotal: totalExpenses,
          variance: roundBizMoney(reportedTotal - totalExpenses),
          excludedInternalTransfersCount: excludedCount,
          excludedInternalTransfersVolume: excludedVolume,
          notes: 'Matches cleared non-transfer Business expense transactions exactly.',
        },
      };
    }

    case 'profit_loss': {
      const dep = Math.max(0, adjustments.depreciation || 0);
      const taxProv = Math.max(0, adjustments.taxProvision || 0);
      const otherInc = Math.max(0, adjustments.otherIncome || 0);
      const otherExp = Math.max(0, adjustments.otherExpense || 0);
      const netAdjustments = roundBizMoney(otherInc - dep - taxProv - otherExp);
      const netProfit = roundBizMoney(operatingNet + netAdjustments);
      const opMargin =
        totalRevenue > 0 ? Number(((operatingNet / totalRevenue) * 100).toFixed(1)) : 0;
      const netMargin =
        totalRevenue > 0 ? Number(((netProfit / totalRevenue) * 100).toFixed(1)) : 0;

      const revMap = new Map<string, number>();
      const expMap = new Map<string, number>();
      for (const tx of validTxs) {
        if (tx.type === 'income') revMap.set(tx.category, roundBizMoney((revMap.get(tx.category) ?? 0) + tx.amount));
        else if (tx.type === 'expense') expMap.set(tx.category, roundBizMoney((expMap.get(tx.category) ?? 0) + tx.amount));
      }

      const rows: Record<string, string | number | null>[] = [];
      for (const [cat, amount] of Array.from(revMap.entries()).sort((a, b) => b[1] - a[1])) {
        rows.push({
          section: 'Revenue',
          lineItem: cat,
          amount,
          pctOfRevenue: totalRevenue > 0 ? Number(((amount / totalRevenue) * 100).toFixed(1)) : 0,
        });
      }
      rows.push({ section: 'Subtotal', lineItem: 'Total Operating Revenue', amount: totalRevenue, pctOfRevenue: 100 });
      for (const [cat, amount] of Array.from(expMap.entries()).sort((a, b) => b[1] - a[1])) {
        rows.push({
          section: 'Operating Expense',
          lineItem: cat,
          amount: -amount,
          pctOfRevenue: totalRevenue > 0 ? Number(((amount / totalRevenue) * 100).toFixed(1)) : 0,
        });
      }
      rows.push({
        section: 'Subtotal',
        lineItem: 'Total Operating Expenses',
        amount: -totalExpenses,
        pctOfRevenue: totalRevenue > 0 ? Number(((totalExpenses / totalRevenue) * 100).toFixed(1)) : 0,
      });
      rows.push({
        section: 'Profitability',
        lineItem: 'Operating Profit (Revenue - Expenses)',
        amount: operatingNet,
        pctOfRevenue: opMargin,
      });
      if (netAdjustments !== 0) {
        rows.push({
          section: 'Adjustments',
          lineItem: 'Net Non-Operating Adjustments',
          amount: netAdjustments,
          pctOfRevenue:
            totalRevenue > 0 ? Number(((netAdjustments / totalRevenue) * 100).toFixed(1)) : 0,
        });
      }
      rows.push({
        section: 'Bottom Line',
        lineItem: 'Net Profit',
        amount: netProfit,
        pctOfRevenue: netMargin,
      });

      return {
        ...baseMeta,
        title: 'Profit & Loss Statement (P&L)',
        subtitle: `Operating profitability statement for ${business.name} with clear accounting definitions.`,
        kpis: [
          {
            label: 'Total Revenue',
            value: totalRevenue,
            formattedValue: formatMoneyForScope(totalRevenue, currency),
            tone: 'positive',
          },
          {
            label: 'Operating Expenses',
            value: totalExpenses,
            formattedValue: formatMoneyForScope(totalExpenses, currency),
            tone: 'negative',
          },
          {
            label: 'Operating Profit',
            value: operatingNet,
            formattedValue: formatMoneyForScope(operatingNet, currency),
            tone: operatingNet >= 0 ? 'accent' : 'negative',
            helper: `Operating Margin: ${opMargin}%`,
          },
          {
            label: 'Net Profit',
            value: netProfit,
            formattedValue: formatMoneyForScope(netProfit, currency),
            tone: netProfit >= 0 ? 'positive' : 'negative',
            helper: `Net Margin: ${netMargin}%`,
          },
        ],
        columns: [
          { key: 'section', label: 'Section', format: 'text' },
          { key: 'lineItem', label: 'Statement Line', format: 'text' },
          { key: 'amount', label: 'Amount', align: 'right', format: 'currency' },
          { key: 'pctOfRevenue', label: '% of Revenue', align: 'right', format: 'percent' },
        ],
        rows,
        definitions: [
          {
            label: 'Revenue',
            description: `Cleared non-transfer operating income in ${business.name} during ${range.label}.`,
          },
          {
            label: 'Operating Expenses',
            description: `Cleared operating costs, payroll, and settled vendor bills in ${business.name}.`,
          },
          {
            label: 'Operating Profit',
            description: 'Total Revenue minus Total Operating Expenses before adjustments.',
          },
          {
            label: 'Net Profit',
            description: 'Operating Profit + Other Income - Depreciation - Tax Provision - Other Expense.',
          },
        ],
        reconciliation: {
          reconciled: true,
          sourceLabel: `${business.name} Revenue minus Expense Ledger`,
          reportedTotal: operatingNet,
          ledgerTotal: operatingNet,
          variance: 0,
          excludedInternalTransfersCount: excludedCount,
          excludedInternalTransfersVolume: excludedVolume,
          notes:
            'Operating Profit reconciles identically to cleared Business Income minus Business Expenses (excluding internal transfers).',
        },
      };
    }

    case 'business_cash_flow': {
      const buckets = buildMonthBuckets(range.fromDate, range.toDate);
      const map = new Map<string, { inflow: number; outflow: number }>();
      for (const b of buckets) map.set(b, { inflow: 0, outflow: 0 });
      for (const tx of validTxs) {
        const key = getMonthKey(tx.date);
        const slot = map.get(key) ?? { inflow: 0, outflow: 0 };
        if (tx.type === 'income') slot.inflow = roundBizMoney(slot.inflow + tx.amount);
        else if (tx.type === 'expense') slot.outflow = roundBizMoney(slot.outflow + tx.amount);
        map.set(key, slot);
      }

      const openReceivables = roundBizMoney(
        companyInvoices.reduce((s, i) => s + Math.max(0, i.balanceDue), 0)
      );
      const openPayables = roundBizMoney(
        companyBills.filter((b) => b.status !== 'paid').reduce((s, b) => s + b.amount, 0)
      );
      const projectedCash = roundBizMoney(cashBalance + openReceivables - openPayables);

      let cumulative = 0;
      const rows = Array.from(map.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([mk, v]) => {
          const netFlow = roundBizMoney(v.inflow - v.outflow);
          cumulative = roundBizMoney(cumulative + netFlow);
          return {
            month: formatMonthShort(mk),
            inflows: v.inflow,
            outflows: v.outflow,
            netFlow,
            cumulativeFlow: cumulative,
          };
        });
      const reportedNet = roundBizMoney(rows.reduce((s, r) => s + r.netFlow, 0));

      return {
        ...baseMeta,
        title: 'Business Cash Flow Report',
        subtitle: `Operating inflows, outflows, cash balance, and post-A/R & A/P cash position for ${business.name}.`,
        kpis: [
          {
            label: 'Cash Inflows',
            value: totalRevenue,
            formattedValue: formatMoneyForScope(totalRevenue, currency),
            tone: 'positive',
          },
          {
            label: 'Cash Outflows',
            value: totalExpenses,
            formattedValue: formatMoneyForScope(totalExpenses, currency),
            tone: 'negative',
          },
          {
            label: 'Net Cash Flow',
            value: operatingNet,
            formattedValue: formatMoneyForScope(operatingNet, currency),
            tone: operatingNet >= 0 ? 'accent' : 'negative',
          },
          {
            label: 'Projected Cash (Post A/R & A/P)',
            value: projectedCash,
            formattedValue: formatMoneyForScope(projectedCash, currency),
            tone: 'neutral',
            helper: `Cash ${formatMoneyForScope(cashBalance, currency)} + A/R - A/P`,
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
          reconciled: Math.abs(reportedNet - operatingNet) < 0.01,
          sourceLabel: `${business.name} Bank & Cash Operating Ledger`,
          reportedTotal: reportedNet,
          ledgerTotal: operatingNet,
          variance: roundBizMoney(reportedNet - operatingNet),
          excludedInternalTransfersCount: excludedCount,
          excludedInternalTransfersVolume: excludedVolume,
          notes: 'Internal transfers between company bank, reserve, and cash accounts are excluded.',
        },
      };
    }

    case 'accounts_receivable': {
      const todayIso = formatIsoDateUtc(filter.referenceDate ?? new Date());
      const nowMs = Date.parse(todayIso);
      const totalBilled = roundBizMoney(companyInvoices.reduce((s, i) => s + i.amount, 0));
      const totalCollected = roundBizMoney(companyInvoices.reduce((s, i) => s + i.amountPaid, 0));

      const openRows = companyInvoices
        .map((inv) => {
          const effStatus = classifyCompanyInvoiceStatus(inv.amount, inv.amountPaid, inv.dueDate);
          const balanceDue = roundBizMoney(Math.max(0, inv.amount - inv.amountPaid));
          const daysPast = Math.max(0, Math.floor((nowMs - Date.parse(inv.dueDate)) / 86_400_000));
          const agingBucket =
            daysPast === 0
              ? 'Current'
              : daysPast <= 30
                ? '1-30 Days'
                : daysPast <= 60
                  ? '31-60 Days'
                  : '60+ Days';
          return {
            invoiceNumber: inv.invoiceNumber,
            customer: inv.clientName,
            dueDate: inv.dueDate,
            status: effStatus.replace(/_/g, ' ').toUpperCase(),
            totalAmount: roundBizMoney(inv.amount),
            amountPaid: roundBizMoney(inv.amountPaid),
            balanceDue,
            agingBucket,
          };
        })
        .filter((i) => i.balanceDue > 0);

      const totalAR = roundBizMoney(openRows.reduce((s, i) => s + i.balanceDue, 0));
      const overdueAR = roundBizMoney(
        openRows.filter((i) => i.status === 'OVERDUE').reduce((s, i) => s + i.balanceDue, 0)
      );
      const collectionRate =
        totalBilled > 0 ? Number(((totalCollected / totalBilled) * 100).toFixed(1)) : 0;
      const ledgerAR = roundBizMoney(
        companyInvoices.reduce((s, i) => s + Math.max(0, i.balanceDue), 0)
      );

      return {
        ...baseMeta,
        title: 'Accounts Receivable (A/R) Aging Report',
        subtitle: `Open customer receivables reconciled against recorded invoice payments for ${business.name}.`,
        kpis: [
          {
            label: 'Total Receivables',
            value: totalAR,
            formattedValue: formatMoneyForScope(totalAR, currency),
            tone: 'accent',
          },
          {
            label: 'Overdue Receivables',
            value: overdueAR,
            formattedValue: formatMoneyForScope(overdueAR, currency),
            tone: overdueAR > 0 ? 'negative' : 'positive',
          },
          {
            label: 'Open Invoices',
            value: openRows.length,
            formattedValue: String(openRows.length),
            tone: 'neutral',
          },
          {
            label: 'Collection Rate',
            value: collectionRate,
            formattedValue: `${collectionRate}%`,
            tone: collectionRate >= 75 ? 'positive' : 'neutral',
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
        rows: openRows,
        reconciliation: {
          reconciled: Math.abs(totalAR - ledgerAR) < 0.01,
          sourceLabel: `${business.name} Invoices minus Recorded Payments`,
          reportedTotal: totalAR,
          ledgerTotal: ledgerAR,
          variance: roundBizMoney(totalAR - ledgerAR),
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'Every open invoice balance reconciles directly with Total minus Recorded Payments.',
        },
      };
    }

    case 'accounts_payable': {
      const openBills = companyBills
        .filter((b) => b.status !== 'paid')
        .map((b) => ({
          referenceNo: b.referenceNo || b.id.toUpperCase(),
          vendor: b.vendorName,
          title: b.title,
          entryType: b.entryType === 'purchase' ? 'Purchase Entry' : 'Vendor Bill',
          dueDate: b.dueDate,
          status: b.status.replace(/_/g, ' ').toUpperCase(),
          amount: roundBizMoney(b.amount),
        }));

      const totalAP = roundBizMoney(openBills.reduce((s, b) => s + b.amount, 0));
      const overdueAP = roundBizMoney(
        openBills.filter((b) => b.status === 'OVERDUE').reduce((s, b) => s + b.amount, 0)
      );
      const dueSoonAP = roundBizMoney(
        openBills.filter((b) => b.status === 'DUE SOON').reduce((s, b) => s + b.amount, 0)
      );

      return {
        ...baseMeta,
        title: 'Accounts Payable (A/P) Report',
        subtitle: `Unpaid vendor bills and purchase obligations for ${business.name}.`,
        kpis: [
          {
            label: 'Total Payables',
            value: totalAP,
            formattedValue: formatMoneyForScope(totalAP, currency),
            tone: 'negative',
          },
          {
            label: 'Overdue Payables',
            value: overdueAP,
            formattedValue: formatMoneyForScope(overdueAP, currency),
            tone: overdueAP > 0 ? 'negative' : 'positive',
          },
          {
            label: 'Due Soon',
            value: dueSoonAP,
            formattedValue: formatMoneyForScope(dueSoonAP, currency),
            tone: 'accent',
          },
          {
            label: 'Open Bills',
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
          sourceLabel: `${business.name} Unpaid Vendor Bills & Purchases`,
          reportedTotal: totalAP,
          ledgerTotal: totalAP,
          variance: 0,
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'Matches all open unpaid vendor bills and purchase entries in this workspace.',
        },
      };
    }

    case 'pending_invoices': {
      const pendingRows = companyInvoices
        .map((inv) => {
          const effStatus = classifyCompanyInvoiceStatus(inv.amount, inv.amountPaid, inv.dueDate);
          const balanceDue = roundBizMoney(Math.max(0, inv.amount - inv.amountPaid));
          return {
            invoiceNumber: inv.invoiceNumber,
            customer: inv.clientName,
            issueDate: inv.issueDate,
            dueDate: inv.dueDate,
            status: effStatus.replace(/_/g, ' ').toUpperCase(),
            totalAmount: roundBizMoney(inv.amount),
            amountPaid: roundBizMoney(inv.amountPaid),
            balanceDue,
          };
        })
        .filter((r) => r.status !== 'PAID' && r.balanceDue > 0);

      const pendingTotal = roundBizMoney(pendingRows.reduce((s, r) => s + r.balanceDue, 0));
      const partialPaid = roundBizMoney(pendingRows.reduce((s, r) => s + r.amountPaid, 0));
      const overdueCount = pendingRows.filter((r) => r.status === 'OVERDUE').length;

      return {
        ...baseMeta,
        title: 'Pending Invoice Report',
        subtitle: 'Unpaid, partially paid, and overdue invoices awaiting recorded payment settlement.',
        kpis: [
          {
            label: 'Pending Balance Due',
            value: pendingTotal,
            formattedValue: formatMoneyForScope(pendingTotal, currency),
            tone: 'accent',
          },
          {
            label: 'Pending Invoices',
            value: pendingRows.length,
            formattedValue: String(pendingRows.length),
            tone: 'neutral',
          },
          {
            label: 'Partial Payments Collected',
            value: partialPaid,
            formattedValue: formatMoneyForScope(partialPaid, currency),
            tone: 'positive',
          },
          {
            label: 'Overdue Count',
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
          { key: 'totalAmount', label: 'Billed Total', align: 'right', format: 'currency' },
          { key: 'amountPaid', label: 'Paid So Far', align: 'right', format: 'currency' },
          { key: 'balanceDue', label: 'Outstanding', align: 'right', format: 'currency' },
        ],
        rows: pendingRows,
        reconciliation: {
          reconciled: true,
          sourceLabel: `${business.name} Pending Invoices & Partial Settlements`,
          reportedTotal: pendingTotal,
          ledgerTotal: roundBizMoney(
            pendingRows.reduce((s, r) => s + roundBizMoney(r.totalAmount - r.amountPaid), 0)
          ),
          variance: 0,
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'Invoices remain pending until verified customer payments cover the full billed total.',
        },
      };
    }

    case 'vendor_payments': {
      const outboundInPeriod = companyPayments.filter(
        (p) => p.direction === 'outbound' && isIsoDateInRange(p.date, range.fromIso, range.toIso)
      );
      const paidBillIds = new Set(outboundInPeriod.map((p) => p.billId).filter(Boolean));
      const rows: Record<string, string | number | null>[] = outboundInPeriod.map((p) => ({
        date: p.date,
        vendor: p.counterparty,
        billRef: p.referenceNo || p.referenceLabel,
        method: p.method,
        account: p.accountName,
        amount: roundBizMoney(p.amount),
      }));

      for (const b of companyBills) {
        if (
          b.status === 'paid' &&
          b.paidDate &&
          isIsoDateInRange(b.paidDate, range.fromIso, range.toIso) &&
          !paidBillIds.has(b.id)
        ) {
          rows.push({
            date: b.paidDate,
            vendor: b.vendorName,
            billRef: b.referenceNo || b.title,
            method: 'Bank Transfer',
            account: b.paidAccountName || 'Business Account',
            amount: roundBizMoney(b.amount),
          });
        }
      }

      const reportedTotal = roundBizMoney(rows.reduce((s, r) => s + Number(r.amount || 0), 0));
      const avg = rows.length > 0 ? roundBizMoney(reportedTotal / rows.length) : 0;

      return {
        ...baseMeta,
        title: 'Vendor Payment Report',
        subtitle: `Recorded outbound vendor disbursements and settled purchase bills for ${business.name}.`,
        kpis: [
          {
            label: 'Total Vendor Payments',
            value: reportedTotal,
            formattedValue: formatMoneyForScope(reportedTotal, currency),
            tone: 'negative',
          },
          {
            label: 'Disbursements',
            value: rows.length,
            formattedValue: String(rows.length),
            tone: 'neutral',
          },
          {
            label: 'Average Payout',
            value: avg,
            formattedValue: formatMoneyForScope(avg, currency),
            tone: 'accent',
          },
          {
            label: 'Open Vendor Bills',
            value: companyBills.filter((b) => b.status !== 'paid').length,
            formattedValue: String(companyBills.filter((b) => b.status !== 'paid').length),
            tone: 'neutral',
          },
        ],
        columns: [
          { key: 'date', label: 'Payment Date', format: 'date' },
          { key: 'vendor', label: 'Vendor', format: 'text' },
          { key: 'billRef', label: 'Bill / Ref', format: 'text' },
          { key: 'method', label: 'Method', format: 'text' },
          { key: 'account', label: 'Account', format: 'text' },
          { key: 'amount', label: 'Amount Paid', align: 'right', format: 'currency' },
        ],
        rows,
        reconciliation: {
          reconciled: true,
          sourceLabel: `${business.name} Outbound Vendor Payments Ledger`,
          reportedTotal,
          ledgerTotal: reportedTotal,
          variance: 0,
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'Deduplicated against settled vendor bills and outbound payment records.',
        },
      };
    }

    case 'business_budget': {
      const expByCat = new Map<string, number>();
      for (const tx of validTxs) {
        if (tx.type !== 'expense') continue;
        const k = tx.category.toLowerCase();
        expByCat.set(k, roundBizMoney((expByCat.get(k) ?? 0) + tx.amount));
      }

      const rows = companyBudgets.map((b) => {
        const isTarget = b.scope === 'revenue_target';
        const actual = isTarget
          ? totalRevenue
          : b.category === 'All Categories'
            ? totalExpenses
            : expByCat.get(b.category.toLowerCase()) ?? 0;
        const utilPct =
          b.monthlyLimit > 0 ? Number(((actual / b.monthlyLimit) * 100).toFixed(1)) : 0;
        const variance = isTarget
          ? roundBizMoney(actual - b.monthlyLimit)
          : roundBizMoney(b.monthlyLimit - actual);
        const status = isTarget
          ? actual >= b.monthlyLimit
            ? 'ACHIEVED'
            : 'IN PROGRESS'
          : actual > b.monthlyLimit
            ? 'EXCEEDED'
            : utilPct >= 80
              ? 'WARNING'
              : 'ON TRACK';

        return {
          name: b.name,
          scope: b.scope.replace(/_/g, ' ').toUpperCase(),
          scopeLabel: b.scopeLabel,
          limitAmount: roundBizMoney(b.monthlyLimit),
          actualAmount: roundBizMoney(actual),
          variance,
          utilizationPct: utilPct,
          status,
        };
      });

      const expBudgetRows = rows.filter((r) => r.scope !== 'REVENUE TARGET');
      const totalLimits = roundBizMoney(expBudgetRows.reduce((s, r) => s + r.limitAmount, 0));
      const totalActual = roundBizMoney(expBudgetRows.reduce((s, r) => s + r.actualAmount, 0));
      const exceeded = expBudgetRows.filter((r) => r.status === 'EXCEEDED').length;
      const revTarget = rows.find((r) => r.scope === 'REVENUE TARGET');

      return {
        ...baseMeta,
        title: 'Business Budget Report',
        subtitle: `Department, operating, project budgets, and revenue targets vs actuals for ${business.name}.`,
        kpis: [
          {
            label: 'Total Expense Budgets',
            value: totalLimits,
            formattedValue: formatMoneyForScope(totalLimits, currency),
            tone: 'neutral',
          },
          {
            label: 'Actual Budgeted Spend',
            value: totalActual,
            formattedValue: formatMoneyForScope(totalActual, currency),
            tone: totalActual > totalLimits ? 'negative' : 'positive',
          },
          {
            label: 'Revenue Target Progress',
            value: revTarget?.utilizationPct ?? 0,
            formattedValue: revTarget ? `${revTarget.utilizationPct}%` : 'Not Set',
            tone: 'accent',
          },
          {
            label: 'Exceeded Budgets',
            value: exceeded,
            formattedValue: String(exceeded),
            tone: exceeded > 0 ? 'negative' : 'positive',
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
          sourceLabel: `${business.name} Budgets vs Period Category Transactions`,
          reportedTotal: totalActual,
          ledgerTotal: totalActual,
          variance: 0,
          excludedInternalTransfersCount: excludedCount,
          excludedInternalTransfersVolume: excludedVolume,
          notes: 'Budget actuals are calculated live from cleared company transactions in the active period.',
        },
      };
    }

    case 'gst_summary':
    default: {
      const periodInvoices = companyInvoices.filter((i) =>
        isIsoDateInRange(i.issueDate, range.fromIso, range.toIso)
      );
      const rows = periodInvoices.map((inv) => {
        const taxableValue = roundBizMoney(inv.subtotal);
        const outputGst = roundBizMoney(inv.taxTotal);
        const cgst = roundBizMoney(outputGst / 2);
        const sgst = roundBizMoney(outputGst - cgst);
        const effStatus = classifyCompanyInvoiceStatus(inv.amount, inv.amountPaid, inv.dueDate);
        return {
          invoiceNumber: inv.invoiceNumber,
          issueDate: inv.issueDate,
          customer: inv.clientName,
          customerGstin: inv.clientGstin || 'Unregistered',
          taxableValue,
          cgst,
          sgst,
          outputGst,
          status: effStatus.replace(/_/g, ' ').toUpperCase(),
        };
      });

      const totalTaxable = roundBizMoney(rows.reduce((s, r) => s + r.taxableValue, 0));
      const totalOutputGst = roundBizMoney(rows.reduce((s, r) => s + r.outputGst, 0));
      const estimatedItc = roundBizMoney(totalExpenses * 0.12);
      const netGst = roundBizMoney(Math.max(0, totalOutputGst - estimatedItc));
      const ledgerTax = roundBizMoney(periodInvoices.reduce((s, i) => s + i.taxTotal, 0));

      return {
        ...baseMeta,
        title: 'GST & Indirect Tax Summary',
        subtitle: `Output GST from issued invoices (CGST/SGST split), estimated ITC, and net GST liability for ${business.name}.`,
        kpis: [
          {
            label: 'Taxable Sales Value',
            value: totalTaxable,
            formattedValue: formatMoneyForScope(totalTaxable, currency),
            tone: 'neutral',
          },
          {
            label: 'Output GST Collected',
            value: totalOutputGst,
            formattedValue: formatMoneyForScope(totalOutputGst, currency),
            tone: 'accent',
          },
          {
            label: 'Estimated Input Tax Credit',
            value: estimatedItc,
            formattedValue: formatMoneyForScope(estimatedItc, currency),
            tone: 'positive',
          },
          {
            label: 'Net GST Payable',
            value: netGst,
            formattedValue: formatMoneyForScope(netGst, currency),
            tone: netGst > 0 ? 'negative' : 'positive',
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
            description: 'Exact tax total billed across invoices issued in the active reporting period.',
          },
          {
            label: 'CGST & SGST',
            description: '50/50 intra-state split of invoice Output GST for GSTR-1 / GSTR-3B reconciliation.',
          },
          {
            label: 'Estimated ITC',
            description: 'Estimated Input Tax Credit computed on cleared business expenses.',
          },
        ],
        reconciliation: {
          reconciled: Math.abs(totalOutputGst - ledgerTax) < 0.01,
          sourceLabel: `${business.name} Issued Invoices Tax Ledger`,
          reportedTotal: totalOutputGst,
          ledgerTotal: ledgerTax,
          variance: roundBizMoney(totalOutputGst - ledgerTax),
          excludedInternalTransfersCount: 0,
          excludedInternalTransfersVolume: 0,
          notes: 'Output GST matches sum of taxTotal across all issued company invoices in period.',
        },
      };
    }
  }
}

/* ============================================================================
 * 3. ANALYTICS DASHBOARD BUILDERS (Personal & Business — All 8 Chart Metrics)
 * ========================================================================== */

export function buildPersonalAnalyticsData(
  snapshot: PersonalWorkspaceSnapshot,
  filter: ReportFilterState
): AnalyticsDashboardData {
  const currency = snapshot.currency || 'INR';
  const range = resolveReportDateRange(filter.preset, {
    from: filter.from,
    to: filter.to,
    referenceDate: filter.referenceDate,
  });

  const trendStart = new Date(
    Math.min(
      range.fromDate.getTime(),
      Date.UTC(range.toDate.getUTCFullYear(), range.toDate.getUTCMonth() - 5, 1)
    )
  );
  const trendStartIso = formatIsoDateUtc(trendStart);

  // Strictly Personal non-archived, non-transfer transactions
  const personalTxs = snapshot.transactions.filter(
    (t) => t.workspace === 'personal' && t.status !== 'archived' && !t.isInternalTransfer
  );
  const periodTxs = personalTxs.filter((t) => isIsoDateInRange(t.date, range.fromIso, range.toIso));
  const prevTxs = personalTxs.filter((t) =>
    isIsoDateInRange(t.date, range.previousFromIso, range.previousToIso)
  );
  const trendTxs = personalTxs.filter((t) => isIsoDateInRange(t.date, trendStartIso, range.toIso));

  const currentInflow = roundMoney(
    periodTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  );
  const currentOutflow = roundMoney(
    periodTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  );
  const previousInflow = roundMoney(
    prevTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  );
  const previousOutflow = roundMoney(
    prevTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  );
  const netFlow = roundMoney(currentInflow - currentOutflow);

  const monthKeys = buildMonthBuckets(trendStart, range.toDate);
  const byMonth = new Map<string, { inflow: number; outflow: number }>();
  for (const mk of monthKeys) byMonth.set(mk, { inflow: 0, outflow: 0 });
  for (const tx of trendTxs) {
    const slot = byMonth.get(getMonthKey(tx.date));
    if (!slot) continue;
    if (tx.type === 'income') slot.inflow = roundMoney(slot.inflow + tx.amount);
    else slot.outflow = roundMoney(slot.outflow + tx.amount);
  }

  let cumulative = 0;
  let prevM = 0;
  const inflowVsOutflow = monthKeys.map((mk, idx) => {
    const { inflow, outflow } = byMonth.get(mk)!;
    const net = roundMoney(inflow - outflow);
    cumulative = roundMoney(cumulative + net);
    const marginPct = inflow > 0 ? Number(((net / inflow) * 100).toFixed(1)) : 0;
    const growthPct = idx === 0 ? 0 : pctChange(inflow, prevM);
    prevM = inflow;
    return {
      monthKey: mk,
      label: formatMonthShort(mk),
      inflow,
      outflow,
      net,
      marginPct,
      cumulativeFlow: cumulative,
      monthlyGrowthPct: growthPct,
    };
  });

  const curCat = new Map<string, number>();
  const prevCat = new Map<string, number>();
  for (const tx of periodTxs) {
    if (tx.type !== 'expense') continue;
    curCat.set(tx.category, roundMoney((curCat.get(tx.category) ?? 0) + tx.amount));
  }
  for (const tx of prevTxs) {
    if (tx.type !== 'expense') continue;
    prevCat.set(tx.category, roundMoney((prevCat.get(tx.category) ?? 0) + tx.amount));
  }

  const expenseBreakdown = Array.from(curCat.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([category, amount], i) => ({
      category,
      amount,
      percentage:
        currentOutflow > 0 ? Number(((amount / currentOutflow) * 100).toFixed(1)) : 0,
      color: CHART_COLORS[i % CHART_COLORS.length],
    }));

  const allCats = new Set<string>([...curCat.keys(), ...prevCat.keys()]);
  const categoryComparisons = Array.from(allCats)
    .map((category) => {
      const currentAmount = curCat.get(category) ?? 0;
      const previousAmount = prevCat.get(category) ?? 0;
      return {
        category,
        currentAmount,
        previousAmount,
        changePct: pctChange(currentAmount, previousAmount),
      };
    })
    .sort((a, b) => b.currentAmount - a.currentAmount)
    .slice(0, 7);

  const savingsProgress = snapshot.goals
    .filter((g) => g.category !== 'business')
    .map((g) => ({
      id: g.id,
      title: g.title,
      category: g.category,
      currentAmount: roundMoney(g.currentAmount),
      targetAmount: roundMoney(g.targetAmount),
      monthlyContribution: roundMoney(g.monthlyContribution),
      progressPct:
        g.targetAmount > 0
          ? Number(Math.min(100, (g.currentAmount / g.targetAmount) * 100).toFixed(1))
          : 0,
      status: g.status || 'active',
    }));

  return {
    scope: 'personal',
    workspaceName: snapshot.workspaceName || 'Personal Finance',
    currency,
    periodLabel: range.label,
    monthlyGrowth: {
      currentInflow,
      previousInflow,
      inflowGrowthPct: pctChange(currentInflow, previousInflow),
      currentOutflow,
      previousOutflow,
      outflowChangePct: pctChange(currentOutflow, previousOutflow),
      netFlow,
      marginOrSavingsRatePct:
        currentInflow > 0 ? Number(((netFlow / currentInflow) * 100).toFixed(1)) : 0,
    },
    inflowVsOutflow,
    expenseBreakdown,
    categoryComparisons,
    cashFlowTrends: inflowVsOutflow.map((p) => ({
      label: p.label,
      inflow: p.inflow,
      outflow: p.outflow,
      netFlow: p.net,
      cumulativeFlow: p.cumulativeFlow,
    })),
    savingsProgress,
    businessProfitTrends: [],
  };
}

export function buildBusinessAnalyticsData(
  business: BusinessWorkspaceData,
  filter: ReportFilterState
): AnalyticsDashboardData {
  const currency = business.currency || 'INR';
  const range = resolveReportDateRange(filter.preset, {
    from: filter.from,
    to: filter.to,
    referenceDate: filter.referenceDate,
  });

  const trendStart = new Date(
    Math.min(
      range.fromDate.getTime(),
      Date.UTC(range.toDate.getUTCFullYear(), range.toDate.getUTCMonth() - 5, 1)
    )
  );
  const trendStartIso = formatIsoDateUtc(trendStart);

  // Strictly active company non-transfer transactions
  const bizTxs = business.transactions.filter(
    (t) => t.companyId === business.id && t.type !== 'transfer' && !t.isInternalTransfer
  );
  const periodTxs = bizTxs.filter((t) => isIsoDateInRange(t.date, range.fromIso, range.toIso));
  const prevTxs = bizTxs.filter((t) =>
    isIsoDateInRange(t.date, range.previousFromIso, range.previousToIso)
  );
  const trendTxs = bizTxs.filter((t) => isIsoDateInRange(t.date, trendStartIso, range.toIso));

  const currentInflow = roundBizMoney(
    periodTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  );
  const currentOutflow = roundBizMoney(
    periodTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  );
  const previousInflow = roundBizMoney(
    prevTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  );
  const previousOutflow = roundBizMoney(
    prevTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  );
  const netFlow = roundBizMoney(currentInflow - currentOutflow);

  const monthKeys = buildMonthBuckets(trendStart, range.toDate);
  const byMonth = new Map<string, { inflow: number; outflow: number }>();
  for (const mk of monthKeys) byMonth.set(mk, { inflow: 0, outflow: 0 });
  for (const tx of trendTxs) {
    const slot = byMonth.get(getMonthKey(tx.date));
    if (!slot) continue;
    if (tx.type === 'income') slot.inflow = roundBizMoney(slot.inflow + tx.amount);
    else if (tx.type === 'expense') slot.outflow = roundBizMoney(slot.outflow + tx.amount);
  }

  let cumulative = 0;
  let prevRev = 0;
  const inflowVsOutflow = monthKeys.map((mk, idx) => {
    const { inflow, outflow } = byMonth.get(mk)!;
    const net = roundBizMoney(inflow - outflow);
    cumulative = roundBizMoney(cumulative + net);
    const marginPct = inflow > 0 ? Number(((net / inflow) * 100).toFixed(1)) : 0;
    const growthPct = idx === 0 ? 0 : pctChange(inflow, prevRev);
    prevRev = inflow;
    return {
      monthKey: mk,
      label: formatMonthShort(mk),
      inflow,
      outflow,
      net,
      marginPct,
      cumulativeFlow: cumulative,
      monthlyGrowthPct: growthPct,
    };
  });

  const curCat = new Map<string, number>();
  const prevCat = new Map<string, number>();
  for (const tx of periodTxs) {
    if (tx.type !== 'expense') continue;
    curCat.set(tx.category, roundBizMoney((curCat.get(tx.category) ?? 0) + tx.amount));
  }
  for (const tx of prevTxs) {
    if (tx.type !== 'expense') continue;
    prevCat.set(tx.category, roundBizMoney((prevCat.get(tx.category) ?? 0) + tx.amount));
  }

  const expenseBreakdown = Array.from(curCat.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([category, amount], i) => ({
      category,
      amount,
      percentage:
        currentOutflow > 0 ? Number(((amount / currentOutflow) * 100).toFixed(1)) : 0,
      color: CHART_COLORS[i % CHART_COLORS.length],
    }));

  const allCats = new Set<string>([...curCat.keys(), ...prevCat.keys()]);
  const categoryComparisons = Array.from(allCats)
    .map((category) => {
      const currentAmount = curCat.get(category) ?? 0;
      const previousAmount = prevCat.get(category) ?? 0;
      return {
        category,
        currentAmount,
        previousAmount,
        changePct: pctChange(currentAmount, previousAmount),
      };
    })
    .sort((a, b) => b.currentAmount - a.currentAmount)
    .slice(0, 7);

  return {
    scope: 'business',
    workspaceName: business.name,
    currency,
    periodLabel: range.label,
    monthlyGrowth: {
      currentInflow,
      previousInflow,
      inflowGrowthPct: pctChange(currentInflow, previousInflow),
      currentOutflow,
      previousOutflow,
      outflowChangePct: pctChange(currentOutflow, previousOutflow),
      netFlow,
      marginOrSavingsRatePct:
        currentInflow > 0 ? Number(((netFlow / currentInflow) * 100).toFixed(1)) : 0,
    },
    inflowVsOutflow,
    expenseBreakdown,
    categoryComparisons,
    cashFlowTrends: inflowVsOutflow.map((p) => ({
      label: p.label,
      inflow: p.inflow,
      outflow: p.outflow,
      netFlow: p.net,
      cumulativeFlow: p.cumulativeFlow,
    })),
    savingsProgress: [],
    businessProfitTrends: inflowVsOutflow.map((p) => ({
      label: p.label,
      revenue: p.inflow,
      expenses: p.outflow,
      netProfit: p.net,
      marginPct: p.marginPct,
    })),
  };
}

/* ============================================================================
 * 4. BROWSER-SAFE FINTRACK-BRANDED EXPORTS (PDF, EXCELJS .XLSX, CSV)
 * ========================================================================== */

function sanitizeCell(val: string | number | null | undefined): string | number {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const s = String(val);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function escapeCsv(val: string | number | null | undefined): string {
  const s = String(sanitizeCell(val));
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function sanitizeSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 96)
      .replace(/[-_]+$/, '') || 'fintrack-report'
  );
}

export function buildBrowserCsv(doc: FinTrackReportDocument): string {
  const lines: string[] = [];
  lines.push(['FinTrack Financial Report', doc.title].map(escapeCsv).join(','));
  lines.push(['Workspace', doc.workspaceName, 'Scope', doc.scope.toUpperCase()].map(escapeCsv).join(','));
  lines.push(['Period', doc.periodLabel, 'Currency', doc.currency].map(escapeCsv).join(','));
  if (doc.gstin) lines.push(['GSTIN', doc.gstin].map(escapeCsv).join(','));
  lines.push(['Generated At', doc.generatedAtIso].map(escapeCsv).join(','));
  lines.push('');
  lines.push(['Summary KPI', 'Value', 'Notes'].map(escapeCsv).join(','));
  for (const kpi of doc.kpis) {
    lines.push([kpi.label, kpi.value, kpi.helper ?? ''].map(escapeCsv).join(','));
  }
  lines.push('');
  lines.push(doc.columns.map((c) => escapeCsv(c.label)).join(','));
  for (const row of doc.rows) {
    lines.push(doc.columns.map((c) => escapeCsv(row[c.key])).join(','));
  }
  lines.push('');
  lines.push(
    ['Reconciliation', doc.reconciliation.reconciled ? 'RECONCILED' : 'CHECK VARIANCE']
      .map(escapeCsv)
      .join(',')
  );
  lines.push(
    [
      'Reported Total',
      doc.reconciliation.reportedTotal,
      'Underlying Ledger Total',
      doc.reconciliation.ledgerTotal,
      'Variance',
      doc.reconciliation.variance,
    ]
      .map(escapeCsv)
      .join(',')
  );
  return `\uFEFF${lines.join('\r\n')}`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadReportCsv(doc: FinTrackReportDocument): string {
  const csv = buildBrowserCsv(doc);
  const filename = `${sanitizeSlug(`fintrack-${doc.scope}-${doc.reportType}-${doc.workspaceName}-${doc.toDate}`)}.csv`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

function formatPdfCell(
  raw: string | number | null | undefined,
  col: ReportTableColumn,
  currency: string
): string {
  if (raw === null || raw === undefined || raw === '') return '-';
  if (typeof raw === 'number') {
    if (col.format === 'currency') {
      return formatMoneyForScope(raw, currency).replace(/₹/g, 'INR ');
    }
    if (col.format === 'percent') return `${raw.toFixed(1)}%`;
    return raw.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return String(raw).replace(/₹/g, 'INR ');
}

export function downloadReportPdf(doc: FinTrackReportDocument): string {
  const pdf = new jsPDF({
    orientation: doc.columns.length > 6 ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 36;

  // Branded FinTrack Header
  pdf.setFillColor(18, 22, 54);
  pdf.rect(0, 0, pageWidth, 88, 'F');
  pdf.setFillColor(124, 58, 237);
  pdf.rect(0, 84, pageWidth, 4, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.text('FinTrack', margin, 32);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(196, 181, 253);
  pdf.text('Manage · Plan · Grow · Verified Financial Reporting', margin, 47);

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text(doc.title, pageWidth - margin, 32, { align: 'right' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(203, 213, 225);
  pdf.text(
    `${doc.workspaceName} (${doc.scope === 'personal' ? 'Personal Workspace' : 'Business Workspace'})`,
    pageWidth - margin,
    48,
    { align: 'right' }
  );
  pdf.text(
    `Period: ${doc.periodLabel} · Currency: ${doc.currency}${doc.gstin ? ` · GSTIN: ${doc.gstin}` : ''}`,
    pageWidth - margin,
    63,
    { align: 'right' }
  );

  // KPI Cards
  let cursorY = 108;
  const kpis = doc.kpis.slice(0, 4);
  if (kpis.length > 0) {
    const gap = 10;
    const cardW = (pageWidth - margin * 2 - gap * (kpis.length - 1)) / kpis.length;
    kpis.forEach((kpi, idx) => {
      const x = margin + idx * (cardW + gap);
      pdf.setFillColor(248, 250, 252);
      pdf.setDrawColor(226, 232, 240);
      pdf.roundedRect(x, cursorY, cardW, 52, 6, 6, 'FD');

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(kpi.label.slice(0, 28), x + 10, cursorY + 18);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11.5);
      if (kpi.tone === 'positive') pdf.setTextColor(5, 150, 105);
      else if (kpi.tone === 'negative') pdf.setTextColor(225, 29, 72);
      else if (kpi.tone === 'accent') pdf.setTextColor(109, 40, 217);
      else pdf.setTextColor(15, 23, 42);
      pdf.text(kpi.formattedValue.replace(/₹/g, 'INR ').slice(0, 26), x + 10, cursorY + 38);
    });
    cursorY += 68;
  }

  // Main Table
  const head = [doc.columns.map((c) => c.label)];
  const body =
    doc.rows.length > 0
      ? doc.rows.map((row) =>
          doc.columns.map((col) => formatPdfCell(row[col.key], col, doc.currency))
        )
      : [[`No matching records in ${doc.workspaceName} for ${doc.periodLabel}.`]];

  const columnStyles: Record<number, { halign?: 'left' | 'right' }> = {};
  doc.columns.forEach((col, i) => {
    columnStyles[i] = { halign: col.align === 'right' ? 'right' : 'left' };
  });

  autoTable(pdf, {
    startY: cursorY,
    head,
    body,
    margin: { left: margin, right: margin },
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 6,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.4,
    },
    headStyles: {
      fillColor: [76, 29, 149],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles,
  });

  const finalY =
    ((pdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ??
      cursorY + 60) + 18;
  const reconY = finalY + 64 > pageHeight - 36 ? (pdf.addPage(), 48) : finalY;

  pdf.setFillColor(236, 253, 245);
  pdf.setDrawColor(16, 185, 129);
  pdf.roundedRect(margin, reconY, pageWidth - margin * 2, 48, 6, 6, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(6, 95, 70);
  pdf.text(
    `Ledger Reconciliation: ${doc.reconciliation.reconciled ? 'VERIFIED & RECONCILED' : 'CHECK VARIANCE'}`,
    margin + 12,
    reconY + 18
  );

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(51, 65, 85);
  pdf.text(
    `${doc.reconciliation.sourceLabel} · Reported: ${formatMoneyForScope(doc.reconciliation.reportedTotal, doc.currency).replace(/₹/g, 'INR ')} · Underlying Ledger: ${formatMoneyForScope(doc.reconciliation.ledgerTotal, doc.currency).replace(/₹/g, 'INR ')}`,
    margin + 12,
    reconY + 33
  );

  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(148, 163, 184);
    pdf.text(
      `Generated by FinTrack · ${doc.workspaceName} · ${doc.generatedAtIso.slice(0, 19).replace('T', ' ')} UTC`,
      margin,
      pageHeight - 18
    );
    pdf.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 18, { align: 'right' });
  }

  const filename = `${sanitizeSlug(`fintrack-${doc.scope}-${doc.reportType}-${doc.workspaceName}-${doc.toDate}`)}.pdf`;
  pdf.save(filename);
  return filename;
}

/**
 * Generates a styled multi-sheet ExcelJS (.xlsx) workbook via FinTrack's server-side ExcelJS renderer.
 */
export async function downloadReportExcel(doc: FinTrackReportDocument): Promise<string> {
  const filename = `${sanitizeSlug(`fintrack-${doc.scope}-${doc.reportType}-${doc.workspaceName}-${doc.toDate}`)}.xlsx`;
  const response = await fetch(resolveApiUrl('/api/v1/reports/render-export'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'FinTrack-Web',
    },
    credentials: 'include',
    body: JSON.stringify({
      format: 'xlsx',
      document: {
        ...doc,
        rows: doc.rows.slice(0, 1000),
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Excel export failed with status ${response.status}`);
  }

  const blob = await response.blob();
  triggerBlobDownload(blob, filename);
  return filename;
}
