import type { Prisma, WorkspaceRole } from '@prisma/client';
import { getPrismaClient } from '../config/database';
import { serverEnv } from '../config/env';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../utils/appError';
import { canAccessWorkspaceRecord, canAssignRole, canManageMember } from '../utils/rbac';
import {
  buildWorkspaceSlug,
  generateOpaqueToken,
  generateSessionToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../utils/security';

const DEFAULT_PERSONAL_CATEGORIES = [
  { name: 'Salary', kind: 'INCOME' as const, colorHex: '#10B981' },
  { name: 'Freelance', kind: 'INCOME' as const, colorHex: '#22D3EE' },
  { name: 'Food', kind: 'EXPENSE' as const, colorHex: '#8B5CF6' },
  { name: 'Shopping', kind: 'EXPENSE' as const, colorHex: '#38BDF8' },
  { name: 'Transport', kind: 'EXPENSE' as const, colorHex: '#F59E0B' },
  { name: 'Bills & Utilities', kind: 'EXPENSE' as const, colorHex: '#EC4899' },
  { name: 'Entertainment', kind: 'EXPENSE' as const, colorHex: '#6366F1' },
  { name: 'Others', kind: 'EXPENSE' as const, colorHex: '#14B8A6' },
  { name: 'Account Transfer', kind: 'TRANSFER' as const, colorHex: '#94A3B8' },
];

const DEFAULT_BUSINESS_CATEGORIES = [
  { name: 'Client Revenue', kind: 'INCOME' as const, colorHex: '#10B981' },
  { name: 'Subscription Revenue', kind: 'INCOME' as const, colorHex: '#22D3EE' },
  { name: 'Consulting', kind: 'INCOME' as const, colorHex: '#A855F7' },
  { name: 'Salaries', kind: 'EXPENSE' as const, colorHex: '#8B5CF6' },
  { name: 'Marketing', kind: 'EXPENSE' as const, colorHex: '#38BDF8' },
  { name: 'Utilities', kind: 'EXPENSE' as const, colorHex: '#22D3EE' },
  { name: 'Purchases', kind: 'EXPENSE' as const, colorHex: '#F59E0B' },
  { name: 'Others', kind: 'EXPENSE' as const, colorHex: '#10B981' },
  { name: 'Internal Transfer', kind: 'TRANSFER' as const, colorHex: '#94A3B8' },
];

const EMAIL_VERIFICATION_TTL_MS = 24 * 3600 * 1000; // 24h
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000; // 1h
const INVITATION_TTL_MS = 7 * 24 * 3600 * 1000; // 7 days

function exposeTokenForNonProd(rawToken: string): string | undefined {
  return process.env.NODE_ENV === 'production' ? undefined : rawToken;
}

/**
 * Revokes any pre-existing session cookie token supplied during login/register
 * to prevent session fixation attacks.
 */
async function revokePriorSessionIfPresent(
  tx: Prisma.TransactionClient,
  priorRawToken?: string | null
): Promise<void> {
  if (!priorRawToken) return;
  const priorHash = hashToken(priorRawToken);
  await tx.userSession.updateMany({
    where: { tokenHash: priorHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// ============================================================================
// 1. AUTHENTICATION, VERIFICATION, PASSWORD RECOVERY & SESSIONS
// ============================================================================

export async function registerUser(
  input: {
    fullName: string;
    email: string;
    password: string;
    preferredCurrency?: string;
    createBusiness?: {
      legalName: string;
      displayName: string;
      industry: string;
      taxId?: string;
    };
  },
  meta: { ipAddress?: string; userAgent?: string; priorSessionToken?: string | null }
) {
  const prisma = getPrismaClient();
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    throw new ConflictError('An account with this email address already exists.');
  }

  const passwordHash = await hashPassword(input.password);
  const rawSessionToken = generateSessionToken();
  const sessionTokenHash = hashToken(rawSessionToken);
  const rawVerifyToken = generateOpaqueToken('ver');
  const verifyTokenHash = hashToken(rawVerifyToken);
  const expiresAt = new Date(Date.now() + serverEnv.sessionTtlHours * 3600 * 1000);
  const currency = input.preferredCurrency ?? 'INR';

  const result = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await revokePriorSessionIfPresent(tx, meta.priorSessionToken);

    const user = await tx.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        profile: {
          create: {
            fullName: input.fullName,
            preferredCurrency: currency,
            planTier: 'PREMIUM',
          },
        },
      },
      include: { profile: true },
    });

    // Automatically create ONE isolated Personal Finance workspace and set as default
    const personalWorkspace = await tx.workspace.create({
      data: {
        ownerId: user.id,
        name: 'Personal Finance',
        slug: buildWorkspaceSlug(`${input.fullName}-personal`),
        type: 'PERSONAL',
        currencyCode: currency,
        members: {
          create: {
            userId: user.id,
            role: 'OWNER',
            status: 'ACTIVE',
          },
        },
        categories: {
          create: DEFAULT_PERSONAL_CATEGORIES.map((c) => ({
            ...c,
            isSystem: true,
          })),
        },
      },
    });

    // Persist defaultWorkspaceId pointing strictly to the Personal Finance workspace
    const updatedUser = await tx.user.update({
      where: { id: user.id },
      data: { defaultWorkspaceId: personalWorkspace.id },
      include: { profile: true },
    });

    let businessWorkspace = null;
    if (input.createBusiness) {
      businessWorkspace = await tx.workspace.create({
        data: {
          ownerId: user.id,
          name: input.createBusiness.displayName,
          slug: buildWorkspaceSlug(input.createBusiness.displayName),
          type: 'BUSINESS',
          currencyCode: currency,
          members: {
            create: {
              userId: user.id,
              role: 'OWNER',
              status: 'ACTIVE',
            },
          },
          business: {
            create: {
              legalName: input.createBusiness.legalName,
              displayName: input.createBusiness.displayName,
              industry: input.createBusiness.industry,
              taxId: input.createBusiness.taxId,
              baseCurrency: currency,
            },
          },
          categories: {
            create: DEFAULT_BUSINESS_CATEGORIES.map((c) => ({
              ...c,
              isSystem: true,
            })),
          },
        },
        include: { business: true },
      });
    }

    const session = await tx.userSession.create({
      data: {
        userId: user.id,
        tokenHash: sessionTokenHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        lastActiveAt: new Date(),
        expiresAt,
      },
    });

    await tx.authToken.create({
      data: {
        userId: user.id,
        purpose: 'EMAIL_VERIFICATION',
        tokenHash: verifyTokenHash,
        expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
      },
    });

    await tx.auditLog.create({
      data: {
        workspaceId: personalWorkspace.id,
        userId: user.id,
        action: 'AUTH_REGISTER',
        entityType: 'User',
        entityId: user.id.toString(),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    return { user: updatedUser, personalWorkspace, businessWorkspace, session };
  });

  return {
    token: rawSessionToken,
    sessionId: result.session.id,
    expiresAt,
    defaultWorkspace: {
      ...result.personalWorkspace,
      memberRole: 'OWNER' as WorkspaceRole,
    },
    user: {
      id: result.user.id,
      email: result.user.email,
      emailVerifiedAt: result.user.emailVerifiedAt,
      defaultWorkspaceId: result.personalWorkspace.id,
      profile: result.user.profile,
    },
    workspaces: [
      { ...result.personalWorkspace, memberRole: 'OWNER' as WorkspaceRole },
      ...(result.businessWorkspace
        ? [{ ...result.businessWorkspace, memberRole: 'OWNER' as WorkspaceRole }]
        : []),
    ],
    emailVerification: {
      sent: true,
      verificationToken: exposeTokenForNonProd(rawVerifyToken),
    },
  };
}

export async function loginUser(
  input: { email: string; password: string },
  meta: { ipAddress?: string; userAgent?: string; priorSessionToken?: string | null }
) {
  const prisma = getPrismaClient();
  const normalizedEmail = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: { profile: true },
  });

  if (!user || !user.isActive) {
    throw new UnauthorizedError('Invalid email or password.');
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError('Invalid email or password.');
  }

  // Always rotate session token on login (anti-session-fixation)
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + serverEnv.sessionTtlHours * 3600 * 1000);

  const session = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await revokePriorSessionIfPresent(tx, meta.priorSessionToken);

    const created = await tx.userSession.create({
      data: {
        userId: user.id,
        tokenHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        lastActiveAt: new Date(),
        expiresAt,
      },
    });

    await tx.auditLog.create({
      data: {
        userId: user.id,
        action: 'AUTH_LOGIN',
        entityType: 'User',
        entityId: user.id.toString(),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    return created;
  });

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

  // DEFAULT WORKSPACE RULE: Always open Personal Finance by default after fresh login
  const defaultWorkspace =
    workspaces.find((w) => w.type === 'PERSONAL' && w.ownerId === user.id) ??
    workspaces.find((w) => user.defaultWorkspaceId && w.id === user.defaultWorkspaceId) ??
    workspaces[0] ??
    null;

  return {
    token: rawToken,
    sessionId: session.id,
    expiresAt,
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

export async function logoutSession(sessionId: bigint, userId: bigint) {
  const prisma = getPrismaClient();
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.userSession.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        userId,
        action: 'AUTH_LOGOUT',
        entityType: 'UserSession',
        entityId: sessionId.toString(),
      },
    });
  });
}

