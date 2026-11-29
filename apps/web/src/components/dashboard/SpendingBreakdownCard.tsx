import React, { useState } from 'react';
import { ArrowRight, PieChart as PieChartIcon } from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { formatINR } from '../../utils/financeCalculations';
import { Card } from '../ui/card';

export function SpendingBreakdownCard() {
  const { spendingSlices, totalPersonalExpenses, navigate } = useFinanceStore();
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);

  const activeSlice = spendingSlices.find((s) => s.category === hoveredCategory);

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PieChartIcon className="h-4 w-4 text-violet-500 dark:text-violet-300" />
          <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
            Spending Breakdown
          </h2>
        </div>
        <button
          type="button"
          onClick={() => navigate('/budgets')}
          className="inline-flex items-center gap-1 text-xs font-medium text-violet-600 hover:text-violet-700 dark:text-violet-300 dark:hover:text-white whitespace-nowrap cursor-pointer"
        >
          Budgets
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Empty State or Donut + Category List */}
      {spendingSlices.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 p-6 text-center dark:border-violet-400/20">
          <PieChartIcon className="h-7 w-7 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
            No expenses recorded yet
          </p>
          <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
            Category percentages and totals will appear automatically once you add personal expenses.
          </p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4 sm:flex-row">
          <div className="relative h-40 w-40 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={spendingSlices}
                  dataKey="amount"
                  nameKey="category"
                  innerRadius={48}
                  outerRadius={68}
                  paddingAngle={3}
                  stroke="none"
                  onMouseEnter={(_, idx) =>
                    setHoveredCategory(spendingSlices[idx]?.category ?? null)
                  }
                  onMouseLeave={() => setHoveredCategory(null)}
                >
                  {spendingSlices.map((entry) => (
                    <Cell
                      key={entry.category}
                      fill={entry.color}
                      opacity={
                        hoveredCategory && hoveredCategory !== entry.category ? 0.45 : 1
                      }
                    />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const item = payload[0].payload as (typeof spendingSlices)[number];
                    return (
                      <div className="rounded-xl border border-violet-400/35 bg-[#0D122E]/95 px-3 py-2 text-xs text-white shadow-xl">
                        <p className="font-semibold">{item.category}</p>
                        <p className="font-mono text-violet-200 tabular-nums">
                          {formatINR(item.amount)} ({item.percentage}%)
                        </p>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate max-w-full">
                {activeSlice ? activeSlice.category : 'Total Spend'}
              </span>
              <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                {formatINR(activeSlice ? activeSlice.amount : totalPersonalExpenses)}
              </span>
            </div>
          </div>

          {/* Category List */}
          <ul className="w-full min-w-0 flex-1 space-y-2">
            {spendingSlices.map((slice) => (
              <li
                key={slice.category}
                onMouseEnter={() => setHoveredCategory(slice.category)}
                onMouseLeave={() => setHoveredCategory(null)}
                className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition-colors ${
                  hoveredCategory === slice.category
                    ? 'bg-slate-100 dark:bg-white/[0.06]'
                    : ''
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: slice.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                    {slice.category}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2.5 font-mono tabular-nums">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {formatINR(slice.amount)}
                  </span>
                  <span className="w-8 text-right text-slate-500 dark:text-slate-400">
                    {slice.percentage}%
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
