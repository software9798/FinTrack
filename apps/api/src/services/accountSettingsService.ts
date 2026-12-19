import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { getPrismaClient } from '../config/database';
import { loadServerEnv } from '../config/env';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '../utils/appError';
import { canAccessWorkspaceRecord } from '../utils/rbac';
import {
  generateOpaqueToken,
  generateSessionToken,
  hashToken,
  verifyPassword,
} from '../utils/security';
import {
  getEmailDeliveryStatus,
  getSmsDeliveryStatus,
  sendVerificationEmail,
} from './deliveryChannelService';
import {
  assessLoginRiskIndicators,
  formatDeviceLabel,
  maskIpAddress,
} from './sessionMetadataService';
import { sanitizeAuditMetadata } from './systemSecurityService';
import {
  buildOtpAuthUri,
  computeIdleExpiry,
  decryptSecret,
  encryptSecret,
  generateQrDataUrl,
  generateRecoveryCodes,
  generateTotpSecretBase32,
  hashRecoveryCode,
  verifyTotpCode,
  verifyTwoFactorChallengeToken,
} from './totpCryptoService';
import type { SessionClientMeta } from './authWorkspaceService';

const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const RECOVERY_CODE_COUNT = 10;

async function emitNotificationSafe(
  prisma: ReturnType<typeof getPrismaClient>,
  params: {
    userId: bigint;
    workspaceId?: bigint | null;
    type: string;
    title: string;
    message: string;
    actionUrl?: string;
    metadataJson?: Prisma.InputJsonValue;
  }
): Promise<void> {
  const notifModel = (prisma as unknown as {
    notification?: { create?: (args: unknown) => Promise<unknown> };
  }).notification;
  if (!notifModel?.create) return;
  await notifModel
    .create({
      data: {
        userId: params.userId,
        workspaceId: params.workspaceId ?? null,
        type: params.type,
        title: params.title,
        message: params.message,
        actionUrl: params.actionUrl ?? '/settings',
      },
    })
    .catch(() => undefined);
}

/**
 * Loads the strictly authenticated user's profile, preferences, verification statuses,
 * and 2FA summary WITHOUT ever exposing password hashes, TOTP secrets, or recovery codes.
 */
export async function getFullUserProfile(userId: bigint) {
  const prisma = getPrismaClient();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      isActive: true,
      defaultWorkspaceId: true,
      emailVerifiedAt: true,
      phoneVerifiedAt: true,
      pendingEmail: true,
      lastLoginAt: true,
      twoFactorEnabled: true,
      twoFactorVerifiedAt: true,
      deletionRequestedAt: true,
      createdAt: true,
      profile: {
        select: {
          fullName: true,
          avatarUrl: true,
          phone: true,
          timezone: true,
          preferredCurrency: true,
          language: true,
          dateFormat: true,
          numberFormat: true,
          firstDayOfWeek: true,
          fiscalYearStartMonth: true,
          themePreference: true,
          idleTimeoutMinutes: true,
          loginAlertsEnabled: true,
          aiContextEnabled: true,
          notificationPrivacyMode: true,
          planTier: true,
          updatedAt: true,
        },
      },
    },
  });

  if (!user) {
    throw new NotFoundError('User account not found.');
  }

  let recoveryCodesRemaining = 0;
  if (user.twoFactorEnabled) {
    const rcModel = (prisma as unknown as {
      twoFactorRecoveryCode?: { count?: (args: unknown) => Promise<number> };
    }).twoFactorRecoveryCode;
    if (rcModel?.count) {
      recoveryCodesRemaining = await rcModel
        .count({
          where: { userId, usedAt: null },
        })
        .catch(() => 0);
    }
  }

  const emailDelivery = getEmailDeliveryStatus();
  const smsDelivery = getSmsDeliveryStatus();

  return {
    id: user.id.toString(),
    email: user.email,
    pendingEmail: user.pendingEmail ?? null,
    isActive: user.isActive,
    emailVerified: user.emailVerifiedAt !== null,
    emailVerifiedAt: user.emailVerifiedAt,
    phoneVerified: user.phoneVerifiedAt !== null,
    phoneVerifiedAt: user.phoneVerifiedAt,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    deletionRequestedAt: user.deletionRequestedAt,
    twoFactorEnabled: user.twoFactorEnabled,
    twoFactorVerifiedAt: user.twoFactorVerifiedAt,
    recoveryCodesRemaining,
    emailDeliveryConfigured: emailDelivery.configured,
    smsDeliveryConfigured: smsDelivery.configured,
    emailDeliveryReason: emailDelivery.reason ?? null,
    smsDeliveryReason: smsDelivery.reason ?? null,
    profile: {
      fullName: user.profile?.fullName ?? '',
      avatarUrl: user.profile?.avatarUrl ?? null,
      phone: user.profile?.phone ?? '',
      timezone: user.profile?.timezone ?? 'Asia/Kolkata',
      preferredCurrency: user.profile?.preferredCurrency ?? 'INR',
      language: user.profile?.language ?? 'en-IN',
      dateFormat: user.profile?.dateFormat ?? 'DD/MM/YYYY',
      numberFormat: user.profile?.numberFormat ?? 'en-IN',
      firstDayOfWeek: user.profile?.firstDayOfWeek ?? 1,
      fiscalYearStartMonth: user.profile?.fiscalYearStartMonth ?? 4,
      themePreference: (user.profile?.themePreference ?? 'dark') as 'dark' | 'light' | 'system',
      idleTimeoutMinutes: user.profile?.idleTimeoutMinutes ?? 60,
      loginAlertsEnabled: user.profile?.loginAlertsEnabled ?? true,
      aiContextEnabled: user.profile?.aiContextEnabled ?? true,
      notificationPrivacyMode: user.profile?.notificationPrivacyMode ?? false,
      planTier: user.profile?.planTier ?? 'FREE',
      updatedAt: user.profile?.updatedAt ?? null,
    },
  };
}