export async function logoutSessionByToken(rawToken: string | null): Promise<void> {
  if (!rawToken) return;

  let prisma;
  try {
    prisma = getPrismaClient();
  } catch (err) {
    if (err instanceof AppError && err.code === 'DATABASE_NOT_CONFIGURED') {
      return;
    }
    throw err;
  }

  const tokenHash = hashToken(rawToken);
  const session = await prisma.userSession.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, revokedAt: true },
  });
  if (!session || session.revokedAt !== null) {
    return;
  }

  await logoutSession(session.id, session.userId);
}

export async function requestPasswordReset(
  email: string,
  meta: { ipAddress?: string; userAgent?: string }
) {
  const prisma = getPrismaClient();
  const normalizedEmail = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

  // Prevent user enumeration: always return a uniform response shape
  if (!user || !user.isActive) {
    return {
      accepted: true,
      message: 'If an active account matches that email, a password reset link has been issued.',
    };
  }

  const rawResetToken = generateOpaqueToken('rst');
  const tokenHash = hashToken(rawResetToken);
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.authToken.updateMany({
      where: { userId: user.id, purpose: 'PASSWORD_RESET', consumedAt: null },
      data: { consumedAt: new Date() },
    });

    await tx.authToken.create({
      data: {
        userId: user.id,
        purpose: 'PASSWORD_RESET',
        tokenHash,
        expiresAt,
      },
    });

    await tx.auditLog.create({
      data: {
        userId: user.id,
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        entityType: 'User',
        entityId: user.id.toString(),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
  });

  return {
    accepted: true,
    message: 'If an active account matches that email, a password reset link has been issued.',
    expiresAt,
    resetToken: exposeTokenForNonProd(rawResetToken),
  };
}

export async function resetPasswordWithToken(
  input: { token: string; newPassword: string },
  meta: { ipAddress?: string; userAgent?: string }
) {
  const prisma = getPrismaClient();
  const tokenHash = hashToken(input.token.trim());
  const authToken = await prisma.authToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (
    !authToken ||
    authToken.purpose !== 'PASSWORD_RESET' ||
    authToken.consumedAt !== null ||
    authToken.expiresAt.getTime() <= Date.now() ||
    !authToken.user.isActive
  ) {
    throw new BadRequestError('Password reset token is invalid or has expired.', undefined, 'INVALID_RESET_TOKEN');
  }

  const newPasswordHash = await hashPassword(input.newPassword);
  const now = new Date();

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.user.update({
      where: { id: authToken.userId },
      data: { passwordHash: newPasswordHash },
    });

    await tx.authToken.update({
      where: { id: authToken.id },
      data: { consumedAt: now },
    });

    // Security requirement: revoke ALL active sessions upon password reset
    await tx.userSession.updateMany({
      where: { userId: authToken.userId, revokedAt: null },
      data: { revokedAt: now },
    });

    await tx.auditLog.create({
      data: {
        userId: authToken.userId,
        action: 'AUTH_PASSWORD_RESET_COMPLETED',
        entityType: 'User',
        entityId: authToken.userId.toString(),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
  });

  return { reset: true, sessionsRevoked: true };
}

export async function verifyEmailWithToken(
  token: string,
  meta: { ipAddress?: string; userAgent?: string }
) {
  const prisma = getPrismaClient();
  const tokenHash = hashToken(token.trim());
  const authToken = await prisma.authToken.findUnique({
    where: { tokenHash },
  });

  if (
    !authToken ||
    authToken.purpose !== 'EMAIL_VERIFICATION' ||
    authToken.consumedAt !== null ||
    authToken.expiresAt.getTime() <= Date.now()
  ) {
    throw new BadRequestError(
      'Email verification token is invalid or has expired.',
      undefined,
      'INVALID_VERIFICATION_TOKEN'
    );
  }

  const now = new Date();
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.user.update({
      where: { id: authToken.userId },
      data: { emailVerifiedAt: now },
    });
    await tx.authToken.update({
      where: { id: authToken.id },
      data: { consumedAt: now },
    });
    await tx.auditLog.create({
      data: {
        userId: authToken.userId,
        action: 'AUTH_EMAIL_VERIFIED',
        entityType: 'User',
        entityId: authToken.userId.toString(),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
  });

  return { verified: true, verifiedAt: now };
}

export async function resendEmailVerification(userId: bigint) {
  const prisma = getPrismaClient();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('User account not found.');
  if (user.emailVerifiedAt) {
    return { alreadyVerified: true, verifiedAt: user.emailVerifiedAt };
  }

  const rawVerifyToken = generateOpaqueToken('ver');
  const tokenHash = hashToken(rawVerifyToken);
  const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS);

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

  return {
    sent: true,
    expiresAt,
    verificationToken: exposeTokenForNonProd(rawVerifyToken),
  };
}

export async function changePassword(
  userId: bigint,
  currentSessionId: bigint,
  input: { currentPassword: string; newPassword: string },
  meta: { ipAddress?: string; userAgent?: string }
) {
  const prisma = getPrismaClient();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) {
    throw new UnauthorizedError('User account not found or inactive.');
  }

  const valid = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError('Current password is incorrect.', 'INVALID_CURRENT_PASSWORD');
  }

  const newPasswordHash = await hashPassword(input.newPassword);
  const rawNewToken = generateSessionToken();
  const newTokenHash = hashToken(rawNewToken);
  const expiresAt = new Date(Date.now() + serverEnv.sessionTtlHours * 3600 * 1000);
  const now = new Date();

  const rotatedSession = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.user.update({
      where: { id: userId },
      data: { passwordHash: newPasswordHash },
    });

    // Revoke ALL existing sessions (including the current one) and issue a fresh rotated session
    await tx.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });

    const freshSession = await tx.userSession.create({
      data: {
        userId,
        tokenHash: newTokenHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        lastActiveAt: now,
        expiresAt,
      },
    });

    await tx.auditLog.create({
      data: {
        userId,
        action: 'AUTH_PASSWORD_CHANGED',
        entityType: 'User',
        entityId: userId.toString(),
        afterJson: { previousSessionId: currentSessionId.toString(), newSessionId: freshSession.id.toString() },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    return freshSession;
  });

  return {
    changed: true,
    token: rawNewToken,
    sessionId: rotatedSession.id,
    expiresAt,
  };
}

