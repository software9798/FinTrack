import React from 'react';
import {
  ArrowRight,
  Landmark,
  PiggyBank,
  Shield,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { formatINR } from '../../utils/financeCalculations';
import { Card } from '../ui/card';

function MiniSparkline({
  points,
  stroke,
  fillId,
}: {
  points: string;
  stroke: string;
  fillId: string;
}) {
  return (
    <svg viewBox="0 0 120 32" className="h-7 w-full" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.32" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${points} L120,32 L0,32 Z`} fill={`url(#${fillId})`} />
      <path d={points} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function NetWorthSummaryCard() {
  const { netWorth, navigate } = useFinanceStore();

  const totalCash = netWorth.cashInBank + netWorth.cashOnHand;

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      {/* Header */}
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
          Personal Net Worth Summary
        </h2>
        <button
          type="button"
          onClick={() => navigate('/assets-liabilities')}
          className="inline-flex items-center gap-1 text-xs font-medium text-violet-600 hover:text-violet-700 dark:text-violet-300 dark:hover:text-white whitespace-nowrap cursor-pointer"
        >
          Details
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Primary Net Worth Highlight Panel */}
      <div className="mb-3 rounded-xl border border-violet-300/60 bg-gradient-to-r from-violet-600/12 via-purple-600/12 to-cyan-500/12 p-3.5 dark:border-violet-400/35 dark:from-violet-600/25 dark:via-purple-600/20 dark:to-indigo-500/20">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white shadow-[0_0_16px_rgba(124,58,237,0.45)]">
              <Wallet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-600 dark:text-violet-200/80">
                Net Worth
              </p>
              <div className="flex items-baseline gap-2 flex-wrap">
                <span
                  className={`font-mono text-2xl font-bold tracking-tight tabular-nums ${
                    netWorth.netWorth < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatINR(netWorth.netWorth)}
                </span>
              </div>
            </div>
          </div>

          <div className="hidden sm:block w-28 shrink-0">
            <MiniSparkline
              points={
                netWorth.netWorth > 0
                  ? 'M0,25 C20,22 36,18 52,19 C70,20 84,8 102,11 C110,12 115,6 120,4'
                  : 'M0,24 L120,24'
              }
              stroke="#A855F7"
              fillId="nw-spark"
            />
          </div>
        </div>
      </div>

      {/* 2x2 Metric Grid: Total Assets, Total Liabilities, Cash & Bank, Savings Balance */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {/* Total Assets */}
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-50/50 p-3 dark:border-emerald-400/20 dark:bg-emerald-500/[0.07]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Shield className="h-3.5 w-3.5 text-emerald-500" />
              Total Assets
            </span>
          </div>
          <p className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(netWorth.totalAssets)}
          </p>
          {netWorth.investmentBalance !== 0 && (
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              Incl. Investments: {formatINR(netWorth.investmentBalance)}
            </p>
          )}
          <MiniSparkline
            points={
              netWorth.totalAssets > 0
                ? 'M0,24 C24,20 42,24 62,15 C82,12 98,16 120,6'
                : 'M0,24 L120,24'
            }
            stroke="#10B981"
            fillId="assets-spark"
          />
        </div>

        {/* Total Liabilities */}
        <div className="rounded-xl border border-rose-500/20 bg-rose-50/50 p-3 dark:border-rose-400/20 dark:bg-rose-500/[0.07]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <TrendingDown className="h-3.5 w-3.5 text-rose-500" />
              Total Liabilities
            </span>
          </div>
          <p className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(netWorth.totalLiabilities)}
          </p>
          <MiniSparkline
            points={
              netWorth.totalLiabilities > 0
                ? 'M0,8 C25,10 46,15 68,16 C88,18 104,22 120,25'
                : 'M0,24 L120,24'
            }
            stroke="#F43F5E"
            fillId="liab-spark"
          />
        </div>

        {/* Cash & Bank */}
        <div className="rounded-xl border border-sky-500/20 bg-sky-50/50 p-3 dark:border-sky-400/20 dark:bg-sky-500/[0.07]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Landmark className="h-3.5 w-3.5 text-sky-500" />
              Cash & Bank
            </span>
          </div>
          <p className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(totalCash)}
          </p>
        </div>

        {/* Savings Balance */}
        <div className="rounded-xl border border-violet-500/20 bg-violet-50/50 p-3 dark:border-violet-400/20 dark:bg-violet-500/[0.08]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <PiggyBank className="h-3.5 w-3.5 text-violet-500 dark:text-violet-300" />
              Savings Balance
            </span>
          </div>
          <p className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
            {formatINR(netWorth.savingsBalance)}
          </p>
        </div>
      </div>
    </Card>
  );
}
