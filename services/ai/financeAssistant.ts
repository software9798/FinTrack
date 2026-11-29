import type {
  AiChatMessage,
  BillReminder,
  BudgetItem,
  FinancialHealthReport,
  NetWorthSummary,
  SavingsGoal,
  SpendingSlice,
  SuggestedBudgetAction,
  Transaction,
} from '../../apps/web/src/types/finance';
import { formatINR } from '../../apps/web/src/utils/financeCalculations';

export interface FinanceContextSnapshot {
  netWorth: NetWorthSummary;
  health: FinancialHealthReport;
  transactions: Transaction[];
  spendingSlices: SpendingSlice[];
  totalExpenses: number;
  budgets: BudgetItem[];
  goals: SavingsGoal[];
  bills: BillReminder[];
}

export const QUICK_AI_PROMPTS = [
  { id: 'expenses', label: 'Show monthly expenses', icon: 'wallet' },
  { id: 'savings-rate', label: 'Analyze my savings rate', icon: 'chart' },
  { id: 'forecast', label: 'Forecast next month', icon: 'trending' },
  { id: 'budget-actions', label: 'Suggested budget actions', icon: 'sliders' },
  { id: 'anomalies', label: 'Check unusual spending', icon: 'alert' },
  { id: 'tips', label: 'Give me savings tips', icon: 'bulb' },
] as const;

