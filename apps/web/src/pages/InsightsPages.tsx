import React from 'react';
import { HeartPulse } from 'lucide-react';
import { AnomalyDetectionWorkspace } from '../components/ai/AnomalyDetectionWorkspace';
import { CashFlowForecastWorkspace } from '../components/ai/CashFlowForecastWorkspace';
import { FinancialHealthCard } from '../components/dashboard/FinancialHealthCard';
import { IncomeExpenseChartCard } from '../components/dashboard/IncomeExpenseChartCard';
import { Card } from '../components/ui/card';
import { Progress } from '../components/ui/progress';
import { useFinanceStore } from '../hooks/useFinanceStore';
import { PersonalReportsSuitePage } from './reports/PersonalReportsSuitePage';

export function CashFlowForecastPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          Personal Cash Flow Forecast
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Statistical multi-month income, expense, cash balance, and bill pressure estimates grounded
          in your Personal Finance ledger
        </p>
      </div>

      <CashFlowForecastWorkspace scope="personal" />
      <IncomeExpenseChartCard />
    </div>
  );
}

export function AnomalyDetectionPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          Anomaly Detection &amp; Smart Insights
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Isolation Forest outlier detection, duplicate charge screening, sudden spend spike alerts,
          and actionable Personal Finance recommendations
        </p>
      </div>

      <AnomalyDetectionWorkspace scope="personal" />
    </div>
  );
}

export function FinancialHealthPage() {
  const { financialHealth } = useFinanceStore();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          Financial Health Deep Dive
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Score breakdown across savings rate, debt leverage, emergency liquidity, and budget
          discipline
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <FinancialHealthCard />
        </div>
        <Card className="p-5 lg:col-span-7">
          <h2 className="mb-4 inline-flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
            <HeartPulse className="h-4 w-4 text-violet-500 dark:text-cyan-400" />
            Pillar Breakdown &amp; Recommendations
          </h2>
          <div className="space-y-4">
            {financialHealth.indicators.map((ind) => (
              <div key={ind.label}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {ind.label}
                  </span>
                  <span className="font-mono font-bold text-violet-600 dark:text-cyan-400 tabular-nums">
                    {ind.score} / 100 · {ind.status}
                  </span>
                </div>
                <Progress value={ind.score} className="h-2" />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {ind.detail}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-5 border-t border-slate-200/70 pt-4 dark:border-white/10">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Actionable Spending Recommendations
            </h3>
            <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-200">
              {financialHealth.recommendations.map((rec, i) => (
                <li key={i} className="rounded-xl bg-slate-50 p-3 dark:bg-white/[0.04]">
                  {rec}
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function FinancialReportsPage() {
  return <PersonalReportsSuitePage defaultTab="reports" />;
}
