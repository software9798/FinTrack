import type { Request, Response } from 'express';
import { getPrismaClient } from '../config/database';
import {
  runAnomalyDetection,
  runCashFlowForecast,
  runSmartInsights,
  type AnomalyReviewStatus,
} from '../services/aiAnalyticsBridge';
import {
  businessContextToAnalyticsInput,
  loadBusinessContextFromDb,
  loadPersonalContextFromDb,
  personalContextToAnalyticsInput,
  type BusinessWorkspaceContext,
  type PersonalWorkspaceContext,
} from '../services/aiFinanceTools';
import {
  generateAiFinancialReport,
  runWorkspaceAiChat,
  type AiReportKind,
  type ChatTurnInput,
} from '../services/aiOrchestratorService';
import { sendSuccess } from '../utils/apiResponse';
import { BadRequestError, ForbiddenError, NotFoundError } from '../utils/appError';

function parseBigIntId(raw: string, label: string): bigint {
  if (!/^[1-9]\d{0,19}$/.test(raw)) {
    throw new BadRequestError(`Invalid ${label}.`);
  }
  return BigInt(raw);
}

function createRequestAbortController(req: Request, res: Response): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded && !controller.signal.aborted) {
      controller.abort();
    }
  };
  req.on('aborted', onClose);
  res.on('close', onClose);
  return {
    signal: controller.signal,
    cleanup: () => {
      req.off('aborted', onClose);
      res.off('close', onClose);
    },
  };
}

function assertReportKindAllowedForScope(
  scope: 'personal' | 'business',
  reportKind: AiReportKind
): void {
  if (scope === 'personal' && (reportKind === 'business_performance_analysis' || reportKind === 'profit_loss_explanation')) {
    throw new ForbiddenError(
      'Business-only AI reports cannot be generated from the Personal Finance workspace.'
    );
  }
  if (scope === 'business' && reportKind === 'personal_spending_analysis') {
    throw new ForbiddenError(
      'Personal spending analysis cannot be generated from a Business workspace.'
    );
  }
}

/* ============================================================================
 * 1. AUTHENTICATED MYSQL-BACKED PERSONAL AI ROUTES (Personal Workspace ONLY)
 * ========================================================================== */

export async function personalAiChat(req: Request, res: Response): Promise<void> {
  const workspaceId = req.workspaceContext!.id;
  const userId = req.authUser!.id;
  const { message, conversationId, history } = req.body as {
    message: string;
    conversationId?: string;
    history?: ChatTurnInput[];
  };

  let convBigInt: bigint | undefined;
  if (conversationId) {
    convBigInt = parseBigIntId(conversationId, 'conversationId');
    const prisma = getPrismaClient();
    const existing = await prisma.aiConversation.findFirst({
      where: { id: convBigInt, workspaceId, userId },
    });
    if (!existing) {
      throw new NotFoundError('Conversation not found in your Personal workspace.');
    }
  }

  const prismaForPref = getPrismaClient();
  const prefRow = await prismaForPref.userProfile
    .findUnique({
      where: { userId },
      select: { aiContextEnabled: true },
    })
    .catch(() => null);
  if (prefRow && prefRow.aiContextEnabled === false) {
    throw new ForbiddenError(
      'AI financial context sharing is disabled in your Privacy & Data settings. Enable it in Settings to ask questions about your ledger.',
      'AI_CONTEXT_DISABLED'
    );
  }

  const context = await loadPersonalContextFromDb(workspaceId);
  const { signal, cleanup } = createRequestAbortController(req, res);
  try {
    const result = await runWorkspaceAiChat({
      context,
      message,
      history,
      signal,
      persistDb: {
        workspaceIdBigInt: workspaceId,
        userIdBigInt: userId,
        conversationId: convBigInt,
      },
    });

    if (!res.writableEnded && !res.destroyed) {
      sendSuccess(res, result);
    }
  } finally {
    cleanup();
  }
}

export async function listPersonalConversations(req: Request, res: Response): Promise<void> {
  const prisma = getPrismaClient();
  const workspaceId = req.workspaceContext!.id;
  const userId = req.authUser!.id;

  const conversations = await prisma.aiConversation.findMany({
    where: { workspaceId, userId },
    include: {
      messages: {
        orderBy: { createdAt: 'asc' },
      },
    },
    orderBy: { updatedAt: 'desc' },
    take: 25,
  });

  sendSuccess(res, { scope: 'personal', workspaceId: String(workspaceId), conversations });
}

