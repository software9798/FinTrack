import type { Prisma } from '@prisma/client';
import { getPrismaClient } from '../config/database';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/appError';
import {
  classifyBillStatus,
  computeBudgetUtilization,
  computePersonalNetWorth,
  roundMoney4,
  toMoneyNumber,
} from '../utils/ledgerMath';

/* ---- BUDGETS ---- */

export async function listBudgets(workspaceId: bigint) {
  const prisma = getPrismaClient();
  const budgets = await prisma.budget.findMany({
    where: { workspaceId },
    include: { category: { select: { id: true, name: true, colorHex: true } } },
    orderBy: [{ periodStart: 'desc' }, { id: 'desc' }],
  });

  // Compute live non-transfer EXPENSE spend (or INCOME for REVENUE_TARGET) per budget period
  const enriched = await Promise.all(
    budgets.map(async (b) => {
      const isRevenueTarget = b.scope === 'REVENUE_TARGET';
      const agg = await prisma.transaction.aggregate({
        where: {
          workspaceId,
          ...(b.categoryId ? { categoryId: b.categoryId } : {}),
          type: isRevenueTarget ? 'INCOME' : 'EXPENSE',
          isInternalTransfer: false,
          status: { not: 'VOID' },
          transactionDate: { gte: b.periodStart, lte: b.periodEnd },
        },
        _sum: { amount: true },
      });
      const spent = agg._sum.amount ? toMoneyNumber(agg._sum.amount) : 0;
      const limit = toMoneyNumber(b.limitAmount);
      const metrics = computeBudgetUtilization(limit, spent, b.alertThresholdPct);
      return {
        ...b,
        ...metrics,
        actualAmount: spent,
      };
    })
  );

  return enriched;
}

export async function createBudget(
  workspaceId: bigint,
  input: {
    categoryId?: bigint;
    name: string;
    scope?: 'DEPARTMENT' | 'OPERATING' | 'PROJECT' | 'REVENUE_TARGET';
    scopeLabel?: string;
    periodType: 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
    periodStart: Date;
    periodEnd: Date;
    limitAmount: number;
    currencyCode: string;
    alertThresholdPct: number;
  }
) {
  const prisma = getPrismaClient();
  if (input.periodEnd.getTime() < input.periodStart.getTime()) {
    throw new BadRequestError('Budget periodEnd must be on or after periodStart.');
  }
  if (input.categoryId) {
    const cat = await prisma.category.findFirst({
      where: { id: input.categoryId, workspaceId },
    });
    if (!cat) throw new BadRequestError('Category does not belong to this workspace.');
  }

  return prisma.budget.create({
    data: {
      workspaceId,
      categoryId: input.categoryId,
      name: input.name,
      scope: input.scope ?? 'OPERATING',
      scopeLabel: input.scopeLabel,
      periodType: input.periodType,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      limitAmount: roundMoney4(input.limitAmount),
      currencyCode: input.currencyCode,
      alertThresholdPct: input.alertThresholdPct,
    },
    include: { category: true },
  });
}

export async function updateBudget(
  workspaceId: bigint,
  budgetId: bigint,
  patch: {
    name?: string;
    scope?: 'DEPARTMENT' | 'OPERATING' | 'PROJECT' | 'REVENUE_TARGET';
    scopeLabel?: string | null;
    categoryId?: bigint | null;
    limitAmount?: number;
    alertThresholdPct?: number;
    periodStart?: Date;
    periodEnd?: Date;
  }
) {
  const prisma = getPrismaClient();
  const existing = await prisma.budget.findFirst({
    where: { id: budgetId, workspaceId },
  });
  if (!existing) throw new NotFoundError('Budget not found in this workspace.');

  if (patch.categoryId) {
    const cat = await prisma.category.findFirst({
      where: { id: patch.categoryId, workspaceId },
    });
    if (!cat) throw new BadRequestError('Category does not belong to this workspace.');
  }

  const nextStart = patch.periodStart ?? existing.periodStart;
  const nextEnd = patch.periodEnd ?? existing.periodEnd;
  if (nextEnd.getTime() < nextStart.getTime()) {
    throw new BadRequestError('Budget periodEnd must be on or after periodStart.');
  }

  return prisma.budget.update({
    where: { id: existing.id },
    data: {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.scope !== undefined ? { scope: patch.scope } : {}),
      ...(patch.scopeLabel !== undefined ? { scopeLabel: patch.scopeLabel } : {}),
      ...(patch.categoryId !== undefined ? { categoryId: patch.categoryId } : {}),
      ...(patch.limitAmount !== undefined ? { limitAmount: roundMoney4(patch.limitAmount) } : {}),
      ...(patch.alertThresholdPct !== undefined
        ? { alertThresholdPct: patch.alertThresholdPct }
        : {}),
      ...(patch.periodStart !== undefined ? { periodStart: patch.periodStart } : {}),
      ...(patch.periodEnd !== undefined ? { periodEnd: patch.periodEnd } : {}),
    },
    include: { category: true },
  });
}

