import { loadServerEnv } from '../config/env';

export interface DeliveryStatus {
  configured: boolean;
  provider: 'resend' | 'twilio' | 'none';
  reason?: string;
}

export interface EmailSendResult {
  sent: boolean;
  configured: boolean;
  provider: 'resend' | 'none';
  reason?: string;
}

/**
 * Returns truthful email delivery infrastructure availability.
 * Never simulates email delivery when no provider key is configured.
 */
export function getEmailDeliveryStatus(): DeliveryStatus {
  const env = loadServerEnv();
  if (env.resendApiKey && env.emailFrom) {
    return { configured: true, provider: 'resend' };
  }
  return {
    configured: false,
    provider: 'none',
    reason: 'Configure RESEND_API_KEY and EMAIL_FROM on the backend to enable live email delivery.',
  };
}

/**
 * Returns truthful SMS delivery infrastructure availability.
 */
export function getSmsDeliveryStatus(): DeliveryStatus {
  const env = loadServerEnv();
  if (env.twilioAccountSid && env.twilioAuthToken && env.twilioFromNumber) {
    return { configured: true, provider: 'twilio' };
  }
  return {
    configured: false,
    provider: 'none',
    reason:
      'Configure TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER to enable SMS verification.',
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sends a real verification email via Resend HTTP API when configured.
 * Returns `{ sent: false, configured: false }` when email infrastructure is unavailable.
 */
export async function sendVerificationEmail(params: {
  to: string;
  fullName: string;
  verificationUrl: string;
  purpose: 'verify' | 'change_email';
}): Promise<EmailSendResult> {
  const env = loadServerEnv();
  if (!env.resendApiKey || !env.emailFrom) {
    return {
      sent: false,
      configured: false,
      provider: 'none',
      reason: 'EMAIL_DELIVERY_NOT_CONFIGURED',
    };
  }

  const subject =
    params.purpose === 'change_email'
      ? 'Confirm your new FinTrack email address'
      : 'Verify your FinTrack email address';
  const greeting = escapeHtml(params.fullName || 'there');
  const safeUrl = escapeHtml(params.verificationUrl);
  const html = [
    `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a">`,
    `<h2 style="margin:0 0 12px">${escapeHtml(subject)}</h2>`,
    `<p style="font-size:14px;line-height:1.6">Hi ${greeting},</p>`,
    `<p style="font-size:14px;line-height:1.6">Use the secure single-use link below to complete email verification. This link expires in 24 hours.</p>`,
    `<p style="margin:24px 0"><a href="${safeUrl}" style="background:#7c3aed;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block">Verify Email Address</a></p>`,
    `<p style="font-size:12px;color:#64748b">If you did not request this, you can safely ignore this message.</p>`,
    `</div>`,
  ].join('');
  const text = `${subject}\n\nHi ${params.fullName || 'there'},\n\nOpen this link to verify your email address (expires in 24 hours):\n${params.verificationUrl}\n\nIf you did not request this, ignore this message.`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.emailFrom,
        to: [params.to],
        subject,
        html,
        text,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        sent: false,
        configured: true,
        provider: 'resend',
        reason: `EMAIL_PROVIDER_HTTP_${res.status}`,
      };
    }
    return { sent: true, configured: true, provider: 'resend' };
  } catch {
    return {
      sent: false,
      configured: true,
      provider: 'resend',
      reason: 'EMAIL_PROVIDER_UNREACHABLE',
    };
  } finally {
    clearTimeout(timeout);
  }
}
