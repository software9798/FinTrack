import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Pencil,
  PiggyBank,
  Plus,
  Trash2,
} from 'lucide-react';
import { createPersonalBudgetSchema } from '../../../api/src/validators/financeSchemas';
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
import type { BudgetItem } from '../types/finance';
import { formatINR } from '../utils/financeCalculations';

function currentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

export function BudgetsPage() {
  const {
    budgets,
    personalCategories,
    addBudget,
    editBudget,
    deleteBudget,
  } = useFinanceStore();

  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey());
  const [addOpen, setAddOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BudgetItem | null>(null);

  // Create form state
  const expenseCategories = useMemo(
    () => personalCategories.filter((c) => c.kind === 'expense'),
    [personalCategories]
  );
  const [category, setCategory] = useState(expenseCategories[0]?.name ?? 'Food');
  const [month, setMonth] = useState(currentMonthKey());
  const [monthlyLimit, setMonthlyLimit] = useState('');
  const [alertThresholdPct, setAlertThresholdPct] = useState('80');
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Edit form state
  const [editLimit, setEditLimit] = useState('');
  const [editThreshold, setEditThreshold] = useState('80');
  const [editError, setEditError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [updatingBudgetId, setUpdatingBudgetId] = useState<string | null>(null);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([currentMonthKey()]);
    for (const b of budgets) set.add(b.month);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [budgets]);

  const activeMonthBudgets = useMemo(
    () =>
      selectedMonth === 'all'
        ? budgets
        : budgets.filter((b) => b.month === selectedMonth),
    [budgets, selectedMonth]
  );

  const totalLimit = activeMonthBudgets.reduce((s, b) => s + b.monthlyLimit, 0);
  const totalSpent = activeMonthBudgets.reduce((s, b) => s + b.spent, 0);
  const overallUtilization =
    totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0;

  const overspentBudgets = useMemo(
    () => activeMonthBudgets.filter((b) => b.spent > b.monthlyLimit),
    [activeMonthBudgets]
  );

  const nearLimitBudgets = useMemo(
    () =>
      activeMonthBudgets.filter((b) => {
        const threshold = b.alertThresholdPct ?? 80;
        const pct = b.monthlyLimit > 0 ? (b.spent / b.monthlyLimit) * 100 : 0;
        return b.spent <= b.monthlyLimit && pct >= threshold;
      }),
    [activeMonthBudgets]
  );

  const handleOpenCreate = () => {
    setCategory(expenseCategories[0]?.name ?? 'Food');
    setMonth(selectedMonth === 'all' ? currentMonthKey() : selectedMonth);
    setMonthlyLimit('');
    setAlertThresholdPct('80');
    setErrors({});
    setAddOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const parsed = createPersonalBudgetSchema.safeParse({
      category,
      month,
      monthlyLimit: monthlyLimit.trim() === '' ? NaN : Number(monthlyLimit),
      alertThresholdPct: Number(alertThresholdPct || 80),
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
      const ok = await addBudget(parsed.data);
      if (!ok) return;
      setSelectedMonth(parsed.data.month);
      setAddOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (b: BudgetItem) => {
    setEditingBudget(b);
    setEditLimit(String(b.monthlyLimit));
    setEditThreshold(String(b.alertThresholdPct ?? 80));
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBudget || submitting) return;
    const numericLimit = Number(editLimit);
    const numericThreshold = Number(editThreshold);
    if (!Number.isFinite(numericLimit) || numericLimit <= 0) {
      setEditError('Monthly limit must be greater than ₹0.');
      return;
    }
    if (!Number.isFinite(numericThreshold) || numericThreshold < 10 || numericThreshold > 100) {
      setEditError('Alert threshold must be between 10% and 100%.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await editBudget(editingBudget.id, {
        monthlyLimit: numericLimit,
        alertThresholdPct: Math.round(numericThreshold),
      });
      if (ok) {
        setEditingBudget(null);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAdjust = async (budgetId: string, nextLimit: number) => {
    if (updatingBudgetId) return;
    setUpdatingBudgetId(budgetId);
    try {
      await editBudget(budgetId, { monthlyLimit: nextLimit });
    } finally {
      setUpdatingBudgetId(null);
    }
  };

  const sortedHistory = useMemo(
    () =>
      [...budgets].sort((a, b) =>
        b.month.localeCompare(a.month) || a.category.localeCompare(b.category)
      ),
    [budgets]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Monthly Budgets & Spending Limits
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Set category-wise monthly budgets, monitor live utilization from your real expenses, and catch overspending early.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-slate-400" />
            <select
              aria-label="Filter budgets by month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
            >
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              <option value="all">All Months</option>
            </select>
          </div>
          <Button size="sm" onClick={handleOpenCreate}>
            <Plus className="h-4 w-4" />
            Create Monthly Budget
          </Button>
        </div>
      </div>

      {/* Overspending & Near-Limit Alerts */}
      {(overspentBudgets.length > 0 || nearLimitBudgets.length > 0) && (
        <div
          role="alert"
          className={`rounded-2xl border p-4 ${
            overspentBudgets.length > 0
              ? 'border-rose-300 bg-rose-50/90 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/12 dark:text-rose-200'
              : 'border-amber-300 bg-amber-50/90 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/12 dark:text-amber-200'
          }`}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="space-y-1 text-xs">
              <p className="text-sm font-semibold">
                {overspentBudgets.length > 0
                  ? `Overspending Alert: ${overspentBudgets.length} ${
                      overspentBudgets.length === 1 ? 'category has' : 'categories have'
                    } exceeded budget`
                  : `Budget Warning: ${nearLimitBudgets.length} ${
                      nearLimitBudgets.length === 1 ? 'category is' : 'categories are'
                    } approaching limit`}
              </p>
              {overspentBudgets.map((b) => (
                <p key={b.id}>
                  <span className="font-semibold">{b.category}</span> ({b.month}): spent{' '}
                  <span className="font-mono font-semibold">{formatINR(b.spent)}</span> vs limit{' '}
                  <span className="font-mono">{formatINR(b.monthlyLimit)}</span> (over by{' '}
                  <span className="font-mono font-semibold">
                    {formatINR(b.spent - b.monthlyLimit)}
                  </span>
                  ).
                </p>
              ))}
              {nearLimitBudgets.map((b) => (
                <p key={b.id}>
                  <span className="font-semibold">{b.category}</span> ({b.month}) is at{' '}
                  <span className="font-mono font-semibold">
                    {Math.round((b.spent / b.monthlyLimit) * 100)}%
                  </span>{' '}
                  of its {formatINR(b.monthlyLimit)} limit.
                </p>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Monthly Budget Allocation
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(totalLimit)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Actual Spent</p>
          <p className="mt-1 font-mono text-2xl font-bold text-violet-600 dark:text-cyan-400 tabular-nums">
            {formatINR(totalSpent)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Utilization / Remaining
          </p>
          <p
            className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
              totalLimit > 0 && totalSpent > totalLimit
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {overallUtilization}% · {formatINR(totalLimit - totalSpent)}
          </p>
        </Card>
      </div>

      {/* Category Budget Cards */}
      {activeMonthBudgets.length === 0 ? (
        <Card className="flex flex-col items-center justify-center p-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
            <PiggyBank className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">
            No budgets configured for {selectedMonth === 'all' ? 'any month' : selectedMonth}
          </h2>
          <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Create category limits to track live spending utilization and trigger overspending alerts automatically whenever expenses are recorded.
          </p>
          <Button className="mt-5" onClick={handleOpenCreate}>
            <Plus className="h-4 w-4" />
            Create Monthly Budget
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {activeMonthBudgets.map((b) => {
            const pct =
              b.monthlyLimit > 0
                ? Math.round((b.spent / b.monthlyLimit) * 100)
                : 0;
            const threshold = b.alertThresholdPct ?? 80;
            const over = b.spent > b.monthlyLimit;
            const warn = !over && pct >= threshold;

            return (
              <Card key={b.id} className="p-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {b.category}
                      </h3>
                      <span className="text-[11px] font-mono text-slate-400">
                        {b.month}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Previous month: {formatINR(b.previousMonthSpent)} · Alert at{' '}
                      {threshold}%
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openEditModal(b)}
                      aria-label={`Edit budget for ${b.category}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleteTarget(b)}
                      aria-label={`Delete budget for ${b.category}`}
                      className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="mt-3 flex items-baseline justify-between">
                  <span className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatINR(b.spent)}{' '}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                      / {formatINR(b.monthlyLimit)}
                    </span>
                  </span>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      over
                        ? 'text-rose-600 dark:text-rose-400'
                        : warn
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {over
                      ? `Overspent by ${formatINR(b.spent - b.monthlyLimit)}`
                      : `${pct}% used · ${formatINR(b.monthlyLimit - b.spent)} left`}
                  </span>
                </div>

                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      over
                        ? 'bg-rose-500'
                        : warn
                          ? 'bg-amber-400'
                          : 'bg-gradient-to-r from-violet-500 to-cyan-400'
                    }`}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>

                <div className="mt-3 flex items-center justify-end gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={updatingBudgetId === b.id}
                    onClick={() =>
                      void handleQuickAdjust(
                        b.id,
                        Math.max(500, b.monthlyLimit - 1000)
                      )
                    }
                  >
                    −₹1,000
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={updatingBudgetId === b.id}
                    onClick={() =>
                      void handleQuickAdjust(b.id, b.monthlyLimit + 1000)
                    }
                  >
                    +₹1,000
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Budget History Table */}
      {sortedHistory.length > 0 && (
        <Card className="p-5">
          <div className="mb-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Budget History
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Historical monthly category limits compared against actual recorded personal spending.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Month</th>
                  <th className="py-2 pr-3 font-medium">Category</th>
                  <th className="py-2 pr-3 text-right font-medium">Limit</th>
                  <th className="py-2 pr-3 text-right font-medium">Actual Spend</th>
                  <th className="py-2 pr-3 text-right font-medium">Utilization</th>
                  <th className="py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                {sortedHistory.map((b) => {
                  const pct =
                    b.monthlyLimit > 0
                      ? Math.round((b.spent / b.monthlyLimit) * 100)
                      : 0;
                  const threshold = b.alertThresholdPct ?? 80;
                  const statusLabel =
                    b.spent > b.monthlyLimit
                      ? 'Overspent'
                      : pct >= threshold
                        ? 'Near Limit'
                        : 'Within Limit';
                  const statusTone =
                    b.spent > b.monthlyLimit
                      ? 'text-rose-600 dark:text-rose-400'
                      : pct >= threshold
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400';

                  return (
                    <tr key={b.id}>
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                        {b.month}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white">
                        {b.category}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        {formatINR(b.monthlyLimit)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                        {formatINR(b.spent)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                        {pct}%
                      </td>
                      <td className={`py-2.5 text-right text-xs font-semibold ${statusTone}`}>
                        {statusLabel}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create Monthly Budget Modal */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Create Monthly Budget</DialogTitle>
            <DialogDescription>
              Set a monthly spending limit for a personal expense category.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreate} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="budget-category"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Expense Category
              </label>
              <select
                id="budget-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
              >
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              {errors.category && (
                <p className="mt-1 text-xs text-rose-500">{errors.category}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="budget-month"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Budget Month
                </label>
                <Input
                  id="budget-month"
                  type="month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                />
                {errors.month && (
                  <p className="mt-1 text-xs text-rose-500">{errors.month}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="budget-limit"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Monthly Limit (₹)
                </label>
                <Input
                  id="budget-limit"
                  type="number"
                  min="1"
                  placeholder="10000"
                  value={monthlyLimit}
                  onChange={(e) => setMonthlyLimit(e.target.value)}
                  className="font-mono tabular-nums"
                />
                {errors.monthlyLimit && (
                  <p className="mt-1 text-xs text-rose-500">{errors.monthlyLimit}</p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="budget-threshold"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Warning Alert Threshold (%)
              </label>
              <Input
                id="budget-threshold"
                type="number"
                min="10"
                max="100"
                value={alertThresholdPct}
                onChange={(e) => setAlertThresholdPct(e.target.value)}
                className="font-mono tabular-nums"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" disabled={submitting} onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Saving...' : 'Save Budget'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Budget Modal */}
      <Dialog
        open={Boolean(editingBudget)}
        onOpenChange={(o) => !o && setEditingBudget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Edit Budget · {editingBudget?.category} ({editingBudget?.month})
            </DialogTitle>
            <DialogDescription>
              Update the monthly spending limit or warning threshold.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div>
              <label
                htmlFor="edit-budget-limit"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Monthly Limit (₹)
              </label>
              <Input
                id="edit-budget-limit"
                type="number"
                min="1"
                value={editLimit}
                onChange={(e) => setEditLimit(e.target.value)}
                className="font-mono tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="edit-budget-threshold"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Alert Threshold (%)
              </label>
              <Input
                id="edit-budget-threshold"
                type="number"
                min="10"
                max="100"
                value={editThreshold}
                onChange={(e) => setEditThreshold(e.target.value)}
                className="font-mono tabular-nums"
              />
            </div>

            {editError && <p className="text-xs text-rose-500">{editError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setEditingBudget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Updating...' : 'Update Budget'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Budget Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Delete ${deleteTarget?.category ?? ''} budget?`}
        description="This removes the monthly spending limit for this category. Recorded transactions will not be affected."
        confirmLabel="Delete Budget"
        variant="destructive"
        onConfirm={() => {
          if (deleteTarget) return deleteBudget(deleteTarget.id);
        }}
      />
    </div>
  );
}
