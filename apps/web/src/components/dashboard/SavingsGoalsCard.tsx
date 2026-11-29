import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Home,
  Laptop,
  PiggyBank,
  Plane,
  Plus,
  Rocket,
  ShieldCheck,
} from 'lucide-react';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { SavingsGoal } from '../../types/finance';
import { computeGoalProgress, formatINR } from '../../utils/financeCalculations';
import { ContributeGoalDialog } from '../modals/AddGoalDialog';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Progress } from '../ui/progress';

const GOAL_ICON_MAP = {
  travel: Plane,
  tech: Laptop,
  emergency: ShieldCheck,
  home: Home,
  business: Rocket,
};

export function SavingsGoalsCard() {
  const { goals, navigate, setAddGoalOpen } = useFinanceStore();
  const [selectedGoal, setSelectedGoal] = useState<SavingsGoal | null>(null);

  const visibleGoals = useMemo(
    () => goals.filter((g) => g.status !== 'archived'),
    [goals]
  );

  const featuredGoal = visibleGoals.find((g) => g.featured) ?? visibleGoals[0];
  const secondaryGoals = visibleGoals
    .filter((g) => g.id !== featuredGoal?.id)
    .slice(0, 2);

  const featuredPct = featuredGoal
    ? computeGoalProgress(featuredGoal.currentAmount, featuredGoal.targetAmount)
    : 0;

  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (featuredPct / 100) * ringCircumference;

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      {/* Header */}
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PiggyBank className="h-4 w-4 text-violet-500 dark:text-violet-300" />
          <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
            Savings Goals
          </h2>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setAddGoalOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-violet-600/12 px-2.5 py-1 text-xs font-semibold text-violet-700 hover:bg-violet-600/20 dark:bg-violet-500/20 dark:text-violet-200 dark:hover:bg-violet-500/30 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            New Goal
          </button>
          <button
            type="button"
            onClick={() => navigate('/goals')}
            className="inline-flex items-center gap-1 text-xs font-medium text-violet-600 hover:text-violet-700 dark:text-violet-300 dark:hover:text-white whitespace-nowrap cursor-pointer"
          >
            View All
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {visibleGoals.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 p-6 text-center dark:border-violet-400/20">
          <PiggyBank className="h-7 w-7 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">
            No active savings goals yet
          </p>
          <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
            Set a personal savings target and record contributions to track progress automatically.
          </p>
          <Button size="sm" className="mt-4" onClick={() => setAddGoalOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Create Savings Goal
          </Button>
        </div>
      ) : (
        <>
          {featuredGoal && (
            <div className="mb-4 flex flex-col items-center gap-4 sm:flex-row">
              <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
                <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90">
                  <defs>
                    <linearGradient id="goal-ring-grad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#10B981" />
                      <stop offset="100%" stopColor="#22D3EE" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="48"
                    cy="48"
                    r={ringRadius}
                    fill="none"
                    stroke="currentColor"
                    className="text-slate-200 dark:text-white/10"
                    strokeWidth="8"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r={ringRadius}
                    fill="none"
                    stroke="url(#goal-ring-grad)"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <PiggyBank className="mb-0.5 h-4 w-4 text-violet-500 dark:text-violet-300" />
                  <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                    {featuredPct}%
                  </span>
                </div>
              </div>

              <div className="w-full min-w-0 flex-1 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {featuredGoal.title}
                    </h3>
                    <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Target {formatINR(featuredGoal.targetAmount)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedGoal(featuredGoal)}
                    className="rounded-lg border border-violet-300/70 bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-400/30 dark:bg-violet-500/20 dark:text-violet-100 dark:hover:bg-violet-500/30 whitespace-nowrap cursor-pointer"
                  >
                    + Add Funds
                  </button>
                </div>

                <div className="flex items-baseline justify-between font-mono text-sm tabular-nums">
                  <span className="font-bold text-slate-900 dark:text-white">
                    {formatINR(featuredGoal.targetAmount)}
                  </span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    {formatINR(featuredGoal.currentAmount)}
                  </span>
                </div>
                <Progress value={featuredPct} />
              </div>
            </div>
          )}

          {secondaryGoals.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {secondaryGoals.map((goal) => {
                const pct = computeGoalProgress(goal.currentAmount, goal.targetAmount);
                const Icon = GOAL_ICON_MAP[goal.category] ?? PiggyBank;
                return (
                  <button
                    key={goal.id}
                    type="button"
                    onClick={() => setSelectedGoal(goal)}
                    className="group rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-left transition-all hover:border-violet-400/50 hover:bg-violet-50/50 dark:border-violet-400/20 dark:bg-[#151B3E]/70 dark:hover:border-violet-400/45 dark:hover:bg-[#1A214A] cursor-pointer"
                  >
                    <div className="mb-2 flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-300">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                          {goal.title}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatINR(goal.targetAmount)}
                        </p>
                      </div>
                    </div>

                    <div className="mb-1.5 flex items-center justify-between font-mono text-xs tabular-nums">
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatINR(goal.currentAmount)}
                      </span>
                      <span className="text-slate-500 dark:text-slate-300">{pct}%</span>
                    </div>
                    <Progress value={pct} className="h-1.5" />
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      <ContributeGoalDialog
        goal={selectedGoal}
        onClose={() => setSelectedGoal(null)}
      />
    </Card>
  );
}
