import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { setPrismaClientForTesting } from '../config/database';
import { resetRateLimitersForTesting } from '../middleware/rateLimitMiddleware';
import { createApiApp } from '../server';
import { setGeminiClientForTesting } from '../services/geminiClient';
import { setPrivateStorageRootForTesting } from '../services/privateDocumentStorage';
import { roundMoney4 } from '../utils/ledgerMath';
import { SESSION_COOKIE_NAME } from '../utils/security';

const VALID_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n',
  'ascii'
);

interface AdapterHooks {
  failNextAccountUpdate?: boolean;
  accountsRef: () => any[];
}

/**
 * Rollback-capable isolated in-memory relational Prisma adapter that supports:
 * - Atomic $transaction snapshot & full rollback on error
 * - Atomic { increment / decrement } numeric balance updates with DECIMAL(19,4) rounding
 * - Conditional updateMany claim locks for receipt confirmation & transaction voiding
 * - Full auth, session revocation, workspace isolation, ledger, receipt documents, and reconciliation
 */
function createRollbackCapablePrismaAdapter(): { prisma: PrismaClient; hooks: AdapterHooks } {
  let seq = 1n;
  const nextId = () => seq++;

  let state = {
    users: [] as any[],
    profiles: [] as any[],
    workspaces: [] as any[],
    members: [] as any[],
    businesses: [] as any[],
    accounts: [] as any[],
    categories: [] as any[],
    transactions: [] as any[],
    attachments: [] as any[],
    transfers: [] as any[],
    receiptDocuments: [] as any[],
    budgets: [] as any[],
    goals: [] as any[],
    assets: [] as any[],
    liabilities: [] as any[],
    bills: [] as any[],
    customers: [] as any[],
    products: [] as any[],
    invoices: [] as any[],
    invoiceItems: [] as any[],
    payments: [] as any[],
    sessions: [] as any[],
    authTokens: [] as any[],
    auditLogs: [] as any[],
  };

  const hooks: AdapterHooks = {
    failNextAccountUpdate: false,
    accountsRef: () => state.accounts,
  };

  const cloneValue = (val: any): any => {
    if (val === null || val === undefined) return val;
    if (typeof val === 'bigint' || typeof val !== 'object') return val;
    if (val instanceof Date) return new Date(val.getTime());
    if (Array.isArray(val)) return val.map(cloneValue);
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = cloneValue(v);
    }
    return out;
  };

  const applyNumericOp = (current: unknown, patch: unknown): number => {
    if (patch && typeof patch === 'object') {
      const p = patch as { increment?: number; decrement?: number };
      if (p.increment !== undefined) return roundMoney4(Number(current) + Number(p.increment));
      if (p.decrement !== undefined) return roundMoney4(Number(current) - Number(p.decrement));
    }
    return roundMoney4(Number(patch));
  };

  const matchTxWhere = (t: any, where: any): boolean => {
    if (!where) return true;
    if (where.id !== undefined && t.id !== where.id) return false;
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
      out.account = state.accounts.find((a) => a.id === t.accountId) ?? null;
    }
    if (include?.category) {
      out.category = state.categories.find((c) => c.id === t.categoryId) ?? null;
    }
    if (include?.attachments) {
      out.attachments = state.attachments.filter((a) => a.transactionId === t.id);
    }
    if (include?.receiptDocuments) {
      out.receiptDocuments = state.receiptDocuments
        .filter((d) => d.transactionId === t.id)
        .map((d) => ({
          id: d.id,
          fileName: d.fileName,
          mimeType: d.mimeType,
          fileSizeBytes: d.fileSizeBytes,
          storageUrl: d.storageUrl,
          ocrStatus: d.ocrStatus,
          createdAt: d.createdAt,
        }));
    }
    return out;
  };

  const enrichReceiptDoc = (d: any, include?: any) => {
    const out: any = { ...d };
    if (include?.transaction) {
      out.transaction = d.transactionId
        ? state.transactions.find((t) => t.id === d.transactionId) ?? null
        : null;
    }
    if (include?.invoice) {
      out.invoice = null;
    }
    return out;
  };

  const db: any = {
    $transaction: async (fn: (tx: any) => Promise<any>) => {
      const snapshot = cloneValue(state);
      const savedSeq = seq;
      try {
        return await fn(db);
      } catch (err) {
        state = snapshot;
        seq = savedSeq;
        throw err;
      }
    },

    user: {
      findUnique: async ({ where, include }: any) => {
        const u = state.users.find((x) =>
          where.id !== undefined ? x.id === where.id : x.email === where.email
        );
        if (!u) return null;
        return {
          ...u,
          ...(include?.profile
            ? { profile: state.profiles.find((p) => p.userId === u.id) ?? null }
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
        state.users.push(u);
        if (data.profile?.create) {
          state.profiles.push({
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
          ...(include?.profile
            ? { profile: state.profiles.find((p) => p.userId === u.id) ?? null }
            : {}),
        };
      },
      update: async ({ where, data }: any) => {
        const u = state.users.find((x) => x.id === where.id);
        Object.assign(u, data);
        return { ...u };
      },
    },

    workspace: {
      findUnique: async ({ where, include }: any) => {
        const ws = state.workspaces.find((w) => w.id === where.id);
        if (!ws) return null;
        return {
          ...ws,
          ...(include?.business
            ? { business: state.businesses.find((b) => b.workspaceId === ws.id) ?? null }
            : {}),
        };
      },
      findFirst: async ({ where, include }: any) => {
        const ws = state.workspaces.find(
          (w) =>
            (where.ownerId === undefined || w.ownerId === where.ownerId) &&
            (where.type === undefined || w.type === where.type) &&
            (where.isActive === undefined || w.isActive === where.isActive)
        );
        if (!ws) return null;
        return {
          ...ws,
          ...(include?.business
            ? { business: state.businesses.find((b) => b.workspaceId === ws.id) ?? null }
            : {}),
        };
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
        state.workspaces.push(ws);
        if (data.members?.create) {
          state.members.push({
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
            state.categories.push({ id: nextId(), workspaceId: ws.id, ...c, createdAt: now });
          }
        }
        if (data.business?.create) {
          state.businesses.push({ id: nextId(), workspaceId: ws.id, ...data.business.create });
        }
        if (data.accounts?.create) {
          const a = data.accounts.create;
          state.accounts.push({
            id: nextId(),
            workspaceId: ws.id,
            ...a,
            openingBalance: roundMoney4(Number(a.openingBalance ?? 0)),
            currentBalance: roundMoney4(Number(a.currentBalance ?? 0)),
            isActive: true,
            createdAt: now,
          });
        }
        return {
          ...ws,
          ...(include?.accounts
            ? { accounts: state.accounts.filter((a) => a.workspaceId === ws.id) }
            : {}),
          ...(include?.business
            ? { business: state.businesses.find((b) => b.workspaceId === ws.id) ?? null }
            : {}),
        };
      },
    },

    workspaceMember: {
      findUnique: async ({ where, include }: any) => {
        const m = state.members.find(
          (row) =>
            row.workspaceId === where.workspaceId_userId.workspaceId &&
            row.userId === where.workspaceId_userId.userId
        );
        if (!m) return null;
        const ws = state.workspaces.find((w) => w.id === m.workspaceId) ?? null;
        const includeBiz = Boolean(
          typeof include?.workspace === 'object' && include.workspace?.include?.business
        );
        return {
          ...m,
          ...(include?.workspace
            ? {
                workspace: ws
                  ? {
                      ...ws,
                      ...(includeBiz
                        ? { business: state.businesses.find((b) => b.workspaceId === ws.id) ?? null }
                        : {}),
                    }
                  : null,
              }
            : {}),
        };
      },
      findMany: async ({ where, include }: any) => {
        const includeBiz = Boolean(
          typeof include?.workspace === 'object' && include.workspace?.include?.business
        );
        return state.members
          .filter((m) => m.userId === where?.userId && m.status === 'ACTIVE')
          .map((m) => {
            const ws = state.workspaces.find((w) => w.id === m.workspaceId) ?? null;
            return {
              ...m,
              ...(include?.workspace
                ? {
                    workspace: ws
                      ? {
                          ...ws,
                          ...(includeBiz
                            ? {
                                business:
                                  state.businesses.find((b) => b.workspaceId === ws.id) ?? null,
                              }
                            : {}),
                        }
                      : null,
                  }
                : {}),
            };
          });
      },
    },

    userSession: {
      findUnique: async ({ where, include }: any) => {
        const s = state.sessions.find((r) => r.tokenHash === where.tokenHash);
        if (!s) return null;
        const u = state.users.find((x) => x.id === s.userId);
        return {
          ...s,
          ...(include?.user
            ? {
                user: {
                  ...u,
                  profile: state.profiles.find((p) => p.userId === u.id) ?? null,
                },
              }
            : {}),
        };
      },
      create: async ({ data }: any) => {
        const now = new Date();
        const s = {
          id: nextId(),
          ...data,
          revokedAt: null,
          lastActiveAt: now,
          createdAt: now,
        };
        state.sessions.push(s);
        return { ...s };
      },
      update: async ({ where, data }: any) => {
        const s = state.sessions.find((r) =>
          where.id !== undefined ? r.id === where.id : r.tokenHash === where.tokenHash
        );
        if (s) Object.assign(s, data);
        return s ? { ...s } : null;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const s of state.sessions) {
          const matchToken = where.tokenHash === undefined || s.tokenHash === where.tokenHash;
          const matchUser = where.userId === undefined || s.userId === where.userId;
          const matchRevoked = where.revokedAt === undefined || s.revokedAt === where.revokedAt;
          if (matchToken && matchUser && matchRevoked) {
            Object.assign(s, data);
            count += 1;
          }
        }
        return { count };
      },
      findMany: async ({ where, orderBy, take }: any = {}) => {
        let rows = state.sessions.filter((s) => {
          if (where?.userId !== undefined && s.userId !== where.userId) return false;
          if (where?.revokedAt !== undefined && s.revokedAt !== where.revokedAt) return false;
          if (where?.expiresAt?.gt && !(s.expiresAt > where.expiresAt.gt)) return false;
          return true;
        });
        if (orderBy?.createdAt === 'desc') {
          rows = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        }
        if (typeof take === 'number') {
          rows = rows.slice(0, take);
        }
        return rows.map((r) => ({ ...r }));
      },
    },

    authToken: {
      create: async ({ data }: any) => {
        const row = { id: nextId(), ...data, usedAt: null, createdAt: new Date() };
        state.authTokens.push(row);
        return { ...row };
      },
    },

    account: {
      findMany: async ({ where }: any) =>
        state.accounts
          .filter(
            (a) =>
              (where?.workspaceId === undefined || a.workspaceId === where.workspaceId) &&
              (where?.isActive === undefined || a.isActive === where.isActive)
          )
          .map((a) => ({ ...a })),
      findFirst: async ({ where }: any) => {
        const a = state.accounts.find(
          (row) =>
            (where.id === undefined || row.id === where.id) &&
            (where.workspaceId === undefined || row.workspaceId === where.workspaceId) &&
            (where.isActive === undefined || row.isActive === where.isActive)
        );
        return a ? { ...a } : null;
      },
      create: async ({ data }: any) => {
        const row = {
          id: nextId(),
          ...data,
          openingBalance: roundMoney4(Number(data.openingBalance)),
          currentBalance: roundMoney4(Number(data.currentBalance)),
          isActive: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.accounts.push(row);
        return { ...row };
      },
      update: async ({ where, data }: any) => {
        if (hooks.failNextAccountUpdate) {
          hooks.failNextAccountUpdate = false;
          throw new Error('Simulated TiDB storage fault during account balance update');
        }
        const row = state.accounts.find((a) => a.id === where.id);
        if (!row) throw new Error('Account not found');
        for (const [k, v] of Object.entries(data)) {
          if (k === 'currentBalance' || k === 'openingBalance') {
            row[k] = applyNumericOp(row[k], v);
          } else {
            row[k] = v;
          }
        }
        row.updatedAt = new Date();
        return { ...row };
      },
    },

    category: {
      findMany: async ({ where }: any) =>
        state.categories
          .filter(
            (c) =>
              (where?.workspaceId === undefined || c.workspaceId === where.workspaceId) &&
              (where?.kind === undefined || c.kind === where.kind)
          )
          .map((c) => ({ ...c })),
      findFirst: async ({ where }: any) => {
        const c = state.categories.find(
          (row) =>
            (where.id === undefined || row.id === where.id) &&
            (where.workspaceId === undefined || row.workspaceId === where.workspaceId) &&
            (where.name === undefined || row.name.toLowerCase() === String(where.name).toLowerCase()) &&
            (where.kind === undefined || row.kind === where.kind)
        );
        return c ? { ...c } : null;
      },
      create: async ({ data }: any) => {
        const row = { id: nextId(), ...data, createdAt: new Date() };
        state.categories.push(row);
        return { ...row };
      },
    },

    transaction: {
      count: async ({ where }: any) =>
        state.transactions.filter((t) => matchTxWhere(t, where)).length,
      findMany: async ({ where, include, skip = 0, take }: any) => {
        let list = state.transactions
          .filter((t) => matchTxWhere(t, where))
          .sort((a, b) => {
            const dtDiff =
              new Date(b.transactionDate).getTime() - new Date(a.transactionDate).getTime();
            if (dtDiff !== 0) return dtDiff;
            return b.id > a.id ? 1 : -1;
          });
        if (skip) list = list.slice(skip);
        if (take !== undefined) list = list.slice(0, take);
        return list.map((t) => enrichTx(t, include));
      },
      findFirst: async ({ where, include }: any) => {
        const t = state.transactions.find(
          (row) =>
            (where.id === undefined || row.id === where.id) &&
            (where.workspaceId === undefined || row.workspaceId === where.workspaceId)
        );
        return t ? enrichTx(t, include) : null;
      },
      create: async ({ data, include }: any) => {
        const now = new Date();
        const row = {
          id: nextId(),
          workspaceId: data.workspaceId,
          accountId: data.accountId,
          categoryId: data.categoryId ?? null,
          createdById: data.createdById ?? null,
          type: data.type,
          amount: roundMoney4(Number(data.amount)),
          currencyCode: data.currencyCode ?? 'INR',
          transactionDate: data.transactionDate,
          description: data.description,
          counterparty: data.counterparty ?? null,
          referenceNo: data.referenceNo ?? null,
          status: data.status ?? 'POSTED',
          isInternalTransfer: Boolean(data.isInternalTransfer),
          notes: data.notes ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.transactions.push(row);
        if (data.attachments?.create) {
          for (const a of data.attachments.create) {
            state.attachments.push({
              id: nextId(),
              workspaceId: a.workspaceId,
              transactionId: row.id,
              fileName: a.fileName,
              mimeType: a.mimeType,
              fileSizeBytes: a.fileSizeBytes,
              storageUrl: a.storageUrl,
              createdAt: now,
            });
          }
        }
        return enrichTx(row, include);
      },
      update: async ({ where, data, include }: any) => {
        const row = state.transactions.find((t) => t.id === where.id);
        if (!row) throw new Error('Transaction not found');
        Object.assign(row, data, {
          amount: data.amount !== undefined ? roundMoney4(Number(data.amount)) : row.amount,
          updatedAt: new Date(),
        });
        return enrichTx(row, include);
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const row of state.transactions) {
          if (matchTxWhere(row, where)) {
            Object.assign(row, data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },

    receiptDocument: {
      create: async ({ data }: any) => {
        const now = new Date();
        const row = {
          id: nextId(),
          workspaceId: data.workspaceId,
          uploadedById: data.uploadedById ?? null,
          transactionId: data.transactionId ?? null,
          invoiceId: data.invoiceId ?? null,
          fileName: data.fileName,
          mimeType: data.mimeType,
          fileSizeBytes: data.fileSizeBytes,
          storageUrl: data.storageUrl,
          documentKind: data.documentKind ?? 'EXPENSE_RECEIPT',
          ocrStatus: data.ocrStatus ?? 'UPLOADED',
          processingError: data.processingError ?? null,
          extractedVendor: data.extractedVendor ?? null,
          extractedAmount: data.extractedAmount ?? null,
          extractedTaxAmount: data.extractedTaxAmount ?? null,
          currencyCode: data.currencyCode ?? 'INR',
          extractedDate: data.extractedDate ?? null,
          invoiceNumber: data.invoiceNumber ?? null,
          category: data.category ?? null,
          suggestedCategory: data.suggestedCategory ?? null,
          suggestedWorkspaceScope: data.suggestedWorkspaceScope ?? null,
          extractionConfidence: data.extractionConfidence ?? null,
          notes: data.notes ?? null,
          isArchived: Boolean(data.isArchived),
          confirmedAt: data.confirmedAt ?? null,
          extractedJson: data.extractedJson ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.receiptDocuments.push(row);
        return { ...row };
      },
      findFirst: async ({ where, include }: any) => {
        const row = state.receiptDocuments.find(
          (d) =>
            (where.id === undefined || d.id === where.id) &&
            (where.workspaceId === undefined || d.workspaceId === where.workspaceId)
        );
        return row ? enrichReceiptDoc(row, include) : null;
      },
      findMany: async ({ where, include }: any) => {
        return state.receiptDocuments
          .filter((d) => {
            if (where?.workspaceId !== undefined && d.workspaceId !== where.workspaceId)
              return false;
            if (where?.isArchived !== undefined && d.isArchived !== where.isArchived) return false;
            if (where?.ocrStatus !== undefined && d.ocrStatus !== where.ocrStatus) return false;
            return true;
          })
          .map((d) => enrichReceiptDoc(d, include));
      },
      update: async ({ where, data }: any) => {
        const row = state.receiptDocuments.find((d) => d.id === where.id);
        if (!row) throw new Error('ReceiptDocument not found');
        Object.assign(row, data, { updatedAt: new Date() });
        return { ...row };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const row of state.receiptDocuments) {
          if (where.id !== undefined && row.id !== where.id) continue;
          if (where.workspaceId !== undefined && row.workspaceId !== where.workspaceId) continue;
          if (where.ocrStatus?.not && row.ocrStatus === where.ocrStatus.not) continue;
          if (where.transactionId !== undefined && row.transactionId !== where.transactionId)
            continue;
          Object.assign(row, data, { updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
    },

    transfer: {
      findMany: async ({ where }: any) =>
        state.transfers
          .filter((t) => where?.workspaceId === undefined || t.workspaceId === where.workspaceId)
          .map((t) => ({ ...t })),
      create: async ({ data }: any) => {
        const row = {
          id: nextId(),
          ...data,
          amount: roundMoney4(Number(data.amount)),
          feeAmount: roundMoney4(Number(data.feeAmount ?? 0)),
          createdAt: new Date(),
        };
        state.transfers.push(row);
        return { ...row };
      },
    },

    business: {
      findFirst: async ({ where }: any) =>
        state.businesses.find(
          (b) =>
            (where?.workspaceId === undefined || b.workspaceId === where.workspaceId) &&
            (where?.id === undefined || b.id === where.id)
        ) ?? null,
    },
    customer: {
      findMany: async ({ where }: any) =>
        state.customers.filter((c) => !where?.workspaceId || c.workspaceId === where.workspaceId),
      findFirst: async ({ where }: any) =>
        state.customers.find(
          (c) =>
            (where?.id === undefined || c.id === where.id) &&
            (where?.workspaceId === undefined || c.workspaceId === where.workspaceId)
        ) ?? null,
      create: async ({ data }: any) => {
        const row = { id: nextId(), ...data, createdAt: new Date(), updatedAt: new Date() };
        state.customers.push(row);
        return { ...row };
      },
    },
    product: {
      findMany: async () => [],
    },
    invoice: {
      findMany: async ({ where, include }: any) =>
        state.invoices
          .filter((i) => !where?.workspaceId || i.workspaceId === where.workspaceId)
          .map((i) => ({
            ...i,
            ...(include?.customer
              ? { customer: state.customers.find((c) => c.id === i.customerId) ?? null }
              : {}),
            ...(include?.items
              ? { items: state.invoiceItems.filter((it) => it.invoiceId === i.id) }
              : {}),
            ...(include?.payments
              ? { payments: state.payments.filter((p) => p.invoiceId === i.id) }
              : {}),
          })),
      findFirst: async ({ where, include }: any) => {
        const i = state.invoices.find(
          (row) =>
            (where?.id === undefined || row.id === where.id) &&
            (where?.workspaceId === undefined || row.workspaceId === where.workspaceId)
        );
        if (!i) return null;
        return {
          ...i,
          ...(include?.customer
            ? { customer: state.customers.find((c) => c.id === i.customerId) ?? null }
            : {}),
          ...(include?.items
            ? { items: state.invoiceItems.filter((it) => it.invoiceId === i.id) }
            : {}),
          ...(include?.payments
            ? { payments: state.payments.filter((p) => p.invoiceId === i.id) }
            : {}),
        };
      },
      create: async ({ data, include }: any) => {
        const now = new Date();
        const row = {
          id: nextId(),
          workspaceId: data.workspaceId,
          businessId: data.businessId,
          customerId: data.customerId,
          invoiceNumber: data.invoiceNumber,
          issueDate: data.issueDate,
          dueDate: data.dueDate,
          status: data.status,
          currencyCode: data.currencyCode ?? 'INR',
          subtotal: roundMoney4(Number(data.subtotal)),
          taxTotal: roundMoney4(Number(data.taxTotal ?? 0)),
          discountTotal: roundMoney4(Number(data.discountTotal ?? 0)),
          totalAmount: roundMoney4(Number(data.totalAmount)),
          amountPaid: roundMoney4(Number(data.amountPaid ?? 0)),
          balanceDue: roundMoney4(Number(data.balanceDue)),
          notes: data.notes ?? null,
          createdAt: now,
          updatedAt: now,
        };
        state.invoices.push(row);
        if (data.items?.create) {
          for (const it of data.items.create) {
            state.invoiceItems.push({ id: nextId(), invoiceId: row.id, ...it });
          }
        }
        return {
          ...row,
          ...(include?.customer
            ? { customer: state.customers.find((c) => c.id === row.customerId) ?? null }
            : {}),
          ...(include?.items
            ? { items: state.invoiceItems.filter((it) => it.invoiceId === row.id) }
            : {}),
          ...(include?.payments ? { payments: [] } : {}),
        };
      },
      update: async ({ where, data }: any) => {
        const row = state.invoices.find((i) => i.id === where.id);
        if (!row) throw new Error('Invoice not found');
        Object.assign(row, data, { updatedAt: new Date() });
        return { ...row };
      },
    },
    budget: { findMany: async () => [] },
    savingsGoal: { findMany: async () => [] },
    asset: { findMany: async () => [] },
    liability: { findMany: async () => [] },
    bill: { findMany: async () => [] },
    payment: {
      findMany: async ({ where }: any) =>
        state.payments
          .filter((p) => !where?.workspaceId || p.workspaceId === where.workspaceId)
          .map((p) => ({ ...p })),
      create: async ({ data }: any) => {
        const now = new Date();
        const row = {
          id: nextId(),
          ...data,
          amount: roundMoney4(Number(data.amount)),
          createdAt: now,
          updatedAt: now,
        };
        state.payments.push(row);
        return { ...row };
      },
    },

    auditLog: {
      create: async ({ data }: any) => {
        const row = { id: nextId(), ...data, createdAt: new Date() };
        state.auditLogs.push(row);
        return { ...row };
      },
      findMany: async ({ where }: any) =>
        state.auditLogs.filter((l) => !where?.workspaceId || l.workspaceId === where.workspaceId),
    },
  };

  return { prisma: db as PrismaClient, hooks };
}

async function apiJson(
  server: http.Server,
  method: string,
  reqPath: string,
  options?: { body?: unknown; cookie?: string; workspaceId?: string }
): Promise<{ status: number; json: any; setCookie?: string; headers: http.IncomingHttpHeaders }> {
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const payload = options?.body !== undefined ? JSON.stringify(options.body) : undefined;

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path: reqPath,
        method,
        headers: {
          'X-Requested-With': 'FinTrack-API',
          ...(payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
          ...(options?.cookie ? { Cookie: options.cookie } : {}),
          ...(options?.workspaceId ? { 'X-Workspace-Id': options.workspaceId } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          const cookies = res.headers['set-cookie'];
          const sessionCookie = cookies?.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
          resolve({
            status: res.statusCode ?? 0,
            json: raw ? JSON.parse(raw) : null,
            setCookie: sessionCookie ? sessionCookie.split(';')[0] : undefined,
            headers: res.headers,
          });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function uploadPdfDocument(
  baseUrl: string,
  cookie: string,
  workspaceId: string,
  fileName: string
): Promise<{ status: number; json: any }> {
  const form = new FormData();
  form.append('file', new Blob([VALID_PDF], { type: 'application/pdf' }), fileName);
  form.append('autoExtract', 'true');

  const res = await fetch(`${baseUrl}/api/v1/documents/upload`, {
    method: 'POST',
    headers: {
      Cookie: cookie,
      'X-Workspace-Id': workspaceId,
      'X-Requested-With': 'FinTrack-API',
    },
    body: form,
  });
  return { status: res.status, json: await res.json() };
}

test('End-to-end production data persistence, atomic receipt confirmation, rollback, concurrency, session reload, isolation, reconciliation, and DECIMAL(19,4) consistency', async () => {
  resetRateLimitersForTesting();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'fintrack-consistency-'));
  setPrivateStorageRootForTesting(tempDir);

  const { prisma, hooks } = createRollbackCapablePrismaAdapter();
  setPrismaClientForTesting(prisma);

  setGeminiClientForTesting({
    models: {
      async generateContent() {
        return {
          text: JSON.stringify({
            merchantName: 'Reliance Fresh Supermart',
            transactionDate: '2026-12-12',
            totalAmount: 1234.5678,
            taxAmount: 58.789,
            currency: 'INR',
            invoiceNumber: 'RF-2026-8841',
            documentKind: 'EXPENSE_RECEIPT',
            suggestedCategory: 'Shopping',
            suggestedWorkspaceScope: 'personal',
            confidence: 0.96,
            summary: 'Shopping bill PDF extracted by Gemini OCR.',
            lineItems: [
              { description: 'Organic Groceries', quantity: 1, unitPrice: 1234.5678, lineTotal: 1234.5678 },
            ],
          }),
        } as never;
      },
    },
  });

  const app = createApiApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Register User A (automatically gets Personal workspace)
    const regA = await apiJson(server, 'POST', '/api/v1/auth/register', {
      body: {
        fullName: 'Saurabh Kumar',
        email: 'saurabh.consistency@example.com',
        password: 'StrongPassword#2026',
      },
    });
    assert.equal(regA.status, 201);
    const cookieA1 = regA.setCookie!;
    assert.ok(cookieA1);
    const personalWsId = regA.json.data.defaultWorkspace.id;

    // Create a Business workspace for User A + Register User B to test strict isolation
    const bizRes = await apiJson(server, 'POST', '/api/v1/businesses', {
      cookie: cookieA1,
      body: {
        legalName: 'Saurabh Consulting Pvt Ltd',
        displayName: 'Saurabh Consulting',
        industry: 'Software',
        currencyCode: 'INR',
      },
    });
    assert.equal(bizRes.status, 201);
    const businessWsId = bizRes.json.data.workspace?.id ?? bizRes.json.data.id;

    const regB = await apiJson(server, 'POST', '/api/v1/auth/register', {
      body: {
        fullName: 'Other User',
        email: 'other.user@example.com',
        password: 'StrongPassword#2026',
      },
    });
    assert.equal(regB.status, 201);
    const cookieB = regB.setCookie!;

    // 2. Create a Personal account with opening balance 50,000.0000
    const accRes = await apiJson(server, 'POST', '/api/v1/accounts', {
      cookie: cookieA1,
      workspaceId: personalWsId,
      body: {
        name: 'HDFC Primary',
        institution: 'HDFC Bank',
        accountType: 'SAVINGS',
        openingBalance: 50000,
        currencyCode: 'INR',
      },
    });
    assert.equal(accRes.status, 201);
    const accountId = accRes.json.data.id;
    assert.match(accountId, /^[1-9]\d*$/);

    // 3. Upload shopping bill PDF -> Gemini OCR -> REVIEW_REQUIRED
    const uploaded = await uploadPdfDocument(baseUrl, cookieA1, personalWsId, 'shopping_bill.pdf');
    assert.equal(uploaded.status, 201);
    const docId = uploaded.json.data.document.id;
    assert.equal(uploaded.json.data.document.status, 'REVIEW_REQUIRED');
    assert.equal(uploaded.json.data.document.merchantName, 'Reliance Fresh Supermart');
    assert.equal(uploaded.json.data.document.totalAmount, 1234.57);

    // 4. Test FULL ATOMIC ROLLBACK on simulated mid-transaction DB failure
    hooks.failNextAccountUpdate = true;
    const failedConfirm = await apiJson(server, 'POST', `/api/v1/documents/${docId}/confirm`, {
      cookie: cookieA1,
      workspaceId: personalWsId,
      body: {
        merchantName: 'Reliance Fresh Supermart',
        transactionDate: '2026-12-12',
        totalAmount: 1234.5678,
        taxAmount: 58.789,
        currency: 'INR',
        invoiceNumber: 'RF-2026-8841',
        category: 'Shopping',
        accountId,
      },
    });
    assert.equal(failedConfirm.status, 500);

    // Verify complete rollback: account balance untouched (still 50000), 0 transactions created, document still REVIEW_REQUIRED
    const accountsAfterRollback = await apiJson(server, 'GET', '/api/v1/accounts', {
      cookie: cookieA1,
      workspaceId: personalWsId,
    });
    const accAfterRollback = accountsAfterRollback.json.data.find((a: any) => a.id === accountId);
    assert.equal(Number(accAfterRollback.currentBalance), 50000);

    const txAfterRollback = await apiJson(server, 'GET', '/api/v1/transactions', {
      cookie: cookieA1,
      workspaceId: personalWsId,
    });
    assert.equal(txAfterRollback.json.data.length, 0);

    const docAfterRollback = await apiJson(server, 'GET', `/api/v1/documents/${docId}`, {
      cookie: cookieA1,
      workspaceId: personalWsId,
    });
    assert.equal(docAfterRollback.json.data.document.status, 'REVIEW_REQUIRED');
    assert.equal(docAfterRollback.json.data.document.attachedTransactionId, null);

    // 5. Test CONCURRENT DUPLICATE CONFIRMATION protection (strictly 1 succeeds, 1 returns 409)
    const confirmBody = {
      merchantName: 'Reliance Fresh Supermart',
      transactionDate: '2026-12-12',
      totalAmount: 1234.5678,
      taxAmount: 58.789,
      currency: 'INR',
      invoiceNumber: 'RF-2026-8841',
      category: 'Shopping',
      accountId,
    };
    const [c1, c2] = await Promise.all([
      apiJson(server, 'POST', `/api/v1/documents/${docId}/confirm`, {
        cookie: cookieA1,
        workspaceId: personalWsId,
        body: confirmBody,
      }),
      apiJson(server, 'POST', `/api/v1/documents/${docId}/confirm`, {
        cookie: cookieA1,
        workspaceId: personalWsId,
        body: confirmBody,
      }),
    ]);
    const statuses = [c1.status, c2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const winner = c1.status === 200 ? c1 : c2;
    const loser = c1.status === 409 ? c1 : c2;
    assert.equal(loser.json.error.code, 'DOCUMENT_ALREADY_CONFIRMED');

    const confirmedTxId = winner.json.data.transactionId;
    assert.ok(confirmedTxId);
    assert.equal(winner.json.data.document.attachedTransactionId, confirmedTxId);
    assert.equal(Number(winner.json.data.account.currentBalance), 48765.4322); // 50000 - 1234.5678

    // 6. Test manual transactions (>10 rows so we prove full retrieval without 10-row truncation!)
    for (let i = 1; i <= 12; i += 1) {
      const mRes = await apiJson(server, 'POST', '/api/v1/transactions', {
        cookie: cookieA1,
        workspaceId: personalWsId,
        body: {
          accountId,
          type: i % 2 === 0 ? 'INCOME' : 'EXPENSE',
          amount: 100.25,
          transactionDate: `2026-12-${String(i).padStart(2, '0')}`,
          description: `Manual Entry #${i}`,
          counterparty: `Counterparty ${i}`,
        },
      });
      assert.equal(mRes.status, 201);
    }
    // 6 INCOME (+601.50) and 6 EXPENSE (-601.50) net to 0 -> balance remains 48765.4322!

    // 7. Test REAL LOGOUT -> verify old session cookie is rejected (401) -> RE-LOGIN -> verify persistence
    const logoutRes = await apiJson(server, 'POST', '/api/v1/auth/logout', {
      cookie: cookieA1,
    });
    assert.equal(logoutRes.status, 200);

    const revokedCheck = await apiJson(server, 'GET', '/api/v1/auth/me', {
      cookie: cookieA1,
    });
    assert.equal(revokedCheck.status, 401);

    const repeatLogoutRes = await apiJson(server, 'POST', '/api/v1/auth/logout', {
      cookie: cookieA1,
    });
    assert.equal(repeatLogoutRes.status, 200);
    assert.equal(repeatLogoutRes.json.data.loggedOut, true);

    const anonLogoutRes = await apiJson(server, 'POST', '/api/v1/auth/logout');
    assert.equal(anonLogoutRes.status, 200);
    assert.equal(anonLogoutRes.json.data.loggedOut, true);

    const loginRes = await apiJson(server, 'POST', '/api/v1/auth/login', {
      body: {
        email: 'saurabh.consistency@example.com',
        password: 'StrongPassword#2026',
      },
    });
    assert.equal(loginRes.status, 200);
    const cookieA2 = loginRes.setCookie!;
    assert.ok(cookieA2);

    // 8. Browser reload / session hydration check: /auth/me + /transactions + /accounts + /personal/dashboard
    const meRes = await apiJson(server, 'GET', '/api/v1/auth/me', { cookie: cookieA2 });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.json.data.email, 'saurabh.consistency@example.com');
    assert.ok(
      meRes.json.data.workspaces.some(
        (w: any) => w.id === personalWsId && w.type === 'PERSONAL'
      )
    );

    const txAfterRelogin = await apiJson(
      server,
      'GET',
      '/api/v1/transactions?page=1&limit=100&includeArchived=true',
      { cookie: cookieA2, workspaceId: personalWsId }
    );
    assert.equal(txAfterRelogin.status, 200);
    assert.equal(txAfterRelogin.json.data.length, 13); // 1 receipt tx + 12 manual txs (NOT truncated to 10!)

    // Bidirectional document-to-transaction linkage persists after logout & re-login!
    const linkedTx = txAfterRelogin.json.data.find((t: any) => t.id === confirmedTxId);
    assert.ok(linkedTx);
    assert.equal(Number(linkedTx.amount), 1234.5678);
    assert.equal(linkedTx.receiptDocuments.length, 1);
    assert.equal(linkedTx.receiptDocuments[0].id, docId);
    assert.equal(linkedTx.receiptDocuments[0].fileName, 'shopping_bill.pdf');

    const docsAfterRelogin = await apiJson(server, 'GET', '/api/v1/documents', {
      cookie: cookieA2,
      workspaceId: personalWsId,
    });
    assert.equal(docsAfterRelogin.status, 200);
    assert.equal(docsAfterRelogin.json.data.documents.length, 1);
    assert.equal(docsAfterRelogin.json.data.documents[0].attachedTransactionId, confirmedTxId);

    // 9. Strict Workspace & User Isolation checks
    const bizTxList = await apiJson(server, 'GET', '/api/v1/transactions', {
      cookie: cookieA2,
      workspaceId: businessWsId,
    });
    assert.equal(bizTxList.status, 200);
    assert.equal(bizTxList.json.data.length, 0); // Personal transactions never leak into Business!

    const userBCrossAccess = await apiJson(server, 'GET', '/api/v1/transactions', {
      cookie: cookieB,
      workspaceId: personalWsId,
    });
    assert.equal(userBCrossAccess.status, 403);

    const userBReconcile = await apiJson(server, 'GET', '/api/v1/system/reconciliation', {
      cookie: cookieB,
      workspaceId: personalWsId,
    });
    assert.equal(userBReconcile.status, 403);

    // 10. Edit & Archive(Void) transaction + Verify Reconciliation Audit = 100% consistent
    const manualTx = txAfterRelogin.json.data.find((t: any) => t.description === 'Manual Entry #1');
    const editRes = await apiJson(server, 'PATCH', `/api/v1/transactions/${manualTx.id}`, {
      cookie: cookieA2,
      workspaceId: personalWsId,
      body: { amount: 250.75 },
    });
    assert.equal(editRes.status, 200);

    const archiveRes = await apiJson(
      server,
      'POST',
      `/api/v1/transactions/${manualTx.id}/archive`,
      { cookie: cookieA2, workspaceId: personalWsId }
    );
    assert.equal(archiveRes.status, 200);

    const reconClean = await apiJson(server, 'GET', '/api/v1/system/reconciliation', {
      cookie: cookieA2,
      workspaceId: personalWsId,
    });
    assert.equal(reconClean.status, 200);
    assert.equal(reconClean.json.data.readOnly, true);
    assert.equal(reconClean.json.data.isConsistent, true);
    assert.equal(reconClean.json.data.summary.accountsWithDrift, 0);
    assert.equal(reconClean.json.data.summary.documentIssuesCount, 0);
    assert.equal(reconClean.json.data.summary.transactionLinkIssuesCount, 0);
    assert.equal(reconClean.json.data.summary.invoiceIssuesCount, 0);
    assert.equal(reconClean.json.data.summary.paymentLinkIssuesCount, 0);
    assert.equal(reconClean.json.data.dryRunRepairPlan.length, 0);

    // 10B. Verify Business Invoice + Payment settlement + Overpayment rejection + Rollback + Reconciliation
    const bizAccRes = await apiJson(server, 'POST', '/api/v1/accounts', {
      cookie: cookieA2,
      workspaceId: businessWsId,
      body: {
        name: 'ICICI Current',
        institution: 'ICICI Bank',
        accountType: 'BUSINESS_CURRENT',
        openingBalance: 10000,
        currencyCode: 'INR',
      },
    });
    assert.equal(bizAccRes.status, 201);
    const bizAccountId = bizAccRes.json.data.id;

    const custRes = await apiJson(server, 'POST', '/api/v1/customers', {
      cookie: cookieA2,
      workspaceId: businessWsId,
      body: {
        name: 'Acme Buyer',
        companyName: 'Acme Corp',
        email: 'ap@acme.example',
        currencyCode: 'INR',
      },
    });
    assert.equal(custRes.status, 201);

    const invRes = await apiJson(server, 'POST', '/api/v1/invoices', {
      cookie: cookieA2,
      workspaceId: businessWsId,
      body: {
        customerId: custRes.json.data.id,
        invoiceNumber: 'INV-2026-9001',
        issueDate: '2026-12-01',
        dueDate: '2026-12-30',
        status: 'SENT',
        items: [{ description: 'Cloud Retainer', quantity: 1, unitPrice: 1000, taxRatePct: 18 }],
      },
    });
    assert.equal(invRes.status, 201);
    const invoiceId = invRes.json.data.id;
    assert.equal(Number(invRes.json.data.totalAmount), 1180);

    // Simulated mid-payment DB fault must roll back invoice amountPaid and payment row
    hooks.failNextAccountUpdate = true;
    const failedPay = await apiJson(server, 'POST', '/api/v1/payments', {
      cookie: cookieA2,
      workspaceId: businessWsId,
      body: {
        invoiceId,
        accountId: bizAccountId,
        direction: 'INBOUND',
        paymentMethod: 'BANK_TRANSFER',
        amount: 500,
        paymentDate: '2026-12-05',
      },
    });
    assert.equal(failedPay.status, 500);

    const invAfterFail = await apiJson(server, 'GET', `/api/v1/invoices/${invoiceId}`, {
      cookie: cookieA2,
      workspaceId: businessWsId,
    });
    assert.equal(Number(invAfterFail.json.data.amountPaid), 0);
    assert.equal(Number(invAfterFail.json.data.balanceDue), 1180);

    // Valid partial payment + overpayment rejection + full settlement
    const partialPay = await apiJson(server, 'POST', '/api/v1/payments', {
      cookie: cookieA2,
      workspaceId: businessWsId,
      body: {
        invoiceId,
        accountId: bizAccountId,
        direction: 'INBOUND',
        paymentMethod: 'BANK_TRANSFER',
        amount: 500,
        paymentDate: '2026-12-05',
      },
    });
    assert.equal(partialPay.status, 201);

    const overPay = await apiJson(server, 'POST', '/api/v1/payments', {
      cookie: cookieA2,
      workspaceId: businessWsId,
      body: {
        invoiceId,
        accountId: bizAccountId,
        direction: 'INBOUND',
        paymentMethod: 'BANK_TRANSFER',
        amount: 900, // Exceeds remaining 680
        paymentDate: '2026-12-06',
      },
    });
    assert.equal(overPay.status, 400);

    const finalPay = await apiJson(server, 'POST', '/api/v1/payments', {
      cookie: cookieA2,
      workspaceId: businessWsId,
      body: {
        invoiceId,
        accountId: bizAccountId,
        direction: 'INBOUND',
        paymentMethod: 'UPI',
        amount: 680,
        paymentDate: '2026-12-07',
      },
    });
    assert.equal(finalPay.status, 201);

    const bizRecon = await apiJson(server, 'GET', '/api/v1/system/reconciliation', {
      cookie: cookieA2,
      workspaceId: businessWsId,
    });
    assert.equal(bizRecon.status, 200);
    assert.equal(bizRecon.json.data.isConsistent, true);
    assert.equal(bizRecon.json.data.summary.invoicesChecked, 1);
    assert.equal(bizRecon.json.data.summary.paymentsChecked, 2);
    assert.equal(bizRecon.json.data.summary.invoiceIssuesCount, 0);
    assert.equal(bizRecon.json.data.summary.paymentLinkIssuesCount, 0);

    // Manually perturb test DB balance to verify read-only reconciliation detects drift WITHOUT mutating records
    const hdfcRow = hooks.accountsRef().find((a) => a.id.toString() === accountId);
    const exactBalanceBeforePerturb = hdfcRow.currentBalance;
    hdfcRow.currentBalance = roundMoney4(exactBalanceBeforePerturb + 500);

    const reconDrift = await apiJson(server, 'GET', '/api/v1/system/reconciliation', {
      cookie: cookieA2,
      workspaceId: personalWsId,
    });
    assert.equal(reconDrift.status, 200);
    assert.equal(reconDrift.json.data.readOnly, true);
    assert.equal(reconDrift.json.data.isConsistent, false);
    assert.equal(reconDrift.json.data.summary.accountsWithDrift, 1);
    assert.equal(reconDrift.json.data.summary.totalAbsoluteDrift, 500);
    assert.equal(
      reconDrift.json.data.accountChecks.find((a: any) => a.accountId === accountId)?.driftAmount,
      500
    );
    // Confirm read-only: reconciliation did NOT silently alter account balance
    assert.equal(hdfcRow.currentBalance, roundMoney4(exactBalanceBeforePerturb + 500));

    // 11. Validation error diagnostics: requestId, field issues, and PII-free server logs
    const capturedWarnings: string[] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => capturedWarnings.push(args.map(String).join(' '));
    try {
      const badValidation = await apiJson(server, 'POST', '/api/v1/transactions', {
        cookie: cookieA2,
        workspaceId: personalWsId,
        body: {
          accountId: 'pacc-invalid-client-id',
          type: 'EXPENSE',
          amount: -50,
          transactionDate: '2026-12-12',
          description: 'Sensitive Private Description 998877',
          notes: 'Secret Card 4111-1111-1111',
        },
      });
      assert.equal(badValidation.status, 400);
      assert.equal(badValidation.json.error.code, 'VALIDATION_ERROR');
      assert.ok(badValidation.json.meta.requestId);
      assert.equal(badValidation.headers['x-request-id'], badValidation.json.meta.requestId);
      assert.ok(Array.isArray(badValidation.json.error.details.issues));
      assert.ok(
        badValidation.json.error.details.issues.some((i: any) => i.field === 'accountId')
      );

      const logOutput = capturedWarnings.join('\n');
      assert.ok(logOutput.includes('[FinTrack:Validation]'));
      assert.ok(logOutput.includes(badValidation.json.meta.requestId));
      assert.ok(logOutput.includes('accountId'));
      // Verify zero PII / raw field values / session cookies leaked into diagnostic logs
      assert.equal(logOutput.includes('Sensitive Private Description 998877'), false);
      assert.equal(logOutput.includes('Secret Card 4111-1111-1111'), false);
      assert.equal(logOutput.includes(cookieA2), false);
    } finally {
      console.warn = origWarn;
    }
  } finally {
    setGeminiClientForTesting(null);
    setPrismaClientForTesting(null);
    setPrivateStorageRootForTesting(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
