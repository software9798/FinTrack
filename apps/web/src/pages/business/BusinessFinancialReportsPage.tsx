import React, { useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Download,
  FileSpreadsheet,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { BusinessDateFilter } from '../../types/business';
import {
  buildBusinessRevenueExpenseSeries,
  computeBusinessProfitLoss,
} from '../../utils/businessCalculations';
import { BusinessPageHeader, formatMoneyForCompany } from './BusinessPageHeader';

const PERIOD_OPTIONS: { value: BusinessDateFilter; label: string }[] = [
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'this_quarter', label: 'This Quarter' },
  { value: 'this_year', label: 'This Year' },
];

/* Module 10: Profit & Loss (/business/profit-loss) */
export function BusinessProfitLossPage() {
  const { activeBusiness, businessDateFilter, setBusinessDateFilter } = useFinanceStore();

  const [depreciation, setDepreciation] = useState('0');
  const [taxProvision, setTaxProvision] = useState('0');
  const [otherIncome, setOtherIncome] = useState('0');
  const [otherExpense, setOtherExpense] = useState('0');

  const pnl = useMemo(
    () =>
      computeBusinessProfitLoss(activeBusiness, businessDateFilter, {
        depreciation: Math.max(0, Number(depreciation) || 0),
        taxProvision: Math.max(0, Number(taxProvision) || 0),
        otherIncome: Math.max(0, Number(otherIncome) || 0),
        otherExpense: Math.max(0, Number(otherExpense) || 0),
      }),
    [activeBusiness, businessDateFilter, depreciation, otherExpense, otherIncome, taxProvision]
  );

  const handleExportCsv = () => {
    const rows: [string, string][] = [
      ['Company', activeBusiness.name],
      ['Period', businessDateFilter],
      ['Currency', activeBusiness.currency],
      ['Operating Revenue', String(pnl.revenue)],
      ...pnl.revenueLines.map((r): [string, string] => [`  Revenue: ${r.category}`, String(r.amount)]),
      ['Operating Expenses', String(pnl.expenses)],
      ...pnl.expenseLines.map((e): [string, string] => [`  Expense: ${e.category}`, String(-e.amount)]),
      ['Operating Profit (Revenue - Expenses)', String(pnl.operatingProfit)],
      ['Adjustment: Other Income', String(pnl.adjustments.otherIncome)],
      ['Adjustment: Depreciation', String(-pnl.adjustments.depreciation)],
      ['Adjustment: Other Expense', String(-pnl.adjustments.otherExpense)],
      ['Adjustment: Tax Provision', String(-pnl.adjustments.taxProvision)],
      ['Net Profit', String(pnl.netProfit)],
      ['Excluded Internal Transfers', String(pnl.excludedInternalTransferVolume)],
    ];
    const csv = rows
      .map(([k, v]) => `"${k.replace(/"/g, '""')}","${v.replace(/"/g, '""')}"`)
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeBusiness.name.replace(/[^a-z0-9]+/gi, '_')}_PnL.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(`Exported ${activeBusiness.name} P&L Statement (CSV)`);
  };

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={FileSpreadsheet}
        title="Profit & Loss Statement"
        subtitle="Revenue minus operating expenses plus relevant accounting adjustments with transparent reporting definitions"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select P&L reporting period"
              value={businessDateFilter}
              onChange={(e) => setBusinessDateFilter(e.target.value as BusinessDateFilter)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
            >
              {PERIOD_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <Button type="button" size="sm" variant="outline" onClick={handleExportCsv}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Operating Revenue</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatMoneyForCompany(pnl.revenue, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Operating Expenses</p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatMoneyForCompany(pnl.expenses, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Operating Profit</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatMoneyForCompany(pnl.operatingProfit, activeBusiness.currency)}
          </p>
          <p className="text-[11px] text-slate-500">{pnl.operatingMarginPct}% margin</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Net Profit (After Adjustments)</p>
          <p
            className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
              pnl.netProfit >= 0
                ? 'text-emerald-600 dark:text-cyan-300'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatMoneyForCompany(pnl.netProfit, activeBusiness.currency)}
          </p>
          <p className="text-[11px] text-slate-500">{pnl.netMarginPct}% net margin</p>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Card className="p-5 xl:col-span-8">
          <div className="space-y-4 text-sm">
            <div>
              <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-violet-400/15">
                <span className="font-semibold text-slate-900 dark:text-white">
                  1. Operating Revenue
                </span>
                <span className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatMoneyForCompany(pnl.revenue, activeBusiness.currency)}
                </span>
              </div>
              <div className="mt-2 space-y-1.5">
                {pnl.revenueLines.length === 0 ? (
                  <p className="text-xs text-slate-500">No revenue entries recorded in this period.</p>
                ) : (
                  pnl.revenueLines.map((row) => (
                    <div key={row.category} className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-300">
                        {row.category} ({row.percentage}%)
                      </span>
                      <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        +{formatMoneyForCompany(row.amount, activeBusiness.currency)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-violet-400/15">
                <span className="font-semibold text-slate-900 dark:text-white">
                  2. Operating Expenses
                </span>
                <span className="font-mono text-base font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                  -{formatMoneyForCompany(pnl.expenses, activeBusiness.currency)}
                </span>
              </div>
              <div className="mt-2 space-y-1.5">
                {pnl.expenseLines.length === 0 ? (
                  <p className="text-xs text-slate-500">No expense entries recorded in this period.</p>
                ) : (
                  pnl.expenseLines.map((row) => (
                    <div key={row.category} className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-300">
                        {row.category} ({row.percentage}%)
                      </span>
                      <span className="font-mono font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                        -{formatMoneyForCompany(row.amount, activeBusiness.currency)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 pt-3 dark:border-violet-400/15">
              <span className="font-semibold text-slate-900 dark:text-white">
                3. Operating Profit (Revenue − Expenses)
              </span>
              <span className="font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums">
                {formatMoneyForCompany(pnl.operatingProfit, activeBusiness.currency)}
              </span>
            </div>

            <div className="space-y-1.5 border-t border-slate-100 pt-3 text-xs dark:border-violet-400/10">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                4. Relevant Adjustments
              </p>
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Other Non-Operating Income</span>
                <span className="font-mono text-emerald-600 dark:text-emerald-400">
                  +{formatMoneyForCompany(pnl.adjustments.otherIncome, activeBusiness.currency)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Depreciation & Amortization</span>
                <span className="font-mono text-rose-600 dark:text-rose-400">
                  -{formatMoneyForCompany(pnl.adjustments.depreciation, activeBusiness.currency)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Other Non-Operating Expense</span>
                <span className="font-mono text-rose-600 dark:text-rose-400">
                  -{formatMoneyForCompany(pnl.adjustments.otherExpense, activeBusiness.currency)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>Income Tax Provision</span>
                <span className="font-mono text-rose-600 dark:text-rose-400">
                  -{formatMoneyForCompany(pnl.adjustments.taxProvision, activeBusiness.currency)}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-violet-500/10 px-4 py-3 dark:bg-violet-500/15">
              <span className="font-bold text-slate-900 dark:text-white">
                Net Profit (Revenue − Expenses + Adjustments)
              </span>
              <span className="font-mono text-xl font-bold text-emerald-600 dark:text-cyan-300 tabular-nums">
                {formatMoneyForCompany(pnl.netProfit, activeBusiness.currency)}
              </span>
            </div>

            {pnl.excludedInternalTransferVolume > 0 && (
              <p className="text-[11px] text-cyan-700 dark:text-cyan-300">
                Note: {formatMoneyForCompany(pnl.excludedInternalTransferVolume, activeBusiness.currency)} in
                internal account transfers were automatically excluded from Revenue and Expenses.
              </p>
            )}
          </div>
        </Card>

        <div className="space-y-5 xl:col-span-4">
          <Card className="p-5">
            <div className="flex items-center gap-2 text-violet-600 dark:text-violet-300">
              <SlidersHorizontal className="h-4 w-4" />
              <h2 className="text-sm font-semibold">Period Adjustments</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Apply non-cash depreciation, tax provisions, or non-operating items to calculate Net
              Profit.
            </p>
            <div className="mt-4 space-y-3">
              <div className="space-y-1">
                <label htmlFor="pnl-dep" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Depreciation ({activeBusiness.currency})
                </label>
                <Input
                  id="pnl-dep"
                  type="number"
                  min="0"
                  value={depreciation}
                  onChange={(e) => setDepreciation(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="pnl-tax" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tax Provision ({activeBusiness.currency})
                </label>
                <Input
                  id="pnl-tax"
                  type="number"
                  min="0"
                  value={taxProvision}
                  onChange={(e) => setTaxProvision(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="pnl-oi" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Other Income ({activeBusiness.currency})
                </label>
                <Input
                  id="pnl-oi"
                  type="number"
                  min="0"
                  value={otherIncome}
                  onChange={(e) => setOtherIncome(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="pnl-oe" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Other Expense ({activeBusiness.currency})
                </label>
                <Input
                  id="pnl-oe"
                  type="number"
                  min="0"
                  value={otherExpense}
                  onChange={(e) => setOtherExpense(e.target.value)}
                  className="font-mono"
                />
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <BookOpen className="h-4 w-4" />
              <h2 className="text-sm font-semibold">Reporting Definitions</h2>
            </div>
            <dl className="mt-3 space-y-2.5 text-xs">
              <div>
                <dt className="font-semibold text-slate-800 dark:text-slate-100">Revenue</dt>
                <dd className="text-slate-500 dark:text-slate-400">{pnl.definitions.revenue}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-800 dark:text-slate-100">Expenses</dt>
                <dd className="text-slate-500 dark:text-slate-400">{pnl.definitions.expenses}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-800 dark:text-slate-100">
                  Operating Profit
                </dt>
                <dd className="text-slate-500 dark:text-slate-400">
                  {pnl.definitions.operatingProfit}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-800 dark:text-slate-100">Adjustments</dt>
                <dd className="text-slate-500 dark:text-slate-400">
                  {pnl.definitions.adjustments}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-800 dark:text-slate-100">Net Profit</dt>
                <dd className="text-slate-500 dark:text-slate-400">{pnl.definitions.netProfit}</dd>
              </div>
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}

/* Module 11: Business Cash Flow (/business/cash-flow) */
export function BusinessCashFlowPage() {
  const { activeBusiness, businessCashFlow, businessDateFilter, setBusinessDateFilter, theme } =
    useFinanceStore();

  const series = useMemo(
    () => buildBusinessRevenueExpenseSeries(activeBusiness, '6M'),
    [activeBusiness]
  );

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Activity}
        title="Business Cash Flow"
        subtitle="Live cash inflows, cash outflows, current cash balance, receivables, and payables"
        action={
          <select
            aria-label="Select cash flow reporting period"
            value={businessDateFilter}
            onChange={(e) => setBusinessDateFilter(e.target.value as BusinessDateFilter)}
            className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
          >
            {PERIOD_OPTIONS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Cash Inflows</p>
          <p className="mt-1 font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatMoneyForCompany(businessCashFlow.cashInflows, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Cash Outflows</p>
          <p className="mt-1 font-mono text-xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatMoneyForCompany(businessCashFlow.cashOutflows, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Current Cash Balance</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatMoneyForCompany(businessCashFlow.currentCashBalance, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Receivables (Open Invoices)</p>
          <p className="mt-1 font-mono text-xl font-bold text-amber-600 dark:text-amber-300 tabular-nums">
            {formatMoneyForCompany(businessCashFlow.receivables, activeBusiness.currency)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Payables (Open Bills)</p>
          <p className="mt-1 font-mono text-xl font-bold text-violet-600 dark:text-violet-300 tabular-nums">
            {formatMoneyForCompany(businessCashFlow.payables, activeBusiness.currency)}
          </p>
        </Card>
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Projected Cash Position After Settling Open Receivables &amp; Payables
          </p>
          <p className="mt-0.5 font-mono text-xl font-bold text-cyan-600 dark:text-cyan-300 tabular-nums">
            {formatMoneyForCompany(
              businessCashFlow.projectedCashAfterSettlement,
              activeBusiness.currency
            )}
          </p>
        </div>
        <div className="text-right text-xs text-slate-500 dark:text-slate-400">
          <p>
            Net Period Cash Flow:{' '}
            <span className="font-mono font-semibold text-slate-900 dark:text-white">
              {formatMoneyForCompany(businessCashFlow.netCashFlow, activeBusiness.currency, {
                showSign: true,
              })}
            </span>
          </p>
          <p className="mt-0.5">
            Internal transfers excluded:{' '}
            <span className="font-mono">
              {formatMoneyForCompany(
                businessCashFlow.excludedInternalTransferVolume,
                activeBusiness.currency
              )}{' '}
              ({businessCashFlow.excludedTransferCount})
            </span>
          </p>
        </div>
      </Card>

      <Card className="p-5">
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
          Monthly Cash Inflows vs Outflows ({activeBusiness.name})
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
                tickFormatter={(v) =>
                  formatMoneyForCompany(Number(v), activeBusiness.currency, { compact: true })
                }
                tick={{ fontSize: 11, fill: '#94A3B8' }}
                axisLine={false}
              />
              <Tooltip
                formatter={(value) =>
                  formatMoneyForCompany(Number(value), activeBusiness.currency)
                }
              />
              <Bar dataKey="revenue" name="Cash Inflows" fill="#8B5CF6" radius={[6, 6, 0, 0]} />
              <Bar dataKey="expenses" name="Cash Outflows" fill="#22D3EE" radius={[6, 6, 0, 0]} />
              <Bar dataKey="profit" name="Net Cash" fill="#10B981" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