export async function listUserSessions(userId: bigint, currentSessionId: bigint) {
  const prisma = getPrismaClient();
  const now = new Date();
  const sessions = await prisma.userSession.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { lastActiveAt: 'desc' },
    select: {
      id: true,
      ipAddress: true,
      userAgent: true,
      lastActiveAt: true,
      expiresAt: true,
      createdAt: true,
    },
  });

  return sessions.map((s) => ({
    ...s,
    isCurrent: s.id === currentSessionId,
  }));
}

export async function revokeUserSession(
  userId: bigint,
  targetSessionId: bigint,
  currentSessionId: bigint
) {
  const prisma = getPrismaClient();
  const updated = await prisma.userSession.updateMany({
    where: { id: targetSessionId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (updated.count === 0) {
    throw new NotFoundError('Active session not found.');
  }

  await prisma.auditLog.create({
    data: {
      userId,
      action: 'AUTH_SESSION_REVOKED',
      entityType: 'UserSession',
      entityId: targetSessionId.toString(),
    },
  });

  return {
    revoked: true,
    sessionId: targetSessionId,
    revokedCurrentSession: targetSessionId === currentSessionId,
  };
}

export async function revokeOtherUserSessions(userId: bigint, currentSessionId: bigint) {
  const prisma = getPrismaClient();
  const res = await prisma.userSession.updateMany({
    where: {
      userId,
      revokedAt: null,
      id: { not: currentSessionId },
    },
    data: { revokedAt: new Date() },
  });

  await prisma.auditLog.create({
    data: {
      userId,
      action: 'AUTH_OTHER_SESSIONS_REVOKED',
      entityType: 'User',
      entityId: userId.toString(),
      afterJson: { revokedCount: res.count },
    },
  });

  return { revokedCount: res.count };
}

// ============================================================================
// 2. USER PROFILE
// ============================================================================

export async function getUserProfile(userId: bigint) {
  const prisma = getPrismaClient();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      isActive: true,
      defaultWorkspaceId: true,
      emailVerifiedAt: true,
      createdAt: true,
      profile: true,
    },
  });
  if (!user) throw new NotFoundError('User account not found.');

  const workspaces = await listUserWorkspaces(userId);
  const defaultWorkspace =
    workspaces.find((w) => w.type === 'PERSONAL' && w.ownerId === userId) ??
    workspaces.find((w) => user.defaultWorkspaceId && w.id === user.defaultWorkspaceId) ??
    workspaces[0] ??
    null;

  return {
    ...user,
    defaultWorkspace,
    workspaces,
  };
}

