import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';
import {
  DEMO_CONTACTS,
  DEMO_DATA_METADATA,
  DEMO_INVOICES,
} from '../data/demoFinanceData';
import {
  createStarterBusinessWorkspace,
  DEMO_BUSINESS_WORKSPACES,
  EMPTY_BUSINESS_PLACEHOLDER,
} from '../data/demoBusinessData';
import { systemApiClient } from '../services/systemApiClient';
import {
  aiApiClient,
  type BusinessAiContextPayload,
  type PersonalAiContextPayload,
} from '../services/aiApiClient';
import type {
  AiChatMessage,
  AppNotification,
  AppRoute,
  AssetLiabilityItem,
  BillReminder,
  BudgetItem,
  BusinessContact,
  BusinessInvoice,
  FinancialAccount,
  FinancialHealthReport,
  NetWorthSummary,
  PersonalCategory,
  SavingsGoal,
  SpendingCategory,
  SpendingSlice,
  SuggestedBudgetAction,
  Transaction,
  TransactionReceipt,
  WorkspaceId,
} from '../types/finance';
import type {
  BusinessAccount,
  BusinessAiMessage,
  BusinessAttachment,
  BusinessBill,
  BusinessBillEntryType,
  BusinessBudget,
  BusinessBudgetScope,
  BusinessCashFlowSummary,
  BusinessCurrency,
  BusinessDateFilter,
  BusinessEntityType,
  BusinessExpenseSlice,
  BusinessHealthMetrics,
  BusinessKpiSummary,
  BusinessParty,
  BusinessPayment,
  BusinessPaymentMethod,
  BusinessProduct,
  BusinessTransaction,
  BusinessWorkspaceData,
  CompanyInvoice,
  InvoiceLineItem,
} from '../types/business';
import {
  computeBillDueMeta,
  computeFinancialHealth,
  computeNetWorthSummary,
  computeSpendingBreakdown,
  formatINR,
  roundMoney,
} from '../utils/financeCalculations';
import {
  classifyCompanyInvoiceStatus,
  computeBusinessBudgetsLive,
  computeBusinessCashFlow,
  computeBusinessExpenseBreakdown,
  computeBusinessHealth,
  computeBusinessKpis,
  computeInvoiceLineTotals,
  formatBusinessCurrency,
  roundBizMoney,
} from '../utils/businessCalculations';
import type {
  CreateBusinessTransactionInput,
  CreateBusinessWorkspaceInput,
  CreateGoalInput,
  CreateInvoiceInput,
  CreatePersonalAccountInput,
  CreatePersonalAssetInput,
  CreatePersonalBillInput,
  CreatePersonalBudgetInput,
  CreatePersonalCategoryInput,
  CreatePersonalLiabilityInput,
  CreateTransactionInput,
} from '../../../api/src/validators/financeSchemas';
import { generateAiFinanceReply } from '../../../../services/ai/financeAssistant';
import { generateBusinessAiReply } from '../../../../services/ai/businessAssistant';
import { financeApiClient } from '../services/financeApiClient';

const VALID_ROUTES: AppRoute[] = [
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/dashboard',
  '/personal',
  '/business',
  '/transactions',
  '/accounts',
  '/budgets',
  '/goals',
  '/assets-liabilities',
  '/bills',
  '/documents',
  '/invoices',
  '/customers',
  '/vendors',
  '/analytics',
  '/ai-assistant',
  '/cash-flow',
  '/anomaly-detection',
  '/financial-health',
  '/reports',
  '/notifications',
  '/security',
  '/settings',
  '/help',
  '/business/transactions',
  '/business/accounts',
  '/business/contacts',
  '/business/products',
  '/business/invoices',
  '/business/bills',
  '/business/documents',
  '/business/budgets',
  '/business/profit-loss',
  '/business/reports',
  '/business/cash-flow',
  '/business/revenue-analytics',
  '/business/tax-gst',
  '/business/ai-assistant',
  '/business/cash-flow-forecast',
  '/business/anomaly-detection',
  '/business/insights',
  '/business/company-settings',
  '/business/team',
  '/business/roles',
];

const DEFAULT_PERSONAL_CATEGORIES: PersonalCategory[] = [
  { id: 'cat-food', name: 'Food', kind: 'expense', colorHex: '#22D3EE', isSystem: true },
  { id: 'cat-shopping', name: 'Shopping', kind: 'expense', colorHex: '#A855F7', isSystem: true },
  { id: 'cat-transport', name: 'Transport', kind: 'expense', colorHex: '#38BDF8', isSystem: true },
  {
    id: 'cat-bills',
    name: 'Bills & Utilities',
    kind: 'expense',
    colorHex: '#6366F1',
    isSystem: true,
  },
  {
    id: 'cat-entertainment',
    name: 'Entertainment',
    kind: 'expense',
    colorHex: '#EC4899',
    isSystem: true,
  },
  { id: 'cat-others', name: 'Others', kind: 'expense', colorHex: '#10B981', isSystem: true },
  { id: 'cat-salary', name: 'Salary', kind: 'income', colorHex: '#10B981', isSystem: true },
  { id: 'cat-freelance', name: 'Freelance', kind: 'income', colorHex: '#22D3EE', isSystem: true },
  { id: 'cat-dividends', name: 'Dividends', kind: 'income', colorHex: '#38BDF8', isSystem: true },
  { id: 'cat-refund', name: 'Refund', kind: 'income', colorHex: '#A855F7', isSystem: true },
];

interface StoredPersonalLedger {
  accounts: FinancialAccount[];
  categories: PersonalCategory[];
  transactions: Transaction[];
  budgets: Omit<BudgetItem, 'spent' | 'previousMonthSpent'>[];
  goals: SavingsGoal[];
  assetsLiabilities: AssetLiabilityItem[];
  bills: BillReminder[];
}

function getPersonalStorageKey(email: string): string {
  return `fintrack_personal_ledger_v1:${email.trim().toLowerCase()}`;
}

function loadPersonalLedger(email: string): StoredPersonalLedger {
  const empty: StoredPersonalLedger = {
    accounts: [],
    categories: DEFAULT_PERSONAL_CATEGORIES,
    transactions: [],
    budgets: [],
    goals: [],
    assetsLiabilities: [],
    bills: [],
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(getPersonalStorageKey(email));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<StoredPersonalLedger>;
    return {
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      categories:
        Array.isArray(parsed.categories) && parsed.categories.length > 0
          ? parsed.categories
          : DEFAULT_PERSONAL_CATEGORIES,
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      budgets: Array.isArray(parsed.budgets) ? parsed.budgets : [],
      goals: Array.isArray(parsed.goals) ? parsed.goals : [],
      assetsLiabilities: Array.isArray(parsed.assetsLiabilities) ? parsed.assetsLiabilities : [],
      bills: Array.isArray(parsed.bills) ? parsed.bills : [],
    };
  } catch {
    return empty;
  }
}

function savePersonalLedger(email: string, state: StoredPersonalLedger): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getPersonalStorageKey(email), JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

function getBusinessStorageKey(email: string): string {
  return `fintrack_business_workspaces_v2:${email.trim().toLowerCase()}`;
}

function loadBusinessWorkspaces(email: string): BusinessWorkspaceData[] {
  if (typeof window === 'undefined') return DEMO_BUSINESS_WORKSPACES;
  try {
    const raw = window.localStorage.getItem(getBusinessStorageKey(email));
    if (!raw) return DEMO_BUSINESS_WORKSPACES;
    const parsed = JSON.parse(raw) as BusinessWorkspaceData[];
    if (!Array.isArray(parsed) || parsed.length === 0) return DEMO_BUSINESS_WORKSPACES;
    return parsed;
  } catch {
    return DEMO_BUSINESS_WORKSPACES;
  }
}

