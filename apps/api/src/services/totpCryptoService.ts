import crypto from 'node:crypto';
import QRCode from 'qrcode';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_DIGITS = 6;
const TOTP_PERIOD_SECONDS = 30;
const TOTP_WINDOW_STEPS = 1;
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Encodes raw bytes to RFC 4648 Base32 (uppercase, no padding).
 */
export function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i += 1) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

/**
 * Decodes RFC 4648 Base32 (case-insensitive, ignores spaces/hyphens/padding).
 */
export function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s\-=]+/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error('Invalid Base32 character in TOTP secret.');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/**
 * Generates a 160-bit cryptographically random TOTP shared secret (Base32).
 */
export function generateTotpSecretBase32(): string {
  return encodeBase32(crypto.randomBytes(20));
}

/**
 * Builds a standard otpauth:// URI compatible with Google Authenticator,
 * Microsoft Authenticator, 1Password, Authy, and Apple Passwords.
 */
export function buildOtpAuthUri(params: {
  secretBase32: string;
  email: string;
  issuer?: string;
}): string {
  const issuer = (params.issuer ?? 'FinTrack').trim();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.email.trim())}`;
  const query = new URLSearchParams({
    secret: params.secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

/**
 * Generates a QR code Data URL locally without sending TOTP secrets to external APIs.
 */
export async function generateQrDataUrl(otpAuthUri: string): Promise<string> {
  return QRCode.toDataURL(otpAuthUri, {
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 240,
    color: {
      dark: '#0B0F26',
      light: '#FFFFFF',
    },
  });
}

/**
 * Computes the RFC 6238 6-digit TOTP code for a given 30-second time step.
 */
export function generateTotpCode(secretBase32: string, step: number): string {
  const key = decodeBase32(secretBase32);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(step)), 0);

  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 10 ** TOTP_DIGITS;
  return otp.toString().padStart(TOTP_DIGITS, '0');
}

/**
 * Verifies a 6-digit TOTP code in constant time across ±1 time step,
 * rejecting replayed codes where matchedStep <= lastUsedStep.
 */
export function verifyTotpCode(params: {
  secretBase32: string;
  code: string;
  lastUsedStep?: bigint | number | null;
  nowMs?: number;
}): { valid: boolean; matchedStep: bigint | null; replayed: boolean } {
  const normalizedCode = params.code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalizedCode)) {
    return { valid: false, matchedStep: null, replayed: false };
  }

  const nowMs = params.nowMs ?? Date.now();
  const currentStep = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  const lastStep =
    params.lastUsedStep === null || params.lastUsedStep === undefined
      ? null
      : BigInt(params.lastUsedStep);
  const candidateBuf = Buffer.from(normalizedCode, 'utf8');

  for (let delta = -TOTP_WINDOW_STEPS; delta <= TOTP_WINDOW_STEPS; delta += 1) {
    const step = currentStep + delta;
    if (step < 0) continue;
    const expected = generateTotpCode(params.secretBase32, step);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      candidateBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(candidateBuf, expectedBuf)
    ) {
      const stepBig = BigInt(step);
      if (lastStep !== null && stepBig <= lastStep) {
        return { valid: false, matchedStep: null, replayed: true };
      }
      return { valid: true, matchedStep: stepBig, replayed: false };
    }
  }

  return { valid: false, matchedStep: null, replayed: false };
}

function deriveAesKey(keyMaterial: string, saltInfo: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync('sha256', Buffer.from(keyMaterial, 'utf8'), Buffer.from('fintrack-2fa-v1'), Buffer.from(saltInfo), 32)
  );
}

/**
 * Encrypts sensitive authentication secrets (e.g. TOTP shared secrets) with AES-256-GCM.
 */
export function encryptSecret(plaintext: string, keyMaterial: string): string {
  const key = deriveAesKey(keyMaterial, 'totp-secret-encryption');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

/**
 * Decrypts AES-256-GCM secrets produced by encryptSecret.
 */
export function decryptSecret(payload: string, keyMaterial: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted secret format.');
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const key = deriveAesKey(keyMaterial, 'totp-secret-encryption');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ctB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

const RECOVERY_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates high-entropy human-readable one-time recovery codes (XXXX-XXXX).
 */
export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const bytes = crypto.randomBytes(8);
    let raw = '';
    for (let j = 0; j < 8; j += 1) {
      raw += RECOVERY_CHARS[bytes[j] % RECOVERY_CHARS.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

/**
 * Normalizes and hashes a one-time recovery code using SHA-256 for database storage.
 */
export function hashRecoveryCode(code: string): string {
  const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update(`fintrack-recovery-v1:${normalized}`).digest('hex');
}

/**
 * Issues a short-lived signed pre-authentication challenge token for 2FA verification.
 * Does NOT grant API access — only accepted by POST /auth/2fa/verify-login.
 */
export function issueTwoFactorChallengeToken(params: {
  userId: bigint;
  signingSecret: string;
  ttlMs?: number;
  nowMs?: number;
}): { token: string; expiresAt: Date } {
  const nowMs = params.nowMs ?? Date.now();
  const expiresAtMs = nowMs + (params.ttlMs ?? CHALLENGE_TTL_MS);
  const payload = Buffer.from(
    JSON.stringify({
      sub: params.userId.toString(),
      p: '2fa_challenge',
      jti: crypto.randomBytes(12).toString('base64url'),
      exp: expiresAtMs,
    })
  ).toString('base64url');
  const key = deriveAesKey(params.signingSecret, '2fa-login-challenge');
  const sig = crypto.createHmac('sha256', key).update(payload).digest('base64url');
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(expiresAtMs),
  };
}

/**
 * Verifies a 2FA pre-auth challenge token in constant time and enforces expiration.
 */
export function verifyTwoFactorChallengeToken(params: {
  token: string;
  signingSecret: string;
  nowMs?: number;
}): { valid: boolean; userId: bigint | null; jti: string | null } {
  const parts = params.token.trim().split('.');
  if (parts.length !== 2) {
    return { valid: false, userId: null, jti: null };
  }
  const [payload, sig] = parts;
  const key = deriveAesKey(params.signingSecret, '2fa-login-challenge');
  const expectedSig = crypto.createHmac('sha256', key).update(payload).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, userId: null, jti: null };
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      p?: string;
      jti?: string;
      exp?: number;
    };
    if (parsed.p !== '2fa_challenge' || !parsed.sub || !/^[1-9]\d{0,19}$/.test(parsed.sub)) {
      return { valid: false, userId: null, jti: null };
    }
    const nowMs = params.nowMs ?? Date.now();
    if (!parsed.exp || parsed.exp <= nowMs) {
      return { valid: false, userId: null, jti: null };
    }
    return {
      valid: true,
      userId: BigInt(parsed.sub),
      jti: parsed.jti ?? null,
    };
  } catch {
    return { valid: false, userId: null, jti: null };
  }
}

/**
 * Validates Indian PAN format (5 uppercase letters, 4 digits, 1 uppercase letter).
 */
export function validatePanFormat(rawPan: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = rawPan.trim().toUpperCase().replace(/\s+/g, '');
  if (!normalized) return { valid: true, normalized: '' };
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'PAN must match the 10-character format (e.g. ABCDE1234F).',
    };
  }
  return { valid: true, normalized };
}

/**
 * Computes effective idle timeout expiration capped by the absolute session expiry.
 */
export function computeIdleExpiry(params: {
  nowMs?: number;
  idleTimeoutMinutes: number;
  absoluteExpiresAt: Date;
}): Date {
  const nowMs = params.nowMs ?? Date.now();
  const clampedMinutes = [15, 30, 60, 120].includes(params.idleTimeoutMinutes)
    ? params.idleTimeoutMinutes
    : 60;
  const idleMs = nowMs + clampedMinutes * 60_000;
  return new Date(Math.min(idleMs, params.absoluteExpiresAt.getTime()));
}

/**
 * Checks whether a request should be treated as passive background polling
 * that must NOT extend an idle user session.
 */
export function isBackgroundPollingRequest(req: {
  method?: string;
  originalUrl?: string;
  path?: string;
  headers?: Record<string, string | string[] | undefined>;
}): boolean {
  const rawFlag = req.headers?.['x-fintrack-background'];
  const headerVal = Array.isArray(rawFlag) ? rawFlag[0] : rawFlag;
  if (typeof headerVal === 'string' && headerVal.toLowerCase() === 'true') {
    return true;
  }
  if (req.method?.toUpperCase() === 'GET') {
    const urlPath = (req.originalUrl || req.path || '').split('?')[0];
    if (
      urlPath.endsWith('/notifications') ||
      urlPath.endsWith('/health') ||
      urlPath.endsWith('/ready') ||
      urlPath.endsWith('/auth/sessions')
    ) {
      return true;
    }
  }
  return false;
}