export async function deleteBudget(workspaceId: bigint, budgetId: bigint) {
  const prisma = getPrismaClient();
  const deleted = await prisma.budget.deleteMany({
    where: { id: budgetId, workspaceId },
  });
  if (deleted.count === 0) throw new NotFoundError('Budget not found in this workspace.');
}

/* ---- SAVINGS GOALS ---- */

export async function listGoals(workspaceId: bigint, includeArchived = true) {
  const prisma = getPrismaClient();
  return prisma.savingsGoal.findMany({
    where: {
      workspaceId,
      ...(includeArchived ? {} : { status: { not: 'ARCHIVED' } }),
    },
    include: { linkedAccount: { select: { id: true, name: true } } },
    orderBy: [{ featured: 'desc' }, { targetDate: 'asc' }],
  });
}

export async function createGoal(
  workspaceId: bigint,
  input: {
    linkedAccountId?: bigint;
    title: string;
    category: string;
    targetAmount: number;
    currentAmount: number;
    monthlyContribution: number;
    currencyCode: string;
    targetDate: Date;
    featured: boolean;
  }
) {
  const prisma = getPrismaClient();
  if (input.linkedAccountId) {
    const acc = await prisma.account.findFirst({
      where: { id: input.linkedAccountId, workspaceId, isActive: true },
    });
    if (!acc) throw new BadRequestError('Linked account not found in this workspace.');
  }

  return prisma.savingsGoal.create({
    data: {
      workspaceId,
      linkedAccountId: input.linkedAccountId,
      title: input.title,
      category: input.category,
      targetAmount: roundMoney4(input.targetAmount),
      currentAmount: roundMoney4(input.currentAmount),
      monthlyContribution: roundMoney4(input.monthlyContribution),
      currencyCode: input.currencyCode,
      targetDate: input.targetDate,
      featured: input.featured,
      status: input.currentAmount >= input.targetAmount ? 'COMPLETED' : 'ACTIVE',
    },
  });
}

export async function updateGoal(
  workspaceId: bigint,
  goalId: bigint,
  patch: {
    linkedAccountId?: bigint | null;
    title?: string;
    category?: string;
    targetAmount?: number;
    monthlyContribution?: number;
    targetDate?: Date;
    status?: 'ACTIVE' | 'COMPLETED' | 'PAUSED' | 'ARCHIVED';
    featured?: boolean;
  }
) {
  const prisma = getPrismaClient();
  const existing = await prisma.savingsGoal.findFirst({
    where: { id: goalId, workspaceId },
  });
  if (!existing) throw new NotFoundError('Savings goal not found in this workspace.');

  return prisma.savingsGoal.update({
    where: { id: existing.id },
    data: {
      ...(patch.linkedAccountId !== undefined ? { linkedAccountId: patch.linkedAccountId } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.targetAmount !== undefined
        ? { targetAmount: roundMoney4(patch.targetAmount) }
        : {}),
      ...(patch.monthlyContribution !== undefined
        ? { monthlyContribution: roundMoney4(patch.monthlyContribution) }
        : {}),
      ...(patch.targetDate !== undefined ? { targetDate: patch.targetDate } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.featured !== undefined ? { featured: patch.featured } : {}),
    },
  });
}

