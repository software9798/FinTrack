import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIncomeExpenseSeries,
  computeFinancialHealth,
  computeGoalProgress,
  computeNetWorthSummary,
  computeSpendingBreakdown,
  formatINR,
} from './financeCalculations';
import {
  DEMO_ACCOUNTS,
  DEMO_ASSETS_LIABILITIES,
  DEMO_BILLS,
  DEMO_BUDGETS,
  DEMO_TRANSACTIONS,
} from '../data/demoFinanceData';

test('formatINR formats Indian Rupee values with proper grouping and signs', () => {
  assert.equal(formatINR(85000), '₹85,000');
  assert.equal(formatINR(250000), '₹2,50,000');
  assert.equal(formatINR(-2999), '-₹2,999');
  assert.equal(formatINR(70000, { showSign: true }), '+₹70,000');
  assert.equal(formatINR(120000, { compact: true }), '₹1.2L');
});

test('computeNetWorthSummary computes Total Assets, Liabilities, and Net Worth accurately', () => {
  const summary = computeNetWorthSummary(DEMO_ACCOUNTS, DEMO_ASSETS_LIABILITIES);
  assert.equal(summary.cashInBank, 245000);
  assert.equal(summary.savingsBalance, 680000);
  assert.equal(summary.totalAssets, 245000 + 680000 + 540000 + 265000 + 110000);
  assert.equal(summary.totalLiabilities, 18420 + 285000 + 51580);
  assert.equal(summary.netWorth, summary.totalAssets - summary.totalLiabilities);
});

test('computeNetWorthSummary keeps cashInBank and cashOnHand strictly disjoint (no double-counting)', () => {
  const accounts = [
    {
      id: 'a1',
      name: 'HDFC Salary',
      institution: 'HDFC',
      accountType: 'checking' as const,
      maskedNumber: '•••• 1111',
      balance: 140000,
      changePercent: 0,
      currency: 'INR' as const,
      workspace: 'personal' as const,
    },
    {
      id: 'a2',
      name: 'Daily Cash',
      institution: 'Wallet',
      accountType: 'cash' as const,
      maskedNumber: 'Cash',
      balance: 8500,
      changePercent: 0,
      currency: 'INR' as const,
      workspace: 'personal' as const,
    },
  ];
  const nw = computeNetWorthSummary(accounts, []);
  assert.equal(nw.cashInBank, 140000);
  assert.equal(nw.cashOnHand, 8500);
  assert.equal(nw.cashInBank + nw.cashOnHand, 148500);
  assert.equal(nw.totalAssets, 148500);
  assert.equal(nw.netWorth, 148500);
});

test('computeSpendingBreakdown aggregates real expense categories sorted descending by amount', () => {
  const result = computeSpendingBreakdown(DEMO_TRANSACTIONS);
  assert.equal(result.slices.length, 6);
  const categories = new Set(result.slices.map((s) => s.category));
  for (const expected of [
    'Food',
    'Shopping',
    'Transport',
    'Bills & Utilities',
    'Entertainment',
    'Others',
  ]) {
    assert.ok(categories.has(expected));
  }
  for (let i = 1; i < result.slices.length; i++) {
    assert.ok(result.slices[i - 1].amount >= result.slices[i].amount);
  }
  const sumSlices = result.slices.reduce((acc, s) => acc + s.amount, 0);
  assert.equal(sumSlices, result.totalExpenses);
  assert.ok(result.totalExpenses > 0);
});

test('buildIncomeExpenseSeries aggregates real transactions without synthetic multipliers and returns empty array when no data exists', () => {
  assert.deepEqual(buildIncomeExpenseSeries([], 'monthly'), []);

  const monthly = buildIncomeExpenseSeries(DEMO_TRANSACTIONS, 'monthly');
  const quarterly = buildIncomeExpenseSeries(DEMO_TRANSACTIONS, 'quarterly');
  const yearly = buildIncomeExpenseSeries(DEMO_TRANSACTIONS, 'yearly');

  assert.ok(monthly.length > 0);
  assert.ok(quarterly.length > 0);
  assert.ok(yearly.length > 0);
  const monthlyIncomeSum = monthly.reduce((acc, p) => acc + p.income, 0);
  const yearlyIncomeSum = yearly.reduce((acc, p) => acc + p.income, 0);
  assert.equal(monthlyIncomeSum, yearlyIncomeSum);
});

test('computeFinancialHealth returns score within 1..100 with 4 indicators and 0 for empty ledger', () => {
  const emptyReport = computeFinancialHealth({
    netWorth: computeNetWorthSummary([], []),
    transactions: [],
    budgets: [],
    bills: [],
  });
  assert.equal(emptyReport.overallScore, 0);

  const netWorth = computeNetWorthSummary(DEMO_ACCOUNTS, DEMO_ASSETS_LIABILITIES);
  const report = computeFinancialHealth({
    netWorth,
    transactions: DEMO_TRANSACTIONS,
    budgets: DEMO_BUDGETS,
    bills: DEMO_BILLS,
  });

  assert.ok(report.overallScore >= 1 && report.overallScore <= 100);
  assert.equal(report.indicators.length, 4);
  assert.ok(report.recommendations.length >= 1);
});

test('computeGoalProgress clamps goal completion percentage between 0 and 100', () => {
  assert.equal(computeGoalProgress(68000, 100000), 68);
  assert.equal(computeGoalProgress(150000, 100000), 100);
  assert.equal(computeGoalProgress(0, 100000), 0);
  assert.equal(computeGoalProgress(1000, 0), 0);
});
