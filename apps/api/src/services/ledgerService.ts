import type { Prisma } from '@prisma/client';
import { getPrismaClient } from '../config/database';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/appError';
import {
  computeAccountBalanceDelta,
  computeTransactionEditAccountDeltas,
  roundMoney4,
  toMoneyNumber,
  validateTransferAccounts,
} from '../utils/ledgerMath';

/* ---- ACCOUNTS ---- */

export async function listAccounts(workspaceId: bigint, includeArchived = false) {
  const prisma = getPrismaClient();
  return prisma.account.findMany({
    where: {
      workspaceId,
      ...(includeArchived ? {} : { isActive: true }),
    },
    orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
  });
}

export async function createAccount(
  workspaceId: bigint,
  userId: bigint,
  input: {
    name: string;
    institution: string;
    accountType:
      | 'CASH'
      | 'CHECKING'
      | 'SAVINGS'
      | 'CREDIT_CARD'
      | 'INVESTMENT'
      | 'BUSINESS_CURRENT'
      | 'BUSINESS_RESERVE'
      | 'MERCHANT';
    maskedNumber?: string;
    currencyCode: string;
    openingBalance: number;
  }
) {
  const prisma = getPrismaClient();
  const opening = roundMoney4(input.openingBalance);

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const account = await tx.account.create({
      data: {
        workspaceId,
        name: input.name,
        institution: input.institution,
        accountType: input.accountType,
        maskedNumber: input.maskedNumber,
        currencyCode: input.currencyCode,
        openingBalance: opening,
        currentBalance: opening,
      },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'ACCOUNT_CREATED',
        entityType: 'Account',
        entityId: account.id.toString(),
        afterJson: { name: account.name, openingBalance: opening },
      },
    });

    return account;
  });
}

export async function updateAccount(
  workspaceId: bigint,
  accountId: bigint,
  patch: {
    name?: string;
    institution?: string;
    accountType?:
      | 'CASH'
      | 'CHECKING'
      | 'SAVINGS'
      | 'CREDIT_CARD'
      | 'INVESTMENT'
      | 'BUSINESS_CURRENT'
      | 'BUSINESS_RESERVE'
      | 'MERCHANT';
    maskedNumber?: string;
    isActive?: boolean;
  }
) {
  const prisma = getPrismaClient();
  const existing = await prisma.account.findFirst({
    where: { id: accountId, workspaceId },
  });
  if (!existing) throw new NotFoundError('Account not found in this workspace.');

  return prisma.account.update({
    where: { id: accountId },
    data: patch,
  });
}

export async function archiveAccount(
  workspaceId: bigint,
  userId: bigint,
  accountId: bigint
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await tx.account.findFirst({
      where: { id: accountId, workspaceId },
    });
    if (!existing) throw new NotFoundError('Account not found in this workspace.');
    if (!existing.isActive) {
      throw new BadRequestError('Account is already archived.');
    }

    const updated = await tx.account.update({
      where: { id: existing.id },
      data: { isActive: false },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'ACCOUNT_ARCHIVED',
        entityType: 'Account',
        entityId: existing.id.toString(),
        beforeJson: { name: existing.name, isActive: true },
        afterJson: { name: existing.name, isActive: false },
      },
    });

    return updated;
  });
}

export async function getAccountTransactions(
  workspaceId: bigint,
  accountId: bigint,
  options: { page: number; limit: number; includeArchived?: boolean }
) {
  const prisma = getPrismaClient();
  const account = await prisma.account.findFirst({
    where: { id: accountId, workspaceId },
  });
  if (!account) throw new NotFoundError('Account not found in this workspace.');

  const where: Prisma.TransactionWhereInput = {
    workspaceId,
    accountId,
    ...(options.includeArchived ? {} : { status: { not: 'VOID' } }),
  };

  const [items, total] = await Promise.all([
    prisma.transaction.findMany({
      where,
      include: {
        account: { select: { id: true, name: true, accountType: true, currentBalance: true } },
        category: { select: { id: true, name: true, kind: true, colorHex: true } },
        attachments: true,
        receiptDocuments: {
          select: {
            id: true,
            fileName: true,
            mimeType: true,
            fileSizeBytes: true,
            ocrStatus: true,
            extractedVendor: true,
            extractedAmount: true,
            confirmedAt: true,
          },
        },
      },
      orderBy: [{ transactionDate: 'desc' }, { id: 'desc' }],
      skip: (options.page - 1) * options.limit,
      take: options.limit,
    }),
    prisma.transaction.count({ where }),
  ]);

  return { account, items, total };
}

