import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Landmark,
  Pencil,
  Plus,
  Scale,
  Trash2,
} from 'lucide-react';
import {
  createPersonalAssetSchema,
  createPersonalLiabilitySchema,
} from '../../../api/src/validators/financeSchemas';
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
import type { AssetLiabilityItem } from '../types/finance';
import { formatINR } from '../utils/financeCalculations';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function AssetsLiabilitiesPage() {
  const {
    accounts,
    assetsLiabilities,
    netWorth,
    addAsset,
    updateAssetValuation,
    deleteAsset,
    addLiability,
    updateLiabilityBalance,
    deleteLiability,
    navigate,
  } = useFinanceStore();

  const [addAssetOpen, setAddAssetOpen] = useState(false);
  const [addLiabilityOpen, setAddLiabilityOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<AssetLiabilityItem | null>(null);
  const [editingLiability, setEditingLiability] = useState<AssetLiabilityItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AssetLiabilityItem | null>(null);

  // Add Asset form
  const [assetName, setAssetName] = useState('');
  const [assetType, setAssetType] = useState('Real Estate');
  const [assetValue, setAssetValue] = useState('');
  const [assetLiquidity, setAssetLiquidity] = useState<'High' | 'Medium' | 'Low'>('Medium');
  const [assetDate, setAssetDate] = useState(todayIso());
  const [assetNotes, setAssetNotes] = useState('');
  const [assetErrors, setAssetErrors] = useState<Record<string, string>>({});

  // Add Liability form
  const [liabName, setLiabName] = useState('');
  const [liabType, setLiabType] = useState('Home Loan');
  const [liabPrincipal, setLiabPrincipal] = useState('');
  const [liabOutstanding, setLiabOutstanding] = useState('');
  const [liabInterest, setLiabInterest] = useState('');
  const [liabLender, setLiabLender] = useState('');
  const [liabDueDate, setLiabDueDate] = useState('');
  const [liabNotes, setLiabNotes] = useState('');
  const [liabErrors, setLiabErrors] = useState<Record<string, string>>({});

  // Edit Asset Valuation form
  const [editAssetVal, setEditAssetVal] = useState('');
  const [editAssetDate, setEditAssetDate] = useState(todayIso());
  const [editAssetLiq, setEditAssetLiq] = useState<'High' | 'Medium' | 'Low'>('Medium');
  const [editAssetNotes, setEditAssetNotes] = useState('');
  const [editAssetError, setEditAssetError] = useState<string | null>(null);

  // Edit Liability Outstanding form
  const [editLiabOut, setEditLiabOut] = useState('');
  const [editLiabInterest, setEditLiabInterest] = useState('');
  const [editLiabNotes, setEditLiabNotes] = useState('');
  const [editLiabError, setEditLiabError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const personalAssetAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => a.workspace === 'personal' && !a.archived && a.accountType !== 'credit'
      ),
    [accounts]
  );

  const personalCreditAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => a.workspace === 'personal' && !a.archived && a.accountType === 'credit'
      ),
    [accounts]
  );

  const assets = useMemo(
    () => assetsLiabilities.filter((i) => i.kind === 'asset'),
    [assetsLiabilities]
  );
  const liabilities = useMemo(
    () => assetsLiabilities.filter((i) => i.kind === 'liability'),
    [assetsLiabilities]
  );

  const handleOpenAddAsset = () => {
    setAssetName('');
    setAssetType('Real Estate');
    setAssetValue('');
    setAssetLiquidity('Medium');
    setAssetDate(todayIso());
    setAssetNotes('');
    setAssetErrors({});
    setAddAssetOpen(true);
  };

  const handleCreateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const parsed = createPersonalAssetSchema.safeParse({
      name: assetName,
      subCategory: assetType,
      value: assetValue.trim() === '' ? NaN : Number(assetValue),
      liquidity: assetLiquidity,
      valuationDate: assetDate,
      notes: assetNotes.trim() || undefined,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!next[key]) next[key] = issue.message;
      }
      setAssetErrors(next);
      return;
    }
    setSubmitting(true);
    try {
      const ok = await addAsset(parsed.data);
      if (ok) setAddAssetOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenAddLiability = () => {
    setLiabName('');
    setLiabType('Home Loan');
    setLiabPrincipal('');
    setLiabOutstanding('');
    setLiabInterest('');
    setLiabLender('');
    setLiabDueDate('');
    setLiabNotes('');
    setLiabErrors({});
    setAddLiabilityOpen(true);
  };

  const handleCreateLiability = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const parsed = createPersonalLiabilitySchema.safeParse({
      name: liabName,
      subCategory: liabType,
      principalAmount: liabPrincipal.trim() === '' ? NaN : Number(liabPrincipal),
      outstandingAmount:
        liabOutstanding.trim() === '' ? NaN : Number(liabOutstanding),
      interestRate: liabInterest.trim() !== '' ? Number(liabInterest) : undefined,
      lenderName: liabLender.trim() || undefined,
      dueDate: liabDueDate.trim() || undefined,
      notes: liabNotes.trim() || undefined,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!next[key]) next[key] = issue.message;
      }
      setLiabErrors(next);
      return;
    }
    setSubmitting(true);
    try {
      const ok = await addLiability(parsed.data);
      if (ok) setAddLiabilityOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const openEditAsset = (item: AssetLiabilityItem) => {
    setEditingAsset(item);
    setEditAssetVal(String(item.value));
    setEditAssetDate(item.valuationDate || todayIso());
    setEditAssetLiq(item.liquidity);
    setEditAssetNotes(item.notes ?? '');
    setEditAssetError(null);
  };

  const handleSaveAssetValuation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAsset || submitting) return;
    const num = Number(editAssetVal);
    if (!Number.isFinite(num) || num < 0) {
      setEditAssetError('Enter a valid non-negative valuation.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await updateAssetValuation(editingAsset.id, {
        value: num,
        valuationDate: editAssetDate || todayIso(),
        liquidity: editAssetLiq,
        notes: editAssetNotes.trim() || undefined,
      });
      if (ok) setEditingAsset(null);
    } finally {
      setSubmitting(false);
    }
  };

  const openEditLiability = (item: AssetLiabilityItem) => {
    setEditingLiability(item);
    setEditLiabOut(String(item.value));
    setEditLiabInterest(
      item.interestRate !== undefined ? String(item.interestRate) : ''
    );
    setEditLiabNotes(item.notes ?? '');
    setEditLiabError(null);
  };

  const handleSaveLiabilityBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLiability || submitting) return;
    const num = Number(editLiabOut);
    if (!Number.isFinite(num) || num < 0) {
      setEditLiabError('Enter a valid non-negative outstanding balance.');
      return;
    }
    const rate =
      editLiabInterest.trim() !== '' ? Number(editLiabInterest) : undefined;
    setSubmitting(true);
    try {
      const ok = await updateLiabilityBalance(editingLiability.id, {
        outstandingAmount: num,
        interestRate: rate !== undefined && Number.isFinite(rate) ? rate : undefined,
        notes: editLiabNotes.trim() || undefined,
      });
      if (ok) setEditingLiability(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Assets & Liabilities
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track property, investments, loans, and outstanding balances to compute your live Personal Net Worth.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={handleOpenAddLiability}>
            <Plus className="h-4 w-4" />
            Add Liability
          </Button>
          <Button size="sm" onClick={handleOpenAddAsset}>
            <Plus className="h-4 w-4" />
            Add Asset
          </Button>
        </div>
      </div>

      {/* Live Net Worth Equation Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Total Personal Assets
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(netWorth.totalAssets)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Accounts ({personalAssetAccounts.length}) + Listed Assets ({assets.length})
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Total Personal Liabilities
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatINR(netWorth.totalLiabilities)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Credit Cards ({personalCreditAccounts.length}) + Listed Loans ({liabilities.length})
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Calculated Net Worth
          </p>
          <p
            className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
              netWorth.netWorth < 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {formatINR(netWorth.netWorth)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Total Assets − Total Liabilities
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Assets Ledger */}
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Assets Ledger
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Active personal accounts plus property, gold, equity, and other holdings.
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={handleOpenAddAsset}>
              <Plus className="h-3.5 w-3.5" />
              Add
            </Button>
          </div>

          {personalAssetAccounts.length === 0 && assets.length === 0 ? (
            <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 p-8 text-center dark:border-violet-400/25">
              <Scale className="h-7 w-7 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                No assets recorded yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Add property, mutual funds, gold, or bank accounts to calculate net worth.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {personalAssetAccounts.map((acc) => (
                <div
                  key={`acc-${acc.id}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-violet-400/18 dark:bg-white/[0.02]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Landmark className="h-3.5 w-3.5 text-cyan-500 shrink-0" />
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                        {acc.name}
                      </p>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Connected Personal Account · {acc.institution}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatINR(acc.balance)}
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate('/accounts')}
                      aria-label={`Manage account ${acc.name}`}
                      className="text-xs font-medium text-violet-600 hover:underline dark:text-cyan-400 cursor-pointer"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {assets.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-violet-400/18 dark:bg-white/[0.03]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                      {item.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {item.subCategory} · Liquidity: {item.liquidity}
                      {item.valuationDate ? ` · Valued ${item.valuationDate}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                        {formatINR(item.value)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditAsset(item)}
                      aria-label={`Update valuation for ${item.name}`}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-violet-50 hover:text-violet-600 dark:text-slate-400 dark:hover:bg-violet-500/15 dark:hover:text-violet-300 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      aria-label={`Delete asset ${item.name}`}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Liabilities Ledger */}
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Liabilities Ledger
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Track outstanding loan balances, mortgages, and credit cards.
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={handleOpenAddLiability}>
              <Plus className="h-3.5 w-3.5" />
              Add
            </Button>
          </div>

          {personalCreditAccounts.length === 0 && liabilities.length === 0 ? (
            <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 p-8 text-center dark:border-violet-400/25">
              <Scale className="h-7 w-7 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                No liabilities recorded
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Add home loans, auto loans, education loans, or personal credit balances to track payoff progress.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {personalCreditAccounts.map((acc) => (
                <div
                  key={`cc-${acc.id}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-violet-400/18 dark:bg-white/[0.02]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                      {acc.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Credit Card Account · {acc.institution}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-semibold text-rose-600 dark:text-rose-400 tabular-nums shrink-0">
                    {formatINR(acc.balance)}
                  </span>
                </div>
              ))}

              {liabilities.map((item) => {
                const paidPct =
                  item.principalAmount && item.principalAmount > 0
                    ? Math.max(
                        0,
                        Math.min(
                          100,
                          Math.round(
                            ((item.principalAmount - item.value) /
                              item.principalAmount) *
                              100
                          )
                        )
                      )
                    : null;

                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-violet-400/18 dark:bg-white/[0.03]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                          {item.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {item.subCategory}
                          {item.lenderName ? ` · ${item.lenderName}` : ''}
                          {item.interestRate !== undefined
                            ? ` · ${item.interestRate}% APR`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <p className="font-mono text-sm font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                            {formatINR(item.value)}
                          </p>
                          {item.principalAmount !== undefined && (
                            <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                              of {formatINR(item.principalAmount)}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => openEditLiability(item)}
                          aria-label={`Update outstanding balance for ${item.name}`}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-violet-50 hover:text-violet-600 dark:text-slate-400 dark:hover:bg-violet-500/15 dark:hover:text-violet-300 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          aria-label={`Delete liability ${item.name}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {paidPct !== null && (
                      <div className="mt-2.5">
                        <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>Paid off</span>
                          <span className="font-mono">{paidPct}%</span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${paidPct}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Add Asset Modal */}
      <Dialog open={addAssetOpen} onOpenChange={setAddAssetOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add Personal Asset</DialogTitle>
            <DialogDescription>
              Record investments, real estate, gold, vehicles, or fixed deposits.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateAsset} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="asset-name"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Asset Name
              </label>
              <Input
                id="asset-name"
                placeholder="e.g., Nifty 50 Index Fund or Gold ETF"
                value={assetName}
                onChange={(e) => setAssetName(e.target.value)}
              />
              {assetErrors.name && (
                <p className="mt-1 text-xs text-rose-500">{assetErrors.name}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="asset-type"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Asset Category
                </label>
                <select
                  id="asset-type"
                  value={assetType}
                  onChange={(e) => setAssetType(e.target.value)}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
                >
                  <option value="Real Estate">Real Estate</option>
                  <option value="Equity / Mutual Funds">Equity / Mutual Funds</option>
                  <option value="Fixed Deposit">Fixed Deposit</option>
                  <option value="Gold & Bullion">Gold & Bullion</option>
                  <option value="Vehicle">Vehicle</option>
                  <option value="Other Asset">Other Asset</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="asset-liquidity"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Liquidity
                </label>
                <select
                  id="asset-liquidity"
                  value={assetLiquidity}
                  onChange={(e) =>
                    setAssetLiquidity(e.target.value as 'High' | 'Medium' | 'Low')
                  }
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
                >
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="asset-value"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Current Valuation (₹)
                </label>
                <Input
                  id="asset-value"
                  type="number"
                  min="0"
                  placeholder="500000"
                  value={assetValue}
                  onChange={(e) => setAssetValue(e.target.value)}
                  className="font-mono tabular-nums"
                />
                {assetErrors.value && (
                  <p className="mt-1 text-xs text-rose-500">{assetErrors.value}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="asset-date"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Valuation Date
                </label>
                <Input
                  id="asset-date"
                  type="date"
                  value={assetDate}
                  onChange={(e) => setAssetDate(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="asset-notes"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Notes (Optional)
              </label>
              <Input
                id="asset-notes"
                placeholder="Folio number, location, or broker"
                value={assetNotes}
                onChange={(e) => setAssetNotes(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setAddAssetOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Adding...' : 'Add Asset'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Liability Modal */}
      <Dialog open={addLiabilityOpen} onOpenChange={setAddLiabilityOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add Personal Liability</DialogTitle>
            <DialogDescription>
              Track loans, mortgages, and outstanding debts to keep Net Worth accurate.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateLiability} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="liab-name"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Liability Name
              </label>
              <Input
                id="liab-name"
                placeholder="e.g., Car Loan or Home Mortgage"
                value={liabName}
                onChange={(e) => setLiabName(e.target.value)}
              />
              {liabErrors.name && (
                <p className="mt-1 text-xs text-rose-500">{liabErrors.name}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="liab-type"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Liability Type
                </label>
                <select
                  id="liab-type"
                  value={liabType}
                  onChange={(e) => setLiabType(e.target.value)}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
                >
                  <option value="Home Loan">Home Loan</option>
                  <option value="Auto Loan">Auto Loan</option>
                  <option value="Education Loan">Education Loan</option>
                  <option value="Personal Loan">Personal Loan</option>
                  <option value="Credit Card Debt">Credit Card Debt</option>
                  <option value="Other Liability">Other Liability</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="liab-lender"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Lender (Optional)
                </label>
                <Input
                  id="liab-lender"
                  placeholder="e.g., SBI / HDFC"
                  value={liabLender}
                  onChange={(e) => setLiabLender(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="liab-principal"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Original Principal (₹)
                </label>
                <Input
                  id="liab-principal"
                  type="number"
                  min="1"
                  placeholder="400000"
                  value={liabPrincipal}
                  onChange={(e) => setLiabPrincipal(e.target.value)}
                  className="font-mono tabular-nums"
                />
                {liabErrors.principalAmount && (
                  <p className="mt-1 text-xs text-rose-500">
                    {liabErrors.principalAmount}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="liab-outstanding"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Outstanding Balance (₹)
                </label>
                <Input
                  id="liab-outstanding"
                  type="number"
                  min="0"
                  placeholder="250000"
                  value={liabOutstanding}
                  onChange={(e) => setLiabOutstanding(e.target.value)}
                  className="font-mono tabular-nums"
                />
                {liabErrors.outstandingAmount && (
                  <p className="mt-1 text-xs text-rose-500">
                    {liabErrors.outstandingAmount}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="liab-interest"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Interest Rate (% APR)
                </label>
                <Input
                  id="liab-interest"
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  placeholder="8.5"
                  value={liabInterest}
                  onChange={(e) => setLiabInterest(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="liab-due"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Payoff / Due Date
                </label>
                <Input
                  id="liab-due"
                  type="date"
                  value={liabDueDate}
                  onChange={(e) => setLiabDueDate(e.target.value)}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setAddLiabilityOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Adding...' : 'Add Liability'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Update Asset Valuation Modal */}
      <Dialog
        open={Boolean(editingAsset)}
        onOpenChange={(o) => !o && setEditingAsset(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Update Valuation · {editingAsset?.name}</DialogTitle>
            <DialogDescription>
              Refresh current market valuation to recalculate Net Worth immediately.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveAssetValuation} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="edit-asset-val"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  New Valuation (₹)
                </label>
                <Input
                  id="edit-asset-val"
                  type="number"
                  min="0"
                  value={editAssetVal}
                  onChange={(e) => setEditAssetVal(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-asset-date"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Valuation Date
                </label>
                <Input
                  id="edit-asset-date"
                  type="date"
                  value={editAssetDate}
                  onChange={(e) => setEditAssetDate(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="edit-asset-liq"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Liquidity
              </label>
              <select
                id="edit-asset-liq"
                value={editAssetLiq}
                onChange={(e) =>
                  setEditAssetLiq(e.target.value as 'High' | 'Medium' | 'Low')
                }
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-asset-notes"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Notes
              </label>
              <Input
                id="edit-asset-notes"
                value={editAssetNotes}
                onChange={(e) => setEditAssetNotes(e.target.value)}
              />
            </div>

            {editAssetError && (
              <p className="text-xs text-rose-500">{editAssetError}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setEditingAsset(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Updating...' : 'Update Valuation'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Update Liability Outstanding Modal */}
      <Dialog
        open={Boolean(editingLiability)}
        onOpenChange={(o) => !o && setEditingLiability(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Update Outstanding · {editingLiability?.name}
            </DialogTitle>
            <DialogDescription>
              Record your updated remaining loan balance and interest rate.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveLiabilityBalance} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="edit-liab-out"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Outstanding Balance (₹)
                </label>
                <Input
                  id="edit-liab-out"
                  type="number"
                  min="0"
                  value={editLiabOut}
                  onChange={(e) => setEditLiabOut(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-liab-rate"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Interest Rate (% APR)
                </label>
                <Input
                  id="edit-liab-rate"
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={editLiabInterest}
                  onChange={(e) => setEditLiabInterest(e.target.value)}
                  className="font-mono tabular-nums"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="edit-liab-notes"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Notes
              </label>
              <Input
                id="edit-liab-notes"
                value={editLiabNotes}
                onChange={(e) => setEditLiabNotes(e.target.value)}
              />
            </div>

            {editLiabError && (
              <p className="text-xs text-rose-500">{editLiabError}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setEditingLiability(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Saving...' : 'Save Balance'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Asset/Liability Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Delete "${deleteTarget?.name ?? ''}"?`}
        description={`Removing this ${deleteTarget?.kind ?? 'item'} immediately updates your Net Worth calculation.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => {
          if (!deleteTarget) return;
          if (deleteTarget.kind === 'asset') {
            return deleteAsset(deleteTarget.id);
          }
          return deleteLiability(deleteTarget.id);
        }}
      />
    </div>
  );
}
