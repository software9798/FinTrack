import React, { useMemo, useState } from 'react';
import { Edit3, Plus, Target, Trash2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import {
  BUSINESS_EXPENSE_CATEGORY_LIST,
  BUSINESS_INCOME_CATEGORY_LIST,
} from '../../../../api/src/validators/financeSchemas';
import { BusinessExpenseBreakdownCard } from '../../components/business/BusinessExpenseBreakdownCard';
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
import { Progress } from '../../components/ui/progress';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { BusinessBudget, BusinessBudgetScope } from '../../types/business';
import { BusinessPageHeader, formatMoneyForCompany } from './BusinessPageHeader';

const SCOPE_META: Record<
  BusinessBudgetScope,
  { label: string; badgeClass: string; placeholder: string }
> = {
  department: {
    label: 'Department Budget',
    badgeClass: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
    placeholder: 'e.g., Engineering, Sales, Growth',
  },
  operating: {
    label: 'Operating Budget',
    badgeClass: 'bg-sky-500/15 text-sky-700 dark:text-cyan-300',
    placeholder: 'e.g., HQ Operations, Cloud Ops',
  },
  project: {
    label: 'Project Budget',
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    placeholder: 'e.g., Q3 Cloud Migration, Website Redesign',
  },
  revenue_target: {
    label: 'Revenue Target',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    placeholder: 'e.g., Monthly ARR Target, Q2 Billing Goal',
  },
};

export function BusinessBudgetsPage() {
  const {
    activeBusiness,
    businessBudgetsLive,
    addBusinessBudget,
    updateBusinessBudget,
    deleteBusinessBudget,
  } = useFinanceStore();

  const [scopeTab, setScopeTab] = useState<'all' | BusinessBudgetScope>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BusinessBudget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BusinessBudget | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [name, setName] = useState('');
  const [scope, setScope] = useState<BusinessBudgetScope>('department');
  const [scopeLabel, setScopeLabel] = useState('');
  const [category, setCategory] = useState('Salaries');
  const [monthlyLimit, setMonthlyLimit] = useState('');

  const filtered = useMemo(() => {
    if (scopeTab === 'all') return businessBudgetsLive;
    return businessBudgetsLive.filter((b) => b.scope === scopeTab);
  }, [businessBudgetsLive, scopeTab]);

  const expenseBudgetsTotal = useMemo(
    () =>
      businessBudgetsLive
        .filter((b) => b.scope !== 'revenue_target')
        .reduce((s, b) => s + b.monthlyLimit, 0),
    [businessBudgetsLive]
  );
  const expenseActualTotal = useMemo(
    () =>
      businessBudgetsLive
        .filter((b) => b.scope !== 'revenue_target')
        .reduce((s, b) => s + b.actual, 0),
    [businessBudgetsLive]
  );
  const revenueTargetTotal = useMemo(
    () =>
      businessBudgetsLive
        .filter((b) => b.scope === 'revenue_target')
        .reduce((s, b) => s + b.monthlyLimit, 0),
    [businessBudgetsLive]
  );

  const availableCategories = useMemo(() => {
    if (scope === 'revenue_target') {
      return [
        'All Revenue',
        ...BUSINESS_INCOME_CATEGORY_LIST,
        ...(activeBusiness.customIncomeCategories ?? []),
      ];
    }
    return [
      ...BUSINESS_EXPENSE_CATEGORY_LIST,
      ...(activeBusiness.customExpenseCategories ?? []),
    ];
  }, [activeBusiness, scope]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setScope('department');
    setScopeLabel('');
    setCategory('Salaries');
    setMonthlyLimit('');
    setFormOpen(true);
  };

  const openEdit = (b: BusinessBudget) => {
    setEditing(b);
    setName(b.name);
    setScope(b.scope);
    setScopeLabel(b.scopeLabel);
    setCategory(b.category);
    setMonthlyLimit(String(b.monthlyLimit));
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const limit = Number(monthlyLimit);
    if (name.trim().length < 2 || scopeLabel.trim().length < 2) {
      toast.error('Budget name and department/project/target label are required.');
      return;
    }
    if (!Number.isFinite(limit) || limit <= 0) {
      toast.error('Enter a valid positive budget amount.');
      return;
    }

    setSubmitting(true);
    try {
      const ok = editing
        ? await updateBusinessBudget(editing.id, {
            name: name.trim(),
            scope,
            scopeLabel: scopeLabel.trim(),
            category,
            monthlyLimit: limit,
          })
        : await addBusinessBudget({
            name: name.trim(),
            scope,
            scopeLabel: scopeLabel.trim(),
            category,
            monthlyLimit: limit,
          });
      if (ok) {
        setFormOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Wallet}
        title="Business Budgets & Targets"
        subtitle="Department budgets, operating budgets, project budgets, and revenue targets with live utilization"
        action={
          <Button type="button" size="sm" onClick={openAdd}>
            <Plus className="h-4 w-4" />
            Create Budget / Target
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Expense Budgets Allocated</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatMoneyForCompany(expenseBudgetsTotal, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Live Budgeted Spend</p>
          <p className="mt-1 font-mono text-2xl font-bold text-violet-600 dark:text-violet-300 tabular-nums">
            {formatMoneyForCompany(expenseActualTotal, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Revenue Targets</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatMoneyForCompany(revenueTargetTotal, activeBusiness.currency)}
          </p>
        </Card>
      </div>

      <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 dark:border-violet-400/20 dark:bg-[#101533]">
        {(
          ['all', 'department', 'operating', 'project', 'revenue_target'] as const
        ).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setScopeTab(tab)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              scopeTab === tab
                ? 'bg-violet-600 text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {tab === 'all' ? 'All Budgets' : SCOPE_META[tab].label + 's'}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-7">
          {filtered.length === 0 ? (
            <Card className="p-8 text-center text-xs text-slate-500">
              No business budgets or revenue targets configured in this category yet.
            </Card>
          ) : (
            filtered.map((b) => {
              const meta = SCOPE_META[b.scope];
              const isRevenue = b.scope === 'revenue_target';
              const barPct = Math.min(100, b.utilizationPct);
              const barColor = isRevenue
                ? b.status === 'achieved'
                  ? 'bg-emerald-500'
                  : 'bg-cyan-500'
                : b.status === 'exceeded'
                  ? 'bg-rose-500'
                  : b.status === 'warning'
                    ? 'bg-amber-500'
                    : undefined;

              return (
                <Card key={b.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          {b.name}
                        </p>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {b.scopeLabel} · Category: {b.category}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span
                        className={`font-mono text-xs font-bold tabular-nums ${
                          isRevenue
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : b.status === 'exceeded'
                              ? 'text-rose-600 dark:text-rose-400'
                              : b.status === 'warning'
                                ? 'text-amber-600 dark:text-amber-300'
                                : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {b.utilizationPct}%
                      </span>
                      <button
                        type="button"
                        aria-label={`Edit ${b.name}`}
                        onClick={() => openEdit(b)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${b.name}`}
                        onClick={() => setDeleteTarget(b)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <Progress
                    value={barPct}
                    className="mt-3 h-2"
                    indicatorClassName={barColor}
                  />

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      {isRevenue ? 'Achieved' : 'Spent'}{' '}
                      <strong>
                        {formatMoneyForCompany(b.actual, activeBusiness.currency)}
                      </strong>{' '}
                      of {formatMoneyForCompany(b.monthlyLimit, activeBusiness.currency)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                        isRevenue
                          ? b.status === 'achieved'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-cyan-600 dark:text-cyan-300'
                          : b.status === 'exceeded'
                            ? 'text-rose-600 dark:text-rose-400'
                            : b.status === 'warning'
                              ? 'text-amber-600 dark:text-amber-300'
                              : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      <Target className="h-3 w-3" />
                      {isRevenue
                        ? b.status === 'achieved'
                          ? 'Target Achieved'
                          : `${formatMoneyForCompany(
                              Math.max(0, b.monthlyLimit - b.actual),
                              activeBusiness.currency
                            )} to target`
                        : b.status === 'exceeded'
                          ? `Over budget by ${formatMoneyForCompany(
                              b.actual - b.monthlyLimit,
                              activeBusiness.currency
                            )}`
                          : `${formatMoneyForCompany(
                              Math.max(0, b.monthlyLimit - b.actual),
                              activeBusiness.currency
                            )} remaining`}
                    </span>
                  </div>
                </Card>
              );
            })
          )}
        </div>

        <div className="xl:col-span-5">
          <BusinessExpenseBreakdownCard />
        </div>
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing ? 'Edit Business Budget' : 'Create Business Budget / Target'}
            </DialogTitle>
            <DialogDescription>
              Configure departmental, operating, project, or revenue targets for{' '}
              {activeBusiness.name}.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="bg-scope" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Budget Type
              </label>
              <select
                id="bg-scope"
                value={scope}
                onChange={(e) => {
                  const next = e.target.value as BusinessBudgetScope;
                  setScope(next);
                  setCategory(next === 'revenue_target' ? 'All Revenue' : 'Salaries');
                }}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                {(Object.keys(SCOPE_META) as BusinessBudgetScope[]).map((k) => (
                  <option key={k} value={k}>
                    {SCOPE_META[k].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="bg-name" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Budget Name *
              </label>
              <Input
                id="bg-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Engineering Payroll Cap / Q3 ARR Target"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="bg-label" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Department / Project / Target Scope *
              </label>
              <Input
                id="bg-label"
                value={scopeLabel}
                onChange={(e) => setScopeLabel(e.target.value)}
                placeholder={SCOPE_META[scope].placeholder}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="bg-cat" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tracked Ledger Category
                </label>
                <select
                  id="bg-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  {availableCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="bg-limit" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {scope === 'revenue_target' ? 'Target Amount' : 'Monthly Cap'} (
                  {activeBusiness.currency})
                </label>
                <Input
                  id="bg-limit"
                  type="number"
                  min="1"
                  step="0.01"
                  value={monthlyLimit}
                  onChange={(e) => setMonthlyLimit(e.target.value)}
                  placeholder="100000"
                  className="font-mono"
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
                {submitting ? 'Saving...' : editing ? 'Save Budget' : 'Create Budget'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete Business Budget?"
        description={`Remove "${deleteTarget?.name ?? ''}" from ${activeBusiness.name}?`}
        confirmLabel="Delete Budget"
        variant="danger"
        onConfirm={() => {
          if (!deleteTarget) return false;
          return deleteBusinessBudget(deleteTarget.id);
        }}
      />
    </div>
  );
}
