import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { setPrismaClientForTesting } from '../config/database';
import { resetRateLimitersForTesting } from '../middleware/rateLimitMiddleware';
import { createApiApp } from '../server';
import { SESSION_COOKIE_NAME } from '../utils/security';

/**
 * In-memory relational store matching the Prisma Client contract for
 * users, profiles, workspaces, members, invitations, businesses, accounts,
 * categories, transactions, auth_tokens, user_sessions, and audit_logs.
 *
 * Used strictly in automated tests when a live MySQL instance is unavailable.
 */
function createInMemoryPrismaAdapter(): PrismaClient {
  let seq = 1n;
  const nextId = () => seq++;

  const users: any[] = [];
  const profiles: any[] = [];
  const workspaces: any[] = [];
  const members: any[] = [];
  const invitations: any[] = [];
  const businesses: any[] = [];
  const accounts: any[] = [];
  const categories: any[] = [];
  const transactions: any[] = [];
  const sessions: any[] = [];
  const authTokens: any[] = [];
  const auditLogs: any[] = [];

  const attachUserRelations = (u: any, include?: any) => {
    if (!u) return null;
    const copy = { ...u };
    if (include?.profile) {
      copy.profile = profiles.find((p) => p.userId === u.id) ?? null;
    }
    return copy;
  };

  const attachWorkspaceRelations = (ws: any, include?: any) => {
    if (!ws) return null;
    const copy = { ...ws };
    if (include?.business) {
      copy.business = businesses.find((b) => b.workspaceId === ws.id) ?? null;
    }
    if (include?.accounts) {
      copy.accounts = accounts.filter((a) => a.workspaceId === ws.id);
    }
    return copy;
  };

  const db: any = {
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(db),

    user: {
      findUnique: async ({ where, include, select }: any) => {
        const found = users.find((u) =>
          where.id !== undefined ? u.id === where.id : u.email === where.email
        );
        if (!found) return null;
        if (select) {
          const out: any = {};
          for (const key of Object.keys(select)) {
            if (!select[key]) continue;
            if (key === 'profile') {
              out.profile = profiles.find((p) => p.userId === found.id) ?? null;
            } else {
              out[key] = found[key];
            }
          }
          return out;
        }
        return attachUserRelations(found, include);
      },
      create: async ({ data, include }: any) => {
        const now = new Date();
        const user = {
          id: nextId(),
          email: data.email,
          passwordHash: data.passwordHash,
          defaultWorkspaceId: data.defaultWorkspaceId ?? null,
          isActive: data.isActive ?? true,
          emailVerifiedAt: data.emailVerifiedAt ?? null,
          createdAt: now,
          updatedAt: now,
        };
        users.push(user);
        if (data.profile?.create) {
          profiles.push({
            id: nextId(),
            userId: user.id,
            fullName: data.profile.create.fullName,
            avatarUrl: data.profile.create.avatarUrl ?? null,
            phone: data.profile.create.phone ?? null,
            timezone: data.profile.create.timezone ?? 'Asia/Kolkata',
            preferredCurrency: data.profile.create.preferredCurrency ?? 'INR',
            planTier: data.profile.create.planTier ?? 'FREE',
            createdAt: now,
            updatedAt: now,
          });
        }
        return attachUserRelations(user, include);
      },
      update: async ({ where, data, include }: any) => {
        const user = users.find((u) => u.id === where.id);
        if (!user) throw new Error('User not found');
        Object.assign(user, data, { updatedAt: new Date() });
        return attachUserRelations(user, include);
      },
    },

    userProfile: {
      upsert: async ({ where, update, create }: any) => {
        let prof = profiles.find((p) => p.userId === where.userId);
        if (prof) {
          Object.assign(prof, update, { updatedAt: new Date() });
        } else {
          prof = { id: nextId(), ...create, createdAt: new Date(), updatedAt: new Date() };
          profiles.push(prof);
        }
        return { ...prof };
      },
    },

    workspace: {
      findUnique: async ({ where, include }: any) => {
        const ws = workspaces.find((w) => w.id === where.id);
        return attachWorkspaceRelations(ws, include);
      },
      findFirst: async ({ where }: any) => {
        const ws = workspaces.find(
          (w) =>
            (where.ownerId === undefined || w.ownerId === where.ownerId) &&
            (where.type === undefined || w.type === where.type) &&
            (where.isActive === undefined || w.isActive === where.isActive) &&
            (where.archivedAt === undefined || w.archivedAt === where.archivedAt)
        );
        return ws ? { ...ws } : null;
      },
      create: async ({ data, include }: any) => {
        const now = new Date();
        const ws = {
          id: nextId(),
          ownerId: data.ownerId,
          name: data.name,
          slug: data.slug,
          type: data.type ?? 'PERSONAL',
          currencyCode: data.currencyCode ?? 'INR',
          isActive: data.isActive ?? true,
          archivedAt: data.archivedAt ?? null,
          createdAt: now,
          updatedAt: now,
        };
        workspaces.push(ws);

        if (data.members?.create) {
          const m = data.members.create;
          members.push({
            id: nextId(),
            workspaceId: ws.id,
            userId: m.userId,
            role: m.role,
            status: m.status ?? 'ACTIVE',
            joinedAt: now,
            updatedAt: now,
          });
        }
        if (data.categories?.create) {
          for (const c of data.categories.create) {
            categories.push({
              id: nextId(),
              workspaceId: ws.id,
              ...c,
              createdAt: now,
              updatedAt: now,
            });
          }
        }
        if (data.business?.create) {
          businesses.push({
            id: nextId(),
            workspaceId: ws.id,
            ...data.business.create,
            archivedAt: null,
            createdAt: now,
            updatedAt: now,
          });
        }
        if (data.accounts?.create) {
          const a = data.accounts.create;
          accounts.push({
            id: nextId(),
            workspaceId: ws.id,
            name: a.name,
            institution: a.institution,
            accountType: a.accountType,
            maskedNumber: a.maskedNumber ?? null,
            currencyCode: a.currencyCode ?? 'INR',
            openingBalance: Number(a.openingBalance ?? 0),
            currentBalance: Number(a.currentBalance ?? 0),
            isActive: true,
            createdAt: now,
            updatedAt: now,
          });
        }

        return attachWorkspaceRelations(ws, include);
      },
      update: async ({ where, data }: any) => {
        const ws = workspaces.find((w) => w.id === where.id);
        if (!ws) throw new Error('Workspace not found');
        Object.assign(ws, data, { updatedAt: new Date() });
        return { ...ws };
      },
    },

    workspaceMember: {
      findUnique: async ({ where, include }: any) => {
        const m = members.find((row) =>
          where.id !== undefined
            ? row.id === where.id
            : row.workspaceId === where.workspaceId_userId.workspaceId &&
              row.userId === where.workspaceId_userId.userId
        );
        if (!m) return null;
        const copy: any = { ...m };
        if (include?.workspace) {
          const ws = workspaces.find((w) => w.id === m.workspaceId);
          copy.workspace = attachWorkspaceRelations(ws, include.workspace.include);
        }
        return copy;
      },
      findMany: async ({ where, include }: any) => {
        return members
          .filter((row) => {
            if (where?.userId !== undefined && row.userId !== where.userId) return false;
            if (where?.workspaceId !== undefined && row.workspaceId !== where.workspaceId) return false;
            if (typeof where?.status === 'string' && row.status !== where.status) return false;
            if (where?.status?.not && row.status === where.status.not) return false;
            const ws = workspaces.find((w) => w.id === row.workspaceId);
            if (!ws) return false;
            if (where?.workspace?.type && ws.type !== where.workspace.type) return false;
            if (where?.workspace?.isActive !== undefined && ws.isActive !== where.workspace.isActive)
              return false;
            if (
              where?.workspace?.archivedAt !== undefined &&
              ws.archivedAt !== where.workspace.archivedAt
            )
              return false;
            return true;
          })
          .map((row) => {
            const copy: any = { ...row };
            if (include?.workspace) {
              const ws = workspaces.find((w) => w.id === row.workspaceId);
              copy.workspace = attachWorkspaceRelations(ws, include.workspace.include);
            }
            if (include?.user) {
              const u = users.find((x) => x.id === row.userId);
              copy.user = u
                ? {
                    id: u.id,
                    email: u.email,
                    profile: profiles.find((p) => p.userId === u.id) ?? null,
                  }
                : null;
            }
            return copy;
          });
      },
      upsert: async ({ where, update, create }: any) => {
        let m = members.find(
          (row) =>
            row.workspaceId === where.workspaceId_userId.workspaceId &&
            row.userId === where.workspaceId_userId.userId
        );
        if (m) {
          Object.assign(m, update, { updatedAt: new Date() });
        } else {
          m = {
            id: nextId(),
            ...create,
            joinedAt: new Date(),
            updatedAt: new Date(),
          };
          members.push(m);
        }
        return { ...m };
      },
      update: async ({ where, data }: any) => {
        const m = members.find((row) => row.id === where.id);
        if (!m) throw new Error('Member not found');
        Object.assign(m, data, { updatedAt: new Date() });
        return { ...m };
      },
    },

    workspaceInvitation: {
      findUnique: async ({ where, include }: any) => {
        const inv = invitations.find((row) =>
          where.id !== undefined ? row.id === where.id : row.tokenHash === where.tokenHash
        );
        if (!inv) return null;
        const copy: any = { ...inv };
        if (include?.workspace) {
          const ws = workspaces.find((w) => w.id === inv.workspaceId);
          copy.workspace = attachWorkspaceRelations(ws, include.workspace.include);
        }
        return copy;
      },
      findFirst: async ({ where }: any) => {
        const inv = invitations.find(
          (row) =>
            (where.workspaceId === undefined || row.workspaceId === where.workspaceId) &&
            (where.email === undefined || row.email === where.email) &&
            (where.status === undefined || row.status === where.status) &&
            (!where.expiresAt?.gt || row.expiresAt.getTime() > where.expiresAt.gt.getTime())
        );
        return inv ? { ...inv } : null;
      },
      findMany: async ({ where }: any) => {
        return invitations
          .filter((row) => where?.workspaceId === undefined || row.workspaceId === where.workspaceId)
          .map((row) => ({ ...row }));
      },
      create: async ({ data }: any) => {
        const inv = {
          id: nextId(),
          workspaceId: data.workspaceId,
          invitedById: data.invitedById,
          email: data.email,
          role: data.role,
          tokenHash: data.tokenHash,
          status: 'PENDING',
          expiresAt: data.expiresAt,
          acceptedAt: null,
          createdAt: new Date(),
        };
        invitations.push(inv);
        return { ...inv };
      },
      update: async ({ where, data }: any) => {
        const inv = invitations.find((row) => row.id === where.id);
        if (!inv) throw new Error('Invitation not found');
        Object.assign(inv, data);
        return { ...inv };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const inv of invitations) {
          if (
            (where.workspaceId === undefined || inv.workspaceId === where.workspaceId) &&
            (where.status === undefined || inv.status === where.status)
          ) {
            Object.assign(inv, data);
            count++;
          }
        }
        return { count };
      },
    },

    business: {
      update: async ({ where, data }: any) => {
        const b = businesses.find(
          (row) => row.id === where.id && row.workspaceId === where.workspaceId
        );
        if (!b) throw new Error('Business not found');
        Object.assign(b, data, { updatedAt: new Date() });
        return { ...b };
      },
    },

    account: {
      findMany: async ({ where }: any) =>
        accounts.filter((a) => a.workspaceId === where.workspaceId).map((a) => ({ ...a })),
      findFirst: async ({ where }: any) => {
        const a = accounts.find(
          (row) =>
            (where.id === undefined || row.id === where.id) &&
            (where.workspaceId === undefined || row.workspaceId === where.workspaceId) &&
            (where.isActive === undefined || row.isActive === where.isActive)
        );
        return a ? { ...a } : null;
      },
      create: async ({ data }: any) => {
        const a = {
          id: nextId(),
          ...data,
          openingBalance: Number(data.openingBalance ?? 0),
          currentBalance: Number(data.currentBalance ?? 0),
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        accounts.push(a);
        return { ...a };
      },
      update: async ({ where, data }: any) => {
        const a = accounts.find((row) => row.id === where.id);
        if (!a) throw new Error('Account not found');
        if (data.currentBalance?.increment !== undefined) {
          a.currentBalance = Number(a.currentBalance) + Number(data.currentBalance.increment);
        } else {
          Object.assign(a, data);
        }
        return { ...a };
      },
    },

    category: {
      findFirst: async ({ where }: any) => {
        const c = categories.find(
          (row) =>
            (where.id === undefined || row.id === where.id) &&
            (where.workspaceId === undefined || row.workspaceId === where.workspaceId)
        );
        return c ? { ...c } : null;
      },
    },

    transaction: {
      findMany: async ({ where }: any) =>
        transactions.filter((t) => t.workspaceId === where.workspaceId).map((t) => ({ ...t })),
      count: async ({ where }: any) =>
        transactions.filter((t) => t.workspaceId === where.workspaceId).length,
      create: async ({ data }: any) => {
        const t = {
          id: nextId(),
          ...data,
          attachments: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        transactions.push(t);
        return { ...t };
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
          const u = users.find((x) => x.id === s.userId);
          copy.user = attachUserRelations(u, include.user.include);
        }
        return copy;
      },
      findMany: async ({ where }: any) => {
        return sessions
          .filter(
            (row) =>
              row.userId === where.userId &&
              (where.revokedAt === undefined || row.revokedAt === where.revokedAt) &&
              (!where.expiresAt?.gt || row.expiresAt.getTime() > where.expiresAt.gt.getTime())
          )
          .map((row) => ({ ...row }));
      },
      create: async ({ data }: any) => {
        const s = {
          id: nextId(),
          userId: data.userId,
          tokenHash: data.tokenHash,
          ipAddress: data.ipAddress ?? null,
          userAgent: data.userAgent ?? null,
          lastActiveAt: data.lastActiveAt ?? new Date(),
          expiresAt: data.expiresAt,
          revokedAt: null,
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
          count++;
        }
        return { count };
      },
    },

    authToken: {
      findUnique: async ({ where, include }: any) => {
        const t = authTokens.find((row) => row.tokenHash === where.tokenHash);
        if (!t) return null;
        const copy: any = { ...t };
        if (include?.user) {
          copy.user = users.find((u) => u.id === t.userId) ?? null;
        }
        return copy;
      },
      create: async ({ data }: any) => {
        const t = {
          id: nextId(),
          userId: data.userId,
          purpose: data.purpose,
          tokenHash: data.tokenHash,
          expiresAt: data.expiresAt,
          consumedAt: null,
          createdAt: new Date(),
        };
        authTokens.push(t);
        return { ...t };
      },
      update: async ({ where, data }: any) => {
        const t = authTokens.find((row) => row.id === where.id);
        if (!t) throw new Error('AuthToken not found');
        Object.assign(t, data);
        return { ...t };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const t of authTokens) {
          if (where.userId !== undefined && t.userId !== where.userId) continue;
          if (where.purpose !== undefined && t.purpose !== where.purpose) continue;
          if (where.consumedAt !== undefined && t.consumedAt !== where.consumedAt) continue;
          Object.assign(t, data);
          count++;
        }
        return { count };
      },
    },

    auditLog: {
      create: async ({ data }: any) => {
        const row = { id: nextId(), ...data, createdAt: new Date() };
        auditLogs.push(row);
        return row;
      },
    },
  };

  return db as PrismaClient;
}

