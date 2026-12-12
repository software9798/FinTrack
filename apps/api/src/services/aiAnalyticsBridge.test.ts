import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAnomalyDetectionLocal,
  computeSmartInsightsLocal,
  computeStatisticalForecastLocal,
  normalizeAnalyticsServiceUrl,
  type AiAnalyticsInput,
} from './aiAnalyticsBridge';
import {
  computeBusinessVerifiedSummary,
  computePersonalVerifiedSummary,
  executeBusinessTool,
  executePersonalTool,
  type BusinessWorkspaceContext,
  type PersonalWorkspaceContext,
} from './aiFinanceTools';

function samplePersonalAnalyticsInput(): AiAnalyticsInput {
  return {
    workspaceId: 'ws-personal-1',
    workspaceName: 'Personal Finance',
    scope: 'personal',
    currency: 'INR',
    currentCashBalance: 150000,
    horizonMonths: 6,
    transactions: [
      { id: 't1', date: '2026-08-01', amount: 140000, type: 'income', category: 'Salary', merchant: 'Employer' },
      { id: 't2', date: '2026-08-05', amount: 22000, type: 'expense', category: 'Housing', merchant: 'Landlord', description: 'Rent' },
      { id: 't3', date: '2026-08-12', amount: 4500, type: 'expense', category: 'Food', merchant: 'Swiggy', description: 'Groceries' },
      { id: 't4', date: '2026-08-15', amount: 50000, type: 'transfer', category: 'Transfer', isInternalTransfer: true },
      { id: 't5', date: '2026-09-01', amount: 142000, type: 'income', category: 'Salary', merchant: 'Employer' },
      { id: 't6', date: '2026-09-05', amount: 22000, type: 'expense', category: 'Housing', merchant: 'Landlord', description: 'Rent' },
      { id: 't7', date: '2026-09-10', amount: 4800, type: 'expense', category: 'Food', merchant: 'Swiggy', description: 'Groceries' },
      { id: 't8', date: '2026-09-18', amount: 3200, type: 'expense', category: 'Transport', merchant: 'Uber', description: 'Commute' },
      { id: 't9', date: '2026-10-01', amount: 145000, type: 'income', category: 'Salary', merchant: 'Employer' },
      { id: 't10', date: '2026-10-05', amount: 22000, type: 'expense', category: 'Housing', merchant: 'Landlord', description: 'Rent' },
      { id: 't11', date: '2026-10-09', amount: 5100, type: 'expense', category: 'Food', merchant: 'Swiggy', description: 'Groceries' },
      // Sudden category spike + possible duplicate + extreme statistical/Isolation Forest outlier
      { id: 't12', date: '2026-10-12', amount: 8500, type: 'expense', category: 'Shopping', merchant: 'Croma', description: 'Headphones' },
      { id: 't13', date: '2026-10-13', amount: 8500, type: 'expense', category: 'Shopping', merchant: 'Croma', description: 'Headphones' },
      { id: 't14', date: '2026-10-18', amount: 95000, type: 'expense', category: 'Shopping', merchant: 'Luxury Watch Store', description: 'Watch Purchase' },
      { id: 't15', date: '2026-10-20', amount: 9500, type: 'expense', category: 'Transport', merchant: 'Air India', description: 'Flight Ticket' },
    ],
    upcomingObligations: [
      { id: 'b1', title: 'Home Rent', amount: 22000, dueDate: '2026-11-05', status: 'upcoming' },
      { id: 'b2', title: 'Broadband', amount: 1500, dueDate: '2026-11-12', status: 'due_soon' },
    ],
    budgets: [
      { id: 'bg1', category: 'Shopping', limitAmount: 20000, spentAmount: 112000, previousSpent: 6000 },
      { id: 'bg2', category: 'Food', limitAmount: 10000, spentAmount: 5100, previousSpent: 4800 },
    ],
  };
}

test('Module 4: Cash Flow Forecast returns explicit estimate, confidence bands, and excludes internal transfers', () => {
  const input = samplePersonalAnalyticsInput();
  const result = computeStatisticalForecastLocal(input, new Date('2026-10-25T00:00:00Z'));

  assert.equal(result.isEstimate, true);
  assert.equal(result.horizonMonths, 6);
  assert.equal(result.series.length, 6);
  assert.ok(result.disclaimer.includes('ESTIMATE ONLY'));
  assert.ok(result.assumptions.length >= 4);
  assert.equal(result.upcomingPaymentPressureTotal, 23500);

  // Confidence band must widen over time
  const firstSpread = result.series[0].upperBoundBalance - result.series[0].lowerBoundBalance;
  const lastSpread = result.series[5].upperBoundBalance - result.series[5].lowerBoundBalance;
  assert.ok(lastSpread > firstSpread, 'Uncertainty confidence band should widen across horizon');
});

