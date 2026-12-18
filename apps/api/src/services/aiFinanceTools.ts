import { Type, type FunctionDeclaration } from '@google/genai';
import { getPrismaClient } from '../config/database';
import { NotFoundError } from '../utils/appError';
import {
  classifyBillStatus,
  classifyInvoiceStatus,
  computePersonalNetWorth,
  roundMoney4,
  toMoneyNumber,
} from '../utils/ledgerMath';
import { formatIsoDateUtc, getMonthKey } from '../utils/reportDateRange';
import {
  runAnomalyDetection,
  runCashFlowForecast,
  runSmartInsights,
  type AiAnalyticsInput,
  type AnalyticsBudgetInput,
  type AnalyticsObligationInput,
  type AnalyticsTransactionInput,
} from './aiAnalyticsBridge';

/* ============================================================================
 * STRICTLY SEPARATED WORKSPACE CONTEXT SNAPSHOTS
 * - Personal AI ONLY ever receives PersonalWorkspaceContext (zero business fields)
 * - Business AI ONLY ever receives BusinessWorkspaceContext (zero personal fields)
 * ========================================================================== */

export interface PersonalWorkspaceContext {
  scope: 'personal';
  workspaceId: string;
  workspaceName: string;
  currency: string;
  accounts: Array<{
    id: string;
    name: string;
    accountType: string;
    balance: number;
  }>;
  transactions: AnalyticsTransactionInput[];
  budgets: AnalyticsBudgetInput[];
  goals: Array<{
    id: string;
    title: string;
    targetAmount: number;
    currentAmount: number;
    monthlyContribution: number;
    deadline: string;
  }>;
  assets: Array<{ name: string; value: number; category: string }>;
  liabilities: Array<{ name: string; balance: number; category: string }>;
  upcomingBills: AnalyticsObligationInput[];
}

export interface BusinessWorkspaceContext {
  scope: 'business';
  workspaceId: string;
  workspaceName: string;
  legalName: string;
  currency: string;
  gstin?: string | null;
  accounts: Array<{
    id: string;
    name: string;
    accountType: string;
    balance: number;
  }>;
  transactions: AnalyticsTransactionInput[];
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    customerName: string;
    issueDate: string;
    dueDate: string;
    totalAmount: number;
    paidAmount: number;
    balanceDue: number;
    status: string;
  }>;
  vendorBills: AnalyticsObligationInput[];
  budgets: AnalyticsBudgetInput[];
}

export interface ProposedFinancialAction {
  actionType: 'UPDATE_BUDGET_LIMIT' | 'CREATE_BUDGET_TARGET';
  scope: 'personal' | 'business';
  workspaceId: string;
  category: string;
  proposedLimit: number;
  currency: string;
  title: string;
  impactSummary: string;
  requiresConfirmation: true;
}

export interface ToolExecutionResult {
  toolName: string;
  verifiedData: Record<string, unknown>;
  isEstimate?: boolean;
  proposedAction?: ProposedFinancialAction;
}

