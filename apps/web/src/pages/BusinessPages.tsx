import React from 'react';
import {
  Briefcase,
  CheckCircle2,
  FileText,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react';
import { IncomeExpenseChartCard } from '../components/dashboard/IncomeExpenseChartCard';
import { SpendingBreakdownCard } from '../components/dashboard/SpendingBreakdownCard';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { useFinanceStore } from '../hooks/useFinanceStore';
import { formatINR } from '../utils/financeCalculations';

export function BusinessDashboardPage() {
  const { netWorth, invoices, contacts, navigate } = useFinanceStore();

  const receivables = invoices
    .filter((i) => i.status !== 'paid')
    .reduce((s, i) => s + i.amount, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            Business Finance Overview
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Operating cash, receivables, client invoices, and vendor payouts · Demonstration Data
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate('/invoices')}>
            View Invoices
          </Button>
          <Button size="sm" onClick={() => navigate('/dashboard')}>
            Personal Dashboard
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Briefcase className="h-3.5 w-3.5 text-sky-500" />
            Business Balance
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(netWorth.businessBalance)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <FileText className="h-3.5 w-3.5 text-violet-500" />
            Open Receivables
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {formatINR(receivables)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
            Active Clients & Vendors
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {contacts.length}
          </p>
        </Card>
      </div>

      <InvoicesPage embedded />
    </div>
  );
}

export function InvoicesPage({ embedded = false }: { embedded?: boolean }) {
  const { invoices, markInvoicePaid } = useFinanceStore();

  return (
    <div className="space-y-4">
      {!embedded && (
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            Invoices & Receivables
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Track issued client invoices and settlement status · Demonstration Data
          </p>
        </div>
      )}

      <Card className="p-5">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-400">
                <th className="pb-3 font-medium">Invoice #</th>
                <th className="pb-3 font-medium">Client</th>
                <th className="pb-3 font-medium">Due Date</th>
                <th className="pb-3 text-right font-medium">Amount</th>
                <th className="pb-3 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                  <td className="py-3 font-mono font-semibold text-violet-700 dark:text-violet-300">
                    {inv.invoiceNumber}
                  </td>
                  <td className="py-3 font-semibold text-slate-900 dark:text-white">
                    {inv.clientName}
                  </td>
                  <td className="py-3 font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {inv.dueDate}
                  </td>
                  <td className="py-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatINR(inv.amount)}
                  </td>
                  <td className="py-3 text-right">
                    {inv.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Paid
                      </span>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => markInvoicePaid(inv.id)}
                      >
                        Mark Paid ({inv.status})
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

export function ContactsDirectoryPage({ role }: { role: 'customer' | 'vendor' }) {
  const { contacts } = useFinanceStore();
  const list = contacts.filter((c) => c.role === role);
  const Icon = role === 'customer' ? Users : Truck;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          {role === 'customer' ? 'Customers Directory' : 'Vendors Directory'}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Billed volume and settlement terms · Demonstration Data
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {list.map((c) => (
          <Card key={c.id} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
                  <Icon className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {c.name}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {c.company} · {c.email}
                  </p>
                </div>
              </div>
              <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                {formatINR(c.totalVolume)}
              </span>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function AnalyticsPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          Cross-Workspace Analytics
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Comparative income, expense velocity, and spending shares · Demonstration Data
        </p>
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <IncomeExpenseChartCard />
        <SpendingBreakdownCard />
      </div>
    </div>
  );
}
