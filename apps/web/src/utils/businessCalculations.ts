import type {
  BusinessBudget,
  BusinessCashFlowSummary,
  BusinessChartRange,
  BusinessCurrency,
  BusinessDateFilter,
  BusinessExpenseCategory,
  BusinessExpenseSlice,
  BusinessHealthMetrics,
  BusinessKpiSummary,
  BusinessProfitLossAdjustments,
  BusinessProfitLossReport,
  BusinessTransaction,
  BusinessWorkspaceData,
  CompanyInvoice,
  CompanyInvoiceStatus,
  InvoiceLineItem,
  RevenueExpensePoint,
} from '../types/business';

export const BUSINESS_EXPENSE_CATEGORIES: BusinessExpenseCategory[] = [
  'Salaries',
  'Marketing',
  'Utilities',
  'Purchases',
  'Others',
];

export const BUSINESS_INCOME_CATEGORIES: string[] = [
  'Client Revenue',
  'Subscription Revenue',
  'Consulting',
];

export const BUSINESS_EXPENSE_COLORS: Record<string, string> = {
  Salaries: '#8B5CF6',
  Marketing: '#38BDF8',
  Utilities: '#22D3EE',
  Purchases: '#F59E0B',
  Others: '#10B981',
};

const EXTRA_PALETTE = ['#EC4899', '#6366F1', '#14B8A6', '#F97316', '#A855F7'];

export function roundBizMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatBusinessCurrency(
  amount: number,
  currency: BusinessCurrency = 'INR',
  options?: { signed?: boolean; compact?: boolean }
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const symbolMap: Record<BusinessCurrency, string> = {
    INR: '₹',
    USD: '$',
    EUR: '€',
    GBP: '£',
  };
  const sym = symbolMap[currency] ?? '₹';

  let formatted: string;
  if (options?.compact && currency === 'INR') {
    if (abs >= 10_000_000) formatted = `${sym}${(abs / 10_000_000).toFixed(2)}Cr`;
    else if (abs >= 100_000) formatted = `${sym}${(abs / 100_000).toFixed(2)}L`;
    else if (abs >= 1000) formatted = `${sym}${(abs / 1000).toFixed(1)}k`;
    else formatted = `${sym}${Math.round(abs).toLocaleString(locale)}`;
  } else {
    formatted = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: abs % 1 === 0 ? 0 : 2,
    }).format(abs);
  }

  if (options?.signed) {
    return safe >= 0 ? `+${formatted}` : `-${formatted}`;
  }
  return safe < 0 ? `-${formatted}` : formatted;
}

export function isNonTransferBusinessTx(tx: BusinessTransaction): boolean {
  return tx.type !== 'transfer' && !tx.isInternalTransfer;
}

/**
 * Returns real [start, end] ISO date bounds for the selected date filter.
 */
export function getDateFilterBounds(
  dateFilter: BusinessDateFilter,
  referenceDate: Date = new Date()
): { start: string; end: string; prevStart: string; prevEnd: string } {
  const y = referenceDate.getFullYear();
  const m = referenceDate.getMonth(); // 0-indexed

  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  if (dateFilter === 'this_month') {
    return {
      start: fmt(new Date(y, m, 1)),
      end: fmt(new Date(y, m + 1, 0)),
      prevStart: fmt(new Date(y, m - 1, 1)),
      prevEnd: fmt(new Date(y, m, 0)),
    };
  }
  if (dateFilter === 'last_month') {
    return {
      start: fmt(new Date(y, m - 1, 1)),
      end: fmt(new Date(y, m, 0)),
      prevStart: fmt(new Date(y, m - 2, 1)),
      prevEnd: fmt(new Date(y, m - 1, 0)),
    };
  }
  if (dateFilter === 'this_quarter') {
    const qStartMonth = Math.floor(m / 3) * 3;
    return {
      start: fmt(new Date(y, qStartMonth, 1)),
      end: fmt(new Date(y, qStartMonth + 3, 0)),
      prevStart: fmt(new Date(y, qStartMonth - 3, 1)),
      prevEnd: fmt(new Date(y, qStartMonth, 0)),
    };
  }
  // this_year
  return {
    start: fmt(new Date(y, 0, 1)),
    end: fmt(new Date(y, 11, 31)),
    prevStart: fmt(new Date(y - 1, 0, 1)),
    prevEnd: fmt(new Date(y - 1, 11, 31)),
  };
}

