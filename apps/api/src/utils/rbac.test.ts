import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canAccessWorkspaceRecord,
  canAssignRole,
  canManageMember,
  hasWorkspacePermission,
} from './rbac';

test('RBAC matrix enforces Owner, Admin, Accountant, and Employee permissions accurately', () => {
  assert.equal(hasWorkspacePermission('OWNER', 'workspace:archive'), true);
  assert.equal(hasWorkspacePermission('ADMIN', 'workspace:archive'), false);
  assert.equal(hasWorkspacePermission('ADMIN', 'members:invite'), true);
  assert.equal(hasWorkspacePermission('ACCOUNTANT', 'transactions:write'), true);
  assert.equal(hasWorkspacePermission('ACCOUNTANT', 'invoices:write'), true);
  assert.equal(hasWorkspacePermission('ACCOUNTANT', 'members:invite'), false);
  assert.equal(hasWorkspacePermission('EMPLOYEE', 'workspace:read'), true);
  assert.equal(hasWorkspacePermission('EMPLOYEE', 'transactions:write'), false);
  assert.equal(hasWorkspacePermission('EMPLOYEE', 'members:invite'), false);
});

test('canAccessWorkspaceRecord strictly blocks non-owners from PERSONAL workspaces and blocks archived workspaces', () => {
  // Owner accessing active personal workspace -> allowed
  assert.equal(
    canAccessWorkspaceRecord({
      workspaceType: 'PERSONAL',
      workspaceOwnerId: 1n,
      requestingUserId: 1n,
      membershipStatus: 'ACTIVE',
      workspaceActive: true,
      workspaceArchivedAt: null,
    }),
    true
  );

  // Employee or another user attempting to read owner's PERSONAL workspace -> blocked
  assert.equal(
    canAccessWorkspaceRecord({
      workspaceType: 'PERSONAL',
      workspaceOwnerId: 1n,
      requestingUserId: 2n,
      membershipStatus: 'ACTIVE',
      workspaceActive: true,
      workspaceArchivedAt: null,
    }),
    false
  );

  // Archived business workspace -> blocked even for owner
  assert.equal(
    canAccessWorkspaceRecord({
      workspaceType: 'BUSINESS',
      workspaceOwnerId: 1n,
      requestingUserId: 1n,
      membershipStatus: 'ACTIVE',
      workspaceActive: false,
      workspaceArchivedAt: new Date(),
    }),
    false
  );
});

test('canAssignRole and canManageMember enforce role hierarchy and protect Owner immutability', () => {
  assert.equal(canAssignRole('OWNER', 'ADMIN'), true);
  assert.equal(canAssignRole('OWNER', 'ACCOUNTANT'), true);
  assert.equal(canAssignRole('OWNER', 'EMPLOYEE'), true);
  assert.equal(canAssignRole('OWNER', 'OWNER'), false);

  assert.equal(canAssignRole('ADMIN', 'ACCOUNTANT'), true);
  assert.equal(canAssignRole('ADMIN', 'EMPLOYEE'), true);
  assert.equal(canAssignRole('ADMIN', 'ADMIN'), false);

  assert.equal(canAssignRole('ACCOUNTANT', 'EMPLOYEE'), false);
  assert.equal(canAssignRole('EMPLOYEE', 'EMPLOYEE'), false);

  // Member management checks
  assert.equal(
    canManageMember({ actorRole: 'OWNER', actorUserId: 1n, targetRole: 'ADMIN', targetUserId: 2n }),
    true
  );
  assert.equal(
    canManageMember({ actorRole: 'ADMIN', actorUserId: 2n, targetRole: 'OWNER', targetUserId: 1n }),
    false
  );
  assert.equal(
    canManageMember({ actorRole: 'ADMIN', actorUserId: 2n, targetRole: 'ADMIN', targetUserId: 3n }),
    false
  );
  assert.equal(
    canManageMember({
      actorRole: 'ADMIN',
      actorUserId: 2n,
      targetRole: 'EMPLOYEE',
      targetUserId: 4n,
    }),
    true
  );
  assert.equal(
    canManageMember({ actorRole: 'OWNER', actorUserId: 1n, targetRole: 'OWNER', targetUserId: 1n }),
    false
  );
});
