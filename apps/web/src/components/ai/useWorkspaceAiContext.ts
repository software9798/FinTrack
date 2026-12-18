import { useMemo } from 'react';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type {
  AiWorkspaceScope,
  BusinessAiContextPayload,
  PersonalAiContextPayload,
  WorkspaceAiContextPayload,
} from '../../services/aiApiClient';

export function formatAiMoney(amount: number, currency: string, compact = false): string {
  const sym =
    currency === 'INR'
      ? '₹'
      : currency === 'USD'
        ? '$'
        : currency === 'EUR'
          ? '€'
          : currency === 'GBP'
            ? '£'
            : `${currency} `;

  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';

  if (compact) {
    if (currency === 'INR') {
      if (abs >= 1e7) return `${sign}${sym}${(abs / 1e7).toFixed(2)}Cr`;
      if (abs >= 1e5) return `${sign}${sym}${(abs / 1e5).toFixed(1)}L`;
      if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(0)}K`;
    } else {
      if (abs >= 1e6) return `${sign}${sym}${(abs / 1e6).toFixed(2)}M`;
      if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(1)}K`;
    }
  }

  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return `${sign}${sym}${abs.toLocaleString(locale, { maximumFractionDigits: 0 })}`;
}

/**
 * Strictly constructs EITHER a PersonalAiContextPayload OR a BusinessAiContextPayload.
 * Personal scope NEVER reads business state; Business scope ONLY reads activeBusiness.
 */
export function useWorkspaceAiContext(scope: AiWorkspaceScope): {
  context: WorkspaceAiContextPayload;
  workspaceKey: string;
  currency: string;
  workspaceName: string;
} {
  const {
    user,
    personalWorkspaceId,
    accounts,
    transactions,
    budgets,
    goals,
    assetsLiabilities,
    bills,
    activeBusiness,
    businessBudgetsLive,
  } = useFinanceStore();

  return useMemo(() => {
    if (scope === 'personal') {
      const wsId = personalWorkspaceId || `personal-${user.email.toLowerCase()}`;
      const personalCtx: PersonalAiContextPayload = {
        scope: 'personal',
        workspaceId: wsId,
        workspaceName: `${user.name}'s Personal Finance`,
        currency: 'INR',
        accounts: accounts
          .filter((a) => !a.archived && a.workspace === 'personal')
          .map((a) => ({
            id: a.id,
            name: a.name,
            accountType: a.accountType,
            balance: a.balance,
          })),
        transactions: transactions
          .filter((t) => t.status !== 'archived' && t.workspace === 'personal')
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, 250)
          .map((t) => ({
            id: t.id,
            date: t.date,
            amount: t.amount,
            type: t.type,
            category: t.category,
            merchant: t.merchant,
            description: t.description,
            isInternalTransfer: Boolean(t.isInternalTransfer),
          })),
        budgets: budgets.map((b) => ({
          id: b.id,
          category: b.category,
          limitAmount: b.monthlyLimit,
          spentAmount: b.spent,
          previousSpent: b.previousMonthSpent,
        })),
        goals: goals
          .filter((g) => g.status !== 'archived')
          .map((g) => ({
            id: g.id,
            title: g.title,
            targetAmount: g.targetAmount,
            currentAmount: g.currentAmount,
            monthlyContribution: g.monthlyContribution,
            deadline: g.deadline,
          })),
        assets: assetsLiabilities
          .filter((item) => item.kind === 'asset')
          .map((item) => ({
            name: item.name,
            value: item.value,
            category: item.subCategory,
          })),
        liabilities: assetsLiabilities
          .filter((item) => item.kind === 'liability')
          .map((item) => ({
            name: item.name,
            balance: item.value,
            category: item.subCategory,
          })),
        upcomingBills: bills.map((b) => ({
          id: b.id,
          title: b.title,
          amount: b.amount,
          dueDate: b.dueDate,
          status: b.status,
        })),
      };

      return {
        context: personalCtx,
        workspaceKey: `personal:${wsId}`,
        currency: personalCtx.currency,
        workspaceName: personalCtx.workspaceName,
      };
    }

    const bizCtx: BusinessAiContextPayload = {
      scope: 'business',
      workspaceId: activeBusiness.id,
      workspaceName: activeBusiness.name,
      legalName: activeBusiness.legalName || activeBusiness.name,
      currency: activeBusiness.currency || 'INR',
      gstin: activeBusiness.gstin || null,
      accounts: activeBusiness.accounts
        .filter((a) => !a.archived)
        .map((a) => ({
          id: a.id,
          name: a.name,
          accountType: a.accountType,
          balance: a.balance,
        })),
      transactions: [...activeBusiness.transactions]
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 250)
        .map((t) => ({
          id: t.id,
          date: t.date,
          amount: t.amount,
          type: t.type,
          category: t.category,
          merchant: t.counterparty,
          description: t.description,
          isInternalTransfer: Boolean(t.isInternalTransfer || t.type === 'transfer'),
        })),
      invoices: activeBusiness.invoices.slice(0, 150).map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.clientName,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        totalAmount: inv.amount,
        paidAmount: inv.amountPaid,
        balanceDue: inv.balanceDue,
        status: inv.status,
      })),
      vendorBills: activeBusiness.bills.slice(0, 100).map((b) => ({
        id: b.id,
        title: b.title,
        amount: b.amount,
        dueDate: b.dueDate,
        status: b.status,
      })),
      budgets: businessBudgetsLive.map((b) => ({
        id: b.id,
        category: b.category || b.name,
        limitAmount: b.monthlyLimit,
        spentAmount: b.actual,
        previousSpent: 0,
      })),
    };

    return {
      context: bizCtx,
      workspaceKey: `business:${activeBusiness.id}`,
      currency: bizCtx.currency,
      workspaceName: bizCtx.workspaceName,
    };
  }, [
    scope,
    personalWorkspaceId,
    user.email,
    user.name,
    accounts,
    transactions,
    budgets,
    goals,
    assetsLiabilities,
    bills,
    activeBusiness,
    businessBudgetsLive,
  ]);
}
