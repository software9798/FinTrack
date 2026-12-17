import React from 'react';
import { AlertTriangle, Building2, Calendar, FilePlus2, Plus, RefreshCw } from 'lucide-react';
import { BusinessAiAssistantCard } from '../components/business/BusinessAiAssistantCard';
import { BusinessAiInsightsCard } from '../components/business/BusinessAiInsightsCard';
import { BusinessExpenseBreakdownCard } from '../components/business/BusinessExpenseBreakdownCard';
import { BusinessKpiCards } from '../components/business/BusinessKpiCards';
import {
  BusinessGoalsCard,
  PendingInvoicesCard,
  RecentBusinessTransactionsCard,
  UpcomingBusinessBillsCard,
} from '../components/business/BusinessOperationsCards';
import { RevenueExpenseChartCard } from '../components/business/RevenueExpenseChartCard';
import { Button } from '../components/ui/button';
import { useFinanceStore } from '../hooks/useFinanceStore';
import type { BusinessDateFilter } from '../types/business';

const DATE_FILTERS: { id: BusinessDateFilter; label: string }[] = [
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'this_quarter', label: 'This Quarter' },
  { id: 'this_year', label: 'This Year' },
];

export function BusinessDashboardPage() {
  const {
    activeBusiness,
    hasBusinessWorkspaces,
    businessLoading,
    businessSyncError,
    retryBusinessSync,
    businessDateFilter,
    setBusinessDateFilter,
    setAddBusinessTxOpen,
    setAddInvoiceOpen,
    setAddBusinessOpen,
  } = useFinanceStore();

  if (!hasBusinessWorkspaces) {
    return (
      <div className="space-y-5">
        {businessSyncError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/12 dark:text-amber-100"
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
              <span>
                <strong>Business Workspace Sync Issue:</strong> {businessSyncError}
              </span>
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={businessLoading}
              onClick={() => void retryBusinessSync()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${businessLoading ? 'animate-spin' : ''}`} />
              Retry Sync
            </Button>
          </div>
        )}

        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-6 py-16 text-center shadow-xs dark:border-violet-400/20 dark:bg-[#0E1430]">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 via-purple-600 to-indigo-600 text-white shadow-[0_6px_20px_rgba(124,58,237,0.45)]">
            {businessLoading ? (
              <RefreshCw className="h-6 w-6 animate-spin" />
            ) : (
              <Building2 className="h-6 w-6" />
            )}
          </span>
          <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
            {businessLoading ? 'Loading Business Workspaces...' : 'No Business Workspace Yet'}
          </h1>
          <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
            {businessLoading
              ? 'Synchronizing your company accounts, invoices, and business ledger from the database.'
              : 'Create a dedicated company workspace to manage business bank accounts, invoices, vendor bills, GST reports, and isolated AI insights.'}
          </p>
          {!businessLoading && (
            <Button className="mt-5" onClick={() => setAddBusinessOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Business Workspace
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Business Header: Company Identity + Workspace Badge + Date Filters */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-purple-600 to-indigo-600 text-white shadow-[0_6px_20px_rgba(124,58,237,0.45)]">
            <Building2 className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                {activeBusiness.name}
              </h1>
              <span className="inline-flex items-center rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                Business Workspace
              </span>
              {businessLoading && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <RefreshCw className="h-3 w-3 animate-spin text-violet-500" />
                  Syncing
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Business Finance Dashboard · {activeBusiness.industry}
              {activeBusiness.gstin ? ` · GSTIN ${activeBusiness.gstin}` : ''} · {activeBusiness.currency}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 xl:flex-nowrap">
          {/* Date Filter Tabs */}
          <div
            role="group"
            aria-label="Business dashboard date range"
            className="inline-flex shrink-0 flex-nowrap items-center gap-0.5 rounded-xl border border-slate-200 bg-white p-1 dark:border-violet-400/20 dark:bg-[#101533]"
          >
            <Calendar className="ml-1.5 mr-1 hidden h-3.5 w-3.5 text-slate-400 sm:block" />
            {DATE_FILTERS.map((item) => {
              const active = businessDateFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setBusinessDateFilter(item.id)}
                  aria-pressed={active}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-violet-600 to-purple-600 text-white shadow-[0_4px_14px_rgba(124,58,237,0.4)]'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <Button
            type="button"
            size="sm"
            variant="outline"
            className="shrink-0"
            onClick={() => setAddInvoiceOpen(true)}
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            Invoice
          </Button>
          <Button
            type="button"
            size="sm"
            className="shrink-0"
            onClick={() => setAddBusinessTxOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Entry
          </Button>
        </div>
      </div>

      {businessSyncError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/12 dark:text-amber-100"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <span>
              <strong>Business Workspace Sync Issue:</strong> {businessSyncError}
            </span>
          </div>
          <Button
            size="sm"
            variant="secondary"
            disabled={businessLoading}
            onClick={() => void retryBusinessSync()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${businessLoading ? 'animate-spin' : ''}`} />
            Retry Sync
          </Button>
        </div>
      )}

      {/* Row 1: Business AI Assistant + 5-Card KPI Cluster (Cash Balance, Revenue, Expenses, Net Profit, Health) */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-5">
          <BusinessAiAssistantCard />
        </div>
        <div className="xl:col-span-7">
          <BusinessKpiCards />
        </div>
      </section>

      {/* Row 2: Revenue vs Expenses Chart + Expense Breakdown + Business AI Insights */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-5">
          <RevenueExpenseChartCard />
        </div>
        <div className="xl:col-span-4">
          <BusinessExpenseBreakdownCard />
        </div>
        <div className="xl:col-span-3">
          <BusinessAiInsightsCard />
        </div>
      </section>

      {/* Row 3: Pending Invoices + Upcoming Business Bills */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-6">
          <PendingInvoicesCard />
        </div>
        <div className="xl:col-span-6">
          <UpcomingBusinessBillsCard />
        </div>
      </section>

      {/* Row 4: Recent Business Transactions + Business Goals */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <RecentBusinessTransactionsCard />
        </div>
        <div className="xl:col-span-5">
          <BusinessGoalsCard />
        </div>
      </section>
    </div>
  );
}
