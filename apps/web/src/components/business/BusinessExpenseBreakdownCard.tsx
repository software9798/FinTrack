import React, { useState } from 'react';
import { Briefcase } from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { formatINR } from '../../utils/financeCalculations';
import { Card } from '../ui/card';

export function BusinessExpenseBreakdownCard() {
  const { businessExpenseSlices, businessTotalExpenses } = useFinanceStore();
  const [hovered, setHovered] = useState<string | null>(null);

  const activeSlice = businessExpenseSlices.find((s) => s.category === hovered);

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Briefcase className="h-4 w-4 text-violet-500 dark:text-violet-300" />
          <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
            Expense Breakdown
          </h2>
        </div>
      </div>

      <div className="flex flex-col items-center gap-3.5 sm:flex-row">
        <div className="relative h-32 w-32 shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={businessExpenseSlices}
                dataKey="amount"
                nameKey="category"
                innerRadius={40}
                outerRadius={58}
                paddingAngle={3}
                stroke="none"
                onMouseEnter={(_, idx) =>
                  setHovered(businessExpenseSlices[idx]?.category ?? null)
                }
                onMouseLeave={() => setHovered(null)}
              >
                {businessExpenseSlices.map((entry) => (
                  <Cell
                    key={entry.category}
                    fill={entry.color}
                    opacity={hovered && hovered !== entry.category ? 0.45 : 1}
                  />
                ))}
              </Pie>
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const item = payload[0].payload as (typeof businessExpenseSlices)[number];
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
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-1.5 text-center">
            <span className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
              {formatINR(activeSlice ? activeSlice.amount : businessTotalExpenses)}
            </span>
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              {activeSlice ? activeSlice.category : 'Total'}
            </span>
          </div>
        </div>

        <ul className="w-full min-w-0 flex-1 space-y-2">
          {businessExpenseSlices.map((slice) => (
            <li
              key={slice.category}
              onMouseEnter={() => setHovered(slice.category)}
              onMouseLeave={() => setHovered(null)}
              className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-xs transition-colors ${
                hovered === slice.category ? 'bg-slate-100 dark:bg-white/[0.06]' : ''
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                  {slice.category}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2 font-mono tabular-nums">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {formatINR(slice.amount, { compact: true })}
                </span>
                <span className="w-8 text-right font-semibold text-slate-900 dark:text-white">
                  {slice.percentage}%
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
