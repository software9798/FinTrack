import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  FileText,
  Plus,
  Receipt,
  Target,
} from 'lucide-react';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { formatINR } from '../../utils/financeCalculations';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Progress } from '../ui/progress';

/**
 * Card 8: Pending Invoices (strictly activeBusiness.invoices)
 */
export function PendingInvoicesCard() {
  const { activeBusiness, setRecordingPaymentInvoiceId, setAddInvoiceOpen, navigate } =
    useFinanceStore();

  const openInvoices = useMemo(
    () => activeBusiness.invoices.filter((i) => i.status !== 'paid'),
    [activeBusiness.invoices]
  );

  const openTotal = useMemo(
    () => openInvoices.reduce((sum, inv) => sum + inv.balanceDue, 0),
    [openInvoices]
  );

  const displayList = activeBusiness.invoices.slice(0, 4);

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-cyan-400">
              <FileText className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Pending Invoices
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Receivables outstanding:{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                  {formatINR(openTotal)}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAddInvoiceOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              New Invoice
            </Button>
            <button
              type="button"
              onClick={() => navigate('/business/invoices')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-violet-600 hover:text-violet-500 dark:text-violet-300 cursor-pointer"
            >
              View All
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="mt-4 space-y-2.5">
          {displayList.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500 dark:border-violet-400/20 dark:text-slate-400">
              No invoices issued for {activeBusiness.name} yet.
            </div>
          ) : (
            displayList.map((inv) => {
              const statusColor =
                inv.status === 'paid'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : inv.status === 'overdue'
                    ? 'text-rose-600 dark:text-rose-400'
                    : inv.status === 'partially_paid'
                      ? 'text-amber-600 dark:text-amber-300'
                      : 'text-sky-600 dark:text-cyan-400';

              const statusLabel =
                inv.status === 'partially_paid'
                  ? 'Partially Paid'
                  : inv.status.charAt(0).toUpperCase() + inv.status.slice(1);

              return (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-violet-400/15 dark:bg-[#111738]/75"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-violet-600 dark:text-violet-300">
                        {inv.invoiceNumber}
                      </span>
                      <span className="truncate text-sm font-medium text-slate-900 dark:text-white">
                        {inv.clientName}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {inv.dueLabel} ·{' '}
                      <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
                      {inv.status === 'partially_paid'
                        ? ` · Due ${formatINR(inv.balanceDue)}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                      {formatINR(inv.amount)}
                    </span>
                    {inv.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Paid
                      </span>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setRecordingPaymentInvoiceId(inv.id)}
                      >
                        Record Payment
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Card>
  );
}

/**
 * Card 9: Upcoming Business Bills (strictly activeBusiness.bills)
 */
export function UpcomingBusinessBillsCard() {
  const { activeBusiness, payBusinessBill, navigate } = useFinanceStore();

  const unpaidTotal = useMemo(
    () =>
      activeBusiness.bills
        .filter((b) => b.status !== 'paid')
        .reduce((sum, b) => sum + b.amount, 0),
    [activeBusiness.bills]
  );

  const displayList = activeBusiness.bills.slice(0, 4);

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400">
              <Receipt className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Upcoming Business Bills
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Payables due:{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                  {formatINR(unpaidTotal)}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/business/bills')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-violet-600 hover:text-violet-500 dark:text-violet-300 cursor-pointer"
          >
            View All
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {displayList.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500 dark:border-violet-400/20 dark:text-slate-400">
              No scheduled vendor bills for {activeBusiness.name}.
            </div>
          ) : (
            displayList.map((bill) => {
              const statusTone =
                bill.status === 'paid'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : bill.status === 'overdue'
                    ? 'text-rose-600 dark:text-rose-400'
                    : bill.status === 'due_soon'
                      ? 'text-amber-600 dark:text-amber-300'
                      : 'text-violet-600 dark:text-violet-300';

              const statusText =
                bill.status === 'due_soon'
                  ? 'Due Soon'
                  : bill.status.charAt(0).toUpperCase() + bill.status.slice(1);

              return (
                <div
                  key={bill.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-violet-400/15 dark:bg-[#111738]/75"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                      {bill.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {bill.vendorName} · {bill.dueLabel} ·{' '}
                      <span className={`font-semibold ${statusTone}`}>{statusText}</span>
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                      {formatINR(bill.amount)}
                    </span>
                    {bill.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Paid
                      </span>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => payBusinessBill(bill.id)}
                      >
                        Pay
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </Card>
  );
}

/**
 * Card 10: Recent Business Transactions (strictly activeBusiness.transactions)
 */
export function RecentBusinessTransactionsCard() {
  const { activeBusiness, setAddBusinessTxOpen, navigate } = useFinanceStore();
  const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all');

  const filtered = useMemo(() => {
    const base = activeBusiness.transactions.filter((t) => t.companyId === activeBusiness.id);
    if (filter === 'all') return base.slice(0, 6);
    return base.filter((t) => t.type === filter).slice(0, 6);
  }, [activeBusiness, filter]);

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Recent Business Transactions
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Company ledger entries for {activeBusiness.name}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-violet-400/20 dark:bg-[#0D1330]">
              {(['all', 'income', 'expense'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition-all cursor-pointer ${
                    filter === tab
                      ? 'bg-violet-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAddBusinessTxOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              Record
            </Button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-violet-400/15 dark:text-slate-400">
                <th className="pb-2.5 font-medium">Description</th>
                <th className="pb-2.5 font-medium">Category</th>
                <th className="pb-2.5 font-medium">When</th>
                <th className="pb-2.5 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-violet-400/10">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="py-6 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    No matching business transactions yet.
                  </td>
                </tr>
              ) : (
                filtered.map((tx) => {
                  const isTransfer = tx.type === 'transfer' || tx.isInternalTransfer;
                  const isIncome = tx.type === 'income';
                  return (
                    <tr
                      key={tx.id}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-white/[0.03]"
                    >
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                              isTransfer
                                ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400'
                                : isIncome
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {isTransfer ? (
                              <ArrowLeftRight className="h-3.5 w-3.5" />
                            ) : isIncome ? (
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowDownLeft className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900 dark:text-white">
                              {tx.description}
                            </p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {tx.counterparty}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-600 dark:text-violet-200/80">
                        {tx.category}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {tx.dateLabel}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono text-sm font-semibold tabular-nums whitespace-nowrap ${
                          isTransfer
                            ? 'text-cyan-600 dark:text-cyan-400'
                            : isIncome
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {isTransfer
                          ? formatINR(tx.amount)
                          : formatINR(isIncome ? tx.amount : -tx.amount, { showSign: true })}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-4 flex justify-end border-t border-slate-100 pt-3 dark:border-violet-400/10">
        <button
          type="button"
          onClick={() => navigate('/business/transactions')}
          className="inline-flex items-center gap-1 text-xs font-semibold text-violet-600 hover:text-violet-500 dark:text-violet-300 cursor-pointer"
        >
          View full business ledger
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </Card>
  );
}

/**
 * Card 11: Business Goals (strictly activeBusiness.goals)
 */
export function BusinessGoalsCard() {
  const { activeBusiness, contributeBusinessGoal } = useFinanceStore();

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-300">
              <Target className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Business Goals
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Growth milestones & capital reserves
              </p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold text-violet-600 dark:text-cyan-400">
            {activeBusiness.goals.length} active
          </span>
        </div>

        <div className="mt-4 space-y-3.5">
          {activeBusiness.goals.map((goal) => {
            const pct = Math.min(
              100,
              Math.round((goal.currentAmount / Math.max(1, goal.targetAmount)) * 100)
            );
            const complete = goal.currentAmount >= goal.targetAmount;
            return (
              <div
                key={goal.id}
                className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-violet-400/15 dark:bg-[#111738]/75"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {goal.title}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {goal.tag} · Target {goal.deadline}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {pct}%
                  </span>
                </div>

                <Progress value={pct} className="mt-2.5 h-2" />

                <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                    {formatINR(goal.currentAmount)} /{' '}
                    <span className="text-slate-400">{formatINR(goal.targetAmount)}</span>
                  </span>

                  {complete ? (
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      Funded
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => contributeBusinessGoal(goal.id, 25000)}
                      className="rounded-lg border border-violet-300/70 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-400/30 dark:bg-violet-500/15 dark:text-violet-200 dark:hover:bg-violet-500/25 cursor-pointer"
                    >
                      +₹25k
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}
