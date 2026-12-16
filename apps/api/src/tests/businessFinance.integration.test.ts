import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { setPrismaClientForTesting } from '../config/database';
import { resetRateLimitersForTesting } from '../middleware/rateLimitMiddleware';
import { createApiApp } from '../server';
import { SESSION_COOKIE_NAME } from '../utils/security';

/**
 * Full in-memory relational Prisma adapter covering all 12 Business Finance Management modules
 * + Auth/RBAC + Multi-Company & Personal Workspace Isolation.
 */
function createBusinessFinancePrismaAdapter(): PrismaClient {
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
            createdAt: now,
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
            businessType: b.businessType ?? null,
            industry: b.industry ?? null,
            gstin: b.gstin ?? null,
            contactEmail: b.contactEmail ?? null,
            contactPhone: b.contactPhone ?? null,
            addressLine1: b.addressLine1 ?? null,
            city: b.city ?? null,
            countryCode: b.countryCode ?? 'IN',
            fiscalYearStartMonth: b.fiscalYearStartMonth ?? 4,
            createdAt: now,
            updatedAt: now,
          });
        }
        return { ...ws };
      },
      update: async ({ where, data }: any) => {
        const ws = workspaces.find((w) => w.id === where.id);
        Object.assign(ws, data);
        return { ...ws };
      },
    },

    business: {
      findUnique: async ({ where }: any) => {
        const b = businesses.find((x) => x.workspaceId === where.workspaceId);
        return b ? { ...b } : null;
      },
      update: async ({ where, data }: any) => {
        const b = businesses.find((x) => x.workspaceId === where.workspaceId);
        Object.assign(b, data);
        return { ...b };
      },
    },

    workspaceMember: {
      findUnique: async ({ where, include }: any) => {
        const m = where.workspaceId_userId
          ? members.find(
              (x) =>
                x.workspaceId === where.workspaceId_userId.workspaceId &&
                x.userId === where.workspaceId_userId.userId
            )
          : members.find((x) => x.id === where.id);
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
      findMany: async ({ where, include }: any) => {
        return members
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
            ...(include?.user
              ? {
                  user: {
                    ...users.find((u) => u.id === m.userId),
                    profile: profiles.find((p) => p.userId === m.userId) ?? null,
                  },
                }
              : {}),
          }));
      },
      create: async ({ data }: any) => {
        const now = new Date();
        const m = {
          id: nextId(),
          workspaceId: data.workspaceId,
          userId: data.userId,
          role: data.role,
          status: data.status ?? 'ACTIVE',
          joinedAt: now,
          createdAt: now,
          updatedAt: now,
        };
        members.push(m);
        return { ...m };
      },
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
        const m = { id: nextId(), ...create, joinedAt: new Date(), createdAt: new Date() };
        members.push(m);
        return { ...m };
      },
      update: async ({ where, data }: any) => {
        const m = members.find((x) => x.id === where.id);
        Object.assign(m, data);
        return { ...m };
      },
    },

    workspaceInvitation: {
      findFirst: async ({ where }: any) => {
        const inv = invitations.find(
          (i) =>
            (where.workspaceId === undefined || i.workspaceId === where.workspaceId) &&
            (where.email === undefined || i.email === where.email) &&
            (where.status === undefined || i.status === where.status) &&
            (where.id === undefined || i.id === where.id)
        );
        return inv ? { ...inv } : null;
      },
      findUnique: async ({ where, include }: any) => {
        const inv = invitations.find((i) =>
          where.tokenHash !== undefined ? i.tokenHash === where.tokenHash : i.id === where.id
        );
        if (!inv) return null;
        return {
          ...inv,
          ...(include?.workspace
            ? { workspace: workspaces.find((w) => w.id === inv.workspaceId) ?? null }
            : {}),
        };
      },
      findMany: async ({ where }: any) => {
        return invitations.filter(
          (i) =>
            (where.workspaceId === undefined || i.workspaceId === where.workspaceId) &&
            (where.status === undefined || i.status === where.status)
        );
      },
      create: async ({ data }: any) => {
        const inv = { id: nextId(), status: 'PENDING', ...data, createdAt: new Date() };
        invitations.push(inv);
        return { ...inv };
      },
      update: async ({ where, data }: any) => {
        const inv = invitations.find((i) => i.id === where.id);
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

    userSession: {
      create: async ({ data }: any) => {
        const s = { id: nextId(), ...data, revokedAt: null, lastSeenAt: new Date(), createdAt: new Date() };
        sessions.push(s);
        return { ...s };
      },
      findUnique: async ({ where, include }: any) => {
        const s = sessions.find((x) =>
          where.tokenHash !== undefined ? x.tokenHash === where.tokenHash : x.id === where.id
        );
        if (!s) return null;
        return {
          ...s,
          ...(include?.user
            ? {
                user: {
                  ...users.find((u) => u.id === s.userId),
                  profile: profiles.find((p) => p.userId === s.userId) ?? null,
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
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const s of sessions) {
          if (where.id !== undefined && s.id !== where.id) continue;
          if (where.userId !== undefined && s.userId !== where.userId) continue;
          Object.assign(s, data);
          count++;
        }
        return { count };
      },
    },

    authToken: {
      create: async ({ data }: any) => {
        const t = { id: nextId(), ...data, usedAt: null, createdAt: new Date() };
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

    account: {
      findMany: async ({ where }: any) =>
        accounts
          .filter(
            (a) =>
              (where.workspaceId === undefined || a.workspaceId === where.workspaceId) &&
              (where.isActive === undefined || a.isActive === where.isActive)
          )
          .map((a) => ({ ...a })),
      findFirst: async ({ where }: any) => {
        const a = accounts.find(
          (x) =>
            (where.id === undefined || x.id === where.id) &&
            (where.workspaceId === undefined || x.workspaceId === where.workspaceId) &&
            (where.isActive === undefined || x.isActive === where.isActive)
        );
        return a ? { ...a } : null;
      },
      create: async ({ data }: any) => {
        const a = {
          id: nextId(),
          workspaceId: data.workspaceId,
          name: data.name,
          institutionName: data.institutionName ?? null,
          accountType: data.accountType,
          maskedNumber: data.maskedNumber ?? null,
          currencyCode: data.currencyCode ?? 'INR',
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
        categories.filter((c) => c.workspaceId === where.workspaceId).map((c) => ({ ...c })),
      findFirst: async ({ where }: any) => {
        const c = categories.find(
          (x) =>
            (where.id === undefined || x.id === where.id) &&
            (where.workspaceId === undefined || x.workspaceId === where.workspaceId)
        );
        return c ? { ...c } : null;
      },
      create: async ({ data }: any) => {
        const c = { id: nextId(), ...data, isSystem: false, createdAt: new Date() };
        categories.push(c);
        return { ...c };
      },
    },

    transaction: {
      findMany: async ({ where, include }: any) =>
        transactions
          .filter((t) => {
            if (where.workspaceId !== undefined && t.workspaceId !== where.workspaceId) return false;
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
            return true;
          })
          .map((t) => ({
            ...t,
            ...(include?.category ? { category: categories.find((c) => c.id === t.categoryId) ?? null } : {}),
            ...(include?.account ? { account: accounts.find((a) => a.id === t.accountId) ?? null } : {}),
            ...(include?.attachments ? { attachments: [] } : {}),
          })),
      create: async ({ data, include }: any) => {
        const t = {
          id: nextId(),
          workspaceId: data.workspaceId,
          accountId: data.accountId,
          categoryId: data.categoryId ?? null,
          createdById: data.createdById ?? null,
          type: data.type,
          status: data.status ?? 'CLEARED',
          amount: Number(data.amount),
          transactionDate: new Date(data.transactionDate),
          description: data.description,
          counterparty: data.counterparty ?? null,
          notes: data.notes ?? null,
          isInternalTransfer: Boolean(data.isInternalTransfer),
          createdAt: new Date(),
        };
        transactions.push(t);
        return {
          ...t,
          ...(include?.category ? { category: categories.find((c) => c.id === t.categoryId) ?? null } : {}),
          ...(include?.account ? { account: accounts.find((a) => a.id === t.accountId) ?? null } : {}),
          ...(include?.attachments ? { attachments: [] } : {}),
        };
      },
      createMany: async ({ data }: any) => {
        for (const item of data) {
          transactions.push({
            id: nextId(),
            workspaceId: item.workspaceId,
            accountId: item.accountId,
            categoryId: item.categoryId ?? null,
            createdById: item.createdById ?? null,
            transferId: item.transferId ?? null,
            type: item.type,
            status: item.status ?? 'CLEARED',
            amount: Number(item.amount),
            transactionDate: new Date(item.transactionDate),
            description: item.description,
            counterparty: item.counterparty ?? null,
            notes: item.notes ?? null,
            isInternalTransfer: Boolean(item.isInternalTransfer),
            createdAt: new Date(),
          });
        }
        return { count: data.length };
      },
      aggregate: async ({ where }: any) => {
        const matched = transactions.filter((t) => {
          if (where.workspaceId !== undefined && t.workspaceId !== where.workspaceId) return false;
          if (where.categoryId !== undefined && t.categoryId !== where.categoryId) return false;
          if (where.type !== undefined && t.type !== where.type) return false;
          if (where.isInternalTransfer !== undefined && t.isInternalTransfer !== where.isInternalTransfer)
            return false;
          if (where.status?.not && t.status === where.status.not) return false;
          if (where.transactionDate) {
            const dt = new Date(t.transactionDate).getTime();
            if (where.transactionDate.gte && dt < new Date(where.transactionDate.gte).getTime())
              return false;
            if (where.transactionDate.lte && dt > new Date(where.transactionDate.lte).getTime())
              return false;
          }
          return true;
        });
        const sum = matched.reduce((acc, x) => acc + Number(x.amount), 0);
        return { _sum: { amount: sum } };
      },
    },

    transfer: {
      create: async ({ data }: any) => {
        const tr = { id: nextId(), ...data, createdAt: new Date() };
        transfers.push(tr);
        return { ...tr };
      },
    },

    customer: {
      findMany: async ({ where }: any) =>
        customers.filter((c) => c.workspaceId === where.workspaceId).map((c) => ({ ...c })),
      findFirst: async ({ where }: any) => {
        const c = customers.find(
          (x) => x.id === where.id && x.workspaceId === where.workspaceId
        );
        return c ? { ...c } : null;
      },
      create: async ({ data }: any) => {
        const c = { id: nextId(), ...data, isActive: true, createdAt: new Date() };
        customers.push(c);
        return { ...c };
      },
      update: async ({ where, data }: any) => {
        const c = customers.find((x) => x.id === where.id);
        Object.assign(c, data);
        return { ...c };
      },
    },

    vendor: {
      findMany: async ({ where }: any) =>
        vendors.filter((v) => v.workspaceId === where.workspaceId).map((v) => ({ ...v })),
      findFirst: async ({ where }: any) => {
        const v = vendors.find(
          (x) => x.id === where.id && x.workspaceId === where.workspaceId
        );
        return v ? { ...v } : null;
      },
      create: async ({ data }: any) => {
        const v = { id: nextId(), ...data, isActive: true, createdAt: new Date() };
        vendors.push(v);
        return { ...v };
      },
      update: async ({ where, data }: any) => {
        const v = vendors.find((x) => x.id === where.id);
        Object.assign(v, data);
        return { ...v };
      },
    },

    product: {
      findMany: async ({ where }: any) =>
        products.filter((p) => p.workspaceId === where.workspaceId).map((p) => ({ ...p })),
      findFirst: async ({ where }: any) => {
        const p = products.find(
          (x) => x.id === where.id && x.workspaceId === where.workspaceId
        );
        return p ? { ...p } : null;
      },
      create: async ({ data }: any) => {
        const p = { id: nextId(), ...data, isActive: data.isActive ?? true, createdAt: new Date() };
        products.push(p);
        return { ...p };
      },
      update: async ({ where, data }: any) => {
        const p = products.find((x) => x.id === where.id);
        Object.assign(p, data);
        return { ...p };
      },
    },

    invoice: {
      findMany: async ({ where, include }: any) =>
        invoices
          .filter((i) => {
            if (where.workspaceId !== undefined && i.workspaceId !== where.workspaceId) return false;
            if (where.customerId !== undefined && i.customerId !== where.customerId) return false;
            if (where.status?.in && !where.status.in.includes(i.status)) return false;
            return true;
          })
          .map((i) => ({
            ...i,
            ...(include?.customer ? { customer: customers.find((c) => c.id === i.customerId) ?? null } : {}),
            ...(include?.items ? { items: invoiceItems.filter((li) => li.invoiceId === i.id) } : {}),
            ...(include?.payments ? { payments: payments.filter((p) => p.invoiceId === i.id) } : {}),
          })),
      findFirst: async ({ where, include }: any) => {
        const i = invoices.find(
          (x) => x.id === where.id && x.workspaceId === where.workspaceId
        );
        if (!i) return null;
        return {
          ...i,
          ...(include?.customer ? { customer: customers.find((c) => c.id === i.customerId) ?? null } : {}),
          ...(include?.items ? { items: invoiceItems.filter((li) => li.invoiceId === i.id) } : {}),
          ...(include?.payments ? { payments: payments.filter((p) => p.invoiceId === i.id) } : {}),
        };
      },
      create: async ({ data, include }: any) => {
        const inv = {
          id: nextId(),
          workspaceId: data.workspaceId,
          customerId: data.customerId,
          invoiceNumber: data.invoiceNumber,
          issueDate: new Date(data.issueDate),
          dueDate: new Date(data.dueDate),
          status: data.status ?? 'SENT',
          subtotal: Number(data.subtotal),
          taxTotal: Number(data.taxTotal),
          discountTotal: Number(data.discountTotal ?? 0),
          totalAmount: Number(data.totalAmount),
          amountPaid: Number(data.amountPaid ?? 0),
          balanceDue: Number(data.balanceDue),
          notes: data.notes ?? null,
          createdAt: new Date(),
        };
        invoices.push(inv);
        if (data.items?.create) {
          for (const li of data.items.create) {
            invoiceItems.push({ id: nextId(), invoiceId: inv.id, ...li });
          }
        }
        return {
          ...inv,
          ...(include?.customer ? { customer: customers.find((c) => c.id === inv.customerId) ?? null } : {}),
          ...(include?.items ? { items: invoiceItems.filter((li) => li.invoiceId === inv.id) } : {}),
        };
      },
      update: async ({ where, data, include }: any) => {
        const inv = invoices.find((x) => x.id === where.id);
        const { items: _items, ...rest } = data;
        Object.assign(inv, rest);
        return {
          ...inv,
          ...(include?.customer ? { customer: customers.find((c) => c.id === inv.customerId) ?? null } : {}),
          ...(include?.items ? { items: invoiceItems.filter((li) => li.invoiceId === inv.id) } : {}),
          ...(include?.payments ? { payments: payments.filter((p) => p.invoiceId === inv.id) } : {}),
        };
      },
    },

    invoiceItem: {
      deleteMany: async ({ where }: any) => {
        let count = 0;
        for (let i = invoiceItems.length - 1; i >= 0; i--) {
          if (invoiceItems[i].invoiceId === where.invoiceId) {
            invoiceItems.splice(i, 1);
            count++;
          }
        }
        return { count };
      },
      createMany: async ({ data }: any) => {
        for (const li of data) {
          invoiceItems.push({ id: nextId(), ...li });
        }
        return { count: data.length };
      },
    },

    payment: {
      findMany: async ({ where, include }: any) =>
        payments
          .filter((p) => p.workspaceId === where.workspaceId)
          .map((p) => ({
            ...p,
            ...(include?.invoice ? { invoice: invoices.find((i) => i.id === p.invoiceId) ?? null } : {}),
            ...(include?.bill ? { bill: bills.find((b) => b.id === p.billId) ?? null } : {}),
            ...(include?.account ? { account: accounts.find((a) => a.id === p.accountId) ?? null } : {}),
          })),
      create: async ({ data }: any) => {
        const p = { id: nextId(), ...data, createdAt: new Date() };
        payments.push(p);
        return { ...p };
      },
    },

    bill: {
      findMany: async ({ where, include }: any) =>
        bills
          .filter((b) => {
            if (where.workspaceId !== undefined && b.workspaceId !== where.workspaceId) return false;
            if (where.vendorId !== undefined && b.vendorId !== where.vendorId) return false;
            if (where.status?.in && !where.status.in.includes(b.status)) return false;
            return true;
          })
          .map((b) => ({
            ...b,
            ...(include?.vendor ? { vendor: vendors.find((v) => v.id === b.vendorId) ?? null } : {}),
            ...(include?.payments ? { payments: payments.filter((p) => p.billId === b.id) } : {}),
          })),
      findFirst: async ({ where }: any) => {
        const b = bills.find((x) => x.id === where.id && x.workspaceId === where.workspaceId);
        return b ? { ...b } : null;
      },
      create: async ({ data, include }: any) => {
        const b = {
          id: nextId(),
          workspaceId: data.workspaceId,
          vendorId: data.vendorId ?? null,
          entryType: data.entryType ?? 'VENDOR_BILL',
          referenceNo: data.referenceNo ?? null,
          title: data.title,
          providerName: data.providerName,
          amount: Number(data.amount),
          dueDate: new Date(data.dueDate),
          autopay: Boolean(data.autopay),
          status: data.status ?? 'UPCOMING',
          paidAt: null,
          notes: data.notes ?? null,
          createdAt: new Date(),
        };
        bills.push(b);
        return {
          ...b,
          ...(include?.vendor ? { vendor: vendors.find((v) => v.id === b.vendorId) ?? null } : {}),
        };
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
            ...(include?.category ? { category: categories.find((c) => c.id === b.categoryId) ?? null } : {}),
          })),
      findFirst: async ({ where }: any) => {
        const b = budgets.find((x) => x.id === where.id && x.workspaceId === where.workspaceId);
        return b ? { ...b } : null;
      },
      create: async ({ data, include }: any) => {
        const b = { id: nextId(), ...data, createdAt: new Date() };
        budgets.push(b);
        return {
          ...b,
          ...(include?.category ? { category: categories.find((c) => c.id === b.categoryId) ?? null } : {}),
        };
      },
      update: async ({ where, data, include }: any) => {
        const b = budgets.find((x) => x.id === where.id);
        Object.assign(b, data);
        return {
          ...b,
          ...(include?.category ? { category: categories.find((c) => c.id === b.categoryId) ?? null } : {}),
        };
      },
    },

    asset: {
      findMany: async () => [],
    },
    liability: {
      findMany: async () => [],
    },
    aiInsight: {
      findMany: async () => [],
    },
    anomalyAlert: {
      findMany: async () => [],
    },
  };

  return db as unknown as PrismaClient;
}

async function httpJson(
  baseUrl: string,
  method: string,
  path: string,
  options: { cookie?: string; workspaceId?: string; body?: unknown } = {}
): Promise<{ status: number; data: any; setCookie?: string }> {
  const url = new URL(path, baseUrl);
  const payload = options.body !== undefined ? JSON.stringify(options.body) : undefined;

  return new Promise((resolve, reject) => {
    const req = http.request(
      url,
      {
        method,
        headers: {
          'X-Requested-With': 'FinTrack-Test',
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...(options.cookie ? { Cookie: options.cookie } : {}),
          ...(options.workspaceId ? { 'x-workspace-id': options.workspaceId } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let parsed: any = null;
          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
            parsed = raw;
          }
          const rawCookie = res.headers['set-cookie'];
          const cookieHeader = Array.isArray(rawCookie)
            ? rawCookie.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`))?.split(';')[0]
            : undefined;
          resolve({ status: res.statusCode ?? 0, data: parsed, setCookie: cookieHeader });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('Business Finance Modules 1–12: multi-company isolation, payment-backed invoices, internal transfers, P&L, cash flow & RBAC', async (t) => {
  resetRateLimitersForTesting();
  setPrismaClientForTesting(createBusinessFinancePrismaAdapter());

  const app = createApiApp();
  const server = app.listen(0);
  t.after(() => server.close());

  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  // 1. Register Owner + Personal Finance workspace
  const regOwner = await httpJson(baseUrl, 'POST', '/api/v1/auth/register', {
    body: {
      fullName: 'Aarav Founder',
      email: 'owner@fintrack.test',
      password: 'Password#2026!',
    },
  });
  assert.equal(regOwner.status, 201);
  const ownerCookie = regOwner.setCookie!;
  const personalWorkspaceId = String(regOwner.data.data.defaultWorkspace.id);

  // Personal workspace MUST be rejected on Business-only routes
  const personalBlocked = await httpJson(baseUrl, 'GET', '/api/v1/customers', {
    cookie: ownerCookie,
    workspaceId: personalWorkspaceId,
  });
  assert.equal(personalBlocked.status, 403);

  // 2. Module 1: Create Company A & Company B + Update Company A profile
  const compA = await httpJson(baseUrl, 'POST', '/api/v1/businesses', {
    cookie: ownerCookie,
    body: {
      legalName: 'Alpha Cloud Systems Pvt Ltd',
      displayName: 'Alpha Cloud Systems',
      businessType: 'Private Limited',
      industry: 'SaaS',
      gstin: '29AABCA1111R1Z5',
      contactEmail: 'finance@alphacloud.test',
      contactPhone: '+91 80 4123 1111',
      currencyCode: 'INR',
      fiscalYearStartMonth: 4,
    },
  });
  assert.equal(compA.status, 201);
  const wsA = String(compA.data.data.id);

  const compB = await httpJson(baseUrl, 'POST', '/api/v1/businesses', {
    cookie: ownerCookie,
    body: {
      legalName: 'Beta Logistics LLP',
      displayName: 'Beta Logistics',
      businessType: 'LLP',
      industry: 'Logistics',
      currencyCode: 'INR',
    },
  });
  assert.equal(compB.status, 201);
  const wsB = String(compB.data.data.id);

  const patchA = await httpJson(baseUrl, 'PATCH', `/api/v1/businesses/${wsA}`, {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      displayName: 'Alpha Cloud Systems HQ',
      contactEmail: 'cfo@alphacloud.test',
      fiscalYearStartMonth: 1,
    },
  });
  assert.equal(patchA.status, 200);
  assert.equal(patchA.data.data.contactEmail, 'cfo@alphacloud.test');

  // 3. Module 2: Create Bank + Cash accounts in Company A
  const accBank = await httpJson(baseUrl, 'POST', '/api/v1/accounts', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      name: 'HDFC Business Current',
      institution: 'HDFC Bank',
      accountType: 'BUSINESS_CURRENT',
      currencyCode: 'INR',
      openingBalance: 500000,
    },
  });
  assert.equal(accBank.status, 201);
  const bankAccId = String(accBank.data.data.id);

  const accCash = await httpJson(baseUrl, 'POST', '/api/v1/accounts', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      name: 'Office Petty Cash',
      institution: 'Office Vault',
      accountType: 'CASH',
      currencyCode: 'INR',
      openingBalance: 25000,
    },
  });
  assert.equal(accCash.status, 201);
  const cashAccId = String(accCash.data.data.id);

  // 4. Module 3: Record Revenue, Expense & Internal Account Transfer in Company A
  const revTx = await httpJson(baseUrl, 'POST', '/api/v1/transactions', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      accountId: bankAccId,
      type: 'INCOME',
      amount: 180000,
      transactionDate: '2026-11-10',
      description: 'Enterprise Subscription Billing',
      counterparty: 'Acme Retail',
    },
  });
  assert.equal(revTx.status, 201);

  const expTx = await httpJson(baseUrl, 'POST', '/api/v1/transactions', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      accountId: bankAccId,
      type: 'EXPENSE',
      amount: 60000,
      transactionDate: '2026-11-12',
      description: 'Engineering Payroll',
      counterparty: 'Team Payroll',
    },
  });
  assert.equal(expTx.status, 201);

  const xfer = await httpJson(baseUrl, 'POST', '/api/v1/transactions/transfers', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      fromAccountId: bankAccId,
      toAccountId: cashAccId,
      amount: 40000,
      transferDate: '2026-11-14',
      description: 'Petty cash replenishment',
    },
  });
  assert.equal(xfer.status, 201);

  // 5. Module 4 & 5: Customers, Vendors, Products in Company A
  const custA = await httpJson(baseUrl, 'POST', '/api/v1/customers', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: { name: 'Horizon FinServ', email: 'ap@horizon.test', gstin: '27AABCH1111N1Z1' },
  });
  assert.equal(custA.status, 201);
  const custAId = String(custA.data.data.id);

  const vendA = await httpJson(baseUrl, 'POST', '/api/v1/vendors', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: { name: 'AWS Cloud India', email: 'billing@aws.test', gstin: '29AAACA1111A1Z1' },
  });
  assert.equal(vendA.status, 201);
  const vendAId = String(vendA.data.data.id);

  const prodA = await httpJson(baseUrl, 'POST', '/api/v1/products', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      sku: 'SAAS-ENT',
      name: 'Enterprise Cloud Suite',
      itemType: 'SUBSCRIPTION',
      unitPrice: 50000,
      taxRatePct: 18,
    },
  });
  assert.equal(prodA.status, 201);
  const prodAId = String(prodA.data.data.id);

  // Multi-company isolation check: Company B MUST see zero of Company A's records and fail on editing Company A's customer
  const listCustB = await httpJson(baseUrl, 'GET', '/api/v1/customers', {
    cookie: ownerCookie,
    workspaceId: wsB,
  });
  assert.equal(listCustB.status, 200);
  assert.equal(listCustB.data.data.length, 0);

  const crossEditCustomer = await httpJson(baseUrl, 'PATCH', `/api/v1/customers/${custAId}`, {
    cookie: ownerCookie,
    workspaceId: wsB,
    body: { name: 'Hijacked' },
  });
  assert.equal(crossEditCustomer.status, 404);

  // 6. Modules 6 & 7: Multi-line Invoice -> Block direct PAID -> Partial Payment -> Block Overpayment -> Final Payment -> Block Duplicate
  const futureDueDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const invRes = await httpJson(baseUrl, 'POST', '/api/v1/invoices', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      customerId: custAId,
      invoiceNumber: 'INV-2026-01',
      issueDate: '2026-11-15',
      dueDate: futureDueDate,
      discountTotal: 4000,
      items: [
        {
          productId: prodAId,
          description: 'Enterprise Cloud Suite',
          quantity: 2,
          unitPrice: 50000,
          taxRatePct: 18,
        },
      ],
    },
  });
  assert.equal(invRes.status, 201);
  const invId = String(invRes.data.data.id);
  // Subtotal = 100,000, Tax = 18,000, Discount = 4,000 => Total = 114,000
  assert.equal(Number(invRes.data.data.totalAmount), 114000);
  assert.equal(invRes.data.data.status, 'SENT');

  // Hard rule: MUST NOT allow marking invoice PAID via PATCH without a payment
  const illegalMarkPaid = await httpJson(baseUrl, 'PATCH', `/api/v1/invoices/${invId}`, {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: { status: 'PAID' },
  });
  assert.equal(illegalMarkPaid.status, 400);

  // Partial payment of 40,000 => PARTIALLY_PAID, balanceDue = 74,000
  const pay1 = await httpJson(baseUrl, 'POST', '/api/v1/payments', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      accountId: bankAccId,
      invoiceId: invId,
      direction: 'INBOUND',
      paymentMethod: 'BANK_TRANSFER',
      amount: 40000,
      paymentDate: '2026-11-16',
      referenceNo: 'UTR-PARTIAL-1',
    },
  });
  assert.equal(pay1.status, 201);

  const invAfterPay1 = await httpJson(baseUrl, 'GET', `/api/v1/invoices/${invId}`, {
    cookie: ownerCookie,
    workspaceId: wsA,
  });
  assert.equal(invAfterPay1.status, 200);
  assert.equal(invAfterPay1.data.data.status, 'PARTIALLY_PAID');
  assert.equal(Number(invAfterPay1.data.data.balanceDue), 74000);

  // Overpayment guard (80,000 > 74,000) => 400
  const overpay = await httpJson(baseUrl, 'POST', '/api/v1/payments', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      accountId: bankAccId,
      invoiceId: invId,
      direction: 'INBOUND',
      paymentMethod: 'UPI',
      amount: 80000,
      paymentDate: '2026-11-17',
    },
  });
  assert.equal(overpay.status, 400);

  // Remaining full payment of 74,000 => PAID, balanceDue = 0
  const pay2 = await httpJson(baseUrl, 'POST', '/api/v1/payments', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      accountId: bankAccId,
      invoiceId: invId,
      direction: 'INBOUND',
      paymentMethod: 'BANK_TRANSFER',
      amount: 74000,
      paymentDate: '2026-11-18',
      referenceNo: 'UTR-FINAL-2',
    },
  });
  assert.equal(pay2.status, 201);

  const invSettled = await httpJson(baseUrl, 'GET', `/api/v1/invoices/${invId}`, {
    cookie: ownerCookie,
    workspaceId: wsA,
  });
  assert.equal(invSettled.data.data.status, 'PAID');
  assert.equal(Number(invSettled.data.data.balanceDue), 0);

  // Duplicate payment on already PAID invoice => 409
  const dupPay = await httpJson(baseUrl, 'POST', '/api/v1/payments', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      accountId: bankAccId,
      invoiceId: invId,
      direction: 'INBOUND',
      paymentMethod: 'BANK_TRANSFER',
      amount: 1000,
      paymentDate: '2026-11-19',
    },
  });
  assert.equal(dupPay.status, 409);

  // 7. Module 8: Vendor Bill + Purchase Entry + Vendor History
  const billRes = await httpJson(baseUrl, 'POST', '/api/v1/bills', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      vendorId: vendAId,
      entryType: 'PURCHASE',
      referenceNo: 'PO-2026-99',
      title: 'GPU Server Rack Purchase',
      providerName: 'AWS Cloud India',
      amount: 35000,
      dueDate: '2026-12-10',
    },
  });
  assert.equal(billRes.status, 201);

  const vendHistory = await httpJson(baseUrl, 'GET', `/api/v1/vendors/${vendAId}/history`, {
    cookie: ownerCookie,
    workspaceId: wsA,
  });
  assert.equal(vendHistory.status, 200);
  assert.equal(vendHistory.data.data.summary.outstandingTotal, 35000);

  // 8. Module 9: Business Budgets (Department & Revenue Target)
  const revTargetRes = await httpJson(baseUrl, 'POST', '/api/v1/budgets', {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: {
      name: 'Nov Revenue Target',
      scope: 'REVENUE_TARGET',
      scopeLabel: 'Monthly ARR',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      limitAmount: 300000,
    },
  });
  assert.equal(revTargetRes.status, 201);

  const budgetsList = await httpJson(baseUrl, 'GET', '/api/v1/budgets', {
    cookie: ownerCookie,
    workspaceId: wsA,
  });
  assert.equal(budgetsList.status, 200);
  assert.equal(budgetsList.data.data.length, 1);
  // Revenue = 180,000 + 40,000 (pay1) + 74,000 (pay2) = 294,000 (internal 40k transfer excluded!)
  assert.equal(budgetsList.data.data[0].spentAmount, 294000);

  // 9. Modules 10 & 11: Profit & Loss (with adjustments) + Business Cash Flow (excluding transfers)
  const pnlRes = await httpJson(
    baseUrl,
    'GET',
    '/api/v1/reports/profit-loss?from=2026-11-01&to=2026-11-30&depreciation=4000&taxProvision=20000',
    { cookie: ownerCookie, workspaceId: wsA }
  );
  assert.equal(pnlRes.status, 200);
  assert.equal(pnlRes.data.data.revenue, 294000);
  assert.equal(pnlRes.data.data.expenses, 60000);
  assert.equal(pnlRes.data.data.operatingProfit, 234000);
  assert.equal(pnlRes.data.data.netProfit, 210000);
  assert.equal(pnlRes.data.data.excludedInternalTransferVolume, 80000); // 2 legs of 40k

  const cfRes = await httpJson(
    baseUrl,
    'GET',
    '/api/v1/reports/cash-flow?from=2026-11-01&to=2026-11-30',
    { cookie: ownerCookie, workspaceId: wsA }
  );
  assert.equal(cfRes.status, 200);
  assert.equal(cfRes.data.data.cashInflows, 294000);
  assert.equal(cfRes.data.data.cashOutflows, 60000);
  assert.equal(cfRes.data.data.receivables, 0);
  assert.equal(cfRes.data.data.payables, 35000);
  assert.equal(cfRes.data.data.currentCashBalance, 759000); // 525k opening + 294k - 60k (transfers net 0)

  // Company B P&L MUST be strictly 0 (zero leakage from Company A)
  const pnlB = await httpJson(
    baseUrl,
    'GET',
    '/api/v1/reports/profit-loss?from=2026-11-01&to=2026-11-30',
    { cookie: ownerCookie, workspaceId: wsB }
  );
  assert.equal(pnlB.status, 200);
  assert.equal(pnlB.data.data.revenue, 0);
  assert.equal(pnlB.data.data.expenses, 0);

  // 10. Module 12: Invite Employee to Company A -> Employee can READ Company A, CANNOT write invoices, CANNOT read Company B or Owner's Personal Finance
  const regEmp = await httpJson(baseUrl, 'POST', '/api/v1/auth/register', {
    body: {
      fullName: 'Riya Employee',
      email: 'emp@alphacloud.test',
      password: 'Password#2026!',
    },
  });
  assert.equal(regEmp.status, 201);
  const empCookie = regEmp.setCookie!;

  const inviteRes = await httpJson(baseUrl, 'POST', `/api/v1/workspaces/${wsA}/invitations`, {
    cookie: ownerCookie,
    workspaceId: wsA,
    body: { email: 'emp@alphacloud.test', role: 'EMPLOYEE' },
  });
  assert.equal(inviteRes.status, 201);
  const inviteToken = inviteRes.data.data.inviteToken;

  const acceptRes = await httpJson(baseUrl, 'POST', '/api/v1/workspaces/invitations/accept', {
    cookie: empCookie,
    body: { token: inviteToken },
  });
  assert.equal(acceptRes.status, 200);

  // Employee can read Company A cash flow
  const empReadA = await httpJson(baseUrl, 'GET', '/api/v1/reports/cash-flow', {
    cookie: empCookie,
    workspaceId: wsA,
  });
  assert.equal(empReadA.status, 200);

  // Employee CANNOT create invoices in Company A (403)
  const empWriteInv = await httpJson(baseUrl, 'POST', '/api/v1/invoices', {
    cookie: empCookie,
    workspaceId: wsA,
    body: {
      customerId: custAId,
      invoiceNumber: 'INV-UNAUTH',
      issueDate: '2026-11-20',
      dueDate: '2026-12-20',
      items: [{ description: 'Unauthorized', quantity: 1, unitPrice: 100, taxRatePct: 0 }],
    },
  });
  assert.equal(empWriteInv.status, 403);

  // Employee CANNOT read Company B (403) or Owner's Personal Finance workspace (403)
  const empReadB = await httpJson(baseUrl, 'GET', '/api/v1/reports/cash-flow', {
    cookie: empCookie,
    workspaceId: wsB,
  });
  assert.equal(empReadB.status, 403);

  const empReadOwnerPersonal = await httpJson(baseUrl, 'GET', '/api/v1/accounts', {
    cookie: empCookie,
    workspaceId: personalWorkspaceId,
  });
  assert.equal(empReadOwnerPersonal.status, 403);
});
