export type BusinessDateFilter =
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'this_year';

export type BusinessChartRange = '6M' | '1Y' | '2Y';

export type BusinessExpenseCategory =
  | 'Salaries'
  | 'Marketing'
  | 'Utilities'
  | 'Purchases'
  | 'Others';

export type BusinessCurrency = 'INR' | 'USD' | 'EUR' | 'GBP';

export type BusinessEntityType =
  | 'Private Limited'
  | 'LLP'
  | 'Sole Proprietorship'
  | 'Partnership'
  | 'Public Limited'
  | 'LLC / Corporation';

export type BusinessRoute =
  | '/business'
  | '/business/transactions'
  | '/business/accounts'
  | '/business/contacts'
  | '/business/products'
  | '/business/invoices'
  | '/business/bills'
  | '/business/documents'
  | '/business/budgets'
  | '/business/profit-loss'
  | '/business/reports'
  | '/business/cash-flow'
  | '/business/revenue-analytics'
  | '/business/tax-gst'
  | '/business/ai-assistant'
  | '/business/cash-flow-forecast'
  | '/business/anomaly-detection'
  | '/business/insights'
  | '/business/company-settings'
  | '/business/team'
  | '/business/roles';

export interface BusinessAccount {
  id: string;
  companyId: string;
  name: string;
  bankName: string;
  accountType: 'current' | 'reserve' | 'merchant' | 'cash' | 'corporate_card';
  maskedNumber: string;
  balance: number;
  openingBalance?: number;
  changePercent: number;
  archived?: boolean;
}

export interface BusinessAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  storageUrl: string;
  uploadedAt: string;
}

export interface BusinessTransaction {
  id: string;
  companyId: string;
  date: string; // YYYY-MM-DD
  dateLabel: string;
  description: string;
  counterparty: string;
  category: string;
  amount: number;
  type: 'income' | 'expense' | 'transfer';
  accountId?: string;
  accountName: string;
  transferToAccountName?: string;
  isInternalTransfer?: boolean;
  status: 'cleared' | 'pending';
  notes?: string;
  attachments?: BusinessAttachment[];
}

export interface InvoiceLineItem {
  id: string;
  productId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  taxRatePct: number;
  lineTotal: number;
}

export type CompanyInvoiceStatus = 'unpaid' | 'partially_paid' | 'paid' | 'overdue';

export interface CompanyInvoice {
  id: string;
  companyId: string;
  invoiceNumber: string;
  customerId?: string;
  clientName: string;
  clientEmail?: string;
  clientGstin?: string;
  clientAddress?: string;
  issueDate: string;
  dueDate: string;
  dueLabel: string;
  items: InvoiceLineItem[];
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  amount: number; // totalAmount
  amountPaid: number;
  balanceDue: number;
  status: CompanyInvoiceStatus;
  notes?: string;
}

export type BusinessPaymentMethod =
  | 'Bank Transfer'
  | 'UPI'
  | 'Card'
  | 'Cash'
  | 'Cheque'
  | 'Gateway';

export interface BusinessPayment {
  id: string;
  companyId: string;
  invoiceId?: string;
  billId?: string;
  referenceLabel: string; // e.g., INV-1024 or Vendor Bill title
  counterparty: string;
  direction: 'inbound' | 'outbound';
  amount: number;
  date: string; // YYYY-MM-DD
  method: BusinessPaymentMethod;
  accountName: string;
  referenceNo?: string;
  notes?: string;
}

export type BusinessBillEntryType = 'vendor_bill' | 'purchase';

export interface BusinessBill {
  id: string;
  companyId: string;
  vendorId?: string;
  entryType: BusinessBillEntryType;
  referenceNo?: string;
  title: string;
  vendorName: string;
  category: string;
  dueDate: string;
  dueLabel: string;
  amount: number;
  status: 'overdue' | 'due_soon' | 'upcoming' | 'paid';
  autopay: boolean;
  paidDate?: string;
  paidAccountName?: string;
  notes?: string;
}

export interface BusinessGoal {
  id: string;
  companyId: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string;
  tag: string;
}

export interface BusinessProduct {
  id: string;
  companyId: string;
  sku: string;
  name: string;
  description?: string;
  type: 'Service' | 'SaaS' | 'Product';
  unitPrice: number;
  monthlyUnits: number;
  gstRate: number;
  active: boolean;
}

export type BusinessMemberRole = 'Owner' | 'Admin' | 'Accountant' | 'Employee';