export async function updateUserProfile(
  userId: bigint,
  patch: {
    fullName?: string;
    phone?: string;
    timezone?: string;
    preferredCurrency?: string;
    avatarUrl?: string;
  }
) {
  const prisma = getPrismaClient();
  return prisma.userProfile.upsert({
    where: { userId },
    update: patch,
    create: {
      userId,
      fullName: patch.fullName ?? 'FinTrack User',
      phone: patch.phone,
      timezone: patch.timezone ?? 'Asia/Kolkata',
      preferredCurrency: patch.preferredCurrency ?? 'INR',
      avatarUrl: patch.avatarUrl,
    },
  });
}

// ============================================================================
// 3. WORKSPACES, SWITCHING, BUSINESS MANAGEMENT & ARCHIVING
// ============================================================================

export async function listUserWorkspaces(userId: bigint) {
  const prisma = getPrismaClient();
  const rows = await prisma.workspaceMember.findMany({
    where: {
      userId,
      status: 'ACTIVE',
      workspace: { isActive: true, archivedAt: null },
    },
    include: { workspace: { include: { business: true } } },
    orderBy: [{ workspace: { type: 'asc' } }, { joinedAt: 'asc' }],
  });

  return rows
    .filter((row) =>
      canAccessWorkspaceRecord({
        workspaceType: row.workspace.type,
        workspaceOwnerId: row.workspace.ownerId,
        requestingUserId: userId,
        membershipStatus: row.status,
        workspaceActive: row.workspace.isActive,
        workspaceArchivedAt: row.workspace.archivedAt,
      })
    )
    .map((row) => ({
      ...row.workspace,
      role: row.role,
    }));
}

