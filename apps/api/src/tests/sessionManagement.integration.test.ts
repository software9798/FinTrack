import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { setPrismaClientForTesting } from '../config/database';
import { resetRateLimitersForTesting } from '../middleware/rateLimitMiddleware';
import { createApiApp } from '../server';
import { SESSION_COOKIE_NAME } from '../utils/security';

function createSessionTestPrisma() {
  let seq = 1n;
  const nextId = () => seq++;

  const users: any[] = [];
  const profiles: any[] = [];
  const workspaces: any[] = [];
  const members: any[] = [];
  const sessions: any[] = [];
  const authTokens: any[] = [];
  const auditLogs: any[] = [];
  const notifications: any[] = [];

  const attachUser = (u: any) => {
    if (!u) return null;
    return {
      ...u,
      profile: profiles.find((p) => p.userId === u.id) ?? null,
    };
  };

  const db: any = {
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(db),
    user: {
      findUnique: async ({ where }: any) => {
        const u = users.find((x) =>
          where.id !== undefined ? x.id === where.id : x.email === where.email
        );
        return attachUser(u);
      },
      create: async ({ data }: any) => {
        const u = {
          id: nextId(),
          email: data.email,
          passwordHash: data.passwordHash,
          isActive: true,
          defaultWorkspaceId: null,
          emailVerifiedAt: null,
          createdAt: new Date(),
        };
        users.push(u);
        if (data.profile?.create) {
          profiles.push({
            id: nextId(),
            userId: u.id,
            ...data.profile.create,
          });
        }
        return attachUser(u);
      },
      update: async ({ where, data }: any) => {
        const u = users.find((x) => x.id === where.id);
        if (!u) throw new Error('User not found');
        Object.assign(u, data);
        return attachUser(u);
      },
    },
    workspace: {
      create: async ({ data }: any) => {
        const ws = {
          id: nextId(),
          ownerId: data.ownerId,
          name: data.name,
          slug: data.slug,
          type: data.type,
          currencyCode: data.currencyCode,
          isActive: true,
          archivedAt: null,
          business: null,
          createdAt: new Date(),
        };
        workspaces.push(ws);
        if (data.members?.create) {
          members.push({
            id: nextId(),
            workspaceId: ws.id,
            userId: data.members.create.userId,
            role: data.members.create.role,
            status: data.members.create.status,
            joinedAt: new Date(),
          });
        }
        return { ...ws };
      },
    },
    workspaceMember: {
      findUnique: async ({ where }: any) => {
        const key = where.workspaceId_userId;
        const m = members.find(
          (x) => x.workspaceId === key.workspaceId && x.userId === key.userId
        );
        if (!m) return null;
        const ws = workspaces.find((w) => w.id === m.workspaceId);
        return { ...m, workspace: { ...ws, business: null } };
      },
      findMany: async ({ where }: any) => {
        return members
          .filter((m) => m.userId === where.userId && (!where.status || m.status === where.status))
          .map((m) => {
            const ws = workspaces.find((w) => w.id === m.workspaceId);
            return { ...m, workspace: { ...ws, business: null } };
          });
      },
    },
    userSession: {
      findUnique: async ({ where, include }: any) => {
        const s = sessions.find((row) =>
          where.id !== undefined ? row.id === where.id : row.tokenHash === where.tokenHash
        );
        if (!s) return null;
        const copy: any = { ...s };
        if (include?.user) {
          copy.user = attachUser(users.find((x) => x.id === s.userId));
        }
        return copy;
      },
      findMany: async ({ where, orderBy, take }: any) => {
        let rows = sessions.filter((row) => {
          if (where.userId !== undefined && row.userId !== where.userId) return false;
          if (where.revokedAt !== undefined && row.revokedAt !== where.revokedAt) return false;
          if (where.expiresAt?.gt && row.expiresAt.getTime() <= where.expiresAt.gt.getTime()) {
            return false;
          }
          return true;
        });
        if (orderBy?.lastActiveAt === 'desc') {
          rows = rows.slice().sort((a, b) => b.lastActiveAt.getTime() - a.lastActiveAt.getTime());
        } else if (orderBy?.createdAt === 'desc') {
          rows = rows.slice().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        }
        if (typeof take === 'number') rows = rows.slice(0, take);
        return rows.map((r) => ({ ...r }));
      },
      create: async ({ data }: any) => {
        const s = {
          id: nextId(),
          userId: data.userId,
          tokenHash: data.tokenHash,
          deviceName: data.deviceName ?? null,
          deviceType: data.deviceType ?? 'unknown',
          deviceVendor: data.deviceVendor ?? null,
          deviceModel: data.deviceModel ?? null,
          osName: data.osName ?? null,
          osVersion: data.osVersion ?? null,
          browserName: data.browserName ?? null,
          browserVersion: data.browserVersion ?? null,
          ipAddress: data.ipAddress ?? null,
          approxLocation: data.approxLocation ?? null,
          userAgent: data.userAgent ?? null,
          lastActiveAt: data.lastActiveAt ?? new Date(),
          expiresAt: data.expiresAt,
          revokedAt: null,
          revocationReason: null,
          createdAt: new Date(),
        };
        sessions.push(s);
        return { ...s };
      },
      update: async ({ where, data }: any) => {
        const s = sessions.find((row) => row.id === where.id);
        if (!s) throw new Error('Session not found');
        Object.assign(s, data);
        return { ...s };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const s of sessions) {
          if (where.id !== undefined && typeof where.id === 'bigint' && s.id !== where.id) continue;
          if (where.id?.not !== undefined && s.id === where.id.not) continue;
          if (where.userId !== undefined && s.userId !== where.userId) continue;
          if (where.tokenHash !== undefined && s.tokenHash !== where.tokenHash) continue;
          if (where.revokedAt !== undefined && s.revokedAt !== where.revokedAt) continue;
          Object.assign(s, data);
          count += 1;
        }
        return { count };
      },
    },
    authToken: {
      create: async ({ data }: any) => {
        const t = { id: nextId(), ...data, consumedAt: null, createdAt: new Date() };
        authTokens.push(t);
        return t;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        const row = {
          id: nextId(),
          workspaceId: data.workspaceId ?? null,
          userId: data.userId ?? null,
          action: data.action,
          entityType: data.entityType,
          entityId: data.entityId ?? null,
          ipAddress: data.ipAddress ?? null,
          userAgent: data.userAgent ?? null,
          beforeJson: data.beforeJson ?? null,
          afterJson: data.afterJson ?? null,
          createdAt: new Date(),
        };
        auditLogs.push(row);
        return row;
      },
      count: async ({ where }: any) => {
        return auditLogs.filter((row) => {
          if (where.userId !== undefined && row.userId !== where.userId) return false;
          if (where.workspaceId !== undefined && row.workspaceId !== where.workspaceId) return false;
          if (where.action !== undefined && row.action !== where.action) return false;
          if (where.createdAt?.gte && row.createdAt.getTime() < where.createdAt.gte.getTime()) {
            return false;
          }
          return true;
        }).length;
      },
      findMany: async ({ where, take }: any) => {
        let rows = auditLogs.filter((row) => {
          if (where.userId !== undefined && row.userId !== where.userId) return false;
          if (where.workspaceId !== undefined && row.workspaceId !== where.workspaceId) return false;
          if (typeof where.action === 'string' && row.action !== where.action) return false;
          if (where.action?.in && !where.action.in.includes(row.action)) return false;
          return true;
        });
        rows = rows.slice().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        if (typeof take === 'number') rows = rows.slice(0, take);
        return rows.map((row) => ({
          ...row,
          user: attachUser(users.find((u) => u.id === row.userId)),
        }));
      },
    },
    notification: {
      create: async ({ data }: any) => {
        const n = { id: nextId(), ...data, isRead: false, readAt: null, createdAt: new Date() };
        notifications.push(n);
        return n;
      },
    },
  };

  return { prisma: db as PrismaClient, sessions, auditLogs, notifications };
}

