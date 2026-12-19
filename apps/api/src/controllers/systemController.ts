import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { checkDatabaseHealth, getPrismaClient } from '../config/database';
import { loadServerEnv } from '../config/env';
import { extractSessionToken } from '../middleware/authMiddleware';
import * as authWorkspaceService from '../services/authWorkspaceService';
import * as accountSettingsService from '../services/accountSettingsService';
import { auditWorkspaceConsistency } from '../services/reconciliationService';
import { extractClientIp, maskIpAddress } from '../services/sessionMetadataService';
import { validatePanFormat } from '../services/totpCryptoService';
import {
  createWorkspaceSupportTicket,
  getBusinessSettingsRecord,
  getPersonalSettings,
  getWorkspaceNotificationsBundle,
  listActiveSessions,
  listWorkspaceAuditEvents,
  listWorkspaceSupportTickets,
  markAllWorkspaceNotificationsRead,
  markPasswordChangedAndRevokeOthers,
  markWorkspaceNotificationRead,
  recordWorkspaceAuditEvent,
  revokeAllOtherSessions,
  revokeSessionById,
  syncWorkspaceNotifications,
  updateBusinessSettingsRecord,
  updatePersonalSettings,
  updateWorkspaceNotificationPreferences,
} from '../services/systemPersistenceService';
import {
  DEFAULT_INVOICE_SETTINGS,
  DEFAULT_NOTIFICATION_PREFERENCES,
  sanitizeAuditMetadata,
  validateGstinFormat,
  type AuditActionType,
  type AuditSeverity,
  type InvoiceSettingsConfig,
  type NotificationPreferences,
  type WorkspaceScope,
} from '../services/systemSecurityService';
import { sendSuccess } from '../utils/apiResponse';
import { BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/appError';
import { hashToken, parseBigIntId } from '../utils/security';

function resolveStrictWorkspaceHeader(req: Request): {
  workspaceScope: WorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
  currency: string;
  actorRole: string;
} {
  const rawScope = String(req.get('x-workspace-scope') ?? '').trim().toLowerCase();
  const rawKey = String(req.get('x-workspace-key') ?? '').trim();
  const rawName = String(req.get('x-workspace-name') ?? '').trim();
  const rawCurrency = String(req.get('x-workspace-currency') ?? 'INR').trim().toUpperCase();
  const rawRole = String(req.get('x-workspace-role') ?? 'OWNER').trim().toUpperCase();

  if (rawScope !== 'personal' && rawScope !== 'business') {
    throw new ForbiddenError(
      'Missing or invalid X-Workspace-Scope header (must be "personal" or "business").',
      'WORKSPACE_SCOPE_REQUIRED'
    );
  }

  if (!rawKey || !/^(personal|business):[a-zA-Z0-9_-]{1,64}$/.test(rawKey)) {
    throw new ForbiddenError('Missing or invalid X-Workspace-Key header.', 'WORKSPACE_KEY_REQUIRED');
  }

  if (!rawKey.startsWith(`${rawScope}:`)) {
    throw new ForbiddenError(
      'Workspace scope mismatch. Cross-workspace access is strictly prohibited.',
      'CROSS_WORKSPACE_FORBIDDEN'
    );
  }

  const currency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : 'INR';
  const workspaceName =
    rawName.slice(0, 120) ||
    (rawScope === 'personal' ? 'Personal Finance' : 'Business Workspace');
  const allowedRoles = ['OWNER', 'ADMIN', 'ACCOUNTANT', 'EMPLOYEE'];
  const actorRole = allowedRoles.includes(rawRole) ? rawRole : 'OWNER';

  return {
    workspaceScope: rawScope,
    workspaceKey: rawKey,
    workspaceName,
    currency,
    actorRole,
  };
}

function getClientIp(req: Request): string {
  const env = loadServerEnv();
  const info = extractClientIp(req, {
    trustProxyHops: env.trustProxyHops,
    isProduction: env.nodeEnv === 'production',
  });
  return info.ipAddress ?? 'IP unavailable';
}

async function resolveAuthenticatedSessionFromRequest(
  req: Request
): Promise<{ userId: bigint; sessionId: bigint } | null> {
  const rawToken = extractSessionToken(req);
  if (!rawToken) return null;
  try {
    const prisma = getPrismaClient();
    const session = await prisma.userSession.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      select: { id: true, userId: true, revokedAt: true, expiresAt: true },
    });
    if (!session || session.revokedAt !== null || session.expiresAt.getTime() <= Date.now()) {
      return null;
    }
    return { userId: session.userId, sessionId: session.id };
  } catch {
    return null;
  }
}

/* ============================================================================
 * PUBLIC / SHARED APPLICATION INFO (Zero secrets exposed)
 * ========================================================================== */

