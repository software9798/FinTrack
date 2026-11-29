import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Building2,
  CheckCircle2,
  Download,
  FileBarChart2,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Landmark,
  Lightbulb,
  Package,
  Plus,
  Receipt,
  Scale,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { BUSINESS_QUICK_PROMPTS } from '../../../../services/ai/businessAssistant';
import { AiAssistantBotArt } from '../components/brand/FinTrackLogo';
import { BusinessExpenseBreakdownCard } from '../components/business/BusinessExpenseBreakdownCard';
import { RevenueExpenseChartCard } from '../components/business/RevenueExpenseChartCard';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Progress } from '../components/ui/progress';
import { Switch } from '../components/ui/switch';
import { useFinanceStore } from '../hooks/useFinanceStore';
import { buildBusinessRevenueExpenseSeries } from '../utils/businessCalculations';
import { formatINR } from '../utils/financeCalculations';

function PageHeader({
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

/* 1. Business Transactions (/business/transactions) */
export function BusinessTransactionsPage() {
  const {
    activeBusiness,
    businessKpis,
    setAddBusinessTxOpen,
    deleteBusinessTransaction,
  } = useFinanceStore();
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeBusiness.transactions.filter((tx) => {
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (!q) return true;
      return (
        tx.description.toLowerCase().includes(q) ||
        tx.counterparty.toLowerCase().includes(q) ||
        tx.category.toLowerCase().includes(q)
      );
    });
  }, [activeBusiness.transactions, query, typeFilter]);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Wallet}
        title="Business Transactions"
        subtitle="Company-only revenue and operating expense ledger (isolated from personal accounts)"
        action={
          <Button type="button" size="sm" onClick={() => setAddBusinessTxOpen(true)}>
            <Plus className="h-4 w-4" />
            Record Entry
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Revenue</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(businessKpis.totalRevenue)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Expenses</p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatINR(businessKpis.totalExpenses)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Net Operating Cash</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(businessKpis.netProfit)}
          </p>
        </Card>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by client, vendor, category, or description..."
            className="max-w-sm"
          />
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-violet-400/20 dark:bg-[#0D1330]">
            {(['all', 'income', 'expense'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTypeFilter(tab)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                  typeFilter === tab
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-violet-400/15 dark:text-slate-400">
                <th className="pb-2.5 font-medium">Date</th>
                <th className="pb-2.5 font-medium">Description</th>
                <th className="pb-2.5 font-medium">Counterparty</th>
                <th className="pb-2.5 font-medium">Category</th>
                <th className="pb-2.5 font-medium">Account</th>
                <th className="pb-2.5 text-right font-medium">Amount</th>
                <th className="pb-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-violet-400/10">
              {filtered.map((tx) => {
                const isIncome = tx.type === 'income';
                return (
                  <tr key={tx.id}>
                    <td className="py-3 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {tx.date}
                    </td>
                    <td className="py-3 pr-3 font-medium text-slate-900 dark:text-white">
                      <span className="inline-flex items-center gap-2">
                        {isIncome ? (
                          <ArrowUpRight className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <ArrowDownLeft className="h-3.5 w-3.5 text-rose-500" />
                        )}
                        {tx.description}
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-xs text-slate-600 dark:text-slate-300">
                      {tx.counterparty}
                    </td>
                    <td className="py-3 pr-3 text-xs text-slate-600 dark:text-violet-200/80">
                      {tx.category}
                    </td>
                    <td className="py-3 pr-3 text-xs text-slate-500 dark:text-slate-400">
                      {tx.accountName}
                    </td>
                    <td
                      className={`py-3 pr-3 text-right font-mono font-semibold tabular-nums ${
                        isIncome
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatINR(isIncome ? tx.amount : -tx.amount, { showSign: true })}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        aria-label={`Remove ${tx.description}`}
                        onClick={() => deleteBusinessTransaction(tx.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

/* 2. Business Accounts (/business/accounts) */
export function BusinessAccountsPage() {
  const { activeBusiness, businessKpis } = useFinanceStore();

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Landmark}
        title="Business Accounts"
        subtitle="Corporate current accounts, operating reserves, and merchant settlement balances"
      />

      <Card className="p-5">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Combined Business Cash Balance ({activeBusiness.name})
        </p>
        <p className="mt-1 font-mono text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
          {formatINR(businessKpis.cashBalance)}
        </p>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {activeBusiness.accounts.map((acc) => (
          <Card key={acc.id} className="p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{acc.name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {acc.bankName} · {acc.maskedNumber}
                </p>
              </div>
              <span className="rounded-md bg-violet-500/15 px-2 py-0.5 text-[11px] font-semibold uppercase text-violet-700 dark:text-violet-300">
                {acc.accountType.replace('_', ' ')}
              </span>
            </div>

            <div className="mt-5 flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                {formatINR(acc.balance)}
              </span>
              <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                +{acc.changePercent}% MoM
              </span>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

/* 3. Customers & Vendors (/business/contacts) */
export function BusinessContactsPage() {
  const { activeBusiness } = useFinanceStore();
  const [roleTab, setRoleTab] = useState<'all' | 'customer' | 'vendor'>('all');

  const parties = activeBusiness.parties.filter((p) =>
    roleTab === 'all' ? true : p.role === roleTab
  );

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Users}
        title="Customers & Vendors"
        subtitle="B2B client accounts and supplier directory with GSTIN records"
        action={
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 dark:border-violet-400/20 dark:bg-[#101533]">
            {(['all', 'customer', 'vendor'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setRoleTab(tab)}
                className={`rounded-md px-3 py-1 text-xs font-semibold capitalize cursor-pointer ${
                  roleTab === tab
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {tab === 'all' ? 'All' : `${tab}s`}
              </button>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {parties.map((party) => (
          <Card key={party.id} className="p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-slate-900 dark:text-white">
                  {party.organization}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {party.name} · {party.email}
                </p>
              </div>
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${
                  party.role === 'customer'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-sky-500/15 text-sky-700 dark:text-cyan-300'
                }`}
              >
                {party.role}
              </span>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-violet-400/15">
              <span className="font-mono text-slate-500 dark:text-slate-400">
                GSTIN: {party.gstin}
              </span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {formatINR(party.volume)}
              </span>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

/* 4. Products & Services (/business/products) */
export function BusinessProductsPage() {
  const { activeBusiness } = useFinanceStore();

  const totalCatalogMrr = activeBusiness.products.reduce(
    (s, p) => s + p.unitPrice * p.monthlyUnits,
    0
  );

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Package}
        title="Products & Services"
        subtitle="Billable retainers, SaaS subscriptions, and service SKUs with GST slabs"
      />

      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">Catalog SKUs</p>
          <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
            Est. Monthly Run-Rate: {formatINR(totalCatalogMrr)}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-violet-400/15 dark:text-slate-400">
                <th className="pb-2.5 font-medium">SKU</th>
                <th className="pb-2.5 font-medium">Item Name</th>
                <th className="pb-2.5 font-medium">Type</th>
                <th className="pb-2.5 text-right font-medium">Unit Price</th>
                <th className="pb-2.5 text-right font-medium">Monthly Units</th>
                <th className="pb-2.5 text-right font-medium">GST</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-violet-400/10">
              {activeBusiness.products.map((prod) => (
                <tr key={prod.id}>
                  <td className="py-3 pr-3 font-mono text-xs text-violet-600 dark:text-violet-300">
                    {prod.sku}
                  </td>
                  <td className="py-3 pr-3 font-medium text-slate-900 dark:text-white">
                    {prod.name}
                  </td>
                  <td className="py-3 pr-3 text-xs text-slate-500 dark:text-slate-400">
                    {prod.type}
                  </td>
                  <td className="py-3 pr-3 text-right font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                    {formatINR(prod.unitPrice)}
                  </td>
                  <td className="py-3 pr-3 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                    {prod.monthlyUnits}
                  </td>
                  <td className="py-3 text-right font-mono text-xs text-slate-500 dark:text-slate-400">
                    {prod.gstRate}%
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

/* 5. Invoices & Payments (/business/invoices) */
export function BusinessInvoicesPage() {
  const { activeBusiness, markCompanyInvoicePaid, setAddInvoiceOpen } = useFinanceStore();

  const paidSum = activeBusiness.invoices
    .filter((i) => i.status === 'paid')
    .reduce((s, i) => s + i.amount, 0);
  const openSum = activeBusiness.invoices
    .filter((i) => i.status !== 'paid')
    .reduce((s, i) => s + i.amount, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={FileText}
        title="Invoices & Payments"
        subtitle="Client billing, receivables aging, and instant payment settlement"
        action={
          <Button type="button" size="sm" onClick={() => setAddInvoiceOpen(true)}>
            <Plus className="h-4 w-4" />
            Create Invoice
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Collected Revenue</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatINR(paidSum)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Pending & Overdue Receivables</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-600 dark:text-amber-300 tabular-nums">
            {formatINR(openSum)}
          </p>
        </Card>
      </div>

      <Card className="p-5">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-violet-400/15 dark:text-slate-400">
                <th className="pb-2.5 font-medium">Invoice #</th>
                <th className="pb-2.5 font-medium">Client</th>
                <th className="pb-2.5 font-medium">Due Date</th>
                <th className="pb-2.5 font-medium">Status</th>
                <th className="pb-2.5 text-right font-medium">Amount</th>
                <th className="pb-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-violet-400/10">
              {activeBusiness.invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-3 pr-3 font-mono text-xs font-semibold text-violet-600 dark:text-violet-300">
                    {inv.invoiceNumber}
                  </td>
                  <td className="py-3 pr-3 font-medium text-slate-900 dark:text-white">
                    {inv.clientName}
                  </td>
                  <td className="py-3 pr-3 text-xs text-slate-500 dark:text-slate-400">
                    {inv.dueDate} ({inv.dueLabel})
                  </td>
                  <td className="py-3 pr-3 text-xs font-semibold capitalize">
                    <span
                      className={
                        inv.status === 'paid'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : inv.status === 'overdue'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-sky-600 dark:text-cyan-400'
                      }
                    >
                      {inv.status}
                    </span>
                  </td>
                  <td className="py-3 pr-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatINR(inv.amount)}
                  </td>
                  <td className="py-3 text-right">
                    {inv.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Settled
                      </span>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => markCompanyInvoicePaid(inv.id)}
                      >
                        Mark Paid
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

/* 6. Bills & Purchases (/business/bills) */
export function BusinessBillsPage() {
  const { activeBusiness, payBusinessBill, toggleBusinessBillAutopay } = useFinanceStore();

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Receipt}
        title="Bills & Purchases"
        subtitle="Supplier payables, cloud infrastructure bills, and recurring vendor autopay"
      />

      <div className="space-y-3">
        {activeBusiness.bills.map((bill) => (
          <Card key={bill.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">{bill.title}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {bill.vendorName} · {bill.category} · Due {bill.dueDate} ({bill.dueLabel})
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span>Autopay</span>
                <Switch
                  checked={bill.autopay}
                  onCheckedChange={() => toggleBusinessBillAutopay(bill.id)}
                  aria-label={`Toggle autopay for ${bill.title}`}
                />
              </label>

              <span className="font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums">
                {formatINR(bill.amount)}
              </span>

              {bill.status === 'paid' ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  Paid
                </span>
              ) : (
                <Button type="button" size="sm" onClick={() => payBusinessBill(bill.id)}>
                  Pay Vendor
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

/* 7. Budgets & Expenses (/business/budgets) */
export function BusinessBudgetsPage() {
  const { activeBusiness, updateBusinessBudgetLimit } = useFinanceStore();

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Wallet}
        title="Budgets & Expenses"
        subtitle="Departmental monthly spending caps and live utilization controls"
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-7">
          {activeBusiness.budgets.map((b) => {
            const pct = Math.min(100, Math.round((b.spent / Math.max(1, b.monthlyLimit)) * 100));
            const over = b.spent > b.monthlyLimit;
            return (
              <Card key={b.id} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {b.category}
                    </p>
                    <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Spent {formatINR(b.spent)} of {formatINR(b.monthlyLimit)} ({pct}%)
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        updateBusinessBudgetLimit(b.category, Math.max(2000, b.monthlyLimit - 2500))
                      }
                    >
                      -₹2.5k
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => updateBusinessBudgetLimit(b.category, b.monthlyLimit + 2500)}
                    >
                      +₹2.5k
                    </Button>
                  </div>
                </div>
                <Progress
                  value={pct}
                  className="mt-3 h-2"
                  indicatorClassName={over ? 'bg-rose-500' : undefined}
                />
              </Card>
            );
          })}
        </div>

        <div className="xl:col-span-5">
          <BusinessExpenseBreakdownCard />
        </div>
      </div>
    </div>
  );
}

/* 8. Profit & Loss (/business/profit-loss) */
export function BusinessProfitLossPage() {
  const { activeBusiness, businessKpis, businessExpenseSlices } = useFinanceStore();

  const taxProvision = Math.round(Math.max(0, businessKpis.netProfit) * 0.25);
  const netAfterTax = businessKpis.netProfit - taxProvision;

  return (
    <div className="space-y-5">
      <PageHeader
        icon={FileSpreadsheet}
        title="Profit & Loss Statement"
        subtitle="Operating income, expense lines, EBITDA, and estimated tax provision"
        action={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => toast.success(`Exported ${activeBusiness.name} P&L Statement (CSV Demo)`)}
          >
            <Download className="h-4 w-4" />
            Export P&amp;L
          </Button>
        }
      />

      <Card className="p-5">
        <div className="space-y-3 text-sm">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-violet-400/15">
            <span className="font-semibold text-slate-900 dark:text-white">
              Total Operating Revenue
            </span>
            <span className="font-mono text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {formatINR(businessKpis.totalRevenue)}
            </span>
          </div>

          <div className="space-y-2 py-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Operating Expenses
            </p>
            {businessExpenseSlices.map((slice) => (
              <div key={slice.category} className="flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300">{slice.category}</span>
                <span className="font-mono font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                  -{formatINR(slice.amount)}
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 pt-3 dark:border-violet-400/15">
            <span className="font-semibold text-slate-900 dark:text-white">
              Net Operating Profit (EBITDA)
            </span>
            <span className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
              {formatINR(businessKpis.netProfit)} ({businessKpis.profitMarginPct}%)
            </span>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Estimated Corporate Tax Provision (25%)</span>
            <span className="font-mono tabular-nums">-{formatINR(taxProvision)}</span>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-violet-500/10 px-4 py-3 dark:bg-violet-500/15">
            <span className="font-bold text-slate-900 dark:text-white">
              Net Profit After Tax (PAT)
            </span>
            <span className="font-mono text-xl font-bold text-emerald-600 dark:text-cyan-300 tabular-nums">
              {formatINR(netAfterTax)}
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}

/* 9. Business Reports (/business/reports) */
export function BusinessReportsPage() {
  const { activeBusiness, businessKpis } = useFinanceStore();

  const reports = [
    {
      name: 'Monthly Executive Financial Pack',
      desc: `P&L, Cash Balance (${formatINR(businessKpis.cashBalance)}), and Receivables Aging`,
      period: 'May 2025',
    },
    {
      name: 'Accounts Receivable Aging Report',
      desc: `${activeBusiness.invoices.length} client invoices tracked across 0–60 days`,
      period: 'Q2 2025',
    },
    {
      name: 'Department Expense Audit',
      desc: 'Salaries, Marketing, Utilities, and Purchases breakdown vs caps',
      period: 'May 2025',
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        icon={FileBarChart2}
        title="Business Reports"
        subtitle="Board-ready financial statements and downloadable management reports"
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {reports.map((rep) => (
          <Card key={rep.name} className="flex flex-col justify-between p-5">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-violet-600 dark:text-cyan-400">
                {rep.period}
              </span>
              <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-white">
                {rep.name}
              </h3>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{rep.desc}</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-4 w-full"
              onClick={() => toast.success(`Prepared "${rep.name}" for ${activeBusiness.name}`)}
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </Button>
          </Card>
        ))}
      </div>

      <RevenueExpenseChartCard />
    </div>
  );
}

/* 10. Cash Flow (/business/cash-flow) */
export function BusinessCashFlowPage() {
  const { activeBusiness, theme } = useFinanceStore();
  const series = useMemo(
    () => buildBusinessRevenueExpenseSeries(activeBusiness, '6M'),
    [activeBusiness]
  );

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Activity}
        title="Business Cash Flow"
        subtitle="Monthly cash inflows, outflows, and net free cash flow movement"
      />
      <Card className="p-5">
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
          Net Monthly Cash Generation
        </h3>
        <div className="mt-4 h-[280px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={theme === 'dark' ? 'rgba(139,92,246,0.14)' : 'rgba(148,163,184,0.25)'}
              />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} />
              <YAxis
                tickFormatter={(v) => formatINR(Number(v), { compact: true })}
                tick={{ fontSize: 11, fill: '#94A3B8' }}
                axisLine={false}
              />
              <Tooltip formatter={(value) => formatINR(Number(value))} />
              <Bar dataKey="revenue" name="Inflows" fill="#8B5CF6" radius={[6, 6, 0, 0]} />
              <Bar dataKey="expenses" name="Outflows" fill="#22D3EE" radius={[6, 6, 0, 0]} />
              <Bar dataKey="profit" name="Net Cash" fill="#10B981" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}

/* 11. Revenue Analytics (/business/revenue-analytics) */
export function BusinessRevenueAnalyticsPage() {
  const { activeBusiness, businessKpis } = useFinanceStore();

  const revByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of activeBusiness.transactions) {
      if (tx.type !== 'income') continue;
      map.set(tx.category, (map.get(tx.category) ?? 0) + tx.amount);
    }
    return Array.from(map.entries()).map(([name, amount]) => ({ name, amount }));
  }, [activeBusiness.transactions]);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={BarChart3}
        title="Revenue Analytics"
        subtitle="Revenue streams, growth velocity, and margin expansion"
      />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <RevenueExpenseChartCard />
        </div>
        <Card className="p-5 xl:col-span-5">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Revenue Mix by Stream
          </h3>
          <div className="mt-4 space-y-3">
            {revByCategory.map((row) => {
              const pct = Math.round(
                (row.amount / Math.max(1, businessKpis.totalRevenue)) * 100
              );
              return (
                <div key={row.name}>
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {row.name}
                    </span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                      {formatINR(row.amount)} ({pct}%)
                    </span>
                  </div>
                  <Progress value={Math.min(100, pct)} className="mt-1.5 h-2" />
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}

/* 12. Tax & GST Reports (/business/tax-gst) */
export function BusinessTaxGstPage() {
  const { activeBusiness, businessKpis } = useFinanceStore();

  const outputGst = Math.round(businessKpis.totalRevenue * 0.18);
  const inputTaxCredit = Math.round(businessKpis.totalExpenses * 0.12);
  const netGstPayable = Math.max(0, outputGst - inputTaxCredit);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Scale}
        title="Tax & GST Reports"
        subtitle={`GSTIN ${activeBusiness.gstin} · GSTR-1 / GSTR-3B summary (Demonstration Estimates)`}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Output GST (18%)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(outputGst)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Eligible Input Tax Credit</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            -{formatINR(inputTaxCredit)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Net GST Payable</p>
          <p className="mt-1 font-mono text-2xl font-bold text-violet-600 dark:text-cyan-400 tabular-nums">
            {formatINR(netGstPayable)}
          </p>
        </Card>
      </div>
    </div>
  );
}

/* 13. Business AI Assistant (/business/ai-assistant) */
export function BusinessAiChatPage() {
  const { activeBusiness, sendBusinessAiPrompt } = useFinanceStore();
  const [input, setInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    sendBusinessAiPrompt(input);
    setInput('');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Sparkles}
        title="Business AI Assistant"
        subtitle={`Conversational CFO advisor scoped exclusively to ${activeBusiness.name}`}
      />

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap gap-2">
          {BUSINESS_QUICK_PROMPTS.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => sendBusinessAiPrompt(q.label)}
              className="rounded-lg border border-violet-300/70 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-400/30 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/25 cursor-pointer"
            >
              {q.label}
            </button>
          ))}
        </div>

        <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
          {activeBusiness.aiMessages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-2xl p-4 text-sm ${
                msg.role === 'user'
                  ? 'ml-auto max-w-xl bg-violet-600 text-white'
                  : 'max-w-2xl border border-slate-200 bg-slate-50 text-slate-800 dark:border-violet-400/20 dark:bg-[#111738] dark:text-slate-100'
              }`}
            >
              <div className="flex items-start gap-3">
                {msg.role === 'assistant' && <AiAssistantBotArt className="h-9 w-9 shrink-0" />}
                <div className="min-w-0 flex-1">
                  <p className="leading-relaxed">{msg.content}</p>
                  {msg.highlights && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {msg.highlights.map((h) => (
                        <div
                          key={h.label}
                          className="rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2 dark:border-violet-400/20 dark:bg-white/[0.04]"
                        >
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {h.label}
                          </p>
                          <p className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                            {h.value}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex items-center gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${activeBusiness.name} revenue, invoices, P&L, or cash flow...`}
          />
          <Button type="submit">
            <Send className="h-4 w-4" />
            Send
          </Button>
        </form>
      </Card>
    </div>
  );
}

/* 14. Business Cash Flow Forecast (/business/cash-flow-forecast) */
export function BusinessForecastPage() {
  const { businessKpis, theme } = useFinanceStore();

  const projection = useMemo(() => {
    const netMonthly = Math.max(25000, businessKpis.netProfit);
    return ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'].map((month, idx) => ({
      month,
      projectedCash: businessKpis.cashBalance + netMonthly * (idx + 1),
      projectedRev: Math.round(businessKpis.totalRevenue * (1 + 0.05 * (idx + 1))),
    }));
  }, [businessKpis]);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={TrendingUp}
        title="Business Cash Flow Forecast"
        subtitle="6-month treasury projection based on recurring retainers and operating burn"
      />

      <Card className="p-5">
        <div className="h-[290px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={projection}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={theme === 'dark' ? 'rgba(139,92,246,0.14)' : 'rgba(148,163,184,0.25)'}
              />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} />
              <YAxis
                tickFormatter={(v) => formatINR(Number(v), { compact: true })}
                tick={{ fontSize: 11, fill: '#94A3B8' }}
                axisLine={false}
              />
              <Tooltip formatter={(value) => formatINR(Number(value))} />
              <Area
                type="monotone"
                dataKey="projectedCash"
                name="Projected Cash Balance"
                stroke="#22D3EE"
                fill="rgba(34,211,238,0.18)"
                strokeWidth={2.5}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}

/* 15. Business Anomaly Detection (/business/anomaly-detection) */
export function BusinessAnomalyPage() {
  const { activeBusiness } = useFinanceStore();
  const overdueBills = activeBusiness.bills.filter((b) => b.status === 'overdue');
  const overdueInvoices = activeBusiness.invoices.filter((i) => i.status === 'overdue');

  return (
    <div className="space-y-5">
      <PageHeader
        icon={AlertTriangle}
        title="Business Anomaly Detection"
        subtitle="Automated spend spikes, duplicate invoice checks, and overdue payment alerts"
      />

      <div className="space-y-3">
        <Card className="border-amber-500/30 p-4">
          <p className="text-sm font-semibold text-amber-600 dark:text-amber-300">
            Marketing Spend Variance (+25% vs baseline)
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            Performance marketing campaigns rose above the 3-month rolling average. Verify CPA and
            channel attribution before scaling further.
          </p>
        </Card>

        {overdueBills.map((b) => (
          <Card key={b.id} className="border-rose-500/30 p-4">
            <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
              Overdue Vendor Payable: {b.title} ({formatINR(b.amount)})
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Vendor {b.vendorName} payment is marked {b.dueLabel}. Settle promptly to avoid late
              fees.
            </p>
          </Card>
        ))}

        {overdueInvoices.map((i) => (
          <Card key={i.id} className="border-rose-500/30 p-4">
            <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
              Overdue Client Invoice: {i.invoiceNumber} — {i.clientName} ({formatINR(i.amount)})
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Send an automated payment reminder to accelerate collections.
            </p>
          </Card>
        ))}
      </div>
    </div>
  );
}

/* 16. Business Insights (/business/insights) */
export function BusinessInsightsPage() {
  const { businessHealth, businessKpis } = useFinanceStore();

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Lightbulb}
        title="Business Financial Health & Insights"
        subtitle="Composite operating health score, runway telemetry, and margin benchmarks"
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Health Score</p>
          <p className="mt-1 font-mono text-3xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {businessHealth.score}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {businessHealth.summary}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Cash Runway</p>
          <p className="mt-1 font-mono text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
            {businessHealth.runwayMonths} mo
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Cash balance {formatINR(businessKpis.cashBalance)}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Collection Efficiency</p>
          <p className="mt-1 font-mono text-3xl font-bold text-violet-600 dark:text-cyan-400 tabular-nums">
            {businessHealth.collectionRatePct}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Operating profit margin: {businessHealth.profitMarginPct}%
          </p>
        </Card>
      </div>
    </div>
  );
}

/* 17. Company Settings (/business/company-settings) */
export function CompanySettingsPage() {
  const { activeBusiness, updateCompanyProfile, archiveBusinessWorkspace, businesses } =
    useFinanceStore();
  const [name, setName] = useState(activeBusiness.name);
  const [industry, setIndustry] = useState(activeBusiness.industry);
  const [gstin, setGstin] = useState(activeBusiness.gstin);
  const [confirmArchive, setConfirmArchive] = useState(false);

  React.useEffect(() => {
    setName(activeBusiness.name);
    setIndustry(activeBusiness.industry);
    setGstin(activeBusiness.gstin);
    setConfirmArchive(false);
  }, [activeBusiness]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateCompanyProfile({ name, industry, gstin });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Settings}
        title="Company Settings"
        subtitle="Entity legal profile, GST registration, and business workspace lifecycle"
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7">
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="comp-name" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Company Name
              </label>
              <Input id="comp-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="comp-industry" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Industry
              </label>
              <Input
                id="comp-industry"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="comp-gstin" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                GSTIN / Tax ID
              </label>
              <Input id="comp-gstin" value={gstin} onChange={(e) => setGstin(e.target.value)} />
            </div>
            <Button type="submit">
              <Building2 className="h-4 w-4" />
              Save Company Settings
            </Button>
          </form>
        </Card>

        <Card className="border-rose-500/30 p-5 lg:col-span-5">
          <h2 className="text-base font-semibold text-rose-600 dark:text-rose-400">
            Archive Business Workspace
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Archiving <strong>{activeBusiness.name}</strong> revokes all pending team invitations,
            hides the workspace from active switching, and returns you safely to Personal Finance.
            Only the Business Owner can perform this action.
          </p>

          <div className="mt-4">
            {!confirmArchive ? (
              <Button
                type="button"
                variant="outline"
                disabled={businesses.length <= 1}
                onClick={() => setConfirmArchive(true)}
                className="border-rose-500/40 text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
              >
                Archive {activeBusiness.name}
              </Button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => archiveBusinessWorkspace(activeBusiness.id)}
                  className="bg-rose-600 text-white hover:bg-rose-700"
                >
                  Confirm Archive
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmArchive(false)}
                >
                  Cancel
                </Button>
              </div>
            )}
            {businesses.length <= 1 && (
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                Add another business workspace before archiving your only demo company.
              </p>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

/* 18. Team Members & Invitations (/business/team) */
export function TeamMembersPage() {
  const {
    activeBusiness,
    inviteBusinessMember,
    acceptBusinessInvitation,
    revokeBusinessInvitation,
    changeBusinessMemberRole,
    removeBusinessMember,
  } = useFinanceStore();

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'Admin' | 'Accountant' | 'Employee'>('Employee');

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    inviteBusinessMember(inviteEmail, inviteRole);
    setInviteEmail('');
  };

  const pendingInvitations = activeBusiness.invitations.filter((i) => i.status === 'Pending');

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Users}
        title="Team Members & Invitations"
        subtitle="Invite employees or accountants, update roles, and revoke access strictly within this business workspace"
      />

      <Card className="p-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          Invite Team Member to {activeBusiness.name}
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Invited users only receive scoped access to this Business Workspace — never to your Personal Finance records.
        </p>

        <form onSubmit={handleInvite} className="mt-4 flex flex-wrap items-center gap-3">
          <Input
            type="email"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="teammate@company.com"
            className="min-w-[220px] flex-1"
          />
          <select
            aria-label="Select invitation role"
            value={inviteRole}
            onChange={(e) =>
              setInviteRole(e.target.value as 'Admin' | 'Accountant' | 'Employee')
            }
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
          >
            <option value="Employee">Employee</option>
            <option value="Accountant">Accountant</option>
            <option value="Admin">Admin</option>
          </select>
          <Button type="submit">
            <Plus className="h-4 w-4" />
            Send Invitation
          </Button>
        </form>
      </Card>

      {pendingInvitations.length > 0 && (
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
            Pending Invitations ({pendingInvitations.length})
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-violet-400/15">
            {pendingInvitations.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {inv.email}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Role: {inv.role} · Sent {inv.sentAt} · Expires {inv.expiresAt}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => acceptBusinessInvitation(inv.id)}
                  >
                    Accept Invite
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => revokeBusinessInvitation(inv.id)}
                  >
                    Revoke
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
          Active Workspace Members ({activeBusiness.team.length})
        </h2>
        <div className="divide-y divide-slate-100 dark:divide-violet-400/15">
          {activeBusiness.team.map((member) => (
            <div
              key={member.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {member.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {member.email} · Last active {member.lastActive}
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                {member.role === 'Owner' ? (
                  <span className="rounded-md bg-violet-500/15 px-2.5 py-1 text-xs font-semibold text-violet-700 dark:text-violet-300">
                    Owner
                  </span>
                ) : (
                  <>
                    <select
                      aria-label={`Change role for ${member.name}`}
                      value={member.role}
                      onChange={(e) =>
                        changeBusinessMemberRole(
                          member.id,
                          e.target.value as 'Admin' | 'Accountant' | 'Employee'
                        )
                      }
                      className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-violet-200"
                    >
                      <option value="Admin">Admin</option>
                      <option value="Accountant">Accountant</option>
                      <option value="Employee">Employee</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`Remove ${member.name}`}
                      onClick={() => removeBusinessMember(member.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  {member.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

/* 19. Roles & Permissions (/business/roles) */
export function RolesPermissionsPage() {
  const roles = [
    {
      role: 'Owner',
      permissions:
        'Full business workspace control, edit/archive company, manage Admins/Accountants/Employees, accounts, transfers, and financial operations.',
    },
    {
      role: 'Admin',
      permissions:
        'Manage company profile, invite Accountants & Employees, approve bills, issue invoices, adjust budgets, and manage accounts (cannot archive business or alter Owner).',
    },
    {
      role: 'Accountant',
      permissions:
        'Record transactions, create invoices, log payments and bills, manage customers/vendors, and inspect P&L and Tax/GST reports (no member removal or workspace archiving).',
    },
    {
      role: 'Employee',
      permissions:
        'Scoped read-only access to assigned Business Workspace dashboards and reports. Strictly blocked from modifying ledgers, managing team access, or viewing Personal Finance data.',
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        icon={KeyRound}
        title="Roles & Permissions"
        subtitle="Backend-enforced RBAC matrix guaranteeing strict multi-company and Personal Finance isolation"
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {roles.map((item) => (
          <Card key={item.role} className="p-5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-violet-600 dark:text-cyan-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {item.role}
              </h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {item.permissions}
            </p>
          </Card>
        ))}
      </div>
    </div>
  );
}
