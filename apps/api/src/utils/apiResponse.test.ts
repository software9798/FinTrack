import assert from 'node:assert/strict';
import test from 'node:test';
import { Prisma } from '@prisma/client';
import { sendPaginated, sendSuccess, serializeForJson } from './apiResponse';
import { decodeDecimalSedObject, toMoneyNumber } from './ledgerMath';

test('serializeForJson serializes real Prisma.Decimal instances cleanly even when constructor name is minified', () => {
  const sample = new Prisma.Decimal('197750');
  assert.notEqual(
    sample.constructor?.name,
    'Decimal',
    'Expected Prisma v6 bundled Decimal constructor name to differ from "Decimal"'
  );
  assert.equal(Prisma.Decimal.isDecimal(sample), true);

  const cases: Array<[string, string]> = [
    ['0', '0'],
    ['-0', '0'],
    ['100000', '100000'],
    ['2250', '2250'],
    ['197750', '197750'],
    ['-450.75', '-450.75'],
    ['1000.1234', '1000.1234'],
    ['0.0001', '0.0001'],
    ['999999999999999.9999', '999999999999999.9999'],
  ];

  for (const [input, expected] of cases) {
    const dec = new Prisma.Decimal(input);
    const out = serializeForJson(dec);
    assert.equal(typeof out, 'string');
    assert.equal(out, expected);
  }
});

test('serializeForJson reconstructs stripped { s, e, d } Decimal objects cleanly without leaking internal shape', () => {
  const values = [
    '0',
    '100000',
    '2250',
    '197750',
    '-450.75',
    '1000.1234',
    '0.0001',
    '999999999999999.9999',
  ];

  for (const val of values) {
    const real = new Prisma.Decimal(val);
    const stripped = { s: real.s, e: real.e, d: [...real.d] };
    const serialized = serializeForJson(stripped);
    assert.equal(typeof serialized, 'string');
    assert.equal(serialized, val);
  }
});

test('serializeForJson handles BigInt, Date, nested relations, arrays, nulls, and preserves regular strings/objects', () => {
  const createdAt = new Date('2026-12-17T06:00:00.000Z');
  const payload = {
    id: 1n,
    workspaceId: 30001n,
    largeId: 9007199254740993n,
    openingBalance: new Prisma.Decimal('100000'),
    currentBalance: new Prisma.Decimal('197750'),
    accountType: 'INVESTMENT',
    note: '12345',
    flag: true,
    empty: null,
    ignored: undefined,
    createdAt,
    metaObject: { s: 'not-a-decimal', e: 'string', d: 'text' },
    transactions: [
      {
        id: 10n,
        amount: new Prisma.Decimal('100000'),
        type: 'INCOME',
        receiptDocuments: [],
      },
      {
        id: 11n,
        amount: new Prisma.Decimal('2250'),
        type: 'EXPENSE',
        receiptDocuments: [
          {
            id: 5n,
            fileName: 'shopping-bill.pdf',
            storageUrl: '/api/v1/documents/5/download',
            extractedTotal: { s: 1, e: 3, d: [2250] },
          },
        ],
      },
    ],
  };

  const out = serializeForJson(payload) as Record<string, unknown>;
  const jsonText = JSON.stringify(out);

  assert.equal(out.id, '1');
  assert.equal(out.workspaceId, '30001');
  assert.equal(out.largeId, '9007199254740993');
  assert.equal(out.openingBalance, '100000');
  assert.equal(out.currentBalance, '197750');
  assert.equal(out.note, '12345'); // Regular strings must NOT be coerced to numbers
  assert.equal(out.flag, true);
  assert.equal(out.empty, null);
  assert.equal('ignored' in out, false);
  assert.equal(out.createdAt, '2026-12-17T06:00:00.000Z');
  assert.deepEqual(out.metaObject, { s: 'not-a-decimal', e: 'string', d: 'text' });

  assert.equal(jsonText.includes('"openingBalance":"100000"'), true);
  assert.equal(jsonText.includes('"currentBalance":"197750"'), true);
  assert.equal(jsonText.includes('"extractedTotal":"2250"'), true);
  assert.equal(jsonText.includes('"d":[100000]'), false);
  assert.equal(jsonText.includes('"d":[2250]'), false);
});

test('sendSuccess and sendPaginated emit canonical JSON responses with serialized Decimals and BigInts', () => {
  let capturedStatus = 0;
  let capturedBody: unknown = null;

  const mockRes = {
    locals: { requestId: 'req-decimal-1' },
    status(code: number) {
      capturedStatus = code;
      return this;
    },
    json(body: unknown) {
      capturedBody = body;
      return this;
    },
  } as any;

  sendSuccess(mockRes, {
    accountId: 1n,
    currentBalance: new Prisma.Decimal('197750.0000'),
    openingBalance: new Prisma.Decimal('100000.0000'),
  });

  assert.equal(capturedStatus, 200);
  const jsonText = JSON.stringify(capturedBody);
  assert.equal(jsonText.includes('"currentBalance":"197750"'), true);
  assert.equal(jsonText.includes('"openingBalance":"100000"'), true);
  assert.equal(jsonText.includes('"accountId":"1"'), true);
  assert.equal(jsonText.includes('"d":['), false);

  sendPaginated(
    mockRes,
    [{ id: 2n, amount: new Prisma.Decimal('2250') }],
    1,
    25,
    1
  );
  assert.equal(capturedStatus, 200);
  const pagedText = JSON.stringify(capturedBody);
  assert.equal(pagedText.includes('"amount":"2250"'), true);
  assert.equal(pagedText.includes('"totalPages":1'), true);
});

test('ledgerMath toMoneyNumber & decodeDecimalSedObject handle real Prisma.Decimal and { s, e, d } objects', () => {
  assert.equal(toMoneyNumber(new Prisma.Decimal('197750.1234')), 197750.1234);
  assert.equal(toMoneyNumber({ s: 1, e: 5, d: [197750] }), 197750);
  assert.equal(toMoneyNumber({ s: -1, e: 2, d: [450, 7500000] }), -450.75);
  assert.equal(decodeDecimalSedObject({ s: 1, e: -4, d: [1000] }), '0.0001');
  assert.equal(decodeDecimalSedObject({ s: 1, e: 14, d: [9, 9999999, 9999999, 9999000] }), '999999999999999.9999');
});
