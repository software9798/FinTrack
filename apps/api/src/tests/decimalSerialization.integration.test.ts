import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { Prisma, type PrismaClient } from '@prisma/client';
import { setPrismaClientForTesting } from '../config/database';
import { resetRateLimitersForTesting } from '../middleware/rateLimitMiddleware';
import { createApiApp } from '../server';
import { hashPassword, hashToken, SESSION_COOKIE_NAME } from '../utils/security';

/**
 * In-memory Prisma test double storing genuine Prisma.Decimal instances on DB records
 * to exercise the exact runtime serialization path over Express HTTP endpoints.
 */
function createRealDecimalPrismaAdapter(): {
  client: PrismaClient;
  seedSession: (userId: bigint) => Promise<string>;
} {
  const now = new Date('2026-12-10T00:00:00.000Z');
  let nextSeq = 100n;
  const nextId = () => nextSeq++;

  const users: any[] = [
    {
      id: 1n,
      email: 'serialization.check@example.test',
      passwordHash: '',
      defaultWorkspaceId: 1n,
      isActive: true,
      emailVerifiedAt: now,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const profiles: any[] = [
    {
      id: 1n,
      userId: 1n,
      fullName: 'Test Ledger User',
      preferredCurrency: 'INR',
      createdAt: now,
      updatedAt: now,
    },
  ];
  const workspaces: any[] = [
    {
      id: 1n,
      ownerId: 1n,
      name: 'Personal Finance',
      slug: 'personal-1',
      type: 'PERSONAL',
      currencyCode: 'INR',
      isActive: true,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 60001n,
      ownerId: 1n,
      name: 'Acme Studio LLP',
      slug: 'acme-studio-60001',
      type: 'BUSINESS',
      currencyCode: 'INR',
      isActive: true,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const members: any[] = [
    { id: 1n, workspaceId: 1n, userId: 1n, role: 'OWNER', status: 'ACTIVE', joinedAt: now },
    { id: 2n, workspaceId: 60001n, userId: 1n, role: 'OWNER', status: 'ACTIVE', joinedAt: now },
  ];
  const businesses: any[] = [
    {
      id: 1n,
      workspaceId: 60001n,
      legalName: 'Acme Studio LLP',
      displayName: 'Acme Studio',
      businessType: 'LLP',
      industry: 'Consulting',
      taxId: '29AABCU9603R1ZM',
      baseCurrency: 'INR',
      fiscalYearStartMonth: 4,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const accounts: any[] = [
    {
      id: 1n,
      workspaceId: 1n,
      name: 'Primary Portfolio Account',
      institution: 'Example Bank',
      accountType: 'INVESTMENT',
      maskedNumber: '•••• 1001',
      openingBalance: new Prisma.Decimal('100000'),
      currentBalance: new Prisma.Decimal('197750'),
      currencyCode: 'INR',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 601n,
      workspaceId: 60001n,
      name: 'Business Operating Account',
      institution: 'Corporate Bank',
      accountType: 'BUSINESS_CURRENT',
      maskedNumber: '•••• 6001',
      openingBalance: new Prisma.Decimal('250000.0000'),
      currentBalance: new Prisma.Decimal('261800.0000'),
      currencyCode: 'INR',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const categories: any[] = [
    {
      id: 1n,
      workspaceId: 1n,
      name: 'Salary',
      kind: 'INCOME',
      colorHex: '#10B981',
      isSystem: true,
    },
    {
      id: 2n,
      workspaceId: 1n,
      name: 'Shopping',
      kind: 'EXPENSE',
      colorHex: '#A855F7',
      isSystem: true,
    },
    {
      id: 3n,
      workspaceId: 60001n,
      name: 'Client Revenue',
      kind: 'INCOME',
      colorHex: '#10B981',
      isSystem: true,
    },
  ];
  const receiptDocuments: any[] = [
    {
      id: 10n,
      workspaceId: 1n,
      transactionId: 2n,
      invoiceId: null,
      billId: null,
      fileName: 'shopping-bill.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 51200,
      sha256Hash: 'abc123def456',
      storageUrl: 'documents/db_1/shopping-bill.pdf',
      documentKind: 'RECEIPT',
      ocrStatus: 'CONFIRMED',
      processingError: null,
      extractedVendor: 'Supermarket',
      extractedTotal: new Prisma.Decimal('2250'),
      extractedAmount: new Prisma.Decimal('2250'),
      extractedTaxAmount: new Prisma.Decimal('0'),
      currencyCode: 'INR',
      extractedDate: new Date('2026-12-10T00:00:00.000Z'),
      invoiceNumber: 'RCPT-10',
      suggestedCategory: 'Shopping',
      suggestedWorkspaceScope: 'personal',
      category: 'Shopping',
      notes: 'Linked shopping bill',
      extractionConfidence: new Prisma.Decimal('0.96'),
      extractedJson: {
        summary: 'Shopping bill settled',
        lineItems: [{ description: 'Groceries', total: 2250 }],
      },
      isArchived: false,
      archivedAt: null,
      confirmedAt: now,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const transactions: any[] = [
    {
      id: 1n,
      workspaceId: 1n,
      accountId: 1n,
      categoryId: 1n,
      type: 'INCOME',
      amount: new Prisma.Decimal('100000'),
      currencyCode: 'INR',
      transactionDate: new Date('2026-12-01T00:00:00.000Z'),
      description: 'Monthly Income Deposit',
      counterparty: 'Payroll',
      status: 'CLEARED',
      isInternalTransfer: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 2n,
      workspaceId: 1n,
      accountId: 1n,
      categoryId: 2n,
      type: 'EXPENSE',
      amount: new Prisma.Decimal('2250'),
      currencyCode: 'INR',
      transactionDate: new Date('2026-12-10T00:00:00.000Z'),
      description: 'Shopping Receipt Expense',
      counterparty: 'Supermarket',
      status: 'CLEARED',
      isInternalTransfer: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 601n,
      workspaceId: 60001n,
      accountId: 601n,
      categoryId: 3n,
      type: 'INCOME',
      amount: new Prisma.Decimal('11800.0000'),
      currencyCode: 'INR',
      transactionDate: new Date('2026-12-05T00:00:00.000Z'),
      description: 'Invoice Settlement',
      counterparty: 'Client Ltd',
      status: 'CLEARED',
      isInternalTransfer: false,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const budgets: any[] = [
    {
      id: 1n,
      workspaceId: 1n,
      categoryId: 2n,
      name: 'Shopping',
      scope: 'OPERATING',
      scopeLabel: 'Shopping',
      periodType: 'MONTHLY',
      periodStart: new Date('2026-12-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-31T00:00:00.000Z'),
      limitAmount: new Prisma.Decimal('5000'),
      alertThresholdPct: 80,
      currencyCode: 'INR',
      createdAt: now,
    },
  ];
  const goals: any[] = [
    {
      id: 1n,
      workspaceId: 1n,
      title: 'Safety Cushion',
      category: 'emergency',
      targetAmount: new Prisma.Decimal('100000'),
      currentAmount: new Prisma.Decimal('0'),
      monthlyContribution: new Prisma.Decimal('5000'),
      targetDate: new Date('2027-12-01T00:00:00.000Z'),
      featured: true,
      status: 'ACTIVE',
      createdAt: now,
    },
  ];
  const assets: any[] = [
    {
      id: 1n,
      workspaceId: 1n,
      name: 'Mutual Fund Reserve',
      assetType: 'OTHER',
      currentValue: new Prisma.Decimal('15000.2500'),
      liquidity: 'Medium',
      valuationDate: now,
      createdAt: now,
    },
  ];
  const liabilities: any[] = [];
  const bills: any[] = [
    {
      id: 1n,
      workspaceId: 1n,
      title: 'Fiber Internet',
      providerName: 'ISP Corp',
      entryType: 'VENDOR_BILL',
      amount: new Prisma.Decimal('999.5000'),
      dueDate: new Date('2026-12-20T00:00:00.000Z'),
      recurrence: 'MONTHLY',
      status: 'UPCOMING',
      autopay: true,
      paidAt: null,
      createdAt: now,
    },
  ];
  const customers: any[] = [
    {
      id: 1n,
      workspaceId: 60001n,
      name: 'Client Ltd',
      companyName: 'Client Ltd',
      email: 'billing@client.test',
      isActive: true,
      createdAt: now,
    },
  ];
  const vendors: any[] = [];
  const products: any[] = [];
  const invoices: any[] = [
    {
      id: 1n,
      workspaceId: 60001n,
      customerId: 1n,
      invoiceNumber: 'INV-1001',
      issueDate: now,
      dueDate: new Date('2026-12-30T00:00:00.000Z'),
      subtotal: new Prisma.Decimal('10000.0000'),
      discountTotal: new Prisma.Decimal('0'),
      taxTotal: new Prisma.Decimal('1800.0000'),
      totalAmount: new Prisma.Decimal('11800.0000'),
      amountPaid: new Prisma.Decimal('11800.0000'),
      balanceDue: new Prisma.Decimal('0'),
      status: 'PAID',
      createdAt: now,
    },
  ];
  const invoiceItems: any[] = [
    {
      id: 1n,
      invoiceId: 1n,
      description: 'Consulting Services',
      quantity: new Prisma.Decimal('1'),
      unitPrice: new Prisma.Decimal('10000.0000'),
      taxRatePct: new Prisma.Decimal('18.0000'),
      lineTotal: new Prisma.Decimal('11800.0000'),
    },
  ];
  const payments: any[] = [
    {
      id: 1n,
      workspaceId: 60001n,
      invoiceId: 1n,
      accountId: 601n,
      direction: 'INBOUND',
      amount: new Prisma.Decimal('11800.0000'),
      paymentDate: now,
      paymentMethod: 'BANK_TRANSFER',
      referenceNo: 'UTR-1001',
      createdAt: now,
    },
  ];
  const sessions: any[] = [];

  const matchTxWhere = (t: any, where: any): boolean => {
    if (!where) return true;
    if (where.workspaceId !== undefined && t.workspaceId !== where.workspaceId) return false;
    if (where.accountId !== undefined && t.accountId !== where.accountId) return false;
    if (where.categoryId !== undefined && t.categoryId !== where.categoryId) return false;
    if (typeof where.status === 'string' && t.status !== where.status) return false;
    if (where.status?.not && t.status === where.status.not) return false;
    if (where.type !== undefined && t.type !== where.type) return false;
    if (where.isInternalTransfer !== undefined && t.isInternalTransfer !== where.isInternalTransfer)
      return false;
    if (where.transactionDate) {
      const dt = new Date(t.transactionDate).getTime();
      if (where.transactionDate.gte && dt < new Date(where.transactionDate.gte).getTime())
        return false;
      if (where.transactionDate.lte && dt > new Date(where.transactionDate.lte).getTime())
        return false;
    }
    return true;
  };

  const enrichTx = (t: any, include?: any) => ({
    ...t,
    ...(include?.account
      ? { account: accounts.find((a) => a.id === t.accountId) ?? null }
      : {}),
    ...(include?.category
      ? { category: categories.find((c) => c.id === t.categoryId) ?? null }
      : {}),
    ...(include?.attachments ? { attachments: [] } : {}),
    ...(include?.receiptDocuments
      ? {
          receiptDocuments: receiptDocuments.filter((d) => d.transactionId === t.id),
        }
      : {}),
  });

  const db: any = {
    $queryRaw: async () => [{ 1: 1 }],
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(db),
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
      update: async ({ where, data }: any) => {
        const s = sessions.find((r) => r.id === where.id);
        Object.assign(s, data);
        return { ...s };
      },
    },
    workspace: {
      findUnique: async ({ where }: any) =>
        workspaces.find((w) => w.id === where.id) ?? null,
    },
    workspaceMember: {
      findUnique: async ({ where, include }: any) => {
        const m = members.find(
          (r) =>
            r.workspaceId === where.workspaceId_userId.workspaceId &&
            r.userId === where.workspaceId_userId.userId
        );
        if (!m) return null;
        const ws = workspaces.find((w) => w.id === m.workspaceId) ?? null;
        return {
          ...m,
          ...(include?.workspace
            ? {
                workspace: ws
                  ? {
                      ...ws,
                      ...(include.workspace.include?.business
                        ? {
                            business:
                              businesses.find((b) => b.workspaceId === ws.id) ?? null,
                          }
                        : {}),
                    }
                  : null,
              }
            : {}),
        };
      },
      findMany: async ({ where, include }: any) =>
        members
          .filter((m) => {
            if (where?.userId !== undefined && m.userId !== where.userId) return false;
            if (m.status !== 'ACTIVE') return false;
            if (where?.workspace?.type !== undefined) {
              const ws = workspaces.find((w) => w.id === m.workspaceId);
              if (!ws || ws.type !== where.workspace.type) return false;
            }
            return true;
          })
          .map((m) => {
            const ws = workspaces.find((w) => w.id === m.workspaceId) ?? null;
            return {
              ...m,
              ...(include?.workspace
                ? {
                    workspace: ws
                      ? {
                          ...ws,
                          ...(include.workspace.include?.business
                            ? {
                                business:
                                  businesses.find((b) => b.workspaceId === ws.id) ?? null,
                              }
                            : {}),
                        }
                      : null,
                  }
                : {}),
            };
          }),
    },
    businessProfile: {
      findMany: async ({ where, include }: any) =>
        businesses
          .filter((b) =>
            where?.workspaceId?.in ? where.workspaceId.in.includes(b.workspaceId) : true
          )
          .map((b) => ({
            ...b,
            ...(include?.workspace
              ? { workspace: workspaces.find((w) => w.id === b.workspaceId) ?? null }
              : {}),
          })),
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
      findFirst: async ({ where }: any) =>
        accounts.find(
          (a) =>
            (where.id === undefined || a.id === where.id) &&
            (where.workspaceId === undefined || a.workspaceId === where.workspaceId)
        ) ?? null,
      update: async ({ where, data }: any) => {
        const a = accounts.find((r) => r.id === where.id);
        if (data.currentBalance?.increment !== undefined) {
          a.currentBalance = new Prisma.Decimal(a.currentBalance).plus(
            data.currentBalance.increment
          );
        } else if (data.currentBalance?.decrement !== undefined) {
          a.currentBalance = new Prisma.Decimal(a.currentBalance).minus(
            data.currentBalance.decrement
          );
        }
        return { ...a };
      },
    },
    category: {
      findMany: async ({ where }: any) =>
        categories.filter((c) => c.workspaceId === where.workspaceId),
      findFirst: async ({ where }: any) =>
        categories.find(
          (c) => c.id === where.id && c.workspaceId === where.workspaceId
        ) ?? null,
    },
    transaction: {
      findMany: async ({ where, include }: any) =>
        transactions.filter((t) => matchTxWhere(t, where)).map((t) => enrichTx(t, include)),
      count: async ({ where }: any) => transactions.filter((t) => matchTxWhere(t, where)).length,
      aggregate: async ({ where }: any) => {
        const rows = transactions.filter((t) => matchTxWhere(t, where));
        const sum = rows.reduce(
          (acc, r) => acc.plus(new Prisma.Decimal(r.amount)),
          new Prisma.Decimal('0')
        );
        return { _sum: { amount: rows.length > 0 ? sum : null } };
      },
      create: async ({ data, include }: any) => {
        const row = {
          id: nextId(),
          ...data,
          amount: new Prisma.Decimal(String(data.amount)),
          isInternalTransfer: Boolean(data.isInternalTransfer),
          status: data.status ?? 'CLEARED',
          createdAt: now,
          updatedAt: now,
        };
        transactions.push(row);
        return enrichTx(row, include);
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
    },
    savingsGoal: {
      findMany: async ({ where }: any) =>
        goals.filter((g) => g.workspaceId === where.workspaceId),
    },
    asset: {
      findMany: async ({ where }: any) =>
        assets.filter((a) => a.workspaceId === where.workspaceId),
    },
    liability: {
      findMany: async ({ where }: any) =>
        liabilities.filter((l) => l.workspaceId === where.workspaceId),
    },
    bill: {
      findMany: async ({ where, include }: any) =>
        bills
          .filter((b) => b.workspaceId === where.workspaceId)
          .map((b) => ({
            ...b,
            ...(include?.vendor ? { vendor: null } : {}),
            ...(include?.category ? { category: null } : {}),
            ...(include?.account ? { account: null } : {}),
          })),
    },
    customer: {
      findMany: async ({ where }: any) =>
        customers.filter((c) => c.workspaceId === where.workspaceId),
    },
    vendor: {
      findMany: async ({ where }: any) =>
        vendors.filter((v) => v.workspaceId === where.workspaceId),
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
            ...(include?.items
              ? { items: invoiceItems.filter((it) => it.invoiceId === i.id) }
              : {}),
          })),
    },
    payment: {
      findMany: async ({ where, include }: any) =>
        payments
          .filter((p) => p.workspaceId === where.workspaceId)
          .map((p) => ({
            ...p,
            ...(include?.invoice
              ? { invoice: invoices.find((i) => i.id === p.invoiceId) ?? null }
              : {}),
            ...(include?.bill ? { bill: null } : {}),
            ...(include?.account
              ? { account: accounts.find((a) => a.id === p.accountId) ?? null }
              : {}),
          })),
    },
    receiptDocument: {
      findMany: async ({ where, include }: any) =>
        receiptDocuments
          .filter((d) => (where?.workspaceId ? d.workspaceId === where.workspaceId : true))
          .map((d) => ({
            ...d,
            ...(include?.transaction
              ? {
                  transaction:
                    transactions.find((t) => t.id === d.transactionId) ?? null,
                }
              : {}),
            ...(include?.invoice
              ? {
                  invoice:
                    invoices.find((i) => i.id === d.invoiceId) ?? null,
                }
              : {}),
          })),
    },
    auditLog: {
      create: async ({ data }: any) => ({ id: nextId(), ...data, createdAt: now }),
    },
  };

  return {
    client: db as unknown as PrismaClient,
    seedSession: async (userId: bigint) => {
      users[0].passwordHash = await hashPassword('TestPassword!123');
      const token = 'decimal-integration-test-token';
      sessions.push({
        id: 1n,
        userId,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 3600_000),
        revokedAt: null,
        lastActiveAt: now,
        createdAt: now,
      });
      return token;
    },
  };
}

function assertNoDecimalSedLeaks(rawJsonText: string, endpoint: string): void {
  assert.equal(
    /"s":\s*(1|-1)\s*,\s*"e":\s*-?\d+\s*,\s*"d":\s*\[/.test(rawJsonText),
    false,
    `Leaked Prisma.Decimal {s,e,d} object in response from ${endpoint}: ${rawJsonText}`
  );
}

test('HTTP endpoints serialize real Prisma.Decimal instances as canonical numeric strings with zero {s,e,d} leaks', async () => {
  resetRateLimitersForTesting();
  const { client, seedSession } = createRealDecimalPrismaAdapter();
  setPrismaClientForTesting(client);
  const rawToken = await seedSession(1n);

  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const fetchJsonText = async (path: string, workspaceId: string, init?: RequestInit) => {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'FinTrack-API',
        'X-Workspace-Id': workspaceId,
        Cookie: `${SESSION_COOKIE_NAME}=${rawToken}`,
        ...(init?.headers ?? {}),
      },
    });
    const text = await res.text();
    assertNoDecimalSedLeaks(text, `${init?.method || 'GET'} ${path}`);
    return { status: res.status, text, json: JSON.parse(text) as any };
  };

  try {
    // 1. Personal Dashboard (sanitized Workspace 1 shape)
    const dash = await fetchJsonText('/api/v1/personal/dashboard', '1');
    assert.equal(dash.status, 200);
    assert.equal(dash.json.data.accounts[0].accountType, 'INVESTMENT');
    assert.equal(dash.json.data.accounts[0].openingBalance, '100000');
    assert.equal(dash.json.data.accounts[0].currentBalance, '197750');
    assert.equal(dash.json.data.recentTransactions.length, 2);
    assert.equal(dash.json.data.recentTransactions[0].amount, '100000');
    assert.equal(dash.json.data.recentTransactions[1].amount, '2250');
    assert.equal(
      dash.json.data.recentTransactions[1].receiptDocuments[0].extractedTotal,
      '2250'
    );
    assert.equal(Number(dash.json.data.budgets[0].limitAmount), 5000);
    assert.equal(dash.json.data.goals[0].targetAmount, '100000');
    assert.equal(dash.json.data.goals[0].monthlyContribution, '5000');
    assert.equal(dash.json.data.assets[0].currentValue, '15000.25');
    assert.equal(dash.json.data.bills[0].amount, '999.5');

    // 2. Personal Accounts, Transactions, Budgets, Goals
    const accRes = await fetchJsonText('/api/v1/accounts', '1');
    assert.equal(accRes.status, 200);
    assert.equal(accRes.json.data[0].currentBalance, '197750');

    const txRes = await fetchJsonText('/api/v1/transactions', '1');
    assert.equal(txRes.status, 200);
    assert.equal(txRes.json.data.length, 2);
    assert.equal(txRes.json.data[0].amount, '100000');
    assert.equal(txRes.json.data[1].amount, '2250');

    const bdgRes = await fetchJsonText('/api/v1/budgets', '1');
    assert.equal(bdgRes.status, 200);
    assert.equal(Number(bdgRes.json.data[0].limitAmount), 5000);
    assert.equal(Number(bdgRes.json.data[0].spentAmount), 2250);

    const goalRes = await fetchJsonText('/api/v1/goals', '1');
    assert.equal(goalRes.status, 200);
    assert.equal(goalRes.json.data[0].targetAmount, '100000');

    // 3. Transaction creation returns canonical string Decimals for tx and updated account
    const createTxRes = await fetchJsonText('/api/v1/transactions', '1', {
      method: 'POST',
      body: JSON.stringify({
        accountId: '1',
        categoryId: '2',
        type: 'EXPENSE',
        amount: 250.25,
        transactionDate: '2026-12-11',
        description: 'Coffee Shop',
        counterparty: 'Roastery',
      }),
    });
    assert.equal(createTxRes.status, 201);
    assert.equal(createTxRes.json.data.amount, '250.25');
    assert.equal(createTxRes.json.data.account.currentBalance, '197499.75');

    // 4. Business Endpoints (Workspace 60001)
    const bizRes = await fetchJsonText('/api/v1/businesses', '60001');
    assert.equal(bizRes.status, 200);
    assert.equal(bizRes.json.data[0].workspaceId, '60001');

    const invRes = await fetchJsonText('/api/v1/invoices', '60001');
    assert.equal(invRes.status, 200);
    assert.equal(invRes.json.data[0].subtotal, '10000');
    assert.equal(invRes.json.data[0].taxTotal, '1800');
    assert.equal(invRes.json.data[0].totalAmount, '11800');
    assert.equal(invRes.json.data[0].items[0].lineTotal, '11800');

    const payRes = await fetchJsonText('/api/v1/payments', '60001');
    assert.equal(payRes.status, 200);
    assert.equal(payRes.json.data[0].amount, '11800');

    // 5. Documents list endpoint
    const docsRes = await fetchJsonText('/api/v1/documents', '1');
    assert.equal(docsRes.status, 200);
    assert.equal(docsRes.json.data.documents.length, 1);
    assert.equal(docsRes.json.data.documents[0].totalAmount, 2250);
    assert.equal(docsRes.json.data.documents[0].taxAmount, 0);
    assert.equal(docsRes.json.data.documents[0].extractionConfidence, 0.96);
    assert.equal(docsRes.json.data.documents[0].status, 'CONFIRMED');
  } finally {
    setPrismaClientForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
