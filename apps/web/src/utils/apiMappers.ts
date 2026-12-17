import type {
  AssetLiabilityItem,
  BillReminder,
  BudgetItem,
  FinancialAccount,
  PersonalCategory,
  SavingsGoal,
  Transaction,
  TransactionReceipt,
} from '../types/finance';
import type {
  BusinessAccount,
  BusinessAttachment,
  BusinessBill,
  BusinessBudget,
  BusinessCurrency,
  BusinessParty,
  BusinessPayment,
  BusinessPaymentMethod,
  BusinessProduct,
  BusinessTransaction,
  CompanyInvoice,
  InvoiceLineItem,
} from '../types/business';
import {
  computeBillDueMeta,
  parseMonetaryValue,
  parseOptionalMonetaryValue,
} from './financeCalculations';

export function mapApiAccountType(t: string): FinancialAccount['accountType'] {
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

export function mapApiAccount(a: Record<string, unknown>): FinancialAccount {
  const rawInstitution =
    typeof a.institution === 'string' && a.institution.trim()
      ? a.institution.trim()
      : typeof a.institutionName === 'string' && a.institutionName.trim()
        ? a.institutionName.trim()
        : 'Personal Account';
  return {
    id: String(a.id),
    name: String(a.name),
    institution: rawInstitution,
    accountType: mapApiAccountType(String(a.accountType)),
    maskedNumber: String(a.maskedNumber || '••••'),
    openingBalance: parseOptionalMonetaryValue(
      a.openingBalance,
      0,
      'account.openingBalance'
    ),
    balance: parseMonetaryValue(
      a.currentBalance ?? a.openingBalance,
      'account.currentBalance'
    ),
    changePercent: 0,
    workspace: 'personal',
    currency: String(a.currencyCode || 'INR') === 'INR' ? 'INR' : 'INR',
    archived: a.isActive === false,
  };
}

export function mapApiCategory(c: Record<string, unknown>): PersonalCategory {
  return {
    id: String(c.id),
    name: String(c.name),
    kind: String(c.kind) === 'INCOME' ? 'income' : 'expense',
    colorHex: String(c.colorHex || '#8B5CF6'),
    isSystem: Boolean(c.isSystem),
  };
}

export function mapApiTransaction(t: Record<string, unknown>): Transaction {
  const directAttachments: TransactionReceipt[] = Array.isArray(t.attachments)
    ? (t.attachments as Record<string, unknown>[]).map((att) => ({
        id: String(att.id),
        fileName: String(att.fileName),
        mimeType: String(att.mimeType),
        fileSizeBytes: parseOptionalMonetaryValue(
          att.fileSizeBytes,
          0,
          'attachment.fileSizeBytes'
        ),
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
        fileSizeBytes: parseOptionalMonetaryValue(
          doc.fileSizeBytes,
          0,
          'receiptDocument.fileSizeBytes'
        ),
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
    amount: parseMonetaryValue(t.amount, 'transaction.amount'),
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

export function mapApiPersonalBudget(
  b: Record<string, unknown>
): Omit<BudgetItem, 'spent' | 'previousMonthSpent'> {
  return {
    id: String(b.id),
    category: String((b.category as { name?: string } | null)?.name || b.name),
    month: String(b.periodStart).slice(0, 7),
    monthlyLimit: parseMonetaryValue(b.limitAmount, 'budget.limitAmount'),
    alertThresholdPct: parseOptionalMonetaryValue(
      b.alertThresholdPct,
      80,
      'budget.alertThresholdPct'
    ),
  };
}

export function mapApiPersonalGoal(g: Record<string, unknown>): SavingsGoal {
  return {
    id: String(g.id),
    title: String(g.title),
    targetAmount: parseMonetaryValue(g.targetAmount, 'goal.targetAmount'),
    currentAmount: parseOptionalMonetaryValue(g.currentAmount, 0, 'goal.currentAmount'),
    deadline: String(g.targetDate).slice(0, 10),
    category: String(g.category || 'travel') as SavingsGoal['category'],
    monthlyContribution: parseOptionalMonetaryValue(
      g.monthlyContribution,
      0,
      'goal.monthlyContribution'
    ),
    featured: Boolean(g.featured),
    status: String(g.status || 'ACTIVE').toLowerCase() as SavingsGoal['status'],
  };
}

export function mapApiPersonalAsset(a: Record<string, unknown>): AssetLiabilityItem {
  return {
    id: String(a.id),
    name: String(a.name),
    kind: 'asset',
    subCategory: String(a.assetType || 'OTHER'),
    value: parseMonetaryValue(a.currentValue, 'asset.currentValue'),
    valuationDate: String(a.valuationDate || '').slice(0, 10),
    notes: a.notes ? String(a.notes) : undefined,
    changePercent: 0,
    liquidity: String(a.liquidity || 'Medium') as 'High' | 'Medium' | 'Low',
  };
}

export function mapApiPersonalLiability(l: Record<string, unknown>): AssetLiabilityItem {
  return {
    id: String(l.id),
    name: String(l.name),
    kind: 'liability',
    subCategory: String(l.liabilityType || 'LOAN'),
    value: parseMonetaryValue(l.outstandingBalance, 'liability.outstandingBalance'),
    principalAmount: parseOptionalMonetaryValue(
      l.principalAmount,
      0,
      'liability.principalAmount'
    ),
    interestRate:
      l.interestRate !== null && l.interestRate !== undefined && l.interestRate !== ''
        ? parseMonetaryValue(l.interestRate, 'liability.interestRate')
        : undefined,
    lenderName: l.lenderName ? String(l.lenderName) : undefined,
    dueDate: l.dueDate ? String(l.dueDate).slice(0, 10) : undefined,
    notes: l.notes ? String(l.notes) : undefined,
    changePercent: 0,
    liquidity: 'Low',
  };
}

export function mapApiPersonalBill(b: Record<string, unknown>): BillReminder {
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
    amount: parseMonetaryValue(b.amount, 'bill.amount'),
    dueDate,
    dueLabel: meta.dueLabel,
    status: meta.status,
    recurrence: String(b.recurrence || 'MONTHLY').toLowerCase() as BillReminder['recurrence'],
    autopay: Boolean(b.autopay),
    paidAt: b.paidAt ? String(b.paidAt) : undefined,
    notes: b.notes ? String(b.notes) : undefined,
  };
}

export interface MappedPersonalDashboard {
  accounts: FinancialAccount[];
  categories: PersonalCategory[];
  budgets: Omit<BudgetItem, 'spent' | 'previousMonthSpent'>[];
  goals: SavingsGoal[];
  assetsLiabilities: AssetLiabilityItem[];
  bills: BillReminder[];
  recentTransactions: Transaction[];
}

export function mapPersonalDashboardPayload(d: Record<string, unknown>): MappedPersonalDashboard {
  const accounts = Array.isArray(d.accounts)
    ? (d.accounts as Record<string, unknown>[]).map(mapApiAccount)
    : [];
  const categories = Array.isArray(d.categories)
    ? (d.categories as Record<string, unknown>[]).map(mapApiCategory)
    : [];
  const budgets = Array.isArray(d.budgets)
    ? (d.budgets as Record<string, unknown>[]).map(mapApiPersonalBudget)
    : [];
  const goals = Array.isArray(d.goals)
    ? (d.goals as Record<string, unknown>[]).map(mapApiPersonalGoal)
    : [];
  const loadedAssets = Array.isArray(d.assets)
    ? (d.assets as Record<string, unknown>[]).map(mapApiPersonalAsset)
    : [];
  const loadedLiabilities = Array.isArray(d.liabilities)
    ? (d.liabilities as Record<string, unknown>[]).map(mapApiPersonalLiability)
    : [];
  const bills = Array.isArray(d.bills)
    ? (d.bills as Record<string, unknown>[]).map(mapApiPersonalBill)
    : [];
  const recentTransactions = Array.isArray(d.recentTransactions)
    ? (d.recentTransactions as Record<string, unknown>[]).map(mapApiTransaction)
    : [];

  return {
    accounts,
    categories,
    budgets,
    goals,
    assetsLiabilities: [...loadedAssets, ...loadedLiabilities],
    bills,
    recentTransactions,
  };
}

const VALID_BUSINESS_CURRENCIES: BusinessCurrency[] = ['INR', 'USD', 'EUR', 'GBP'];

export function normalizeBusinessCurrency(raw: unknown): BusinessCurrency {
  const upper = String(raw || 'INR').trim().toUpperCase() as BusinessCurrency;
  return VALID_BUSINESS_CURRENCIES.includes(upper) ? upper : 'INR';
}

export function mapApiBusinessAccountType(raw: unknown): BusinessAccount['accountType'] {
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

export function toApiBusinessAccountType(t: BusinessAccount['accountType']): string {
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

export function mapApiBusinessAccount(
  a: Record<string, unknown>,
  companyId: string
): BusinessAccount {
  return {
    id: String(a.id),
    companyId,
    name: String(a.name || 'Operating Account'),
    bankName: String(a.institution || 'Corporate Bank'),
    accountType: mapApiBusinessAccountType(a.accountType),
    maskedNumber: String(a.maskedNumber || '••••'),
    openingBalance: parseOptionalMonetaryValue(
      a.openingBalance,
      0,
      'businessAccount.openingBalance'
    ),
    balance: parseMonetaryValue(
      a.currentBalance ?? a.openingBalance,
      'businessAccount.currentBalance'
    ),
    changePercent: 0,
    archived: a.isActive === false,
  };
}

export function mapApiBusinessTransaction(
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
        fileSizeBytes: parseOptionalMonetaryValue(
          att.fileSizeBytes,
          0,
          'businessAttachment.fileSizeBytes'
        ),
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
          fileSizeBytes: parseOptionalMonetaryValue(
            doc.fileSizeBytes,
            0,
            'businessReceiptDoc.fileSizeBytes'
          ),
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
    amount: parseMonetaryValue(t.amount, 'businessTransaction.amount'),
    type: isTransfer ? 'transfer' : rawType === 'INCOME' ? 'income' : 'expense',
    accountId: t.accountId ? String(t.accountId) : undefined,
    accountName: String((t.account as { name?: string } | null)?.name || 'Business Account'),
    isInternalTransfer: isTransfer,
    status: String(t.status || 'CLEARED').toUpperCase() === 'PENDING' ? 'pending' : 'cleared',
    notes: t.notes ? String(t.notes) : undefined,
    attachments: [...attachments, ...linkedDocs],
  };
}

export function mapApiPaymentMethod(raw: unknown): BusinessPaymentMethod {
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

export function toApiPaymentMethod(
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

export function mapApiBusinessParty(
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
    volume: parseOptionalMonetaryValue(
      role === 'customer' ? p.totalBilled : p.totalPurchased,
      0,
      'party.volume'
    ),
    status: p.isActive === false ? 'pending' : 'active',
  };
}

export function mapApiBusinessProduct(
  p: Record<string, unknown>,
  companyId: string
): BusinessProduct {
  const rawType = String(p.itemType || 'SERVICE').toUpperCase();
  return {
    id: String(p.id),
    companyId,
    sku: String(p.sku || ''),
    name: String(p.name || ''),
    description: p.description ? String(p.description) : undefined,
    type: rawType === 'PRODUCT' ? 'Product' : rawType === 'SUBSCRIPTION' ? 'SaaS' : 'Service',
    unitPrice: parseMonetaryValue(p.unitPrice, 'product.unitPrice'),
    monthlyUnits: 0,
    gstRate: parseOptionalMonetaryValue(p.taxRatePct, 0, 'product.taxRatePct'),
    active: p.isActive !== false,
  };
}

export function mapApiCompanyInvoice(
  inv: Record<string, unknown>,
  companyId: string
): CompanyInvoice {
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
        quantity: parseOptionalMonetaryValue(it.quantity, 1, 'invoiceItem.quantity'),
        unitPrice: parseMonetaryValue(it.unitPrice, 'invoiceItem.unitPrice'),
        taxRatePct: parseOptionalMonetaryValue(it.taxRatePct, 0, 'invoiceItem.taxRatePct'),
        lineTotal: parseMonetaryValue(it.lineTotal, 'invoiceItem.lineTotal'),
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
    subtotal: parseMonetaryValue(inv.subtotal, 'invoice.subtotal'),
    discountTotal: parseOptionalMonetaryValue(inv.discountTotal, 0, 'invoice.discountTotal'),
    taxTotal: parseOptionalMonetaryValue(inv.taxTotal, 0, 'invoice.taxTotal'),
    amount: parseMonetaryValue(inv.totalAmount, 'invoice.totalAmount'),
    amountPaid: parseOptionalMonetaryValue(inv.amountPaid, 0, 'invoice.amountPaid'),
    balanceDue: parseOptionalMonetaryValue(inv.balanceDue, 0, 'invoice.balanceDue'),
    status,
    notes: inv.notes ? String(inv.notes) : undefined,
  };
}

export function mapApiBusinessPayment(
  p: Record<string, unknown>,
  companyId: string
): BusinessPayment {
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
    direction:
      String(p.direction || 'INBOUND').toUpperCase() === 'OUTBOUND' ? 'outbound' : 'inbound',
    amount: parseMonetaryValue(p.amount, 'payment.amount'),
    date: String(p.paymentDate || '').slice(0, 10),
    method: mapApiPaymentMethod(p.paymentMethod),
    accountName: String(acc?.name || 'Business Account'),
    referenceNo: p.referenceNo ? String(p.referenceNo) : undefined,
    notes: p.notes ? String(p.notes) : undefined,
  };
}

export function mapApiBusinessBill(b: Record<string, unknown>, companyId: string): BusinessBill {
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
    entryType:
      String(b.entryType || 'VENDOR_BILL').toUpperCase() === 'PURCHASE'
        ? 'purchase'
        : 'vendor_bill',
    referenceNo: b.referenceNo ? String(b.referenceNo) : undefined,
    title: String(b.title || ''),
    vendorName: String(vendor?.companyName || vendor?.name || b.providerName || 'Vendor'),
    category: String(cat?.name || 'Purchases'),
    dueDate,
    dueLabel: meta.dueLabel,
    amount: parseMonetaryValue(b.amount, 'businessBill.amount'),
    status: meta.status,
    autopay: Boolean(b.autopay),
    paidDate: b.paidAt ? String(b.paidAt).slice(0, 10) : undefined,
    paidAccountName: acc?.name ? String(acc.name) : undefined,
    notes: b.notes ? String(b.notes) : undefined,
  };
}

export function mapApiBusinessBudget(
  b: Record<string, unknown>,
  companyId: string
): BusinessBudget {
  const rawScope = String(b.scope || 'OPERATING').toLowerCase() as BusinessBudget['scope'];
  const validScope: BusinessBudget['scope'] =
    rawScope === 'department' ||
    rawScope === 'operating' ||
    rawScope === 'project' ||
    rawScope === 'revenue_target'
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
    monthlyLimit: parseMonetaryValue(b.limitAmount, 'businessBudget.limitAmount'),
    spent: parseOptionalMonetaryValue(b.actualAmount, 0, 'businessBudget.actualAmount'),
  };
}
