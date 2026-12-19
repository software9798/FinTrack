import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  Mail,
  Moon,
  RefreshCw,
  Shield,
  ShieldCheck,
  ShieldOff,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { UserAvatarBadge } from '../brand/FinTrackLogo';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { Switch } from '../ui/switch';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import {
  ApiClientError,
  financeApiClient,
  type FullUserProfilePayload,
  type NotificationPreferencesPayload,
} from '../../services/financeApiClient';

type SectionId =
  | 'profile'
  | 'regional'
  | 'appearance'
  | 'security'
  | 'two-factor'
  | 'notifications'
  | 'privacy'
  | 'account';

const SECTION_TABS: { id: SectionId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'profile', label: 'My Profile', icon: User },
  { id: 'regional', label: 'Regional', icon: Globe },
  { id: 'appearance', label: 'Appearance', icon: Sun },
  { id: 'security', label: 'Password & Security', icon: Lock },
  { id: 'two-factor', label: 'Two-Factor Auth', icon: ShieldCheck },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'privacy', label: 'Privacy & Data', icon: Shield },
  { id: 'account', label: 'Account', icon: KeyRound },
];

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'];
const TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Asia/Dubai',
  'Asia/Singapore',
];
const LANGUAGES = [
  { value: 'en-IN', label: 'English (India)' },
  { value: 'en-US', label: 'English (United States)' },
  { value: 'en-GB', label: 'English (United Kingdom)' },
];
const DATE_FORMATS = [
  { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY (e.g., 18/12/2026)' },
  { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY (e.g., 12/18/2026)' },
  { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD (e.g., 2026-12-18)' },
];
const NUMBER_FORMATS = [
  { value: 'en-IN', label: 'Indian (1,00,000.00)' },
  { value: 'en-US', label: 'International (100,000.00)' },
];
const FIRST_DAY_OPTIONS = [
  { value: 1, label: 'Monday' },
  { value: 0, label: 'Sunday' },
];
const FISCAL_MONTHS = [
  { value: 4, label: 'April – March (India / UK)' },
  { value: 1, label: 'January – December (Calendar Year)' },
  { value: 7, label: 'July – June' },
  { value: 10, label: 'October – September' },
];
const IDLE_TIMEOUT_OPTIONS = [
  { value: 15, label: '15 minutes' },
  { value: 30, label: '30 minutes' },
  { value: 60, label: '1 hour (recommended)' },
  { value: 120, label: '2 hours' },
];

const DEFAULT_NOTIF_PREFS: NotificationPreferencesPayload = {
  inAppEnabled: true,
  emailDigestEnabled: false,
  billReminders: true,
  invoiceDueReminders: true,
  paymentReceivedAlerts: true,
  overduePaymentAlerts: true,
  budgetThresholdAlerts: true,
  savingsGoalAlerts: true,
  aiAnomalyAlerts: true,
  monthlyReportAlerts: true,
};

interface ProfileDraft {
  fullName: string;
  phone: string;
  avatarUrl: string;
  preferredCurrency: string;
  timezone: string;
  language: string;
  dateFormat: string;
  numberFormat: string;
  firstDayOfWeek: number;
  fiscalYearStartMonth: number;
  themePreference: 'dark' | 'light' | 'system';
  idleTimeoutMinutes: number;
  loginAlertsEnabled: boolean;
  aiContextEnabled: boolean;
  notificationPrivacyMode: boolean;
}

function buildDraftFromProfile(data: FullUserProfilePayload): ProfileDraft {
  return {
    fullName: data.profile.fullName || '',
    phone: data.profile.phone || '',
    avatarUrl: data.profile.avatarUrl || '',
    preferredCurrency: data.profile.preferredCurrency || 'INR',
    timezone: data.profile.timezone || 'Asia/Kolkata',
    language: data.profile.language || 'en-IN',
    dateFormat: data.profile.dateFormat || 'DD/MM/YYYY',
    numberFormat: data.profile.numberFormat || 'en-IN',
    firstDayOfWeek: data.profile.firstDayOfWeek ?? 1,
    fiscalYearStartMonth: data.profile.fiscalYearStartMonth ?? 4,
    themePreference: data.profile.themePreference || 'dark',
    idleTimeoutMinutes: data.profile.idleTimeoutMinutes ?? 60,
    loginAlertsEnabled: data.profile.loginAlertsEnabled ?? true,
    aiContextEnabled: data.profile.aiContextEnabled ?? true,
    notificationPrivacyMode: data.profile.notificationPrivacyMode ?? false,
  };
}

function formatDateTime(value: string | null | undefined, tz?: string): string {
  if (!value) return 'Never recorded';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(tz ? { timeZone: tz } : {}),
    }).format(new Date(value));
  } catch {
    return new Date(value).toLocaleString();
  }
}

