import React, { useMemo, useState } from 'react';
import { BarChart3, Plus } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { TimeframeFilter } from '../../types/finance';
import {
  buildIncomeExpenseSeries,
  formatINR,
  roundMoney,
} from '../../utils/financeCalculations';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

const FILTER_OPTIONS: { value: TimeframeFilter; label: string }[] = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
];

export function IncomeExpenseChartCard() {
  const { transactions, theme, setAddTxOpen } = useFinanceStore();
  const [timeframe, setTimeframe] = useState<TimeframeFilter>('monthly');

  const series = useMemo(
    () => buildIncomeExpenseSeries(transactions, timeframe),
    [transactions, timeframe]
  );

  const summary = useMemo(() => {
    const income = roundMoney(series.reduce((sum, point) => sum + point.income, 0));
    const expenses = roundMoney(series.reduce((sum, point) => sum + point.expenses, 0));
    return {
      income,
      expenses,
      savings: roundMoney(income - expenses),
    };
  }, [series]);

  const gridColor =
    theme === 'dark' ? 'rgba(148, 163, 200, 0.14)' : 'rgba(100, 116, 139, 0.15)';
  const axisText = theme === 'dark' ? '#94A3C8' : '#64748B';

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      {/* Header + Segmented Timeframe Filter */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-violet-500 dark:text-violet-300" />
          <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
            Income vs Expenses
          </h2>
        </div>

        <div
          role="tablist"
          aria-label="Income vs Expenses timeframe filter"
          className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-[#141A3F]"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = timeframe === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTimeframe(opt.value)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Legend & Period Totals */}
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" aria-hidden="true" />
          Income:{' '}
          <strong className="font-mono text-slate-900 dark:text-white tabular-nums">
            {formatINR(summary.income)}
          </strong>
        </span>
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="h-2.5 w-2.5 rounded-full bg-purple-500" aria-hidden="true" />
          Expenses:{' '}
          <strong className="font-mono text-slate-900 dark:text-white tabular-nums">
            {formatINR(summary.expenses)}
          </strong>
        </span>
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          Net Saved:{' '}
          <strong className="font-mono text-emerald-600 dark:text-cyan-400 tabular-nums">
            {formatINR(summary.savings, { showSign: true })}
          </strong>
        </span>
      </div>

      {/* Chart or Empty State */}
      {series.length === 0 ? (
        <div className="flex h-60 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 p-6 text-center dark:border-violet-400/20">
          <BarChart3 className="h-7 w-7 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
            No cash flow data yet
          </p>
          <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
            Add income or expense transactions to chart your real personal cash flow over time.
          </p>
          <Button size="sm" className="mt-4" onClick={() => setAddTxOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add Transaction
          </Button>
        </div>
      ) : series.length === 1 ? (
        <div className="h-60 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 10, right: 10, left: -12, bottom: 0 }} barGap={18}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: axisText, fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                dy={6}
              />
              <YAxis
                tick={{ fill: axisText, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v: number) => formatINR(v, { compact: true })}
              />
              <Tooltip
                cursor={{ fill: theme === 'dark' ? 'rgba(139, 92, 246, 0.08)' : 'rgba(139, 92, 246, 0.06)' }}
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const inc = Number(payload.find((p) => p.dataKey === 'income')?.value ?? 0);
                  const exp = Number(payload.find((p) => p.dataKey === 'expenses')?.value ?? 0);
                  return (
                    <div className="rounded-xl border border-violet-400/35 bg-[#0D122E]/95 px-3.5 py-2.5 text-xs text-white shadow-xl backdrop-blur-md">
                      <p className="mb-1.5 font-semibold text-violet-200">{label}</p>
                      <p className="flex items-center justify-between gap-4">
                        <span className="text-emerald-400">Income</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {formatINR(inc)}
                        </span>
                      </p>
                      <p className="mt-0.5 flex items-center justify-between gap-4">
                        <span className="text-purple-300">Expenses</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {formatINR(exp)}
                        </span>
                      </p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="income" name="Income" fill="#10B981" radius={[8, 8, 0, 0]} maxBarSize={56} />
              <Bar dataKey="expenses" name="Expenses" fill="#A855F7" radius={[8, 8, 0, 0]} maxBarSize={56} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="h-60 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10B981" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="#10B981" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#A855F7" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="#A855F7" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: axisText, fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                dy={6}
              />
              <YAxis
                tick={{ fill: axisText, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v: number) => formatINR(v, { compact: true })}
              />
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const inc = Number(payload.find((p) => p.dataKey === 'income')?.value ?? 0);
                  const exp = Number(payload.find((p) => p.dataKey === 'expenses')?.value ?? 0);
                  return (
                    <div className="rounded-xl border border-violet-400/35 bg-[#0D122E]/95 px-3.5 py-2.5 text-xs text-white shadow-xl backdrop-blur-md">
                      <p className="mb-1.5 font-semibold text-violet-200">{label}</p>
                      <p className="flex items-center justify-between gap-4">
                        <span className="text-emerald-400">Income</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {formatINR(inc)}
                        </span>
                      </p>
                      <p className="mt-0.5 flex items-center justify-between gap-4">
                        <span className="text-purple-300">Expenses</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {formatINR(exp)}
                        </span>
                      </p>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="income"
                name="Income"
                stroke="#10B981"
                strokeWidth={2.6}
                fill="url(#incomeGrad)"
                dot={{ r: 4, fill: '#10B981', stroke: '#0D122E', strokeWidth: 2 }}
                activeDot={{ r: 6, fill: '#34D399', stroke: '#ffffff', strokeWidth: 2 }}
              />
              <Area
                type="monotone"
                dataKey="expenses"
                name="Expenses"
                stroke="#A855F7"
                strokeWidth={2.6}
                fill="url(#expenseGrad)"
                dot={{ r: 4, fill: '#A855F7', stroke: '#0D122E', strokeWidth: 2 }}
                activeDot={{ r: 6, fill: '#C084FC', stroke: '#ffffff', strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}