export async function verifyAndSwitchWorkspace(userId: bigint, workspaceId: bigint) {
  const prisma = getPrismaClient();
  const membership = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: { workspaceId, userId },
    },
    include: {
      workspace: { include: { business: true } },
    },
  });

  if (
    !membership ||
    !canAccessWorkspaceRecord({
      workspaceType: membership.workspace.type,
      workspaceOwnerId: membership.workspace.ownerId,
      requestingUserId: userId,
      membershipStatus: membership.status,
      workspaceActive: membership.workspace.isActive,
      workspaceArchivedAt: membership.workspace.archivedAt,
    })
  ) {
    throw new ForbiddenError('You do not have active access to the requested workspace.');
  }

  await prisma.auditLog.create({
    data: {
      workspaceId: membership.workspace.id,
      userId,
      action: 'WORKSPACE_SWITCHED',
      entityType: 'Workspace',
      entityId: membership.workspace.id.toString(),
    },
  });

  return {
    workspace: {
      ...membership.workspace,
      role: membership.role,
    },
  };
}

export async function createWorkspace(
  ownerId: bigint,
  input: {
    name: string;
    type: 'PERSONAL' | 'BUSINESS';
    currencyCode: string;
    businessDetails?: {
      legalName: string;
      industry: string;
      taxId?: string;
      openingBalance?: number;
    };
  }
) {
  const prisma = getPrismaClient();

  if (input.type === 'PERSONAL') {
    const existingPersonal = await prisma.workspace.findFirst({
      where: { ownerId, type: 'PERSONAL', isActive: true, archivedAt: null },
    });
    if (existingPersonal) {
      throw new ConflictError('Each user account has a single Personal Finance workspace.');
    }
  }

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const categories =
      input.type === 'BUSINESS' ? DEFAULT_BUSINESS_CATEGORIES : DEFAULT_PERSONAL_CATEGORIES;

    const workspace = await tx.workspace.create({
      data: {
        ownerId,
        name: input.name,
        slug: buildWorkspaceSlug(input.name),
        type: input.type,
        currencyCode: input.currencyCode,
        members: {
          create: {
            userId: ownerId,
            role: 'OWNER',
            status: 'ACTIVE',
          },
        },
        categories: {
          create: categories.map((c) => ({ ...c, isSystem: true })),
        },
        ...(input.type === 'BUSINESS'
          ? {
              business: {
                create: {
                  legalName: input.businessDetails?.legalName ?? input.name,
                  displayName: input.name,
                  industry: input.businessDetails?.industry ?? 'General Services',
                  taxId: input.businessDetails?.taxId,
                  baseCurrency: input.currencyCode,
                },
              },
              accounts: {
                create: {
                  name: `${input.name} Current Account`,
                  institution: 'Primary Corporate Bank',
                  accountType: 'BUSINESS_CURRENT',
                  currencyCode: input.currencyCode,
                  openingBalance: input.businessDetails?.openingBalance ?? 0,
                  currentBalance: input.businessDetails?.openingBalance ?? 0,
                },
              },
            }
          : {}),
      },
      include: { business: true, accounts: true },
    });

    await tx.auditLog.create({
      data: {
        workspaceId: workspace.id,
        userId: ownerId,
        action: 'WORKSPACE_CREATED',
        entityType: 'Workspace',
        entityId: workspace.id.toString(),
        afterJson: { name: workspace.name, type: workspace.type },
      },
    });

    return workspace;
  });
}

export async function listUserBusinesses(userId: bigint, includeArchived = false) {
  const prisma = getPrismaClient();
  const memberships = await prisma.workspaceMember.findMany({
    where: {
      userId,
      status: 'ACTIVE',
      workspace: {
        type: 'BUSINESS',
        ...(includeArchived ? {} : { isActive: true, archivedAt: null }),
      },
    },
    include: {
      workspace: {
        include: { business: true },
      },
    },
    orderBy: { joinedAt: 'asc' },
  });

  return memberships
    .filter((m) => m.workspace.business !== null)
    .map((m) => ({
      ...m.workspace.business,
      workspaceName: m.workspace.name,
      workspaceSlug: m.workspace.slug,
      workspaceIsActive: m.workspace.isActive,
      workspaceArchivedAt: m.workspace.archivedAt,
      memberRole: m.role,
    }));
}

