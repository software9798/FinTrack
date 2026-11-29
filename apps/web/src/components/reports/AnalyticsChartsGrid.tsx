import React from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  PieChart as PieChartIcon,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatBusinessCurrency } from '../../utils/businessCalculations';
import { formatINR } from '../../utils/financeCalculations';
import type { AnalyticsDashboardData } from '../../utils/financialReportBuilder';
import { Card } from '../ui/card';
import { Progress } from '../ui/progress';

interface AnalyticsChartsGridProps {
  data: AnalyticsDashboardData;
  theme: 'dark' | 'light';
}

function fmtMoney(val: number, currency: string, compact = false): string {
  if (currency === 'INR') return formatINR(val, { compact });
  return formatBusinessCurrency(val, currency as 'INR' | 'USD' | 'EUR' | 'GBP', { compact });
}

export function AnalyticsChartsGrid({ data, theme }: AnalyticsChartsGridProps) {
  const isPersonal = data.scope === 'personal';
  const axisColor = theme === 'dark' ? '#94A3C8' : '#64748B';
  const gridColor = theme === 'dark' ? 'rgba(139,92,246,0.14)' : 'rgba(148,163,184,0.22)';
  const tooltipStyle = {
    backgroundColor: theme === 'dark' ? '#0D122E' : '#FFFFFF',
    borderColor: theme === 'dark' ? 'rgba(139,92,246,0.35)' : '#E2E8F0',
    borderRadius: '10px',
    color: theme === 'dark' ? '#F8FAFC' : '#0F172A',
    fontSize: '12px',
  };

  const mg = data.monthlyGrowth;

  return (
    <div className="space-y-5">
      {/* Monthly Growth KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isPersonal ? 'Period Personal Income' : 'Period Business Revenue'}
          </p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {fmtMoney(mg.currentInflow, data.currency)}
          </p>
          <p
            className={`mt-1 inline-flex items-center gap-1 text-xs font-semibold ${
              mg.inflowGrowthPct >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {mg.inflowGrowthPct >= 0 ? (
              <ArrowUpRight className="h-3.5 w-3.5" />
            ) : (
              <ArrowDownRight className="h-3.5 w-3.5" />
            )}
            {mg.inflowGrowthPct >= 0 ? '+' : ''}
            {mg.inflowGrowthPct}% Monthly / Period Growth
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isPersonal ? 'Period Personal Expenses' : 'Period Operating Expenses'}
          </p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {fmtMoney(mg.currentOutflow, data.currency)}
          </p>
          <p
            className={`mt-1 inline-flex items-center gap-1 text-xs font-semibold ${
              mg.outflowChangePct <= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {mg.outflowChangePct >= 0 ? (
              <ArrowUpRight className="h-3.5 w-3.5" />
            ) : (
              <ArrowDownRight className="h-3.5 w-3.5" />
            )}
            {mg.outflowChangePct >= 0 ? '+' : ''}
            {mg.outflowChangePct}% vs Prior Period
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isPersonal ? 'Net Cash Flow / Savings' : 'Net Operating Profit'}
          </p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              mg.netFlow >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {fmtMoney(mg.netFlow, data.currency)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{data.periodLabel}</p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {isPersonal ? 'Savings Rate' : 'Operating Profit Margin'}
          </p>
          <p className="mt-1 font-mono text-xl font-bold text-violet-600 dark:text-cyan-400 tabular-nums">
            {mg.marginOrSavingsRatePct}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {isPersonal
              ? 'Strictly personal cash inflows & outflows'
              : `Scoped exclusively to ${data.workspaceName}`}
          </p>
        </Card>
      </div>

      {/* Row 1: Income/Revenue vs Expenses + Cash Flow Trends */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <BarChart3 className="h-4 w-4 text-violet-500 dark:text-cyan-400" />
                {isPersonal ? 'Income vs Expenses' : 'Revenue vs Expenses'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Monthly comparison with internal transfers strictly excluded
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.inflowVsOutflow}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => fmtMoney(v, data.currency, true)}
                />
                <Tooltip
                  formatter={(val: unknown) => fmtMoney(Number(val ?? 0), data.currency)}
                  contentStyle={tooltipStyle}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="inflow"
                  name={isPersonal ? 'Income' : 'Revenue'}
                  fill="#10B981"
                  radius={[6, 6, 0, 0]}
                  animationDuration={300}
                />
                <Bar
                  dataKey="outflow"
                  name="Expenses"
                  fill="#8B5CF6"
                  radius={[6, 6, 0, 0]}
                  animationDuration={300}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-4">
            <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <TrendingUp className="h-4 w-4 text-emerald-500 dark:text-cyan-400" />
              Cash Flow Trends
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Monthly net cash flow and cumulative liquidity movement
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.cashFlowTrends}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => fmtMoney(v, data.currency, true)}
                />
                <Tooltip
                  formatter={(val: unknown) => fmtMoney(Number(val ?? 0), data.currency)}
                  contentStyle={tooltipStyle}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Area
                  type="monotone"
                  dataKey="netFlow"
                  name="Net Monthly Flow"
                  stroke="#22D3EE"
                  fill="rgba(34,211,238,0.18)"
                  strokeWidth={2}
                  animationDuration={300}
                />
                <Area
                  type="monotone"
                  dataKey="cumulativeFlow"
                  name="Cumulative Flow"
                  stroke="#8B5CF6"
                  fill="rgba(139,92,246,0.12)"
                  strokeWidth={2}
                  animationDuration={300}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Row 2: Expense Breakdown + Category Comparisons */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Card className="p-5 xl:col-span-5">
          <div className="mb-4">
            <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <PieChartIcon className="h-4 w-4 text-violet-500 dark:text-cyan-400" />
              Expense Breakdown
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Share of total spending by category in active period
            </p>
          </div>

          {data.expenseBreakdown.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              No categorized expenses recorded in this period.
            </div>
          ) : (
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.expenseBreakdown}
                      dataKey="amount"
                      nameKey="category"
                      innerRadius={48}
                      outerRadius={78}
                      paddingAngle={2}
                      animationDuration={300}
                    >
                      {data.expenseBreakdown.map((slice) => (
                        <Cell key={slice.category} fill={slice.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: unknown) => fmtMoney(Number(val ?? 0), data.currency)}
                      contentStyle={tooltipStyle}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2.5">
                {data.expenseBreakdown.slice(0, 6).map((slice) => (
                  <div key={slice.category} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                        {slice.category}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                      {slice.percentage}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>

        <Card className="p-5 xl:col-span-7">
          <div className="mb-4">
            <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <BarChart3 className="h-4 w-4 text-violet-500 dark:text-cyan-400" />
              Category Comparisons (Current vs Prior Period)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Side-by-side category spend variance across consecutive periods
            </p>
          </div>
          {data.categoryComparisons.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              No category comparison data available for this date range.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.categoryComparisons}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis
                    dataKey="category"
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => fmtMoney(v, data.currency, true)}
                  />
                  <Tooltip
                    formatter={(val: unknown) => fmtMoney(Number(val ?? 0), data.currency)}
                    contentStyle={tooltipStyle}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    dataKey="currentAmount"
                    name="Current Period"
                    fill="#8B5CF6"
                    radius={[5, 5, 0, 0]}
                    animationDuration={300}
                  />
                  <Bar
                    dataKey="previousAmount"
                    name="Prior Period"
                    fill="#64748B"
                    radius={[5, 5, 0, 0]}
                    animationDuration={300}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Row 3: Personal Savings Progress OR Business Profit Trends */}
      {isPersonal ? (
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Target className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                Savings Progress &amp; Goal Attainment
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Active personal savings goals funded from your Personal workspace
              </p>
            </div>
          </div>
          {data.savingsProgress.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No personal savings goals created yet. Add a goal in Savings Goals to track progress here.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {data.savingsProgress.map((goal) => (
                <div
                  key={goal.id}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-white/[0.03]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {goal.title}
                    </span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {goal.progressPct}%
                    </span>
                  </div>
                  <Progress value={goal.progressPct} className="mt-2 h-2" />
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums">
                      {fmtMoney(goal.currentAmount, data.currency)} /{' '}
                      {fmtMoney(goal.targetAmount, data.currency)}
                    </span>
                    <span>Monthly: {fmtMoney(goal.monthlyContribution, data.currency)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : (
        <Card className="p-5">
          <div className="mb-4">
            <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <TrendingUp className="h-4 w-4 text-emerald-500 dark:text-cyan-400" />
              Business Profit Trends &amp; Margin Trajectory
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Monthly operating revenue, net profit, and profit margin % for {data.workspaceName}
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data.businessProfitTrends}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => fmtMoney(v, data.currency, true)}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => `${v}%`}
                />
                <Tooltip
                  formatter={(val: unknown, name: unknown) =>
                    String(name).includes('%')
                      ? `${Number(val ?? 0).toFixed(1)}%`
                      : fmtMoney(Number(val ?? 0), data.currency)
                  }
                  contentStyle={tooltipStyle}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  yAxisId="left"
                  dataKey="netProfit"
                  name="Net Profit"
                  fill="#10B981"
                  radius={[6, 6, 0, 0]}
                  animationDuration={300}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="marginPct"
                  name="Profit Margin %"
                  stroke="#22D3EE"
                  strokeWidth={2.5}
                  dot={{ r: 4 }}
                  animationDuration={300}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}
    </div>
  );
}
