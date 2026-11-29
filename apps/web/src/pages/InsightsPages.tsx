import React from 'react';
import {
  AlertTriangle,
  HeartPulse,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FinancialHealthCard } from '../components/dashboard/FinancialHealthCard';
import { IncomeExpenseChartCard } from '../components/dashboard/IncomeExpenseChartCard';
import { Card } from '../components/ui/card';
import { Progress } from '../components/ui/progress';
import { useFinanceStore } from '../hooks/useFinanceStore';
import { formatINR } from '../utils/financeCalculations';
import { PersonalReportsSuitePage } from './reports/PersonalReportsSuitePage';

const FORECAST_DATA = [
  { month: 'Mar 2025', projectedIncome: 138000, projectedSpend: 83000 },
  { month: 'Apr 2025', projectedIncome: 141000, projectedSpend: 81500 },
  { month: 'May 2025', projectedIncome: 142500, projectedSpend: 86000 },
  { month: 'Jun 2025', projectedIncome: 146000, projectedSpend: 84000 },
];

export function CashFlowForecastPage() {
  const { theme } = useFinanceStore();
  const axisText = theme === 'dark' ? '#94A3C8' : '#64748B';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          Cash Flow Forecast
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          4-month forward projection based on recurring salary, bills, and average spend · Demonstration Data
        </p>
      </div>

      <Card className="p-5">
        <div className="mb-4 flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-violet-500 dark:text-cyan-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Projected Monthly Inflow vs Outflow
          </h2>
        </div>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={FORECAST_DATA}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,200,0.16)" vertical={false} />
              <XAxis dataKey="month" tick={{ fill: axisText, fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis
                tick={{ fill: axisText, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v: number) => formatINR(v, { compact: true })}
              />
              <Tooltip
                formatter={(val: unknown) => formatINR(Number(val ?? 0))}
                contentStyle={{
                  backgroundColor: '#0D122E',
                  borderColor: 'rgba(139,92,246,0.35)',
                  borderRadius: '12px',
                  color: '#fff',
                  fontSize: '12px',
                }}
              />
              <Bar dataKey="projectedIncome" name="Projected Inflow" fill="#10B981" radius={[8, 8, 0, 0]} />
              <Bar dataKey="projectedSpend" name="Projected Spend" fill="#8B5CF6" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <IncomeExpenseChartCard />
    </div>
  );
}

export function AnomalyDetectionPage() {
  const { budgets, bills } = useFinanceStore();
  const overBudgets = budgets.filter((b) => b.spent > b.monthlyLimit);
  const dueSoonBills = bills.filter((b) => b.status === 'due_soon');

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          Anomaly Detection
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Automated monitoring for unusual spending spikes, duplicate bills, and cap breaches · Demonstration Data
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {overBudgets.map((b) => (
          <Card key={b.id} className="p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-500">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {b.category} Spend Spike Detected
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Current spending ({formatINR(b.spent)}) exceeded your {formatINR(b.monthlyLimit)} cap and is{' '}
                  {formatINR(b.spent - b.previousMonthSpent)} above last month.
                </p>
              </div>
            </div>
          </Card>
        ))}

        {dueSoonBills.map((bill) => (
          <Card key={bill.id} className="p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Upcoming High-Priority Bill: {bill.title}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {bill.provider} payment of {formatINR(bill.amount)} is {bill.dueLabel.toLowerCase()}.
                  {bill.autopay ? ' Autopay is active.' : ' Manual settlement required.'}
                </p>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function FinancialHealthPage() {
  const { financialHealth } = useFinanceStore();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          Financial Health Deep Dive
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Score breakdown across savings rate, debt leverage, emergency liquidity, and budget discipline · Demonstration Data
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <FinancialHealthCard />
        </div>
        <Card className="p-5 lg:col-span-7">
          <h2 className="mb-4 inline-flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
            <HeartPulse className="h-4 w-4 text-violet-500 dark:text-cyan-400" />
            Pillar Breakdown & Recommendations
          </h2>
          <div className="space-y-4">
            {financialHealth.indicators.map((ind) => (
              <div key={ind.label}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {ind.label}
                  </span>
                  <span className="font-mono font-bold text-violet-600 dark:text-cyan-400 tabular-nums">
                    {ind.score} / 100 · {ind.status}
                  </span>
                </div>
                <Progress value={ind.score} className="h-2" />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {ind.detail}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-5 border-t border-slate-200/70 pt-4 dark:border-white/10">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Actionable Spending Recommendations
            </h3>
            <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-200">
              {financialHealth.recommendations.map((rec, i) => (
                <li key={i} className="rounded-xl bg-slate-50 p-3 dark:bg-white/[0.04]">
                  {rec}
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function FinancialReportsPage() {
  return <PersonalReportsSuitePage defaultTab="reports" />;
}

