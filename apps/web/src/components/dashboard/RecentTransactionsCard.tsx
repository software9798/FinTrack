import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Plus,
  ReceiptText,
} from 'lucide-react';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { formatINR } from '../../utils/financeCalculations';
import { Card } from '../ui/card';

function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
}

export function RecentTransactionsCard() {
  const { transactions, navigate, setAddTxOpen } = useFinanceStore();
  const [filterType, setFilterType] = useState<'all' | 'income' | 'expense'>('all');

  const rows = useMemo(() => {
    return transactions
      .filter((t) => t.workspace === 'personal' && t.status !== 'archived')
      .filter((t) => (filterType === 'all' ? true : t.type === filterType))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 6);
  }, [transactions, filterType]);

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ReceiptText className="h-4 w-4 text-violet-500 dark:text-violet-300" />
          <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
            Recent Transactions
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-[#141A3F]">
            {(['all', 'income', 'expense'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterType(t)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors cursor-pointer ${
                  filterType === t
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAddTxOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>

          <button
            type="button"
            onClick={() => navigate('/transactions')}
            className="hidden sm:inline-flex items-center gap-1 text-xs font-medium text-violet-600 hover:text-violet-700 dark:text-violet-300 dark:hover:text-white whitespace-nowrap cursor-pointer"
          >
            View All
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[500px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-400">
              <th className="pb-2.5 font-medium">Date</th>
              <th className="pb-2.5 font-medium">Description</th>
              <th className="pb-2.5 font-medium">Category</th>
              <th className="pb-2.5 text-right font-medium">Amount</th>
              <th className="pb-2.5 text-right font-medium">Type</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {rows.map((tx) => {
              const isIncome = tx.type === 'income';
              return (
                <tr
                  key={tx.id}
                  className="transition-colors hover:bg-slate-50/90 dark:hover:bg-white/[0.03]"
                >
                  <td className="py-2.5 pr-3 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                    {formatShortDate(tx.date)}
                  </td>
                  <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-slate-100">
                    <div className="flex items-center gap-2">
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                          isIncome
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {isIncome ? (
                          <ArrowDownLeft className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <span className="truncate max-w-[175px]">{tx.description}</span>
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 text-violet-700 dark:text-violet-300 whitespace-nowrap">
                    {tx.category}
                  </td>
                  <td
                    className={`py-2.5 pr-3 text-right font-mono font-semibold whitespace-nowrap tabular-nums ${
                      isIncome
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatINR(isIncome ? tx.amount : -tx.amount, { showSign: true })}
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap">
                    <span
                      className={`font-semibold capitalize ${
                        isIncome
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {tx.type}
                    </span>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="py-10 text-center text-slate-500 dark:text-slate-400"
                >
                  No personal transactions yet. Click <strong>Add</strong> to record income or expenses.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