/* ---- CATEGORIES ---- */

export async function listCategories(
  workspaceId: bigint,
  kind?: 'INCOME' | 'EXPENSE' | 'TRANSFER'
) {
  const prisma = getPrismaClient();
  return prisma.category.findMany({
    where: {
      workspaceId,
      ...(kind ? { kind } : {}),
    },
    orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
  });
}

export async function createCategory(
  workspaceId: bigint,
  userId: bigint,
  input: {
    name: string;
    kind: 'INCOME' | 'EXPENSE' | 'TRANSFER';
    colorHex?: string;
    iconName?: string;
  }
) {
  const prisma = getPrismaClient();
  const existing = await prisma.category.findFirst({
    where: { workspaceId, name: input.name, kind: input.kind },
  });
  if (existing) {
    throw new ConflictError(
      `Category "${input.name}" already exists for ${input.kind.toLowerCase()}.`,
      'DUPLICATE_CATEGORY'
    );
  }

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const created = await tx.category.create({
      data: {
        workspaceId,
        name: input.name,
        kind: input.kind,
        colorHex: input.colorHex ?? '#8B5CF6',
        iconName: input.iconName,
        isSystem: false,
      },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'CATEGORY_CREATED',
        entityType: 'Category',
        entityId: created.id.toString(),
        afterJson: { name: created.name, kind: created.kind },
      },
    });

    return created;
  });
}

/* ---- TRANSACTIONS ---- */