export async function getApplicationInfo(_req: Request, res: Response): Promise<void> {
  const db = await checkDatabaseHealth();
  sendSuccess(res, {
    application: {
      name: 'FinTrack',
      edition: 'Personal & Business Finance Platform',
      version: '2.4.0',
      apiVersion: 'v1',
      environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
      serverTimeIso: new Date().toISOString(),
    },
    database: {
      engine: 'MySQL + Prisma ORM',
      status: db.connected ? 'connected' : 'workspace-storage-mode',
      configured: db.configured,
    },
    security: {
      passwordHashing: 'Argon2id',
      sessionTransport: 'HTTP-only Secure Cookie + Revocable Sessions',
      rbacRoles: ['OWNER', 'ADMIN', 'ACCOUNTANT', 'EMPLOYEE'],
      workspaceIsolation: 'Strict Personal vs Per-Company Partitioning',
      auditRedaction: 'Automated Sensitive-Field Redaction Active',
      documentStorage: 'Private Confined Storage + HMAC-SHA256 Temporary Signed Links',
    },
    support: {
      email: 'support@fintrack.app',
      securityEmail: 'security@fintrack.app',
      slaHours: 4,
    },
  });
}

/* ============================================================================
 * LIVE WORKSPACE ROUTES (/api/v1/system/workspace/*) — Strictly Scoped
 * ========================================================================== */

export async function workspaceListNotifications(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const result = await getWorkspaceNotificationsBundle({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
  });
  sendSuccess(res, {
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    ...result,
  });
}

export async function workspaceSyncNotifications(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const body = req.body as {
    bills?: Array<{ id: string; title: string; provider?: string; amount: number; dueDate: string; status: string }>;
    invoices?: Array<{
      id: string;
      invoiceNumber: string;
      customerName: string;
      totalAmount: number;
      paidAmount: number;
      balanceDue: number;
      dueDate: string;
      status: string;
    }>;
    budgets?: Array<{ id: string; category: string; limitAmount: number; spentAmount: number }>;
    goals?: Array<{ id: string; title: string; targetAmount: number; currentAmount: number }>;
    anomalies?: Array<{ id: string; title: string; amount: number; severity?: string }>;
    recentPayments?: Array<{ id: string; label: string; amount: number; date: string }>;
  };

  const result = await syncWorkspaceNotifications({
    scope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    currency: ctx.currency,
    bills: body.bills,
    invoices: ctx.workspaceScope === 'business' ? body.invoices : [],
    budgets: body.budgets,
    goals: ctx.workspaceScope === 'personal' ? body.goals : [],
    anomalies: body.anomalies,
    recentPayments: body.recentPayments,
  });

  sendSuccess(res, {
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    ...result,
  });
}

export async function workspaceMarkNotificationRead(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const id = String(req.params.id ?? '').trim();
  const result = await markWorkspaceNotificationRead({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    notificationId: id,
  });

  if (!result.notification) {
    throw new NotFoundError('Notification not found in the active workspace.');
  }

  sendSuccess(res, result);
}

export async function workspaceMarkAllNotificationsRead(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const result = await markAllWorkspaceNotificationsRead({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
  });
  sendSuccess(res, result);
}

export async function workspaceUpdateNotificationPreferences(
  req: Request,
  res: Response
): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const prefs = req.body as Partial<NotificationPreferences>;
  const updated = await updateWorkspaceNotificationPreferences({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    preferences: prefs,
  });

  await recordWorkspaceAuditEvent({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    actorRole: ctx.actorRole,
    action: 'SETTINGS_UPDATED',
    entityType: 'NotificationPreferences',
    entityId: ctx.workspaceKey,
    summary: `Updated notification preferences for ${ctx.workspaceName}.`,
    ipAddress: getClientIp(req),
    userAgent: req.get('user-agent'),
    metadata: { updatedKeys: Object.keys(prefs) },
  });

  sendSuccess(res, { preferences: updated });
}

export async function workspaceGetPersonalSettings(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  if (ctx.workspaceScope !== 'personal') {
    throw new ForbiddenError(
      'Personal settings are only accessible inside the Personal Finance workspace.',
      'PERSONAL_WORKSPACE_REQUIRED'
    );
  }
  const authSession = await resolveAuthenticatedSessionFromRequest(req);
  if (authSession) {
    const full = await accountSettingsService.getFullUserProfile(authSession.userId);
    sendSuccess(res, {
      source: 'database',
      settings: {
        fullName: full.profile.fullName,
        email: full.email,
        emailVerified: full.emailVerified,
        phoneVerified: full.phoneVerified,
        phone: full.profile.phone,
        defaultCurrency: full.profile.preferredCurrency,
        timezone: full.profile.timezone,
        theme: full.profile.themePreference,
        security: {
          twoFactorEnabled: full.twoFactorEnabled,
          loginAlertsEnabled: full.profile.loginAlertsEnabled,
          sessionTimeoutMinutes: full.profile.idleTimeoutMinutes,
          revokeOnPasswordChange: true,
        },
        notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES },
        updatedAt: full.profile.updatedAt?.toISOString() ?? new Date().toISOString(),
      },
      passwordChangedAt: '',
    });
    return;
  }
  const result = await getPersonalSettings();
  sendSuccess(res, result);
}