export async function createBusinessWithWorkspace(
  ownerId: bigint,
  input: {
    legalName: string;
    displayName: string;
    businessType?: string;
    industry: string;
    taxId?: string;
    registrationNumber?: string;
    contactEmail?: string;
    contactPhone?: string;
    baseCurrency: string;
    fiscalYearStartMonth: number;
    openingCashBalance: number;
    addressLine1?: string;
    city?: string;
    country?: string;
    website?: string;
  }
) {
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const workspace = await tx.workspace.create({
      data: {
        ownerId,
        name: input.displayName,
        slug: buildWorkspaceSlug(input.displayName),
        type: 'BUSINESS',
        currencyCode: input.baseCurrency,
        members: {
          create: { userId: ownerId, role: 'OWNER', status: 'ACTIVE' },
        },
        categories: {
          create: DEFAULT_BUSINESS_CATEGORIES.map((c) => ({ ...c, isSystem: true })),
        },
        business: {
          create: {
            legalName: input.legalName,
            displayName: input.displayName,
            businessType: input.businessType ?? 'Private Limited',
            industry: input.industry,
            taxId: input.taxId,
            registrationNumber: input.registrationNumber,
            contactEmail: input.contactEmail,
            contactPhone: input.contactPhone,
            baseCurrency: input.baseCurrency,
            fiscalYearStartMonth: input.fiscalYearStartMonth,
            addressLine1: input.addressLine1,
            city: input.city,
            country: input.country,
            website: input.website,
          },
        },
        accounts: {
          create: {
            name: `${input.displayName} Operating Account`,
            institution: 'Corporate Bank',
            accountType: 'BUSINESS_CURRENT',
            currencyCode: input.baseCurrency,
            openingBalance: input.openingCashBalance,
            currentBalance: input.openingCashBalance,
          },
        },
      },
      include: { business: true, accounts: true },
    });

    await tx.auditLog.create({
      data: {
        workspaceId: workspace.id,
        userId: ownerId,
        action: 'BUSINESS_WORKSPACE_CREATED',
        entityType: 'Business',
        entityId: workspace.business?.id.toString(),
      },
    });

    return workspace;
  });
}

export async function updateBusinessProfile(
  workspaceId: bigint,
  businessId: bigint,
  actorUserId: bigint,
  patch: Partial<{
    legalName: string;
    displayName: string;
    businessType: string;
    industry: string;
    taxId: string;
    registrationNumber: string;
    contactEmail: string;
    contactPhone: string;
    baseCurrency: string;
    fiscalYearStartMonth: number;
    addressLine1: string;
    city: string;
    country: string;
    website: string;
  }>
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const updated = await tx.business.update({
      where: { id: businessId, workspaceId },
      data: patch,
    });
    if (patch.displayName || patch.baseCurrency) {
      await tx.workspace.update({
        where: { id: workspaceId },
        data: {
          ...(patch.displayName ? { name: patch.displayName } : {}),
          ...(patch.baseCurrency ? { currencyCode: patch.baseCurrency } : {}),
        },
      });
    }
    await tx.auditLog.create({
      data: {
        workspaceId,
        userId: actorUserId,
        action: 'BUSINESS_UPDATED',
        entityType: 'Business',
        entityId: businessId.toString(),
        afterJson: patch as Prisma.InputJsonValue,
      },
    });
    return updated;
  });
}

export async function archiveBusinessWorkspace(
  workspaceId: bigint,
  businessId: bigint,
  actorUserId: bigint
) {
  const prisma = getPrismaClient();
  const now = new Date();

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const workspace = await tx.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace || workspace.type !== 'BUSINESS') {
      throw new ForbiddenError('Only Business Workspaces can be archived.');
    }
    if (workspace.ownerId !== actorUserId) {
      throw new ForbiddenError('Only the Business Owner can archive this business workspace.');
    }

    await tx.workspace.update({
      where: { id: workspaceId },
      data: { isActive: false, archivedAt: now },
    });

    const business = await tx.business.update({
      where: { id: businessId, workspaceId },
      data: { archivedAt: now },
    });

    // Revoke any pending invitations for the archived business
    await tx.workspaceInvitation.updateMany({
      where: { workspaceId, status: 'PENDING' },
      data: { status: 'REVOKED' },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId: actorUserId,
        action: 'BUSINESS_ARCHIVED',
        entityType: 'Business',
        entityId: businessId.toString(),
      },
    });

    return {
      archived: true,
      workspaceId,
      businessId: business.id,
      archivedAt: now,
    };
  });
}

// ============================================================================
// 4. BUSINESS INVITATIONS, ROLES & MEMBER MANAGEMENT
// ============================================================================

