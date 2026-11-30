import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Info,
  Loader2,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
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
import {
  aiApiClient,
  type AiWorkspaceScope,
  type CashFlowForecastResponse,
} from '../../services/aiApiClient';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { formatAiMoney, useWorkspaceAiContext } from './useWorkspaceAiContext';

export function CashFlowForecastWorkspace({ scope }: { scope: AiWorkspaceScope }) {
  const { theme } = useFinanceStore();
  const { context, workspaceKey, currency, workspaceName } = useWorkspaceAiContext(scope);
  const [horizonMonths, setHorizonMonths] = useState<3 | 6 | 12>(6);
  const [forecast, setForecast] = useState<CashFlowForecastResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const axisText = theme === 'dark' ? '#94A3C8' : '#64748B';
  const gridStroke = theme === 'dark' ? 'rgba(139,92,246,0.16)' : 'rgba(148,163,184,0.22)';

  const fetchForecast = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await aiApiClient.getForecast({ horizonMonths, context });
      setForecast(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to compute cash flow forecast.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchForecast();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceKey, horizonMonths, context.transactions.length]);

  const inflowLabel = scope === 'personal' ? 'Expected Income' : 'Expected Revenue';

  return (
    <div className="space-y-5">
      {/* Header & Horizon Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
            <Info className="h-3.5 w-3.5" />
            Statistical Estimate · {forecast?.confidenceLevelPct ?? 80}% Confidence Band
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            {workspaceName} ({currency})
          </span>
        </div>

        <div className="flex items-center gap-2">
          {([3, 6, 12] as const).map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => setHorizonMonths(h)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                horizonMonths === h
                  ? 'bg-violet-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-violet-400/25 dark:bg-[#111738] dark:text-slate-200'
              }`}
            >
              {h} Months
            </button>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => void fetchForecast()}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Recalculate
          </Button>
        </div>
      </div>

      {/* Explicit Estimate & Uncertainty Disclaimer */}
      <Card className="border-amber-400/40 bg-amber-500/[0.06] p-4">
        <div className="flex items-start gap-2.5 text-xs">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p className="leading-relaxed text-slate-700 dark:text-slate-200">
            <strong>Forecast Estimate Disclaimer:</strong>{' '}
            {forecast?.disclaimer ??
              'Projected cash flows and balances are statistical estimates computed from historical authorized workspace records and scheduled obligations. Actual future cash balances will vary.'}
          </p>
        </div>
      </Card>

      {error && (
        <Card className="border-rose-400/40 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </Card>
      )}

      {loading && !forecast ? (
        <Card className="flex h-64 items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-violet-500" />
          Computing {horizonMonths}-month statistical cash flow forecast...
        </Card>
      ) : (
        forecast && (
          <>
            {/* KPI Summary Row */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {inflowLabel} ({horizonMonths}M Est.)
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatAiMoney(forecast.totalExpectedIncome, currency)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">Damped historical trend</p>
              </Card>

              <Card className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Expected Expenses ({horizonMonths}M Est.)
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                  {formatAiMoney(forecast.totalExpectedExpenses, currency)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Includes scheduled payment pressure
                </p>
              </Card>

              <Card className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Estimated Ending Balance
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-violet-600 dark:text-cyan-300 tabular-nums">
                  {formatAiMoney(forecast.endingEstimatedCashBalance, currency)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  From {formatAiMoney(forecast.startingCashBalance, currency)} today (±
                  {forecast.uncertaintyMarginPct}%)
                </p>
              </Card>

              <Card className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Upcoming Payment Pressure
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-amber-600 dark:text-amber-300 tabular-nums">
                  {formatAiMoney(forecast.upcomingPaymentPressureTotal, currency)}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {forecast.shortageMonths.length > 0
                    ? `Shortage risk in: ${forecast.shortageMonths.join(', ')}`
                    : 'No projected cash shortages'}
                </p>
              </Card>
            </div>

            {forecast.shortageMonths.length > 0 && (
              <Card className="border-rose-500/40 bg-rose-500/10 p-4">
                <div className="flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
                  <TrendingDown className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  <div>
                    <p className="font-semibold">
                      Potential Cash Shortage Detected ({forecast.shortageMonths.join(', ')})
                    </p>
                    <p className="mt-0.5">
                      Under the lower 80% confidence scenario, estimated cash reserves may dip below
                      zero. Review upcoming obligations and discretionary expenses proactively.
                    </p>
                  </div>
                </div>
              </Card>
            )}

            {/* Dual Forecast Charts */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Card className="p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-violet-500 dark:text-cyan-400" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Estimated Cash Balance &amp; Uncertainty Band
                    </h3>
                  </div>
                  <span className="text-[11px] text-slate-500">80% Confidence Range</span>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={forecast.series}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: axisText, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: axisText, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v: number) => formatAiMoney(v, currency, true)}
                      />
                      <Tooltip
                        formatter={(val: unknown) => formatAiMoney(Number(val ?? 0), currency)}
                        contentStyle={{
                          backgroundColor: '#0D122E',
                          borderColor: 'rgba(139,92,246,0.35)',
                          borderRadius: '12px',
                          color: '#fff',
                          fontSize: '12px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="upperBoundBalance"
                        name="Upper Estimate"
                        stroke="#22D3EE"
                        strokeDasharray="4 4"
                        fill="rgba(34,211,238,0.10)"
                        strokeWidth={1.5}
                      />
                      <Area
                        type="monotone"
                        dataKey="estimatedCashBalance"
                        name="Estimated Cash Balance"
                        stroke="#8B5CF6"
                        fill="rgba(139,92,246,0.22)"
                        strokeWidth={2.5}
                      />
                      <Area
                        type="monotone"
                        dataKey="lowerBoundBalance"
                        name="Lower Estimate"
                        stroke="#F59E0B"
                        strokeDasharray="4 4"
                        fill="rgba(245,158,11,0.06)"
                        strokeWidth={1.5}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              <Card className="p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 text-emerald-500" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {inflowLabel} vs Expected Expenses
                    </h3>
                  </div>
                  <span className="text-[11px] text-slate-500">Monthly Estimates</span>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={forecast.series}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: axisText, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: axisText, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v: number) => formatAiMoney(v, currency, true)}
                      />
                      <Tooltip
                        formatter={(val: unknown) => formatAiMoney(Number(val ?? 0), currency)}
                        contentStyle={{
                          backgroundColor: '#0D122E',
                          borderColor: 'rgba(139,92,246,0.35)',
                          borderRadius: '12px',
                          color: '#fff',
                          fontSize: '12px',
                        }}
                      />
                      <Bar
                        dataKey="expectedIncome"
                        name={inflowLabel}
                        fill="#10B981"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar
                        dataKey="expectedExpenses"
                        name="Expected Expenses"
                        fill="#8B5CF6"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </div>

            {/* Monthly Schedule & Assumptions */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <Card className="overflow-x-auto p-5 lg:col-span-7">
                <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                  Monthly Forecast Table (Estimates)
                </h3>
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-400">
                      <th className="py-2 pr-3 font-medium">Month</th>
                      <th className="py-2 pr-3 text-right font-medium">{inflowLabel}</th>
                      <th className="py-2 pr-3 text-right font-medium">Expected Expenses</th>
                      <th className="py-2 pr-3 text-right font-medium">Payment Pressure</th>
                      <th className="py-2 text-right font-medium">Est. Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {forecast.series.map((row) => (
                      <tr key={row.monthKey}>
                        <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                          {row.label}
                          {row.shortageRisk && (
                            <span className="ml-1.5 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-300">
                              Risk
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {formatAiMoney(row.expectedIncome, currency)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                          {formatAiMoney(row.expectedExpenses, currency)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-amber-600 dark:text-amber-300 tabular-nums">
                          {formatAiMoney(row.upcomingPaymentPressure, currency)}
                        </td>
                        <td className="py-2.5 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                          {formatAiMoney(row.estimatedCashBalance, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>

              <Card className="p-5 lg:col-span-5">
                <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                  Model Assumptions &amp; Uncertainty
                </h3>
                <p className="mb-3 text-[11px] font-medium text-violet-600 dark:text-cyan-300">
                  Method: {forecast.modelName}
                </p>
                <ul className="space-y-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {forecast.assumptions.map((item, idx) => (
                    <li
                      key={idx}
                      className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.03]"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </>
        )
      )}
    </div>
  );
}
