import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  contributeGoalSchema,
  createGoalSchema,
} from '../../../../api/src/validators/financeSchemas';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { SavingsGoal } from '../../types/finance';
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

function defaultTargetDate(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 6);
  return d.toISOString().slice(0, 10);
}

export function AddGoalDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { addGoal } = useFinanceStore();
  const [title, setTitle] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [currentAmount, setCurrentAmount] = useState('0');
  const [monthlyContribution, setMonthlyContribution] = useState('5000');
  const [deadline, setDeadline] = useState(defaultTargetDate);
  const [category, setCategory] = useState<SavingsGoal['category']>('travel');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const parsed = createGoalSchema.safeParse({
      title,
      targetAmount: targetAmount === '' ? NaN : Number(targetAmount),
      currentAmount: currentAmount === '' ? NaN : Number(currentAmount),
      monthlyContribution: Number(monthlyContribution || 0),
      deadline,
      category,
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
      const ok = await addGoal(parsed.data);
      if (!ok) return;
      setTitle('');
      setTargetAmount('');
      setCurrentAmount('0');
      setMonthlyContribution('5000');
      setDeadline(defaultTargetDate());
      setErrors({});
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create Savings Goal</DialogTitle>
          <DialogDescription>
            Set a personal savings milestone, target date, and monthly contribution plan.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="goal-title"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Goal Title
            </label>
            <Input
              id="goal-title"
              placeholder="e.g., Emergency Fund"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            {errors.title && <p className="mt-1 text-xs text-rose-500">{errors.title}</p>}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="goal-target"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Target Amount (₹)
              </label>
              <Input
                id="goal-target"
                type="number"
                min="1"
                placeholder="150000"
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
                className="font-mono tabular-nums"
              />
              {errors.targetAmount && (
                <p className="mt-1 text-xs text-rose-500">{errors.targetAmount}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="goal-current"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Starting Saved Amount (₹)
              </label>
              <Input
                id="goal-current"
                type="number"
                min="0"
                value={currentAmount}
                onChange={(e) => setCurrentAmount(e.target.value)}
                className="font-mono tabular-nums"
              />
              {errors.currentAmount && (
                <p className="mt-1 text-xs text-rose-500">{errors.currentAmount}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="goal-category"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Category
              </label>
              <select
                id="goal-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as SavingsGoal['category'])}
                className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
              >
                <option value="travel">Travel</option>
                <option value="tech">Tech</option>
                <option value="emergency">Emergency</option>
                <option value="home">Home</option>
                <option value="business">Education / Other</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="goal-monthly"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Monthly Plan (₹)
              </label>
              <Input
                id="goal-monthly"
                type="number"
                min="0"
                value={monthlyContribution}
                onChange={(e) => setMonthlyContribution(e.target.value)}
                className="font-mono tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="goal-deadline"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Target Date
              </label>
              <Input
                id="goal-deadline"
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
              {errors.deadline && (
                <p className="mt-1 text-xs text-rose-500">{errors.deadline}</p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" disabled={submitting} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Goal'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EditGoalDialog({
  goal,
  onClose,
}: {
  goal: SavingsGoal | null;
  onClose: () => void;
}) {
  const { editGoal } = useFinanceStore();
  const [title, setTitle] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [deadline, setDeadline] = useState('');
  const [monthlyContribution, setMonthlyContribution] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const lastGoalIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!goal) {
      lastGoalIdRef.current = null;
      return;
    }
    if (lastGoalIdRef.current === goal.id) return;
    lastGoalIdRef.current = goal.id;
    setTitle(goal.title);
    setTargetAmount(String(goal.targetAmount));
    setDeadline(goal.deadline);
    setMonthlyContribution(String(goal.monthlyContribution));
    setError(null);
  }, [goal]);

  if (!goal) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const numericTarget = Number(targetAmount);
    const numericMonthly = Number(monthlyContribution || 0);
    if (title.trim().length < 2) {
      setError('Goal title must be at least 2 characters.');
      return;
    }
    if (!Number.isFinite(numericTarget) || numericTarget <= 0) {
      setError('Target amount must be greater than ₹0.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
      setError('Please enter a valid target date.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await editGoal(goal.id, {
        title: title.trim(),
        targetAmount: numericTarget,
        deadline,
        monthlyContribution: Number.isFinite(numericMonthly) ? Math.max(0, numericMonthly) : 0,
      });
      if (ok) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={Boolean(goal)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Savings Goal</DialogTitle>
          <DialogDescription>
            Adjust target amount, monthly savings plan, or target completion date.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="edit-goal-title"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Goal Title
            </label>
            <Input
              id="edit-goal-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-goal-target"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Target Amount (₹)
              </label>
              <Input
                id="edit-goal-target"
                type="number"
                min="1"
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
                className="font-mono tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="edit-goal-monthly"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Monthly Plan (₹)
              </label>
              <Input
                id="edit-goal-monthly"
                type="number"
                min="0"
                value={monthlyContribution}
                onChange={(e) => setMonthlyContribution(e.target.value)}
                className="font-mono tabular-nums"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-goal-deadline"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Target Date
            </label>
            <Input
              id="edit-goal-deadline"
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
            />
          </div>

          {error && <p className="text-xs text-rose-500">{error}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" disabled={submitting} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ContributeGoalDialog({
  goal,
  onClose,
}: {
  goal: SavingsGoal | null;
  onClose: () => void;
}) {
  const { accounts, contributeToGoal } = useFinanceStore();
  const [amount, setAmount] = useState('5000');
  const [fromAccountId, setFromAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const lastGoalIdRef = useRef<string | null>(null);

  const activePersonalAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => a.workspace === 'personal' && !a.archived && a.accountType !== 'credit'
      ),
    [accounts]
  );

  useEffect(() => {
    if (!goal) {
      lastGoalIdRef.current = null;
      return;
    }
    if (lastGoalIdRef.current === goal.id) return;
    lastGoalIdRef.current = goal.id;
    setAmount(String(Math.min(5000, Math.max(1000, goal.targetAmount - goal.currentAmount))));
    setFromAccountId(activePersonalAccounts[0]?.id ?? '');
    setError(null);
  }, [goal, activePersonalAccounts]);

  useEffect(() => {
    if (!goal) return;
    if (
      activePersonalAccounts.length > 0 &&
      fromAccountId &&
      !activePersonalAccounts.some((acc) => acc.id === fromAccountId)
    ) {
      setFromAccountId(activePersonalAccounts[0].id);
    }
  }, [goal, activePersonalAccounts, fromAccountId]);

  if (!goal) return null;

  const remaining = Math.max(0, goal.targetAmount - goal.currentAmount);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const parsed = contributeGoalSchema.safeParse({
      goalId: goal.id,
      amount: amount === '' ? NaN : Number(amount),
      fromAccountId: fromAccountId || undefined,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid amount.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await contributeToGoal(
        goal.id,
        parsed.data.amount,
        parsed.data.fromAccountId
      );
      if (!ok) return;
      setError(null);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={Boolean(goal)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Record Contribution · {goal.title}</DialogTitle>
          <DialogDescription>
            Saved {formatINR(goal.currentAmount)} of {formatINR(goal.targetAmount)} (
            {formatINR(remaining)} remaining).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="contribute-amount"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Contribution Amount (₹)
            </label>
            <Input
              id="contribute-amount"
              type="number"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="font-mono tabular-nums"
            />
            {error && <p className="mt-1 text-xs text-rose-500">{error}</p>}
          </div>

          <div className="flex flex-wrap gap-2">
            {[2000, 5000, 10000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAmount(String(preset))}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-violet-400/25 dark:text-violet-200 dark:hover:bg-violet-500/20 cursor-pointer"
              >
                +{formatINR(preset)}
              </button>
            ))}
          </div>

          <div>
            <label
              htmlFor="contribute-account"
              className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Debit from Personal Account (Optional)
            </label>
            <select
              id="contribute-account"
              value={fromAccountId}
              onChange={(e) => setFromAccountId(e.target.value)}
              className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
            >
              <option value="">Track contribution without debiting an account</option>
              {activePersonalAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({formatINR(acc.balance)})
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" disabled={submitting} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Recording...' : 'Record Contribution'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
