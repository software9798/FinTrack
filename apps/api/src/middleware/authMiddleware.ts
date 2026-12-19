import type { NextFunction, Request, Response } from 'express';
import type { WorkspaceRole } from '@prisma/client';
import { getPrismaClient } from '../config/database';
import {
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from '../utils/appError';
import {
  canAccessWorkspaceRecord,
  hasWorkspacePermission,
  type BusinessPermission,
} from '../utils/rbac';
import {
  hashToken,
  parseBigIntId,
  parseCookies,
  SESSION_COOKIE_NAME,
} from '../utils/security';
import {
  computeIdleExpiry,
  isBackgroundPollingRequest,
} from '../services/totpCryptoService';

/**
 * Extracts raw session token from the HTTP-only session cookie first, falling back to
 * `Authorization: Bearer <token>` for programmatic API clients.
 */
export function extractSessionToken(req: Request): string | null {
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME]?.trim();
  if (cookieToken) {
    return cookieToken;
  }

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return bearer;
  }

  return null;
}

/**
 * Verifies a server-side session token (from HTTP-only cookie or Bearer header)
 * against MySQL `user_sessions`.
 */
export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawToken = extractSessionToken(req);
    if (!rawToken) {
      throw new UnauthorizedError('Missing authentication session cookie or Bearer token.');
    }

    const prisma = getPrismaClient();
    const tokenHash = hashToken(rawToken);
    const session = await prisma.userSession.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: { profile: true },
        },
      },
    });

    if (!session) {
      throw new UnauthorizedError('Session is invalid or not found.', 'UNAUTHORIZED');
    }

    if (session.revokedAt !== null) {
      throw new UnauthorizedError(
        'This session has been revoked. Please sign in again.',
        'SESSION_REVOKED'
      );
    }

    const nowMs = Date.now();
    const idleExpired =
      session.idleExpiresAt instanceof Date && session.idleExpiresAt.getTime() <= nowMs;
    const absoluteExpired = session.expiresAt.getTime() <= nowMs;

    if (absoluteExpired || idleExpired) {
      const now = new Date(nowMs);
      const reason = idleExpired && !absoluteExpired ? 'IDLE_TIMEOUT' : 'EXPIRED';
      // Best-effort mark expired session as revoked once and record SESSION_EXPIRED audit event
      await prisma.userSession
        .updateMany({
          where: { id: session.id, revokedAt: null },
          data: { revokedAt: now, revocationReason: reason },
        })
        .catch(() => undefined);

      await prisma.auditLog
        .create({
          data: {
            workspaceId: null,
            userId: session.userId,
            action: 'SESSION_EXPIRED',
            entityType: 'UserSession',
            entityId: session.id.toString(),
            ipAddress: session.ipAddress,
            userAgent: session.userAgent,
            afterJson: {
              sessionId: session.id.toString(),
              reason,
              expiredAt: (idleExpired ? session.idleExpiresAt! : session.expiresAt).toISOString(),
            },
          },
        })
        .catch(() => undefined);

      throw new UnauthorizedError(
        idleExpired && !absoluteExpired
          ? 'Your session timed out due to inactivity. Please sign in again.'
          : 'Your session has expired. Please sign in again.',
        'SESSION_EXPIRED'
      );
    }

    if (!session.user.isActive) {
      throw new UnauthorizedError('This account is currently inactive.', 'ACCOUNT_INACTIVE');
    }

    // Background polling must NEVER indefinitely extend an idle session.
    const isBackground = isBackgroundPollingRequest(req);
    if (!isBackground) {
      const lastTouchMs = (session.lastUserActivityAt ?? session.lastActiveAt).getTime();
      if (nowMs - lastTouchMs > 60_000) {
        const timeoutMinutes = session.user.profile?.idleTimeoutMinutes ?? 60;
        const nextIdleExpiry = computeIdleExpiry({
          nowMs,
          idleTimeoutMinutes: timeoutMinutes,
          absoluteExpiresAt: session.expiresAt,
        });
        await prisma.userSession
          .update({
            where: { id: session.id },
            data: {
              lastActiveAt: new Date(nowMs),
              lastUserActivityAt: new Date(nowMs),
              idleExpiresAt: nextIdleExpiry,
            },
          })
          .catch(() => undefined);
      }
    }

    req.authUser = {
      id: session.user.id,
      email: session.user.email,
      fullName: session.user.profile?.fullName ?? session.user.email,
      sessionId: session.id,
      defaultWorkspaceId: session.user.defaultWorkspaceId,
      emailVerified: session.user.emailVerifiedAt !== null,
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Enforces strict multi-workspace tenant isolation on every financial and business route.
 * Never trusts a frontend-supplied workspaceId without verifying server-side membership,
 * workspace active/non-archived state, Personal Finance owner-only isolation, and RBAC roles.
 */
export function requireWorkspaceAccess(
  allowedRoles?: WorkspaceRole[],
  requiredPermission?: BusinessPermission
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.authUser) {
        throw new UnauthorizedError('Authentication required before workspace resolution.');
      }

      const rawWorkspaceId =
        req.params.workspaceId ||
        req.headers['x-workspace-id'] ||
        req.query.workspaceId;

      if (!rawWorkspaceId) {
        throw new BadRequestError(
          'Missing workspace context. Supply X-Workspace-Id header or workspaceId parameter.'
        );
      }

      const workspaceId = parseBigIntId(rawWorkspaceId, 'workspaceId');
      const prisma = getPrismaClient();

      const membership = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId: req.authUser.id,
          },
        },
        include: {
          workspace: {
            include: { business: true },
          },
        },
      });

      if (!membership) {
        throw new ForbiddenError('You do not have active access to this workspace.');
      }

      const canAccess = canAccessWorkspaceRecord({
        workspaceType: membership.workspace.type,
        workspaceOwnerId: membership.workspace.ownerId,
        requestingUserId: req.authUser.id,
        membershipStatus: membership.status,
        workspaceActive: membership.workspace.isActive,
        workspaceArchivedAt: membership.workspace.archivedAt,
      });

      if (!canAccess) {
        if (membership.workspace.archivedAt !== null || !membership.workspace.isActive) {
          throw new ForbiddenError(
            'This workspace is archived or inactive.',
            'WORKSPACE_ARCHIVED'
          );
        }
        if (
          membership.workspace.type === 'PERSONAL' &&
          membership.workspace.ownerId !== req.authUser.id
        ) {
          throw new ForbiddenError(
            'Personal Finance workspaces are strictly private to their owner.',
            'PERSONAL_WORKSPACE_ISOLATED'
          );
        }
        throw new ForbiddenError('You do not have active access to this workspace.');
      }

      if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(membership.role)) {
        throw new ForbiddenError(
          `Role ${membership.role} is not permitted to perform this operation.`,
          'INSUFFICIENT_ROLE'
        );
      }

      if (requiredPermission && !hasWorkspacePermission(membership.role, requiredPermission)) {
        throw new ForbiddenError(
          `Role ${membership.role} lacks permission '${requiredPermission}'.`,
          'INSUFFICIENT_PERMISSION'
        );
      }

      req.workspaceContext = {
        id: membership.workspace.id,
        ownerId: membership.workspace.ownerId,
        name: membership.workspace.name,
        type: membership.workspace.type,
        role: membership.role,
        currencyCode: membership.workspace.currencyCode,
        businessId: membership.workspace.business?.id,
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Guarantees that Business-only endpoints (customers, vendors, products, invoices, invitations)
 * can NEVER execute against a PERSONAL workspace.
 */
export function requireBusinessWorkspace(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.workspaceContext) {
    next(new ForbiddenError('Workspace context has not been verified.'));
    return;
  }

  if (req.workspaceContext.type !== 'BUSINESS' || !req.workspaceContext.businessId) {
    next(
      new ForbiddenError(
        'This endpoint requires an active Business Workspace. Personal and business records are strictly separated.',
        'BUSINESS_WORKSPACE_REQUIRED'
      )
    );
    return;
  }

  next();
}

/**
 * Guarantees that Personal Finance-only endpoints execute exclusively against the
 * authenticated user's own PERSONAL workspace (never a Business workspace or another user's data).
 */
export function requirePersonalWorkspace(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.authUser || !req.workspaceContext) {
    next(new ForbiddenError('Workspace context has not been verified.'));
    return;
  }

  if (
    req.workspaceContext.type !== 'PERSONAL' ||
    req.workspaceContext.ownerId !== req.authUser.id
  ) {
    next(
      new ForbiddenError(
        'This endpoint is strictly restricted to the authenticated user\'s Personal Finance workspace.',
        'PERSONAL_WORKSPACE_REQUIRED'
      )
    );
    return;
  }

  next();
}