export async function completeGoal(workspaceId: bigint, userId: bigint, goalId: bigint) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await tx.savingsGoal.findFirst({
      where: { id: goalId, workspaceId },
    });
    if (!existing) throw new NotFoundError('Savings goal not found in this workspace.');

    const updated = await tx.savingsGoal.update({
      where: { id: existing.id },
      data: { status: 'COMPLETED' },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'GOAL_COMPLETED',
        entityType: 'SavingsGoal',
        entityId: existing.id.toString(),
      },
    });
    return updated;
  });
}

export async function archiveGoal(workspaceId: bigint, userId: bigint, goalId: bigint) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await tx.savingsGoal.findFirst({
      where: { id: goalId, workspaceId },
    });
    if (!existing) throw new NotFoundError('Savings goal not found in this workspace.');

    const updated = await tx.savingsGoal.update({
      where: { id: existing.id },
      data: { status: 'ARCHIVED', featured: false },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'GOAL_ARCHIVED',
        entityType: 'SavingsGoal',
        entityId: existing.id.toString(),
      },
    });
    return updated;
  });
}

export async function contributeToGoal(
  workspaceId: bigint,
  userId: bigint,
  goalId: bigint,
  input: { amount: number; fromAccountId?: bigint }
) {
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const goal = await tx.savingsGoal.findFirst({
      where: { id: goalId, workspaceId },
    });
    if (!goal) throw new NotFoundError('Savings goal not found in this workspace.');
    if (goal.status === 'ARCHIVED') {
      throw new BadRequestError('Cannot contribute to an archived savings goal.');
    }

    const add = roundMoney4(input.amount);
    const nextCurrent = roundMoney4(toMoneyNumber(goal.currentAmount) + add);
    const target = toMoneyNumber(goal.targetAmount);

    if (input.fromAccountId) {
      const source = await tx.account.findFirst({
        where: { id: input.fromAccountId, workspaceId, isActive: true },
      });
      if (!source) throw new NotFoundError('Source account not found in this workspace.');
      const nextSourceBal = roundMoney4(toMoneyNumber(source.currentBalance) - add);
      await tx.account.update({
        where: { id: source.id },
        data: { currentBalance: nextSourceBal },
      });
    }

    const updated = await tx.savingsGoal.update({
      where: { id: goal.id },
      data: {
        currentAmount: nextCurrent,
        status: nextCurrent >= target ? 'COMPLETED' : 'ACTIVE',
      },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'GOAL_CONTRIBUTION',
        entityType: 'SavingsGoal',
        entityId: goal.id.toString(),
        afterJson: { contributed: add, currentAmount: nextCurrent },
      },
    });

    return updated;
  });
}

/* ---- ASSETS & LIABILITIES ---- */

export async function listAssets(workspaceId: bigint) {
  const prisma = getPrismaClient();
  return prisma.asset.findMany({
    where: { workspaceId },
    orderBy: { currentValue: 'desc' },
  });
}

export async function createAsset(
  workspaceId: bigint,
  input: {
    name: string;
    assetType: 'REAL_ESTATE' | 'INVESTMENT' | 'VEHICLE' | 'CASH_EQUIVALENT' | 'EQUIPMENT' | 'OTHER';
    currentValue: number;
    purchaseValue?: number;
    currencyCode: string;
    liquidity: string;
    valuationDate: Date;
    notes?: string;
  }
) {
  const prisma = getPrismaClient();
  return prisma.asset.create({
    data: {
      workspaceId,
      name: input.name,
      assetType: input.assetType,
      currentValue: roundMoney4(input.currentValue),
      purchaseValue: input.purchaseValue !== undefined ? roundMoney4(input.purchaseValue) : undefined,
      currencyCode: input.currencyCode,
      liquidity: input.liquidity,
      valuationDate: input.valuationDate,
      notes: input.notes,
    },
  });
}

