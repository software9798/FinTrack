/**
 * Client-side API bridge for FinTrack Advanced AI Finance Intelligence.
 *
 * SECURITY:
 * - Zero @google/genai imports or API keys in browser code.
 * - All Gemini calls and Python FastAPI analytics run strictly server-side via /api/v1/ai/*.
 * - Strictly separates PersonalWorkspaceContext and BusinessWorkspaceContext.
 * - Propagates explicit server errors transparently (never fabricates fake AI replies).
 */

import { resolveApiUrl } from './apiBaseUrl';

export type AiWorkspaceScope = 'personal' | 'business';

export interface AiChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiVerifiedMetric {
  label: string;
  value: string;
}

export interface AiProposedAction {
  actionType: 'UPDATE_BUDGET_LIMIT' | 'CREATE_BUDGET_TARGET';
  scope: AiWorkspaceScope;
  workspaceId: string;
  category: string;
  proposedLimit: number;
  currency: string;
  title: string;
  impactSummary: string;
  requiresConfirmation: true;
}

export interface AiChatResponse {
  reply: string;
  model: string;
  scope: AiWorkspaceScope;
  workspaceId: string;
  workspaceName: string;
  currency: string;
  isEstimate: boolean;
  toolsExecuted: string[];
  verifiedMetrics: AiVerifiedMetric[];
  proposedAction?: AiProposedAction;
  conversationId?: string;
  generatedAt: string;
}

export type AiReportKind =
  | 'monthly_summary'
  | 'yearly_summary'
  | 'personal_spending_analysis'
  | 'business_performance_analysis'
  | 'profit_loss_explanation'
  | 'cash_flow_insights';

export interface AiGeneratedReport {
  reportKind: AiReportKind;
  title: string;
  scope: AiWorkspaceScope;
  workspaceId: string;
  workspaceName: string;
  currency: string;
  model: string;
  isEstimate: boolean;
  executiveSummary: string;
  verifiedMetrics: AiVerifiedMetric[];
  generatedAt: string;
}

export interface ForecastMonthPoint {
  monthKey: string;
  label: string;
  expectedIncome: number;
  expectedExpenses: number;
  netCashFlow: number;
  estimatedCashBalance: number;
  lowerBoundBalance: number;
  upperBoundBalance: number;
  upcomingPaymentPressure: number;
  shortageRisk: boolean;
}

export interface CashFlowForecastResponse {
  engine: 'python-fastapi' | 'node-statistical-engine';
  modelName: string;
  isEstimate: true;
  disclaimer: string;
  workspaceId: string;
  scope: AiWorkspaceScope;
  currency: string;
  startingCashBalance: number;
  horizonMonths: number;
  totalExpectedIncome: number;
  totalExpectedExpenses: number;
  endingEstimatedCashBalance: number;
  shortageMonths: string[];
  upcomingPaymentPressureTotal: number;
  confidenceLevelPct: number;
  uncertaintyMarginPct: number;
  assumptions: string[];
  series: ForecastMonthPoint[];
}

export type AnomalyAlertType =
  | 'UNUSUAL_AMOUNT'
  | 'UNEXPECTED_PATTERN'
  | 'POSSIBLE_DUPLICATE'
  | 'SUDDEN_EXPENSE_INCREASE';

export type AnomalyReviewStatus =
  | 'OPEN'
  | 'CONFIRMED_LEGITIMATE'
  | 'FLAGGED_SUSPICIOUS'
  | 'DISMISSED';

export interface AnomalyItem {
  id: string;
  transactionId: string | null;
  alertType: AnomalyAlertType;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  algorithm: string;
  anomalyScore: number;
  title: string;
  explanation: string;
  detectedAmount: number;
  expectedAmount: number;
  category: string;
  date: string;
  status: AnomalyReviewStatus;
}

export interface AnomalyDetectionResponse {
  engine: 'python-fastapi' | 'node-statistical-engine';
  modelSummary: string;
  workspaceId: string;
  scope: AiWorkspaceScope;
  currency: string;
  analyzedTransactions: number;
  anomalies: AnomalyItem[];
}

export type SmartInsightKind =
  | 'SPENDING_TREND'
  | 'UNUSUAL_EXPENSE'
  | 'POSSIBLE_DUPLICATE'
  | 'EXPENSE_INCREASE'
  | 'BUDGET_OVERRUN'
  | 'SUGGESTION';

