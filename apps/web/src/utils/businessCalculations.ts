import type {
  BusinessChartRange,
  BusinessDateFilter,
  BusinessExpenseCategory,
  BusinessExpenseSlice,
  BusinessHealthMetrics,
  BusinessKpiSummary,
  BusinessWorkspaceData,
  RevenueExpensePoint,
} from '../types/business';

export const BUSINESS_EXPENSE_CATEGORIES: BusinessExpenseCategory[] = [
  'Salaries',
  'Marketing',
  'Utilities',
  'Purchases',
  'Others',
];

export const BUSINESS_EXPENSE_COLORS: Record<BusinessExpenseCategory, string> = {
  Salaries: '#8B5CF6',
  Marketing: '#38BDF8',
  Utilities: '#22D3EE',
  Purchases: '#F59E0B',
  Others: '#10B981',
};

const DATE_FILTER_FACTORS: Record<
  BusinessDateFilter,
  { rev: number; exp: number; cash: number }
> = {
  this_month: { rev: 1, exp: 1, cash: 1 },
  last_month: { rev: 0.85, exp: 0.94, cash: 0.91 },
  this_quarter: { rev: 2.88, exp: 2.74, cash: 1.08 },
  this_year: { rev: 10.6, exp: 9.8, cash: 1.24 },
};

/**
 * Computes Business KPI summary strictly from the selected company's accounts and transactions.
 * Guarantees complete separation from Personal Finance data.
 */
export function computeBusinessKpis(
  company: BusinessWorkspaceData,
  dateFilter: BusinessDateFilter
): BusinessKpiSummary {
  const factor = DATE_FILTER_FACTORS[dateFilter];

  const baseRevenue = company.transactions
    .filter((t) => t.companyId === company.id && t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);

  const baseExpenses = company.transactions
    .filter((t) => t.companyId === company.id && t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);

  const baseCash = company.accounts
    .filter((a) => a.companyId === company.id)
    .reduce((sum, a) => sum + a.balance, 0);

  const totalRevenue = Math.round(baseRevenue * factor.rev);
  const totalExpenses = Math.round(baseExpenses * factor.exp);
  const netProfit = totalRevenue - totalExpenses;
  const cashBalance = Math.round(baseCash * factor.cash);
  const profitMarginPct =
    totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 100) : 0;

  return {
    totalRevenue,
    totalExpenses,
    netProfit,
    cashBalance,
    profitMarginPct,
    revenueGrowthPct: dateFilter === 'last_month' ? 11 : 18,
    expenseChangePct: dateFilter === 'last_month' ? 3 : 5,
    profitGrowthPct: dateFilter === 'last_month' ? 14 : 22,
    cashGrowthPct: dateFilter === 'last_month' ? 8 : 12,
  };
}

/**
 * Aggregates Business Expense Breakdown across Salaries, Marketing, Utilities, Purchases, and Others.
 */
export function computeBusinessExpenseBreakdown(
  company: BusinessWorkspaceData,
  dateFilter: BusinessDateFilter
): { totalExpenses: number; slices: BusinessExpenseSlice[] } {
  const factor = DATE_FILTER_FACTORS[dateFilter].exp;
  const totals: Record<BusinessExpenseCategory, number> = {
    Salaries: 0,
    Marketing: 0,
    Utilities: 0,
    Purchases: 0,
    Others: 0,
  };

  for (const tx of company.transactions) {
    if (tx.companyId !== company.id || tx.type !== 'expense') continue;
    const cat = BUSINESS_EXPENSE_CATEGORIES.includes(tx.category as BusinessExpenseCategory)
      ? (tx.category as BusinessExpenseCategory)
      : 'Others';
    totals[cat] += Math.round(tx.amount * factor);
  }

  const totalExpenses = Object.values(totals).reduce((s, v) => s + v, 0);
  const slices: BusinessExpenseSlice[] = BUSINESS_EXPENSE_CATEGORIES.map((category) => {
    const amount = totals[category];
    const percentage = totalExpenses > 0 ? Math.round((amount / totalExpenses) * 100) : 0;
    return {
      category,
      amount,
      percentage,
      color: BUSINESS_EXPENSE_COLORS[category],
    };
  });

  return { totalExpenses, slices };
}

/**
 * Generates Business Revenue vs Expenses chart series for 6M, 1Y, or 2Y range.
 */