export async function updateAsset(
  workspaceId: bigint,
  assetId: bigint,
  patch: {
    name?: string;
    assetType?: 'REAL_ESTATE' | 'INVESTMENT' | 'VEHICLE' | 'CASH_EQUIVALENT' | 'EQUIPMENT' | 'OTHER';
    currentValue?: number;
    purchaseValue?: number | null;
    liquidity?: string;
    valuationDate?: Date;
    notes?: string | null;
  }
) {
  const prisma = getPrismaClient();
  const existing = await prisma.asset.findFirst({
    where: { id: assetId, workspaceId },
  });
  if (!existing) throw new NotFoundError('Asset not found in this workspace.');

  return prisma.asset.update({
    where: { id: existing.id },
    data: {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.assetType !== undefined ? { assetType: patch.assetType } : {}),
      ...(patch.currentValue !== undefined ? { currentValue: roundMoney4(patch.currentValue) } : {}),
      ...(patch.purchaseValue !== undefined
        ? { purchaseValue: patch.purchaseValue === null ? null : roundMoney4(patch.purchaseValue) }
        : {}),
      ...(patch.liquidity !== undefined ? { liquidity: patch.liquidity } : {}),
      ...(patch.valuationDate !== undefined ? { valuationDate: patch.valuationDate } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
    },
  });
}

export async function deleteAsset(workspaceId: bigint, assetId: bigint) {
  const prisma = getPrismaClient();
  const res = await prisma.asset.deleteMany({ where: { id: assetId, workspaceId } });
  if (res.count === 0) throw new NotFoundError('Asset not found in this workspace.');
}

export async function listLiabilities(workspaceId: bigint) {
  const prisma = getPrismaClient();
  return prisma.liability.findMany({
    where: { workspaceId },
    orderBy: { outstandingBalance: 'desc' },
  });
}

export async function createLiability(
  workspaceId: bigint,
  input: {
    name: string;
    liabilityType: 'MORTGAGE' | 'LOAN' | 'CREDIT_LINE' | 'TAX_PAYABLE' | 'OTHER';
    principalAmount: number;
    outstandingBalance: number;
    interestRate?: number;
    currencyCode: string;
    dueDate?: Date;
    lenderName?: string;
    notes?: string;
  }
) {
  const prisma = getPrismaClient();
  return prisma.liability.create({
    data: {
      workspaceId,
      name: input.name,
      liabilityType: input.liabilityType,
      principalAmount: roundMoney4(input.principalAmount),
      outstandingBalance: roundMoney4(input.outstandingBalance),
      interestRate: input.interestRate,
      currencyCode: input.currencyCode,
      dueDate: input.dueDate,
      lenderName: input.lenderName,
      notes: input.notes,
    },
  });
}

export async function updateLiability(
  workspaceId: bigint,
  liabilityId: bigint,
  patch: {
    name?: string;
    liabilityType?: 'MORTGAGE' | 'LOAN' | 'CREDIT_LINE' | 'TAX_PAYABLE' | 'OTHER';
    principalAmount?: number;
    outstandingBalance?: number;
    interestRate?: number | null;
    dueDate?: Date | null;
    lenderName?: string | null;
    notes?: string | null;
  }
) {
  const prisma = getPrismaClient();
  const existing = await prisma.liability.findFirst({
    where: { id: liabilityId, workspaceId },
  });
  if (!existing) throw new NotFoundError('Liability not found in this workspace.');

  return prisma.liability.update({
    where: { id: existing.id },
    data: {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.liabilityType !== undefined ? { liabilityType: patch.liabilityType } : {}),
      ...(patch.principalAmount !== undefined
        ? { principalAmount: roundMoney4(patch.principalAmount) }
        : {}),
      ...(patch.outstandingBalance !== undefined
        ? { outstandingBalance: roundMoney4(patch.outstandingBalance) }
        : {}),
      ...(patch.interestRate !== undefined ? { interestRate: patch.interestRate } : {}),
      ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
      ...(patch.lenderName !== undefined ? { lenderName: patch.lenderName } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
    },
  });
}

export async function deleteLiability(workspaceId: bigint, liabilityId: bigint) {
  const prisma = getPrismaClient();
  const res = await prisma.liability.deleteMany({ where: { id: liabilityId, workspaceId } });
  if (res.count === 0) throw new NotFoundError('Liability not found in this workspace.');
}