export interface SmartInsightItem {
  id: string;
  category: string;
  kind: SmartInsightKind;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  title: string;
  summary: string;
  impactAmount: number;
  recommendation: string;
}

export interface SmartInsightsResponse {
  engine: 'python-fastapi' | 'node-statistical-engine';
  workspaceId: string;
  scope: AiWorkspaceScope;
  currency: string;
  insights: SmartInsightItem[];
}

export interface PersonalAiContextPayload {
  scope: 'personal';
  workspaceId: string;
  workspaceName: string;
  currency: string;
  accounts: Array<{ id: string; name: string; accountType: string; balance: number }>;
  transactions: Array<{
    id: string;
    date: string;
    amount: number;
    type: 'income' | 'expense' | 'transfer';
    category: string;
    merchant?: string;
    description?: string;
    isInternalTransfer?: boolean;
  }>;
  budgets: Array<{
    id: string;
    category: string;
    limitAmount: number;
    spentAmount: number;
    previousSpent?: number;
  }>;
  goals: Array<{
    id: string;
    title: string;
    targetAmount: number;
    currentAmount: number;
    monthlyContribution: number;
    deadline: string;
  }>;
  assets: Array<{ name: string; value: number; category: string }>;
  liabilities: Array<{ name: string; balance: number; category: string }>;
  upcomingBills: Array<{
    id: string;
    title: string;
    amount: number;
    dueDate: string;
    status: string;
  }>;
}

export interface BusinessAiContextPayload {
  scope: 'business';
  workspaceId: string;
  workspaceName: string;
  legalName: string;
  currency: string;
  gstin?: string | null;
  accounts: Array<{ id: string; name: string; accountType: string; balance: number }>;
  transactions: Array<{
    id: string;
    date: string;
    amount: number;
    type: 'income' | 'expense' | 'transfer';
    category: string;
    merchant?: string;
    description?: string;
    isInternalTransfer?: boolean;
  }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    customerName: string;
    issueDate: string;
    dueDate: string;
    totalAmount: number;
    paidAmount: number;
    balanceDue: number;
    status: string;
  }>;
  vendorBills: Array<{
    id: string;
    title: string;
    amount: number;
    dueDate: string;
    status: string;
  }>;
  budgets: Array<{
    id: string;
    category: string;
    limitAmount: number;
    spentAmount: number;
    previousSpent?: number;
  }>;
}

export type WorkspaceAiContextPayload = PersonalAiContextPayload | BusinessAiContextPayload;

export class AiApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'AiApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
}

async function postAiJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(resolveApiUrl(`/api/v1/ai${path}`), {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'FinTrack-Web',
    },
    body: JSON.stringify(body),
  });

  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    payload = null;
  }

  if (!response.ok || !payload?.success || payload.data === undefined) {
    const code = payload?.error?.code ?? `HTTP_${response.status}`;
    const message =
      payload?.error?.message ??
      `Request failed with status ${response.status}. Please try again.`;
    throw new AiApiError(response.status, code, message);
  }

  return payload.data;
}

export const aiApiClient = {
  sendChat(params: {
    message: string;
    history?: AiChatTurn[];
    context: WorkspaceAiContextPayload;
  }): Promise<AiChatResponse> {
    return postAiJson<AiChatResponse>('/gateway/chat', params);
  },

  getForecast(params: {
    horizonMonths: number;
    context: WorkspaceAiContextPayload;
  }): Promise<CashFlowForecastResponse> {
    return postAiJson<CashFlowForecastResponse>('/gateway/forecast', params);
  },

  getAnomalies(params: {
    context: WorkspaceAiContextPayload;
  }): Promise<AnomalyDetectionResponse> {
    return postAiJson<AnomalyDetectionResponse>('/gateway/anomalies', {
      horizonMonths: 6,
      context: params.context,
    });
  },

  getInsights(params: {
    context: WorkspaceAiContextPayload;
  }): Promise<SmartInsightsResponse> {
    return postAiJson<SmartInsightsResponse>('/gateway/insights', {
      horizonMonths: 6,
      context: params.context,
    });
  },

  generateReport(params: {
    reportKind: AiReportKind;
    context: WorkspaceAiContextPayload;
  }): Promise<AiGeneratedReport> {
    return postAiJson<AiGeneratedReport>('/gateway/report', params);
  },
};
