import React from 'react';
import { ArrowRight, ShieldCheck, TrendingUp } from 'lucide-react';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { Card } from '../ui/card';

export function FinancialHealthCard() {
  const { financialHealth, navigate } = useFinanceStore();
  const score = financialHealth.overallScore;

  // Radial gauge geometry
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (score / 100) * circumference;

  return (
    <Card className="flex h-full flex-col justify-between p-5">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-violet-500 dark:text-violet-300" />
          <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">
            Financial Health Score
          </h2>
        </div>
        {financialHealth.deltaFromLastMonth !== 0 && (
          <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
            <TrendingUp className="h-3.5 w-3.5" />
            {financialHealth.deltaFromLastMonth > 0 ? '+' : ''}
            {financialHealth.deltaFromLastMonth}% vs last mo
          </span>
        )}
      </div>

      {/* Circular Gauge + Summary CTA (mirrors reference screenshot) */}
      <div className="flex flex-col items-center gap-4 sm:flex-row">
        <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
          <svg
            viewBox="0 0 140 140"
            className="h-full w-full -rotate-90 drop-shadow-[0_0_16px_rgba(139,92,246,0.4)]"
            role="img"
            aria-label={`Financial Health Score ${score} out of 100`}
          >
            <defs>
              <linearGradient id="health-ring" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#A855F7" />
                <stop offset="55%" stopColor="#6366F1" />
                <stop offset="100%" stopColor="#22D3EE" />
              </linearGradient>
            </defs>
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="currentColor"
              className="text-slate-200 dark:text-white/10"
              strokeWidth="12"
            />
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="url(#health-ring)"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 500ms cubic-bezier(0.16, 1, 0.3, 1)' }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-mono text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {score}
            </span>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              / 100
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-2.5 text-center sm:text-left">
          <p className="text-sm font-semibold leading-snug text-slate-900 dark:text-white">
            {financialHealth.summaryText}
          </p>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {financialHealth.recommendations[0]}
          </p>
          <button
            type="button"
            onClick={() => navigate('/financial-health')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300/70 bg-violet-50 px-3.5 py-2 text-xs font-semibold text-violet-700 transition-colors hover:bg-violet-100 dark:border-violet-400/35 dark:bg-violet-500/20 dark:text-violet-100 dark:hover:bg-violet-500/30 cursor-pointer"
          >
            View Insights
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Compact 2x2 Health Indicators */}
      <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-200/70 pt-3.5 dark:border-white/10">
        {financialHealth.indicators.map((ind) => (
          <div key={ind.label} className="min-w-0">
            <div className="flex items-center justify-between gap-1 text-xs">
              <span className="truncate font-medium text-slate-600 dark:text-slate-300">
                {ind.label}
              </span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  ind.status === 'Strong'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : ind.status === 'Good'
                      ? 'text-sky-600 dark:text-cyan-400'
                      : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {ind.status}
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {ind.detail}
            </p>
          </div>
        ))}
      </div>
    </Card>
  );
}
