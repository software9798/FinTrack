import { Router, type Request, type Response } from 'express';
import {
  createGoalSchema,
  createTransactionSchema,
} from '../validators/financeSchemas';
import {
  DEMO_ACCOUNTS,
  DEMO_ASSETS_LIABILITIES,
  DEMO_BILLS,
  DEMO_BUDGETS,
  DEMO_DATA_METADATA,
  DEMO_GOALS,
  DEMO_TRANSACTIONS,
} from '../../../web/src/data/demoFinanceData';

/**
 * FinTrack REST API Router (v1)
 * Logically separated Express backend layer using Zod validation.
 * Currently serves clearly labeled demonstration data (no MySQL connection yet).
 */
export const financeRouter = Router();

financeRouter.get('/health', (_req: Request, res: Response) => {
  res.json({
    service: 'fintrack-api',
    status: 'ok',
    dataSource: 'demonstration',
    timestamp: new Date().toISOString(),
  });
});

financeRouter.get('/dashboard/personal', (_req: Request, res: Response) => {
  res.json({
    meta: DEMO_DATA_METADATA,
    accounts: DEMO_ACCOUNTS,
    assetsLiabilities: DEMO_ASSETS_LIABILITIES,
    transactions: DEMO_TRANSACTIONS,
    budgets: DEMO_BUDGETS,
    goals: DEMO_GOALS,
    bills: DEMO_BILLS,
  });
});

financeRouter.post('/transactions', (req: Request, res: Response) => {
  const parsed = createTransactionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Validation failed',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.status(201).json({
    meta: { demonstration: true },
    data: {
      id: `tx-${Date.now()}`,
      status: 'cleared',
      ...parsed.data,
    },
  });
});

financeRouter.post('/goals', (req: Request, res: Response) => {
  const parsed = createGoalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Validation failed',
      issues: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  res.status(201).json({
    meta: { demonstration: true },
    data: {
      id: `goal-${Date.now()}`,
      ...parsed.data,
    },
  });
});
