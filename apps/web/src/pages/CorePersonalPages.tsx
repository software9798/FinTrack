import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Landmark,
  PiggyBank,
  Plus,
  TrendingUp,
} from 'lucide-react';
import { ContributeGoalDialog } from '../components/modals/AddGoalDialog';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Progress } from '../components/ui/progress';
import { Switch } from '../components/ui/switch';
import { useFinanceStore } from '../hooks/useFinanceStore';
import type { SavingsGoal } from '../types/finance';
import { computeGoalProgress, formatINR } from '../utils/financeCalculations';

export function AccountsPage() {
  const { accounts, setAddTxOpen } = useFinanceStore();

  const totalPositive = accounts
    .filter((a) => a.balance > 0)
    .reduce((s, a) => s + a.balance, 0);
  const totalCreditDue = accounts
    .filter((a) => a.balance < 0)
    .reduce((s, a) => s + Math.abs(a.balance), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
            Accounts & Wallets
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Bank accounts, savings vaults, credit cards, and investment holdings · Demonstration Data
          </p>
        </div>
        <Button size="sm" onClick={() => setAddTxOpen(true)}>
          <Plus className="h-4 w-4" />
          Record Transfer
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Combined Liquid & Investment Balances
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(totalPositive)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Credit Card Outstanding
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatINR(totalCreditDue)}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {accounts.map((acc) => {
          const Icon =
            acc.accountType === 'credit'
              ? CreditCard
              : acc.accountType === 'savings'
                ? PiggyBank
                : acc.accountType === 'investment'
                  ? TrendingUp
                  : acc.accountType === 'business'
                    ? Building2
                    : Landmark;

          return (
            <Card key={acc.id} className="p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {acc.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {acc.institution} · {acc.maskedNumber}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] font-medium capitalize text-slate-500 dark:text-slate-400">
                  {acc.workspace}
                </span>
              </div>

              <div className="flex items-baseline justify-between border-t border-slate-100 pt-3 dark:border-white/10">
                <span
                  className={`font-mono text-xl font-bold tabular-nums ${
                    acc.balance < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatINR(acc.balance)}
                </span>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    acc.changePercent >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {acc.changePercent >= 0 ? `+${acc.changePercent}%` : `${acc.changePercent}%`}
                </span>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

export function BudgetsPage() {
  const { budgets, updateBudgetLimit } = useFinanceStore();

  const totalLimit = budgets.reduce((s, b) => s + b.monthlyLimit, 0);
  const totalSpent = budgets.reduce((s, b) => s + b.spent, 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
          Budget & Savings Plan
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Monthly spending limits across all 6 personal categories · Demonstration Data
        </p>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Total Monthly Budget Utilization</p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {formatINR(totalSpent)}{' '}
              <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
                of {formatINR(totalLimit)}
              </span>
            </p>
          </div>
          <span className="font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(Math.max(0, totalLimit - totalSpent))} remaining
          </span>
        </div>
        <Progress
          value={totalLimit > 0 ? Math.min(100, Math.round((totalSpent / totalLimit) * 100)) : 0}
          className="mt-3 h-2.5"
        />
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {budgets.map((b) => {
          const pct = Math.min(100, Math.round((b.spent / Math.max(1, b.monthlyLimit)) * 100));
          const over = b.spent > b.monthlyLimit;
          return (
            <Card key={b.id} className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {b.category}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Last month: {formatINR(b.previousMonthSpent)}
                  </p>
                </div>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    over
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {over ? `Over by ${formatINR(b.spent - b.monthlyLimit)}` : `${pct}% used`}
                </span>
              </div>

              <div className="flex items-baseline justify-between font-mono text-sm tabular-nums">
                <span className="font-bold text-slate-900 dark:text-white">
                  {formatINR(b.spent)}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  Cap: {formatINR(b.monthlyLimit)}
                </span>
              </div>

              <Progress
                value={pct}
                indicatorClassName={
                  over ? 'bg-gradient-to-r from-rose-500 to-amber-500' : undefined
                }
              />

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => updateBudgetLimit(b.category, Math.max(2000, b.monthlyLimit - 1000))}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-violet-400/25 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
                >
                  -₹1,000
                </button>
                <button
                  type="button"
                  onClick={() => updateBudgetLimit(b.category, b.monthlyLimit + 1000)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-violet-400/25 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
                >
                  +₹1,000
                </button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

export function GoalsPage() {
  const { goals, setAddGoalOpen } = useFinanceStore();
  const [selectedGoal, setSelectedGoal] = useState<SavingsGoal | null>(null);

  const totalSaved = goals.reduce((s, g) => s + g.currentAmount, 0);
  const totalTarget = goals.reduce((s, g) => s + g.targetAmount, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
            Savings Goals
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Track milestones and automate recurring contributions · Demonstration Data
          </p>
        </div>
        <Button size="sm" onClick={() => setAddGoalOpen(true)}>
          <Plus className="h-4 w-4" />
          New Savings Goal
        </Button>
      </div>

      <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Saved Across {goals.length} Goals</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(totalSaved)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-500 dark:text-slate-400">Combined Target</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(totalTarget)}
          </p>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {goals.map((goal) => {
          const pct = computeGoalProgress(goal.currentAmount, goal.targetAmount);
          return (
            <Card key={goal.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    {goal.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Target date: {goal.deadline} · Monthly plan {formatINR(goal.monthlyContribution)}
                  </p>
                </div>
                <span className="font-mono text-sm font-bold text-violet-600 dark:text-cyan-400 tabular-nums">
                  {pct}%
                </span>
              </div>

              <div className="flex items-baseline justify-between font-mono text-sm tabular-nums">
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {formatINR(goal.currentAmount)}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {formatINR(goal.targetAmount)}
                </span>
              </div>
              <Progress value={pct} />

              <div className="flex justify-end pt-1">
                <Button size="sm" variant="secondary" onClick={() => setSelectedGoal(goal)}>
                  + Contribute
                </Button>
              </div>
            </Card>
          );
        })}
      </div>

      <ContributeGoalDialog goal={selectedGoal} onClose={() => setSelectedGoal(null)} />
    </div>
  );
}

export function AssetsLiabilitiesPage() {
  const { netWorth, assetsLiabilities, accounts } = useFinanceStore();

  const personalAssetAccounts = accounts.filter(
    (a) => a.workspace === 'personal' && a.balance > 0
  );
  const creditAccounts = accounts.filter(
    (a) => a.workspace === 'personal' && a.balance < 0
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
          Assets & Liabilities
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Complete personal balance sheet and net worth ledger · Demonstration Data
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Assets</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(netWorth.totalAssets)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Liabilities</p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatINR(netWorth.totalLiabilities)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Personal Net Worth</p>
          <p className="mt-1 font-mono text-2xl font-bold text-violet-600 dark:text-cyan-400 tabular-nums">
            {formatINR(netWorth.netWorth)}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
            Assets Breakdown
          </h2>
          <ul className="divide-y divide-slate-100 dark:divide-white/10 text-sm">
            {personalAssetAccounts.map((acc) => (
              <li key={acc.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium text-slate-900 dark:text-white">{acc.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{acc.institution}</p>
                </div>
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatINR(acc.balance)}
                </span>
              </li>
            ))}
            {assetsLiabilities
              .filter((x) => x.kind === 'asset')
              .map((item) => (
                <li key={item.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white">{item.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {item.subCategory} · {item.liquidity} liquidity
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {formatINR(item.value)}
                  </span>
                </li>
              ))}
          </ul>
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
            Liabilities & Credit Obligations
          </h2>
          <ul className="divide-y divide-slate-100 dark:divide-white/10 text-sm">
            {creditAccounts.map((acc) => (
              <li key={acc.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium text-slate-900 dark:text-white">{acc.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Revolving Credit</p>
                </div>
                <span className="font-mono font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                  {formatINR(Math.abs(acc.balance))}
                </span>
              </li>
            ))}
            {assetsLiabilities
              .filter((x) => x.kind === 'liability')
              .map((item) => (
                <li key={item.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white">{item.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {item.subCategory}
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                    {formatINR(item.value)}
                  </span>
                </li>
              ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

export function BillsPage() {
  const { bills, markBillPaid, toggleBillAutopay } = useFinanceStore();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
          Bills & Scheduled Payments
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Manage recurring utilities, rent, credit cards, and autopay preferences · Demonstration Data
        </p>
      </div>

      <Card className="p-5">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-400">
                <th className="pb-3 font-medium">Bill</th>
                <th className="pb-3 font-medium">Provider</th>
                <th className="pb-3 font-medium">Due Date</th>
                <th className="pb-3 font-medium">AutoPay</th>
                <th className="pb-3 text-right font-medium">Amount</th>
                <th className="pb-3 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {bills.map((bill) => (
                <tr key={bill.id}>
                  <td className="py-3 font-semibold text-slate-900 dark:text-white">
                    {bill.title}
                  </td>
                  <td className="py-3 text-slate-600 dark:text-slate-300">{bill.provider}</td>
                  <td className="py-3 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {bill.dueDate} · {bill.dueLabel}
                  </td>
                  <td className="py-3">
                    <Switch
                      checked={bill.autopay}
                      onCheckedChange={() => toggleBillAutopay(bill.id)}
                      aria-label={`Toggle autopay for ${bill.title}`}
                    />
                  </td>
                  <td className="py-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatINR(bill.amount)}
                  </td>
                  <td className="py-3 text-right">
                    {bill.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Paid
                      </span>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => markBillPaid(bill.id)}>
                        Mark Paid
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
