import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CreditCard, Plus, Trash2 } from 'lucide-react';
import {
  BUSINESS_EXPENSE_CATEGORY_LIST,
  BUSINESS_INCOME_CATEGORY_LIST,
  createBusinessTransactionSchema,
  createBusinessWorkspaceSchema,
  createInvoiceSchema,
} from '../../../../api/src/validators/financeSchemas';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type {
  BusinessCurrency,
  BusinessEntityType,
  BusinessPaymentMethod,
} from '../../types/business';
import { computeInvoiceLineTotals, formatBusinessCurrency } from '../../utils/businessCalculations';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

const ENTITY_TYPES: BusinessEntityType[] = [
  'Private Limited',
  'LLP',
  'Sole Proprietorship',
  'Partnership',
  'Public Limited',
  'LLC / Corporation',
];

const PAYMENT_METHODS: BusinessPaymentMethod[] = [
  'Bank Transfer',
  'UPI',
  'Card',
  'Cash',
  'Cheque',
  'Gateway',
];

export function AddBusinessDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { createBusinessWorkspace } = useFinanceStore();
  const [name, setName] = useState('');
  const [businessType, setBusinessType] = useState<BusinessEntityType>('Private Limited');
  const [industry, setIndustry] = useState('');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [currency, setCurrency] = useState<BusinessCurrency>('INR');
  const [fiscalYearStartMonth, setFiscalYearStartMonth] = useState('4');
  const [openingBalance, setOpeningBalance] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const parsed = createBusinessWorkspaceSchema.safeParse({
      name,
      industry,
      businessType,
      gstin: gstin.trim() || undefined,
      address: address.trim() || undefined,
      city: city.trim() || undefined,
      contactEmail: contactEmail.trim() || undefined,
      contactPhone: contactPhone.trim() || undefined,
      currency,
      fiscalYearStartMonth: Number(fiscalYearStartMonth) || 4,
      openingBalance: openingBalance.trim() === '' ? NaN : Number(openingBalance),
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
      const created = await createBusinessWorkspace(parsed.data);
      if (!created) return;
      setName('');
      setIndustry('');
      setGstin('');
      setAddress('');
      setCity('');
      setContactEmail('');
      setContactPhone('');
      setOpeningBalance('');
      setErrors({});
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add Business Workspace</DialogTitle>
          <DialogDescription>
            Create an isolated company profile with its own bank/cash accounts, customers,
            invoices, budgets, and financial reports.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="biz-name"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Business Name *
              </label>
              <Input
                id="biz-name"
                placeholder="e.g., Vertex Design LLP"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              {errors.name && <p className="mt-1 text-xs text-rose-500">{errors.name}</p>}
            </div>

            <div>
              <label
                htmlFor="biz-type"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Business Type
              </label>
              <select
                id="biz-type"
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value as BusinessEntityType)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                {ENTITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="biz-industry"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Industry *
              </label>
              <Input
                id="biz-industry"
                placeholder="e.g., SaaS / Consulting"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
              />
              {errors.industry && (
                <p className="mt-1 text-xs text-rose-500">{errors.industry}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="biz-balance"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Opening Cash Balance ({currency}) *
              </label>
              <Input
                id="biz-balance"
                type="number"
                min="0"
                placeholder="250000"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="font-mono tabular-nums"
              />
              {errors.openingBalance && (
                <p className="mt-1 text-xs text-rose-500">{errors.openingBalance}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="biz-gstin"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                GSTIN / Tax ID
              </label>
              <Input
                id="biz-gstin"
                placeholder="29AABCV1234F1Z5"
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                className="font-mono uppercase"
              />
            </div>

            <div>
              <label
                htmlFor="biz-currency"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Currency
              </label>
              <select
                id="biz-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as BusinessCurrency)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="biz-fy"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Financial Year
              </label>
              <select
                id="biz-fy"
                value={fiscalYearStartMonth}
                onChange={(e) => setFiscalYearStartMonth(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                <option value="4">Apr – Mar</option>
                <option value="1">Jan – Dec</option>
                <option value="7">Jul – Jun</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="biz-addr"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Business Address
              </label>
              <Input
                id="biz-addr"
                placeholder="Street, suite, building"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>

            <div>
              <label
                htmlFor="biz-city"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                City / State
              </label>
              <Input
                id="biz-city"
                placeholder="e.g., Bengaluru, KA"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>

            <div>
              <label
                htmlFor="biz-email"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Contact Email
              </label>
              <Input
                id="biz-email"
                type="email"
                placeholder="finance@vertex.example"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
              {errors.contactEmail && (
                <p className="mt-1 text-xs text-rose-500">{errors.contactEmail}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="biz-phone"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Contact Phone
              </label>
              <Input
                id="biz-phone"
                placeholder="+91 80 4100 2200"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" disabled={submitting} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Business'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AddBusinessTransactionDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { activeBusiness, addBusinessTransaction } = useFinanceStore();
  const [type, setType] = useState<'income' | 'expense'>('income');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [category, setCategory] = useState<string>('Client Revenue');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [accountName, setAccountName] = useState('');
  const [receiptFileName, setReceiptFileName] = useState('');
  const [receiptDataUrl, setReceiptDataUrl] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const activeAccounts = useMemo(
    () => activeBusiness.accounts.filter((a) => !a.archived),
    [activeBusiness.accounts]
  );

  useEffect(() => {
    if (open) {
      setDate(todayIso());
      setAccountName((prev) =>
        prev && activeAccounts.some((a) => a.name === prev)
          ? prev
          : activeAccounts[0]?.name ?? ''
      );
    }
  }, [activeAccounts, open]);

  const categories = useMemo(
    () =>
      type === 'income'
        ? [...BUSINESS_INCOME_CATEGORY_LIST, ...(activeBusiness.customIncomeCategories ?? [])]
        : [...BUSINESS_EXPENSE_CATEGORY_LIST, ...(activeBusiness.customExpenseCategories ?? [])],
    [activeBusiness.customExpenseCategories, activeBusiness.customIncomeCategories, type]
  );

  const handleTypeSwitch = (next: 'income' | 'expense') => {
    setType(next);
    setCategory(next === 'income' ? 'Client Revenue' : 'Marketing');
  };

  const handleReceiptPick = (file: File | undefined) => {
    if (!file) {
      setReceiptFileName('');
      setReceiptDataUrl('');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setErrors((prev) => ({ ...prev, receipt: 'Receipt file must be under 2 MB.' }));
      return;
    }
    if (!/^(image\/(png|jpeg|webp)|application\/pdf)$/i.test(file.type)) {
      setErrors((prev) => ({ ...prev, receipt: 'Only PNG, JPEG, WebP, or PDF receipts are supported.' }));
      return;
    }
    const safeSlug = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    setErrors((prev) => {
      const next = { ...prev };
      delete next.receipt;
      return next;
    });
    setReceiptFileName(file.name);
    setReceiptDataUrl(`/uploads/receipts/${Date.now()}-${safeSlug}`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const resolvedAccount = accountName || activeAccounts[0]?.name || 'Business Account';
    const parsed = createBusinessTransactionSchema.safeParse({
      date,
      description,
      counterparty,
      category,
      amount: amount.trim() === '' ? NaN : Number(amount),
      type,
      accountName: resolvedAccount,
      notes: notes.trim() || undefined,
      receiptName: receiptFileName || undefined,
      receiptUrl: receiptDataUrl || undefined,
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
      const ok = await addBusinessTransaction(parsed.data);
      if (!ok) return;
      setDescription('');
      setCounterparty('');
      setAmount('');
      setNotes('');
      setReceiptFileName('');
      setReceiptDataUrl('');
      setErrors({});
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record Business Transaction</DialogTitle>
          <DialogDescription>
            Entry will be recorded strictly under {activeBusiness.name}.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.05]">
            <button
              type="button"
              onClick={() => handleTypeSwitch('income')}
              className={`rounded-lg py-2 text-sm font-semibold transition-all cursor-pointer ${
                type === 'income'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Business Revenue
            </button>
            <button
              type="button"
              onClick={() => handleTypeSwitch('expense')}
              className={`rounded-lg py-2 text-sm font-semibold transition-all cursor-pointer ${
                type === 'expense'
                  ? 'bg-rose-500 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Business Expense
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="btx-desc" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Description *
              </label>
              <Input
                id="btx-desc"
                placeholder="e.g., Q2 Advisory Milestone"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              {errors.description && <p className="mt-1 text-xs text-rose-500">{errors.description}</p>}
            </div>

            <div>
              <label htmlFor="btx-party" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Customer / Vendor *
              </label>
              <Input
                id="btx-party"
                placeholder="e.g., Apex Retail Systems"
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
              />
              {errors.counterparty && <p className="mt-1 text-xs text-rose-500">{errors.counterparty}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="btx-amt" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Amount ({activeBusiness.currency}) *
              </label>
              <Input
                id="btx-amt"
                type="number"
                min="1"
                step="0.01"
                placeholder="45000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="font-mono tabular-nums"
              />
              {errors.amount && <p className="mt-1 text-xs text-rose-500">{errors.amount}</p>}
            </div>

            <div>
              <label htmlFor="btx-date" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Date
              </label>
              <Input
                id="btx-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="btx-cat" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Category
              </label>
              <select
                id="btx-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="btx-acc" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Business Account
              </label>
              <select
                id="btx-acc"
                value={accountName || activeAccounts[0]?.name || ''}
                onChange={(e) => setAccountName(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.name}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="btx-notes" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Notes (Optional)
            </label>
            <Input
              id="btx-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Invoice ref, GST note, or cost center"
            />
          </div>

          <div>
            <label htmlFor="btx-receipt" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Attach Receipt (Optional PNG/JPG/PDF)
            </label>
            <Input
              id="btx-receipt"
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              onChange={(e) => handleReceiptPick(e.target.files?.[0])}
            />
            {receiptFileName && (
              <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                Attached: {receiptFileName}
              </p>
            )}
            {errors.receipt && <p className="mt-1 text-xs text-rose-500">{errors.receipt}</p>}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" disabled={submitting} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Entry'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface DraftInvoiceLine {
  productId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  taxRatePct: number;
}

export function AddInvoiceDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { activeBusiness, addCompanyInvoice } = useFinanceStore();
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [clientName, setClientName] = useState('');
  const [issueDate, setIssueDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState(addDaysIso(15));
  const [discountTotal, setDiscountTotal] = useState('0');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftInvoiceLine[]>([
    { description: '', quantity: 1, unitPrice: 0, taxRatePct: 18 },
  ]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const customers = useMemo(
    () => activeBusiness.parties.filter((p) => p.role === 'customer'),
    [activeBusiness.parties]
  );
  const activeProducts = useMemo(
    () => activeBusiness.products.filter((p) => p.active),
    [activeBusiness.products]
  );

  useEffect(() => {
    if (open) {
      setInvoiceNumber(`INV-${1027 + activeBusiness.invoices.length}`);
      setIssueDate(todayIso());
      setDueDate(addDaysIso(15));
      setErrors({});
    }
  }, [activeBusiness.invoices.length, open]);

  const totals = useMemo(
    () => computeInvoiceLineTotals(lines, Math.max(0, Number(discountTotal) || 0)),
    [discountTotal, lines]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const cleanedLines = lines
      .filter((l) => l.description.trim().length > 0 && l.quantity > 0)
      .map((l) => ({
        productId: l.productId,
        description: l.description.trim(),
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        taxRatePct: l.taxRatePct,
      }));

    if (cleanedLines.length === 0) {
      setErrors({ lines: 'Add at least one product or service line item.' });
      return;
    }

    const parsed = createInvoiceSchema.safeParse({
      invoiceNumber,
      customerId: customerId || undefined,
      clientName,
      issueDate,
      dueDate,
      discountTotal: Math.max(0, Number(discountTotal) || 0),
      notes: notes.trim() || undefined,
      items: cleanedLines,
      amount: totals.totalAmount,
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
      const ok = await addCompanyInvoice(parsed.data);
      if (!ok) return;
      setCustomerId('');
      setClientName('');
      setDiscountTotal('0');
      setNotes('');
      setLines([{ description: '', quantity: 1, unitPrice: 0, taxRatePct: 18 }]);
      setErrors({});
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create Client Invoice</DialogTitle>
          <DialogDescription>
            Issue a multi-line invoice under {activeBusiness.name}. Invoices start as Unpaid until
            a payment is recorded.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="inv-num" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Invoice Number *
              </label>
              <Input
                id="inv-num"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                className="font-mono"
              />
              {errors.invoiceNumber && (
                <p className="mt-1 text-xs text-rose-500">{errors.invoiceNumber}</p>
              )}
            </div>

            <div>
              <label htmlFor="inv-issue" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Issue Date
              </label>
              <Input
                id="inv-issue"
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="inv-due" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Due Date *
              </label>
              <Input
                id="inv-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="inv-cust-pick" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Select Customer
              </label>
              <select
                id="inv-cust-pick"
                value={customerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setCustomerId(id);
                  const found = customers.find((c) => c.id === id);
                  if (found) setClientName(found.organization);
                }}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                <option value="">Custom customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.organization} ({c.name})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="inv-client" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Client Name *
              </label>
              <Input
                id="inv-client"
                placeholder="e.g., Quantum Cloud India"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
              />
              {errors.clientName && (
                <p className="mt-1 text-xs text-rose-500">{errors.clientName}</p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Products & Services Line Items
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { description: '', quantity: 1, unitPrice: 0, taxRatePct: 18 },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Add Line
              </Button>
            </div>

            {lines.map((line, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 gap-2 rounded-xl border border-slate-200/80 p-2.5 dark:border-violet-400/15"
              >
                <div className="col-span-12 sm:col-span-5 space-y-1">
                  <select
                    aria-label={`Choose product for line ${idx + 1}`}
                    value={line.productId ?? ''}
                    onChange={(e) => {
                      const prod = activeProducts.find((p) => p.id === e.target.value);
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? prod
                              ? {
                                  ...l,
                                  productId: prod.id,
                                  description: prod.name,
                                  unitPrice: prod.unitPrice,
                                  taxRatePct: prod.gstRate,
                                }
                              : { ...l, productId: undefined }
                            : l
                        )
                      );
                    }}
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-violet-400/20 dark:bg-[#0B0F26] dark:text-white"
                  >
                    <option value="">Choose catalog product/service...</option>
                    {activeProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} · {p.name} ({formatBusinessCurrency(p.unitPrice, activeBusiness.currency)})
                      </option>
                    ))}
                  </select>
                  <Input
                    value={line.description}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, description: e.target.value } : l))
                      )
                    }
                    placeholder="Line item description"
                    className="h-8 text-xs"
                  />
                </div>

                <div className="col-span-4 sm:col-span-2">
                  <label className="text-[10px] text-slate-400">Qty</label>
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, quantity: Number(e.target.value) || 0 } : l
                        )
                      )
                    }
                    className="h-8 font-mono text-xs"
                  />
                </div>

                <div className="col-span-4 sm:col-span-2">
                  <label className="text-[10px] text-slate-400">Unit Price</label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.unitPrice}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, unitPrice: Number(e.target.value) || 0 } : l
                        )
                      )
                    }
                    className="h-8 font-mono text-xs"
                  />
                </div>

                <div className="col-span-3 sm:col-span-2">
                  <label className="text-[10px] text-slate-400">Tax %</label>
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    value={line.taxRatePct}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, taxRatePct: Number(e.target.value) || 0 } : l
                        )
                      )
                    }
                    className="h-8 font-mono text-xs"
                  />
                </div>

                <div className="col-span-1 flex items-end justify-end">
                  <button
                    type="button"
                    disabled={lines.length <= 1}
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 disabled:opacity-30 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {errors.lines && <p className="text-xs text-rose-500">{errors.lines}</p>}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="inv-disc" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Discount ({activeBusiness.currency})
              </label>
              <Input
                id="inv-disc"
                type="number"
                min="0"
                step="0.01"
                value={discountTotal}
                onChange={(e) => setDiscountTotal(e.target.value)}
                className="font-mono"
              />
            </div>
            <div>
              <label htmlFor="inv-notes" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Notes / Payment Instructions
              </label>
              <Input
                id="inv-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., NEFT/RTGS payable within 15 days"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-xs dark:border-violet-400/20 dark:bg-[#111738]">
            <div className="flex justify-between">
              <span className="text-slate-500">Subtotal</span>
              <span className="font-mono">
                {formatBusinessCurrency(totals.subtotal, activeBusiness.currency)}
              </span>
            </div>
            <div className="mt-1 flex justify-between">
              <span className="text-slate-500">Tax / GST</span>
              <span className="font-mono">
                {formatBusinessCurrency(totals.taxTotal, activeBusiness.currency)}
              </span>
            </div>
            <div className="mt-1 flex justify-between">
              <span className="text-slate-500">Discount</span>
              <span className="font-mono text-rose-500">
                -{formatBusinessCurrency(totals.discountTotal, activeBusiness.currency)}
              </span>
            </div>
            <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-sm font-bold dark:border-violet-400/20">
              <span>Invoice Total</span>
              <span className="font-mono text-violet-600 dark:text-cyan-300">
                {formatBusinessCurrency(totals.totalAmount, activeBusiness.currency)}
              </span>
            </div>
            {errors.amount && <p className="mt-1 text-xs text-rose-500">{errors.amount}</p>}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" disabled={submitting} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Issuing...' : 'Issue Invoice'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Module 7: Record Invoice Payment Dialog (Partial or Full Payment — mandatory for marking invoices paid)
 */
export function RecordInvoicePaymentDialog() {
  const {
    activeBusiness,
    recordingPaymentInvoiceId,
    setRecordingPaymentInvoiceId,
    recordInvoicePayment,
  } = useFinanceStore();

  const invoice = useMemo(
    () => activeBusiness.invoices.find((i) => i.id === recordingPaymentInvoiceId) ?? null,
    [activeBusiness.invoices, recordingPaymentInvoiceId]
  );

  const activeAccounts = useMemo(
    () => activeBusiness.accounts.filter((a) => !a.archived),
    [activeBusiness.accounts]
  );

  const existingPayments = useMemo(() => {
    if (!invoice) return [];
    return activeBusiness.payments.filter((p) => p.invoiceId === invoice.id);
  }, [activeBusiness.payments, invoice]);

  const [mode, setMode] = useState<'full' | 'partial'>('full');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [method, setMethod] = useState<BusinessPaymentMethod>('Bank Transfer');
  const [accountId, setAccountId] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const lastInvoiceIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!invoice) {
      lastInvoiceIdRef.current = null;
      return;
    }
    if (lastInvoiceIdRef.current === invoice.id) return;
    lastInvoiceIdRef.current = invoice.id;
    setMode('full');
    setAmount(String(invoice.balanceDue));
    setDate(todayIso());
    setMethod('Bank Transfer');
    setAccountId(activeAccounts[0]?.id ?? '');
    setReferenceNo('');
    setNotes('');
    setError('');
  }, [activeAccounts, invoice]);

  useEffect(() => {
    if (!invoice || activeAccounts.length === 0) return;
    if (!accountId || !activeAccounts.some((a) => a.id === accountId)) {
      setAccountId(activeAccounts[0].id);
    }
  }, [activeAccounts, accountId, invoice]);

  if (!invoice) return null;

  const handleModeChange = (next: 'full' | 'partial') => {
    setMode(next);
    setError('');
    if (next === 'full') {
      setAmount(String(invoice.balanceDue));
    } else {
      setAmount(String(Math.max(1, Math.round(invoice.balanceDue / 2))));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Payment amount must be greater than zero.');
      return;
    }
    if (num > invoice.balanceDue + 0.001) {
      setError(
        `Amount cannot exceed outstanding balance (${formatBusinessCurrency(
          invoice.balanceDue,
          activeBusiness.currency
        )}).`
      );
      return;
    }
    setSubmitting(true);
    try {
      const ok = await recordInvoicePayment({
        invoiceId: invoice.id,
        amount: num,
        date: date || todayIso(),
        method,
        accountId: accountId || activeAccounts[0]?.id || '',
        referenceNo: referenceNo.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      if (ok) {
        setRecordingPaymentInvoiceId(null);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={Boolean(invoice)}
      onOpenChange={(open) => {
        if (!open) setRecordingPaymentInvoiceId(null);
      }}
    >
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-violet-500" />
            Record Payment — {invoice.invoiceNumber}
          </DialogTitle>
          <DialogDescription>
            {invoice.clientName} · Invoices transition to Partially Paid or Paid strictly via
            recorded payments.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-xs dark:border-violet-400/20 dark:bg-[#111738]">
          <div>
            <p className="text-slate-500">Total</p>
            <p className="font-mono font-bold text-slate-900 dark:text-white">
              {formatBusinessCurrency(invoice.amount, activeBusiness.currency)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Paid</p>
            <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
              {formatBusinessCurrency(invoice.amountPaid, activeBusiness.currency)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Balance Due</p>
            <p className="font-mono font-bold text-amber-600 dark:text-amber-300">
              {formatBusinessCurrency(invoice.balanceDue, activeBusiness.currency)}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.05]">
            <button
              type="button"
              onClick={() => handleModeChange('full')}
              className={`rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                mode === 'full' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Full Payment
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('partial')}
              className={`rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                mode === 'partial'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Partial Payment
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rp-amt" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Payment Amount ({activeBusiness.currency}) *
              </label>
              <Input
                id="rp-amt"
                type="number"
                min="0.01"
                step="0.01"
                max={invoice.balanceDue}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setError('');
                }}
                className="font-mono tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="rp-date" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Payment Date
              </label>
              <Input
                id="rp-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          {error && <p className="text-xs font-medium text-rose-500">{error}</p>}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rp-acc" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Deposit Account
              </label>
              <select
                id="rp-acc"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="rp-method" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Payment Method
              </label>
              <select
                id="rp-method"
                value={method}
                onChange={(e) => setMethod(e.target.value as BusinessPaymentMethod)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rp-ref" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Reference / UTR #
              </label>
              <Input
                id="rp-ref"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder="e.g., UTR9230188"
                className="font-mono"
              />
            </div>

            <div>
              <label htmlFor="rp-notes" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Notes
              </label>
              <Input
                id="rp-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional note"
              />
            </div>
          </div>

          {existingPayments.length > 0 && (
            <div className="rounded-xl border border-slate-200/70 p-3 text-xs dark:border-violet-400/15">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                Prior Payments ({existingPayments.length})
              </p>
              <ul className="mt-1.5 space-y-1">
                {existingPayments.map((p) => (
                  <li key={p.id} className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span>
                      {p.date} · {p.method}
                    </span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      +{formatBusinessCurrency(p.amount, activeBusiness.currency)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => setRecordingPaymentInvoiceId(null)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Recording...' : 'Record Payment'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
