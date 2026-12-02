import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Download,
  Globe,
  KeyRound,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { ConfirmDialog } from '../ui/confirm-dialog';
import { Input } from '../ui/input';
import { Switch } from '../ui/switch';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import { ApiClientError, financeApiClient } from '../../services/financeApiClient';
import {
  SystemApiError,
  systemApiClient,
  type NotificationPreferences,
  type PersonalSettingsPayload,
  type SystemWorkspaceHeaders,
} from '../../services/systemApiClient';

const CURRENCIES: Array<{ code: 'INR' | 'USD' | 'EUR' | 'GBP'; label: string }> = [
  { code: 'INR', label: 'INR (₹) — Indian Rupee' },
  { code: 'USD', label: 'USD ($) — US Dollar' },
  { code: 'EUR', label: 'EUR (€) — Euro' },
  { code: 'GBP', label: 'GBP (£) — British Pound' },
];

const TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'Asia/Dubai',
  'Australia/Sydney',
];

const DEFAULT_NOTIF_PREFS: NotificationPreferences = {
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

export function PersonalSettingsView() {
  const {
    theme,
    toggleTheme,
    user,
    emailVerified,
    personalWorkspaceId,
    personalDataSource,
    accounts,
    transactions,
    budgets,
    goals,
    bills,
    navigate,
    signOutDemo,
    revokeOtherSessions,
  } = useFinanceStore();

  const ctx = useMemo<SystemWorkspaceHeaders>(
    () => ({
      scope: 'personal',
      workspaceKey: `personal:${personalWorkspaceId ?? 'default'}`,
      workspaceName: 'Personal Finance',
      currency: 'INR',
      actorRole: 'OWNER',
    }),
    [personalWorkspaceId]
  );

  const [fullName, setFullName] = useState(user.name);
  const [phone, setPhone] = useState('+91 98765 43210');
  const [defaultCurrency, setDefaultCurrency] = useState<'INR' | 'USD' | 'EUR' | 'GBP'>('INR');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [security, setSecurity] = useState<PersonalSettingsPayload['security']>({
    twoFactorEnabled: true,
    loginAlertsEnabled: true,
    sessionTimeoutMinutes: 60,
    revokeOnPasswordChange: true,
  });
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIF_PREFS);
  const [passwordChangedAt, setPasswordChangedAt] = useState<string>('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  // Account management dialog
  const [deactivateOpen, setDeactivateOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    systemApiClient
      .getPersonalSettings(ctx)
      .then(({ settings, passwordChangedAt: pwAt }) => {
        if (cancelled) return;
        setFullName(settings.fullName || user.name);
        setPhone(settings.phone || '');
        setDefaultCurrency(settings.defaultCurrency || 'INR');
        setTimezone(settings.timezone || 'Asia/Kolkata');
        setSecurity(settings.security);
        setNotifPrefs(settings.notificationPreferences ?? DEFAULT_NOTIF_PREFS);
        setPasswordChangedAt(pwAt);
      })
      .catch(() => {
        // Keep defaults on initial load fallback
      });
    return () => {
      cancelled = true;
    };
  }, [ctx, user.name]);

  const handleSaveProfileAndPreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      toast.error('Full name must be at least 2 characters.');
      return;
    }
    setSavingProfile(true);
    try {
      await systemApiClient.updatePersonalSettings(ctx, {
        fullName: fullName.trim(),
        phone: phone.trim(),
        defaultCurrency,
        timezone,
        theme,
        security,
        notificationPreferences: notifPrefs,
      });

      // Also synchronize with authenticated MySQL Prisma endpoint when database session is active
      if (personalDataSource === 'mysql') {
        await financeApiClient
          .updateProfile({
            fullName: fullName.trim(),
            phone: phone.trim() || undefined,
            timezone,
            preferredCurrency: defaultCurrency,
          })
          .catch(() => undefined);
      }

      toast.success('Personal settings saved and synchronized.');
    } catch (err) {
      toast.error(err instanceof SystemApiError ? err.message : 'Unable to save personal settings.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleThemeSwitch = async () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    toggleTheme();
    try {
      await systemApiClient.updatePersonalSettings(ctx, { theme: nextTheme });
    } catch {
      // Non-blocking theme persistence
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.error('Please enter your current password.');
      return;
    }
    if (
      newPassword.length < 8 ||
      !/[A-Z]/.test(newPassword) ||
      !/[a-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword)
    ) {
      toast.error(
        'New password must be at least 8 characters and include uppercase, lowercase, and a number.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirmation do not match.');
      return;
    }

    setChangingPassword(true);
    try {
      const res = await systemApiClient.changePassword(ctx, {
        currentPassword,
        newPassword,
      });

      // Also sync to Prisma Argon2id endpoint when authenticated MySQL session is active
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
      setPasswordChangedAt(res.passwordChangedAt);
      revokeOtherSessions();
      toast.success(
        `Password updated securely. Revoked ${res.revokedSessionsCount} other active session(s).`
      );
    } catch (err) {
      toast.error(
        err instanceof SystemApiError || err instanceof ApiClientError
          ? err.message
          : 'Unable to update password.'
      );
    } finally {
      setChangingPassword(false);
    }
  };

  const handleExportPersonalData = () => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      workspace: 'Personal Finance',
      profile: {
        fullName,
        email: user.email,
        phone,
        defaultCurrency,
        timezone,
      },
      summary: {
        accountsCount: accounts.length,
        transactionsCount: transactions.length,
        budgetsCount: budgets.length,
        goalsCount: goals.length,
        billsCount: bills.length,
      },
      accounts,
      budgets,
      goals,
      bills,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fintrack-personal-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success('Personal workspace summary exported as JSON.');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            Personal Settings
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Profile details, default currency, timezone, theme, password security, notifications, and account management
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => navigate('/security')}>
          <ShieldCheck className="h-4 w-4" />
          Security & Audit Logs
        </Button>
      </div>

      <form onSubmit={handleSaveProfileAndPreferences} className="space-y-5">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Profile & Regional */}
          <Card className="p-5 lg:col-span-7">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <User className="h-4 w-4 text-violet-500" />
              Profile & Regional Defaults
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Applied strictly to your Personal Finance workspace and account identity.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="ps-fullname"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Full Name
                </label>
                <Input
                  id="ps-fullname"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="ps-email"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Email Address
                  </label>
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-500">
                    <CheckCircle2 className="h-3 w-3" />
                    {emailVerified ? 'Verified' : 'Pending'}
                  </span>
                </div>
                <Input id="ps-email" value={user.email} disabled className="opacity-85" />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="ps-phone"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Phone Number
                </label>
                <Input
                  id="ps-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="ps-currency"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Default Currency
                </label>
                <select
                  id="ps-currency"
                  value={defaultCurrency}
                  onChange={(e) =>
                    setDefaultCurrency(e.target.value as 'INR' | 'USD' | 'EUR' | 'GBP')
                  }
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="ps-timezone"
                  className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  <Globe className="h-3.5 w-3.5" />
                  Timezone
                </label>
                <select
                  id="ps-timezone"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between rounded-xl border border-slate-200/80 p-3.5 dark:border-violet-400/15">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 text-violet-600 dark:text-cyan-300">
                  {theme === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                </span>
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Theme Preference ({theme === 'dark' ? 'Dark Mode' : 'Light Mode'})
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    High-contrast fintech dark canvas or daylight mode
                  </p>
                </div>
              </div>
              <Switch checked={theme === 'dark'} onCheckedChange={() => void handleThemeSwitch()} />
            </div>
          </Card>

          {/* Security & Notification Quick Controls */}
          <div className="space-y-5 lg:col-span-5">
            <Card className="p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                Security Settings
              </h2>
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      Two-Factor Verification
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Require extra verification on unfamiliar devices
                    </p>
                  </div>
                  <Switch
                    checked={security.twoFactorEnabled}
                    onCheckedChange={(v) => setSecurity((s) => ({ ...s, twoFactorEnabled: v }))}
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      Login Security Alerts
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Record and alert on every sign-in attempt
                    </p>
                  </div>
                  <Switch
                    checked={security.loginAlertsEnabled}
                    onCheckedChange={(v) => setSecurity((s) => ({ ...s, loginAlertsEnabled: v }))}
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      Auto-Revoke Sessions on Password Change
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Invalidate all other browser & mobile tokens automatically
                    </p>
                  </div>
                  <Switch
                    checked={security.revokeOnPasswordChange}
                    onCheckedChange={(v) =>
                      setSecurity((s) => ({ ...s, revokeOnPasswordChange: v }))
                    }
                  />
                </div>

                <div className="space-y-1.5 pt-1">
                  <label
                    htmlFor="ps-timeout"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Idle Session Timeout (Minutes)
                  </label>
                  <select
                    id="ps-timeout"
                    value={security.sessionTimeoutMinutes}
                    onChange={(e) =>
                      setSecurity((s) => ({ ...s, sessionTimeoutMinutes: Number(e.target.value) }))
                    }
                    className="flex h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                  >
                    <option value={15}>15 minutes (Strict)</option>
                    <option value={30}>30 minutes</option>
                    <option value={60}>60 minutes (Recommended)</option>
                    <option value={240}>4 hours</option>
                  </select>
                </div>
              </div>
            </Card>

            <Card className="p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <Bell className="h-4 w-4 text-violet-500" />
                  Notification Preferences
                </h2>
                <button
                  type="button"
                  onClick={() => navigate('/notifications')}
                  className="text-xs font-medium text-violet-600 hover:underline dark:text-cyan-400"
                >
                  All Alerts
                </button>
              </div>
              <div className="mt-3 space-y-2.5">
                {(
                  [
                    ['billReminders', 'Upcoming bill reminders'],
                    ['budgetThresholdAlerts', 'Budget threshold alerts'],
                    ['savingsGoalAlerts', 'Savings goal milestones'],
                    ['aiAnomalyAlerts', 'AI anomaly alerts'],
                    ['monthlyReportAlerts', 'Monthly reports available'],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key} className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 dark:text-slate-300">{label}</span>
                    <Switch
                      checked={notifPrefs[key]}
                      onCheckedChange={(v) => setNotifPrefs((p) => ({ ...p, [key]: v }))}
                    />
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={savingProfile}>
            {savingProfile ? 'Saving Personal Settings...' : 'Save Personal Settings'}
          </Button>
        </div>
      </form>

      {/* Change Password & Account Management */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <KeyRound className="h-4 w-4 text-violet-500" />
                Change Password
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Uses Argon2id hashing and revokes all other active sessions automatically.
              </p>
            </div>
            {passwordChangedAt && (
              <span className="font-mono text-[11px] text-slate-400">
                Last rotated: {new Date(passwordChangedAt).toLocaleDateString()}
              </span>
            )}
          </div>

          <form onSubmit={handlePasswordChange} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="ps-cur-pw" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Current Password
              </label>
              <Input
                id="ps-cur-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="ps-new-pw" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                New Password
              </label>
              <Input
                id="ps-new-pw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 chars, Aa1"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="ps-conf-pw" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Confirm New Password
              </label>
              <Input
                id="ps-conf-pw"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat password"
              />
            </div>
            <div className="sm:col-span-3 flex justify-end pt-1">
              <Button type="submit" size="sm" disabled={changingPassword}>
                {changingPassword ? 'Updating Password...' : 'Update Password'}
              </Button>
            </div>
          </form>
        </Card>

        <Card className="p-5 lg:col-span-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Account Management
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Export a portable copy of your Personal Finance records or sign out cleanly.
          </p>

          <div className="mt-4 space-y-2.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full justify-start"
              onClick={handleExportPersonalData}
            >
              <Download className="h-4 w-4" />
              Export Personal Finance Summary (JSON)
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full justify-start"
              onClick={() => navigate('/security')}
            >
              <ShieldCheck className="h-4 w-4" />
              Manage Active Sessions & Audit History
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full justify-start border-rose-500/40 text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
              onClick={() => setDeactivateOpen(true)}
            >
              <LogOut className="h-4 w-4" />
              Sign Out & Lock Account Session
            </Button>
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={deactivateOpen}
        onOpenChange={setDeactivateOpen}
        title="Sign out of FinTrack?"
        description="Your current browser session will be closed immediately. You can sign back in anytime with your email and password."
        confirmLabel="Sign Out"
        variant="danger"
        onConfirm={signOutDemo}
      />
    </div>
  );
}
