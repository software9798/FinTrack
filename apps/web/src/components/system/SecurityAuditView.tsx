import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  FileText,
  HelpCircle,
  History,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  Monitor,
  Pencil,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import {
  ApiClientError,
  financeApiClient,
  type AuthSecurityAuditEvent,
  type AuthSessionSummary,
  type AuthWorkspaceAuditLog,
} from '../../services/financeApiClient';
import {
  SystemApiError,
  systemApiClient,
  type SystemAuditLogEntry,
  type SystemWorkspaceHeaders,
} from '../../services/systemApiClient';

const ACTION_LABELS: Record<string, { label: string; tone: string }> = {
  LOGIN_SUCCESS: {
    label: 'Login Success',
    tone: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  },
  AUTH_LOGIN_SUCCESS: {
    label: 'Login Success',
    tone: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  },
  AUTH_LOGIN: {
    label: 'Login Success',
    tone: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  },
  AUTH_REGISTER: {
    label: 'Account Created',
    tone: 'bg-violet-500/15 text-violet-600 dark:text-violet-300',
  },
  LOGIN_FAILED: {
    label: 'Failed Login',
    tone: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
  },
  AUTH_LOGIN_FAILED: {
    label: 'Failed Login',
    tone: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
  },
  LOGOUT: {
    label: 'Signed Out',
    tone: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  },
  AUTH_LOGOUT: {
    label: 'Signed Out',
    tone: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  },
  PASSWORD_CHANGED: {
    label: 'Password Changed',
    tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  },
  AUTH_PASSWORD_CHANGED: {
    label: 'Password Changed',
    tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  },
  AUTH_PASSWORD_RESET_REQUESTED: {
    label: 'Reset Requested',
    tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  },
  AUTH_PASSWORD_RESET_COMPLETED: {
    label: 'Password Reset',
    tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  },
  AUTH_EMAIL_VERIFIED: {
    label: 'Email Verified',
    tone: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  },
  SESSION_REVOKED: {
    label: 'Session Revoked',
    tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  },
  AUTH_SESSION_REVOKED: {
    label: 'Session Revoked',
    tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  },
  ALL_OTHER_SESSIONS_REVOKED: {
    label: 'Revoked Others',
    tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  },
  DEVICE_RENAMED: {
    label: 'Device Renamed',
    tone: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
  },
  SESSION_EXPIRED: {
    label: 'Session Expired',
    tone: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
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

const REVOCATION_LABELS: Record<string, string> = {
  LOGOUT: 'Signed out',
  USER_REVOKED: 'Revoked remotely',
  REVOKE_ALL_OTHERS: 'Signed out from another device',
  PASSWORD_CHANGED: 'Password changed',
  PASSWORD_ROTATED: 'Rotated on password change',
  PASSWORD_RESET: 'Password reset',
  SESSION_ROTATED: 'Replaced by new sign-in',
  EXPIRED: 'Session expired',
};

const SECURITY_FILTER_OPTIONS = [
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'LOGOUT',
  'PASSWORD_CHANGED',
  'SESSION_REVOKED',
  'ALL_OTHER_SESSIONS_REVOKED',
  'DEVICE_RENAMED',
  'SESSION_EXPIRED',
];

const WORKSPACE_FILTER_OPTIONS = [
  'WORKSPACE_CREATED',
  'MEMBER_INVITED',
  'MEMBER_ROLE_CHANGED',
  'MEMBER_REMOVED',
  'FINANCIAL_RECORD_MODIFIED',
  'INVOICE_CREATED',
  'INVOICE_PAYMENT_RECORDED',
  'DOCUMENT_UPLOADED',
  'DOCUMENT_CONFIRMED',
  'DOCUMENT_SIGNED_ACCESS',
  'DOCUMENT_ARCHIVED',
  'SETTINGS_UPDATED',
  'SUPPORT_TICKET_CREATED',
];

function DeviceIcon({ type }: { type?: AuthSessionSummary['deviceType'] }) {
  switch (type) {
    case 'mobile':
      return <Smartphone className="h-4 w-4" />;
    case 'tablet':
      return <Tablet className="h-4 w-4" />;
    case 'desktop':
      return <Monitor className="h-4 w-4" />;
    default:
      return <HelpCircle className="h-4 w-4" />;
  }
}

function formatOsBrowser(s: AuthSessionSummary): string {
  const browser = s.browserName
    ? `${s.browserName}${s.browserVersion ? ` ${s.browserVersion}` : ''}`
    : 'Unknown browser';
  const os = s.osName
    ? `${s.osName}${s.osVersion ? ` ${s.osVersion}` : ''}`
    : 'Unknown OS';
  const hardware =
    s.deviceVendor && s.deviceModel
      ? `${s.deviceVendor} ${s.deviceModel}`
      : s.deviceModel || null;
  return hardware ? `${browser} · ${os} · ${hardware}` : `${browser} · ${os}`;
}

function formatRelativeTime(iso: string, serverLabel?: string): string {
  if (serverLabel) return serverLabel;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Activity unavailable';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 120) return 'Active now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Last active ${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Last active ${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;
  return new Date(ts).toLocaleString();
}

export function SecurityAuditView() {
  const {
    activeWorkspaceType,
    activeBusiness,
    personalWorkspaceId,
    personalDataSource,
    revokeOtherSessions: revokeStoreOthers,
  } = useFinanceStore();

  const isDbAuth = personalDataSource === 'mysql';
  const isBusiness = activeWorkspaceType === 'business';
  const activeWorkspaceId = isBusiness ? activeBusiness.id : personalWorkspaceId;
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

  // Active sessions & login history (real user_sessions only — zero fabricated devices)
  const [sessions, setSessions] = useState<AuthSessionSummary[]>([]);
  const [loginHistory, setLoginHistory] = useState<AuthSessionSummary[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);

  // Inline rename device state
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [savingName, setSavingName] = useState(false);

  // Audit tabs: account-level security events strictly separated from workspace financial audit logs
  const [activeTab, setActiveTab] = useState<'security' | 'workspace' | 'history'>('security');
  const [securityEvents, setSecurityEvents] = useState<AuthSecurityAuditEvent[]>([]);
  const [workspaceDbLogs, setWorkspaceDbLogs] = useState<AuthWorkspaceAuditLog[]>([]);
  const [previewLogs, setPreviewLogs] = useState<SystemAuditLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Change password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);

  const fetchSessionsAndHistory = useCallback(async () => {
    setLoadingSessions(true);
    setSessionsError(null);
    if (!isDbAuth) {
      // Preview mode without live database: never fabricate device sessions
      setSessions([]);
      setLoginHistory([]);
      setLoadingSessions(false);
      return;
    }

    try {
      const [activeRes, historyRes] = await Promise.all([
        financeApiClient.listSessions(),
        financeApiClient.listLoginHistory(40),
      ]);
      setSessions(activeRes.data ?? []);
      setLoginHistory(historyRes.data ?? []);
    } catch (err) {
      const message =
        err instanceof ApiClientError ? err.message : 'Unable to load active device sessions.';
      setSessionsError(message);
    } finally {
      setLoadingSessions(false);
    }
  }, [isDbAuth]);

  const fetchAuditFeed = useCallback(async () => {
    setLoadingLogs(true);
    setLogsError(null);
    try {
      if (isDbAuth) {
        const filters = {
          action: actionFilter !== 'ALL' ? actionFilter : undefined,
          search: searchQuery.trim() || undefined,
          limit: 120,
        };
        const [secRes, wsRes] = await Promise.all([
          financeApiClient.listSecurityEvents(filters),
          activeWorkspaceId && /^\d+$/.test(String(activeWorkspaceId))
            ? financeApiClient.listWorkspaceAuditLogs(String(activeWorkspaceId), filters)
            : Promise.resolve(null),
        ]);
        setSecurityEvents(secRes.data ?? []);
        setWorkspaceDbLogs(wsRes?.data?.logs ?? []);
        setPreviewLogs([]);
      } else {
        const data = await systemApiClient.listAuditLogs(ctx, {
          action: actionFilter !== 'ALL' ? actionFilter : undefined,
          search: searchQuery.trim() || undefined,
          limit: 120,
        });
        setPreviewLogs(data.logs);
        setSecurityEvents([]);
        setWorkspaceDbLogs([]);
      }
    } catch (err) {
      const message =
        err instanceof ApiClientError || err instanceof SystemApiError
          ? err.message
          : 'Unable to load audit events.';
      setLogsError(message);
    } finally {
      setLoadingLogs(false);
    }
  }, [isDbAuth, ctx, activeWorkspaceId, actionFilter, searchQuery]);

  useEffect(() => {
    void fetchSessionsAndHistory();
  }, [fetchSessionsAndHistory]);

  useEffect(() => {
    void fetchAuditFeed();
  }, [fetchAuditFeed]);

  // Reset action filter when switching tabs so filters stay accurate
  useEffect(() => {
    setActionFilter('ALL');
  }, [activeTab]);

  const handleRefreshAll = async () => {
    await Promise.all([fetchSessionsAndHistory(), fetchAuditFeed()]);
  };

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
      if (isDbAuth) {
        const res = await financeApiClient.changePassword({ currentPassword, newPassword });
        const count = res.data?.revokedSessionsCount ?? 0;
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        revokeStoreOthers();
        toast.success(
          `Password updated and ${count} other active session${count === 1 ? '' : 's'} revoked.`
        );
      } else {
        const res = await systemApiClient.changePassword(ctx, { currentPassword, newPassword });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        revokeStoreOthers();
        toast.success(
          `Password updated in workspace preview (${res.revokedSessionsCount} other session(s) revoked).`
        );
      }
      await handleRefreshAll();
    } catch (err) {
      toast.error(
        err instanceof ApiClientError || err instanceof SystemApiError
          ? err.message
          : 'Unable to update password.'
      );
    } finally {
      setUpdatingPw(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setRevokingId(sessionId);
    try {
      await financeApiClient.revokeSession(sessionId);
      toast.success('Device session revoked. It will be signed out on its next request.');
      await handleRefreshAll();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to revoke session.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setRevokingOthers(true);
    try {
      const res = await financeApiClient.revokeOtherSessions();
      const count = res.data?.revokedCount ?? 0;
      revokeStoreOthers();
      toast.success(
        count > 0
          ? `Revoked ${count} other active session${count === 1 ? '' : 's'}. Your current session remains active.`
          : 'No other active sessions to revoke.'
      );
      await handleRefreshAll();
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : 'Unable to revoke other sessions.'
      );
    } finally {
      setRevokingOthers(false);
    }
  };

  const startRename = (s: AuthSessionSummary) => {
    setEditingSessionId(s.id);
    setEditingName(s.deviceName ?? '');
  };

  const cancelRename = () => {
    setEditingSessionId(null);
    setEditingName('');
  };

  const saveRename = async (sessionId: string) => {
    setSavingName(true);
    try {
      const trimmed = editingName.trim();
      await financeApiClient.renameSession(sessionId, trimmed ? trimmed : null);
      toast.success(trimmed ? 'Device nickname updated.' : 'Device nickname reset to detected name.');
      cancelRename();
      await handleRefreshAll();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to rename device.');
    } finally {
      setSavingName(false);
    }
  };

  const otherActiveCount = sessions.filter((s) => !s.isCurrent).length;
  const displayedFilterKeys =
    activeTab === 'security' ? SECURITY_FILTER_OPTIONS : WORKSPACE_FILTER_OPTIONS;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
              Security & Audit Logs
            </h1>
            <span className="rounded-lg bg-emerald-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-300">
              {workspaceName}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Real server-verified device sessions, password rotation, account security events, and workspace-isolated financial audit logs
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void handleRefreshAll()}
          disabled={loadingLogs || loadingSessions}
        >
          <RefreshCw className={`h-4 w-4 ${loadingLogs || loadingSessions ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* Isolation & Privacy Notice */}
      <Card className="border-emerald-500/25 bg-emerald-500/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4 sm:flex-nowrap">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
              <Lock className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Privacy-Safe Session Tracking & Workspace Audit Separation
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Active devices and security events belong to your account across all workspaces, while financial audit logs stay strictly isolated to{' '}
                <span className="font-semibold">{workspaceName}</span>. IP addresses are masked and locations (when enabled) are approximate IP-based estimates only — passwords, tokens, and signed links are always redacted.
              </p>
            </div>
          </div>
          <span className="shrink-0 whitespace-nowrap font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-300">
            {isDbAuth
              ? `${sessions.length} Active Session${sessions.length === 1 ? '' : 's'}`
              : 'Preview Mode'}
          </span>
        </div>
      </Card>

      {/* Password Rotation & Active Device Sessions */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-violet-500" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Change Password & Rotate Session
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Updating your password re-hashes credentials with Argon2id, rotates your current session cookie, revokes all other devices, and logs a redacted security event.
          </p>
          <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
            <Input
              type="password"
              placeholder="Current password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
            <Input
              type="password"
              placeholder="New password (8+ chars, uppercase, lowercase, number)"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <Input
              type="password"
              placeholder="Confirm new password"
              autoComplete="new-password"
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
              <Monitor className="h-4 w-4 text-cyan-500" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Active Device Sessions {isDbAuth ? `(${sessions.length})` : ''}
              </h2>
            </div>
            {isDbAuth && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void handleRevokeOtherSessions()}
                disabled={otherActiveCount === 0 || revokingOthers}
              >
                <LogOut className="h-3.5 w-3.5" />
                {revokingOthers ? 'Revoking...' : 'Revoke All Others'}
              </Button>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Displays only verified authenticated sessions stored in the database for your account. Rename devices or sign out unrecognized ones remotely.
          </p>

          <div className="mt-4 space-y-2.5">
            {loadingSessions ? (
              <div className="space-y-2.5 py-2">
                {[0, 1].map((i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-xl border border-slate-200/70 bg-slate-100/70 dark:border-white/10 dark:bg-white/5"
                  />
                ))}
              </div>
            ) : !isDbAuth ? (
              <div className="rounded-xl border border-dashed border-slate-300/80 px-4 py-6 text-center dark:border-violet-400/20">
                <ShieldCheck className="mx-auto h-6 w-6 text-slate-400" />
                <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-white">
                  No live database session active
                </p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Simulated placeholder devices have been removed. Sign in against the connected production or MySQL/TiDB backend to view and remotely revoke real devices.
                </p>
              </div>
            ) : sessionsError ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-4 py-5 text-center">
                <ShieldAlert className="mx-auto h-5 w-5 text-rose-500" />
                <p className="mt-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  {sessionsError}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => void fetchSessionsAndHistory()}
                >
                  Retry
                </Button>
              </div>
            ) : sessions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300/80 px-4 py-6 text-center dark:border-white/15">
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  No active sessions found
                </p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Sign in again to register this browser session.
                </p>
              </div>
            ) : (
              sessions.map((s) => {
                const isEditing = editingSessionId === s.id;
                return (
                  <div
                    key={s.id}
                    data-testid="active-session-card"
                    className={`rounded-xl border px-3.5 py-3 transition-colors ${
                      s.isCurrent
                        ? 'border-emerald-500/40 bg-emerald-500/5'
                        : 'border-slate-200/80 dark:border-violet-400/15'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                            s.isCurrent
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300'
                          }`}
                        >
                          <DeviceIcon type={s.deviceType} />
                        </span>
                        <div className="min-w-0">
                          {isEditing ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Input
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                placeholder="e.g., Home Laptop (leave blank to reset)"
                                maxLength={120}
                                className="h-8 w-52 text-xs"
                                autoFocus
                              />
                              <Button
                                size="sm"
                                className="h-8 px-2"
                                disabled={savingName}
                                onClick={() => void saveRename(s.id)}
                                aria-label="Save device nickname"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 px-2"
                                onClick={cancelRename}
                                aria-label="Cancel rename"
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                                {s.deviceLabel}
                              </p>
                              {s.isCurrent && (
                                <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-300">
                                  Current Device
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => startRename(s)}
                                className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                                title="Rename device"
                              >
                                <Pencil className="h-2.5 w-2.5" />
                                Rename
                              </button>
                            </div>
                          )}

                          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                            {formatOsBrowser(s)}
                          </p>

                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3" />
                              {s.approxLocation || 'Location unavailable'}
                            </span>
                            <span>IP {s.ipAddress || 'IP unavailable'}</span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              {formatRelativeTime(s.lastActiveAt, s.lastActiveLabel)}
                            </span>
                          </div>
                          <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                            Signed in {new Date(s.createdAt).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      {!s.isCurrent && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={revokingId === s.id}
                          onClick={() => void handleRevokeSession(s.id)}
                          className="shrink-0 border-rose-500/40 text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
                        >
                          {revokingId === s.id ? 'Revoking...' : 'Revoke'}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>
      </div>

      {/* Separated Security Events, Workspace Financial Audit Logs & Login History */}
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 pb-4 dark:border-violet-400/15">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('security')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'security'
                  ? 'bg-violet-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Account Security Events
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('workspace')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'workspace'
                  ? 'bg-violet-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              {workspaceName} Financial Audit
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'history'
                  ? 'bg-violet-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Login History
            </button>
          </div>

          {activeTab !== 'history' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search events..."
                  className="h-9 w-48 pl-8 text-xs"
                />
              </div>

              <select
                aria-label="Filter audit action"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              >
                <option value="ALL">
                  {activeTab === 'security' ? 'All Security Events' : 'All Workspace Events'}
                </option>
                {displayedFilterKeys.map((key) => (
                  <option key={key} value={key}>
                    {ACTION_LABELS[key]?.label ?? key}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Tab Body */}
        {activeTab === 'history' ? (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-white/10">
            {loadingSessions ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Loading login history...
              </div>
            ) : !isDbAuth ? (
              <div className="py-10 text-center">
                <History className="mx-auto h-7 w-7 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                  Login history requires an active database session
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  No simulated login history records are shown in preview mode.
                </p>
              </div>
            ) : loginHistory.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No sign-in history recorded yet.
              </div>
            ) : (
              loginHistory.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-2 py-3.5 md:flex-row md:items-center"
                >
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300">
                      <DeviceIcon type={item.deviceType} />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          {item.deviceLabel}
                        </p>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                            item.status === 'active'
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                              : item.status === 'revoked'
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                                : 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {item.isCurrent
                            ? 'Current Active'
                            : item.status === 'active'
                              ? 'Active'
                              : item.status === 'revoked'
                                ? REVOCATION_LABELS[item.revocationReason ?? ''] ?? 'Revoked'
                                : 'Expired'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {formatOsBrowser(item)} · {item.approxLocation || 'Location unavailable'} · IP{' '}
                        {item.ipAddress || 'IP unavailable'}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 font-mono text-[10px] text-slate-400 md:text-right">
                    <p>Signed in {new Date(item.createdAt).toLocaleString()}</p>
                    <p className="mt-0.5">
                      {item.revokedAt
                        ? `Ended ${new Date(item.revokedAt).toLocaleString()}`
                        : formatRelativeTime(item.lastActiveAt, item.lastActiveLabel)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-100 dark:divide-white/10">
            {loadingLogs ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Loading {activeTab === 'security' ? 'account security events' : `audit logs for ${workspaceName}`}...
              </div>
            ) : logsError ? (
              <div className="py-8 text-center">
                <ShieldAlert className="mx-auto h-6 w-6 text-rose-500" />
                <p className="mt-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                  {logsError}
                </p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => void fetchAuditFeed()}>
                  Retry
                </Button>
              </div>
            ) : isDbAuth && activeTab === 'security' ? (
              securityEvents.length === 0 ? (
                <div className="py-10 text-center">
                  <ShieldCheck className="mx-auto h-7 w-7 text-slate-400" />
                  <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                    No account security events match your filter
                  </p>
                </div>
              ) : (
                securityEvents.map((entry) => {
                  const badge = ACTION_LABELS[entry.action] ?? {
                    label: entry.action,
                    tone: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
                  };
                  const metaEntries = Object.entries(entry.after ?? {}).slice(0, 5);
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
                            {entry.action.includes('FAILED') ? (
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
                        </div>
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
              )
            ) : isDbAuth && activeTab === 'workspace' ? (
              workspaceDbLogs.length === 0 ? (
                <div className="py-10 text-center">
                  <FileText className="mx-auto h-7 w-7 text-slate-400" />
                  <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                    No workspace audit events recorded yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Financial edits, invoices, document uploads, and member changes in {workspaceName} appear here.
                  </p>
                </div>
              ) : (
                workspaceDbLogs.map((entry) => {
                  const badge = ACTION_LABELS[entry.action] ?? {
                    label: entry.action,
                    tone: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
                  };
                  const metaEntries = Object.entries(entry.after ?? {}).slice(0, 4);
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
                            <ShieldCheck className="h-3 w-3" />
                            {badge.label}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {entry.entityType}
                            {entry.entityId ? ` #${entry.entityId}` : ''}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            · {entry.actorName}
                          </span>
                        </div>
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
              )
            ) : previewLogs.length === 0 ? (
              <div className="py-10 text-center">
                <FileText className="mx-auto h-7 w-7 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                  No audit events recorded yet
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Simulated seed logs have been removed. Real events appear here as you make changes.
                </p>
              </div>
            ) : (
              previewLogs.map((entry) => {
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
                          {entry.severity === 'critical' || entry.action.includes('FAILED') ? (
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
        )}
      </Card>
    </div>
  );
}
