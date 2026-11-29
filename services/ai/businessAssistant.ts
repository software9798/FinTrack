import type {
  BusinessAiMessage,
  BusinessExpenseSlice,
  BusinessHealthMetrics,
  BusinessKpiSummary,
  BusinessWorkspaceData,
} from '../../apps/web/src/types/business';
import { formatINR } from '../../apps/web/src/utils/financeCalculations';

export const BUSINESS_QUICK_PROMPTS = [
  { id: 'rev', label: 'Revenue Analysis', icon: 'trending' },
  { id: 'inv', label: 'Check Pending Invoices', icon: 'file' },
  { id: 'qtr', label: 'Forecast Next Quarter', icon: 'chart' },
  { id: 'exp', label: 'Analyze Expenses', icon: 'wallet' },
  { id: 'pnl', label: 'Generate P&L Report', icon: 'table' },
  { id: 'cf', label: 'Find Cash Flow Issues', icon: 'alert' },
] as const;

export function generateBusinessAiReply(
  prompt: string,
  params: {
    company: BusinessWorkspaceData;
    kpis: BusinessKpiSummary;
    health: BusinessHealthMetrics;
    expenseSlices: BusinessExpenseSlice[];
  }
): BusinessAiMessage {
  const { company, kpis, health, expenseSlices } = params;
  const q = prompt.trim().toLowerCase();
  const timestamp = new Date().toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const pendingInvoices = company.invoices.filter((i) => i.status !== 'paid');
  const pendingTotal = pendingInvoices.reduce((s, i) => s + i.balanceDue, 0);
  const overdueInvoices = company.invoices.filter((i) => i.status === 'overdue');
  const unpaidBills = company.bills.filter((b) => b.status !== 'paid');
  const unpaidBillsTotal = unpaidBills.reduce((s, b) => s + b.amount, 0);
  const topExpense = [...expenseSlices].sort((a, b) => b.amount - a.amount)[0];

  if (q.includes('invoice') || q.includes('receivable')) {
    return {
      id: `bai-${Date.now()}`,
      role: 'assistant',
      timestamp,
      content: `${company.name} has ${pendingInvoices.length} open invoices totaling ${formatINR(pendingTotal)}, including ${overdueInvoices.length} overdue invoice(s). Collecting these immediately lifts Business Cash Balance to ${formatINR(kpis.cashBalance + pendingTotal)}.`,
      highlights: [
        { label: 'Pending Receivables', value: formatINR(pendingTotal), tone: 'neutral' },
        { label: 'Overdue Count', value: `${overdueInvoices.length}`, tone: overdueInvoices.length > 0 ? 'negative' : 'positive' },
        { label: 'Collection Rate', value: `${health.collectionRatePct}%`, tone: 'positive' },
      ],
    };
  }

  if (q.includes('expense') || q.includes('cost')) {
    return {
      id: `bai-${Date.now()}`,
      role: 'assistant',
      timestamp,
      content: `${company.name} spent ${formatINR(kpis.totalExpenses)} this period. Top cost driver is ${topExpense?.category ?? 'Salaries'} (${formatINR(topExpense?.amount ?? 0)}, ${topExpense?.percentage ?? 0}%). Reviewing recurring SaaS & Marketing bids could save ~₹15,000/month.`,
      highlights: [
        { label: 'Total Expenses', value: formatINR(kpis.totalExpenses), tone: 'negative' },
        { label: 'Top Category', value: topExpense?.category ?? 'Salaries', tone: 'neutral' },
        { label: 'Est. Optimization', value: '₹15,000/mo', tone: 'positive' },
      ],
    };
  }

  if (q.includes('p&l') || q.includes('profit') || q.includes('report')) {
    return {
      id: `bai-${Date.now()}`,
      role: 'assistant',
      timestamp,
      content: `P&L Snapshot for ${company.name}: Revenue ${formatINR(kpis.totalRevenue)} minus Operating Expenses ${formatINR(kpis.totalExpenses)} yields Net Business Profit of ${formatINR(kpis.netProfit)} (${kpis.profitMarginPct}% operating margin).`,
      highlights: [
        { label: 'Revenue', value: formatINR(kpis.totalRevenue), tone: 'positive' },
        { label: 'Expenses', value: formatINR(kpis.totalExpenses), tone: 'negative' },
        { label: 'Net Margin', value: `${kpis.profitMarginPct}%`, tone: 'positive' },
      ],
    };
  }

  if (q.includes('forecast') || q.includes('quarter')) {
    const qRev = Math.round(kpis.totalRevenue * 3.18);
    const qExp = Math.round(kpis.totalExpenses * 3.05);
    return {
      id: `bai-${Date.now()}`,
      role: 'assistant',
      timestamp,
      content: `Next quarter forecast for ${company.name} projects ${formatINR(qRev)} in revenue against ${formatINR(qExp)} in operating expenses, generating ${formatINR(qRev - qExp)} in projected quarterly net profit.`,
      highlights: [
        { label: 'Qtr Revenue', value: formatINR(qRev), tone: 'positive' },
        { label: 'Qtr Expenses', value: formatINR(qExp), tone: 'negative' },
        { label: 'Qtr Net Profit', value: formatINR(qRev - qExp), tone: 'positive' },
      ],
    };
  }

  if (q.includes('cash flow') || q.includes('issue') || q.includes('anomal')) {
    return {
      id: `bai-${Date.now()}`,
      role: 'assistant',
      timestamp,
      content: `Cash flow check for ${company.name}: Cash Balance is ${formatINR(kpis.cashBalance)} (${health.runwayMonths} months runway) with ${formatINR(unpaidBillsTotal)} in upcoming vendor bills. Prioritize settling overdue payables and nudging overdue clients.`,
      highlights: [
        { label: 'Cash Balance', value: formatINR(kpis.cashBalance), tone: 'positive' },
        { label: 'Upcoming Bills', value: formatINR(unpaidBillsTotal), tone: 'negative' },
        { label: 'Runway', value: `${health.runwayMonths} mo`, tone: 'positive' },
      ],
    };
  }

  return {
    id: `bai-${Date.now()}`,
    role: 'assistant',
    timestamp,
    content: `${company.name} revenue grew +${kpis.revenueGrowthPct}% to ${formatINR(kpis.totalRevenue)} with ${formatINR(kpis.netProfit)} net profit (${kpis.profitMarginPct}% margin) and a Business Financial Health score of ${health.score}%.`,
    highlights: [
      { label: 'Total Revenue', value: formatINR(kpis.totalRevenue), tone: 'positive' },
      { label: 'Net Profit', value: formatINR(kpis.netProfit), tone: 'positive' },
      { label: 'Health Score', value: `${health.score}%`, tone: 'positive' },
    ],
  };
}
