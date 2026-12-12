/**
 * Secured REST bridge between Node.js FinTrack API and the standalone Python FastAPI
 * AI Analytics microservice (Pandas + NumPy + Scikit-learn Isolation Forest).
 *
 * Includes a deterministic TypeScript statistical + Isolation-Forest parity engine
 * so forecasting, anomaly detection, and smart insights continue functioning seamlessly
 * when the external Python container is not yet deployed alongside the Node.js server.
 */

export type WorkspaceScope = 'personal' | 'business';

export interface AnalyticsTransactionInput {
  id: string;
  date: string;
  amount: number;
  type: 'income' | 'expense' | 'transfer';
  category: string;
  merchant?: string;
  description?: string;
  isInternalTransfer?: boolean;
}

export interface AnalyticsObligationInput {
  id: string;
  title: string;
  amount: number;
  dueDate: string;
  status: string;
}

export interface AnalyticsBudgetInput {
  id: string;
  category: string;
  limitAmount: number;
  spentAmount: number;
  previousSpent?: number;
}

export interface AiAnalyticsInput {
  workspaceId: string;
  workspaceName: string;
  scope: WorkspaceScope;
  currency: string;
  currentCashBalance: number;
  horizonMonths?: number;
  transactions: AnalyticsTransactionInput[];
  upcomingObligations?: AnalyticsObligationInput[];
  budgets?: AnalyticsBudgetInput[];
  overdueReceivables?: number;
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

export interface CashFlowForecastResult {
  engine: 'python-fastapi' | 'node-statistical-engine';
  modelName: string;
  isEstimate: true;
  disclaimer: string;
  workspaceId: string;
  scope: WorkspaceScope;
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

export interface AnomalyDetectionResult {
  engine: 'python-fastapi' | 'node-statistical-engine';
  modelSummary: string;
  workspaceId: string;
  scope: WorkspaceScope;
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

export interface SmartInsightsResult {
  engine: 'python-fastapi' | 'node-statistical-engine';
  workspaceId: string;
  scope: WorkspaceScope;
  currency: string;
  insights: SmartInsightItem[];
}

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function addMonths(year: number, month: number, offset: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + offset;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

function formatMoneyPlain(amount: number, currency: string): string {
  const sym =
    currency === 'INR'
      ? '₹'
      : currency === 'USD'
        ? '$'
        : currency === 'EUR'
          ? '€'
          : currency === 'GBP'
            ? '£'
            : `${currency} `;
  const formatted =
    currency === 'INR'
      ? Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })
      : Math.abs(amount).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return `${amount < 0 ? '-' : ''}${sym}${formatted}`;
}

const ANALYTICS_CIRCUIT_COOLDOWN_MS = 60_000;
let pythonServiceBackoffUntilMs = 0;

/**
 * Resets the in-memory Python analytics circuit breaker (used by automated tests).
 */
export function resetPythonAnalyticsCircuitForTesting(): void {
  pythonServiceBackoffUntilMs = 0;
}

function isPlaceholderAnalyticsValue(raw: string): boolean {
  const lower = raw.toLowerCase();
  return (
    raw.includes('YOUR_') ||
    raw.includes('MY_') ||
    raw.includes('REPLACE_') ||
    raw.includes('<') ||
    raw.includes('>') ||
    lower === 'undefined' ||
    lower === 'null' ||
    lower.includes('example.com') ||
    lower.includes('placeholder')
  );
}

/**
 * Normalizes AI_ANALYTICS_SERVICE_URL supporting both full `https://` / `http://` URLs
 * and Render Blueprint `fromService` `host:port` values (automatically prefixed with `http://`).
 * Rejects placeholders and invalid single-word strings so unreachable hosts never stall requests.
 */
export function normalizeAnalyticsServiceUrl(rawUrl: string | undefined): string | null {
  let raw = rawUrl?.trim();
  if (!raw) return null;

  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    raw = raw.slice(1, -1).trim();
  }
  if (!raw || isPlaceholderAnalyticsValue(raw)) return null;

  const hasProtocol = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw);
  const isHostPort = /^[a-zA-Z0-9.-]+:\d{2,5}(\/.*)?$/.test(raw);
  if (!hasProtocol && !isHostPort) {
    return null;
  }