function saveBusinessWorkspaces(email: string, items: BusinessWorkspaceData[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getBusinessStorageKey(email), JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

function resolveInitialRoute(): AppRoute {
  if (typeof window === 'undefined') return '/dashboard';
  const path = window.location.pathname as AppRoute;
  if (VALID_ROUTES.includes(path)) return path;
  return '/dashboard';
}

function getPreviousMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function isNumericDbId(id?: string | null): boolean {
  return Boolean(id && /^[1-9]\d{0,19}$/.test(id.trim()));
}

function buildUserInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'FT';
  return parts
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function mapApiAccountType(t: string): FinancialAccount['accountType'] {
  switch (t) {
    case 'CASH':
      return 'cash';
    case 'SAVINGS':
      return 'savings';
    case 'CREDIT_CARD':
      return 'credit';
    case 'INVESTMENT':
      return 'investment';
    default:
      return 'checking';
  }
}

function mapApiAccount(a: Record<string, unknown>): FinancialAccount {
  return {
    id: String(a.id),
    name: String(a.name),
    institution: String(a.institution),
    accountType: mapApiAccountType(String(a.accountType)),
    maskedNumber: String(a.maskedNumber || '••••'),
    openingBalance: Number(a.openingBalance || 0),
    balance: Number(a.currentBalance ?? a.openingBalance ?? 0),
    changePercent: 0,
    workspace: 'personal',
    currency: String(a.currencyCode || 'INR') === 'INR' ? 'INR' : 'INR',
    archived: a.isActive === false,
  };
}

function mapApiCategory(c: Record<string, unknown>): PersonalCategory {
  return {
    id: String(c.id),
    name: String(c.name),
    kind: String(c.kind) === 'INCOME' ? 'income' : 'expense',
    colorHex: String(c.colorHex || '#8B5CF6'),
    isSystem: Boolean(c.isSystem),
  };
}

function mapApiTransaction(t: Record<string, unknown>): Transaction {
  const directAttachments: TransactionReceipt[] = Array.isArray(t.attachments)
    ? (t.attachments as Record<string, unknown>[]).map((att) => ({
        id: String(att.id),
        fileName: String(att.fileName),
        mimeType: String(att.mimeType),
        fileSizeBytes: Number(att.fileSizeBytes || 0),
        storageUrl: String(att.storageUrl),
        createdAt: String(att.createdAt || new Date().toISOString()),
      }))
    : [];

  const resolveDocUrl = (doc: Record<string, unknown>): string => {
    const raw = typeof doc.storageUrl === 'string' ? doc.storageUrl.trim() : '';
    if (
      /^https?:\/\//i.test(raw) ||
      (/^\/uploads\/[a-zA-Z0-9/_\-.]+$/.test(raw) && !raw.includes('..')) ||
      (/^\/api\/v1\/documents\/(signed\/[\w-]+|\d+\/(download|preview))$/.test(raw) &&
        !raw.includes('..'))
    ) {
      return raw;
    }
    return `/api/v1/documents/${String(doc.id)}/download`;
  };

  const linkedDocs: TransactionReceipt[] = Array.isArray(t.receiptDocuments)
    ? (t.receiptDocuments as Record<string, unknown>[]).map((doc) => ({
        id: `doc-${String(doc.id)}`,
        fileName: String(doc.fileName),
        mimeType: String(doc.mimeType),
        fileSizeBytes: Number(doc.fileSizeBytes || 0),
        storageUrl: resolveDocUrl(doc),
        createdAt: String(doc.createdAt || new Date().toISOString()),
      }))
    : [];

  const seenUrls = new Set<string>();
  const combinedAttachments: TransactionReceipt[] = [];
  for (const item of [...directAttachments, ...linkedDocs]) {
    const key = `${item.fileName}:${item.storageUrl}`;
    if (!seenUrls.has(key)) {
      seenUrls.add(key);
      combinedAttachments.push(item);
    }
  }

  return {
    id: String(t.id),
    date: String(t.transactionDate).slice(0, 10),
    description: String(t.description),
    merchant: String(t.counterparty || t.description),
    category: String((t.category as { name?: string } | null)?.name || 'Others'),
    amount: Number(t.amount || 0),
    type: String(t.type) === 'INCOME' ? 'income' : 'expense',
    accountId: String(t.accountId),
    accountName: String((t.account as { name?: string } | null)?.name || 'Account'),
    workspace: 'personal',
    status: String(t.status) === 'VOID' ? 'archived' : 'cleared',
    isInternalTransfer: Boolean(t.isInternalTransfer),
    notes: t.notes ? String(t.notes) : undefined,
    attachments: combinedAttachments,
  };
}

const DEFAULT_USER_PROFILE: typeof DEMO_DATA_METADATA.user = {
  name: 'FinTrack Account',
  email: '',
  plan: 'FinTrack Workspace',
  initials: 'FT',
};

const VALID_BUSINESS_CURRENCIES: BusinessCurrency[] = ['INR', 'USD', 'EUR', 'GBP'];

function normalizeBusinessCurrency(raw: unknown): BusinessCurrency {
  const upper = String(raw || 'INR').trim().toUpperCase() as BusinessCurrency;
  return VALID_BUSINESS_CURRENCIES.includes(upper) ? upper : 'INR';
}

function mapApiBusinessAccountType(raw: unknown): BusinessAccount['accountType'] {
  switch (String(raw || 'BUSINESS_CURRENT').toUpperCase()) {
    case 'BUSINESS_RESERVE':
      return 'reserve';
    case 'MERCHANT':
      return 'merchant';
    case 'CASH':
      return 'cash';
    case 'CREDIT_CARD':
      return 'corporate_card';
    default:
      return 'current';
  }
}

function toApiBusinessAccountType(t: BusinessAccount['accountType']): string {
  switch (t) {
    case 'reserve':
      return 'BUSINESS_RESERVE';
    case 'merchant':
      return 'MERCHANT';
    case 'cash':
      return 'CASH';
    case 'corporate_card':
      return 'CREDIT_CARD';
    default:
      return 'BUSINESS_CURRENT';
  }
}

function mapApiBusinessAccount(a: Record<string, unknown>, companyId: string): BusinessAccount {
  return {
    id: String(a.id),
    companyId,
    name: String(a.name || 'Operating Account'),
    bankName: String(a.institution || 'Corporate Bank'),
    accountType: mapApiBusinessAccountType(a.accountType),
    maskedNumber: String(a.maskedNumber || '••••'),
    openingBalance: Number(a.openingBalance || 0),
    balance: Number(a.currentBalance ?? a.openingBalance ?? 0),
    changePercent: 0,
    archived: a.isActive === false,
  };
}

function mapApiBusinessTransaction(
  t: Record<string, unknown>,
  companyId: string
): BusinessTransaction {
  const rawType = String(t.type || 'EXPENSE').toUpperCase();
  const isTransfer = Boolean(t.isInternalTransfer) || rawType === 'TRANSFER';
  const attachments: BusinessAttachment[] = Array.isArray(t.attachments)
    ? (t.attachments as Record<string, unknown>[]).map((att) => ({
        id: String(att.id),
        fileName: String(att.fileName),
        mimeType: String(att.mimeType),
        fileSizeBytes: Number(att.fileSizeBytes || 0),
        storageUrl: String(att.storageUrl),
        uploadedAt: String(att.createdAt || new Date().toISOString()).slice(0, 10),
      }))
    : [];
  const linkedDocs: BusinessAttachment[] = Array.isArray(t.receiptDocuments)
    ? (t.receiptDocuments as Record<string, unknown>[]).map((doc) => {
        const raw = typeof doc.storageUrl === 'string' ? doc.storageUrl.trim() : '';
        const safeUrl =
          /^https?:\/\//i.test(raw) ||
          (/^\/uploads\/[a-zA-Z0-9/_\-.]+$/.test(raw) && !raw.includes('..')) ||
          (/^\/api\/v1\/documents\/(signed\/[\w-]+|\d+\/(download|preview))$/.test(raw) &&
            !raw.includes('..'))
            ? raw
            : `/api/v1/documents/${String(doc.id)}/download`;
        return {
          id: `doc-${String(doc.id)}`,
          fileName: String(doc.fileName),
          mimeType: String(doc.mimeType),
          fileSizeBytes: Number(doc.fileSizeBytes || 0),
          storageUrl: safeUrl,
          uploadedAt: String(doc.createdAt || new Date().toISOString()).slice(0, 10),
        };
      })
    : [];

  const date = String(t.transactionDate || new Date().toISOString()).slice(0, 10);
  return {
    id: String(t.id),
    companyId,
    date,
    dateLabel: date,
    description: String(t.description || ''),
    counterparty: String(t.counterparty || t.description || ''),
    category: isTransfer
      ? 'Internal Transfer'
      : String((t.category as { name?: string } | null)?.name || 'Others'),
    amount: Number(t.amount || 0),
    type: isTransfer ? 'transfer' : rawType === 'INCOME' ? 'income' : 'expense',
    accountId: t.accountId ? String(t.accountId) : undefined,
    accountName: String((t.account as { name?: string } | null)?.name || 'Business Account'),
    isInternalTransfer: isTransfer,
    status: String(t.status || 'CLEARED').toUpperCase() === 'PENDING' ? 'pending' : 'cleared',
    notes: t.notes ? String(t.notes) : undefined,
    attachments: [...attachments, ...linkedDocs],
  };
}

function mapApiPaymentMethod(raw: unknown): BusinessPaymentMethod {
  switch (String(raw || 'BANK_TRANSFER').toUpperCase()) {
    case 'UPI':
      return 'UPI';
    case 'CARD':
      return 'Card';
    case 'CASH':
      return 'Cash';
    case 'CHEQUE':
      return 'Cheque';
    case 'GATEWAY':
      return 'Gateway';
    default:
      return 'Bank Transfer';
  }
}

function toApiPaymentMethod(
  method?: BusinessPaymentMethod
): 'BANK_TRANSFER' | 'UPI' | 'CARD' | 'CASH' | 'CHEQUE' | 'GATEWAY' {
  switch (method) {
    case 'UPI':
      return 'UPI';
    case 'Card':
      return 'CARD';
    case 'Cash':
      return 'CASH';
    case 'Cheque':
      return 'CHEQUE';
    case 'Gateway':
      return 'GATEWAY';
    default:
      return 'BANK_TRANSFER';
  }
}

function mapApiBusinessParty(
  p: Record<string, unknown>,
  role: 'customer' | 'vendor',
  companyId: string
): BusinessParty {
  return {
    id: String(p.id),
    companyId,
    name: String(p.name || ''),
    organization: String(p.companyName || p.name || ''),
    email: String(p.email || ''),
    phone: p.phone ? String(p.phone) : undefined,
    address: p.billingAddress ? String(p.billingAddress) : undefined,
    paymentTermsDays: p.paymentTermsDays !== undefined ? Number(p.paymentTermsDays) : undefined,
    role,
    gstin: String(p.taxId || 'Unregistered'),
    volume: Number(role === 'customer' ? p.totalBilled ?? 0 : p.totalPurchased ?? 0),
    status: p.isActive === false ? 'pending' : 'active',
  };
}

function mapApiBusinessProduct(p: Record<string, unknown>, companyId: string): BusinessProduct {
  const rawType = String(p.itemType || 'SERVICE').toUpperCase();
  return {
    id: String(p.id),
    companyId,
    sku: String(p.sku || ''),
    name: String(p.name || ''),
    description: p.description ? String(p.description) : undefined,
    type: rawType === 'PRODUCT' ? 'Product' : rawType === 'SUBSCRIPTION' ? 'SaaS' : 'Service',
    unitPrice: Number(p.unitPrice || 0),
    monthlyUnits: 0,
    gstRate: Number(p.taxRatePct || 0),
    active: p.isActive !== false,
  };
}

function mapApiCompanyInvoice(inv: Record<string, unknown>, companyId: string): CompanyInvoice {
  const customer = inv.customer as Record<string, unknown> | undefined;
  const rawStatus = String(inv.computedStatus || inv.status || 'SENT').toUpperCase();
  const status: CompanyInvoice['status'] =
    rawStatus === 'PAID'
      ? 'paid'
      : rawStatus === 'PARTIALLY_PAID'
        ? 'partially_paid'
        : rawStatus === 'OVERDUE'
          ? 'overdue'
          : 'unpaid';
  const dueDate = String(inv.dueDate || '').slice(0, 10);
  const items: InvoiceLineItem[] = Array.isArray(inv.items)
    ? (inv.items as Record<string, unknown>[]).map((it, idx) => ({
        id: String(it.id ?? `li-${idx}`),
        productId: it.productId ? String(it.productId) : undefined,
        description: String(it.description || ''),
        quantity: Number(it.quantity || 1),
        unitPrice: Number(it.unitPrice || 0),
        taxRatePct: Number(it.taxRatePct || 0),
        lineTotal: Number(it.lineTotal || 0),
      }))
    : [];

  return {
    id: String(inv.id),
    companyId,
    invoiceNumber: String(inv.invoiceNumber || ''),
    customerId: inv.customerId ? String(inv.customerId) : undefined,
    clientName: String(customer?.companyName || customer?.name || 'Customer'),
    clientEmail: customer?.email ? String(customer.email) : undefined,
    clientGstin: customer?.taxId ? String(customer.taxId) : undefined,
    clientAddress: customer?.billingAddress ? String(customer.billingAddress) : undefined,
    issueDate: String(inv.issueDate || '').slice(0, 10),
    dueDate,
    dueLabel:
      status === 'paid'
        ? 'Paid in full'
        : status === 'partially_paid'
          ? 'Partially Paid'
          : status === 'overdue'
            ? 'Overdue'
            : `Due ${dueDate}`,
    items,
    subtotal: Number(inv.subtotal || 0),
    discountTotal: Number(inv.discountTotal || 0),
    taxTotal: Number(inv.taxTotal || 0),
    amount: Number(inv.totalAmount || 0),
    amountPaid: Number(inv.amountPaid || 0),
    balanceDue: Number(inv.balanceDue || 0),
    status,
    notes: inv.notes ? String(inv.notes) : undefined,
  };
}

function mapApiBusinessPayment(p: Record<string, unknown>, companyId: string): BusinessPayment {
  const inv = p.invoice as { invoiceNumber?: string } | null | undefined;
  const bill = p.bill as { title?: string; providerName?: string } | null | undefined;
  const acc = p.account as { name?: string } | null | undefined;
  return {
    id: String(p.id),
    companyId,
    invoiceId: p.invoiceId ? String(p.invoiceId) : undefined,
    billId: p.billId ? String(p.billId) : undefined,
    referenceLabel: String(inv?.invoiceNumber || bill?.title || p.referenceNo || 'Payment'),
    counterparty: String(bill?.providerName || p.notes || 'Counterparty'),
    direction: String(p.direction || 'INBOUND').toUpperCase() === 'OUTBOUND' ? 'outbound' : 'inbound',
    amount: Number(p.amount || 0),
    date: String(p.paymentDate || '').slice(0, 10),
    method: mapApiPaymentMethod(p.paymentMethod),
    accountName: String(acc?.name || 'Business Account'),
    referenceNo: p.referenceNo ? String(p.referenceNo) : undefined,
    notes: p.notes ? String(p.notes) : undefined,
  };
}

function mapApiBusinessBill(b: Record<string, unknown>, companyId: string): BusinessBill {
  const dueDate = String(b.dueDate || '').slice(0, 10);
  const rawStatus = String(b.computedStatus || b.status || 'UPCOMING').toLowerCase();
  const status: BusinessBill['status'] =
    rawStatus === 'paid'
      ? 'paid'
      : rawStatus === 'overdue'
        ? 'overdue'
        : rawStatus === 'due_soon'
          ? 'due_soon'
          : 'upcoming';
  const meta = computeBillDueMeta(dueDate, status);
  const vendor = b.vendor as { name?: string; companyName?: string } | null | undefined;
  const cat = b.category as { name?: string } | null | undefined;
  const acc = b.account as { name?: string } | null | undefined;
  return {
    id: String(b.id),
    companyId,
    vendorId: b.vendorId ? String(b.vendorId) : undefined,
    entryType: String(b.entryType || 'VENDOR_BILL').toUpperCase() === 'PURCHASE' ? 'purchase' : 'vendor_bill',
    referenceNo: b.referenceNo ? String(b.referenceNo) : undefined,
    title: String(b.title || ''),
    vendorName: String(vendor?.companyName || vendor?.name || b.providerName || 'Vendor'),
    category: String(cat?.name || 'Purchases'),
    dueDate,
    dueLabel: meta.dueLabel,
    amount: Number(b.amount || 0),
    status: meta.status,
    autopay: Boolean(b.autopay),
    paidDate: b.paidAt ? String(b.paidAt).slice(0, 10) : undefined,
    paidAccountName: acc?.name ? String(acc.name) : undefined,
    notes: b.notes ? String(b.notes) : undefined,
  };
}

function mapApiBusinessBudget(b: Record<string, unknown>, companyId: string): BusinessBudget {
  const rawScope = String(b.scope || 'OPERATING').toLowerCase() as BusinessBudget['scope'];
  const validScope: BusinessBudget['scope'] =
    rawScope === 'department' || rawScope === 'operating' || rawScope === 'project' || rawScope === 'revenue_target'
      ? rawScope
      : 'operating';
  const cat = b.category as { name?: string } | null | undefined;
  return {
    id: String(b.id),
    companyId,
    name: String(b.name || ''),
    scope: validScope,
    scopeLabel: String(b.scopeLabel || b.name || 'Operating'),
    category: String(cat?.name || 'Others'),
    monthlyLimit: Number(b.limitAmount || 0),
    spent: Number(b.actualAmount || 0),
  };
}

function mapApiMemberRole(raw: unknown): 'Owner' | 'Admin' | 'Accountant' | 'Employee' {
  switch (String(raw || 'EMPLOYEE').toUpperCase()) {
    case 'OWNER':
      return 'Owner';
    case 'ADMIN':
      return 'Admin';
    case 'ACCOUNTANT':
      return 'Accountant';
    default:
      return 'Employee';
  }
}

function toApiMemberRole(role: 'Admin' | 'Accountant' | 'Employee'): 'ADMIN' | 'ACCOUNTANT' | 'EMPLOYEE' {
  if (role === 'Admin') return 'ADMIN';
  if (role === 'Accountant') return 'ACCOUNTANT';
  return 'EMPLOYEE';
}

export interface EditTransactionPatch {
  date?: string;
  description?: string;
  merchant?: string;
  category?: string;
  amount?: number;
  type?: 'income' | 'expense';
  accountName?: string;
  notes?: string;
}

interface FinanceStoreValue {
  route: AppRoute;
  navigate: (next: AppRoute) => void;
  workspace: WorkspaceId;
  setWorkspace: (ws: WorkspaceId) => void;
  workspaceLabel: string;

  // Multi-Workspace State (Personal + Multiple Companies)
  activeWorkspaceType: 'personal' | 'business';
  personalWorkspaceId: string | null;
  personalDataSource: 'mysql' | 'local-workspace';
  authChecking: boolean;
  personalLoading: boolean;
  personalSyncError: string | null;
  businessLoading: boolean;
  businessSyncError: string | null;
  hasBusinessWorkspaces: boolean;
  businesses: BusinessWorkspaceData[];
  archivedBusinesses: BusinessWorkspaceData[];
  activeBusinessId: string;
  activeBusiness: BusinessWorkspaceData;
  businessDateFilter: BusinessDateFilter;
  setBusinessDateFilter: (filter: BusinessDateFilter) => void;
  switchToPersonal: () => void;
  switchToBusiness: (businessId: string) => void;
  createBusinessWorkspace: (input: CreateBusinessWorkspaceInput) => Promise<boolean>;
  archiveBusinessWorkspace: (businessId: string) => Promise<boolean>;

  // Theme, Auth & Sessions
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  user: typeof DEMO_DATA_METADATA.user;
  emailVerified: boolean;
  markEmailVerified: () => void;
  isAuthenticated: boolean;
  refreshPersonalWorkspace: () => Promise<void>;
  retryPersonalSync: () => Promise<void>;
  retryBusinessSync: () => Promise<void>;
  completeAuthenticatedSignIn: (fallbackName?: string, fallbackEmail?: string) => Promise<void>;
  signInDemo: (name?: string, email?: string) => void;
  signOutDemo: () => void;
  sessions: {
    id: string;
    device: string;
    location: string;
    lastActive: string;
    isCurrent: boolean;
  }[];
  revokeSessionById: (sessionId: string) => void;
  revokeOtherSessions: () => void;

  // Personal Data (Real authenticated Personal Finance workspace only — ZERO demo seed values)
  accounts: FinancialAccount[];
  personalCategories: PersonalCategory[];
  assetsLiabilities: AssetLiabilityItem[];
  transactions: Transaction[];
  budgets: BudgetItem[];
  goals: SavingsGoal[];
  bills: BillReminder[];
  invoices: BusinessInvoice[];
  contacts: BusinessContact[];
  notifications: AppNotification[];
  aiMessages: AiChatMessage[];
  globalSearch: string;
  setGlobalSearch: (q: string) => void;

  // Personal Computed
  netWorth: NetWorthSummary;
  spendingSlices: SpendingSlice[];
  totalPersonalIncome: number;
  totalPersonalExpenses: number;
  financialHealth: FinancialHealthReport;
  unreadNotificationCount: number;

  // Business Computed (strictly scoped to activeBusiness)
  businessKpis: BusinessKpiSummary;
  businessExpenseSlices: BusinessExpenseSlice[];
  businessTotalExpenses: number;
  businessHealth: BusinessHealthMetrics;
  businessCashFlow: BusinessCashFlowSummary;
  businessBudgetsLive: (BusinessBudget & {
    actual: number;
    utilizationPct: number;
    status: 'on_track' | 'warning' | 'exceeded' | 'achieved';
  })[];

  // Personal Actions (Modules 1-7)
  addAccount: (input: CreatePersonalAccountInput) => Promise<FinancialAccount | null>;
  editAccount: (
    accountId: string,
    patch: {
      name: string;
      institution: string;
      accountType: FinancialAccount['accountType'];
      maskedNumber?: string;
    }
  ) => Promise<boolean>;
  archiveAccount: (accountId: string) => Promise<boolean>;
  restoreAccount: (accountId: string) => Promise<boolean>;

  addCategory: (input: CreatePersonalCategoryInput) => Promise<PersonalCategory | null>;

  addTransaction: (input: CreateTransactionInput) => Promise<boolean>;
  editTransaction: (id: string, patch: EditTransactionPatch) => Promise<boolean>;
  archiveTransaction: (id: string) => Promise<boolean>;
  deleteTransaction: (id: string) => Promise<boolean>;
  addTransactionAttachment: (
    transactionId: string,
    attachment: { fileName: string; mimeType: string; fileSizeBytes: number; storageUrl: string }
  ) => Promise<boolean>;

  addBudget: (input: CreatePersonalBudgetInput) => Promise<boolean>;
  editBudget: (
    budgetId: string,
    patch: { monthlyLimit: number; alertThresholdPct?: number }
  ) => Promise<boolean>;
  deleteBudget: (budgetId: string) => Promise<boolean>;
  updateBudgetLimit: (category: string, newLimit: number) => Promise<boolean>;

  addGoal: (input: CreateGoalInput) => Promise<boolean>;
  editGoal: (
    goalId: string,
    patch: { title: string; targetAmount: number; deadline: string; monthlyContribution: number }
  ) => Promise<boolean>;
  contributeToGoal: (goalId: string, amount: number, fromAccountId?: string) => Promise<boolean>;
  completeGoal: (goalId: string) => Promise<boolean>;
  archiveGoal: (goalId: string) => Promise<boolean>;

  addAsset: (input: CreatePersonalAssetInput) => Promise<boolean>;
  updateAssetValuation: (
    assetId: string,
    patch: { name?: string; value: number; valuationDate: string; liquidity?: 'High' | 'Medium' | 'Low'; notes?: string }
  ) => Promise<boolean>;
  deleteAsset: (assetId: string) => Promise<boolean>;
  addLiability: (input: CreatePersonalLiabilityInput) => Promise<boolean>;
  updateLiabilityBalance: (
    liabilityId: string,
    patch: { name?: string; outstandingAmount: number; interestRate?: number; dueDate?: string; notes?: string }
  ) => Promise<boolean>;
  deleteLiability: (liabilityId: string) => Promise<boolean>;

  addBill: (input: CreatePersonalBillInput) => Promise<boolean>;
  editBill: (
    billId: string,
    patch: { title: string; provider: string; amount: number; dueDate: string; autopay: boolean; notes?: string }
  ) => Promise<boolean>;
  deleteBill: (billId: string) => Promise<boolean>;
  markBillPaid: (
    billId: string,
    options?: { accountId?: string; paymentMethod?: string }
  ) => Promise<boolean>;
  toggleBillAutopay: (billId: string) => Promise<boolean>;

  applySuggestedBudgetAction: (messageId: string, action: SuggestedBudgetAction) => Promise<boolean>;
  aiSending: boolean;
  sendAiPrompt: (prompt: string) => Promise<void>;
  markAllNotificationsRead: () => void;
  markInvoicePaid: (invoiceId: string) => void;

  // Business Actions (Modules 1-12 — strictly scoped to activeBusiness)
  updateCompanyProfile: (patch: {
    name: string;
    legalName?: string;
    businessType?: BusinessEntityType;
    industry: string;
    gstin: string;
    address?: string;
    city?: string;
    country?: string;
    contactEmail?: string;
    contactPhone?: string;
    website?: string;
    currency?: BusinessCurrency;
    fiscalYearStartMonth?: number;
  }) => Promise<boolean>;
  addBusinessAccount: (input: {
    name: string;
    bankName: string;
    accountType: BusinessAccount['accountType'];
    maskedNumber?: string;
    openingBalance: number;
  }) => Promise<boolean>;
  updateBusinessAccount: (
    accountId: string,
    patch: {
      name: string;
      bankName: string;
      accountType: BusinessAccount['accountType'];
      maskedNumber?: string;
    }
  ) => Promise<boolean>;
  archiveBusinessAccount: (accountId: string) => Promise<boolean>;
  restoreBusinessAccount: (accountId: string) => Promise<boolean>;

  addBusinessCategory: (name: string, kind: 'income' | 'expense') => Promise<boolean>;
  addBusinessTransaction: (input: CreateBusinessTransactionInput) => Promise<boolean>;
  addBusinessTransfer: (input: {
    fromAccountId: string;
    toAccountId: string;
    amount: number;
    date: string;
    notes?: string;
  }) => Promise<boolean>;
  addBusinessTransactionAttachment: (
    txId: string,
    attachment: Omit<BusinessAttachment, 'id' | 'uploadedAt'>
  ) => Promise<boolean>;
  deleteBusinessTransaction: (txId: string) => Promise<boolean>;

  addBusinessParty: (input: {
    name: string;
    organization: string;
    email: string;
    phone?: string;
    address?: string;
    paymentTermsDays?: number;
    role: 'customer' | 'vendor';
    gstin: string;
  }) => Promise<boolean>;
  updateBusinessParty: (
    partyId: string,
    patch: Partial<Omit<BusinessParty, 'id' | 'companyId'>>
  ) => Promise<boolean>;

  addBusinessProduct: (input: {
    sku: string;
    name: string;
    description?: string;
    type: BusinessProduct['type'];
    unitPrice: number;
    gstRate: number;
    active?: boolean;
  }) => Promise<boolean>;
  updateBusinessProduct: (
    productId: string,
    patch: Partial<Omit<BusinessProduct, 'id' | 'companyId'>>
  ) => Promise<boolean>;
  toggleBusinessProductActive: (productId: string) => Promise<boolean>;

  addCompanyInvoice: (input: CreateInvoiceInput) => Promise<boolean>;
  updateCompanyInvoice: (
    invoiceId: string,
    patch: {
      invoiceNumber?: string;
      customerId?: string;
      clientName?: string;
      issueDate?: string;
      dueDate?: string;
      discountTotal?: number;
      notes?: string;
      items?: Omit<InvoiceLineItem, 'id' | 'lineTotal'>[];
    }
  ) => Promise<boolean>;
  recordInvoicePayment: (input: {
    invoiceId: string;
    amount: number;
    date: string;
    method: BusinessPaymentMethod;
    accountId: string;
    referenceNo?: string;
    notes?: string;
  }) => Promise<boolean>;

  addBusinessBill: (input: {
    entryType: BusinessBillEntryType;
    vendorId?: string;
    vendorName: string;
    title: string;
    category: string;
    referenceNo?: string;
    amount: number;
    dueDate: string;
    autopay?: boolean;
    notes?: string;
  }) => Promise<boolean>;
  updateBusinessBill: (
    billId: string,
    patch: Partial<Omit<BusinessBill, 'id' | 'companyId'>>
  ) => Promise<boolean>;
  deleteBusinessBill: (billId: string) => Promise<boolean>;
  payBusinessBill: (
    billId: string,
    options?: {
      accountId?: string;
      method?: BusinessPaymentMethod;
      paymentDate?: string;
      referenceNo?: string;
    }
  ) => Promise<boolean>;
  toggleBusinessBillAutopay: (billId: string) => Promise<boolean>;

  contributeBusinessGoal: (goalId: string, amount: number) => void;
  addBusinessBudget: (input: {
    name: string;
    scope: BusinessBudgetScope;
    scopeLabel: string;
    category: string;
    monthlyLimit: number;
  }) => Promise<boolean>;
  updateBusinessBudget: (
    budgetId: string,
    patch: Partial<Omit<BusinessBudget, 'id' | 'companyId'>>
  ) => Promise<boolean>;
  deleteBusinessBudget: (budgetId: string) => Promise<boolean>;
  updateBusinessBudgetLimit: (category: string, newLimit: number) => Promise<boolean>;

  businessAiSending: boolean;
  sendBusinessAiPrompt: (prompt: string) => Promise<void>;
  inviteBusinessMember: (email: string, role: 'Admin' | 'Accountant' | 'Employee') => Promise<boolean>;
  acceptBusinessInvitation: (invitationId: string) => Promise<boolean>;
  revokeBusinessInvitation: (invitationId: string) => Promise<boolean>;
  changeBusinessMemberRole: (
    memberId: string,
    role: 'Admin' | 'Accountant' | 'Employee'
  ) => Promise<boolean>;
  removeBusinessMember: (memberId: string) => Promise<boolean>;

  // Global Modal Triggers
  isAddTxOpen: boolean;
  setAddTxOpen: (open: boolean) => void;
  isAddGoalOpen: boolean;
  setAddGoalOpen: (open: boolean) => void;
  isAddBusinessOpen: boolean;
  setAddBusinessOpen: (open: boolean) => void;
  isAddBusinessTxOpen: boolean;
  setAddBusinessTxOpen: (open: boolean) => void;
  isAddInvoiceOpen: boolean;
  setAddInvoiceOpen: (open: boolean) => void;
  recordingPaymentInvoiceId: string | null;
  setRecordingPaymentInvoiceId: (invoiceId: string | null) => void;
}

const FinanceStoreContext = createContext<FinanceStoreValue | null>(null);

export function FinanceStoreProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<AppRoute>(resolveInitialRoute);
  const [activeWorkspaceType, setActiveWorkspaceType] = useState<'personal' | 'business'>(() =>
    resolveInitialRoute().startsWith('/business') ? 'business' : 'personal'
  );
  const [businesses, setBusinesses] = useState<BusinessWorkspaceData[]>([]);
  const [activeBusinessId, setActiveBusinessId] = useState<string>('');
  const [businessDateFilter, setBusinessDateFilter] =
    useState<BusinessDateFilter>('this_month');

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [authChecking, setAuthChecking] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [user, setUser] = useState(DEFAULT_USER_PROFILE);
  const [personalWorkspaceId, setPersonalWorkspaceId] = useState<string | null>(null);
  const [personalDataSource, setPersonalDataSource] = useState<'mysql' | 'local-workspace'>(
    'local-workspace'
  );
  const [personalLoading, setPersonalLoading] = useState(false);
  const [personalSyncError, setPersonalSyncError] = useState<string | null>(null);
  const [businessLoading, setBusinessLoading] = useState(false);
  const [businessSyncError, setBusinessSyncError] = useState<string | null>(null);
  const [aiSending, setAiSending] = useState(false);
  const [businessAiSending, setBusinessAiSending] = useState(false);

  const personalSyncEpochRef = useRef(0);
  const businessSyncEpochRef = useRef(0);
  const businessCategoryIdsRef = useRef<Record<string, Record<string, string>>>({});

  const [sessions, setSessions] = useState([
    {
      id: 'sess-current',
      device: 'Current Browser · HTTP-Only Session Cookie',
      location: 'Verified Session',
      lastActive: 'Active now',
      isCurrent: true,
    },
  ]);

  // Personal Finance state — strictly isolated from Business and NEVER pre-populated with demonstration values
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [personalCategories, setPersonalCategories] = useState<PersonalCategory[]>(
    DEFAULT_PERSONAL_CATEGORIES
  );
  const [assetsLiabilities, setAssetsLiabilities] = useState<AssetLiabilityItem[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [rawBudgets, setRawBudgets] = useState<
    Omit<BudgetItem, 'spent' | 'previousMonthSpent'>[]
  >([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [bills, setBills] = useState<BillReminder[]>([]);

  // Legacy compatibility state (strictly empty unless seeded in demo mode)
  const [invoices, setInvoices] = useState<BusinessInvoice[]>([]);
  const [contacts] = useState<BusinessContact[]>(DEMO_CONTACTS);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [globalSearch, setGlobalSearch] = useState('');

  // Modal state
  const [isAddTxOpen, setAddTxOpen] = useState(false);
  const [isAddGoalOpen, setAddGoalOpen] = useState(false);
  const [isAddBusinessOpen, setAddBusinessOpen] = useState(false);
  const [isAddBusinessTxOpen, setAddBusinessTxOpen] = useState(false);
  const [isAddInvoiceOpen, setAddInvoiceOpen] = useState(false);
  const [recordingPaymentInvoiceId, setRecordingPaymentInvoiceId] = useState<string | null>(null);

  const [aiMessages, setAiMessages] = useState<AiChatMessage[]>([
    {
      id: 'ai-welcome',
      role: 'assistant',
      timestamp: 'Now',
      content:
        'Welcome to your Personal Finance Assistant! Add accounts, transactions, budgets, or savings goals and ask me to analyze your real cash flow and net worth.',
    },
  ]);

  // Persist user's personal finance ledger changes locally ONLY when authenticated in local-workspace mode
  useEffect(() => {
    if (personalDataSource !== 'local-workspace' || !isAuthenticated || !user.email) return;
    savePersonalLedger(user.email, {
      accounts,
      categories: personalCategories,
      transactions,
      budgets: rawBudgets,
      goals,
      assetsLiabilities,
      bills,
    });
  }, [
    personalDataSource,
    isAuthenticated,
    user.email,
    accounts,
    personalCategories,
    transactions,
    rawBudgets,
    goals,
    assetsLiabilities,
    bills,
  ]);

  // Persist Business Workspaces locally ONLY in local-workspace mode (never persist MySQL records or placeholder)
  useEffect(() => {
    if (personalDataSource !== 'local-workspace' || !isAuthenticated || !user.email) return;
    saveBusinessWorkspaces(user.email, businesses);
  }, [personalDataSource, isAuthenticated, user.email, businesses]);

  const fetchAllWorkspaceTransactions = useCallback(async (workspaceId: string): Promise<Record<string, unknown>[]> => {
    const collected: Record<string, unknown>[] = [];
    const maxPages = 25;
    let page = 1;
    let totalPages = 1;

    while (page <= totalPages && page <= maxPages) {
      const res = await financeApiClient.listTransactions(
        { page, limit: 100, includeArchived: true },
        workspaceId
      );
      const rows = Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
      collected.push(...rows);
      totalPages = res.meta?.pagination?.totalPages ?? 1;
      if (rows.length === 0) break;
      page += 1;
    }
    return collected;
  }, []);

  const fetchAllPersonalTransactions = useCallback(
    async (workspaceId: string): Promise<Transaction[]> => {
      const rows = await fetchAllWorkspaceTransactions(workspaceId);
      return rows.map(mapApiTransaction);
    },
    [fetchAllWorkspaceTransactions]
  );

  const loadPersonalWorkspaceFromApi = useCallback(
    async (workspaceId: string): Promise<void> => {
      const epoch = ++personalSyncEpochRef.current;
      const [dash, fullTransactions] = await Promise.all([
        financeApiClient.getPersonalDashboard(workspaceId),
        fetchAllPersonalTransactions(workspaceId),
      ]);
      if (epoch !== personalSyncEpochRef.current) return;
      if (!dash.data) {
        throw new Error('Personal workspace dashboard payload was empty.');
      }
      const d = dash.data as Record<string, unknown>;

      if (Array.isArray(d.accounts)) {
        setAccounts((d.accounts as Record<string, unknown>[]).map(mapApiAccount));
      }
      if (Array.isArray(d.categories) && d.categories.length > 0) {
        setPersonalCategories((d.categories as Record<string, unknown>[]).map(mapApiCategory));
      }

      setTransactions(fullTransactions);

      if (Array.isArray(d.budgets)) {
        setRawBudgets(
          (d.budgets as Record<string, unknown>[]).map((b) => ({
            id: String(b.id),
            category: String((b.category as { name?: string } | null)?.name || b.name),
            month: String(b.periodStart).slice(0, 7),
            monthlyLimit: Number(b.limitAmount || 0),
            alertThresholdPct: Number(b.alertThresholdPct || 80),
          }))
        );
      }
      if (Array.isArray(d.goals)) {
        setGoals(
          (d.goals as Record<string, unknown>[]).map((g) => ({
            id: String(g.id),
            title: String(g.title),
            targetAmount: Number(g.targetAmount || 0),
            currentAmount: Number(g.currentAmount || 0),
            deadline: String(g.targetDate).slice(0, 10),
            category: String(g.category || 'travel') as SavingsGoal['category'],
            monthlyContribution: Number(g.monthlyContribution || 0),
            featured: Boolean(g.featured),
            status: String(g.status || 'ACTIVE').toLowerCase() as SavingsGoal['status'],
          }))
        );
      }
      const loadedAssets: AssetLiabilityItem[] = Array.isArray(d.assets)
        ? (d.assets as Record<string, unknown>[]).map((a) => ({
            id: String(a.id),
            name: String(a.name),
            kind: 'asset',
            subCategory: String(a.assetType || 'OTHER'),
            value: Number(a.currentValue || 0),
            valuationDate: String(a.valuationDate || '').slice(0, 10),
            notes: a.notes ? String(a.notes) : undefined,
            changePercent: 0,
            liquidity: String(a.liquidity || 'Medium') as 'High' | 'Medium' | 'Low',
          }))
        : [];
      const loadedLiabilities: AssetLiabilityItem[] = Array.isArray(d.liabilities)
        ? (d.liabilities as Record<string, unknown>[]).map((l) => ({
            id: String(l.id),
            name: String(l.name),
            kind: 'liability',
            subCategory: String(l.liabilityType || 'LOAN'),
            value: Number(l.outstandingBalance || 0),
            principalAmount: Number(l.principalAmount || 0),
            interestRate: l.interestRate !== null ? Number(l.interestRate) : undefined,
            lenderName: l.lenderName ? String(l.lenderName) : undefined,
            dueDate: l.dueDate ? String(l.dueDate).slice(0, 10) : undefined,
            notes: l.notes ? String(l.notes) : undefined,
            changePercent: 0,
            liquidity: 'Low',
          }))
        : [];
      setAssetsLiabilities([...loadedAssets, ...loadedLiabilities]);

      if (Array.isArray(d.bills)) {
        setBills(
          (d.bills as Record<string, unknown>[]).map((b) => {
            const dueDate = String(b.dueDate).slice(0, 10);
            const rawStatus = String(b.computedStatus || b.status || 'UPCOMING').toLowerCase();
            const status: BillReminder['status'] =
              rawStatus === 'paid'
                ? 'paid'
                : rawStatus === 'overdue'
                  ? 'overdue'
                  : rawStatus === 'due_soon'
                    ? 'due_soon'
                    : 'upcoming';
            const meta = computeBillDueMeta(dueDate, status);
            return {
              id: String(b.id),
              title: String(b.title),
              provider: String(b.providerName),
              category: 'Other',
              amount: Number(b.amount || 0),
              dueDate,
              dueLabel: meta.dueLabel,
              status: meta.status,
              recurrence: String(b.recurrence || 'MONTHLY').toLowerCase() as BillReminder['recurrence'],
              autopay: Boolean(b.autopay),
              paidAt: b.paidAt ? String(b.paidAt) : undefined,
              notes: b.notes ? String(b.notes) : undefined,
            };
          })
        );
      }
      setPersonalSyncError(null);
    },
    [fetchAllPersonalTransactions]
  );

  const loadBusinessWorkspacesFromApi = useCallback(async (): Promise<BusinessWorkspaceData[]> => {
    const epoch = ++businessSyncEpochRef.current;
    const bizRes = await financeApiClient.listBusinesses();
    const rawBusinesses = Array.isArray(bizRes.data)
      ? (bizRes.data as Record<string, unknown>[]).filter(
          (b) => !b.workspaceArchivedAt && b.workspaceIsActive !== false && !b.archivedAt
        )
      : [];

    const hydrated = await Promise.all(
      rawBusinesses.map(async (b): Promise<BusinessWorkspaceData> => {
        const wsId = String(b.workspaceId || b.id);
        const [
          accRes,
          catRes,
          txRows,
          custRes,
          vendRes,
          prodRes,
          invRes,
          payRes,
          billRes,
          budgetRes,
          memberRes,
          inviteRes,
        ] = await Promise.all([
          financeApiClient.listAccounts(true, wsId),
          financeApiClient.listCategories(undefined, wsId),
          fetchAllWorkspaceTransactions(wsId),
          financeApiClient.listCustomers(wsId),
          financeApiClient.listVendors(wsId),
          financeApiClient.listProducts(wsId),
          financeApiClient.listInvoices(wsId),
          financeApiClient.listPayments(wsId),
          financeApiClient.listBills(wsId),
          financeApiClient.listBudgets(wsId),
          financeApiClient.listWorkspaceMembers(wsId).catch(() => ({ data: [] })),
          financeApiClient.listWorkspaceInvitations(wsId).catch(() => ({ data: [] })),
        ]);

        const rawCats = Array.isArray(catRes.data) ? (catRes.data as Record<string, unknown>[]) : [];
        const catMap: Record<string, string> = {};
        const incomeCats: string[] = [];
        const expenseCats: string[] = [];
        for (const c of rawCats) {
          const catName = String(c.name || '').trim();
          if (!catName) continue;
          const catKind = String(c.kind || 'EXPENSE').toUpperCase();
          catMap[`${catKind}:${catName.toLowerCase()}`] = String(c.id);
          if (catKind === 'INCOME') {
            if (!incomeCats.includes(catName)) incomeCats.push(catName);
          } else if (catKind === 'EXPENSE') {
            if (!expenseCats.includes(catName)) expenseCats.push(catName);
          }
        }
        businessCategoryIdsRef.current[wsId] = catMap;

        const mappedAccounts = (Array.isArray(accRes.data) ? (accRes.data as Record<string, unknown>[]) : []).map(
          (a) => mapApiBusinessAccount(a, wsId)
        );
        const mappedTxs = txRows
          .filter((t) => String(t.status || 'CLEARED').toUpperCase() !== 'VOID')
          .map((t) => mapApiBusinessTransaction(t, wsId));
        const mappedCustomers = (
          Array.isArray(custRes.data) ? (custRes.data as Record<string, unknown>[]) : []
        ).map((c) => mapApiBusinessParty(c, 'customer', wsId));
        const mappedVendors = (
          Array.isArray(vendRes.data) ? (vendRes.data as Record<string, unknown>[]) : []
        ).map((v) => mapApiBusinessParty(v, 'vendor', wsId));
        const mappedProducts = (
          Array.isArray(prodRes.data) ? (prodRes.data as Record<string, unknown>[]) : []
        ).map((p) => mapApiBusinessProduct(p, wsId));
        const mappedInvoices = (
          Array.isArray(invRes.data) ? (invRes.data as Record<string, unknown>[]) : []
        ).map((inv) => mapApiCompanyInvoice(inv, wsId));
        const mappedPayments = (
          Array.isArray(payRes.data) ? (payRes.data as Record<string, unknown>[]) : []
        ).map((p) => mapApiBusinessPayment(p, wsId));
        const mappedBills = (
          Array.isArray(billRes.data) ? (billRes.data as Record<string, unknown>[]) : []
        ).map((bl) => mapApiBusinessBill(bl, wsId));
        const mappedBudgets = (
          Array.isArray(budgetRes.data) ? (budgetRes.data as Record<string, unknown>[]) : []
        ).map((bd) => mapApiBusinessBudget(bd, wsId));

        const mappedTeam = (Array.isArray(memberRes.data) ? memberRes.data : []).map((m) => ({
          id: String(m.id),
          companyId: wsId,
          name: String(m.user?.profile?.fullName || m.user?.email || 'Member'),
          email: String(m.user?.email || ''),
          role: mapApiMemberRole(m.role),
          status: (String(m.status || 'ACTIVE').toUpperCase() === 'ACTIVE' ? 'Active' : 'Invited') as
            | 'Active'
            | 'Invited',
          lastActive: m.joinedAt ? String(m.joinedAt).slice(0, 10) : 'Active',
        }));

        const mappedInvitations = (Array.isArray(inviteRes.data) ? inviteRes.data : [])
          .filter((i) => String(i.status || 'PENDING').toUpperCase() !== 'EXPIRED')
          .map((i) => ({
            id: String(i.id),
            companyId: wsId,
            email: String(i.email),
            role: (mapApiMemberRole(i.role) === 'Admin'
              ? 'Admin'
              : mapApiMemberRole(i.role) === 'Accountant'
                ? 'Accountant'
                : 'Employee') as 'Admin' | 'Accountant' | 'Employee',
            status: (String(i.status) === 'ACCEPTED'
              ? 'Accepted'
              : String(i.status) === 'REVOKED'
                ? 'Revoked'
                : 'Pending') as 'Pending' | 'Accepted' | 'Revoked',
            token: String(i.token || ''),
            sentAt: String(i.createdAt || '').slice(0, 10),
            expiresAt: String(i.expiresAt || '').slice(0, 10),
          }));

        const companyName = String(
          b.displayName || b.workspaceName || b.legalName || 'Business Workspace'
        );

        return {
          id: wsId,
          name: companyName,
          legalName: String(b.legalName || companyName),
          businessType: String(b.businessType || 'Private Limited') as BusinessEntityType,
          tagline: `${String(b.industry || 'Business')} Workspace`,
          industry: String(b.industry || 'General Services'),
          gstin: String(b.taxId || ''),
          address: String(b.addressLine1 || ''),
          city: String(b.city || ''),
          country: String(b.country || 'India'),
          contactEmail: String(b.contactEmail || ''),
          contactPhone: String(b.contactPhone || ''),
          website: b.website ? String(b.website) : undefined,
          currency: normalizeBusinessCurrency(b.baseCurrency),
          fiscalYearStartMonth: Number(b.fiscalYearStartMonth || 4),
          createdAt: String(b.createdAt || new Date().toISOString()).slice(0, 10),
          archived: Boolean(b.archivedAt || b.workspaceArchivedAt),
          customIncomeCategories:
            incomeCats.length > 0 ? incomeCats : ['Client Revenue', 'Subscription Revenue', 'Consulting'],
          customExpenseCategories:
            expenseCats.length > 0
              ? expenseCats
              : ['Salaries', 'Marketing', 'Utilities', 'Purchases', 'Others'],
          accounts: mappedAccounts,
          transactions: mappedTxs,
          invoices: mappedInvoices,
          payments: mappedPayments,
          bills: mappedBills,
          goals: [],
          products: mappedProducts,
          team: mappedTeam,
          invitations: mappedInvitations,
          parties: [...mappedCustomers, ...mappedVendors],
          budgets: mappedBudgets,
          aiMessages: [
            {
              id: `${wsId}-ai-welcome`,
              role: 'assistant',
              timestamp: 'Now',
              content: `${companyName} business workspace synchronized. Ask me about revenue, expenses, receivables, GST, or cash flow.`,
            },
          ],
        };
      })
    );

    if (epoch !== businessSyncEpochRef.current) return hydrated;

    setBusinesses(hydrated);
    setBusinessSyncError(null);
    setActiveBusinessId((prev) => {
      if (prev && hydrated.some((h) => h.id === prev && !h.archived)) return prev;
      try {
        const storedPref =
          typeof window !== 'undefined'
            ? window.sessionStorage.getItem('fintrack_last_workspace_pref')
            : null;
        if (storedPref && hydrated.some((h) => h.id === storedPref && !h.archived)) {
          return storedPref;
        }
      } catch {
        // ignore storage restrictions
      }
      return hydrated[0]?.id ?? '';
    });

    return hydrated;
  }, [fetchAllWorkspaceTransactions]);

  const refreshPersonalWorkspace = useCallback(async () => {
    if (personalDataSource !== 'mysql' || !personalWorkspaceId) return;
    setPersonalLoading(true);
    try {
      await loadPersonalWorkspaceFromApi(personalWorkspaceId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to synchronize personal workspace.';
      setPersonalSyncError(msg);
      toast.error(msg);
    } finally {
      setPersonalLoading(false);
    }
  }, [loadPersonalWorkspaceFromApi, personalDataSource, personalWorkspaceId]);

  const retryPersonalSync = useCallback(async () => {
    await refreshPersonalWorkspace();
  }, [refreshPersonalWorkspace]);

  const retryBusinessSync = useCallback(async () => {
    if (personalDataSource !== 'mysql' || !isAuthenticated) return;
    setBusinessLoading(true);
    try {
      await loadBusinessWorkspacesFromApi();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to synchronize business workspaces.';
      setBusinessSyncError(msg);
      toast.error(msg);
    } finally {
      setBusinessLoading(false);
    }
  }, [isAuthenticated, loadBusinessWorkspacesFromApi, personalDataSource]);

  // Probe live backend health & hydrate authenticated Personal + Business workspaces
  useEffect(() => {
    let cancelled = false;
    async function hydrateFromApiIfConnected() {
      setAuthChecking(true);
      setPersonalLoading(true);
      try {
        const health = await financeApiClient.checkHealth();
        if (cancelled) return;
        if (!health.data?.database?.connected) {
          setPersonalDataSource('local-workspace');
          const demoEmail = DEMO_DATA_METADATA.user.email;
          const loaded = loadPersonalLedger(demoEmail);
          const localBiz = loadBusinessWorkspaces(demoEmail);
          setUser(DEMO_DATA_METADATA.user);
          setEmailVerified(true);
          setIsAuthenticated(true);
          setAccounts(loaded.accounts);
          setPersonalCategories(loaded.categories);
          setTransactions(loaded.transactions);
          setRawBudgets(loaded.budgets);
          setGoals(loaded.goals);
          setAssetsLiabilities(loaded.assetsLiabilities);
          setBills(loaded.bills);
          setBusinesses(localBiz);
          setActiveBusinessId(localBiz[0]?.id ?? '');
          return;
        }

        setPersonalDataSource('mysql');
        try {
          const meRes = await financeApiClient.request<{
            id?: string;
            email?: string;
            emailVerifiedAt?: string | null;
            profile?: { fullName?: string } | null;
            user?: {
              id: string;
              email: string;
              emailVerifiedAt: string | null;
              profile?: { fullName?: string } | null;
            };
            workspaces: { id: string; name: string; type: 'PERSONAL' | 'BUSINESS' }[];
          }>('/auth/me');
          if (cancelled || !meRes.data) return;

          const authUser = meRes.data.user ?? meRes.data;
          const resolvedEmail = authUser.email || '';
          const resolvedName = authUser.profile?.fullName?.trim() || resolvedEmail || 'FinTrack User';
          setUser({
            name: resolvedName,
            email: resolvedEmail,
            plan: 'Authenticated Workspace',
            initials: buildUserInitials(resolvedName),
          });
          setEmailVerified(Boolean(authUser.emailVerifiedAt));
          setIsAuthenticated(true);

          const personalWs = Array.isArray(meRes.data.workspaces)
            ? meRes.data.workspaces.find((w) => w.type === 'PERSONAL')
            : undefined;
          if (personalWs) {
            setPersonalWorkspaceId(personalWs.id);
            financeApiClient.setActiveWorkspaceId(personalWs.id);
            await loadPersonalWorkspaceFromApi(personalWs.id);
          }
          if (cancelled) return;
          setBusinessLoading(true);
          try {
            await loadBusinessWorkspacesFromApi();
          } catch (bizErr) {
            if (!cancelled) {
              setBusinessSyncError(
                bizErr instanceof Error ? bizErr.message : 'Failed to synchronize business workspaces.'
              );
            }
          } finally {
            if (!cancelled) setBusinessLoading(false);
          }
        } catch (authErr) {
          if (cancelled) return;
          const status =
            typeof authErr === 'object' && authErr !== null && 'status' in authErr
              ? Number((authErr as { status?: unknown }).status)
              : 0;
          if (status === 401 || status === 403) {
            setPersonalDataSource('mysql');
            setPersonalWorkspaceId(null);
            financeApiClient.setActiveWorkspaceId(null);
            setIsAuthenticated(false);
            setUser(DEFAULT_USER_PROFILE);
            setAccounts([]);
            setTransactions([]);
            setRawBudgets([]);
            setGoals([]);
            setAssetsLiabilities([]);
            setBills([]);
            setBusinesses([]);
            setActiveBusinessId('');
            setNotifications([]);
            const currentPath = resolveInitialRoute();
            const isAuthPath =
              currentPath === '/login' ||
              currentPath === '/register' ||
              currentPath === '/forgot-password' ||
              currentPath === '/reset-password' ||
              currentPath === '/verify-email';
            if (!isAuthPath) {
              setRoute('/login');
              if (typeof window !== 'undefined') {
                window.history.replaceState({}, '', '/login');
              }
            }
            return;
          }
          const msg =
            authErr instanceof Error
              ? `Failed to synchronize your account from the database: ${authErr.message}`
              : 'Failed to synchronize your account from the database.';
          setPersonalSyncError(msg);
          toast.error(msg);
        }
      } catch {
        // Backend health endpoint unreachable (offline/static preview) — fall back to local preview mode
        if (!cancelled) {
          setPersonalDataSource('local-workspace');
          const demoEmail = DEMO_DATA_METADATA.user.email;
          const loaded = loadPersonalLedger(demoEmail);
          const localBiz = loadBusinessWorkspaces(demoEmail);
          setUser(DEMO_DATA_METADATA.user);
          setEmailVerified(true);
          setIsAuthenticated(true);
          setAccounts(loaded.accounts);
          setPersonalCategories(loaded.categories);
          setTransactions(loaded.transactions);
          setRawBudgets(loaded.budgets);
          setGoals(loaded.goals);
          setAssetsLiabilities(loaded.assetsLiabilities);
          setBills(loaded.bills);
          setBusinesses(localBiz);
          setActiveBusinessId(localBiz[0]?.id ?? '');
        }
      } finally {
        if (!cancelled) {
          setPersonalLoading(false);
          setAuthChecking(false);
        }
      }
    }
    void hydrateFromApiIfConnected();
    return () => {
      cancelled = true;
    };
  }, [loadBusinessWorkspacesFromApi, loadPersonalWorkspaceFromApi]);

  const activeBusinesses = useMemo(
    () => businesses.filter((b) => !b.archived),
    [businesses]
  );

  const archivedBusinesses = useMemo(
    () => businesses.filter((b) => b.archived),
    [businesses]
  );

  const hasBusinessWorkspaces = activeBusinesses.length > 0;

  const activeBusiness = useMemo(
    () =>
      activeBusinesses.find((b) => b.id === activeBusinessId) ??
      activeBusinesses[0] ??
      businesses[0] ??
      EMPTY_BUSINESS_PLACEHOLDER,
    [activeBusinesses, activeBusinessId, businesses]
  );

  // Sync dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Browser back/forward routing sync
  useEffect(() => {
    const onPopState = () => {
      const next = resolveInitialRoute();
      setRoute(next);
      if (next.startsWith('/business')) {
        setActiveWorkspaceType('business');
      } else if (next === '/dashboard' || next === '/personal') {
        setActiveWorkspaceType('personal');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    if (typeof window !== 'undefined' && window.location.pathname !== next) {
      window.history.pushState({}, '', next);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const switchToPersonal = useCallback(() => {
    setActiveWorkspaceType('personal');
    setGlobalSearch('');
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem('fintrack_last_workspace_pref', 'personal');
      } catch {
        // ignore storage restrictions
      }
    }
    navigate('/dashboard');
    toast.info('Switched to Personal Finance');
  }, [navigate]);

  const switchToBusiness = useCallback(
    (businessId: string) => {
      const found = activeBusinesses.find((b) => b.id === businessId);
      if (!found) {
        toast.error('Requested business workspace is unavailable or archived.');
        return;
      }
      setActiveBusinessId(found.id);
      setActiveWorkspaceType('business');
      setGlobalSearch('');
      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.setItem('fintrack_last_workspace_pref', found.id);
        } catch {
          // ignore storage restrictions
        }
      }
      navigate('/business');
      toast.info(`Switched to ${found.name} (Business Workspace)`);
    },
    [activeBusinesses, navigate]
  );

  const setWorkspace = useCallback(
    (ws: WorkspaceId) => {
      if (ws === 'business') {
        switchToBusiness(activeBusinessId);
      } else {
        switchToPersonal();
      }
    },
    [activeBusinessId, switchToBusiness, switchToPersonal]
  );

  const createBusinessWorkspace = useCallback(
    async (input: CreateBusinessWorkspaceInput): Promise<boolean> => {
      if (personalDataSource === 'mysql') {
        try {
          await financeApiClient.createBusiness({
            legalName: input.name.trim(),
            displayName: input.name.trim(),
            businessType: input.businessType ?? 'Private Limited',
            industry: input.industry.trim() || 'Technology & Services',
            taxId: input.gstin?.trim() || undefined,
            contactEmail: input.contactEmail?.trim() || undefined,
            contactPhone: input.contactPhone?.trim() || undefined,
            baseCurrency: input.currency ?? 'INR',
            fiscalYearStartMonth: input.fiscalYearStartMonth ?? 4,
            openingCashBalance: roundBizMoney(Math.max(0, input.openingBalance ?? 0)),
            addressLine1: input.address?.trim() || undefined,
            city: input.city?.trim() || undefined,
            country: input.country?.trim() || undefined,
          });
          const refreshed = await loadBusinessWorkspacesFromApi();
          const newest =
            refreshed.find(
              (b) => b.name.toLowerCase() === input.name.trim().toLowerCase()
            ) ?? refreshed[refreshed.length - 1];
          if (newest) {
            setActiveBusinessId(newest.id);
          }
          setActiveWorkspaceType('business');
          setGlobalSearch('');
          navigate('/business');
          toast.success(`Created "${input.name.trim()}" Business Workspace`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to create business workspace');
          return false;
        }
      }

      const created = createStarterBusinessWorkspace(input);
      setBusinesses((prev) => [...prev, created]);
      setActiveBusinessId(created.id);
      setActiveWorkspaceType('business');
      setGlobalSearch('');
      navigate('/business');
      toast.success(`Created "${created.name}" Business Workspace`);
      return true;
    },
    [loadBusinessWorkspacesFromApi, navigate, personalDataSource]
  );

  const archiveBusinessWorkspace = useCallback(
    async (businessId: string): Promise<boolean> => {
      const target = businesses.find((b) => b.id === businessId);
      if (!target) return false;
      if (personalDataSource === 'mysql' && isNumericDbId(businessId)) {
        try {
          await financeApiClient.archiveBusiness(businessId);
          setBusinesses((prev) =>
            prev.map((b) => (b.id === businessId ? { ...b, archived: true } : b))
          );
          setActiveWorkspaceType('personal');
          navigate('/dashboard');
          toast.success(`Archived "${target.name}". Switched back to Personal Finance.`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to archive business workspace');
          return false;
        }
      }
      setBusinesses((prev) =>
        prev.map((b) => (b.id === businessId ? { ...b, archived: true } : b))
      );
      setActiveWorkspaceType('personal');
      navigate('/dashboard');
      toast.success(`Archived "${target.name}". Switched back to Personal Finance.`);
      return true;
    },
    [businesses, navigate, personalDataSource]
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const markEmailVerified = useCallback(() => {
    setEmailVerified(true);
    toast.success('Email address verified');
  }, []);

  const completeAuthenticatedSignIn = useCallback(
    async (fallbackName?: string, fallbackEmail?: string) => {
      setPersonalLoading(true);
      try {
        const meRes = await financeApiClient.request<{
          id?: string;
          email?: string;
          emailVerifiedAt?: string | null;
          profile?: { fullName?: string } | null;
          user?: {
            id: string;
            email: string;
            emailVerifiedAt: string | null;
            profile?: { fullName?: string } | null;
          };
          workspaces: { id: string; name: string; type: 'PERSONAL' | 'BUSINESS' }[];
        }>('/auth/me');

        if (!meRes.data) {
          throw new Error('Could not verify authenticated user session.');
        }

        const authUser = meRes.data.user ?? meRes.data;
        const resolvedEmail = authUser.email || fallbackEmail?.trim() || user.email;
        const resolvedName =
          authUser.profile?.fullName?.trim() ||
          fallbackName?.trim() ||
          resolvedEmail;

        setUser({
          name: resolvedName,
          email: resolvedEmail,
          plan: 'Authenticated Workspace',
          initials: buildUserInitials(resolvedName),
        });
        setEmailVerified(Boolean(authUser.emailVerifiedAt));
        setIsAuthenticated(true);

        const personalWs = Array.isArray(meRes.data.workspaces)
          ? meRes.data.workspaces.find((w) => w.type === 'PERSONAL')
          : undefined;
        if (!personalWs) {
          throw new Error('No Personal Finance workspace was found for this account.');
        }

        setPersonalWorkspaceId(personalWs.id);
        financeApiClient.setActiveWorkspaceId(personalWs.id);
        setPersonalDataSource('mysql');

        await Promise.all([
          loadPersonalWorkspaceFromApi(personalWs.id),
          loadBusinessWorkspacesFromApi().catch((bizErr) => {
            setBusinessSyncError(
              bizErr instanceof Error ? bizErr.message : 'Failed to synchronize business workspaces.'
            );
            return [];
          }),
        ]);

        // DEFAULT WORKSPACE RULE: Fresh login always opens Personal Finance Dashboard
        setActiveWorkspaceType('personal');
        toast.success('Signed in — Personal Finance workspace synchronized');
        navigate('/dashboard');
      } finally {
        setPersonalLoading(false);
        setAuthChecking(false);
      }
    },
    [loadBusinessWorkspacesFromApi, loadPersonalWorkspaceFromApi, navigate, user.email]
  );

  const signInDemo = useCallback(
    (name?: string, email?: string) => {
      setIsAuthenticated(true);
      setAuthChecking(false);
      setPersonalDataSource('local-workspace');
      setPersonalWorkspaceId(null);
      financeApiClient.setActiveWorkspaceId(null);
      const nextEmail = email?.trim() || DEMO_DATA_METADATA.user.email;
      const nextName = name?.trim() || DEMO_DATA_METADATA.user.name;
      setUser({
        ...DEMO_DATA_METADATA.user,
        name: nextName,
        email: nextEmail,
        initials: buildUserInitials(nextName),
      });
      const loaded = loadPersonalLedger(nextEmail);
      const localBiz = loadBusinessWorkspaces(nextEmail);
      setAccounts(loaded.accounts);
      setPersonalCategories(loaded.categories);
      setTransactions(loaded.transactions);
      setRawBudgets(loaded.budgets);
      setGoals(loaded.goals);
      setAssetsLiabilities(loaded.assetsLiabilities);
      setBills(loaded.bills);
      setBusinesses(localBiz);
      setActiveBusinessId(localBiz[0]?.id ?? '');
      // DEFAULT WORKSPACE RULE: Fresh login always opens Personal Finance Dashboard
      setActiveWorkspaceType('personal');
      toast.success('Signed in — Personal Finance workspace opened by default');
      navigate('/dashboard');
    },
    [navigate]
  );

  const signOutDemo = useCallback(() => {
    personalSyncEpochRef.current += 1;
    businessSyncEpochRef.current += 1;
    businessCategoryIdsRef.current = {};
    void financeApiClient.logout().catch(() => undefined);
    setIsAuthenticated(false);
    setEmailVerified(false);
    setUser(DEFAULT_USER_PROFILE);
    setPersonalWorkspaceId(null);
    financeApiClient.setActiveWorkspaceId(null);
    setPersonalSyncError(null);
    setBusinessSyncError(null);
    setAccounts([]);
    setTransactions([]);
    setRawBudgets([]);
    setGoals([]);
    setAssetsLiabilities([]);
    setBills([]);
    setInvoices([]);
    setNotifications([]);
    setPersonalCategories(DEFAULT_PERSONAL_CATEGORIES);
    setBusinesses([]);
    setActiveBusinessId('');
    setAiMessages([
      {
        id: 'ai-welcome',
        role: 'assistant',
        timestamp: 'Now',
        content:
          'Welcome to your Personal Finance Assistant! Add accounts, transactions, budgets, or savings goals and ask me to analyze your real cash flow and net worth.',
      },
    ]);
    setActiveWorkspaceType('personal');
    setGlobalSearch('');
    toast.info('Signed out of FinTrack');
    navigate('/login');
  }, [navigate]);

  const revokeSessionById = useCallback(
    (sessionId: string) => {
      const target = sessions.find((s) => s.id === sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (target?.isCurrent) {
        signOutDemo();
        return;
      }
      toast.success('Session revoked immediately');
    },
    [sessions, signOutDemo]
  );

  const revokeOtherSessions = useCallback(() => {
    setSessions((prev) => prev.filter((s) => s.isCurrent));
    toast.success('Signed out of all other devices');
  }, []);

  // Dynamically computed budgets (always synced live with active non-transfer personal expenses!)
  const budgets: BudgetItem[] = useMemo(() => {
    return rawBudgets.map((b) => {
      const prevMonth = getPreviousMonthKey(b.month);
      const spent = roundMoney(
        transactions
          .filter(
            (t) =>
              t.workspace === 'personal' &&
              t.type === 'expense' &&
              t.status !== 'archived' &&
              !t.isInternalTransfer &&
              t.category.toLowerCase() === b.category.toLowerCase() &&
              t.date.startsWith(b.month)
          )
          .reduce((s, t) => s + t.amount, 0)
      );
      const previousMonthSpent = roundMoney(
        transactions
          .filter(
            (t) =>
              t.workspace === 'personal' &&
              t.type === 'expense' &&
              t.status !== 'archived' &&
              !t.isInternalTransfer &&
              t.category.toLowerCase() === b.category.toLowerCase() &&
              t.date.startsWith(prevMonth)
          )
          .reduce((s, t) => s + t.amount, 0)
      );
      return {
        ...b,
        spent,
        previousMonthSpent,
      };
    });
  }, [rawBudgets, transactions]);

  // Live Personal Derived Selectors
  const netWorth = useMemo(
    () => computeNetWorthSummary(accounts, assetsLiabilities),
    [accounts, assetsLiabilities]
  );

  const { totalExpenses: totalPersonalExpenses, slices: spendingSlices } = useMemo(
    () => computeSpendingBreakdown(transactions, personalCategories),
    [transactions, personalCategories]
  );

  const totalPersonalIncome = useMemo(
    () =>
      roundMoney(
        transactions
          .filter(
            (t) =>
              t.workspace === 'personal' &&
              t.type === 'income' &&
              t.status !== 'archived' &&
              !t.isInternalTransfer
          )
          .reduce((sum, t) => sum + t.amount, 0)
      ),
    [transactions]
  );

  const enrichedBills: BillReminder[] = useMemo(() => {
    return bills.map((b) => {
      const meta = computeBillDueMeta(b.dueDate, b.status);
      return { ...b, status: meta.status, dueLabel: meta.dueLabel };
    });
  }, [bills]);

  const financialHealth = useMemo(
    () =>
      computeFinancialHealth({
        netWorth,
        transactions,
        budgets,
        bills: enrichedBills,
      }),
    [netWorth, transactions, budgets, enrichedBills]
  );

  // Business derived selectors (strictly from activeBusiness — zero personal records)
  const businessKpis = useMemo(
    () => computeBusinessKpis(activeBusiness, businessDateFilter),
    [activeBusiness, businessDateFilter]
  );

  const { totalExpenses: businessTotalExpenses, slices: businessExpenseSlices } = useMemo(
    () => computeBusinessExpenseBreakdown(activeBusiness, businessDateFilter),
    [activeBusiness, businessDateFilter]
  );

  const businessHealth = useMemo(
    () => computeBusinessHealth(activeBusiness, businessKpis),
    [activeBusiness, businessKpis]
  );

  const businessCashFlow = useMemo(
    () => computeBusinessCashFlow(activeBusiness, businessDateFilter),
    [activeBusiness, businessDateFilter]
  );

  const businessBudgetsLive = useMemo(
    () => computeBusinessBudgetsLive(activeBusiness, businessDateFilter),
    [activeBusiness, businessDateFilter]
  );

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const workspace: WorkspaceId = activeWorkspaceType === 'business' ? 'business' : 'personal';
  const workspaceLabel =
    activeWorkspaceType === 'business' ? activeBusiness.name : 'Personal Finance';

  // Helper to update only activeBusiness cleanly
  const updateActiveBusiness = useCallback(
    (updater: (company: BusinessWorkspaceData) => BusinessWorkspaceData) => {
      setBusinesses((prev) =>
        prev.map((c) => (c.id === activeBusinessId ? updater(c) : c))
      );
    },
    [activeBusinessId]
  );

  // =========================================================================
  // MODULE 1: PERSONAL ACCOUNTS
  // =========================================================================

  const addAccount = useCallback(
    async (input: CreatePersonalAccountInput): Promise<FinancialAccount | null> => {
      const cleanName = input.name.trim();
      const cleanInstitution = input.institution.trim();
      const cleanMasked =
        input.maskedNumber?.trim() || (input.accountType === 'cash' ? 'Cash Wallet' : '••••');
      const cleanBalance = roundMoney(input.openingBalance);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        const apiTypeMap: Record<CreatePersonalAccountInput['accountType'], string> = {
          checking: 'CHECKING',
          savings: 'SAVINGS',
          cash: 'CASH',
          credit: 'CREDIT_CARD',
          investment: 'INVESTMENT',
        };
        try {
          const res = await financeApiClient.createAccount(
            {
              name: cleanName,
              institution: cleanInstitution,
              accountType: apiTypeMap[input.accountType],
              maskedNumber: cleanMasked,
              openingBalance: cleanBalance,
              currencyCode: 'INR',
            },
            personalWorkspaceId
          );
          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Account creation did not return a database record.');
          }
          const persisted = mapApiAccount(res.data as Record<string, unknown>);
          setAccounts((prev) => [...prev, persisted]);
          toast.success(`Added account "${persisted.name}" (${formatINR(persisted.balance)})`);
          return persisted;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to save account');
          return null;
        }
      }

      const created: FinancialAccount = {
        id: `pacc-${Date.now()}`,
        name: cleanName,
        institution: cleanInstitution,
        accountType: input.accountType,
        maskedNumber: cleanMasked,
        openingBalance: cleanBalance,
        balance: cleanBalance,
        changePercent: 0,
        workspace: 'personal',
        currency: 'INR',
        archived: false,
      };
      setAccounts((prev) => [...prev, created]);
      toast.success(`Added account "${created.name}" (${formatINR(created.balance)})`);
      return created;
    },
    [personalDataSource, personalWorkspaceId]
  );

  const editAccount = useCallback(
    async (
      accountId: string,
      patch: {
        name: string;
        institution: string;
        accountType: FinancialAccount['accountType'];
        maskedNumber?: string;
      }
    ): Promise<boolean> => {
      const nextName = patch.name.trim();
      const nextInstitution = patch.institution.trim();
      const nextMasked = patch.maskedNumber?.trim();

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(accountId)) {
          toast.error('This account has not finished synchronizing. Please refresh and try again.');
          return false;
        }
        const apiTypeMap: Record<FinancialAccount['accountType'], string> = {
          checking: 'CHECKING',
          savings: 'SAVINGS',
          cash: 'CASH',
          credit: 'CREDIT_CARD',
          investment: 'INVESTMENT',
          business: 'BUSINESS_CURRENT',
        };
        try {
          const res = await financeApiClient.updateAccount(
            accountId,
            {
              name: nextName,
              institution: nextInstitution,
              accountType: apiTypeMap[patch.accountType],
              maskedNumber: nextMasked,
            },
            personalWorkspaceId
          );
          const updated =
            res.data && typeof res.data === 'object'
              ? mapApiAccount(res.data as Record<string, unknown>)
              : null;
          const oldName = accounts.find((a) => a.id === accountId)?.name ?? '';
          setAccounts((prev) =>
            prev.map((acc) =>
              acc.id === accountId
                ? updated ?? {
                    ...acc,
                    name: nextName,
                    institution: nextInstitution,
                    accountType: patch.accountType,
                    maskedNumber: nextMasked || acc.maskedNumber,
                  }
                : acc
            )
          );
          if (oldName && oldName !== nextName) {
            setTransactions((prev) =>
              prev.map((tx) =>
                tx.accountId === accountId || tx.accountName === oldName
                  ? { ...tx, accountName: nextName }
                  : tx
              )
            );
          }
          toast.success(`Updated account "${nextName}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update account');
          return false;
        }
      }

      let oldName = '';
      setAccounts((prev) =>
        prev.map((acc) => {
          if (acc.id !== accountId) return acc;
          oldName = acc.name;
          return {
            ...acc,
            name: nextName,
            institution: nextInstitution,
            accountType: patch.accountType,
            maskedNumber: nextMasked || acc.maskedNumber,
          };
        })
      );

      if (oldName && oldName !== nextName) {
        setTransactions((prev) =>
          prev.map((tx) =>
            tx.accountId === accountId || tx.accountName === oldName
              ? { ...tx, accountName: nextName }
              : tx
          )
        );
      }

      toast.success(`Updated account "${nextName}"`);
      return true;
    },
    [accounts, personalDataSource, personalWorkspaceId]
  );

  const archiveAccount = useCallback(
    async (accountId: string): Promise<boolean> => {
      const target = accounts.find((a) => a.id === accountId);
      if (!target) return false;

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(accountId)) {
          toast.error('Cannot archive an unsynchronized account. Please refresh and try again.');
          return false;
        }
        try {
          await financeApiClient.archiveAccount(accountId, personalWorkspaceId);
          setAccounts((prev) =>
            prev.map((a) => (a.id === accountId ? { ...a, archived: true } : a))
          );
          toast.success(`Archived account "${target.name}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to archive account');
          return false;
        }
      }

      setAccounts((prev) =>
        prev.map((a) => (a.id === accountId ? { ...a, archived: true } : a))
      );
      toast.success(`Archived account "${target.name}"`);
      return true;
    },
    [accounts, personalDataSource, personalWorkspaceId]
  );

  const restoreAccount = useCallback(
    async (accountId: string): Promise<boolean> => {
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(accountId)) {
          toast.error('Cannot restore an unsynchronized account. Please refresh and try again.');
          return false;
        }
        try {
          await financeApiClient.updateAccount(accountId, { isActive: true }, personalWorkspaceId);
          setAccounts((prev) =>
            prev.map((a) => (a.id === accountId ? { ...a, archived: false } : a))
          );
          toast.success('Account restored to active accounts');
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to restore account');
          return false;
        }
      }

      setAccounts((prev) =>
        prev.map((a) => (a.id === accountId ? { ...a, archived: false } : a))
      );
      toast.success('Account restored to active accounts');
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  // =========================================================================
  // MODULE 2 & 3: CATEGORIES + INCOME & EXPENSES + TRANSACTION MANAGEMENT
  // =========================================================================

  const addCategory = useCallback(
    async (input: CreatePersonalCategoryInput): Promise<PersonalCategory | null> => {
      const cleanName = input.name.trim();
      const duplicate = personalCategories.some(
        (c) => c.name.toLowerCase() === cleanName.toLowerCase() && c.kind === input.kind
      );
      if (duplicate) {
        toast.error(`Category "${cleanName}" already exists for ${input.kind}.`);
        return null;
      }

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        try {
          const res = await financeApiClient.createCategory(
            {
              name: cleanName,
              kind: input.kind === 'income' ? 'INCOME' : 'EXPENSE',
              colorHex: input.colorHex,
            },
            personalWorkspaceId
          );
          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Category creation did not return a database record.');
          }
          const persisted = mapApiCategory(res.data as Record<string, unknown>);
          setPersonalCategories((prev) => [...prev, persisted]);
          toast.success(`Added ${input.kind} category "${persisted.name}"`);
          return persisted;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to create category');
          return null;
        }
      }

      const created: PersonalCategory = {
        id: `cat-${Date.now()}`,
        name: cleanName,
        kind: input.kind,
        colorHex: input.colorHex,
        isSystem: false,
      };
      setPersonalCategories((prev) => [...prev, created]);
      toast.success(`Added ${input.kind} category "${cleanName}"`);
      return created;
    },
    [personalCategories, personalDataSource, personalWorkspaceId]
  );

  const addTransaction = useCallback(
    async (input: CreateTransactionInput): Promise<boolean> => {
      const targetAccount =
        accounts.find((a) => a.id === input.accountId && !a.archived) ??
        accounts.find((a) => a.name === input.accountName && !a.archived);

      const cleanAmount = roundMoney(input.amount);
      const attachments: TransactionReceipt[] =
        input.receiptName && input.receiptUrl
          ? [
              {
                id: `att-${Date.now()}`,
                fileName: input.receiptName.trim(),
                mimeType: input.receiptUrl.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg',
                fileSizeBytes: 128000,
                storageUrl: input.receiptUrl.trim(),
                createdAt: new Date().toISOString(),
              },
            ]
          : [];

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!targetAccount || !isNumericDbId(targetAccount.id)) {
          toast.error(
            'Please select a valid Personal bank or cash account before saving this transaction.'
          );
          return false;
        }

        const matchedCategory = personalCategories.find(
          (c) =>
            c.name.toLowerCase() === input.category.trim().toLowerCase() &&
            c.kind === input.type &&
            isNumericDbId(c.id)
        );

        try {
          const res = await financeApiClient.createTransaction(
            {
              accountId: targetAccount.id,
              categoryId: matchedCategory?.id,
              type: input.type === 'income' ? 'INCOME' : 'EXPENSE',
              amount: cleanAmount,
              transactionDate: input.date,
              description: input.description.trim(),
              counterparty: input.merchant.trim(),
              notes: input.notes?.trim() || undefined,
              attachments: attachments.map((a) => ({
                fileName: a.fileName,
                mimeType: a.mimeType,
                fileSizeBytes: a.fileSizeBytes,
                storageUrl: a.storageUrl,
              })),
            },
            personalWorkspaceId
          );

          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Transaction creation did not return a database record.');
          }
          const rawRow = res.data as Record<string, unknown>;
          const persistedTx = mapApiTransaction(rawRow);
          setTransactions((prev) => [persistedTx, ...prev.filter((tx) => tx.id !== persistedTx.id)]);

          const serverAccount = rawRow.account as { id?: string; currentBalance?: unknown } | undefined;
          const nextBalance =
            serverAccount && serverAccount.currentBalance !== undefined
              ? Number(serverAccount.currentBalance)
              : roundMoney(
                  targetAccount.balance + (input.type === 'income' ? cleanAmount : -cleanAmount)
                );

          setAccounts((prev) =>
            prev.map((acc) =>
              acc.id === targetAccount.id ? { ...acc, balance: nextBalance } : acc
            )
          );

          toast.success(
            `${input.type === 'income' ? 'Income' : 'Expense'} saved: ${persistedTx.description} (${formatINR(cleanAmount)})`
          );
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to save transaction');
          return false;
        }
      }

      const created: Transaction = {
        id: `tx-${Date.now()}`,
        date: input.date,
        description: input.description.trim(),
        merchant: input.merchant.trim(),
        category: input.category.trim(),
        amount: cleanAmount,
        type: input.type,
        accountId: targetAccount?.id ?? input.accountId,
        accountName: targetAccount?.name ?? input.accountName,
        workspace: 'personal',
        status: 'cleared',
        isInternalTransfer: false,
        notes: input.notes?.trim() || undefined,
        attachments,
      };

      setTransactions((prev) => [created, ...prev]);

      // Keep account balance strictly consistent
      if (targetAccount) {
        const delta = input.type === 'income' ? cleanAmount : -cleanAmount;
        setAccounts((prev) =>
          prev.map((acc) =>
            acc.id === targetAccount.id
              ? { ...acc, balance: roundMoney(acc.balance + delta) }
              : acc
          )
        );
      }

      toast.success(
        `${input.type === 'income' ? 'Income' : 'Expense'} recorded: ${created.description} (${formatINR(cleanAmount)})`
      );
      return true;
    },
    [accounts, personalCategories, personalDataSource, personalWorkspaceId]
  );

  const editTransaction = useCallback(
    async (id: string, patch: EditTransactionPatch): Promise<boolean> => {
      const existing = transactions.find((t) => t.id === id);
      if (!existing) return false;
      if (existing.status === 'archived') {
        toast.error('Archived transactions cannot be edited.');
        return false;
      }

      const nextType = patch.type ?? existing.type;
      const nextAmount =
        patch.amount !== undefined ? roundMoney(patch.amount) : existing.amount;
      const nextAccountName = patch.accountName ?? existing.accountName;
      const prevAccount =
        accounts.find((a) => a.id === existing.accountId) ??
        accounts.find((a) => a.name === existing.accountName);
      const nextAccount = accounts.find((a) => a.name === nextAccountName && !a.archived) ?? prevAccount;

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(id) || !nextAccount || !isNumericDbId(nextAccount.id)) {
          toast.error('Cannot update transaction: account or transaction identifier is invalid.');
          return false;
        }
        const nextCategoryName = patch.category?.trim() ?? existing.category;
        const matchedCategory = personalCategories.find(
          (c) =>
            c.name.toLowerCase() === nextCategoryName.toLowerCase() &&
            c.kind === nextType &&
            isNumericDbId(c.id)
        );

        try {
          await financeApiClient.updateTransaction(
            id,
            {
              accountId: nextAccount.id,
              categoryId: matchedCategory?.id ?? null,
              type: nextType === 'income' ? 'INCOME' : 'EXPENSE',
              amount: nextAmount,
              transactionDate: patch.date ?? existing.date,
              description: patch.description?.trim() ?? existing.description,
              counterparty: patch.merchant?.trim() ?? existing.merchant,
              notes: patch.notes !== undefined ? patch.notes.trim() || null : existing.notes ?? null,
            },
            personalWorkspaceId
          );
          await loadPersonalWorkspaceFromApi(personalWorkspaceId);
          toast.success('Transaction updated and balances recalculated');
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update transaction');
          return false;
        }
      }

      const oldDelta = existing.type === 'income' ? existing.amount : -existing.amount;
      const newDelta = nextType === 'income' ? nextAmount : -nextAmount;

      setTransactions((prev) =>
        prev.map((t) =>
          t.id === id
            ? {
                ...t,
                date: patch.date ?? t.date,
                description: patch.description?.trim() ?? t.description,
                merchant: patch.merchant?.trim() ?? t.merchant,
                category: patch.category?.trim() ?? t.category,
                amount: nextAmount,
                type: nextType,
                accountId: nextAccount?.id ?? t.accountId,
                accountName: nextAccount?.name ?? nextAccountName,
                notes: patch.notes !== undefined ? patch.notes.trim() || undefined : t.notes,
              }
            : t
        )
      );

      // Atomically reverse old balance effect and apply updated balance effect
      setAccounts((prev) =>
        prev.map((acc) => {
          let bal = acc.balance;
          if (prevAccount && acc.id === prevAccount.id) {
            bal = roundMoney(bal - oldDelta);
          }
          if (nextAccount && acc.id === nextAccount.id) {
            bal = roundMoney(bal + newDelta);
          }
          return bal !== acc.balance ? { ...acc, balance: bal } : acc;
        })
      );

      toast.success('Transaction updated and balances recalculated');
      return true;
    },
    [
      accounts,
      loadPersonalWorkspaceFromApi,
      personalCategories,
      personalDataSource,
      personalWorkspaceId,
      transactions,
    ]
  );

  const archiveTransaction = useCallback(
    async (id: string): Promise<boolean> => {
      const existing = transactions.find((t) => t.id === id);
      if (!existing || existing.status === 'archived') return false;

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(id)) {
          toast.error('Cannot archive an unsynchronized transaction.');
          return false;
        }
        try {
          await financeApiClient.archiveTransaction(id, personalWorkspaceId);
          await loadPersonalWorkspaceFromApi(personalWorkspaceId);
          toast.success(`Archived "${existing.description}" and reversed account balance`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to archive transaction');
          return false;
        }
      }

      setTransactions((prev) =>
        prev.map((t) => (t.id === id ? { ...t, status: 'archived' } : t))
      );

      // Reverse account balance cleanly
      const oldDelta = existing.type === 'income' ? existing.amount : -existing.amount;
      setAccounts((prev) =>
        prev.map((acc) =>
          acc.id === existing.accountId || acc.name === existing.accountName
            ? { ...acc, balance: roundMoney(acc.balance - oldDelta) }
            : acc
        )
      );

      toast.success(`Archived "${existing.description}" and reversed account balance`);
      return true;
    },
    [loadPersonalWorkspaceFromApi, personalDataSource, personalWorkspaceId, transactions]
  );

  const addTransactionAttachment = useCallback(
    async (
      transactionId: string,
      attachment: { fileName: string; mimeType: string; fileSizeBytes: number; storageUrl: string }
    ): Promise<boolean> => {
      const cleanPayload = {
        fileName: attachment.fileName.trim(),
        mimeType: attachment.mimeType,
        fileSizeBytes: attachment.fileSizeBytes,
        storageUrl: attachment.storageUrl.trim(),
      };

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(transactionId)) {
          toast.error('Cannot attach receipt to an unsynchronized transaction.');
          return false;
        }
        try {
          const res = await financeApiClient.addTransactionAttachment(
            transactionId,
            cleanPayload,
            personalWorkspaceId
          );
          const rawAtt = (res.data ?? {}) as Record<string, unknown>;
          const created: TransactionReceipt = {
            id: String(rawAtt.id ?? `att-${Date.now()}`),
            fileName: String(rawAtt.fileName ?? cleanPayload.fileName),
            mimeType: String(rawAtt.mimeType ?? cleanPayload.mimeType),
            fileSizeBytes: Number(rawAtt.fileSizeBytes ?? cleanPayload.fileSizeBytes),
            storageUrl: String(rawAtt.storageUrl ?? cleanPayload.storageUrl),
            createdAt: String(rawAtt.createdAt ?? new Date().toISOString()),
          };
          setTransactions((prev) =>
            prev.map((tx) =>
              tx.id === transactionId
                ? { ...tx, attachments: [...(tx.attachments ?? []), created] }
                : tx
            )
          );
          toast.success(`Attached receipt "${created.fileName}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to attach receipt');
          return false;
        }
      }

      const created: TransactionReceipt = {
        id: `att-${Date.now()}`,
        ...cleanPayload,
        createdAt: new Date().toISOString(),
      };
      setTransactions((prev) =>
        prev.map((tx) =>
          tx.id === transactionId
            ? { ...tx, attachments: [...(tx.attachments ?? []), created] }
            : tx
        )
      );
      toast.success(`Attached receipt "${created.fileName}"`);
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  // =========================================================================
  // MODULE 4: BUDGET MANAGEMENT
  // =========================================================================

  const addBudget = useCallback(
    async (input: CreatePersonalBudgetInput): Promise<boolean> => {
      const exists = rawBudgets.some(
        (b) =>
          b.category.toLowerCase() === input.category.toLowerCase() && b.month === input.month
      );
      if (exists) {
        toast.error(`A budget for "${input.category}" already exists for ${input.month}.`);
        return false;
      }

      const cleanLimit = roundMoney(input.monthlyLimit);
      const alertPct = input.alertThresholdPct ?? 80;

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        const [yearStr, monthStr] = input.month.split('-');
        const yearNum = Number(yearStr);
        const monthNum = Number(monthStr);
        const periodStart = `${input.month}-01`;
        const periodEnd =
          yearNum && monthNum
            ? new Date(Date.UTC(yearNum, monthNum, 0)).toISOString().slice(0, 10)
            : `${input.month}-28`;
        const matchedCat = personalCategories.find(
          (c) =>
            c.name.toLowerCase() === input.category.trim().toLowerCase() &&
            isNumericDbId(c.id)
        );
        try {
          const res = await financeApiClient.createBudget(
            {
              categoryId: matchedCat?.id,
              name: input.category.trim(),
              scope: 'OPERATING',
              scopeLabel: input.category.trim(),
              periodType: 'MONTHLY',
              periodStart,
              periodEnd,
              limitAmount: cleanLimit,
              currencyCode: 'INR',
              alertThresholdPct: alertPct,
            },
            personalWorkspaceId
          );
          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Budget creation did not return a database record.');
          }
          const raw = res.data as Record<string, unknown>;
          const created = {
            id: String(raw.id),
            category: String((raw.category as { name?: string } | null)?.name || input.category),
            month: String(raw.periodStart || periodStart).slice(0, 7),
            monthlyLimit: Number(raw.limitAmount ?? cleanLimit),
            alertThresholdPct: Number(raw.alertThresholdPct ?? alertPct),
          };
          setRawBudgets((prev) => [created, ...prev]);
          toast.success(
            `Created ${created.month} budget for ${created.category} (${formatINR(created.monthlyLimit)})`
          );
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to create budget');
          return false;
        }
      }

      const created = {
        id: `bdg-${Date.now()}`,
        category: input.category,
        month: input.month,
        monthlyLimit: cleanLimit,
        alertThresholdPct: alertPct,
      };
      setRawBudgets((prev) => [created, ...prev]);
      toast.success(
        `Created ${input.month} budget for ${input.category} (${formatINR(created.monthlyLimit)})`
      );
      return true;
    },
    [personalCategories, personalDataSource, personalWorkspaceId, rawBudgets]
  );

  const editBudget = useCallback(
    async (
      budgetId: string,
      patch: { monthlyLimit: number; alertThresholdPct?: number }
    ): Promise<boolean> => {
      const cleanLimit = roundMoney(patch.monthlyLimit);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(budgetId)) {
          toast.error('Cannot update an unsynchronized budget. Please refresh and try again.');
          return false;
        }
        try {
          await financeApiClient.updateBudget(
            budgetId,
            { limitAmount: cleanLimit, alertThresholdPct: patch.alertThresholdPct },
            personalWorkspaceId
          );
          setRawBudgets((prev) =>
            prev.map((b) =>
              b.id === budgetId
                ? {
                    ...b,
                    monthlyLimit: cleanLimit,
                    alertThresholdPct: patch.alertThresholdPct ?? b.alertThresholdPct ?? 80,
                  }
                : b
            )
          );
          toast.success(`Updated monthly budget limit to ${formatINR(cleanLimit)}`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update budget');
          return false;
        }
      }

      setRawBudgets((prev) =>
        prev.map((b) =>
          b.id === budgetId
            ? {
                ...b,
                monthlyLimit: cleanLimit,
                alertThresholdPct: patch.alertThresholdPct ?? b.alertThresholdPct ?? 80,
              }
            : b
        )
      );
      toast.success(`Updated monthly budget limit to ${formatINR(cleanLimit)}`);
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  const deleteBudget = useCallback(
    async (budgetId: string): Promise<boolean> => {
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(budgetId)) {
          toast.error('Cannot delete an unsynchronized budget. Please refresh and try again.');
          return false;
        }
        try {
          await financeApiClient.deleteBudget(budgetId, personalWorkspaceId);
          setRawBudgets((prev) => prev.filter((b) => b.id !== budgetId));
          toast.success('Removed monthly budget');
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to delete budget');
          return false;
        }
      }

      setRawBudgets((prev) => prev.filter((b) => b.id !== budgetId));
      toast.success('Removed monthly budget');
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  const updateBudgetLimit = useCallback(
    async (category: string, newLimit: number): Promise<boolean> => {
      const currentMonth = new Date().toISOString().slice(0, 7);
      const existing = rawBudgets.find(
        (b) => b.category.toLowerCase() === category.toLowerCase() && b.month === currentMonth
      );
      if (existing) {
        return editBudget(existing.id, { monthlyLimit: newLimit });
      }
      return addBudget({
        category: category as CreatePersonalBudgetInput['category'],
        month: currentMonth,
        monthlyLimit: newLimit,
        alertThresholdPct: 80,
      });
    },
    [addBudget, editBudget, rawBudgets]
  );

  // =========================================================================
  // MODULE 5: SAVINGS GOALS
  // =========================================================================

  const addGoal = useCallback(
    async (input: CreateGoalInput): Promise<boolean> => {
      const target = roundMoney(input.targetAmount);
      const current = roundMoney(input.currentAmount);
      const monthly = roundMoney(input.monthlyContribution);
      const featured = goals.filter((g) => g.status !== 'archived').length === 0;

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        try {
          const res = await financeApiClient.createGoal(
            {
              title: input.title.trim(),
              category: input.category,
              targetAmount: target,
              currentAmount: current,
              monthlyContribution: monthly,
              targetDate: input.deadline,
              featured,
            },
            personalWorkspaceId
          );
          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Goal creation did not return a database record.');
          }
          const raw = res.data as Record<string, unknown>;
          const created: SavingsGoal = {
            id: String(raw.id),
            title: String(raw.title ?? input.title.trim()),
            targetAmount: Number(raw.targetAmount ?? target),
            currentAmount: Number(raw.currentAmount ?? current),
            deadline: String(raw.targetDate ?? input.deadline).slice(0, 10),
            category: String(raw.category ?? input.category) as SavingsGoal['category'],
            monthlyContribution: Number(raw.monthlyContribution ?? monthly),
            status: String(raw.status || (current >= target ? 'COMPLETED' : 'ACTIVE')).toLowerCase() as SavingsGoal['status'],
            featured: Boolean(raw.featured ?? featured),
          };
          setGoals((prev) => [...prev, created]);
          toast.success(`Savings goal "${created.title}" created`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to create goal');
          return false;
        }
      }

      const next: SavingsGoal = {
        id: `goal-${Date.now()}`,
        title: input.title.trim(),
        targetAmount: target,
        currentAmount: current,
        deadline: input.deadline,
        category: input.category,
        monthlyContribution: monthly,
        status: current >= target ? 'completed' : 'active',
        featured,
      };
      setGoals((prev) => [...prev, next]);
      toast.success(`Savings goal "${next.title}" created`);
      return true;
    },
    [goals, personalDataSource, personalWorkspaceId]
  );

  const editGoal = useCallback(
    async (
      goalId: string,
      patch: { title: string; targetAmount: number; deadline: string; monthlyContribution: number }
    ): Promise<boolean> => {
      const cleanTitle = patch.title.trim();
      const cleanTarget = roundMoney(patch.targetAmount);
      const cleanMonthly = roundMoney(patch.monthlyContribution);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(goalId)) {
          toast.error('Cannot update an unsynchronized goal.');
          return false;
        }
        try {
          await financeApiClient.updateGoal(
            goalId,
            {
              title: cleanTitle,
              targetAmount: cleanTarget,
              targetDate: patch.deadline,
              monthlyContribution: cleanMonthly,
            },
            personalWorkspaceId
          );
          setGoals((prev) =>
            prev.map((g) =>
              g.id === goalId
                ? {
                    ...g,
                    title: cleanTitle,
                    targetAmount: cleanTarget,
                    deadline: patch.deadline,
                    monthlyContribution: cleanMonthly,
                  }
                : g
            )
          );
          toast.success(`Updated savings goal "${cleanTitle}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update goal');
          return false;
        }
      }

      setGoals((prev) =>
        prev.map((g) =>
          g.id === goalId
            ? {
                ...g,
                title: cleanTitle,
                targetAmount: cleanTarget,
                deadline: patch.deadline,
                monthlyContribution: cleanMonthly,
              }
            : g
        )
      );
      toast.success(`Updated savings goal "${cleanTitle}"`);
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  const contributeToGoal = useCallback(
    async (goalId: string, amount: number, fromAccountId?: string): Promise<boolean> => {
      const cleanAmount = roundMoney(amount);
      const targetGoal = goals.find((g) => g.id === goalId);
      if (!targetGoal) return false;
      if (targetGoal.status === 'archived') {
        toast.error('Cannot contribute to an archived goal.');
        return false;
      }

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(goalId) || (fromAccountId && !isNumericDbId(fromAccountId))) {
          toast.error('Goal or funding account is not synchronized with the database.');
          return false;
        }
        try {
          await financeApiClient.contributeGoal(
            goalId,
            { amount: cleanAmount, fromAccountId },
            personalWorkspaceId
          );
          await loadPersonalWorkspaceFromApi(personalWorkspaceId);
          toast.success(`Recorded ${formatINR(cleanAmount)} contribution toward "${targetGoal.title}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to record contribution');
          return false;
        }
      }

      setGoals((prev) =>
        prev.map((g) => {
          if (g.id !== goalId) return g;
          const nextCurrent = roundMoney(g.currentAmount + cleanAmount);
          return {
            ...g,
            currentAmount: nextCurrent,
            status: nextCurrent >= g.targetAmount ? 'completed' : g.status ?? 'active',
          };
        })
      );

      if (fromAccountId) {
        setAccounts((prev) =>
          prev.map((acc) =>
            acc.id === fromAccountId
              ? { ...acc, balance: roundMoney(acc.balance - cleanAmount) }
              : acc
          )
        );
      }

      toast.success(`Recorded ${formatINR(cleanAmount)} contribution toward "${targetGoal.title}"`);
      return true;
    },
    [goals, loadPersonalWorkspaceFromApi, personalDataSource, personalWorkspaceId]
  );

  const completeGoal = useCallback(
    async (goalId: string): Promise<boolean> => {
      const target = goals.find((g) => g.id === goalId);
      if (!target) return false;

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(goalId)) {
          toast.error('Cannot complete an unsynchronized goal.');
          return false;
        }
        try {
          await financeApiClient.completeGoal(goalId, personalWorkspaceId);
          setGoals((prev) =>
            prev.map((g) => (g.id === goalId ? { ...g, status: 'completed' } : g))
          );
          toast.success(`Marked "${target.title}" as completed`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to complete goal');
          return false;
        }
      }

      setGoals((prev) =>
        prev.map((g) => (g.id === goalId ? { ...g, status: 'completed' } : g))
      );
      toast.success(`Marked "${target.title}" as completed`);
      return true;
    },
    [goals, personalDataSource, personalWorkspaceId]
  );

  const archiveGoal = useCallback(
    async (goalId: string): Promise<boolean> => {
      const target = goals.find((g) => g.id === goalId);
      if (!target) return false;

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(goalId)) {
          toast.error('Cannot archive an unsynchronized goal.');
          return false;
        }
        try {
          await financeApiClient.archiveGoal(goalId, personalWorkspaceId);
          setGoals((prev) =>
            prev.map((g) => (g.id === goalId ? { ...g, status: 'archived', featured: false } : g))
          );
          toast.success(`Archived savings goal "${target.title}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to archive goal');
          return false;
        }
      }

      setGoals((prev) =>
        prev.map((g) => (g.id === goalId ? { ...g, status: 'archived', featured: false } : g))
      );
      toast.success(`Archived savings goal "${target.title}"`);
      return true;
    },
    [goals, personalDataSource, personalWorkspaceId]
  );

  // =========================================================================
  // MODULE 6: ASSETS AND LIABILITIES
  // =========================================================================

  const addAsset = useCallback(
    async (input: CreatePersonalAssetInput): Promise<boolean> => {
      const cleanName = input.name.trim();
      const cleanValue = roundMoney(input.value);
      const cleanNotes = input.notes?.trim() || undefined;

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        try {
          const res = await financeApiClient.createAsset(
            {
              name: cleanName,
              assetType: 'OTHER',
              currentValue: cleanValue,
              liquidity: input.liquidity,
              valuationDate: input.valuationDate,
              notes: cleanNotes,
            },
            personalWorkspaceId
          );
          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Asset creation did not return a database record.');
          }
          const raw = res.data as Record<string, unknown>;
          const created: AssetLiabilityItem = {
            id: String(raw.id),
            name: String(raw.name ?? cleanName),
            kind: 'asset',
            subCategory: String(raw.assetType ?? input.subCategory.trim()),
            value: Number(raw.currentValue ?? cleanValue),
            liquidity: String(raw.liquidity ?? input.liquidity) as 'High' | 'Medium' | 'Low',
            valuationDate: String(raw.valuationDate ?? input.valuationDate).slice(0, 10),
            notes: raw.notes ? String(raw.notes) : cleanNotes,
            changePercent: 0,
          };
          setAssetsLiabilities((prev) => [created, ...prev]);
          toast.success(`Added asset "${created.name}" (${formatINR(created.value)})`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to save asset');
          return false;
        }
      }

      const created: AssetLiabilityItem = {
        id: `asset-${Date.now()}`,
        name: cleanName,
        kind: 'asset',
        subCategory: input.subCategory.trim(),
        value: cleanValue,
        liquidity: input.liquidity,
        valuationDate: input.valuationDate,
        notes: cleanNotes,
        changePercent: 0,
      };
      setAssetsLiabilities((prev) => [created, ...prev]);
      toast.success(`Added asset "${created.name}" (${formatINR(created.value)})`);
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  const updateAssetValuation = useCallback(
    async (
      assetId: string,
      patch: {
        name?: string;
        value: number;
        valuationDate: string;
        liquidity?: 'High' | 'Medium' | 'Low';
        notes?: string;
      }
    ): Promise<boolean> => {
      const cleanVal = roundMoney(patch.value);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(assetId)) {
          toast.error('Cannot update an unsynchronized asset.');
          return false;
        }
        try {
          await financeApiClient.updateAsset(
            assetId,
            {
              name: patch.name?.trim(),
              currentValue: cleanVal,
              valuationDate: patch.valuationDate,
              liquidity: patch.liquidity,
              notes: patch.notes !== undefined ? patch.notes.trim() || null : undefined,
            },
            personalWorkspaceId
          );
          setAssetsLiabilities((prev) =>
            prev.map((item) =>
              item.id === assetId
                ? {
                    ...item,
                    name: patch.name?.trim() || item.name,
                    value: cleanVal,
                    valuationDate: patch.valuationDate,
                    liquidity: patch.liquidity ?? item.liquidity,
                    notes: patch.notes !== undefined ? patch.notes.trim() || undefined : item.notes,
                  }
                : item
            )
          );
          toast.success(`Updated valuation to ${formatINR(cleanVal)}`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update asset valuation');
          return false;
        }
      }

      setAssetsLiabilities((prev) =>
        prev.map((item) =>
          item.id === assetId
            ? {
                ...item,
                name: patch.name?.trim() || item.name,
                value: cleanVal,
                valuationDate: patch.valuationDate,
                liquidity: patch.liquidity ?? item.liquidity,
                notes: patch.notes !== undefined ? patch.notes.trim() || undefined : item.notes,
              }
            : item
        )
      );
      toast.success(`Updated valuation to ${formatINR(cleanVal)}`);
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  const deleteAsset = useCallback(
    async (assetId: string): Promise<boolean> => {
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(assetId)) {
          toast.error('Cannot delete an unsynchronized asset.');
          return false;
        }
        try {
          await financeApiClient.deleteAsset(assetId, personalWorkspaceId);
          setAssetsLiabilities((prev) => prev.filter((item) => item.id !== assetId));
          toast.success('Removed asset from balance sheet');
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to delete asset');
          return false;
        }
      }

      setAssetsLiabilities((prev) => prev.filter((item) => item.id !== assetId));
      toast.success('Removed asset from balance sheet');
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  const addLiability = useCallback(
    async (input: CreatePersonalLiabilityInput): Promise<boolean> => {
      const cleanName = input.name.trim();
      const cleanOutstanding = roundMoney(input.outstandingAmount);
      const cleanPrincipal = roundMoney(input.principalAmount);
      const cleanLender = input.lenderName?.trim() || undefined;
      const cleanNotes = input.notes?.trim() || undefined;

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        try {
          const res = await financeApiClient.createLiability(
            {
              name: cleanName,
              liabilityType: 'LOAN',
              principalAmount: cleanPrincipal > 0 ? cleanPrincipal : Math.max(cleanOutstanding, 1),
              outstandingBalance: cleanOutstanding,
              interestRate: input.interestRate,
              lenderName: cleanLender,
              dueDate: input.dueDate || undefined,
              notes: cleanNotes,
            },
            personalWorkspaceId
          );
          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Liability creation did not return a database record.');
          }
          const raw = res.data as Record<string, unknown>;
          const created: AssetLiabilityItem = {
            id: String(raw.id),
            name: String(raw.name ?? cleanName),
            kind: 'liability',
            subCategory: String(raw.liabilityType ?? input.subCategory.trim()),
            value: Number(raw.outstandingBalance ?? cleanOutstanding),
            principalAmount: Number(raw.principalAmount ?? cleanPrincipal),
            interestRate: raw.interestRate !== null && raw.interestRate !== undefined ? Number(raw.interestRate) : input.interestRate,
            lenderName: raw.lenderName ? String(raw.lenderName) : cleanLender,
            dueDate: raw.dueDate ? String(raw.dueDate).slice(0, 10) : input.dueDate,
            notes: raw.notes ? String(raw.notes) : cleanNotes,
            liquidity: 'Low',
            changePercent: 0,
          };
          setAssetsLiabilities((prev) => [created, ...prev]);
          toast.success(`Added liability "${created.name}" (${formatINR(created.value)})`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to save liability');
          return false;
        }
      }

      const created: AssetLiabilityItem = {
        id: `liab-${Date.now()}`,
        name: cleanName,
        kind: 'liability',
        subCategory: input.subCategory.trim(),
        value: cleanOutstanding,
        principalAmount: cleanPrincipal,
        interestRate: input.interestRate,
        lenderName: cleanLender,
        dueDate: input.dueDate,
        notes: cleanNotes,
        liquidity: 'Low',
        changePercent: 0,
      };
      setAssetsLiabilities((prev) => [created, ...prev]);
      toast.success(`Added liability "${created.name}" (${formatINR(created.value)})`);
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  const updateLiabilityBalance = useCallback(
    async (
      liabilityId: string,
      patch: {
        name?: string;
        outstandingAmount: number;
        interestRate?: number;
        dueDate?: string;
        notes?: string;
      }
    ): Promise<boolean> => {
      const cleanOutstanding = roundMoney(patch.outstandingAmount);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(liabilityId)) {
          toast.error('Cannot update an unsynchronized liability.');
          return false;
        }
        try {
          await financeApiClient.updateLiability(
            liabilityId,
            {
              name: patch.name?.trim(),
              outstandingBalance: cleanOutstanding,
              interestRate: patch.interestRate,
              dueDate: patch.dueDate || undefined,
              notes: patch.notes !== undefined ? patch.notes.trim() || null : undefined,
            },
            personalWorkspaceId
          );
          setAssetsLiabilities((prev) =>
            prev.map((item) =>
              item.id === liabilityId
                ? {
                    ...item,
                    name: patch.name?.trim() || item.name,
                    value: cleanOutstanding,
                    interestRate: patch.interestRate ?? item.interestRate,
                    dueDate: patch.dueDate ?? item.dueDate,
                    notes: patch.notes !== undefined ? patch.notes.trim() || undefined : item.notes,
                  }
                : item
            )
          );
          toast.success(`Updated outstanding amount to ${formatINR(cleanOutstanding)}`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update liability');
          return false;
        }
      }

      setAssetsLiabilities((prev) =>
        prev.map((item) =>
          item.id === liabilityId
            ? {
                ...item,
                name: patch.name?.trim() || item.name,
                value: cleanOutstanding,
                interestRate: patch.interestRate ?? item.interestRate,
                dueDate: patch.dueDate ?? item.dueDate,
                notes: patch.notes !== undefined ? patch.notes.trim() || undefined : item.notes,
              }
            : item
        )
      );
      toast.success(`Updated outstanding amount to ${formatINR(cleanOutstanding)}`);
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  const deleteLiability = useCallback(
    async (liabilityId: string): Promise<boolean> => {
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(liabilityId)) {
          toast.error('Cannot delete an unsynchronized liability.');
          return false;
        }
        try {
          await financeApiClient.deleteLiability(liabilityId, personalWorkspaceId);
          setAssetsLiabilities((prev) => prev.filter((item) => item.id !== liabilityId));
          toast.success('Removed liability from balance sheet');
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to delete liability');
          return false;
        }
      }

      setAssetsLiabilities((prev) => prev.filter((item) => item.id !== liabilityId));
      toast.success('Removed liability from balance sheet');
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  // =========================================================================
  // MODULE 7: BILLS AND PAYMENTS (with strict duplicate-payment prevention)
  // =========================================================================

  const addBill = useCallback(
    async (input: CreatePersonalBillInput): Promise<boolean> => {
      const cleanTitle = input.title.trim();
      const cleanProvider = input.provider.trim();
      const cleanAmount = roundMoney(input.amount);
      const cleanNotes = input.notes?.trim() || undefined;
      const meta = computeBillDueMeta(input.dueDate, 'upcoming');

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        const recurrenceUpper = (input.recurrence ?? 'monthly').toUpperCase();
        const apiRecurrence =
          recurrenceUpper === 'ONCE' ||
          recurrenceUpper === 'MONTHLY' ||
          recurrenceUpper === 'QUARTERLY' ||
          recurrenceUpper === 'YEARLY'
            ? recurrenceUpper
            : 'MONTHLY';
        try {
          const res = await financeApiClient.createBill(
            {
              title: cleanTitle,
              providerName: cleanProvider,
              amount: cleanAmount,
              dueDate: input.dueDate,
              recurrence: apiRecurrence,
              autopay: input.autopay,
              notes: cleanNotes,
            },
            personalWorkspaceId
          );
          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Bill creation did not return a database record.');
          }
          const raw = res.data as Record<string, unknown>;
          const created: BillReminder = {
            id: String(raw.id),
            title: String(raw.title ?? cleanTitle),
            provider: String(raw.providerName ?? cleanProvider),
            category: input.category,
            amount: Number(raw.amount ?? cleanAmount),
            dueDate: String(raw.dueDate ?? input.dueDate).slice(0, 10),
            dueLabel: meta.dueLabel,
            status: meta.status,
            recurrence: input.recurrence,
            autopay: Boolean(raw.autopay ?? input.autopay),
            notes: raw.notes ? String(raw.notes) : cleanNotes,
          };
          setBills((prev) => [created, ...prev]);
          toast.success(`Added personal bill "${created.title}" (${formatINR(created.amount)})`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to save bill');
          return false;
        }
      }

      const created: BillReminder = {
        id: `bill-${Date.now()}`,
        title: cleanTitle,
        provider: cleanProvider,
        category: input.category,
        amount: cleanAmount,
        dueDate: input.dueDate,
        dueLabel: meta.dueLabel,
        status: meta.status,
        recurrence: input.recurrence,
        autopay: input.autopay,
        notes: cleanNotes,
      };
      setBills((prev) => [created, ...prev]);
      toast.success(`Added personal bill "${created.title}" (${formatINR(created.amount)})`);
      return true;
    },
    [personalDataSource, personalWorkspaceId]
  );

  const editBill = useCallback(
    async (
      billId: string,
      patch: {
        title: string;
        provider: string;
        amount: number;
        dueDate: string;
        autopay: boolean;
        notes?: string;
      }
    ): Promise<boolean> => {
      const existing = bills.find((b) => b.id === billId);
      if (!existing) return false;
      const cleanTitle = patch.title.trim();
      const cleanProvider = patch.provider.trim();
      const cleanNotes = patch.notes?.trim() || undefined;

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(billId)) {
          toast.error('Cannot update an unsynchronized bill.');
          return false;
        }
        try {
          const payload: Record<string, unknown> = {
            title: cleanTitle,
            providerName: cleanProvider,
            autopay: patch.autopay,
            notes: cleanNotes ?? null,
          };
          if (existing.status !== 'paid') {
            payload.amount = roundMoney(patch.amount);
            payload.dueDate = patch.dueDate;
          }
          await financeApiClient.updateBill(billId, payload, personalWorkspaceId);
          setBills((prev) =>
            prev.map((b) => {
              if (b.id !== billId) return b;
              const nextDue = b.status === 'paid' ? b.dueDate : patch.dueDate;
              const meta = computeBillDueMeta(nextDue, b.status);
              return {
                ...b,
                title: cleanTitle,
                provider: cleanProvider,
                amount: b.status === 'paid' ? b.amount : roundMoney(patch.amount),
                dueDate: nextDue,
                dueLabel: meta.dueLabel,
                status: meta.status,
                autopay: patch.autopay,
                notes: cleanNotes,
              };
            })
          );
          toast.success(`Updated bill "${cleanTitle}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update bill');
          return false;
        }
      }

      setBills((prev) =>
        prev.map((b) => {
          if (b.id !== billId) return b;
          const nextDue = b.status === 'paid' ? b.dueDate : patch.dueDate;
          const meta = computeBillDueMeta(nextDue, b.status);
          return {
            ...b,
            title: cleanTitle,
            provider: cleanProvider,
            amount: b.status === 'paid' ? b.amount : roundMoney(patch.amount),
            dueDate: nextDue,
            dueLabel: meta.dueLabel,
            status: meta.status,
            autopay: patch.autopay,
            notes: cleanNotes,
          };
        })
      );
      toast.success(`Updated bill "${cleanTitle}"`);
      return true;
    },
    [bills, personalDataSource, personalWorkspaceId]
  );

  const deleteBill = useCallback(
    async (billId: string): Promise<boolean> => {
      const target = bills.find((b) => b.id === billId);
      if (!target) return false;
      if (target.status === 'paid') {
        toast.error('Paid bills cannot be deleted.');
        return false;
      }

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(billId)) {
          toast.error('Cannot delete an unsynchronized bill.');
          return false;
        }
        try {
          await financeApiClient.deleteBill(billId, personalWorkspaceId);
          setBills((prev) => prev.filter((b) => b.id !== billId));
          toast.success(`Removed unpaid bill "${target.title}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to delete bill');
          return false;
        }
      }

      setBills((prev) => prev.filter((b) => b.id !== billId));
      toast.success(`Removed unpaid bill "${target.title}"`);
      return true;
    },
    [bills, personalDataSource, personalWorkspaceId]
  );

  const markBillPaid = useCallback(
    async (
      billId: string,
      options?: { accountId?: string; paymentMethod?: string }
    ): Promise<boolean> => {
      const bill = bills.find((b) => b.id === billId);
      if (!bill) return false;

      // Strict duplicate payment guard
      if (bill.status === 'paid' || bill.paidAt) {
        toast.error('Duplicate payment blocked: this bill has already been paid.');
        return false;
      }

      const activePersonalAccounts = accounts.filter(
        (a) => a.workspace === 'personal' && !a.archived
      );
      const selectedAccount =
        activePersonalAccounts.find((a) => a.id === options?.accountId) ??
        activePersonalAccounts[0];
      const todayIso = new Date().toISOString().slice(0, 10);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(billId)) {
          toast.error('Cannot pay an unsynchronized bill.');
          return false;
        }
        if (!selectedAccount || !isNumericDbId(selectedAccount.id)) {
          toast.error('Please create or select an active Personal bank/cash account to pay this bill.');
          return false;
        }
        try {
          await financeApiClient.payBill(
            billId,
            {
              accountId: selectedAccount.id,
              paymentMethod: options?.paymentMethod ?? 'BANK_TRANSFER',
              paymentDate: todayIso,
            },
            personalWorkspaceId
          );
          await loadPersonalWorkspaceFromApi(personalWorkspaceId);
          toast.success(`Paid "${bill.title}" (${formatINR(bill.amount)})`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to pay bill');
          return false;
        }
      }

      const paidAt = new Date().toISOString();

      setBills((prev) =>
        prev.map((b) =>
          b.id === billId
            ? {
                ...b,
                status: 'paid',
                dueLabel: 'Paid',
                paidAt,
                paidAccountName: selectedAccount?.name ?? 'Personal Cash',
                paymentMethod: options?.paymentMethod ?? 'BANK_TRANSFER',
              }
            : b
        )
      );

      const newTx: Transaction = {
        id: `tx-bill-${Date.now()}`,
        date: todayIso,
        description: `Bill Payment: ${bill.title}`,
        merchant: bill.provider,
        category: 'Bills & Utilities',
        amount: bill.amount,
        type: 'expense',
        accountId: selectedAccount?.id,
        accountName: selectedAccount?.name ?? 'Personal Cash',
        workspace: 'personal',
        status: 'cleared',
        isInternalTransfer: false,
        notes: `Bill paid via ${options?.paymentMethod ?? 'BANK_TRANSFER'}`,
      };
      setTransactions((prev) => [newTx, ...prev]);

      if (selectedAccount) {
        setAccounts((prev) =>
          prev.map((acc) =>
            acc.id === selectedAccount.id
              ? { ...acc, balance: roundMoney(acc.balance - bill.amount) }
              : acc
          )
        );
      }

      toast.success(`Paid "${bill.title}" (${formatINR(bill.amount)})`);
      return true;
    },
    [accounts, bills, loadPersonalWorkspaceFromApi, personalDataSource, personalWorkspaceId]
  );

  const toggleBillAutopay = useCallback(
    async (billId: string): Promise<boolean> => {
      const target = bills.find((b) => b.id === billId);
      if (!target) return false;
      const nextAutopay = !target.autopay;

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        if (!isNumericDbId(billId)) {
          toast.error('Cannot update autopay on an unsynchronized bill.');
          return false;
        }
        try {
          await financeApiClient.updateBill(
            billId,
            { autopay: nextAutopay },
            personalWorkspaceId
          );
          setBills((prev) =>
            prev.map((b) => (b.id === billId ? { ...b, autopay: nextAutopay } : b))
          );
          toast.success(
            `Autopay ${nextAutopay ? 'enabled' : 'disabled'} for "${target.title}"`
          );
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to toggle bill autopay');
          return false;
        }
      }

      setBills((prev) =>
        prev.map((b) => (b.id === billId ? { ...b, autopay: nextAutopay } : b))
      );
      return true;
    },
    [bills, personalDataSource, personalWorkspaceId]
  );

  const applySuggestedBudgetAction = useCallback(
    async (messageId: string, action: SuggestedBudgetAction): Promise<boolean> => {
      const ok = await updateBudgetLimit(action.category, action.newLimit);
      if (!ok) return false;
      setAiMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId && msg.action
            ? { ...msg, action: { ...msg.action, applied: true } }
            : msg
        )
      );
      return true;
    },
    [updateBudgetLimit]
  );

  const sendAiPrompt = useCallback(
    async (prompt: string): Promise<void> => {
      const clean = prompt.trim();
      if (!clean) return;

      const userMsg: AiChatMessage = {
        id: `usr-${Date.now()}`,
        role: 'user',
        content: clean,
        timestamp: new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        setAiMessages((prev) => [...prev, userMsg]);
        setAiSending(true);
        try {
          const context: PersonalAiContextPayload = {
            scope: 'personal',
            workspaceId: personalWorkspaceId,
            workspaceName: 'Personal Finance',
            currency: 'INR',
            accounts: accounts
              .filter((a) => !a.archived)
              .map((a) => ({
                id: a.id,
                name: a.name,
                accountType: a.accountType,
                balance: a.balance,
              })),
            transactions: transactions
              .filter((t) => t.status !== 'archived')
              .slice(0, 500)
              .map((t) => ({
                id: t.id,
                date: t.date,
                amount: t.amount,
                type: t.isInternalTransfer ? 'transfer' : t.type,
                category: t.category,
                merchant: t.merchant,
                description: t.description,
                isInternalTransfer: t.isInternalTransfer,
              })),
            budgets: budgets.map((b) => ({
              id: b.id,
              category: b.category,
              limitAmount: b.monthlyLimit,
              spentAmount: b.spent,
              previousSpent: b.previousMonthSpent,
            })),
            goals: goals
              .filter((g) => g.status !== 'archived')
              .map((g) => ({
                id: g.id,
                title: g.title,
                targetAmount: g.targetAmount,
                currentAmount: g.currentAmount,
                monthlyContribution: g.monthlyContribution,
                deadline: g.deadline,
              })),
            assets: assetsLiabilities
              .filter((i) => i.kind === 'asset')
              .map((a) => ({
                name: a.name,
                value: a.value,
                category: a.subCategory,
              })),
            liabilities: assetsLiabilities
              .filter((i) => i.kind === 'liability')
              .map((l) => ({
                name: l.name,
                balance: l.value,
                category: l.subCategory,
              })),
            upcomingBills: enrichedBills.slice(0, 100).map((b) => ({
              id: b.id,
              title: b.title,
              amount: b.amount,
              dueDate: b.dueDate,
              status: b.status,
            })),
          };

          const history = aiMessages
            .filter((m) => m.id !== 'ai-welcome')
            .slice(-10)
            .map((m) => ({ role: m.role, content: m.content }));

          const res = await aiApiClient.sendChat({
            message: clean,
            history,
            context,
          });

          const replyMsg: AiChatMessage = {
            id: `ai-${Date.now()}`,
            role: 'assistant',
            content: res.reply,
            timestamp: new Date().toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            action: res.proposedAction
              ? {
                  id: `ai-act-${Date.now()}`,
                  title: `Apply ${res.proposedAction.category} limit (${formatINR(res.proposedAction.proposedLimit)})`,
                  impactLabel: `Sets ${res.proposedAction.category} monthly cap`,
                  category: res.proposedAction.category as SpendingCategory,
                  newLimit: res.proposedAction.proposedLimit,
                  applied: false,
                }
              : undefined,
          };
          setAiMessages((prev) => [...prev, replyMsg]);
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'AI Finance Assistant could not process your request right now.';
          toast.error(msg);
          setAiMessages((prev) => [
            ...prev,
            {
              id: `ai-err-${Date.now()}`,
              role: 'assistant',
              content: `Unable to analyze live workspace right now: ${msg}`,
              timestamp: new Date().toLocaleTimeString('en-IN', {
                hour: '2-digit',
                minute: '2-digit',
              }),
            },
          ]);
        } finally {
          setAiSending(false);
        }
        return;
      }

      const reply = generateAiFinanceReply(clean, {
        netWorth,
        health: financialHealth,
        transactions: transactions.filter((t) => t.status !== 'archived'),
        spendingSlices,
        totalExpenses: totalPersonalExpenses,
        budgets,
        goals: goals.filter((g) => g.status !== 'archived'),
        bills: enrichedBills,
      });

      setAiMessages((prev) => [...prev, userMsg, reply]);
    },
    [
      accounts,
      aiMessages,
      assetsLiabilities,
      budgets,
      enrichedBills,
      financialHealth,
      goals,
      netWorth,
      personalDataSource,
      personalWorkspaceId,
      spendingSlices,
      totalPersonalExpenses,
      transactions,
    ]
  );

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    toast.success('All notifications marked as read');
  }, []);

  const markInvoicePaid = useCallback((invoiceId: string) => {
    setInvoices((prev) =>
      prev.map((inv) => (inv.id === invoiceId ? { ...inv, status: 'paid' } : inv))
    );
    toast.success('Invoice marked as paid');
  }, []);

  // =========================================================================
  // Business Actions (Modules 1–12 — Strictly scoped to activeBusiness)
  // =========================================================================

  const updateCompanyProfile = useCallback(
    async (patch: {
      name: string;
      legalName?: string;
      businessType?: BusinessEntityType;
      industry: string;
      gstin: string;
      address?: string;
      city?: string;
      country?: string;
      contactEmail?: string;
      contactPhone?: string;
      website?: string;
      currency?: BusinessCurrency;
      fiscalYearStartMonth?: number;
    }): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        try {
          await financeApiClient.updateBusiness(bizWsId, {
            displayName: patch.name.trim() || undefined,
            legalName: patch.legalName?.trim() || patch.name.trim() || undefined,
            businessType: patch.businessType,
            industry: patch.industry.trim() || undefined,
            taxId: patch.gstin.trim() || undefined,
            addressLine1: patch.address !== undefined ? patch.address.trim() : undefined,
            city: patch.city !== undefined ? patch.city.trim() : undefined,
            country: patch.country !== undefined ? patch.country.trim() : undefined,
            contactEmail:
              patch.contactEmail !== undefined && patch.contactEmail.trim()
                ? patch.contactEmail.trim()
                : undefined,
            contactPhone: patch.contactPhone !== undefined ? patch.contactPhone.trim() : undefined,
            website:
              patch.website !== undefined && patch.website.trim() ? patch.website.trim() : undefined,
            baseCurrency: patch.currency,
            fiscalYearStartMonth: patch.fiscalYearStartMonth,
          });
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to save business profile');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        name: patch.name.trim() || company.name,
        legalName: patch.legalName?.trim() || company.legalName || patch.name.trim(),
        businessType: patch.businessType ?? company.businessType,
        industry: patch.industry.trim() || company.industry,
        gstin: patch.gstin.trim() || company.gstin,
        address: patch.address !== undefined ? patch.address.trim() : company.address,
        city: patch.city !== undefined ? patch.city.trim() : company.city,
        country: patch.country !== undefined ? patch.country.trim() : company.country,
        contactEmail:
          patch.contactEmail !== undefined ? patch.contactEmail.trim() : company.contactEmail,
        contactPhone:
          patch.contactPhone !== undefined ? patch.contactPhone.trim() : company.contactPhone,
        website: patch.website !== undefined ? patch.website.trim() : company.website,
        currency: patch.currency ?? company.currency,
        fiscalYearStartMonth: patch.fiscalYearStartMonth ?? company.fiscalYearStartMonth,
      }));
      toast.success('Business profile saved');
      return true;
    },
    [activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const addBusinessAccount = useCallback(
    async (input: {
      name: string;
      bankName: string;
      accountType: BusinessAccount['accountType'];
      maskedNumber?: string;
      openingBalance: number;
    }): Promise<boolean> => {
      const cleanName = input.name.trim();
      const cleanBank = input.bankName.trim();
      const cleanMasked =
        input.maskedNumber?.trim() || (input.accountType === 'cash' ? 'CASH' : '••••');
      const cleanBal = roundBizMoney(Math.max(0, input.openingBalance));
      const bizWsId = activeBusiness.id;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        try {
          const res = await financeApiClient.createAccount(
            {
              name: cleanName,
              institution: cleanBank,
              accountType: toApiBusinessAccountType(input.accountType),
              maskedNumber: cleanMasked,
              currencyCode: activeBusiness.currency,
              openingBalance: cleanBal,
            },
            bizWsId
          );
          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Business account creation did not return a database record.');
          }
          const persisted = mapApiBusinessAccount(res.data as Record<string, unknown>, bizWsId);
          updateActiveBusiness((company) => ({
            ...company,
            accounts: [...company.accounts, persisted],
          }));
          toast.success(`Added business account "${persisted.name}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to create business account');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        accounts: [
          ...company.accounts,
          {
            id: `bacc-${Date.now()}`,
            companyId: company.id,
            name: cleanName,
            bankName: cleanBank,
            accountType: input.accountType,
            maskedNumber: cleanMasked,
            balance: cleanBal,
            openingBalance: cleanBal,
            changePercent: 0,
            archived: false,
          },
        ],
      }));
      toast.success(`Added business account "${cleanName}"`);
      return true;
    },
    [activeBusiness.currency, activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const updateBusinessAccount = useCallback(
    async (
      accountId: string,
      patch: {
        name: string;
        bankName: string;
        accountType: BusinessAccount['accountType'];
        maskedNumber?: string;
      }
    ): Promise<boolean> => {
      const nextName = patch.name.trim();
      const bizWsId = activeBusiness.id;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(accountId)) {
          toast.error('Cannot update an unsynchronized business account.');
          return false;
        }
        try {
          await financeApiClient.updateAccount(
            accountId,
            {
              name: nextName,
              institution: patch.bankName.trim(),
              accountType: toApiBusinessAccountType(patch.accountType),
              maskedNumber: patch.maskedNumber?.trim(),
            },
            bizWsId
          );
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update business account');
          return false;
        }
      }

      updateActiveBusiness((company) => {
        const target = company.accounts.find((a) => a.id === accountId);
        if (!target) return company;
        const oldName = target.name;
        return {
          ...company,
          accounts: company.accounts.map((a) =>
            a.id === accountId
              ? {
                  ...a,
                  name: nextName,
                  bankName: patch.bankName.trim(),
                  accountType: patch.accountType,
                  maskedNumber: patch.maskedNumber?.trim() || a.maskedNumber,
                }
              : a
          ),
          transactions:
            oldName !== nextName
              ? company.transactions.map((t) =>
                  t.accountId === accountId || t.accountName === oldName
                    ? { ...t, accountName: nextName }
                    : t
                )
              : company.transactions,
        };
      });
      toast.success(`Updated account "${nextName}"`);
      return true;
    },
    [activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const archiveBusinessAccount = useCallback(
    async (accountId: string): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(accountId)) {
          toast.error('Cannot archive an unsynchronized business account.');
          return false;
        }
        try {
          await financeApiClient.archiveAccount(accountId, bizWsId);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to archive business account');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        accounts: company.accounts.map((a) =>
          a.id === accountId ? { ...a, archived: true } : a
        ),
      }));
      toast.success('Business account archived');
      return true;
    },
    [activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const restoreBusinessAccount = useCallback(
    async (accountId: string): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(accountId)) {
          toast.error('Cannot restore an unsynchronized business account.');
          return false;
        }
        try {
          await financeApiClient.updateAccount(accountId, { isActive: true }, bizWsId);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to restore business account');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        accounts: company.accounts.map((a) =>
          a.id === accountId ? { ...a, archived: false } : a
        ),
      }));
      toast.success('Business account restored');
      return true;
    },
    [activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const addBusinessCategory = useCallback(
    async (name: string, kind: 'income' | 'expense'): Promise<boolean> => {
      const clean = name.trim();
      if (clean.length < 2) return false;
      const bizWsId = activeBusiness.id;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        try {
          const apiKind = kind === 'income' ? 'INCOME' : 'EXPENSE';
          const res = await financeApiClient.createCategory(
            { name: clean, kind: apiKind },
            bizWsId
          );
          if (res.data && typeof res.data === 'object') {
            const raw = res.data as Record<string, unknown>;
            const wsCats = businessCategoryIdsRef.current[bizWsId] ?? {};
            wsCats[`${apiKind}:${clean.toLowerCase()}`] = String(raw.id);
            businessCategoryIdsRef.current[bizWsId] = wsCats;
          }
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to create business category');
          return false;
        }
      }

      updateActiveBusiness((company) => {
        if (kind === 'income') {
          if (company.customIncomeCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
            return company;
          }
          return {
            ...company,
            customIncomeCategories: [...company.customIncomeCategories, clean],
          };
        }
        if (company.customExpenseCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
          return company;
        }
        return {
          ...company,
          customExpenseCategories: [...company.customExpenseCategories, clean],
        };
      });
      toast.success(`Added ${kind} category "${clean}"`);
      return true;
    },
    [activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const addBusinessTransaction = useCallback(
    async (input: CreateBusinessTransactionInput): Promise<boolean> => {
      const cleanAmt = roundBizMoney(input.amount);
      const bizWsId = activeBusiness.id;
      const matchedAccount = activeBusiness.accounts.find(
        (a) => !a.archived && a.name === input.accountName
      );

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!matchedAccount || !isNumericDbId(matchedAccount.id)) {
          toast.error('Please select an active Business bank/cash account before saving.');
          return false;
        }
        const apiKind = input.type === 'income' ? 'INCOME' : 'EXPENSE';
        const catId =
          businessCategoryIdsRef.current[bizWsId]?.[
            `${apiKind}:${input.category.trim().toLowerCase()}`
          ];
        const attachmentsPayload =
          input.receiptName && input.receiptUrl && !input.receiptUrl.startsWith('data:')
            ? [
                {
                  fileName: input.receiptName.trim(),
                  mimeType: input.receiptUrl.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg',
                  fileSizeBytes: 98_400,
                  storageUrl: input.receiptUrl.trim(),
                },
              ]
            : undefined;
        try {
          await financeApiClient.createTransaction(
            {
              accountId: matchedAccount.id,
              categoryId: catId && isNumericDbId(catId) ? catId : undefined,
              type: apiKind,
              amount: cleanAmt,
              currencyCode: activeBusiness.currency,
              transactionDate: input.date,
              description: input.description.trim(),
              counterparty: input.counterparty.trim(),
              notes: input.notes?.trim() || undefined,
              attachments: attachmentsPayload,
            },
            bizWsId
          );
          await loadBusinessWorkspacesFromApi();
          toast.success(
            `Recorded ${input.type === 'income' ? 'revenue' : 'expense'}: ${input.description} (${formatBusinessCurrency(cleanAmt, activeBusiness.currency)})`
          );
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to record business transaction');
          return false;
        }
      }

      updateActiveBusiness((company) => {
        const localAccount = company.accounts.find(
          (a) => !a.archived && a.name === input.accountName
        );
        const attachments: BusinessAttachment[] =
          input.receiptName && input.receiptUrl
            ? [
                {
                  id: `batt-${Date.now()}`,
                  fileName: input.receiptName.trim(),
                  mimeType: input.receiptUrl.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg',
                  fileSizeBytes: 98_400,
                  storageUrl: input.receiptUrl.trim(),
                  uploadedAt: new Date().toISOString().slice(0, 10),
                },
              ]
            : [];

        const created: BusinessTransaction = {
          id: `btx-${Date.now()}`,
          companyId: company.id,
          date: input.date,
          dateLabel: input.date,
          description: input.description.trim(),
          counterparty: input.counterparty.trim(),
          category: input.category.trim(),
          amount: cleanAmt,
          type: input.type,
          accountId: localAccount?.id,
          accountName: localAccount?.name ?? input.accountName,
          isInternalTransfer: false,
          status: 'cleared',
          notes: input.notes?.trim() || undefined,
          attachments,
        };

        const delta = input.type === 'income' ? cleanAmt : -cleanAmt;
        const nextAccounts = company.accounts.map((acc) =>
          acc.name === created.accountName
            ? { ...acc, balance: roundBizMoney(acc.balance + delta) }
            : acc
        );

        const nextIncomeCats =
          input.type === 'income' &&
          !company.customIncomeCategories.includes(created.category)
            ? [...company.customIncomeCategories, created.category]
            : company.customIncomeCategories;
        const nextExpenseCats =
          input.type === 'expense' &&
          !company.customExpenseCategories.includes(created.category)
            ? [...company.customExpenseCategories, created.category]
            : company.customExpenseCategories;

        return {
          ...company,
          customIncomeCategories: nextIncomeCats,
          customExpenseCategories: nextExpenseCats,
          transactions: [created, ...company.transactions],
          accounts: nextAccounts,
        };
      });

      toast.success(
        `Recorded ${input.type === 'income' ? 'revenue' : 'expense'}: ${input.description} (${formatBusinessCurrency(cleanAmt, activeBusiness.currency)})`
      );
      return true;
    },
    [
      activeBusiness.accounts,
      activeBusiness.currency,
      activeBusiness.id,
      loadBusinessWorkspacesFromApi,
      personalDataSource,
      updateActiveBusiness,
    ]
  );

  const addBusinessTransfer = useCallback(
    async (input: {
      fromAccountId: string;
      toAccountId: string;
      amount: number;
      date: string;
      notes?: string;
    }): Promise<boolean> => {
      if (input.fromAccountId === input.toAccountId) {
        toast.error('Source and destination accounts must be different.');
        return false;
      }
      const cleanAmt = roundBizMoney(input.amount);
      if (cleanAmt <= 0) {
        toast.error('Transfer amount must be greater than zero.');
        return false;
      }
      const fromAcc = activeBusiness.accounts.find((a) => a.id === input.fromAccountId && !a.archived);
      const toAcc = activeBusiness.accounts.find((a) => a.id === input.toAccountId && !a.archived);
      if (!fromAcc || !toAcc) {
        toast.error('Please select two active business accounts.');
        return false;
      }
      const transferLabel = `${fromAcc.name} → ${toAcc.name}`;
      const bizWsId = activeBusiness.id;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(fromAcc.id) || !isNumericDbId(toAcc.id)) {
          toast.error('Cannot transfer between unsynchronized accounts.');
          return false;
        }
        try {
          await financeApiClient.createTransfer(
            {
              fromAccountId: fromAcc.id,
              toAccountId: toAcc.id,
              amount: cleanAmt,
              transferDate: input.date,
              notes: input.notes?.trim() || undefined,
            },
            bizWsId
          );
          await loadBusinessWorkspacesFromApi();
          toast.success(
            `Transferred ${formatBusinessCurrency(cleanAmt, activeBusiness.currency)} (${transferLabel}) — excluded from P&L`
          );
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to record internal transfer');
          return false;
        }
      }

      updateActiveBusiness((company) => {
        const transferTx: BusinessTransaction = {
          id: `btr-${Date.now()}`,
          companyId: company.id,
          date: input.date,
          dateLabel: input.date,
          description: `Internal Transfer: ${fromAcc.name} → ${toAcc.name}`,
          counterparty: toAcc.name,
          category: 'Internal Transfer',
          amount: cleanAmt,
          type: 'transfer',
          accountId: fromAcc.id,
          accountName: fromAcc.name,
          transferToAccountName: toAcc.name,
          isInternalTransfer: true,
          status: 'cleared',
          notes: input.notes?.trim() || undefined,
        };

        return {
          ...company,
          accounts: company.accounts.map((acc) => {
            if (acc.id === fromAcc.id) {
              return { ...acc, balance: roundBizMoney(acc.balance - cleanAmt) };
            }
            if (acc.id === toAcc.id) {
              return { ...acc, balance: roundBizMoney(acc.balance + cleanAmt) };
            }
            return acc;
          }),
          transactions: [transferTx, ...company.transactions],
        };
      });

      toast.success(
        `Transferred ${formatBusinessCurrency(cleanAmt, activeBusiness.currency)} (${transferLabel}) — excluded from P&L`
      );
      return true;
    },
    [
      activeBusiness.accounts,
      activeBusiness.currency,
      activeBusiness.id,
      loadBusinessWorkspacesFromApi,
      personalDataSource,
      updateActiveBusiness,
    ]
  );

  const addBusinessTransactionAttachment = useCallback(
    async (
      txId: string,
      attachment: Omit<BusinessAttachment, 'id' | 'uploadedAt'>
    ): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      const cleanPayload = {
        fileName: attachment.fileName.trim(),
        mimeType: attachment.mimeType,
        fileSizeBytes: attachment.fileSizeBytes,
        storageUrl: attachment.storageUrl.trim(),
      };

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(txId)) {
          toast.error('Cannot attach receipt to an unsynchronized transaction.');
          return false;
        }
        try {
          const res = await financeApiClient.addTransactionAttachment(
            txId,
            cleanPayload,
            bizWsId
          );
          const rawAtt = (res.data ?? {}) as Record<string, unknown>;
          const created: BusinessAttachment = {
            id: String(rawAtt.id ?? `batt-${Date.now()}`),
            fileName: String(rawAtt.fileName ?? cleanPayload.fileName),
            mimeType: String(rawAtt.mimeType ?? cleanPayload.mimeType),
            fileSizeBytes: Number(rawAtt.fileSizeBytes ?? cleanPayload.fileSizeBytes),
            storageUrl: String(rawAtt.storageUrl ?? cleanPayload.storageUrl),
            uploadedAt: String(rawAtt.createdAt ?? new Date().toISOString()).slice(0, 10),
          };
          updateActiveBusiness((company) => ({
            ...company,
            transactions: company.transactions.map((tx) =>
              tx.id === txId
                ? { ...tx, attachments: [...(tx.attachments ?? []), created] }
                : tx
            ),
          }));
          toast.success(`Attached receipt "${created.fileName}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to attach receipt');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        transactions: company.transactions.map((tx) =>
          tx.id === txId
            ? {
                ...tx,
                attachments: [
                  ...(tx.attachments ?? []),
                  {
                    ...cleanPayload,
                    id: `batt-${Date.now()}`,
                    uploadedAt: new Date().toISOString().slice(0, 10),
                  },
                ],
              }
            : tx
        ),
      }));
      toast.success(`Attached receipt "${cleanPayload.fileName}"`);
      return true;
    },
    [activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const deleteBusinessTransaction = useCallback(
    async (txId: string): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(txId)) {
          toast.error('Cannot archive an unsynchronized business transaction.');
          return false;
        }
        try {
          await financeApiClient.archiveTransaction(txId, bizWsId);
          await loadBusinessWorkspacesFromApi();
          toast.success('Archived business transaction & reversed account balance');
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to archive business transaction');
          return false;
        }
      }

      updateActiveBusiness((company) => {
        const target = company.transactions.find((t) => t.id === txId);
        if (!target) return company;

        const nextAccounts = company.accounts.map((acc) => {
          if (target.isInternalTransfer || target.type === 'transfer') {
            if (acc.name === target.accountName) {
              return { ...acc, balance: roundBizMoney(acc.balance + target.amount) };
            }
            if (acc.name === target.transferToAccountName) {
              return { ...acc, balance: roundBizMoney(acc.balance - target.amount) };
            }
            return acc;
          }
          if (acc.name === target.accountName) {
            const reverseDelta = target.type === 'income' ? -target.amount : target.amount;
            return { ...acc, balance: roundBizMoney(acc.balance + reverseDelta) };
          }
          return acc;
        });

        return {
          ...company,
          accounts: nextAccounts,
          transactions: company.transactions.filter((t) => t.id !== txId),
        };
      });
      toast.success('Removed business transaction & reconciled account balance');
      return true;
    },
    [activeBusiness.id, loadBusinessWorkspacesFromApi, personalDataSource, updateActiveBusiness]
  );

  const addBusinessParty = useCallback(
    async (input: {
      name: string;
      organization: string;
      email: string;
      phone?: string;
      address?: string;
      paymentTermsDays?: number;
      role: 'customer' | 'vendor';
      gstin: string;
    }): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      const cleanName = input.name.trim();
      const cleanOrg = input.organization.trim() || cleanName;
      const cleanEmail = input.email.trim();
      const cleanGstin = input.gstin.trim();

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        try {
          const payload =
            input.role === 'customer'
              ? {
                  name: cleanName,
                  companyName: cleanOrg,
                  email: cleanEmail || undefined,
                  phone: input.phone?.trim() || undefined,
                  taxId: cleanGstin && cleanGstin !== 'Unregistered' ? cleanGstin : undefined,
                  billingAddress: input.address?.trim() || undefined,
                  currencyCode: activeBusiness.currency,
                }
              : {
                  name: cleanName,
                  companyName: cleanOrg,
                  email: cleanEmail || undefined,
                  phone: input.phone?.trim() || undefined,
                  taxId: cleanGstin && cleanGstin !== 'Unregistered' ? cleanGstin : undefined,
                  paymentTermsDays: input.paymentTermsDays ?? 30,
                  currencyCode: activeBusiness.currency,
                };
          const res =
            input.role === 'customer'
              ? await financeApiClient.createCustomer(payload, bizWsId)
              : await financeApiClient.createVendor(payload, bizWsId);
          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Contact creation did not return a database record.');
          }
          const persisted = mapApiBusinessParty(
            res.data as Record<string, unknown>,
            input.role,
            bizWsId
          );
          updateActiveBusiness((company) => ({
            ...company,
            parties: [persisted, ...company.parties],
          }));
          toast.success(`Added ${input.role} "${persisted.organization || persisted.name}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : `Failed to create ${input.role}`);
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        parties: [
          {
            id: `bp-${Date.now()}`,
            companyId: company.id,
            name: cleanName,
            organization: cleanOrg,
            email: cleanEmail,
            phone: input.phone?.trim() || undefined,
            address: input.address?.trim() || undefined,
            paymentTermsDays: input.paymentTermsDays ?? (input.role === 'vendor' ? 30 : undefined),
            role: input.role,
            gstin: cleanGstin || 'Unregistered',
            volume: 0,
            status: 'active',
          },
          ...company.parties,
        ],
      }));
      toast.success(`Added ${input.role === 'customer' ? 'customer' : 'vendor'} "${cleanOrg}"`);
      return true;
    },
    [activeBusiness.currency, activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const updateBusinessParty = useCallback(
    async (
      partyId: string,
      patch: Partial<Omit<BusinessParty, 'id' | 'companyId'>>
    ): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      const existing = activeBusiness.parties.find((p) => p.id === partyId);
      if (!existing) return false;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(partyId)) {
          toast.error('Cannot update an unsynchronized contact.');
          return false;
        }
        try {
          const payload: Record<string, unknown> = {
            name: patch.name?.trim(),
            companyName: patch.organization?.trim(),
            email: patch.email?.trim() || undefined,
            phone: patch.phone?.trim() || undefined,
            taxId:
              patch.gstin && patch.gstin.trim() !== 'Unregistered'
                ? patch.gstin.trim()
                : undefined,
            isActive: patch.status ? patch.status === 'active' : undefined,
          };
          if (existing.role === 'customer') {
            payload.billingAddress = patch.address?.trim() || undefined;
            await financeApiClient.updateCustomer(partyId, payload, bizWsId);
          } else {
            payload.paymentTermsDays = patch.paymentTermsDays;
            await financeApiClient.updateVendor(partyId, payload, bizWsId);
          }
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update contact');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        parties: company.parties.map((p) => (p.id === partyId ? { ...p, ...patch } : p)),
      }));
      toast.success('Contact details updated');
      return true;
    },
    [activeBusiness.id, activeBusiness.parties, personalDataSource, updateActiveBusiness]
  );

  const addBusinessProduct = useCallback(
    async (input: {
      sku: string;
      name: string;
      description?: string;
      type: BusinessProduct['type'];
      unitPrice: number;
      gstRate: number;
      active?: boolean;
    }): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      const cleanSku = input.sku.trim().toUpperCase();
      const cleanName = input.name.trim();
      const cleanPrice = roundBizMoney(input.unitPrice);

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        const apiItemType =
          input.type === 'Product'
            ? 'PRODUCT'
            : input.type === 'SaaS'
              ? 'SUBSCRIPTION'
              : 'SERVICE';
        try {
          const res = await financeApiClient.createProduct(
            {
              sku: cleanSku,
              name: cleanName,
              description: input.description?.trim() || undefined,
              itemType: apiItemType,
              unitPrice: cleanPrice,
              taxRatePct: input.gstRate,
              currencyCode: activeBusiness.currency,
              isActive: input.active ?? true,
            },
            bizWsId
          );
          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Product creation did not return a database record.');
          }
          const persisted = mapApiBusinessProduct(res.data as Record<string, unknown>, bizWsId);
          updateActiveBusiness((company) => ({
            ...company,
            products: [persisted, ...company.products],
          }));
          toast.success(`Added ${input.type.toLowerCase()} "${persisted.name}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to create catalog item');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        products: [
          {
            id: `prod-${Date.now()}`,
            companyId: company.id,
            sku: cleanSku,
            name: cleanName,
            description: input.description?.trim() || undefined,
            type: input.type,
            unitPrice: cleanPrice,
            monthlyUnits: 0,
            gstRate: input.gstRate,
            active: input.active ?? true,
          },
          ...company.products,
        ],
      }));
      toast.success(`Added ${input.type.toLowerCase()} "${cleanName}"`);
      return true;
    },
    [activeBusiness.currency, activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const updateBusinessProduct = useCallback(
    async (
      productId: string,
      patch: Partial<Omit<BusinessProduct, 'id' | 'companyId'>>
    ): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(productId)) {
          toast.error('Cannot update an unsynchronized catalog item.');
          return false;
        }
        try {
          await financeApiClient.updateProduct(
            productId,
            {
              sku: patch.sku?.trim().toUpperCase(),
              name: patch.name?.trim(),
              description: patch.description?.trim(),
              itemType:
                patch.type === 'Product'
                  ? 'PRODUCT'
                  : patch.type === 'SaaS'
                    ? 'SUBSCRIPTION'
                    : patch.type === 'Service'
                      ? 'SERVICE'
                      : undefined,
              unitPrice: patch.unitPrice !== undefined ? roundBizMoney(patch.unitPrice) : undefined,
              taxRatePct: patch.gstRate,
              isActive: patch.active,
            },
            bizWsId
          );
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update catalog item');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        products: company.products.map((p) => (p.id === productId ? { ...p, ...patch } : p)),
      }));
      toast.success('Catalog item updated');
      return true;
    },
    [activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const toggleBusinessProductActive = useCallback(
    async (productId: string): Promise<boolean> => {
      const target = activeBusiness.products.find((p) => p.id === productId);
      if (!target) return false;
      const nextActive = !target.active;
      const bizWsId = activeBusiness.id;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(productId)) {
          toast.error('Cannot update an unsynchronized catalog item.');
          return false;
        }
        try {
          await financeApiClient.updateProduct(productId, { isActive: nextActive }, bizWsId);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to toggle catalog status');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        products: company.products.map((p) =>
          p.id === productId ? { ...p, active: nextActive } : p
        ),
      }));
      return true;
    },
    [activeBusiness.id, activeBusiness.products, personalDataSource, updateActiveBusiness]
  );

  const addCompanyInvoice = useCallback(
    async (input: CreateInvoiceInput): Promise<boolean> => {
      const todayIso = new Date().toISOString().slice(0, 10);
      const issueDate = input.issueDate || todayIso;

      const rawItems =
        input.items && input.items.length > 0
          ? input.items
          : [
              {
                description: `Services for ${input.clientName}`,
                quantity: 1,
                unitPrice: input.amount ?? 0,
                taxRatePct: 0,
              },
            ];

      const totals = computeInvoiceLineTotals(rawItems, input.discountTotal ?? 0, 0);
      const bizWsId = activeBusiness.id;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        try {
          let resolvedCustomerId =
            input.customerId && isNumericDbId(input.customerId) ? input.customerId : undefined;
          if (!resolvedCustomerId) {
            const existingCustomer = activeBusiness.parties.find(
              (p) =>
                p.role === 'customer' &&
                isNumericDbId(p.id) &&
                (p.organization.toLowerCase() === input.clientName.trim().toLowerCase() ||
                  p.name.toLowerCase() === input.clientName.trim().toLowerCase())
            );
            if (existingCustomer) {
              resolvedCustomerId = existingCustomer.id;
            } else {
              const custRes = await financeApiClient.createCustomer(
                {
                  name: input.clientName.trim(),
                  companyName: input.clientName.trim(),
                  currencyCode: activeBusiness.currency,
                },
                bizWsId
              );
              const rawCust = (custRes.data ?? {}) as Record<string, unknown>;
              if (!rawCust.id || !isNumericDbId(String(rawCust.id))) {
                throw new Error('Could not resolve a customer record for this invoice.');
              }
              resolvedCustomerId = String(rawCust.id);
            }
          }

          await financeApiClient.createInvoice(
            {
              customerId: resolvedCustomerId,
              invoiceNumber: input.invoiceNumber.trim(),
              issueDate,
              dueDate: input.dueDate,
              currencyCode: activeBusiness.currency,
              discountTotal: roundBizMoney(input.discountTotal ?? 0),
              status: 'SENT',
              notes: input.notes?.trim() || undefined,
              items: rawItems.map((it) => ({
                productId: it.productId && isNumericDbId(it.productId) ? it.productId : undefined,
                description: it.description.trim(),
                quantity: it.quantity,
                unitPrice: roundBizMoney(it.unitPrice),
                taxRatePct: it.taxRatePct,
              })),
            },
            bizWsId
          );
          await loadBusinessWorkspacesFromApi();
          toast.success(
            `Issued invoice ${input.invoiceNumber} (${formatBusinessCurrency(totals.totalAmount, activeBusiness.currency)})`
          );
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to create invoice');
          return false;
        }
      }

      const items: InvoiceLineItem[] = rawItems.map((item, idx) => ({
        id: `li-${Date.now()}-${idx}`,
        productId: item.productId,
        description: item.description.trim(),
        quantity: item.quantity,
        unitPrice: roundBizMoney(item.unitPrice),
        taxRatePct: item.taxRatePct,
        lineTotal: totals.lineTotals[idx],
      }));

      const status = classifyCompanyInvoiceStatus(totals.totalAmount, 0, input.dueDate);

      updateActiveBusiness((company) => {
        const matchedCustomer = company.parties.find(
          (p) =>
            p.role === 'customer' &&
            (p.id === input.customerId ||
              p.organization.toLowerCase() === input.clientName.toLowerCase())
        );

        const created: CompanyInvoice = {
          id: `binv-${Date.now()}`,
          companyId: company.id,
          invoiceNumber: input.invoiceNumber.trim(),
          customerId: matchedCustomer?.id ?? input.customerId,
          clientName: matchedCustomer?.organization ?? input.clientName.trim(),
          clientEmail: matchedCustomer?.email,
          clientGstin: matchedCustomer?.gstin,
          clientAddress: matchedCustomer?.address,
          issueDate,
          dueDate: input.dueDate,
          dueLabel: status === 'overdue' ? 'Overdue' : `Due ${input.dueDate}`,
          items,
          subtotal: totals.subtotal,
          discountTotal: totals.discountTotal,
          taxTotal: totals.taxTotal,
          amount: totals.totalAmount,
          amountPaid: 0,
          balanceDue: totals.balanceDue,
          status,
          notes: input.notes?.trim() || undefined,
        };
        return { ...company, invoices: [created, ...company.invoices] };
      });
      toast.success(
        `Issued invoice ${input.invoiceNumber} (${formatBusinessCurrency(totals.totalAmount, activeBusiness.currency)})`
      );
      return true;
    },
    [
      activeBusiness.currency,
      activeBusiness.id,
      activeBusiness.parties,
      loadBusinessWorkspacesFromApi,
      personalDataSource,
      updateActiveBusiness,
    ]
  );

  const updateCompanyInvoice = useCallback(
    async (
      invoiceId: string,
      patch: {
        invoiceNumber?: string;
        customerId?: string;
        clientName?: string;
        issueDate?: string;
        dueDate?: string;
        discountTotal?: number;
        notes?: string;
        items?: Omit<InvoiceLineItem, 'id' | 'lineTotal'>[];
      }
    ): Promise<boolean> => {
      const existing = activeBusiness.invoices.find((i) => i.id === invoiceId);
      if (!existing) return false;
      if (existing.status === 'paid') {
        toast.error('Paid invoices are finalized and cannot be modified.');
        return false;
      }

      const rawItems = patch.items ?? existing.items;
      const discount = patch.discountTotal ?? existing.discountTotal;
      const totals = computeInvoiceLineTotals(rawItems, discount, existing.amountPaid);

      if (totals.totalAmount < existing.amountPaid) {
        toast.error('Invoice total cannot be reduced below the amount already paid.');
        return false;
      }

      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(invoiceId)) {
          toast.error('Cannot update an unsynchronized invoice.');
          return false;
        }
        try {
          const payload: Record<string, unknown> = {
            invoiceNumber: patch.invoiceNumber?.trim() || undefined,
            customerId: patch.customerId && isNumericDbId(patch.customerId) ? patch.customerId : undefined,
            issueDate: patch.issueDate || undefined,
            dueDate: patch.dueDate || undefined,
            discountTotal: patch.discountTotal !== undefined ? roundBizMoney(patch.discountTotal) : undefined,
            notes: patch.notes !== undefined ? patch.notes.trim() || null : undefined,
          };
          if (patch.items) {
            payload.items = patch.items.map((it) => ({
              productId: it.productId && isNumericDbId(it.productId) ? it.productId : undefined,
              description: it.description.trim(),
              quantity: it.quantity,
              unitPrice: roundBizMoney(it.unitPrice),
              taxRatePct: it.taxRatePct,
            }));
          }
          await financeApiClient.updateInvoice(invoiceId, payload, bizWsId);
          await loadBusinessWorkspacesFromApi();
          toast.success('Invoice updated');
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update invoice');
          return false;
        }
      }

      const nextDueDate = patch.dueDate ?? existing.dueDate;
      const nextStatus = classifyCompanyInvoiceStatus(
        totals.totalAmount,
        existing.amountPaid,
        nextDueDate
      );

      const nextItems: InvoiceLineItem[] = rawItems.map((item, idx) => ({
        id: 'id' in item && typeof item.id === 'string' ? item.id : `li-${Date.now()}-${idx}`,
        productId: item.productId,
        description: item.description.trim(),
        quantity: item.quantity,
        unitPrice: roundBizMoney(item.unitPrice),
        taxRatePct: item.taxRatePct,
        lineTotal: totals.lineTotals[idx],
      }));

      updateActiveBusiness((company) => ({
        ...company,
        invoices: company.invoices.map((inv) =>
          inv.id === invoiceId
            ? {
                ...inv,
                invoiceNumber: patch.invoiceNumber?.trim() || inv.invoiceNumber,
                customerId: patch.customerId ?? inv.customerId,
                clientName: patch.clientName?.trim() || inv.clientName,
                issueDate: patch.issueDate ?? inv.issueDate,
                dueDate: nextDueDate,
                dueLabel:
                  nextStatus === 'partially_paid'
                    ? 'Partially Paid'
                    : nextStatus === 'overdue'
                      ? 'Overdue'
                      : `Due ${nextDueDate}`,
                items: nextItems,
                subtotal: totals.subtotal,
                discountTotal: totals.discountTotal,
                taxTotal: totals.taxTotal,
                amount: totals.totalAmount,
                balanceDue: totals.balanceDue,
                status: nextStatus,
                notes: patch.notes !== undefined ? patch.notes.trim() || undefined : inv.notes,
              }
            : inv
        ),
      }));

      toast.success('Invoice updated');
      return true;
    },
    [
      activeBusiness.id,
      activeBusiness.invoices,
      loadBusinessWorkspacesFromApi,
      personalDataSource,
      updateActiveBusiness,
    ]
  );

  /**
   * Records a real partial or full payment against an invoice.
   * Invoices are NEVER marked 'paid' without a recorded payment covering the full balance.
   */
  const recordInvoicePayment = useCallback(
    async (input: {
      invoiceId: string;
      amount: number;
      date: string;
      method: BusinessPaymentMethod;
      accountId: string;
      referenceNo?: string;
      notes?: string;
    }): Promise<boolean> => {
      const targetInv = activeBusiness.invoices.find((i) => i.id === input.invoiceId);
      if (!targetInv) {
        toast.error('Invoice not found in active company workspace.');
        return false;
      }
      if (targetInv.status === 'paid' || targetInv.balanceDue <= 0) {
        toast.error('This invoice is already paid in full.');
        return false;
      }
      const cleanAmt = roundBizMoney(input.amount);
      if (cleanAmt <= 0) {
        toast.error('Payment amount must be greater than zero.');
        return false;
      }
      if (cleanAmt > roundBizMoney(targetInv.balanceDue + 0.01)) {
        toast.error(
          `Payment exceeds remaining balance (${formatBusinessCurrency(targetInv.balanceDue, activeBusiness.currency)}).`
        );
        return false;
      }

      const depositAcc =
        activeBusiness.accounts.find((a) => a.id === input.accountId && !a.archived) ??
        activeBusiness.accounts.find((a) => !a.archived);
      if (!depositAcc) {
        toast.error('Please add an active business bank or cash account first.');
        return false;
      }

      const nextPaid = roundBizMoney(Math.min(targetInv.amount, targetInv.amountPaid + cleanAmt));
      const nextDue = roundBizMoney(Math.max(0, targetInv.amount - nextPaid));
      const nextStatus = nextDue <= 0 ? 'paid' : 'partially_paid';

      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(targetInv.id) || !isNumericDbId(depositAcc.id)) {
          toast.error('Invoice or deposit account is not synchronized with the database.');
          return false;
        }
        try {
          await financeApiClient.createPayment(
            {
              invoiceId: targetInv.id,
              accountId: depositAcc.id,
              direction: 'INBOUND',
              paymentMethod: toApiPaymentMethod(input.method),
              amount: cleanAmt,
              paymentDate: input.date,
              referenceNo: input.referenceNo?.trim() || undefined,
              notes: input.notes?.trim() || undefined,
            },
            bizWsId
          );
          await loadBusinessWorkspacesFromApi();
          toast.success(
            nextStatus === 'paid'
              ? `Recorded full payment of ${formatBusinessCurrency(cleanAmt, activeBusiness.currency)} for ${targetInv.invoiceNumber}`
              : `Recorded partial payment of ${formatBusinessCurrency(cleanAmt, activeBusiness.currency)} for ${targetInv.invoiceNumber} (Balance: ${formatBusinessCurrency(nextDue, activeBusiness.currency)})`
          );
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to record invoice payment');
          return false;
        }
      }

      updateActiveBusiness((company) => {
        const paymentRecord: BusinessPayment = {
          id: `bpay-${Date.now()}`,
          companyId: company.id,
          invoiceId: targetInv.id,
          referenceLabel: targetInv.invoiceNumber,
          counterparty: targetInv.clientName,
          direction: 'inbound',
          amount: cleanAmt,
          date: input.date,
          method: input.method,
          accountName: depositAcc.name,
          referenceNo: input.referenceNo?.trim() || undefined,
          notes: input.notes?.trim() || undefined,
        };

        const settlementTx: BusinessTransaction = {
          id: `btx-pay-${Date.now()}`,
          companyId: company.id,
          date: input.date,
          dateLabel: input.date,
          description:
            nextStatus === 'paid'
              ? `Invoice Payment ${targetInv.invoiceNumber} (Full)`
              : `Partial Payment ${targetInv.invoiceNumber}`,
          counterparty: targetInv.clientName,
          category: 'Client Revenue',
          amount: cleanAmt,
          type: 'income',
          accountId: depositAcc.id,
          accountName: depositAcc.name,
          isInternalTransfer: false,
          status: 'cleared',
          notes: input.referenceNo ? `Ref: ${input.referenceNo}` : input.notes,
        };

        return {
          ...company,
          invoices: company.invoices.map((inv) =>
            inv.id === targetInv.id
              ? {
                  ...inv,
                  amountPaid: nextPaid,
                  balanceDue: nextDue,
                  status: nextStatus,
                  dueLabel: nextStatus === 'paid' ? 'Paid in full' : 'Partially Paid',
                }
              : inv
          ),
          payments: [paymentRecord, ...company.payments],
          accounts: company.accounts.map((acc) =>
            acc.id === depositAcc.id
              ? { ...acc, balance: roundBizMoney(acc.balance + cleanAmt) }
              : acc
          ),
          transactions: [settlementTx, ...company.transactions],
        };
      });

      toast.success(
        nextStatus === 'paid'
          ? `Recorded full payment of ${formatBusinessCurrency(cleanAmt, activeBusiness.currency)} for ${targetInv.invoiceNumber}`
          : `Recorded partial payment of ${formatBusinessCurrency(cleanAmt, activeBusiness.currency)} for ${targetInv.invoiceNumber} (Balance: ${formatBusinessCurrency(nextDue, activeBusiness.currency)})`
      );
      return true;
    },
    [
      activeBusiness.accounts,
      activeBusiness.currency,
      activeBusiness.id,
      activeBusiness.invoices,
      loadBusinessWorkspacesFromApi,
      personalDataSource,
      updateActiveBusiness,
    ]
  );

  const addBusinessBill = useCallback(
    async (input: {
      entryType: BusinessBillEntryType;
      vendorId?: string;
      vendorName: string;
      title: string;
      category: string;
      referenceNo?: string;
      amount: number;
      dueDate: string;
      autopay?: boolean;
      notes?: string;
    }): Promise<boolean> => {
      const meta = computeBillDueMeta(input.dueDate, 'upcoming');
      const bizWsId = activeBusiness.id;
      const cleanAmt = roundBizMoney(input.amount);
      const matchedVendor = activeBusiness.parties.find(
        (p) =>
          p.role === 'vendor' &&
          (p.id === input.vendorId ||
            p.name.toLowerCase() === input.vendorName.toLowerCase() ||
            p.organization.toLowerCase() === input.vendorName.toLowerCase())
      );

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        const catId =
          businessCategoryIdsRef.current[bizWsId]?.[
            `EXPENSE:${input.category.trim().toLowerCase()}`
          ];
        try {
          await financeApiClient.createBill(
            {
              entryType: input.entryType === 'purchase' ? 'PURCHASE' : 'VENDOR_BILL',
              vendorId: matchedVendor && isNumericDbId(matchedVendor.id) ? matchedVendor.id : undefined,
              categoryId: catId && isNumericDbId(catId) ? catId : undefined,
              referenceNo: input.referenceNo?.trim() || undefined,
              title: input.title.trim(),
              providerName: input.vendorName.trim(),
              amount: cleanAmt,
              currencyCode: activeBusiness.currency,
              dueDate: input.dueDate,
              recurrence: 'ONCE',
              autopay: input.autopay ?? false,
              notes: input.notes?.trim() || undefined,
            },
            bizWsId
          );
          await loadBusinessWorkspacesFromApi();
          toast.success(
            `Added ${input.entryType === 'purchase' ? 'purchase entry' : 'vendor bill'}: ${input.title.trim()}`
          );
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to create vendor bill');
          return false;
        }
      }

      updateActiveBusiness((company) => {
        const localVendor = company.parties.find(
          (p) =>
            p.role === 'vendor' &&
            (p.id === input.vendorId ||
              p.name.toLowerCase() === input.vendorName.toLowerCase() ||
              p.organization.toLowerCase() === input.vendorName.toLowerCase())
        );

        const created: BusinessBill = {
          id: `bbill-${Date.now()}`,
          companyId: company.id,
          vendorId: localVendor?.id ?? input.vendorId,
          entryType: input.entryType,
          referenceNo: input.referenceNo?.trim() || undefined,
          title: input.title.trim(),
          vendorName: localVendor?.name ?? input.vendorName.trim(),
          category: input.category,
          dueDate: input.dueDate,
          dueLabel: meta.dueLabel,
          amount: cleanAmt,
          status: meta.status,
          autopay: input.autopay ?? false,
          notes: input.notes?.trim() || undefined,
        };

        return {
          ...company,
          bills: [created, ...company.bills],
        };
      });
      toast.success(
        `Added ${input.entryType === 'purchase' ? 'purchase entry' : 'vendor bill'}: ${input.title.trim()}`
      );
      return true;
    },
    [
      activeBusiness.currency,
      activeBusiness.id,
      activeBusiness.parties,
      loadBusinessWorkspacesFromApi,
      personalDataSource,
      updateActiveBusiness,
    ]
  );

  const updateBusinessBill = useCallback(
    async (
      billId: string,
      patch: Partial<Omit<BusinessBill, 'id' | 'companyId'>>
    ): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      const existing = activeBusiness.bills.find((b) => b.id === billId);
      if (!existing) return false;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(billId)) {
          toast.error('Cannot update an unsynchronized vendor bill.');
          return false;
        }
        try {
          const payload: Record<string, unknown> = {
            entryType:
              patch.entryType === 'purchase'
                ? 'PURCHASE'
                : patch.entryType === 'vendor_bill'
                  ? 'VENDOR_BILL'
                  : undefined,
            referenceNo: patch.referenceNo?.trim() || undefined,
            title: patch.title?.trim(),
            providerName: patch.vendorName?.trim(),
            autopay: patch.autopay,
            notes: patch.notes !== undefined ? patch.notes.trim() || null : undefined,
          };
          if (existing.status !== 'paid') {
            if (patch.amount !== undefined) payload.amount = roundBizMoney(patch.amount);
            if (patch.dueDate) payload.dueDate = patch.dueDate;
          }
          await financeApiClient.updateBill(billId, payload, bizWsId);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update vendor bill');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        bills: company.bills.map((b) => (b.id === billId ? { ...b, ...patch } : b)),
      }));
      toast.success('Vendor bill updated');
      return true;
    },
    [activeBusiness.bills, activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const deleteBusinessBill = useCallback(
    async (billId: string): Promise<boolean> => {
      const target = activeBusiness.bills.find((b) => b.id === billId);
      if (!target) return false;
      if (target.status === 'paid') {
        toast.error('Paid vendor bills cannot be deleted.');
        return false;
      }
      const bizWsId = activeBusiness.id;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(billId)) {
          toast.error('Cannot remove an unsynchronized vendor bill.');
          return false;
        }
        try {
          await financeApiClient.deleteBill(billId, bizWsId);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to remove vendor bill');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        bills: company.bills.filter((b) => b.id !== billId),
      }));
      toast.success('Removed vendor bill entry');
      return true;
    },
    [activeBusiness.bills, activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const payBusinessBill = useCallback(
    async (
      billId: string,
      options?: {
        accountId?: string;
        method?: BusinessPaymentMethod;
        paymentDate?: string;
        referenceNo?: string;
      }
    ): Promise<boolean> => {
      const target = activeBusiness.bills.find((b) => b.id === billId);
      if (!target) return false;
      if (target.status === 'paid') {
        toast.error('This vendor bill has already been paid.');
        return false;
      }

      const payAcc =
        activeBusiness.accounts.find((a) => a.id === options?.accountId && !a.archived) ??
        activeBusiness.accounts.find((a) => !a.archived) ??
        activeBusiness.accounts[0];
      const payDate = options?.paymentDate || new Date().toISOString().slice(0, 10);
      const payMethod: BusinessPaymentMethod = options?.method ?? 'Bank Transfer';
      const bizWsId = activeBusiness.id;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(billId) || !payAcc || !isNumericDbId(payAcc.id)) {
          toast.error('Bill or payment account is not synchronized with the database.');
          return false;
        }
        try {
          await financeApiClient.payBill(
            billId,
            {
              accountId: payAcc.id,
              paymentMethod: toApiPaymentMethod(payMethod),
              paymentDate: payDate,
              referenceNo: options?.referenceNo?.trim() || undefined,
            },
            bizWsId
          );
          await loadBusinessWorkspacesFromApi();
          toast.success(
            `Recorded vendor payment for ${target.title} (${formatBusinessCurrency(target.amount, activeBusiness.currency)})`
          );
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to pay vendor bill');
          return false;
        }
      }

      updateActiveBusiness((company) => {
        const nextBills = company.bills.map((b) =>
          b.id === billId
            ? {
                ...b,
                status: 'paid' as const,
                dueLabel: 'Paid',
                paidDate: payDate,
                paidAccountName: payAcc?.name,
              }
            : b
        );
        const nextAccounts = company.accounts.map((acc) =>
          payAcc && acc.id === payAcc.id
            ? { ...acc, balance: roundBizMoney(acc.balance - target.amount) }
            : acc
        );
        const billTx: BusinessTransaction = {
          id: `btx-bill-${Date.now()}`,
          companyId: company.id,
          date: payDate,
          dateLabel: payDate,
          description: `${target.entryType === 'purchase' ? 'Purchase Payment' : 'Vendor Bill'}: ${target.title}`,
          counterparty: target.vendorName,
          category: target.category,
          amount: target.amount,
          type: 'expense',
          accountId: payAcc?.id,
          accountName: payAcc?.name ?? 'Business Account',
          isInternalTransfer: false,
          status: 'cleared',
          notes: options?.referenceNo ? `Ref: ${options.referenceNo}` : undefined,
        };
        const paymentRecord: BusinessPayment = {
          id: `bpay-bill-${Date.now()}`,
          companyId: company.id,
          billId: target.id,
          referenceLabel: target.referenceNo || target.title,
          counterparty: target.vendorName,
          direction: 'outbound',
          amount: target.amount,
          date: payDate,
          method: payMethod,
          accountName: payAcc?.name ?? 'Business Account',
          referenceNo: options?.referenceNo?.trim() || undefined,
        };

        return {
          ...company,
          bills: nextBills,
          accounts: nextAccounts,
          payments: [paymentRecord, ...company.payments],
          transactions: [billTx, ...company.transactions],
        };
      });

      toast.success(
        `Recorded vendor payment for ${target.title} (${formatBusinessCurrency(target.amount, activeBusiness.currency)})`
      );
      return true;
    },
    [
      activeBusiness.accounts,
      activeBusiness.bills,
      activeBusiness.currency,
      activeBusiness.id,
      loadBusinessWorkspacesFromApi,
      personalDataSource,
      updateActiveBusiness,
    ]
  );

  const toggleBusinessBillAutopay = useCallback(
    async (billId: string): Promise<boolean> => {
      const target = activeBusiness.bills.find((b) => b.id === billId);
      if (!target) return false;
      const nextAutopay = !target.autopay;
      const bizWsId = activeBusiness.id;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(billId)) {
          toast.error('Cannot update autopay on an unsynchronized vendor bill.');
          return false;
        }
        try {
          await financeApiClient.updateBill(billId, { autopay: nextAutopay }, bizWsId);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to toggle autopay');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        bills: company.bills.map((b) =>
          b.id === billId ? { ...b, autopay: nextAutopay } : b
        ),
      }));
      return true;
    },
    [activeBusiness.bills, activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const contributeBusinessGoal = useCallback(
    (goalId: string, amount: number) => {
      let goalTitle = 'Goal';
      updateActiveBusiness((company) => ({
        ...company,
        goals: company.goals.map((g) => {
          if (g.id !== goalId) return g;
          goalTitle = g.title;
          return { ...g, currentAmount: Math.min(g.targetAmount, g.currentAmount + amount) };
        }),
      }));
      toast.success(`Allocated ${formatINR(amount)} toward ${goalTitle}`);
    },
    [updateActiveBusiness]
  );

  const addBusinessBudget = useCallback(
    async (input: {
      name: string;
      scope: BusinessBudgetScope;
      scopeLabel: string;
      category: string;
      monthlyLimit: number;
    }): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      const cleanName = input.name.trim();
      const cleanScopeLabel = input.scopeLabel.trim() || cleanName;
      const cleanLimit = roundBizMoney(input.monthlyLimit);

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        const apiKind = input.scope === 'revenue_target' ? 'INCOME' : 'EXPENSE';
        const catId =
          businessCategoryIdsRef.current[bizWsId]?.[
            `${apiKind}:${input.category.trim().toLowerCase()}`
          ];
        const now = new Date();
        const ym = now.toISOString().slice(0, 7);
        const periodStart = `${ym}-01`;
        const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0))
          .toISOString()
          .slice(0, 10);
        try {
          const res = await financeApiClient.createBudget(
            {
              categoryId: catId && isNumericDbId(catId) ? catId : undefined,
              name: cleanName,
              scope: input.scope.toUpperCase(),
              scopeLabel: cleanScopeLabel,
              periodType: 'MONTHLY',
              periodStart,
              periodEnd,
              limitAmount: cleanLimit,
              currencyCode: activeBusiness.currency,
              alertThresholdPct: 80,
            },
            bizWsId
          );
          if (!res.data || typeof res.data !== 'object') {
            throw new Error('Business budget creation did not return a database record.');
          }
          const persisted = mapApiBusinessBudget(res.data as Record<string, unknown>, bizWsId);
          updateActiveBusiness((company) => ({
            ...company,
            budgets: [persisted, ...company.budgets],
          }));
          toast.success(`Created ${input.scope.replace('_', ' ')} budget "${persisted.name}"`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to create business budget');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        budgets: [
          {
            id: `bbdg-${Date.now()}`,
            companyId: company.id,
            name: cleanName,
            scope: input.scope,
            scopeLabel: cleanScopeLabel,
            category: input.category,
            monthlyLimit: cleanLimit,
            spent: 0,
          },
          ...company.budgets,
        ],
      }));
      toast.success(`Created ${input.scope.replace('_', ' ')} budget "${cleanName}"`);
      return true;
    },
    [activeBusiness.currency, activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const updateBusinessBudget = useCallback(
    async (
      budgetId: string,
      patch: Partial<Omit<BusinessBudget, 'id' | 'companyId'>>
    ): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(budgetId)) {
          toast.error('Cannot update an unsynchronized business budget.');
          return false;
        }
        try {
          await financeApiClient.updateBudget(
            budgetId,
            {
              name: patch.name?.trim(),
              scope: patch.scope ? patch.scope.toUpperCase() : undefined,
              scopeLabel: patch.scopeLabel?.trim(),
              limitAmount:
                patch.monthlyLimit !== undefined ? roundBizMoney(patch.monthlyLimit) : undefined,
            },
            bizWsId
          );
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update business budget');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        budgets: company.budgets.map((b) => (b.id === budgetId ? { ...b, ...patch } : b)),
      }));
      toast.success('Business budget updated');
      return true;
    },
    [activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const deleteBusinessBudget = useCallback(
    async (budgetId: string): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(budgetId)) {
          toast.error('Cannot remove an unsynchronized business budget.');
          return false;
        }
        try {
          await financeApiClient.deleteBudget(budgetId, bizWsId);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to delete business budget');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        budgets: company.budgets.filter((b) => b.id !== budgetId),
      }));
      toast.success('Business budget removed');
      return true;
    },
    [activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const updateBusinessBudgetLimit = useCallback(
    async (category: string, newLimit: number): Promise<boolean> => {
      const existing = activeBusiness.budgets.find(
        (b) => b.category.toLowerCase() === category.toLowerCase()
      );
      if (existing) {
        return updateBusinessBudget(existing.id, { monthlyLimit: roundBizMoney(newLimit) });
      }
      return addBusinessBudget({
        name: `${category} Operating Cap`,
        scope: 'operating',
        scopeLabel: category,
        category,
        monthlyLimit: roundBizMoney(newLimit),
      });
    },
    [activeBusiness.budgets, addBusinessBudget, updateBusinessBudget]
  );

  const sendBusinessAiPrompt = useCallback(
    async (prompt: string): Promise<void> => {
      const clean = prompt.trim();
      if (!clean) return;

      const userMsg: BusinessAiMessage = {
        id: `busr-${Date.now()}`,
        role: 'user',
        content: clean,
        timestamp: new Date().toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };

      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        updateActiveBusiness((company) => ({
          ...company,
          aiMessages: [...company.aiMessages, userMsg],
        }));
        setBusinessAiSending(true);
        try {
          const context: BusinessAiContextPayload = {
            scope: 'business',
            workspaceId: bizWsId,
            workspaceName: activeBusiness.name,
            legalName: activeBusiness.legalName || activeBusiness.name,
            currency: activeBusiness.currency,
            gstin: activeBusiness.gstin || null,
            accounts: activeBusiness.accounts
              .filter((a) => !a.archived)
              .map((a) => ({
                id: a.id,
                name: a.name,
                accountType: a.accountType,
                balance: a.balance,
              })),
            transactions: activeBusiness.transactions
              .slice(0, 500)
              .map((t) => ({
                id: t.id,
                date: t.date,
                amount: t.amount,
                type: t.isInternalTransfer ? 'transfer' : t.type,
                category: t.category,
                merchant: t.counterparty,
                description: t.description,
                isInternalTransfer: t.isInternalTransfer,
              })),
            invoices: activeBusiness.invoices.slice(0, 200).map((inv) => ({
              id: inv.id,
              invoiceNumber: inv.invoiceNumber,
              customerName: inv.clientName,
              issueDate: inv.issueDate,
              dueDate: inv.dueDate,
              totalAmount: inv.amount,
              paidAmount: inv.amountPaid,
              balanceDue: inv.balanceDue,
              status: inv.status,
            })),
            vendorBills: activeBusiness.bills.slice(0, 200).map((b) => ({
              id: b.id,
              title: b.title,
              amount: b.amount,
              dueDate: b.dueDate,
              status: b.status,
            })),
            budgets: businessBudgetsLive.map((b) => ({
              id: b.id,
              category: b.category,
              limitAmount: b.monthlyLimit,
              spentAmount: b.actual,
            })),
          };

          const history = activeBusiness.aiMessages
            .filter((m) => !m.id.endsWith('-ai-welcome'))
            .slice(-10)
            .map((m) => ({ role: m.role, content: m.content }));

          const res = await aiApiClient.sendChat({
            message: clean,
            history,
            context,
          });

          const replyMsg: BusinessAiMessage = {
            id: `bai-${Date.now()}`,
            role: 'assistant',
            content: res.reply,
            timestamp: new Date().toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            highlights: res.proposedAction
              ? [
                  {
                    label: `Suggested ${res.proposedAction.category} Cap`,
                    value: formatBusinessCurrency(res.proposedAction.proposedLimit, activeBusiness.currency),
                    tone: 'neutral',
                  },
                ]
              : undefined,
          };
          updateActiveBusiness((company) => ({
            ...company,
            aiMessages: [...company.aiMessages, replyMsg],
          }));
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Business AI CFO could not process your request right now.';
          toast.error(msg);
          updateActiveBusiness((company) => ({
            ...company,
            aiMessages: [
              ...company.aiMessages,
              {
                id: `bai-err-${Date.now()}`,
                role: 'assistant',
                content: `Unable to analyze ${activeBusiness.name} right now: ${msg}`,
                timestamp: new Date().toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              },
            ],
          }));
        } finally {
          setBusinessAiSending(false);
        }
        return;
      }

      const reply = generateBusinessAiReply(clean, {
        company: activeBusiness,
        kpis: businessKpis,
        health: businessHealth,
        expenseSlices: businessExpenseSlices,
      });

      updateActiveBusiness((company) => ({
        ...company,
        aiMessages: [...company.aiMessages, userMsg, reply],
      }));
    },
    [
      activeBusiness,
      businessBudgetsLive,
      businessExpenseSlices,
      businessHealth,
      businessKpis,
      personalDataSource,
      updateActiveBusiness,
    ]
  );

  const inviteBusinessMember = useCallback(
    async (email: string, role: 'Admin' | 'Accountant' | 'Employee'): Promise<boolean> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        toast.error('Please enter a valid work email address.');
        return false;
      }
      const alreadyMember = activeBusiness.team.some(
        (m) => m.email.toLowerCase() === cleanEmail
      );
      if (alreadyMember) {
        toast.error('This user is already an active member of this business workspace.');
        return false;
      }
      const alreadyInvited = activeBusiness.invitations.some(
        (i) => i.email.toLowerCase() === cleanEmail && i.status === 'Pending'
      );
      if (alreadyInvited) {
        toast.error('A pending invitation already exists for this email.');
        return false;
      }

      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        try {
          await financeApiClient.inviteBusinessMember(bizWsId, {
            email: cleanEmail,
            role: toApiMemberRole(role),
          });
          await loadBusinessWorkspacesFromApi();
          toast.success(`Invited ${cleanEmail} as ${role}`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to send invitation');
          return false;
        }
      }

      const today = new Date().toISOString().slice(0, 10);
      const expires = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
      const token = `inv_${Math.random().toString(36).slice(2, 14)}`;

      updateActiveBusiness((company) => ({
        ...company,
        invitations: [
          {
            id: `inv-${Date.now()}`,
            companyId: company.id,
            email: cleanEmail,
            role,
            status: 'Pending',
            token,
            sentAt: today,
            expiresAt: expires,
          },
          ...company.invitations,
        ],
      }));
      toast.success(`Invited ${cleanEmail} as ${role}`);
      return true;
    },
    [
      activeBusiness.id,
      activeBusiness.invitations,
      activeBusiness.team,
      loadBusinessWorkspacesFromApi,
      personalDataSource,
      updateActiveBusiness,
    ]
  );

  const acceptBusinessInvitation = useCallback(
    async (invitationId: string): Promise<boolean> => {
      const inv = activeBusiness.invitations.find((i) => i.id === invitationId);
      if (!inv || inv.status !== 'Pending') return false;
      const bizWsId = activeBusiness.id;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!inv.token) {
          toast.error('Invitation token is unavailable.');
          return false;
        }
        try {
          await financeApiClient.acceptInvitation(inv.token);
          await loadBusinessWorkspacesFromApi();
          toast.success(`Accepted invitation for ${inv.email} (${inv.role})`);
          return true;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to accept invitation');
          return false;
        }
      }

      const derivedName = inv.email
        .split('@')[0]
        .split(/[._-]+/)
        .map((p) => (p ? p[0].toUpperCase() + p.slice(1) : ''))
        .join(' ');

      updateActiveBusiness((company) => ({
        ...company,
        invitations: company.invitations.map((i) =>
          i.id === invitationId ? { ...i, status: 'Accepted' } : i
        ),
        team: [
          ...company.team,
          {
            id: `tm-${Date.now()}`,
            companyId: company.id,
            name: derivedName || inv.email,
            email: inv.email,
            role: inv.role,
            status: 'Active',
            lastActive: 'Just joined',
          },
        ],
      }));
      toast.success(`Accepted invitation for ${inv.email} (${inv.role})`);
      return true;
    },
    [
      activeBusiness.id,
      activeBusiness.invitations,
      loadBusinessWorkspacesFromApi,
      personalDataSource,
      updateActiveBusiness,
    ]
  );

  const revokeBusinessInvitation = useCallback(
    async (invitationId: string): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(invitationId)) {
          toast.error('Cannot revoke an unsynchronized invitation.');
          return false;
        }
        try {
          await financeApiClient.revokeInvitation(bizWsId, invitationId);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to revoke invitation');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        invitations: company.invitations.map((i) =>
          i.id === invitationId ? { ...i, status: 'Revoked' } : i
        ),
      }));
      toast.info('Invitation revoked');
      return true;
    },
    [activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const changeBusinessMemberRole = useCallback(
    async (memberId: string, role: 'Admin' | 'Accountant' | 'Employee'): Promise<boolean> => {
      const bizWsId = activeBusiness.id;
      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(memberId)) {
          toast.error('Cannot update role for an unsynchronized member.');
          return false;
        }
        try {
          await financeApiClient.changeMemberRole(bizWsId, memberId, toApiMemberRole(role));
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to update member role');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        team: company.team.map((m) =>
          m.id === memberId && m.role !== 'Owner' ? { ...m, role } : m
        ),
      }));
      toast.success(`Updated member role to ${role}`);
      return true;
    },
    [activeBusiness.id, personalDataSource, updateActiveBusiness]
  );

  const removeBusinessMember = useCallback(
    async (memberId: string): Promise<boolean> => {
      const member = activeBusiness.team.find((m) => m.id === memberId);
      if (!member || member.role === 'Owner') {
        toast.error('Business Owner cannot be removed.');
        return false;
      }
      const bizWsId = activeBusiness.id;

      if (personalDataSource === 'mysql' && isNumericDbId(bizWsId)) {
        if (!isNumericDbId(memberId)) {
          toast.error('Cannot remove an unsynchronized member.');
          return false;
        }
        try {
          await financeApiClient.removeMember(bizWsId, memberId);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Failed to remove workspace member');
          return false;
        }
      }

      updateActiveBusiness((company) => ({
        ...company,
        team: company.team.filter((m) => m.id !== memberId),
      }));
      toast.success(`Removed ${member.name} from ${activeBusiness.name}`);
      return true;
    },
    [activeBusiness.id, activeBusiness.name, activeBusiness.team, personalDataSource, updateActiveBusiness]
  );

  const value: FinanceStoreValue = {
    route,
    navigate,
    workspace,
    setWorkspace,
    workspaceLabel,
    activeWorkspaceType,
    personalWorkspaceId,
    personalDataSource,
    authChecking,
    personalLoading,
    personalSyncError,
    businessLoading,
    businessSyncError,
    hasBusinessWorkspaces,
    businesses: activeBusinesses,
    archivedBusinesses,
    activeBusinessId,
    activeBusiness,
    businessDateFilter,
    setBusinessDateFilter,
    switchToPersonal,
    switchToBusiness,
    createBusinessWorkspace,
    archiveBusinessWorkspace,
    theme,
    toggleTheme,
    user,
    emailVerified,
    markEmailVerified,
    isAuthenticated,
    refreshPersonalWorkspace,
    retryPersonalSync,
    retryBusinessSync,
    completeAuthenticatedSignIn,
    signInDemo,
    signOutDemo,
    sessions,
    revokeSessionById,
    revokeOtherSessions,
    accounts,
    personalCategories,
    assetsLiabilities,
    transactions,
    budgets,
    goals,
    bills: enrichedBills,
    invoices,
    contacts,
    notifications,
    aiMessages,
    globalSearch,
    setGlobalSearch,
    netWorth,
    spendingSlices,
    totalPersonalIncome,
    totalPersonalExpenses,
    financialHealth,
    unreadNotificationCount,
    businessKpis,
    businessExpenseSlices,
    businessTotalExpenses,
    businessHealth,
    businessCashFlow,
    businessBudgetsLive,
    addAccount,
    editAccount,
    archiveAccount,
    restoreAccount,
    addCategory,
    addTransaction,
    editTransaction,
    archiveTransaction,
    deleteTransaction: archiveTransaction,
    addTransactionAttachment,
    addBudget,
    editBudget,
    deleteBudget,
    updateBudgetLimit,
    addGoal,
    editGoal,
    contributeToGoal,
    completeGoal,
    archiveGoal,
    addAsset,
    updateAssetValuation,
    deleteAsset,
    addLiability,
    updateLiabilityBalance,
    deleteLiability,
    addBill,
    editBill,
    deleteBill,
    markBillPaid,
    toggleBillAutopay,
    applySuggestedBudgetAction,
    aiSending,
    sendAiPrompt,
    markAllNotificationsRead,
    markInvoicePaid,
    updateCompanyProfile,
    addBusinessAccount,
    updateBusinessAccount,
    archiveBusinessAccount,
    restoreBusinessAccount,
    addBusinessCategory,
    addBusinessTransaction,
    addBusinessTransfer,
    addBusinessTransactionAttachment,
    deleteBusinessTransaction,
    addBusinessParty,
    updateBusinessParty,
    addBusinessProduct,
    updateBusinessProduct,
    toggleBusinessProductActive,
    addCompanyInvoice,
    updateCompanyInvoice,
    recordInvoicePayment,
    addBusinessBill,
    updateBusinessBill,
    deleteBusinessBill,
    payBusinessBill,
    toggleBusinessBillAutopay,
    contributeBusinessGoal,
    addBusinessBudget,
    updateBusinessBudget,
    deleteBusinessBudget,
    updateBusinessBudgetLimit,
    businessAiSending,
    sendBusinessAiPrompt,
    inviteBusinessMember,
    acceptBusinessInvitation,
    revokeBusinessInvitation,
    changeBusinessMemberRole,
    removeBusinessMember,
    isAddTxOpen,
    setAddTxOpen,
    isAddGoalOpen,
    setAddGoalOpen,
    isAddBusinessOpen,
    setAddBusinessOpen,
    isAddBusinessTxOpen,
    setAddBusinessTxOpen,
    isAddInvoiceOpen,
    setAddInvoiceOpen,
    recordingPaymentInvoiceId,
    setRecordingPaymentInvoiceId,
  };

  return (
    <FinanceStoreContext.Provider value={value}>
      {children}
    </FinanceStoreContext.Provider>
  );
}

export function useFinanceStore(): FinanceStoreValue {
  const ctx = useContext(FinanceStoreContext);
  if (!ctx) {
    throw new Error('useFinanceStore must be used inside FinanceStoreProvider');
  }
  return ctx;
}
