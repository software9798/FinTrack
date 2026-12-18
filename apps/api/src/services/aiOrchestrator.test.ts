import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCompactContextDigest, type BusinessWorkspaceContext, type PersonalWorkspaceContext } from './aiFinanceTools';
import { runWorkspaceAiChat } from './aiOrchestratorService';
import {
  classifyGeminiError,
  GeminiServiceError,
  setGeminiClientForTesting,
  type GeminiClientLike,
} from './geminiClient';

const personalCtx: PersonalWorkspaceContext = {
  scope: 'personal',
  workspaceId: '1',
  workspaceName: 'Personal Ledger',
  currency: 'INR',
  accounts: [{ id: 'a1', name: 'Main Savings', accountType: 'SAVINGS', balance: 197750 }],
  transactions: [
    {
      id: 't1',
      date: new Date().toISOString().slice(0, 10),
      amount: 2250,
      type: 'expense',
      category: 'Shopping',
      merchant: 'Metro Mart',
      description: 'Shopping bill',
      isInternalTransfer: false,
    },
    {
      id: 't2',
      date: new Date().toISOString().slice(0, 10),
      amount: 100000,
      type: 'income',
      category: 'Salary',
      merchant: 'Employer',
      description: 'Monthly income',
      isInternalTransfer: false,
    },
  ],
  budgets: [],
  goals: [],
  assets: [],
  liabilities: [],
  upcomingBills: [],
};

const businessCtx: BusinessWorkspaceContext = {
  scope: 'business',
  workspaceId: '60001',
  workspaceName: 'Alpha Corp',
  legalName: 'Alpha Corp Pvt Ltd',
  currency: 'INR',
  accounts: [{ id: 'b1', name: 'Corp Bank', accountType: 'CHECKING', balance: 500000 }],
  transactions: [
    {
      id: 'bt1',
      date: new Date().toISOString().slice(0, 10),
      amount: 320000,
      type: 'income',
      category: 'Services',
      merchant: 'Enterprise A',
      description: 'Retainer',
      isInternalTransfer: false,
    },
  ],
  invoices: [
    {
      id: 'i1',
      invoiceNumber: 'INV-BIZ-01',
      customerName: 'Enterprise A',
      issueDate: '2026-10-01',
      dueDate: '2026-10-15',
      totalAmount: 120000,
      paidAmount: 0,
      balanceDue: 120000,
      status: 'OVERDUE',
    },
  ],
  vendorBills: [],
  budgets: [],
};