  const candidate = hasProtocol ? raw : `http://${raw}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (!host) return null;
    // Require a dot, localhost, IPv6, or explicit port (Render internal host:port)
    if (!host.includes('.') && host !== 'localhost' && !parsed.port) {
      return null;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function parseValidatedServiceUrl(): string | null {
  const key = process.env.AI_ANALYTICS_SERVICE_KEY?.trim();
  if (!key || isPlaceholderAnalyticsValue(key)) {
    return null;
  }
  return normalizeAnalyticsServiceUrl(process.env.AI_ANALYTICS_SERVICE_URL);
}

function toPythonPayload(input: AiAnalyticsInput): Record<string, unknown> {
  return {
    workspace_id: input.workspaceId,
    workspace_name: input.workspaceName,
    scope: input.scope,
    currency: input.currency,
    current_cash_balance: input.currentCashBalance,
    horizon_months: input.horizonMonths ?? 6,
    transactions: input.transactions.map((t) => ({
      id: t.id,
      date: t.date,
      amount: Math.max(0, Number(t.amount) || 0),
      type: t.type,
      category: t.category || 'Uncategorized',
      merchant: t.merchant ?? '',
      description: t.description ?? '',
      is_internal_transfer: Boolean(t.isInternalTransfer || t.type === 'transfer'),
    })),
    upcoming_obligations: (input.upcomingObligations ?? []).map((o) => ({
      id: o.id,
      title: o.title,
      amount: Math.max(0, Number(o.amount) || 0),
      due_date: o.dueDate,
      status: o.status,
    })),
    budgets: (input.budgets ?? []).map((b) => ({
      id: b.id,
      category: b.category,
      limit_amount: Math.max(0, Number(b.limitAmount) || 0),
      spent_amount: Math.max(0, Number(b.spentAmount) || 0),
      previous_spent: Math.max(0, Number(b.previousSpent ?? 0) || 0),
    })),
    overdue_receivables: Math.max(0, Number(input.overdueReceivables ?? 0) || 0),
  };
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function callPythonFastApi<T>(
  endpoint: '/api/v1/analytics/forecast' | '/api/v1/analytics/anomalies' | '/api/v1/analytics/insights',
  input: AiAnalyticsInput
): Promise<T | null> {
  const baseUrl = parseValidatedServiceUrl();
  const serviceKey = process.env.AI_ANALYTICS_SERVICE_KEY?.trim();
  if (!baseUrl || !serviceKey) return null;

  if (Date.now() < pythonServiceBackoffUntilMs) {
    return null;
  }

  const isProd = process.env.NODE_ENV === 'production';
  const defaultTimeoutMs = isProd ? 15000 : 2500;
  const rawTimeout = Number(process.env.AI_ANALYTICS_TIMEOUT_MS || defaultTimeoutMs);
  const timeoutMs = Number.isFinite(rawTimeout)
    ? Math.max(1000, Math.min(45000, rawTimeout))
    : defaultTimeoutMs;

  const maxAttempts = isProd ? 2 : 1;
  const serializedPayload = JSON.stringify(toPythonPayload(input));

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-FinTrack-Service-Key': serviceKey,
          'X-Workspace-Id': input.workspaceId,
          'X-Workspace-Scope': input.scope,
        },
        body: serializedPayload,
        signal: controller.signal,
      });

      if (res.ok) {
        pythonServiceBackoffUntilMs = 0;
        return (await res.json()) as T;
      }

      // Retry once in production on transient cold-start / upstream gateway statuses (502, 503, 504)
      const retryableStatus = res.status === 502 || res.status === 503 || res.status === 504;
      if (!retryableStatus || attempt === maxAttempts) {
        if (retryableStatus) {
          pythonServiceBackoffUntilMs = Date.now() + ANALYTICS_CIRCUIT_COOLDOWN_MS;
        }
        return null;
      }
    } catch {
      if (attempt === maxAttempts) {
        pythonServiceBackoffUntilMs = Date.now() + ANALYTICS_CIRCUIT_COOLDOWN_MS;
        return null;
      }
    } finally {
      clearTimeout(timeout);
    }

    await sleepMs(750 * attempt);
  }

  return null;
}

/* ============================================================================
 * PURE STATISTICAL + ISOLATION FOREST PARITY ENGINE
 * ========================================================================== */

function dampedLinearForecast(values: number[], horizon: number): { preds: number[]; stdErr: number } {
  const n = values.length;
  if (n === 0) {
    return { preds: new Array<number>(horizon).fill(0), stdErr: 0 };
  }
  if (n === 1) {
    const base = Math.max(0, values[0]);
    return {
      preds: new Array<number>(horizon).fill(round2(base)),
      stdErr: Math.max(base * 0.15, 1),
    };
  }

  const weights = values.map((_, idx) => 0.6 + (0.8 * idx) / (n - 1));
  const wSum = weights.reduce((a, b) => a + b, 0);
  const wMeanX = weights.reduce((acc, w, i) => acc + w * i, 0) / wSum;
  const wMeanY = weights.reduce((acc, w, i) => acc + w * values[i], 0) / wSum;

  let num = 0;
  let denom = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = i - wMeanX;
    num += weights[i] * dx * (values[i] - wMeanY);
    denom += weights[i] * dx * dx;
  }
  const rawSlope = denom > 0 ? num / denom : 0;
  const maxSlope = Math.max(Math.abs(wMeanY) * 0.06, 1);
  const dampedSlope = Math.max(-maxSlope, Math.min(maxSlope, rawSlope * 0.65));

  const residuals = values.map((v, i) => v - (wMeanY + dampedSlope * (i - wMeanX)));
  const meanRes = residuals.reduce((a, b) => a + b, 0) / n;
  const variance =
    n > 2
      ? residuals.reduce((acc, r) => acc + Math.pow(r - meanRes, 2), 0) / (n - 1)
      : Math.pow(wMeanY * 0.12, 2);
  const stdErr = Math.max(Math.sqrt(Math.max(0, variance)), Math.max(wMeanY * 0.08, 1));

  const lastLevel = values[n - 1] * 0.55 + wMeanY * 0.45;
  const preds: number[] = [];
  for (let h = 1; h <= horizon; h += 1) {
    const decay = Math.pow(0.85, h - 1);
    preds.push(round2(Math.max(0, lastLevel + dampedSlope * h * decay)));
  }
  return { preds, stdErr };
}

function medianOf(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Deterministic Isolation Forest scorer (seeded LCG, 64 isolation trees)
 * over [amount, categoryCode, dayOfMonth] matching Scikit-learn IsolationForest semantics.
 */
function computeIsolationForestScores(features: number[][]): number[] {
  const n = features.length;
  if (n < 5) return new Array<number>(n).fill(0);

  let seed = 42;
  const nextRand = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const cFactor = (size: number): number => {
    if (size <= 1) return 0;
    if (size === 2) return 1;
    const harmonic = Math.log(size - 1) + 0.5772156649;
    return 2 * harmonic - (2 * (size - 1)) / size;
  };

  const dims = features[0].length;
  const numTrees = 64;
  const maxDepth = Math.ceil(Math.log2(n));
  const totalPathLengths = new Array<number>(n).fill(0);

  const traverseDepth = (indices: number[], targetIdx: number, depth: number): number => {
    if (indices.length <= 1 || depth >= maxDepth) {
      return depth + cFactor(indices.length);
    }
    const dim = Math.floor(nextRand() * dims);
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const idx of indices) {
      const v = features[idx][dim];
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
    if (maxVal - minVal < 1e-9) {
      return depth + cFactor(indices.length);
    }
    const split = minVal + nextRand() * (maxVal - minVal);
    const goLeft = features[targetIdx][dim] < split;
    const nextGroup = indices.filter((idx) =>
      goLeft ? features[idx][dim] < split : features[idx][dim] >= split
    );
    return traverseDepth(nextGroup, targetIdx, depth + 1);
  };

  const allIndices = Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t < numTrees; t += 1) {
    for (let i = 0; i < n; i += 1) {
      totalPathLengths[i] += traverseDepth(allIndices, i, 0);
    }
  }

  const cn = Math.max(cFactor(n), 1);
  return totalPathLengths.map((sumDepth) => {
    const avgDepth = sumDepth / numTrees;
    return round2(Math.min(0.99, Math.max(0, Math.pow(2, -avgDepth / cn))));
  });
}

export function computeStatisticalForecastLocal(
  input: AiAnalyticsInput,
  referenceDate = new Date()
): CashFlowForecastResult {
  const horizon = Math.max(1, Math.min(12, Math.round(input.horizonMonths ?? 6)));
  const cleanTx = input.transactions.filter(
    (t) => !t.isInternalTransfer && t.type !== 'transfer' && /^\d{4}-\d{2}-\d{2}/.test(t.date)
  );

  const monthlyIncome = new Map<string, number>();
  const monthlyExpense = new Map<string, number>();
  for (const tx of cleanTx) {
    const mKey = tx.date.slice(0, 7);
    if (tx.type === 'income') {
      monthlyIncome.set(mKey, (monthlyIncome.get(mKey) ?? 0) + tx.amount);
    } else if (tx.type === 'expense') {
      monthlyExpense.set(mKey, (monthlyExpense.get(mKey) ?? 0) + tx.amount);
    }
  }

  const sortedMonths = Array.from(new Set([...monthlyIncome.keys(), ...monthlyExpense.keys()])).sort();
  const incomeSeries = sortedMonths.map((m) => monthlyIncome.get(m) ?? 0);
  const expenseSeries = sortedMonths.map((m) => monthlyExpense.get(m) ?? 0);

  const { preds: predIncome, stdErr: incStd } = dampedLinearForecast(incomeSeries, horizon);
  const { preds: predExpense, stdErr: expStd } = dampedLinearForecast(expenseSeries, horizon);

  const baseYear = referenceDate.getUTCFullYear();
  const baseMonth = referenceDate.getUTCMonth() + 1;
  const currMonthKey = `${baseYear}-${String(baseMonth).padStart(2, '0')}`;

  const obligationByMonth = new Map<string, number>();
  let upcomingPressureTotal = 0;
  const activeObligations = (input.upcomingObligations ?? []).filter(
    (o) => o.status.toLowerCase() !== 'paid'
  );
  for (const ob of activeObligations) {
    upcomingPressureTotal += ob.amount;
    const key = ob.dueDate.length >= 7 ? ob.dueDate.slice(0, 7) : currMonthKey;
    obligationByMonth.set(key, (obligationByMonth.get(key) ?? 0) + ob.amount);
  }

  const combinedStd = Math.sqrt(incStd * incStd + expStd * expStd);
  const meanIncome = predIncome.reduce((a, b) => a + b, 0) / Math.max(predIncome.length, 1);
  const meanExpense = predExpense.reduce((a, b) => a + b, 0) / Math.max(predExpense.length, 1);
  const avgScale = Math.max(meanIncome, meanExpense, 1);
  const uncertaintyMarginPct = Number(
    Math.min(45, Math.max(8, (combinedStd / avgScale) * 100)).toFixed(1)
  );
  const confidenceLevelPct = Number(
    Math.max(55, Math.min(92, 95 - uncertaintyMarginPct * 0.7)).toFixed(1)
  );

  let runningBalance = round2(input.currentCashBalance);
  const series: ForecastMonthPoint[] = [];
  const shortageMonths: string[] = [];

  for (let i = 0; i < horizon; i += 1) {
    const { year, month } = addMonths(baseYear, baseMonth, i + 1);
    const mKey = `${year}-${String(month).padStart(2, '0')}`;
    const label = `${MONTH_NAMES[month - 1]} ${String(year).slice(2)}`;

    let obPressure = round2(obligationByMonth.get(mKey) ?? 0);
    if (i === 0) {
      obPressure = round2(obPressure + (obligationByMonth.get(currMonthKey) ?? 0));
    }

    const expectedIncome = round2(predIncome[i]);
    const expectedExpenses = round2(Math.max(predExpense[i], obPressure));
    const netCashFlow = round2(expectedIncome - expectedExpenses);
    runningBalance = round2(runningBalance + netCashFlow);

    const band = round2(combinedStd * 1.28 * Math.sqrt(i + 1));
    const lowerBoundBalance = round2(runningBalance - band);
    const upperBoundBalance = round2(runningBalance + band);
    const shortageRisk = runningBalance < 0 || lowerBoundBalance < 0;
    if (shortageRisk) {
      shortageMonths.push(label);
    }

    series.push({
      monthKey: mKey,
      label,
      expectedIncome,
      expectedExpenses,
      netCashFlow,
      estimatedCashBalance: runningBalance,
      lowerBoundBalance,
      upperBoundBalance,
      upcomingPaymentPressure: obPressure,
      shortageRisk,
    });
  }

  const assumptions = [
    `Statistical damped-trend model fitted on ${sortedMonths.length} historical month(s) of verified ${input.scope} ledger records (internal transfers excluded).`,
    `Upcoming payment pressure incorporates ${activeObligations.length} unpaid scheduled obligation(s) totaling ${formatMoneyPlain(upcomingPressureTotal, input.currency)}.`,
    `Confidence bands represent an 80% uncertainty range widening over the ${horizon}-month horizon (±${uncertaintyMarginPct}% baseline volatility).`,
    'Forecast figures are statistical estimates only and should not be treated as guaranteed cash balances.',
  ];
  if (input.scope === 'business' && (input.overdueReceivables ?? 0) > 0) {
    assumptions.push(
      `Excludes ${formatMoneyPlain(input.overdueReceivables ?? 0, input.currency)} in overdue client receivables until payment is actually collected.`
    );
  }

  return {
    engine: 'node-statistical-engine',
    modelName: 'Damped Weighted Linear Trend + 80% Volatility Confidence Band',
    isEstimate: true,
    disclaimer:
      'ESTIMATE ONLY: Projected cash balances and flows are statistical forecasts derived from historical authorized workspace records and carry uncertainty.',
    workspaceId: input.workspaceId,
    scope: input.scope,
    currency: input.currency,
    startingCashBalance: round2(input.currentCashBalance),
    horizonMonths: horizon,
    totalExpectedIncome: round2(series.reduce((s, p) => s + p.expectedIncome, 0)),
    totalExpectedExpenses: round2(series.reduce((s, p) => s + p.expectedExpenses, 0)),
    endingEstimatedCashBalance:
      series.length > 0 ? series[series.length - 1].estimatedCashBalance : round2(input.currentCashBalance),
    shortageMonths,
    upcomingPaymentPressureTotal: round2(upcomingPressureTotal),
    confidenceLevelPct,
    uncertaintyMarginPct,
    assumptions,
    series,
  };
}

export function computeAnomalyDetectionLocal(input: AiAnalyticsInput): AnomalyDetectionResult {
  const expenses = input.transactions
    .filter(
      (t) =>
        !t.isInternalTransfer &&
        t.type === 'expense' &&
        t.amount > 0 &&
        /^\d{4}-\d{2}-\d{2}/.test(t.date)
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  if (expenses.length === 0) {
    return {
      engine: 'node-statistical-engine',
      modelSummary: 'Isolation Forest + Modified Z-Score + Duplicate Fingerprinting',
      workspaceId: input.workspaceId,
      scope: input.scope,
      currency: input.currency,
      analyzedTransactions: 0,
      anomalies: [],
    };
  }

  const anomalies: AnomalyItem[] = [];
  const seenPairs = new Set<string>();

  // 1. Possible duplicate transactions (same amount + same merchant/description within 3 days)
  for (let i = 0; i < expenses.length; i += 1) {
    for (let j = i + 1; j < expenses.length; j += 1) {
      const a = expenses[i];
      const b = expenses[j];
      const dayDiff = Math.abs(
        Math.round(
          (new Date(`${b.date.slice(0, 10)}T00:00:00Z`).getTime() -
            new Date(`${a.date.slice(0, 10)}T00:00:00Z`).getTime()) /
            86_400_000
        )
      );
      const sameAmount = Math.abs(a.amount - b.amount) < 0.01;
      const merchA = (a.merchant || '').trim().toLowerCase();
      const merchB = (b.merchant || '').trim().toLowerCase();
      const descA = (a.description || '').trim().toLowerCase();
      const descB = (b.description || '').trim().toLowerCase();
      const sameTarget = (merchA !== '' && merchA === merchB) || (descA !== '' && descA === descB);

      if (dayDiff <= 3 && sameAmount && sameTarget) {
        const pairKey = [a.id, b.id].sort().join('::');
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);
        const targetLabel = b.merchant || b.description || b.category;
        anomalies.push({
          id: `anom-dup-${b.id}`,
          transactionId: b.id,
          alertType: 'POSSIBLE_DUPLICATE',
          severity: 'HIGH',
          algorithm: 'Duplicate Transaction Fingerprinting',
          anomalyScore: 0.91,
          title: `Possible Duplicate Expense: ${targetLabel}`,
          explanation: `Two ${formatMoneyPlain(b.amount, input.currency)} charges for ${targetLabel} occurred within ${dayDiff} day(s) (${a.date.slice(0, 10)} and ${b.date.slice(0, 10)}). Review to confirm both transactions are legitimate.`,
          detectedAmount: round2(b.amount),
          expectedAmount: round2(b.amount),
          category: b.category,
          date: b.date.slice(0, 10),
          status: 'OPEN',
        });
      }
    }
  }

  // 2. Isolation Forest + Modified Z-Score on expense amounts & pattern features
  const amounts = expenses.map((e) => e.amount);
  const medianAmt = medianOf(amounts);
  const mad = medianOf(amounts.map((v) => Math.abs(v - medianAmt)));
  const meanAmt = amounts.reduce((a, b) => a + b, 0) / amounts.length;
  const stdAmt = Math.sqrt(
    amounts.reduce((acc, v) => acc + Math.pow(v - meanAmt, 2), 0) / Math.max(amounts.length, 1)
  );

  const catList = Array.from(new Set(expenses.map((e) => e.category)));
  const features = expenses.map((e) => [
    e.amount,
    catList.indexOf(e.category),
    Number(e.date.slice(8, 10)) || 15,
  ]);
  const isoScores = computeIsolationForestScores(features);
  const flaggedTxIds = new Set(anomalies.map((a) => a.transactionId));

  expenses.forEach((tx, idx) => {
    const modZ =
      mad > 0
        ? (0.6745 * (tx.amount - medianAmt)) / mad
        : stdAmt > 0
          ? (tx.amount - meanAmt) / stdAmt
          : 0;
    const isIsoOutlier = isoScores[idx] >= 0.62 && tx.amount > medianAmt * 1.45;
    const isStatOutlier = modZ >= 2.5 && tx.amount > medianAmt * 1.6;

    if ((isIsoOutlier || isStatOutlier) && !flaggedTxIds.has(tx.id)) {
      const score = round2(Math.max(isoScores[idx], Math.min(0.98, Math.abs(modZ) / 5)));
      const severity: AnomalyItem['severity'] =
        score >= 0.85 || tx.amount > medianAmt * 3.5
          ? 'CRITICAL'
          : score >= 0.65
            ? 'HIGH'
            : 'MEDIUM';
      const algorithm =
        isIsoOutlier && isStatOutlier
          ? 'Isolation Forest + Modified Z-Score'
          : isIsoOutlier
            ? 'Isolation Forest Pattern Outlier'
            : 'Modified Z-Score Statistical Outlier';
      const ratio = Number((tx.amount / Math.max(medianAmt, 1)).toFixed(1));

      anomalies.push({
        id: `anom-amt-${tx.id}`,
        transactionId: tx.id,
        alertType: isStatOutlier ? 'UNUSUAL_AMOUNT' : 'UNEXPECTED_PATTERN',
        severity,
        algorithm,
        anomalyScore: score,
        title: `Unusual ${tx.category} Expense (${ratio}x median)`,
        explanation: `${tx.description || tx.merchant || tx.category} (${formatMoneyPlain(tx.amount, input.currency)}) is ${ratio}x above your typical median expense (${formatMoneyPlain(medianAmt, input.currency)}) and scored ${score.toFixed(2)} via ${algorithm}.`,
        detectedAmount: round2(tx.amount),
        expectedAmount: round2(medianAmt),
        category: tx.category,
        date: tx.date.slice(0, 10),
        status: 'OPEN',
      });
    }
  });

  // 3. Sudden Category Expense Increase (latest month vs previous month)
  const months = Array.from(new Set(expenses.map((e) => e.date.slice(0, 7)))).sort();
  if (months.length >= 2) {
    const currM = months[months.length - 1];
    const prevM = months[months.length - 2];
    const currMap = new Map<string, number>();
    const prevMap = new Map<string, number>();
    for (const tx of expenses) {
      const mk = tx.date.slice(0, 7);
      if (mk === currM) currMap.set(tx.category, (currMap.get(tx.category) ?? 0) + tx.amount);
      if (mk === prevM) prevMap.set(tx.category, (prevMap.get(tx.category) ?? 0) + tx.amount);
    }
    for (const [cat, currVal] of currMap.entries()) {
      const prevVal = prevMap.get(cat) ?? 0;
      if (prevVal > 0 && currVal >= prevVal * 1.3 && currVal - prevVal >= 500) {
        const pct = Number((((currVal - prevVal) / prevVal) * 100).toFixed(1));
        anomalies.push({
          id: `anom-cat-${currM}-${cat.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          transactionId: null,
          alertType: 'SUDDEN_EXPENSE_INCREASE',
          severity: pct >= 50 ? 'HIGH' : 'MEDIUM',
          algorithm: 'Period-over-Period Category Variance',
          anomalyScore: round2(Math.min(0.95, pct / 100)),
          title: `Sudden ${cat} Spend Increase (+${pct}%)`,
          explanation: `${cat} spending climbed from ${formatMoneyPlain(prevVal, input.currency)} in ${prevM} to ${formatMoneyPlain(currVal, input.currency)} in ${currM} (+${pct}%).`,
          detectedAmount: round2(currVal),
          expectedAmount: round2(prevVal),
          category: cat,
          date: `${currM}-01`,
          status: 'OPEN',
        });
      }
    }
  }

  const sevRank: Record<AnomalyItem['severity'], number> = {
    CRITICAL: 0,
    HIGH: 1,
    MEDIUM: 2,
    LOW: 3,
  };
  anomalies.sort((a, b) => sevRank[a.severity] - sevRank[b.severity] || b.anomalyScore - a.anomalyScore);

  return {
    engine: 'node-statistical-engine',
    modelSummary: 'Isolation Forest + Modified Z-Score + Duplicate Fingerprinting + Category Spike Analysis',
    workspaceId: input.workspaceId,
    scope: input.scope,
    currency: input.currency,
    analyzedTransactions: expenses.length,
    anomalies: anomalies.slice(0, 25),
  };
}