export async function workspaceUpdatePersonalSettings(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  if (ctx.workspaceScope !== 'personal') {
    throw new ForbiddenError(
      'Personal settings can only be updated inside the Personal Finance workspace.',
      'PERSONAL_WORKSPACE_REQUIRED'
    );
  }

  const patch = req.body as Record<string, unknown>;
  const authSession = await resolveAuthenticatedSessionFromRequest(req);
  if (authSession) {
    const secPatch = (patch.security as Record<string, unknown> | undefined) ?? undefined;
    // Never permit toggling twoFactorEnabled directly — real TOTP enrollment/disable endpoints are mandatory.
    const updated = await accountSettingsService.updateFullUserProfile(
      authSession.userId,
      {
        ...(typeof patch.fullName === 'string' ? { fullName: patch.fullName } : {}),
        ...(typeof patch.phone === 'string' ? { phone: patch.phone } : {}),
        ...(typeof patch.defaultCurrency === 'string'
          ? { preferredCurrency: patch.defaultCurrency }
          : {}),
        ...(typeof patch.timezone === 'string' ? { timezone: patch.timezone } : {}),
        ...(patch.theme === 'dark' || patch.theme === 'light'
          ? { themePreference: patch.theme }
          : {}),
        ...(typeof secPatch?.loginAlertsEnabled === 'boolean'
          ? { loginAlertsEnabled: secPatch.loginAlertsEnabled }
          : {}),
        ...(typeof secPatch?.sessionTimeoutMinutes === 'number' &&
        [15, 30, 60, 120].includes(secPatch.sessionTimeoutMinutes)
          ? { idleTimeoutMinutes: secPatch.sessionTimeoutMinutes }
          : {}),
      },
      { ipAddress: getClientIp(req), userAgent: req.get('user-agent') }
    );
    sendSuccess(res, {
      source: 'database',
      settings: {
        fullName: updated.profile.fullName,
        email: updated.email,
        emailVerified: updated.emailVerified,
        phone: updated.profile.phone,
        defaultCurrency: updated.profile.preferredCurrency,
        timezone: updated.profile.timezone,
        theme: updated.profile.themePreference,
        security: {
          twoFactorEnabled: updated.twoFactorEnabled,
          loginAlertsEnabled: updated.profile.loginAlertsEnabled,
          sessionTimeoutMinutes: updated.profile.idleTimeoutMinutes,
          revokeOnPasswordChange: true,
        },
        notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES },
        updatedAt: updated.profile.updatedAt?.toISOString() ?? new Date().toISOString(),
      },
    });
    return;
  }

  const updated = await updatePersonalSettings(patch);

  if (patch.notificationPreferences && typeof patch.notificationPreferences === 'object') {
    await updateWorkspaceNotificationPreferences({
      workspaceScope: 'personal',
      workspaceKey: ctx.workspaceKey,
      workspaceName: ctx.workspaceName,
      preferences: patch.notificationPreferences as Partial<NotificationPreferences>,
    });
  }

  await recordWorkspaceAuditEvent({
    workspaceScope: 'personal',
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    actorName: updated.fullName,
    actorEmail: updated.email,
    actorRole: 'OWNER',
    action: 'SETTINGS_UPDATED',
    entityType: 'PersonalSettings',
    entityId: 'personal-profile',
    summary: `Updated personal settings (${Object.keys(patch).join(', ')}).`,
    ipAddress: getClientIp(req),
    userAgent: req.get('user-agent'),
    metadata: { changedFields: Object.keys(patch) },
  });

  sendSuccess(res, { settings: updated });
}

export async function workspaceChangePassword(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const { passwordChangedAt, revokedSessionsCount } = await markPasswordChangedAndRevokeOthers();
  const { settings } = await getPersonalSettings();

  // Never log raw passwords! Only log confirmation and revoked session count.
  await recordWorkspaceAuditEvent({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    actorName: settings.fullName,
    actorEmail: settings.email,
    actorRole: ctx.actorRole,
    action: 'AUTH_PASSWORD_CHANGED',
    severity: 'warning',
    entityType: 'UserAccount',
    entityId: 'primary-account',
    summary: `Password rotated successfully. Revoked ${revokedSessionsCount} other active session(s).`,
    ipAddress: getClientIp(req),
    userAgent: req.get('user-agent'),
    metadata: {
      revokedSessionsCount,
      passwordHashAlgorithm: 'argon2id',
    },
  });

  sendSuccess(res, {
    changed: true,
    passwordChangedAt,
    revokedSessionsCount,
  });
}

export async function workspaceGetBusinessSettings(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  if (ctx.workspaceScope !== 'business') {
    throw new ForbiddenError(
      'Business settings are only accessible inside a Business workspace.',
      'BUSINESS_WORKSPACE_REQUIRED'
    );
  }
  const settings = await getBusinessSettingsRecord({
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
  });
  sendSuccess(res, { settings });
}

