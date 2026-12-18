import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Building2,
  Check,
  Copy,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { AiAssistantBotArt } from '../brand/FinTrackLogo';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { ConfirmDialog } from '../ui/confirm-dialog';
import {
  aiApiClient,
  AiApiError,
  type AiChatTurn,
  type AiGeneratedReport,
  type AiProposedAction,
  type AiReportKind,
  type AiVerifiedMetric,
  type AiWorkspaceScope,
} from '../../services/aiApiClient';
import { useWorkspaceAiContext } from './useWorkspaceAiContext';

interface StoredChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  source?: 'gemini' | 'database-fallback';
  isAiGenerated?: boolean;
  fallbackReason?: string;
  isEstimate?: boolean;
  toolsExecuted?: string[];
  verifiedMetrics?: AiVerifiedMetric[];
  proposedAction?: AiProposedAction;
  actionApplied?: boolean;
}

const PERSONAL_SUGGESTED_QUESTIONS = [
  'How much did I spend this month?',
  'What are my highest expense categories?',
  'Compare my expenses with last month.',
  'Suggest a monthly budget.',
  'How can I improve my savings?',
  'Summarize my financial position.',
  'Show my upcoming payments.',
];

const BUSINESS_SUGGESTED_QUESTIONS = [
  'What is my business profit this month?',
  'Show my monthly revenue.',
  'Which expense category increased?',
  'Which invoices are overdue?',
  'How much money do customers owe?',
  "Predict next month's cash flow.",
  'Generate a business performance summary.',
];

interface ReportOption {
  kind: AiReportKind;
  label: string;
  description: string;
}

const PERSONAL_REPORT_OPTIONS: ReportOption[] = [
  {
    kind: 'monthly_summary',
    label: 'Monthly Financial Summary',
    description: 'Verified monthly income, spending drivers, savings rate, and key risks.',
  },
  {
    kind: 'yearly_summary',
    label: 'Yearly Financial Summary',
    description: 'Year-to-date cash surplus, net worth health, and savings progress.',
  },
  {
    kind: 'personal_spending_analysis',
    label: 'Personal Spending Analysis',
    description: 'Deep dive into top spending categories, anomalies, and budget headroom.',
  },
  {
    kind: 'cash_flow_insights',
    label: 'Cash Flow Insights & Outlook',
    description: 'Forward-looking statistical cash balance estimates and bill pressure.',
  },
];

const BUSINESS_REPORT_OPTIONS: ReportOption[] = [
  {
    kind: 'monthly_summary',
    label: 'Monthly Financial Summary',
    description: 'Executive monthly revenue, operating costs, net profit, and margin.',
  },
  {
    kind: 'yearly_summary',
    label: 'Yearly Financial Summary',
    description: 'Year-to-date company P&L performance, liquidity, and receivables.',
  },
  {
    kind: 'business_performance_analysis',
    label: 'Business Performance Analysis',
    description: 'Comprehensive CFO review of growth, receivables, payables, and anomalies.',
  },
  {
    kind: 'profit_loss_explanation',
    label: 'Profit & Loss Explanation',
    description: 'Plain-language breakdown of revenue vs operating expenses and margin drivers.',
  },
  {
    kind: 'cash_flow_insights',
    label: 'Cash Flow Insights & Outlook',
    description: 'Statistical cash flow forecast, upcoming vendor payables, and shortage alerts.',
  },
];

function getHistoryStorageKey(workspaceKey: string): string {
  return `fintrack_ai_chat_history_v1:${workspaceKey}`;
}

function loadChatHistory(workspaceKey: string): StoredChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getHistoryStorageKey(workspaceKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredChatMessage[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveChatHistory(workspaceKey: string, messages: StoredChatMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getHistoryStorageKey(workspaceKey),
      JSON.stringify(messages.slice(-40))
    );
  } catch {
    // ignore storage quota
  }
}

/**
 * Safe plain-React Markdown renderer (headings, bullet lists, bold spans, paragraphs).
 * Zero dangerouslySetInnerHTML or raw HTML injection.
 */
