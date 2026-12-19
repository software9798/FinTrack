import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, MailCheck, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import {
  loginSchema,
  registerSchema,
} from '../../../api/src/validators/financeSchemas';
import { FinTrackLogo } from '../components/brand/FinTrackLogo';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { useFinanceStore } from '../hooks/useFinanceStore';
import { ApiClientError, financeApiClient } from '../services/financeApiClient';

export function LoginPage() {
  const {
    completeAuthenticatedSignIn,
    signInDemo,
    navigate,
    personalDataSource,
    authChecking,
  } = useFinanceStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Two-factor challenge state (issued only after valid password verification)
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [challengeEmail, setChallengeEmail] = useState('');
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        next[String(issue.path[0])] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    if (!authChecking && personalDataSource === 'local-workspace') {
      const displayName = parsed.data.email.split('@')[0] || 'Preview User';
      signInDemo(displayName, parsed.data.email);
      return;
    }
    setSubmitting(true);
    try {
      const res = await financeApiClient.login({
        email: parsed.data.email,
        password: parsed.data.password,
      });
      if (res.data && 'requiresTwoFactor' in res.data && res.data.requiresTwoFactor) {
        setChallengeToken(res.data.challengeToken);
        setChallengeEmail(res.data.user.email || parsed.data.email);
        setTotpCode('');
        setRecoveryCode('');
        setUseRecoveryCode(false);
        return;
      }
      const successData = res.data && !('requiresTwoFactor' in res.data) ? res.data : null;
      const fullName = successData?.user.profile?.fullName || parsed.data.email;
      await completeAuthenticatedSignIn(fullName, successData?.user.email || parsed.data.email);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'DATABASE_NOT_CONFIGURED') {
        const displayName = parsed.data.email.split('@')[0] || 'Preview User';
        signInDemo(displayName, parsed.data.email);
      } else if (err instanceof ApiClientError) {
        setErrors({ form: err.message });
      } else {
        setErrors({
          form:
            err instanceof Error
              ? err.message
              : 'Unable to reach FinTrack server. Please check your connection and try again.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    if (!useRecoveryCode && !/^\d{6}$/.test(totpCode.trim())) {
      setErrors({ code: 'Enter the 6-digit code from your authenticator app.' });
      return;
    }
    if (useRecoveryCode && recoveryCode.trim().length < 6) {
      setErrors({ code: 'Enter a valid single-use recovery code.' });
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const res = await financeApiClient.verifyTwoFactorLogin({
        challengeToken,
        ...(useRecoveryCode
          ? { recoveryCode: recoveryCode.trim().toUpperCase() }
          : { code: totpCode.trim() }),
      });
      const fullName = res.data?.user.profile?.fullName || challengeEmail || email;
      await completeAuthenticatedSignIn(fullName, res.data?.user.email || challengeEmail || email);
    } catch (err) {
      setErrors({
        form:
          err instanceof Error ? err.message : 'Unable to verify two-factor authentication code.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (challengeToken) {
    return (
      <div className="fintrack-canvas flex min-h-screen items-center justify-center p-4">
        <Card variant="hero" className="w-full max-w-md p-7">
          <div className="mb-5 flex justify-center">
            <FinTrackLogo />
          </div>
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-600 dark:text-cyan-300">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <h1 className="text-center text-xl font-bold text-slate-900 dark:text-white">
            Two-Factor Verification
          </h1>
          <p className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
            {useRecoveryCode
              ? `Enter a single-use recovery code for ${challengeEmail}`
              : `Enter the 6-digit code from your authenticator app for ${challengeEmail}`}
          </p>

          {errors.form && (
            <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
              {errors.form}
            </div>
          )}

          <form onSubmit={handleVerifyTwoFactor} className="mt-6 space-y-4" noValidate>
            {!useRecoveryCode ? (
              <div>
                <label
                  htmlFor="login-2fa-code"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Authenticator Code
                </label>
                <Input
                  id="login-2fa-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="000000"
                  maxLength={6}
                  className="text-center font-mono text-lg tracking-[0.35em]"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
                {errors.code && <p className="mt-1 text-xs text-rose-500">{errors.code}</p>}
              </div>
            ) : (
              <div>
                <label
                  htmlFor="login-2fa-recovery"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Recovery Code
                </label>
                <Input
                  id="login-2fa-recovery"
                  placeholder="XXXX-XXXX"
                  className="font-mono uppercase"
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                />
                {errors.code && <p className="mt-1 text-xs text-rose-500">{errors.code}</p>}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Verifying...' : 'Verify & Sign In'}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <div className="mt-5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={() => {
                setChallengeToken(null);
                setErrors({});
              }}
              className="inline-flex items-center gap-1 font-medium text-slate-600 hover:underline dark:text-slate-300 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setUseRecoveryCode((v) => !v);
                setErrors({});
              }}
              className="font-semibold text-violet-600 hover:underline dark:text-violet-300 cursor-pointer"
            >
              {useRecoveryCode ? 'Use authenticator code' : 'Use a recovery code'}
            </button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="fintrack-canvas flex min-h-screen items-center justify-center p-4">
      <Card variant="hero" className="w-full max-w-md p-7">
        <div className="mb-6 flex justify-center">
          <FinTrackLogo />
        </div>
        <h1 className="text-center text-xl font-bold text-slate-900 dark:text-white">
          Welcome back
        </h1>
        <p className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
          Sign in securely · Personal Finance opens by default after login
        </p>

        {errors.form && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
            {errors.form}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <label htmlFor="login-email" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Email Address
            </label>
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {errors.email && <p className="mt-1 text-xs text-rose-500">{errors.email}</p>}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Password
              </label>
              <button
                type="button"
                onClick={() => navigate('/forgot-password')}
                className="text-xs font-medium text-violet-600 hover:underline dark:text-violet-300 cursor-pointer"
              >
                Forgot password?
              </button>
            </div>
            <Input
              id="login-password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {errors.password && <p className="mt-1 text-xs text-rose-500">{errors.password}</p>}
          </div>

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? 'Signing in...' : 'Sign In to Personal Finance'}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </form>

        <div className="mt-5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={() => navigate('/verify-email')}
            className="font-medium text-slate-600 hover:underline dark:text-slate-300 cursor-pointer"
          >
            Verify email token
          </button>
          <span>
            New here?{' '}
            <button
              type="button"
              onClick={() => navigate('/register')}
              className="font-semibold text-violet-600 hover:underline dark:text-violet-300 cursor-pointer"
            >
              Create account
            </button>
          </span>
        </div>
      </Card>
    </div>
  );
}

export function RegisterPage() {
  const {
    completeAuthenticatedSignIn,
    signInDemo,
    navigate,
    personalDataSource,
    authChecking,
  } = useFinanceStore();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [workspaceType, setWorkspaceType] = useState<'personal' | 'business' | 'both'>('personal');
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = registerSchema.safeParse({
      fullName,
      email,
      password,
      workspaceType,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        next[String(issue.path[0])] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    if (!authChecking && personalDataSource === 'local-workspace') {
      signInDemo(parsed.data.fullName, parsed.data.email);
      return;
    }
    setSubmitting(true);
    try {
      const res = await financeApiClient.register({
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        password: parsed.data.password,
      });
      await completeAuthenticatedSignIn(
        res.data?.user.profile?.fullName || parsed.data.fullName,
        res.data?.user.email || parsed.data.email
      );
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'DATABASE_NOT_CONFIGURED') {
        signInDemo(parsed.data.fullName, parsed.data.email);
      } else if (err instanceof ApiClientError) {
        setErrors({ form: err.message });
      } else {
        setErrors({
          form:
            err instanceof Error
              ? err.message
              : 'Unable to reach FinTrack server. Please check your connection and try again.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fintrack-canvas flex min-h-screen items-center justify-center p-4">
      <Card variant="hero" className="w-full max-w-md p-7">
        <div className="mb-6 flex justify-center">
          <FinTrackLogo />
        </div>
        <h1 className="text-center text-xl font-bold text-slate-900 dark:text-white">
          Create your FinTrack account
        </h1>
        <p className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
          Automatically provisions your private Personal Finance workspace
        </p>

        {errors.form && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
            {errors.form}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <label htmlFor="reg-name" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Full Name
            </label>
            <Input
              id="reg-name"
              placeholder="Enter your full name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            {errors.fullName && <p className="mt-1 text-xs text-rose-500">{errors.fullName}</p>}
          </div>

          <div>
            <label htmlFor="reg-email" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Email Address
            </label>
            <Input
              id="reg-email"
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {errors.email && <p className="mt-1 text-xs text-rose-500">{errors.email}</p>}
          </div>

          <div>
            <label htmlFor="reg-password" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Password
            </label>
            <Input
              id="reg-password"
              type="password"
              placeholder="Min 8 chars, include letters & numbers"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {errors.password && <p className="mt-1 text-xs text-rose-500">{errors.password}</p>}
          </div>

          <div>
            <label htmlFor="reg-ws" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Primary Focus
            </label>
            <select
              id="reg-ws"
              value={workspaceType}
              onChange={(e) =>
                setWorkspaceType(e.target.value as 'personal' | 'business' | 'both')
              }
              className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
            >
              <option value="personal">Personal Finance (Default)</option>
              <option value="both">Personal + Business Workspaces</option>
              <option value="business">Personal + Add Business Later</option>
            </select>
          </div>

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? 'Provisioning Workspace...' : 'Create Account & Launch'}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">
          Already have an account?{' '}
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="font-semibold text-violet-600 hover:underline dark:text-violet-300 cursor-pointer"
          >
            Sign in
          </button>
        </p>
      </Card>
    </div>
  );
}

export function ForgotPasswordPage() {
  const { navigate, personalDataSource, authChecking } = useFinanceStore();
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.includes('@')) {
      toast.error('Enter a valid email address.');
      return;
    }
    if (!authChecking && personalDataSource === 'local-workspace') {
      setSubmitted(true);
      toast.success('Reset instructions prepared (connect the backend database for live reset tokens).');
      return;
    }
    setSubmitting(true);
    try {
      const res = await financeApiClient.forgotPassword(email.trim());
      setIssuedToken(res.data?.resetToken ?? null);
      setSubmitted(true);
      toast.success('Password reset instructions generated.');
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'DATABASE_NOT_CONFIGURED') {
        setSubmitted(true);
        toast.success('Reset instructions prepared (connect the backend database for live reset tokens).');
      } else if (err instanceof ApiClientError) {
        toast.error(err.message);
      } else {
        setSubmitted(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fintrack-canvas flex min-h-screen items-center justify-center p-4">
      <Card variant="hero" className="w-full max-w-md p-7">
        <div className="mb-5 flex justify-center">
          <FinTrackLogo />
        </div>
        <h1 className="text-center text-xl font-bold text-slate-900 dark:text-white">
          Reset your password
        </h1>
        <p className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
          Enter your account email to receive a single-use password reset token
        </p>

        {submitted ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-700 dark:text-emerald-300">
              <p className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4" />
                Reset request accepted
              </p>
              <p className="mt-1">
                If an active account matches {email}, a 1-hour reset token has been issued.
              </p>
              {issuedToken && (
                <p className="mt-2 break-all font-mono text-[11px] text-slate-900 dark:text-white">
                  Dev token: {issuedToken}
                </p>
              )}
            </div>
            <Button type="button" className="w-full" onClick={() => navigate('/reset-password')}>
              <KeyRound className="h-4 w-4" />
              Enter Reset Token
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="fp-email" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Account Email
              </label>
              <Input
                id="fp-email"
                type="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Requesting...' : 'Send Reset Token'}
            </Button>
          </form>
        )}

        <button
          type="button"
          onClick={() => navigate('/login')}
          className="mt-5 flex w-full items-center justify-center gap-1.5 text-xs font-medium text-violet-600 hover:underline dark:text-violet-300 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Sign In
        </button>
      </Card>
    </div>
  );
}

export function ResetPasswordPage() {
  const { navigate, personalDataSource, authChecking } = useFinanceStore();
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (token.trim().length < 16) {
      toast.error('Enter the full password reset token.');
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      toast.error('Password must be 8+ characters with at least one letter and one number.');
      return;
    }
    if (!authChecking && personalDataSource === 'local-workspace') {
      toast.success('Password reset verified (Demo Mode). Please sign in.');
      navigate('/login');
      return;
    }
    setSubmitting(true);
    try {
      await financeApiClient.resetPassword({ token: token.trim(), newPassword });
      toast.success('Password updated and all prior sessions revoked. Sign in with your new password.');
      navigate('/login');
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'DATABASE_NOT_CONFIGURED') {
        toast.success('Password reset verified (Demo Mode). Please sign in.');
        navigate('/login');
      } else if (err instanceof ApiClientError) {
        toast.error(err.message);
      } else {
        toast.error('Could not reset password.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fintrack-canvas flex min-h-screen items-center justify-center p-4">
      <Card variant="hero" className="w-full max-w-md p-7">
        <div className="mb-5 flex justify-center">
          <FinTrackLogo />
        </div>
        <h1 className="text-center text-xl font-bold text-slate-900 dark:text-white">
          Set a new password
        </h1>
        <p className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
          Completing reset automatically revokes all existing sessions
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="rp-token" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Reset Token
            </label>
            <Input
              id="rp-token"
              placeholder="rst_..."
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="rp-pw" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              New Password
            </label>
            <Input
              id="rp-pw"
              type="password"
              placeholder="Min 8 chars, include letters & numbers"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full" disabled={submitting}>
            <ShieldCheck className="h-4 w-4" />
            {submitting ? 'Updating...' : 'Update Password'}
          </Button>
        </form>

        <button
          type="button"
          onClick={() => navigate('/login')}
          className="mt-5 flex w-full items-center justify-center gap-1.5 text-xs font-medium text-violet-600 hover:underline dark:text-violet-300 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Sign In
        </button>
      </Card>
    </div>
  );
}

export function VerifyEmailPage() {
  const { navigate, markEmailVerified, personalDataSource, authChecking } = useFinanceStore();
  const [token, setToken] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (token.trim().length < 16) {
      toast.error('Enter the full email verification token.');
      return;
    }
    if (!authChecking && personalDataSource === 'local-workspace') {
      markEmailVerified();
      navigate('/dashboard');
      return;
    }
    setSubmitting(true);
    try {
      await financeApiClient.verifyEmail(token.trim());
      markEmailVerified();
      navigate('/dashboard');
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'DATABASE_NOT_CONFIGURED') {
        markEmailVerified();
        navigate('/dashboard');
      } else if (err instanceof ApiClientError) {
        toast.error(err.message);
      } else {
        toast.error('Verification failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fintrack-canvas flex min-h-screen items-center justify-center p-4">
      <Card variant="hero" className="w-full max-w-md p-7">
        <div className="mb-5 flex justify-center">
          <FinTrackLogo />
        </div>
        <h1 className="text-center text-xl font-bold text-slate-900 dark:text-white">
          Verify your email
        </h1>
        <p className="mt-1 text-center text-xs text-slate-500 dark:text-slate-400">
          Paste the verification token issued upon registration
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="ve-token" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Verification Token
            </label>
            <Input
              id="ve-token"
              placeholder="ver_..."
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full" disabled={submitting}>
            <MailCheck className="h-4 w-4" />
            {submitting ? 'Verifying...' : 'Confirm Email Address'}
          </Button>
        </form>

        <button
          type="button"
          onClick={() => navigate('/login')}
          className="mt-5 flex w-full items-center justify-center gap-1.5 text-xs font-medium text-violet-600 hover:underline dark:text-violet-300 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Sign In
        </button>
      </Card>
    </div>
  );
}
