import React, { useMemo, useState } from 'react';
import {
  Archive,
  Calendar,
  CheckCircle2,
  Pencil,
  Plus,
  Target,
} from 'lucide-react';
import {
  ContributeGoalDialog,
  EditGoalDialog,
} from '../components/modals/AddGoalDialog';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { useFinanceStore } from '../hooks/useFinanceStore';
import type { SavingsGoal } from '../types/finance';
import { formatINR } from '../utils/financeCalculations';

type GoalTab = 'active' | 'completed' | 'archived' | 'all';

export function GoalsPage() {
  const { goals, setAddGoalOpen, completeGoal, archiveGoal } = useFinanceStore();

  const [tab, setTab] = useState<GoalTab>('active');
  const [selectedForContribute, setSelectedForContribute] =
    useState<SavingsGoal | null>(null);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [completeTarget, setCompleteTarget] = useState<SavingsGoal | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<SavingsGoal | null>(null);

  const normalizedGoals = useMemo(
    () =>
      goals.map((g) => ({
        ...g,
        status: g.status ?? (g.currentAmount >= g.targetAmount ? 'completed' : 'active'),
      })),
    [goals]
  );

  const visibleGoals = useMemo(() => {
    if (tab === 'all') return normalizedGoals;
    return normalizedGoals.filter((g) => g.status === tab);
  }, [normalizedGoals, tab]);

  const activeGoals = normalizedGoals.filter((g) => g.status !== 'archived');
  const totalTarget = activeGoals.reduce((s, g) => s + g.targetAmount, 0);
  const totalSaved = activeGoals.reduce((s, g) => s + g.currentAmount, 0);
  const overallPct =
    totalTarget > 0 ? Math.min(100, Math.round((totalSaved / totalTarget) * 100)) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Savings Goals
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Set personal target amounts, record contributions, track progress, and complete or archive goals.
          </p>
        </div>
        <Button size="sm" onClick={() => setAddGoalOpen(true)}>
          <Plus className="h-4 w-4" />
          New Savings Goal
        </Button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Saved</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(totalSaved)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Combined Target</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(totalTarget)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Overall Progress</p>
          <p className="mt-1 font-mono text-2xl font-bold text-violet-600 dark:text-cyan-400 tabular-nums">
            {overallPct}%
          </p>
        </Card>
      </div>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2 dark:border-white/10">
        {(
          [
            ['active', 'Active'],
            ['completed', 'Completed'],
            ['archived', 'Archived'],
            ['all', 'All Goals'],
          ] as [GoalTab, string][]
        ).map(([value, label]) => {
          const count =
            value === 'all'
              ? normalizedGoals.length
              : normalizedGoals.filter((g) => g.status === value).length;
          return (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                tab === value
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]'
              }`}
            >
              {label} ({count})
            </button>
          );
        })}
      </div>

      {/* Goals Grid */}
      {visibleGoals.length === 0 ? (
        <Card className="flex flex-col items-center justify-center p-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
            <Target className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">
            No {tab === 'all' ? '' : tab} savings goals yet
          </h2>
          <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Create a personal savings goal with a target amount and date, then log contributions from your personal accounts.
          </p>
          <Button className="mt-5" onClick={() => setAddGoalOpen(true)}>
            <Plus className="h-4 w-4" />
            Create Savings Goal
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {visibleGoals.map((goal) => {
            const pct =
              goal.targetAmount > 0
                ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100))
                : 0;
            const remaining = Math.max(0, goal.targetAmount - goal.currentAmount);
            const isArchived = goal.status === 'archived';
            const isCompleted = goal.status === 'completed';

            return (
              <Card
                key={goal.id}
                className={`flex flex-col justify-between p-5 ${
                  isArchived ? 'opacity-65 border-dashed' : ''
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-semibold text-slate-900 dark:text-white">
                        {goal.title}
                      </h3>
                      <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                        <Calendar className="h-3.5 w-3.5" />
                        Target: {goal.deadline}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-semibold capitalize ${
                        isCompleted
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : isArchived
                            ? 'text-slate-400'
                            : 'text-violet-600 dark:text-cyan-400'
                      }`}
                    >
                      {isCompleted ? 'Completed' : isArchived ? 'Archived' : `${pct}%`}
                    </span>
                  </div>

                  <div className="mt-4 flex items-baseline justify-between">
                    <span className="font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatINR(goal.currentAmount)}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      of {formatINR(goal.targetAmount)}
                    </span>
                  </div>

                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isCompleted
                          ? 'bg-emerald-500'
                          : 'bg-gradient-to-r from-violet-500 to-cyan-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {remaining > 0 ? `${formatINR(remaining)} to go` : 'Target reached'}
                    </span>
                    <span>Plan: {formatINR(goal.monthlyContribution)}/mo</span>
                  </div>
                </div>

                {!isArchived && (
                  <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-white/10">
                    {!isCompleted && (
                      <Button
                        size="sm"
                        className="w-full"
                        onClick={() => setSelectedForContribute(goal)}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Record Contribution
                      </Button>
                    )}
                    <div className="flex items-center justify-between gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingGoal(goal)}
                        aria-label={`Edit goal ${goal.title}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      {!isCompleted && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setCompleteTarget(goal)}
                          aria-label={`Mark ${goal.title} complete`}
                          className="text-emerald-600 hover:text-emerald-700 dark:text-emerald-400"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Complete
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setArchiveTarget(goal)}
                        aria-label={`Archive goal ${goal.title}`}
                        className="text-rose-600 hover:text-rose-700 dark:text-rose-400"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Archive
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <ContributeGoalDialog
        goal={selectedForContribute}
        onClose={() => setSelectedForContribute(null)}
      />

      <EditGoalDialog goal={editingGoal} onClose={() => setEditingGoal(null)} />

      <ConfirmDialog
        open={Boolean(completeTarget)}
        onOpenChange={(o) => !o && setCompleteTarget(null)}
        title={`Mark "${completeTarget?.title ?? ''}" as completed?`}
        description="This marks the savings goal as completed so you can celebrate your milestone and move it to the Completed tab."
        confirmLabel="Mark Complete"
        onConfirm={() => {
          if (completeTarget) return completeGoal(completeTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(o) => !o && setArchiveTarget(null)}
        title={`Archive "${archiveTarget?.title ?? ''}"?`}
        description="Archived goals are hidden from your active savings dashboard while retaining their contribution history."
        confirmLabel="Archive Goal"
        variant="destructive"
        onConfirm={() => {
          if (archiveTarget) return archiveGoal(archiveTarget.id);
        }}
      />
    </div>
  );
}
