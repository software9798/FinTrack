import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBusinessAnalyticsData,
  buildBusinessReportDocument,
  buildPersonalAnalyticsData,
  buildPersonalReportDocument,
  BUSINESS_REPORT_CATALOG,
  PERSONAL_REPORT_CATALOG,
  type PersonalWorkspaceSnapshot,
} from './financialReportBuilder';
import type { BusinessWorkspaceData } from '../types/business';

const REF_DATE = new Date(Date.UTC(2026, 4, 20)); // 2026-05-20

const PERSONAL_SNAPSHOT: PersonalWorkspaceSnapshot = {
  workspaceName: 'Aarav Personal Finance',
  currency: 'INR',
  accounts: [
    {
      id: 'p-acc-1',
      name: 'HDFC Salary',
      institution: 'HDFC Bank',
      accountType: 'checking',
      maskedNumber: '•••• 1111',
      balance: 200000,
      changePercent: 5,
      workspace: 'personal',
      currency: 'INR',
    },
    {
      id: 'p-acc-2',
      name: 'ICICI Savings',
      institution: 'ICICI Bank',
      accountType: 'savings',
      maskedNumber: '•••• 2222',
      balance: 350000,
      changePercent: 3,
      workspace: 'personal',
      currency: 'INR',
    },
    {
      id: 'p-acc-cc',
      name: 'Axis Credit Card',
      institution: 'Axis Bank',
      accountType: 'credit',
      maskedNumber: '•••• 9999',
      balance: -25000,
      changePercent: 0,
      workspace: 'personal',
      currency: 'INR',
    },
    {
      // Business account present in combined array MUST be ignored by personal reports!
      id: 'b-acc-leak',
      name: 'Company Current Account',
      institution: 'Axis Bank',
      accountType: 'business',
      maskedNumber: '•••• 8888',
      balance: 9999999,
      changePercent: 0,
      workspace: 'business',
      currency: 'INR',
    },
  ],
  transactions: [
    {
      id: 'ptx-1',
      date: '2026-05-02',
      description: 'Monthly Tech Salary',
      merchant: 'Acme Corp Payroll',
      category: 'Salary',
      amount: 150000,
      type: 'income',
      accountName: 'HDFC Salary',
      workspace: 'personal',
      status: 'cleared',
    },
    {
      id: 'ptx-2',
      date: '2026-05-05',
      description: 'Grocery Supermarket',
      merchant: 'FreshMart',
      category: 'Food',
      amount: 18000,
      type: 'expense',
      accountName: 'HDFC Salary',
      workspace: 'personal',
      status: 'cleared',
    },
    {
      id: 'ptx-3',
      date: '2026-05-09',
      description: 'Electricity & Fiber',
      merchant: 'BESCOM',
      category: 'Bills & Utilities',
      amount: 7000,
      type: 'expense',
      accountName: 'HDFC Salary',
      workspace: 'personal',
      status: 'cleared',
    },
    {
      // Internal transfer MUST be excluded from income and expense totals
      id: 'ptx-xfer',
      date: '2026-05-10',
      description: 'Transfer to Savings',
      merchant: 'Internal Transfer',
      category: 'Transfer',
      amount: 40000,
      type: 'expense',
      accountName: 'HDFC Salary',
      workspace: 'personal',
      status: 'cleared',
      isInternalTransfer: true,
    },
    {
      // Business revenue row in same list MUST NEVER leak into Personal reports
      id: 'btx-leak',
      date: '2026-05-11',
      description: 'Enterprise Client Retainer',
      merchant: 'MegaCorp',
      category: 'Client Revenue',
      amount: 888888,
      type: 'income',
      accountName: 'Company Current Account',
      workspace: 'business',
      status: 'cleared',
    },
    {
      id: 'ptx-prev',
      date: '2026-04-12',
      description: 'April Salary',
      merchant: 'Acme Corp Payroll',
      category: 'Salary',
      amount: 120000,
      type: 'income',
      accountName: 'HDFC Salary',
      workspace: 'personal',
      status: 'cleared',
    },
  ],
  goals: [
    {
      id: 'g-1',
      title: 'Emergency Fund',
      targetAmount: 500000,
      currentAmount: 350000,
      deadline: '2026-12-31',
      category: 'emergency',
      monthlyContribution: 25000,
      status: 'active',
    },
  ],
  assetsLiabilities: [
    {
      id: 'al-1',
      name: 'Gold ETF',
      kind: 'asset',
      subCategory: 'Precious Metals',
      value: 150000,
      changePercent: 8,
      liquidity: 'High',
    },
    {
      id: 'al-2',
      name: 'Car Loan',
      kind: 'liability',
      subCategory: 'Vehicle Loan',
      value: 175000,
      changePercent: -4,
      liquidity: 'Low',
    },
  ],
};