test('Module 4: Cash Flow Forecast detects cash shortage risk when expenses outpace balance & inflows', () => {
  const shortageInput: AiAnalyticsInput = {
    workspaceId: 'ws-biz-shortage',
    workspaceName: 'Low Runway Corp',
    scope: 'business',
    currency: 'USD',
    currentCashBalance: 10000,
    horizonMonths: 4,
    transactions: [
      { id: 'b1', date: '2026-08-05', amount: 12000, type: 'income', category: 'Services' },
      { id: 'b2', date: '2026-08-15', amount: 28000, type: 'expense', category: 'Payroll' },
      { id: 'b3', date: '2026-09-05', amount: 11000, type: 'income', category: 'Services' },
      { id: 'b4', date: '2026-09-15', amount: 30000, type: 'expense', category: 'Payroll' },
    ],
    upcomingObligations: [
      { id: 'ob1', title: 'Server Cluster', amount: 15000, dueDate: '2026-11-10', status: 'upcoming' },
    ],
    overdueReceivables: 9000,
  };

  const result = computeStatisticalForecastLocal(shortageInput, new Date('2026-10-25T00:00:00Z'));
  assert.ok(result.shortageMonths.length > 0, 'Expected shortage months to be flagged');
  assert.ok(result.endingEstimatedCashBalance < 0);
  assert.ok(
    result.assumptions.some((a) => a.includes('overdue client receivables')),
    'Business forecast assumptions should document excluded overdue receivables'
  );
});

test('Module 5 & Module 3: Anomaly Detection identifies duplicates, extreme outliers, category spikes, and budget overruns', () => {
  const input = samplePersonalAnalyticsInput();
  const anomalies = computeAnomalyDetectionLocal(input);
  const insights = computeSmartInsightsLocal(input);

  const types = new Set(anomalies.anomalies.map((a) => a.alertType));
  assert.ok(types.has('POSSIBLE_DUPLICATE'), 'Should detect duplicate Croma charge within 1 day');
  assert.ok(
    types.has('UNUSUAL_AMOUNT') || types.has('UNEXPECTED_PATTERN'),
    'Should flag 95,000 watch purchase as statistical/Isolation Forest outlier'
  );
  assert.ok(types.has('SUDDEN_EXPENSE_INCREASE'), 'Should flag sudden Transport spend increase');

  for (const a of anomalies.anomalies) {
    assert.ok(a.explanation.length > 20, 'Each anomaly alert must be explainable');
    assert.equal(a.status, 'OPEN');
  }

  const insightKinds = new Set(insights.insights.map((i) => i.kind));
  assert.ok(insightKinds.has('BUDGET_OVERRUN'), 'Should flag Shopping budget overrun');
  assert.ok(insightKinds.has('SPENDING_TREND'), 'Should emit spending trend insight');
  assert.ok(insightKinds.has('SUGGESTION'), 'Should emit actionable savings suggestion');
});

