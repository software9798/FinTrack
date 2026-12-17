import React, { useMemo, useState } from 'react';
import {
  Archive,
  Download,
  Eye,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Tag,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { createPersonalCategorySchema } from '../../../api/src/validators/financeSchemas';
import { EditTransactionDialog } from '../components/modals/AddTransactionDialog';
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
import type { Transaction } from '../types/finance';
import { buildSafeCsvRow } from '../utils/csvExport';
import { formatINR } from '../utils/financeCalculations';

export function TransactionsPage() {
  const {
    accounts,
    personalCategories,
    transactions,
    setAddTxOpen,
    archiveTransaction,
    addCategory,
    addTransactionAttachment,
    globalSearch,
  } = useFinanceStore();

  const [query, setQuery] = useState(globalSearch);
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  // Modals
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [detailTxId, setDetailTxId] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Transaction | null>(null);
  const [addCatOpen, setAddCatOpen] = useState(false);

  // Category creation state
  const [catName, setCatName] = useState('');
  const [catKind, setCatKind] = useState<'expense' | 'income'>('expense');
  const [catColor, setCatColor] = useState('#22D3EE');
  const [catError, setCatError] = useState<string | null>(null);

  // Receipt attach form inside detail modal
  const [attFileName, setAttFileName] = useState('');
  const [attUrl, setAttUrl] = useState('');
  const [attError, setAttError] = useState<string | null>(null);

  const personalAccounts = useMemo(
    () => accounts.filter((a) => a.workspace === 'personal'),
    [accounts]
  );

  const personalTransactions = useMemo(
    () => transactions.filter((t) => t.workspace === 'personal'),
    [transactions]
  );

  const detailTx = useMemo(
    () => personalTransactions.find((t) => t.id === detailTxId) ?? null,
    [personalTransactions, detailTxId]
  );

  const allCategoryNames = useMemo(() => {
    const set = new Set<string>(personalCategories.map((c) => c.name));
    for (const tx of personalTransactions) {
      set.add(tx.category);
    }
    return Array.from(set).sort();
  }, [personalCategories, personalTransactions]);

  const filtered = useMemo(() => {
    const q = (query || globalSearch).trim().toLowerCase();
    const minVal = minAmount.trim() !== '' ? Number(minAmount) : null;
    const maxVal = maxAmount.trim() !== '' ? Number(maxAmount) : null;

    return personalTransactions
      .filter((tx) => {
        if (!showArchived && tx.status === 'archived') return false;
        if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
        if (categoryFilter !== 'all' && tx.category !== categoryFilter) return false;
        if (accountFilter !== 'all' && tx.accountName !== accountFilter) return false;
        if (fromDate && tx.date < fromDate) return false;
        if (toDate && tx.date > toDate) return false;
        if (minVal !== null && Number.isFinite(minVal) && tx.amount < minVal) return false;
        if (maxVal !== null && Number.isFinite(maxVal) && tx.amount > maxVal) return false;
        if (!q) return true;
        return (
          tx.description.toLowerCase().includes(q) ||
          tx.merchant.toLowerCase().includes(q) ||
          tx.category.toLowerCase().includes(q) ||
          tx.accountName.toLowerCase().includes(q) ||
          (tx.notes?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [
    personalTransactions,
    query,
    globalSearch,
    showArchived,
    typeFilter,
    categoryFilter,
    accountFilter,
    fromDate,
    toDate,
    minAmount,
    maxAmount,
  ]);

  const activeFiltered = useMemo(
    () => filtered.filter((t) => t.status !== 'archived' && !t.isInternalTransfer),
    [filtered]
  );

  const totalIncome = activeFiltered
    .filter((t) => t.type === 'income')
    .reduce((s, t) => s + t.amount, 0);
  const totalExpense = activeFiltered
    .filter((t) => t.type === 'expense')
    .reduce((s, t) => s + t.amount, 0);

  const hasActiveFilters =
    Boolean(query.trim()) ||
    typeFilter !== 'all' ||
    categoryFilter !== 'all' ||
    accountFilter !== 'all' ||
    Boolean(fromDate) ||
    Boolean(toDate) ||
    Boolean(minAmount) ||
    Boolean(maxAmount) ||
    showArchived;

  const clearFilters = () => {
    setQuery('');
    setTypeFilter('all');
    setCategoryFilter('all');
    setAccountFilter('all');
    setFromDate('');
    setToDate('');
    setMinAmount('');
    setMaxAmount('');
    setShowArchived(false);
  };

  const handleExportCsv = () => {
    const header = [
      'Date',
      'Description',
      'Merchant',
      'Category',
      'Account',
      'Type',
      'Status',
      'Amount (INR)',
      'Notes',
    ];
    const rows = filtered.map((t) =>
      buildSafeCsvRow([
        t.date,
        t.description,
        t.merchant,
        t.category,
        t.accountName,
        t.type,
        t.status,
        t.type === 'income' ? t.amount : -t.amount,
        t.notes ?? '',
      ])
    );
    const csv = [buildSafeCsvRow(header), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fintrack-personal-transactions.csv';
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filtered.length} transactions to CSV`);
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createPersonalCategorySchema.safeParse({
      name: catName,
      kind: catKind,
      colorHex: catColor,
    });
    if (!parsed.success) {
      setCatError(parsed.error.issues[0]?.message ?? 'Enter a valid category name.');
      return;
    }
    const created = await addCategory(parsed.data);
    if (created) {
      setCatName('');
      setCatError(null);
      setAddCatOpen(false);
    }
  };

  const handleAttachReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailTx) return;
    if (attFileName.trim().length < 2) {
      setAttError('Enter a receipt file name.');
      return;
    }
    const cleanUrl =
      attUrl.trim() || `/uploads/receipts/${Date.now()}-${attFileName.trim().replace(/\s+/g, '_')}`;
    if (!/^https?:\/\//i.test(cleanUrl) && !cleanUrl.startsWith('/uploads/')) {
      setAttError('Receipt URL must start with https://, http://, or /uploads/.');
      return;
    }
    const saved = await addTransactionAttachment(detailTx.id, {
      fileName: attFileName.trim(),
      mimeType: cleanUrl.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg',
      fileSizeBytes: 145000,
      storageUrl: cleanUrl,
    });
    if (saved) {
      setAttFileName('');
      setAttUrl('');
      setAttError(null);
    }
  };

  const handleDetailFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAttFileName(file.name);
    setAttUrl(`/uploads/receipts/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Personal Transactions
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track income, expenses, custom categories, notes, and receipts with real-time balance updates.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setAddCatOpen(true)}>
            <Tag className="h-4 w-4" />
            Add Category
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button size="sm" onClick={() => setAddTxOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Transaction
          </Button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Filtered Income</p>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            +{formatINR(totalIncome)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Filtered Expenses</p>
          <p className="mt-1 font-mono text-xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            -{formatINR(totalExpense)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Net Cash Flow</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(totalIncome - totalExpense, { showSign: true })}
          </p>
        </Card>
      </div>

      {/* Filter Bar + Table */}
      <Card className="p-5">
        <div className="mb-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                aria-label="Search personal transactions"
                placeholder="Search description, merchant, category, notes..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
              />
            </div>

            <select
              aria-label="Filter by transaction type"
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(e.target.value as 'all' | 'income' | 'expense')
              }
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
            >
              <option value="all">All Types</option>
              <option value="income">Income Only</option>
              <option value="expense">Expense Only</option>
            </select>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
            >
              <option value="all">All Categories</option>
              {allCategoryNames.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by account"
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
            >
              <option value="all">All Accounts</option>
              {personalAccounts.map((acc) => (
                <option key={acc.id} value={acc.name}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <label htmlFor="tx-filter-from" className="text-slate-500 dark:text-slate-400">
                From
              </label>
              <Input
                id="tx-filter-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="h-9 w-36 text-xs"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="tx-filter-to" className="text-slate-500 dark:text-slate-400">
                To
              </label>
              <Input
                id="tx-filter-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="h-9 w-36 text-xs"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="tx-filter-min" className="text-slate-500 dark:text-slate-400">
                Min ₹
              </label>
              <Input
                id="tx-filter-min"
                type="number"
                min="0"
                placeholder="0"
                value={minAmount}
                onChange={(e) => setMinAmount(e.target.value)}
                className="h-9 w-28 font-mono text-xs tabular-nums"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="tx-filter-max" className="text-slate-500 dark:text-slate-400">
                Max ₹
              </label>
              <Input
                id="tx-filter-max"
                type="number"
                min="0"
                placeholder="Any"
                value={maxAmount}
                onChange={(e) => setMaxAmount(e.target.value)}
                className="h-9 w-28 font-mono text-xs tabular-nums"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="h-4 w-4 rounded accent-violet-600"
              />
              Show Archived
            </label>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 font-semibold text-violet-600 hover:underline dark:text-cyan-400 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Clear Filters
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Date</th>
                <th className="py-2.5 pr-3 font-medium">Description</th>
                <th className="py-2.5 pr-3 font-medium">Category</th>
                <th className="py-2.5 pr-3 font-medium">Account</th>
                <th className="py-2.5 pr-3 text-right font-medium">Amount</th>
                <th className="py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      {personalTransactions.length === 0
                        ? 'No personal transactions recorded yet'
                        : 'No transactions match your current filters'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {personalTransactions.length === 0
                        ? 'Record your first income or expense to populate your ledger, charts, and budgets.'
                        : 'Try adjusting the date range, amount bounds, or category filter.'}
                    </p>
                    {personalTransactions.length === 0 && (
                      <Button
                        size="sm"
                        className="mt-4"
                        onClick={() => setAddTxOpen(true)}
                      >
                        <Plus className="h-4 w-4" />
                        Add First Transaction
                      </Button>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((tx) => {
                  const isArchived = tx.status === 'archived';
                  const attachmentCount = tx.attachments?.length ?? 0;
                  return (
                    <tr
                      key={tx.id}
                      className={`hover:bg-slate-50 dark:hover:bg-white/[0.02] ${
                        isArchived ? 'opacity-55' : ''
                      }`}
                    >
                      <td className="py-3 pr-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {tx.date}
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-medium text-slate-900 dark:text-white ${
                              isArchived ? 'line-through' : ''
                            }`}
                          >
                            {tx.description}
                          </span>
                          {attachmentCount > 0 && (
                            <span
                              title={`${attachmentCount} receipt attached`}
                              className="inline-flex items-center gap-0.5 text-[11px] text-violet-600 dark:text-cyan-400"
                            >
                              <Paperclip className="h-3 w-3" />
                              {attachmentCount}
                            </span>
                          )}
                          {isArchived && (
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                              Archived
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {tx.merchant}
                          {tx.notes ? ` · ${tx.notes}` : ''}
                        </p>
                      </td>
                      <td className="py-3 pr-3 text-xs font-medium text-slate-700 dark:text-slate-300">
                        {tx.category}
                      </td>
                      <td className="py-3 pr-3 text-xs text-slate-500 dark:text-slate-400">
                        {tx.accountName}
                      </td>
                      <td
                        className={`py-3 pr-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          tx.type === 'income'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatINR(tx.type === 'income' ? tx.amount : -tx.amount, {
                          showSign: true,
                        })}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailTxId(tx.id)}
                            aria-label={`View details for ${tx.description}`}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {!isArchived && (
                            <>
                              <button
                                type="button"
                                onClick={() => setEditingTx(tx)}
                                aria-label={`Edit transaction ${tx.description}`}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-violet-50 hover:text-violet-600 dark:text-slate-400 dark:hover:bg-violet-500/15 dark:hover:text-violet-300 cursor-pointer"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setArchiveTarget(tx)}
                                aria-label={`Archive transaction ${tx.description}`}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400 cursor-pointer"
                              >
                                <Archive className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Edit Transaction Modal */}
      <EditTransactionDialog
        transaction={editingTx}
        onClose={() => setEditingTx(null)}
      />

      {/* Transaction Details & Receipts Modal */}
      <Dialog open={Boolean(detailTx)} onOpenChange={(o) => !o && setDetailTxId(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{detailTx?.description}</DialogTitle>
            <DialogDescription>
              {detailTx?.merchant} · {detailTx?.date} · {detailTx?.accountName}
            </DialogDescription>
          </DialogHeader>

          {detailTx && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-violet-400/20 dark:bg-white/[0.03]">
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Amount</p>
                  <p
                    className={`mt-0.5 font-mono text-lg font-bold tabular-nums ${
                      detailTx.type === 'income'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatINR(
                      detailTx.type === 'income' ? detailTx.amount : -detailTx.amount,
                      { showSign: true }
                    )}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Category & Status
                  </p>
                  <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                    {detailTx.category}{' '}
                    <span className="font-normal capitalize text-slate-500 dark:text-slate-400">
                      ({detailTx.status})
                    </span>
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Transaction Notes
                </p>
                <p className="mt-1 rounded-xl border border-slate-200/70 bg-slate-50/50 p-3 text-xs text-slate-600 dark:border-white/10 dark:bg-white/[0.02] dark:text-slate-300">
                  {detailTx.notes || 'No notes recorded for this transaction.'}
                </p>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Attached Receipts ({detailTx.attachments?.length ?? 0})
                </p>
                {detailTx.attachments && detailTx.attachments.length > 0 ? (
                  <ul className="mt-2 space-y-2">
                    {detailTx.attachments.map((att) => (
                      <li
                        key={att.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 px-3 py-2 text-xs dark:border-violet-400/20 dark:bg-white/[0.02]"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Paperclip className="h-3.5 w-3.5 shrink-0 text-violet-500 dark:text-cyan-400" />
                          <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                            {att.fileName}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400">
                          {att.mimeType}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    No receipts attached yet.
                  </p>
                )}

                {detailTx.status !== 'archived' && (
                  <form
                    onSubmit={handleAttachReceipt}
                    className="mt-3 space-y-2 rounded-xl border border-dashed border-slate-300 p-3 dark:border-violet-400/30"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        Attach Another Receipt
                      </span>
                      <label className="cursor-pointer text-[11px] font-semibold text-violet-600 hover:underline dark:text-cyan-400">
                        Browse File
                        <input
                          type="file"
                          accept="image/*,.pdf"
                          onChange={handleDetailFileChange}
                          className="sr-only"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Input
                        aria-label="Attachment file name"
                        placeholder="receipt-march.pdf"
                        value={attFileName}
                        onChange={(e) => setAttFileName(e.target.value)}
                        className="h-9 text-xs"
                      />
                      <Input
                        aria-label="Attachment URL"
                        placeholder="/uploads/receipt.pdf or https://..."
                        value={attUrl}
                        onChange={(e) => setAttUrl(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                    {attError && <p className="text-xs text-rose-500">{attError}</p>}
                    <div className="flex justify-end">
                      <Button type="submit" size="sm">
                        <Paperclip className="h-3.5 w-3.5" />
                        Attach Receipt
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add Custom Category Modal */}
      <Dialog open={addCatOpen} onOpenChange={setAddCatOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add Custom Category</DialogTitle>
            <DialogDescription>
              Create reusable income or expense categories for your Personal Finance transactions and budgets.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateCategory} className="space-y-4">
            <div>
              <label
                htmlFor="cat-name"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Category Name
              </label>
              <Input
                id="cat-name"
                placeholder="e.g., Fitness & Health"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="cat-kind"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Kind
                </label>
                <select
                  id="cat-kind"
                  value={catKind}
                  onChange={(e) => setCatKind(e.target.value as 'expense' | 'income')}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="cat-color"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Chart Color
                </label>
                <input
                  id="cat-color"
                  type="color"
                  value={catColor}
                  onChange={(e) => setCatColor(e.target.value)}
                  className="h-10 w-full cursor-pointer rounded-xl border border-slate-200 bg-transparent p-1 dark:border-violet-400/25"
                />
              </div>
            </div>

            {catError && <p className="text-xs text-rose-500">{catError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setAddCatOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Category</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Archive Transaction Confirmation */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(o) => !o && setArchiveTarget(null)}
        title={`Archive "${archiveTarget?.description ?? ''}"?`}
        description="Archiving this transaction reverses its impact on the linked account balance, monthly budget utilization, and charts while keeping an audit record."
        confirmLabel="Archive Transaction"
        variant="destructive"
        onConfirm={() => {
          if (archiveTarget) return archiveTransaction(archiveTarget.id);
        }}
      />
    </div>
  );
}