export interface BusinessTeamMember {
  id: string;
  companyId: string;
  name: string;
  email: string;
  role: BusinessMemberRole;
  status: 'Active' | 'Invited';
  lastActive: string;
}

export interface BusinessInvitation {
  id: string;
  companyId: string;
  email: string;
  role: Exclude<BusinessMemberRole, 'Owner'>;
  status: 'Pending' | 'Accepted' | 'Revoked';
  token: string;
  sentAt: string;
  expiresAt: string;
}

export interface BusinessParty {
  id: string;
  companyId: string;
  name: string;
  organization: string;
  email: string;
  phone?: string;
  address?: string;
  paymentTermsDays?: number;
  role: 'customer' | 'vendor';
  gstin: string;
  volume: number;
  status: 'active' | 'pending';
}

export type BusinessBudgetScope =
  | 'department'
  | 'operating'
  | 'project'
  | 'revenue_target';

export interface BusinessBudget {
  id: string;
  companyId: string;
  name: string;
  scope: BusinessBudgetScope;
  scopeLabel: string; // e.g. Engineering, HQ Operations, Q4 Launch, Monthly Revenue Target
  category: string;
  monthlyLimit: number;
  spent: number;
}

export interface BusinessAiMessage {
  id: string;
  role: 'assistant' | 'user';
  content: string;
  timestamp: string;
  source?: 'gemini' | 'database-fallback';
  isAiGenerated?: boolean;
  fallbackReason?: string;
  errorCode?: string;
  retryPrompt?: string;
  highlights?: { label: string; value: string; tone?: 'positive' | 'negative' | 'neutral' }[];
}

export interface BusinessWorkspaceData {
  id: string;
  name: string;
  legalName?: string;
  businessType: BusinessEntityType;
  tagline: string;
  industry: string;
  gstin: string;
  address: string;
  city: string;
  country: string;
  contactEmail: string;
  contactPhone: string;
  website?: string;
  currency: BusinessCurrency;
  fiscalYearStartMonth: number; // 1 = Jan, 4 = Apr (India FY), etc.
  createdAt: string;
  archived?: boolean;
  customIncomeCategories: string[];
  customExpenseCategories: string[];
  accounts: BusinessAccount[];
  transactions: BusinessTransaction[];
  invoices: CompanyInvoice[];
  payments: BusinessPayment[];
  bills: BusinessBill[];
  goals: BusinessGoal[];
  products: BusinessProduct[];
  team: BusinessTeamMember[];
  invitations: BusinessInvitation[];
  parties: BusinessParty[];
  budgets: BusinessBudget[];
  aiMessages: BusinessAiMessage[];
}

export interface BusinessKpiSummary {
  totalRevenue: number;
  totalExpenses: number;
  netProfit: number;
  cashBalance: number;
  profitMarginPct: number;
  revenueGrowthPct: number;
  expenseChangePct: number;
  profitGrowthPct: number;
  cashGrowthPct: number;
}

export interface BusinessExpenseSlice {
  category: string;
  amount: number;
  percentage: number;
  color: string;
}

export interface BusinessHealthMetrics {
  score: number;
  label: 'Strong' | 'Healthy' | 'Watch';
  profitMarginPct: number;
  collectionRatePct: number;
  runwayMonths: number;
  summary: string;
}

export interface RevenueExpensePoint {
  label: string;
  revenue: number;
  expenses: number;
  profit: number;
}

export interface BusinessCashFlowSummary {
  cashInflows: number;
  cashOutflows: number;
  netCashFlow: number;
  currentCashBalance: number;
  receivables: number;
  payables: number;
  projectedCashAfterSettlement: number;
  excludedInternalTransferVolume: number;
  excludedTransferCount: number;
}

export interface BusinessProfitLossAdjustments {
  depreciation: number;
  taxProvision: number;
  otherIncome: number;
  otherExpense: number;
}

export interface BusinessProfitLossReport {
  revenue: number;
  expenses: number;
  operatingProfit: number;
  adjustments: BusinessProfitLossAdjustments & { netAdjustments: number };
  netProfit: number;
  operatingMarginPct: number;
  netMarginPct: number;
  excludedInternalTransferVolume: number;
  revenueLines: { category: string; amount: number; percentage: number }[];
  expenseLines: { category: string; amount: number; percentage: number }[];
  definitions: {
    revenue: string;
    expenses: string;
    operatingProfit: string;
    adjustments: string;
    netProfit: string;
  };
}
