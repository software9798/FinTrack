import assert from 'node:assert/strict';
import test from 'node:test';
import { DEMO_BUSINESS_WORKSPACES } from '../data/demoBusinessData';
import type { BusinessWorkspaceData } from '../types/business';
import {
  classifyCompanyInvoiceStatus,
  computeBusinessBudgetsLive,
  computeBusinessCashFlow,
  computeBusinessKpis,
  computeBusinessProfitLoss,
  computeInvoiceLineTotals,
  getInvoiceCustomerMetrics,
  getVendorPurchaseMetrics,
} from './businessCalculations';
import { buildInvoicePdfBytes } from './invoicePdf';

function makeCurrentMonthIso(day: number): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    Math.min(day, 28)
  ).padStart(2, '0')}`;
}

test('computeBusinessKpis & Cash Flow exclude internal transfers from revenue, expenses, inflows, and outflows', () => {
  const base = DEMO_BUSINESS_WORKSPACES[0];
  const company: BusinessWorkspaceData = {
    ...base,
    accounts: [
      {
        id: 'a1',
        companyId: base.id,
        name: 'Current Bank',
        bankName: 'HDFC',
        accountType: 'current',
        maskedNumber: '•••• 1111',
        balance: 300000,
        changePercent: 0,
      },
      {
        id: 'a2',
        companyId: base.id,
        name: 'Petty Cash',
        bankName: 'Vault',
        accountType: 'cash',
        maskedNumber: 'CASH-1',
        balance: 50000,
        changePercent: 0,
      },
    ],
    transactions: [
      {
        id: 't1',
        companyId: base.id,
        date: makeCurrentMonthIso(5),
        dateLabel: 'Day 5',
        description: 'Client Retainer',
        counterparty: 'Acme Corp',
        category: 'Client Revenue',
        amount: 200000,
        type: 'income',
        accountName: 'Current Bank',
        status: 'cleared',
      },
      {
        id: 't2',
        companyId: base.id,
        date: makeCurrentMonthIso(6),
        dateLabel: 'Day 6',
        description: 'Team Payroll',
        counterparty: 'Staff',
        category: 'Salaries',
        amount: 80000,
        type: 'expense',
        accountName: 'Current Bank',
        status: 'cleared',
      },
      {
        id: 't3',
        companyId: base.id,
        date: makeCurrentMonthIso(7),
        dateLabel: 'Day 7',
        description: 'Internal Transfer to Petty Cash',
        counterparty: 'Internal Transfer',
        category: 'Account Transfer',
        amount: 45000,
        type: 'transfer',
        isInternalTransfer: true,
        accountName: 'Current Bank',
        transferToAccountName: 'Petty Cash',
        status: 'cleared',
      },
    ],
    invoices: [
      {
        id: 'inv1',
        companyId: base.id,
        invoiceNumber: 'INV-9001',
        clientName: 'Acme Corp',
        issueDate: makeCurrentMonthIso(1),
        dueDate: makeCurrentMonthIso(28),
        dueLabel: 'Due soon',
        items: [
          {
            id: 'li1',
            description: 'Retainer',
            quantity: 1,
            unitPrice: 100000,
            taxRatePct: 18,
            lineTotal: 118000,
          },
        ],
        subtotal: 100000,
        discountTotal: 0,
        taxTotal: 18000,
        amount: 118000,
        amountPaid: 50000,
        balanceDue: 68000,
        status: 'partially_paid',
      },
    ],
    bills: [
      {
        id: 'b1',
        companyId: base.id,
        entryType: 'vendor_bill',
        title: 'Cloud Hosting',
        vendorName: 'AWS',
        category: 'Utilities',
        dueDate: makeCurrentMonthIso(25),
        dueLabel: 'Upcoming',
        amount: 25000,
        status: 'upcoming',
        autopay: false,
      },
    ],
  };

  const kpis = computeBusinessKpis(company, 'this_month');
  assert.equal(kpis.totalRevenue, 200000);
  assert.equal(kpis.totalExpenses, 80000);
  assert.equal(kpis.netProfit, 120000);
  assert.equal(kpis.cashBalance, 350000);

  const cf = computeBusinessCashFlow(company, 'this_month');
  assert.equal(cf.cashInflows, 200000);
  assert.equal(cf.cashOutflows, 80000);
  assert.equal(cf.netCashFlow, 120000);
  assert.equal(cf.currentCashBalance, 350000);
  assert.equal(cf.receivables, 68000);
  assert.equal(cf.payables, 25000);
  assert.equal(cf.projectedCashAfterSettlement, 393000);
  assert.equal(cf.excludedInternalTransferVolume, 45000);
  assert.equal(cf.excludedTransferCount, 1);

  const pnl = computeBusinessProfitLoss(company, 'this_month', {
    depreciation: 5000,
    taxProvision: 25000,
    otherIncome: 2000,
    otherExpense: 2000,
  });
  assert.equal(pnl.revenue, 200000);
  assert.equal(pnl.expenses, 80000);
  assert.equal(pnl.operatingProfit, 120000);
  assert.equal(pnl.netProfit, 90000);
  assert.equal(pnl.excludedInternalTransferVolume, 45000);
});

test('computeInvoiceLineTotals, classifyCompanyInvoiceStatus, and buildInvoicePdfBytes produce valid results', () => {
  const calc = computeInvoiceLineTotals(
    [
      { quantity: 2, unitPrice: 20000, taxRatePct: 18 },
      { quantity: 1, unitPrice: 10000, taxRatePct: 12 },
    ],
    2000
  );
  assert.equal(calc.subtotal, 50000);
  assert.equal(calc.taxTotal, 8400);
  assert.equal(calc.discountTotal, 2000);
  assert.equal(calc.totalAmount, 56400);

  assert.equal(classifyCompanyInvoiceStatus(56400, 0, '2020-01-01'), 'overdue');
  assert.equal(classifyCompanyInvoiceStatus(56400, 10000, '2099-12-31'), 'partially_paid');
  assert.equal(classifyCompanyInvoiceStatus(56400, 56400, '2020-01-01'), 'paid');
  assert.equal(classifyCompanyInvoiceStatus(56400, 0, '2099-12-31'), 'unpaid');

  const company = DEMO_BUSINESS_WORKSPACES[0];
  const pdfBytes = buildInvoicePdfBytes(company, company.invoices[0], company.payments);
  const header = new TextDecoder().decode(pdfBytes.slice(0, 8));
  assert.equal(header, '%PDF-1.4');
  assert.ok(pdfBytes.length > 500);
});

test('computeBusinessBudgetsLive, getInvoiceCustomerMetrics, and getVendorPurchaseMetrics calculate live totals', () => {
  const company = DEMO_BUSINESS_WORKSPACES[0];
  const liveBudgets = computeBusinessBudgetsLive(company);
  assert.ok(liveBudgets.length > 0);
  const revTarget = liveBudgets.find((b) => b.scope === 'revenue_target');
  assert.ok(revTarget, 'Expected a revenue_target budget');
  assert.ok(revTarget.actual > 0);

  const customer = company.parties.find((p) => p.role === 'customer')!;
  const custMetrics = getInvoiceCustomerMetrics(company, customer.organization, customer.id);
  assert.ok(custMetrics.invoices.length >= 1);

  const vendor = company.parties.find((p) => p.role === 'vendor')!;
  const vendMetrics = getVendorPurchaseMetrics(company, vendor.organization, vendor.id);
  assert.ok(vendMetrics.bills.length >= 1);
});