export async function getNetWorthSummary(workspaceId: bigint) {
  const prisma = getPrismaClient();
  const [accounts, assets, liabilities] = await Promise.all([
    prisma.account.findMany({ where: { workspaceId, isActive: true } }),
    prisma.asset.findMany({ where: { workspaceId } }),
    prisma.liability.findMany({ where: { workspaceId } }),
  ]);

  return computePersonalNetWorth({ accounts, assets, liabilities });
}

/* ---- BILLS ---- */

export async function listBills(workspaceId: bigint) {
  const prisma = getPrismaClient();
  const rows = await prisma.bill.findMany({
    where: { workspaceId, status: { not: 'CANCELLED' } },
    include: {
      vendor: { select: { id: true, name: true, companyName: true } },
      category: { select: { id: true, name: true } },
      account: { select: { id: true, name: true } },
    },
    orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
  });

  const now = new Date();
  return rows.map((bill) => ({
    ...bill,
    computedStatus: classifyBillStatus(bill.dueDate, bill.paidAt, bill.status, now),
  }));
}

export async function createBill(
  workspaceId: bigint,
  input: {
    vendorId?: bigint;
    categoryId?: bigint;
    accountId?: bigint;
    entryType?: 'VENDOR_BILL' | 'PURCHASE';
    referenceNo?: string;
    title: string;
    providerName: string;
    amount: number;
    currencyCode: string;
    dueDate: Date;
    recurrence: 'ONCE' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
    autopay: boolean;
    notes?: string;
  }
) {
  const prisma = getPrismaClient();
  if (input.vendorId) {
    const vendor = await prisma.vendor.findFirst({
      where: { id: input.vendorId, workspaceId },
    });
    if (!vendor) throw new BadRequestError('Vendor does not belong to this business workspace.');
  }
  const initialStatus = classifyBillStatus(input.dueDate, null, 'UPCOMING');
  return prisma.bill.create({
    data: {
      workspaceId,
      vendorId: input.vendorId,
      categoryId: input.categoryId,
      accountId: input.accountId,
      entryType: input.entryType ?? 'VENDOR_BILL',
      referenceNo: input.referenceNo,
      title: input.title,
      providerName: input.providerName,
      amount: roundMoney4(input.amount),
      currencyCode: input.currencyCode,
      dueDate: input.dueDate,
      recurrence: input.recurrence,
      status: initialStatus,
      autopay: input.autopay,
      notes: input.notes,
    },
    include: {
      vendor: { select: { id: true, name: true, companyName: true } },
    },
  });
}

