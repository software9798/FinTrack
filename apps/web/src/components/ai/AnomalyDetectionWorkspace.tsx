import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Flag,
  Lightbulb,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  aiApiClient,
  type AiWorkspaceScope,
  type AnomalyDetectionResponse,
  type AnomalyItem,
  type AnomalyReviewStatus,
  type SmartInsightsResponse,
} from '../../services/aiApiClient';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { ConfirmDialog } from '../ui/confirm-dialog';
import { formatAiMoney, useWorkspaceAiContext } from './useWorkspaceAiContext';

function getReviewStorageKey(workspaceKey: string): string {
  return `fintrack_anomaly_reviews_v1:${workspaceKey}`;
}

function loadReviewStatuses(workspaceKey: string): Record<string, AnomalyReviewStatus> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(getReviewStorageKey(workspaceKey));
    return raw ? (JSON.parse(raw) as Record<string, AnomalyReviewStatus>) : {};
  } catch {
    return {};
  }
}

function saveReviewStatuses(
  workspaceKey: string,
  map: Record<string, AnomalyReviewStatus>
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getReviewStorageKey(workspaceKey), JSON.stringify(map));
  } catch {
    // ignore storage quota
  }
}

export function AnomalyDetectionWorkspace({ scope }: { scope: AiWorkspaceScope }) {
  const { context, workspaceKey, currency, workspaceName } = useWorkspaceAiContext(scope);
  const [anomaliesRes, setAnomaliesRes] = useState<AnomalyDetectionResponse | null>(null);
  const [insightsRes, setInsightsRes] = useState<SmartInsightsResponse | null>(null);
  const [reviews, setReviews] = useState<Record<string, AnomalyReviewStatus>>(() =>
    loadReviewStatuses(workspaceKey)
  );
  const [filter, setFilter] = useState<'all' | 'open' | 'reviewed'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pendingReview, setPendingReview] = useState<{
    anomaly: AnomalyItem;
    nextStatus: AnomalyReviewStatus;
  } | null>(null);

  useEffect(() => {
    setReviews(loadReviewStatuses(workspaceKey));
  }, [workspaceKey]);

  const runAnalysis = async () => {
    setLoading(true);
    setError(null);
    try {
      const [anom, ins] = await Promise.all([
        aiApiClient.getAnomalies({ context }),
        aiApiClient.getInsights({ context }),
      ]);
      setAnomaliesRes(anom);
      setInsightsRes(ins);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run anomaly detection.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runAnalysis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceKey, context.transactions.length]);

  const effectiveAnomalies = (anomaliesRes?.anomalies ?? []).map((item) => ({
    ...item,
    status: reviews[item.id] ?? item.status,
  }));

  const filteredAnomalies = effectiveAnomalies.filter((item) => {
    if (filter === 'open') return item.status === 'OPEN';
    if (filter === 'reviewed') return item.status !== 'OPEN';
    return true;
  });

  const openCount = effectiveAnomalies.filter((a) => a.status === 'OPEN').length;

  const commitReview = () => {
    if (!pendingReview) return;
    const next = {
      ...reviews,
      [pendingReview.anomaly.id]: pendingReview.nextStatus,
    };
    setReviews(next);
    saveReviewStatuses(workspaceKey, next);
    const label =
      pendingReview.nextStatus === 'CONFIRMED_LEGITIMATE'
        ? 'confirmed legitimate'
        : pendingReview.nextStatus === 'FLAGGED_SUSPICIOUS'
          ? 'flagged as suspicious'
          : 'dismissed';
    toast.success(`Alert "${pendingReview.anomaly.title}" marked as ${label}.`);
    setPendingReview(null);
  };

  const severityStyles = (severity: AnomalyItem['severity']) => {
    if (severity === 'CRITICAL') {
      return 'border-rose-500/40 bg-rose-500/[0.06] text-rose-700 dark:text-rose-300';
    }
    if (severity === 'HIGH') {
      return 'border-amber-500/40 bg-amber-500/[0.06] text-amber-700 dark:text-amber-300';
    }
    return 'border-violet-400/35 bg-violet-500/[0.05] text-violet-700 dark:text-violet-300';
  };

  const statusBadge = (status: AnomalyReviewStatus) => {
    switch (status) {
      case 'CONFIRMED_LEGITIMATE':
        return (
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-3 w-3" />
            Confirmed Legitimate
          </span>
        );
      case 'FLAGGED_SUSPICIOUS':
        return (
          <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
            <Flag className="h-3 w-3" />
            Flagged Suspicious
          </span>
        );
      case 'DISMISSED':
        return (
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">
            <XCircle className="h-3 w-3" />
            Dismissed
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-3 w-3" />
            Needs Review
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Context & Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            {workspaceName} ({currency})
          </span>
          <span className="rounded-md bg-slate-200/70 px-2.5 py-1 text-xs font-medium text-slate-700 dark:bg-white/10 dark:text-slate-200">
            {anomaliesRes?.analyzedTransactions ?? 0} expense records scanned
          </span>
          <span className="rounded-md bg-violet-500/15 px-2.5 py-1 text-xs font-semibold text-violet-700 dark:text-violet-300">
            {openCount} open alert{openCount === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {(['all', 'open', 'reviewed'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold capitalize transition-colors cursor-pointer ${
                filter === tab
                  ? 'bg-violet-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-violet-400/25 dark:bg-[#111738] dark:text-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => void runAnalysis()}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Rescan
          </Button>
        </div>
      </div>

      {error && (
        <Card className="border-rose-400/40 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-200">
          {error}
        </Card>
      )}

      {loading && !anomaliesRes ? (
        <Card className="flex h-56 items-center justify-center gap-2 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-violet-500" />
          Running Isolation Forest, Z-Score outlier, duplicate &amp; variance detection...
        </Card>
      ) : (
        <>
          {/* MODULE 5: EXPLAINABLE ANOMALY ALERTS WITH USER REVIEW */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <ShieldAlert className="h-4 w-4 text-rose-500" />
                Explainable Anomaly Alerts
              </h2>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Algorithms: {anomaliesRes?.modelSummary ?? 'Isolation Forest + Modified Z-Score'}
              </span>
            </div>

            {filteredAnomalies.length === 0 ? (
              <Card className="border-emerald-500/30 p-6 text-center">
                <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
                <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                  {filter === 'all'
                    ? `No unusual spending patterns or duplicates detected in ${workspaceName}.`
                    : `No ${filter} anomaly alerts right now.`}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Isolation Forest and statistical monitors continuously inspect authorized expense
                  records as new transactions are recorded.
                </p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {filteredAnomalies.map((alert) => (
                  <Card
                    key={alert.id}
                    className={`flex flex-col justify-between gap-4 border p-5 ${
                      alert.status === 'OPEN'
                        ? severityStyles(alert.severity)
                        : 'border-slate-200 dark:border-white/10'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-md bg-slate-900/10 px-2 py-0.5 font-mono text-[10px] font-bold uppercase dark:bg-white/10">
                          {alert.severity} · Score {alert.anomalyScore.toFixed(2)}
                        </span>
                        {statusBadge(alert.status)}
                      </div>

                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {alert.title}
                      </h3>

                      <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                        {alert.explanation}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          Detected:{' '}
                          <strong className="font-mono text-slate-900 dark:text-white tabular-nums">
                            {formatAiMoney(alert.detectedAmount, currency)}
                          </strong>
                        </span>
                        <span>
                          Baseline:{' '}
                          <strong className="font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                            {formatAiMoney(alert.expectedAmount, currency)}
                          </strong>
                        </span>
                        <span>Method: {alert.algorithm}</span>
                        <span>Date: {alert.date}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3 dark:border-white/10">
                      <Button
                        type="button"
                        size="sm"
                        variant={alert.status === 'CONFIRMED_LEGITIMATE' ? 'default' : 'outline'}
                        onClick={() =>
                          setPendingReview({ anomaly: alert, nextStatus: 'CONFIRMED_LEGITIMATE' })
                        }
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirm Legitimate
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={alert.status === 'FLAGGED_SUSPICIOUS' ? 'default' : 'outline'}
                        onClick={() =>
                          setPendingReview({ anomaly: alert, nextStatus: 'FLAGGED_SUSPICIOUS' })
                        }
                      >
                        <Flag className="h-3.5 w-3.5" />
                        Flag Suspicious
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setPendingReview({ anomaly: alert, nextStatus: 'DISMISSED' })
                        }
                      >
                        Dismiss
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>

          {/* MODULE 3: SMART FINANCIAL INSIGHTS */}
          <div className="space-y-3">
            <h2 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Lightbulb className="h-4 w-4 text-amber-500" />
              Smart Financial Insights &amp; Recommendations
            </h2>

            {insightsRes && insightsRes.insights.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {insightsRes.insights.map((ins) => (
                  <Card key={ins.id} className="flex flex-col justify-between p-4">
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="rounded-md bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-violet-700 dark:text-cyan-300">
                          {ins.kind.replace(/_/g, ' ')}
                        </span>
                        <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                          {ins.impactAmount > 0 ? formatAiMoney(ins.impactAmount, currency) : ''}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {ins.title}
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {ins.summary}
                      </p>
                    </div>
                    <div className="mt-3 rounded-xl bg-slate-50 p-2.5 text-[11px] font-medium text-slate-700 dark:bg-white/[0.04] dark:text-slate-200">
                      Suggestion: {ins.recommendation}
                    </div>
                  </Card>
                ))}
              </div>
            ) : (
              <Card className="p-5 text-xs text-slate-500 dark:text-slate-400">
                Record transactions and budgets in {workspaceName} to unlock automated spending
                trends, budget overrun alerts, and savings recommendations.
              </Card>
            )}
          </div>
        </>
      )}

      {/* Explicit Confirmation Dialog for User Review Action */}
      <ConfirmDialog
        open={Boolean(pendingReview)}
        onOpenChange={(open) => {
          if (!open) setPendingReview(null);
        }}
        variant={pendingReview?.nextStatus === 'FLAGGED_SUSPICIOUS' ? 'danger' : 'primary'}
        title="Confirm Anomaly Review Status"
        description={
          pendingReview
            ? `Update "${pendingReview.anomaly.title}" (${formatAiMoney(
                pendingReview.anomaly.detectedAmount,
                currency
              )}) to "${pendingReview.nextStatus.replace(/_/g, ' ')}"?`
            : ''
        }
        confirmLabel="Save Review"
        cancelLabel="Cancel"
        onConfirm={commitReview}
      />
    </div>
  );
}
