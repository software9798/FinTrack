import React from 'react';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { BusinessCurrency, CompanyInvoiceStatus } from '../../types/business';
import { formatBusinessCurrency } from '../../utils/businessCalculations';

export function BusinessPageHeader({
  icon: Icon,
  title,
  subtitle,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  const { activeBusiness } = useFinanceStore();
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-600/15 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300">
          <Icon className="h-5 w-5" />
        </span>
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h1>
            <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              {activeBusiness.name}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

export function formatMoneyForCompany(
  amount: number,
  currency: BusinessCurrency = 'INR',
  options?: { showSign?: boolean; compact?: boolean }
): string {
  return formatBusinessCurrency(amount, currency, options);
}

export function getInvoiceStatusMeta(status: CompanyInvoiceStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'paid':
      return {
        label: 'Paid',
        className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
      };
    case 'partially_paid':
      return {
        label: 'Partially Paid',
        className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
      };
    case 'overdue':
      return {
        label: 'Overdue',
        className: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
      };
    default:
      return {
        label: 'Unpaid',
        className: 'bg-sky-500/15 text-sky-700 dark:text-cyan-300',
      };
  }
}

export function isSafeDisplayUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.includes('..') || trimmed.includes('\\')) return false;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  if (/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  if (/^\/uploads\/[a-zA-Z0-9/_\-.]+$/.test(trimmed)) {
    return true;
  }
  if (/^\/api\/v1\/documents\/(signed\/[\w-]+|\d+\/(download|preview))$/.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}