export async function listTransactions(
  workspaceId: bigint,
  options: {
    page: number;
    limit: number;
    type?: 'INCOME' | 'EXPENSE' | 'TRANSFER';
    accountId?: bigint;
    categoryId?: bigint;
    from?: Date;
    to?: Date;
    minAmount?: number;
    maxAmount?: number;
    search?: string;
    includeInternalTransfers?: boolean;
    includeArchived?: boolean;
  }
) {
  const prisma = getPrismaClient();
  const cleanSearch = options.search?.trim();

  const where: Prisma.TransactionWhereInput = {
    workspaceId,
    ...(options.includeArchived ? {} : { status: { not: 'VOID' } }),
    ...(options.type ? { type: options.type } : {}),
    ...(options.accountId ? { accountId: options.accountId } : {}),
    ...(options.categoryId ? { categoryId: options.categoryId } : {}),
    ...(options.includeInternalTransfers === false ? { isInternalTransfer: false } : {}),
    ...(options.from || options.to
      ? {
          transactionDate: {
            ...(options.from ? { gte: options.from } : {}),
            ...(options.to ? { lte: options.to } : {}),
          },
        }
      : {}),
    ...(options.minAmount !== undefined || options.maxAmount !== undefined
      ? {
          amount: {
            ...(options.minAmount !== undefined ? { gte: roundMoney4(options.minAmount) } : {}),
            ...(options.maxAmount !== undefined ? { lte: roundMoney4(options.maxAmount) } : {}),
          },
        }
      : {}),
    ...(cleanSearch
      ? {
          OR: [
            { description: { contains: cleanSearch } },
            { counterparty: { contains: cleanSearch } },
            { notes: { contains: cleanSearch } },
            { referenceNo: { contains: cleanSearch } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.transaction.findMany({
      where,
      include: {
        account: { select: { id: true, name: true, accountType: true, currentBalance: true } },
        category: { select: { id: true, name: true, kind: true, colorHex: true } },
        attachments: true,
        receiptDocuments: {
          select: {
            id: true,
            fileName: true,
            mimeType: true,
            fileSizeBytes: true,
            ocrStatus: true,
            extractedVendor: true,
            extractedAmount: true,
            confirmedAt: true,
          },
        },
      },
      orderBy: [{ transactionDate: 'desc' }, { id: 'desc' }],
      skip: (options.page - 1) * options.limit,
      take: options.limit,
    }),
    prisma.transaction.count({ where }),
  ]);

  return { items, total };
}

/**
 * Creates an INCOME or EXPENSE transaction and atomically adjusts account balance inside $transaction.
 */
export async function createTransaction(
  workspaceId: bigint,
  userId: bigint,
  input: {
    accountId: bigint;
    categoryId?: bigint;
    type: 'INCOME' | 'EXPENSE';
    amount: number;
    currencyCode?: string;
    transactionDate: Date;
    description: string;
    counterparty?: string;
    referenceNo?: string;
    status: 'PENDING' | 'CLEARED' | 'RECONCILED';
    notes?: string;
    attachments?: {
      fileName: string;
      mimeType: string;
      fileSizeBytes: number;
      storageUrl: string;
    }[];
  }
) {
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const account = await tx.account.findFirst({
      where: { id: input.accountId, workspaceId, isActive: true },
    });
    if (!account) {
      throw new NotFoundError('Selected account does not exist in this workspace.');
    }

    if (input.categoryId) {
      const cat = await tx.category.findFirst({
        where: { id: input.categoryId, workspaceId },
      });
      if (!cat) {
        throw new BadRequestError('Selected category does not belong to this workspace.');
      }
    }

    const cleanAmount = roundMoney4(input.amount);
    const delta = computeAccountBalanceDelta(input.type, cleanAmount);

    const created = await tx.transaction.create({
      data: {
        workspaceId,
        accountId: account.id,
        categoryId: input.categoryId,
        createdById: userId,
        type: input.type,
        amount: cleanAmount,
        currencyCode: input.currencyCode ?? account.currencyCode,
        transactionDate: input.transactionDate,
        description: input.description,
        counterparty: input.counterparty,
        referenceNo: input.referenceNo,
        status: input.status,
        isInternalTransfer: false,
        notes: input.notes,
        ...(input.attachments && input.attachments.length > 0
          ? {
              attachments: {
                create: input.attachments.map((att) => ({
                  workspaceId,
                  uploadedById: userId,
                  fileName: att.fileName,
                  mimeType: att.mimeType,
                  fileSizeBytes: att.fileSizeBytes,
                  storageUrl: att.storageUrl,
                })),
              },
            }
          : {}),
      },
      include: {
        account: { select: { id: true, name: true, accountType: true, currentBalance: true } },
        category: { select: { id: true, name: true, kind: true, colorHex: true } },
        attachments: true,
      },
    });

    const updatedAccount = await tx.account.update({
      where: { id: account.id },
      data: {
        currentBalance:
          delta >= 0 ? { increment: delta } : { decrement: roundMoney4(Math.abs(delta)) },
      },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'TRANSACTION_CREATED',
        entityType: 'Transaction',
        entityId: created.id.toString(),
        afterJson: {
          type: created.type,
          amount: cleanAmount,
          accountId: account.id.toString(),
        },
      },
    });

    return {
      ...created,
      account: {
        id: updatedAccount.id,
        name: updatedAccount.name,
        accountType: updatedAccount.accountType,
        currentBalance: updatedAccount.currentBalance,
      },
    };
  });
}

/**
 * Edits an active INCOME or EXPENSE transaction atomically inside $transaction.
 * Reverses the previous account balance effect and applies the updated effect across
 * the same or newly chosen account so account balances always stay strictly consistent.
 */
