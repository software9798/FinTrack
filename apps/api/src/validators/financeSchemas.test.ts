import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGoalSchema,
  createTransactionSchema,
  loginSchema,
  registerSchema,
} from './financeSchemas';

test('createTransactionSchema accepts valid transaction payloads and rejects invalid ones', () => {
  const valid = createTransactionSchema.safeParse({
    date: '2025-02-28',
    description: 'Grocery delivery',
    merchant: 'Blinkit',
    category: 'Food',
    amount: 1450,
    type: 'expense',
    accountName: 'HDFC Salary Account',
    workspace: 'personal',
  });
  assert.equal(valid.success, true);

  const invalid = createTransactionSchema.safeParse({
    date: 'bad-date',
    description: '',
    merchant: '',
    category: 'Food',
    amount: -50,
    type: 'expense',
    accountName: '',
  });
  assert.equal(invalid.success, false);
});

test('createGoalSchema rejects currentAmount higher than targetAmount', () => {
  const badGoal = createGoalSchema.safeParse({
    title: 'Goa Trip',
    targetAmount: 50000,
    currentAmount: 75000,
    deadline: '2025-10-01',
    category: 'travel',
    monthlyContribution: 5000,
  });
  assert.equal(badGoal.success, false);

  const okGoal = createGoalSchema.safeParse({
    title: 'Goa Trip',
    targetAmount: 100000,
    currentAmount: 25000,
    deadline: '2025-10-01',
    category: 'travel',
    monthlyContribution: 5000,
  });
  assert.equal(okGoal.success, true);
});

test('auth schemas validate login and register inputs', () => {
  assert.equal(loginSchema.safeParse({ email: 'not-email', password: '123' }).success, false);
  assert.equal(
    loginSchema.safeParse({ email: 'saurabh@fintrack.demo', password: 'password123' }).success,
    true
  );
  assert.equal(
    registerSchema.safeParse({
      fullName: 'Saurabh Kumar',
      email: 'saurabh@fintrack.demo',
      password: 'password123',
      workspaceType: 'both',
    }).success,
    true
  );
});