export async function updateBill(
  workspaceId: bigint,
  billId: bigint,
  patch: {
    entryType?: 'VENDOR_BILL' | 'PURCHASE';
    referenceNo?: string | null;
    title?: string;
    providerName?: string;
    amount?: number;
    dueDate?: Date;
    recurrence?: 'ONCE' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
    autopay?: boolean;
    notes?: string | null;
  }
) {
  const prisma = getPrismaClient();
  const existing = await prisma.bill.findFirst({
    where: { id: billId, workspaceId },
  });
  if (!existing) throw new NotFoundError('Bill not found in this workspace.');
  if (existing.status === 'PAID' && (patch.amount !== undefined || patch.dueDate !== undefined)) {
    throw new BadRequestError('Cannot modify amount or due date of an already paid bill.');
  }

  const nextDueDate = patch.dueDate ?? existing.dueDate;
  const nextStatus =
    existing.status === 'PAID' || existing.status === 'CANCELLED'
      ? existing.status
      : classifyBillStatus(nextDueDate, existing.paidAt, existing.status);

  return prisma.bill.update({
    where: { id: existing.id },
    data: {
      ...(patch.entryType !== undefined ? { entryType: patch.entryType } : {}),
      ...(patch.referenceNo !== undefined ? { referenceNo: patch.referenceNo } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.providerName !== undefined ? { providerName: patch.providerName } : {}),
      ...(patch.amount !== undefined ? { amount: roundMoney4(patch.amount) } : {}),
      ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
      ...(patch.recurrence !== undefined ? { recurrence: patch.recurrence } : {}),
      ...(patch.autopay !== undefined ? { autopay: patch.autopay } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      status: nextStatus,
    },
  });
}

export async function deleteBill(workspaceId: bigint, billId: bigint) {
  const prisma = getPrismaClient();
  const existing = await prisma.bill.findFirst({
    where: { id: billId, workspaceId },
  });
  if (!existing) throw new NotFoundError('Bill not found in this workspace.');
  if (existing.status === 'PAID') {
    throw new BadRequestError('Paid bills are part of your payment ledger and cannot be deleted.');
  }

  await prisma.bill.delete({ where: { id: existing.id } });
}

/**
 * Pays a bill atomically inside $transaction with strict race-safe duplicate payment prevention:
 * 1. Atomically claims the bill via conditional updateMany (`status != PAID && status != CANCELLED`).
 * 2. Verifies no COMPLETED payment record already exists for the bill.
 * 3. Records EXPENSE transaction + OUTBOUND payment + debits account balance inside the same DB transaction.
 */
export async function payBill(
  workspaceId: bigint,
  userId: bigint,
  billId: bigint,
  input: {
    accountId: bigint;
    paymentMethod: 'BANK_TRANSFER' | 'UPI' | 'CARD' | 'CASH' | 'CHEQUE' | 'GATEWAY';
    paymentDate: Date;
    referenceNo?: string;
  }
) {
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const [bill, account] = await Promise.all([
      tx.bill.findFirst({ where: { id: billId, workspaceId } }),
      tx.account.findFirst({ where: { id: input.accountId, workspaceId, isActive: true } }),
    ]);

    if (!bill) throw new NotFoundError('Bill not found in this workspace.');
    if (bill.status === 'PAID') {
      throw new ConflictError('This bill has already been paid.', 'DUPLICATE_PAYMENT');
    }
    if (bill.status === 'CANCELLED') {
      throw new BadRequestError('Cancelled bills cannot be paid.');
    }
    if (!account) throw new NotFoundError('Payment account not found in this workspace.');

    const existingPayment = await tx.payment.findFirst({
      where: { workspaceId, billId: bill.id, status: 'COMPLETED' },
    });
    if (existingPayment) {
      throw new ConflictError(
        'A completed payment has already been recorded for this bill.',
        'DUPLICATE_PAYMENT'
      );
    }

    // Conditional atomic claim prevents concurrent double-payment race conditions
    const claim = await tx.bill.updateMany({
      where: {
        id: bill.id,
        workspaceId,
        status: { notIn: ['PAID', 'CANCELLED'] },
      },
      data: {
        status: 'PAID',
        paidAt: input.paymentDate,
        accountId: account.id,
      },
    });
    if (claim.count === 0) {
      throw new ConflictError('This bill has already been paid.', 'DUPLICATE_PAYMENT');
    }

    const amount = toMoneyNumber(bill.amount);
    const nextBalance = roundMoney4(toMoneyNumber(account.currentBalance) - amount);

    const ledgerTx = await tx.transaction.create({
      data: {
        workspaceId,
        accountId: account.id,
        categoryId: bill.categoryId,
        createdById: userId,
        billId: bill.id,
        type: 'EXPENSE',
        amount,
        currencyCode: bill.currencyCode,
        transactionDate: input.paymentDate,
        description: `Bill Payment: ${bill.title}`,
        counterparty: bill.providerName,
        referenceNo: input.referenceNo,
        status: 'CLEARED',
        isInternalTransfer: false,
      },
    });

    const payment = await tx.payment.create({
      data: {
        workspaceId,
        billId: bill.id,
        accountId: account.id,
        transactionId: ledgerTx.id,
        direction: 'OUTBOUND',
        paymentMethod: input.paymentMethod,
        amount,
        currencyCode: bill.currencyCode,
        paymentDate: input.paymentDate,
        referenceNo: input.referenceNo,
        status: 'COMPLETED',
      },
    });

    await tx.account.update({
      where: { id: account.id },
      data: { currentBalance: nextBalance },
    });

    const paidBill = await tx.bill.findFirst({ where: { id: bill.id, workspaceId } });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'BILL_PAID',
        entityType: 'Bill',
        entityId: bill.id.toString(),
        afterJson: { paymentId: payment.id.toString(), amount },
      },
    });

    return { bill: paidBill, payment, transaction: ledgerTx };
  });
}