export async function editTransaction(
  workspaceId: bigint,
  userId: bigint,
  transactionId: bigint,
  patch: {
    accountId?: bigint;
    categoryId?: bigint | null;
    type?: 'INCOME' | 'EXPENSE';
    amount?: number;
    transactionDate?: Date;
    description?: string;
    counterparty?: string | null;
    referenceNo?: string | null;
    status?: 'PENDING' | 'CLEARED' | 'RECONCILED';
    notes?: string | null;
  }
) {
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await tx.transaction.findFirst({
      where: { id: transactionId, workspaceId },
      include: { account: true },
    });
    if (!existing) throw new NotFoundError('Transaction not found in this workspace.');
    if (existing.status === 'VOID') {
      throw new BadRequestError('Archived/voided transactions cannot be edited.');
    }
    if (existing.isInternalTransfer || existing.type === 'TRANSFER') {
      throw new BadRequestError('Internal transfer entries cannot be edited directly.');
    }

    const nextAccountId = patch.accountId ?? existing.accountId;
    const nextType: 'INCOME' | 'EXPENSE' = patch.type ?? existing.type;
    const nextAmount =
      patch.amount !== undefined ? roundMoney4(patch.amount) : toMoneyNumber(existing.amount);

    if (patch.categoryId) {
      const cat = await tx.category.findFirst({
        where: { id: patch.categoryId, workspaceId },
      });
      if (!cat) {
        throw new BadRequestError('Selected category does not belong to this workspace.');
      }
    }

    let nextAccount = existing.account;
    if (nextAccountId !== existing.accountId) {
      const resolved = await tx.account.findFirst({
        where: { id: nextAccountId, workspaceId, isActive: true },
      });
      if (!resolved) {
        throw new NotFoundError('Target account does not exist or is archived.');
      }
      nextAccount = resolved;
    }

    const deltas = computeTransactionEditAccountDeltas(
      {
        accountId: existing.accountId,
        type: existing.type,
        amount: toMoneyNumber(existing.amount),
      },
      {
        accountId: nextAccountId,
        type: nextType,
        amount: nextAmount,
      }
    );

    for (const [accId, delta] of deltas.entries()) {
      if (delta === 0) continue;
      await tx.account.update({
        where: { id: accId },
        data: {
          currentBalance:
            delta > 0 ? { increment: delta } : { decrement: roundMoney4(Math.abs(delta)) },
        },
      });
    }

    const updated = await tx.transaction.update({
      where: { id: existing.id },
      data: {
        accountId: nextAccountId,
        ...(patch.categoryId !== undefined ? { categoryId: patch.categoryId } : {}),
        type: nextType,
        amount: nextAmount,
        ...(patch.transactionDate !== undefined ? { transactionDate: patch.transactionDate } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.counterparty !== undefined ? { counterparty: patch.counterparty } : {}),
        ...(patch.referenceNo !== undefined ? { referenceNo: patch.referenceNo } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      },
      include: {
        account: { select: { id: true, name: true, accountType: true, currentBalance: true } },
        category: { select: { id: true, name: true, kind: true, colorHex: true } },
        attachments: true,
      },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'TRANSACTION_UPDATED',
        entityType: 'Transaction',
        entityId: existing.id.toString(),
        beforeJson: {
          accountId: existing.accountId.toString(),
          type: existing.type,
          amount: toMoneyNumber(existing.amount),
        },
        afterJson: {
          accountId: nextAccountId.toString(),
          type: nextType,
          amount: nextAmount,
        },
      },
    });

    return updated;
  });
}

/**
 * Executes an atomic internal account-to-account transfer inside $transaction.
 * Records paired TRANSFER ledger legs flagged `isInternalTransfer = true` so
 * internal transfers NEVER inflate income or expenses in reports or analytics.
 */
