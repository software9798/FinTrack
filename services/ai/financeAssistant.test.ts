import test from 'node:test';
import assert from 'node:assert/strict';
import { generateAiFinanceReply } from './financeAssistant';
import {
  DEMO_ACCOUNTS,
  DEMO_ASSETS_LIABILITIES,
  DEMO_BILLS,
  DEMO_BUDGETS,
  DEMO_GOALS,
  DEMO_TRANSACTIONS,
} from '../../apps/web/src/data/demoFinanceData';
import {
  computeFinancialHealth,
  computeNetWorthSummary,
  computeSpendingBreakdown,
} from '../../apps/web/src/utils/financeCalculations';

function buildSnapshot() {
  const netWorth = computeNetWorthSummary(DEMO_ACCOUNTS, DEMO_ASSETS_LIABILITIES);
  const { totalExpenses, slices } = computeSpendingBreakdown(DEMO_TRANSACTIONS);
  const health = computeFinancialHealth({
    netWorth,
    transactions: DEMO_TRANSACTIONS,
    budgets: DEMO_BUDGETS,
    bills: DEMO_BILLS,
  });
  return {
    netWorth,
    health,
    transactions: DEMO_TRANSACTIONS,
    spendingSlices: slices,
    totalExpenses,
    budgets: DEMO_BUDGETS,
    goals: DEMO_GOALS,
    bills: DEMO_BILLS,
  };
}

test('generateAiFinanceReply returns monthly expenses insight with highlights', () => {
  const reply = generateAiFinanceReply('Show my expenses this month', buildSnapshot());
  assert.equal(reply.role, 'assistant');
  assert.match(reply.content, /expenses total ₹/i);
  assert.ok((reply.highlights?.length ?? 0) >= 2);
});

test('generateAiFinanceReply returns actionable budget recommendation for budget prompts', () => {
  const reply = generateAiFinanceReply('Suggested budget actions', buildSnapshot());
  assert.ok(reply.action, 'Expected a suggested budget action');
  assert.equal(reply.action?.category, 'Shopping');
  assert.ok((reply.action?.newLimit ?? 0) > 0);
});

test('generateAiFinanceReply returns next month cash flow forecast', () => {
  const reply = generateAiFinanceReply('Forecast next month', buildSnapshot());
  assert.match(reply.content, /projected inflow/i);
  assert.ok(reply.highlights?.some((h) => h.label === 'Expected Surplus'));
});
