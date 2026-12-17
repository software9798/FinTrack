import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Edit3,
  History,
  Landmark,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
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
import type { BusinessAccount } from '../../types/business';
import { BusinessPageHeader, formatMoneyForCompany } from './BusinessPageHeader';

const ACCOUNT_TYPE_LABELS: Record<BusinessAccount['accountType'], string> = {
  current: 'Bank Current Account',
  reserve: 'Bank Reserve / Treasury',
  cash: 'Business Cash / Petty Cash',
  merchant: 'Merchant Settlement',
  corporate_card: 'Corporate Card',
};

export function BusinessAccountsPage() {
  const {
    activeBusiness,
    addBusinessAccount,
    updateBusinessAccount,
    archiveBusinessAccount,
    restoreBusinessAccount,
  } = useFinanceStore();

  const [showArchived, setShowArchived] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BusinessAccount | null>(null);
  const [historyAccount, setHistoryAccount] = useState<BusinessAccount | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<BusinessAccount | null>(null);

  const [name, setName] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountType, setAccountType] = useState<BusinessAccount['accountType']>('current');
  const [maskedNumber, setMaskedNumber] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const activeAccounts = useMemo(
    () => activeBusiness.accounts.filter((a) => !a.archived),
    [activeBusiness.accounts]
  );
  const archivedAccounts = useMemo(
    () => activeBusiness.accounts.filter((a) => a.archived),
    [activeBusiness.accounts]
  );

  const totalBankBalance = useMemo(
    () =>
      activeAccounts
        .filter((a) => a.accountType !== 'cash')
        .reduce((s, a) => s + a.balance, 0),
    [activeAccounts]
  );
  const totalCashBalance = useMemo(
    () =>
      activeAccounts
        .filter((a) => a.accountType === 'cash')
        .reduce((s, a) => s + a.balance, 0),
    [activeAccounts]
  );
  const combinedBalance = totalBankBalance + totalCashBalance;

  const historyTransactions = useMemo(() => {
    if (!historyAccount) return [];
    return activeBusiness.transactions.filter(
      (tx) =>
        tx.accountId === historyAccount.id ||
        tx.accountName === historyAccount.name ||
        tx.transferToAccountName === historyAccount.name
    );
  }, [activeBusiness.transactions, historyAccount]);

  const openAddModal = () => {
    setEditingAccount(null);
    setName('');
    setBankName('');
    setAccountType('current');
    setMaskedNumber('');
    setOpeningBalance('');
    setFormOpen(true);
  };

  const openEditModal = (acc: BusinessAccount) => {
    setEditingAccount(acc);
    setName(acc.name);
    setBankName(acc.bankName);
    setAccountType(acc.accountType);
    setMaskedNumber(acc.maskedNumber);
    setOpeningBalance(String(acc.balance));
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (name.trim().length < 2) {
      toast.error('Please enter a valid account name.');
      return;
    }
    setSubmitting(true);
    try {
      let ok = false;
      if (editingAccount) {
        ok = await updateBusinessAccount(editingAccount.id, {
          name: name.trim(),
          bankName: bankName.trim() || (accountType === 'cash' ? 'Company Cash Vault' : 'Corporate Bank'),
          accountType,
          maskedNumber: maskedNumber.trim() || editingAccount.maskedNumber,
        });
      } else {
        const bal = openingBalance.trim() === '' ? 0 : Number(openingBalance);
        if (!Number.isFinite(bal) || bal < 0) {
          toast.error('Opening balance must be zero or positive.');
          return;
        }
        const created = await addBusinessAccount({
          name: name.trim(),
          bankName: bankName.trim() || (accountType === 'cash' ? 'Company Cash Vault' : 'Corporate Bank'),
          accountType,
          maskedNumber: maskedNumber.trim() || undefined,
          openingBalance: bal,
        });
        ok = Boolean(created);
      }
      if (ok) setFormOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestore = async (accountId: string) => {
    if (restoringId) return;
    setRestoringId(accountId);
    try {
      await restoreBusinessAccount(accountId);
    } finally {
      setRestoringId(null);
    }
  };

  const displayList = showArchived ? archivedAccounts : activeAccounts;

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Landmark}
        title="Business Accounts"
        subtitle="Manage corporate bank accounts, cash drawers, live balances, and per-account transaction history"
        action={
          <div className="flex items-center gap-2">
            {archivedAccounts.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowArchived((v) => !v)}
              >
                {showArchived
                  ? `Active (${activeAccounts.length})`
                  : `Archived (${archivedAccounts.length})`}
              </Button>
            )}
            <Button type="button" size="sm" onClick={openAddModal}>
              <Plus className="h-4 w-4" />
              Add Account
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Business Cash & Bank</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatMoneyForCompany(combinedBalance, activeBusiness.currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Across {activeAccounts.length} active account(s)
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Bank & Merchant Accounts</p>
          <p className="mt-1 font-mono text-2xl font-bold text-violet-600 dark:text-violet-300 tabular-nums">
            {formatMoneyForCompany(totalBankBalance, activeBusiness.currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Current, reserve & settlement rails
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Cash Accounts</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatMoneyForCompany(totalCashBalance, activeBusiness.currency)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Office petty cash & counter registers
          </p>
        </Card>
      </div>

      {displayList.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {showArchived
              ? 'No archived business accounts.'
              : `No active business accounts configured for ${activeBusiness.name}.`}
          </p>
          {!showArchived && (
            <Button type="button" size="sm" className="mt-3" onClick={openAddModal}>
              <Plus className="h-4 w-4" />
              Add First Bank or Cash Account
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {displayList.map((acc) => {
            const txCount = activeBusiness.transactions.filter(
              (tx) =>
                tx.accountId === acc.id ||
                tx.accountName === acc.name ||
                tx.transferToAccountName === acc.name
            ).length;
            const isCash = acc.accountType === 'cash';

            return (
              <Card key={acc.id} className="flex flex-col justify-between p-5">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          isCash
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-violet-500/15 text-violet-600 dark:text-violet-300'
                        }`}
                      >
                        {isCash ? <Banknote className="h-4 w-4" /> : <Landmark className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {acc.name}
                        </p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {acc.bankName} · {acc.maskedNumber}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-md bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-violet-700 dark:text-violet-300">
                      {acc.accountType.replace('_', ' ')}
                    </span>
                  </div>

                  <div className="mt-5 flex items-baseline justify-between">
                    <span className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                      {formatMoneyForCompany(acc.balance, activeBusiness.currency)}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {txCount} ledger {txCount === 1 ? 'entry' : 'entries'}
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-violet-400/15">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setHistoryAccount(acc)}
                  >
                    <History className="h-3.5 w-3.5" />
                    History
                  </Button>
                  <div className="flex items-center gap-1.5">
                    {!acc.archived ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => openEditModal(acc)}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={activeAccounts.length <= 1}
                          onClick={() => setArchiveTarget(acc)}
                          className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={restoringId === acc.id}
                        onClick={() => void handleRestore(acc.id)}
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

      {/* Add / Edit Account Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingAccount ? 'Edit Business Account' : 'Add Business Account'}
            </DialogTitle>
            <DialogDescription>
              {editingAccount
                ? `Update bank or cash account settings for ${activeBusiness.name}.`
                : `Create a bank or cash account strictly scoped to ${activeBusiness.name}.`}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="ba-name" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Account Name *
              </label>
              <Input
                id="ba-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., HDFC Corporate Current / Office Petty Cash"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="ba-type" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Account Type
                </label>
                <select
                  id="ba-type"
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value as BusinessAccount['accountType'])}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  {(Object.keys(ACCOUNT_TYPE_LABELS) as BusinessAccount['accountType'][]).map(
                    (key) => (
                      <option key={key} value={key}>
                        {ACCOUNT_TYPE_LABELS[key]}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ba-bank" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Bank / Institution
                </label>
                <Input
                  id="ba-bank"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder={accountType === 'cash' ? 'Office Safe / Register' : 'e.g., ICICI Bank'}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="ba-mask" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Account Number / Tag
                </label>
                <Input
                  id="ba-mask"
                  value={maskedNumber}
                  onChange={(e) => setMaskedNumber(e.target.value)}
                  placeholder="e.g., •••• 4418 or CASH-01"
                  className="font-mono"
                />
              </div>

              {!editingAccount && (
                <div className="space-y-1.5">
                  <label htmlFor="ba-bal" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Opening Balance ({activeBusiness.currency})
                  </label>
                  <Input
                    id="ba-bal"
                    type="number"
                    min="0"
                    step="0.01"
                    value={openingBalance}
                    onChange={(e) => setOpeningBalance(e.target.value)}
                    placeholder="100000"
                    className="font-mono tabular-nums"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" disabled={submitting} onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Saving...' : editingAccount ? 'Save Account' : 'Create Account'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Account Transaction History Modal */}
      <Dialog open={Boolean(historyAccount)} onOpenChange={(o) => !o && setHistoryAccount(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{historyAccount?.name} — Transaction History</DialogTitle>
            <DialogDescription>
              {historyAccount?.bankName} ({historyAccount?.maskedNumber}) · Current balance:{' '}
              {formatMoneyForCompany(historyAccount?.balance ?? 0, activeBusiness.currency)}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[420px] overflow-y-auto">
            {historyTransactions.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No transactions recorded on this account yet.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-violet-400/15 dark:text-slate-400">
                    <th className="pb-2 font-medium">Date</th>
                    <th className="pb-2 font-medium">Description</th>
                    <th className="pb-2 font-medium">Category</th>
                    <th className="pb-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-violet-400/10">
                  {historyTransactions.map((tx) => {
                    const isTransfer = tx.type === 'transfer' || tx.isInternalTransfer;
                    const isTransferInbound =
                      isTransfer && tx.transferToAccountName === historyAccount?.name;
                    const isIncome = tx.type === 'income';
                    return (
                      <tr key={tx.id}>
                        <td className="py-2.5 pr-2 font-mono text-slate-500 dark:text-slate-400">
                          {tx.date}
                        </td>
                        <td className="py-2.5 pr-2 font-medium text-slate-900 dark:text-white">
                          <span className="inline-flex items-center gap-1.5">
                            {isTransfer ? (
                              <ArrowLeftRight className="h-3.5 w-3.5 text-cyan-500" />
                            ) : isIncome ? (
                              <ArrowUpRight className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <ArrowDownLeft className="h-3.5 w-3.5 text-rose-500" />
                            )}
                            {tx.description}
                          </span>
                        </td>
                        <td className="py-2.5 pr-2 text-slate-500 dark:text-slate-400">
                          {tx.category}
                        </td>
                        <td
                          className={`py-2.5 text-right font-mono font-semibold tabular-nums ${
                            isTransfer
                              ? 'text-cyan-600 dark:text-cyan-400'
                              : isIncome
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {isTransfer
                            ? `${isTransferInbound ? '+' : '-'}${formatMoneyForCompany(
                                tx.amount,
                                activeBusiness.currency
                              )}`
                            : formatMoneyForCompany(
                                isIncome ? tx.amount : -tx.amount,
                                activeBusiness.currency,
                                { showSign: true }
                              )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(o) => !o && setArchiveTarget(null)}
        title={`Archive ${archiveTarget?.name ?? 'Account'}?`}
        description="Archived accounts are excluded from active balances and new payment dropdowns, but all historical transactions stay intact."
        confirmLabel="Archive Account"
        variant="danger"
        onConfirm={() => {
          if (archiveTarget) return archiveBusinessAccount(archiveTarget.id);
        }}
      />
    </div>
  );
}