export async function workspaceUpdateBusinessSettings(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  if (ctx.workspaceScope !== 'business') {
    throw new ForbiddenError(
      'Business settings can only be updated inside a Business workspace.',
      'BUSINESS_WORKSPACE_REQUIRED'
    );
  }
  if (ctx.actorRole !== 'OWNER' && ctx.actorRole !== 'ADMIN') {
    throw new ForbiddenError(
      'Only Business Owners and Admins can modify company and invoice settings.',
      'INSUFFICIENT_ROLE'
    );
  }

  const patch = req.body as Record<string, unknown>;
  if (typeof patch.gstin === 'string' && patch.gstin.trim()) {
    const check = validateGstinFormat(patch.gstin);
    if (!check.valid) {
      throw new BadRequestError(check.error ?? 'Invalid GSTIN format.', undefined, 'INVALID_GSTIN');
    }
    patch.gstin = check.normalized;
  }

  const updated = await updateBusinessSettingsRecord({
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    patch,
  });

  await recordWorkspaceAuditEvent({
    workspaceScope: 'business',
    workspaceKey: ctx.workspaceKey,
    workspaceName: updated.companyName,
    actorRole: ctx.actorRole,
    action: 'SETTINGS_UPDATED',
    entityType: 'BusinessSettings',
    entityId: ctx.workspaceKey,
    summary: `Updated company & invoice settings for ${updated.companyName}.`,
    ipAddress: getClientIp(req),
    userAgent: req.get('user-agent'),
    metadata: {
      changedFields: Object.keys(patch),
      invoicePrefix: updated.invoiceSettings.prefix,
      defaultGstRatePct: updated.invoiceSettings.defaultGstRatePct,
    },
  });

  sendSuccess(res, { settings: updated });
}

export async function workspaceListSessions(req: Request, res: Response): Promise<void> {
  resolveStrictWorkspaceHeader(req);
  const authSession = await resolveAuthenticatedSessionFromRequest(req);
  if (authSession) {
    const realSessions = await authWorkspaceService.listUserSessions(
      authSession.userId,
      authSession.sessionId
    );
    sendSuccess(res, {
      sessionSource: 'database',
      sessions: realSessions.map((s) => ({
        id: s.id.toString(),
        deviceName: s.deviceName,
        deviceLabel: s.deviceLabel,
        deviceType: s.deviceType,
        deviceVendor: s.deviceVendor,
        deviceModel: s.deviceModel,
        osName: s.osName,
        osVersion: s.osVersion,
        browser: s.browserName
          ? `${s.browserName}${s.browserVersion ? ` ${s.browserVersion}` : ''}`
          : 'Unknown browser',
        browserName: s.browserName,
        browserVersion: s.browserVersion,
        location: s.approxLocation ?? 'Location unavailable',
        approxLocation: s.approxLocation,
        ipAddress: s.ipAddress,
        isCurrent: s.isCurrent,
        lastActiveAt: s.lastActiveAt.toISOString(),
        lastActiveLabel: s.lastActiveLabel,
        expiresAt: s.expiresAt.toISOString(),
        createdAt: s.createdAt.toISOString(),
        revokedAt: s.revokedAt ? s.revokedAt.toISOString() : null,
        revocationReason: s.revocationReason,
      })),
    });
    return;
  }

  const sessions = await listActiveSessions();
  sendSuccess(res, { sessionSource: 'unavailable', sessions });
}

export async function workspaceRevokeSession(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const sessionId = String(req.params.sessionId ?? '').trim();
  const authSession = await resolveAuthenticatedSessionFromRequest(req);

  if (authSession) {
    const targetId = parseBigIntId(sessionId, 'sessionId');
    await authWorkspaceService.revokeUserSession(
      authSession.userId,
      targetId,
      authSession.sessionId,
      { ipAddress: getClientIp(req), userAgent: req.get('user-agent') ?? null }
    );
    const remaining = await authWorkspaceService.listUserSessions(
      authSession.userId,
      authSession.sessionId
    );
    sendSuccess(res, {
      revoked: true,
      sessions: remaining.map((s) => ({
        id: s.id.toString(),
        deviceName: s.deviceName,
        deviceLabel: s.deviceLabel,
        deviceType: s.deviceType,
        osName: s.osName,
        osVersion: s.osVersion,
        browser: s.browserName ?? 'Unknown browser',
        location: s.approxLocation ?? 'Location unavailable',
        approxLocation: s.approxLocation,
        ipAddress: s.ipAddress,
        isCurrent: s.isCurrent,
        lastActiveAt: s.lastActiveAt.toISOString(),
        lastActiveLabel: s.lastActiveLabel,
        expiresAt: s.expiresAt.toISOString(),
        createdAt: s.createdAt.toISOString(),
        revokedAt: null,
      })),
    });
    return;
  }

  const result = await revokeSessionById(sessionId);
  if (!result.revoked) {
    throw new BadRequestError(
      'Session not found, already revoked, or cannot revoke current active session.'
    );
  }

  await recordWorkspaceAuditEvent({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    actorRole: ctx.actorRole,
    action: 'SESSION_REVOKED',
    severity: 'warning',
    entityType: 'UserSession',
    entityId: sessionId,
    summary: `Revoked active device session (${sessionId}).`,
    ipAddress: getClientIp(req),
    userAgent: req.get('user-agent'),
    metadata: { revokedSessionId: sessionId },
  });

  sendSuccess(res, {
    revoked: true,
    sessions: result.remainingSessions,
  });
}

