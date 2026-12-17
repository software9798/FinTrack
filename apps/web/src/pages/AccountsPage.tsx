import React, { useMemo, useState } from 'react';
import {
  Archive,
  Banknote,
  Building2,
  CreditCard,
  History,
  Landmark,
  Pencil,
  PiggyBank,
  Plus,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import { createPersonalAccountSchema } from '../../../api/src/validators/financeSchemas';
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
import type { FinancialAccount } from '../types/finance';
import { formatINR } from '../utils/financeCalculations';

const ACCOUNT_ICONS: Record<
  FinancialAccount['accountType'],
  React.ComponentType<{ className?: string }>
> = {
  checking: Landmark,
  savings: PiggyBank,
  cash: Banknote,
  credit: CreditCard,
  investment: TrendingUp,
  business: Building2,
};

const ACCOUNT_TYPE_LABELS: Record<FinancialAccount['accountType'], string> = {
  checking: 'Bank / Checking',
  savings: 'Savings Account',
  cash: 'Cash Account',
  credit: 'Credit Card',
  investment: 'Investment',
  business: 'Business',
};

export function AccountsPage() {
  const {
    accounts,
    transactions,
    netWorth,
    addAccount,
    editAccount,
    archiveAccount,
    restoreAccount,
    setAddTxOpen,
  } = useFinanceStore();

  const [showArchived, setShowArchived] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<FinancialAccount | null>(null);
  const [historyAccount, setHistoryAccount] = useState<FinancialAccount | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<FinancialAccount | null>(null);

  // Add Account form state
  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('');
  const [accountType, setAccountType] =
    useState<'checking' | 'savings' | 'cash' | 'credit' | 'investment'>('checking');
  const [maskedNumber, setMaskedNumber] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Edit Account form state
  const [editName, setEditName] = useState('');
  const [editInstitution, setEditInstitution] = useState('');
  const [editType, setEditType] =
    useState<FinancialAccount['accountType']>('checking');
  const [editMasked, setEditMasked] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const personalAccounts = useMemo(
    () => accounts.filter((a) => a.workspace === 'personal'),
    [accounts]
  );

  const activeAccounts = useMemo(
    () => personalAccounts.filter((a) => !a.archived),
    [personalAccounts]
  );

  const archivedAccounts = useMemo(
    () => personalAccounts.filter((a) => a.archived),
    [personalAccounts]
  );

  const displayedAccounts = showArchived ? personalAccounts : activeAccounts;

  const historyTransactions = useMemo(() => {
    if (!historyAccount) return [];
    return transactions
      .filter(
        (t) =>
          t.workspace === 'personal' &&
          (t.accountId === historyAccount.id ||
            t.accountName.toLowerCase() === historyAccount.name.toLowerCase())
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [historyAccount, transactions]);

  const handleOpenAdd = (defaultType?: 'checking' | 'cash') => {
    setName('');
    setInstitution(defaultType === 'cash' ? 'Personal Cash' : '');
    setAccountType(defaultType ?? 'checking');
    setMaskedNumber('');
    setOpeningBalance('');
    setErrors({});
    setAddOpen(true);
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const parsed = createPersonalAccountSchema.safeParse({
      name,
      institution,
      accountType,
      maskedNumber: maskedNumber.trim() || undefined,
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
      const created = await addAccount(parsed.data);
      if (created) {
        setAddOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (acc: FinancialAccount) => {
    setEditingAccount(acc);
    setEditName(acc.name);
    setEditInstitution(acc.institution);
    setEditType(acc.accountType);
    setEditMasked(acc.maskedNumber);
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount || submitting) return;
    if (editName.trim().length < 2 || editInstitution.trim().length < 2) {
      setEditError('Account name and institution must be at least 2 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const saved = await editAccount(editingAccount.id, {
        name: editName,
        institution: editInstitution,
        accountType: editType,
        maskedNumber: editMasked,
      });
      if (saved) {
        setEditingAccount(null);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestoreAccount = async (accountId: string) => {
    if (restoringId) return;
    setRestoringId(accountId);
    try {
      await restoreAccount(accountId);
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Personal Accounts
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage your bank accounts, cash wallets, savings, and credit cards strictly within your Personal Finance workspace.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {archivedAccounts.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowArchived((v) => !v)}
            >
              {showArchived
                ? 'Hide Archived'
                : `Show Archived (${archivedAccounts.length})`}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleOpenAdd('cash')}
          >
            <Banknote className="h-4 w-4" />
            Add Cash Account
          </Button>
          <Button size="sm" onClick={() => handleOpenAdd('checking')}>
            <Plus className="h-4 w-4" />
            Add Bank Account
          </Button>
        </div>
      </div>

      {/* Live Personal Account Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Cash in Bank</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(netWorth.cashInBank)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Cash on Hand</p>
          <p className="mt-1 font-mono text-2xl font-bold text-cyan-600 dark:text-cyan-400 tabular-nums">
            {formatINR(netWorth.cashOnHand)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Savings Balance</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(netWorth.savingsBalance)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Accounts</p>
          <p className="mt-1 font-mono text-2xl font-bold text-violet-600 dark:text-violet-300 tabular-nums">
            {activeAccounts.length}
          </p>
          {netWorth.investmentBalance !== 0 && (
            <p className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              Investments: {formatINR(netWorth.investmentBalance)}
            </p>
          )}
        </Card>
      </div>

      {/* Empty State or Account Cards */}
      {displayedAccounts.length === 0 ? (
        <Card className="flex flex-col items-center justify-center p-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
            <Landmark className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">
            No personal accounts added yet
          </h2>
          <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Add your first bank account or cash wallet to track live balances, link income and expenses, and calculate your real net worth.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button onClick={() => handleOpenAdd('checking')}>
              <Plus className="h-4 w-4" />
              Add Bank Account
            </Button>
            <Button variant="secondary" onClick={() => handleOpenAdd('cash')}>
              <Banknote className="h-4 w-4" />
              Add Cash Account
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {displayedAccounts.map((acc) => {
            const Icon = ACCOUNT_ICONS[acc.accountType] ?? Landmark;
            const isCredit = acc.accountType === 'credit';
            const txCount = transactions.filter(
              (t) =>
                t.workspace === 'personal' &&
                t.status !== 'archived' &&
                (t.accountId === acc.id || t.accountName === acc.name)
            ).length;

            return (
              <Card
                key={acc.id}
                className={`flex flex-col justify-between p-5 ${
                  acc.archived ? 'opacity-65 border-dashed' : ''
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {acc.name}
                        </h3>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {acc.institution} · {acc.maskedNumber}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-medium text-slate-500 dark:text-violet-200/80">
                      {acc.archived ? 'Archived' : ACCOUNT_TYPE_LABELS[acc.accountType]}
                    </span>
                  </div>

                  <div className="mt-5 flex items-baseline justify-between">
                    <span
                      className={`font-mono text-2xl font-bold tabular-nums ${
                        isCredit
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {formatINR(acc.balance)}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {txCount} {txCount === 1 ? 'transaction' : 'transactions'}
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setHistoryAccount(acc)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-600 hover:underline dark:text-cyan-400 cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5" />
                    History
                  </button>

                  <div className="flex items-center gap-1">
                    {!acc.archived && (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(acc)}
                          aria-label={`Edit account ${acc.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setArchiveTarget(acc)}
                          aria-label={`Archive account ${acc.name}`}
                          className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          Archive
                        </Button>
                      </>
                    )}
                    {acc.archived && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={restoringId === acc.id}
                        onClick={() => void handleRestoreAccount(acc.id)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {restoringId === acc.id ? 'Restoring...' : 'Restore'}
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add Account Modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add Personal Account</DialogTitle>
            <DialogDescription>
              Create a bank, savings, cash wallet, credit card, or investment account in your Personal Finance workspace.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateAccount} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="acc-name"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Account Name
              </label>
              <Input
                id="acc-name"
                placeholder="e.g., HDFC Salary Account or Daily Cash Wallet"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              {errors.name && <p className="mt-1 text-xs text-rose-500">{errors.name}</p>}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="acc-type"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Account Type
                </label>
                <select
                  id="acc-type"
                  value={accountType}
                  onChange={(e) =>
                    setAccountType(
                      e.target.value as
                        | 'checking'
                        | 'savings'
                        | 'cash'
                        | 'credit'
                        | 'investment'
                    )
                  }
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
                >
                  <option value="checking">Bank / Checking</option>
                  <option value="savings">Savings Account</option>
                  <option value="cash">Cash Account</option>
                  <option value="credit">Credit Card</option>
                  <option value="investment">Investment Account</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="acc-institution"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Bank / Institution
                </label>
                <Input
                  id="acc-institution"
                  placeholder="e.g., HDFC Bank or Cash"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                />
                {errors.institution && (
                  <p className="mt-1 text-xs text-rose-500">{errors.institution}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="acc-opening-balance"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Opening Balance (₹)
                </label>
                <Input
                  id="acc-opening-balance"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="50000"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="font-mono tabular-nums"
                />
                {errors.openingBalance && (
                  <p className="mt-1 text-xs text-rose-500">{errors.openingBalance}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="acc-masked"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Last 4 Digits / Label
                </label>
                <Input
                  id="acc-masked"
                  placeholder="e.g., •••• 4821"
                  value={maskedNumber}
                  onChange={(e) => setMaskedNumber(e.target.value)}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" disabled={submitting} onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Creating...' : 'Create Account'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Account Modal */}
      <Dialog
        open={Boolean(editingAccount)}
        onOpenChange={(o) => !o && setEditingAccount(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Account</DialogTitle>
            <DialogDescription>
              Update account details. Balance remains synced with your recorded transactions.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div>
              <label
                htmlFor="edit-acc-name"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Account Name
              </label>
              <Input
                id="edit-acc-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="edit-acc-type"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Account Type
                </label>
                <select
                  id="edit-acc-type"
                  value={editType}
                  onChange={(e) =>
                    setEditType(e.target.value as FinancialAccount['accountType'])
                  }
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
                >
                  <option value="checking">Bank / Checking</option>
                  <option value="savings">Savings Account</option>
                  <option value="cash">Cash Account</option>
                  <option value="credit">Credit Card</option>
                  <option value="investment">Investment Account</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="edit-acc-inst"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Institution
                </label>
                <Input
                  id="edit-acc-inst"
                  value={editInstitution}
                  onChange={(e) => setEditInstitution(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="edit-acc-masked"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Masked Number / Label
              </label>
              <Input
                id="edit-acc-masked"
                value={editMasked}
                onChange={(e) => setEditMasked(e.target.value)}
              />
            </div>

            {editError && <p className="text-xs text-rose-500">{editError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setEditingAccount(null)}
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

      {/* Account Transaction History Modal */}
      <Dialog
        open={Boolean(historyAccount)}
        onOpenChange={(o) => !o && setHistoryAccount(null)}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {historyAccount?.name} · Transaction History
            </DialogTitle>
            <DialogDescription>
              Current balance:{' '}
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                {historyAccount ? formatINR(historyAccount.balance) : '₹0'}
              </span>{' '}
              · Opening balance:{' '}
              <span className="font-mono">
                {formatINR(historyAccount?.openingBalance ?? historyAccount?.balance ?? 0)}
              </span>
            </DialogDescription>
          </DialogHeader>

          {historyTransactions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center dark:border-violet-400/25">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No transactions recorded for this account yet.
              </p>
              <Button
                size="sm"
                className="mt-3"
                onClick={() => {
                  setHistoryAccount(null);
                  setAddTxOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Add Transaction
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">Date</th>
                    <th className="py-2 pr-3 font-medium">Description</th>
                    <th className="py-2 pr-3 font-medium">Category</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {historyTransactions.map((tx) => (
                    <tr
                      key={tx.id}
                      className={tx.status === 'archived' ? 'opacity-50 line-through' : ''}
                    >
                      <td className="py-2.5 pr-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {tx.date}
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-slate-900 dark:text-white">
                          {tx.description}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {tx.merchant}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-600 dark:text-slate-300">
                        {tx.category}
                      </td>
                      <td className="py-2.5 pr-3 text-xs capitalize text-slate-500 dark:text-slate-400">
                        {tx.status}
                      </td>
                      <td
                        className={`py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          tx.type === 'income'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatINR(tx.type === 'income' ? tx.amount : -tx.amount, {
                          showSign: true,
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Archive Account Confirmation */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(o) => !o && setArchiveTarget(null)}
        title={`Archive "${archiveTarget?.name ?? ''}"?`}
        description="Archived accounts are excluded from active balances and net worth calculations, while preserving historical transaction records. You can restore it anytime."
        confirmLabel="Archive Account"
        variant="destructive"
        onConfirm={() => {
          if (archiveTarget) return archiveAccount(archiveTarget.id);
        }}
      />
    </div>
  );
}
