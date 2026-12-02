import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileText,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { ApiClientError, financeApiClient } from '../../services/financeApiClient';
import {
  SystemApiError,
  systemApiClient,
  type AuditActionType,
  type SystemAuditLogEntry,
  type SystemSessionRecord,
  type SystemWorkspaceHeaders,
} from '../../services/systemApiClient';

const ACTION_LABELS: Record<AuditActionType, { label: string; tone: string }> = {
  AUTH_LOGIN_SUCCESS: {
    label: 'Login Success',
    tone: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  },
  AUTH_LOGIN_FAILED: {
    label: 'Failed Login',
    tone: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
  },
  AUTH_PASSWORD_CHANGED: {
    label: 'Password Changed',
    tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  },
  SESSION_REVOKED: {
    label: 'Session Revoked',
    tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  },
  WORKSPACE_CREATED: {
    label: 'Workspace Created',
    tone: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
  },
  MEMBER_INVITED: {
    label: 'Employee Invited',
    tone: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
  },
  MEMBER_ROLE_CHANGED: {
    label: 'Role Changed',
    tone: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
  },
  MEMBER_REMOVED: {
    label: 'Member Removed',
    tone: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
  },
  FINANCIAL_RECORD_MODIFIED: {
    label: 'Financial Record',
    tone: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300',
  },
  INVOICE_CREATED: {
    label: 'Invoice Created',
    tone: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
  },
  INVOICE_PAYMENT_RECORDED: {
    label: 'Invoice Payment',
    tone: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  },
  DOCUMENT_UPLOADED: {
    label: 'Document Uploaded',
    tone: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
  },
  DOCUMENT_CONFIRMED: {
    label: 'Receipt Confirmed',
    tone: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  },
  DOCUMENT_SIGNED_ACCESS: {
    label: 'Document Access',
    tone: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300',
  },
  DOCUMENT_ARCHIVED: {
    label: 'Document Archived',
    tone: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  },
  SETTINGS_UPDATED: {
    label: 'Settings Updated',
    tone: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
  },
  SUPPORT_TICKET_CREATED: {
    label: 'Support Request',
    tone: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300',
  },
};

