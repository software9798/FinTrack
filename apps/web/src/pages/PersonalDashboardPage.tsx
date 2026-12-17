import React, { useMemo } from 'react';
import { AlertTriangle, Landmark, Plus, RefreshCw, Sparkles } from 'lucide-react';
import { AiAssistantCard } from '../components/dashboard/AiAssistantCard';
import { FinancialHealthCard } from '../components/dashboard/FinancialHealthCard';
import { IncomeExpenseChartCard } from '../components/dashboard/IncomeExpenseChartCard';
import { NetWorthSummaryCard } from '../components/dashboard/NetWorthSummaryCard';
import { RecentTransactionsCard } from '../components/dashboard/RecentTransactionsCard';
import { SavingsGoalsCard } from '../components/dashboard/SavingsGoalsCard';
import { SpendingBreakdownCard } from '../components/dashboard/SpendingBreakdownCard';
import { UpcomingBillsCard } from '../components/dashboard/UpcomingBillsCard';
import { Button } from '../components/ui/button';
import { useFinanceStore } from '../hooks/useFinanceStore';
import { formatINR } from '../utils/financeCalculations';

export function PersonalDashboardPage() {
  const {
    setAddTxOpen,
    navigate,
    budgets,
    personalLoading,
    personalSyncError,
    retryPersonalSync,
  } = useFinanceStore();

  const overspentBudgets = useMemo(
    () => budgets.filter((b) => b.spent > b.monthlyLimit),
    [budgets]
  );

  return (
    <div className="space-y-5">
      {/* Compact Page Heading + Primary CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            Personal Finance Dashboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Live overview of your personal accounts, net worth, spending, budgets, savings goals, and upcoming bills.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {personalLoading && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-violet-500" />
              Syncing...
            </span>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/accounts')}
          >
            <Landmark className="h-3.5 w-3.5 text-cyan-500" />
            Accounts
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/reports')}
          >
            <Sparkles className="h-3.5 w-3.5 text-violet-500 dark:text-violet-300" />
            Reports
          </Button>
          <Button size="sm" onClick={() => setAddTxOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Transaction
          </Button>
        </div>
      </div>

      {/* Live Sync Error Banner */}
      {personalSyncError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/12 dark:text-amber-100"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <span>
              <strong>Personal Workspace Sync Issue:</strong> {personalSyncError}
            </span>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={personalLoading}
            onClick={() => void retryPersonalSync()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${personalLoading ? 'animate-spin' : ''}`} />
            Retry Sync
          </Button>
        </div>
      )}

      {/* Live Overspending Alert Banner (only rendered when user actually exceeds a budget) */}
      {overspentBudgets.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50/90 px-4 py-3 text-xs text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/12 dark:text-rose-200"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" />
            <span>
              <strong>Budget Overspending Alert:</strong>{' '}
              {overspentBudgets
                .map(
                  (b) =>
                    `${b.category} (${formatINR(b.spent)} / ${formatINR(b.monthlyLimit)})`
                )
                .join(' · ')}
            </span>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate('/budgets')}
          >
            Review Budgets
          </Button>
        </div>
      )}

      {/* Row 1: AI Personal Finance Assistant (Left) + Personal Net Worth Summary (Right) */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-stretch">
        <div className="xl:col-span-7">
          <AiAssistantCard />
        </div>
        <div className="xl:col-span-5">
          <NetWorthSummaryCard />
        </div>
      </section>

      {/* Row 2: Income vs Expenses (Left) + Financial Health Score (Right) */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-stretch">
        <div className="xl:col-span-7">
          <IncomeExpenseChartCard />
        </div>
        <div className="xl:col-span-5">
          <FinancialHealthCard />
        </div>
      </section>

      {/* Row 3: Spending Breakdown (Left) + Savings Goals (Right) */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-stretch">
        <div className="xl:col-span-5">
          <SpendingBreakdownCard />
        </div>
        <div className="xl:col-span-7">
          <SavingsGoalsCard />
        </div>
      </section>

      {/* Row 4: Recent Transactions (Left) + Upcoming Bills & Reminders (Right) */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-stretch">
        <div className="xl:col-span-7">
          <RecentTransactionsCard />
        </div>
        <div className="xl:col-span-5">
          <UpcomingBillsCard />
        </div>
      </section>
    </div>
  );
}
