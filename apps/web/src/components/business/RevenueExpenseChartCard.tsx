import React, { useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { BusinessChartRange } from '../../types/business';
import { buildBusinessRevenueExpenseSeries } from '../../utils/businessCalculations';
import { formatINR } from '../../utils/financeCalculations';
import { Card } from '../ui/card';

const RANGES: BusinessChartRange[] = ['6M', '1Y', '2Y'];

export function RevenueExpenseChartCard() {
  const { activeBusiness, theme } = useFinanceStore();
  const [range, setRange] = useState<BusinessChartRange>('6M');

  const data = useMemo(
    () => buildBusinessRevenueExpenseSeries(activeBusiness, range),
    [activeBusiness, range]
  );

  const gridColor =
    theme === 'dark' ? 'rgba(148, 163, 200, 0.14)' : 'rgba(100, 116, 139, 0.15)';
  const axisText = theme === 'dark' ? '#94A3C8' : '#64748B';

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-violet-500 dark:text-violet-300" />
          <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
            Revenue vs Expenses
          </h2>
        </div>

        <div
          role="tablist"
          aria-label="Revenue vs Expenses range"
          className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-[#141A3F]"
        >
          {RANGES.map((r) => {
            const active = range === r;
            return (
              <button
                key={r}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setRange(r)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {r}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-2 flex items-center gap-5 text-xs text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-purple-500" aria-hidden="true" />
          Revenue
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" aria-hidden="true" />
          Expenses
        </span>
      </div>

      <div className="h-56 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
            <defs>
              <linearGradient id="bizRevGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#A855F7" stopOpacity={0.3} />
                <stop offset="100%" stopColor="#A855F7" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="bizExpGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#22D3EE" stopOpacity={0.28} />
                <stop offset="100%" stopColor="#22D3EE" stopOpacity={0} />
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
                if (!active || !payload?.length) return null;
                const rev = Number(payload.find((p) => p.dataKey === 'revenue')?.value ?? 0);
                const exp = Number(payload.find((p) => p.dataKey === 'expenses')?.value ?? 0);
                return (
                  <div className="rounded-xl border border-violet-400/35 bg-[#0D122E]/95 px-3.5 py-2.5 text-xs text-white shadow-xl backdrop-blur-md">
                    <p className="mb-1.5 font-semibold text-violet-200">{label}</p>
                    <p className="flex items-center justify-between gap-4">
                      <span className="text-purple-300">Revenue</span>
                      <span className="font-mono font-semibold tabular-nums">{formatINR(rev)}</span>
                    </p>
                    <p className="mt-0.5 flex items-center justify-between gap-4">
                      <span className="text-cyan-300">Expenses</span>
                      <span className="font-mono font-semibold tabular-nums">{formatINR(exp)}</span>
                    </p>
                  </div>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="revenue"
              stroke="#A855F7"
              strokeWidth={2.6}
              fill="url(#bizRevGrad)"
              dot={{ r: 4, fill: '#A855F7', stroke: '#0D122E', strokeWidth: 2 }}
              activeDot={{ r: 6, fill: '#C084FC', stroke: '#fff', strokeWidth: 2 }}
            />
            <Area
              type="monotone"
              dataKey="expenses"
              stroke="#22D3EE"
              strokeWidth={2.6}
              fill="url(#bizExpGrad)"
              dot={{ r: 4, fill: '#22D3EE', stroke: '#0D122E', strokeWidth: 2 }}
              activeDot={{ r: 6, fill: '#67E8F9', stroke: '#fff', strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