export interface FullProfilePatch {
  fullName?: string;
  phone?: string;
  timezone?: string;
  preferredCurrency?: string;
  language?: string;
  dateFormat?: string;
  numberFormat?: string;
  firstDayOfWeek?: number;
  fiscalYearStartMonth?: number;
  themePreference?: 'dark' | 'light' | 'system';
  idleTimeoutMinutes?: number;
  loginAlertsEnabled?: boolean;
  aiContextEnabled?: boolean;
  notificationPrivacyMode?: boolean;
  avatarUrl?: string | null;
}

/**
 * Updates only the authenticated user's profile and preferences.
 * Changing phone resets `phoneVerifiedAt` so an unverified number is never shown as verified.
 */
export async function updateFullUserProfile(
  userId: bigint,
  patch: FullProfilePatch,
  meta?: { ipAddress?: string | null; userAgent?: string | null }
) {
  const prisma = getPrismaClient();
  const existingUser = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: true },
  });
  if (!existingUser) {
    throw new NotFoundError('User account not found.');
  }

  const normalizedPhone = patch.phone !== undefined ? patch.phone.trim() || null : undefined;
  const phoneChanged =
    normalizedPhone !== undefined && normalizedPhone !== (existingUser.profile?.phone ?? null);

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const profileUpdate: Prisma.UserProfileUpdateInput = {
      ...(patch.fullName !== undefined ? { fullName: patch.fullName.trim() } : {}),
      ...(normalizedPhone !== undefined ? { phone: normalizedPhone } : {}),
      ...(patch.timezone !== undefined ? { timezone: patch.timezone.trim() } : {}),
      ...(patch.preferredCurrency !== undefined
        ? { preferredCurrency: patch.preferredCurrency.toUpperCase() }
        : {}),
      ...(patch.language !== undefined ? { language: patch.language } : {}),
      ...(patch.dateFormat !== undefined ? { dateFormat: patch.dateFormat } : {}),
      ...(patch.numberFormat !== undefined ? { numberFormat: patch.numberFormat } : {}),
      ...(patch.firstDayOfWeek !== undefined ? { firstDayOfWeek: patch.firstDayOfWeek } : {}),
      ...(patch.fiscalYearStartMonth !== undefined
        ? { fiscalYearStartMonth: patch.fiscalYearStartMonth }
        : {}),
      ...(patch.themePreference !== undefined ? { themePreference: patch.themePreference } : {}),
      ...(patch.idleTimeoutMinutes !== undefined
        ? { idleTimeoutMinutes: patch.idleTimeoutMinutes }
        : {}),
      ...(patch.loginAlertsEnabled !== undefined
        ? { loginAlertsEnabled: patch.loginAlertsEnabled }
        : {}),
      ...(patch.aiContextEnabled !== undefined ? { aiContextEnabled: patch.aiContextEnabled } : {}),
      ...(patch.notificationPrivacyMode !== undefined
        ? { notificationPrivacyMode: patch.notificationPrivacyMode }
        : {}),
      ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
    };

    await tx.userProfile.upsert({
      where: { userId },
      update: profileUpdate,
      create: {
        userId,
        fullName: patch.fullName?.trim() || existingUser.email.split('@')[0],
        phone: normalizedPhone ?? null,
        timezone: patch.timezone?.trim() || 'Asia/Kolkata',
        preferredCurrency: patch.preferredCurrency?.toUpperCase() || 'INR',
        language: patch.language ?? 'en-IN',
        dateFormat: patch.dateFormat ?? 'DD/MM/YYYY',
        numberFormat: patch.numberFormat ?? 'en-IN',
        firstDayOfWeek: patch.firstDayOfWeek ?? 1,
        fiscalYearStartMonth: patch.fiscalYearStartMonth ?? 4,
        themePreference: patch.themePreference ?? 'dark',
        idleTimeoutMinutes: patch.idleTimeoutMinutes ?? 60,
        loginAlertsEnabled: patch.loginAlertsEnabled ?? true,
        aiContextEnabled: patch.aiContextEnabled ?? true,
        notificationPrivacyMode: patch.notificationPrivacyMode ?? false,
        avatarUrl: patch.avatarUrl ?? null,
      },
    });

    if (phoneChanged) {
      await tx.user.update({
        where: { id: userId },
        data: { phoneVerifiedAt: null },
      });
    }

    await tx.auditLog.create({
      data: {
        workspaceId: null,
        userId,
        action: 'SETTINGS_UPDATED',
        entityType: 'UserProfile',
        entityId: userId.toString(),
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        afterJson: sanitizeAuditMetadata({
          changedFields: Object.keys(patch),
          phoneVerificationReset: phoneChanged,
        }) as Prisma.InputJsonValue,
      },
    });
  });

  return getFullUserProfile(userId);
}

