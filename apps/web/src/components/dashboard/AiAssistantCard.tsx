import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart2,
  Check,
  Lightbulb,
  RefreshCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { QUICK_AI_PROMPTS } from '../../../../../services/ai/financeAssistant';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { AiAssistantBotArt } from '../brand/FinTrackLogo';
import { Card } from '../ui/card';

const PROMPT_ICONS = {
  wallet: Wallet,
  chart: BarChart2,
  trending: TrendingUp,
  sliders: SlidersHorizontal,
  alert: AlertTriangle,
  bulb: Lightbulb,
};

export function AiAssistantCard() {
  const {
    aiMessages,
    aiSending,
    sendAiPrompt,
    cancelAiPrompt,
    applySuggestedBudgetAction,
    navigate,
  } = useFinanceStore();
  const [input, setInput] = useState('');

  const latestAssistant = [...aiMessages]
    .reverse()
    .find((m) => m.role === 'assistant');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || aiSending) return;
    setInput('');
    await sendAiPrompt(prompt);
  };

  return (
    <Card variant="hero" className="flex h-full flex-col justify-between p-5">
      {/* Header Row */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 shrink-0 text-violet-500 dark:text-violet-300" />
          <h2 className="truncate text-sm font-semibold tracking-tight text-slate-900 dark:text-white sm:text-base">
            AI Finance Assistant
          </h2>
          <span
            className={`hidden sm:inline whitespace-nowrap text-xs font-medium ${
              aiSending
                ? 'text-violet-600 dark:text-cyan-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {aiSending ? '· Thinking...' : '· Ready'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => navigate('/ai-assistant')}
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-violet-600 hover:text-violet-700 dark:text-violet-300 dark:hover:text-white transition-colors whitespace-nowrap cursor-pointer"
        >
          Full Chat
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Main Content: Companion + Active Insight + 2x3 Quick Questions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="hidden sm:flex shrink-0 items-center justify-center">
          <AiAssistantBotArt className="h-36 w-36 drop-shadow-[0_10px_28px_rgba(139,92,246,0.4)]" />
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          {/* Active Assistant Speech Bubble */}
          {latestAssistant && (
            <div className="rounded-xl border border-violet-200/80 bg-white/90 p-3.5 text-sm leading-relaxed text-slate-800 shadow-xs dark:border-violet-400/25 dark:bg-[#191E46]/85 dark:text-slate-100">
              {latestAssistant.source === 'database-fallback' && (
                <div className="mb-1.5 inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                  <ShieldCheck className="h-3 w-3" />
                  Database Ledger Summary · Not AI-generated
                </div>
              )}
              {latestAssistant.errorCode && (
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                    Unavailable ({latestAssistant.errorCode})
                  </span>
                  {latestAssistant.retryPrompt && (
                    <button
                      type="button"
                      disabled={aiSending}
                      onClick={() => void sendAiPrompt(latestAssistant.retryPrompt!, { isRetry: true })}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-white/10 dark:text-slate-100 cursor-pointer"
                    >
                      <RefreshCw className="h-2.5 w-2.5" />
                      Retry
                    </button>
                  )}
                </div>
              )}
              <p>{latestAssistant.content}</p>

              {latestAssistant.highlights && latestAssistant.highlights.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-200/80 pt-2 text-xs dark:border-white/10">
                  {latestAssistant.highlights.map((h) => (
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

              {latestAssistant.action && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-violet-50 px-3 py-2 dark:bg-violet-500/15">
                  <div className="text-xs">
                    <span className="font-semibold text-violet-900 dark:text-violet-100">
                      {latestAssistant.action.title}
                    </span>
                    <span className="ml-2 font-mono text-emerald-600 dark:text-emerald-400">
                      {latestAssistant.action.impactLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={latestAssistant.action.applied}
                    onClick={() =>
                      void applySuggestedBudgetAction(
                        latestAssistant.id,
                        latestAssistant.action!
                      )
                    }
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      latestAssistant.action.applied
                        ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 cursor-default'
                        : 'bg-violet-600 text-white hover:bg-violet-500'
                    }`}
                  >
                    {latestAssistant.action.applied ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Applied
                      </>
                    ) : (
                      'Apply Action'
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 2x3 Quick Prompt Grid matching reference screenshot */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {QUICK_AI_PROMPTS.map((item) => {
              const Icon = PROMPT_ICONS[item.icon];
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={aiSending}
                  onClick={() => void sendAiPrompt(item.label)}
                  className="flex items-center gap-2 rounded-xl border border-violet-200/80 bg-white/80 px-3 py-2 text-left text-xs font-medium text-slate-700 transition-all hover:border-violet-400 hover:bg-violet-50 hover:text-violet-900 disabled:opacity-50 dark:border-violet-400/25 dark:bg-[#191F4A]/70 dark:text-slate-200 dark:hover:border-violet-400/60 dark:hover:bg-violet-500/20 dark:hover:text-white cursor-pointer"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-violet-500 dark:text-cyan-400" />
                  <span className="line-clamp-2 leading-snug">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Chat Input Bar */}
      <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 flex items-center gap-2">
        <div className="relative flex-1">
          <Sparkles className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-violet-400" />
          <input
            type="text"
            aria-label="Ask AI Finance Assistant"
            value={input}
            disabled={aiSending}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              aiSending ? 'Analyzing your live workspace...' : 'Ask me anything about your finances...'
            }
            className="h-11 w-full rounded-full border border-violet-200 bg-white/95 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/35 disabled:opacity-60 dark:border-violet-400/30 dark:bg-[#0D122E]/90 dark:text-white dark:placeholder:text-slate-400"
          />
        </div>
        {aiSending ? (
          <button
            type="button"
            onClick={cancelAiPrompt}
            aria-label="Cancel AI Assistant request"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-rose-300 bg-rose-50 text-rose-600 transition-colors hover:bg-rose-100 dark:border-rose-400/40 dark:bg-rose-500/15 dark:text-rose-300 cursor-pointer"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Send message to AI Assistant"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-[0_6px_18px_rgba(139,92,246,0.45)] transition-transform hover:scale-105 hover:from-violet-400 hover:to-purple-500 active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <Send className="h-4 w-4" />
          </button>
        )}
      </form>
    </Card>
  );
}
