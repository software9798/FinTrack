import React from 'react';
import { ArrowRight, Lightbulb, Sparkles, TrendingUp, Wallet } from 'lucide-react';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { formatINR } from '../../utils/financeCalculations';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

/**
 * Card 12: Business AI Insights (illuminated violet card matching the reference screenshot)
 */
export function BusinessAiInsightsCard() {
  const { activeBusiness, businessKpis, businessExpenseSlices, navigate } = useFinanceStore();

  const sortedSlices = [...businessExpenseSlices].sort((a, b) => b.amount - a.amount);
  const topExpense = sortedSlices[0];
  const marketingSlice = businessExpenseSlices.find((s) => s.category === 'Marketing');
  const pendingInvoicesCount = activeBusiness.invoices.filter((i) => i.status !== 'paid').length;
  const optimizationSavings = Math.max(
    4500,
    Math.round(businessKpis.totalExpenses * 0.21)
  );

  const insights = [
    {
      id: 'rev-growth',
      icon: Sparkles,
      text: `${activeBusiness.name} revenue is up by ${businessKpis.revenueGrowthPct}% with a ${businessKpis.profitMarginPct}% net margin.`,
    },
    {
      id: 'exp-focus',
      icon: TrendingUp,
      text:
        marketingSlice && marketingSlice.amount > 0
          ? `Marketing spend is ${formatINR(marketingSlice.amount)} (${marketingSlice.percentage}% of expenses); review ad ROAS.`
          : topExpense && topExpense.amount > 0
            ? `${topExpense.category} leads spend at ${formatINR(topExpense.amount)} (${topExpense.percentage}% of expenses).`
            : 'Operating expenses are lean across all departments this period.',
    },
    {
      id: 'savings-opp',
      icon: Wallet,
      text:
        pendingInvoicesCount > 0
          ? `You can optimize up to ${formatINR(optimizationSavings)} in overhead and accelerate ${pendingInvoicesCount} open invoice${pendingInvoicesCount > 1 ? 's' : ''}.`
          : `You can save up to ${formatINR(optimizationSavings)} by optimizing vendor contracts and cloud seats.`,
    },
  ];

  return (
    <Card className="relative flex h-full flex-col justify-between overflow-hidden border-violet-500/35 bg-gradient-to-br from-violet-50 via-purple-50/80 to-indigo-50 p-5 dark:border-violet-400/35 dark:from-[#26185E]/95 dark:via-[#1C144A]/95 dark:to-[#12163B]/95">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-violet-500/20 blur-2xl"
      />

      <div className="relative z-10">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-600/15 text-violet-700 dark:bg-violet-400/20 dark:text-violet-200">
            <Lightbulb className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Business AI Insights
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-violet-200/75">
              Smart signals for {activeBusiness.name}
            </p>
          </div>
        </div>

        <ul className="mt-4 space-y-3">
          {insights.map((item) => {
            const Icon = item.icon;
            return (
              <li
                key={item.id}
                className="flex items-start gap-2.5 rounded-xl border border-violet-200/80 bg-white/70 p-2.5 text-xs leading-relaxed text-slate-700 dark:border-violet-400/20 dark:bg-white/[0.05] dark:text-violet-100/90"
              >
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-600 dark:text-cyan-300" />
                <span>{item.text}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="relative z-10 mt-5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => navigate('/business/reports')}
          className="w-full justify-between border-violet-300 bg-white/80 text-violet-700 hover:bg-violet-100/70 dark:border-violet-400/35 dark:bg-violet-500/20 dark:text-white dark:hover:bg-violet-500/30"
        >
          <span>View Detailed Report</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </Card>
  );
}