export async function createInternalTransfer(
  workspaceId: bigint,
  userId: bigint,
  input: {
    fromAccountId: bigint;
    toAccountId: bigint;
    amount: number;
    feeAmount: number;
    transferDate: Date;
    referenceNo?: string;
    notes?: string;
  }
) {
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const [fromAccount, toAccount] = await Promise.all([
      tx.account.findFirst({ where: { id: input.fromAccountId, workspaceId } }),
      tx.account.findFirst({ where: { id: input.toAccountId, workspaceId } }),
    ]);

    validateTransferAccounts(fromAccount, toAccount, workspaceId);
    if (!fromAccount || !toAccount) {
      throw new NotFoundError('Transfer accounts could not be resolved.');
    }

    const amount = roundMoney4(input.amount);
    const feeAmount = roundMoney4(input.feeAmount);
    const totalDebit = roundMoney4(amount + feeAmount);

    const transfer = await tx.transfer.create({
      data: {
        workspaceId,
        fromAccountId: fromAccount.id,
        toAccountId: toAccount.id,
        createdById: userId,
        amount,
        feeAmount,
        currencyCode: fromAccount.currencyCode,
        transferDate: input.transferDate,
        referenceNo: input.referenceNo,
        notes: input.notes,
      },
    });

    // Paired internal transfer legs: excluded from income & expense totals
    await tx.transaction.createMany({
      data: [
        {
          workspaceId,
          accountId: fromAccount.id,
          createdById: userId,
          transferId: transfer.id,
          type: 'TRANSFER',
          amount: totalDebit,
          currencyCode: fromAccount.currencyCode,
          transactionDate: input.transferDate,
          description: `Transfer to ${toAccount.name}`,
          counterparty: toAccount.name,
          referenceNo: input.referenceNo,
          status: 'CLEARED',
          isInternalTransfer: true,
          notes: input.notes,
        },
        {
          workspaceId,
          accountId: toAccount.id,
          createdById: userId,
          transferId: transfer.id,
          type: 'TRANSFER',
          amount,
          currencyCode: toAccount.currencyCode,
          transactionDate: input.transferDate,
          description: `Transfer from ${fromAccount.name}`,
          counterparty: fromAccount.name,
          referenceNo: input.referenceNo,
          status: 'CLEARED',
          isInternalTransfer: true,
          notes: input.notes,
        },
      ],
    });

    await tx.account.update({
      where: { id: fromAccount.id },
      data: { currentBalance: { decrement: totalDebit } },
    });
    await tx.account.update({
      where: { id: toAccount.id },
      data: { currentBalance: { increment: amount } },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'INTERNAL_TRANSFER_CREATED',
        entityType: 'Transfer',
        entityId: transfer.id.toString(),
        afterJson: {
          fromAccountId: fromAccount.id.toString(),
          toAccountId: toAccount.id.toString(),
          amount,
          feeAmount,
        },
      },
    });

    return transfer;
  });
}

/**
 * Archives/voids an INCOME or EXPENSE transaction and atomically reverses the account balance.
 */
export async function voidTransaction(
  workspaceId: bigint,
  userId: bigint,
  transactionId: bigint
) {
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await tx.transaction.findFirst({
      where: { id: transactionId, workspaceId },
      include: { account: true },
    });
    if (!existing) throw new NotFoundError('Transaction not found in this workspace.');
    if (existing.status === 'VOID') {
      throw new BadRequestError('Transaction is already archived/voided.');
    }
    if (existing.isInternalTransfer || existing.type === 'TRANSFER') {
      throw new BadRequestError('Internal transfers cannot be individually archived.');
    }

    const originalDelta = computeAccountBalanceDelta(
      existing.type,
      toMoneyNumber(existing.amount)
    );
    const reverseDelta = roundMoney4(-originalDelta);

    // Conditional atomic transition prevents concurrent double-void balance corruption
    const claimed = await tx.transaction.updateMany({
      where: { id: existing.id, workspaceId, status: { not: 'VOID' } },
      data: { status: 'VOID' },
    });
    if (claimed.count !== 1) {
      throw new BadRequestError('Transaction is already archived/voided.');
    }

    const updatedAccount = await tx.account.update({
      where: { id: existing.accountId },
      data: {
        currentBalance:
          reverseDelta >= 0
            ? { increment: reverseDelta }
            : { decrement: roundMoney4(Math.abs(reverseDelta)) },
      },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'TRANSACTION_ARCHIVED',
        entityType: 'Transaction',
        entityId: existing.id.toString(),
      },
    });

    return {
      ...existing,
      status: 'VOID' as const,
      account: {
        id: updatedAccount.id,
        name: updatedAccount.name,
        accountType: updatedAccount.accountType,
        currentBalance: updatedAccount.currentBalance,
      },
    };
  });
}

export async function addTransactionAttachment(
  workspaceId: bigint,
  userId: bigint,
  transactionId: bigint,
  attachment: {
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    storageUrl: string;
  }
) {
  const prisma = getPrismaClient();
  const txRow = await prisma.transaction.findFirst({
    where: { id: transactionId, workspaceId },
  });
  if (!txRow) throw new NotFoundError('Transaction not found in this workspace.');

  return prisma.transactionAttachment.create({
    data: {
      workspaceId,
      transactionId: txRow.id,
      uploadedById: userId,
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      fileSizeBytes: attachment.fileSizeBytes,
      storageUrl: attachment.storageUrl,
    },
  });
}