test('AI Orchestrator: returns Gemini response labeled isAiGenerated=true on success', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key';
  setGeminiClientForTesting({
    models: {
      generateContent: async () => ({ text: 'Your verified monthly spend is ₹2,250.', functionCalls: [] } as any),
    },
  });

  try {
    const res = await runWorkspaceAiChat({
      context: personalCtx,
      message: 'How much did I spend this month?',
    });
    assert.equal(res.source, 'gemini');
    assert.equal(res.isAiGenerated, true);
    assert.equal(res.fallbackReason, undefined);
    assert.ok(res.reply.includes('2,250'));
  } finally {
    setGeminiClientForTesting(null);
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test('AI Orchestrator: Gemini timeout falls back honestly for supported queries and surfaces clean error for advanced queries', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key';
  setGeminiClientForTesting({
    models: {
      generateContent: async () => {
        const err = new Error('Deadline exceeded');
        err.name = 'AbortError';
        throw err;
      },
    },
  });

  try {
    const fallback = await runWorkspaceAiChat({
      context: personalCtx,
      message: 'How much did I spend this month?',
      timeoutMs: 3_000,
    });
    assert.equal(fallback.source, 'database-fallback');
    assert.equal(fallback.isAiGenerated, false);
    assert.equal(fallback.fallbackReason, 'GEMINI_TIMEOUT');
    assert.equal(fallback.model, 'deterministic-ledger-engine');
    assert.ok(fallback.reply.includes('2,250'));
    assert.match(fallback.reply, /not AI-generated/i);
    assert.ok(!fallback.reply.includes('INV-BIZ-01'), 'Personal fallback must never leak business invoices');

    await assert.rejects(
      () =>
        runWorkspaceAiChat({
          context: personalCtx,
          message: 'Should I invest in index funds vs gold next decade?',
          timeoutMs: 3_000,
        }),
      (err: unknown) => {
        assert.ok(err instanceof GeminiServiceError);
        assert.equal(err.code, 'GEMINI_TIMEOUT');
        assert.equal(err.statusCode, 504);
        assert.doesNotMatch(err.message, /receipt|uploaded document|manual/i);
        return true;
      }
    );
  } finally {
    setGeminiClientForTesting(null);
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test('AI Orchestrator: quota exhaustion, empty/malformed response, invalid model, auth failure, and invalid request classification', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key';

  try {
    // Quota 429 -> fallback on supported business query
    setGeminiClientForTesting({
      models: {
        generateContent: async () => {
          const e = new Error('RESOURCE_EXHAUSTED: quota exceeded');
          (e as any).status = 429;
          throw e;
        },
      },
    });
    const quotaFallback = await runWorkspaceAiChat({
      context: businessCtx,
      message: 'Which invoices are overdue?',
      timeoutMs: 3_000,
    });
    assert.equal(quotaFallback.source, 'database-fallback');
    assert.equal(quotaFallback.fallbackReason, 'GEMINI_QUOTA_EXCEEDED');
    assert.ok(quotaFallback.reply.includes('INV-BIZ-01'));
    assert.ok(!quotaFallback.reply.includes('Metro Mart'), 'Business fallback must never leak personal tx');

    // Empty/malformed response -> classified as GEMINI_MALFORMED_RESPONSE (502) for advanced query
    setGeminiClientForTesting({
      models: {
        generateContent: async () => ({ text: '   ', functionCalls: [] } as any),
      },
    });
    await assert.rejects(
      () =>
        runWorkspaceAiChat({
          context: businessCtx,
          message: 'Draft a board memo analyzing macro interest rate risk on our Series A valuation.',
        }),
      (err: unknown) => {
        assert.ok(err instanceof GeminiServiceError);
        assert.equal(err.code, 'GEMINI_MALFORMED_RESPONSE');
        assert.equal(err.statusCode, 502);
        return true;
      }
    );

    // Invalid model 404 -> never masked by fallback
    setGeminiClientForTesting({
      models: {
        generateContent: async () => {
          const e = new Error('Model not found');
          (e as any).status = 404;
          throw e;
        },
      },
    });
    await assert.rejects(
      () => runWorkspaceAiChat({ context: personalCtx, message: 'How much did I spend this month?' }),
      (err: unknown) => {
        assert.ok(err instanceof GeminiServiceError);
        assert.equal(err.code, 'GEMINI_MODEL_UNAVAILABLE');
        return true;
      }
    );

    // Auth failure 403 -> never masked by fallback
    setGeminiClientForTesting({
      models: {
        generateContent: async () => {
          const e = new Error('PERMISSION_DENIED: invalid API key');
          (e as any).status = 403;
          throw e;
        },
      },
    });
    await assert.rejects(
      () => runWorkspaceAiChat({ context: personalCtx, message: 'How much did I spend this month?' }),
      (err: unknown) => {
        assert.ok(err instanceof GeminiServiceError);
        assert.equal(err.code, 'GEMINI_PERMISSION_DENIED');
        return true;
      }
    );

    // Chat 400 invalid request must NOT show receipt/PDF instructions
    const chatInvalidErr = classifyGeminiError(
      Object.assign(new Error('INVALID_ARGUMENT'), { status: 400 }),
      'gemini-helium',
      'personal_chat'
    );
    assert.equal(chatInvalidErr.code, 'GEMINI_INVALID_REQUEST');
    assert.doesNotMatch(chatInvalidErr.message, /pdf|image|receipt|manually/i);
  } finally {
    setGeminiClientForTesting(null);
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test('AI Orchestrator: AbortSignal cancels immediately without retry or fallback, and multi-round tool calls share one deadline', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key';
  const ac = new AbortController();

  let callCount = 0;
  const slowClient: GeminiClientLike = {
    models: {
      generateContent: async (params) => {
        callCount += 1;
        await new Promise((resolve, reject) => {
          const t = setTimeout(resolve, 1_500);
          params.config?.abortSignal?.addEventListener('abort', () => {
            clearTimeout(t);
            const e = new Error('aborted');
            e.name = 'AbortError';
            reject(e);
          });
        });
        return {
          text: '',
          functionCalls: [{ id: 'c1', name: 'get_personal_spending_summary', args: { period: 'current_month' } }],
          candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'get_personal_spending_summary', args: {} } }] } }],
        } as any;
      },
    },
  };

  setGeminiClientForTesting(slowClient);
  try {
    setTimeout(() => ac.abort(), 80);
    await assert.rejects(
      () =>
        runWorkspaceAiChat({
          context: personalCtx,
          message: 'How much did I spend this month?',
          signal: ac.signal,
          timeoutMs: 10_000,
        }),
      (err: unknown) => {
        assert.ok(err instanceof GeminiServiceError);
        assert.equal(err.code, 'GEMINI_CANCELLED');
        assert.equal(err.statusCode, 499);
        return true;
      }
    );
    assert.equal(callCount, 1, 'Cancelled request must not retry');

    // Shared deadline across tool rounds: round 0 consumes ~1500ms of 2500ms budget, leaving <2000ms for round 1
    callCount = 0;
    const start = Date.now();
    const res = await runWorkspaceAiChat({
      context: personalCtx,
      message: 'How much did I spend this month?',
      timeoutMs: 2_500,
    });
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 3_500, `Shared deadline should stop extra rounds promptly, took ${elapsed}ms`);
    assert.equal(res.source, 'database-fallback');
    assert.equal(res.fallbackReason, 'GEMINI_TIMEOUT');
  } finally {
    setGeminiClientForTesting(null);
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test('Compact context digest stays small and workspace-isolated', () => {
  const manyTx = Array.from({ length: 500 }, (_, i) => ({
    id: `tx-${i}`,
    date: new Date().toISOString().slice(0, 10),
    amount: 100,
    type: 'expense' as const,
    category: 'Shopping',
    merchant: `Very Long Merchant Name ${i} `.repeat(4),
    description: `Detailed transaction notes ${i} `.repeat(8),
    isInternalTransfer: false,
  }));
  const largePersonal: PersonalWorkspaceContext = { ...personalCtx, transactions: manyTx };
  const { digest, contextBytes } = buildCompactContextDigest(largePersonal);
  assert.equal(digest.scope, 'personal');
  assert.ok(!('invoices' in digest));
  assert.ok(contextBytes < 2_000, `Expected compact digest < 2KB, got ${contextBytes} bytes`);
});