export function generateAiFinanceReply(
  prompt: string,
  ctx: FinanceContextSnapshot
): AiChatMessage {
  const q = prompt.trim().toLowerCase();
  const timestamp = new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const personalIncome = ctx.transactions
    .filter((t) => t.workspace === 'personal' && t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);

  const topSlice = [...ctx.spendingSlices].sort((a, b) => b.amount - a.amount)[0];
  const unpaidBills = ctx.bills.filter((b) => b.status !== 'paid');
  const unpaidBillsTotal = unpaidBills.reduce((sum, b) => sum + b.amount, 0);
  const netSavings = personalIncome - ctx.totalExpenses;
  const savingsRatePct =
    personalIncome > 0 ? Math.max(0, Math.round((netSavings / personalIncome) * 100)) : 0;

  if (q.includes('expense') || q.includes('spend') && !q.includes('unusual')) {
    return {
      id: `ai-${Date.now()}`,
      role: 'assistant',
      timestamp,
      content: `This month's personal expenses total ${formatINR(ctx.totalExpenses)} across 6 categories. Your highest outflow is ${topSlice?.category ?? 'Bills & Utilities'} at ${formatINR(topSlice?.amount ?? 0)} (${topSlice?.percentage ?? 0}% of spending).`,
      highlights: [
        { label: 'Total Spend', value: formatINR(ctx.totalExpenses), tone: 'negative' },
        { label: 'Top Category', value: topSlice?.category ?? 'Bills', tone: 'neutral' },
        { label: 'Remaining Surplus', value: formatINR(Math.max(0, netSavings)), tone: 'positive' },
      ],
    };
  }

  if (q.includes('forecast') || q.includes('next month') || q.includes('cash flow')) {
    const projectedIncome = Math.round(personalIncome * 1.04);
    const projectedExpense = Math.round(ctx.totalExpenses * 0.96 + unpaidBillsTotal * 0.15);
    const projectedSurplus = projectedIncome - projectedExpense;
    return {
      id: `ai-${Date.now()}`,
      role: 'assistant',
      timestamp,
      content: `Based on your recurring salary and upcoming bills (${formatINR(unpaidBillsTotal)} pending), next month's projected inflow is ${formatINR(projectedIncome)} against ${formatINR(projectedExpense)} in expenses—leaving an estimated net cash surplus of ${formatINR(projectedSurplus)}.`,
      highlights: [
        { label: 'Projected Inflow', value: formatINR(projectedIncome), tone: 'positive' },
        { label: 'Projected Spend', value: formatINR(projectedExpense), tone: 'negative' },
        { label: 'Expected Surplus', value: formatINR(projectedSurplus), tone: 'positive' },
      ],
    };
  }

  if (q.includes('unusual') || q.includes('anomal')) {
    const shoppingBudget = ctx.budgets.find((b) => b.category === 'Shopping');
    const variance = shoppingBudget
      ? shoppingBudget.spent - shoppingBudget.previousMonthSpent
      : 3400;
    return {
      id: `ai-${Date.now()}`,
      role: 'assistant',
      timestamp,
      content: `I flagged 2 notable items in your demonstration ledger: Shopping spend is ${formatINR(Math.abs(variance))} higher than last month, and your Credit Card bill (${formatINR(unpaidBills.find((b) => b.category === 'Credit Card')?.amount ?? 18420)}) is due soon.`,
      highlights: [
        { label: 'Shopping Delta', value: `+${formatINR(Math.max(variance, 1800))}`, tone: 'negative' },
        { label: 'Flagged Items', value: '2 alerts', tone: 'neutral' },
        { label: 'Risk Level', value: 'Low', tone: 'positive' },
      ],
    };
  }

  if (q.includes('budget') || q.includes('action') || q.includes('optimize')) {
    const overBudget =
      ctx.budgets.find((b) => b.spent > b.monthlyLimit) ??
      ctx.budgets.find((b) => b.category === 'Shopping') ??
      ctx.budgets[0];

    const suggestedCap = Math.max(
      4000,
      Math.round((overBudget?.monthlyLimit ?? 15000) * 0.9 / 500) * 500
    );

    const action: SuggestedBudgetAction = {
      id: `act-${Date.now()}`,
      title: `Tighten ${overBudget?.category ?? 'Shopping'} cap to ${formatINR(suggestedCap)}`,
      impactLabel: `Saves ~${formatINR(Math.max(1500, (overBudget?.monthlyLimit ?? 15000) - suggestedCap))}/mo`,
      category: overBudget?.category ?? 'Shopping',
      newLimit: suggestedCap,
    };

    return {
      id: `ai-${Date.now()}`,
      role: 'assistant',
      timestamp,
      content: `Your ${overBudget?.category ?? 'Shopping'} budget is tracking tight at ${formatINR(overBudget?.spent ?? 0)} against ${formatINR(overBudget?.monthlyLimit ?? 0)}. Applying the suggested monthly cap below frees up extra cash for your savings goals.`,
      highlights: [
        { label: 'Health Score', value: `${ctx.health.overallScore}/100`, tone: 'positive' },
        { label: 'Upcoming Bills', value: formatINR(unpaidBillsTotal), tone: 'neutral' },
      ],
      action,
    };
  }

  if (q.includes('tip') || q.includes('save') || q.includes('savings') || q.includes('goal')) {
    const featuredGoal = ctx.goals.find((g) => g.featured) ?? ctx.goals[0];
    const remaining = featuredGoal
      ? Math.max(0, featuredGoal.targetAmount - featuredGoal.currentAmount)
      : 32000;
    return {
      id: `ai-${Date.now()}`,
      role: 'assistant',
      timestamp,
      content: `You're saving ${savingsRatePct}% of monthly income (${formatINR(Math.max(0, netSavings))}/mo). Moving ₹8,000/mo from discretionary Food & Shopping into "${featuredGoal?.title ?? 'Dream Trip to Goa'}" will complete the remaining ${formatINR(remaining)} in just ${Math.max(1, Math.ceil(remaining / 8000))} months.`,
      highlights: [
        { label: 'Savings Rate', value: `${savingsRatePct}%`, tone: 'positive' },
        { label: 'Goal Remaining', value: formatINR(remaining), tone: 'neutral' },
        { label: 'Savings Balance', value: formatINR(ctx.netWorth.savingsBalance), tone: 'positive' },
      ],
    };
  }

  return {
    id: `ai-${Date.now()}`,
    role: 'assistant',
    timestamp,
    content: `Your Personal Net Worth stands at ${formatINR(ctx.netWorth.netWorth)} (${formatINR(ctx.netWorth.totalAssets)} assets minus ${formatINR(ctx.netWorth.totalLiabilities)} liabilities) with a Financial Health Score of ${ctx.health.overallScore}/100. Ask about expenses, next month's forecast, unusual spending, or budget actions anytime.`,
    highlights: [
      { label: 'Net Worth', value: formatINR(ctx.netWorth.netWorth), tone: 'positive' },
      { label: 'Health Score', value: `${ctx.health.overallScore}/100`, tone: 'positive' },
      { label: 'Pending Bills', value: `${unpaidBills.length} bills`, tone: 'neutral' },
    ],
  };
}