export async function getPersonalInsights(req: Request, res: Response): Promise<void> {
  const workspaceId = req.workspaceContext!.id;
  const context = await loadPersonalContextFromDb(workspaceId);
  const analyticsInput = personalContextToAnalyticsInput(context, 6);
  const result = await runSmartInsights(analyticsInput);
  sendSuccess(res, result);
}

export async function getPersonalForecast(req: Request, res: Response): Promise<void> {
  const workspaceId = req.workspaceContext!.id;
  const horizonMonths = Number(req.query.horizonMonths ?? 6);
  const context = await loadPersonalContextFromDb(workspaceId);
  const analyticsInput = personalContextToAnalyticsInput(context, horizonMonths);
  const result = await runCashFlowForecast(analyticsInput);
  sendSuccess(res, result);
}

export async function getPersonalAnomalies(req: Request, res: Response): Promise<void> {
  const prisma = getPrismaClient();
  const workspaceId = req.workspaceContext!.id;
  const context = await loadPersonalContextFromDb(workspaceId);
  const analyticsInput = personalContextToAnalyticsInput(context, 6);
  const detection = await runAnomalyDetection(analyticsInput);

  // Merge any persisted review statuses from AnomalyAlert table for this workspace
  const persistedAlerts = await prisma.anomalyAlert.findMany({
    where: { workspaceId },
    orderBy: { detectedAt: 'desc' },
    take: 100,
  });

  const statusByKey = new Map<string, { id: string; status: AnomalyReviewStatus }>();
  for (const row of persistedAlerts) {
    const key = row.transactionId ? `tx:${String(row.transactionId)}` : `title:${row.title}`;
    const mappedStatus: AnomalyReviewStatus =
      row.status === 'ACKNOWLEDGED'
        ? 'FLAGGED_SUSPICIOUS'
        : row.status === 'DISMISSED'
          ? 'DISMISSED'
          : row.status === 'RESOLVED'
            ? 'CONFIRMED_LEGITIMATE'
            : 'OPEN';
    statusByKey.set(key, { id: String(row.id), status: mappedStatus });
  }

  const merged = detection.anomalies.map((item) => {
    const match =
      (item.transactionId ? statusByKey.get(`tx:${item.transactionId}`) : undefined) ??
      statusByKey.get(`title:${item.title}`);
    return match ? { ...item, dbAlertId: match.id, status: match.status } : item;
  });

  sendSuccess(res, { ...detection, anomalies: merged });
}

export async function reviewPersonalAnomaly(req: Request, res: Response): Promise<void> {
  const prisma = getPrismaClient();
  const workspaceId = req.workspaceContext!.id;
  const alertId = parseBigIntId(req.params.id, 'anomaly alert id');
  const { status, reviewNote } = req.body as {
    status: 'CONFIRMED_LEGITIMATE' | 'FLAGGED_SUSPICIOUS' | 'DISMISSED';
    reviewNote?: string;
  };

  const existing = await prisma.anomalyAlert.findFirst({
    where: { id: alertId, workspaceId },
  });
  if (!existing) {
    throw new NotFoundError('Anomaly alert not found in your Personal workspace.');
  }

  const dbStatus =
    status === 'FLAGGED_SUSPICIOUS'
      ? ('ACKNOWLEDGED' as const)
      : status === 'DISMISSED'
        ? ('DISMISSED' as const)
        : ('RESOLVED' as const);

  const updated = await prisma.anomalyAlert.update({
    where: { id: alertId },
    data: {
      status: dbStatus,
      resolvedAt: new Date(),
      ...(reviewNote ? { description: `${existing.description}\n[Review]: ${reviewNote}` } : {}),
    },
  });

  sendSuccess(res, {
    id: String(updated.id),
    workspaceId: String(workspaceId),
    status,
    dbStatus: updated.status,
    reviewedAt: updated.resolvedAt?.toISOString() ?? new Date().toISOString(),
  });
}

export async function generatePersonalAiReport(req: Request, res: Response): Promise<void> {
  const workspaceId = req.workspaceContext!.id;
  const { reportKind } = req.body as { reportKind: AiReportKind };
  assertReportKindAllowedForScope('personal', reportKind);

  const context = await loadPersonalContextFromDb(workspaceId);
  const { signal, cleanup } = createRequestAbortController(req, res);
  try {
    const report = await generateAiFinancialReport({ context, reportKind, signal });
    if (!res.writableEnded && !res.destroyed) {
      sendSuccess(res, report);
    }
  } finally {
    cleanup();
  }
}

/* ============================================================================
 * 2. AUTHENTICATED MYSQL-BACKED BUSINESS AI ROUTES (Active Company ONLY)
 * ========================================================================== */