export async function inviteWorkspaceMember(
  workspaceId: bigint,
  actorUserId: bigint,
  actorRole: WorkspaceRole,
  input: { email: string; role: 'ADMIN' | 'ACCOUNTANT' | 'EMPLOYEE' }
) {
  if (!canAssignRole(actorRole, input.role)) {
    throw new ForbiddenError(
      `Role ${actorRole} is not allowed to invite a user with role ${input.role}.`
    );
  }

  const prisma = getPrismaClient();
  const normalizedEmail = input.email.trim().toLowerCase();

  // Prevent inviting into a Personal workspace even if called internally
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace || workspace.type !== 'BUSINESS' || !workspace.isActive || workspace.archivedAt) {
    throw new ForbiddenError('Invitations are only allowed for active Business Workspaces.');
  }

  // Prevent inviting an already-active member
  const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existingUser) {
    const existingMembership = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: existingUser.id } },
    });
    if (existingMembership && existingMembership.status === 'ACTIVE') {
      throw new ConflictError('This user is already an active member of this business workspace.');
    }
  }

  // Prevent duplicate pending invitation for the same email
  const existingPending = await prisma.workspaceInvitation.findFirst({
    where: {
      workspaceId,
      email: normalizedEmail,
      status: 'PENDING',
      expiresAt: { gt: new Date() },
    },
  });
  if (existingPending) {
    throw new ConflictError('A pending invitation already exists for this email address.');
  }

  const rawInviteToken = generateOpaqueToken('inv');
  const tokenHash = hashToken(rawInviteToken);
  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

  const invitation = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const created = await tx.workspaceInvitation.create({
      data: {
        workspaceId,
        invitedById: actorUserId,
        email: normalizedEmail,
        role: input.role,
        tokenHash,
        expiresAt,
      },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId: actorUserId,
        action: 'WORKSPACE_MEMBER_INVITED',
        entityType: 'WorkspaceInvitation',
        entityId: created.id.toString(),
        afterJson: { email: normalizedEmail, role: input.role },
      },
    });

    return created;
  });

  return {
    id: invitation.id,
    workspaceId: invitation.workspaceId,
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    expiresAt: invitation.expiresAt,
    inviteToken: exposeTokenForNonProd(rawInviteToken),
  };
}

export async function listWorkspaceInvitations(workspaceId: bigint) {
  const prisma = getPrismaClient();
  return prisma.workspaceInvitation.findMany({
    where: { workspaceId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      workspaceId: true,
      email: true,
      role: true,
      status: true,
      expiresAt: true,
      acceptedAt: true,
      createdAt: true,
    },
  });
}

export async function acceptWorkspaceInvitation(
  acceptingUserId: bigint,
  acceptingUserEmail: string,
  rawInviteToken: string
) {
  const prisma = getPrismaClient();
  const tokenHash = hashToken(rawInviteToken.trim());

  const invitation = await prisma.workspaceInvitation.findUnique({
    where: { tokenHash },
    include: { workspace: { include: { business: true } } },
  });

  if (!invitation || invitation.status !== 'PENDING') {
    throw new BadRequestError('Invitation is invalid, already accepted, or revoked.');
  }

  if (invitation.expiresAt.getTime() <= Date.now()) {
    await prisma.workspaceInvitation.update({
      where: { id: invitation.id },
      data: { status: 'EXPIRED' },
    });
    throw new BadRequestError('Invitation has expired.');
  }

  if (
    invitation.workspace.type !== 'BUSINESS' ||
    !invitation.workspace.isActive ||
    invitation.workspace.archivedAt !== null
  ) {
    throw new ForbiddenError('Cannot accept invitation for an inactive or archived workspace.');
  }

  // CRITICAL SECURITY CHECK: Only the exact invited email can accept this invitation
  if (invitation.email.toLowerCase() !== acceptingUserEmail.trim().toLowerCase()) {
    throw new ForbiddenError(
      'This invitation was issued to a different email address.',
      'INVITATION_EMAIL_MISMATCH'
    );
  }

  const now = new Date();
  const membership = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const member = await tx.workspaceMember.upsert({
      where: {
        workspaceId_userId: {
          workspaceId: invitation.workspaceId,
          userId: acceptingUserId,
        },
      },
      update: {
        role: invitation.role,
        status: 'ACTIVE',
      },
      create: {
        workspaceId: invitation.workspaceId,
        userId: acceptingUserId,
        role: invitation.role,
        status: 'ACTIVE',
      },
    });

    await tx.workspaceInvitation.update({
      where: { id: invitation.id },
      data: { status: 'ACCEPTED', acceptedAt: now },
    });

    await tx.auditLog.create({
      data: {
        workspaceId: invitation.workspaceId,
        userId: acceptingUserId,
        action: 'WORKSPACE_INVITATION_ACCEPTED',
        entityType: 'WorkspaceInvitation',
        entityId: invitation.id.toString(),
        afterJson: { role: invitation.role },
      },
    });

    return member;
  });

  return {
    accepted: true,
    workspace: {
      ...invitation.workspace,
      role: membership.role,
    },
    membership,
  };
}

