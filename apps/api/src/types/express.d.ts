import type { WorkspaceRole, WorkspaceType } from '@prisma/client';

export interface AuthenticatedUserContext {
  id: bigint;
  email: string;
  fullName: string;
  sessionId: bigint;
  defaultWorkspaceId: bigint | null;
  emailVerified: boolean;
}

export interface ActiveWorkspaceContext {
  id: bigint;
  ownerId: bigint;
  name: string;
  type: WorkspaceType;
  role: WorkspaceRole;
  currencyCode: string;
  businessId?: bigint;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUserContext;
      workspaceContext?: ActiveWorkspaceContext;
    }
  }
}