export function computeSmartInsightsLocal(input: AiAnalyticsInput): SmartInsightsResult {
  const anomaliesRes = computeAnomalyDetectionLocal(input);
  const insights: SmartInsightItem[] = [];

  // 1. Budget overruns
  for (const b of input.budgets ?? []) {
    if (b.limitAmount > 0 && b.spentAmount > b.limitAmount) {
      const overBy = round2(b.spentAmount - b.limitAmount);
      const util = Number(((b.spentAmount / b.limitAmount) * 100).toFixed(1));
      insights.push({
        id: `ins-budget-${b.id}`,
        category: b.category,
        kind: 'BUDGET_OVERRUN',
        severity: util >= 120 ? 'CRITICAL' : 'WARNING',
        title: `${b.category} Budget Exceeded (${util}% used)`,
        summary: `${b.category} reached ${formatMoneyPlain(b.spentAmount, input.currency)} against your ${formatMoneyPlain(b.limitAmount, input.currency)} budget (over by ${formatMoneyPlain(overBy, input.currency)}).`,
        impactAmount: overBy,
        recommendation: `Trim discretionary ${b.category} expenses or review your budget allocation.`,
      });
    }
  }

  // 2. Top anomalies -> Smart Insights
  for (const anom of anomaliesRes.anomalies.slice(0, 6)) {
    const kind: SmartInsightKind =
      anom.alertType === 'POSSIBLE_DUPLICATE'
        ? 'POSSIBLE_DUPLICATE'
        : anom.alertType === 'SUDDEN_EXPENSE_INCREASE'
          ? 'EXPENSE_INCREASE'
          : 'UNUSUAL_EXPENSE';
    insights.push({
      id: `ins-${anom.id}`,
      category: anom.category,
      kind,
      severity: anom.severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
      title: anom.title,
      summary: anom.explanation,
      impactAmount: round2(Math.abs(anom.detectedAmount - anom.expectedAmount) || anom.detectedAmount),
      recommendation: 'Inspect this alert in Anomaly Detection and record your review status.',
    });
  }

  // 3. Spending trend + retention suggestion
  const cleanTx = input.transactions.filter((t) => !t.isInternalTransfer && t.type !== 'transfer');
  const totalIncome = cleanTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const expenses = cleanTx.filter((t) => t.type === 'expense');
  const totalExpense = expenses.reduce((s, t) => s + t.amount, 0);

  if (expenses.length > 0) {
    const byCat = new Map<string, number>();
    for (const e of expenses) {
      byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amount);
    }
    const [topCat, topAmt] = Array.from(byCat.entries()).sort((a, b) => b[1] - a[1])[0];
    const share = Number(((topAmt / Math.max(totalExpense, 1)) * 100).toFixed(1));
    insights.push({
      id: 'ins-top-spend-trend',
      category: topCat,
      kind: 'SPENDING_TREND',
      severity: 'INFO',
      title: `Primary Spend Driver: ${topCat} (${share}% of outflow)`,
      summary: `${topCat} accounts for ${formatMoneyPlain(topAmt, input.currency)} (${share}%) of total analyzed ${input.scope} expenses (${formatMoneyPlain(totalExpense, input.currency)}).`,
      impactAmount: round2(topAmt * 0.1),
      recommendation: `Reducing ${topCat} by 10% would free ${formatMoneyPlain(topAmt * 0.1, input.currency)} in liquidity.`,
    });
  }

  if (totalIncome > 0) {
    const netSurplus = round2(totalIncome - totalExpense);
    const netRate = Number(((netSurplus / totalIncome) * 100).toFixed(1));
    insights.push({
      id: 'ins-net-retention',
      category: 'Cash Flow',
      kind: 'SUGGESTION',
      severity: netRate < 15 ? 'WARNING' : 'INFO',
      title: `${input.scope === 'personal' ? 'Savings Rate' : 'Operating Profit Margin'}: ${netRate}%`,
      summary: `Analyzed inflows of ${formatMoneyPlain(totalIncome, input.currency)} vs outflows of ${formatMoneyPlain(totalExpense, input.currency)} produced a net surplus of ${formatMoneyPlain(netSurplus, input.currency)}.`,
      impactAmount: Math.max(0, netSurplus),
      recommendation:
        netRate < 20
          ? 'Target at least 20% net retention by trimming top non-essential spend categories.'
          : 'Maintain strong retention and allocate surplus toward savings goals or reserves.',
    });
  }

  return {
    engine: 'node-statistical-engine',
    workspaceId: input.workspaceId,
    scope: input.scope,
    currency: input.currency,
    insights,
  };
}

