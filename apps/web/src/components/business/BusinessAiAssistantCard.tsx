import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { BUSINESS_QUICK_PROMPTS } from '../../../../../services/ai/businessAssistant';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { AiAssistantBotArt } from '../brand/FinTrackLogo';
import { Card } from '../ui/card';

const BIZ_PROMPT_ICONS = {
  trending: TrendingUp,
  file: FileText,
  chart: BarChart3,
  wallet: Wallet,
  table: FileSpreadsheet,
  alert: AlertTriangle,
};

export function BusinessAiAssistantCard() {
  const {
    activeBusiness,
    hasBusinessWorkspaces,
    businessAiSending,
    sendBusinessAiPrompt,
    cancelBusinessAiPrompt,
    navigate,
  } = useFinanceStore();
  const [input, setInput] = useState('');

  const latestReply = [...activeBusiness.aiMessages]
    .reverse()
    .find((m) => m.role === 'assistant');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || businessAiSending || !hasBusinessWorkspaces) return;
    setInput('');
    await sendBusinessAiPrompt(prompt);
  };

  return (
    <Card variant="hero" className="flex h-full flex-col justify-between p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 shrink-0 text-violet-500 dark:text-violet-300" />
          <h2 className="truncate text-sm font-semibold tracking-tight text-slate-900 dark:text-white sm:text-base">
            Business AI Assistant
          </h2>
          <span
            className={`hidden sm:inline whitespace-nowrap text-xs font-medium ${
              businessAiSending
                ? 'text-violet-600 dark:text-cyan-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {businessAiSending ? '· Thinking...' : '· Ready'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => navigate('/business/ai-assistant')}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-violet-600 hover:text-violet-700 dark:text-violet-300 dark:hover:text-white transition-colors whitespace-nowrap cursor-pointer"
        >
          Full Chat
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center">
        <div className="hidden sm:flex shrink-0 items-center justify-center">
          <AiAssistantBotArt className="h-28 w-28 drop-shadow-[0_10px_28px_rgba(139,92,246,0.42)]" />
        </div>

        <div className="min-w-0 flex-1 space-y-2.5">
          {latestReply && (
            <div className="rounded-xl border border-violet-200/80 bg-white/90 p-3 text-xs leading-relaxed text-slate-800 shadow-xs dark:border-violet-400/25 dark:bg-[#191E46]/85 dark:text-slate-100 sm:text-[13px]">
              {latestReply.source === 'database-fallback' && (
                <div className="mb-1.5 inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                  <ShieldCheck className="h-3 w-3" />
                  Database Ledger Summary · Not AI-generated
                </div>
              )}
              {latestReply.errorCode && (
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                    Unavailable ({latestReply.errorCode})
                  </span>
                  {latestReply.retryPrompt && (
                    <button
                      type="button"
                      disabled={businessAiSending}
                      onClick={() =>
                        void sendBusinessAiPrompt(latestReply.retryPrompt!, { isRetry: true })
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-white/10 dark:text-slate-100 cursor-pointer"
                    >
                      <RefreshCw className="h-2.5 w-2.5" />
                      Retry
                    </button>
                  )}
                </div>
              )}
              <p>{latestReply.content}</p>
              {latestReply.highlights && latestReply.highlights.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 border-t border-slate-200/80 pt-2 text-xs dark:border-white/10">
                  {latestReply.highlights.map((h) => (
                    <span key={h.label} className="inline-flex items-center gap-1.5">
                      <span className="text-slate-500 dark:text-slate-400">{h.label}:</span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          h.tone === 'positive'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : h.tone === 'negative'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-900 dark:text-violet-200'
                        }`}
                      >
                        {h.value}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {BUSINESS_QUICK_PROMPTS.map((item) => {
              const Icon = BIZ_PROMPT_ICONS[item.icon];
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={businessAiSending || !hasBusinessWorkspaces}
                  onClick={() => void sendBusinessAiPrompt(item.label)}
                  className="flex items-center gap-2 rounded-xl border border-violet-200/80 bg-white/80 px-2.5 py-2 text-left text-xs font-medium text-slate-700 transition-all hover:border-violet-400 hover:bg-violet-50 hover:text-violet-900 disabled:opacity-50 dark:border-violet-400/25 dark:bg-[#191F4A]/70 dark:text-slate-200 dark:hover:border-violet-400/60 dark:hover:bg-violet-500/20 dark:hover:text-white cursor-pointer"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-violet-500 dark:text-cyan-400" />
                  <span className="truncate leading-snug">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 flex items-center gap-2">
        <div className="relative flex-1">
          <Sparkles className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-violet-400" />
          <input
            type="text"
            aria-label={`Ask ${activeBusiness.name} AI Assistant`}
            value={input}
            disabled={businessAiSending || !hasBusinessWorkspaces}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              businessAiSending
                ? 'Analyzing your business ledger...'
                : 'Ask me anything about your business finances...'
            }
            className="h-11 w-full rounded-full border border-violet-200 bg-white/95 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/35 disabled:opacity-60 dark:border-violet-400/30 dark:bg-[#0D122E]/90 dark:text-white dark:placeholder:text-slate-400"
          />
        </div>
        {businessAiSending ? (
          <button
            type="button"
            onClick={cancelBusinessAiPrompt}
            aria-label="Cancel Business AI Assistant request"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-rose-300 bg-rose-50 text-rose-600 transition-colors hover:bg-rose-100 dark:border-rose-400/40 dark:bg-rose-500/15 dark:text-rose-300 cursor-pointer"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!hasBusinessWorkspaces || !input.trim()}
            aria-label="Send message to Business AI Assistant"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-[0_6px_18px_rgba(139,92,246,0.45)] transition-transform hover:scale-105 hover:from-violet-400 hover:to-purple-500 active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <Send className="h-4 w-4" />
          </button>
        )}
      </form>
    </Card>
  );
}
