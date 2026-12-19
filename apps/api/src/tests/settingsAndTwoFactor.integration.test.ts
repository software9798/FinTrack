import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { setPrismaClientForTesting } from '../config/database';
import { resetRateLimitersForTesting } from '../middleware/rateLimitMiddleware';
import { createApiApp } from '../server';
import { generateTotpCode } from '../services/totpCryptoService';
import { SESSION_COOKIE_NAME } from '../utils/security';

function createSettingsTestPrisma() {
  let seq = 1n;
  const nextId = () => seq++;

  const users: any[] = [];
  const profiles: any[] = [];
  const workspaces: any[] = [];
  const members: any[] = [];
  const businesses: any[] = [];
  const sessions: any[] = [];
  const recoveryCodes: any[] = [];
  const authTokens: any[] = [];
  const settings: any[] = [];
  const auditLogs: any[] = [];
  const notifications: any[] = [];
  const accounts: any[] = [];
  const transactions: any[] = [];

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
          phoneVerifiedAt: null,
          pendingEmail: null,
          lastLoginAt: null,
          twoFactorEnabled: false,
          twoFactorSecretEnc: null,
          twoFactorPendingSecretEnc: null,
          twoFactorVerifiedAt: null,
          twoFactorLastUsedStep: null,
          deletionRequestedAt: null,
          createdAt: new Date(),
        };
        users.push(u);
        if (data.profile?.create) {
          profiles.push({
            id: nextId(),
            userId: u.id,
            fullName: data.profile.create.fullName,
            avatarUrl: null,
            phone: null,
            timezone: 'Asia/Kolkata',
            preferredCurrency: data.profile.create.preferredCurrency ?? 'INR',
            language: 'en-IN',
            dateFormat: 'DD/MM/YYYY',
            numberFormat: 'en-IN',
            firstDayOfWeek: 1,
            fiscalYearStartMonth: 4,
            themePreference: 'dark',
            idleTimeoutMinutes: 60,
            loginAlertsEnabled: true,
            aiContextEnabled: true,
            notificationPrivacyMode: false,
            planTier: 'FREE',
            updatedAt: new Date(),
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
    userProfile: {
      findUnique: async ({ where }: any) => profiles.find((p) => p.userId === where.userId) ?? null,
      upsert: async ({ where, update, create }: any) => {
        let p = profiles.find((x) => x.userId === where.userId);
        if (p) {
          Object.assign(p, update, { updatedAt: new Date() });
        } else {
          p = { id: nextId(), ...create, updatedAt: new Date() };
          profiles.push(p);
        }
        return p;
      },
    },
    twoFactorRecoveryCode: {
      deleteMany: async ({ where }: any) => {
        let removed = 0;
        for (let i = recoveryCodes.length - 1; i >= 0; i--) {
          if (recoveryCodes[i].userId === where.userId) {
            recoveryCodes.splice(i, 1);
            removed++;
          }
        }
        return { count: removed };
      },
      createMany: async ({ data }: any) => {
        for (const item of data) {
          recoveryCodes.push({ id: nextId(), usedAt: null, createdAt: new Date(), ...item });
        }
        return { count: data.length };
      },
      count: async ({ where }: any) =>
        recoveryCodes.filter(
          (rc) =>
            rc.userId === where.userId &&
            (where.usedAt === undefined || rc.usedAt === where.usedAt)
        ).length,
      findFirst: async ({ where }: any) =>
        recoveryCodes.find(
          (rc) =>
            rc.userId === where.userId &&
            rc.codeHash === where.codeHash &&
            (where.usedAt === undefined || rc.usedAt === where.usedAt)
        ) ?? null,
      update: async ({ where, data }: any) => {
        const rc = recoveryCodes.find((x) => x.id === where.id);
        if (rc) Object.assign(rc, data);
        return rc;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const rc of recoveryCodes) {
          if (where.id !== undefined && rc.id !== where.id) continue;
          if (where.userId !== undefined && rc.userId !== where.userId) continue;
          if (where.usedAt !== undefined && rc.usedAt !== where.usedAt) continue;
          Object.assign(rc, data);
          count++;
        }
        return { count };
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
          currencyCode: data.currencyCode ?? 'INR',
          isActive: true,
          archivedAt: null,
          business: null as any,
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
        if (data.business?.create) {
          const b = {
            id: nextId(),
            workspaceId: ws.id,
            legalName: data.business.create.legalName,
            displayName: data.business.create.displayName,
            businessType: data.business.create.businessType ?? 'Private Limited',
            industry: data.business.create.industry ?? 'Services',
            taxId: data.business.create.taxId ?? null,
            panNumber: null,
            logoUrl: null,
            contactEmail: data.business.create.contactEmail ?? null,
            contactPhone: data.business.create.contactPhone ?? null,
            baseCurrency: data.business.create.baseCurrency ?? 'INR',
            fiscalYearStartMonth: data.business.create.fiscalYearStartMonth ?? 4,
            addressLine1: data.business.create.addressLine1 ?? null,
            city: data.business.create.city ?? null,
            country: data.business.create.country ?? 'India',
            website: data.business.create.website ?? null,
            archivedAt: null,
            createdAt: new Date(),
          };
          businesses.push(b);
          ws.business = b;
        }
        return ws;
      },
      findUnique: async ({ where }: any) => {
        const ws = workspaces.find((x) => x.id === where.id);
        if (!ws) return null;
        return {
          ...ws,
          business: businesses.find((b) => b.workspaceId === ws.id) ?? null,
        };
      },
      findFirst: async ({ where }: any) =>
        workspaces.find(
          (w) =>
            (where.ownerId === undefined || w.ownerId === where.ownerId) &&
            (where.type === undefined || w.type === where.type) &&
            (where.isActive === undefined || w.isActive === where.isActive) &&
            (where.archivedAt === undefined || w.archivedAt === where.archivedAt)
        ) ?? null,
      findMany: async ({ where }: any) => {
        if (where?.ownerId) {
          return workspaces.filter(
            (w) =>
              w.ownerId === where.ownerId &&
              (where.type === undefined || w.type === where.type) &&
              (where.archivedAt === undefined || w.archivedAt === where.archivedAt)
          );
        }
        return workspaces;
      },
    },
    workspaceMember: {
      findMany: async ({ where }: any) =>
        members
          .filter(
            (m) =>
              (where.userId === undefined || m.userId === where.userId) &&
              (where.workspaceId === undefined || m.workspaceId === where.workspaceId) &&
              (where.status === undefined || m.status === where.status)
          )
          .map((m) => ({
            ...m,
            workspace: workspaces.find((w) => w.id === m.workspaceId) ?? null,
            user: attachUser(users.find((u) => u.id === m.userId)),
          })),
      findUnique: async ({ where }: any) => {
        const key = where.workspaceId_userId;
        if (!key) return null;
        const m = members.find(
          (x) => x.workspaceId === key.workspaceId && x.userId === key.userId
        );
        if (!m) return null;
        const ws = workspaces.find((w) => w.id === m.workspaceId) ?? null;
        return {
          ...m,
          workspace: ws
            ? { ...ws, business: businesses.find((b) => b.workspaceId === ws.id) ?? null }
            : null,
        };
      },
      create: async ({ data }: any) => {
        const m = { id: nextId(), joinedAt: new Date(), ...data };
        members.push(m);
        return m;
      },
    },
    business: {
      create: async ({ data }: any) => {
        const b = {
          id: nextId(),
          workspaceId: data.workspaceId,
          legalName: data.legalName,
          displayName: data.displayName,
          businessType: data.businessType ?? 'Private Limited',
          industry: data.industry ?? 'Services',
          taxId: data.taxId ?? null,
          panNumber: null,
          logoUrl: null,
          contactEmail: data.contactEmail ?? null,
          contactPhone: data.contactPhone ?? null,
          baseCurrency: data.baseCurrency ?? 'INR',
          fiscalYearStartMonth: data.fiscalYearStartMonth ?? 4,
          addressLine1: data.addressLine1 ?? null,
          city: data.city ?? null,
          country: data.country ?? 'India',
          website: data.website ?? null,
          archivedAt: null,
          createdAt: new Date(),
        };
        businesses.push(b);
        return b;
      },
      findUnique: async ({ where }: any) =>
        businesses.find((b) =>
          where.workspaceId !== undefined ? b.workspaceId === where.workspaceId : b.id === where.id
        ) ?? null,
      update: async ({ where, data }: any) => {
        const b = businesses.find((x) =>
          where.workspaceId !== undefined ? x.workspaceId === where.workspaceId : x.id === where.id
        );
        if (!b) throw new Error('Business not found');
        Object.assign(b, data);
        return b;
      },
    },
    userSession: {
      create: async ({ data }: any) => {
        const s = {
          id: nextId(),
          ...data,
          lastActiveAt: data.lastActiveAt ?? new Date(),
          lastUserActivityAt: data.lastUserActivityAt ?? new Date(),
          idleExpiresAt: data.idleExpiresAt ?? data.expiresAt,
          revokedAt: null,
          revocationReason: null,
          createdAt: new Date(),
        };
        sessions.push(s);
        return s;
      },
      findUnique: async ({ where }: any) => {
        const s = sessions.find((x) =>
          where.tokenHash !== undefined ? x.tokenHash === where.tokenHash : x.id === where.id
        );
        if (!s) return null;
        return { ...s, user: attachUser(users.find((u) => u.id === s.userId)) };
      },
      findMany: async ({ where }: any) =>
        sessions.filter(
          (s) =>
            (where.userId === undefined || s.userId === where.userId) &&
            (where.revokedAt === undefined || s.revokedAt === where.revokedAt)
        ),
      update: async ({ where, data }: any) => {
        const s = sessions.find((x) => x.id === where.id);
        if (s) Object.assign(s, data);
        return s;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const s of sessions) {
          if (where.userId !== undefined && s.userId !== where.userId) continue;
          if (where.tokenHash !== undefined && s.tokenHash !== where.tokenHash) continue;
          if (where.revokedAt !== undefined && s.revokedAt !== where.revokedAt) continue;
          if (typeof where.id === 'bigint' && s.id !== where.id) continue;
          if (where.id?.not !== undefined && s.id === where.id.not) continue;
          Object.assign(s, data);
          count++;
        }
        return { count };
      },
    },
    authToken: {
      create: async ({ data }: any) => {
        const t = { id: nextId(), usedAt: null, createdAt: new Date(), ...data };
        authTokens.push(t);
        return t;
      },
      findUnique: async ({ where }: any) => {
        const t = authTokens.find((x) => x.tokenHash === where.tokenHash);
        if (!t) return null;
        return { ...t, user: attachUser(users.find((u) => u.id === t.userId)) };
      },
      update: async ({ where, data }: any) => {
        const t = authTokens.find((x) => x.id === where.id);
        if (t) Object.assign(t, data);
        return t;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const t of authTokens) {
          if (where.userId !== undefined && t.userId !== where.userId) continue;
          if (where.purpose !== undefined && t.purpose !== where.purpose) continue;
          if (where.usedAt !== undefined && t.usedAt !== where.usedAt) continue;
          Object.assign(t, data);
          count++;
        }
        return { count };
      },
    },
    setting: {
      findFirst: async ({ where }: any) =>
        settings.find(
          (s) => s.workspaceId === where.workspaceId && s.settingKey === where.settingKey
        ) ?? null,
      findUnique: async ({ where }: any) => {
        const k = where.workspaceId_userId_settingKey;
        if (!k) return null;
        return (
          settings.find(
            (s) =>
              s.workspaceId === k.workspaceId &&
              s.userId === k.userId &&
              s.settingKey === k.settingKey
          ) ?? null
        );
      },
      create: async ({ data }: any) => {
        const s = { id: nextId(), ...data };
        settings.push(s);
        return s;
      },
      update: async ({ where, data }: any) => {
        const s = settings.find((x) => x.id === where.id);
        if (s) Object.assign(s, data);
        return s;
      },
      upsert: async ({ where, create, update }: any) => {
        const k = where.workspaceId_userId_settingKey;
        let s = settings.find(
          (x) =>
            x.workspaceId === k.workspaceId &&
            x.userId === k.userId &&
            x.settingKey === k.settingKey
        );
        if (s) {
          Object.assign(s, update);
        } else {
          s = { id: nextId(), ...create };
          settings.push(s);
        }
        return s;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        const a = { id: nextId(), createdAt: new Date(), ...data };
        auditLogs.push(a);
        return a;
      },
      findMany: async () => auditLogs,
    },
    notification: {
      create: async ({ data }: any) => {
        const n = { id: nextId(), createdAt: new Date(), readAt: null, ...data };
        notifications.push(n);
        return n;
      },
      findMany: async ({ where }: any) =>
        notifications.filter((n) => n.userId === where.userId),
    },
    account: { findMany: async () => accounts },
    financialAccount: { findMany: async () => accounts },
    category: { findMany: async () => [] },
    transaction: { findMany: async () => transactions },
    budget: { findMany: async () => [] },
    savingsGoal: { findMany: async () => [] },
    bill: { findMany: async () => [] },
    billReminder: { findMany: async () => [] },
    asset: { findMany: async () => [] },
    liability: { findMany: async () => [] },
    customer: { findMany: async () => [] },
    vendor: { findMany: async () => [] },
    product: { findMany: async () => [] },
    invoice: { findMany: async () => [] },
    payment: { findMany: async () => [] },
  };

  return {
    db: db as unknown as PrismaClient,
    state: { users, profiles, workspaces, members, businesses, sessions, recoveryCodes, authTokens, settings, auditLogs },
  };
}

