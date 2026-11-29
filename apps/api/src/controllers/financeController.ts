import type { Request, Response } from 'express';
import * as ledgerService from '../services/ledgerService';
import * as personalDashboardService from '../services/personalDashboardService';
import * as planningService from '../services/planningService';
import { sendCreated, sendPaginated, sendSuccess } from '../utils/apiResponse';
import { parseBigIntId } from '../utils/security';

/* ---- /personal/dashboard ---- */

export async function getPersonalDashboard(req: Request, res: Response): Promise<void> {
  const summary = await personalDashboardService.getPersonalDashboardSummary(
    req.workspaceContext!.id
  );
  sendSuccess(res, summary);
}

/* ---- /categories ---- */

export async function listCategories(req: Request, res: Response): Promise<void> {
  const rawKind = typeof req.query.kind === 'string' ? req.query.kind.toUpperCase() : undefined;
  const kind =
    rawKind === 'INCOME' || rawKind === 'EXPENSE' || rawKind === 'TRANSFER'
      ? rawKind
      : undefined;
  const items = await ledgerService.listCategories(req.workspaceContext!.id, kind);
  sendSuccess(res, items);
}

export async function createCategory(req: Request, res: Response): Promise<void> {
  const created = await ledgerService.createCategory(
    req.workspaceContext!.id,
    req.authUser!.id,
    req.body
  );
  sendCreated(res, created);
}

/* ---- /accounts ---- */

export async function listAccounts(req: Request, res: Response): Promise<void> {
  const includeArchived = req.query.includeArchived === 'true';
  const items = await ledgerService.listAccounts(req.workspaceContext!.id, includeArchived);
  sendSuccess(res, items);
}

export async function createAccount(req: Request, res: Response): Promise<void> {
  const created = await ledgerService.createAccount(
    req.workspaceContext!.id,
    req.authUser!.id,
    req.body
  );
  sendCreated(res, created);
}

export async function updateAccount(req: Request, res: Response): Promise<void> {
  const accountId = parseBigIntId(req.params.id, 'accountId');
  const updated = await ledgerService.updateAccount(
    req.workspaceContext!.id,
    accountId,
    req.body
  );
  sendSuccess(res, updated);
}

export async function archiveAccount(req: Request, res: Response): Promise<void> {
  const accountId = parseBigIntId(req.params.id, 'accountId');
  const archived = await ledgerService.archiveAccount(
    req.workspaceContext!.id,
    req.authUser!.id,
    accountId
  );
  sendSuccess(res, archived);
}

