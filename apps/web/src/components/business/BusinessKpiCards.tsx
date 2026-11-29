import React from 'react';
import {
  ArrowUpRight,
  BarChart3,
  Check,
  Landmark,
  Trophy,
  Wallet,
} from 'lucide-react';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { formatINR } from '../../utils/financeCalculations';
import { Card } from '../ui/card';

function KpiSparkline({
  points,
  stroke,
  gradId,
}: {
  points: string;
  stroke: string;
  gradId: string;
}) {
  return (
    <svg viewBox="0 0 140 36" className="mt-3 h-9 w-full" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.34" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${points} L140,36 L0,36 Z`} fill={`url(#${gradId})`} />
      <path d={points} fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Top-right 5-card Business KPI Cluster matching the reference screenshot:
 * 1. Business Cash Balance, 2. Total Revenue, 3. Total Expenses
 * 4. Net Business Profit, 5. Business Financial Health
 */
export function BusinessKpiCards() {
  const { businessKpis, businessHealth, navigate } = useFinanceStore();

  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (businessHealth.score / 100) * circumference;

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Row A: Business Cash Balance, Total Revenue, Total Expenses */}
      <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-3">
        {/* Business Cash Balance */}
        <Card className="flex flex-col justify-between border-emerald-500/25 p-4 dark:bg-gradient-to-b dark:from-emerald-500/[0.1] dark:to-[#101533]/90">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
              <Landmark className="h-4 w-4" />
            </span>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Business Cash Balance
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2 flex-wrap">
            <span className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
              {formatINR(businessKpis.cashBalance)}
            </span>
            <span className="inline-flex items-center font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
              <ArrowUpRight className="h-3 w-3" />+{businessKpis.cashGrowthPct}%
            </span>
          </div>
          <KpiSparkline
            points="M0,26 C22,22 38,28 58,15 C76,8 92,24 114,12 C126,8 134,15 140,10"
            stroke="#10B981"
            gradId="biz-cash-spark"
          />
        </Card>

        {/* Total Revenue */}
        <Card className="flex flex-col justify-between border-violet-500/25 p-4 dark:bg-gradient-to-b dark:from-violet-500/[0.12] dark:to-[#101533]/90">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-500/20 text-violet-600 dark:text-violet-300">
              <BarChart3 className="h-4 w-4" />
            </span>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Total Revenue
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2 flex-wrap">
            <span className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
              {formatINR(businessKpis.totalRevenue)}
            </span>
            <span className="inline-flex items-center font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
              <ArrowUpRight className="h-3 w-3" />+{businessKpis.revenueGrowthPct}%
            </span>
          </div>
          <KpiSparkline
            points="M0,28 C20,24 38,18 58,10 C78,12 96,24 116,14 C128,8 134,14 140,8"
            stroke="#A855F7"
            gradId="biz-rev-spark"
          />
        </Card>

        {/* Total Expenses */}
        <Card className="flex flex-col justify-between border-rose-500/25 p-4 dark:bg-gradient-to-b dark:from-rose-500/[0.1] dark:to-[#101533]/90">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-500/20 text-rose-600 dark:text-rose-400">
              <Wallet className="h-4 w-4" />
            </span>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Total Expenses
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2 flex-wrap">
            <span className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
              {formatINR(businessKpis.totalExpenses)}
            </span>
            <span className="inline-flex items-center font-mono text-xs font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
              <ArrowUpRight className="h-3 w-3" />+{businessKpis.expenseChangePct}%
            </span>
          </div>
          <KpiSparkline
            points="M0,26 C24,20 42,14 62,24 C80,22 98,12 118,20 C128,22 134,16 140,14"
            stroke="#F43F5E"
            gradId="biz-exp-spark"
          />
        </Card>
      </div>

      {/* Row B: Net Business Profit + Business Financial Health */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
        {/* Net Business Profit */}
        <Card className="flex items-center justify-between gap-4 p-4 sm:col-span-7">
          <div className="flex items-center gap-3.5 min-w-0">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500 dark:bg-amber-400/15 dark:text-amber-300">
              <Trophy className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Net Business Profit
              </p>
              <div className="mt-0.5 flex items-baseline gap-2 flex-wrap">
                <span className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatINR(businessKpis.netProfit)}
                </span>
                <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  +{businessKpis.profitGrowthPct}% · {businessKpis.profitMarginPct}% margin
                </span>
              </div>
            </div>
          </div>

          {/* Rising neon bar motif */}
          <div className="hidden md:flex items-end gap-1.5 h-11 shrink-0" aria-hidden="true">
            <span className="w-2.5 h-3 rounded-t bg-violet-500/45" />
            <span className="w-2.5 h-5 rounded-t bg-violet-500/65" />
            <span className="w-2.5 h-7 rounded-t bg-purple-500/85" />
            <span className="w-2.5 h-10 rounded-t bg-gradient-to-t from-violet-600 to-cyan-400" />
          </div>
        </Card>

        {/* Business Financial Health */}
        <button
          type="button"
          onClick={() => navigate('/business/insights')}
          className="text-left sm:col-span-5 cursor-pointer group"
        >
          <Card className="flex h-full items-center gap-3.5 p-4 group-hover:border-violet-400/50">
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
              <svg viewBox="0 0 60 60" className="h-full w-full -rotate-90" aria-hidden="true">
                <defs>
                  <linearGradient id="biz-health-ring" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#10B981" />
                    <stop offset="55%" stopColor="#22D3EE" />
                    <stop offset="100%" stopColor="#8B5CF6" />
                  </linearGradient>
                </defs>
                <circle
                  cx="30"
                  cy="30"
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  className="text-slate-200 dark:text-white/10"
                  strokeWidth="5.5"
                />
                <circle
                  cx="30"
                  cy="30"
                  r={radius}
                  fill="none"
                  stroke="url(#biz-health-ring)"
                  strokeWidth="5.5"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                />
              </svg>
              <Check className="absolute h-4 w-4 text-emerald-500 dark:text-cyan-400" />
            </div>

            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Business Financial Health
              </p>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {businessHealth.score}%
                </span>
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  {businessHealth.label}
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Runway {businessHealth.runwayMonths} mo · {businessHealth.collectionRatePct}% collected
              </p>
            </div>
          </Card>
        </button>
      </div>
    </div>
  );
}
