import type {
  AssetLiabilityItem,
  BillReminder,
  BudgetItem,
  FinancialAccount,
  FinancialHealthReport,
  IncomeExpensePoint,
  NetWorthSummary,
  PersonalCategory,
  SpendingCategory,
  SpendingSlice,
  TimeframeFilter,
  Transaction,
} from '../types/finance';

export const SPENDING_CATEGORY_COLORS: Record<string, string> = {
  Food: '#22D3EE',
  Shopping: '#A855F7',
  Transport: '#38BDF8',
  'Bills & Utilities': '#6366F1',
  Entertainment: '#EC4899',
  Others: '#10B981',
};

export const CATEGORY_COLOR_PALETTE = [
  '#22D3EE',
  '#A855F7',
  '#38BDF8',
  '#6366F1',
  '#EC4899',
  '#10B981',
  '#F59E0B',
  '#F43F5E',
  '#14B8A6',
  '#8B5CF6',
];

export const ORDERED_SPENDING_CATEGORIES: SpendingCategory[] = [
  'Food',
  'Shopping',
  'Transport',
  'Bills & Utilities',
  'Entertainment',
  'Others',
];

export function roundMoney(val: number): number {
  return Math.round((val + Number.EPSILON) * 10000) / 10000;
}

function parseDecimalSedShape(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const rec = value as Record<string, unknown>;
  if (
    !('s' in rec) ||
    !('e' in rec) ||
    !('d' in rec) ||
    (rec.s !== 1 && rec.s !== -1) ||
    typeof rec.e !== 'number' ||
    !Number.isInteger(rec.e) ||
    !Array.isArray(rec.d) ||
    rec.d.length === 0 ||
    !rec.d.every(
      (w) => typeof w === 'number' && Number.isInteger(w) && w >= 0 && w < 10_000_000
    )
  ) {
    return null;
  }
  const first = String(rec.d[0]);
  const rest = rec.d
    .slice(1)
    .map((w) => String(w).padStart(7, '0'))
    .join('');
  const digits = (first + rest).replace(/0+$/, '') || '0';
  if (digits === '0') {
    return '0';
  }
  let formatted: string;
  if (rec.e + 1 <= 0) {
    formatted = `0.${'0'.repeat(-(rec.e + 1))}${digits}`;
  } else if (rec.e + 1 >= digits.length) {
    formatted = `${digits}${'0'.repeat(rec.e + 1 - digits.length)}`;
  } else {
    formatted = `${digits.slice(0, rec.e + 1)}.${digits.slice(rec.e + 1)}`;
  }
  return rec.s === -1 ? `-${formatted}` : formatted;
}

/**
 * Strictly parses API monetary values (canonical decimal strings, finite numbers,
 * or defensive { s, e, d } Decimal objects) and rejects malformed inputs instead
 * of silently coercing them to 0.
 */