const BUSINESS_WORKSPACE: BusinessWorkspaceData = {
  id: 'biz-alpha',
  name: 'Alpha Cloud Pvt Ltd',
  legalName: 'Alpha Cloud Private Limited',
  businessType: 'Private Limited',
  tagline: 'Business Workspace',
  industry: 'SaaS',
  gstin: '29AAACA1234K1Z1',
  address: '100 MG Road',
  city: 'Bengaluru',
  country: 'India',
  contactEmail: 'finance@alphacloud.test',
  contactPhone: '+91 80 1234 5678',
  currency: 'INR',
  fiscalYearStartMonth: 4,
  createdAt: '2025-04-01',
  customIncomeCategories: ['SaaS Revenue'],
  customExpenseCategories: ['Salaries', 'Cloud Hosting'],
  accounts: [
    {
      id: 'ba-1',
      companyId: 'biz-alpha',
      name: 'Alpha Operating Bank',
      bankName: 'HDFC',
      accountType: 'current',
      maskedNumber: '•••• 4400',
      balance: 600000,
      changePercent: 10,
    },
  ],
  transactions: [
    {
      id: 'bt-1',
      companyId: 'biz-alpha',
      date: '2026-05-03',
      dateLabel: 'May 3',
      description: 'Invoice INV-101 Settlement',
      counterparty: 'Zenith Retail',
      category: 'SaaS Revenue',
      amount: 300000,
      type: 'income',
      accountName: 'Alpha Operating Bank',
      status: 'cleared',
    },
    {
      id: 'bt-2',
      companyId: 'biz-alpha',
      date: '2026-05-08',
      dateLabel: 'May 8',
      description: 'Engineering Payroll',
      counterparty: 'Team Payroll',
      category: 'Salaries',
      amount: 120000,
      type: 'expense',
      accountName: 'Alpha Operating Bank',
      status: 'cleared',
    },
    {
      id: 'bt-xfer',
      companyId: 'biz-alpha',
      date: '2026-05-12',
      dateLabel: 'May 12',
      description: 'Sweep to Reserve',
      counterparty: 'Internal Transfer',
      category: 'Transfer',
      amount: 50000,
      type: 'transfer',
      accountName: 'Alpha Operating Bank',
      isInternalTransfer: true,
      status: 'cleared',
    },
    {
      // Another company's transaction MUST be ignored
      id: 'bt-other-company',
      companyId: 'biz-beta',
      date: '2026-05-04',
      dateLabel: 'May 4',
      description: 'Beta Secret Deal',
      counterparty: 'Beta Corp',
      category: 'SaaS Revenue',
      amount: 999999,
      type: 'income',
      accountName: 'Beta Bank',
      status: 'cleared',
    },
  ],
  invoices: [
    {
      id: 'inv-1',
      companyId: 'biz-alpha',
      invoiceNumber: 'INV-101',
      clientName: 'Zenith Retail',
      clientGstin: '29AAACZ9999K1Z2',
      issueDate: '2026-05-01',
      dueDate: '2026-05-15',
      dueLabel: 'Paid',
      items: [],
      subtotal: 254237.29,
      discountTotal: 0,
      taxTotal: 45762.71,
      amount: 300000,
      amountPaid: 300000,
      balanceDue: 0,
      status: 'paid',
    },
    {
      id: 'inv-2',
      companyId: 'biz-alpha',
      invoiceNumber: 'INV-102',
      clientName: 'Orion Logistics',
      clientGstin: '27AAACO7777K1Z9',
      issueDate: '2026-05-04',
      dueDate: '2026-05-10',
      dueLabel: 'Overdue',
      items: [],
      subtotal: 100000,
      discountTotal: 0,
      taxTotal: 18000,
      amount: 118000,
      amountPaid: 40000,
      balanceDue: 78000,
      status: 'partially_paid',
    },
  ],
  payments: [
    {
      id: 'pay-in-1',
      companyId: 'biz-alpha',
      invoiceId: 'inv-1',
      referenceLabel: 'INV-101',
      counterparty: 'Zenith Retail',
      direction: 'inbound',
      amount: 300000,
      date: '2026-05-03',
      method: 'Bank Transfer',
      accountName: 'Alpha Operating Bank',
    },
    {
      id: 'pay-out-1',
      companyId: 'biz-alpha',
      billId: 'bill-paid',
      referenceLabel: 'AWS Cloud Invoice',
      counterparty: 'AWS India',
      direction: 'outbound',
      amount: 35000,
      date: '2026-05-09',
      method: 'Bank Transfer',
      accountName: 'Alpha Operating Bank',
    },
  ],
  bills: [
    {
      id: 'bill-open',
      companyId: 'biz-alpha',
      entryType: 'vendor_bill',
      referenceNo: 'VB-201',
      title: 'Office Lease May',
      vendorName: 'Prestige Spaces',
      category: 'Utilities',
      dueDate: '2026-05-25',
      dueLabel: 'Due Soon',
      amount: 45000,
      status: 'due_soon',
      autopay: false,
    },
    {
      id: 'bill-paid',
      companyId: 'biz-alpha',
      entryType: 'purchase',
      referenceNo: 'PO-99',
      title: 'AWS Cloud Invoice',
      vendorName: 'AWS India',
      category: 'Cloud Hosting',
      dueDate: '2026-05-09',
      dueLabel: 'Paid',
      amount: 35000,
      status: 'paid',
      paidDate: '2026-05-09',
      autopay: true,
    },
  ],
  goals: [],
  products: [],
  team: [],
  invitations: [],
  parties: [],
  budgets: [
    {
      id: 'bud-1',
      companyId: 'biz-alpha',
      name: 'Engineering Payroll Budget',
      scope: 'department',
      scopeLabel: 'Engineering',
      category: 'Salaries',
      monthlyLimit: 150000,
      spent: 120000,
    },
    {
      id: 'bud-rev',
      companyId: 'biz-alpha',
      name: 'Monthly Revenue Target',
      scope: 'revenue_target',
      scopeLabel: 'Sales',
      category: 'All Categories',
      monthlyLimit: 250000,
      spent: 0,
    },
  ],
  aiMessages: [],
};