function extractCookie(setCookie: string | null): string {
  assert.ok(setCookie, 'Expected Set-Cookie header');
  const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  assert.ok(match, 'Expected session cookie');
  return decodeURIComponent(match[1]);
}

async function reqJson(
  baseUrl: string,
  path: string,
  opts: {
    method?: string;
    cookie?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
) {
  const headers: Record<string, string> = {
    'X-Requested-With': 'FinTrack-API',
    ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(opts.cookie ? { Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(opts.cookie)}` } : {}),
    ...(opts.headers ?? {}),
  };
  const res = await fetch(`${baseUrl}/api/v1${path}`, {
    method: opts.method ?? 'GET',
    headers,
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const body = (await res.json()) as any;
  return { status: res.status, body, setCookie: res.headers.get('set-cookie') };
}

test('Real device session management, remote logout, IDOR protection, password rotation, and security audit isolation', async () => {
  const { prisma, sessions, auditLogs, notifications } = createSessionTestPrisma();
  setPrismaClientForTesting(prisma);
  resetRateLimitersForTesting();

  const app = createApiApp();
  const server: http.Server = app.listen(0);
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Register Alice on Windows 11 Chrome (Device 1) with spoofed leftmost X-Forwarded-For
    const winUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const regAlice = await reqJson(baseUrl, '/auth/register', {
      method: 'POST',
      headers: {
        'User-Agent': winUa,
        'Sec-CH-UA': '"Not(A:Brand";v="99", "Google Chrome";v="131", "Chromium";v="131"',
        'Sec-CH-UA-Platform': '"Windows"',
        'Sec-CH-UA-Platform-Version': '"15.0.0"',
        'X-Forwarded-For': '9.9.9.9, 203.0.113.10',
      },
      body: {
        fullName: 'Alice Verma',
        email: 'alice@fintrack.test',
        password: 'AlicePassword123',
      },
    });
    assert.equal(regAlice.status, 201);
    const aliceDev1Cookie = extractCookie(regAlice.setCookie);
    const alicePersonalWsId = String(regAlice.body.data.defaultWorkspace.id);

    // 2. Register Bob (separate user to test cross-user IDOR)
    const regBob = await reqJson(baseUrl, '/auth/register', {
      method: 'POST',
      headers: { 'User-Agent': winUa, 'X-Forwarded-For': '198.51.100.55' },
      body: {
        fullName: 'Bob Rao',
        email: 'bob@fintrack.test',
        password: 'BobPassword123',
      },
    });
    assert.equal(regBob.status, 201);
    const bobCookie = extractCookie(regBob.setCookie);

    // 3. Login Alice from Android Mobile Chrome (Device 2)
    const androidUa =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.102 Mobile Safari/537.36';
    const loginDev2 = await reqJson(baseUrl, '/auth/login', {
      method: 'POST',
      headers: {
        'User-Agent': androidUa,
        'X-Forwarded-For': '1.1.1.1, 198.51.100.22',
      },
      body: {
        email: 'alice@fintrack.test',
        password: 'AlicePassword123',
      },
    });
    assert.equal(loginDev2.status, 200);
    const aliceDev2Cookie = extractCookie(loginDev2.setCookie);
    const aliceDev2Id = String(loginDev2.body.data.sessionId);

    // Verify real IP extraction defeated spoofed leftmost XFF
    const storedDev1 = sessions.find((s) => s.id === BigInt(regAlice.body.data.sessionId));
    const storedDev2 = sessions.find((s) => s.id === BigInt(aliceDev2Id));
    assert.equal(storedDev1.ipAddress, '203.0.113.10');
    assert.equal(storedDev2.ipAddress, '198.51.100.22');
    assert.equal(storedDev2.deviceType, 'mobile');

    // New device login notification emitted
    assert.ok(
      notifications.some((n) => n.type === 'SECURITY_NEW_DEVICE'),
      'Expected SECURITY_NEW_DEVICE notification on second device login'
    );

    // 4. List active sessions from Device 1 -> 2 real sessions, server-derived isCurrent, masked IP, no tokenHash
    const listFromDev1 = await reqJson(baseUrl, '/auth/sessions', { cookie: aliceDev1Cookie });
    assert.equal(listFromDev1.status, 200);
    assert.equal(listFromDev1.body.data.length, 2);
    const dev1Item = listFromDev1.body.data.find((s: any) => s.isCurrent === true);
    const dev2Item = listFromDev1.body.data.find((s: any) => s.id === aliceDev2Id);
    assert.ok(dev1Item && dev2Item);
    assert.equal(dev2Item.isCurrent, false);
    assert.equal(dev1Item.ipAddress, '203.0.113.*');
    assert.equal(dev2Item.ipAddress, '198.51.100.*');
    assert.equal('tokenHash' in dev1Item, false);
    assert.equal('token' in dev1Item, false);
    assert.equal(dev1Item.deviceLabel, 'Chrome 131 on Windows 11');

    // Unified /system/workspace/sessions returns real DB sessions when authenticated (never mock devices!)
    const unifiedRes = await reqJson(baseUrl, '/system/workspace/sessions', {
      cookie: aliceDev1Cookie,
      headers: {
        'X-Workspace-Scope': 'personal',
        'X-Workspace-Key': `personal:${alicePersonalWsId}`,
        'X-Workspace-Name': 'Personal Finance',
      },
    });
    assert.equal(unifiedRes.status, 200);
    assert.equal(unifiedRes.body.data.sessionSource, 'database');
    assert.equal(unifiedRes.body.data.sessions.length, 2);
    assert.equal(
      unifiedRes.body.data.sessions.some((s: any) => /iPhone 15 Pro|MacBook Pro|Bengaluru/i.test(s.deviceLabel + s.location)),
      false
    );

    // 5. Rename Device 1 nickname
    const renameRes = await reqJson(baseUrl, `/auth/sessions/${dev1Item.id}`, {
      method: 'PATCH',
      cookie: aliceDev1Cookie,
      body: { deviceName: 'My Work Laptop' },
    });
    assert.equal(renameRes.status, 200);
    assert.equal(renameRes.body.data.deviceName, 'My Work Laptop');
    assert.equal(renameRes.body.data.deviceLabel, 'My Work Laptop');

    // 6. Cross-user IDOR: Bob cannot rename or revoke Alice's session
    const bobRename = await reqJson(baseUrl, `/auth/sessions/${aliceDev2Id}`, {
      method: 'PATCH',
      cookie: bobCookie,
      body: { deviceName: 'Hacked' },
    });
    assert.equal(bobRename.status, 404);

    const bobRevoke = await reqJson(baseUrl, `/auth/sessions/${aliceDev2Id}`, {
      method: 'DELETE',
      cookie: bobCookie,
    });
    assert.equal(bobRevoke.status, 404);

    // 7. Individual remote logout: Device 1 revokes Device 2 -> Device 2 gets SESSION_REVOKED (401)
    const revokeDev2 = await reqJson(baseUrl, `/auth/sessions/${aliceDev2Id}`, {
      method: 'DELETE',
      cookie: aliceDev1Cookie,
    });
    assert.equal(revokeDev2.status, 200);
    assert.equal(revokeDev2.body.data.revoked, true);

    const dev2AfterRevoke = await reqJson(baseUrl, '/auth/me', { cookie: aliceDev2Cookie });
    assert.equal(dev2AfterRevoke.status, 401);
    assert.equal(dev2AfterRevoke.body.error.code, 'SESSION_REVOKED');

    // 8. Login Device 3 (iOS Safari) + Revoke All Others (preserves Device 1)
    const iosUa =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    const loginDev3 = await reqJson(baseUrl, '/auth/login', {
      method: 'POST',
      headers: { 'User-Agent': iosUa, 'X-Forwarded-For': '203.0.113.88' },
      body: { email: 'alice@fintrack.test', password: 'AlicePassword123' },
    });
    const dev3Cookie = extractCookie(loginDev3.setCookie);

    const revokeOthers = await reqJson(baseUrl, '/auth/sessions/revoke-others', {
      method: 'POST',
      cookie: aliceDev1Cookie,
    });
    assert.equal(revokeOthers.status, 200);
    assert.equal(revokeOthers.body.data.revokedCount, 1);

    const dev3After = await reqJson(baseUrl, '/auth/me', { cookie: dev3Cookie });
    assert.equal(dev3After.status, 401);
    assert.equal(dev3After.body.error.code, 'SESSION_REVOKED');

    const dev1StillAlive = await reqJson(baseUrl, '/auth/me', { cookie: aliceDev1Cookie });
    assert.equal(dev1StillAlive.status, 200);

    // 9. Password change rotates current session cookie, preserves nickname, revokes other sessions
    const loginDev4 = await reqJson(baseUrl, '/auth/login', {
      method: 'POST',
      headers: { 'User-Agent': androidUa, 'X-Forwarded-For': '198.51.100.90' },
      body: { email: 'alice@fintrack.test', password: 'AlicePassword123' },
    });
    const dev4Cookie = extractCookie(loginDev4.setCookie);

    const changePw = await reqJson(baseUrl, '/auth/change-password', {
      method: 'POST',
      cookie: aliceDev1Cookie,
      headers: { 'User-Agent': winUa, 'X-Forwarded-For': '203.0.113.10' },
      body: { currentPassword: 'AlicePassword123', newPassword: 'AliceNewPassword456' },
    });
    assert.equal(changePw.status, 200);
    assert.equal(changePw.body.data.revokedSessionsCount, 1);
    const rotatedCookie = extractCookie(changePw.setCookie);

    const oldDev1Check = await reqJson(baseUrl, '/auth/me', { cookie: aliceDev1Cookie });
    assert.equal(oldDev1Check.status, 401);
    assert.equal(oldDev1Check.body.error.code, 'SESSION_REVOKED');

    const dev4Check = await reqJson(baseUrl, '/auth/me', { cookie: dev4Cookie });
    assert.equal(dev4Check.status, 401);
    assert.equal(dev4Check.body.error.code, 'SESSION_REVOKED');

    const rotatedSessions = await reqJson(baseUrl, '/auth/sessions', { cookie: rotatedCookie });
    assert.equal(rotatedSessions.body.data.length, 1);
    assert.equal(rotatedSessions.body.data[0].deviceName, 'My Work Laptop');

    // 10. Expired session rejection returns SESSION_EXPIRED and persists audit event
    const rotatedRow = sessions.find((s) => s.id === BigInt(changePw.body.data.sessionId));
    rotatedRow.expiresAt = new Date(Date.now() - 60_000);
    const expiredRes = await reqJson(baseUrl, '/auth/me', { cookie: rotatedCookie });
    assert.equal(expiredRes.status, 401);
    assert.equal(expiredRes.body.error.code, 'SESSION_EXPIRED');

    // 11. Multiple failed logins log LOGIN_FAILED (without password) and trigger alert notification
    resetRateLimitersForTesting();
    for (let i = 0; i < 3; i++) {
      const fail = await reqJson(baseUrl, '/auth/login', {
        method: 'POST',
        headers: { 'User-Agent': winUa, 'X-Forwarded-For': '203.0.113.200' },
        body: { email: 'alice@fintrack.test', password: 'WrongPassword999' },
      });
      assert.equal(fail.status, 401);
    }
    assert.ok(
      notifications.some((n) => n.type === 'SECURITY_MULTIPLE_FAILED_LOGINS'),
      'Expected SECURITY_MULTIPLE_FAILED_LOGINS notification after 3 failed logins'
    );
    assert.equal(
      JSON.stringify(auditLogs, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).includes(
        'WrongPassword999'
      ),
      false,
      'Passwords must never appear in audit logs'
    );

    // 12. Login Alice again to inspect login history and separated security audit events
    const finalLogin = await reqJson(baseUrl, '/auth/login', {
      method: 'POST',
      headers: { 'User-Agent': winUa, 'X-Forwarded-For': '203.0.113.10' },
      body: { email: 'alice@fintrack.test', password: 'AliceNewPassword456' },
    });
    assert.equal(finalLogin.status, 200);
    const finalCookie = extractCookie(finalLogin.setCookie);

    const historyRes = await reqJson(baseUrl, '/auth/login-history', { cookie: finalCookie });
    assert.equal(historyRes.status, 200);
    assert.ok(historyRes.body.data.length >= 5);
    assert.ok(historyRes.body.data.some((h: any) => h.revocationReason === 'USER_REVOKED'));
    assert.ok(historyRes.body.data.some((h: any) => h.revocationReason === 'EXPIRED'));

    const secEventsRes = await reqJson(baseUrl, '/auth/security-events', { cookie: finalCookie });
    assert.equal(secEventsRes.status, 200);
    const eventActions = new Set(secEventsRes.body.data.map((e: any) => e.action));
    assert.ok(eventActions.has('LOGIN_SUCCESS'));
    assert.ok(eventActions.has('LOGIN_FAILED'));
    assert.ok(eventActions.has('DEVICE_RENAMED'));
    assert.ok(eventActions.has('SESSION_REVOKED'));
    assert.ok(eventActions.has('ALL_OTHER_SESSIONS_REVOKED'));
    assert.ok(eventActions.has('PASSWORD_CHANGED'));
    assert.ok(eventActions.has('SESSION_EXPIRED'));

    // Workspace-level financial audit log must NOT mix account-level security events
    // Add one workspace financial audit log
    await prisma.auditLog.create({
      data: {
        workspaceId: BigInt(alicePersonalWsId),
        userId: BigInt(regAlice.body.data.user.id),
        action: 'FINANCIAL_RECORD_MODIFIED',
        entityType: 'Transaction',
        entityId: '101',
      },
    });
    const wsLogsRes = await reqJson(baseUrl, '/system/audit-logs', {
      cookie: finalCookie,
      headers: { 'X-Workspace-Id': alicePersonalWsId },
    });
    assert.equal(wsLogsRes.status, 200);
    assert.equal(wsLogsRes.body.data.logs.length, 1);
    assert.equal(wsLogsRes.body.data.logs[0].action, 'FINANCIAL_RECORD_MODIFIED');

    // 13. Logout persists LOGOUT audit event
    const logoutRes = await reqJson(baseUrl, '/auth/logout', {
      method: 'POST',
      cookie: finalCookie,
    });
    assert.equal(logoutRes.status, 200);
    assert.ok(auditLogs.some((a) => a.action === 'LOGOUT'));
  } finally {
    setPrismaClientForTesting(null);
    resetRateLimitersForTesting();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