export async function businessAiChat(req: Request, res: Response): Promise<void> {
  const workspaceId = req.workspaceContext!.id;
  const userId = req.authUser!.id;
  const { message, conversationId, history } = req.body as {
    message: string;
    conversationId?: string;
    history?: ChatTurnInput[];
  };

  let convBigInt: bigint | undefined;
  if (conversationId) {
    convBigInt = parseBigIntId(conversationId, 'conversationId');
    const prisma = getPrismaClient();
    const existing = await prisma.aiConversation.findFirst({
      where: { id: convBigInt, workspaceId, userId },
    });
    if (!existing) {
      throw new NotFoundError('Conversation not found in the active Business workspace.');
    }
  }

  const context = await loadBusinessContextFromDb(workspaceId);
  const { signal, cleanup } = createRequestAbortController(req, res);
  try {
    const result = await runWorkspaceAiChat({
      context,
      message,
      history,
      signal,
      persistDb: {
        workspaceIdBigInt: workspaceId,
        userIdBigInt: userId,
        conversationId: convBigInt,
      },
    });

    if (!res.writableEnded && !res.destroyed) {
      sendSuccess(res, result);
    }
  } finally {
    cleanup();
  }
}

export async function listBusinessConversations(req: Request, res: Response): Promise<void> {
  const prisma = getPrismaClient();
  const workspaceId = req.workspaceContext!.id;
  const userId = req.authUser!.id;

  const conversations = await prisma.aiConversation.findMany({
    where: { workspaceId, userId },
    include: {
      messages: {
        orderBy: { createdAt: 'asc' },
      },
    },
    orderBy: { updatedAt: 'desc' },
    take: 25,
  });

  sendSuccess(res, { scope: 'business', workspaceId: String(workspaceId), conversations });
}

export async function getBusinessInsights(req: Request, res: Response): Promise<void> {
  const workspaceId = req.workspaceContext!.id;
  const context = await loadBusinessContextFromDb(workspaceId);
  const analyticsInput = businessContextToAnalyticsInput(context, 6);
  const result = await runSmartInsights(analyticsInput);
  sendSuccess(res, result);
}

export async function getBusinessForecast(req: Request, res: Response): Promise<void> {
  const workspaceId = req.workspaceContext!.id;
  const horizonMonths = Number(req.query.horizonMonths ?? 6);
  const context = await loadBusinessContextFromDb(workspaceId);
  const analyticsInput = businessContextToAnalyticsInput(context, horizonMonths);
  const result = await runCashFlowForecast(analyticsInput);
  sendSuccess(res, result);
}

export async function getBusinessAnomalies(req: Request, res: Response): Promise<void> {
  const prisma = getPrismaClient();
  const workspaceId = req.workspaceContext!.id;
  const context = await loadBusinessContextFromDb(workspaceId);
  const analyticsInput = businessContextToAnalyticsInput(context, 6);
  const detection = await runAnomalyDetection(analyticsInput);

  const persistedAlerts = await prisma.anomalyAlert.findMany({
    where: { workspaceId },
    orderBy: { detectedAt: 'desc' },
    take: 100,
  });

  const statusByKey = new Map<string, { id: string; status: AnomalyReviewStatus }>();
  for (const row of persistedAlerts) {
    const key = row.transactionId ? `tx:${String(row.transactionId)}` : `title:${row.title}`;
    const mappedStatus: AnomalyReviewStatus =
      row.status === 'ACKNOWLEDGED'
        ? 'FLAGGED_SUSPICIOUS'
        : row.status === 'DISMISSED'
          ? 'DISMISSED'
          : row.status === 'RESOLVED'
            ? 'CONFIRMED_LEGITIMATE'
            : 'OPEN';
    statusByKey.set(key, { id: String(row.id), status: mappedStatus });
  }

  const merged = detection.anomalies.map((item) => {
    const match =
      (item.transactionId ? statusByKey.get(`tx:${item.transactionId}`) : undefined) ??
      statusByKey.get(`title:${item.title}`);
    return match ? { ...item, dbAlertId: match.id, status: match.status } : item;
  });

  sendSuccess(res, { ...detection, anomalies: merged });
}