export function SecurityAuditView() {
  const {
    activeWorkspaceType,
    activeBusiness,
    personalWorkspaceId,
    personalDataSource,
    revokeOtherSessions: revokeStoreOthers,
  } = useFinanceStore();

  const isBusiness = activeWorkspaceType === 'business';
  const workspaceKey = isBusiness
    ? `business:${activeBusiness.id}`
    : `personal:${personalWorkspaceId ?? 'default'}`;
  const workspaceName = isBusiness ? activeBusiness.name : 'Personal Finance';

  const ctx = useMemo<SystemWorkspaceHeaders>(
    () => ({
      scope: isBusiness ? 'business' : 'personal',
      workspaceKey,
      workspaceName,
      currency: isBusiness ? activeBusiness.currency ?? 'INR' : 'INR',
      actorRole: 'OWNER',
    }),
    [isBusiness, workspaceKey, workspaceName, activeBusiness.currency]
  );

  const [logs, setLogs] = useState<SystemAuditLogEntry[]>([]);
  const [sessions, setSessions] = useState<SystemSessionRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Change password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);

  const fetchAuditLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const data = await systemApiClient.listAuditLogs(ctx, {
        action: actionFilter !== 'ALL' ? actionFilter : undefined,
        search: searchQuery.trim() || undefined,
        limit: 120,
      });
      setLogs(data.logs);
    } catch (err) {
      toast.error(err instanceof SystemApiError ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoadingLogs(false);
    }
  }, [ctx, actionFilter, searchQuery]);

  const fetchSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const data = await systemApiClient.listSessions(ctx);
      setSessions(data.sessions);
    } catch (err) {
      toast.error(err instanceof SystemApiError ? err.message : 'Unable to load active sessions.');
    } finally {
      setLoadingSessions(false);
    }
  }, [ctx]);

  useEffect(() => {
    void fetchAuditLogs();
  }, [fetchAuditLogs]);

  useEffect(() => {
    void fetchSessions();
  }, [fetchSessions]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.error('Enter your current password.');
      return;
    }
    if (
      newPassword.length < 8 ||
      !/[A-Z]/.test(newPassword) ||
      !/[a-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword)
    ) {
      toast.error(
        'New password must be 8+ characters with uppercase, lowercase, and at least one number.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirmation do not match.');
      return;
    }

    setUpdatingPw(true);
    try {
      const res = await systemApiClient.changePassword(ctx, { currentPassword, newPassword });
      if (personalDataSource === 'mysql') {
        await financeApiClient
          .changePassword({ currentPassword, newPassword })
          .catch((err) => {
            if (
              err instanceof ApiClientError &&
              err.code !== 'DATABASE_NOT_CONFIGURED' &&
              err.status !== 401
            ) {
              throw err;
            }
          });
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      revokeStoreOthers();
      toast.success(
        `Password updated and ${res.revokedSessionsCount} other session(s) revoked.`
      );
      await Promise.all([fetchSessions(), fetchAuditLogs()]);
    } catch (err) {
      toast.error(
        err instanceof SystemApiError || err instanceof ApiClientError
          ? err.message
          : 'Unable to update password.'
      );
    } finally {
      setUpdatingPw(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      const res = await systemApiClient.revokeSession(ctx, sessionId);
      setSessions(res.sessions);
      toast.success('Device session revoked immediately.');
      await fetchAuditLogs();
    } catch (err) {
      toast.error(err instanceof SystemApiError ? err.message : 'Unable to revoke session.');
    }
  };

  const handleRevokeOtherSessions = async () => {
    try {
      const res = await systemApiClient.revokeOtherSessions(ctx);
      setSessions(res.sessions);
      revokeStoreOthers();
      toast.success(
        res.revokedCount > 0
          ? `Revoked ${res.revokedCount} other active session(s).`
          : 'No other active sessions to revoke.'
      );
      await fetchAuditLogs();
    } catch (err) {
      toast.error(
        err instanceof SystemApiError ? err.message : 'Unable to revoke other sessions.'
      );
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
              Security & Audit Logs
            </h1>
            <span className="rounded-lg bg-emerald-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-300">
              {workspaceName}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Workspace-isolated audit trail with automated sensitive-field redaction, password rotation, and live session revocation
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void Promise.all([fetchAuditLogs(), fetchSessions()])}
        >
          <RefreshCw className={`h-4 w-4 ${loadingLogs ? 'animate-spin' : ''}`} />
          Refresh Audit Feed
        </Button>
      </div>

      {/* Isolation & Redaction Banner */}
      <Card className="border-emerald-500/25 bg-emerald-500/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
              <Lock className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Strict Workspace Audit Partition: {workspaceName} ({workspaceKey})
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Personal Finance and every Business company maintain completely separate audit histories. Passwords, API keys, session tokens, and signed links are automatically redacted before storage.
              </p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-300">
            {logs.length} Event{logs.length === 1 ? '' : 's'} Logged
          </span>
        </div>
      </Card>

      {/* Password Rotation & Active Sessions */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-violet-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Change Password & Rotate Token
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Updating your password re-hashes credentials via Argon2id, writes a security audit event, and revokes all other sessions.
          </p>
          <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
            <Input
              type="password"
              placeholder="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
            <Input
              type="password"
              placeholder="New password (8+ chars, uppercase, lowercase, number)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <Input
              type="password"
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
            <Button type="submit" size="sm" disabled={updatingPw}>
              {updatingPw ? 'Updating Password...' : 'Update Password & Revoke Others'}
            </Button>
          </form>
        </Card>

        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Laptop className="h-4 w-4 text-cyan-500" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Active Device Sessions ({sessions.length})
              </h2>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleRevokeOtherSessions()}
              disabled={sessions.filter((s) => !s.isCurrent).length === 0}
            >
              <LogOut className="h-3.5 w-3.5" />
              Revoke All Others
            </Button>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Revoke unrecognized devices immediately. Every revocation is recorded in your audit trail.
          </p>

          <div className="mt-4 space-y-2.5">
            {loadingSessions ? (
              <p className="py-6 text-center text-xs text-slate-500">Loading active sessions...</p>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 px-3.5 py-2.5 dark:border-violet-400/15"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                        {s.deviceLabel}
                      </p>
                      {s.isCurrent && (
                        <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-500">
                          Current
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {s.location} · IP {s.ipAddress} · Active{' '}
                      {new Date(s.lastActiveAt).toLocaleTimeString()}
                    </p>
                  </div>
                  {!s.isCurrent && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleRevokeSession(s.id)}
                      className="shrink-0 border-rose-500/40 text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* Workspace Audit Log Feed */}
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 pb-4 dark:border-violet-400/15">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              Workspace Audit History — {workspaceName}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tracks logins, password changes, workspace creation, invitations, role changes, financial edits, invoices, and document access
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search actor, entity, summary..."
                className="h-9 w-56 pl-8 text-xs"
              />
            </div>

            <select
              aria-label="Filter audit action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
            >
              <option value="ALL">All Security & Finance Events</option>
              {(Object.keys(ACTION_LABELS) as AuditActionType[]).map((actionKey) => (
                <option key={actionKey} value={actionKey}>
                  {ACTION_LABELS[actionKey].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 divide-y divide-slate-100 dark:divide-white/10">
          {loadingLogs ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Loading isolated audit history for {workspaceName}...
            </div>
          ) : logs.length === 0 ? (
            <div className="py-10 text-center">
              <FileText className="mx-auto h-7 w-7 text-slate-400" />
              <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                No audit events match your filter
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Try clearing the search query or selecting All Security & Finance Events.
              </p>
            </div>
          ) : (
            logs.map((entry) => {
              const badge = ACTION_LABELS[entry.action] ?? {
                label: entry.action,
                tone: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
              };
              const metaEntries = Object.entries(entry.metadata ?? {}).slice(0, 4);
              return (
                <div
                  key={entry.id}
                  className="flex flex-col justify-between gap-2 py-3.5 md:flex-row md:items-start"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${badge.tone}`}
                      >
                        {entry.severity === 'critical' || entry.action === 'AUTH_LOGIN_FAILED' ? (
                          <ShieldAlert className="h-3 w-3" />
                        ) : (
                          <ShieldCheck className="h-3 w-3" />
                        )}
                        {badge.label}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {entry.entityType}
                        {entry.entityId ? ` #${entry.entityId}` : ''}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        · {entry.actorName} ({entry.actorRole})
                      </span>
                    </div>

                    <p className="text-xs font-medium text-slate-900 dark:text-white">
                      {entry.summary}
                    </p>

                    {metaEntries.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {metaEntries.map(([k, v]) => (
                          <span
                            key={k}
                            className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-white/5 dark:text-slate-300"
                          >
                            {k}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 text-left font-mono text-[11px] text-slate-400 md:text-right">
                    <p>{new Date(entry.createdAt).toLocaleString()}</p>
                    <p className="mt-0.5 text-[10px]">IP {entry.ipAddress}</p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>
    </div>
  );
}
