import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { setPrismaClientForTesting } from '../config/database';
import { resetRateLimitersForTesting } from '../middleware/rateLimitMiddleware';
import { createApiApp } from '../server';
import { SESSION_COOKIE_NAME } from '../utils/security';

/**
 * Full in-memory relational Prisma adapter covering all Personal Finance tables
 * (accounts, categories, transactions, transfers, attachments, budgets, goals,
 * assets, liabilities, bills, payments, workspaces, auth) for fast HTTP testing.
 */
function createPersonalFinancePrismaAdapter(): PrismaClient {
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
  const attachments: any[] = [];
  const transfers: any[] = [];
  const budgets: any[] = [];
  const goals: any[] = [];
  const assets: any[] = [];
  const liabilities: any[] = [];
  const bills: any[] = [];
  const payments: any[] = [];
  const sessions: any[] = [];
  const authTokens: any[] = [];
  const auditLogs: any[] = [];

  const matchTxWhere = (t: any, where: any): boolean => {
    if (!where) return true;
    if (where.workspaceId !== undefined && t.workspaceId !== where.workspaceId) return false;
    if (where.accountId !== undefined && t.accountId !== where.accountId) return false;
    if (where.categoryId !== undefined && t.categoryId !== where.categoryId) return false;
    if (where.type !== undefined && t.type !== where.type) return false;
    if (where.isInternalTransfer !== undefined && t.isInternalTransfer !== where.isInternalTransfer)
      return false;
    if (typeof where.status === 'string' && t.status !== where.status) return false;
    if (where.status?.not && t.status === where.status.not) return false;
    if (where.transactionDate) {
      const dt = new Date(t.transactionDate).getTime();
      if (where.transactionDate.gte && dt < new Date(where.transactionDate.gte).getTime())
        return false;
      if (where.transactionDate.lte && dt > new Date(where.transactionDate.lte).getTime())
        return false;
    }
    if (where.amount) {
      const amt = Number(t.amount);
      if (where.amount.gte !== undefined && amt < Number(where.amount.gte)) return false;
      if (where.amount.lte !== undefined && amt > Number(where.amount.lte)) return false;
    }
    if (Array.isArray(where.OR)) {
      const ok = where.OR.some((clause: any) => {
        if (clause.description?.contains) {
          return String(t.description ?? '')
            .toLowerCase()
            .includes(String(clause.description.contains).toLowerCase());
        }
        if (clause.counterparty?.contains) {
          return String(t.counterparty ?? '')
            .toLowerCase()
            .includes(String(clause.counterparty.contains).toLowerCase());
        }
        if (clause.notes?.contains) {
          return String(t.notes ?? '')
            .toLowerCase()
            .includes(String(clause.notes.contains).toLowerCase());
        }
        return false;
      });
      if (!ok) return false;
    }
    return true;
  };

  const enrichTx = (t: any, include?: any) => {
    const out: any = { ...t };
    if (include?.account) {
      out.account = accounts.find((a) => a.id === t.accountId) ?? null;
    }
    if (include?.category) {
      out.category = categories.find((c) => c.id === t.categoryId) ?? null;
    }
    if (include?.attachments) {
      out.attachments = attachments.filter((a) => a.transactionId === t.id);
    }
    if (include?.receiptDocuments) {
      out.receiptDocuments = [];
    }
    return out;
  };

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
          ...(include?.profile
            ? { profile: profiles.find((p) => p.userId === u.id) ?? null }
            : {}),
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
            preferredCurrency: 'INR',
            createdAt: now,
            updatedAt: now,
          });
        }
        return {
          ...u,
          ...(include?.profile
            ? { profile: profiles.find((p) => p.userId === u.id) ?? null }
            : {}),
        };
      },
      update: async ({ where, data }: any) => {
        const u = users.find((x) => x.id === where.id);
        Object.assign(u, data);
        return { ...u };
      },
    },

    workspace: {
      findUnique: async ({ where }: any) => {
        const ws = workspaces.find((w) => w.id === where.id);
        return ws ? { ...ws } : null;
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
      create: async ({ data, include }: any) => {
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
          members.push({
            id: nextId(),
            workspaceId: ws.id,
            userId: data.members.create.userId,
            role: data.members.create.role,
            status: 'ACTIVE',
            joinedAt: now,
          });
        }
        if (data.categories?.create) {
          for (const c of data.categories.create) {
            categories.push({ id: nextId(), workspaceId: ws.id, ...c, createdAt: now });
          }
        }
        if (data.business?.create) {
          businesses.push({ id: nextId(), workspaceId: ws.id, ...data.business.create });
        }
        if (data.accounts?.create) {
          const a = data.accounts.create;
          accounts.push({
            id: nextId(),
            workspaceId: ws.id,
            ...a,
            openingBalance: Number(a.openingBalance ?? 0),
            currentBalance: Number(a.currentBalance ?? 0),
            isActive: true,
            createdAt: now,
          });
        }
        return {
          ...ws,
          ...(include?.accounts
            ? { accounts: accounts.filter((a) => a.workspaceId === ws.id) }
            : {}),
          ...(include?.business
            ? { business: businesses.find((b) => b.workspaceId === ws.id) ?? null }
            : {}),
        };
      },
    },

    workspaceMember: {
      findUnique: async ({ where, include }: any) => {
        const m = members.find(
          (row) =>
            row.workspaceId === where.workspaceId_userId.workspaceId &&
            row.userId === where.workspaceId_userId.userId
        );
        if (!m) return null;
        return {
          ...m,
          ...(include?.workspace
            ? { workspace: workspaces.find((w) => w.id === m.workspaceId) ?? null }
            : {}),
        };
      },
      findMany: async ({ where, include }: any) =>
        members
          .filter((m) => m.userId === where?.userId && m.status === 'ACTIVE')
          .map((m) => ({
            ...m,
            ...(include?.workspace
              ? { workspace: workspaces.find((w) => w.id === m.workspaceId) ?? null }
              : {}),
          })),
    },

    userSession: {
      findUnique: async ({ where, include }: any) => {
        const s = sessions.find((r) => r.tokenHash === where.tokenHash);
        if (!s) return null;
        const u = users.find((x) => x.id === s.userId);
        return {
          ...s,
          ...(include?.user
            ? {
                user: u
                  ? { ...u, profile: profiles.find((p) => p.userId === u.id) ?? null }
                  : null,
              }
            : {}),
        };
      },
      create: async ({ data }: any) => {
        const s = { id: nextId(), ...data, revokedAt: null, createdAt: new Date() };
        sessions.push(s);
        return { ...s };
      },
      update: async ({ where, data }: any) => {
        const s = sessions.find((r) => r.id === where.id);
        Object.assign(s, data);
        return { ...s };
      },
      updateMany: async () => ({ count: 0 }),
    },

    authToken: {
      create: async ({ data }: any) => {
        const t = { id: nextId(), ...data, consumedAt: null };
        authTokens.push(t);
        return t;
      },
    },

    auditLog: {
      create: async ({ data }: any) => {
        const row = { id: nextId(), ...data, createdAt: new Date() };
        auditLogs.push(row);
        return row;
      },
    },

    account: {
      findMany: async ({ where }: any) =>
        accounts
          .filter(
            (a) =>
              a.workspaceId === where.workspaceId &&
              (where.isActive === undefined || a.isActive === where.isActive)
          )
          .map((a) => ({ ...a })),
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
          isActive: data.isActive ?? true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        accounts.push(a);
        return { ...a };
      },
      update: async ({ where, data }: any) => {
        const a = accounts.find((r) => r.id === where.id);
        if (!a) throw new Error('Account not found');
        if (data.currentBalance?.increment !== undefined) {
          a.currentBalance = Number(
            (Number(a.currentBalance) + Number(data.currentBalance.increment)).toFixed(4)
          );
        } else if (data.currentBalance?.decrement !== undefined) {
          a.currentBalance = Number(
            (Number(a.currentBalance) - Number(data.currentBalance.decrement)).toFixed(4)
          );
        } else {
          Object.assign(a, data, { updatedAt: new Date() });
        }
        return { ...a };
      },
    },

    category: {
      findMany: async ({ where }: any) =>
        categories
          .filter(
            (c) =>
              c.workspaceId === where.workspaceId &&
              (where.kind === undefined || c.kind === where.kind)
          )
          .map((c) => ({ ...c })),
      findFirst: async ({ where }: any) => {
        const c = categories.find(
          (r) =>
            (where.id === undefined || r.id === where.id) &&
            (where.workspaceId === undefined || r.workspaceId === where.workspaceId) &&
            (where.name === undefined || r.name === where.name) &&
            (where.kind === undefined || r.kind === where.kind)
        );
        return c ? { ...c } : null;
      },
      create: async ({ data }: any) => {
        const c = { id: nextId(), ...data, createdAt: new Date() };
        categories.push(c);
        return { ...c };
      },
    },

    transaction: {
      findMany: async ({ where, include, take, skip }: any) => {
        let rows = transactions.filter((t) => matchTxWhere(t, where));
        rows.sort(
          (a, b) => new Date(b.transactionDate).getTime() - new Date(a.transactionDate).getTime()
        );
        if (typeof skip === 'number') rows = rows.slice(skip);
        if (typeof take === 'number') rows = rows.slice(0, take);
        return rows.map((t) => enrichTx(t, include));
      },
      count: async ({ where }: any) => transactions.filter((t) => matchTxWhere(t, where)).length,
      findFirst: async ({ where, include }: any) => {
        const t = transactions.find(
          (r) =>
            (where.id === undefined || r.id === where.id) &&
            (where.workspaceId === undefined || r.workspaceId === where.workspaceId)
        );
        return t ? enrichTx(t, include) : null;
      },
      create: async ({ data, include }: any) => {
        const t = {
          id: nextId(),
          ...data,
          amount: Number(data.amount),
          isInternalTransfer: Boolean(data.isInternalTransfer),
          status: data.status ?? 'CLEARED',
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        transactions.push(t);
        return enrichTx(t, include);
      },
      createMany: async ({ data }: any) => {
        const list = Array.isArray(data) ? data : [data];
        for (const item of list) {
          transactions.push({
            id: nextId(),
            ...item,
            amount: Number(item.amount),
            isInternalTransfer: Boolean(item.isInternalTransfer),
            status: item.status ?? 'CLEARED',
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        }
        return { count: list.length };
      },
      update: async ({ where, data, include }: any) => {
        const t = transactions.find((r) => r.id === where.id);
        if (!t) throw new Error('Transaction not found');
        Object.assign(t, data, {
          ...(data.amount !== undefined ? { amount: Number(data.amount) } : {}),
          updatedAt: new Date(),
        });
        return enrichTx(t, include);
      },
      updateMany: async ({ where, data }: any) => {
        const matched = transactions.filter((t) => {
          if (where?.id !== undefined && t.id !== where.id) return false;
          return matchTxWhere(t, where);
        });
        for (const t of matched) {
          Object.assign(t, data, { updatedAt: new Date() });
        }
        return { count: matched.length };
      },
      aggregate: async ({ where }: any) => {
        const rows = transactions.filter((t) => matchTxWhere(t, where));
        const sum = rows.reduce((s, r) => s + Number(r.amount), 0);
        return { _sum: { amount: sum } };
      },
    },

    transactionAttachment: {
      create: async ({ data }: any) => {
        const att = { id: nextId(), ...data, createdAt: new Date() };
        attachments.push(att);
        return { ...att };
      },
    },

    transfer: {
      create: async ({ data }: any) => {
        const row = { id: nextId(), ...data, createdAt: new Date() };
        transfers.push(row);
        return { ...row };
      },
    },

    budget: {
      findMany: async ({ where, include }: any) =>
        budgets
          .filter((b) => b.workspaceId === where.workspaceId)
          .map((b) => ({
            ...b,
            ...(include?.category
              ? { category: categories.find((c) => c.id === b.categoryId) ?? null }
              : {}),
          })),
      findFirst: async ({ where }: any) => {
        const b = budgets.find(
          (r) => r.id === where.id && r.workspaceId === where.workspaceId
        );
        return b ? { ...b } : null;
      },
      create: async ({ data, include }: any) => {
        const b = { id: nextId(), ...data, limitAmount: Number(data.limitAmount), createdAt: new Date() };
        budgets.push(b);
        return {
          ...b,
          ...(include?.category
            ? { category: categories.find((c) => c.id === b.categoryId) ?? null }
            : {}),
        };
      },
      update: async ({ where, data, include }: any) => {
        const b = budgets.find((r) => r.id === where.id);
        Object.assign(b, data, {
          ...(data.limitAmount !== undefined ? { limitAmount: Number(data.limitAmount) } : {}),
        });
        return {
          ...b,
          ...(include?.category
            ? { category: categories.find((c) => c.id === b.categoryId) ?? null }
            : {}),
        };
      },
      delete: async ({ where }: any) => {
        const idx = budgets.findIndex((r) => r.id === where.id);
        if (idx >= 0) budgets.splice(idx, 1);
        return { id: where.id };
      },
    },

    savingsGoal: {
      findMany: async ({ where }: any) =>
        goals
          .filter(
            (g) =>
              g.workspaceId === where.workspaceId &&
              (where.status?.not === undefined || g.status !== where.status.not)
          )
          .map((g) => ({ ...g })),
      findFirst: async ({ where }: any) => {
        const g = goals.find((r) => r.id === where.id && r.workspaceId === where.workspaceId);
        return g ? { ...g } : null;
      },
      create: async ({ data }: any) => {
        const g = {
          id: nextId(),
          ...data,
          targetAmount: Number(data.targetAmount),
          currentAmount: Number(data.currentAmount ?? 0),
          monthlyContribution: Number(data.monthlyContribution ?? 0),
          status: data.status ?? 'ACTIVE',
          createdAt: new Date(),
        };
        goals.push(g);
        return { ...g };
      },
      update: async ({ where, data }: any) => {
        const g = goals.find((r) => r.id === where.id);
        Object.assign(g, data, {
          ...(data.targetAmount !== undefined ? { targetAmount: Number(data.targetAmount) } : {}),
          ...(data.currentAmount !== undefined
            ? { currentAmount: Number(data.currentAmount) }
            : {}),
        });
        return { ...g };
      },
    },

    asset: {
      findMany: async ({ where }: any) =>
        assets.filter((a) => a.workspaceId === where.workspaceId).map((a) => ({ ...a })),
      findFirst: async ({ where }: any) => {
        const a = assets.find((r) => r.id === where.id && r.workspaceId === where.workspaceId);
        return a ? { ...a } : null;
      },
      create: async ({ data }: any) => {
        const a = { id: nextId(), ...data, currentValue: Number(data.currentValue), createdAt: new Date() };
        assets.push(a);
        return { ...a };
      },
      update: async ({ where, data }: any) => {
        const a = assets.find((r) => r.id === where.id);
        Object.assign(a, data, {
          ...(data.currentValue !== undefined ? { currentValue: Number(data.currentValue) } : {}),
        });
        return { ...a };
      },
      delete: async ({ where }: any) => {
        const idx = assets.findIndex((r) => r.id === where.id);
        if (idx >= 0) assets.splice(idx, 1);
        return { id: where.id };
      },
    },

    liability: {
      findMany: async ({ where }: any) =>
        liabilities.filter((l) => l.workspaceId === where.workspaceId).map((l) => ({ ...l })),
      findFirst: async ({ where }: any) => {
        const l = liabilities.find((r) => r.id === where.id && r.workspaceId === where.workspaceId);
        return l ? { ...l } : null;
      },
      create: async ({ data }: any) => {
        const l = {
          id: nextId(),
          ...data,
          principalAmount: Number(data.principalAmount),
          outstandingBalance: Number(data.outstandingBalance),
          createdAt: new Date(),
        };
        liabilities.push(l);
        return { ...l };
      },
      update: async ({ where, data }: any) => {
        const l = liabilities.find((r) => r.id === where.id);
        Object.assign(l, data, {
          ...(data.outstandingBalance !== undefined
            ? { outstandingBalance: Number(data.outstandingBalance) }
            : {}),
        });
        return { ...l };
      },
      delete: async ({ where }: any) => {
        const idx = liabilities.findIndex((r) => r.id === where.id);
        if (idx >= 0) liabilities.splice(idx, 1);
        return { id: where.id };
      },
    },

    bill: {
      findMany: async ({ where }: any) =>
        bills.filter((b) => b.workspaceId === where.workspaceId).map((b) => ({ ...b })),
      findFirst: async ({ where }: any) => {
        const b = bills.find((r) => r.id === where.id && r.workspaceId === where.workspaceId);
        return b ? { ...b } : null;
      },
      create: async ({ data }: any) => {
        const b = {
          id: nextId(),
          ...data,
          amount: Number(data.amount),
          status: data.status ?? 'UPCOMING',
          paidAt: null,
          createdAt: new Date(),
        };
        bills.push(b);
        return { ...b };
      },
      update: async ({ where, data }: any) => {
        const b = bills.find((r) => r.id === where.id);
        Object.assign(b, data, {
          ...(data.amount !== undefined ? { amount: Number(data.amount) } : {}),
        });
        return { ...b };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const b of bills) {
          if (b.id !== where.id || b.workspaceId !== where.workspaceId) continue;
          if (where.status?.notIn && where.status.notIn.includes(b.status)) continue;
          Object.assign(b, data);
          count++;
        }
        return { count };
      },
      delete: async ({ where }: any) => {
        const idx = bills.findIndex((r) => r.id === where.id);
        if (idx >= 0) bills.splice(idx, 1);
        return { id: where.id };
      },
    },

    payment: {
      findFirst: async ({ where }: any) => {
        const p = payments.find(
          (r) =>
            (where.workspaceId === undefined || r.workspaceId === where.workspaceId) &&
            (where.billId === undefined || r.billId === where.billId) &&
            (where.status === undefined || r.status === where.status)
        );
        return p ? { ...p } : null;
      },
      create: async ({ data }: any) => {
        const p = { id: nextId(), ...data, amount: Number(data.amount), createdAt: new Date() };
        payments.push(p);
        return { ...p };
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
  } = {}
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      'X-Requested-With': 'FinTrack-Test',
      ...(options.cookie
        ? { Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(options.cookie)}` }
        : {}),
      ...(options.workspaceId ? { 'X-Workspace-Id': options.workspaceId } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const body = (await res.json()) as any;
  return { status: res.status, setCookie: res.headers.get('set-cookie'), body };
}

test('End-to-end Personal Finance Management (Modules 1-7 + Dashboard Sync + Strict Isolation + Duplicate Bill Payment Guard)', async () => {
  resetRateLimitersForTesting();
  setPrismaClientForTesting(createPersonalFinancePrismaAdapter());

  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  try {
    // 1. Register user -> gets private Personal Finance workspace (starts completely empty)
    const reg = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Priya Sharma',
        email: 'priya@personal.test',
        password: 'PriyaPassword123',
      },
    });
    assert.equal(reg.status, 201);
    const cookie = extractCookieValue(reg.setCookie);
    const personalWsId = reg.body.data.defaultWorkspace.id as string;

    // Also create a Business workspace to verify /personal/dashboard STRICTLY rejects Business workspaces
    const biz = await apiJson(baseUrl, '/businesses', {
      method: 'POST',
      cookie,
      body: {
        legalName: 'Priya Studio Pvt Ltd',
        displayName: 'Priya Studio',
        industry: 'Design',
        openingCashBalance: 500000,
      },
    });
    assert.equal(biz.status, 201);
    const bizWsId = biz.body.data.id as string;

    const bizRejected = await apiJson(baseUrl, '/personal/dashboard', {
      cookie,
      workspaceId: bizWsId,
    });
    assert.equal(bizRejected.status, 403);
    assert.equal(bizRejected.body.error.code, 'PERSONAL_WORKSPACE_REQUIRED');

    // Fresh personal dashboard must return zeros — NO demo data!
    const emptyDash = await apiJson(baseUrl, '/personal/dashboard', {
      cookie,
      workspaceId: personalWsId,
    });
    assert.equal(emptyDash.status, 200);
    assert.equal(emptyDash.body.data.netWorth.netWorth, 0);
    assert.equal(emptyDash.body.data.cashflow.totalIncome, 0);
    assert.equal(emptyDash.body.data.recentTransactions.length, 0);

    // 2. MODULE 1: PERSONAL ACCOUNTS (Bank + Cash + Edit + Archive + History)
    const bankAccRes = await apiJson(baseUrl, '/accounts', {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: {
        name: 'HDFC Primary Bank',
        institution: 'HDFC Bank',
        accountType: 'CHECKING',
        maskedNumber: '4821',
        openingBalance: 100000,
        currencyCode: 'INR',
      },
    });
    assert.equal(bankAccRes.status, 201);
    const bankAccId = bankAccRes.body.data.id as string;

    const cashAccRes = await apiJson(baseUrl, '/accounts', {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: {
        name: 'Daily Cash Wallet',
        institution: 'Personal Cash',
        accountType: 'CASH',
        openingBalance: 15000,
        currencyCode: 'INR',
      },
    });
    assert.equal(cashAccRes.status, 201);
    const cashAccId = cashAccRes.body.data.id as string;

    const editBank = await apiJson(baseUrl, `/accounts/${bankAccId}`, {
      method: 'PATCH',
      cookie,
      workspaceId: personalWsId,
      body: { name: 'HDFC Salary Account' },
    });
    assert.equal(editBank.status, 200);
    assert.equal(editBank.body.data.name, 'HDFC Salary Account');

    // 3. MODULE 2 & 3: CATEGORIES, INCOME/EXPENSE, RECEIPT, EDIT (ATOMIC BALANCE RECALC), FILTERS, ARCHIVE
    const customCat = await apiJson(baseUrl, '/categories', {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: { name: 'Fitness & Wellness', kind: 'EXPENSE', colorHex: '#22D3EE' },
    });
    assert.equal(customCat.status, 201);
    const customCatId = customCat.body.data.id as string;

    // Add Income (+50,000 -> Bank becomes 150,000)
    const incTx = await apiJson(baseUrl, '/transactions', {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: {
        accountId: bankAccId,
        type: 'INCOME',
        amount: 50000,
        transactionDate: '2026-11-10T00:00:00.000Z',
        description: 'Monthly Salary Credit',
        counterparty: 'Acme Corp',
        notes: 'Nov salary',
      },
    });
    assert.equal(incTx.status, 201);

    // Add Expense (-4,000 on Bank -> Bank becomes 146,000)
    const expTx = await apiJson(baseUrl, '/transactions', {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: {
        accountId: bankAccId,
        categoryId: customCatId,
        type: 'EXPENSE',
        amount: 4000,
        transactionDate: '2026-11-12T00:00:00.000Z',
        description: 'Gym Annual Membership',
        counterparty: 'CultFit',
        notes: 'Receipt kept',
      },
    });
    assert.equal(expTx.status, 201);
    const expTxId = expTx.body.data.id as string;

    // Attach receipt
    const attRes = await apiJson(baseUrl, `/transactions/${expTxId}/attachments`, {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: {
        fileName: 'cultfit-receipt.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 84000,
        storageUrl: '/uploads/receipts/cultfit-receipt.pdf',
      },
    });
    assert.equal(attRes.status, 201);

    // Edit Expense: move from Bank (4,000) -> Cash Wallet (6,500)
    // Expected: Bank restored to 150,000; Cash Wallet reduced from 15,000 -> 8,500!
    const editedExp = await apiJson(baseUrl, `/transactions/${expTxId}`, {
      method: 'PATCH',
      cookie,
      workspaceId: personalWsId,
      body: { accountId: cashAccId, amount: 6500 },
    });
    assert.equal(editedExp.status, 200);

    const accAfterEdit = await apiJson(baseUrl, '/accounts', {
      cookie,
      workspaceId: personalWsId,
    });
    const bankAfterEdit = accAfterEdit.body.data.find((a: any) => a.id === bankAccId);
    const cashAfterEdit = accAfterEdit.body.data.find((a: any) => a.id === cashAccId);
    assert.equal(Number(bankAfterEdit.currentBalance), 150000);
    assert.equal(Number(cashAfterEdit.currentBalance), 8500);

    // Internal transfer Bank -> Cash (10,000): Bank=140,000, Cash=18,500, MUST NOT inflate income/expense
    const transferRes = await apiJson(baseUrl, '/transactions/transfers', {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: {
        fromAccountId: bankAccId,
        toAccountId: cashAccId,
        amount: 10000,
        transferDate: '2026-11-15T00:00:00.000Z',
        memo: 'ATM Withdrawal',
      },
    });
    assert.equal(transferRes.status, 201);

    // Filtered transaction query (minAmount + categoryId + date)
    const filteredTx = await apiJson(
      baseUrl,
      `/transactions?type=EXPENSE&categoryId=${customCatId}&minAmount=5000&from=2026-11-01&to=2026-11-30`,
      { cookie, workspaceId: personalWsId }
    );
    assert.equal(filteredTx.status, 200);
    assert.equal(filteredTx.body.data.length, 1);
    assert.equal(filteredTx.body.data[0].id, expTxId);

    // Account transaction history endpoint
    const cashHistory = await apiJson(baseUrl, `/accounts/${cashAccId}/transactions`, {
      cookie,
      workspaceId: personalWsId,
    });
    assert.equal(cashHistory.status, 200);
    assert.equal(cashHistory.body.data.account.id, cashAccId);
    assert.ok(cashHistory.body.data.transactions.length >= 2);

    // 4. MODULE 4: BUDGET MANAGEMENT + OVERSPENDING ALERT
    const budgetRes = await apiJson(baseUrl, '/budgets', {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: {
        categoryId: customCatId,
        name: 'Nov Fitness Budget',
        periodStart: '2026-11-01T00:00:00.000Z',
        periodEnd: '2026-11-30T23:59:59.000Z',
        limitAmount: 5000,
        alertThresholdPct: 80,
      },
    });
    assert.equal(budgetRes.status, 201);
    const budgetId = budgetRes.body.data.id as string;

    // 6,500 spent vs 5,000 limit => isOverspent = true!
    const budgetsList = await apiJson(baseUrl, '/budgets', {
      cookie,
      workspaceId: personalWsId,
    });
    assert.equal(budgetsList.status, 200);
    assert.equal(budgetsList.body.data[0].isOverspent, true);
    assert.equal(budgetsList.body.data[0].spentAmount, 6500);

    // Edit budget limit to 10,000 => overspending clears
    const editBudget = await apiJson(baseUrl, `/budgets/${budgetId}`, {
      method: 'PATCH',
      cookie,
      workspaceId: personalWsId,
      body: { limitAmount: 10000 },
    });
    assert.equal(editBudget.status, 200);
    assert.equal(Number(editBudget.body.data.limitAmount), 10000);

    // 5. MODULE 5: SAVINGS GOALS (Create, Contribute from Bank, Complete, Archive)
    const goalRes = await apiJson(baseUrl, '/goals', {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: {
        title: 'Emergency Corpus',
        category: 'emergency',
        targetAmount: 50000,
        currentAmount: 10000,
        monthlyContribution: 5000,
        targetDate: '2027-06-30T00:00:00.000Z',
      },
    });
    assert.equal(goalRes.status, 201);
    const goalId = goalRes.body.data.id as string;

    const contribRes = await apiJson(baseUrl, `/goals/${goalId}/contribute`, {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: { amount: 10000, fromAccountId: bankAccId },
    });
    assert.equal(contribRes.status, 200);
    assert.equal(Number(contribRes.body.data.currentAmount), 20000);

    const archiveGoal = await apiJson(baseUrl, `/goals/${goalId}/archive`, {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
    });
    assert.equal(archiveGoal.status, 200);
    assert.equal(archiveGoal.body.data.status, 'ARCHIVED');

    // Contributing to archived goal must fail cleanly (400)
    const contribArchived = await apiJson(baseUrl, `/goals/${goalId}/contribute`, {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: { amount: 1000 },
    });
    assert.equal(contribArchived.status, 400);

    // 6. MODULE 6: ASSETS, LIABILITIES & NET WORTH
    const assetRes = await apiJson(baseUrl, '/assets', {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: {
        name: 'Nifty 50 Index Fund',
        assetType: 'INVESTMENT',
        currentValue: 200000,
        valuationDate: '2026-11-20T00:00:00.000Z',
        liquidity: 'High',
      },
    });
    assert.equal(assetRes.status, 201);
    const assetId = assetRes.body.data.id as string;

    await apiJson(baseUrl, `/assets/${assetId}`, {
      method: 'PATCH',
      cookie,
      workspaceId: personalWsId,
      body: { currentValue: 225000 },
    });

    const liabRes = await apiJson(baseUrl, '/liabilities', {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: {
        name: 'Car Loan',
        liabilityType: 'LOAN',
        principalAmount: 150000,
        outstandingBalance: 100000,
        interestRate: 9.2,
      },
    });
    assert.equal(liabRes.status, 201);
    const liabId = liabRes.body.data.id as string;

    await apiJson(baseUrl, `/liabilities/${liabId}`, {
      method: 'PATCH',
      cookie,
      workspaceId: personalWsId,
      body: { outstandingBalance: 75000 },
    });

    // 7. MODULE 7: BILLS & DUPLICATE-SAFE PAYMENT
    const billRes = await apiJson(baseUrl, '/bills', {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: {
        title: 'Broadband Internet',
        providerName: 'ACT Fibernet',
        amount: 1500,
        dueDate: '2026-11-30T00:00:00.000Z',
        recurrence: 'MONTHLY',
      },
    });
    assert.equal(billRes.status, 201);
    const billId = billRes.body.data.id as string;

    const pay1 = await apiJson(baseUrl, `/bills/${billId}/pay`, {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: { accountId: bankAccId, paymentMethod: 'UPI' },
    });
    assert.equal(pay1.status, 200);
    assert.equal(pay1.body.data.bill.status, 'PAID');

    // Duplicate bill payment MUST be rejected with 409 DUPLICATE_PAYMENT!
    const payDuplicate = await apiJson(baseUrl, `/bills/${billId}/pay`, {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
      body: { accountId: bankAccId, paymentMethod: 'UPI' },
    });
    assert.equal(payDuplicate.status, 409);
    assert.equal(payDuplicate.body.error.code, 'DUPLICATE_PAYMENT');

    // 8. LIVE PERSONAL DASHBOARD VERIFICATION
    // Bank balance: 100,000 + 50,000 (salary) - 10,000 (transfer) - 10,000 (goal) - 1,500 (bill) = 128,500
    // Cash balance: 15,000 - 6,500 (gym) + 10,000 (transfer) = 18,500
    // Assets: 225,000 -> Total Assets = 128,500 + 18,500 + 225,000 = 372,000
    // Liabilities: 75,000 -> Net Worth = 297,000
    // Total Income = 50,000 (excludes transfer), Total Expenses = 6,500 + 1,500 = 8,000 (excludes transfer & goal debit)
    const dash = await apiJson(baseUrl, '/personal/dashboard', {
      cookie,
      workspaceId: personalWsId,
    });
    assert.equal(dash.status, 200);
    assert.equal(dash.body.data.netWorth.bankBalance, 128500);
    assert.equal(dash.body.data.netWorth.cashBalance, 18500);
    assert.equal(dash.body.data.netWorth.totalAssets, 372000);
    assert.equal(dash.body.data.netWorth.totalLiabilities, 75000);
    assert.equal(dash.body.data.netWorth.netWorth, 297000);
    assert.equal(dash.body.data.cashflow.totalIncome, 50000);
    assert.equal(dash.body.data.cashflow.totalExpenses, 8000);

    // Archive gym expense -> Cash Wallet restored by +6,500 (18,500 -> 25,000), Total Expenses drops to 1,500!
    const archiveExp = await apiJson(baseUrl, `/transactions/${expTxId}/archive`, {
      method: 'POST',
      cookie,
      workspaceId: personalWsId,
    });
    assert.equal(archiveExp.status, 200);

    const dashAfterArchive = await apiJson(baseUrl, '/personal/dashboard', {
      cookie,
      workspaceId: personalWsId,
    });
    assert.equal(dashAfterArchive.status, 200);
    assert.equal(dashAfterArchive.body.data.netWorth.cashBalance, 25000);
    assert.equal(dashAfterArchive.body.data.cashflow.totalExpenses, 1500);
  } finally {
    setPrismaClientForTesting(null);
    resetRateLimitersForTesting();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