export function parseMonetaryValue(value: unknown, fieldName = 'amount'): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Invalid monetary value for "${fieldName}".`);
    }
    return roundMoney(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      throw new Error(`Missing monetary value for "${fieldName}".`);
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      throw new Error(`Malformed monetary value for "${fieldName}": ${trimmed}`);
    }
    return roundMoney(parsed);
  }
  if (typeof value === 'object' && value !== null) {
    if (
      'toFixed' in value &&
      typeof (value as { toFixed?: unknown }).toFixed === 'function' &&
      typeof (value as { toString?: unknown }).toString === 'function'
    ) {
      const parsed = Number((value as { toString: () => string }).toString());
      if (!Number.isFinite(parsed)) {
        throw new Error(`Malformed Decimal instance for "${fieldName}".`);
      }
      return roundMoney(parsed);
    }
    const decoded = parseDecimalSedShape(value);
    if (decoded !== null) {
      const parsed = Number(decoded);
      if (!Number.isFinite(parsed)) {
        throw new Error(`Malformed Decimal object for "${fieldName}".`);
      }
      return roundMoney(parsed);
    }
  }
  throw new Error(`Unsupported monetary payload for "${fieldName}".`);
}

export function parseOptionalMonetaryValue(
  value: unknown,
  fallback = 0,
  fieldName = 'amount'
): number {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  return parseMonetaryValue(value, fieldName);
}

export function getCategoryColor(
  category: string,
  customCategories?: PersonalCategory[]
): string {
  const custom = customCategories?.find(
    (c) => c.name.toLowerCase() === category.toLowerCase()
  );
  if (custom?.colorHex) return custom.colorHex;
  if (SPENDING_CATEGORY_COLORS[category]) return SPENDING_CATEGORY_COLORS[category];
  let hash = 0;
  for (let i = 0; i < category.length; i++) {
    hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  }
  return CATEGORY_COLOR_PALETTE[hash % CATEGORY_COLOR_PALETTE.length];
}

/**
 * Formats numbers using Indian Rupee notation (e.g., ₹1,20,000 or ₹1,250.50).
 */
export function formatINR(
  amount: number,
  options?: { showSign?: boolean; compact?: boolean; decimals?: boolean }
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const isNegative = safe < 0;
  const abs = Math.abs(safe);

  if (options?.compact) {
    let formatted: string;
    if (abs >= 10_000_000) {
      formatted = `₹${(abs / 10_000_000).toFixed(2).replace(/\.?0+$/, '')}Cr`;
    } else if (abs >= 100_000) {
      formatted = `₹${(abs / 100_000).toFixed(2).replace(/\.?0+$/, '')}L`;
    } else if (abs >= 1_000) {
      formatted = `₹${(abs / 1_000).toFixed(1).replace(/\.?0+$/, '')}k`;
    } else {
      formatted = `₹${Math.round(abs)}`;
    }
    if (isNegative) return `-${formatted}`;
    if (options.showSign && abs > 0) return `+${formatted}`;
    return formatted;
  }

  const hasFraction = Math.abs(abs - Math.round(abs)) > 0.001;
  const formattedNumber = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: options?.decimals ? 2 : hasFraction ? 2 : 0,
    maximumFractionDigits: options?.decimals || hasFraction ? 2 : 0,
  }).format(options?.decimals || hasFraction ? abs : Math.round(abs));

  if (isNegative) return `-₹${formattedNumber}`;
  if (options?.showSign && abs > 0) return `+₹${formattedNumber}`;
  return `₹${formattedNumber}`;
}

export function computeBillDueMeta(
  dueDateIso: string,
  status: BillReminder['status']
): { status: BillReminder['status']; dueLabel: string } {
  if (status === 'paid') {
    return { status: 'paid', dueLabel: 'Paid' };
  }
  const [y, m, d] = dueDateIso.split('-').map(Number);
  if (!y || !m || !d) return { status: 'upcoming', dueLabel: dueDateIso };

  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dueUtc = Date.UTC(y, m - 1, d);
  const diffDays = Math.floor((dueUtc - todayUtc) / 86_400_000);

  if (diffDays < 0) {
    const overdueDays = Math.abs(diffDays);
    return {
      status: 'overdue',
      dueLabel: overdueDays === 1 ? '1 day overdue' : `${overdueDays} days overdue`,
    };
  }
  if (diffDays === 0) return { status: 'due_soon', dueLabel: 'Due today' };
  if (diffDays === 1) return { status: 'due_soon', dueLabel: 'Due tomorrow' };
  if (diffDays <= 5) return { status: 'due_soon', dueLabel: `Due in ${diffDays} days` };
  return { status: 'upcoming', dueLabel: `Due in ${diffDays} days` };
}

/**
 * Computes real Personal Net Worth Summary exclusively from active personal accounts,
 * assets, and liabilities. Never injects placeholder growth percentages or fake demo totals.
 */
export function computeNetWorthSummary(
  accounts: FinancialAccount[],
  assetsLiabilities: AssetLiabilityItem[]
): NetWorthSummary {
  const activePersonalAccounts = accounts.filter(
    (a) => a.workspace === 'personal' && !a.archived
  );

  const cashInBank = roundMoney(
    activePersonalAccounts
      .filter((a) => a.accountType === 'checking')
      .reduce((sum, a) => sum + a.balance, 0)
  );

  const cashOnHand = roundMoney(
    activePersonalAccounts
      .filter((a) => a.accountType === 'cash')
      .reduce((sum, a) => sum + a.balance, 0)
  );

  const savingsBalance = roundMoney(
    activePersonalAccounts
      .filter((a) => a.accountType === 'savings')
      .reduce((sum, a) => sum + a.balance, 0)
  );

  const investmentBalance = roundMoney(
    activePersonalAccounts
      .filter((a) => a.accountType === 'investment')
      .reduce((sum, a) => sum + a.balance, 0)
  );

  const businessBalance = roundMoney(
    accounts
      .filter((a) => a.workspace === 'business' && !a.archived)
      .reduce((sum, a) => sum + a.balance, 0)
  );

  const nonAccountAssets = roundMoney(
    assetsLiabilities
      .filter((item) => item.kind === 'asset')
      .reduce((sum, item) => sum + Math.max(0, item.value), 0)
  );

  const creditBalances = roundMoney(
    activePersonalAccounts
      .filter((a) => a.accountType === 'credit')
      .reduce((sum, a) => sum + Math.abs(a.balance), 0)
  );

  const listedLiabilities = roundMoney(
    assetsLiabilities
      .filter((item) => item.kind === 'liability')
      .reduce((sum, item) => sum + Math.max(0, item.value), 0)
  );

  const totalAssets = roundMoney(
    cashInBank + cashOnHand + savingsBalance + investmentBalance + nonAccountAssets
  );
  const totalLiabilities = roundMoney(creditBalances + listedLiabilities);
  const netWorth = roundMoney(totalAssets - totalLiabilities);

  return {
    totalAssets,
    totalLiabilities,
    netWorth,
    cashInBank,
    cashOnHand,
    savingsBalance,
    investmentBalance,
    businessBalance,
    assetsGrowthPct: 0,
    liabilitiesChangePct: 0,
    netWorthGrowthPct: 0,
    cashGrowthPct: 0,
    savingsGrowthPct: 0,
  };
}

/**
 * Computes real spending breakdown from active, non-transfer personal expense transactions,
 * supporting both default and user-created custom categories.
 */
export function computeSpendingBreakdown(
  transactions: Transaction[],
  customCategories?: PersonalCategory[]
): {
  totalExpenses: number;
  slices: SpendingSlice[];
} {
  const totals = new Map<string, number>();

  for (const tx of transactions) {
    if (
      tx.type !== 'expense' ||
      tx.workspace !== 'personal' ||
      tx.status === 'archived' ||
      tx.isInternalTransfer
    ) {
      continue;
    }
    totals.set(tx.category, roundMoney((totals.get(tx.category) ?? 0) + tx.amount));
  }

  const totalExpenses = roundMoney(
    Array.from(totals.values()).reduce((sum, val) => sum + val, 0)
  );

  const slices: SpendingSlice[] = Array.from(totals.entries())
    .sort(([, a], [, b]) => b - a)
    .map(([category, amount]) => ({
      category,
      amount,
      percentage: totalExpenses > 0 ? Math.round((amount / totalExpenses) * 100) : 0,
      color: getCategoryColor(category, customCategories),
    }));

  return { totalExpenses, slices };
}

/**
 * Builds real Income vs Expenses chart series strictly from active, non-transfer
 * personal transactions. Never injects hardcoded demonstration numbers.
 */
export function buildIncomeExpenseSeries(
  transactions: Transaction[],
  timeframe: TimeframeFilter
): IncomeExpensePoint[] {
  const activePersonalTx = transactions.filter(
    (t) =>
      t.workspace === 'personal' &&
      t.status !== 'archived' &&
      !t.isInternalTransfer
  );

  if (activePersonalTx.length === 0) {
    return [];
  }

  const buckets = new Map<string, { label: string; income: number; expenses: number }>();

  for (const tx of activePersonalTx) {
    const [yearStr, monthStr, dayStr] = tx.date.split('-');
    const year = Number(yearStr);
    const month = Number(monthStr);
    const day = Number(dayStr);
    if (!year || !month || !day) continue;

    let key: string;
    let label: string;

    if (timeframe === 'monthly') {
      // Group by calendar date for detailed monthly cashflow visibility
      key = `${yearStr}-${monthStr}-${dayStr}`;
      label = new Date(year, month - 1, day).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });
    } else if (timeframe === 'quarterly') {
      const quarter = Math.ceil(month / 3);
      key = `${yearStr}-Q${quarter}`;
      label = `Q${quarter} ${yearStr}`;
    } else {
      key = `${yearStr}-${monthStr}`;
      label = new Date(year, month - 1, 1).toLocaleDateString('en-US', {
        month: 'short',
        year: '2-digit',
      });
    }

    const current = buckets.get(key) ?? { label, income: 0, expenses: 0 };
    if (tx.type === 'income') {
      current.income = roundMoney(current.income + tx.amount);
    } else if (tx.type === 'expense') {
      current.expenses = roundMoney(current.expenses + tx.amount);
    }
    buckets.set(key, current);
  }

  return Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, val]) => ({
      label: val.label,
      income: val.income,
      expenses: val.expenses,
      savings: roundMoney(val.income - val.expenses),
    }));
}

/**
 * Computes real Financial Health Score (0-100) strictly from actual personal records.
 */
export function computeFinancialHealth(params: {
  netWorth: NetWorthSummary;
  transactions: Transaction[];
  budgets: BudgetItem[];
  bills: BillReminder[];
}): FinancialHealthReport {
  const { netWorth, transactions, budgets, bills } = params;

  const personalTx = transactions.filter(
    (t) =>
      t.workspace === 'personal' &&
      t.status !== 'archived' &&
      !t.isInternalTransfer
  );
  const income = roundMoney(
    personalTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  );
  const expenses = roundMoney(
    personalTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  );

  const hasAnyData =
    personalTx.length > 0 ||
    netWorth.totalAssets > 0 ||
    netWorth.totalLiabilities > 0 ||
    budgets.length > 0 ||
    bills.length > 0;

  if (!hasAnyData) {
    return {
      overallScore: 0,
      deltaFromLastMonth: 0,
      summaryText: 'Add accounts and transactions to calculate your real financial health score.',
      indicators: [
        { label: 'Savings Rate', score: 0, status: 'Watch', detail: 'No income recorded yet' },
        { label: 'Debt Ratio', score: 0, status: 'Good', detail: 'No assets or liabilities recorded' },
        { label: 'Emergency Cushion', score: 0, status: 'Watch', detail: 'Add bank or cash accounts' },
        { label: 'Budget Discipline', score: 0, status: 'Good', detail: 'No monthly budgets set yet' },
      ],
      recommendations: [
        'Start by adding your personal bank or cash accounts and logging your monthly income and expenses.',
      ],
    };
  }

  // 1. Savings Rate Score (0-100): target >= 30%
  const savingsRate = income > 0 ? Math.max(0, (income - expenses) / income) : 0;
  const savingsScore =
    income > 0 ? Math.min(100, Math.round((savingsRate / 0.35) * 100)) : expenses > 0 ? 15 : 50;

  // 2. Debt-to-Asset Score (0-100)
  const debtRatio =
    netWorth.totalAssets > 0
      ? netWorth.totalLiabilities / netWorth.totalAssets
      : netWorth.totalLiabilities > 0
        ? 1
        : 0;
  const debtScore = Math.max(10, Math.min(100, Math.round((1 - Math.min(1, debtRatio)) * 100)));

  // 3. Emergency Liquidity Score (0-100): target 6 months of expenses in liquid funds
  const liquidFunds = netWorth.cashInBank + netWorth.cashOnHand + netWorth.savingsBalance;
  const monthsCovered = expenses > 0 ? liquidFunds / expenses : liquidFunds > 0 ? 6 : 0;
  const liquidityScore = Math.min(100, Math.round((monthsCovered / 6) * 100));

  // 4. Budget & Bill Discipline (0-100)
  const overBudgetCount = budgets.filter((b) => b.spent > b.monthlyLimit).length;
  const overdueBillsCount = bills.filter((b) => b.status === 'overdue').length;
  const dueSoonCount = bills.filter((b) => b.status === 'due_soon').length;
  const budgetScore = Math.max(
    20,
    Math.min(100, 100 - overBudgetCount * 18 - overdueBillsCount * 15 - dueSoonCount * 5)
  );

  const overallScore = Math.max(
    1,
    Math.min(
      100,
      Math.round(
        savingsScore * 0.32 +
          debtScore * 0.24 +
          liquidityScore * 0.24 +
          budgetScore * 0.2
      )
    )
  );

  const summaryText =
    overallScore >= 80
      ? 'Strong personal finance trajectory across savings and liquidity.'
      : overallScore >= 60
        ? 'Healthy foundation. Keep monitoring budgets and upcoming bills.'
        : 'Needs attention. Review overspending categories or build liquid reserves.';

  const indicators: FinancialHealthReport['indicators'] = [
    {
      label: 'Savings Rate',
      score: savingsScore,
      status: savingsScore >= 75 ? 'Strong' : savingsScore >= 55 ? 'Good' : 'Watch',
      detail:
        income > 0
          ? `${Math.round(savingsRate * 100)}% of recorded income saved`
          : 'Record income to measure savings rate',
    },
    {
      label: 'Debt Ratio',
      score: debtScore,
      status: debtScore >= 75 ? 'Strong' : debtScore >= 55 ? 'Good' : 'Watch',
      detail: `${Math.round(debtRatio * 100)}% liabilities vs total assets`,
    },
    {
      label: 'Emergency Cushion',
      score: liquidityScore,
      status: liquidityScore >= 80 ? 'Strong' : liquidityScore >= 55 ? 'Good' : 'Watch',
      detail:
        expenses > 0
          ? `${monthsCovered.toFixed(1)} months of expenses covered`
          : `${formatINR(liquidFunds)} liquid reserves available`,
    },
    {
      label: 'Budget Discipline',
      score: budgetScore,
      status: budgetScore >= 75 ? 'Strong' : budgetScore >= 55 ? 'Good' : 'Watch',
      detail:
        budgets.length === 0
          ? 'Create monthly budgets to track caps'
          : overBudgetCount === 0
            ? 'All active budgets within limit'
            : `${overBudgetCount} ${overBudgetCount === 1 ? 'category' : 'categories'} above monthly limit`,
    },
  ];

  const recommendations: string[] = [];
  const overBudgets = budgets.filter((b) => b.spent > b.monthlyLimit);
  if (overBudgets.length > 0) {
    const worst = overBudgets[0];
    recommendations.push(
      `Reduce ${worst.category} spending by ${formatINR(worst.spent - worst.monthlyLimit)} to get back within your monthly cap.`
    );
  }
  const overdueBill = bills.find((b) => b.status === 'overdue');
  if (overdueBill) {
    recommendations.push(
      `Settle overdue bill "${overdueBill.title}" (${formatINR(overdueBill.amount)}) to avoid late charges.`
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(
      income > expenses
        ? `You have a positive net surplus of ${formatINR(income - expenses)}. Consider contributing toward your active savings goals.`
        : 'Track all regular expenses and assign monthly category budgets to stay ahead.'
    );
  }

  return {
    overallScore,
    deltaFromLastMonth: 0,
    summaryText,
    indicators,
    recommendations,
  };
}

/**
 * Computes goal completion percentage clamped to 0..100.
 */
export function computeGoalProgress(currentAmount: number, targetAmount: number): number {
  if (targetAmount <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((currentAmount / targetAmount) * 100)));
}
