import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBusinessRevenueExpenseSeries,
  computeBusinessExpenseBreakdown,
  computeBusinessHealth,
  computeBusinessKpis,
} from './businessCalculations';
import {
  createStarterBusinessWorkspace,
  DEMO_BUSINESS_WORKSPACES,
} from '../data/demoBusinessData';

const abcTech = DEMO_BUSINESS_WORKSPACES[0];

test('computeBusinessKpis computes exact revenue, expenses, net profit, and cash balance for ABC Technologies', () => {
  const kpis = computeBusinessKpis(abcTech, 'this_month');
  assert.equal(kpis.totalRevenue, 320000);
  assert.equal(kpis.totalExpenses, 70000);
  assert.equal(kpis.netProfit, 250000);
  assert.equal(kpis.cashBalance, 250000);
  assert.equal(kpis.profitMarginPct, 78);
});

test('computeBusinessKpis enforces strict company isolation when foreign transactions exist', () => {
  const contaminated = {
    ...abcTech,
    transactions: [
      ...abcTech.transactions,
      {
        id: 'foreign-1',
        companyId: 'personal-leak',
        date: '2025-05-28',
        dateLabel: 'Today',
        description: 'Personal Salary',
        counterparty: 'Employer',
        category: 'Client Revenue' as const,
        amount: 999999,
        type: 'income' as const,
        accountName: 'HDFC Salary',
        status: 'cleared' as const,
      },
    ],
  };
  const kpis = computeBusinessKpis(contaminated, 'this_month');
  assert.equal(kpis.totalRevenue, 320000);
});

test('computeBusinessKpis scales figures cleanly across date filters', () => {
  const month = computeBusinessKpis(abcTech, 'this_month');
  const quarter = computeBusinessKpis(abcTech, 'this_quarter');
  const year = computeBusinessKpis(abcTech, 'this_year');
  assert.ok(quarter.totalRevenue > month.totalRevenue);
  assert.ok(year.totalRevenue > quarter.totalRevenue);
});

test('computeBusinessExpenseBreakdown returns all 5 business categories summing to totalExpenses', () => {
  const res = computeBusinessExpenseBreakdown(abcTech, 'this_month');
  assert.equal(res.slices.length, 5);
  assert.deepEqual(
    res.slices.map((s) => s.category),
    ['Salaries', 'Marketing', 'Utilities', 'Purchases', 'Others']
  );
  assert.equal(res.totalExpenses, 70000);
  const sum = res.slices.reduce((a, b) => a + b.amount, 0);
  assert.equal(sum, res.totalExpenses);
});

test('buildBusinessRevenueExpenseSeries supports 6M, 1Y, and 2Y ranges', () => {
  assert.equal(buildBusinessRevenueExpenseSeries(abcTech, '6M').length, 6);
  assert.equal(buildBusinessRevenueExpenseSeries(abcTech, '1Y').length, 4);
  assert.equal(buildBusinessRevenueExpenseSeries(abcTech, '2Y').length, 4);
});

test('computeBusinessHealth returns bounded score and starter workspace factory creates valid isolated company', () => {
  const kpis = computeBusinessKpis(abcTech, 'this_month');
  const health = computeBusinessHealth(abcTech, kpis);
  assert.ok(health.score >= 10 && health.score <= 100);
  assert.ok(health.runwayMonths > 0);

  const created = createStarterBusinessWorkspace({
    name: 'Vertex Design LLP',
    industry: 'Architecture',
    openingBalance: 420000,
  });
  assert.equal(created.name, 'Vertex Design LLP');
  assert.equal(computeBusinessKpis(created, 'this_month').cashBalance, 420000);
});