export async function reviewBusinessAnomaly(req: Request, res: Response): Promise<void> {
  const prisma = getPrismaClient();
  const workspaceId = req.workspaceContext!.id;
  const alertId = parseBigIntId(req.params.id, 'anomaly alert id');
  const { status, reviewNote } = req.body as {
    status: 'CONFIRMED_LEGITIMATE' | 'FLAGGED_SUSPICIOUS' | 'DISMISSED';
    reviewNote?: string;
  };

  const existing = await prisma.anomalyAlert.findFirst({
    where: { id: alertId, workspaceId },
  });
  if (!existing) {
    throw new NotFoundError('Anomaly alert not found in the active Business workspace.');
  }

  const dbStatus =
    status === 'FLAGGED_SUSPICIOUS'
      ? ('ACKNOWLEDGED' as const)
      : status === 'DISMISSED'
        ? ('DISMISSED' as const)
        : ('RESOLVED' as const);

  const updated = await prisma.anomalyAlert.update({
    where: { id: alertId },
    data: {
      status: dbStatus,
      resolvedAt: new Date(),
      ...(reviewNote ? { description: `${existing.description}\n[Review]: ${reviewNote}` } : {}),
    },
  });

  sendSuccess(res, {
    id: String(updated.id),
    workspaceId: String(workspaceId),
    status,
    dbStatus: updated.status,
    reviewedAt: updated.resolvedAt?.toISOString() ?? new Date().toISOString(),
  });
}

export async function generateBusinessAiReport(req: Request, res: Response): Promise<void> {
  const workspaceId = req.workspaceContext!.id;
  const { reportKind } = req.body as { reportKind: AiReportKind };
  assertReportKindAllowedForScope('business', reportKind);

  const context = await loadBusinessContextFromDb(workspaceId);
  const { signal, cleanup } = createRequestAbortController(req, res);
  try {
    const report = await generateAiFinancialReport({ context, reportKind, signal });
    if (!res.writableEnded && !res.destroyed) {
      sendSuccess(res, report);
    }
  } finally {
    cleanup();
  }
}

/* ============================================================================
 * 3. LIVE WORKSPACE SERVER-SIDE AI GATEWAY (Zod-validated strict scope union)
 *    Keeps GEMINI_API_KEY and Python FastAPI calls strictly server-side
 *    while enforcing Personal vs. Business data separation.
 * ========================================================================== */

export async function gatewayAiChat(req: Request, res: Response): Promise<void> {
  const { message, history, context } = req.body as {
    message: string;
    history?: ChatTurnInput[];
    context: PersonalWorkspaceContext | BusinessWorkspaceContext;
  };

  const { signal, cleanup } = createRequestAbortController(req, res);
  try {
    const result = await runWorkspaceAiChat({
      context,
      message,
      history,
      signal,
    });

    if (!res.writableEnded && !res.destroyed) {
      sendSuccess(res, result);
    }
  } finally {
    cleanup();
  }
}

export async function gatewayForecast(req: Request, res: Response): Promise<void> {
  const { horizonMonths, context } = req.body as {
    horizonMonths: number;
    context: PersonalWorkspaceContext | BusinessWorkspaceContext;
  };

  const analyticsInput =
    context.scope === 'personal'
      ? personalContextToAnalyticsInput(context, horizonMonths)
      : businessContextToAnalyticsInput(context, horizonMonths);

  const result = await runCashFlowForecast(analyticsInput);
  sendSuccess(res, result);
}

export async function gatewayAnomalies(req: Request, res: Response): Promise<void> {
  const { context } = req.body as {
    context: PersonalWorkspaceContext | BusinessWorkspaceContext;
  };

  const analyticsInput =
    context.scope === 'personal'
      ? personalContextToAnalyticsInput(context, 6)
      : businessContextToAnalyticsInput(context, 6);

  const result = await runAnomalyDetection(analyticsInput);
  sendSuccess(res, result);
}

export async function gatewayInsights(req: Request, res: Response): Promise<void> {
  const { context } = req.body as {
    context: PersonalWorkspaceContext | BusinessWorkspaceContext;
  };

  const analyticsInput =
    context.scope === 'personal'
      ? personalContextToAnalyticsInput(context, 6)
      : businessContextToAnalyticsInput(context, 6);

  const result = await runSmartInsights(analyticsInput);
  sendSuccess(res, result);
}

export async function gatewayGenerateReport(req: Request, res: Response): Promise<void> {
  const { reportKind, context } = req.body as {
    reportKind: AiReportKind;
    context: PersonalWorkspaceContext | BusinessWorkspaceContext;
  };

  assertReportKindAllowedForScope(context.scope, reportKind);
  const { signal, cleanup } = createRequestAbortController(req, res);
  try {
    const report = await generateAiFinancialReport({ context, reportKind, signal });
    if (!res.writableEnded && !res.destroyed) {
      sendSuccess(res, report);
    }
  } finally {
    cleanup();
  }
}
