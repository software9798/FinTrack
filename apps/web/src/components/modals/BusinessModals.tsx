import React, { useState } from 'react';
import {
  BUSINESS_EXPENSE_CATEGORY_LIST,
  BUSINESS_INCOME_CATEGORY_LIST,
  createBusinessTransactionSchema,
  createBusinessWorkspaceSchema,
  createInvoiceSchema,
} from '../../../../api/src/validators/financeSchemas';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { BusinessTransaction } from '../../types/business';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';

export function AddBusinessDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { createBusinessWorkspace } = useFinanceStore();
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [gstin, setGstin] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createBusinessWorkspaceSchema.safeParse({
      name,
      industry,
      gstin: gstin.trim() || undefined,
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

    createBusinessWorkspace(parsed.data);
    setName('');
    setIndustry('');
    setGstin('');
    setOpeningBalance('');
    setErrors({});
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add Business Workspace</DialogTitle>
          <DialogDescription>
            Create an isolated company workspace with its own accounts, invoices, and P&L ledger.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="biz-name"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Company Name
            </label>
            <Input
              id="biz-name"
              placeholder="e.g., Vertex Design LLP"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {errors.name && <p className="mt-1 text-xs text-rose-500">{errors.name}</p>}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="biz-industry"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Industry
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
                Opening Cash Balance (₹)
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

          <div>
            <label
              htmlFor="biz-gstin"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              GSTIN / Tax ID (Optional)
            </label>
            <Input
              id="biz-gstin"
              placeholder="e.g., 29AABCV1234F1Z5"
              value={gstin}
              onChange={(e) => setGstin(e.target.value)}
              className="font-mono uppercase"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Business</Button>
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
  const [date, setDate] = useState('2025-05-28');
  const [description, setDescription] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [category, setCategory] =
    useState<BusinessTransaction['category']>('Client Revenue');
  const [amount, setAmount] = useState('');
  const [accountName, setAccountName] = useState(
    activeBusiness.accounts[0]?.name ?? ''
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const categories =
    type === 'income' ? BUSINESS_INCOME_CATEGORY_LIST : BUSINESS_EXPENSE_CATEGORY_LIST;

  const handleTypeSwitch = (next: 'income' | 'expense') => {
    setType(next);
    setCategory(next === 'income' ? 'Client Revenue' : 'Marketing');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedAccount = accountName || activeBusiness.accounts[0]?.name || 'Business Account';
    const parsed = createBusinessTransactionSchema.safeParse({
      date,
      description,
      counterparty,
      category,
      amount: amount.trim() === '' ? NaN : Number(amount),
      type,
      accountName: resolvedAccount,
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

    addBusinessTransaction(parsed.data);
    setDescription('');
    setCounterparty('');
    setAmount('');
    setErrors({});
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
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
              Revenue / Inflow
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
                Description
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
                Client / Vendor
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
                Amount (₹)
              </label>
              <Input
                id="btx-amt"
                type="number"
                min="1"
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
                onChange={(e) => setCategory(e.target.value as BusinessTransaction['category'])}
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
                Company Account
              </label>
              <select
                id="btx-acc"
                value={accountName || activeBusiness.accounts[0]?.name || ''}
                onChange={(e) => setAccountName(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                {activeBusiness.accounts.map((a) => (
                  <option key={a.id} value={a.name}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Entry</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AddInvoiceDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { activeBusiness, addCompanyInvoice } = useFinanceStore();
  const [invoiceNumber, setInvoiceNumber] = useState(
    `INV-${1027 + activeBusiness.invoices.length}`
  );
  const [clientName, setClientName] = useState('');
  const [dueDate, setDueDate] = useState('2025-06-15');
  const [amount, setAmount] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createInvoiceSchema.safeParse({
      invoiceNumber,
      clientName,
      dueDate,
      amount: amount.trim() === '' ? NaN : Number(amount),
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

    addCompanyInvoice(parsed.data);
    setClientName('');
    setAmount('');
    setInvoiceNumber(`INV-${1028 + activeBusiness.invoices.length}`);
    setErrors({});
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Create Client Invoice</DialogTitle>
          <DialogDescription>
            Issue a new receivable invoice under {activeBusiness.name}.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="inv-num" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Invoice Number
              </label>
              <Input
                id="inv-num"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                className="font-mono"
              />
              {errors.invoiceNumber && <p className="mt-1 text-xs text-rose-500">{errors.invoiceNumber}</p>}
            </div>

            <div>
              <label htmlFor="inv-due" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Due Date
              </label>
              <Input
                id="inv-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label htmlFor="inv-client" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Client Name
            </label>
            <Input
              id="inv-client"
              placeholder="e.g., Quantum Cloud India"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
            />
            {errors.clientName && <p className="mt-1 text-xs text-rose-500">{errors.clientName}</p>}
          </div>

          <div>
            <label htmlFor="inv-amount" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Invoice Amount (₹)
            </label>
            <Input
              id="inv-amount"
              type="number"
              min="1"
              placeholder="75000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="font-mono tabular-nums"
            />
            {errors.amount && <p className="mt-1 text-xs text-rose-500">{errors.amount}</p>}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">Issue Invoice</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