/* ============================================================================
 * PUBLIC ASYNC BRIDGE FUNCTIONS (Python FastAPI first, deterministic parity fallback)
 * ========================================================================== */

interface PythonForecastWire {
  model_name: string;
  disclaimer: string;
  workspace_id: string;
  scope: WorkspaceScope;
  currency: string;
  starting_cash_balance: number;
  horizon_months: number;
  total_expected_income: number;
  total_expected_expenses: number;
  ending_estimated_cash_balance: number;
  shortage_months: string[];
  upcoming_payment_pressure_total: number;
  confidence_level_pct: number;
  uncertainty_margin_pct: number;
  assumptions: string[];
  series: Array<{
    month_key: string;
    label: string;
    expected_income: number;
    expected_expenses: number;
    net_cash_flow: number;
    estimated_cash_balance: number;
    lower_bound_balance: number;
    upper_bound_balance: number;
    upcoming_payment_pressure: number;
    shortage_risk: boolean;
  }>;
}

export async function runCashFlowForecast(input: AiAnalyticsInput): Promise<CashFlowForecastResult> {
  const remote = await callPythonFastApi<PythonForecastWire>('/api/v1/analytics/forecast', input);
  if (remote) {
    return {
      engine: 'python-fastapi',
      modelName: remote.model_name,
      isEstimate: true,
      disclaimer: remote.disclaimer,
      workspaceId: remote.workspace_id,
      scope: remote.scope,
      currency: remote.currency,
      startingCashBalance: remote.starting_cash_balance,
      horizonMonths: remote.horizon_months,
      totalExpectedIncome: remote.total_expected_income,
      totalExpectedExpenses: remote.total_expected_expenses,
      endingEstimatedCashBalance: remote.ending_estimated_cash_balance,
      shortageMonths: remote.shortage_months,
      upcomingPaymentPressureTotal: remote.upcoming_payment_pressure_total,
      confidenceLevelPct: remote.confidence_level_pct,
      uncertaintyMarginPct: remote.uncertainty_margin_pct,
      assumptions: remote.assumptions,
      series: remote.series.map((pt) => ({
        monthKey: pt.month_key,
        label: pt.label,
        expectedIncome: pt.expected_income,
        expectedExpenses: pt.expected_expenses,
        netCashFlow: pt.net_cash_flow,
        estimatedCashBalance: pt.estimated_cash_balance,
        lowerBoundBalance: pt.lower_bound_balance,
        upperBoundBalance: pt.upper_bound_balance,
        upcomingPaymentPressure: pt.upcoming_payment_pressure,
        shortageRisk: pt.shortage_risk,
      })),
    };
  }
  return computeStatisticalForecastLocal(input);
}

