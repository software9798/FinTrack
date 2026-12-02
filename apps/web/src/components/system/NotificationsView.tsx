import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  CreditCard,
  FileBarChart2,
  FileText,
  PiggyBank,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Target,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Switch } from '../ui/switch';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import {
  SystemApiError,
  systemApiClient,
  type NotificationEventType,
  type NotificationPreferences,
  type SystemNotificationItem,
  type SystemWorkspaceHeaders,
} from '../../services/systemApiClient';
import type { AppRoute } from '../../types/finance';

const EVENT_TYPE_META: Record<
  NotificationEventType,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  BILL_REMINDER: {
    label: 'Upcoming Bill',
    badgeClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
    icon: CalendarClock,
  },
  INVOICE_DUE: {
    label: 'Invoice Due',
    badgeClass: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
    icon: FileText,
  },
  PAYMENT_RECEIVED: {
    label: 'Payment Received',
    badgeClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
    icon: CreditCard,
  },
  OVERDUE_PAYMENT: {
    label: 'Overdue Payment',
    badgeClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
    icon: AlertTriangle,
  },
  BUDGET_THRESHOLD: {
    label: 'Budget Alert',
    badgeClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
    icon: PiggyBank,
  },
  SAVINGS_GOAL: {
    label: 'Savings Goal',
    badgeClass: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300',
    icon: Target,
  },
  AI_ANOMALY: {
    label: 'AI Anomaly',
    badgeClass: 'bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-300',
    icon: Sparkles,
  },
  MONTHLY_REPORT: {
    label: 'Monthly Report',
    badgeClass: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
    icon: FileBarChart2,
  },
};

const DEFAULT_PREFS: NotificationPreferences = {
  inAppEnabled: true,
  emailDigestEnabled: true,
  billReminders: true,
  invoiceDueReminders: true,
  paymentReceivedAlerts: true,
  overduePaymentAlerts: true,
  budgetThresholdAlerts: true,
  savingsGoalAlerts: true,
  aiAnomalyAlerts: true,
  monthlyReportAlerts: true,
};

