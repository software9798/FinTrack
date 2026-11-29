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

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= Date.now() ||
      !session.user.isActive
    ) {
      throw new UnauthorizedError('Session is invalid, revoked, or expired.');
    }

    // Best-effort touch of lastActiveAt without failing request if concurrent update occurs
    if (Date.now() - session.lastActiveAt.getTime() > 60_000) {
      await prisma.userSession
        .update({
          where: { id: session.id },
          data: { lastActiveAt: new Date() },
        })
        .catch(() => undefined);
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
