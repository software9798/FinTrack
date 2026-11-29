import type { WorkspaceRole, WorkspaceType } from '@prisma/client';

export type BusinessPermission =
  | 'workspace:read'
  | 'workspace:archive'
  | 'business:edit'
  | 'members:read'
  | 'members:invite'
  | 'members:change_role'
  | 'members:remove'
  | 'accounts:write'
  | 'transactions:write'
  | 'transactions:void'
  | 'transfers:write'
  | 'budgets:write'
  | 'goals:write'
  | 'assets:write'
  | 'invoices:write'
  | 'payments:write'
  | 'bills:write'
  | 'bills:pay'
  | 'customers_vendors:write'
  | 'products:write'
  | 'reports:read';

const ROLE_RANK: Record<WorkspaceRole, number> = {
  OWNER: 4,
  ADMIN: 3,
  ACCOUNTANT: 2,
  EMPLOYEE: 1,
};

const ROLE_PERMISSIONS: Record<WorkspaceRole, ReadonlySet<BusinessPermission>> = {
  OWNER: new Set<BusinessPermission>([
    'workspace:read',
    'workspace:archive',
    'business:edit',
    'members:read',
    'members:invite',
    'members:change_role',
    'members:remove',
    'accounts:write',
    'transactions:write',
    'transactions:void',
    'transfers:write',
    'budgets:write',
    'goals:write',
    'assets:write',
    'invoices:write',
    'payments:write',
    'bills:write',
    'bills:pay',
    'customers_vendors:write',
    'products:write',
    'reports:read',
  ]),
  ADMIN: new Set<BusinessPermission>([
    'workspace:read',
    'business:edit',
    'members:read',
    'members:invite',
    'members:change_role',
    'members:remove',
    'accounts:write',
    'transactions:write',
    'transactions:void',
    'transfers:write',
    'budgets:write',
    'goals:write',
    'assets:write',
    'invoices:write',
    'payments:write',
    'bills:write',
    'bills:pay',
    'customers_vendors:write',
    'products:write',
    'reports:read',
  ]),
  ACCOUNTANT: new Set<BusinessPermission>([
    'workspace:read',
    'members:read',
    'transactions:write',
    'invoices:write',
    'payments:write',
    'bills:write',
    'customers_vendors:write',
    'reports:read',
  ]),
  EMPLOYEE: new Set<BusinessPermission>([
    'workspace:read',
    'members:read',
    'reports:read',
  ]),
};

/**
 * Checks whether a workspace role grants a specific permission.
 */
export function hasWorkspacePermission(
  role: WorkspaceRole,
  permission: BusinessPermission
): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

/**
 * Enforces strict Personal Finance privacy:
 * Only the sole owner of a PERSONAL workspace can access it.
 * Business employees, accountants, or admins can NEVER access another user's Personal Finance data.
 */
export function canAccessWorkspaceRecord(params: {
  workspaceType: WorkspaceType;
  workspaceOwnerId: bigint;
  requestingUserId: bigint;
  membershipStatus: 'ACTIVE' | 'SUSPENDED' | 'REMOVED' | null;
  workspaceActive: boolean;
  workspaceArchivedAt: Date | null;
}): boolean {
  if (!params.workspaceActive || params.workspaceArchivedAt !== null) {
    return false;
  }
  if (params.membershipStatus !== 'ACTIVE') {
    return false;
  }
  if (params.workspaceType === 'PERSONAL') {
    return params.workspaceOwnerId === params.requestingUserId;
  }
  return true;
}

/**
 * Checks whether an actor with `actorRole` can invite or assign `targetRole`.
 * - Only OWNER and ADMIN can invite/assign roles.
 * - Nobody can invite or assign OWNER via invitation/role-change (ownership is immutable).
 * - ADMIN cannot promote someone to ADMIN or demote another ADMIN unless actor is OWNER.
 */
export function canAssignRole(actorRole: WorkspaceRole, targetRole: WorkspaceRole): boolean {
  if (targetRole === 'OWNER') return false;
  if (actorRole === 'OWNER') {
    return targetRole === 'ADMIN' || targetRole === 'ACCOUNTANT' || targetRole === 'EMPLOYEE';
  }
  if (actorRole === 'ADMIN') {
    return targetRole === 'ACCOUNTANT' || targetRole === 'EMPLOYEE';
  }
  return false;
}

/**
 * Checks whether an actor can modify or remove an existing workspace member.
 * - Cannot modify/remove OWNER.
 * - Cannot remove yourself via member-removal endpoint.
 * - Actor must strictly outrank target member's role.
 */
export function canManageMember(params: {
  actorRole: WorkspaceRole;
  actorUserId: bigint;
  targetRole: WorkspaceRole;
  targetUserId: bigint;
}): boolean {
  if (params.targetRole === 'OWNER') return false;
  if (params.actorUserId === params.targetUserId) return false;
  return ROLE_RANK[params.actorRole] > ROLE_RANK[params.targetRole];
}