export function NotificationsView() {
  const {
    activeWorkspaceType,
    activeBusiness,
    personalWorkspaceId,
    bills,
    budgets,
    goals,
    transactions,
    businessBudgetsLive,
    navigate,
    markAllNotificationsRead: markStoreAllRead,
  } = useFinanceStore();

  const isBusiness = activeWorkspaceType === 'business';
  const workspaceKey = isBusiness
    ? `business:${activeBusiness.id}`
    : `personal:${personalWorkspaceId ?? 'default'}`;
  const workspaceName = isBusiness ? activeBusiness.name : 'Personal Finance';
  const currency = isBusiness ? activeBusiness.currency ?? 'INR' : 'INR';

  const ctx = useMemo<SystemWorkspaceHeaders>(
    () => ({
      scope: isBusiness ? 'business' : 'personal',
      workspaceKey,
      workspaceName,
      currency,
      actorRole: 'OWNER',
    }),
    [isBusiness, workspaceKey, workspaceName, currency]
  );

  const [items, setItems] = useState<SystemNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_PREFS);
  const [loading, setLoading] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [activeTab, setActiveTab] = useState<'feed' | 'preferences'>('feed');
  const [readFilter, setReadFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [typeFilter, setTypeFilter] = useState<'ALL' | NotificationEventType>('ALL');

  const buildWorkspaceSnapshot = useCallback(() => {
    if (isBusiness) {
      const expenseTx = activeBusiness.transactions.filter((t) => t.type === 'expense');
      const avgExpense =
        expenseTx.length > 0
          ? expenseTx.reduce((s, t) => s + t.amount, 0) / expenseTx.length
          : 0;
      const anomalies = expenseTx
        .filter((t) => avgExpense > 0 && t.amount >= avgExpense * 2.2)
        .slice(0, 3)
        .map((t) => ({
          id: t.id,
          title: `${t.counterparty} (${t.category})`,
          amount: t.amount,
          severity: t.amount >= avgExpense * 3 ? 'HIGH' : 'MEDIUM',
        }));

      return {
        bills: activeBusiness.bills.map((b) => ({
          id: b.id,
          title: b.title,
          provider: b.vendorName,
          amount: b.amount,
          dueDate: b.dueDate,
          status: b.status,
        })),
        invoices: activeBusiness.invoices.map((inv) => ({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          customerName: inv.clientName,
          totalAmount: inv.amount,
          paidAmount: inv.amountPaid,
          balanceDue: inv.balanceDue,
          dueDate: inv.dueDate,
          status: inv.status,
        })),
        budgets: businessBudgetsLive.map((b) => ({
          id: b.id,
          category: b.category,
          limitAmount: b.monthlyLimit,
          spentAmount: b.actual,
        })),
        anomalies,
        recentPayments: activeBusiness.payments
          .filter((p) => p.direction === 'inbound')
          .slice(0, 3)
          .map((p) => ({
            id: p.id,
            label: p.referenceLabel || p.referenceNo || 'Customer Settlement',
            amount: p.amount,
            date: p.date,
          })),
      };
    }

    const expenseTx = transactions.filter((t) => t.type === 'expense');
    const avgExpense =
      expenseTx.length > 0
        ? expenseTx.reduce((s, t) => s + t.amount, 0) / expenseTx.length
        : 0;
    const anomalies = expenseTx
      .filter((t) => avgExpense > 0 && t.amount >= avgExpense * 2.2)
      .slice(0, 3)
      .map((t) => ({
        id: t.id,
        title: `${t.merchant} (${t.category})`,
        amount: t.amount,
        severity: t.amount >= avgExpense * 3 ? 'HIGH' : 'MEDIUM',
      }));

    return {
      bills: bills.map((b) => ({
        id: b.id,
        title: b.title,
        provider: b.provider,
        amount: b.amount,
        dueDate: b.dueDate,
        status: b.status,
      })),
      budgets: budgets.map((b) => ({
        id: b.id,
        category: b.category,
        limitAmount: b.monthlyLimit,
        spentAmount: b.spent,
      })),
      goals: goals.map((g) => ({
        id: g.id,
        title: g.title,
        targetAmount: g.targetAmount,
        currentAmount: g.currentAmount,
      })),
      anomalies,
      recentPayments: transactions
        .filter((t) => t.type === 'income')
        .slice(0, 2)
        .map((t) => ({
          id: t.id,
          label: t.merchant || t.category,
          amount: t.amount,
          date: t.date,
        })),
    };
  }, [isBusiness, activeBusiness, businessBudgetsLive, bills, budgets, goals, transactions]);

  const syncFromBackend = useCallback(async () => {
    setLoading(true);
    try {
      const data = await systemApiClient.syncNotifications(ctx, buildWorkspaceSnapshot());
      setItems(data.notifications);
      setUnreadCount(data.unreadCount);
      setPreferences(data.preferences);
    } catch (err) {
      toast.error(err instanceof SystemApiError ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, [ctx, buildWorkspaceSnapshot]);

  useEffect(() => {
    void syncFromBackend();
  }, [syncFromBackend]);

  const handleMarkOneRead = async (id: string) => {
    try {
      const res = await systemApiClient.markNotificationRead(ctx, id);
      setItems((prev) => prev.map((item) => (item.id === id ? res.notification : item)));
      setUnreadCount(res.unreadCount);
      toast.success('Notification marked as read.');
    } catch (err) {
      toast.error(err instanceof SystemApiError ? err.message : 'Failed to mark notification read.');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const res = await systemApiClient.markAllNotificationsRead(ctx);
      const nowIso = new Date().toISOString();
      setItems((prev) =>
        prev.map((item) => ({ ...item, isRead: true, readAt: item.readAt ?? nowIso }))
      );
      setUnreadCount(0);
      markStoreAllRead();
      toast.success(
        res.updatedCount > 0
          ? `Marked ${res.updatedCount} notification(s) as read.`
          : 'All notifications are already read.'
      );
    } catch (err) {
      toast.error(err instanceof SystemApiError ? err.message : 'Unable to mark all read.');
    }
  };

  const handleTogglePreference = (key: keyof NotificationPreferences, value: boolean) => {
    setPreferences((prev) => ({ ...prev, [key]: value }));
  };

  const handleSavePreferences = async () => {
    setSavingPrefs(true);
    try {
      const res = await systemApiClient.updateNotificationPreferences(ctx, preferences);
      setPreferences(res.preferences);
      toast.success(`Notification preferences saved for ${workspaceName}.`);
      await syncFromBackend();
    } catch (err) {
      toast.error(
        err instanceof SystemApiError ? err.message : 'Failed to save notification preferences.'
      );
    } finally {
      setSavingPrefs(false);
    }
  };

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (readFilter === 'unread' && item.isRead) return false;
      if (readFilter === 'read' && !item.isRead) return false;
      if (typeFilter !== 'ALL' && item.type !== typeFilter) return false;
      return true;
    });
  }, [items, readFilter, typeFilter]);

  const availableTypes: NotificationEventType[] = isBusiness
    ? [
        'INVOICE_DUE',
        'PAYMENT_RECEIVED',
        'OVERDUE_PAYMENT',
        'BILL_REMINDER',
        'BUDGET_THRESHOLD',
        'AI_ANOMALY',
        'MONTHLY_REPORT',
      ]
    : [
        'BILL_REMINDER',
        'OVERDUE_PAYMENT',
        'PAYMENT_RECEIVED',
        'BUDGET_THRESHOLD',
        'SAVINGS_GOAL',
        'AI_ANOMALY',
        'MONTHLY_REPORT',
      ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
              Notifications Center
            </h1>
            <span className="rounded-lg bg-violet-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-violet-600 dark:text-cyan-300">
              {workspaceName}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Real-time workspace reminders, payment alerts, budget thresholds, AI anomalies, and monthly reports
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={activeTab === 'feed' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setActiveTab('feed')}
          >
            <Bell className="h-4 w-4" />
            History ({unreadCount} unread)
          </Button>
          <Button
            variant={activeTab === 'preferences' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setActiveTab('preferences')}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Preferences
          </Button>
          {activeTab === 'feed' && (
            <>
              <Button variant="outline" size="sm" onClick={() => void syncFromBackend()} disabled={loading}>
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleMarkAllRead()}
                disabled={unreadCount === 0}
              >
                <CheckCheck className="h-4 w-4" />
                Mark All Read
              </Button>
            </>
          )}
        </div>
      </div>

      {activeTab === 'feed' ? (
        <div className="space-y-4">
          {/* Summary & Filter Controls */}
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(['all', 'unread', 'read'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setReadFilter(status)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
                      readFilter === status
                        ? 'bg-violet-600 text-white'
                        : 'border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-violet-400/20 dark:text-slate-300 dark:hover:bg-white/5'
                    }`}
                  >
                    {status === 'all'
                      ? `All (${items.length})`
                      : status === 'unread'
                        ? `Unread (${unreadCount})`
                        : `Read (${items.length - unreadCount})`}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="notif-type-filter"
                  className="text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  Alert Type:
                </label>
                <select
                  id="notif-type-filter"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as 'ALL' | NotificationEventType)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  <option value="ALL">All Event Categories</option>
                  {availableTypes.map((t) => (
                    <option key={t} value={t}>
                      {EVENT_TYPE_META[t].label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </Card>

          <Card className="divide-y divide-slate-100 p-5 dark:divide-white/10">
            {loading ? (
              <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Synchronizing notifications for {workspaceName}...
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="py-10 text-center">
                <Bell className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                  No matching notifications
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Notifications are isolated to {workspaceName} and filtered by your saved preferences.
                </p>
              </div>
            ) : (
              filteredItems.map((n) => {
                const meta = EVENT_TYPE_META[n.type] ?? EVENT_TYPE_META.MONTHLY_REPORT;
                const Icon = meta.icon;
                return (
                  <div
                    key={n.id}
                    className={`flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-start ${
                      n.isRead ? 'opacity-75' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${meta.badgeClass}`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          {!n.isRead && (
                            <span className="h-2 w-2 rounded-full bg-cyan-400" title="Unread" />
                          )}
                          <span className="font-mono text-[11px] text-slate-400">
                            {new Date(n.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
                          {n.title}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                          {n.message}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                      {n.actionUrl && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => navigate(n.actionUrl as AppRoute)}
                        >
                          Open
                        </Button>
                      )}
                      {!n.isRead ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleMarkOneRead(n.id)}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Mark Read
                        </Button>
                      ) : (
                        <span className="text-[11px] font-medium text-emerald-500">Read</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </Card>
        </div>
      ) : (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 pb-4 dark:border-violet-400/15">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Notification Preferences ({workspaceName})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose which financial alerts are delivered inside this workspace. Changes are persisted to the backend.
              </p>
            </div>
            <Button size="sm" onClick={() => void handleSavePreferences()} disabled={savingPrefs}>
              {savingPrefs ? 'Saving...' : 'Save Preferences'}
            </Button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {(
              [
                {
                  key: 'inAppEnabled',
                  title: 'In-App Notifications',
                  desc: 'Show live notification history inside FinTrack',
                },
                {
                  key: 'emailDigestEnabled',
                  title: 'Email Summary Digest',
                  desc: 'Deliver critical alerts and monthly report notifications via email',
                },
                {
                  key: 'billReminders',
                  title: 'Upcoming Bill Reminders',
                  desc: 'Alert before recurring or vendor bill due dates',
                },
                {
                  key: 'invoiceDueReminders',
                  title: 'Invoice Due Reminders',
                  desc: 'Notify when customer invoices approach their payment deadline',
                },
                {
                  key: 'paymentReceivedAlerts',
                  title: 'Payment Received Notifications',
                  desc: 'Confirm inbound customer settlements and income credits',
                },
                {
                  key: 'overduePaymentAlerts',
                  title: 'Overdue Payment Notifications',
                  desc: 'Escalate past-due invoices and unpaid bills immediately',
                },
                {
                  key: 'budgetThresholdAlerts',
                  title: 'Budget Threshold Alerts',
                  desc: 'Trigger warnings at 80% and 100% of allocated budgets',
                },
                {
                  key: 'savingsGoalAlerts',
                  title: 'Savings Goal Notifications',
                  desc: 'Celebrate 50%, 75%, and 100% personal savings milestones',
                },
                {
                  key: 'aiAnomalyAlerts',
                  title: 'AI Anomaly Alerts',
                  desc: 'Highlight unusual transaction amounts or spending spikes',
                },
                {
                  key: 'monthlyReportAlerts',
                  title: 'Monthly Reports Available',
                  desc: 'Notify when monthly statements and export packs are ready',
                },
              ] as const
            ).map((pref) => (
              <div
                key={pref.key}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 p-3.5 dark:border-violet-400/15"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    {pref.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {pref.desc}
                  </p>
                </div>
                <Switch
                  checked={preferences[pref.key]}
                  onCheckedChange={(v) => handleTogglePreference(pref.key, v)}
                />
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
