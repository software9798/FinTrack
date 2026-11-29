import test from 'node:test';
import assert from 'node:assert/strict';
import { generateBusinessAiReply } from './businessAssistant';
import { DEMO_BUSINESS_WORKSPACES } from '../../apps/web/src/data/demoBusinessData';
import {
  computeBusinessExpenseBreakdown,
  computeBusinessHealth,
  computeBusinessKpis,
} from '../../apps/web/src/utils/businessCalculations';

const abcTech = DEMO_BUSINESS_WORKSPACES[0];

function buildBizCtx() {
  const kpis = computeBusinessKpis(abcTech, 'this_month');
  const health = computeBusinessHealth(abcTech, kpis);
  const { slices } = computeBusinessExpenseBreakdown(abcTech, 'this_month');
  return { company: abcTech, kpis, health, expenseSlices: slices };
}

test('generateBusinessAiReply analyzes pending invoices for active company', () => {
  const reply = generateBusinessAiReply('Check Pending Invoices', buildBizCtx());
  assert.equal(reply.role, 'assistant');
  assert.match(reply.content, /ABC Technologies has 3 open invoices/i);
  assert.ok(reply.highlights?.some((h) => h.label === 'Pending Receivables'));
});

test('generateBusinessAiReply generates P&L snapshot with operating margin', () => {
  const reply = generateBusinessAiReply('Generate P&L Report', buildBizCtx());
  assert.match(reply.content, /Net Business Profit of ₹2,50,000/i);
  assert.ok(reply.highlights?.some((h) => h.label === 'Net Margin'));
});
