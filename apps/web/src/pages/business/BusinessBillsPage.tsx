import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Edit3,
  Plus,
  Receipt,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { BUSINESS_EXPENSE_CATEGORY_LIST } from '../../../../api/src/validators/financeSchemas';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Switch } from '../../components/ui/switch';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type {
  BusinessBill,
  BusinessBillEntryType,
  BusinessPaymentMethod,
} from '../../types/business';
import {
  BusinessPageHeader,
  formatMoneyForCompany,
  getTodayIso,
} from './BusinessPageHeader';

const PAYMENT_METHODS: BusinessPaymentMethod[] = [
  'Bank Transfer',
  'UPI',
  'Card',
  'Cash',
  'Cheque',
  'Gateway',
];

export function BusinessBillsPage() {
  const {
    activeBusiness,
    addBusinessBill,
    updateBusinessBill,
    deleteBusinessBill,
    payBusinessBill,
    toggleBusinessBillAutopay,
  } = useFinanceStore();

  const [entryFilter, setEntryFilter] = useState<'all' | 'vendor_bill' | 'purchase'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unpaid' | 'paid'>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<BusinessBill | null>(null);
  const [payingBill, setPayingBill] = useState<BusinessBill | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BusinessBill | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [payingSubmitting, setPayingSubmitting] = useState(false);
  const [togglingBillId, setTogglingBillId] = useState<string | null>(null);

  // Add/Edit form fields
  const [entryType, setEntryType] = useState<BusinessBillEntryType>('vendor_bill');
  const [vendorId, setVendorId] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Purchases');
  const [referenceNo, setReferenceNo] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(getTodayIso());
  const [autopay, setAutopay] = useState(false);
  const [notes, setNotes] = useState('');

  // Vendor payment modal fields
  const activeAccounts = useMemo(
    () => activeBusiness.accounts.filter((a) => !a.archived),
    [activeBusiness.accounts]
  );
  const vendors = useMemo(
    () => activeBusiness.parties.filter((p) => p.role === 'vendor'),
    [activeBusiness.parties]
  );
  const [payAccountId, setPayAccountId] = useState(activeAccounts[0]?.id ?? '');
  const [payMethod, setPayMethod] = useState<BusinessPaymentMethod>('Bank Transfer');
  const [payDate, setPayDate] = useState(getTodayIso());
  const [payRefNo, setPayRefNo] = useState('');

  const filteredBills = useMemo(() => {
    return activeBusiness.bills.filter((b) => {
      if (entryFilter !== 'all' && b.entryType !== entryFilter) return false;
      if (statusFilter === 'paid' && b.status !== 'paid') return false;
      if (statusFilter === 'unpaid' && b.status === 'paid') return false;
      return true;
    });
  }, [activeBusiness.bills, entryFilter, statusFilter]);

  const openPayables = useMemo(
    () =>
      activeBusiness.bills
        .filter((b) => b.status !== 'paid')
        .reduce((s, b) => s + b.amount, 0),
    [activeBusiness.bills]
  );
  const settledPurchases = useMemo(
    () =>
      activeBusiness.bills
        .filter((b) => b.status === 'paid')
        .reduce((s, b) => s + b.amount, 0),
    [activeBusiness.bills]
  );

  const openAddModal = (defaultType: BusinessBillEntryType) => {
    setEditingBill(null);
    setEntryType(defaultType);
    setVendorId('');
    setVendorName('');
    setTitle('');
    setCategory(defaultType === 'purchase' ? 'Purchases' : 'Utilities');
    setReferenceNo('');
    setAmount('');
    setDueDate(getTodayIso());
    setAutopay(false);
    setNotes('');
    setFormOpen(true);
  };

  const openEditModal = (bill: BusinessBill) => {
    setEditingBill(bill);
    setEntryType(bill.entryType);
    setVendorId(bill.vendorId ?? '');
    setVendorName(bill.vendorName);
    setTitle(bill.title);
    setCategory(bill.category);
    setReferenceNo(bill.referenceNo ?? '');
    setAmount(String(bill.amount));
    setDueDate(bill.dueDate);
    setAutopay(bill.autopay);
    setNotes(bill.notes ?? '');
    setFormOpen(true);
  };

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const amt = Number(amount);
    if (title.trim().length < 2 || vendorName.trim().length < 2) {
      toast.error('Title and vendor name are required.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Enter a positive amount.');
      return;
    }

    setSubmitting(true);
    try {
      const ok = editingBill
        ? await updateBusinessBill(editingBill.id, {
            entryType,
            vendorId: vendorId || undefined,
            vendorName: vendorName.trim(),
            title: title.trim(),
            category,
            referenceNo: referenceNo.trim() || undefined,
            amount: amt,
            dueDate,
            autopay,
            notes: notes.trim() || undefined,
          })
        : await addBusinessBill({
            entryType,
            vendorId: vendorId || undefined,
            vendorName: vendorName.trim(),
            title: title.trim(),
            category,
            referenceNo: referenceNo.trim() || undefined,
            amount: amt,
            dueDate,
            autopay,
            notes: notes.trim() || undefined,
          });
      if (ok) {
        setFormOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmVendorPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingBill || payingSubmitting) return;
    setPayingSubmitting(true);
    try {
      const ok = await payBusinessBill(payingBill.id, {
        accountId: payAccountId || activeAccounts[0]?.id,
        method: payMethod,
        paymentDate: payDate || getTodayIso(),
        referenceNo: payRefNo.trim() || undefined,
      });
      if (ok) {
        setPayingBill(null);
        setPayRefNo('');
      }
    } finally {
      setPayingSubmitting(false);
    }
  };

  const handleToggleAutopay = async (billId: string) => {
    if (togglingBillId) return;
    setTogglingBillId(billId);
    try {
      await toggleBusinessBillAutopay(billId);
    } finally {
      setTogglingBillId(null);
    }
  };

  const expenseCategories = useMemo(
    () => [
      ...BUSINESS_EXPENSE_CATEGORY_LIST,
      ...(activeBusiness.customExpenseCategories ?? []),
    ],
    [activeBusiness.customExpenseCategories]
  );

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Receipt}
        title="Bills & Purchases"
        subtitle="Track vendor bills, purchase orders, due dates, vendor payouts, and purchase history"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => openAddModal('purchase')}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              Add Purchase Entry
            </Button>
            <Button type="button" size="sm" onClick={() => openAddModal('vendor_bill')}>
              <Plus className="h-4 w-4" />
              Add Vendor Bill
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Outstanding Vendor Payables</p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatMoneyForCompany(openPayables, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Paid Bills & Purchases</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatMoneyForCompany(settledPurchases, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Purchase Entries</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {activeBusiness.bills.length}
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-violet-400/20 dark:bg-[#101533]">
          {(['all', 'vendor_bill', 'purchase'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setEntryFilter(t)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                entryFilter === t
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t === 'all' ? 'All Entries' : t === 'vendor_bill' ? 'Vendor Bills' : 'Purchases'}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-violet-400/20 dark:bg-[#0D1330]">
          {(['all', 'unpaid', 'paid'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-md px-3 py-1 text-xs font-semibold capitalize cursor-pointer ${
                statusFilter === st
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {filteredBills.length === 0 ? (
          <Card className="p-8 text-center text-xs text-slate-500">
            No vendor bills or purchase entries match your filters.
          </Card>
        ) : (
          filteredBills.map((bill) => {
            const statusTone =
              bill.status === 'paid'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : bill.status === 'overdue'
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : bill.status === 'due_soon'
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'bg-violet-500/15 text-violet-700 dark:text-violet-300';

            return (
              <Card
                key={bill.id}
                className="flex flex-wrap items-center justify-between gap-4 p-4"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        bill.entryType === 'purchase'
                          ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                          : 'bg-slate-200/80 text-slate-700 dark:bg-white/10 dark:text-slate-200'
                      }`}
                    >
                      {bill.entryType === 'purchase' ? 'Purchase' : 'Vendor Bill'}
                    </span>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {bill.title}
                    </p>
                    <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold capitalize ${statusTone}`}>
                      {bill.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {bill.vendorName} · {bill.category} · Due {bill.dueDate} ({bill.dueLabel})
                    {bill.referenceNo ? ` · Ref ${bill.referenceNo}` : ''}
                    {bill.paidDate ? ` · Paid ${bill.paidDate}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <span>Autopay</span>
                    <Switch
                      checked={bill.autopay}
                      disabled={togglingBillId === bill.id}
                      onCheckedChange={() => void handleToggleAutopay(bill.id)}
                      aria-label={`Toggle autopay for ${bill.title}`}
                    />
                  </label>

                  <span className="font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatMoneyForCompany(bill.amount, activeBusiness.currency)}
                  </span>

                  {bill.status === 'paid' ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      Paid
                    </span>
                  ) : (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setPayAccountId(activeAccounts[0]?.id ?? '');
                          setPayMethod('Bank Transfer');
                          setPayDate(getTodayIso());
                          setPayRefNo('');
                          setPayingBill(bill);
                        }}
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        Record Payment
                      </Button>
                      <button
                        type="button"
                        aria-label={`Edit ${bill.title}`}
                        onClick={() => openEditModal(bill)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${bill.title}`}
                        onClick={() => setDeleteTarget(bill)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Add / Edit Vendor Bill or Purchase Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingBill
                ? 'Edit Vendor Bill / Purchase'
                : entryType === 'purchase'
                  ? 'Add Purchase Entry'
                  : 'Add Vendor Bill'}
            </DialogTitle>
            <DialogDescription>
              Logged under {activeBusiness.name}&apos;s payables & purchase ledger.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveBill} className="space-y-4">
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.05]">
              {(['vendor_bill', 'purchase'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setEntryType(t)}
                  className={`rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                    entryType === t
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t === 'vendor_bill' ? 'Vendor Bill' : 'Purchase Entry'}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="bb-vpick" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Vendor Directory
                </label>
                <select
                  id="bb-vpick"
                  value={vendorId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setVendorId(id);
                    const found = vendors.find((v) => v.id === id);
                    if (found) setVendorName(found.organization);
                  }}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  <option value="">Custom Vendor</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.organization}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="bb-vname" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Vendor Name *
                </label>
                <Input
                  id="bb-vname"
                  value={vendorName}
                  onChange={(e) => setVendorName(e.target.value)}
                  placeholder="e.g., AWS India Pvt Ltd"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="bb-title" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Bill / Purchase Description *
              </label>
              <Input
                id="bb-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Q2 Server Hardware Purchase / Cloud Hosting Invoice"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="bb-amt" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Amount ({activeBusiness.currency}) *
                </label>
                <Input
                  id="bb-amt"
                  type="number"
                  min="1"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="42000"
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="bb-due" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Due Date *
                </label>
                <Input
                  id="bb-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="bb-cat" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Category
                </label>
                <select
                  id="bb-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  {expenseCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="bb-ref" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  PO / Bill Reference #
                </label>
                <Input
                  id="bb-ref"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="e.g., PO-2025-118"
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="bb-notes" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Notes
                </label>
                <Input
                  id="bb-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional details"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Saving...' : editingBill ? 'Save Changes' : 'Save Entry'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Vendor Payment Modal */}
      <Dialog open={Boolean(payingBill)} onOpenChange={(o) => !o && setPayingBill(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record Vendor Payment</DialogTitle>
            <DialogDescription>
              Settling {payingBill?.title} ({payingBill?.vendorName}) for{' '}
              {formatMoneyForCompany(payingBill?.amount ?? 0, activeBusiness.currency)}.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmVendorPayment} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="vp-acc" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Pay From Business Account
              </label>
              <select
                id="vp-acc"
                value={payAccountId}
                onChange={(e) => setPayAccountId(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatMoneyForCompany(a.balance, activeBusiness.currency)})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="vp-method" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Payment Method
                </label>
                <select
                  id="vp-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as BusinessPaymentMethod)}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="vp-date" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Payment Date
                </label>
                <Input
                  id="vp-date"
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="vp-ref" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                UTR / Reference Number
              </label>
              <Input
                id="vp-ref"
                value={payRefNo}
                onChange={(e) => setPayRefNo(e.target.value)}
                placeholder="e.g., NEFT-8834201"
                className="font-mono"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={payingSubmitting}
                onClick={() => setPayingBill(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={payingSubmitting}>
                {payingSubmitting ? 'Recording...' : 'Confirm Vendor Payout'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete Unpaid Bill / Purchase?"
        description={`Remove "${deleteTarget?.title ?? ''}" from ${activeBusiness.name}'s payables list?`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => {
          if (!deleteTarget) return false;
          return deleteBusinessBill(deleteTarget.id);
        }}
      />
    </div>
  );
}