export async function workspaceRevokeOtherSessions(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const authSession = await resolveAuthenticatedSessionFromRequest(req);

  if (authSession) {
    const result = await authWorkspaceService.revokeOtherUserSessions(
      authSession.userId,
      authSession.sessionId,
      { ipAddress: getClientIp(req), userAgent: req.get('user-agent') ?? null }
    );
    const remaining = await authWorkspaceService.listUserSessions(
      authSession.userId,
      authSession.sessionId
    );
    sendSuccess(res, {
      revokedCount: result.revokedCount,
      sessions: remaining.map((s) => ({
        id: s.id.toString(),
        deviceName: s.deviceName,
        deviceLabel: s.deviceLabel,
        deviceType: s.deviceType,
        osName: s.osName,
        osVersion: s.osVersion,
        browser: s.browserName ?? 'Unknown browser',
        location: s.approxLocation ?? 'Location unavailable',
        approxLocation: s.approxLocation,
        ipAddress: s.ipAddress,
        isCurrent: s.isCurrent,
        lastActiveAt: s.lastActiveAt.toISOString(),
        lastActiveLabel: s.lastActiveLabel,
        expiresAt: s.expiresAt.toISOString(),
        createdAt: s.createdAt.toISOString(),
        revokedAt: null,
      })),
    });
    return;
  }

  const result = await revokeAllOtherSessions();

  await recordWorkspaceAuditEvent({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    actorRole: ctx.actorRole,
    action: 'ALL_OTHER_SESSIONS_REVOKED',
    severity: 'warning',
    entityType: 'UserSession',
    entityId: 'all-others',
    summary: `Revoked ${result.revokedCount} other active session(s).`,
    ipAddress: getClientIp(req),
    userAgent: req.get('user-agent'),
    metadata: { revokedCount: result.revokedCount },
  });

  sendSuccess(res, {
    revokedCount: result.revokedCount,
    sessions: result.remainingSessions,
  });
}

export async function workspaceListAuditLogs(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const query = req.query as unknown as { action?: string; search?: string; limit?: number };
  const logs = await listWorkspaceAuditEvents({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    action: query.action,
    search: query.search,
    limit: query.limit,
  });

  sendSuccess(res, {
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    totalCount: logs.length,
    logs,
  });
}

export async function workspaceRecordAuditLog(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const body = req.body as {
    action: AuditActionType;
    severity?: AuditSeverity;
    entityType: string;
    entityId?: string | null;
    summary: string;
    actorName?: string;
    actorEmail?: string;
    actorRole?: string;
    metadata?: Record<string, unknown>;
  };

  const entry = await recordWorkspaceAuditEvent({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    actorName: body.actorName,
    actorEmail: body.actorEmail,
    actorRole: body.actorRole ?? ctx.actorRole,
    action: body.action,
    severity: body.severity,
    entityType: body.entityType,
    entityId: body.entityId,
    summary: body.summary,
    ipAddress: getClientIp(req),
    userAgent: req.get('user-agent'),
    metadata: body.metadata,
  });

  sendSuccess(res, { log: entry }, 201);
}

export async function workspaceListSupportTickets(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const tickets = await listWorkspaceSupportTickets({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
  });
  sendSuccess(res, { tickets });
}

export async function workspaceCreateSupportTicket(req: Request, res: Response): Promise<void> {
  const ctx = resolveStrictWorkspaceHeader(req);
  const body = req.body as {
    subject: string;
    category: string;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    message: string;
    contactEmail: string;
  };

  const ticket = await createWorkspaceSupportTicket({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    subject: body.subject,
    category: body.category,
    priority: body.priority,
    message: body.message,
    contactEmail: body.contactEmail,
  });

  await recordWorkspaceAuditEvent({
    workspaceScope: ctx.workspaceScope,
    workspaceKey: ctx.workspaceKey,
    workspaceName: ctx.workspaceName,
    actorRole: ctx.actorRole,
    action: 'SUPPORT_TICKET_CREATED',
    entityType: 'SupportTicket',
    entityId: ticket.ticketNumber,
    summary: `Submitted support request ${ticket.ticketNumber} (${ticket.category}).`,
    ipAddress: getClientIp(req),
    userAgent: req.get('user-agent'),
    metadata: {
      ticketNumber: ticket.ticketNumber,
      category: ticket.category,
      priority: ticket.priority,
    },
  });

  sendSuccess(res, { ticket }, 201);
}