function downloadJsonFile(fileName: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadTextFile(fileName: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export function PersonalSettingsView() {
  const {
    user,
    personalDataSource,
    personalWorkspaceId,
    themePreference,
    setThemePreference,
    applyProfileUpdate,
    navigate,
    signOutDemo,
  } = useFinanceStore();

  const isDbMode = personalDataSource === 'mysql';
  const loadEpochRef = useRef(0);

  const [activeSection, setActiveSection] = useState<SectionId>('profile');
  const [loading, setLoading] = useState(isDbMode);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [serverProfile, setServerProfile] = useState<FullUserProfilePayload | null>(null);
  const [draft, setDraft] = useState<ProfileDraft>(() => ({
    fullName: isDbMode ? '' : user.name,
    phone: '',
    avatarUrl: isDbMode ? '' : user.avatarUrl || '',
    preferredCurrency: 'INR',
    timezone: 'Asia/Kolkata',
    language: 'en-IN',
    dateFormat: 'DD/MM/YYYY',
    numberFormat: 'en-IN',
    firstDayOfWeek: 1,
    fiscalYearStartMonth: 4,
    themePreference,
    idleTimeoutMinutes: 60,
    loginAlertsEnabled: true,
    aiContextEnabled: true,
    notificationPrivacyMode: false,
  }));
  const [initialDraftJson, setInitialDraftJson] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Active session count (real DB sessions only)
  const [activeSessionCount, setActiveSessionCount] = useState<number | null>(null);

  // Notification preferences (DB-persisted)
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferencesPayload>(DEFAULT_NOTIF_PREFS);
  const [initialNotifJson, setInitialNotifJson] = useState(JSON.stringify(DEFAULT_NOTIF_PREFS));
  const [savingNotifs, setSavingNotifs] = useState(false);

  // Email verification / change state
  const [resendingVerify, setResendingVerify] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [emailChangeOpen, setEmailChangeOpen] = useState(false);
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailChangePassword, setEmailChangePassword] = useState('');
  const [submittingEmailChange, setSubmittingEmailChange] = useState(false);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Two-Factor Authentication (TOTP) state
  const [tfaPassword, setTfaPassword] = useState('');
  const [tfaSetup, setTfaSetup] = useState<{
    qrCodeDataUrl: string;
    manualKey: string;
    issuer: string;
  } | null>(null);
  const [tfaConfirmCode, setTfaConfirmCode] = useState('');
  const [tfaRecoveryCodes, setTfaRecoveryCodes] = useState<string[] | null>(null);
  const [tfaBusy, setTfaBusy] = useState(false);
  const [tfaError, setTfaError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [regenOpen, setRegenOpen] = useState(false);
  const [regenPassword, setRegenPassword] = useState('');
  const [disableOpen, setDisableOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disableUseRecovery, setDisableUseRecovery] = useState(false);

  // Export & Delete Account state
  const [exporting, setExporting] = useState(false);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isProfileDirty = useMemo(
    () => Boolean(initialDraftJson) && JSON.stringify(draft) !== initialDraftJson,
    [draft, initialDraftJson]
  );
  const isNotifDirty = useMemo(
    () => JSON.stringify(notifPrefs) !== initialNotifJson,
    [notifPrefs, initialNotifJson]
  );
  const hasUnsavedChanges = isProfileDirty || isNotifDirty;

  // Warn before closing/reloading tab with unsaved changes
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsavedChanges]);

  const loadAccountData = useCallback(async () => {
    if (!isDbMode) {
      setLoading(false);
      setLoadError(null);
      const previewDraft: ProfileDraft = {
        fullName: user.name,
        phone: '',
        avatarUrl: '',
        preferredCurrency: 'INR',
        timezone: 'Asia/Kolkata',
        language: 'en-IN',
        dateFormat: 'DD/MM/YYYY',
        numberFormat: 'en-IN',
        firstDayOfWeek: 1,
        fiscalYearStartMonth: 4,
        themePreference,
        idleTimeoutMinutes: 60,
        loginAlertsEnabled: true,
        aiContextEnabled: true,
        notificationPrivacyMode: false,
      };
      setDraft(previewDraft);
      setInitialDraftJson(JSON.stringify(previewDraft));
      return;
    }

    const epoch = ++loadEpochRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const [profileRes, sessionsRes, notifRes] = await Promise.all([
        financeApiClient.getFullProfile(),
        financeApiClient.listSessions().catch(() => null),
        personalWorkspaceId
          ? financeApiClient.getNotificationPreferences(personalWorkspaceId).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (epoch !== loadEpochRef.current) return;
      if (!profileRes.data) {
        throw new Error('Profile response was empty.');
      }

      // Guard against stale cross-user response
      if (user.id && profileRes.data.id && profileRes.data.id !== user.id) {
        throw new Error('Authenticated user identity changed. Reloading your profile.');
      }

      setServerProfile(profileRes.data);
      const nextDraft = buildDraftFromProfile(profileRes.data);
      setDraft(nextDraft);
      setInitialDraftJson(JSON.stringify(nextDraft));

      applyProfileUpdate({
        id: profileRes.data.id,
        fullName: profileRes.data.profile.fullName,
        email: profileRes.data.email,
        avatarUrl: profileRes.data.profile.avatarUrl,
        emailVerified: profileRes.data.emailVerified,
        themePreference: profileRes.data.profile.themePreference,
      });

      if (sessionsRes?.data && Array.isArray(sessionsRes.data)) {
        setActiveSessionCount(sessionsRes.data.filter((s) => s.status !== 'revoked' && s.status !== 'expired').length);
      }
      if (notifRes?.data?.preferences) {
        const merged = { ...DEFAULT_NOTIF_PREFS, ...notifRes.data.preferences };
        setNotifPrefs(merged);
        setInitialNotifJson(JSON.stringify(merged));
      }
    } catch (err) {
      if (epoch !== loadEpochRef.current) return;
      const msg = err instanceof Error ? err.message : 'Unable to load your account profile.';
      setLoadError(msg);
    } finally {
      if (epoch === loadEpochRef.current) {
        setLoading(false);
      }
    }
  }, [applyProfileUpdate, isDbMode, personalWorkspaceId, themePreference, user.id, user.name]);

  useEffect(() => {
    void loadAccountData();
  }, [loadAccountData]);

  const updateDraft = <K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleDiscardProfile = () => {
    if (!initialDraftJson) return;
    const restored = JSON.parse(initialDraftJson) as ProfileDraft;
    setDraft(restored);
    setThemePreference(restored.themePreference);
    setFieldErrors({});
  };

  const handleSaveProfile = async (patchOverride?: Partial<ProfileDraft>) => {
    const target = { ...draft, ...patchOverride };
    const errs: Record<string, string> = {};
    if (target.fullName.trim().length < 2) {
      errs.fullName = 'Full name must be at least 2 characters.';
    }
    if (target.phone.trim() && !/^[+\d][\d\s\-()]{6,22}$/.test(target.phone.trim())) {
      errs.phone = 'Enter a valid phone number (7–22 digits, optional +, spaces, or hyphens).';
    }
    if (target.avatarUrl.trim() && !/^https?:\/\/\S+$/i.test(target.avatarUrl.trim())) {
      errs.avatarUrl = 'Avatar URL must start with https:// or http://';
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      toast.error('Please fix the highlighted fields before saving.');
      return;
    }

    if (!isDbMode) {
      setThemePreference(target.themePreference);
      setInitialDraftJson(JSON.stringify(target));
      toast.info('Preview Mode: theme updated locally; connect a database to save account settings.');
      return;
    }

    setSaving(true);
    try {
      const res = await financeApiClient.updateProfile({
        fullName: target.fullName.trim(),
        phone: target.phone.trim(),
        avatarUrl: target.avatarUrl.trim() || null,
        preferredCurrency: target.preferredCurrency,
        timezone: target.timezone,
        language: target.language,
        dateFormat: target.dateFormat,
        numberFormat: target.numberFormat,
        firstDayOfWeek: target.firstDayOfWeek,
        fiscalYearStartMonth: target.fiscalYearStartMonth,
        themePreference: target.themePreference,
        idleTimeoutMinutes: target.idleTimeoutMinutes,
        loginAlertsEnabled: target.loginAlertsEnabled,
        aiContextEnabled: target.aiContextEnabled,
        notificationPrivacyMode: target.notificationPrivacyMode,
      });
      if (!res.data) throw new Error('Server did not return updated profile.');
      setServerProfile(res.data);
      const nextDraft = buildDraftFromProfile(res.data);
      setDraft(nextDraft);
      setInitialDraftJson(JSON.stringify(nextDraft));
      applyProfileUpdate({
        id: res.data.id,
        fullName: res.data.profile.fullName,
        email: res.data.email,
        avatarUrl: res.data.profile.avatarUrl,
        emailVerified: res.data.emailVerified,
        themePreference: res.data.profile.themePreference,
      });
      toast.success('Settings saved to your FinTrack account.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleThemeSelect = (pref: 'dark' | 'light' | 'system') => {
    setThemePreference(pref);
    updateDraft('themePreference', pref);
  };

  const handleSaveNotifPrefs = async () => {
    if (!isDbMode || !personalWorkspaceId) {
      toast.info('Connect a database to persist notification preferences.');
      return;
    }
    setSavingNotifs(true);
    try {
      const res = await financeApiClient.updateNotificationPreferences(
        notifPrefs,
        personalWorkspaceId
      );
      const saved = { ...DEFAULT_NOTIF_PREFS, ...(res.data?.preferences ?? notifPrefs) };
      setNotifPrefs(saved);
      setInitialNotifJson(JSON.stringify(saved));
      toast.success('Notification preferences saved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save notification preferences.');
    } finally {
      setSavingNotifs(false);
    }
  };

  const handleResendVerification = async () => {
    if (!isDbMode) return;
    setResendingVerify(true);
    setVerifyNotice(null);
    try {
      const res = await financeApiClient.resendEmailVerification();
      const d = res.data;
      if (d?.alreadyVerified) {
        setVerifyNotice('Your email address is already verified.');
        toast.success('Email address is already verified.');
      } else if (d?.sent) {
        setVerifyNotice(`Verification link sent to ${d.targetEmail ?? serverProfile?.email}. Check your inbox.`);
        toast.success('Verification email sent.');
      } else if (d && !d.deliveryConfigured) {
        setVerifyNotice(
          'Email delivery is not configured on this server (RESEND_API_KEY / EMAIL_FROM missing). Verification links cannot be emailed until configured.'
        );
        toast.info('Email delivery is not configured on the backend.');
      } else {
        setVerifyNotice(d?.reason || 'Verification email could not be sent right now.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not resend verification email.';
      setVerifyNotice(msg);
      toast.error(msg);
    } finally {
      setResendingVerify(false);
    }
  };

  const handleRequestEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmailInput.trim() || !emailChangePassword) {
      toast.error('Enter your new email address and current password.');
      return;
    }
    setSubmittingEmailChange(true);
    try {
      const res = await financeApiClient.requestEmailChange({
        newEmail: newEmailInput.trim(),
        currentPassword: emailChangePassword,
      });
      setEmailChangePassword('');
      setNewEmailInput('');
      setEmailChangeOpen(false);
      if (res.data?.verification?.sent) {
        toast.success(`Verification link sent to ${res.data.pendingEmail}. Your current email stays active until confirmed.`);
      } else {
        toast.info(
          'Pending email saved, but email delivery is not configured on this server yet. Current email remains active until verified.'
        );
      }
      await loadAccountData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to request email change.');
    } finally {
      setSubmittingEmailChange(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (!currentPassword || !newPassword) {
      setPasswordError('Enter both your current password and a new password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setPasswordError('New password must be at least 8 characters with uppercase, lowercase, and a number.');
      return;
    }
    if (!isDbMode) {
      toast.info('Password changes require an active database connection.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await financeApiClient.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      const revoked = res.data?.revokedSessionsCount ?? 0;
      toast.success(
        revoked > 0
          ? `Password updated. Signed out ${revoked} other active device${revoked === 1 ? '' : 's'}.`
          : 'Password updated successfully.'
      );
      void loadAccountData();
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  /* ---- Real Two-Factor Authentication (TOTP) Handlers ---- */
  const handleStartTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    setTfaError(null);
    if (!tfaPassword) {
      setTfaError('Enter your current password to begin authenticator setup.');
      return;
    }
    setTfaBusy(true);
    try {
      const res = await financeApiClient.startTwoFactorSetup(tfaPassword);
      if (!res.data) throw new Error('Setup response was empty.');
      setTfaSetup({
        qrCodeDataUrl: res.data.qrCodeDataUrl,
        manualKey: res.data.manualKey,
        issuer: res.data.issuer,
      });
      setTfaPassword('');
      setTfaConfirmCode('');
    } catch (err) {
      setTfaError(err instanceof Error ? err.message : 'Unable to start two-factor setup.');
    } finally {
      setTfaBusy(false);
    }
  };

  const handleConfirmTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    setTfaError(null);
    if (!/^\d{6}$/.test(tfaConfirmCode.trim())) {
      setTfaError('Enter the 6-digit code displayed in your authenticator app.');
      return;
    }
    setTfaBusy(true);
    try {
      const res = await financeApiClient.confirmTwoFactorSetup(tfaConfirmCode.trim());
      if (!res.data?.enabled) throw new Error('Verification did not complete.');
      setTfaSetup(null);
      setTfaConfirmCode('');
      setTfaRecoveryCodes(res.data.recoveryCodes);
      toast.success('Two-factor authentication is now enabled. Save your recovery codes securely.');
      await loadAccountData();
    } catch (err) {
      setTfaError(err instanceof Error ? err.message : 'Invalid authenticator code.');
    } finally {
      setTfaBusy(false);
    }
  };

  const handleRegenerateRecoveryCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setTfaError(null);
    if (!regenPassword) {
      setTfaError('Enter your current password to regenerate recovery codes.');
      return;
    }
    setTfaBusy(true);
    try {
      const res = await financeApiClient.regenerateRecoveryCodes(regenPassword);
      if (!res.data?.recoveryCodes) throw new Error('No recovery codes returned.');
      setTfaRecoveryCodes(res.data.recoveryCodes);
      setRegenPassword('');
      setRegenOpen(false);
      toast.success('Generated new recovery codes. Previous unused codes are now invalidated.');
      await loadAccountData();
    } catch (err) {
      setTfaError(err instanceof Error ? err.message : 'Unable to regenerate recovery codes.');
    } finally {
      setTfaBusy(false);
    }
  };

  const handleDisableTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    setTfaError(null);
    if (!disablePassword || !disableCode.trim()) {
      setTfaError('Enter your password and a valid authenticator or recovery code.');
      return;
    }
    setTfaBusy(true);
    try {
      await financeApiClient.disableTwoFactor({
        currentPassword: disablePassword,
        ...(disableUseRecovery
          ? { recoveryCode: disableCode.trim().toUpperCase() }
          : { code: disableCode.trim() }),
      });
      setDisableOpen(false);
      setDisablePassword('');
      setDisableCode('');
      setTfaRecoveryCodes(null);
      toast.success('Two-factor authentication disabled.');
      await loadAccountData();
    } catch (err) {
      setTfaError(err instanceof Error ? err.message : 'Unable to disable two-factor authentication.');
    } finally {
      setTfaBusy(false);
    }
  };

  const handleExportAccount = async () => {
    if (!isDbMode) {
      toast.info('Account data export requires an authenticated database session.');
      return;
    }
    setExporting(true);
    try {
      const res = await financeApiClient.exportAccountData();
      if (!res.data) throw new Error('Export response was empty.');
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadJsonFile(`fintrack-account-export-${dateStr}.json`, res.data);
      toast.success('Account export downloaded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to export account data.');
    } finally {
      setExporting(false);
    }
  };

  const handleRevokeOtherDevices = async () => {
    if (!isDbMode) return;
    setRevokingOthers(true);
    try {
      const res = await financeApiClient.revokeOtherSessions();
      const count = res.data?.revokedCount ?? 0;
      toast.success(
        count > 0
          ? `Signed out ${count} other active device${count === 1 ? '' : 's'}.`
          : 'No other active sessions found.'
      );
      setActiveSessionCount(1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to sign out other devices.');
    } finally {
      setRevokingOthers(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    if (!deletePassword) {
      setDeleteError('Enter your current password.');
      return;
    }
    if (deleteConfirmText.trim() !== 'DELETE') {
      setDeleteError('Type DELETE exactly to confirm account deletion.');
      return;
    }
    setDeleting(true);
    try {
      await financeApiClient.deleteAccount({
        currentPassword: deletePassword,
        confirmation: 'DELETE',
      });
      toast.success('Your account has been deactivated and sessions revoked.');
      setDeleteOpen(false);
      signOutDemo();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not process account deletion.');
    } finally {
      setDeleting(false);
    }
  };

  const displayEmail = serverProfile?.email || user.email || '';
  const displayName = draft.fullName || user.name || 'Account';
  const initials = displayName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'FT';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Settings & Profile
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Manage your authenticated identity, regional preferences, two-factor security, and account privacy.
          </p>
        </div>
        {isDbMode && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadAccountData()}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        )}
      </div>

      {!isDbMode && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Preview Mode Active</p>
            <p className="mt-0.5 opacity-90">
              No database is connected in this environment. Profile edits, password changes, email verification,
              two-factor authentication, and account deletion require an authenticated database session.
            </p>
          </div>
        </div>
      )}

      {loadError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void loadAccountData()}>
            Retry
          </Button>
        </div>
      )}

      {hasUnsavedChanges && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-500/40 bg-white/95 px-4 py-3 shadow-lg backdrop-blur dark:bg-[#131A40]/95">
          <p className="text-xs font-medium text-slate-800 dark:text-slate-100">
            You have unsaved changes.
          </p>
          <div className="flex items-center gap-2">
            {isProfileDirty && (
              <>
                <Button type="button" size="sm" variant="outline" onClick={handleDiscardProfile} disabled={saving}>
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={() => void handleSaveProfile()} disabled={saving}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </Button>
              </>
            )}
            {!isProfileDirty && isNotifDirty && (
              <Button type="button" size="sm" onClick={() => void handleSaveNotifPrefs()} disabled={savingNotifs}>
                {savingNotifs ? 'Saving...' : 'Save Notification Preferences'}
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Section Navigation */}
        <nav className="lg:col-span-3" aria-label="Settings sections">
          <div className="flex gap-1.5 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
            {SECTION_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSection(tab.id)}
                  className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-violet-600 text-white shadow-sm dark:bg-violet-500/25 dark:text-cyan-200 dark:ring-1 dark:ring-violet-400/40'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="whitespace-nowrap">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Main Content */}
        <div className="space-y-5 lg:col-span-9">
          {loading ? (
            <Card className="p-6">
              <div className="animate-pulse space-y-4">
                <div className="flex items-center gap-4">
                  <div className="h-14 w-14 rounded-full bg-slate-200 dark:bg-white/10" />
                  <div className="space-y-2">
                    <div className="h-4 w-44 rounded bg-slate-200 dark:bg-white/10" />
                    <div className="h-3 w-64 rounded bg-slate-200 dark:bg-white/10" />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="h-10 rounded-xl bg-slate-200 dark:bg-white/10" />
                  <div className="h-10 rounded-xl bg-slate-200 dark:bg-white/10" />
                  <div className="h-10 rounded-xl bg-slate-200 dark:bg-white/10" />
                  <div className="h-10 rounded-xl bg-slate-200 dark:bg-white/10" />
                </div>
              </div>
            </Card>
          ) : null}

          {/* 1. MY PROFILE */}
          {!loading && activeSection === 'profile' && (
            <Card className="p-6 space-y-6">
              <div className="flex flex-wrap items-center gap-4 border-b border-slate-200/70 pb-5 dark:border-white/10">
                <UserAvatarBadge
                  initials={initials}
                  avatarUrl={draft.avatarUrl || serverProfile?.profile.avatarUrl}
                  className="h-14 w-14 text-lg"
                />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-lg font-bold text-slate-900 dark:text-white">
                    {displayName}
                  </h2>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {displayEmail || 'No email available'}
                  </p>
                  {isDbMode && serverProfile && (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Member since {formatDateTime(serverProfile.createdAt, draft.timezone)} · Last sign-in:{' '}
                      {formatDateTime(serverProfile.lastLoginAt, draft.timezone)}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="ps-full-name" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Full Name
                  </label>
                  <Input
                    id="ps-full-name"
                    value={draft.fullName}
                    disabled={!isDbMode}
                    onChange={(e) => updateDraft('fullName', e.target.value)}
                    placeholder="Enter your full name"
                  />
                  {fieldErrors.fullName && (
                    <p className="text-[11px] text-rose-500">{fieldErrors.fullName}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="ps-phone" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Phone Number
                    </label>
                    {isDbMode && (
                      <span
                        className={`text-[10px] font-semibold ${
                          serverProfile?.phoneVerified
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {serverProfile?.phoneVerified ? 'Verified' : draft.phone ? 'Unverified' : 'Not set'}
                      </span>
                    )}
                  </div>
                  <Input
                    id="ps-phone"
                    value={draft.phone}
                    disabled={!isDbMode}
                    onChange={(e) => updateDraft('phone', e.target.value)}
                    placeholder="Add phone number (optional)"
                  />
                  {fieldErrors.phone ? (
                    <p className="text-[11px] text-rose-500">{fieldErrors.phone}</p>
                  ) : isDbMode && !serverProfile?.smsDeliveryConfigured ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      SMS verification is not configured on this server yet. Changing your phone resets verification status.
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="ps-avatar" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Profile Photo URL (optional)
                  </label>
                  <Input
                    id="ps-avatar"
                    type="url"
                    value={draft.avatarUrl}
                    disabled={!isDbMode}
                    onChange={(e) => updateDraft('avatarUrl', e.target.value)}
                    placeholder="https://example.com/your-photo.jpg"
                  />
                  {fieldErrors.avatarUrl && (
                    <p className="text-[11px] text-rose-500">{fieldErrors.avatarUrl}</p>
                  )}
                </div>
              </div>

              {/* Email Identity & Verification */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#0D1330]">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Mail className="h-4 w-4 text-violet-500" />
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Account Email Address
                      </span>
                      {isDbMode && (
                        <span
                          className={`text-[11px] font-semibold ${
                            serverProfile?.emailVerified
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {serverProfile?.emailVerified ? 'Verified' : 'Pending verification'}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 font-mono text-xs text-slate-700 dark:text-slate-200">
                      {displayEmail || '—'}
                    </p>
                    {serverProfile?.pendingEmail && (
                      <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-300">
                        Pending email change: <strong>{serverProfile.pendingEmail}</strong> (awaiting verification)
                      </p>
                    )}
                  </div>
                  {isDbMode && (
                    <div className="flex flex-wrap gap-2">
                      {!serverProfile?.emailVerified && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void handleResendVerification()}
                          disabled={resendingVerify}
                        >
                          {resendingVerify ? 'Sending...' : 'Resend verification'}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setEmailChangeOpen((v) => !v)}
                      >
                        Change email
                      </Button>
                    </div>
                  )}
                </div>

                {verifyNotice && (
                  <p className="mt-2.5 text-[11px] text-amber-700 dark:text-amber-300">
                    {verifyNotice}
                  </p>
                )}

                {isDbMode && !serverProfile?.emailDeliveryConfigured && !verifyNotice && (
                  <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                    Outbound email delivery is not configured on this server yet (`RESEND_API_KEY` / `EMAIL_FROM`).
                  </p>
                )}

                {emailChangeOpen && (
                  <form
                    onSubmit={handleRequestEmailChange}
                    className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200/70 pt-4 sm:grid-cols-2 dark:border-white/10"
                  >
                    <Input
                      type="email"
                      placeholder="New email address"
                      value={newEmailInput}
                      onChange={(e) => setNewEmailInput(e.target.value)}
                    />
                    <Input
                      type="password"
                      placeholder="Current password"
                      value={emailChangePassword}
                      onChange={(e) => setEmailChangePassword(e.target.value)}
                    />
                    <div className="flex gap-2 sm:col-span-2">
                      <Button type="submit" size="sm" disabled={submittingEmailChange}>
                        {submittingEmailChange ? 'Requesting...' : 'Request Email Change'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setEmailChangeOpen(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                )}
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200/70 pt-4 dark:border-white/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleDiscardProfile}
                  disabled={!isProfileDirty || saving}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => void handleSaveProfile()}
                  disabled={!isDbMode || !isProfileDirty || saving}
                >
                  {saving ? 'Saving...' : 'Save Profile'}
                </Button>
              </div>
            </Card>
          )}

          {/* 2. REGIONAL PREFERENCES */}
          {!loading && activeSection === 'regional' && (
            <Card className="p-6 space-y-5">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Regional & Formatting Preferences
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Controls currency, timezone, date, and number formatting. Changing your display currency does{' '}
                  <strong>not</strong> automatically convert historical ledger amounts.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="ps-currency" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Preferred Currency
                  </label>
                  <select
                    id="ps-currency"
                    disabled={!isDbMode}
                    value={draft.preferredCurrency}
                    onChange={(e) => updateDraft('preferredCurrency', e.target.value)}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="ps-tz" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Timezone
                  </label>
                  <select
                    id="ps-tz"
                    disabled={!isDbMode}
                    value={draft.timezone}
                    onChange={(e) => updateDraft('timezone', e.target.value)}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                  >
                    {TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>{tz}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="ps-lang" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Language
                  </label>
                  <select
                    id="ps-lang"
                    disabled={!isDbMode}
                    value={draft.language}
                    onChange={(e) => updateDraft('language', e.target.value)}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.value} value={l.value}>{l.label}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="ps-datefmt" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Date Format
                  </label>
                  <select
                    id="ps-datefmt"
                    disabled={!isDbMode}
                    value={draft.dateFormat}
                    onChange={(e) => updateDraft('dateFormat', e.target.value)}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                  >
                    {DATE_FORMATS.map((f) => (
                      <option key={f.value} value={f.value}>{f.label}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="ps-numfmt" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Number Format
                  </label>
                  <select
                    id="ps-numfmt"
                    disabled={!isDbMode}
                    value={draft.numberFormat}
                    onChange={(e) => updateDraft('numberFormat', e.target.value)}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                  >
                    {NUMBER_FORMATS.map((f) => (
                      <option key={f.value} value={f.value}>{f.label}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="ps-firstday" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    First Day of Week
                  </label>
                  <select
                    id="ps-firstday"
                    disabled={!isDbMode}
                    value={draft.firstDayOfWeek}
                    onChange={(e) => updateDraft('firstDayOfWeek', Number(e.target.value))}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                  >
                    {FIRST_DAY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="ps-fy" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Personal Financial Year Start
                  </label>
                  <select
                    id="ps-fy"
                    disabled={!isDbMode}
                    value={draft.fiscalYearStartMonth}
                    onChange={(e) => updateDraft('fiscalYearStartMonth', Number(e.target.value))}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                  >
                    {FISCAL_MONTHS.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200/70 pt-4 dark:border-white/10">
                <Button type="button" variant="outline" onClick={handleDiscardProfile} disabled={!isProfileDirty || saving}>
                  Cancel
                </Button>
                <Button type="button" onClick={() => void handleSaveProfile()} disabled={!isDbMode || !isProfileDirty || saving}>
                  {saving ? 'Saving...' : 'Save Preferences'}
                </Button>
              </div>
            </Card>
          )}

          {/* 3. APPEARANCE */}
          {!loading && activeSection === 'appearance' && (
            <Card className="p-6 space-y-5">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Appearance & Theme
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Choose your preferred FinTrack color mode. Selecting System matches your device appearance automatically.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {(
                  [
                    { id: 'dark', label: 'Dark Mode', desc: 'Midnight high-contrast palette', icon: Moon },
                    { id: 'light', label: 'Light Mode', desc: 'Bright daytime readability', icon: Sun },
                    { id: 'system', label: 'System', desc: 'Follow OS appearance setting', icon: Laptop },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = draft.themePreference === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleThemeSelect(opt.id)}
                      className={`rounded-2xl border p-4 text-left transition cursor-pointer ${
                        active
                          ? 'border-violet-500 bg-violet-500/10 ring-1 ring-violet-500/40'
                          : 'border-slate-200 hover:border-violet-400/40 dark:border-white/10 dark:bg-[#0D1330]'
                      }`}
                    >
                      <Icon className={`h-5 w-5 ${active ? 'text-violet-500 dark:text-cyan-300' : 'text-slate-400'}`} />
                      <p className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-white">
                        {opt.label}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
              <div className="flex justify-end border-t border-slate-200/70 pt-4 dark:border-white/10">
                <Button type="button" onClick={() => void handleSaveProfile()} disabled={saving}>
                  {saving ? 'Saving...' : isDbMode ? 'Save Theme Preference' : 'Apply Theme Locally'}
                </Button>
              </div>
            </Card>
          )}

          {/* 4. PASSWORD & SECURITY */}
          {!loading && activeSection === 'security' && (
            <div className="space-y-5">
              <Card className="p-6">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Change Password
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Passwords are hashed with Argon2id. Changing your password automatically signs out all other active devices.
                </p>
                {passwordError && (
                  <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                    {passwordError}
                  </div>
                )}
                <form onSubmit={handleChangePassword} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <label htmlFor="pw-current" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Current Password
                    </label>
                    <Input
                      id="pw-current"
                      type="password"
                      autoComplete="current-password"
                      disabled={!isDbMode}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="pw-new" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      New Password
                    </label>
                    <Input
                      id="pw-new"
                      type="password"
                      autoComplete="new-password"
                      disabled={!isDbMode}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 8 chars, upper, lower & number"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="pw-confirm" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Confirm New Password
                    </label>
                    <Input
                      id="pw-confirm"
                      type="password"
                      autoComplete="new-password"
                      disabled={!isDbMode}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end sm:col-span-2">
                    <Button type="submit" disabled={!isDbMode || savingPassword}>
                      {savingPassword ? 'Updating...' : 'Update Password'}
                    </Button>
                  </div>
                </form>
              </Card>

              <Card className="p-6 space-y-4">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Session Timeout & Login Alerts
                </h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="sec-timeout" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Idle Session Timeout
                    </label>
                    <select
                      id="sec-timeout"
                      disabled={!isDbMode}
                      value={draft.idleTimeoutMinutes}
                      onChange={(e) => updateDraft('idleTimeoutMinutes', Number(e.target.value))}
                      className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                    >
                      {IDLE_TIMEOUT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Enforced on the server. Background polling does not keep an idle session alive.
                    </p>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-slate-200/80 px-4 py-3 dark:border-white/10">
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        New Sign-In Alerts
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        In-app alerts for unfamiliar browsers or devices
                      </p>
                    </div>
                    <Switch
                      checked={draft.loginAlertsEnabled}
                      disabled={!isDbMode}
                      onCheckedChange={(v) => updateDraft('loginAlertsEnabled', v)}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-4 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => navigate('/security')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-600 hover:underline dark:text-cyan-300 cursor-pointer"
                  >
                    <Laptop className="h-4 w-4" />
                    {activeSessionCount !== null
                      ? `Manage active devices (${activeSessionCount})`
                      : 'Manage active devices & audit logs'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleSaveProfile()}
                    disabled={!isDbMode || !isProfileDirty || saving}
                  >
                    {saving ? 'Saving...' : 'Save Security Preferences'}
                  </Button>
                </div>
              </Card>
            </div>
          )}

          {/* 5. REAL TWO-FACTOR AUTHENTICATION (TOTP) */}
          {!loading && activeSection === 'two-factor' && (
            <Card className="p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                    {serverProfile?.twoFactorEnabled ? (
                      <ShieldCheck className="h-5 w-5 text-emerald-500" />
                    ) : (
                      <ShieldOff className="h-5 w-5 text-slate-400" />
                    )}
                    Two-Factor Authentication (Authenticator App)
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Protects your account with time-based one-time passwords (RFC 6238 TOTP) encrypted at rest with AES-256-GCM.
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    serverProfile?.twoFactorEnabled
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {serverProfile?.twoFactorEnabled ? 'Enabled & Verified' : 'Not enabled'}
                </span>
              </div>

              {tfaError && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                  {tfaError}
                </div>
              )}

              {/* One-time recovery codes reveal */}
              {tfaRecoveryCodes && (
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    <p className="text-xs font-semibold">
                      Save your single-use recovery codes now — they will not be shown again.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {tfaRecoveryCodes.map((code) => (
                      <code
                        key={code}
                        className="rounded-lg bg-white/80 px-2 py-1.5 text-center font-mono text-xs font-semibold text-slate-900 dark:bg-[#0B0F26] dark:text-cyan-200"
                      >
                        {code}
                      </code>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void navigator.clipboard.writeText(tfaRecoveryCodes.join('\n'));
                        toast.success('Recovery codes copied to clipboard.');
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy codes
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadTextFile(
                          'fintrack-recovery-codes.txt',
                          `FinTrack Recovery Codes (single use)\n\n${tfaRecoveryCodes.join('\n')}\n`
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download .txt
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setTfaRecoveryCodes(null)}
                    >
                      I saved my codes
                    </Button>
                  </div>
                </div>
              )}

              {!isDbMode ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Two-factor enrollment requires an authenticated database connection.
                </p>
              ) : serverProfile?.twoFactorEnabled ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-xs dark:border-white/10 dark:bg-[#0D1330]">
                    <p className="text-slate-700 dark:text-slate-200">
                      Verified on{' '}
                      <strong>{formatDateTime(serverProfile.twoFactorVerifiedAt, draft.timezone)}</strong>
                    </p>
                    <p className="mt-1 text-slate-500 dark:text-slate-400">
                      Unused recovery codes remaining:{' '}
                      <strong className="font-mono text-slate-900 dark:text-white">
                        {serverProfile.recoveryCodesRemaining}
                      </strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => setRegenOpen((v) => !v)}>
                      Regenerate Recovery Codes
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-rose-500/40 text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
                      onClick={() => setDisableOpen((v) => !v)}
                    >
                      Disable 2FA
                    </Button>
                  </div>

                  {regenOpen && (
                    <form onSubmit={handleRegenerateRecoveryCodes} className="space-y-3 rounded-xl border border-slate-200/80 p-4 dark:border-white/10">
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        Confirm your password to invalidate old codes and generate 10 new ones.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Input
                          type="password"
                          placeholder="Current password"
                          className="max-w-xs"
                          value={regenPassword}
                          onChange={(e) => setRegenPassword(e.target.value)}
                        />
                        <Button type="submit" size="sm" disabled={tfaBusy}>
                          {tfaBusy ? 'Generating...' : 'Generate New Codes'}
                        </Button>
                      </div>
                    </form>
                  )}

                  {disableOpen && (
                    <form onSubmit={handleDisableTwoFactor} className="space-y-3 rounded-xl border border-rose-500/30 p-4">
                      <p className="text-xs font-semibold text-rose-600 dark:text-rose-300">
                        Disabling 2FA requires your password plus a current authenticator or recovery code.
                      </p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Input
                          type="password"
                          placeholder="Current password"
                          value={disablePassword}
                          onChange={(e) => setDisablePassword(e.target.value)}
                        />
                        <Input
                          placeholder={disableUseRecovery ? 'Recovery code (XXXX-XXXX)' : '6-digit code'}
                          value={disableCode}
                          onChange={(e) => setDisableCode(e.target.value)}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setDisableUseRecovery((v) => !v)}
                          className="text-[11px] font-medium text-violet-600 hover:underline dark:text-cyan-300 cursor-pointer"
                        >
                          {disableUseRecovery ? 'Use authenticator code' : 'Use a recovery code instead'}
                        </button>
                        <Button type="submit" size="sm" disabled={tfaBusy}>
                          {tfaBusy ? 'Disabling...' : 'Confirm Disable 2FA'}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              ) : tfaSetup ? (
                <div className="space-y-4">
                  <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                    <div className="shrink-0 rounded-2xl border border-slate-200 bg-white p-3">
                      <img
                        src={tfaSetup.qrCodeDataUrl}
                        alt="Authenticator QR code"
                        className="h-44 w-44"
                      />
                    </div>
                    <div className="space-y-3 text-xs">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        1. Scan this QR code with Google Authenticator, 1Password, or Authy.
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        Or enter this setup key manually:
                      </p>
                      <div className="flex items-center gap-2">
                        <code className="rounded-lg bg-slate-100 px-3 py-1.5 font-mono text-xs text-slate-900 dark:bg-[#0B0F26] dark:text-cyan-200">
                          {tfaSetup.manualKey}
                        </code>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            void navigator.clipboard.writeText(tfaSetup.manualKey);
                            setCopiedKey(true);
                            setTimeout(() => setCopiedKey(false), 1800);
                          }}
                        >
                          {copiedKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        </Button>
                      </div>
                      <form onSubmit={handleConfirmTwoFactor} className="space-y-2 pt-2">
                        <label htmlFor="tfa-code" className="block font-semibold text-slate-900 dark:text-white">
                          2. Enter the 6-digit code to verify and activate:
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <Input
                            id="tfa-code"
                            inputMode="numeric"
                            maxLength={6}
                            placeholder="000000"
                            className="max-w-[160px] text-center font-mono text-base tracking-[0.3em]"
                            value={tfaConfirmCode}
                            onChange={(e) => setTfaConfirmCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          />
                          <Button type="submit" size="sm" disabled={tfaBusy}>
                            {tfaBusy ? 'Verifying...' : 'Verify & Enable'}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setTfaSetup(null);
                              setTfaConfirmCode('');
                              setTfaError(null);
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      </form>
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleStartTwoFactor} className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#0D1330]">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Re-enter your current password to generate a private authenticator QR code.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      type="password"
                      placeholder="Current password"
                      className="max-w-xs"
                      value={tfaPassword}
                      onChange={(e) => setTfaPassword(e.target.value)}
                    />
                    <Button type="submit" size="sm" disabled={tfaBusy}>
                      {tfaBusy ? 'Preparing...' : 'Set Up Authenticator App'}
                    </Button>
                  </div>
                </form>
              )}
            </Card>
          )}

          {/* 6. NOTIFICATION PREFERENCES */}
          {!loading && activeSection === 'notifications' && (
            <Card className="p-6 space-y-5">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Notification Preferences
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  In-app alerts are saved to your personal workspace. Critical security audit events are always logged regardless of preferences.
                </p>
              </div>

              {isDbMode && !serverProfile?.emailDeliveryConfigured && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] text-amber-800 dark:text-amber-200">
                  Email and SMS notification delivery are not configured on this server yet. In-app alerts work immediately.
                </div>
              )}

              <div className="space-y-3">
                {(
                  [
                    { key: 'inAppEnabled', title: 'In-App Notifications', desc: 'Show alerts inside the FinTrack notification bell.' },
                    { key: 'billReminders', title: 'Bill Reminders', desc: 'Upcoming and overdue personal bill reminders.' },
                    { key: 'budgetThresholdAlerts', title: 'Budget Threshold Alerts', desc: 'Warn when category spending approaches monthly limits.' },
                    { key: 'savingsGoalAlerts', title: 'Savings Goal Progress', desc: 'Milestones and contribution alerts.' },
                    { key: 'aiAnomalyAlerts', title: 'Unusual Expense Alerts', desc: 'Surface detected spending spikes for review.' },
                    { key: 'monthlyReportAlerts', title: 'Monthly Summary Reminders', desc: 'In-app prompt when monthly summaries are ready.' },
                    { key: 'emailDigestEnabled', title: 'Email Summary Digest', desc: 'Requires outbound email provider (Resend) configuration.' },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-4 rounded-xl border border-slate-200/80 px-4 py-3 dark:border-white/10"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">{item.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.desc}</p>
                    </div>
                    <Switch
                      checked={notifPrefs[item.key]}
                      disabled={!isDbMode}
                      onCheckedChange={(v) => setNotifPrefs((prev) => ({ ...prev, [item.key]: v }))}
                    />
                  </div>
                ))}
              </div>

              <div className="flex justify-end border-t border-slate-200/70 pt-4 dark:border-white/10">
                <Button type="button" onClick={() => void handleSaveNotifPrefs()} disabled={!isDbMode || !isNotifDirty || savingNotifs}>
                  {savingNotifs ? 'Saving...' : 'Save Notification Preferences'}
                </Button>
              </div>
            </Card>
          )}

          {/* 7. PRIVACY & DATA */}
          {!loading && activeSection === 'privacy' && (
            <Card className="p-6 space-y-5">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Privacy & Financial Data Controls
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Control how your workspace data is used by the AI Finance Assistant and notifications.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200/80 px-4 py-3 dark:border-white/10">
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      AI Financial Context Sharing
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Allow the AI assistant to read aggregated summaries of your workspace. Enforced server-side.
                    </p>
                  </div>
                  <Switch
                    checked={draft.aiContextEnabled}
                    disabled={!isDbMode}
                    onCheckedChange={(v) => updateDraft('aiContextEnabled', v)}
                  />
                </div>

                <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200/80 px-4 py-3 dark:border-white/10">
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      Notification Privacy Mode
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Hide exact monetary amounts inside preview alert banners.
                    </p>
                  </div>
                  <Switch
                    checked={draft.notificationPrivacyMode}
                    disabled={!isDbMode}
                    onCheckedChange={(v) => updateDraft('notificationPrivacyMode', v)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-4 dark:border-white/10">
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => void handleExportAccount()} disabled={!isDbMode || exporting}>
                    <Download className="h-3.5 w-3.5" />
                    {exporting ? 'Exporting...' : 'Export Account Data (JSON)'}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => navigate('/reports')}>
                    Open Financial Reports
                  </Button>
                </div>
                <Button type="button" size="sm" onClick={() => void handleSaveProfile()} disabled={!isDbMode || !isProfileDirty || saving}>
                  {saving ? 'Saving...' : 'Save Privacy Settings'}
                </Button>
              </div>
            </Card>
          )}

          {/* 8. ACCOUNT MANAGEMENT */}
          {!loading && activeSection === 'account' && (
            <div className="space-y-5">
              <Card className="p-6 space-y-4">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Session & Account Actions
                </h2>
                <div className="flex flex-wrap gap-2.5">
                  <Button type="button" variant="outline" size="sm" onClick={() => signOutDemo()}>
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out Current Device
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!isDbMode || revokingOthers}
                    onClick={() => void handleRevokeOtherDevices()}
                  >
                    <Laptop className="h-3.5 w-3.5" />
                    {revokingOthers ? 'Signing out...' : 'Sign Out All Other Devices'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!isDbMode || exporting}
                    onClick={() => void handleExportAccount()}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {exporting ? 'Exporting...' : 'Download Personal Data'}
                  </Button>
                </div>
              </Card>

              <Card className="border-rose-500/30 p-6 space-y-4">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-bold text-rose-600 dark:text-rose-400">
                    <Trash2 className="h-4 w-4" />
                    Delete Account
                  </h2>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Deactivates your login, revokes all active sessions, and preserves required financial audit records safely.
                    You must archive or transfer ownership of any active business workspaces first.
                  </p>
                </div>

                {!deleteOpen ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!isDbMode}
                    className="border-rose-500/40 text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
                    onClick={() => setDeleteOpen(true)}
                  >
                    Request Account Deletion
                  </Button>
                ) : (
                  <form onSubmit={handleDeleteAccount} className="space-y-3 rounded-xl border border-rose-500/30 bg-rose-500/5 p-4">
                    {deleteError && (
                      <p className="text-xs font-medium text-rose-600 dark:text-rose-300">{deleteError}</p>
                    )}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Input
                        type="password"
                        placeholder="Current password"
                        value={deletePassword}
                        onChange={(e) => setDeletePassword(e.target.value)}
                      />
                      <Input
                        placeholder="Type DELETE to confirm"
                        value={deleteConfirmText}
                        onChange={(e) => setDeleteConfirmText(e.target.value)}
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" disabled={deleting}>
                        {deleting ? 'Deleting...' : 'Confirm Account Deletion'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setDeleteOpen(false);
                          setDeleteError(null);
                          setDeletePassword('');
                          setDeleteConfirmText('');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                )}
              </Card>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