export function filterTransactionsByDateRange(
  transactions: BusinessTransaction[],
  companyId: string,
  startIso: string,
  endIso: string
): BusinessTransaction[] {
  return transactions.filter(
    (tx) => tx.companyId === companyId && tx.date >= startIso && tx.date <= endIso
  );
}

function pctChange(current: number, previous: number): number {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
}

/**
 * Computes real Business KPI summary strictly from the selected company's active accounts and
 * non-transfer transactions in the selected period. Guarantees 100% isolation from Personal Finance
 * and other company workspaces.
 */
export function computeBusinessKpis(
  company: BusinessWorkspaceData,
  dateFilter: BusinessDateFilter,
  referenceDate: Date = new Date()
): BusinessKpiSummary {
  const { start, end, prevStart, prevEnd } = getDateFilterBounds(dateFilter, referenceDate);

  const periodTxs = filterTransactionsByDateRange(company.transactions, company.id, start, end);
  const prevTxs = filterTransactionsByDateRange(company.transactions, company.id, prevStart, prevEnd);

  const totalRevenue = roundBizMoney(
    periodTxs
      .filter((t) => isNonTransferBusinessTx(t) && t.type === 'income')
      .reduce((sum, t) => sum + t.amount, 0)
  );
  const totalExpenses = roundBizMoney(
    periodTxs
      .filter((t) => isNonTransferBusinessTx(t) && t.type === 'expense')
      .reduce((sum, t) => sum + t.amount, 0)
  );
  const netProfit = roundBizMoney(totalRevenue - totalExpenses);

  const prevRevenue = prevTxs
    .filter((t) => isNonTransferBusinessTx(t) && t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);
  const prevExpenses = prevTxs
    .filter((t) => isNonTransferBusinessTx(t) && t.type === 'expense')
    .reduce((sum, t) => sum + t.amount, 0);
  const prevProfit = prevRevenue - prevExpenses;

  // Real current cash balance across active (non-archived, non-credit-card) company bank & cash accounts
  const cashBalance = roundBizMoney(
    company.accounts
      .filter((a) => a.companyId === company.id && !a.archived && a.accountType !== 'corporate_card')
      .reduce((sum, a) => sum + a.balance, 0)
  );

  const profitMarginPct =
    totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 100) : 0;

  return {
    totalRevenue,
    totalExpenses,
    netProfit,
    cashBalance,
    profitMarginPct,
    revenueGrowthPct: pctChange(totalRevenue, prevRevenue),
    expenseChangePct: pctChange(totalExpenses, prevExpenses),
    profitGrowthPct: pctChange(netProfit, prevProfit),
    cashGrowthPct: cashBalance > 0 && netProfit !== 0 ? Math.round((netProfit / cashBalance) * 100) : 0,
  };
}

/**
 * Aggregates real Business Expense Breakdown strictly from non-transfer expense transactions.
 */