/* ============================================================================
 * AUTHENTICATED PRISMA MYSQL ROUTES (/api/v1/system/*)
 * Enforces requireAuth + requireWorkspaceAccess() + RBAC + strict workspaceId
 * ========================================================================== */

export async function authListAuditLogs(req: Request, res: Response): Promise<void> {
  const prisma = getPrismaClient();
  const ws = req.workspaceContext!;
  const query = req.query as unknown as { action?: string; search?: string; limit?: number };

  const rows = await prisma.auditLog.findMany({
    where: {
      workspaceId: ws.id,
      ...(query.action && query.action !== 'ALL' ? { action: query.action } : {}),
    },
    include: {
      user: { select: { email: true, profile: { select: { fullName: true } } } },
    },
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(query.limit ?? 100, 1), 250),
  });

  const logs = rows
    .map((row) => ({
      id: row.id.toString(),
      workspaceId: row.workspaceId?.toString() ?? null,
      workspaceName: ws.name,
      workspaceType: ws.type,
      actorName: row.user?.profile?.fullName ?? 'System',
      actorEmail: row.user?.email ?? 'system@fintrack.app',
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      ipAddress: maskIpAddress(row.ipAddress),
      userAgent: row.userAgent ?? 'Unknown client',
      before: sanitizeAuditMetadata(row.beforeJson),
      after: sanitizeAuditMetadata(row.afterJson),
      createdAt: row.createdAt.toISOString(),
    }))
    .filter((entry) => {
      if (!query.search?.trim()) return true;
      const q = query.search.trim().toLowerCase();
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.entityType.toLowerCase().includes(q) ||
        entry.actorName.toLowerCase().includes(q) ||
        entry.actorEmail.toLowerCase().includes(q)
      );
    });

  sendSuccess(res, {
    workspaceId: ws.id.toString(),
    workspaceName: ws.name,
    workspaceType: ws.type,
    totalCount: logs.length,
    logs,
  });
}

export async function authGetNotificationPreferences(req: Request, res: Response): Promise<void> {
  const prisma = getPrismaClient();
  const ws = req.workspaceContext!;
  const userId = req.authUser!.id;

  const row = await prisma.setting.findUnique({
    where: {
      workspaceId_userId_settingKey: {
        workspaceId: ws.id,
        userId,
        settingKey: 'notification_preferences',
      },
    },
  });

  const preferences: NotificationPreferences = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...((row?.settingValue as Partial<NotificationPreferences> | undefined) ?? {}),
  };

  sendSuccess(res, { preferences });
}

export async function authUpdateNotificationPreferences(
  req: Request,
  res: Response
): Promise<void> {
  const prisma = getPrismaClient();
  const ws = req.workspaceContext!;
  const userId = req.authUser!.id;
  const patch = req.body as Partial<NotificationPreferences>;

  const existing = await prisma.setting.findUnique({
    where: {
      workspaceId_userId_settingKey: {
        workspaceId: ws.id,
        userId,
        settingKey: 'notification_preferences',
      },
    },
  });

  const merged: NotificationPreferences = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...((existing?.settingValue as Partial<NotificationPreferences> | undefined) ?? {}),
    ...patch,
  };

  await prisma.setting.upsert({
    where: {
      workspaceId_userId_settingKey: {
        workspaceId: ws.id,
        userId,
        settingKey: 'notification_preferences',
      },
    },
    create: {
      workspaceId: ws.id,
      userId,
      settingKey: 'notification_preferences',
      settingValue: merged as unknown as object,
    },
    update: {
      settingValue: merged as unknown as object,
    },
  });

  sendSuccess(res, { preferences: merged });
}

export async function authGetBusinessInvoiceSettings(req: Request, res: Response): Promise<void> {
  const prisma = getPrismaClient();
  const ws = req.workspaceContext!;
  const userId = req.authUser!.id;
  const business = await prisma.business.findUnique({ where: { workspaceId: ws.id } });
  if (!business) {
    throw new NotFoundError('Business profile not found for active workspace.');
  }

  const [setting, notifRow] = await Promise.all([
    prisma.setting.findFirst({
      where: { workspaceId: ws.id, settingKey: 'business_invoice_settings' },
    }),
    prisma.setting.findUnique({
      where: {
        workspaceId_userId_settingKey: {
          workspaceId: ws.id,
          userId,
          settingKey: 'notification_preferences',
        },
      },
    }),
  ]);

  const invoiceSettings: InvoiceSettingsConfig = {
    ...DEFAULT_INVOICE_SETTINGS,
    ...((setting?.settingValue as Partial<InvoiceSettingsConfig> | undefined) ?? {}),
  };
  const notificationPreferences: NotificationPreferences = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...((notifRow?.settingValue as Partial<NotificationPreferences> | undefined) ?? {}),
  };

  sendSuccess(res, {
    role: ws.role,
    canEdit: ws.role === 'OWNER' || ws.role === 'ADMIN',
    business: {
      id: business.id.toString(),
      workspaceId: business.workspaceId.toString(),
      legalName: business.legalName,
      displayName: business.displayName,
      businessType: business.businessType,
      industry: business.industry,
      taxId: business.taxId,
      panNumber: business.panNumber,
      logoUrl: business.logoUrl,
      contactEmail: business.contactEmail,
      contactPhone: business.contactPhone,
      baseCurrency: business.baseCurrency,
      fiscalYearStartMonth: business.fiscalYearStartMonth,
      addressLine1: business.addressLine1,
      city: business.city,
      country: business.country,
      website: business.website,
    },
    invoiceSettings,
    notificationPreferences,
  });
}