test('Controlled Personal & Business AI Tools compute exact verified totals and enforce confirmation for actions', async () => {
  const nowMonth = new Date().toISOString().slice(0, 7);

  const personalCtx: PersonalWorkspaceContext = {
    scope: 'personal',
    workspaceId: 'p-1',
    workspaceName: 'Aarav Personal',
    currency: 'INR',
    accounts: [{ id: 'a1', name: 'HDFC Savings', accountType: 'savings', balance: 250000 }],
    transactions: [
      { id: 'pt1', date: `${nowMonth}-02`, amount: 150000, type: 'income', category: 'Salary' },
      { id: 'pt2', date: `${nowMonth}-05`, amount: 30000, type: 'expense', category: 'Shopping' },
      { id: 'pt3', date: `${nowMonth}-06`, amount: 10000, type: 'expense', category: 'Food' },
      { id: 'pt4', date: `${nowMonth}-07`, amount: 40000, type: 'transfer', category: 'Transfer', isInternalTransfer: true },
    ],
    budgets: [{ id: 'pb1', category: 'Shopping', limitAmount: 25000, spentAmount: 30000 }],
    goals: [],
    assets: [{ name: 'Index Fund', value: 500000, category: 'INVESTMENT' }],
    liabilities: [{ name: 'Car Loan', balance: 100000, category: 'LOAN' }],
    upcomingBills: [{ id: 'bill1', title: 'Electricity', amount: 3500, dueDate: `${nowMonth}-28`, status: 'due_soon' }],
  };

  const pSummary = computePersonalVerifiedSummary(personalCtx);
  assert.equal(pSummary.monthlyIncome, 150000);
  assert.equal(pSummary.monthlyExpenses, 40000);
  assert.equal(pSummary.netWorth, 650000);

  const budgetRec = await executePersonalTool(personalCtx, 'get_personal_budget_recommendation', {
    focusCategory: 'Shopping',
  });
  assert.ok(budgetRec.proposedAction, 'Budget recommendation should return a proposedAction');
  assert.equal(budgetRec.proposedAction?.requiresConfirmation, true);
  assert.equal(budgetRec.proposedAction?.scope, 'personal');

  const businessCtx: BusinessWorkspaceContext = {
    scope: 'business',
    workspaceId: 'b-1',
    workspaceName: 'ABC Technologies',
    legalName: 'ABC Technologies Pvt Ltd',
    currency: 'INR',
    gstin: '29AABCA1234F1Z5',
    accounts: [{ id: 'ba1', name: 'ICICI Current', accountType: 'current', balance: 800000 }],
    transactions: [
      { id: 'bt1', date: `${nowMonth}-03`, amount: 500000, type: 'income', category: 'Consulting' },
      { id: 'bt2', date: `${nowMonth}-08`, amount: 180000, type: 'expense', category: 'Payroll' },
    ],
    invoices: [
      {
        id: 'inv1',
        invoiceNumber: 'INV-1001',
        customerName: 'Acme Retail',
        issueDate: '2026-09-01',
        dueDate: '2026-09-15',
        totalAmount: 120000,
        paidAmount: 20000,
        balanceDue: 100000,
        status: 'OVERDUE',
      },
    ],
    vendorBills: [
      { id: 'vb1', title: 'AWS Cloud', amount: 45000, dueDate: `${nowMonth}-25`, status: 'upcoming' },
    ],
    budgets: [],
  };

  const bSummary = computeBusinessVerifiedSummary(businessCtx);
  assert.equal(bSummary.monthlyRevenue, 500000);
  assert.equal(bSummary.monthlyExpenses, 180000);
  assert.equal(bSummary.monthlyProfit, 320000);
  assert.equal(bSummary.totalReceivables, 100000);
  assert.equal(bSummary.overdueReceivables, 100000);

  const recTool = await executeBusinessTool(
    businessCtx,
    'get_business_overdue_invoices_and_receivables',
    { overdueOnly: true }
  );
  assert.equal(recTool.verifiedData.overdueReceivables, 100000);
  assert.equal(recTool.verifiedData.totalVendorPayables, 45000);
});

test('normalizeAnalyticsServiceUrl rejects placeholders and garbage while normalizing valid URLs and Render host:port', () => {
  assert.equal(normalizeAnalyticsServiceUrl(undefined), null);
  assert.equal(normalizeAnalyticsServiceUrl(''), null);
  assert.equal(normalizeAnalyticsServiceUrl('MY_AI_ANALYTICS_URL'), null);
  assert.equal(normalizeAnalyticsServiceUrl('https://<your-service>.onrender.com'), null);
  assert.equal(normalizeAnalyticsServiceUrl('https://example.com/analytics'), null);
  assert.equal(normalizeAnalyticsServiceUrl('not-a-valid-host'), null);

  assert.equal(
    normalizeAnalyticsServiceUrl('https://fintrack-ai-analytics.onrender.com/'),
    'https://fintrack-ai-analytics.onrender.com'
  );
  assert.equal(
    normalizeAnalyticsServiceUrl('fintrack-ai-analytics:10000'),
    'http://fintrack-ai-analytics:10000'
  );
  assert.equal(
    normalizeAnalyticsServiceUrl('http://127.0.0.1:8000/'),
    'http://127.0.0.1:8000'
  );
});