interface PythonAnomalyWire {
  model_summary: string;
  workspace_id: string;
  scope: WorkspaceScope;
  currency: string;
  analyzed_transactions: number;
  anomalies: Array<{
    id: string;
    transaction_id: string | null;
    alert_type: AnomalyAlertType;
    severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    algorithm: string;
    anomaly_score: number;
    title: string;
    explanation: string;
    detected_amount: number;
    expected_amount: number;
    category: string;
    date: string;
    status: AnomalyReviewStatus;
  }>;
}

export async function runAnomalyDetection(input: AiAnalyticsInput): Promise<AnomalyDetectionResult> {
  const remote = await callPythonFastApi<PythonAnomalyWire>('/api/v1/analytics/anomalies', input);
  if (remote) {
    return {
      engine: 'python-fastapi',
      modelSummary: remote.model_summary,
      workspaceId: remote.workspace_id,
      scope: remote.scope,
      currency: remote.currency,
      analyzedTransactions: remote.analyzed_transactions,
      anomalies: remote.anomalies.map((a) => ({
        id: a.id,
        transactionId: a.transaction_id,
        alertType: a.alert_type,
        severity: a.severity,
        algorithm: a.algorithm,
        anomalyScore: a.anomaly_score,
        title: a.title,
        explanation: a.explanation,
        detectedAmount: a.detected_amount,
        expectedAmount: a.expected_amount,
        category: a.category,
        date: a.date,
        status: a.status,
      })),
    };
  }
  return computeAnomalyDetectionLocal(input);
}

interface PythonInsightsWire {
  workspace_id: string;
  scope: WorkspaceScope;
  currency: string;
  insights: Array<{
    id: string;
    category: string;
    kind: SmartInsightKind;
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
    title: string;
    summary: string;
    impact_amount: number;
    recommendation: string;
  }>;
}

export async function runSmartInsights(input: AiAnalyticsInput): Promise<SmartInsightsResult> {
  const remote = await callPythonFastApi<PythonInsightsWire>('/api/v1/analytics/insights', input);
  if (remote) {
    return {
      engine: 'python-fastapi',
      workspaceId: remote.workspace_id,
      scope: remote.scope,
      currency: remote.currency,
      insights: remote.insights.map((i) => ({
        id: i.id,
        category: i.category,
        kind: i.kind,
        severity: i.severity,
        title: i.title,
        summary: i.summary,
        impactAmount: i.impact_amount,
        recommendation: i.recommendation,
      })),
    };
  }
  return computeSmartInsightsLocal(input);
}
