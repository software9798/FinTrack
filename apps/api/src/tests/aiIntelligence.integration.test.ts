import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { setPrismaClientForTesting } from '../config/database';
import { resetRateLimitersForTesting } from '../middleware/rateLimitMiddleware';
import { createApiApp } from '../server';
import { setGeminiClientForTesting, type GeminiClientLike } from '../services/geminiClient';

function createAiPrismaAdapter(): PrismaClient {
  let seq = 1n;
  const nextId = () => seq++;

  const users: any[] = [];
  const profiles: any[] = [];
  const workspaces: any[] = [];
  const members: any[] = [];
  const businesses: any[] = [];
  const accounts: any[] = [];
  const categories: any[] = [];
  const transactions: any[] = [];
  const budgets: any[] = [];
  const goals: any[] = [];
  const assets: any[] = [];
  const liabilities: any[] = [];
  const customers: any[] = [];
  const invoices: any[] = [];
  const bills: any[] = [];
  const sessions: any[] = [];
  const authTokens: any[] = [];
  const auditLogs: any[] = [];
  const aiConversations: any[] = [];
  const aiMessages: any[] = [];
  const anomalyAlerts: any[] = [];

  const db: any = {
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(db),

    user: {
      findUnique: async ({ where, include }: any) => {
        const u = users.find((x) =>
          where.id !== undefined ? x.id === where.id : x.email === where.email
        );
        if (!u) return null;
        return {
          ...u,
          ...(include?.profile ? { profile: profiles.find((p) => p.userId === u.id) ?? null } : {}),
        };
      },
      create: async ({ data, include }: any) => {
        const now = new Date();
        const u = {
          id: nextId(),
          email: data.email,
          passwordHash: data.passwordHash,
          defaultWorkspaceId: null,
          isActive: true,
          emailVerifiedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        users.push(u);
        if (data.profile?.create) {
          profiles.push({
            id: nextId(),
            userId: u.id,
            fullName: data.profile.create.fullName,
            preferredCurrency: data.profile.create.preferredCurrency ?? 'INR',
            createdAt: now,
            updatedAt: now,
          });
        }
        return {
          ...u,
          ...(include?.profile ? { profile: profiles.find((p) => p.userId === u.id) ?? null } : {}),
        };
      },
      update: async ({ where, data }: any) => {
        const u = users.find((x) => x.id === where.id);
        Object.assign(u, data);
        return { ...u };
      },
    },

    userProfile: {
      findUnique: async ({ where }: any) =>
        profiles.find((p) => p.userId === where.userId) ?? null,
    },

    workspace: {
      findUnique: async ({ where, include }: any) => {
        const ws = workspaces.find((w) => w.id === where.id);
        if (!ws) return null;
        return {
          ...ws,
          ...(include?.business ? { business: businesses.find((b) => b.workspaceId === ws.id) ?? null } : {}),
        };
      },
      findFirst: async ({ where }: any) => {
        const ws = workspaces.find(
          (w) =>
            (where.ownerId === undefined || w.ownerId === where.ownerId) &&
            (where.type === undefined || w.type === where.type) &&
            (where.isActive === undefined || w.isActive === where.isActive)
        );
        return ws ? { ...ws } : null;
      },
      create: async ({ data }: any) => {
        const now = new Date();
        const ws = {
          id: nextId(),
          ownerId: data.ownerId,
          name: data.name,
          slug: data.slug,
          type: data.type ?? 'PERSONAL',
          currencyCode: data.currencyCode ?? 'INR',
          isActive: true,
          archivedAt: null,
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
        if (data.business?.create) {
          const b = data.business.create;
          businesses.push({
            id: nextId(),
            workspaceId: ws.id,
            legalName: b.legalName,
            displayName: b.displayName,
            businessType: b.businessType ?? 'Private Limited',
            industry: b.industry ?? 'Technology',
            taxId: b.taxId ?? null,
            baseCurrency: b.baseCurrency ?? ws.currencyCode,
            fiscalYearStartMonth: b.fiscalYearStartMonth ?? 4,
            archivedAt: null,
            createdAt: now,
            updatedAt: now,
          });
        }
        return { ...ws };
      },
    },

    workspaceMember: {
      findUnique: async ({ where, include }: any) => {
        const key = where.workspaceId_userId;
        const m = members.find((x) => x.workspaceId === key.workspaceId && x.userId === key.userId);
        if (!m) return null;
        const ws = workspaces.find((w) => w.id === m.workspaceId);
        return {
          ...m,
          ...(include?.workspace
            ? {
                workspace: ws
                  ? {
                      ...ws,
                      ...(include.workspace?.include?.business
                        ? { business: businesses.find((b) => b.workspaceId === ws.id) ?? null }
                        : {}),
                    }
                  : null,
              }
            : {}),
        };
      },
      findMany: async ({ where, include }: any) =>
        members
          .filter((m) => (where.userId === undefined || m.userId === where.userId) && (where.status === undefined || m.status === where.status))
          .map((m) => {
            const ws = workspaces.find((w) => w.id === m.workspaceId);
            return {
              ...m,
              ...(include?.workspace
                ? {
                    workspace: ws
                      ? {
                          ...ws,
                          business: businesses.find((b) => b.workspaceId === ws.id) ?? null,
                        }
                      : null,
                  }
                : {}),
            };
          }),
    },

    userSession: {
      create: async ({ data }: any) => {
        const now = new Date();
        const s = { id: nextId(), ...data, revokedAt: null, lastActiveAt: now, createdAt: now };
        sessions.push(s);
        return { ...s };
      },
      findUnique: async ({ where, include }: any) => {
        const s = sessions.find((x) =>
          where.id !== undefined ? x.id === where.id : x.tokenHash === where.tokenHash
        );
        if (!s) return null;
        const user = users.find((u) => u.id === s.userId);
        return {
          ...s,
          ...(include?.user
            ? {
                user: {
                  ...user,
                  profile: profiles.find((p) => p.userId === user.id) ?? null,
                },
              }
            : {}),
        };
      },
      update: async ({ where, data }: any) => {
        const s = sessions.find((x) => x.id === where.id);
        Object.assign(s, data);
        return { ...s };
      },
    },

    authToken: {
      create: async ({ data }: any) => {
        const t = { id: nextId(), ...data, createdAt: new Date() };
        authTokens.push(t);
        return { ...t };
      },
    },

    auditLog: {
      create: async ({ data }: any) => {
        const log = { id: nextId(), ...data, createdAt: new Date() };
        auditLogs.push(log);
        return log;
      },
    },

    category: {
      createMany: async ({ data }: any) => {
        for (const item of data) {
          categories.push({ id: nextId(), ...item });
        }
        return { count: data.length };
      },
      findMany: async ({ where }: any) =>
        categories.filter((c) => c.workspaceId === where.workspaceId),
      findFirst: async ({ where }: any) =>
        categories.find((c) => c.workspaceId === where.workspaceId && (where.id === undefined || c.id === where.id)) ?? null,
    },

    account: {
      create: async ({ data }: any) => {
        const a = { id: nextId(), isActive: true, currentBalance: data.currentBalance ?? data.openingBalance ?? 0, ...data };
        accounts.push(a);
        return { ...a };
      },
      findMany: async ({ where }: any) =>
        accounts.filter(
          (a) => a.workspaceId === where.workspaceId && (where.isActive === undefined || a.isActive === where.isActive)
        ),
    },

    transaction: {
      create: async ({ data }: any) => {
        const t = { id: nextId(), status: 'CLEARED', isInternalTransfer: false, ...data };
        transactions.push(t);
        return { ...t };
      },
      findMany: async ({ where, include }: any) =>
        transactions
          .filter(
            (t) =>
              t.workspaceId === where.workspaceId &&
              (!where.status?.not || t.status !== where.status.not)
          )
          .map((t) => ({
            ...t,
            ...(include?.category ? { category: categories.find((c) => c.id === t.categoryId) ?? null } : {}),
          })),
    },

    budget: {
      findMany: async ({ where, include }: any) =>
        budgets
          .filter((b) => b.workspaceId === where.workspaceId)
          .map((b) => ({
            ...b,
            ...(include?.category ? { category: categories.find((c) => c.id === b.categoryId) ?? null } : {}),
          })),
    },

    savingsGoal: {
      findMany: async ({ where }: any) => goals.filter((g) => g.workspaceId === where.workspaceId),
    },

    asset: {
      findMany: async ({ where }: any) => assets.filter((a) => a.workspaceId === where.workspaceId),
    },

    liability: {
      findMany: async ({ where }: any) => liabilities.filter((l) => l.workspaceId === where.workspaceId),
    },

    customer: {
      create: async ({ data }: any) => {
        const c = { id: nextId(), ...data };
        customers.push(c);
        return { ...c };
      },
    },

    invoice: {
      create: async ({ data }: any) => {
        const inv = { id: nextId(), ...data };
        invoices.push(inv);
        return { ...inv };
      },
      findMany: async ({ where, include }: any) =>
        invoices
          .filter((i) => i.workspaceId === where.workspaceId)
          .map((i) => ({
            ...i,
            ...(include?.customer ? { customer: customers.find((c) => c.id === i.customerId) ?? null } : {}),
          })),
    },

    bill: {
      findMany: async ({ where }: any) => bills.filter((b) => b.workspaceId === where.workspaceId),
    },

    aiConversation: {
      create: async ({ data }: any) => {
        const c = { id: nextId(), ...data, createdAt: new Date(), updatedAt: new Date() };
        aiConversations.push(c);
        return { ...c };
      },
      findFirst: async ({ where }: any) =>
        aiConversations.find(
          (c) => c.id === where.id && c.workspaceId === where.workspaceId && c.userId === where.userId
        ) ?? null,
      findMany: async ({ where, include }: any) =>
        aiConversations
          .filter((c) => c.workspaceId === where.workspaceId && c.userId === where.userId)
          .map((c) => ({
            ...c,
            ...(include?.messages
              ? { messages: aiMessages.filter((m) => m.conversationId === c.id) }
              : {}),
          })),
    },

    aiMessage: {
      create: async ({ data }: any) => {
        const m = { id: nextId(), ...data, createdAt: new Date() };
        aiMessages.push(m);
        return { ...m };
      },
    },

    anomalyAlert: {
      create: async ({ data }: any) => {
        const a = { id: nextId(), status: 'OPEN', ...data, createdAt: new Date() };
        anomalyAlerts.push(a);
        return { ...a };
      },
      findMany: async ({ where }: any) =>
        anomalyAlerts.filter((a) => a.workspaceId === where.workspaceId),
      findFirst: async ({ where }: any) =>
        anomalyAlerts.find((a) => a.id === where.id && a.workspaceId === where.workspaceId) ?? null,
      update: async ({ where, data }: any) => {
        const a = anomalyAlerts.find((x) => x.id === where.id);
        Object.assign(a, data);
        return { ...a };
      },
    },

    __seed: { accounts, categories, transactions, customers, invoices, anomalyAlerts },
  };

  return db as PrismaClient;
}

async function requestJson(
  server: http.Server,
  method: string,
  path: string,
  options?: { body?: unknown; token?: string; cookie?: string; workspaceId?: string }
): Promise<{ status: number; body: any; setCookie?: string }> {
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const url = `http://127.0.0.1:${addr.port}${path}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'FinTrack-Test',
  };
  if (options?.token) headers.Authorization = `Bearer ${options.token}`;
  if (options?.cookie) headers.Cookie = options.cookie;
  if (options?.workspaceId) headers['X-Workspace-Id'] = options.workspaceId;

  const res = await fetch(url, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const body = await res.json();
  const rawSetCookie = res.headers.get('set-cookie');
  const setCookie = rawSetCookie ? rawSetCookie.split(';')[0] : undefined;
  return { status: res.status, body, setCookie };
}

test('AI Finance Intelligence Integration: strict workspace isolation, controlled Gemini tool-calling, anomaly review, reports, and explicit API key errors', async () => {
  resetRateLimitersForTesting();
  const prisma = createAiPrismaAdapter();
  setPrismaClientForTesting(prisma);

  const observedToolDecls: string[][] = [];
  const fakeGeminiClient: GeminiClientLike = {
    models: {
      generateContent: async (params) => {
        const declNames =
          params.config?.tools?.[0]?.functionDeclarations?.map((d) => d.name ?? '') ?? [];
        if (declNames.length > 0) observedToolDecls.push(declNames);

        // If this is the first turn of a chat with function declarations, trigger a scoped tool call
        if (Array.isArray(params.contents)) {
          const last = params.contents[params.contents.length - 1];
          const hasFnResponse = last?.parts?.some((p: any) => Boolean(p.functionResponse));
          if (!hasFnResponse && declNames.includes('get_personal_spending_summary')) {
            return {
              text: '',
              functionCalls: [
                {
                  id: 'call-p-1',
                  name: 'get_personal_spending_summary',
                  args: { period: 'current_month' },
                },
              ],
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      {
                        functionCall: {
                          name: 'get_personal_spending_summary',
                          args: { period: 'current_month' },
                        },
                      },
                    ],
                  },
                },
              ],
            } as any;
          }
          if (!hasFnResponse && declNames.includes('get_business_overdue_invoices_and_receivables')) {
            return {
              text: '',
              functionCalls: [
                {
                  id: 'call-b-1',
                  name: 'get_business_overdue_invoices_and_receivables',
                  args: { overdueOnly: true },
                },
              ],
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [
                      {
                        functionCall: {
                          name: 'get_business_overdue_invoices_and_receivables',
                          args: { overdueOnly: true },
                        },
                      },
                    ],
                  },
                },
              ],
            } as any;
          }

          // Second turn: read verified backend tool response and echo exact figures
          const fnPart = last?.parts?.find((p: any) => Boolean(p.functionResponse)) as any;
          const respData = fnPart?.functionResponse?.response ?? {};
          return {
            text: `Verified AI Summary: ${JSON.stringify(respData)}`,
            functionCalls: [],
          } as any;
        }

        // Report generation call (string contents)
        return {
          text: '## Executive Overview\nVerified AI financial narrative grounded in workspace totals.',
          functionCalls: [],
        } as any;
      },
    },
  };

  setGeminiClientForTesting(fakeGeminiClient);

  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  try {
    // 1. Register Owner (gets Personal workspace + Business Company A)
    const regOwner = await requestJson(server, 'POST', '/api/v1/auth/register', {
      body: {
        fullName: 'Aarav Founder',
        email: 'aarav.ai@example.com',
        password: 'Password123',
        createBusiness: {
          legalName: 'Alpha Tech Pvt Ltd',
          displayName: 'Alpha Tech',
          industry: 'SaaS',
          taxId: '29AABCA1234F1Z5',
        },
      },
    });
    assert.equal(regOwner.status, 201);
    const ownerCookie = regOwner.setCookie!;
    assert.ok(ownerCookie, 'Session cookie must be issued on registration');
    const ownerPersonalWsId = String(regOwner.body.data.workspaces.find((w: any) => w.type === 'PERSONAL').id);
    const alphaBusinessWsId = String(regOwner.body.data.workspaces.find((w: any) => w.type === 'BUSINESS').id);

    // 2. Register Separate User B with Company B (unauthorized for Owner)
    const regOther = await requestJson(server, 'POST', '/api/v1/auth/register', {
      body: {
        fullName: 'Riya Other',
        email: 'riya.other@example.com',
        password: 'Password123',
        createBusiness: {
          legalName: 'Beta Retail LLP',
          displayName: 'Beta Retail',
          industry: 'Retail',
        },
      },
    });
    assert.equal(regOther.status, 201);
    const betaBusinessWsId = String(regOther.body.data.workspaces.find((w: any) => w.type === 'BUSINESS').id);

    // Seed verified Personal and Business records directly in adapter
    const nowDate = new Date();
    const seed = (prisma as any).__seed;
    const pAcc = await prisma.account.create({
      data: { workspaceId: BigInt(ownerPersonalWsId), name: 'HDFC Personal', accountType: 'SAVINGS', currentBalance: 120000 } as any,
    });
    const pCat = { id: 901n, workspaceId: BigInt(ownerPersonalWsId), name: 'Food', kind: 'EXPENSE' };
    seed.categories.push(pCat);
    await prisma.transaction.create({
      data: {
        workspaceId: BigInt(ownerPersonalWsId),
        accountId: pAcc.id,
        categoryId: pCat.id,
        type: 'EXPENSE',
        amount: 14500,
        transactionDate: nowDate,
        description: 'Monthly Groceries',
        counterparty: 'FreshMart',
      } as any,
    });

    const bAcc = await prisma.account.create({
      data: { workspaceId: BigInt(alphaBusinessWsId), name: 'ICICI Corporate', accountType: 'BUSINESS_CURRENT', currentBalance: 900000 } as any,
    });
    const cust = await prisma.customer.create({
      data: { workspaceId: BigInt(alphaBusinessWsId), name: 'Enterprise Client A' } as any,
    });
    await prisma.invoice.create({
      data: {
        workspaceId: BigInt(alphaBusinessWsId),
        customerId: cust.id,
        invoiceNumber: 'INV-ALPHA-99',
        issueDate: new Date('2026-08-01'),
        dueDate: new Date('2026-08-20'),
        totalAmount: 275000,
        amountPaid: 0,
        status: 'SENT',
      } as any,
    });
    await prisma.transaction.create({
      data: {
        workspaceId: BigInt(alphaBusinessWsId),
        accountId: bAcc.id,
        type: 'INCOME',
        amount: 420000,
        transactionDate: nowDate,
        description: 'Enterprise Retainer',
      } as any,
    });

    // 3. STRICT ISOLATION CHECKS:
    // Personal AI route rejects Business workspace ID with 403
    const crossPersonal = await requestJson(server, 'POST', '/api/v1/ai/personal/chat', {
      cookie: ownerCookie,
      workspaceId: alphaBusinessWsId,
      body: { message: 'How much did I spend this month?' },
    });
    assert.equal(crossPersonal.status, 403, JSON.stringify(crossPersonal.body));

    // Business AI route rejects Personal workspace ID with 403
    const crossBusiness = await requestJson(server, 'POST', '/api/v1/ai/business/chat', {
      cookie: ownerCookie,
      workspaceId: ownerPersonalWsId,
      body: { message: 'Which invoices are overdue?' },
    });
    assert.equal(crossBusiness.status, 403, JSON.stringify(crossBusiness.body));

    // Business AI route rejects unauthorized Company B with 403
    const crossTenant = await requestJson(server, 'POST', '/api/v1/ai/business/chat', {
      cookie: ownerCookie,
      workspaceId: betaBusinessWsId,
      body: { message: 'Show monthly revenue' },
    });
    assert.equal(crossTenant.status, 403, JSON.stringify(crossTenant.body));

    // 4. Personal AI Chat executes ONLY Personal tools and returns ONLY Personal verified total (14500)
    const pChat = await requestJson(server, 'POST', '/api/v1/ai/personal/chat', {
      cookie: ownerCookie,
      workspaceId: ownerPersonalWsId,
      body: { message: 'How much did I spend this month?' },
    });
    assert.equal(pChat.status, 200, JSON.stringify(pChat.body));
    assert.equal(pChat.body.data.scope, 'personal');
    assert.deepEqual(pChat.body.data.toolsExecuted, ['get_personal_spending_summary']);
    assert.ok(pChat.body.data.reply.includes('14500'));
    assert.ok(!pChat.body.data.reply.includes('INV-ALPHA-99'), 'Personal AI must never expose business invoices');
    assert.ok(pChat.body.data.conversationId);

    // 5. Business AI Chat executes ONLY Business tools and returns ONLY Alpha Tech overdue invoice (275000)
    const bChat = await requestJson(server, 'POST', '/api/v1/ai/business/chat', {
      cookie: ownerCookie,
      workspaceId: alphaBusinessWsId,
      body: { message: 'Which invoices are overdue?' },
    });
    assert.equal(bChat.status, 200, JSON.stringify(bChat.body));
    assert.equal(bChat.body.data.scope, 'business');
    assert.deepEqual(bChat.body.data.toolsExecuted, ['get_business_overdue_invoices_and_receivables']);
    assert.ok(bChat.body.data.reply.includes('INV-ALPHA-99'));
    assert.ok(bChat.body.data.reply.includes('275000'));
    assert.ok(!bChat.body.data.reply.includes('FreshMart'), 'Business AI must never expose personal transactions');

    // Verify tool declarations strictly separated across both turns of each chat
    assert.equal(observedToolDecls.length, 4);
    assert.ok(observedToolDecls[0].every((n) => n.startsWith('get_personal_')));
    assert.ok(observedToolDecls[1].every((n) => n.startsWith('get_personal_')));
    assert.ok(observedToolDecls[2].every((n) => n.startsWith('get_business_')));
    assert.ok(observedToolDecls[3].every((n) => n.startsWith('get_business_')));

    // 6. Module 4 Forecast + Module 3 Insights + Module 5 Anomaly Review
    const forecastRes = await requestJson(server, 'GET', '/api/v1/ai/business/forecast?horizonMonths=4', {
      cookie: ownerCookie,
      workspaceId: alphaBusinessWsId,
    });
    assert.equal(forecastRes.status, 200);
    assert.equal(forecastRes.body.data.isEstimate, true);
    assert.equal(forecastRes.body.data.horizonMonths, 4);

    const seededAlert = await prisma.anomalyAlert.create({
      data: {
        workspaceId: BigInt(ownerPersonalWsId),
        alertType: 'UNUSUAL_AMOUNT',
        severity: 'HIGH',
        title: 'Test Outlier',
        description: 'Unusual charge',
      } as any,
    });
    const reviewRes = await requestJson(
      server,
      'PATCH',
      `/api/v1/ai/personal/anomalies/${seededAlert.id}/review`,
      {
        cookie: ownerCookie,
        workspaceId: ownerPersonalWsId,
        body: { status: 'CONFIRMED_LEGITIMATE', reviewNote: 'Verified receipt' },
      }
    );
    assert.equal(reviewRes.status, 200, JSON.stringify(reviewRes.body));
    assert.equal(reviewRes.body.data.status, 'CONFIRMED_LEGITIMATE');

    // 7. Module 6 AI Report Generator + Cross-scope report rejection
    const badReport = await requestJson(server, 'POST', '/api/v1/ai/personal/reports/generate', {
      cookie: ownerCookie,
      workspaceId: ownerPersonalWsId,
      body: { reportKind: 'profit_loss_explanation' },
    });
    assert.equal(badReport.status, 403);

    const goodReport = await requestJson(server, 'POST', '/api/v1/ai/business/reports/generate', {
      cookie: ownerCookie,
      workspaceId: alphaBusinessWsId,
      body: { reportKind: 'profit_loss_explanation' },
    });
    assert.equal(goodReport.status, 200, JSON.stringify(goodReport.body));
    assert.equal(goodReport.body.data.reportKind, 'profit_loss_explanation');

    // 8. Gateway strict Zod schema rejects mixed personal+business payload
    const mixedGateway = await requestJson(server, 'POST', '/api/v1/ai/gateway/chat', {
      body: {
        message: 'Check spending',
        context: {
          scope: 'personal',
          workspaceId: 'p-1',
          workspaceName: 'Personal',
          currency: 'INR',
          accounts: [],
          transactions: [],
          budgets: [],
          goals: [],
          assets: [],
          liabilities: [],
          upcomingBills: [],
          invoices: [], // Forbidden in personal scope (.strict())
        },
      },
    });
    assert.equal(mixedGateway.status, 400);

    // 9. Transparent Gemini API key error (never fake responses when key is missing)
    const prevKey = process.env.GEMINI_API_KEY;
    try {
      setGeminiClientForTesting(null);
      delete process.env.GEMINI_API_KEY;
      const missingKeyRes = await requestJson(server, 'POST', '/api/v1/ai/personal/chat', {
        cookie: ownerCookie,
        workspaceId: ownerPersonalWsId,
        body: { message: 'Summarize my finances' },
      });
      assert.equal(missingKeyRes.status, 503);
      assert.equal(missingKeyRes.body.success, false);
      assert.equal(missingKeyRes.body.error.code, 'GEMINI_API_KEY_MISSING');

      // 10. Runtime Gemini timeout -> labeled database fallback for supported Personal & Business questions
      process.env.GEMINI_API_KEY = 'test-key';
      setGeminiClientForTesting({
        models: {
          generateContent: async () => {
            const err = new Error('Deadline exceeded');
            err.name = 'AbortError';
            throw err;
          },
        },
      });

      const pFallbackRes = await requestJson(server, 'POST', '/api/v1/ai/personal/chat', {
        cookie: ownerCookie,
        workspaceId: ownerPersonalWsId,
        body: { message: 'How much did I spend this month?' },
      });
      assert.equal(pFallbackRes.status, 200, JSON.stringify(pFallbackRes.body));
      assert.equal(pFallbackRes.body.data.source, 'database-fallback');
      assert.equal(pFallbackRes.body.data.isAiGenerated, false);
      assert.equal(pFallbackRes.body.data.fallbackReason, 'GEMINI_TIMEOUT');
      assert.ok(pFallbackRes.body.data.reply.includes('14,500'));
      assert.ok(!pFallbackRes.body.data.reply.includes('INV-ALPHA-99'));

      const bFallbackRes = await requestJson(server, 'POST', '/api/v1/ai/business/chat', {
        cookie: ownerCookie,
        workspaceId: alphaBusinessWsId,
        body: { message: 'Which invoices are overdue?' },
      });
      assert.equal(bFallbackRes.status, 200, JSON.stringify(bFallbackRes.body));
      assert.equal(bFallbackRes.body.data.source, 'database-fallback');
      assert.equal(bFallbackRes.body.data.isAiGenerated, false);
      assert.equal(bFallbackRes.body.data.fallbackReason, 'GEMINI_TIMEOUT');
      assert.ok(bFallbackRes.body.data.reply.includes('INV-ALPHA-99'));
      assert.ok(!bFallbackRes.body.data.reply.includes('FreshMart'));

      const advTimeoutRes = await requestJson(server, 'POST', '/api/v1/ai/personal/chat', {
        cookie: ownerCookie,
        workspaceId: ownerPersonalWsId,
        body: { message: 'Should I invest in index funds vs gold next decade?' },
      });
      assert.equal(advTimeoutRes.status, 504);
      assert.equal(advTimeoutRes.body.error.code, 'GEMINI_TIMEOUT');
      assert.doesNotMatch(advTimeoutRes.body.error.message, /receipt|uploaded document|manual/i);

      // 11. Empty/malformed Gemini response -> 502 GEMINI_MALFORMED_RESPONSE on advanced prompt
      setGeminiClientForTesting({
        models: {
          generateContent: async () => ({ text: '   ', functionCalls: [] } as any),
        },
      });
      const malformedRes = await requestJson(server, 'POST', '/api/v1/ai/business/chat', {
        cookie: ownerCookie,
        workspaceId: alphaBusinessWsId,
        body: { message: 'Draft a board memo analyzing macro interest rate risk on our Series A valuation.' },
      });
      assert.equal(malformedRes.status, 502);
      assert.equal(malformedRes.body.error.code, 'GEMINI_MALFORMED_RESPONSE');
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      else delete process.env.GEMINI_API_KEY;
    }
  } finally {
    setGeminiClientForTesting(null);
    setPrismaClientForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
