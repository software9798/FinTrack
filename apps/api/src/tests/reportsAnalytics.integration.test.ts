import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import ExcelJS from 'exceljs';
import { setPrismaClientForTesting } from '../config/database';
import { resetRateLimitersForTesting } from '../middleware/rateLimitMiddleware';
import { createApiApp } from '../server';
import {
  BUSINESS_REPORT_TYPE_VALUES,
  PERSONAL_REPORT_TYPE_VALUES,
} from '../validators/apiValidators';

function createReportsPrismaAdapter(): PrismaClient {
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
  const transfers: any[] = [];
  const goals: any[] = [];
  const assets: any[] = [];
  const liabilities: any[] = [];
  const customers: any[] = [];
  const vendors: any[] = [];
  const products: any[] = [];
  const invoices: any[] = [];
  const invoiceItems: any[] = [];
  const payments: any[] = [];
  const bills: any[] = [];
  const budgets: any[] = [];
  const sessions: any[] = [];
  const authTokens: any[] = [];
  const auditLogs: any[] = [];

  const matchesDate = (dt: Date | null | undefined, filter: any) => {
    if (!filter) return true;
    if (!dt) return false;
    if (filter.gte && dt < filter.gte) return false;
    if (filter.lte && dt > filter.lte) return false;
    return true;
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
        const m = members.find(
          (x) =>
            x.workspaceId === where.workspaceId_userId.workspaceId &&
            x.userId === where.workspaceId_userId.userId
        );
        if (!m) return null;
        return {
          ...m,
          ...(include?.workspace
            ? {
                workspace: {
                  ...workspaces.find((w) => w.id === m.workspaceId),
                  business: businesses.find((b) => b.workspaceId === m.workspaceId) ?? null,
                },
              }
            : {}),
        };
      },
      findMany: async ({ where, include }: any) =>
        members
          .filter(
            (m) =>
              (where.userId === undefined || m.userId === where.userId) &&
              (where.workspaceId === undefined || m.workspaceId === where.workspaceId) &&
              (where.status === undefined || m.status === where.status)
          )
          .map((m) => ({
            ...m,
            ...(include?.workspace
              ? {
                  workspace: {
                    ...workspaces.find((w) => w.id === m.workspaceId),
                    business: businesses.find((b) => b.workspaceId === m.workspaceId) ?? null,
                  },
                }
              : {}),
          })),
      upsert: async ({ where, create, update }: any) => {
        const existing = members.find(
          (m) =>
            m.workspaceId === where.workspaceId_userId.workspaceId &&
            m.userId === where.workspaceId_userId.userId
        );
        if (existing) {
          Object.assign(existing, update);
          return { ...existing };
        }
        const m = { id: nextId(), ...create, joinedAt: new Date(), updatedAt: new Date() };
        members.push(m);
        return { ...m };
      },
    },

    workspaceInvitation: {
      create: async ({ data }: any) => {
        const inv = { id: nextId(), ...data, status: 'PENDING', createdAt: new Date() };
        invitations.push(inv);
        return { ...inv };
      },
      findUnique: async ({ where, include }: any) => {
        const inv = invitations.find((i) => i.tokenHash === where.tokenHash);
        if (!inv) return null;
        return {
          ...inv,
          ...(include?.workspace
            ? { workspace: workspaces.find((w) => w.id === inv.workspaceId) ?? null }
            : {}),
        };
      },
      update: async ({ where, data }: any) => {
        const inv = invitations.find((i) => i.id === where.id);
        Object.assign(inv, data);
        return { ...inv };
      },
    },

    business: {
      findUnique: async ({ where }: any) => {
        const b = businesses.find((x) =>
          where.workspaceId !== undefined ? x.workspaceId === where.workspaceId : x.id === where.id
        );
        return b ? { ...b } : null;
      },
      create: async ({ data }: any) => {
        const b = { id: nextId(), ...data, createdAt: new Date(), updatedAt: new Date() };
        businesses.push(b);
        return { ...b };
      },
    },

    account: {
      findMany: async ({ where }: any) =>
        accounts.filter(
          (a) =>
            a.workspaceId === where.workspaceId &&
            (where.isActive === undefined || a.isActive === where.isActive)
        ),
      findFirst: async ({ where }: any) =>
        accounts.find(
          (a) =>
            a.workspaceId === where.workspaceId && (where.id === undefined || a.id === where.id)
        ) ?? null,
      create: async ({ data }: any) => {
        const a = {
          id: nextId(),
          isActive: true,
          openingBalance: data.openingBalance ?? 0,
          currentBalance: data.currentBalance ?? data.openingBalance ?? 0,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        accounts.push(a);
        return { ...a };
      },
      update: async ({ where, data }: any) => {
        const a = accounts.find((x) => x.id === where.id);
        if (data.currentBalance?.increment !== undefined) {
          a.currentBalance = Number(a.currentBalance) + Number(data.currentBalance.increment);
        } else if (data.currentBalance?.decrement !== undefined) {
          a.currentBalance = Number(a.currentBalance) - Number(data.currentBalance.decrement);
        } else {
          Object.assign(a, data);
        }
        return { ...a };
      },
    },

    category: {
      findMany: async ({ where }: any) =>
        categories.filter((c) => c.workspaceId === where.workspaceId),
      findFirst: async ({ where }: any) =>
        categories.find(
          (c) =>
            c.workspaceId === where.workspaceId &&
            (where.id === undefined || c.id === where.id) &&
            (where.name === undefined || c.name === where.name)
        ) ?? null,
      create: async ({ data }: any) => {
        const c = { id: nextId(), ...data, createdAt: new Date(), updatedAt: new Date() };
        categories.push(c);
        return { ...c };
      },
      createMany: async ({ data }: any) => {
        for (const item of data) {
          categories.push({ id: nextId(), ...item, createdAt: new Date(), updatedAt: new Date() });
        }
        return { count: data.length };
      },
    },

    transaction: {
      findMany: async ({ where, include }: any) =>
        transactions
          .filter(
            (t) =>
              t.workspaceId === where.workspaceId &&
              matchesDate(t.transactionDate, where.transactionDate)
          )
          .map((t) => ({
            ...t,
            ...(include?.category
              ? { category: categories.find((c) => c.id === t.categoryId) ?? null }
              : {}),
            ...(include?.account
              ? { account: accounts.find((a) => a.id === t.accountId) ?? null }
              : {}),
          })),
      create: async ({ data }: any) => {
        const t = {
          id: nextId(),
          status: 'CLEARED',
          isInternalTransfer: false,
          ...data,
          transactionDate:
            data.transactionDate instanceof Date
              ? data.transactionDate
              : new Date(data.transactionDate),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        transactions.push(t);
        return { ...t };
      },
    },

    transfer: {
      create: async ({ data }: any) => {
        const tr = { id: nextId(), ...data, createdAt: new Date(), updatedAt: new Date() };
        transfers.push(tr);
        return { ...tr };
      },
    },

    savingsGoal: {
      findMany: async ({ where }: any) => goals.filter((g) => g.workspaceId === where.workspaceId),
      create: async ({ data }: any) => {
        const g = { id: nextId(), status: 'ACTIVE', ...data, createdAt: new Date(), updatedAt: new Date() };
        goals.push(g);
        return { ...g };
      },
    },

    asset: {
      findMany: async ({ where }: any) => assets.filter((a) => a.workspaceId === where.workspaceId),
      create: async ({ data }: any) => {
        const a = { id: nextId(), liquidity: 'Medium', ...data, createdAt: new Date(), updatedAt: new Date() };
        assets.push(a);
        return { ...a };
      },
    },

    liability: {
      findMany: async ({ where }: any) =>
        liabilities.filter((l) => l.workspaceId === where.workspaceId),
      create: async ({ data }: any) => {
        const l = { id: nextId(), ...data, createdAt: new Date(), updatedAt: new Date() };
        liabilities.push(l);
        return { ...l };
      },
    },

    customer: {
      findFirst: async ({ where }: any) =>
        customers.find(
          (c) =>
            c.workspaceId === where.workspaceId && (where.id === undefined || c.id === where.id)
        ) ?? null,
      create: async ({ data }: any) => {
        const c = { id: nextId(), isActive: true, ...data, createdAt: new Date(), updatedAt: new Date() };
        customers.push(c);
        return { ...c };
      },
    },

    vendor: {
      findFirst: async ({ where }: any) =>
        vendors.find(
          (v) =>
            v.workspaceId === where.workspaceId && (where.id === undefined || v.id === where.id)
        ) ?? null,
      create: async ({ data }: any) => {
        const v = { id: nextId(), isActive: true, ...data, createdAt: new Date(), updatedAt: new Date() };
        vendors.push(v);
        return { ...v };
      },
    },

    product: {
      findMany: async ({ where }: any) =>
        products.filter((p) => p.workspaceId === where.workspaceId),
    },

    invoice: {
      findMany: async ({ where, include }: any) =>
        invoices
          .filter((i) => i.workspaceId === where.workspaceId)
          .map((i) => ({
            ...i,
            ...(include?.customer
              ? { customer: customers.find((c) => c.id === i.customerId) ?? null }
              : {}),
            ...(include?.payments ? { payments: payments.filter((p) => p.invoiceId === i.id) } : {}),
          })),
      findFirst: async ({ where, include }: any) => {
        const inv = invoices.find(
          (i) =>
            i.workspaceId === where.workspaceId &&
            (where.id === undefined || i.id === where.id) &&
            (where.invoiceNumber === undefined || i.invoiceNumber === where.invoiceNumber)
        );
        if (!inv) return null;
        return {
          ...inv,
          ...(include?.customer
            ? { customer: customers.find((c) => c.id === inv.customerId) ?? null }
            : {}),
        };
      },
      create: async ({ data }: any) => {
        const inv = {
          id: nextId(),
          amountPaid: 0,
          ...data,
          issueDate: data.issueDate instanceof Date ? data.issueDate : new Date(data.issueDate),
          dueDate: data.dueDate instanceof Date ? data.dueDate : new Date(data.dueDate),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        if (data.items?.create) {
          for (const it of data.items.create) {
            invoiceItems.push({ id: nextId(), invoiceId: inv.id, ...it });
          }
        }
        delete inv.items;
        invoices.push(inv);
        return { ...inv, items: invoiceItems.filter((x) => x.invoiceId === inv.id) };
      },
      update: async ({ where, data }: any) => {
        const inv = invoices.find((x) => x.id === where.id);
        Object.assign(inv, data);
        return { ...inv };
      },
    },

    payment: {
      findMany: async ({ where, include }: any) =>
        payments
          .filter(
            (p) =>
              p.workspaceId === where.workspaceId && matchesDate(p.paymentDate, where.paymentDate)
          )
          .map((p) => ({
            ...p,
            ...(include?.account
              ? { account: accounts.find((a) => a.id === p.accountId) ?? null }
              : {}),
            ...(include?.invoice
              ? { invoice: invoices.find((i) => i.id === p.invoiceId) ?? null }
              : {}),
            ...(include?.bill ? { bill: bills.find((b) => b.id === p.billId) ?? null } : {}),
          })),
      create: async ({ data }: any) => {
        const p = {
          id: nextId(),
          status: 'COMPLETED',
          ...data,
          paymentDate:
            data.paymentDate instanceof Date ? data.paymentDate : new Date(data.paymentDate),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        payments.push(p);
        return { ...p };
      },
    },

    bill: {
      findMany: async ({ where, include }: any) =>
        bills
          .filter((b) => b.workspaceId === where.workspaceId)
          .map((b) => ({
            ...b,
            ...(include?.vendor ? { vendor: vendors.find((v) => v.id === b.vendorId) ?? null } : {}),
          })),
      findFirst: async ({ where }: any) =>
        bills.find(
          (b) => b.workspaceId === where.workspaceId && (where.id === undefined || b.id === where.id)
        ) ?? null,
      create: async ({ data }: any) => {
        const b = {
          id: nextId(),
          status: 'UPCOMING',
          entryType: 'VENDOR_BILL',
          ...data,
          dueDate: data.dueDate instanceof Date ? data.dueDate : new Date(data.dueDate),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        bills.push(b);
        return { ...b };
      },
      update: async ({ where, data }: any) => {
        const b = bills.find((x) => x.id === where.id);
        Object.assign(b, data);
        return { ...b };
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
      create: async ({ data }: any) => {
        const b = { id: nextId(), ...data, createdAt: new Date(), updatedAt: new Date() };
        budgets.push(b);
        return { ...b };
      },
    },

    userSession: {
      create: async ({ data }: any) => {
        const s = { id: nextId(), ...data, revokedAt: null, createdAt: new Date() };
        sessions.push(s);
        return { ...s };
      },
      findUnique: async ({ where, include }: any) => {
        const s = sessions.find((x) => x.tokenHash === where.tokenHash);
        if (!s) return null;
        const u = users.find((x) => x.id === s.userId);
        return {
          ...s,
          ...(include?.user
            ? {
                user: {
                  ...u,
                  profile: profiles.find((p) => p.userId === u.id) ?? null,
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
        const t = { id: nextId(), ...data, consumedAt: null, createdAt: new Date() };
        authTokens.push(t);
        return { ...t };
      },
    },

    auditLog: {
      create: async ({ data }: any) => {
        const a = { id: nextId(), ...data, createdAt: new Date() };
        auditLogs.push(a);
        return { ...a };
      },
    },
  };

  return db as PrismaClient;
}

async function rawRequest(
  baseUrl: string,
  method: string,
  path: string,
  options?: { body?: unknown; cookie?: string; workspaceId?: string }
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  buffer: Buffer;
  json?: any;
  setCookie?: string;
}> {
  const payload = options?.body !== undefined ? JSON.stringify(options.body) : undefined;
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
          ...(options?.cookie ? { Cookie: options.cookie } : {}),
          ...(options?.workspaceId ? { 'X-Workspace-Id': options.workspaceId } : {}),
          'X-Requested-With': 'FinTrack-Test',
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          const buffer = Buffer.concat(chunks);
          let json: any;
          if (String(res.headers['content-type'] || '').includes('application/json')) {
            try {
              json = JSON.parse(buffer.toString('utf8'));
            } catch {
              json = undefined;
            }
          }
          const rawCookies = res.headers['set-cookie'];
          const setCookie = Array.isArray(rawCookies)
            ? rawCookies[0]?.split(';')[0]
            : undefined;
          resolve({ status: res.statusCode ?? 0, headers: res.headers, buffer, json, setCookie });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('Analytics & Financial Reporting API: all 8 Personal + 10 Business reports, strict isolation, reconciliation & branded PDF/ExcelJS/CSV exports', async () => {
  resetRateLimitersForTesting();
  const prisma = createReportsPrismaAdapter();
  setPrismaClientForTesting(prisma);

  const app = createApiApp();
  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const todayIso = new Date().toISOString().slice(0, 10);

    // 1. Register Owner (auto-creates Personal workspace)
    const regOwner = await rawRequest(baseUrl, 'POST', '/api/v1/auth/register', {
      body: {
        fullName: 'Owner Sharma',
        email: 'owner.reports@fintrack.test',
        password: 'Password123!',
      },
    });
    assert.equal(regOwner.status, 201);
    const ownerCookie = regOwner.setCookie!;
    assert.ok(ownerCookie, 'Session cookie must be issued on registration');
    const personalWsId = String(regOwner.json.data.workspaces[0].id);

    // 2. Seed Personal Workspace data
    const pAcc = await rawRequest(baseUrl, 'POST', '/api/v1/accounts', {
      cookie: ownerCookie,
      workspaceId: personalWsId,
      body: {
        name: 'Personal HDFC',
        institution: 'HDFC',
        accountType: 'CHECKING',
        currencyCode: 'INR',
        openingBalance: 100000,
      },
    });
    assert.equal(pAcc.status, 201);
    const pAccId = String(pAcc.json.data.id);

    await rawRequest(baseUrl, 'POST', '/api/v1/transactions', {
      cookie: ownerCookie,
      workspaceId: personalWsId,
      body: {
        accountId: pAccId,
        type: 'INCOME',
        amount: 90000,
        transactionDate: todayIso,
        description: 'Monthly Personal Salary',
        counterparty: 'Tech Employer',
      },
    });
    await rawRequest(baseUrl, 'POST', '/api/v1/transactions', {
      cookie: ownerCookie,
      workspaceId: personalWsId,
      body: {
        accountId: pAccId,
        type: 'EXPENSE',
        amount: 20000,
        transactionDate: todayIso,
        description: 'Personal Groceries',
        counterparty: 'Organic Mart',
      },
    });
    await rawRequest(baseUrl, 'POST', '/api/v1/goals', {
      cookie: ownerCookie,
      workspaceId: personalWsId,
      body: {
        title: 'Emergency Corpus',
        category: 'emergency',
        targetAmount: 300000,
        currentAmount: 150000,
        monthlyContribution: 15000,
        targetDate: '2027-01-01',
      },
    });
    await rawRequest(baseUrl, 'POST', '/api/v1/assets', {
      cookie: ownerCookie,
      workspaceId: personalWsId,
      body: {
        name: 'Sovereign Gold Bonds',
        assetType: 'INVESTMENT',
        currentValue: 120000,
        valuationDate: todayIso,
      },
    });
    await rawRequest(baseUrl, 'POST', '/api/v1/liabilities', {
      cookie: ownerCookie,
      workspaceId: personalWsId,
      body: {
        name: 'Personal Loan',
        liabilityType: 'LOAN',
        principalAmount: 100000,
        outstandingBalance: 40000,
      },
    });

    // 3. Create Company A & Company B
    const compA = await rawRequest(baseUrl, 'POST', '/api/v1/businesses', {
      cookie: ownerCookie,
      body: {
        legalName: 'Alpha Systems Pvt Ltd',
        displayName: 'Alpha Systems',
        businessType: 'Private Limited',
        industry: 'SaaS',
        taxId: '29AAACA5555K1Z5',
        baseCurrency: 'INR',
      },
    });
    assert.equal(compA.status, 201);
    const compAWsId = String(compA.json.data.id);

    const compB = await rawRequest(baseUrl, 'POST', '/api/v1/businesses', {
      cookie: ownerCookie,
      body: {
        legalName: 'Beta Ventures LLP',
        displayName: 'Beta Ventures',
        businessType: 'LLP',
        industry: 'Consulting',
        baseCurrency: 'USD',
      },
    });
    assert.equal(compB.status, 201);
    const compBWsId = String(compB.json.data.id);

    // Seed Company A accounts, revenue, expense, customer, invoice, partial payment, vendor bill, budget
    const aAcc = await rawRequest(baseUrl, 'POST', '/api/v1/accounts', {
      cookie: ownerCookie,
      workspaceId: compAWsId,
      body: {
        name: 'Alpha Operating Current',
        institution: 'ICICI Corporate',
        accountType: 'CHECKING',
        currencyCode: 'INR',
        openingBalance: 500000,
      },
    });
    assert.equal(aAcc.status, 201);
    const aAccId = String(aAcc.json.data.id);

    await rawRequest(baseUrl, 'POST', '/api/v1/transactions', {
      cookie: ownerCookie,
      workspaceId: compAWsId,
      body: {
        accountId: aAccId,
        type: 'EXPENSE',
        amount: 80000,
        transactionDate: todayIso,
        description: 'Cloud Infrastructure',
        counterparty: 'AWS India',
      },
    });

    const cust = await rawRequest(baseUrl, 'POST', '/api/v1/customers', {
      cookie: ownerCookie,
      workspaceId: compAWsId,
      body: { name: 'Apex Buyer', companyName: 'Apex Retail', taxId: '27AAACA8888K1Z1' },
    });
    assert.equal(cust.status, 201);

    const inv = await rawRequest(baseUrl, 'POST', '/api/v1/invoices', {
      cookie: ownerCookie,
      workspaceId: compAWsId,
      body: {
        customerId: String(cust.json.data.id),
        invoiceNumber: 'INV-A-001',
        issueDate: todayIso,
        dueDate: todayIso,
        items: [{ description: 'Annual Platform License', quantity: 1, unitPrice: 200000, taxRatePct: 18 }],
      },
    });
    assert.equal(inv.status, 201);

    // Record partial payment (136000 of 236000 -> leaves 100000 balance due + creates 136000 INCOME tx)
    const pay = await rawRequest(baseUrl, 'POST', '/api/v1/payments', {
      cookie: ownerCookie,
      workspaceId: compAWsId,
      body: {
        invoiceId: String(inv.json.data.id),
        accountId: aAccId,
        direction: 'INBOUND',
        paymentMethod: 'BANK_TRANSFER',
        amount: 136000,
        paymentDate: todayIso,
      },
    });
    assert.equal(pay.status, 201);

    await rawRequest(baseUrl, 'POST', '/api/v1/bills', {
      cookie: ownerCookie,
      workspaceId: compAWsId,
      body: {
        title: 'Office Lease',
        providerName: 'WeWork India',
        amount: 35000,
        dueDate: todayIso,
        entryType: 'VENDOR_BILL',
      },
    });

    await rawRequest(baseUrl, 'POST', '/api/v1/budgets', {
      cookie: ownerCookie,
      workspaceId: compAWsId,
      body: {
        name: 'Cloud Ops Budget',
        scope: 'OPERATING',
        scopeLabel: 'Infra',
        limitAmount: 100000,
        periodStart: todayIso,
        periodEnd: todayIso,
      },
    });

    // 4. Verify ALL 8 Personal Reports & Personal Analytics (strictly Personal, ZERO Business revenue)
    for (const reportType of PERSONAL_REPORT_TYPE_VALUES) {
      const res = await rawRequest(
        baseUrl,
        'GET',
        `/api/v1/reports/personal/${reportType}?preset=this_year`,
        { cookie: ownerCookie, workspaceId: personalWsId }
      );
      assert.equal(res.status, 200, `Personal report ${reportType} should return 200`);
      assert.equal(res.json.data.scope, 'personal');
      assert.equal(res.json.data.reconciliation.reconciled, true);
    }

    const personalInc = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/personal/monthly_income?preset=this_month',
      { cookie: ownerCookie, workspaceId: personalWsId }
    );
    // Must be exactly 90000 (Company A's 136000 invoice payment MUST NOT leak!)
    assert.equal(personalInc.json.data.kpis[0].value, 90000);

    const personalAnalytics = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/personal/analytics?preset=this_month',
      { cookie: ownerCookie, workspaceId: personalWsId }
    );
    assert.equal(personalAnalytics.status, 200);
    assert.equal(personalAnalytics.json.data.monthlyGrowth.currentInflow, 90000);
    assert.equal(personalAnalytics.json.data.monthlyGrowth.currentOutflow, 20000);

    // Cross-scope block: Personal report requested with Company A workspace MUST be 403
    const crossPersonal = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/personal/monthly_income?preset=this_month',
      { cookie: ownerCookie, workspaceId: compAWsId }
    );
    assert.equal(crossPersonal.status, 403);

    // 5. Verify ALL 10 Business Reports & Business Analytics for Company A (ZERO Personal income)
    for (const reportType of BUSINESS_REPORT_TYPE_VALUES) {
      const res = await rawRequest(
        baseUrl,
        'GET',
        `/api/v1/reports/business/${reportType}?preset=this_year`,
        { cookie: ownerCookie, workspaceId: compAWsId }
      );
      assert.equal(res.status, 200, `Business report ${reportType} should return 200`);
      assert.equal(res.json.data.scope, 'business');
      assert.equal(res.json.data.reconciliation.reconciled, true);
    }

    const compAPnl = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/business/profit_loss?preset=this_month',
      { cookie: ownerCookie, workspaceId: compAWsId }
    );
    // Revenue = 136000 (from recorded invoice payment; Personal 90000 MUST NOT leak); Expenses = 80000; Profit = 56000
    assert.equal(compAPnl.json.data.kpis[0].value, 136000);
    assert.equal(compAPnl.json.data.kpis[1].value, 80000);
    assert.equal(compAPnl.json.data.kpis[2].value, 56000);

    const compAAr = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/business/accounts_receivable?preset=this_month',
      { cookie: ownerCookie, workspaceId: compAWsId }
    );
    assert.equal(compAAr.json.data.kpis[0].value, 100000);

    const compAGst = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/business/gst_summary?preset=this_month',
      { cookie: ownerCookie, workspaceId: compAWsId }
    );
    // 18% GST on 200000 = 36000
    assert.equal(compAGst.json.data.kpis[1].value, 36000);

    // Company B isolation check: Company B sees 0 revenue, 0 receivables, 0 GST from Company A
    const compBRev = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/business/business_revenue?preset=this_year',
      { cookie: ownerCookie, workspaceId: compBWsId }
    );
    assert.equal(compBRev.status, 200);
    assert.equal(compBRev.json.data.kpis[0].value, 0);
    assert.equal(compBRev.json.data.currency, 'USD');

    // Cross-scope block: Business report with Personal workspace MUST be 403
    const crossBiz = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/business/profit_loss?preset=this_month',
      { cookie: ownerCookie, workspaceId: personalWsId }
    );
    assert.equal(crossBiz.status, 403);

    // 6. Verify Branded Live Exports: PDF, ExcelJS (.xlsx), CSV + cross-scope 403
    const pdfExp = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/export?scope=business&reportType=profit_loss&format=pdf&preset=this_month',
      { cookie: ownerCookie, workspaceId: compAWsId }
    );
    assert.equal(pdfExp.status, 200);
    assert.equal(pdfExp.headers['content-type'], 'application/pdf');
    assert.equal(pdfExp.buffer.subarray(0, 5).toString('utf8'), '%PDF-');

    const xlsxExp = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/export?scope=business&reportType=gst_summary&format=xlsx&preset=this_month',
      { cookie: ownerCookie, workspaceId: compAWsId }
    );
    assert.equal(xlsxExp.status, 200);
    assert.ok(String(xlsxExp.headers['content-type']).includes('spreadsheetml.sheet'));
    assert.equal(xlsxExp.buffer.subarray(0, 2).toString('utf8'), 'PK');
    const parsedWb = new ExcelJS.Workbook();
    await parsedWb.xlsx.load(xlsxExp.buffer as unknown as ArrayBuffer);
    assert.ok(parsedWb.getWorksheet('Executive Summary'));
    assert.ok(parsedWb.getWorksheet('Report Ledger'));

    const csvExp = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/export?scope=personal&reportType=monthly_income&format=csv&preset=this_month',
      { cookie: ownerCookie, workspaceId: personalWsId }
    );
    assert.equal(csvExp.status, 200);
    assert.ok(String(csvExp.headers['content-type']).includes('text/csv'));
    assert.ok(csvExp.buffer.toString('utf8').includes('Monthly Personal Salary'));

    // Cross-scope export MUST return 403
    const illegalExport = await rawRequest(
      baseUrl,
      'GET',
      '/api/v1/reports/export?scope=business&reportType=profit_loss&format=pdf&preset=this_month',
      { cookie: ownerCookie, workspaceId: personalWsId }
    );
    assert.equal(illegalExport.status, 403);

    // Render-export endpoint returns valid ExcelJS workbook
    const renderRes = await rawRequest(baseUrl, 'POST', '/api/v1/reports/render-export', {
      body: { format: 'xlsx', document: compAPnl.json.data },
    });
    assert.equal(renderRes.status, 200);
    assert.equal(renderRes.buffer.subarray(0, 2).toString('utf8'), 'PK');
  } finally {
    server.close();
    setPrismaClientForTesting(null);
  }
});