function SafeMarkdownBlock({ text }: { text: string }) {
  const lines = text.split('\n');

  const renderInline = (line: string, keyPrefix: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold text-slate-900 dark:text-white">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
    });
  };

  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={`sp-${idx}`} className="h-1" />;

        if (line.startsWith('### ')) {
          return (
            <h4
              key={`h4-${idx}`}
              className="pt-2 text-xs font-bold uppercase tracking-wider text-violet-600 dark:text-cyan-300"
            >
              {renderInline(line.slice(4), `h4-${idx}`)}
            </h4>
          );
        }
        if (line.startsWith('## ') || line.startsWith('# ')) {
          const clean = line.replace(/^#{1,2}\s+/, '');
          return (
            <h3
              key={`h3-${idx}`}
              className="pt-2 text-sm font-bold text-slate-900 dark:text-white"
            >
              {renderInline(clean, `h3-${idx}`)}
            </h3>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ') || /^\d+\.\s/.test(line)) {
          const clean = line.replace(/^([-*]|\d+\.)\s+/, '');
          return (
            <div key={`li-${idx}`} className="flex items-start gap-2 pl-1">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-500 dark:bg-cyan-400" />
              <span>{renderInline(clean, `li-${idx}`)}</span>
            </div>
          );
        }
        return <p key={`p-${idx}`}>{renderInline(line, `p-${idx}`)}</p>;
      })}
    </div>
  );
}

export interface AiChatWorkspaceProps {
  scope: AiWorkspaceScope;
  initialTab?: 'chat' | 'reports';
  onApplyConfirmedAction?: (
    action: AiProposedAction
  ) => void | boolean | Promise<void | boolean>;
}