export async function getAccountTransactions(req: Request, res: Response): Promise<void> {
  const accountId = parseBigIntId(req.params.id, 'accountId');
  const page = Number(req.query.page || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
  const includeArchived = req.query.includeArchived === 'true';

  const { account, items, total } = await ledgerService.getAccountTransactions(
    req.workspaceContext!.id,
    accountId,
    { page, limit, includeArchived }
  );

  sendSuccess(res, {
    account,
    transactions: items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
}

/* ---- /transactions (Income, Expense, Internal Transfers, Attachments) ---- */

export async function listTransactions(req: Request, res: Response): Promise<void> {
  const page = Number(req.query.page || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
  const rawType = typeof req.query.type === 'string' ? req.query.type.toUpperCase() : undefined;
  const type =
    rawType === 'INCOME' || rawType === 'EXPENSE' || rawType === 'TRANSFER'
      ? rawType
      : undefined;

  const minAmount =
    req.query.minAmount !== undefined && req.query.minAmount !== ''
      ? Number(req.query.minAmount)
      : undefined;
  const maxAmount =
    req.query.maxAmount !== undefined && req.query.maxAmount !== ''
      ? Number(req.query.maxAmount)
      : undefined;

  const { items, total } = await ledgerService.listTransactions(req.workspaceContext!.id, {
    page,
    limit,
    type,
    accountId: req.query.accountId ? parseBigIntId(req.query.accountId, 'accountId') : undefined,
    categoryId: req.query.categoryId
      ? parseBigIntId(req.query.categoryId, 'categoryId')
      : undefined,
    from: typeof req.query.from === 'string' ? new Date(req.query.from) : undefined,
    to: typeof req.query.to === 'string' ? new Date(req.query.to) : undefined,
    minAmount: Number.isFinite(minAmount) ? minAmount : undefined,
    maxAmount: Number.isFinite(maxAmount) ? maxAmount : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    includeInternalTransfers: req.query.includeInternalTransfers !== 'false',
    includeArchived: req.query.includeArchived === 'true',
  });

  sendPaginated(res, items, page, limit, total);
}

export async function createTransaction(req: Request, res: Response): Promise<void> {
  const body = req.body;
  const created = await ledgerService.createTransaction(
    req.workspaceContext!.id,
    req.authUser!.id,
    {
      accountId: parseBigIntId(body.accountId, 'accountId'),
      categoryId: body.categoryId ? parseBigIntId(body.categoryId, 'categoryId') : undefined,
      type: body.type,
      amount: body.amount,
      currencyCode: body.currencyCode ?? req.workspaceContext!.currencyCode,
      transactionDate: new Date(body.transactionDate),
      description: body.description,
      counterparty: body.counterparty,
      referenceNo: body.referenceNo,
      status: body.status,
      notes: body.notes,
      attachments: body.attachments,
    }
  );
  sendCreated(res, created);
}

export async function updateTransaction(req: Request, res: Response): Promise<void> {
  const id = parseBigIntId(req.params.id, 'transactionId');
  const body = req.body;
  const updated = await ledgerService.editTransaction(
    req.workspaceContext!.id,
    req.authUser!.id,
    id,
    {
      accountId: body.accountId ? parseBigIntId(body.accountId, 'accountId') : undefined,
      categoryId:
        body.categoryId === null
          ? null
          : body.categoryId
            ? parseBigIntId(body.categoryId, 'categoryId')
            : undefined,
      type: body.type,
      amount: body.amount,
      transactionDate: body.transactionDate ? new Date(body.transactionDate) : undefined,
      description: body.description,
      counterparty: body.counterparty,
      referenceNo: body.referenceNo,
      status: body.status,
      notes: body.notes,
    }
  );
  sendSuccess(res, updated);
}

export async function createTransfer(req: Request, res: Response): Promise<void> {
  const body = req.body;
  const transfer = await ledgerService.createInternalTransfer(
    req.workspaceContext!.id,
    req.authUser!.id,
    {
      fromAccountId: parseBigIntId(body.fromAccountId, 'fromAccountId'),
      toAccountId: parseBigIntId(body.toAccountId, 'toAccountId'),
      amount: body.amount,
      feeAmount: body.feeAmount ?? 0,
      transferDate: new Date(body.transferDate),
      referenceNo: body.referenceNo,
      notes: body.notes,
    }
  );
  sendCreated(res, transfer);
}

export async function voidTransaction(req: Request, res: Response): Promise<void> {
  const id = parseBigIntId(req.params.id, 'transactionId');
  const updated = await ledgerService.voidTransaction(
    req.workspaceContext!.id,
    req.authUser!.id,
    id
  );
  sendSuccess(res, updated);
}

export async function addAttachment(req: Request, res: Response): Promise<void> {
  const txId = parseBigIntId(req.params.id, 'transactionId');
  const created = await ledgerService.addTransactionAttachment(
    req.workspaceContext!.id,
    req.authUser!.id,
    txId,
    req.body
  );
  sendCreated(res, created);
}

/* ---- /budgets ---- */

export async function listBudgets(req: Request, res: Response): Promise<void> {
  const items = await planningService.listBudgets(req.workspaceContext!.id);
  sendSuccess(res, items);
}

export async function createBudget(req: Request, res: Response): Promise<void> {
  const body = req.body;
  const created = await planningService.createBudget(req.workspaceContext!.id, {
    categoryId: body.categoryId ? parseBigIntId(body.categoryId, 'categoryId') : undefined,
    name: body.name,
    scope: body.scope,
    scopeLabel: body.scopeLabel,
    periodType: body.periodType,
    periodStart: new Date(body.periodStart),
    periodEnd: new Date(body.periodEnd),
    limitAmount: body.limitAmount,
    currencyCode: body.currencyCode ?? req.workspaceContext!.currencyCode,
    alertThresholdPct: body.alertThresholdPct,
  });
  sendCreated(res, created);
}

export async function updateBudget(req: Request, res: Response): Promise<void> {
  const budgetId = parseBigIntId(req.params.id, 'budgetId');
  const body = req.body;
  const updated = await planningService.updateBudget(req.workspaceContext!.id, budgetId, {
    name: body.name,
    scope: body.scope,
    scopeLabel: body.scopeLabel,
    categoryId:
      body.categoryId === null
        ? null
        : body.categoryId
          ? parseBigIntId(body.categoryId, 'categoryId')
          : undefined,
    limitAmount: body.limitAmount,
    alertThresholdPct: body.alertThresholdPct,
    periodStart: body.periodStart ? new Date(body.periodStart) : undefined,
    periodEnd: body.periodEnd ? new Date(body.periodEnd) : undefined,
  });
  sendSuccess(res, updated);
}

export async function deleteBudget(req: Request, res: Response): Promise<void> {
  await planningService.deleteBudget(
    req.workspaceContext!.id,
    parseBigIntId(req.params.id, 'budgetId')
  );
  sendSuccess(res, { deleted: true });
}

/* ---- /goals ---- */

export async function listGoals(req: Request, res: Response): Promise<void> {
  const includeArchived = req.query.includeArchived !== 'false';
  const items = await planningService.listGoals(req.workspaceContext!.id, includeArchived);
  sendSuccess(res, items);
}

export async function createGoal(req: Request, res: Response): Promise<void> {
  const body = req.body;
  const created = await planningService.createGoal(req.workspaceContext!.id, {
    linkedAccountId: body.linkedAccountId
      ? parseBigIntId(body.linkedAccountId, 'linkedAccountId')
      : undefined,
    title: body.title,
    category: body.category,
    targetAmount: body.targetAmount,
    currentAmount: body.currentAmount,
    monthlyContribution: body.monthlyContribution,
    currencyCode: body.currencyCode ?? req.workspaceContext!.currencyCode,
    targetDate: new Date(body.targetDate),
    featured: body.featured,
  });
  sendCreated(res, created);
}

export async function updateGoal(req: Request, res: Response): Promise<void> {
  const goalId = parseBigIntId(req.params.id, 'goalId');
  const body = req.body;
  const updated = await planningService.updateGoal(req.workspaceContext!.id, goalId, {
    linkedAccountId:
      body.linkedAccountId === null
        ? null
        : body.linkedAccountId
          ? parseBigIntId(body.linkedAccountId, 'linkedAccountId')
          : undefined,
    title: body.title,
    category: body.category,
    targetAmount: body.targetAmount,
    monthlyContribution: body.monthlyContribution,
    targetDate: body.targetDate ? new Date(body.targetDate) : undefined,
    status: body.status,
    featured: body.featured,
  });
  sendSuccess(res, updated);
}

export async function completeGoal(req: Request, res: Response): Promise<void> {
  const goalId = parseBigIntId(req.params.id, 'goalId');
  const updated = await planningService.completeGoal(
    req.workspaceContext!.id,
    req.authUser!.id,
    goalId
  );
  sendSuccess(res, updated);
}

export async function archiveGoal(req: Request, res: Response): Promise<void> {
  const goalId = parseBigIntId(req.params.id, 'goalId');
  const updated = await planningService.archiveGoal(
    req.workspaceContext!.id,
    req.authUser!.id,
    goalId
  );
  sendSuccess(res, updated);
}

export async function contributeGoal(req: Request, res: Response): Promise<void> {
  const goalId = parseBigIntId(req.params.id, 'goalId');
  const updated = await planningService.contributeToGoal(
    req.workspaceContext!.id,
    req.authUser!.id,
    goalId,
    {
      amount: req.body.amount,
      fromAccountId: req.body.fromAccountId
        ? parseBigIntId(req.body.fromAccountId, 'fromAccountId')
        : undefined,
    }
  );
  sendSuccess(res, updated);
}

/* ---- /assets & /liabilities ---- */

export async function listAssets(req: Request, res: Response): Promise<void> {
  const items = await planningService.listAssets(req.workspaceContext!.id);
  sendSuccess(res, items);
}

export async function getNetWorth(req: Request, res: Response): Promise<void> {
  const summary = await planningService.getNetWorthSummary(req.workspaceContext!.id);
  sendSuccess(res, summary);
}

export async function createAsset(req: Request, res: Response): Promise<void> {
  const body = req.body;
  const created = await planningService.createAsset(req.workspaceContext!.id, {
    ...body,
    currencyCode: body.currencyCode ?? req.workspaceContext!.currencyCode,
    valuationDate: new Date(body.valuationDate),
  });
  sendCreated(res, created);
}

export async function updateAsset(req: Request, res: Response): Promise<void> {
  const assetId = parseBigIntId(req.params.id, 'assetId');
  const body = req.body;
  const updated = await planningService.updateAsset(req.workspaceContext!.id, assetId, {
    ...body,
    valuationDate: body.valuationDate ? new Date(body.valuationDate) : undefined,
  });
  sendSuccess(res, updated);
}

export async function deleteAsset(req: Request, res: Response): Promise<void> {
  await planningService.deleteAsset(
    req.workspaceContext!.id,
    parseBigIntId(req.params.id, 'assetId')
  );
  sendSuccess(res, { deleted: true });
}

export async function listLiabilities(req: Request, res: Response): Promise<void> {
  const items = await planningService.listLiabilities(req.workspaceContext!.id);
  sendSuccess(res, items);
}

export async function createLiability(req: Request, res: Response): Promise<void> {
  const body = req.body;
  const created = await planningService.createLiability(req.workspaceContext!.id, {
    ...body,
    currencyCode: body.currencyCode ?? req.workspaceContext!.currencyCode,
    dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
  });
  sendCreated(res, created);
}

export async function updateLiability(req: Request, res: Response): Promise<void> {
  const liabilityId = parseBigIntId(req.params.id, 'liabilityId');
  const body = req.body;
  const updated = await planningService.updateLiability(req.workspaceContext!.id, liabilityId, {
    ...body,
    dueDate:
      body.dueDate === null
        ? null
        : body.dueDate
          ? new Date(body.dueDate)
          : undefined,
  });
  sendSuccess(res, updated);
}

export async function deleteLiability(req: Request, res: Response): Promise<void> {
  await planningService.deleteLiability(
    req.workspaceContext!.id,
    parseBigIntId(req.params.id, 'liabilityId')
  );
  sendSuccess(res, { deleted: true });
}

/* ---- /bills ---- */

export async function listBills(req: Request, res: Response): Promise<void> {
  const items = await planningService.listBills(req.workspaceContext!.id);
  sendSuccess(res, items);
}

export async function createBill(req: Request, res: Response): Promise<void> {
  const body = req.body;
  const created = await planningService.createBill(req.workspaceContext!.id, {
    vendorId: body.vendorId ? parseBigIntId(body.vendorId, 'vendorId') : undefined,
    categoryId: body.categoryId ? parseBigIntId(body.categoryId, 'categoryId') : undefined,
    accountId: body.accountId ? parseBigIntId(body.accountId, 'accountId') : undefined,
    entryType: body.entryType,
    referenceNo: body.referenceNo,
    title: body.title,
    providerName: body.providerName,
    amount: body.amount,
    currencyCode: body.currencyCode ?? req.workspaceContext!.currencyCode,
    dueDate: new Date(body.dueDate),
    recurrence: body.recurrence,
    autopay: body.autopay,
    notes: body.notes,
  });
  sendCreated(res, created);
}

export async function updateBill(req: Request, res: Response): Promise<void> {
  const billId = parseBigIntId(req.params.id, 'billId');
  const body = req.body;
  const updated = await planningService.updateBill(req.workspaceContext!.id, billId, {
    entryType: body.entryType,
    referenceNo: body.referenceNo,
    title: body.title,
    providerName: body.providerName,
    amount: body.amount,
    dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
    recurrence: body.recurrence,
    autopay: body.autopay,
    notes: body.notes,
  });
  sendSuccess(res, updated);
}

export async function deleteBill(req: Request, res: Response): Promise<void> {
  const billId = parseBigIntId(req.params.id, 'billId');
  await planningService.deleteBill(req.workspaceContext!.id, billId);
  sendSuccess(res, { deleted: true });
}

export async function payBill(req: Request, res: Response): Promise<void> {
  const billId = parseBigIntId(req.params.id, 'billId');
  const result = await planningService.payBill(
    req.workspaceContext!.id,
    req.authUser!.id,
    billId,
    {
      accountId: parseBigIntId(req.body.accountId, 'accountId'),
      paymentMethod: req.body.paymentMethod,
      paymentDate: req.body.paymentDate ? new Date(req.body.paymentDate) : new Date(),
      referenceNo: req.body.referenceNo,
    }
  );
  sendSuccess(res, result);
}