export async function authUpdateBusinessInvoiceSettings(
  req: Request,
  res: Response
): Promise<void> {
  const prisma = getPrismaClient();
  const ws = req.workspaceContext!;
  const userId = req.authUser!.id;
  const body = req.body as Record<string, unknown>;

  if (typeof body.gstin === 'string' && body.gstin.trim()) {
    const check = validateGstinFormat(body.gstin);
    if (!check.valid) {
      throw new BadRequestError(check.error ?? 'Invalid GSTIN.', undefined, 'INVALID_GSTIN');
    }
    body.gstin = check.normalized;
  }

  if (typeof body.pan === 'string' && body.pan.trim()) {
    const panCheck = validatePanFormat(body.pan);
    if (!panCheck.valid) {
      throw new BadRequestError(panCheck.error ?? 'Invalid PAN.', undefined, 'INVALID_PAN');
    }
    body.pan = panCheck.normalized;
  }

  const business = await prisma.business.findUnique({ where: { workspaceId: ws.id } });
  if (!business) {
    throw new NotFoundError('Business profile not found for active workspace.');
  }

  const updatedBusiness = await prisma.business.update({
    where: { workspaceId: ws.id },
    data: {
      ...(typeof body.companyName === 'string' ? { displayName: body.companyName } : {}),
      ...(typeof body.legalName === 'string' ? { legalName: body.legalName } : {}),
      ...(typeof body.businessType === 'string' ? { businessType: body.businessType } : {}),
      ...(typeof body.industry === 'string' ? { industry: body.industry } : {}),
      ...(typeof body.gstin === 'string' ? { taxId: body.gstin || null } : {}),
      ...(typeof body.pan === 'string' ? { panNumber: body.pan || null } : {}),
      ...(typeof body.contactEmail === 'string' ? { contactEmail: body.contactEmail || null } : {}),
      ...(typeof body.contactPhone === 'string' ? { contactPhone: body.contactPhone || null } : {}),
      ...(typeof body.address === 'string' ? { addressLine1: body.address || null } : {}),
      ...(typeof body.city === 'string' ? { city: body.city || null } : {}),
      ...(typeof body.country === 'string' ? { country: body.country || null } : {}),
      ...(typeof body.website === 'string' ? { website: body.website || null } : {}),
      ...(typeof body.defaultCurrency === 'string' ? { baseCurrency: body.defaultCurrency } : {}),
      ...(typeof body.fiscalYearStartMonth === 'number'
        ? { fiscalYearStartMonth: body.fiscalYearStartMonth }
        : {}),
    },
  });

  const existingSetting = await prisma.setting.findFirst({
    where: { workspaceId: ws.id, settingKey: 'business_invoice_settings' },
  });

  const invoiceSettings: InvoiceSettingsConfig = {
    ...DEFAULT_INVOICE_SETTINGS,
    ...((existingSetting?.settingValue as Partial<InvoiceSettingsConfig> | undefined) ?? {}),
    ...((body.invoiceSettings as Partial<InvoiceSettingsConfig> | undefined) ?? {}),
  };

  if (existingSetting) {
    await prisma.setting.update({
      where: { id: existingSetting.id },
      data: { settingValue: invoiceSettings as unknown as object },
    });
  } else {
    await prisma.setting.create({
      data: {
        workspaceId: ws.id,
        userId,
        settingKey: 'business_invoice_settings',
        settingValue: invoiceSettings as unknown as object,
      },
    });
  }

  let savedNotifPrefs: NotificationPreferences | undefined;
  if (body.notificationPreferences && typeof body.notificationPreferences === 'object') {
    const existingNotif = await prisma.setting.findUnique({
      where: {
        workspaceId_userId_settingKey: {
          workspaceId: ws.id,
          userId,
          settingKey: 'notification_preferences',
        },
      },
    });
    savedNotifPrefs = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...((existingNotif?.settingValue as Partial<NotificationPreferences> | undefined) ?? {}),
      ...(body.notificationPreferences as Partial<NotificationPreferences>),
    };
    await prisma.setting.upsert({
      where: {
        workspaceId_userId_settingKey: {
          workspaceId: ws.id,
          userId,
          settingKey: 'notification_preferences',
        },
      },
      create: {
        workspaceId: ws.id,
        userId,
        settingKey: 'notification_preferences',
        settingValue: savedNotifPrefs as unknown as object,
      },
      update: { settingValue: savedNotifPrefs as unknown as object },
    });
  }

  await prisma.auditLog.create({
    data: {
      workspaceId: ws.id,
      userId,
      action: 'SETTINGS_UPDATED',
      entityType: 'BusinessSettings',
      entityId: updatedBusiness.id.toString(),
      ipAddress: getClientIp(req).slice(0, 64),
      userAgent: (req.get('user-agent') ?? 'FinTrack Client').slice(0, 255),
      afterJson: sanitizeAuditMetadata({
        displayName: updatedBusiness.displayName,
        taxId: updatedBusiness.taxId,
        panNumber: updatedBusiness.panNumber,
        invoicePrefix: invoiceSettings.prefix,
        paymentTermsDays: invoiceSettings.paymentTermsDays,
      }) as object,
    },
  });

  sendSuccess(res, {
    business: {
      id: updatedBusiness.id.toString(),
      displayName: updatedBusiness.displayName,
      legalName: updatedBusiness.legalName,
      taxId: updatedBusiness.taxId,
      panNumber: updatedBusiness.panNumber,
      baseCurrency: updatedBusiness.baseCurrency,
      fiscalYearStartMonth: updatedBusiness.fiscalYearStartMonth,
    },
    invoiceSettings,
    ...(savedNotifPrefs ? { notificationPreferences: savedNotifPrefs } : {}),
  });
}

