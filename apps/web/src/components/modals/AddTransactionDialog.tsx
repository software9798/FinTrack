import React, { useEffect, useMemo, useState } from 'react';
import { Paperclip, Plus, Wallet } from 'lucide-react';
import {
  createPersonalCategorySchema,
  createTransactionSchema,
} from '../../../../api/src/validators/financeSchemas';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { Transaction, TransactionType } from '../../types/finance';
import { formatINR } from '../../utils/financeCalculations';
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
  return new Date().toISOString().slice(0, 10);
}

export function AddTransactionDialog({
  open,
  onOpenChange,
  initialAccountId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialAccountId?: string;
}) {
  const {
    accounts,
    personalCategories,
    addTransaction,
    addCategory,
    navigate,
  } = useFinanceStore();

  const activePersonalAccounts = useMemo(
    () => accounts.filter((a) => a.workspace === 'personal' && !a.archived),
    [accounts]
  );

  const [type, setType] = useState<TransactionType>('expense');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [merchant, setMerchant] = useState('');
  const [category, setCategory] = useState('Food');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [receiptName, setReceiptName] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Quick inline custom category creation
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryColor, setNewCategoryColor] = useState('#8B5CF6');
  const [newCategoryError, setNewCategoryError] = useState<string | null>(null);

  const categoryOptions = useMemo(
    () => personalCategories.filter((c) => c.kind === type),
    [personalCategories, type]
  );

  useEffect(() => {
    if (!open) return;
    const preferred =
      (initialAccountId &&
        activePersonalAccounts.find((a) => a.id === initialAccountId)?.id) ||
      activePersonalAccounts[0]?.id ||
      '';
    setAccountId(preferred);
  }, [open, initialAccountId, activePersonalAccounts]);

  useEffect(() => {
    if (
      categoryOptions.length > 0 &&
      !categoryOptions.some((c) => c.name === category)
    ) {
      setCategory(categoryOptions[0].name);
    }
  }, [categoryOptions, category]);

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    const matching = personalCategories.filter((c) => c.kind === nextType);
    if (matching.length > 0) {
      setCategory(matching[0].name);
    }
  };

  const resetForm = () => {
    setType('expense');
    setDate(todayIso());
    setDescription('');
    setMerchant('');
    setCategory(
      personalCategories.find((c) => c.kind === 'expense')?.name ?? 'Food'
    );
    setAmount('');
    setNotes('');
    setReceiptName('');
    setReceiptUrl('');
    setAddingCategory(false);
    setNewCategoryName('');
    setNewCategoryError(null);
    setErrors({});
  };

  const handleQuickCreateCategory = async () => {
    const parsed = createPersonalCategorySchema.safeParse({
      name: newCategoryName,
      kind: type,
      colorHex: newCategoryColor,
    });
    if (!parsed.success) {
      setNewCategoryError(
        parsed.error.issues[0]?.message ?? 'Enter a valid category name.'
      );
      return;
    }
    const created = await addCategory(parsed.data);
    if (created) {
      setCategory(created.name);
      setNewCategoryName('');
      setNewCategoryError(null);
      setAddingCategory(false);
    }
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setReceiptName(file.name);
    const safeSlug = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    setReceiptUrl(`/uploads/receipts/${Date.now()}-${safeSlug}`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const numericAmount = amount.trim() === '' ? NaN : Number(amount);
    const selectedAccount = activePersonalAccounts.find((a) => a.id === accountId);

    const parsed = createTransactionSchema.safeParse({
      date,
      description,
      merchant,
      category,
      amount: numericAmount,
      type,
      accountId: selectedAccount?.id,
      accountName: selectedAccount?.name ?? 'Cash Wallet (Unassigned)',
      workspace: 'personal',
      notes: notes.trim() || undefined,
      receiptName: receiptName.trim() || undefined,
      receiptUrl: receiptUrl.trim() || undefined,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const saved = await addTransaction(parsed.data);
      if (saved !== false) {
        resetForm();
        onOpenChange(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add Personal Transaction</DialogTitle>
          <DialogDescription>
            Record income or an expense in your Personal Finance workspace. Account balances, budgets, and charts update immediately.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.05]">
            <button
              type="button"
              onClick={() => handleTypeChange('expense')}
              className={`rounded-lg py-2 text-sm font-semibold transition-all cursor-pointer ${
                type === 'expense'
                  ? 'bg-rose-500 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              Expense
            </button>
            <button
              type="button"
              onClick={() => handleTypeChange('income')}
              className={`rounded-lg py-2 text-sm font-semibold transition-all cursor-pointer ${
                type === 'income'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              Income
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="tx-description"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Description
              </label>
              <Input
                id="tx-description"
                placeholder={type === 'income' ? 'e.g., Monthly Salary' : 'e.g., Weekly Groceries'}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              {errors.description && (
                <p className="mt-1 text-xs text-rose-500">{errors.description}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="tx-merchant"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                {type === 'income' ? 'Payer / Source' : 'Merchant / Payee'}
              </label>
              <Input
                id="tx-merchant"
                placeholder={type === 'income' ? 'e.g., Employer Pvt Ltd' : 'e.g., FreshMart'}
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
              />
              {errors.merchant && (
                <p className="mt-1 text-xs text-rose-500">{errors.merchant}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="tx-amount"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Amount (₹)
              </label>
              <Input
                id="tx-amount"
                type="number"
                min="0.01"
                step="0.01"
                placeholder="2500"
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
                htmlFor="tx-date"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Date
              </label>
              <Input
                id="tx-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
              {errors.date && <p className="mt-1 text-xs text-rose-500">{errors.date}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="tx-category"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Category
                </label>
                <button
                  type="button"
                  onClick={() => setAddingCategory((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-600 hover:underline dark:text-cyan-400 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  New Category
                </button>
              </div>
              <select
                id="tx-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500/70 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </select>
              {errors.category && (
                <p className="mt-1 text-xs text-rose-500">{errors.category}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="tx-account"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Personal Account
              </label>
              {activePersonalAccounts.length > 0 ? (
                <select
                  id="tx-account"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500/70 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
                >
                  {activePersonalAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatINR(acc.balance)})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex min-h-10 items-center justify-between gap-2 rounded-xl border border-dashed border-amber-400/60 bg-amber-50/70 px-3 py-1.5 text-xs text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-200">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Wallet className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">No account yet</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      navigate('/accounts');
                    }}
                    className="shrink-0 font-semibold text-violet-700 hover:underline dark:text-cyan-300 cursor-pointer"
                  >
                    Add Account
                  </button>
                </div>
              )}
            </div>
          </div>

          {addingCategory && (
            <div className="rounded-xl border border-violet-300/60 bg-violet-50/60 p-3 dark:border-violet-400/30 dark:bg-violet-500/10">
              <p className="mb-2 text-xs font-semibold text-slate-800 dark:text-white">
                Add Custom {type === 'income' ? 'Income' : 'Expense'} Category
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="New category name"
                  placeholder="e.g., Healthcare"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  className="h-9 flex-1 min-w-[140px]"
                />
                <input
                  type="color"
                  aria-label="Category color"
                  value={newCategoryColor}
                  onChange={(e) => setNewCategoryColor(e.target.value)}
                  className="h-9 w-10 cursor-pointer rounded-lg border border-slate-200 bg-transparent p-0.5 dark:border-violet-400/25"
                />
                <Button type="button" size="sm" onClick={handleQuickCreateCategory}>
                  Add
                </Button>
              </div>
              {newCategoryError && (
                <p className="mt-1 text-xs text-rose-500">{newCategoryError}</p>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="tx-notes"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Notes (Optional)
            </label>
            <Input
              id="tx-notes"
              placeholder="Memo, invoice ref, or reimbursement note"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-violet-400/20 dark:bg-white/[0.02]">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                <Paperclip className="h-3.5 w-3.5 text-violet-500 dark:text-cyan-400" />
                Attach Receipt (Optional)
              </span>
              <label className="cursor-pointer text-[11px] font-semibold text-violet-600 hover:underline dark:text-cyan-400">
                Choose File
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={handleFilePicked}
                  className="sr-only"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Input
                aria-label="Receipt file name"
                placeholder="Receipt file name (e.g., bill.pdf)"
                value={receiptName}
                onChange={(e) => setReceiptName(e.target.value)}
                className="h-9 text-xs"
              />
              <Input
                aria-label="Receipt URL or path"
                placeholder="https://... or /uploads/bill.pdf"
                value={receiptUrl}
                onChange={(e) => setReceiptUrl(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
            {errors.receiptUrl && (
              <p className="mt-1 text-xs text-rose-500">{errors.receiptUrl}</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Transaction'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditTransactionDialog({
  transaction,
  onClose,
}: {
  transaction: Transaction | null;
  onClose: () => void;
}) {
  const { accounts, personalCategories, editTransaction } = useFinanceStore();

  const activePersonalAccounts = useMemo(
    () => accounts.filter((a) => a.workspace === 'personal' && !a.archived),
    [accounts]
  );

  const [type, setType] = useState<TransactionType>('expense');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [merchant, setMerchant] = useState('');
  const [category, setCategory] = useState('Food');
  const [amount, setAmount] = useState('');
  const [accountName, setAccountName] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!transaction) return;
    setType(transaction.type);
    setDate(transaction.date);
    setDescription(transaction.description);
    setMerchant(transaction.merchant);
    setCategory(transaction.category);
    setAmount(String(transaction.amount));
    setAccountName(transaction.accountName);
    setNotes(transaction.notes ?? '');
    setErrors({});
  }, [transaction]);

  const categoryOptions = useMemo(() => {
    const matching = personalCategories.filter((c) => c.kind === type);
    if (category && !matching.some((c) => c.name === category)) {
      return [
        ...matching,
        { id: 'current-cat', name: category, kind: type, colorHex: '#8B5CF6' },
      ];
    }
    return matching;
  }, [personalCategories, type, category]);

  if (!transaction) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const numericAmount = amount.trim() === '' ? NaN : Number(amount);

    const parsed = createTransactionSchema.safeParse({
      date,
      description,
      merchant,
      category,
      amount: numericAmount,
      type,
      accountName: accountName || transaction.accountName,
      workspace: 'personal',
      notes: notes.trim() || undefined,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const saved = await editTransaction(transaction.id, {
        date: parsed.data.date,
        description: parsed.data.description,
        merchant: parsed.data.merchant,
        category: parsed.data.category,
        amount: parsed.data.amount,
        type: parsed.data.type,
        accountName: parsed.data.accountName,
        notes: parsed.data.notes,
      });
      if (saved !== false) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={Boolean(transaction)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Transaction</DialogTitle>
          <DialogDescription>
            Updating amount, type, or account automatically recalculates affected account balances and monthly budgets.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.05]">
            <button
              type="button"
              onClick={() => setType('expense')}
              className={`rounded-lg py-2 text-sm font-semibold transition-all cursor-pointer ${
                type === 'expense'
                  ? 'bg-rose-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Expense
            </button>
            <button
              type="button"
              onClick={() => setType('income')}
              className={`rounded-lg py-2 text-sm font-semibold transition-all cursor-pointer ${
                type === 'income'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Income
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-tx-description"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Description
              </label>
              <Input
                id="edit-tx-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              {errors.description && (
                <p className="mt-1 text-xs text-rose-500">{errors.description}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="edit-tx-merchant"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Merchant / Payer
              </label>
              <Input
                id="edit-tx-merchant"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
              />
              {errors.merchant && (
                <p className="mt-1 text-xs text-rose-500">{errors.merchant}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-tx-amount"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Amount (₹)
              </label>
              <Input
                id="edit-tx-amount"
                type="number"
                min="0.01"
                step="0.01"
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
                htmlFor="edit-tx-date"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Date
              </label>
              <Input
                id="edit-tx-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
              {errors.date && <p className="mt-1 text-xs text-rose-500">{errors.date}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-tx-category"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Category
              </label>
              <select
                id="edit-tx-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
              >
                {categoryOptions.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-tx-account"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Personal Account
              </label>
              <select
                id="edit-tx-account"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
              >
                {!activePersonalAccounts.some((a) => a.name === accountName) && (
                  <option value={accountName}>{accountName}</option>
                )}
                {activePersonalAccounts.map((acc) => (
                  <option key={acc.id} value={acc.name}>
                    {acc.name} ({formatINR(acc.balance)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-tx-notes"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Notes
            </label>
            <Input
              id="edit-tx-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Updating...' : 'Update Transaction'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
