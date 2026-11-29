import React, { useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Landmark,
  PiggyBank,
  Plus,
  Scale,
  SlidersHorizontal,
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
  const { accounts, netWorth, setAddTxOpen } = useFinanceStore();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Accounts
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Connected bank, savings, credit, and investment accounts · Demonstration Data
          </p>
        </div>
        <Button size="sm" onClick={() => setAddTxOpen(true)}>
          <Plus className="h-4 w-4" />
          Log Account Activity
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Cash in Bank</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(netWorth.cashInBank)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Savings Balance</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(netWorth.savingsBalance)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Business Accounts</p>
          <p className="mt-1 font-mono text-2xl font-bold text-sky-600 dark:text-cyan-400 tabular-nums">
            {formatINR(netWorth.businessBalance)}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {accounts.map((acc) => {
          const isNegative = acc.balance < 0;
          return (
            <Card key={acc.id} className="p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
                    {acc.accountType === 'credit' ? (
                      <CreditCard className="h-5 w-5" />
                    ) : acc.accountType === 'savings' ? (
                      <PiggyBank className="h-5 w-5" />
                    ) : acc.accountType === 'investment' ? (
                      <TrendingUp className="h-5 w-5" />
                    ) : (
                      <Landmark className="h-5 w-5" />
                    )}
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {acc.name}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {acc.institution} · {acc.maskedNumber}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium capitalize text-violet-600 dark:text-violet-300">
                  {acc.workspace}
                </span>
              </div>

              <div className="flex items-baseline justify-between border-t border-slate-200/70 pt-3 dark:border-white/10">
                <span
                  className={`font-mono text-xl font-bold tabular-nums ${
                    isNegative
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
                  {acc.changePercent >= 0 ? `+${acc.changePercent}%` : `${acc.changePercent}%`} mo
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
  const totalBudget = budgets.reduce((s, b) => s + b.monthlyLimit, 0);
  const totalSpent = budgets.reduce((s, b) => s + b.spent, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Budget & Savings
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Adjust monthly category caps and monitor real-time utilization · Demonstration Data
          </p>
        </div>
        <div className="text-right font-mono text-sm tabular-nums">
          <span className="text-slate-500 dark:text-slate-400">Monthly Utilization: </span>
          <strong className="text-slate-900 dark:text-white">
            {formatINR(totalSpent)} / {formatINR(totalBudget)}
          </strong>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {budgets.map((item) => {
          const pct = Math.min(100, Math.round((item.spent / Math.max(1, item.monthlyLimit)) * 100));
          const over = item.spent > item.monthlyLimit;
          return (
            <Card key={item.id} className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-violet-500 dark:text-violet-300" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {item.category}
                  </h2>
                </div>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    over
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {over
                    ? `Over by ${formatINR(item.spent - item.monthlyLimit)}`
                    : `${formatINR(item.monthlyLimit - item.spent)} left`}
                </span>
              </div>

              <div className="flex items-baseline justify-between font-mono text-sm tabular-nums">
                <span className="font-bold text-slate-900 dark:text-white">
                  {formatINR(item.spent)}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Cap: {formatINR(item.monthlyLimit)} ({pct}%)
                </span>
              </div>

              <Progress
                value={pct}
                indicatorClassName={
                  over
                    ? 'bg-gradient-to-r from-rose-500 to-amber-500'
                    : 'bg-gradient-to-r from-violet-500 to-cyan-400'
                }
              />

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Last month: {formatINR(item.previousMonthSpent)}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      updateBudgetLimit(item.category, Math.max(2000, item.monthlyLimit - 1000))
                    }
                  >
                    -₹1,000
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => updateBudgetLimit(item.category, item.monthlyLimit + 1000)}
                  >
                    +₹1,000
                  </Button>
                </div>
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Savings Goals
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track milestones and automate monthly transfers · Demonstration Data
          </p>
        </div>
        <Button size="sm" onClick={() => setAddGoalOpen(true)}>
          <Plus className="h-4 w-4" />
          New Savings Goal
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {goals.map((goal) => {
          const pct = computeGoalProgress(goal.currentAmount, goal.targetAmount);
          return (
            <Card key={goal.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    {goal.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Target date: {goal.deadline} · Monthly plan {formatINR(goal.monthlyContribution)}
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => setSelectedGoal(goal)}>
                  + Contribute
                </Button>
              </div>

              <div className="flex items-baseline justify-between font-mono text-sm tabular-nums">
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {formatINR(goal.currentAmount)}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  of {formatINR(goal.targetAmount)} ({pct}%)
                </span>
              </div>
              <Progress value={pct} />
            </Card>
          );
        })}
      </div>

      <ContributeGoalDialog goal={selectedGoal} onClose={() => setSelectedGoal(null)} />
    </div>
  );
}

export function AssetsLiabilitiesPage() {
  const { netWorth, accounts, assetsLiabilities } = useFinanceStore();
  const assetItems = [
    ...accounts
      .filter((a) => a.workspace === 'personal' && a.balance > 0)
      .map((a) => ({
        id: a.id,
        name: a.name,
        subCategory: a.institution,
        value: a.balance,
        changePercent: a.changePercent,
      })),
    ...assetsLiabilities
      .filter((i) => i.kind === 'asset')
      .map((i) => ({
        id: i.id,
        name: i.name,
        subCategory: i.subCategory,
        value: i.value,
        changePercent: i.changePercent,
      })),
  ];

  const liabilityItems = [
    ...accounts
      .filter((a) => a.workspace === 'personal' && a.balance < 0)
      .map((a) => ({
        id: a.id,
        name: a.name,
        subCategory: 'Revolving Credit',
        value: Math.abs(a.balance),
        changePercent: a.changePercent,
      })),
    ...assetsLiabilities
      .filter((i) => i.kind === 'liability')
      .map((i) => ({
        id: i.id,
        name: i.name,
        subCategory: i.subCategory,
        value: i.value,
        changePercent: i.changePercent,
      })),
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Assets & Liabilities
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Complete personal balance sheet powering your Net Worth calculation · Demonstration Data
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Assets</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(netWorth.totalAssets)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Liabilities</p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatINR(netWorth.totalLiabilities)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Net Worth</p>
          <p className="mt-1 font-mono text-2xl font-bold text-violet-600 dark:text-violet-300 tabular-nums">
            {formatINR(netWorth.netWorth)}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <Scale className="h-4 w-4 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Assets</h2>
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {assetItems.map((item) => (
              <li key={item.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{item.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{item.subCategory}</p>
                </div>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatINR(item.value)}
                </span>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <Scale className="h-4 w-4 text-rose-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Liabilities
            </h2>
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {liabilityItems.map((item) => (
              <li key={item.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{item.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{item.subCategory}</p>
                </div>
                <span className="font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums">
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
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Bills & Payments
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Manage recurring utility bills, rent, credit cards, and autopay preferences · Demonstration Data
        </p>
      </div>

      <Card className="p-5">
        <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
          {bills.map((bill) => {
            const isPaid = bill.status === 'paid';
            return (
              <div
                key={bill.id}
                className="flex flex-wrap items-center justify-between gap-4 py-4"
              >
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {bill.title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {bill.provider} · Due {bill.dueDate} ({bill.dueLabel})
                  </p>
                </div>

                <div className="flex items-center gap-5">
                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span>Autopay</span>
                    <Switch
                      checked={bill.autopay}
                      onCheckedChange={() => toggleBillAutopay(bill.id)}
                      aria-label={`Toggle autopay for ${bill.title}`}
                    />
                  </label>

                  <span className="w-24 text-right font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatINR(bill.amount)}
                  </span>

                  {isPaid ? (
                    <span className="inline-flex w-24 items-center justify-end gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      Paid
                    </span>
                  ) : (
                    <Button size="sm" onClick={() => markBillPaid(bill.id)}>
                      Mark Paid
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