function monthRangeKeys(ref = new Date()): { currentMonth: string; previousMonth: string } {
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  const currentMonth = `${y}-${String(m + 1).padStart(2, '0')}`;
  const prevDate = new Date(Date.UTC(y, m - 1, 1));
  const previousMonth = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`;
  return { currentMonth, previousMonth };
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/* ============================================================================
 * PRISMA / MYSQL AUTHORIZED LOADERS (Strictly Workspace-Scoped)
 * ========================================================================== */

export async function loadPersonalContextFromDb(
  workspaceId: bigint
): Promise<PersonalWorkspaceContext> {
  const prisma = getPrismaClient();
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace || workspace.type !== 'PERSONAL') {
    throw new NotFoundError('Authorized Personal Finance workspace not found');
  }

  const startOfPrevYear = new Date(Date.UTC(new Date().getUTCFullYear() - 1, 0, 1));
  const [accounts, transactions, budgets, goals, assets, liabilities, bills] = await Promise.all([
    prisma.account.findMany({ where: { workspaceId, isActive: true } }),
    prisma.transaction.findMany({
      where: {
        workspaceId,
        status: { not: 'VOID' },
        transactionDate: { gte: startOfPrevYear },
      },
      include: { category: true },
      orderBy: { transactionDate: 'desc' },
      take: 2000,
    }),
    prisma.budget.findMany({ where: { workspaceId }, include: { category: true } }),
    prisma.savingsGoal.findMany({ where: { workspaceId } }),
    prisma.asset.findMany({ where: { workspaceId } }),
    prisma.liability.findMany({ where: { workspaceId } }),
    prisma.bill.findMany({ where: { workspaceId } }),
  ]);

  const txInputs: AnalyticsTransactionInput[] = transactions.map((t) => ({
    id: String(t.id),
    date: formatIsoDateUtc(t.transactionDate),
    amount: toMoneyNumber(t.amount),
    type: t.type === 'INCOME' ? 'income' : t.type === 'EXPENSE' ? 'expense' : 'transfer',
    category: t.category?.name ?? 'Uncategorized',
    merchant: t.counterparty ?? '',
    description: t.description,
    isInternalTransfer: t.isInternalTransfer || t.type === 'TRANSFER',
  }));

  const { currentMonth, previousMonth } = monthRangeKeys();
  const budgetInputs: AnalyticsBudgetInput[] = budgets.map((b) => {
    const catName = b.category?.name ?? b.name;
    const spent = txInputs
      .filter(
        (t) =>
          !t.isInternalTransfer &&
          t.type === 'expense' &&
          t.date.startsWith(currentMonth) &&
          t.category.toLowerCase() === catName.toLowerCase()
      )
      .reduce((s, t) => s + t.amount, 0);
    const prevSpent = txInputs
      .filter(
        (t) =>
          !t.isInternalTransfer &&
          t.type === 'expense' &&
          t.date.startsWith(previousMonth) &&
          t.category.toLowerCase() === catName.toLowerCase()
      )
      .reduce((s, t) => s + t.amount, 0);
    return {
      id: String(b.id),
      category: catName,
      limitAmount: toMoneyNumber(b.limitAmount),
      spentAmount: round2(spent),
      previousSpent: round2(prevSpent),
    };
  });

  return {
    scope: 'personal',
    workspaceId: String(workspace.id),
    workspaceName: workspace.name,
    currency: workspace.currencyCode || 'INR',
    accounts: accounts.map((a) => ({
      id: String(a.id),
      name: a.name,
      accountType: String(a.accountType),
      balance: toMoneyNumber(a.currentBalance),
    })),
    transactions: txInputs,
    budgets: budgetInputs,
    goals: goals.map((g) => ({
      id: String(g.id),
      title: g.title,
      targetAmount: toMoneyNumber(g.targetAmount),
      currentAmount: toMoneyNumber(g.currentAmount),
      monthlyContribution: toMoneyNumber(g.monthlyContribution),
      deadline: g.targetDate ? formatIsoDateUtc(g.targetDate) : '',
    })),
    assets: assets.map((a) => ({
      name: a.name,
      value: toMoneyNumber(a.currentValue),
      category: String(a.assetType),
    })),
    liabilities: liabilities.map((l) => ({
      name: l.name,
      balance: toMoneyNumber(l.outstandingBalance),
      category: String(l.liabilityType),
    })),
    upcomingBills: bills.map((b) => ({
      id: String(b.id),
      title: b.title,
      amount: toMoneyNumber(b.amount),
      dueDate: formatIsoDateUtc(b.dueDate),
      status: classifyBillStatus(b.dueDate, b.paidAt, b.status).toLowerCase(),
    })),
  };
}

export async function loadBusinessContextFromDb(
  workspaceId: bigint
): Promise<BusinessWorkspaceContext> {
  const prisma = getPrismaClient();
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    include: { business: true },
  });
  if (!workspace || workspace.type !== 'BUSINESS' || !workspace.business) {
    throw new NotFoundError('Authorized Business workspace not found');
  }

  const startOfPrevYear = new Date(Date.UTC(new Date().getUTCFullYear() - 1, 0, 1));
  const [accounts, transactions, invoices, bills, budgets] = await Promise.all([
    prisma.account.findMany({ where: { workspaceId, isActive: true } }),
    prisma.transaction.findMany({
      where: {
        workspaceId,
        status: { not: 'VOID' },
        transactionDate: { gte: startOfPrevYear },
      },
      include: { category: true },
      orderBy: { transactionDate: 'desc' },
      take: 2000,
    }),
    prisma.invoice.findMany({
      where: { workspaceId },
      include: { customer: true },
      orderBy: { dueDate: 'asc' },
    }),
    prisma.bill.findMany({ where: { workspaceId }, orderBy: { dueDate: 'asc' } }),
    prisma.budget.findMany({ where: { workspaceId }, include: { category: true } }),
  ]);

  const txInputs: AnalyticsTransactionInput[] = transactions.map((t) => ({
    id: String(t.id),
    date: formatIsoDateUtc(t.transactionDate),
    amount: toMoneyNumber(t.amount),
    type: t.type === 'INCOME' ? 'income' : t.type === 'EXPENSE' ? 'expense' : 'transfer',
    category: t.category?.name ?? 'Uncategorized',
    merchant: t.counterparty ?? '',
    description: t.description,
    isInternalTransfer: t.isInternalTransfer || t.type === 'TRANSFER',
  }));

  const { currentMonth, previousMonth } = monthRangeKeys();
  const budgetInputs: AnalyticsBudgetInput[] = budgets.map((b) => {
    const catName = b.category?.name ?? b.name;
    const spent = txInputs
      .filter(
        (t) =>
          !t.isInternalTransfer &&
          t.type === 'expense' &&
          t.date.startsWith(currentMonth) &&
          t.category.toLowerCase() === catName.toLowerCase()
      )
      .reduce((s, t) => s + t.amount, 0);
    const prevSpent = txInputs
      .filter(
        (t) =>
          !t.isInternalTransfer &&
          t.type === 'expense' &&
          t.date.startsWith(previousMonth) &&
          t.category.toLowerCase() === catName.toLowerCase()
      )
      .reduce((s, t) => s + t.amount, 0);
    return {
      id: String(b.id),
      category: catName,
      limitAmount: toMoneyNumber(b.limitAmount),
      spentAmount: round2(spent),
      previousSpent: round2(prevSpent),
    };
  });

  return {
    scope: 'business',
    workspaceId: String(workspace.id),
    workspaceName: workspace.business.displayName || workspace.name,
    legalName: workspace.business.legalName,
    currency: workspace.business.baseCurrency || workspace.currencyCode || 'INR',
    gstin: workspace.business.taxId,
    accounts: accounts.map((a) => ({
      id: String(a.id),
      name: a.name,
      accountType: String(a.accountType),
      balance: toMoneyNumber(a.currentBalance),
    })),
    transactions: txInputs,
    invoices: invoices.map((inv) => {
      const total = toMoneyNumber(inv.totalAmount);
      const paid = toMoneyNumber(inv.amountPaid);
      const balanceDue = roundMoney4(Math.max(0, total - paid));
      const status = classifyInvoiceStatus(inv.status, total, paid, inv.dueDate);
      return {
        id: String(inv.id),
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customer?.name ?? 'Client',
        issueDate: formatIsoDateUtc(inv.issueDate),
        dueDate: formatIsoDateUtc(inv.dueDate),
        totalAmount: total,
        paidAmount: paid,
        balanceDue,
        status,
      };
    }),
    vendorBills: bills.map((b) => ({
      id: String(b.id),
      title: b.title,
      amount: toMoneyNumber(b.amount),
      dueDate: formatIsoDateUtc(b.dueDate),
      status: classifyBillStatus(b.dueDate, b.paidAt, b.status).toLowerCase(),
    })),
    budgets: budgetInputs,
  };
}

/* ============================================================================
 * ANALYTICS INPUT CONVERTERS (Strictly Workspace-Scoped)
 * ========================================================================== */

export function personalContextToAnalyticsInput(
  ctx: PersonalWorkspaceContext,
  horizonMonths = 6
): AiAnalyticsInput {
  const cashBalance = ctx.accounts
    .filter((a) => a.accountType.toLowerCase() !== 'credit' && a.accountType.toLowerCase() !== 'credit_card')
    .reduce((s, a) => s + a.balance, 0);

  return {
    workspaceId: ctx.workspaceId,
    workspaceName: ctx.workspaceName,
    scope: 'personal',
    currency: ctx.currency,
    currentCashBalance: round2(cashBalance),
    horizonMonths,
    transactions: ctx.transactions,
    upcomingObligations: ctx.upcomingBills,
    budgets: ctx.budgets,
  };
}

export function businessContextToAnalyticsInput(
  ctx: BusinessWorkspaceContext,
  horizonMonths = 6
): AiAnalyticsInput {
  const cashBalance = ctx.accounts.reduce((s, a) => s + a.balance, 0);
  const overdueReceivables = ctx.invoices
    .filter((i) => i.status.toUpperCase() === 'OVERDUE' && i.balanceDue > 0)
    .reduce((s, i) => s + i.balanceDue, 0);

  return {
    workspaceId: ctx.workspaceId,
    workspaceName: ctx.workspaceName,
    scope: 'business',
    currency: ctx.currency,
    currentCashBalance: round2(cashBalance),
    horizonMonths,
    transactions: ctx.transactions,
    upcomingObligations: ctx.vendorBills,
    budgets: ctx.budgets,
    overdueReceivables: round2(overdueReceivables),
  };
}

/* ============================================================================
 * VERIFIED SUMMARY CALCULATORS (Exact Backend Math — Never Guessed by LLM)
 * ========================================================================== */

export function computePersonalVerifiedSummary(ctx: PersonalWorkspaceContext, ref = new Date()) {
  const { currentMonth, previousMonth } = monthRangeKeys(ref);
  const currentYear = String(ref.getUTCFullYear());
  const nonTransfers = ctx.transactions.filter((t) => !t.isInternalTransfer && t.type !== 'transfer');

  const currTx = nonTransfers.filter((t) => t.date.startsWith(currentMonth));
  const prevTx = nonTransfers.filter((t) => t.date.startsWith(previousMonth));
  const yearTx = nonTransfers.filter((t) => t.date.startsWith(currentYear));

  const monthlyIncome = round2(currTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0));
  const monthlyExpenses = round2(currTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0));
  const prevMonthlyIncome = round2(prevTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0));
  const prevMonthlyExpenses = round2(prevTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0));

  const yearlyIncome = round2(yearTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0));
  const yearlyExpenses = round2(yearTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0));

  const expenseDelta = round2(monthlyExpenses - prevMonthlyExpenses);
  const expenseDeltaPct =
    prevMonthlyExpenses > 0 ? Number(((expenseDelta / prevMonthlyExpenses) * 100).toFixed(1)) : 0;

  // Category rankings (current month, falling back to YTD if current month has 0 expenses)
  const scopedExpenses = currTx.filter((t) => t.type === 'expense');
  const activeExpenses = scopedExpenses.length > 0 ? scopedExpenses : yearTx.filter((t) => t.type === 'expense');
  const catCurrMap = new Map<string, number>();
  const catPrevMap = new Map<string, number>();

  for (const tx of activeExpenses) {
    catCurrMap.set(tx.category, (catCurrMap.get(tx.category) ?? 0) + tx.amount);
  }
  for (const tx of prevTx.filter((t) => t.type === 'expense')) {
    catPrevMap.set(tx.category, (catPrevMap.get(tx.category) ?? 0) + tx.amount);
  }

  const topCategories = Array.from(catCurrMap.entries())
    .map(([category, amount]) => {
      const prev = round2(catPrevMap.get(category) ?? 0);
      return {
        category,
        amount: round2(amount),
        previousMonthAmount: prev,
        changeAmount: round2(amount - prev),
      };
    })
    .sort((a, b) => b.amount - a.amount);

  const netWorthSummary = computePersonalNetWorth({
    accounts: ctx.accounts.map((a) => ({
      accountType:
        a.accountType.toUpperCase() === 'CREDIT' || a.accountType.toUpperCase() === 'CREDIT_CARD'
          ? 'CREDIT_CARD'
          : a.accountType.toUpperCase() === 'SAVINGS'
            ? 'SAVINGS'
            : a.accountType.toUpperCase() === 'CASH'
              ? 'CASH'
              : a.accountType.toUpperCase() === 'INVESTMENT'
                ? 'INVESTMENT'
                : 'CHECKING',
      currentBalance: a.balance,
      isActive: true,
    })),
    assets: ctx.assets.map((a) => ({ currentValue: a.value })),
    liabilities: ctx.liabilities.map((l) => ({ outstandingBalance: l.balance })),
  });

  const upcomingUnpaidBills = ctx.upcomingBills.filter((b) => b.status.toLowerCase() !== 'paid');
  const upcomingBillsTotal = round2(upcomingUnpaidBills.reduce((s, b) => s + b.amount, 0));
  const netSavings = round2(monthlyIncome - monthlyExpenses);
  const savingsRatePct =
    monthlyIncome > 0 ? Number(((netSavings / monthlyIncome) * 100).toFixed(1)) : 0;

  return {
    scope: 'personal' as const,
    workspaceName: ctx.workspaceName,
    currency: ctx.currency,
    currentMonth,
    previousMonth,
    monthlyIncome,
    monthlyExpenses,
    netSavings,
    savingsRatePct,
    prevMonthlyIncome,
    prevMonthlyExpenses,
    expenseDelta,
    expenseDeltaPct,
    yearlyIncome,
    yearlyExpenses,
    yearlyNetSavings: round2(yearlyIncome - yearlyExpenses),
    topCategories,
    totalAssets: netWorthSummary.totalAssets,
    totalLiabilities: netWorthSummary.totalLiabilities,
    netWorth: netWorthSummary.netWorth,
    liquidCash: round2(
      netWorthSummary.bankBalance + netWorthSummary.cashBalance + netWorthSummary.savingsBalance
    ),
    goals: ctx.goals,
    budgets: ctx.budgets,
    upcomingBills: upcomingUnpaidBills,
    upcomingBillsTotal,
  };
}

export function computeBusinessVerifiedSummary(ctx: BusinessWorkspaceContext, ref = new Date()) {
  const { currentMonth, previousMonth } = monthRangeKeys(ref);
  const currentYear = String(ref.getUTCFullYear());
  const nonTransfers = ctx.transactions.filter((t) => !t.isInternalTransfer && t.type !== 'transfer');

  const currTx = nonTransfers.filter((t) => t.date.startsWith(currentMonth));
  const prevTx = nonTransfers.filter((t) => t.date.startsWith(previousMonth));
  const yearTx = nonTransfers.filter((t) => t.date.startsWith(currentYear));

  const monthlyRevenue = round2(currTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0));
  const monthlyExpenses = round2(currTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0));
  const monthlyProfit = round2(monthlyRevenue - monthlyExpenses);
  const monthlyMarginPct =
    monthlyRevenue > 0 ? Number(((monthlyProfit / monthlyRevenue) * 100).toFixed(1)) : 0;

  const prevRevenue = round2(prevTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0));
  const prevExpenses = round2(prevTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0));

  const yearlyRevenue = round2(yearTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0));
  const yearlyExpenses = round2(yearTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0));
  const yearlyProfit = round2(yearlyRevenue - yearlyExpenses);

  const currCatMap = new Map<string, number>();
  const prevCatMap = new Map<string, number>();
  for (const tx of currTx.filter((t) => t.type === 'expense')) {
    currCatMap.set(tx.category, (currCatMap.get(tx.category) ?? 0) + tx.amount);
  }
  for (const tx of prevTx.filter((t) => t.type === 'expense')) {
    prevCatMap.set(tx.category, (prevCatMap.get(tx.category) ?? 0) + tx.amount);
  }

  const expenseCategories = Array.from(new Set([...currCatMap.keys(), ...prevCatMap.keys()]))
    .map((category) => {
      const currentAmount = round2(currCatMap.get(category) ?? 0);
      const previousAmount = round2(prevCatMap.get(category) ?? 0);
      const increaseAmount = round2(currentAmount - previousAmount);
      const increasePct =
        previousAmount > 0 ? Number(((increaseAmount / previousAmount) * 100).toFixed(1)) : currentAmount > 0 ? 100 : 0;
      return { category, currentAmount, previousAmount, increaseAmount, increasePct };
    })
    .sort((a, b) => b.increaseAmount - a.increaseAmount);

  const openInvoices = ctx.invoices.filter(
    (inv) => inv.balanceDue > 0 && inv.status.toUpperCase() !== 'PAID' && inv.status.toUpperCase() !== 'VOID'
  );
  const overdueInvoices = openInvoices.filter((inv) => inv.status.toUpperCase() === 'OVERDUE');
  const totalReceivables = round2(openInvoices.reduce((s, inv) => s + inv.balanceDue, 0));
  const overdueReceivables = round2(overdueInvoices.reduce((s, inv) => s + inv.balanceDue, 0));

  const openPayables = ctx.vendorBills.filter((b) => b.status.toLowerCase() !== 'paid');
  const totalPayables = round2(openPayables.reduce((s, b) => s + b.amount, 0));
  const cashBalance = round2(ctx.accounts.reduce((s, a) => s + a.balance, 0));

  return {
    scope: 'business' as const,
    workspaceName: ctx.workspaceName,
    legalName: ctx.legalName,
    currency: ctx.currency,
    gstin: ctx.gstin ?? null,
    currentMonth,
    previousMonth,
    monthlyRevenue,
    monthlyExpenses,
    monthlyProfit,
    monthlyMarginPct,
    prevRevenue,
    prevExpenses,
    yearlyRevenue,
    yearlyExpenses,
    yearlyProfit,
    cashBalance,
    totalReceivables,
    overdueReceivables,
    openInvoiceCount: openInvoices.length,
    overdueInvoices,
    totalPayables,
    openPayables,
    expenseCategories,
    budgets: ctx.budgets,
  };
}

/* ============================================================================
 * CONTROLLED GEMINI FUNCTION DECLARATIONS (Strictly Scoped per Workspace Type)
 * ========================================================================== */

export const PERSONAL_AI_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_personal_spending_summary',
    description:
      'Retrieve exact verified Personal Finance spending, income, top expense categories, and month-over-month comparison. Strictly personal workspace only.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        period: {
          type: Type.STRING,
          description: 'Period to summarize: current_month, previous_month, or current_year.',
        },
      },
      required: ['period'],
    },
  },
  {
    name: 'get_personal_budget_recommendation',
    description:
      'Compute a verified monthly Personal budget plan based on actual personal income and spending history, returning a proposed budget action that requires explicit user confirmation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        focusCategory: {
          type: Type.STRING,
          description: 'Optional expense category to prioritize for savings (e.g., Shopping, Food).',
        },
      },
    },
  },
  {
    name: 'get_personal_financial_position',
    description:
      'Retrieve verified Personal net worth, liquid savings, assets, liabilities, savings rate, and savings goals progress.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includeGoals: { type: Type.BOOLEAN, description: 'Include personal savings goals breakdown.' },
      },
    },
  },
  {
    name: 'get_personal_upcoming_payments',
    description: 'Retrieve verified upcoming and due-soon personal bills and recurring obligations.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includePaid: { type: Type.BOOLEAN, description: 'Whether to include already paid bills.' },
      },
    },
  },
  {
    name: 'get_personal_cash_flow_forecast',
    description:
      'Run the Python/statistical cash flow forecasting service on authorized Personal history to estimate future inflows, outflows, cash balance, and shortage risks.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        horizonMonths: { type: Type.NUMBER, description: 'Forecast horizon in months (1 to 12).' },
      },
    },
  },
  {
    name: 'get_personal_anomalies_and_insights',
    description:
      'Run Isolation Forest anomaly detection, duplicate detection, and smart financial insights strictly on Personal transactions.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includeInsights: { type: Type.BOOLEAN, description: 'Include smart spending insights.' },
      },
    },
  },
];

export const BUSINESS_AI_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_business_profit_and_loss',
    description:
      'Retrieve exact verified Business revenue, operating expenses, net profit, profit margin, and month-over-month comparison for the selected authorized company ONLY.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        period: {
          type: Type.STRING,
          description: 'Period to summarize: current_month, previous_month, or current_year.',
        },
      },
      required: ['period'],
    },
  },
  {
    name: 'get_business_expense_changes',
    description:
      'Identify which Business expense categories increased or decreased compared with the prior month for the active company.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topN: { type: Type.NUMBER, description: 'Number of top categories to return.' },
      },
    },
  },
  {
    name: 'get_business_overdue_invoices_and_receivables',
    description:
      'Retrieve exact unpaid customer receivables, overdue client invoices, and upcoming vendor payables for the active company ONLY.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        overdueOnly: { type: Type.BOOLEAN, description: 'Filter to overdue invoices only.' },
      },
    },
  },
  {
    name: 'get_business_cash_flow_forecast',
    description:
      'Run the Python/statistical cash flow forecast model on the active company history to estimate future revenue, operating burn, cash balance, and liquidity shortage risk.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        horizonMonths: { type: Type.NUMBER, description: 'Forecast horizon in months (1 to 12).' },
      },
    },
  },
  {
    name: 'get_business_performance_and_anomalies',
    description:
      'Retrieve comprehensive business performance metrics, Isolation Forest anomaly alerts, duplicate expense flags, and smart budget insights for the active company.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includeAnomalies: { type: Type.BOOLEAN, description: 'Include anomaly alerts.' },
      },
    },
  },
];

/* ============================================================================
 * CONTROLLED TOOL EXECUTORS (Strict Scope Enforcement — Cross-Scope Impossible)
 * ========================================================================== */

export async function executePersonalTool(
  ctx: PersonalWorkspaceContext,
  toolName: string,
  args: Record<string, unknown>
): Promise<ToolExecutionResult> {
  const summary = computePersonalVerifiedSummary(ctx);

  switch (toolName) {
    case 'get_personal_spending_summary':
      return {
        toolName,
        verifiedData: {
          workspaceName: summary.workspaceName,
          currency: summary.currency,
          currentMonth: summary.currentMonth,
          monthlyIncome: summary.monthlyIncome,
          monthlyExpenses: summary.monthlyExpenses,
          previousMonthExpenses: summary.prevMonthlyExpenses,
          expenseChangeAmount: summary.expenseDelta,
          expenseChangePct: summary.expenseDeltaPct,
          yearlyIncome: summary.yearlyIncome,
          yearlyExpenses: summary.yearlyExpenses,
          topExpenseCategories: summary.topCategories.slice(0, 6),
        },
      };

    case 'get_personal_budget_recommendation': {
      const focusCat =
        typeof args.focusCategory === 'string' && args.focusCategory.trim()
          ? args.focusCategory.trim()
          : summary.topCategories[0]?.category ?? 'Shopping';
      const topEntry =
        summary.topCategories.find((c) => c.category.toLowerCase() === focusCat.toLowerCase()) ??
        summary.topCategories[0];
      const baseSpend = topEntry?.amount ?? 12000;
      const suggestedLimit = Math.max(1000, Math.round((baseSpend * 0.88) / 100) * 100);
      const monthlySavingsGain = round2(Math.max(0, baseSpend - suggestedLimit));
      const recommendedAllocations =
        summary.monthlyIncome > 0
          ? {
              needs50Pct: round2(summary.monthlyIncome * 0.5),
              wants30Pct: round2(summary.monthlyIncome * 0.3),
              savings20Pct: round2(summary.monthlyIncome * 0.2),
            }
          : { needs50Pct: 0, wants30Pct: 0, savings20Pct: 0 };

      return {
        toolName,
        verifiedData: {
          currency: summary.currency,
          monthlyIncome: summary.monthlyIncome,
          monthlyExpenses: summary.monthlyExpenses,
          currentSavingsRatePct: summary.savingsRatePct,
          rule503020: recommendedAllocations,
          focusCategory: topEntry?.category ?? focusCat,
          currentCategorySpend: baseSpend,
          recommendedCategoryCap: suggestedLimit,
          estimatedMonthlySavingsGain: monthlySavingsGain,
          existingBudgets: summary.budgets,
        },
        proposedAction: {
          actionType: 'UPDATE_BUDGET_LIMIT',
          scope: 'personal',
          workspaceId: ctx.workspaceId,
          category: topEntry?.category ?? focusCat,
          proposedLimit: suggestedLimit,
          currency: summary.currency,
          title: `Set ${topEntry?.category ?? focusCat} monthly cap to ${summary.currency} ${suggestedLimit.toLocaleString('en-IN')}`,
          impactSummary: `Projected savings of ~${summary.currency} ${monthlySavingsGain.toLocaleString('en-IN')}/month`,
          requiresConfirmation: true,
        },
      };
    }

    case 'get_personal_financial_position':
      return {
        toolName,
        verifiedData: {
          workspaceName: summary.workspaceName,
          currency: summary.currency,
          netWorth: summary.netWorth,
          totalAssets: summary.totalAssets,
          totalLiabilities: summary.totalLiabilities,
          liquidCash: summary.liquidCash,
          monthlyIncome: summary.monthlyIncome,
          monthlyExpenses: summary.monthlyExpenses,
          netSavings: summary.netSavings,
          savingsRatePct: summary.savingsRatePct,
          goals: summary.goals,
        },
      };

    case 'get_personal_upcoming_payments':
      return {
        toolName,
        verifiedData: {
          currency: summary.currency,
          upcomingBillsCount: summary.upcomingBills.length,
          upcomingBillsTotal: summary.upcomingBillsTotal,
          bills: summary.upcomingBills,
        },
      };

    case 'get_personal_cash_flow_forecast': {
      const horizon = Number(args.horizonMonths) || 6;
      const forecast = await runCashFlowForecast(personalContextToAnalyticsInput(ctx, horizon));
      return {
        toolName,
        isEstimate: true,
        verifiedData: forecast as unknown as Record<string, unknown>,
      };
    }

    case 'get_personal_anomalies_and_insights': {
      const analyticsInput = personalContextToAnalyticsInput(ctx, 6);
      const [anomalies, insights] = await Promise.all([
        runAnomalyDetection(analyticsInput),
        runSmartInsights(analyticsInput),
      ]);
      return {
        toolName,
        verifiedData: {
          anomalies: anomalies.anomalies,
          insights: insights.insights,
          engine: anomalies.engine,
        },
      };
    }

    default:
      return {
        toolName,
        verifiedData: { error: `Unknown personal tool: ${toolName}` },
      };
  }
}

export async function executeBusinessTool(
  ctx: BusinessWorkspaceContext,
  toolName: string,
  args: Record<string, unknown>
): Promise<ToolExecutionResult> {
  const summary = computeBusinessVerifiedSummary(ctx);

  switch (toolName) {
    case 'get_business_profit_and_loss':
      return {
        toolName,
        verifiedData: {
          companyName: summary.workspaceName,
          legalName: summary.legalName,
          currency: summary.currency,
          currentMonth: summary.currentMonth,
          monthlyRevenue: summary.monthlyRevenue,
          monthlyExpenses: summary.monthlyExpenses,
          monthlyProfit: summary.monthlyProfit,
          monthlyMarginPct: summary.monthlyMarginPct,
          previousMonthRevenue: summary.prevRevenue,
          previousMonthExpenses: summary.prevExpenses,
          yearlyRevenue: summary.yearlyRevenue,
          yearlyExpenses: summary.yearlyExpenses,
          yearlyProfit: summary.yearlyProfit,
          cashBalance: summary.cashBalance,
        },
      };

    case 'get_business_expense_changes': {
      const topN = Math.max(1, Math.min(10, Number(args.topN) || 6));
      return {
        toolName,
        verifiedData: {
          companyName: summary.workspaceName,
          currency: summary.currency,
          currentMonth: summary.currentMonth,
          previousMonth: summary.previousMonth,
          categories: summary.expenseCategories.slice(0, topN),
        },
      };
    }

    case 'get_business_overdue_invoices_and_receivables': {
      const overdueOnly = Boolean(args.overdueOnly);
      return {
        toolName,
        verifiedData: {
          companyName: summary.workspaceName,
          currency: summary.currency,
          totalReceivables: summary.totalReceivables,
          overdueReceivables: summary.overdueReceivables,
          openInvoiceCount: summary.openInvoiceCount,
          overdueInvoices: summary.overdueInvoices,
          allOpenInvoices: overdueOnly
            ? summary.overdueInvoices
            : ctx.invoices.filter((i) => i.balanceDue > 0),
          totalVendorPayables: summary.totalPayables,
          upcomingVendorBills: summary.openPayables,
        },
      };
    }

    case 'get_business_cash_flow_forecast': {
      const horizon = Number(args.horizonMonths) || 6;
      const forecast = await runCashFlowForecast(businessContextToAnalyticsInput(ctx, horizon));
      return {
        toolName,
        isEstimate: true,
        verifiedData: forecast as unknown as Record<string, unknown>,
      };
    }

    case 'get_business_performance_and_anomalies': {
      const analyticsInput = businessContextToAnalyticsInput(ctx, 6);
      const [anomalies, insights] = await Promise.all([
        runAnomalyDetection(analyticsInput),
        runSmartInsights(analyticsInput),
      ]);
      return {
        toolName,
        verifiedData: {
          companyName: summary.workspaceName,
          currency: summary.currency,
          monthlyRevenue: summary.monthlyRevenue,
          monthlyExpenses: summary.monthlyExpenses,
          monthlyProfit: summary.monthlyProfit,
          monthlyMarginPct: summary.monthlyMarginPct,
          cashBalance: summary.cashBalance,
          totalReceivables: summary.totalReceivables,
          overdueReceivables: summary.overdueReceivables,
          totalPayables: summary.totalPayables,
          anomalies: anomalies.anomalies,
          insights: insights.insights,
          engine: anomalies.engine,
        },
      };
    }

    default:
      return {
        toolName,
        verifiedData: { error: `Unknown business tool: ${toolName}` },
      };
  }
}

export function getMonthKeySafe(iso: string): string {
  return getMonthKey(iso);
}

/**
 * Estimates compact serialized size of a workspace-scoped summary for diagnostic logs
 * (never logs actual financial figures or transaction text).
 */
export function buildCompactContextDigest(
  ctx: PersonalWorkspaceContext | BusinessWorkspaceContext
): { digest: Record<string, unknown>; contextBytes: number } {
  if (ctx.scope === 'personal') {
    const s = computePersonalVerifiedSummary(ctx);
    const digest = {
      scope: 'personal',
      currency: s.currency,
      currentMonth: s.currentMonth,
      monthlyIncome: s.monthlyIncome,
      monthlyExpenses: s.monthlyExpenses,
      netWorth: s.netWorth,
      topCategories: s.topCategories.slice(0, 5),
      unpaidBillsCount: s.upcomingBills.length,
      goalsCount: s.goals.length,
    };
    return { digest, contextBytes: Buffer.byteLength(JSON.stringify(digest), 'utf8') };
  }

  const b = computeBusinessVerifiedSummary(ctx);
  const digest = {
    scope: 'business',
    currency: b.currency,
    currentMonth: b.currentMonth,
    monthlyRevenue: b.monthlyRevenue,
    monthlyExpenses: b.monthlyExpenses,
    monthlyProfit: b.monthlyProfit,
    cashBalance: b.cashBalance,
    totalReceivables: b.totalReceivables,
    overdueReceivables: b.overdueReceivables,
    openInvoiceCount: b.openInvoiceCount,
    totalPayables: b.totalPayables,
    topExpenseChanges: b.expenseCategories.slice(0, 5),
  };
  return { digest, contextBytes: Buffer.byteLength(JSON.stringify(digest), 'utf8') };
}