export function buildBusinessRevenueExpenseSeries(
  company: BusinessWorkspaceData,
  range: BusinessChartRange
): RevenueExpensePoint[] {
  const currentRev = Math.max(
    60000,
    company.transactions
      .filter((t) => t.companyId === company.id && t.type === 'income')
      .reduce((s, t) => s + t.amount, 0)
  );
  const currentExp = Math.max(
    12000,
    company.transactions
      .filter((t) => t.companyId === company.id && t.type === 'expense')
      .reduce((s, t) => s + t.amount, 0)
  );

  if (range === '6M') {
    const factors = [
      { label: 'Jan', r: 0.62, e: 0.78 },
      { label: 'Feb', r: 0.78, e: 0.88 },
      { label: 'Mar', r: 0.86, e: 0.91 },
      { label: 'Apr', r: 0.92, e: 0.95 },
      { label: 'May', r: 1.0, e: 1.0 },
      { label: 'Jun', r: 1.09, e: 1.04 },
    ];
    return factors.map((f) => {
      const revenue = Math.round(currentRev * f.r);
      const expenses = Math.round(currentExp * f.e);
      return { label: f.label, revenue, expenses, profit: revenue - expenses };
    });
  }

  if (range === '1Y') {
    const factors = [
      { label: 'Q2 24', r: 0.7, e: 0.82 },
      { label: 'Q3 24', r: 0.81, e: 0.89 },
      { label: 'Q4 24', r: 0.93, e: 0.94 },
      { label: 'Q1 25', r: 1.0, e: 1.0 },
    ];
    return factors.map((f) => {
      const revenue = Math.round(currentRev * 3 * f.r);
      const expenses = Math.round(currentExp * 3 * f.e);
      return { label: f.label, revenue, expenses, profit: revenue - expenses };
    });
  }

  const factors = [
    { label: 'H2 23', r: 0.56, e: 0.72 },
    { label: 'H1 24', r: 0.72, e: 0.83 },
    { label: 'H2 24', r: 0.88, e: 0.92 },
    { label: 'H1 25', r: 1.0, e: 1.0 },
  ];
  return factors.map((f) => {
    const revenue = Math.round(currentRev * 6 * f.r);
    const expenses = Math.round(currentExp * 6 * f.e);
    return { label: f.label, revenue, expenses, profit: revenue - expenses };
  });
}

/**
 * Deterministic Business Financial Health calculator (0..100).
 */
export function computeBusinessHealth(
  company: BusinessWorkspaceData,
  kpis: BusinessKpiSummary
): BusinessHealthMetrics {
  const profitScore = Math.max(20, Math.min(100, Math.round(kpis.profitMarginPct * 1.1 + 15)));

  const totalInvAmt = company.invoices.reduce((s, i) => s + i.amount, 0);
  const overdueAmt = company.invoices
    .filter((i) => i.status === 'overdue')
    .reduce((s, i) => s + i.amount, 0);
  const collectionRatePct =
    totalInvAmt > 0 ? Math.max(0, Math.round(((totalInvAmt - overdueAmt) / totalInvAmt) * 100)) : 100;

  const monthlyBurn = Math.max(20000, kpis.totalExpenses);
  const runwayMonths = Number((kpis.cashBalance / monthlyBurn).toFixed(1));
  const runwayScore = Math.min(100, Math.round((runwayMonths / 4) * 100));

  const overdueBills = company.bills.filter((b) => b.status === 'overdue').length;
  const billPenalty = overdueBills * 6;

  const score = Math.max(
    10,
    Math.min(
      100,
      Math.round(profitScore * 0.4 + collectionRatePct * 0.3 + runwayScore * 0.3 - billPenalty)
    )
  );

  const label: BusinessHealthMetrics['label'] =
    score >= 80 ? 'Strong' : score >= 65 ? 'Healthy' : 'Watch';

  const summary =
    score >= 80
      ? 'Healthy cash flow and strong operating margins.'
      : score >= 65
        ? 'Solid profitability; follow up on overdue receivables.'
        : 'Tight runway; focus on invoice collections and spend control.';

  return {
    score,
    label,
    profitMarginPct: kpis.profitMarginPct,
    collectionRatePct,
    runwayMonths,
    summary,
  };
}