export async function revokeWorkspaceInvitation(
  workspaceId: bigint,
  invitationId: bigint,
  actorUserId: bigint
) {
  const prisma = getPrismaClient();
  const invitation = await prisma.workspaceInvitation.findUnique({
    where: { id: invitationId },
  });

  if (!invitation || invitation.workspaceId !== workspaceId) {
    throw new NotFoundError('Invitation not found in this workspace.');
  }

  if (invitation.status !== 'PENDING') {
    throw new BadRequestError('Only pending invitations can be revoked.');
  }

  const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const rev = await tx.workspaceInvitation.update({
      where: { id: invitationId },
      data: { status: 'REVOKED' },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId: actorUserId,
        action: 'WORKSPACE_INVITATION_REVOKED',
        entityType: 'WorkspaceInvitation',
        entityId: invitationId.toString(),
      },
    });

    return rev;
  });

  return {
    id: updated.id,
    email: updated.email,
    status: updated.status,
  };
}

export async function listWorkspaceMembers(workspaceId: bigint) {
  const prisma = getPrismaClient();
  return prisma.workspaceMember.findMany({
    where: { workspaceId, status: { not: 'REMOVED' } },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          profile: { select: { fullName: true, avatarUrl: true } },
        },
      },
    },
    orderBy: { joinedAt: 'asc' },
  });
}

export async function changeWorkspaceMemberRole(
  workspaceId: bigint,
  memberId: bigint,
  actorUserId: bigint,
  actorRole: WorkspaceRole,
  newRole: 'ADMIN' | 'ACCOUNTANT' | 'EMPLOYEE'
) {
  const prisma = getPrismaClient();
  const target = await prisma.workspaceMember.findUnique({ where: { id: memberId } });

  if (!target || target.workspaceId !== workspaceId || target.status === 'REMOVED') {
    throw new NotFoundError('Workspace member not found.');
  }

  if (
    !canManageMember({
      actorRole,
      actorUserId,
      targetRole: target.role,
      targetUserId: target.userId,
    }) ||
    !canAssignRole(actorRole, newRole)
  ) {
    throw new ForbiddenError('You do not have permission to assign this role to the selected member.');
  }

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const updated = await tx.workspaceMember.update({
      where: { id: memberId },
      data: { role: newRole },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId: actorUserId,
        action: 'WORKSPACE_MEMBER_ROLE_CHANGED',
        entityType: 'WorkspaceMember',
        entityId: memberId.toString(),
        beforeJson: { role: target.role },
        afterJson: { role: newRole },
      },
    });

    return updated;
  });
}

export async function removeWorkspaceMember(
  workspaceId: bigint,
  memberId: bigint,
  actorUserId: bigint,
  actorRole: WorkspaceRole
) {
  const prisma = getPrismaClient();
  const target = await prisma.workspaceMember.findUnique({ where: { id: memberId } });

  if (!target || target.workspaceId !== workspaceId || target.status === 'REMOVED') {
    throw new NotFoundError('Workspace member not found.');
  }

  if (
    !canManageMember({
      actorRole,
      actorUserId,
      targetRole: target.role,
      targetUserId: target.userId,
    })
  ) {
    throw new ForbiddenError('You do not have permission to remove this workspace member.');
  }

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.workspaceMember.update({
      where: { id: memberId },
      data: { status: 'REMOVED' },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId: actorUserId,
        action: 'WORKSPACE_MEMBER_REMOVED',
        entityType: 'WorkspaceMember',
        entityId: memberId.toString(),
        beforeJson: { userId: target.userId.toString(), role: target.role },
      },
    });
  });

  return { removed: true, memberId };
}

// ============================================================================
// 5. NOTIFICATIONS
// ============================================================================

export async function listNotifications(userId: bigint, workspaceId?: bigint) {
  const prisma = getPrismaClient();
  return prisma.notification.findMany({
    where: {
      userId,
      ...(workspaceId ? { OR: [{ workspaceId }, { workspaceId: null }] } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

export async function markNotificationRead(userId: bigint, notificationId: bigint) {
  const prisma = getPrismaClient();
  const updated = await prisma.notification.updateMany({
    where: { id: notificationId, userId },
    data: { isRead: true, readAt: new Date() },
  });
  if (updated.count === 0) throw new NotFoundError('Notification not found.');
  return { id: notificationId, isRead: true };
}

export async function markAllNotificationsRead(userId: bigint) {
  const prisma = getPrismaClient();
  const res = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true, readAt: new Date() },
  });
  return { updatedCount: res.count };
}
