import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  CreditCard,
  Pencil,
  Plus,
  Receipt,
  Trash2,
} from 'lucide-react';
import { createPersonalBillSchema } from '../../../api/src/validators/financeSchemas';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { useFinanceStore } from '../hooks/useFinanceStore';
import type { BillReminder } from '../types/finance';
import { formatINR } from '../utils/financeCalculations';

function defaultDueDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 5);
  return d.toISOString().slice(0, 10);
}

export function BillsPage() {
  const {
    accounts,
    bills,
    addBill,
    editBill,
    deleteBill,
    markBillPaid,
    toggleBillAutopay,
  } = useFinanceStore();

  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'paid'>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<BillReminder | null>(null);
  const [payTarget, setPayTarget] = useState<BillReminder | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BillReminder | null>(null);

  // Create Bill form
  const [title, setTitle] = useState('');
  const [provider, setProvider] = useState('');
  const [category, setCategory] = useState<BillReminder['category']>('Electricity');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(defaultDueDate);
  const [recurrence, setRecurrence] =
    useState<'once' | 'monthly' | 'quarterly' | 'yearly'>('monthly');
  const [autopay, setAutopay] = useState(false);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Edit Bill form
  const [editTitle, setEditTitle] = useState('');
  const [editProvider, setEditProvider] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editAutopay, setEditAutopay] = useState(false);
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  // Pay Bill modal state
  const [payAccountId, setPayAccountId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [submitting, setSubmitting] = useState(false);
  const [togglingBillId, setTogglingBillId] = useState<string | null>(null);

  const activePersonalAccounts = useMemo(
    () => accounts.filter((a) => a.workspace === 'personal' && !a.archived),
    [accounts]
  );

  const urgentBills = useMemo(
    () =>
      bills.filter((b) => b.status === 'overdue' || b.status === 'due_soon'),
    [bills]
  );

  const visibleBills = useMemo(() => {
    return [...bills]
      .filter((b) => {
        if (statusFilter === 'unpaid') return b.status !== 'paid';
        if (statusFilter === 'paid') return b.status === 'paid';
        return true;
      })
      .sort((a, b) => {
        if (a.status === 'paid' && b.status !== 'paid') return 1;
        if (a.status !== 'paid' && b.status === 'paid') return -1;
        return a.dueDate.localeCompare(b.dueDate);
      });
  }, [bills, statusFilter]);

  const urgentTotal = urgentBills.reduce((s, b) => s + b.amount, 0);
  const upcomingTotal = bills
    .filter((b) => b.status === 'upcoming')
    .reduce((s, b) => s + b.amount, 0);
  const paidTotal = bills
    .filter((b) => b.status === 'paid')
    .reduce((s, b) => s + b.amount, 0);

  const handleOpenAdd = () => {
    setTitle('');
    setProvider('');
    setCategory('Electricity');
    setAmount('');
    setDueDate(defaultDueDate());
    setRecurrence('monthly');
    setAutopay(false);
    setNotes('');
    setErrors({});
    setAddOpen(true);
  };

  const handleCreateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const parsed = createPersonalBillSchema.safeParse({
      title,
      provider,
      category,
      amount: amount.trim() === '' ? NaN : Number(amount),
      dueDate,
      recurrence,
      autopay,
      notes: notes.trim() || undefined,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }
    setSubmitting(true);
    try {
      const ok = await addBill(parsed.data);
      if (ok) setAddOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const openEdit = (bill: BillReminder) => {
    setEditingBill(bill);
    setEditTitle(bill.title);
    setEditProvider(bill.provider);
    setEditAmount(String(bill.amount));
    setEditDueDate(bill.dueDate);
    setEditAutopay(bill.autopay);
    setEditNotes(bill.notes ?? '');
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBill || submitting) return;
    const numericAmount = Number(editAmount);
    if (editTitle.trim().length < 2 || editProvider.trim().length < 2) {
      setEditError('Bill title and provider must be at least 2 characters.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setEditError('Amount must be greater than ₹0.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await editBill(editingBill.id, {
        title: editTitle,
        provider: editProvider,
        amount: numericAmount,
        dueDate: editDueDate,
        autopay: editAutopay,
        notes: editNotes.trim() || undefined,
      });
      if (ok) setEditingBill(null);
    } finally {
      setSubmitting(false);
    }
  };

  const openPayModal = (bill: BillReminder) => {
    if (bill.status === 'paid') return;
    setPayTarget(bill);
    setPayAccountId(activePersonalAccounts[0]?.id ?? '');
    setPaymentMethod('UPI');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget || submitting) return;
    setSubmitting(true);
    try {
      const ok = await markBillPaid(payTarget.id, {
        accountId: payAccountId || undefined,
        paymentMethod,
      });
      if (ok) setPayTarget(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleAutopay = async (billId: string) => {
    if (togglingBillId) return;
    setTogglingBillId(billId);
    try {
      await toggleBillAutopay(billId);
    } finally {
      setTogglingBillId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Bills & Payments
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Schedule personal bills, track due dates and reminders, and record payments with duplicate-payment protection.
          </p>
        </div>
        <Button size="sm" onClick={handleOpenAdd}>
          <Plus className="h-4 w-4" />
          Add Personal Bill
        </Button>
      </div>

      {/* Upcoming / Overdue Reminders Banner */}
      {urgentBills.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/12 dark:text-amber-200"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1 text-xs">
                <p className="text-sm font-semibold">
                  Upcoming Bill Reminders ({urgentBills.length})
                </p>
                {urgentBills.map((b) => (
                  <p key={b.id}>
                    <span className="font-semibold">{b.title}</span> ({b.provider}) —{' '}
                    <span className="font-mono font-semibold">{formatINR(b.amount)}</span>{' '}
                    <span
                      className={
                        b.status === 'overdue'
                          ? 'font-semibold text-rose-600 dark:text-rose-400'
                          : ''
                      }
                    >
                      ({b.dueLabel})
                    </span>
                  </p>
                ))}
              </div>
            </div>
            <Button
              size="sm"
              onClick={() => openPayModal(urgentBills[0])}
            >
              <CreditCard className="h-3.5 w-3.5" />
              Pay {urgentBills[0].title}
            </Button>
          </div>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Overdue & Due Soon
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatINR(urgentTotal)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Upcoming Bills</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(upcomingTotal)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Paid This Cycle</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(paidTotal)}
          </p>
        </Card>
      </div>

      {/* Bills Table */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {(
              [
                ['all', 'All Bills'],
                ['unpaid', 'Unpaid'],
                ['paid', 'Paid'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  statusFilter === val
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {visibleBills.length} {visibleBills.length === 1 ? 'bill' : 'bills'}
          </span>
        </div>

        {visibleBills.length === 0 ? (
          <div className="flex flex-col items-center py-10 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
              <Receipt className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
              No personal bills in this view
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
              Add rent, electricity, internet, insurance, or credit card bills to receive due-date reminders and log payments directly against your accounts.
            </p>
            <Button size="sm" className="mt-4" onClick={handleOpenAdd}>
              <Plus className="h-4 w-4" />
              Add Personal Bill
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                  <th className="py-2.5 pr-3 font-medium">Bill & Provider</th>
                  <th className="py-2.5 pr-3 font-medium">Due Date</th>
                  <th className="py-2.5 pr-3 font-medium">Status</th>
                  <th className="py-2.5 pr-3 font-medium">Autopay</th>
                  <th className="py-2.5 pr-3 text-right font-medium">Amount</th>
                  <th className="py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {visibleBills.map((bill) => {
                  const isPaid = bill.status === 'paid';
                  const statusTone =
                    bill.status === 'paid'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : bill.status === 'overdue'
                        ? 'text-rose-600 dark:text-rose-400'
                        : bill.status === 'due_soon'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-600 dark:text-slate-300';

                  return (
                    <tr
                      key={bill.id}
                      className="hover:bg-slate-50 dark:hover:bg-white/[0.02]"
                    >
                      <td className="py-3 pr-3">
                        <p className="font-medium text-slate-900 dark:text-white">
                          {bill.title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {bill.provider} · {bill.category}
                          {bill.recurrence ? ` · ${bill.recurrence}` : ''}
                        </p>
                      </td>
                      <td className="py-3 pr-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <p>{bill.dueDate}</p>
                        <p className="text-[11px] text-slate-400">{bill.dueLabel}</p>
                      </td>
                      <td className={`py-3 pr-3 text-xs font-semibold ${statusTone}`}>
                        {bill.status === 'paid' ? (
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Paid
                          </span>
                        ) : bill.status === 'overdue' ? (
                          <span className="inline-flex items-center gap-1">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Overdue
                          </span>
                        ) : bill.status === 'due_soon' ? (
                          'Due Soon'
                        ) : (
                          'Upcoming'
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={bill.autopay}
                          aria-label={`Toggle autopay for ${bill.title}`}
                          disabled={togglingBillId === bill.id}
                          onClick={() => void handleToggleAutopay(bill.id)}
                          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                            bill.autopay
                              ? 'bg-emerald-500'
                              : 'bg-slate-300 dark:bg-white/15'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                              bill.autopay ? 'translate-x-4.5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                        {formatINR(bill.amount)}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isPaid ? (
                            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                              {bill.paidAccountName
                                ? `Paid via ${bill.paidAccountName}`
                                : 'Settled'}
                            </span>
                          ) : (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => openPayModal(bill)}
                              >
                                Record Payment
                              </Button>
                              <button
                                type="button"
                                onClick={() => openEdit(bill)}
                                aria-label={`Edit bill ${bill.title}`}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-violet-50 hover:text-violet-600 dark:text-slate-400 dark:hover:bg-violet-500/15 dark:hover:text-violet-300 cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(bill)}
                                aria-label={`Delete bill ${bill.title}`}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Add Personal Bill Modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add Personal Bill</DialogTitle>
            <DialogDescription>
              Schedule a recurring or one-time personal bill with due date reminders.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateBill} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="bill-title"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Bill Title
              </label>
              <Input
                id="bill-title"
                placeholder="e.g., Home Electricity Bill"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              {errors.title && (
                <p className="mt-1 text-xs text-rose-500">{errors.title}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="bill-provider"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Provider / Biller
                </label>
                <Input
                  id="bill-provider"
                  placeholder="e.g., BESCOM"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                />
                {errors.provider && (
                  <p className="mt-1 text-xs text-rose-500">{errors.provider}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="bill-category"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Category
                </label>
                <select
                  id="bill-category"
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as BillReminder['category'])
                  }
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
                >
                  <option value="Electricity">Electricity</option>
                  <option value="Internet">Internet</option>
                  <option value="Rent">Rent</option>
                  <option value="Credit Card">Credit Card</option>
                  <option value="Insurance">Insurance</option>
                  <option value="Subscription">Subscription</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="bill-amount"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Amount (₹)
                </label>
                <Input
                  id="bill-amount"
                  type="number"
                  min="1"
                  placeholder="2400"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="font-mono tabular-nums"
                />
                {errors.amount && (
                  <p className="mt-1 text-xs text-rose-500">{errors.amount}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="bill-due"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Due Date
                </label>
                <Input
                  id="bill-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
                {errors.dueDate && (
                  <p className="mt-1 text-xs text-rose-500">{errors.dueDate}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-center">
              <div>
                <label
                  htmlFor="bill-recurrence"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Recurrence
                </label>
                <select
                  id="bill-recurrence"
                  value={recurrence}
                  onChange={(e) =>
                    setRecurrence(
                      e.target.value as 'once' | 'monthly' | 'quarterly' | 'yearly'
                    )
                  }
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
                >
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="yearly">Yearly</option>
                  <option value="once">One-time</option>
                </select>
              </div>

              <label className="mt-5 inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autopay}
                  onChange={(e) => setAutopay(e.target.checked)}
                  className="h-4 w-4 rounded accent-violet-600"
                />
                Autopay enabled
              </label>
            </div>

            <div>
              <label
                htmlFor="bill-notes"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Notes (Optional)
              </label>
              <Input
                id="bill-notes"
                placeholder="Consumer number or reference"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" disabled={submitting} onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Adding...' : 'Add Bill'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Bill Modal */}
      <Dialog
        open={Boolean(editingBill)}
        onOpenChange={(o) => !o && setEditingBill(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Bill</DialogTitle>
            <DialogDescription>
              Update bill amount, due date, provider, or autopay settings.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div>
              <label
                htmlFor="edit-bill-title"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Bill Title
              </label>
              <Input
                id="edit-bill-title"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="edit-bill-provider"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Provider
                </label>
                <Input
                  id="edit-bill-provider"
                  value={editProvider}
                  onChange={(e) => setEditProvider(e.target.value)}
                />
              </div>
              <div>
                <label
                  htmlFor="edit-bill-amount"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Amount (₹)
                </label>
                <Input
                  id="edit-bill-amount"
                  type="number"
                  min="1"
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-center">
              <div>
                <label
                  htmlFor="edit-bill-due"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Due Date
                </label>
                <Input
                  id="edit-bill-due"
                  type="date"
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                />
              </div>
              <label className="mt-5 inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editAutopay}
                  onChange={(e) => setEditAutopay(e.target.checked)}
                  className="h-4 w-4 rounded accent-violet-600"
                />
                Autopay enabled
              </label>
            </div>

            {editError && <p className="text-xs text-rose-500">{editError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setEditingBill(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Bill Payment Modal */}
      <Dialog
        open={Boolean(payTarget)}
        onOpenChange={(o) => !o && setPayTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record Bill Payment</DialogTitle>
            <DialogDescription>
              Pay <span className="font-semibold">{payTarget?.title}</span> (
              {payTarget ? formatINR(payTarget.amount) : '₹0'}) to{' '}
              {payTarget?.provider}. This logs an expense transaction and debits the selected account once.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRecordPayment} className="space-y-4">
            <div>
              <label
                htmlFor="pay-bill-account"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Pay From Personal Account
              </label>
              <select
                id="pay-bill-account"
                value={payAccountId}
                onChange={(e) => setPayAccountId(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
              >
                {activePersonalAccounts.length === 0 ? (
                  <option value="">Default Personal Wallet</option>
                ) : (
                  activePersonalAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatINR(acc.balance)})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label
                htmlFor="pay-bill-method"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Payment Method
              </label>
              <select
                id="pay-bill-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
              >
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CARD">Card</option>
                <option value="CASH">Cash</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setPayTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Processing...' : 'Confirm Payment'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Bill Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Delete bill "${deleteTarget?.title ?? ''}"?`}
        description="This deletes the unpaid bill schedule and removes its due-date reminder."
        confirmLabel="Delete Bill"
        variant="destructive"
        onConfirm={() => {
          if (deleteTarget) return deleteBill(deleteTarget.id);
        }}
      />
    </div>
  );
}
