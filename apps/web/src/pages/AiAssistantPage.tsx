import React, { useState } from 'react';
import { Check, Send, Sparkles } from 'lucide-react';
import { QUICK_AI_PROMPTS } from '../../../../services/ai/financeAssistant';
import { AiAssistantBotArt } from '../components/brand/FinTrackLogo';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { useFinanceStore } from '../hooks/useFinanceStore';

export function AiAssistantPage() {
  const { aiMessages, sendAiPrompt, applySuggestedBudgetAction } = useFinanceStore();
  const [prompt, setPrompt] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    sendAiPrompt(prompt);
    setPrompt('');
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          AI Finance Assistant
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Interactive financial coach grounded in your demonstration ledger, budgets, and goals
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Conversation Panel */}
        <Card className="flex h-[580px] flex-col justify-between p-5 lg:col-span-8">
          <div className="flex-1 space-y-4 overflow-y-auto pr-1">
            {aiMessages.map((msg) => {
              const isAssistant = msg.role === 'assistant';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isAssistant ? 'justify-start' : 'justify-end'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl p-4 text-sm leading-relaxed ${
                      isAssistant
                        ? 'border border-violet-200 bg-slate-50 text-slate-800 dark:border-violet-400/25 dark:bg-[#151B3E] dark:text-slate-100'
                        : 'bg-gradient-to-r from-violet-600 to-purple-600 text-white'
                    }`}
                  >
                    <p>{msg.content}</p>
                    {msg.highlights && (
                      <div className="mt-3 flex flex-wrap gap-3 border-t border-slate-200/70 pt-2.5 text-xs dark:border-white/10">
                        {msg.highlights.map((h) => (
                          <span key={h.label}>
                            <span className="text-slate-500 dark:text-slate-400">{h.label}: </span>
                            <strong className="font-mono tabular-nums">{h.value}</strong>
                          </span>
                        ))}
                      </div>
                    )}
                    {msg.action && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-violet-100/80 px-3 py-2 text-xs dark:bg-violet-500/20">
                        <div>
                          <span className="font-semibold text-violet-950 dark:text-white">
                            {msg.action.title}
                          </span>
                          <span className="ml-2 font-mono text-emerald-700 dark:text-emerald-300">
                            {msg.action.impactLabel}
                          </span>
                        </div>
                        <Button
                          size="sm"
                          disabled={msg.action.applied}
                          onClick={() => applySuggestedBudgetAction(msg.id, msg.action!)}
                        >
                          {msg.action.applied ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              Applied
                            </>
                          ) : (
                            'Apply Action'
                          )}
                        </Button>
                      </div>
                    )}
                    <p
                      className={`mt-1.5 text-[10px] ${
                        isAssistant ? 'text-slate-400' : 'text-violet-200'
                      }`}
                    >
                      {msg.timestamp}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleSubmit} className="mt-4 flex items-center gap-2">
            <input
              type="text"
              aria-label="Ask AI Finance Assistant full chat"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask about spending trends, bills, net worth, or savings plans..."
              className="h-11 flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-900 focus:border-violet-500 focus:outline-none dark:border-violet-400/25 dark:bg-[#0D122E] dark:text-white"
            />
            <Button type="submit" size="lg">
              <Send className="h-4 w-4" />
              Send
            </Button>
          </form>
        </Card>

        {/* Quick Prompts Sidebar */}
        <Card variant="hero" className="flex flex-col justify-between p-5 lg:col-span-4">
          <div className="flex flex-col items-center text-center">
            <AiAssistantBotArt className="h-32 w-32" />
            <h2 className="mt-2 inline-flex items-center gap-1.5 text-base font-semibold text-slate-900 dark:text-white">
              <Sparkles className="h-4 w-4 text-violet-500 dark:text-violet-300" />
              Quick Financial Prompts
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Click any prompt to analyze your personal accounts, budgets, and goals.
            </p>
          </div>

          <div className="mt-4 space-y-2">
            {QUICK_AI_PROMPTS.map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => sendAiPrompt(q.label)}
                className="w-full rounded-xl border border-violet-200 bg-white/85 px-3.5 py-2.5 text-left text-xs font-medium text-slate-800 transition-colors hover:border-violet-400 hover:bg-violet-50 dark:border-violet-400/25 dark:bg-[#171D46]/80 dark:text-slate-100 dark:hover:bg-violet-500/20 cursor-pointer"
              >
                {q.label}
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