export function computeBusinessExpenseBreakdown(
  company: BusinessWorkspaceData,
  dateFilter: BusinessDateFilter,
  referenceDate: Date = new Date()
): { totalExpenses: number; slices: BusinessExpenseSlice[] } {
  const { start, end } = getDateFilterBounds(dateFilter, referenceDate);
  const periodTxs = filterTransactionsByDateRange(company.transactions, company.id, start, end);

  const totals = new Map<string, number>();
  for (const baseCat of BUSINESS_EXPENSE_CATEGORIES) {
    totals.set(baseCat, 0);
  }

  for (const tx of periodTxs) {
    if (!isNonTransferBusinessTx(tx) || tx.type !== 'expense') continue;
    totals.set(tx.category, roundBizMoney((totals.get(tx.category) ?? 0) + tx.amount));
  }

  const totalExpenses = roundBizMoney(
    Array.from(totals.values()).reduce((sum, val) => sum + val, 0)
  );

  let extraIdx = 0;
  const slices: BusinessExpenseSlice[] = Array.from(totals.entries())
    .filter(([cat, amt]) => amt > 0 || BUSINESS_EXPENSE_CATEGORIES.includes(cat as BusinessExpenseCategory))
    .map(([category, amount]) => {
      const color =
        BUSINESS_EXPENSE_COLORS[category] ??
        EXTRA_PALETTE[extraIdx++ % EXTRA_PALETTE.length];
      return {
        category,
        amount,
        percentage: totalExpenses > 0 ? Math.round((amount / totalExpenses) * 100) : 0,
        color,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return { totalExpenses, slices };
}

/**
 * Generates real monthly Revenue vs Expenses chart series strictly from company transactions.
 * Internal transfers are excluded so they never distort revenue or expenses.
 */
export function buildBusinessRevenueExpenseSeries(
  company: BusinessWorkspaceData,
  range: BusinessChartRange,
  referenceDate: Date = new Date()
): RevenueExpensePoint[] {
  const monthsCount = range === '6M' ? 6 : range === '1Y' ? 12 : 24;
  const points: RevenueExpensePoint[] = [];
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const y = referenceDate.getFullYear();
  const m = referenceDate.getMonth();

  for (let i = monthsCount - 1; i >= 0; i--) {
    const dt = new Date(y, m - i, 1);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const label =
      range === '6M'
        ? monthNames[dt.getMonth()]
        : `${monthNames[dt.getMonth()]} ${String(dt.getFullYear()).slice(2)}`;

    let revenue = 0;
    let expenses = 0;
    for (const tx of company.transactions) {
      if (tx.companyId !== company.id || !isNonTransferBusinessTx(tx)) continue;
      if (!tx.date.startsWith(key)) continue;
      if (tx.type === 'income') revenue += tx.amount;
      else if (tx.type === 'expense') expenses += tx.amount;
    }

    points.push({
      label,
      revenue: roundBizMoney(revenue),
      expenses: roundBizMoney(expenses),
      profit: roundBizMoney(revenue - expenses),
    });
  }

  return points;
}

/**
 * Computes invoice line totals, subtotal, taxTotal, discountTotal, totalAmount, and balanceDue.
 */
export function computeInvoiceLineTotals(
  items: { quantity: number; unitPrice: number; taxRatePct: number }[],
  discountTotal = 0,
  amountPaid = 0
): {
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  totalAmount: number;
  balanceDue: number;
  lineTotals: number[];
} {
  let subtotal = 0;
  let taxTotal = 0;
  const lineTotals: number[] = [];

  for (const item of items) {
    const base = roundBizMoney(item.quantity * item.unitPrice);
    const tax = roundBizMoney(base * (item.taxRatePct / 100));
    const lineTotal = roundBizMoney(base + tax);
    subtotal += base;
    taxTotal += tax;
    lineTotals.push(lineTotal);
  }

  const cleanDiscount = roundBizMoney(Math.max(0, discountTotal));
  const totalAmount = roundBizMoney(Math.max(0, subtotal + taxTotal - cleanDiscount));
  const cleanPaid = roundBizMoney(Math.max(0, amountPaid));
  const balanceDue = roundBizMoney(Math.max(0, totalAmount - cleanPaid));

  return {
    subtotal: roundBizMoney(subtotal),
    taxTotal: roundBizMoney(taxTotal),
    discountTotal: cleanDiscount,
    totalAmount,
    balanceDue,
    lineTotals,
  };
}

/**
 * Classifies invoice status based strictly on recorded payments and due date.
 * Enforces: an invoice is NEVER 'paid' without recorded payments covering the full amount.
 */
export function classifyCompanyInvoiceStatus(
  amount: number,
  amountPaid: number,
  dueDateIso: string,
  referenceDate: Date = new Date()
): CompanyInvoiceStatus {
  const cleanTotal = roundBizMoney(Math.max(0, amount));
  const cleanPaid = roundBizMoney(Math.max(0, amountPaid));

  if (cleanTotal > 0 && cleanPaid >= cleanTotal) {
    return 'paid';
  }
  if (cleanPaid > 0 && cleanPaid < cleanTotal) {
    return 'partially_paid';
  }

  const todayIso = `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(referenceDate.getDate()).padStart(2, '0')}`;
  if (dueDateIso < todayIso) {
    return 'overdue';
  }
  return 'unpaid';
}

export function buildDefaultInvoiceLine(
  description: string,
  amount: number,
  taxRatePct = 0
): InvoiceLineItem {
  const base = taxRatePct > 0 ? roundBizMoney(amount / (1 + taxRatePct / 100)) : roundBizMoney(amount);
  return {
    id: `li-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    description,
    quantity: 1,
    unitPrice: base,
    taxRatePct,
    lineTotal: roundBizMoney(amount),
  };
}

/**
 * Computes Business Profit & Loss Report:
 *   Operating Profit = Revenue - Expenses
 *   Net Profit = Operating Profit + Other Income - Depreciation - Tax Provision - Other Expense
 * Strictly excludes internal transfers and uses only the selected company workspace.
 */
export function computeBusinessProfitLoss(
  company: BusinessWorkspaceData,
  dateFilter: BusinessDateFilter | 'all',
  adjustments: BusinessProfitLossAdjustments = {
    depreciation: 0,
    taxProvision: 0,
    otherIncome: 0,
    otherExpense: 0,
  },
  referenceDate: Date = new Date()
): BusinessProfitLossReport {
  const relevantTxs =
    dateFilter === 'all'
      ? company.transactions.filter((t) => t.companyId === company.id)
      : (() => {
          const { start, end } = getDateFilterBounds(dateFilter, referenceDate);
          return filterTransactionsByDateRange(company.transactions, company.id, start, end);
        })();

  let revenue = 0;
  let expenses = 0;
  let excludedInternalTransferVolume = 0;

  const revMap = new Map<string, number>();
  const expMap = new Map<string, number>();

  for (const tx of relevantTxs) {
    if (!isNonTransferBusinessTx(tx)) {
      excludedInternalTransferVolume += tx.amount;
      continue;
    }
    if (tx.type === 'income') {
      revenue += tx.amount;
      revMap.set(tx.category, roundBizMoney((revMap.get(tx.category) ?? 0) + tx.amount));
    } else if (tx.type === 'expense') {
      expenses += tx.amount;
      expMap.set(tx.category, roundBizMoney((expMap.get(tx.category) ?? 0) + tx.amount));
    }
  }

  revenue = roundBizMoney(revenue);
  expenses = roundBizMoney(expenses);
  const operatingProfit = roundBizMoney(revenue - expenses);

  const dep = roundBizMoney(Math.max(0, adjustments.depreciation || 0));
  const tax = roundBizMoney(Math.max(0, adjustments.taxProvision || 0));
  const othInc = roundBizMoney(Math.max(0, adjustments.otherIncome || 0));
  const othExp = roundBizMoney(Math.max(0, adjustments.otherExpense || 0));
  const netAdjustments = roundBizMoney(othInc - dep - tax - othExp);
  const netProfit = roundBizMoney(operatingProfit + netAdjustments);

  const operatingMarginPct =
    revenue > 0 ? Number(((operatingProfit / revenue) * 100).toFixed(1)) : 0;
  const netMarginPct = revenue > 0 ? Number(((netProfit / revenue) * 100).toFixed(1)) : 0;

  const revenueLines = Array.from(revMap.entries())
    .map(([category, amount]) => ({
      category,
      amount,
      percentage: revenue > 0 ? Math.round((amount / revenue) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const expenseLines = Array.from(expMap.entries())
    .map(([category, amount]) => ({
      category,
      amount,
      percentage: expenses > 0 ? Math.round((amount / expenses) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    revenue,
    expenses,
    operatingProfit,
    adjustments: {
      depreciation: dep,
      taxProvision: tax,
      otherIncome: othInc,
      otherExpense: othExp,
      netAdjustments,
    },
    netProfit,
    operatingMarginPct,
    netMarginPct,
    excludedInternalTransferVolume: roundBizMoney(excludedInternalTransferVolume),
    revenueLines,
    expenseLines,
    definitions: {
      revenue:
        'Cleared non-transfer business revenue (invoice collections, retainers, consulting, and sales) in the selected company workspace.',
      expenses:
        'Cleared non-transfer operating expenses, payroll, software, utilities, and settled vendor purchases for this company.',
      operatingProfit: 'Revenue minus Operating Expenses (EBITDA-style operating result before adjustments).',
      adjustments:
        'Accounting adjustments: Other Non-Operating Income minus Depreciation, Tax Provision, and One-Time Adjustments.',
      netProfit:
        'Revenue − Expenses + Net Adjustments. Internal account transfers are excluded so cash movements never distort profitability.',
    },
  };
}

/**
 * Computes Business Cash Flow strictly from the selected company's records:
 * Cash Inflows, Cash Outflows, Current Cash Balance, Receivables, and Payables.
 */
export function computeBusinessCashFlow(
  company: BusinessWorkspaceData,
  dateFilter: BusinessDateFilter | 'all' = 'this_month',
  referenceDate: Date = new Date()
): BusinessCashFlowSummary {
  const relevantTxs =
    dateFilter === 'all'
      ? company.transactions.filter((t) => t.companyId === company.id)
      : (() => {
          const { start, end } = getDateFilterBounds(dateFilter, referenceDate);
          return filterTransactionsByDateRange(company.transactions, company.id, start, end);
        })();

  let cashInflows = 0;
  let cashOutflows = 0;
  let excludedInternalTransferVolume = 0;
  let excludedTransferCount = 0;

  for (const tx of relevantTxs) {
    if (!isNonTransferBusinessTx(tx)) {
      excludedInternalTransferVolume += tx.amount;
      excludedTransferCount += 1;
      continue;
    }
    if (tx.type === 'income') cashInflows += tx.amount;
    else if (tx.type === 'expense') cashOutflows += tx.amount;
  }

  const currentCashBalance = roundBizMoney(
    company.accounts
      .filter((a) => a.companyId === company.id && !a.archived && a.accountType !== 'corporate_card')
      .reduce((sum, a) => sum + a.balance, 0)
  );

  const receivables = roundBizMoney(
    company.invoices
      .filter((inv) => inv.companyId === company.id && inv.balanceDue > 0)
      .reduce((sum, inv) => sum + inv.balanceDue, 0)
  );

  const payables = roundBizMoney(
    company.bills
      .filter((b) => b.companyId === company.id && b.status !== 'paid')
      .reduce((sum, b) => sum + b.amount, 0)
  );

  return {
    cashInflows: roundBizMoney(cashInflows),
    cashOutflows: roundBizMoney(cashOutflows),
    netCashFlow: roundBizMoney(cashInflows - cashOutflows),
    currentCashBalance,
    receivables,
    payables,
    projectedCashAfterSettlement: roundBizMoney(currentCashBalance + receivables - payables),
    excludedInternalTransferVolume: roundBizMoney(excludedInternalTransferVolume),
    excludedTransferCount,
  };
}

/**
 * Computes live utilization for every Business Budget (Department, Operating, Project, Revenue Target)
 * strictly from the selected company's non-transfer transactions in the current month.
 */
export function computeBusinessBudgetsLive(
  company: BusinessWorkspaceData,
  dateFilter: BusinessDateFilter = 'this_month',
  referenceDate: Date = new Date()
): (BusinessBudget & { actual: number; utilizationPct: number; status: 'on_track' | 'warning' | 'exceeded' | 'achieved' })[] {
  const { start, end } = getDateFilterBounds(dateFilter, referenceDate);
  const periodTxs = filterTransactionsByDateRange(company.transactions, company.id, start, end).filter(
    isNonTransferBusinessTx
  );

  const totalRevenue = periodTxs
    .filter((t) => t.type === 'income')
    .reduce((s, t) => s + t.amount, 0);

  return company.budgets
    .filter((b) => b.companyId === company.id)
    .map((budget) => {
      let actual = 0;
      if (budget.scope === 'revenue_target') {
        actual =
          budget.category && budget.category !== 'All Revenue'
            ? periodTxs
                .filter((t) => t.type === 'income' && t.category === budget.category)
                .reduce((s, t) => s + t.amount, 0)
            : totalRevenue;
      } else {
        actual = periodTxs
          .filter(
            (t) =>
              t.type === 'expense' &&
              (budget.category === 'All Expenses' || t.category === budget.category)
          )
          .reduce((s, t) => s + t.amount, 0);
      }

      actual = roundBizMoney(actual);
      const utilizationPct =
        budget.monthlyLimit > 0 ? Math.round((actual / budget.monthlyLimit) * 100) : 0;

      let status: 'on_track' | 'warning' | 'exceeded' | 'achieved';
      if (budget.scope === 'revenue_target') {
        status = utilizationPct >= 100 ? 'achieved' : utilizationPct >= 75 ? 'on_track' : 'warning';
      } else {
        status = utilizationPct > 100 ? 'exceeded' : utilizationPct >= 80 ? 'warning' : 'on_track';
      }

      return {
        ...budget,
        spent: actual,
        actual,
        utilizationPct,
        status,
      };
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

  const companyInvoices = company.invoices.filter((i) => i.companyId === company.id);
  const totalInvAmt = companyInvoices.reduce((s, i) => s + i.amount, 0);
  const overdueAmt = companyInvoices
    .filter((i) => i.status === 'overdue')
    .reduce((s, i) => s + i.balanceDue, 0);
  const collectionRatePct =
    totalInvAmt > 0 ? Math.max(0, Math.round(((totalInvAmt - overdueAmt) / totalInvAmt) * 100)) : 100;

  const monthlyBurn = Math.max(20000, kpis.totalExpenses);
  const runwayMonths = Number((Math.max(0, kpis.cashBalance) / monthlyBurn).toFixed(1));
  const runwayScore = Math.min(100, Math.round((runwayMonths / 4) * 100));

  const overdueBills = company.bills.filter(
    (b) => b.companyId === company.id && b.status === 'overdue'
  ).length;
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

export function getInvoiceCustomerMetrics(company: BusinessWorkspaceData, customerName: string, customerId?: string) {
  const invoices = company.invoices.filter(
    (inv) =>
      inv.companyId === company.id &&
      ((customerId && inv.customerId === customerId) ||
        inv.clientName.toLowerCase() === customerName.toLowerCase())
  );
  const totalBilled = roundBizMoney(invoices.reduce((s, i) => s + i.amount, 0));
  const outstandingAmount = roundBizMoney(invoices.reduce((s, i) => s + i.balanceDue, 0));
  const paidAmount = roundBizMoney(invoices.reduce((s, i) => s + i.amountPaid, 0));
  const openCount = invoices.filter((i) => i.balanceDue > 0).length;
  return { invoices, totalBilled, outstandingAmount, paidAmount, openCount };
}

export function getVendorPurchaseMetrics(company: BusinessWorkspaceData, vendorName: string, vendorId?: string) {
  const bills = company.bills.filter(
    (b) =>
      b.companyId === company.id &&
      ((vendorId && b.vendorId === vendorId) ||
        b.vendorName.toLowerCase() === vendorName.toLowerCase())
  );
  const totalPurchased = roundBizMoney(bills.reduce((s, b) => s + b.amount, 0));
  const outstandingPayables = roundBizMoney(
    bills.filter((b) => b.status !== 'paid').reduce((s, b) => s + b.amount, 0)
  );
  const paidAmount = roundBizMoney(
    bills.filter((b) => b.status === 'paid').reduce((s, b) => s + b.amount, 0)
  );
  const openCount = bills.filter((b) => b.status !== 'paid').length;
  return { bills, totalPurchased, outstandingPayables, paidAmount, openCount };
}