export function AiChatWorkspace({
  scope,
  initialTab = 'chat',
  onApplyConfirmedAction,
}: AiChatWorkspaceProps) {
  const { context, workspaceKey, currency, workspaceName } = useWorkspaceAiContext(scope);
  const [activeTab, setActiveTab] = useState<'chat' | 'reports'>(initialTab);
  const [messages, setMessages] = useState<StoredChatMessage[]>(() =>
    loadChatHistory(workspaceKey)
  );
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorState, setErrorState] = useState<{ code: string; message: string; lastPrompt: string } | null>(null);

  // Module 6: AI Financial Report Generator state
  const reportOptions =
    scope === 'personal' ? PERSONAL_REPORT_OPTIONS : BUSINESS_REPORT_OPTIONS;
  const [selectedReportKind, setSelectedReportKind] = useState<AiReportKind>(reportOptions[0].kind);
  const [generatedReport, setGeneratedReport] = useState<AiGeneratedReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<{ code: string; message: string } | null>(null);

  // Explicit user confirmation dialog before modifying any financial record
  const [pendingConfirmation, setPendingConfirmation] = useState<{
    messageId: string;
    action: AiProposedAction;
  } | null>(null);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const reportAbortRef = useRef<AbortController | null>(null);
  const requestEpochRef = useRef(0);
  const inFlightRef = useRef(false);

  // Isolate conversation history and abort any in-flight AI call when switching workspaces
  useEffect(() => {
    requestEpochRef.current += 1;
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    reportAbortRef.current?.abort();
    reportAbortRef.current = null;
    inFlightRef.current = false;
    setLoading(false);
    setReportLoading(false);
    setMessages(loadChatHistory(workspaceKey));
    setErrorState(null);
    setGeneratedReport(null);
    setReportError(null);
  }, [workspaceKey]);

  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort();
      reportAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if ((messages.length > 0 || loading) && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const suggestedQuestions =
    scope === 'personal' ? PERSONAL_SUGGESTED_QUESTIONS : BUSINESS_SUGGESTED_QUESTIONS;

  const cancelActiveChat = () => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    inFlightRef.current = false;
    setLoading(false);
  };

  const sendMessage = async (
    textToSend: string,
    options?: { appendUserMessage?: boolean }
  ) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading || inFlightRef.current) return;

    const appendUser = options?.appendUserMessage !== false;
    const epoch = requestEpochRef.current;
    const activeWorkspaceKey = workspaceKey;
    const controller = new AbortController();
    chatAbortRef.current?.abort();
    chatAbortRef.current = controller;
    inFlightRef.current = true;

    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const baseMessages = appendUser
      ? [
          ...messages,
          {
            id: `u-${Date.now()}`,
            role: 'user' as const,
            content: trimmed,
            timestamp,
          },
        ]
      : [...messages];

    if (appendUser) {
      setMessages(baseMessages);
      saveChatHistory(activeWorkspaceKey, baseMessages);
      setPrompt('');
    }
    setErrorState(null);
    setLoading(true);

    try {
      const historySource = appendUser ? messages : messages.slice(0, -1);
      const historyPayload: AiChatTurn[] = historySource.slice(-6).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const res = await aiApiClient.sendChat(
        {
          message: trimmed,
          history: historyPayload,
          context,
        },
        { signal: controller.signal }
      );

      if (epoch !== requestEpochRef.current) return;

      const isFallback = res.source === 'database-fallback' || res.isAiGenerated === false;
      const assistantMsg: StoredChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        timestamp: new Date(res.generatedAt).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
        source: isFallback ? 'database-fallback' : 'gemini',
        isAiGenerated: !isFallback,
        fallbackReason: res.fallbackReason,
        isEstimate: res.isEstimate,
        toolsExecuted: res.toolsExecuted,
        verifiedMetrics: res.verifiedMetrics,
        proposedAction: res.proposedAction,
      };

      const updated = [...baseMessages, assistantMsg];
      setMessages(updated);
      saveChatHistory(activeWorkspaceKey, updated);
    } catch (err) {
      if (epoch !== requestEpochRef.current) return;
      if (err instanceof AiApiError && err.code === 'AI_CANCELLED') {
        setErrorState({
          code: 'AI_CANCELLED',
          message: 'Request cancelled. You can retry or ask a new question anytime.',
          lastPrompt: trimmed,
        });
        return;
      }
      const code = err instanceof AiApiError ? err.code : 'AI_REQUEST_FAILED';
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to reach FinTrack AI right now. Please try again.';
      setErrorState({ code, message, lastPrompt: trimmed });
    } finally {
      if (epoch === requestEpochRef.current) {
        inFlightRef.current = false;
        chatAbortRef.current = null;
        setLoading(false);
      }
    }
  };

  const handleClearHistory = () => {
    cancelActiveChat();
    setMessages([]);
    saveChatHistory(workspaceKey, []);
    setErrorState(null);
    toast.success(`Cleared AI chat history for ${workspaceName}.`);
  };

  const handleConfirmAction = async (): Promise<boolean> => {
    if (!pendingConfirmation) return false;
    const { messageId, action } = pendingConfirmation;
    if (onApplyConfirmedAction) {
      const result = await onApplyConfirmedAction(action);
      if (result === false) {
        return false;
      }
    }
    const updated = messages.map((m) =>
      m.id === messageId ? { ...m, actionApplied: true } : m
    );
    setMessages(updated);
    saveChatHistory(workspaceKey, updated);
    setPendingConfirmation(null);
    return true;
  };

  const handleGenerateReport = async (kind: AiReportKind = selectedReportKind) => {
    if (reportLoading) return;
    const epoch = requestEpochRef.current;
    const controller = new AbortController();
    reportAbortRef.current?.abort();
    reportAbortRef.current = controller;

    setSelectedReportKind(kind);
    setReportLoading(true);
    setReportError(null);
    try {
      const report = await aiApiClient.generateReport(
        {
          reportKind: kind,
          context,
        },
        { signal: controller.signal }
      );
      if (epoch !== requestEpochRef.current) return;
      setGeneratedReport(report);
    } catch (err) {
      if (epoch !== requestEpochRef.current) return;
      if (err instanceof AiApiError && err.code === 'AI_CANCELLED') {
        setReportError({
          code: 'AI_CANCELLED',
          message: 'Report generation was cancelled.',
        });
        return;
      }
      const code = err instanceof AiApiError ? err.code : 'AI_REPORT_FAILED';
      const message =
        err instanceof Error ? err.message : 'Unable to generate AI report right now.';
      setReportError({ code, message });
    } finally {
      if (epoch === requestEpochRef.current) {
        reportAbortRef.current = null;
        setReportLoading(false);
      }
    }
  };

  const handleCopyReport = async () => {
    if (!generatedReport) return;
    try {
      await navigator.clipboard.writeText(
        `${generatedReport.title} (${generatedReport.workspaceName})\n\n${generatedReport.executiveSummary}`
      );
      toast.success('AI report copied to clipboard.');
    } catch {
      toast.error('Clipboard permission unavailable in this browser.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Workspace Context & Strict Isolation Banner */}
      <Card className="border-violet-300/60 bg-gradient-to-r from-violet-500/[0.08] via-transparent to-cyan-500/[0.08] p-4 dark:border-violet-400/25">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-600/15 text-violet-600 dark:bg-violet-500/20 dark:text-cyan-300">
              {scope === 'personal' ? <User className="h-5 w-5" /> : <Building2 className="h-5 w-5" />}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Active AI Context: {workspaceName}
                </h2>
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  {scope === 'personal' ? 'Personal Workspace Only' : 'Authorized Company Only'}
                </span>
                <span className="rounded-md bg-slate-200/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-200">
                  {currency}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {scope === 'personal'
                  ? 'Strictly isolated to your Personal Finance ledger. Zero access to Business accounts, invoices, or other users. Answers are grounded in verified backend totals.'
                  : `Strictly isolated to ${workspaceName}. Zero access to Personal Finance records or other companies. All numbers come from verified backend queries.`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'chat'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-violet-400/25 dark:bg-[#111738] dark:text-slate-200'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Assistant
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'reports'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-violet-400/25 dark:bg-[#111738] dark:text-slate-200'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              AI Report Generator
            </button>
          </div>
        </div>
      </Card>

      {activeTab === 'chat' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Conversation Panel */}
          <Card className="flex h-[620px] flex-col justify-between p-5 lg:col-span-8">
            <div className="mb-3 flex items-center justify-between border-b border-slate-200/70 pb-3 dark:border-white/10">
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-violet-600 dark:text-cyan-400" />
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {scope === 'personal'
                    ? 'Personal AI Chat History'
                    : `${workspaceName} CFO Chat History`}{' '}
                  ({messages.length})
                </span>
              </div>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear Thread
                </button>
              )}
            </div>

            <div ref={chatScrollRef} className="flex-1 space-y-4 overflow-y-auto pr-1">
              {messages.length === 0 && !loading && (
                <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                  <AiAssistantBotArt className="h-24 w-24" />
                  <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
                    {scope === 'personal'
                      ? 'Ask Your Personal Finance AI'
                      : `Ask ${workspaceName}${workspaceName.endsWith('s') ? "'" : "'s"} Business Finance AI`}
                  </h3>
                  <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Select any suggested question on the right or ask your own. FinTrack queries
                    controlled backend functions for exact figures before composing an explanation.
                  </p>
                </div>
              )}

              {messages.map((msg) => {
                const isAssistant = msg.role === 'assistant';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isAssistant ? 'justify-start' : 'justify-end'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl p-4 text-sm ${
                        isAssistant
                          ? 'border border-violet-200 bg-slate-50 text-slate-800 dark:border-violet-400/25 dark:bg-[#151B3E] dark:text-slate-100'
                          : 'bg-gradient-to-r from-violet-600 to-purple-600 text-white'
                      }`}
                    >
                      {isAssistant && msg.source === 'database-fallback' && (
                        <div className="mb-2 inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          <ShieldCheck className="h-3 w-3" />
                          Database Ledger Summary · Not AI-generated
                          {msg.fallbackReason ? ` (${msg.fallbackReason})` : ''}
                        </div>
                      )}

                      {isAssistant && msg.isAiGenerated && msg.source === 'gemini' && (
                        <div className="mb-2 inline-flex items-center gap-1.5 rounded-md bg-violet-500/15 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:text-cyan-300">
                          <Sparkles className="h-3 w-3" />
                          Gemini AI · Verified Workspace Totals
                        </div>
                      )}

                      {isAssistant && msg.isEstimate && (
                        <div className="mb-2 inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                          <AlertCircle className="h-3 w-3" />
                          Statistical Forecast Estimate — Subject to Uncertainty
                        </div>
                      )}

                      {isAssistant ? (
                        <SafeMarkdownBlock text={msg.content} />
                      ) : (
                        <p className="leading-relaxed">{msg.content}</p>
                      )}

                      {isAssistant && msg.verifiedMetrics && msg.verifiedMetrics.length > 0 && (
                        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-slate-200/70 pt-3 sm:grid-cols-3 dark:border-white/10">
                          {msg.verifiedMetrics.map((m) => (
                            <div
                              key={m.label}
                              className="rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2 dark:border-violet-400/20 dark:bg-white/[0.04]"
                            >
                              <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                                {m.label}
                              </p>
                              <p className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                                {m.value}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {isAssistant && msg.proposedAction && (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-300/70 bg-violet-500/10 px-3 py-2.5 text-xs dark:border-violet-400/30">
                          <div>
                            <p className="font-semibold text-violet-950 dark:text-white">
                              Suggested Action (Requires Your Confirmation)
                            </p>
                            <p className="text-slate-700 dark:text-slate-200">
                              {msg.proposedAction.title} ·{' '}
                              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                                {msg.proposedAction.impactSummary}
                              </span>
                            </p>
                          </div>
                          <Button
                            size="sm"
                            disabled={msg.actionApplied || !onApplyConfirmedAction}
                            onClick={() =>
                              setPendingConfirmation({
                                messageId: msg.id,
                                action: msg.proposedAction!,
                              })
                            }
                          >
                            {msg.actionApplied ? (
                              <>
                                <Check className="h-3.5 w-3.5" />
                                Applied
                              </>
                            ) : (
                              'Review & Confirm'
                            )}
                          </Button>
                        </div>
                      )}

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                        <span className={isAssistant ? 'text-slate-400' : 'text-violet-200'}>
                          {msg.timestamp}
                        </span>
                        {isAssistant && msg.toolsExecuted && msg.toolsExecuted.length > 0 && (
                          <span className="font-mono text-[10px] text-slate-400">
                            Verified via {msg.toolsExecuted.length} backend query
                            {msg.toolsExecuted.length > 1 ? 'ies' : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {loading && (
                <div className="flex justify-start">
                  <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-violet-300/50 bg-violet-500/10 px-4 py-3 text-xs font-medium text-violet-800 dark:border-violet-400/25 dark:text-violet-200">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Querying verified {scope === 'personal' ? 'Personal' : workspaceName} ledger &
                      generating response...
                    </span>
                    <button
                      type="button"
                      onClick={cancelActiveChat}
                      className="inline-flex items-center gap-1 rounded-lg border border-violet-400/40 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-white dark:bg-[#111738] dark:text-slate-100 cursor-pointer"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {errorState && (
                <div
                  role="alert"
                  className="rounded-2xl border border-rose-400/50 bg-rose-500/10 p-4 text-xs text-rose-800 dark:border-rose-400/35 dark:text-rose-200"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                      <div>
                        <p className="font-semibold">
                          {errorState.code === 'AI_CANCELLED'
                            ? 'AI Request Cancelled'
                            : `AI Assistant Unavailable (${errorState.code})`}
                        </p>
                        <p className="mt-1 leading-relaxed">{errorState.message}</p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={loading}
                      onClick={() =>
                        void sendMessage(errorState.lastPrompt, { appendUserMessage: false })
                      }
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry
                    </Button>
                  </div>
                </div>
              )}

            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(prompt);
              }}
              className="mt-4 flex items-center gap-2"
            >
              <input
                type="text"
                aria-label={
                  scope === 'personal'
                    ? 'Ask Personal Finance AI Assistant'
                    : `Ask ${workspaceName} Business Finance AI Assistant`
                }
                value={prompt}
                disabled={loading}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  scope === 'personal'
                    ? 'Ask about monthly spend, top categories, savings, net worth, or upcoming bills...'
                    : `Ask about ${workspaceName} profit, revenue, overdue invoices, payables, or cash flow...`
                }
                className="h-11 flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-900 focus:border-violet-500 focus:outline-none disabled:opacity-60 dark:border-violet-400/25 dark:bg-[#0D122E] dark:text-white"
              />
              {loading ? (
                <Button type="button" size="lg" variant="outline" onClick={cancelActiveChat}>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop
                </Button>
              ) : (
                <Button type="submit" size="lg" disabled={!prompt.trim()}>
                  <Send className="h-4 w-4" />
                  Send
                </Button>
              )}
            </form>
          </Card>

          {/* Suggested Questions Sidebar */}
          <Card variant="hero" className="flex flex-col justify-between p-5 lg:col-span-4">
            <div className="flex flex-col items-center text-center">
              <AiAssistantBotArt className="h-28 w-28" />
              <h3 className="mt-2 inline-flex items-center gap-1.5 text-base font-semibold text-slate-900 dark:text-white">
                <Sparkles className="h-4 w-4 text-violet-500 dark:text-violet-300" />
                Suggested Questions
              </h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                {scope === 'personal'
                  ? 'Analyze your verified personal accounts, expenses, budgets, and goals.'
                  : `Analyze verified P&L, overdue invoices, and cash flow for ${workspaceName}.`}
              </p>
            </div>

            <div className="mt-4 space-y-2">
              {suggestedQuestions.map((question) => (
                <button
                  key={question}
                  type="button"
                  disabled={loading}
                  onClick={() => void sendMessage(question)}
                  className="w-full rounded-xl border border-violet-200 bg-white/85 px-3.5 py-2.5 text-left text-xs font-medium text-slate-800 transition-colors hover:border-violet-400 hover:bg-violet-50 disabled:opacity-50 dark:border-violet-400/25 dark:bg-[#171D46]/80 dark:text-slate-100 dark:hover:bg-violet-500/20 cursor-pointer"
                >
                  {question}
                </button>
              ))}
            </div>
          </Card>
        </div>
      ) : (
        /* MODULE 6: AI FINANCIAL REPORT GENERATOR */
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <Card className="space-y-3 p-5 lg:col-span-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                AI Financial Report Generator
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Choose a report type. FinTrack computes verified ledger totals first, then drafts an
                executive narrative grounded strictly in those figures.
              </p>
            </div>

            <div className="space-y-2">
              {reportOptions.map((opt) => {
                const selected = selectedReportKind === opt.kind;
                return (
                  <button
                    key={opt.kind}
                    type="button"
                    onClick={() => setSelectedReportKind(opt.kind)}
                    className={`w-full rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-violet-500 bg-violet-500/10 dark:border-cyan-400/60 dark:bg-violet-500/15'
                        : 'border-slate-200 bg-white hover:border-violet-300 dark:border-violet-400/20 dark:bg-[#111738]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      {opt.label}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              className="w-full"
              disabled={reportLoading}
              onClick={() => void handleGenerateReport(selectedReportKind)}
            >
              {reportLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generating AI Report...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Generate AI Report
                </>
              )}
            </Button>
          </Card>

          <Card className="flex min-h-[460px] flex-col justify-between p-6 lg:col-span-8">
            {reportLoading ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
                <Loader2 className="h-8 w-8 animate-spin text-violet-500 dark:text-cyan-400" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Synthesizing Verified {workspaceName} Report...
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Calculating exact workspace metrics, anomaly alerts, and cash flow estimates
                  server-side.
                </p>
              </div>
            ) : reportError ? (
              <div
                role="alert"
                className="flex flex-1 flex-col items-center justify-center gap-3 text-center"
              >
                <AlertCircle className="h-9 w-9 text-rose-500" />
                <h4 className="text-sm font-bold text-rose-700 dark:text-rose-300">
                  AI Report Generation Failed ({reportError.code})
                </h4>
                <p className="max-w-md text-xs text-slate-600 dark:text-slate-300">
                  {reportError.message}
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleGenerateReport(selectedReportKind)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Try Again
                </Button>
              </div>
            ) : generatedReport ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/70 pb-4 dark:border-white/10">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        {generatedReport.title}
                      </h3>
                      {generatedReport.isEstimate && (
                        <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                          Includes Statistical Estimates
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Workspace: {generatedReport.workspaceName} · Currency:{' '}
                      {generatedReport.currency} · Generated{' '}
                      {new Date(generatedReport.generatedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={handleCopyReport}>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => window.print()}
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print / PDF
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {generatedReport.verifiedMetrics.map((m) => (
                    <div
                      key={m.label}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-violet-400/20 dark:bg-[#111738]"
                    >
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{m.label}</p>
                      <p className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                        {m.value}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 text-slate-800 dark:border-violet-400/20 dark:bg-[#0D122E] dark:text-slate-100">
                  <SafeMarkdownBlock text={generatedReport.executiveSummary} />
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                <FileText className="h-10 w-10 text-violet-500/70 dark:text-cyan-400/70" />
                <h4 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
                  Ready to Generate Verified AI Narrative
                </h4>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Select a report type on the left and click &ldquo;Generate AI Report&rdquo; to
                  produce a FinTrack executive summary backed strictly by {workspaceName}&apos;s
                  actual financial records.
                </p>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Explicit User Confirmation Modal before applying any AI-proposed change */}
      <ConfirmDialog
        open={Boolean(pendingConfirmation)}
        onOpenChange={(open) => {
          if (!open) setPendingConfirmation(null);
        }}
        variant="primary"
        title="Confirm Financial Record Update"
        description={
          pendingConfirmation
            ? `Apply this AI suggestion to ${workspaceName}? "${pendingConfirmation.action.title}" (${pendingConfirmation.action.impactSummary}). FinTrack never modifies your financial records without your explicit confirmation.`
            : ''
        }
        confirmLabel="Confirm & Apply"
        cancelLabel="Cancel"
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