test('All 8 Personal Financial Reports reconcile and strictly exclude business revenue and internal transfers', () => {
  assert.equal(PERSONAL_REPORT_CATALOG.length, 8);

  for (const item of PERSONAL_REPORT_CATALOG) {
    const doc = buildPersonalReportDocument(PERSONAL_SNAPSHOT, item.id, {
      preset: 'this_month',
      referenceDate: REF_DATE,
    });
    assert.equal(doc.scope, 'personal');
    assert.equal(doc.reconciliation.reconciled, true, `${item.id} must be reconciled`);
    assert.equal(doc.reconciliation.variance, 0, `${item.id} variance must be 0`);
  }

  const incomeDoc = buildPersonalReportDocument(PERSONAL_SNAPSHOT, 'monthly_income', {
    preset: 'this_month',
    referenceDate: REF_DATE,
  });
  // Must equal 150000 ONLY (never include 888888 business revenue!)
  assert.equal(incomeDoc.kpis[0].value, 150000);
  assert.equal(incomeDoc.reconciliation.excludedInternalTransfersCount, 1);
  assert.equal(incomeDoc.reconciliation.excludedInternalTransfersVolume, 40000);

  const expenseDoc = buildPersonalReportDocument(PERSONAL_SNAPSHOT, 'monthly_expense', {
    preset: 'this_month',
    referenceDate: REF_DATE,
  });
  // Must equal 18000 + 7000 = 25000 (internal transfer of 40000 strictly excluded)
  assert.equal(expenseDoc.kpis[0].value, 25000);

  const nwDoc = buildPersonalReportDocument(PERSONAL_SNAPSHOT, 'net_worth', {
    preset: 'this_month',
    referenceDate: REF_DATE,
  });
  // Assets: 200000 + 350000 + 150000 = 700000 (ignores 9999999 business account); Liab: 25000 + 175000 = 200000 -> Net Worth = 500000
  assert.equal(nwDoc.kpis[0].value, 500000);
});

