import type { Request, Response } from 'express';
import { serverEnv } from '../config/env';
import { extractSessionToken } from '../middleware/authMiddleware';
import * as authWorkspaceService from '../services/authWorkspaceService';
import { sendCreated, sendSuccess } from '../utils/apiResponse';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  parseBigIntId,
} from '../utils/security';

function setSessionCookie(res: Response, rawToken: string): void {
  const maxAgeSeconds = serverEnv.sessionTtlHours * 3600;
  res.setHeader('Set-Cookie', buildSessionCookie(rawToken, maxAgeSeconds));
}

function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', buildClearSessionCookie());
}

/* ---- /auth ---- */

export async function register(req: Request, res: Response): Promise<void> {
  const result = await authWorkspaceService.registerUser(req.body, {
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
    priorSessionToken: extractSessionToken(req),
  });
  setSessionCookie(res, result.token);
  sendCreated(res, result);
}

export async function login(req: Request, res: Response): Promise<void> {
  const result = await authWorkspaceService.loginUser(req.body, {
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
    priorSessionToken: extractSessionToken(req),
  });
  setSessionCookie(res, result.token);
  sendSuccess(res, result);
}

export async function logout(req: Request, res: Response): Promise<void> {
  if (req.authUser) {
    await authWorkspaceService.logoutSession(req.authUser.sessionId, req.authUser.id);
  } else {
    await authWorkspaceService.logoutSessionByToken(extractSessionToken(req));
  }
  clearSessionCookie(res);
  sendSuccess(res, { loggedOut: true });
}

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  const result = await authWorkspaceService.requestPasswordReset(req.body.email, {
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  sendSuccess(res, result);
}

export async function resetPassword(req: Request, res: Response): Promise<void> {
  const result = await authWorkspaceService.resetPasswordWithToken(req.body, {
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  clearSessionCookie(res);
  sendSuccess(res, result);
}

export async function verifyEmail(req: Request, res: Response): Promise<void> {
  const result = await authWorkspaceService.verifyEmailWithToken(req.body.token, {
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  });
  sendSuccess(res, result);
}

export async function resendVerification(req: Request, res: Response): Promise<void> {
  const result = await authWorkspaceService.resendEmailVerification(req.authUser!.id);
  sendSuccess(res, result);
}

export async function changePassword(req: Request, res: Response): Promise<void> {
  const result = await authWorkspaceService.changePassword(
    req.authUser!.id,
    req.authUser!.sessionId,
    req.body,
    {
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    }
  );
  setSessionCookie(res, result.token);
  sendSuccess(res, result);
}

export async function listSessions(req: Request, res: Response): Promise<void> {
  const sessions = await authWorkspaceService.listUserSessions(
    req.authUser!.id,
    req.authUser!.sessionId
  );
  sendSuccess(res, sessions);
}

export async function revokeSession(req: Request, res: Response): Promise<void> {
  const targetSessionId = parseBigIntId(req.params.sessionId, 'sessionId');
  const result = await authWorkspaceService.revokeUserSession(
    req.authUser!.id,
    targetSessionId,
    req.authUser!.sessionId
  );
  if (result.revokedCurrentSession) {
    clearSessionCookie(res);
  }
  sendSuccess(res, result);
}

export async function revokeOtherSessions(req: Request, res: Response): Promise<void> {
  const result = await authWorkspaceService.revokeOtherUserSessions(
    req.authUser!.id,
    req.authUser!.sessionId
  );
  sendSuccess(res, result);
}

export async function me(req: Request, res: Response): Promise<void> {
  const profile = await authWorkspaceService.getUserProfile(req.authUser!.id);
  sendSuccess(res, profile);
}

/* ---- /users ---- */

export async function getProfile(req: Request, res: Response): Promise<void> {
  const profile = await authWorkspaceService.getUserProfile(req.authUser!.id);
  sendSuccess(res, profile);
}

export async function updateProfile(req: Request, res: Response): Promise<void> {
  const updated = await authWorkspaceService.updateUserProfile(req.authUser!.id, req.body);
  sendSuccess(res, updated);
}

/* ---- /workspaces ---- */

export async function listWorkspaces(req: Request, res: Response): Promise<void> {
  const workspaces = await authWorkspaceService.listUserWorkspaces(req.authUser!.id);
  sendSuccess(res, workspaces);
}

export async function switchWorkspace(req: Request, res: Response): Promise<void> {
  const workspaceId = parseBigIntId(req.body.workspaceId, 'workspaceId');
  const result = await authWorkspaceService.verifyAndSwitchWorkspace(req.authUser!.id, workspaceId);
  sendSuccess(res, result);
}

export async function createWorkspace(req: Request, res: Response): Promise<void> {
  const workspace = await authWorkspaceService.createWorkspace(req.authUser!.id, req.body);
  sendCreated(res, workspace);
}

export async function listWorkspaceMembers(req: Request, res: Response): Promise<void> {
  const members = await authWorkspaceService.listWorkspaceMembers(req.workspaceContext!.id);
  sendSuccess(res, members);
}

export async function listWorkspaceInvitations(req: Request, res: Response): Promise<void> {
  const invitations = await authWorkspaceService.listWorkspaceInvitations(req.workspaceContext!.id);
  sendSuccess(res, invitations);
}

export async function inviteMember(req: Request, res: Response): Promise<void> {
  const invitation = await authWorkspaceService.inviteWorkspaceMember(
    req.workspaceContext!.id,
    req.authUser!.id,
    req.workspaceContext!.role,
    req.body
  );
  sendCreated(res, invitation);
}

export async function acceptInvitation(req: Request, res: Response): Promise<void> {
  const result = await authWorkspaceService.acceptWorkspaceInvitation(
    req.authUser!.id,
    req.authUser!.email,
    req.body.token
  );
  sendSuccess(res, result);
}

export async function revokeInvitation(req: Request, res: Response): Promise<void> {
  const invitationId = parseBigIntId(req.params.invitationId, 'invitationId');
  const result = await authWorkspaceService.revokeWorkspaceInvitation(
    req.workspaceContext!.id,
    invitationId,
    req.authUser!.id
  );
  sendSuccess(res, result);
}

export async function changeMemberRole(req: Request, res: Response): Promise<void> {
  const memberId = parseBigIntId(req.params.memberId, 'memberId');
  const updated = await authWorkspaceService.changeWorkspaceMemberRole(
    req.workspaceContext!.id,
    memberId,
    req.authUser!.id,
    req.workspaceContext!.role,
    req.body.role
  );
  sendSuccess(res, updated);
}

export async function removeMember(req: Request, res: Response): Promise<void> {
  const memberId = parseBigIntId(req.params.memberId, 'memberId');
  const result = await authWorkspaceService.removeWorkspaceMember(
    req.workspaceContext!.id,
    memberId,
    req.authUser!.id,
    req.workspaceContext!.role
  );
  sendSuccess(res, result);
}

/* ---- /businesses ---- */

export async function listBusinesses(req: Request, res: Response): Promise<void> {
  const includeArchived = req.query.includeArchived === 'true';
  const businesses = await authWorkspaceService.listUserBusinesses(
    req.authUser!.id,
    includeArchived
  );
  sendSuccess(res, businesses);
}

export async function createBusiness(req: Request, res: Response): Promise<void> {
  const created = await authWorkspaceService.createBusinessWithWorkspace(
    req.authUser!.id,
    req.body
  );
  sendCreated(res, created);
}

export async function updateBusiness(req: Request, res: Response): Promise<void> {
  const updated = await authWorkspaceService.updateBusinessProfile(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    req.authUser!.id,
    req.body
  );
  sendSuccess(res, updated);
}

export async function archiveBusiness(req: Request, res: Response): Promise<void> {
  const result = await authWorkspaceService.archiveBusinessWorkspace(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    req.authUser!.id
  );
  sendSuccess(res, result);
}

/* ---- /notifications ---- */

export async function listNotifications(req: Request, res: Response): Promise<void> {
  const rawWs = req.headers['x-workspace-id'];
  const workspaceId = rawWs ? parseBigIntId(rawWs, 'workspaceId') : undefined;
  const items = await authWorkspaceService.listNotifications(req.authUser!.id, workspaceId);
  sendSuccess(res, items);
}

export async function markNotificationRead(req: Request, res: Response): Promise<void> {
  const id = parseBigIntId(req.params.id, 'notificationId');
  const result = await authWorkspaceService.markNotificationRead(req.authUser!.id, id);
  sendSuccess(res, result);
}

export async function markAllNotificationsRead(req: Request, res: Response): Promise<void> {
  const result = await authWorkspaceService.markAllNotificationsRead(req.authUser!.id);
  sendSuccess(res, result);
}