function extractCookieValue(setCookieHeader: string | null): string {
  assert.ok(setCookieHeader, 'Expected Set-Cookie header');
  const match = setCookieHeader.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  assert.ok(match, `Expected ${SESSION_COOKIE_NAME} in Set-Cookie header`);
  return decodeURIComponent(match[1]);
}

async function apiJson(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    cookie?: string;
    workspaceId?: string;
    body?: unknown;
    extraHeaders?: Record<string, string>;
    omitCsrfHeader?: boolean;
  } = {}
) {
  const headers: Record<string, string> = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.omitCsrfHeader ? {} : { 'X-Requested-With': 'FinTrack-Test' }),
    ...(options.cookie ? { Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(options.cookie)}` } : {}),
    ...(options.workspaceId ? { 'X-Workspace-Id': options.workspaceId } : {}),
    ...(options.extraHeaders ?? {}),
  };

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await res.json()) as any;
  return {
    status: res.status,
    headers: res.headers,
    setCookie: res.headers.get('set-cookie'),
    body: payload,
  };
}

test('End-to-end Authentication, HTTP-only Cookies, Multi-Business RBAC, Invitations & Cross-Workspace Isolation (2 users, 2+ businesses)', async () => {
  resetRateLimitersForTesting();
  setPrismaClientForTesting(createInMemoryPrismaAdapter());

  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

  try {
    // 1. REGISTER USER 1 (Alice) -> auto-creates Personal Finance as defaultWorkspace + HTTP-only cookie
    const regAlice = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Alice Founder',
        email: 'alice@alpha.test',
        password: 'AlicePassword123',
      },
    });
    assert.equal(regAlice.status, 201);
    assert.equal(regAlice.body.data.defaultWorkspace.type, 'PERSONAL');
    assert.equal(regAlice.body.data.defaultWorkspace.name, 'Personal Finance');
    assert.ok(regAlice.setCookie?.includes('HttpOnly'));
    assert.ok(regAlice.setCookie?.includes('Secure'));
    assert.ok(regAlice.setCookie?.includes('SameSite=None'));
    assert.ok(regAlice.setCookie?.includes('Partitioned'));

    let aliceCookie = extractCookieValue(regAlice.setCookie);
    const alicePersonalWsId = regAlice.body.data.defaultWorkspace.id as string;
    const aliceVerifyToken = regAlice.body.data.emailVerification.verificationToken as string;

    // 2. EMAIL VERIFICATION
    const verifyRes = await apiJson(baseUrl, '/auth/verify-email', {
      method: 'POST',
      body: { token: aliceVerifyToken },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.data.verified, true);

    // 3. SESSION FIXATION PROTECTION ON LOGIN + DEFAULT WORKSPACE RULE
    const loginAlice = await apiJson(baseUrl, '/auth/login', {
      method: 'POST',
      cookie: aliceCookie, // send old cookie during fresh login
      body: { email: 'alice@alpha.test', password: 'AlicePassword123' },
    });
    assert.equal(loginAlice.status, 200);
    assert.equal(loginAlice.body.data.defaultWorkspace.id, alicePersonalWsId);
    assert.equal(loginAlice.body.data.defaultWorkspace.type, 'PERSONAL');
    const rotatedAliceCookie = extractCookieValue(loginAlice.setCookie);
    assert.notEqual(rotatedAliceCookie, aliceCookie, 'Login must rotate session token');

    // Old pre-login session cookie must be revoked immediately
    const oldSessionCheck = await apiJson(baseUrl, '/auth/me', { cookie: aliceCookie });
    assert.equal(oldSessionCheck.status, 401);
    aliceCookie = rotatedAliceCookie;

    // 4. REGISTER USER 2 (Bob) & USER 3 (Eve) -> each gets private Personal Finance workspace
    const regBob = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: { fullName: 'Bob Ops', email: 'bob@beta.test', password: 'BobPassword123' },
    });
    assert.equal(regBob.status, 201);
    const bobCookie = extractCookieValue(regBob.setCookie);
    const bobPersonalWsId = regBob.body.data.defaultWorkspace.id as string;
    assert.notEqual(bobPersonalWsId, alicePersonalWsId);

    const regEve = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: { fullName: 'Eve External', email: 'eve@intruder.test', password: 'EvePassword123' },
    });
    assert.equal(regEve.status, 201);
    const eveCookie = extractCookieValue(regEve.setCookie);

    // 5. CREATE MULTIPLE BUSINESS WORKSPACES (Alpha Cloud, Alpha Ventures, Beta Studio)
    const createAlphaCloud = await apiJson(baseUrl, '/businesses', {
      method: 'POST',
      cookie: aliceCookie,
      body: {
        legalName: 'Alpha Cloud Pvt Ltd',
        displayName: 'Alpha Cloud',
        industry: 'Cloud SaaS',
        openingCashBalance: 250000,
      },
    });
    assert.equal(createAlphaCloud.status, 201);
    const alphaWsId = createAlphaCloud.body.data.id as string;
    const alphaAccountId = createAlphaCloud.body.data.accounts[0].id as string;

    const createAlphaVentures = await apiJson(baseUrl, '/businesses', {
      method: 'POST',
      cookie: aliceCookie,
      body: {
        legalName: 'Alpha Ventures LLP',
        displayName: 'Alpha Ventures',
        industry: 'Advisory',
        openingCashBalance: 100000,
      },
    });
    assert.equal(createAlphaVentures.status, 201);
    const alphaVenturesWsId = createAlphaVentures.body.data.id as string;

    const createBetaStudio = await apiJson(baseUrl, '/businesses', {
      method: 'POST',
      cookie: bobCookie,
      body: {
        legalName: 'Beta Studio LLP',
        displayName: 'Beta Studio',
        industry: 'Design Agency',
        openingCashBalance: 180000,
      },
    });
    assert.equal(createBetaStudio.status, 201);
    const betaWsId = createBetaStudio.body.data.id as string;

    // 6. EDIT BUSINESS & ARCHIVE SECOND BUSINESS
    const editAlpha = await apiJson(baseUrl, `/businesses/${alphaWsId}`, {
      method: 'PATCH',
      cookie: aliceCookie,
      body: { displayName: 'Alpha Cloud Technologies', city: 'Bengaluru' },
    });
    assert.equal(editAlpha.status, 200);
    assert.equal(editAlpha.body.data.displayName, 'Alpha Cloud Technologies');

    const archiveVentures = await apiJson(baseUrl, `/businesses/${alphaVenturesWsId}/archive`, {
      method: 'POST',
      cookie: aliceCookie,
    });
    assert.equal(archiveVentures.status, 200);
    assert.equal(archiveVentures.body.data.archived, true);

    // Archived business blocks further access
    const accessArchived = await apiJson(baseUrl, '/accounts', {
      cookie: aliceCookie,
      workspaceId: alphaVenturesWsId,
    });
    assert.equal(accessArchived.status, 403);
    assert.equal(accessArchived.body.error.code, 'WORKSPACE_ARCHIVED');

    // 7. STRICT CROSS-WORKSPACE ISOLATION (Bob <-> Alpha Cloud, Alice <-> Beta Studio)
    const bobReadsAlpha = await apiJson(baseUrl, '/accounts', {
      cookie: bobCookie,
      workspaceId: alphaWsId,
    });
    assert.equal(bobReadsAlpha.status, 403);

    const aliceReadsBeta = await apiJson(baseUrl, '/accounts', {
      cookie: aliceCookie,
      workspaceId: betaWsId,
    });
    assert.equal(aliceReadsBeta.status, 403);

    // Bob cannot switch into Alpha Cloud without membership
    const bobSwitchAlphaFail = await apiJson(baseUrl, '/workspaces/switch', {
      method: 'POST',
      cookie: bobCookie,
      body: { workspaceId: alphaWsId },
    });
    assert.equal(bobSwitchAlphaFail.status, 403);

    // Bob cannot self-invite himself into Alpha Cloud
    const bobSelfInvite = await apiJson(baseUrl, `/workspaces/${alphaWsId}/invitations`, {
      method: 'POST',
      cookie: bobCookie,
      body: { email: 'bob@beta.test', role: 'ADMIN' },
    });
    assert.equal(bobSelfInvite.status, 403);

    // 8. BUSINESS INVITATIONS & RBAC ENFORCEMENT
    // Alice invites Bob as EMPLOYEE into Alpha Cloud
    const inviteBob = await apiJson(baseUrl, `/workspaces/${alphaWsId}/invitations`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { email: 'bob@beta.test', role: 'EMPLOYEE' },
    });
    assert.equal(inviteBob.status, 201);
    const bobInviteToken = inviteBob.body.data.inviteToken as string;
    assert.ok(bobInviteToken.startsWith('inv_'));

    // Eve CANNOT steal and accept Bob's invitation token
    const eveStealInvite = await apiJson(baseUrl, '/workspaces/invitations/accept', {
      method: 'POST',
      cookie: eveCookie,
      body: { token: bobInviteToken },
    });
    assert.equal(eveStealInvite.status, 403);
    assert.equal(eveStealInvite.body.error.code, 'INVITATION_EMAIL_MISMATCH');

    // Bob accepts his invitation
    const bobAccept = await apiJson(baseUrl, '/workspaces/invitations/accept', {
      method: 'POST',
      cookie: bobCookie,
      body: { token: bobInviteToken },
    });
    assert.equal(bobAccept.status, 200);
    assert.equal(bobAccept.body.data.accepted, true);
    const bobMemberId = bobAccept.body.data.membership.id as string;

    // Bob can now switch to Alpha Cloud and read accounts as EMPLOYEE
    const bobSwitchAlpha = await apiJson(baseUrl, '/workspaces/switch', {
      method: 'POST',
      cookie: bobCookie,
      body: { workspaceId: alphaWsId },
    });
    assert.equal(bobSwitchAlpha.status, 200);

    const bobReadsAlphaNow = await apiJson(baseUrl, '/accounts', {
      cookie: bobCookie,
      workspaceId: alphaWsId,
    });
    assert.equal(bobReadsAlphaNow.status, 200);

    // CRITICAL: Bob (now Alpha Cloud EMPLOYEE) STILL gets 403 reading Alice's Personal Finance workspace!
    const bobReadsAlicePersonal = await apiJson(baseUrl, '/accounts', {
      cookie: bobCookie,
      workspaceId: alicePersonalWsId,
    });
    assert.equal(bobReadsAlicePersonal.status, 403);

    // Bob as EMPLOYEE cannot record transactions, invite members, or archive Alpha Cloud
    const bobEmpCreateTx = await apiJson(baseUrl, '/transactions', {
      method: 'POST',
      cookie: bobCookie,
      workspaceId: alphaWsId,
      body: {
        accountId: alphaAccountId,
        type: 'EXPENSE',
        amount: 5000,
        transactionDate: '2026-11-28T00:00:00.000Z',
        description: 'Unauthorized employee expense',
      },
    });
    assert.equal(bobEmpCreateTx.status, 403);

    const bobEmpArchive = await apiJson(baseUrl, `/businesses/${alphaWsId}/archive`, {
      method: 'POST',
      cookie: bobCookie,
    });
    assert.equal(bobEmpArchive.status, 403);

    // Alice promotes Bob from EMPLOYEE -> ACCOUNTANT
    const promoteBob = await apiJson(
      baseUrl,
      `/workspaces/${alphaWsId}/members/${bobMemberId}/role`,
      {
        method: 'PATCH',
        cookie: aliceCookie,
        body: { role: 'ACCOUNTANT' },
      }
    );
    assert.equal(promoteBob.status, 200);
    assert.equal(promoteBob.body.data.role, 'ACCOUNTANT');

    // Bob as ACCOUNTANT can now record business transactions, but still cannot archive or invite
    const bobAcctCreateTx = await apiJson(baseUrl, '/transactions', {
      method: 'POST',
      cookie: bobCookie,
      workspaceId: alphaWsId,
      body: {
        accountId: alphaAccountId,
        type: 'EXPENSE',
        amount: 5000,
        transactionDate: '2026-11-28T00:00:00.000Z',
        description: 'Accountant verified vendor bill',
      },
    });
    assert.equal(bobAcctCreateTx.status, 201);

    const bobAcctInvite = await apiJson(baseUrl, `/workspaces/${alphaWsId}/invitations`, {
      method: 'POST',
      cookie: bobCookie,
      body: { email: 'eve@intruder.test', role: 'EMPLOYEE' },
    });
    assert.equal(bobAcctInvite.status, 403);

    // Alice invites Eve and immediately revokes invitation -> Eve cannot accept revoked invite
    const inviteEve = await apiJson(baseUrl, `/workspaces/${alphaWsId}/invitations`, {
      method: 'POST',
      cookie: aliceCookie,
      body: { email: 'eve@intruder.test', role: 'EMPLOYEE' },
    });
    assert.equal(inviteEve.status, 201);
    const eveInvId = inviteEve.body.data.id as string;
    const eveInvToken = inviteEve.body.data.inviteToken as string;

    const revokeEve = await apiJson(
      baseUrl,
      `/workspaces/${alphaWsId}/invitations/${eveInvId}/revoke`,
      { method: 'POST', cookie: aliceCookie }
    );
    assert.equal(revokeEve.status, 200);
    assert.equal(revokeEve.body.data.status, 'REVOKED');

    const eveAcceptRevoked = await apiJson(baseUrl, '/workspaces/invitations/accept', {
      method: 'POST',
      cookie: eveCookie,
      body: { token: eveInvToken },
    });
    assert.equal(eveAcceptRevoked.status, 400);

    // Alice removes Bob from Alpha Cloud -> Bob immediately loses access (403)
    const removeBob = await apiJson(baseUrl, `/workspaces/${alphaWsId}/members/${bobMemberId}`, {
      method: 'DELETE',
      cookie: aliceCookie,
    });
    assert.equal(removeBob.status, 200);

    const bobAfterRemoval = await apiJson(baseUrl, '/accounts', {
      cookie: bobCookie,
      workspaceId: alphaWsId,
    });
    assert.equal(bobAfterRemoval.status, 403);

    // 9. CSRF PROTECTION ON COOKIE-AUTHENTICATED MUTATION
    const csrfAttack = await apiJson(baseUrl, '/workspaces/switch', {
      method: 'POST',
      cookie: aliceCookie,
      omitCsrfHeader: true,
      extraHeaders: { Origin: 'https://evil-attacker.example' },
      body: { workspaceId: alphaWsId },
    });
    assert.equal(csrfAttack.status, 403);
    assert.equal(csrfAttack.body.error.code, 'CSRF_VALIDATION_FAILED');

    // 10. CHANGE PASSWORD (rotates cookie & revokes prior sessions) + FORGOT/RESET PASSWORD
    const changePw = await apiJson(baseUrl, '/auth/change-password', {
      method: 'POST',
      cookie: aliceCookie,
      body: { currentPassword: 'AlicePassword123', newPassword: 'AliceNewPassword456' },
    });
    assert.equal(changePw.status, 200);
    const newAliceCookie = extractCookieValue(changePw.setCookie);
    assert.notEqual(newAliceCookie, aliceCookie);

    const oldCookieRejected = await apiJson(baseUrl, '/auth/me', { cookie: aliceCookie });
    assert.equal(oldCookieRejected.status, 401);

    const sessionsList = await apiJson(baseUrl, '/auth/sessions', { cookie: newAliceCookie });
    assert.equal(sessionsList.status, 200);
    assert.equal(sessionsList.body.data.length, 1);

    const forgotRes = await apiJson(baseUrl, '/auth/forgot-password', {
      method: 'POST',
      body: { email: 'alice@alpha.test' },
    });
    assert.equal(forgotRes.status, 200);
    const resetToken = forgotRes.body.data.resetToken as string;

    const resetRes = await apiJson(baseUrl, '/auth/reset-password', {
      method: 'POST',
      body: { token: resetToken, newPassword: 'AliceFinalPassword789' },
    });
    assert.equal(resetRes.status, 200);

    // Session must be revoked after password reset
    const sessionAfterReset = await apiJson(baseUrl, '/auth/me', { cookie: newAliceCookie });
    assert.equal(sessionAfterReset.status, 401);

    // 11. RATE LIMITING ON AUTH ENDPOINTS
    resetRateLimitersForTesting();
    let hitRateLimit = false;
    for (let i = 0; i < 12; i++) {
      const attempt = await apiJson(baseUrl, '/auth/login', {
        method: 'POST',
        body: { email: 'ratelimit@test.example', password: 'WrongPassword123' },
      });
      if (attempt.status === 429) {
        assert.equal(attempt.body.error.code, 'RATE_LIMIT_EXCEEDED');
        assert.ok(attempt.headers.get('retry-after'));
        hitRateLimit = true;
        break;
      }
    }
    assert.equal(hitRateLimit, true, 'Expected auth rate limiter to enforce 429');
  } finally {
    setPrismaClientForTesting(null);
    resetRateLimitersForTesting();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