test('All 10 Business Financial Reports reconcile and strictly isolate active company data', () => {
  assert.equal(BUSINESS_REPORT_CATALOG.length, 10);

  for (const item of BUSINESS_REPORT_CATALOG) {
    const doc = buildBusinessReportDocument(BUSINESS_WORKSPACE, item.id, {
      preset: 'this_month',
      referenceDate: REF_DATE,
    });
    assert.equal(doc.scope, 'business');
    assert.equal(doc.reconciliation.reconciled, true, `${item.id} must be reconciled`);
    assert.equal(doc.reconciliation.variance, 0, `${item.id} variance must be 0`);
  }

  const revDoc = buildBusinessReportDocument(BUSINESS_WORKSPACE, 'business_revenue', {
    preset: 'this_month',
    referenceDate: REF_DATE,
  });
  // Strictly 300000 (ignores biz-beta's 999999 and ignores internal transfer)
  assert.equal(revDoc.kpis[0].value, 300000);

  const pnlDoc = buildBusinessReportDocument(
    BUSINESS_WORKSPACE,
    'profit_loss',
    { preset: 'this_month', referenceDate: REF_DATE },
    { depreciation: 10000, taxProvision: 20000, otherIncome: 5000, otherExpense: 0 }
  );
  // Operating Profit = 300000 - 120000 = 180000; Net Profit = 180000 + 5000 - 10000 - 20000 = 155000
  assert.equal(pnlDoc.kpis[2].value, 180000);
  assert.equal(pnlDoc.kpis[3].value, 155000);

  const arDoc = buildBusinessReportDocument(BUSINESS_WORKSPACE, 'accounts_receivable', {
    preset: 'this_month',
    referenceDate: REF_DATE,
  });
  assert.equal(arDoc.kpis[0].value, 78000);

  const apDoc = buildBusinessReportDocument(BUSINESS_WORKSPACE, 'accounts_payable', {
    preset: 'this_month',
    referenceDate: REF_DATE,
  });
  assert.equal(apDoc.kpis[0].value, 45000);

  const gstDoc = buildBusinessReportDocument(BUSINESS_WORKSPACE, 'gst_summary', {
    preset: 'this_month',
    referenceDate: REF_DATE,
  });
  // Output GST = 45762.71 + 18000 = 63762.71
  assert.equal(gstDoc.kpis[1].value, 63762.71);
});

test('Personal & Business Analytics builders return complete growth, breakdown, comparison, and trend datasets', () => {
  const personalAnalytics = buildPersonalAnalyticsData(PERSONAL_SNAPSHOT, {
    preset: 'this_month',
    referenceDate: REF_DATE,
  });
  assert.equal(personalAnalytics.monthlyGrowth.currentInflow, 150000);
  assert.equal(personalAnalytics.monthlyGrowth.currentOutflow, 25000);
  assert.equal(personalAnalytics.monthlyGrowth.inflowGrowthPct, 25); // 150k vs 120k = +25%
  assert.equal(personalAnalytics.expenseBreakdown.length, 2);
  assert.equal(personalAnalytics.savingsProgress.length, 1);

  const bizAnalytics = buildBusinessAnalyticsData(BUSINESS_WORKSPACE, {
    preset: 'this_month',
    referenceDate: REF_DATE,
  });
  assert.equal(bizAnalytics.monthlyGrowth.currentInflow, 300000);
  assert.equal(bizAnalytics.monthlyGrowth.currentOutflow, 120000);
  assert.equal(bizAnalytics.monthlyGrowth.marginOrSavingsRatePct, 60);
  assert.ok(bizAnalytics.businessProfitTrends.length >= 6);
});