// ============================================================================
// REAL EMAIL VERIFICATION & EMAIL CHANGE (TRUTHFUL DELIVERY STATUS)
// ============================================================================

export async function sendOrPrepareEmailVerification(userId: bigint) {
  const prisma = getPrismaClient();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: true },
  });
  if (!user) throw new NotFoundError('User account not found.');

  if (user.emailVerifiedAt && !user.pendingEmail) {
    return {
      alreadyVerified: true,
      verifiedAt: user.emailVerifiedAt,
      deliveryConfigured: getEmailDeliveryStatus().configured,
      sent: false,
    };
  }

  const targetEmail = user.pendingEmail ?? user.email;
  const purpose = user.pendingEmail ? 'change_email' : 'verify';
  const rawToken = generateOpaqueToken('ver');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + EMAIL_VERIFY_TTL_MS);

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.authToken.updateMany({
      where: { userId, purpose: 'EMAIL_VERIFICATION', consumedAt: null },
      data: { consumedAt: new Date() },
    });
    await tx.authToken.create({
      data: {
        userId,
        purpose: 'EMAIL_VERIFICATION',
        tokenHash,
        expiresAt,
      },
    });
  });

  const env = loadServerEnv();
  const baseUrl = env.appUrl || 'http://localhost:3000';
  const verifyUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(rawToken)}`;
  const delivery = await sendVerificationEmail({
    to: targetEmail,
    fullName: user.profile?.fullName ?? '',
    verificationUrl: verifyUrl,
    purpose,
  });

  return {
    alreadyVerified: false,
    sent: delivery.sent,
    deliveryConfigured: delivery.configured,
    provider: delivery.provider,
    reason: delivery.reason ?? null,
    expiresAt,
    targetEmail,
  };
}

export async function requestEmailChange(
  userId: bigint,
  input: { newEmail: string; currentPassword: string },
  meta?: { ipAddress?: string | null; userAgent?: string | null }
) {
  const prisma = getPrismaClient();
  const normalizedNewEmail = input.newEmail.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: true },
  });
  if (!user) throw new NotFoundError('User account not found.');

  const validPw = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!validPw) {
    throw new UnauthorizedError('Current password is incorrect.');
  }

  if (normalizedNewEmail === user.email) {
    throw new BadRequestError('New email must be different from your current email address.');
  }

  const taken = await prisma.user.findUnique({ where: { email: normalizedNewEmail } });
  if (taken) {
    throw new ConflictError('An account with that email address already exists.');
  }

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.user.update({
      where: { id: userId },
      data: { pendingEmail: normalizedNewEmail },
    });
    await tx.auditLog.create({
      data: {
        workspaceId: null,
        userId,
        action: 'EMAIL_CHANGE_REQUESTED',
        entityType: 'User',
        entityId: userId.toString(),
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        afterJson: { pendingEmailDomain: normalizedNewEmail.split('@')[1] ?? '' },
      },
    });
  });

  const verification = await sendOrPrepareEmailVerification(userId);
  return {
    pendingEmail: normalizedNewEmail,
    verification,
  };
}

export async function confirmEmailTokenAndPromote(rawToken: string) {
  const prisma = getPrismaClient();
  const tokenHash = hashToken(rawToken.trim());
  const now = new Date();

  const record = await prisma.authToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (
    !record ||
    record.purpose !== 'EMAIL_VERIFICATION' ||
    record.consumedAt !== null ||
    record.expiresAt.getTime() <= now.getTime()
  ) {
    throw new BadRequestError('Email verification link is invalid or has expired.');
  }

  const promotingEmail = record.user.pendingEmail?.trim().toLowerCase() || null;

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    if (promotingEmail) {
      const taken = await tx.user.findUnique({ where: { email: promotingEmail } });
      if (taken && taken.id !== record.userId) {
        throw new ConflictError('That email address is already registered to another account.');
      }
    }

    await tx.authToken.update({
      where: { id: record.id },
      data: { consumedAt: now },
    });
    await tx.user.update({
      where: { id: record.userId },
      data: {
        emailVerifiedAt: now,
        ...(promotingEmail ? { email: promotingEmail, pendingEmail: null } : {}),
      },
    });
    await tx.auditLog.create({
      data: {
        workspaceId: null,
        userId: record.userId,
        action: promotingEmail ? 'EMAIL_CHANGED' : 'EMAIL_VERIFIED',
        entityType: 'User',
        entityId: record.userId.toString(),
        afterJson: { verifiedAt: now.toISOString(), promotedPendingEmail: Boolean(promotingEmail) },
      },
    });
  });

  return {
    verified: true,
    verifiedAt: now,
    emailChanged: Boolean(promotingEmail),
  };
}

// ============================================================================
// REAL TOTP TWO-FACTOR AUTHENTICATION (AES-256-GCM + RECOVERY CODES)
// ============================================================================

export async function startTwoFactorEnrollment(userId: bigint, currentPassword: string) {
  const prisma = getPrismaClient();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('User account not found.');

  const validPw = await verifyPassword(currentPassword, user.passwordHash);
  if (!validPw) {
    throw new UnauthorizedError('Current password is incorrect.');
  }

  if (user.twoFactorEnabled) {
    throw new ConflictError('Two-factor authentication is already enabled on this account.');
  }

  const secretBase32 = generateTotpSecretBase32();
  const env = loadServerEnv();
  const encrypted = encryptSecret(secretBase32, env.totpEncryptionKey);
  const otpAuthUri = buildOtpAuthUri({ secretBase32, email: user.email, issuer: 'FinTrack' });
  const qrCodeDataUrl = await generateQrDataUrl(otpAuthUri);

  await prisma.user.update({
    where: { id: userId },
    data: {
      twoFactorPendingSecretEnc: encrypted,
      // Explicitly keep twoFactorEnabled=false until 6-digit confirmation succeeds
      twoFactorEnabled: false,
    },
  });

  return {
    qrCodeDataUrl,
    manualKey: secretBase32,
    otpAuthUri,
    issuer: 'FinTrack',
  };
}

export async function confirmTwoFactorEnrollment(
  userId: bigint,
  code: string,
  meta?: { ipAddress?: string | null; userAgent?: string | null }
) {
  const prisma = getPrismaClient();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('User account not found.');
  if (!user.twoFactorPendingSecretEnc) {
    throw new BadRequestError('No pending two-factor setup found. Start enrollment again.');
  }

  const env = loadServerEnv();
  const secretBase32 = decryptSecret(user.twoFactorPendingSecretEnc, env.totpEncryptionKey);
  const check = verifyTotpCode({ secretBase32, code });
  if (!check.valid || check.matchedStep === null) {
    throw new UnauthorizedError(
      check.replayed
        ? 'This verification code was already used. Wait for the next 6-digit code.'
        : 'Invalid 6-digit authenticator code. Verify your device clock and try again.'
    );
  }

  const plainCodes = generateRecoveryCodes(RECOVERY_CODE_COUNT);
  const now = new Date();

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: true,
        twoFactorSecretEnc: user.twoFactorPendingSecretEnc,
        twoFactorPendingSecretEnc: null,
        twoFactorVerifiedAt: now,
        twoFactorLastUsedStep: check.matchedStep,
      },
    });
    await tx.twoFactorRecoveryCode.deleteMany({ where: { userId } });
    await tx.twoFactorRecoveryCode.createMany({
      data: plainCodes.map((raw) => ({
        userId,
        codeHash: hashRecoveryCode(raw),
      })),
    });
    await tx.auditLog.create({
      data: {
        workspaceId: null,
        userId,
        action: 'TWO_FACTOR_ENABLED',
        entityType: 'User',
        entityId: userId.toString(),
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        afterJson: { method: 'TOTP', recoveryCodesIssued: plainCodes.length },
      },
    });
  });

  await emitNotificationSafe(prisma, {
    userId,
    type: 'SECURITY_TWO_FACTOR_CHANGED',
    title: 'Two-factor authentication enabled',
    message:
      'Authenticator app verification (TOTP) is now active on your FinTrack account. Store your one-time recovery codes safely.',
    actionUrl: '/settings',
  });

  return {
    enabled: true,
    verifiedAt: now,
    recoveryCodes: plainCodes,
  };
}

export async function regenerateTwoFactorRecoveryCodes(
  userId: bigint,
  currentPassword: string,
  meta?: { ipAddress?: string | null; userAgent?: string | null }
) {
  const prisma = getPrismaClient();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('User account not found.');

  const validPw = await verifyPassword(currentPassword, user.passwordHash);
  if (!validPw) throw new UnauthorizedError('Current password is incorrect.');
  if (!user.twoFactorEnabled) {
    throw new BadRequestError('Two-factor authentication is not enabled.');
  }

  const plainCodes = generateRecoveryCodes(RECOVERY_CODE_COUNT);
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.twoFactorRecoveryCode.deleteMany({ where: { userId } });
    await tx.twoFactorRecoveryCode.createMany({
      data: plainCodes.map((raw) => ({
        userId,
        codeHash: hashRecoveryCode(raw),
      })),
    });
    await tx.auditLog.create({
      data: {
        workspaceId: null,
        userId,
        action: 'TWO_FACTOR_RECOVERY_REGENERATED',
        entityType: 'User',
        entityId: userId.toString(),
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        afterJson: { recoveryCodesIssued: plainCodes.length },
      },
    });
  });

  return { recoveryCodes: plainCodes };
}

async function consumeTotpOrRecoveryCode(params: {
  prisma: ReturnType<typeof getPrismaClient>;
  user: {
    id: bigint;
    twoFactorSecretEnc: string | null;
    twoFactorLastUsedStep: bigint | null;
  };
  code?: string;
  recoveryCode?: string;
}): Promise<{ method: 'TOTP' | 'RECOVERY_CODE'; matchedStep: bigint | null; usedRecoveryId: bigint | null }> {
  const env = loadServerEnv();

  if (params.code) {
    if (!params.user.twoFactorSecretEnc) {
      throw new UnauthorizedError('Two-factor authenticator secret is unavailable.');
    }
    const secretBase32 = decryptSecret(params.user.twoFactorSecretEnc, env.totpEncryptionKey);
    const check = verifyTotpCode({
      secretBase32,
      code: params.code,
      lastUsedStep: params.user.twoFactorLastUsedStep,
    });
    if (!check.valid || check.matchedStep === null) {
      throw new UnauthorizedError(
        check.replayed
          ? 'This authenticator code was already used. Please enter the next 6-digit code.'
          : 'Invalid 6-digit authenticator code.',
        'INVALID_2FA_CODE'
      );
    }
    return { method: 'TOTP', matchedStep: check.matchedStep, usedRecoveryId: null };
  }

  if (params.recoveryCode) {
    const codeHash = hashRecoveryCode(params.recoveryCode);
    const match = await params.prisma.twoFactorRecoveryCode.findFirst({
      where: { userId: params.user.id, codeHash, usedAt: null },
    });
    if (!match) {
      throw new UnauthorizedError(
        'Invalid or already-used recovery code.',
        'INVALID_RECOVERY_CODE'
      );
    }
    return { method: 'RECOVERY_CODE', matchedStep: null, usedRecoveryId: match.id };
  }

  throw new BadRequestError('Provide a 6-digit authenticator code or recovery code.');
}

export async function disableTwoFactor(
  userId: bigint,
  input: { currentPassword: string; code?: string; recoveryCode?: string },
  meta?: { ipAddress?: string | null; userAgent?: string | null }
) {
  const prisma = getPrismaClient();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('User account not found.');

  const validPw = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!validPw) throw new UnauthorizedError('Current password is incorrect.');
  if (!user.twoFactorEnabled) {
    return { disabled: true, alreadyDisabled: true };
  }

  const verified = await consumeTotpOrRecoveryCode({
    prisma,
    user,
    code: input.code,
    recoveryCode: input.recoveryCode,
  });

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: false,
        twoFactorSecretEnc: null,
        twoFactorPendingSecretEnc: null,
        twoFactorVerifiedAt: null,
        twoFactorLastUsedStep: null,
      },
    });
    await tx.twoFactorRecoveryCode.deleteMany({ where: { userId } });
    await tx.auditLog.create({
      data: {
        workspaceId: null,
        userId,
        action: 'TWO_FACTOR_DISABLED',
        entityType: 'User',
        entityId: userId.toString(),
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        afterJson: { methodVerified: verified.method },
      },
    });
  });

  await emitNotificationSafe(prisma, {
    userId,
    type: 'SECURITY_TWO_FACTOR_CHANGED',
    title: 'Two-factor authentication disabled',
    message:
      'Authenticator app verification was removed from your FinTrack account. If you did not do this, change your password immediately.',
    actionUrl: '/security',
  });

  return { disabled: true, alreadyDisabled: false };
}

export async function completeTwoFactorLogin(
  input: { challengeToken: string; code?: string; recoveryCode?: string },
  meta: SessionClientMeta
) {
  const prisma = getPrismaClient();
  const env = loadServerEnv();
  const challenge = verifyTwoFactorChallengeToken({
    token: input.challengeToken,
    signingSecret: env.sessionSigningSecret,
  });

  if (!challenge.valid || challenge.userId === null) {
    throw new UnauthorizedError(
      'Your two-factor sign-in challenge has expired. Please sign in again.',
      'INVALID_2FA_CHALLENGE'
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: challenge.userId },
    include: { profile: true },
  });
  if (!user || !user.isActive || !user.twoFactorEnabled) {
    throw new UnauthorizedError('Unable to complete two-factor verification.');
  }

  const verified = await consumeTotpOrRecoveryCode({
    prisma,
    user,
    code: input.code,
    recoveryCode: input.recoveryCode,
  });

  const previousSessions = await prisma.userSession
    .findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        deviceType: true,
        osName: true,
        browserName: true,
        ipAddress: true,
        approxLocation: true,
      },
    })
    .catch(() => []);

  const risk = assessLoginRiskIndicators(
    {
      deviceType: meta.deviceType ?? 'unknown',
      deviceVendor: meta.deviceVendor ?? null,
      deviceModel: meta.deviceModel ?? null,
      osName: meta.osName ?? null,
      osVersion: meta.osVersion ?? null,
      browserName: meta.browserName ?? null,
      browserVersion: meta.browserVersion ?? null,
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null,
      approxLocation: meta.approxLocation ?? null,
    },
    previousSessions.map((ps) => ({
      deviceType: ps.deviceType ?? 'unknown',
      osName: ps.osName ?? null,
      browserName: ps.browserName ?? null,
      ipAddress: ps.ipAddress ?? null,
      approxLocation: ps.approxLocation ?? null,
    }))
  );

  const now = new Date();
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const absoluteExpiresAt = new Date(now.getTime() + env.sessionTtlHours * 3600 * 1000);
  const idleExpiresAt = computeIdleExpiry({
    nowMs: now.getTime(),
    idleTimeoutMinutes: user.profile?.idleTimeoutMinutes ?? 60,
    absoluteExpiresAt,
  });

  const session = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    if (verified.method === 'TOTP' && verified.matchedStep !== null) {
      await tx.user.update({
        where: { id: user.id },
        data: { twoFactorLastUsedStep: verified.matchedStep, lastLoginAt: now },
      });
    } else if (verified.usedRecoveryId !== null) {
      const updatedRc = await tx.twoFactorRecoveryCode.updateMany({
        where: { id: verified.usedRecoveryId, usedAt: null },
        data: { usedAt: now },
      });
      if (updatedRc.count === 0) {
        throw new UnauthorizedError('This recovery code has already been used.');
      }
      await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: now } });
    }

    const created = await tx.userSession.create({
      data: {
        userId: user.id,
        tokenHash,
        deviceName: null,
        deviceType: meta.deviceType ?? 'unknown',
        deviceVendor: meta.deviceVendor ?? null,
        deviceModel: meta.deviceModel ?? null,
        osName: meta.osName ?? null,
        osVersion: meta.osVersion ?? null,
        browserName: meta.browserName ?? null,
        browserVersion: meta.browserVersion ?? null,
        ipAddress: meta.ipAddress ?? null,
        approxLocation: meta.approxLocation ?? null,
        userAgent: meta.userAgent ?? null,
        lastActiveAt: now,
        lastUserActivityAt: now,
        idleExpiresAt,
        expiresAt: absoluteExpiresAt,
      },
    });

    await tx.auditLog.create({
      data: {
        workspaceId: null,
        userId: user.id,
        action: 'LOGIN_SUCCESS',
        entityType: 'UserSession',
        entityId: created.id.toString(),
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        afterJson: sanitizeAuditMetadata({
          sessionId: created.id.toString(),
          twoFactorMethod: verified.method,
          deviceType: created.deviceType,
          osName: created.osName,
          browserName: created.browserName,
          riskIndicators: risk.reasons,
        }) as Prisma.InputJsonValue,
      },
    });

    return created;
  });

  if (user.profile?.loginAlertsEnabled !== false && (risk.isNewDevice || risk.isUnrecognizedBrowserOrOs)) {
    const label = formatDeviceLabel({
      browserName: meta.browserName ?? null,
      osName: meta.osName ?? null,
      deviceType: meta.deviceType ?? 'unknown',
    });
    await emitNotificationSafe(prisma, {
      userId: user.id,
      type: risk.isNewDevice ? 'SECURITY_NEW_DEVICE' : 'SECURITY_UNRECOGNIZED_BROWSER',
      title: risk.isNewDevice ? 'New device sign-in' : 'Sign-in from an unrecognized browser or OS',
      message: `Your account signed in with 2FA from ${label} (IP ${maskIpAddress(meta.ipAddress)}).`,
      actionUrl: '/security',
    });
  }

  const memberships = await prisma.workspaceMember.findMany({
    where: {
      userId: user.id,
      status: 'ACTIVE',
      workspace: { isActive: true, archivedAt: null },
    },
    include: { workspace: { include: { business: true } } },
    orderBy: [{ workspace: { type: 'asc' } }, { joinedAt: 'asc' }],
  });

  const workspaces = memberships
    .filter((m) =>
      canAccessWorkspaceRecord({
        workspaceType: m.workspace.type,
        workspaceOwnerId: m.workspace.ownerId,
        requestingUserId: user.id,
        membershipStatus: m.status,
        workspaceActive: m.workspace.isActive,
        workspaceArchivedAt: m.workspace.archivedAt,
      })
    )
    .map((m) => ({
      ...m.workspace,
      memberRole: m.role,
    }));

  const defaultWorkspace =
    workspaces.find((w) => w.type === 'PERSONAL' && w.ownerId === user.id) ??
    workspaces.find((w) => user.defaultWorkspaceId && w.id === user.defaultWorkspaceId) ??
    workspaces[0] ??
    null;

  return {
    token: rawToken,
    sessionId: session.id,
    expiresAt: absoluteExpiresAt,
    defaultWorkspace,
    user: {
      id: user.id,
      email: user.email,
      emailVerifiedAt: user.emailVerifiedAt,
      defaultWorkspaceId: defaultWorkspace?.id ?? user.defaultWorkspaceId,
      profile: user.profile,
    },
    workspaces,
  };
}

// ============================================================================
// PERSONAL DATA EXPORT & GUARDED ACCOUNT DELETION
// ============================================================================

export async function exportPersonalAccountData(
  userId: bigint,
  meta?: { ipAddress?: string | null; userAgent?: string | null }
) {
  const prisma = getPrismaClient();
  const profile = await getFullUserProfile(userId);
  const personalWs = await prisma.workspace.findFirst({
    where: { ownerId: userId, type: 'PERSONAL', isActive: true, archivedAt: null },
  });

  const accounts = personalWs
    ? await prisma.account.findMany({ where: { workspaceId: personalWs.id } })
    : [];
  const transactions = personalWs
    ? await prisma.transaction.findMany({
        where: { workspaceId: personalWs.id },
        orderBy: { transactionDate: 'desc' },
        take: 1000,
      })
    : [];
  const budgets = personalWs
    ? await prisma.budget.findMany({ where: { workspaceId: personalWs.id } })
    : [];
  const savingsGoals = personalWs
    ? await prisma.savingsGoal.findMany({ where: { workspaceId: personalWs.id } })
    : [];
  const bills = personalWs
    ? await prisma.bill.findMany({ where: { workspaceId: personalWs.id } })
    : [];

  await prisma.auditLog
    .create({
      data: {
        workspaceId: personalWs?.id ?? null,
        userId,
        action: 'DATA_EXPORTED',
        entityType: 'UserAccount',
        entityId: userId.toString(),
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        afterJson: {
          accountsCount: accounts.length,
          transactionsCount: transactions.length,
          budgetsCount: budgets.length,
          goalsCount: savingsGoals.length,
        },
      },
    })
    .catch(() => undefined);

  return {
    exportedAt: new Date().toISOString(),
    account: {
      id: profile.id,
      email: profile.email,
      emailVerified: profile.emailVerified,
      phoneVerified: profile.phoneVerified,
      createdAt: profile.createdAt,
      lastLoginAt: profile.lastLoginAt,
      twoFactorEnabled: profile.twoFactorEnabled,
      profile: profile.profile,
    },
    personalWorkspace: personalWs
      ? { id: personalWs.id.toString(), name: personalWs.name, currencyCode: personalWs.currencyCode }
      : null,
    accounts,
    transactions,
    budgets,
    savingsGoals,
    bills,
  };
}

export async function exportBusinessWorkspaceData(
  workspaceId: bigint,
  userId: bigint,
  meta?: { ipAddress?: string | null; userAgent?: string | null }
) {
  const prisma = getPrismaClient();
  const business = await prisma.business.findUnique({ where: { workspaceId } });
  if (!business) throw new NotFoundError('Business profile not found.');

  const [accounts, customers, vendors, products, invoices, bills] = await Promise.all([
    prisma.account.findMany({ where: { workspaceId } }),
    prisma.customer.findMany({ where: { workspaceId } }),
    prisma.vendor.findMany({ where: { workspaceId } }),
    prisma.product.findMany({ where: { workspaceId } }),
    prisma.invoice.findMany({ where: { workspaceId }, take: 500, orderBy: { issueDate: 'desc' } }),
    prisma.bill.findMany({ where: { workspaceId }, take: 500, orderBy: { dueDate: 'desc' } }),
  ]);

  await prisma.auditLog
    .create({
      data: {
        workspaceId,
        userId,
        action: 'DATA_EXPORTED',
        entityType: 'BusinessWorkspace',
        entityId: business.id.toString(),
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        afterJson: {
          accountsCount: accounts.length,
          customersCount: customers.length,
          vendorsCount: vendors.length,
          invoicesCount: invoices.length,
        },
      },
    })
    .catch(() => undefined);

  return {
    exportedAt: new Date().toISOString(),
    business: {
      id: business.id.toString(),
      workspaceId: business.workspaceId.toString(),
      displayName: business.displayName,
      legalName: business.legalName,
      businessType: business.businessType,
      industry: business.industry,
      taxId: business.taxId,
      panNumber: business.panNumber,
      baseCurrency: business.baseCurrency,
      fiscalYearStartMonth: business.fiscalYearStartMonth,
    },
    accounts,
    customers,
    vendors,
    products,
    invoices,
    bills,
  };
}

export async function requestAccountDeletion(
  userId: bigint,
  input: { currentPassword: string; confirmation: string },
  meta?: { ipAddress?: string | null; userAgent?: string | null }
) {
  const prisma = getPrismaClient();
  if (input.confirmation !== 'DELETE') {
    throw new BadRequestError('Type DELETE exactly to confirm account deletion.');
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('User account not found.');

  const validPw = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!validPw) throw new UnauthorizedError('Current password is incorrect.');

  // Safeguard: prevent deleting an account while still owning active business workspaces
  const ownedActiveBusinesses = await prisma.workspace.findMany({
    where: { ownerId: userId, type: 'BUSINESS', isActive: true, archivedAt: null },
    select: { id: true, name: true },
  });
  if (ownedActiveBusinesses.length > 0) {
    throw new ConflictError(
      `Archive or transfer ownership of your active business workspace(s) before deleting your account: ${ownedActiveBusinesses
        .map((b) => b.name)
        .join(', ')}.`,
      'ACTIVE_OWNED_BUSINESSES'
    );
  }

  const now = new Date();
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        isActive: false,
        deletionRequestedAt: now,
      },
    });
    await tx.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now, revocationReason: 'ACCOUNT_DELETION_REQUESTED' },
    });
    await tx.auditLog.create({
      data: {
        workspaceId: null,
        userId,
        action: 'ACCOUNT_DELETION_REQUESTED',
        entityType: 'User',
        entityId: userId.toString(),
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        afterJson: { requestedAt: now.toISOString(), sessionsRevoked: true },
      },
    });
  });

  return {
    deletionRequested: true,
    requestedAt: now,
    sessionsRevoked: true,
  };
}

/**
 * Validates image magic bytes strictly for avatar/logo uploads (PNG, JPEG, WebP <= 2MB).
 */
export function validateSafeImageUpload(buffer: Buffer, maxBytes = 2 * 1024 * 1024): {
  valid: boolean;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | null;
  ext: 'png' | 'jpg' | 'webp' | null;
  error?: string;
} {
  if (!buffer || buffer.length === 0) {
    return { valid: false, mimeType: null, ext: null, error: 'Image file is empty.' };
  }
  if (buffer.length > maxBytes) {
    return { valid: false, mimeType: null, ext: null, error: 'Image must be 2 MB or smaller.' };
  }
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { valid: true, mimeType: 'image/png', ext: 'png' };
  }
  // JPEG signature: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, mimeType: 'image/jpeg', ext: 'jpg' };
  }
  // WebP signature: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { valid: true, mimeType: 'image/webp', ext: 'webp' };
  }
  return {
    valid: false,
    mimeType: null,
    ext: null,
    error: 'Only valid PNG, JPEG, or WebP images are allowed.',
  };
}

/**
 * Generates idempotent bill & invoice due reminders respecting workspace notification preferences.
 * Designed to be triggered externally by Render Cron Jobs or GitHub Actions via CRON_SECRET.
 */
export async function runScheduledReminderSweep() {
  const prisma = getPrismaClient();
  const now = new Date();
  const inThreeDays = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
  let createdCount = 0;

  const dueBills = await prisma.bill.findMany({
    where: {
      status: { in: ['UPCOMING', 'DUE_SOON', 'OVERDUE'] },
      dueDate: { lte: inThreeDays },
    },
    include: {
      workspace: { select: { id: true, ownerId: true, type: true, name: true } },
    },
    take: 200,
  });

  for (const bill of dueBills) {
    const isOverdue = bill.dueDate.getTime() < now.getTime();
    const prefRow = await prisma.setting.findFirst({
      where: {
        workspaceId: bill.workspaceId,
        userId: bill.workspace.ownerId,
        settingKey: 'notification_preferences',
      },
    });
    const prefs = (prefRow?.settingValue as Record<string, boolean> | undefined) ?? {};
    if (prefs.inAppEnabled === false) continue;
    if (isOverdue && prefs.overduePaymentAlerts === false) continue;
    if (!isOverdue && prefs.billReminders === false) continue;

    const title = isOverdue ? `Overdue: ${bill.title}` : `Upcoming bill: ${bill.title}`;
    const notifType = isOverdue ? 'BILL_OVERDUE' : 'BILL_DUE_SOON';
    const existing = await prisma.notification.findFirst({
      where: {
        userId: bill.workspace.ownerId,
        workspaceId: bill.workspaceId,
        type: notifType,
        title,
        createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
      },
    });
    if (existing) {
      continue;
    }

    await prisma.notification.create({
      data: {
        userId: bill.workspace.ownerId,
        workspaceId: bill.workspaceId,
        type: notifType,
        title,
        message: `${bill.title} (${bill.amount.toString()}) is ${isOverdue ? 'past due' : 'due soon'} in ${bill.workspace.name}.`,
        actionUrl: bill.workspace.type === 'BUSINESS' ? '/business/bills' : '/bills',
      },
    });
    createdCount += 1;
  }

  return {
    checkedBills: dueBills.length,
    notificationsCreated: createdCount,
    ranAt: now.toISOString(),
  };
}

export function generateImageStorageHash(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}
