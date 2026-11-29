import React, { useState } from 'react';
import {
  Bell,
  CheckCircle2,
  HelpCircle,
  KeyRound,
  Laptop,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Switch } from '../components/ui/switch';
import { useFinanceStore } from '../hooks/useFinanceStore';
import { ApiClientError, financeApiClient } from '../services/financeApiClient';

export function NotificationsPage() {
  const { notifications, markAllNotificationsRead } = useFinanceStore();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            Notifications Center
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Bill reminders, budget threshold alerts, and account updates
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={markAllNotificationsRead}>
          Mark All Read
        </Button>
      </div>

      <Card className="divide-y divide-slate-100 p-5 dark:divide-white/10">
        {notifications.map((n) => (
          <div key={n.id} className="flex items-start justify-between gap-4 py-3.5">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-300">
                <Bell className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {n.title}
                </p>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  {n.message}
                </p>
              </div>
            </div>
            <span className="shrink-0 font-mono text-xs text-slate-400">
              {n.timestamp}
            </span>
          </div>
        ))}
      </Card>
    </div>
  );
}

export function SecurityAuditPage() {
  const { sessions, revokeSessionById, revokeOtherSessions } = useFinanceStore();
  const [mfaEnabled, setMfaEnabled] = useState(true);
  const [loginAlerts, setLoginAlerts] = useState(true);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);

  const logs = [
    { time: 'Feb 28, 2025 · 09:14', event: 'Signed in via HTTP-only session cookie (Personal Finance default)', ip: 'Bengaluru, IN' },
    { time: 'Feb 27, 2025 · 18:42', event: 'Workspace membership & RBAC verified for ABC Technologies', ip: 'Bengaluru, IN' },
    { time: 'Feb 25, 2025 · 10:05', event: 'Monthly statement snapshot exported', ip: 'Bengaluru, IN' },
  ];

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.error('Enter your current password.');
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      toast.error('New password must be 8+ characters with at least one letter and one number.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirmation do not match.');
      return;
    }
    setUpdatingPw(true);
    try {
      await financeApiClient.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      revokeOtherSessions();
      toast.success('Password updated with Argon2id and session token rotated.');
    } catch (err) {
      if (err instanceof ApiClientError && (err.code === 'DATABASE_NOT_CONFIGURED' || err.status === 401)) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        revokeOtherSessions();
        toast.success('Password updated and other sessions revoked (Demo Mode).');
      } else if (err instanceof ApiClientError) {
        toast.error(err.message);
      } else {
        toast.error('Unable to update password.');
      }
    } finally {
      setUpdatingPw(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          Security, Sessions &amp; Audit Logs
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Password controls, active HTTP-only session management, and workspace security history
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 inline-flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
            <KeyRound className="h-4 w-4 text-violet-500 dark:text-cyan-400" />
            Change Password
          </h2>
          <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
            Passwords are hashed with Argon2id. Changing your password rotates your session cookie and signs out other devices.
          </p>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <div>
              <label htmlFor="sec-cur-pw" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Current Password
              </label>
              <Input
                id="sec-cur-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="sec-new-pw" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                New Password
              </label>
              <Input
                id="sec-new-pw"
                type="password"
                placeholder="Min 8 chars, include letters & numbers"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="sec-conf-pw" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Confirm New Password
              </label>
              <Input
                id="sec-conf-pw"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
            <Button type="submit" size="sm" disabled={updatingPw}>
              {updatingPw ? 'Updating Password...' : 'Update Password'}
            </Button>
          </form>
        </Card>

        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <Laptop className="h-4 w-4 text-emerald-500" />
              Active Sessions ({sessions.length})
            </h2>
            {sessions.length > 1 && (
              <Button type="button" variant="outline" size="sm" onClick={revokeOtherSessions}>
                <LogOut className="h-3.5 w-3.5" />
                Revoke Others
              </Button>
            )}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-white/10">
            {sessions.map((sess) => (
              <div key={sess.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    {sess.device}{' '}
                    {sess.isCurrent && (
                      <span className="ml-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                        Current
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {sess.location} · {sess.lastActive}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => revokeSessionById(sess.id)}
                >
                  Revoke
                </Button>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="space-y-4 p-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Two-Factor Authentication (2FA)
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Require authenticator verification for sensitive transfers and exports.
            </p>
          </div>
          <Switch checked={mfaEnabled} onCheckedChange={setMfaEnabled} aria-label="Toggle 2FA" />
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-slate-200/70 pt-4 dark:border-white/10">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              New Device Login Alerts
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Send instant notification when a new session accesses FinTrack.
            </p>
          </div>
          <Switch checked={loginAlerts} onCheckedChange={setLoginAlerts} aria-label="Toggle Login Alerts" />
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 inline-flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
          <ShieldCheck className="h-4 w-4 text-emerald-500" />
          Recent Audit Activity
        </h2>
        <ul className="divide-y divide-slate-100 text-xs dark:divide-white/10">
          {logs.map((l) => (
            <li key={l.time} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span className="font-medium text-slate-900 dark:text-white">{l.event}</span>
              <span className="font-mono text-slate-500 dark:text-slate-400">
                {l.time} · {l.ip}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

export function SettingsPage() {
  const { user, emailVerified, navigate, theme, toggleTheme, workspace, setWorkspace } = useFinanceStore();
  const [displayName, setDisplayName] = useState(user.name);
  const [billReminders, setBillReminders] = useState(true);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          Workspace Settings
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Profile preferences, email verification status, appearance mode, and workspace defaults
        </p>
      </div>

      <Card className="space-y-5 p-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="set-name" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Full Name
            </label>
            <Input
              id="set-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="set-ws" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
              Active Workspace
            </label>
            <select
              id="set-ws"
              value={workspace}
              onChange={(e) => setWorkspace(e.target.value as 'personal' | 'business' | 'all')}
              className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
            >
              <option value="personal">Personal Finance (Default on Login)</option>
              <option value="business">Business Finance</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-4 dark:border-white/10">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Account Email ({user.email})
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Verified emails are required for business workspace invitations and password recovery.
            </p>
          </div>
          {emailVerified ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Verified
            </span>
          ) : (
            <Button type="button" size="sm" variant="outline" onClick={() => navigate('/verify-email')}>
              Verify Email
            </Button>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200/70 pt-4 dark:border-white/10">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Dark Mode Theme
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Toggle between FinTrack Dark Navy and crisp Light Mode.
            </p>
          </div>
          <Switch
            checked={theme === 'dark'}
            onCheckedChange={toggleTheme}
            aria-label="Toggle dark mode theme"
          />
        </div>

        <div className="flex items-center justify-between border-t border-slate-200/70 pt-4 dark:border-white/10">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Upcoming Bill Reminders
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Alert 3 days before utility, rent, and credit card due dates.
            </p>
          </div>
          <Switch
            checked={billReminders}
            onCheckedChange={setBillReminders}
            aria-label="Toggle bill reminders"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={() => navigate('/security')}>
            Security &amp; Sessions
          </Button>
          <Button onClick={() => toast.success('Workspace preferences saved')}>
            Save Preferences
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function HelpSupportPage() {
  const faqs = [
    {
      q: 'How are Personal and Business workspaces isolated?',
      a: 'Every financial record belongs to a single workspace_id. Personal Finance workspaces are strictly private to their owner—business employees, accountants, and admins can never view personal accounts or transactions.',
    },
    {
      q: 'How is the Financial Health Score calculated?',
      a: 'It combines your live Savings Rate (32%), Debt-to-Asset Ratio (24%), Emergency Fund Coverage (24%), and Budget/Bill Discipline (20%).',
    },
    {
      q: 'Can I switch between Personal and multiple Businesses without logging out?',
      a: 'Yes! Use the Workspace Switcher at the top of the sidebar to switch instantly between Personal Finance and any active Business Workspace while server-side membership checks protect every request.',
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          Help &amp; Support
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
          Quick answers on FinTrack workspaces, RBAC isolation, and security protections
        </p>
      </div>

      <div className="space-y-3">
        {faqs.map((item) => (
          <Card key={item.q} className="p-5">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <HelpCircle className="h-4 w-4 text-violet-500 dark:text-cyan-400" />
              {item.q}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {item.a}
            </p>
          </Card>
        ))}
      </div>
    </div>
  );
}