export async function authExportBusinessData(req: Request, res: Response): Promise<void> {
  const ws = req.workspaceContext!;
  const userId = req.authUser!.id;
  const data = await accountSettingsService.exportBusinessWorkspaceData(ws.id, userId, {
    ipAddress: getClientIp(req),
    userAgent: req.get('user-agent'),
  });
  sendSuccess(res, data);
}

export async function runCronReminders(req: Request, res: Response): Promise<void> {
  const env = loadServerEnv();
  if (!env.cronSecret) {
    res.status(503).json({
      success: false,
      error: {
        code: 'CRON_SECRET_NOT_CONFIGURED',
        message: 'Configure CRON_SECRET on the backend to enable scheduled reminder sweeps.',
      },
    });
    return;
  }
  const authHeader = req.get('authorization') ?? '';
  const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(env.cronSecret, 'utf8');
  if (!provided || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new UnauthorizedError('Invalid scheduled reminder authorization secret.');
  }
  const summary = await accountSettingsService.runScheduledReminderSweep();
  sendSuccess(res, summary);
}

export async function authListSupportTickets(req: Request, res: Response): Promise<void> {
  const prisma = getPrismaClient();
  const ws = req.workspaceContext!;
  const rows = await prisma.supportTicket.findMany({
    where: { workspaceId: ws.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  sendSuccess(res, {
    tickets: rows.map((row) => ({
      id: row.id.toString(),
      ticketNumber: row.ticketNumber,
      subject: row.subject,
      category: row.category,
      priority: row.priority,
      message: row.message,
      contactEmail: row.contactEmail,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
  });
}

export async function authCreateSupportTicket(req: Request, res: Response): Promise<void> {
  const prisma = getPrismaClient();
  const ws = req.workspaceContext!;
  const userId = req.authUser!.id;
  const body = req.body as {
    subject: string;
    category: string;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    message: string;
    contactEmail: string;
  };

  const ticketNumber = `FT-SUP-${new Date().getUTCFullYear()}-${crypto
    .randomBytes(2)
    .toString('hex')
    .toUpperCase()}`;

  const created = await prisma.supportTicket.create({
    data: {
      ticketNumber,
      workspaceId: ws.id,
      userId,
      subject: body.subject,
      category: body.category,
      priority: body.priority,
      message: body.message,
      contactEmail: body.contactEmail,
    },
  });

  await prisma.auditLog.create({
    data: {
      workspaceId: ws.id,
      userId,
      action: 'SUPPORT_TICKET_CREATED',
      entityType: 'SupportTicket',
      entityId: created.ticketNumber,
      ipAddress: getClientIp(req).slice(0, 64),
      userAgent: (req.get('user-agent') ?? 'FinTrack Client').slice(0, 255),
      afterJson: sanitizeAuditMetadata({
        ticketNumber: created.ticketNumber,
        category: created.category,
        priority: created.priority,
      }) as object,
    },
  });

  sendSuccess(
    res,
    {
      ticket: {
        id: created.id.toString(),
        ticketNumber: created.ticketNumber,
        subject: created.subject,
        category: created.category,
        priority: created.priority,
        message: created.message,
        contactEmail: created.contactEmail,
        status: created.status,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      },
    },
    201
  );
}

export async function authGetReconciliationAudit(req: Request, res: Response): Promise<void> {
  const ws = req.workspaceContext!;
  const report = await auditWorkspaceConsistency(ws.id);
  sendSuccess(res, report);
}
