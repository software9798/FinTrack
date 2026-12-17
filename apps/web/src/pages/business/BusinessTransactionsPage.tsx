import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Paperclip,
  Plus,
  Search,
  Tag,
  Trash2,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BUSINESS_EXPENSE_CATEGORY_LIST,
  BUSINESS_INCOME_CATEGORY_LIST,
} from '../../../../api/src/validators/financeSchemas';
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
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { BusinessTransaction } from '../../types/business';
import { resolveApiUrl } from '../../services/apiBaseUrl';
import {
  attachWorkspaceDocument,
  uploadWorkspaceDocument,
} from '../../services/documentApiClient';
import {
  BusinessPageHeader,
  formatMoneyForCompany,
  getTodayIso,
  isSafeDisplayUrl,
} from './BusinessPageHeader';

export function BusinessTransactionsPage() {
  const {
    activeBusiness,
    personalDataSource,
    retryBusinessSync,
    businessKpis,
    businessCashFlow,
    setAddBusinessTxOpen,
    addBusinessCategory,
    addBusinessTransfer,
    addBusinessTransactionAttachment,
    deleteBusinessTransaction,
  } = useFinanceStore();

  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [query, setQuery] = useState('');

  // Transfer modal state
  const [transferOpen, setTransferOpen] = useState(false);
  const [fromAccountId, setFromAccountId] = useState(activeBusiness.accounts[0]?.id ?? '');
  const [toAccountId, setToAccountId] = useState(
    activeBusiness.accounts[1]?.id ?? activeBusiness.accounts[0]?.id ?? ''
  );
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDate, setTransferDate] = useState(getTodayIso());
  const [transferNotes, setTransferNotes] = useState('');

  // Category modal state
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryKind, setNewCategoryKind] = useState<'income' | 'expense'>('expense');

  // Receipt modal state
  const [receiptTx, setReceiptTx] = useState<BusinessTransaction | null>(null);
  const [receiptUrlInput, setReceiptUrlInput] = useState('');
  const [receiptNameInput, setReceiptNameInput] = useState('');

  // Delete confirm & async locks
  const [deleteTarget, setDeleteTarget] = useState<BusinessTransaction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  const activeAccounts = useMemo(
    () => activeBusiness.accounts.filter((a) => !a.archived),
    [activeBusiness.accounts]
  );

  const allCategories = useMemo(() => {
    const set = new Set<string>([
      ...BUSINESS_INCOME_CATEGORY_LIST,
      ...BUSINESS_EXPENSE_CATEGORY_LIST,
      ...(activeBusiness.customIncomeCategories ?? []),
      ...(activeBusiness.customExpenseCategories ?? []),
      ...activeBusiness.transactions.map((t) => t.category),
    ]);
    return Array.from(set).sort();
  }, [activeBusiness]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeBusiness.transactions.filter((tx) => {
      if (tx.companyId !== activeBusiness.id) return false;
      if (typeFilter === 'transfer') {
        if (tx.type !== 'transfer' && !tx.isInternalTransfer) return false;
      } else if (typeFilter !== 'all') {
        if (tx.type !== typeFilter || tx.isInternalTransfer) return false;
      }
      if (categoryFilter !== 'all' && tx.category !== categoryFilter) return false;
      if (
        accountFilter !== 'all' &&
        tx.accountName !== accountFilter &&
        tx.transferToAccountName !== accountFilter
      ) {
        return false;
      }
      if (fromDate && tx.date < fromDate) return false;
      if (toDate && tx.date > toDate) return false;
      if (!q) return true;
      return (
        tx.description.toLowerCase().includes(q) ||
        tx.counterparty.toLowerCase().includes(q) ||
        tx.category.toLowerCase().includes(q) ||
        (tx.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [
    accountFilter,
    activeBusiness.id,
    activeBusiness.transactions,
    categoryFilter,
    fromDate,
    query,
    toDate,
    typeFilter,
  ]);

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const resolvedFrom = fromAccountId || activeAccounts[0]?.id || '';
    const resolvedTo = toAccountId || activeAccounts[1]?.id || '';
    const amt = Number(transferAmount);
    if (!resolvedFrom || !resolvedTo) {
      toast.error('At least two active business accounts are required for a transfer.');
      return;
    }
    if (resolvedFrom === resolvedTo) {
      toast.error('Source and destination accounts must be different.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Enter a valid positive transfer amount.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await addBusinessTransfer({
        fromAccountId: resolvedFrom,
        toAccountId: resolvedTo,
        amount: amt,
        date: transferDate || getTodayIso(),
        notes: transferNotes.trim() || undefined,
      });
      if (!ok) return;
      setTransferAmount('');
      setTransferNotes('');
      setTransferOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (newCategoryName.trim().length < 2) {
      toast.error('Category name must be at least 2 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await addBusinessCategory(newCategoryName.trim(), newCategoryKind);
      if (!ok) return;
      setNewCategoryName('');
      setCategoryOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file || !receiptTx || uploadingReceipt) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Receipt file must be under 2 MB.');
      return;
    }
    if (!/^(image\/(png|jpeg|webp|gif)|application\/pdf)$/i.test(file.type)) {
      toast.error('Only PNG, JPEG, WebP, GIF, or PDF receipts are supported.');
      return;
    }

    const isNumericDbWorkspace = /^[1-9]\d{0,19}$/.test(activeBusiness.id);
    const isNumericDbTx = /^[1-9]\d{0,19}$/.test(receiptTx.id);
    if (personalDataSource === 'mysql' && isNumericDbWorkspace && isNumericDbTx) {
      if (file.type === 'image/gif') {
        toast.error('Private document storage supports PNG, JPEG, WebP, or PDF receipts.');
        return;
      }
      setUploadingReceipt(true);
      try {
        const ws = {
          scope: 'business' as const,
          workspaceKey: `db:${activeBusiness.id}`,
          workspaceName: activeBusiness.name,
          currency: activeBusiness.currency ?? 'INR',
          authWorkspaceId: activeBusiness.id,
        };
        const uploaded = await uploadWorkspaceDocument(ws, {
          file,
          autoExtract: false,
          documentKind: file.type === 'application/pdf' ? 'BUSINESS_PURCHASE_INVOICE' : 'RECEIPT_IMAGE',
        });
        await attachWorkspaceDocument(ws, uploaded.document.id, {
          transactionId: receiptTx.id,
        });
        await retryBusinessSync();
        toast.success(`Attached "${file.name}" to transaction.`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to upload receipt file.');
      } finally {
        setUploadingReceipt(false);
      }
      return;
    }

    setUploadingReceipt(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        if (typeof reader.result === 'string') {
          await addBusinessTransactionAttachment(receiptTx.id, {
            fileName: file.name,
            mimeType: file.type,
            fileSizeBytes: file.size,
            storageUrl: reader.result,
          });
        }
      } finally {
        setUploadingReceipt(false);
      }
    };
    reader.onerror = () => {
      setUploadingReceipt(false);
      toast.error('Unable to read selected file.');
    };
    reader.readAsDataURL(file);
  };

  const handleAttachUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptTx || submitting) return;
    if (!isSafeDisplayUrl(receiptUrlInput)) {
      toast.error('Enter a valid https:// or http:// receipt URL.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await addBusinessTransactionAttachment(receiptTx.id, {
        fileName: receiptNameInput.trim() || 'Receipt Document',
        mimeType: receiptUrlInput.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/png',
        fileSizeBytes: 0,
        storageUrl: receiptUrlInput.trim(),
      });
      if (!ok) return;
      setReceiptUrlInput('');
      setReceiptNameInput('');
    } finally {
      setSubmitting(false);
    }
  };

  const currentReceiptTx = useMemo(() => {
    if (!receiptTx) return null;
    return activeBusiness.transactions.find((t) => t.id === receiptTx.id) ?? receiptTx;
  }, [activeBusiness.transactions, receiptTx]);

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Wallet}
        title="Business Transactions"
        subtitle="Company-only revenue, operating expenses, internal account transfers, custom categories, and receipt attachments"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setCategoryOpen(true)}>
              <Tag className="h-3.5 w-3.5" />
              Categories
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={activeAccounts.length < 2}
              onClick={() => {
                setFromAccountId(activeAccounts[0]?.id ?? '');
                setToAccountId(activeAccounts[1]?.id ?? '');
                setTransferOpen(true);
              }}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Account Transfer
            </Button>
            <Button type="button" size="sm" onClick={() => setAddBusinessTxOpen(true)}>
              <Plus className="h-4 w-4" />
              Record Entry
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Business Revenue</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatMoneyForCompany(businessKpis.totalRevenue, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Business Expenses</p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatMoneyForCompany(businessKpis.totalExpenses, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Net Operating Profit</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatMoneyForCompany(businessKpis.netProfit, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Internal Transfers (Excluded)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-cyan-600 dark:text-cyan-400 tabular-nums">
            {formatMoneyForCompany(
              businessCashFlow.excludedInternalTransferVolume,
              activeBusiness.currency
            )}
          </p>
        </Card>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search description, client, vendor, notes..."
              className="pl-9"
            />
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-violet-400/20 dark:bg-[#0D1330]">
            {(['all', 'income', 'expense', 'transfer'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTypeFilter(tab)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                  typeFilter === tab
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab === 'income' ? 'Revenue' : tab === 'transfer' ? 'Transfers' : tab}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
          >
            <option value="all">All Categories</option>
            {allCategories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by account"
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
          >
            <option value="all">All Accounts</option>
            {activeBusiness.accounts.map((a) => (
              <option key={a.id} value={a.name}>
                {a.name}
              </option>
            ))}
          </select>

          <Input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 text-xs"
          />

          <Input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 text-xs"
          />
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-violet-400/15 dark:text-slate-400">
                <th className="pb-2.5 font-medium">Date</th>
                <th className="pb-2.5 font-medium">Description</th>
                <th className="pb-2.5 font-medium">Counterparty</th>
                <th className="pb-2.5 font-medium">Category</th>
                <th className="pb-2.5 font-medium">Account</th>
                <th className="pb-2.5 font-medium">Receipts</th>
                <th className="pb-2.5 pr-3 text-right font-medium">Amount</th>
                <th className="pb-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-violet-400/10">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    No matching business transactions found for {activeBusiness.name}.
                  </td>
                </tr>
              ) : (
                filtered.map((tx) => {
                  const isTransfer = tx.type === 'transfer' || tx.isInternalTransfer;
                  const isIncome = tx.type === 'income';
                  const attCount = tx.attachments?.length ?? 0;

                  return (
                    <tr key={tx.id}>
                      <td className="py-3 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {tx.date}
                      </td>
                      <td className="py-3 pr-3 font-medium text-slate-900 dark:text-white">
                        <div className="flex items-center gap-2">
                          {isTransfer ? (
                            <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-cyan-500" />
                          ) : isIncome ? (
                            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          ) : (
                            <ArrowDownLeft className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                          )}
                          <div>
                            <p>{tx.description}</p>
                            {tx.notes && (
                              <p className="text-[11px] font-normal text-slate-400">{tx.notes}</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-xs text-slate-600 dark:text-slate-300">
                        {tx.counterparty}
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        <span
                          className={`rounded-md px-2 py-0.5 font-medium ${
                            isTransfer
                              ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-white/[0.06] dark:text-violet-200'
                          }`}
                        >
                          {tx.category}
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-xs text-slate-500 dark:text-slate-400">
                        {isTransfer && tx.transferToAccountName
                          ? `${tx.accountName} -> ${tx.transferToAccountName}`
                          : tx.accountName}
                      </td>
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={() => setReceiptTx(tx)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-violet-400/20 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <Paperclip className="h-3 w-3" />
                          {attCount > 0 ? `${attCount}` : 'Attach'}
                        </button>
                      </td>
                      <td
                        className={`py-3 pr-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          isTransfer
                            ? 'text-cyan-600 dark:text-cyan-400'
                            : isIncome
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {isTransfer
                          ? formatMoneyForCompany(tx.amount, activeBusiness.currency)
                          : formatMoneyForCompany(
                              isIncome ? tx.amount : -tx.amount,
                              activeBusiness.currency,
                              { showSign: true }
                            )}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          aria-label={`Remove ${tx.description}`}
                          onClick={() => setDeleteTarget(tx)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Internal Account Transfer Modal */}
      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record Internal Account Transfer</DialogTitle>
            <DialogDescription>
              Move funds between {activeBusiness.name} accounts. Transfers adjust account balances
              and are automatically excluded from Revenue, Expenses, P&amp;L, and Cash Flow totals.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleTransferSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="tr-from" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                From Account
              </label>
              <select
                id="tr-from"
                value={fromAccountId}
                onChange={(e) => setFromAccountId(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({formatMoneyForCompany(a.balance, activeBusiness.currency)})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tr-to" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                To Account
              </label>
              <select
                id="tr-to"
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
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
                <label htmlFor="tr-amt" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Amount ({activeBusiness.currency})
                </label>
                <Input
                  id="tr-amt"
                  type="number"
                  min="1"
                  step="0.01"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  placeholder="50000"
                  className="font-mono tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="tr-date" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Transfer Date
                </label>
                <Input
                  id="tr-date"
                  type="date"
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="tr-notes" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Notes (Optional)
              </label>
              <Input
                id="tr-notes"
                value={transferNotes}
                onChange={(e) => setTransferNotes(e.target.value)}
                placeholder="e.g., Treasury sweep for payroll reserve"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" disabled={submitting} onClick={() => setTransferOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Recording...' : 'Record Transfer'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Custom Income & Expense Categories Modal */}
      <Dialog open={categoryOpen} onOpenChange={setCategoryOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Business Categories</DialogTitle>
            <DialogDescription>
              Add custom income or expense categories for {activeBusiness.name}.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCategorySubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.05]">
              {(['income', 'expense'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setNewCategoryKind(kind)}
                  className={`rounded-lg py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                    newCategoryKind === kind
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {kind === 'income' ? 'Income Category' : 'Expense Category'}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cat-name" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Category Name
              </label>
              <Input
                id="cat-name"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="e.g., Cloud Hosting, Legal & Compliance, Licensing"
              />
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-xs dark:border-violet-400/15 dark:bg-[#111738]">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                Existing {newCategoryKind === 'income' ? 'Income' : 'Expense'} Categories
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(newCategoryKind === 'income'
                  ? [...BUSINESS_INCOME_CATEGORY_LIST, ...(activeBusiness.customIncomeCategories ?? [])]
                  : [...BUSINESS_EXPENSE_CATEGORY_LIST, ...(activeBusiness.customExpenseCategories ?? [])]
                ).map((cat) => (
                  <span
                    key={cat}
                    className="rounded-md bg-white px-2 py-0.5 text-[11px] text-slate-600 shadow-xs dark:bg-white/10 dark:text-slate-200"
                  >
                    {cat}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" disabled={submitting} onClick={() => setCategoryOpen(false)}>
                Close
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Adding...' : 'Add Category'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Receipt Attachments Modal */}
      <Dialog open={Boolean(currentReceiptTx)} onOpenChange={(o) => !o && setReceiptTx(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Receipt Attachments</DialogTitle>
            <DialogDescription>
              {currentReceiptTx?.description} ({currentReceiptTx?.date})
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <label
                htmlFor="biz-receipt-file"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Upload Receipt Image or PDF (max 2 MB)
              </label>
              <Input
                id="biz-receipt-file"
                type="file"
                disabled={uploadingReceipt}
                accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  e.target.value = '';
                  void handleFileUpload(picked);
                }}
              />
              {uploadingReceipt && (
                <p className="text-xs text-violet-600 dark:text-cyan-300">Uploading receipt...</p>
              )}
            </div>

            <form onSubmit={handleAttachUrl} className="space-y-2 border-t border-slate-200/70 pt-3 dark:border-violet-400/15">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Or link an external document URL
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Input
                  value={receiptNameInput}
                  onChange={(e) => setReceiptNameInput(e.target.value)}
                  placeholder="Label (e.g., AWS May Invoice)"
                />
                <Input
                  value={receiptUrlInput}
                  onChange={(e) => setReceiptUrlInput(e.target.value)}
                  placeholder="https://..."
                />
              </div>
              <Button type="submit" size="sm" variant="outline" disabled={submitting}>
                {submitting ? 'Attaching...' : 'Attach Link'}
              </Button>
            </form>

            <div className="space-y-2 border-t border-slate-200/70 pt-3 dark:border-violet-400/15">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Attached Files ({currentReceiptTx?.attachments?.length ?? 0})
              </p>
              {(currentReceiptTx?.attachments ?? []).length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No receipts attached to this entry yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {(currentReceiptTx?.attachments ?? []).map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200/80 px-3 py-2 text-xs dark:border-violet-400/15"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900 dark:text-white">
                          {att.fileName}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {att.mimeType} · Uploaded {att.uploadedAt}
                        </p>
                      </div>
                      {isSafeDisplayUrl(att.storageUrl) && (
                        <a
                          href={resolveApiUrl(att.storageUrl)}
                          download={att.fileName}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 font-semibold text-violet-600 hover:underline dark:text-cyan-400"
                        >
                          Open
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete Business Transaction?"
        description={`Removing "${deleteTarget?.description ?? ''}" will reverse its effect on the associated business account balance.`}
        confirmLabel="Delete Entry"
        variant="danger"
        onConfirm={() => {
          if (deleteTarget) return deleteBusinessTransaction(deleteTarget.id);
        }}
      />
    </div>
  );
}
