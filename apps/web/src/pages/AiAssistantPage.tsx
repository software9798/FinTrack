import React from 'react';
import { toast } from 'sonner';
import { AiChatWorkspace } from '../components/ai/AiChatWorkspace';
import { useFinanceStore } from '../hooks/useFinanceStore';
import type { AiProposedAction } from '../services/aiApiClient';

export function AiAssistantPage() {
  const { updateBudgetLimit, addBudget, budgets } = useFinanceStore();

  const handleApplyConfirmedAction = async (
    action: AiProposedAction
  ): Promise<boolean> => {
    if (action.scope !== 'personal') return false;
    if (action.actionType === 'UPDATE_BUDGET_LIMIT') {
      const exists = budgets.some(
        (b) => b.category.toLowerCase() === action.category.toLowerCase()
      );
      const ok = exists
        ? await updateBudgetLimit(action.category, action.proposedLimit)
        : await addBudget({
            category: action.category,
            month: new Date().toISOString().slice(0, 7),
            monthlyLimit: action.proposedLimit,
            alertThresholdPct: 80,
          });
      if (ok) {
        toast.success(
          `Applied confirmed budget update: ${action.category} set to ${action.currency} ${action.proposedLimit.toLocaleString('en-IN')}.`
        );
      }
      return ok;
    }
    return false;
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          AI Personal Finance Assistant
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Gemini-powered personal financial coach &amp; AI report generator grounded exclusively in
          your authorized Personal Finance workspace
        </p>
      </div>

      <AiChatWorkspace
        scope="personal"
        onApplyConfirmedAction={handleApplyConfirmedAction}
      />
    </div>
  );
}