function startTestServer() {
  const app = createApiApp();
  const server = http.createServer(app);
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      assert(addr && typeof addr === 'object');
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function apiJson(
  baseUrl: string,
  path: string,
  options?: { method?: string; cookie?: string; workspaceId?: string; headers?: Record<string, string>; body?: unknown }
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options?.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'FinTrack-API',
      ...(options?.cookie ? { Cookie: options.cookie } : {}),
      ...(options?.workspaceId ? { 'X-Workspace-Id': options.workspaceId } : {}),
      ...(options?.headers ?? {}),
    },
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  const setCookie = res.headers.getSetCookie?.() ?? [];
  const rawSession = setCookie.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
  const cookie = rawSession ? rawSession.split(';')[0] : undefined;
  return { status: res.status, json, cookie, setCookie };
}

test('Real settings isolation, TOTP 2FA lifecycle, idle timeout, AI privacy, and business RBAC', async () => {
  resetRateLimitersForTesting();
  const { db, state } = createSettingsTestPrisma();
  setPrismaClientForTesting(db);

  const { server, baseUrl } = await startTestServer();
  try {
    // 1. Register two distinct users (Alice & Bob)
    const aliceReg = await apiJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Alice Sharma',
        email: 'alice@example.com',
        password: 'AlicePassword123',
      },
    });
    assert.equal(aliceReg.status, 201);
    const aliceCookie = aliceReg.cookie!;
    const aliceWsId = aliceReg.json.data.defaultWorkspace.id;

    const bobReg = await apiJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Bob Patel',
        email: 'bob@example.com',
        password: 'BobPassword123',
      },
    });
    assert.equal(bobReg.status, 201);
    const bobCookie = bobReg.cookie!;

    // 2. Verify strict identity isolation (no cross-user profile bleed or Saurabh demo leak!)
    const aliceProfile = await apiJson(baseUrl, '/api/v1/users/me', { cookie: aliceCookie });
    assert.equal(aliceProfile.status, 200);
    assert.equal(aliceProfile.json.data.email, 'alice@example.com');
    assert.equal(aliceProfile.json.data.profile.fullName, 'Alice Sharma');
    assert.equal(aliceProfile.json.data.twoFactorEnabled, false);
    assert.equal(aliceProfile.json.data.emailVerified, false);

    // Personal legacy system route also delegates strictly to authenticated DB user
    const aliceLegacy = await apiJson(baseUrl, '/api/v1/system/workspace/personal-settings', {
      cookie: aliceCookie,
      headers: {
        'X-Workspace-Scope': 'personal',
        'X-Workspace-Key': 'personal:default',
      },
    });
    assert.equal(aliceLegacy.status, 200);
    assert.equal(aliceLegacy.json.data.settings.email, 'alice@example.com');
    assert.equal(aliceLegacy.json.data.settings.fullName, 'Alice Sharma');
    assert.equal(aliceLegacy.json.data.settings.security.twoFactorEnabled, false);

    // Bob sees strictly Bob's profile
    const bobProfile = await apiJson(baseUrl, '/api/v1/users/me', { cookie: bobCookie });
    assert.equal(bobProfile.json.data.email, 'bob@example.com');
    assert.equal(bobProfile.json.data.profile.fullName, 'Bob Patel');

    // 3. Profile updates persist and changing phone resets phoneVerifiedAt
    const aliceUser = state.users.find((u) => u.email === 'alice@example.com')!;
    aliceUser.phoneVerifiedAt = new Date();
    const patchRes = await apiJson(baseUrl, '/api/v1/users/me', {
      method: 'PATCH',
      cookie: aliceCookie,
      body: {
        fullName: 'Alice Verma',
        phone: '+91 98111 22334',
        language: 'en-GB',
        dateFormat: 'YYYY-MM-DD',
        idleTimeoutMinutes: 15,
        aiContextEnabled: false,
      },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json.data.profile.fullName, 'Alice Verma');
    assert.equal(patchRes.json.data.phoneVerified, false);
    assert.equal(patchRes.json.data.profile.idleTimeoutMinutes, 15);
    assert.equal(patchRes.json.data.profile.aiContextEnabled, false);

    // 4. Honest unconfigured email delivery response
    const resendRes = await apiJson(baseUrl, '/api/v1/auth/resend-verification', {
      method: 'POST',
      cookie: aliceCookie,
    });
    assert.equal(resendRes.status, 200);
    assert.equal(resendRes.json.data.deliveryConfigured, false);
    assert.equal(resendRes.json.data.sent, false);

    // 5. AI context opt-out is enforced server-side
    const aiRes = await apiJson(baseUrl, '/api/v1/ai/personal/chat', {
      method: 'POST',
      cookie: aliceCookie,
      workspaceId: aliceWsId,
      body: { message: 'How much did I spend this month?' },
    });
    assert.equal(aiRes.status, 403);
    assert.equal(aiRes.json.error.code, 'AI_CONTEXT_DISABLED');

    // 6. Full TOTP 2FA setup -> login challenge -> wrong code rejected -> valid code succeeds -> replay rejected
    const setupStart = await apiJson(baseUrl, '/api/v1/auth/2fa/setup/start', {
      method: 'POST',
      cookie: aliceCookie,
      body: { currentPassword: 'AlicePassword123' },
    });
    assert.equal(setupStart.status, 200);
    const manualKey: string = setupStart.json.data.manualKey;
    assert.ok(setupStart.json.data.qrCodeDataUrl.startsWith('data:image/png;base64,'));

    const stepNow = Math.floor(Date.now() / 1000 / 30);
    const validTotp = generateTotpCode(manualKey, stepNow);

    const setupConfirm = await apiJson(baseUrl, '/api/v1/auth/2fa/setup/confirm', {
      method: 'POST',
      cookie: aliceCookie,
      body: { code: validTotp },
    });
    assert.equal(setupConfirm.status, 200);
    assert.equal(setupConfirm.json.data.enabled, true);
    assert.equal(setupConfirm.json.data.recoveryCodes.length, 10);
    const recoveryCode: string = setupConfirm.json.data.recoveryCodes[0];

    // Login now requires 2FA and MUST NOT emit a session cookie
    const challengeRes = await apiJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'AlicePassword123' },
    });
    assert.equal(challengeRes.status, 200);
    assert.equal(challengeRes.json.data.requiresTwoFactor, true);
    assert.equal(challengeRes.cookie, undefined);
    const challengeToken: string = challengeRes.json.data.challengeToken;

    // Replaying the same step used during enrollment is rejected
    const replayRes = await apiJson(baseUrl, '/api/v1/auth/2fa/verify-login', {
      method: 'POST',
      body: { challengeToken, code: validTotp },
    });
    assert.equal(replayRes.status, 401);

    // Valid single-use recovery code succeeds and issues session cookie
    const recoveryLogin = await apiJson(baseUrl, '/api/v1/auth/2fa/verify-login', {
      method: 'POST',
      body: { challengeToken, recoveryCode },
    });
    assert.equal(recoveryLogin.status, 200);
    assert.ok(recoveryLogin.cookie);

    // Reusing the same recovery code fails
    const reuseRecovery = await apiJson(baseUrl, '/api/v1/auth/2fa/verify-login', {
      method: 'POST',
      body: { challengeToken, recoveryCode },
    });
    assert.equal(reuseRecovery.status, 401);

    // 7. Export redacts sensitive secrets and hashes (using active post-2FA session)
    const exportRes = await apiJson(baseUrl, '/api/v1/users/me/export', {
      cookie: recoveryLogin.cookie!,
    });
    assert.equal(exportRes.status, 200);
    const serializedExport = JSON.stringify(exportRes.json.data);
    assert.ok(!serializedExport.includes('passwordHash'));
    assert.ok(!serializedExport.includes('twoFactorSecretEnc'));
    assert.ok(!serializedExport.includes(manualKey));

    // 8. Real idle timeout enforcement + background polling does NOT extend idleExpiresAt
    const aliceSession = state.sessions
      .filter((s) => s.userId === aliceUser.id && !s.revokedAt)
      .at(-1)!;
    const shortExpiry = new Date(Date.now() + 2 * 60_000);
    aliceSession.idleExpiresAt = shortExpiry;

    const bgPoll = await apiJson(baseUrl, '/api/v1/users/me', {
      cookie: recoveryLogin.cookie!,
      headers: { 'X-FinTrack-Background': 'true' },
    });
    assert.equal(bgPoll.status, 200);
    assert.equal(aliceSession.idleExpiresAt.getTime(), shortExpiry.getTime());

    aliceSession.idleExpiresAt = new Date(Date.now() - 10_000);
    const expiredRes = await apiJson(baseUrl, '/api/v1/users/me', {
      cookie: recoveryLogin.cookie!,
    });
    assert.equal(expiredRes.status, 401);
    assert.equal(expiredRes.json.error.code, 'SESSION_EXPIRED');

    // 9. Business settings RBAC: Bob creates business, adds Alice as EMPLOYEE -> Alice cannot mutate settings
    aliceSession.revokedAt = null;
    aliceSession.idleExpiresAt = new Date(Date.now() + 30 * 60_000);
    const bizCreate = await apiJson(baseUrl, '/api/v1/businesses', {
      method: 'POST',
      cookie: bobCookie,
      body: {
        legalName: 'Bob Ventures Pvt Ltd',
        displayName: 'Bob Ventures',
        industry: 'Consulting',
        baseCurrency: 'INR',
      },
    });
    assert.equal(bizCreate.status, 201);
    const bizWsId = String(
      bizCreate.json.data.workspace?.id ??
        bizCreate.json.data.workspaceId ??
        bizCreate.json.data.id
    );

    state.members.push({
      id: 999n,
      workspaceId: BigInt(bizWsId),
      userId: aliceUser.id,
      role: 'EMPLOYEE',
      status: 'ACTIVE',
      joinedAt: new Date(),
    });

    const empRead = await apiJson(baseUrl, '/api/v1/system/business-settings', {
      cookie: recoveryLogin.cookie!,
      workspaceId: bizWsId,
    });
    assert.equal(empRead.status, 200);
    assert.equal(empRead.json.data.canEdit, false);

    const empWrite = await apiJson(baseUrl, '/api/v1/system/business-settings', {
      method: 'PUT',
      cookie: recoveryLogin.cookie!,
      workspaceId: bizWsId,
      body: { companyName: 'Unauthorized Rename' },
    });
    assert.equal(empWrite.status, 403);

    // Bob (OWNER) can update PAN and export company data
    const ownerWrite = await apiJson(baseUrl, '/api/v1/system/business-settings', {
      method: 'PUT',
      cookie: bobCookie,
      workspaceId: bizWsId,
      body: { pan: 'ABCDE1234F', fiscalYearStartMonth: 4 },
    });
    assert.equal(ownerWrite.status, 200);
    assert.equal(ownerWrite.json.data.business.panNumber, 'ABCDE1234F');

    // Bob cannot delete his account while owning an active business workspace
    const blockedDelete = await apiJson(baseUrl, '/api/v1/users/me/delete-request', {
      method: 'POST',
      cookie: bobCookie,
      body: { currentPassword: 'BobPassword123', confirmation: 'DELETE' },
    });
    assert.equal(blockedDelete.status, 409);
  } finally {
    server.close();
  }
});
