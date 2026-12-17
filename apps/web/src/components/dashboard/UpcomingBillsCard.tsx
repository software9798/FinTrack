import React, { useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Home,
  Plus,
  Receipt,
  Repeat,
  Shield,
  Wifi,
  Zap,
} from 'lucide-react';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { BillReminder } from '../../types/finance';
import { formatINR } from '../../utils/financeCalculations';
import { Button } from '../ui/button';
import { Card } from '../ui/card';

const BILL_ICONS: Record<
  BillReminder['category'],
  React.ComponentType<{ className?: string }>
> = {
  Electricity: Zap,
  Internet: Wifi,
  Rent: Home,
  'Credit Card': CreditCard,
  Insurance: Shield,
  Subscription: Repeat,
  Other: Receipt,
};

export function UpcomingBillsCard() {
  const { bills, markBillPaid, navigate } = useFinanceStore();
  const [payingBillId, setPayingBillId] = useState<string | null>(null);

  const handleMarkPaid = async (billId: string) => {
    if (payingBillId) return;
    setPayingBillId(billId);
    try {
      await markBillPaid(billId);
    } finally {
      setPayingBillId(null);
    }
  };

  const totalPending = bills
    .filter((b) => b.status !== 'paid')
    .reduce((sum, b) => sum + b.amount, 0);

  const sortedBills = [...bills]
    .sort((a, b) => {
      if (a.status === 'paid' && b.status !== 'paid') return 1;
      if (a.status !== 'paid' && b.status === 'paid') return -1;
      return a.dueDate.localeCompare(b.dueDate);
    })
    .slice(0, 5);

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-violet-500 dark:text-violet-300" />
          <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
            Upcoming Bills & Reminders
          </h2>
        </div>
        <button
          type="button"
          onClick={() => navigate('/bills')}
          className="inline-flex items-center gap-1 text-xs font-medium text-violet-600 hover:text-violet-700 dark:text-violet-300 dark:hover:text-white whitespace-nowrap cursor-pointer"
        >
          Manage
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Pending Summary Line */}
      <div className="mb-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>Remaining scheduled payments</span>
        <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
          {formatINR(totalPending)}
        </span>
      </div>

      {/* Empty State or Bills List */}
      {sortedBills.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 p-6 text-center dark:border-violet-400/20">
          <CalendarClock className="h-7 w-7 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
            No upcoming personal bills
          </p>
          <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
            Schedule rent, utility, or card bills to track due dates and record payments on time.
          </p>
          <Button size="sm" className="mt-4" onClick={() => navigate('/bills')}>
            <Plus className="h-3.5 w-3.5" />
            Add Bill
          </Button>
        </div>
      ) : (
        <ul className="space-y-2">
          {sortedBills.map((bill) => {
            const Icon = BILL_ICONS[bill.category] ?? Receipt;
            const isPaid = bill.status === 'paid';
            const isOverdue = bill.status === 'overdue';
            const isDueSoon = bill.status === 'due_soon';

            return (
              <li
                key={bill.id}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
                  isPaid
                    ? 'border-emerald-500/20 bg-emerald-50/40 opacity-75 dark:border-emerald-400/20 dark:bg-emerald-500/[0.06]'
                    : isOverdue
                      ? 'border-rose-400/40 bg-rose-50/50 dark:border-rose-500/35 dark:bg-rose-500/[0.08]'
                      : 'border-slate-200/80 bg-slate-50/70 hover:border-violet-400/40 dark:border-violet-400/18 dark:bg-[#141A3B]/65 dark:hover:border-violet-400/40'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      isPaid
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : isOverdue
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          : isDueSoon
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            : 'bg-violet-500/15 text-violet-600 dark:text-violet-300'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                      {bill.title}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {bill.provider} ·{' '}
                      <span
                        className={
                          isPaid
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : isOverdue
                              ? 'text-rose-600 dark:text-rose-400 font-medium'
                              : isDueSoon
                                ? 'text-amber-600 dark:text-amber-400 font-medium'
                                : ''
                        }
                      >
                        {bill.dueLabel}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <span className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatINR(bill.amount)}
                  </span>
                  {isPaid ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Paid
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={payingBillId === bill.id}
                      onClick={() => void handleMarkPaid(bill.id)}
                      aria-label={`Mark ${bill.title} as paid`}
                      className="rounded-lg border border-violet-300/70 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 transition-colors hover:bg-violet-600 hover:text-white disabled:opacity-60 dark:border-violet-400/30 dark:bg-violet-500/20 dark:text-violet-100 dark:hover:bg-violet-500 cursor-pointer"
                    >
                      {payingBillId === bill.id ? 'Paying...' : 'Mark Paid'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
