import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
} from '../data/demoBusinessData';
import { systemApiClient } from '../services/systemApiClient';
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

  const linkedDocs: TransactionReceipt[] = Array.isArray(t.receiptDocuments)
    ? (t.receiptDocuments as Record<string, unknown>[]).map((doc) => ({
        id: `doc-${String(doc.id)}`,
        fileName: String(doc.fileName),
        mimeType: String(doc.mimeType),
        fileSizeBytes: Number(doc.fileSizeBytes || 0),
        storageUrl: String(doc.storageUrl || `/api/v1/documents/${String(doc.id)}/download`),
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
  personalLoading: boolean;
  businesses: BusinessWorkspaceData[];
  archivedBusinesses: BusinessWorkspaceData[];
  activeBusinessId: string;
  activeBusiness: BusinessWorkspaceData;
  businessDateFilter: BusinessDateFilter;
  setBusinessDateFilter: (filter: BusinessDateFilter) => void;
  switchToPersonal: () => void;
  switchToBusiness: (businessId: string) => void;
  createBusinessWorkspace: (input: CreateBusinessWorkspaceInput) => void;
  archiveBusinessWorkspace: (businessId: string) => void;

  // Theme, Auth & Sessions
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  user: typeof DEMO_DATA_METADATA.user;
  emailVerified: boolean;
  markEmailVerified: () => void;
  isAuthenticated: boolean;
  refreshPersonalWorkspace: () => Promise<void>;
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
  restoreAccount: (accountId: string) => void;

  addCategory: (input: CreatePersonalCategoryInput) => Promise<PersonalCategory | null>;

  addTransaction: (input: CreateTransactionInput) => Promise<boolean>;
  editTransaction: (id: string, patch: EditTransactionPatch) => Promise<boolean>;
  archiveTransaction: (id: string) => Promise<boolean>;
  deleteTransaction: (id: string) => Promise<boolean>;
  addTransactionAttachment: (
    transactionId: string,
    attachment: { fileName: string; mimeType: string; fileSizeBytes: number; storageUrl: string }
  ) => void;

  addBudget: (input: CreatePersonalBudgetInput) => void;
  editBudget: (
    budgetId: string,
    patch: { monthlyLimit: number; alertThresholdPct?: number }
  ) => void;
  deleteBudget: (budgetId: string) => void;
  updateBudgetLimit: (category: string, newLimit: number) => void;

  addGoal: (input: CreateGoalInput) => void;
  editGoal: (
    goalId: string,
    patch: { title: string; targetAmount: number; deadline: string; monthlyContribution: number }
  ) => void;
  contributeToGoal: (goalId: string, amount: number, fromAccountId?: string) => void;
  completeGoal: (goalId: string) => void;
  archiveGoal: (goalId: string) => void;

  addAsset: (input: CreatePersonalAssetInput) => void;
  updateAssetValuation: (
    assetId: string,
    patch: { name?: string; value: number; valuationDate: string; liquidity?: 'High' | 'Medium' | 'Low'; notes?: string }
  ) => void;
  deleteAsset: (assetId: string) => void;
  addLiability: (input: CreatePersonalLiabilityInput) => void;
  updateLiabilityBalance: (
    liabilityId: string,
    patch: { name?: string; outstandingAmount: number; interestRate?: number; dueDate?: string; notes?: string }
  ) => void;
  deleteLiability: (liabilityId: string) => void;

  addBill: (input: CreatePersonalBillInput) => void;
  editBill: (
    billId: string,
    patch: { title: string; provider: string; amount: number; dueDate: string; autopay: boolean; notes?: string }
  ) => void;
  deleteBill: (billId: string) => void;
  markBillPaid: (
    billId: string,
    options?: { accountId?: string; paymentMethod?: string }
  ) => void;
  toggleBillAutopay: (billId: string) => void;

  applySuggestedBudgetAction: (messageId: string, action: SuggestedBudgetAction) => void;
  sendAiPrompt: (prompt: string) => void;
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
  }) => void;
  addBusinessAccount: (input: {
    name: string;
    bankName: string;
    accountType: BusinessAccount['accountType'];
    maskedNumber?: string;
    openingBalance: number;
  }) => void;
  updateBusinessAccount: (
    accountId: string,
    patch: {
      name: string;
      bankName: string;
      accountType: BusinessAccount['accountType'];
      maskedNumber?: string;
    }
  ) => void;
  archiveBusinessAccount: (accountId: string) => void;
  restoreBusinessAccount: (accountId: string) => void;

  addBusinessCategory: (name: string, kind: 'income' | 'expense') => void;
  addBusinessTransaction: (input: CreateBusinessTransactionInput) => void;
  addBusinessTransfer: (input: {
    fromAccountId: string;
    toAccountId: string;
    amount: number;
    date: string;
    notes?: string;
  }) => void;
  addBusinessTransactionAttachment: (
    txId: string,
    attachment: Omit<BusinessAttachment, 'id' | 'uploadedAt'>
  ) => void;
  deleteBusinessTransaction: (txId: string) => void;

  addBusinessParty: (input: {
    name: string;
    organization: string;
    email: string;
    phone?: string;
    address?: string;
    paymentTermsDays?: number;
    role: 'customer' | 'vendor';
    gstin: string;
  }) => void;
  updateBusinessParty: (
    partyId: string,
    patch: Partial<Omit<BusinessParty, 'id' | 'companyId'>>
  ) => void;

  addBusinessProduct: (input: {
    sku: string;
    name: string;
    description?: string;
    type: BusinessProduct['type'];
    unitPrice: number;
    gstRate: number;
    active?: boolean;
  }) => void;
  updateBusinessProduct: (
    productId: string,
    patch: Partial<Omit<BusinessProduct, 'id' | 'companyId'>>
  ) => void;
  toggleBusinessProductActive: (productId: string) => void;

  addCompanyInvoice: (input: CreateInvoiceInput) => void;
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
  ) => void;
  recordInvoicePayment: (input: {
    invoiceId: string;
    amount: number;
    date: string;
    method: BusinessPaymentMethod;
    accountId: string;
    referenceNo?: string;
    notes?: string;
  }) => boolean;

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
  }) => void;
  updateBusinessBill: (
    billId: string,
    patch: Partial<Omit<BusinessBill, 'id' | 'companyId'>>
  ) => void;
  deleteBusinessBill: (billId: string) => void;
  payBusinessBill: (
    billId: string,
    options?: {
      accountId?: string;
      method?: BusinessPaymentMethod;
      paymentDate?: string;
      referenceNo?: string;
    }
  ) => void;
  toggleBusinessBillAutopay: (billId: string) => void;

  contributeBusinessGoal: (goalId: string, amount: number) => void;
  addBusinessBudget: (input: {
    name: string;
    scope: BusinessBudgetScope;
    scopeLabel: string;
    category: string;
    monthlyLimit: number;
  }) => void;
  updateBusinessBudget: (
    budgetId: string,
    patch: Partial<Omit<BusinessBudget, 'id' | 'companyId'>>
  ) => void;
  deleteBusinessBudget: (budgetId: string) => void;
  updateBusinessBudgetLimit: (category: string, newLimit: number) => void;

  sendBusinessAiPrompt: (prompt: string) => void;
  inviteBusinessMember: (email: string, role: 'Admin' | 'Accountant' | 'Employee') => void;
  acceptBusinessInvitation: (invitationId: string) => void;
  revokeBusinessInvitation: (invitationId: string) => void;
  changeBusinessMemberRole: (
    memberId: string,
    role: 'Admin' | 'Accountant' | 'Employee'
  ) => void;
  removeBusinessMember: (memberId: string) => void;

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
  const [businesses, setBusinesses] = useState<BusinessWorkspaceData[]>(() =>
    loadBusinessWorkspaces(DEMO_DATA_METADATA.user.email)
  );
  const [activeBusinessId, setActiveBusinessId] = useState<string>(
    () => loadBusinessWorkspaces(DEMO_DATA_METADATA.user.email)[0]?.id ?? DEMO_BUSINESS_WORKSPACES[0].id
  );
  const [businessDateFilter, setBusinessDateFilter] =
    useState<BusinessDateFilter>('this_month');

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [isAuthenticated, setIsAuthenticated] = useState(true);
  const [emailVerified, setEmailVerified] = useState(true);
  const [user, setUser] = useState(DEMO_DATA_METADATA.user);
  const [personalWorkspaceId, setPersonalWorkspaceId] = useState<string | null>(null);
  const [personalDataSource, setPersonalDataSource] = useState<'mysql' | 'local-workspace'>(
    'local-workspace'
  );
  const [personalLoading, setPersonalLoading] = useState(false);

  const [sessions, setSessions] = useState([
    {
      id: 'sess-current',
      device: 'Chrome on Linux · HTTP-Only Session Cookie',
      location: 'Bengaluru, IN',
      lastActive: 'Active now',
      isCurrent: true,
    },
  ]);

  // Personal Finance state — strictly isolated from Business and NEVER pre-populated with demonstration values
  const initialLedger = useMemo(() => loadPersonalLedger(DEMO_DATA_METADATA.user.email), []);
  const [accounts, setAccounts] = useState<FinancialAccount[]>(initialLedger.accounts);
  const [personalCategories, setPersonalCategories] = useState<PersonalCategory[]>(
    initialLedger.categories
  );
  const [assetsLiabilities, setAssetsLiabilities] = useState<AssetLiabilityItem[]>(
    initialLedger.assetsLiabilities
  );
  const [transactions, setTransactions] = useState<Transaction[]>(initialLedger.transactions);
  const [rawBudgets, setRawBudgets] = useState<
    Omit<BudgetItem, 'spent' | 'previousMonthSpent'>[]
  >(initialLedger.budgets);
  const [goals, setGoals] = useState<SavingsGoal[]>(initialLedger.goals);
  const [bills, setBills] = useState<BillReminder[]>(initialLedger.bills);

  // Legacy business demo state (strictly separate from personal finance)
  const [invoices, setInvoices] = useState<BusinessInvoice[]>(DEMO_INVOICES);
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
    if (personalDataSource !== 'local-workspace' || !isAuthenticated) return;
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

  // Persist user's isolated Business Workspaces locally across reloads
  useEffect(() => {
    saveBusinessWorkspaces(user.email, businesses);
  }, [user.email, businesses]);

  const fetchAllPersonalTransactions = useCallback(async (workspaceId: string): Promise<Transaction[]> => {
    const collected: Transaction[] = [];
    const maxPages = 25;
    let page = 1;
    let totalPages = 1;

    while (page <= totalPages && page <= maxPages) {
      const res = await financeApiClient.listTransactions(
        { page, limit: 100, includeArchived: true },
        workspaceId
      );
      const rows = Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
      for (const row of rows) {
        collected.push(mapApiTransaction(row));
      }
      totalPages = res.meta?.pagination?.totalPages ?? 1;
      if (rows.length === 0) break;
      page += 1;
    }
    return collected;
  }, []);

  const loadPersonalWorkspaceFromApi = useCallback(
    async (workspaceId: string): Promise<void> => {
      const [dash, fullTransactions] = await Promise.all([
        financeApiClient.getPersonalDashboard(workspaceId),
        fetchAllPersonalTransactions(workspaceId),
      ]);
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
    },
    [fetchAllPersonalTransactions]
  );

  const refreshPersonalWorkspace = useCallback(async () => {
    if (personalDataSource !== 'mysql' || !personalWorkspaceId) return;
    setPersonalLoading(true);
    try {
      await loadPersonalWorkspaceFromApi(personalWorkspaceId);
    } finally {
      setPersonalLoading(false);
    }
  }, [loadPersonalWorkspaceFromApi, personalDataSource, personalWorkspaceId]);

  // Probe live backend health & hydrate authenticated Personal Finance workspace if MySQL/TiDB is connected
  useEffect(() => {
    let cancelled = false;
    async function hydrateFromApiIfConnected() {
      setPersonalLoading(true);
      try {
        const health = await financeApiClient.checkHealth();
        if (cancelled) return;
        if (!health.data?.database?.connected) {
          setPersonalDataSource('local-workspace');
          return;
        }

        try {
          const meRes = await financeApiClient.request<{
            id?: string;
            email?: string;
            emailVerifiedAt?: string | null;
            profile?: { fullName?: string } | null;
            user?: { id: string; email: string; emailVerifiedAt: string | null; profile?: { fullName?: string } | null };
            workspaces: { id: string; name: string; type: 'PERSONAL' | 'BUSINESS' }[];
          }>('/auth/me');
          if (cancelled || !meRes.data) return;

          const authUser = meRes.data.user ?? meRes.data;
          const resolvedEmail = authUser.email || '';
          const resolvedName = authUser.profile?.fullName?.trim() || resolvedEmail || 'FinTrack User';
          setUser((prev) => ({
            ...prev,
            name: resolvedName,
            email: resolvedEmail || prev.email,
            initials: buildUserInitials(resolvedName),
          }));
          setEmailVerified(Boolean(authUser.emailVerifiedAt));
          setIsAuthenticated(true);

          const personalWs = Array.isArray(meRes.data.workspaces)
            ? meRes.data.workspaces.find((w) => w.type === 'PERSONAL')
            : undefined;
          if (!personalWs) return;

          setPersonalWorkspaceId(personalWs.id);
          financeApiClient.setActiveWorkspaceId(personalWs.id);
          setPersonalDataSource('mysql');

          await loadPersonalWorkspaceFromApi(personalWs.id);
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
            setAccounts([]);
            setTransactions([]);
            setRawBudgets([]);
            setGoals([]);
            setAssetsLiabilities([]);
            setBills([]);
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
          toast.error(
            authErr instanceof Error
              ? `Failed to synchronize your account from the database: ${authErr.message}`
              : 'Failed to synchronize your account from the database.'
          );
        }
      } catch {
        // Backend health endpoint unreachable (e.g. offline/static preview) — stay in local-workspace mode
        if (!cancelled) {
          setPersonalDataSource('local-workspace');
        }
      } finally {
        if (!cancelled) setPersonalLoading(false);
      }
    }
    void hydrateFromApiIfConnected();
    return () => {
      cancelled = true;
    };
  }, [loadPersonalWorkspaceFromApi]);

  const activeBusinesses = useMemo(
    () => businesses.filter((b) => !b.archived),
    [businesses]
  );

  const archivedBusinesses = useMemo(
    () => businesses.filter((b) => b.archived),
    [businesses]
  );

  const activeBusiness = useMemo(
    () =>
      activeBusinesses.find((b) => b.id === activeBusinessId) ??
      activeBusinesses[0] ??
      businesses[0],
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
    (input: CreateBusinessWorkspaceInput) => {
      const created = createStarterBusinessWorkspace(input);
      setBusinesses((prev) => [...prev, created]);
      setActiveBusinessId(created.id);
      setActiveWorkspaceType('business');
      setGlobalSearch('');
      navigate('/business');
      toast.success(`Created "${created.name}" Business Workspace`);
      void systemApiClient
        .recordAuditEvent(
          {
            scope: 'business',
            workspaceKey: `business:${created.id}`,
            workspaceName: created.name,
            currency: created.currency,
            actorRole: 'OWNER',
          },
          {
            action: 'WORKSPACE_CREATED',
            entityType: 'BusinessWorkspace',
            entityId: created.id,
            summary: `Created new isolated business workspace "${created.name}" (${created.industry}).`,
            metadata: { businessType: created.businessType, currency: created.currency },
          }
        )
        .catch(() => undefined);
    },
    [navigate]
  );

  const archiveBusinessWorkspace = useCallback(
    (businessId: string) => {
      const target = businesses.find((b) => b.id === businessId);
      if (!target) return;
      setBusinesses((prev) =>
        prev.map((b) => (b.id === businessId ? { ...b, archived: true } : b))
      );
      setActiveWorkspaceType('personal');
      navigate('/dashboard');
      toast.success(`Archived "${target.name}". Switched back to Personal Finance.`);
    },
    [businesses, navigate]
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
          user?: { id: string; email: string; emailVerifiedAt: string | null; profile?: { fullName?: string } | null };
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

        setUser((prev) => ({
          ...prev,
          name: resolvedName,
          email: resolvedEmail,
          initials: buildUserInitials(resolvedName),
        }));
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

        await loadPersonalWorkspaceFromApi(personalWs.id);

        // DEFAULT WORKSPACE RULE: Fresh login always opens Personal Finance Dashboard
        setActiveWorkspaceType('personal');
        toast.success('Signed in — Personal Finance workspace synchronized');
        navigate('/dashboard');
      } finally {
        setPersonalLoading(false);
      }
    },
    [loadPersonalWorkspaceFromApi, navigate, user.email]
  );

  const signInDemo = useCallback(
    (name?: string, email?: string) => {
      setIsAuthenticated(true);
      setPersonalDataSource('local-workspace');
      setPersonalWorkspaceId(null);
      financeApiClient.setActiveWorkspaceId(null);
      const nextEmail = email?.trim() || user.email;
      if (name || email) {
        const nextName = name?.trim() || user.name;
        setUser({
          ...user,
          name: nextName,
          email: nextEmail,
          initials: buildUserInitials(nextName),
        });
        const loaded = loadPersonalLedger(nextEmail);
        setAccounts(loaded.accounts);
        setPersonalCategories(loaded.categories);
        setTransactions(loaded.transactions);
        setRawBudgets(loaded.budgets);
        setGoals(loaded.goals);
        setAssetsLiabilities(loaded.assetsLiabilities);
        setBills(loaded.bills);
      }
      // DEFAULT WORKSPACE RULE: Fresh login always opens Personal Finance Dashboard
      setActiveWorkspaceType('personal');
      toast.success('Signed in — Personal Finance workspace opened by default');
      navigate('/dashboard');
    },
    [navigate, user]
  );

  const signOutDemo = useCallback(() => {
    void financeApiClient.logout().catch(() => undefined);
    setIsAuthenticated(false);
    setPersonalWorkspaceId(null);
    financeApiClient.setActiveWorkspaceId(null);
    setAccounts([]);
    setTransactions([]);
    setRawBudgets([]);
    setGoals([]);
    setAssetsLiabilities([]);
    setBills([]);
    setPersonalCategories(DEFAULT_PERSONAL_CATEGORIES);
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
          business: 'BUSINESS',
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

  const restoreAccount = useCallback((accountId: string) => {
    setAccounts((prev) =>
      prev.map((a) => (a.id === accountId ? { ...a, archived: false } : a))
    );
    toast.success('Account restored to active accounts');
  }, []);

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
    (
      transactionId: string,
      attachment: { fileName: string; mimeType: string; fileSizeBytes: number; storageUrl: string }
    ) => {
      const created: TransactionReceipt = {
        id: `att-${Date.now()}`,
        fileName: attachment.fileName.trim(),
        mimeType: attachment.mimeType,
        fileSizeBytes: attachment.fileSizeBytes,
        storageUrl: attachment.storageUrl.trim(),
        createdAt: new Date().toISOString(),
      };
      setTransactions((prev) =>
        prev.map((tx) =>
          tx.id === transactionId
            ? { ...tx, attachments: [...(tx.attachments ?? []), created] }
            : tx
        )
      );
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .addTransactionAttachment(transactionId, attachment, personalWorkspaceId)
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to attach receipt'));
      }
      toast.success(`Attached receipt "${created.fileName}"`);
    },
    [personalDataSource, personalWorkspaceId]
  );

  // =========================================================================
  // MODULE 4: BUDGET MANAGEMENT
  // =========================================================================

  const addBudget = useCallback(
    (input: CreatePersonalBudgetInput) => {
      const exists = rawBudgets.some(
        (b) =>
          b.category.toLowerCase() === input.category.toLowerCase() && b.month === input.month
      );
      if (exists) {
        toast.error(`A budget for "${input.category}" already exists for ${input.month}.`);
        return;
      }

      const created = {
        id: `bdg-${Date.now()}`,
        category: input.category,
        month: input.month,
        monthlyLimit: roundMoney(input.monthlyLimit),
        alertThresholdPct: input.alertThresholdPct ?? 80,
      };
      setRawBudgets((prev) => [created, ...prev]);
      toast.success(
        `Created ${input.month} budget for ${input.category} (${formatINR(created.monthlyLimit)})`
      );
    },
    [rawBudgets]
  );

  const editBudget = useCallback(
    (budgetId: string, patch: { monthlyLimit: number; alertThresholdPct?: number }) => {
      setRawBudgets((prev) =>
        prev.map((b) =>
          b.id === budgetId
            ? {
                ...b,
                monthlyLimit: roundMoney(patch.monthlyLimit),
                alertThresholdPct: patch.alertThresholdPct ?? b.alertThresholdPct ?? 80,
              }
            : b
        )
      );
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .updateBudget(
            budgetId,
            { limitAmount: roundMoney(patch.monthlyLimit), alertThresholdPct: patch.alertThresholdPct },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to update budget'));
      }
      toast.success(`Updated monthly budget limit to ${formatINR(patch.monthlyLimit)}`);
    },
    [personalDataSource, personalWorkspaceId]
  );

  const deleteBudget = useCallback(
    (budgetId: string) => {
      setRawBudgets((prev) => prev.filter((b) => b.id !== budgetId));
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .deleteBudget(budgetId, personalWorkspaceId)
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to delete budget'));
      }
      toast.success('Removed monthly budget');
    },
    [personalDataSource, personalWorkspaceId]
  );

  const updateBudgetLimit = useCallback((category: string, newLimit: number) => {
    const currentMonth = new Date().toISOString().slice(0, 7);
    setRawBudgets((prev) => {
      const existing = prev.find(
        (b) => b.category.toLowerCase() === category.toLowerCase() && b.month === currentMonth
      );
      if (existing) {
        return prev.map((b) =>
          b.id === existing.id ? { ...b, monthlyLimit: roundMoney(newLimit) } : b
        );
      }
      return [
        {
          id: `bdg-${Date.now()}`,
          category,
          month: currentMonth,
          monthlyLimit: roundMoney(newLimit),
          alertThresholdPct: 80,
        },
        ...prev,
      ];
    });
    toast.success(`Updated ${category} monthly budget to ${formatINR(newLimit)}`);
  }, []);

  // =========================================================================
  // MODULE 5: SAVINGS GOALS
  // =========================================================================

  const addGoal = useCallback(
    (input: CreateGoalInput) => {
      const target = roundMoney(input.targetAmount);
      const current = roundMoney(input.currentAmount);
      const next: SavingsGoal = {
        id: `goal-${Date.now()}`,
        title: input.title.trim(),
        targetAmount: target,
        currentAmount: current,
        deadline: input.deadline,
        category: input.category,
        monthlyContribution: roundMoney(input.monthlyContribution),
        status: current >= target ? 'completed' : 'active',
        featured: goals.filter((g) => g.status !== 'archived').length === 0,
      };
      setGoals((prev) => [...prev, next]);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .createGoal(
            {
              title: next.title,
              category: next.category,
              targetAmount: next.targetAmount,
              currentAmount: next.currentAmount,
              monthlyContribution: next.monthlyContribution,
              targetDate: next.deadline,
              featured: Boolean(next.featured),
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to create goal'));
      }

      toast.success(`Savings goal "${next.title}" created`);
    },
    [goals, personalDataSource, personalWorkspaceId]
  );

  const editGoal = useCallback(
    (
      goalId: string,
      patch: { title: string; targetAmount: number; deadline: string; monthlyContribution: number }
    ) => {
      setGoals((prev) =>
        prev.map((g) =>
          g.id === goalId
            ? {
                ...g,
                title: patch.title.trim(),
                targetAmount: roundMoney(patch.targetAmount),
                deadline: patch.deadline,
                monthlyContribution: roundMoney(patch.monthlyContribution),
              }
            : g
        )
      );
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .updateGoal(
            goalId,
            {
              title: patch.title.trim(),
              targetAmount: roundMoney(patch.targetAmount),
              targetDate: patch.deadline,
              monthlyContribution: roundMoney(patch.monthlyContribution),
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to update goal'));
      }
      toast.success(`Updated savings goal "${patch.title.trim()}"`);
    },
    [personalDataSource, personalWorkspaceId]
  );

  const contributeToGoal = useCallback(
    (goalId: string, amount: number, fromAccountId?: string) => {
      const cleanAmount = roundMoney(amount);
      const targetGoal = goals.find((g) => g.id === goalId);
      if (!targetGoal) return;
      if (targetGoal.status === 'archived') {
        toast.error('Cannot contribute to an archived goal.');
        return;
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

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .contributeGoal(goalId, { amount: cleanAmount, fromAccountId }, personalWorkspaceId)
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to record contribution'));
      }

      toast.success(`Recorded ${formatINR(cleanAmount)} contribution toward "${targetGoal.title}"`);
    },
    [goals, personalDataSource, personalWorkspaceId]
  );

  const completeGoal = useCallback(
    (goalId: string) => {
      const target = goals.find((g) => g.id === goalId);
      if (!target) return;
      setGoals((prev) =>
        prev.map((g) => (g.id === goalId ? { ...g, status: 'completed' } : g))
      );
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .completeGoal(goalId, personalWorkspaceId)
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to complete goal'));
      }
      toast.success(`Marked "${target.title}" as completed`);
    },
    [goals, personalDataSource, personalWorkspaceId]
  );

  const archiveGoal = useCallback(
    (goalId: string) => {
      const target = goals.find((g) => g.id === goalId);
      if (!target) return;
      setGoals((prev) =>
        prev.map((g) => (g.id === goalId ? { ...g, status: 'archived', featured: false } : g))
      );
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .archiveGoal(goalId, personalWorkspaceId)
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to archive goal'));
      }
      toast.success(`Archived savings goal "${target.title}"`);
    },
    [goals, personalDataSource, personalWorkspaceId]
  );

  // =========================================================================
  // MODULE 6: ASSETS AND LIABILITIES
  // =========================================================================

  const addAsset = useCallback(
    (input: CreatePersonalAssetInput) => {
      const created: AssetLiabilityItem = {
        id: `asset-${Date.now()}`,
        name: input.name.trim(),
        kind: 'asset',
        subCategory: input.subCategory.trim(),
        value: roundMoney(input.value),
        liquidity: input.liquidity,
        valuationDate: input.valuationDate,
        notes: input.notes?.trim() || undefined,
        changePercent: 0,
      };
      setAssetsLiabilities((prev) => [created, ...prev]);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .createAsset(
            {
              name: created.name,
              assetType: 'OTHER',
              currentValue: created.value,
              liquidity: created.liquidity,
              valuationDate: created.valuationDate,
              notes: created.notes,
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to sync asset'));
      }

      toast.success(`Added asset "${created.name}" (${formatINR(created.value)})`);
    },
    [personalDataSource, personalWorkspaceId]
  );

  const updateAssetValuation = useCallback(
    (
      assetId: string,
      patch: {
        name?: string;
        value: number;
        valuationDate: string;
        liquidity?: 'High' | 'Medium' | 'Low';
        notes?: string;
      }
    ) => {
      setAssetsLiabilities((prev) =>
        prev.map((item) =>
          item.id === assetId
            ? {
                ...item,
                name: patch.name?.trim() || item.name,
                value: roundMoney(patch.value),
                valuationDate: patch.valuationDate,
                liquidity: patch.liquidity ?? item.liquidity,
                notes: patch.notes !== undefined ? patch.notes.trim() || undefined : item.notes,
              }
            : item
        )
      );
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .updateAsset(
            assetId,
            {
              name: patch.name?.trim(),
              currentValue: roundMoney(patch.value),
              valuationDate: patch.valuationDate,
              liquidity: patch.liquidity,
              notes: patch.notes?.trim(),
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to update asset valuation'));
      }
      toast.success(`Updated valuation to ${formatINR(patch.value)}`);
    },
    [personalDataSource, personalWorkspaceId]
  );

  const deleteAsset = useCallback(
    (assetId: string) => {
      setAssetsLiabilities((prev) => prev.filter((item) => item.id !== assetId));
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .deleteAsset(assetId, personalWorkspaceId)
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to delete asset'));
      }
      toast.success('Removed asset from balance sheet');
    },
    [personalDataSource, personalWorkspaceId]
  );

  const addLiability = useCallback(
    (input: CreatePersonalLiabilityInput) => {
      const created: AssetLiabilityItem = {
        id: `liab-${Date.now()}`,
        name: input.name.trim(),
        kind: 'liability',
        subCategory: input.subCategory.trim(),
        value: roundMoney(input.outstandingAmount),
        principalAmount: roundMoney(input.principalAmount),
        interestRate: input.interestRate,
        lenderName: input.lenderName?.trim() || undefined,
        dueDate: input.dueDate,
        notes: input.notes?.trim() || undefined,
        liquidity: 'Low',
        changePercent: 0,
      };
      setAssetsLiabilities((prev) => [created, ...prev]);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .createLiability(
            {
              name: created.name,
              liabilityType: 'LOAN',
              principalAmount: created.principalAmount ?? created.value,
              outstandingBalance: created.value,
              interestRate: created.interestRate,
              lenderName: created.lenderName,
              dueDate: created.dueDate,
              notes: created.notes,
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to sync liability'));
      }

      toast.success(`Added liability "${created.name}" (${formatINR(created.value)})`);
    },
    [personalDataSource, personalWorkspaceId]
  );

  const updateLiabilityBalance = useCallback(
    (
      liabilityId: string,
      patch: {
        name?: string;
        outstandingAmount: number;
        interestRate?: number;
        dueDate?: string;
        notes?: string;
      }
    ) => {
      setAssetsLiabilities((prev) =>
        prev.map((item) =>
          item.id === liabilityId
            ? {
                ...item,
                name: patch.name?.trim() || item.name,
                value: roundMoney(patch.outstandingAmount),
                interestRate: patch.interestRate ?? item.interestRate,
                dueDate: patch.dueDate ?? item.dueDate,
                notes: patch.notes !== undefined ? patch.notes.trim() || undefined : item.notes,
              }
            : item
        )
      );
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .updateLiability(
            liabilityId,
            {
              name: patch.name?.trim(),
              outstandingBalance: roundMoney(patch.outstandingAmount),
              interestRate: patch.interestRate,
              dueDate: patch.dueDate,
              notes: patch.notes?.trim(),
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to update liability'));
      }
      toast.success(`Updated outstanding amount to ${formatINR(patch.outstandingAmount)}`);
    },
    [personalDataSource, personalWorkspaceId]
  );

  const deleteLiability = useCallback(
    (liabilityId: string) => {
      setAssetsLiabilities((prev) => prev.filter((item) => item.id !== liabilityId));
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .deleteLiability(liabilityId, personalWorkspaceId)
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to delete liability'));
      }
      toast.success('Removed liability from balance sheet');
    },
    [personalDataSource, personalWorkspaceId]
  );

  // =========================================================================
  // MODULE 7: BILLS AND PAYMENTS (with strict duplicate-payment prevention)
  // =========================================================================

  const addBill = useCallback(
    (input: CreatePersonalBillInput) => {
      const meta = computeBillDueMeta(input.dueDate, 'upcoming');
      const created: BillReminder = {
        id: `bill-${Date.now()}`,
        title: input.title.trim(),
        provider: input.provider.trim(),
        category: input.category,
        amount: roundMoney(input.amount),
        dueDate: input.dueDate,
        dueLabel: meta.dueLabel,
        status: meta.status,
        recurrence: input.recurrence,
        autopay: input.autopay,
        notes: input.notes?.trim() || undefined,
      };
      setBills((prev) => [created, ...prev]);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .createBill(
            {
              title: created.title,
              providerName: created.provider,
              amount: created.amount,
              dueDate: created.dueDate,
              recurrence: (created.recurrence ?? 'monthly').toUpperCase(),
              autopay: created.autopay,
              notes: created.notes,
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to sync bill'));
      }

      toast.success(`Added personal bill "${created.title}" (${formatINR(created.amount)})`);
    },
    [personalDataSource, personalWorkspaceId]
  );

  const editBill = useCallback(
    (
      billId: string,
      patch: {
        title: string;
        provider: string;
        amount: number;
        dueDate: string;
        autopay: boolean;
        notes?: string;
      }
    ) => {
      setBills((prev) =>
        prev.map((b) => {
          if (b.id !== billId) return b;
          const meta = computeBillDueMeta(patch.dueDate, b.status);
          return {
            ...b,
            title: patch.title.trim(),
            provider: patch.provider.trim(),
            amount: b.status === 'paid' ? b.amount : roundMoney(patch.amount),
            dueDate: b.status === 'paid' ? b.dueDate : patch.dueDate,
            dueLabel: meta.dueLabel,
            status: meta.status,
            autopay: patch.autopay,
            notes: patch.notes?.trim() || undefined,
          };
        })
      );
      toast.success(`Updated bill "${patch.title.trim()}"`);
    },
    []
  );

  const deleteBill = useCallback(
    (billId: string) => {
      const target = bills.find((b) => b.id === billId);
      if (!target) return;
      if (target.status === 'paid') {
        toast.error('Paid bills cannot be deleted.');
        return;
      }
      setBills((prev) => prev.filter((b) => b.id !== billId));
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .deleteBill(billId, personalWorkspaceId)
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to delete bill'));
      }
      toast.success(`Removed unpaid bill "${target.title}"`);
    },
    [bills, personalDataSource, personalWorkspaceId]
  );

  const markBillPaid = useCallback(
    (billId: string, options?: { accountId?: string; paymentMethod?: string }) => {
      const bill = bills.find((b) => b.id === billId);
      if (!bill) return;

      // Strict duplicate payment guard
      if (bill.status === 'paid' || bill.paidAt) {
        toast.error('Duplicate payment blocked: this bill has already been paid.');
        return;
      }

      const activePersonalAccounts = accounts.filter(
        (a) => a.workspace === 'personal' && !a.archived
      );
      const selectedAccount =
        activePersonalAccounts.find((a) => a.id === options?.accountId) ??
        activePersonalAccounts[0];

      const todayIso = new Date().toISOString().slice(0, 10);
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

      if (personalDataSource === 'mysql' && personalWorkspaceId && selectedAccount) {
        void financeApiClient
          .payBill(
            billId,
            {
              accountId: selectedAccount.id,
              paymentMethod: options?.paymentMethod ?? 'BANK_TRANSFER',
              paymentDate: todayIso,
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to sync bill payment'));
      }

      toast.success(`Paid "${bill.title}" (${formatINR(bill.amount)})`);
    },
    [accounts, bills, personalDataSource, personalWorkspaceId]
  );

  const toggleBillAutopay = useCallback((billId: string) => {
    setBills((prev) =>
      prev.map((b) => (b.id === billId ? { ...b, autopay: !b.autopay } : b))
    );
  }, []);

  const applySuggestedBudgetAction = useCallback(
    (messageId: string, action: SuggestedBudgetAction) => {
      updateBudgetLimit(action.category, action.newLimit);
      setAiMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId && msg.action
            ? { ...msg, action: { ...msg.action, applied: true } }
            : msg
        )
      );
    },
    [updateBudgetLimit]
  );

  const sendAiPrompt = useCallback(
    (prompt: string) => {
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
      enrichedBills,
      budgets,
      financialHealth,
      goals,
      netWorth,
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
    (patch: {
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
    }) => {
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
    },
    [updateActiveBusiness]
  );

  const addBusinessAccount = useCallback(
    (input: {
      name: string;
      bankName: string;
      accountType: BusinessAccount['accountType'];
      maskedNumber?: string;
      openingBalance: number;
    }) => {
      const cleanBal = roundBizMoney(Math.max(0, input.openingBalance));
      updateActiveBusiness((company) => ({
        ...company,
        accounts: [
          ...company.accounts,
          {
            id: `bacc-${Date.now()}`,
            companyId: company.id,
            name: input.name.trim(),
            bankName: input.bankName.trim(),
            accountType: input.accountType,
            maskedNumber:
              input.maskedNumber?.trim() || (input.accountType === 'cash' ? 'CASH' : '••••'),
            balance: cleanBal,
            openingBalance: cleanBal,
            changePercent: 0,
            archived: false,
          },
        ],
      }));
      toast.success(`Added business account "${input.name.trim()}"`);
    },
    [updateActiveBusiness]
  );

  const updateBusinessAccount = useCallback(
    (
      accountId: string,
      patch: {
        name: string;
        bankName: string;
        accountType: BusinessAccount['accountType'];
        maskedNumber?: string;
      }
    ) => {
      updateActiveBusiness((company) => {
        const target = company.accounts.find((a) => a.id === accountId);
        if (!target) return company;
        const oldName = target.name;
        const nextName = patch.name.trim();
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
      toast.success(`Updated account "${patch.name.trim()}"`);
    },
    [updateActiveBusiness]
  );

  const archiveBusinessAccount = useCallback(
    (accountId: string) => {
      updateActiveBusiness((company) => ({
        ...company,
        accounts: company.accounts.map((a) =>
          a.id === accountId ? { ...a, archived: true } : a
        ),
      }));
      toast.success('Business account archived');
    },
    [updateActiveBusiness]
  );

  const restoreBusinessAccount = useCallback(
    (accountId: string) => {
      updateActiveBusiness((company) => ({
        ...company,
        accounts: company.accounts.map((a) =>
          a.id === accountId ? { ...a, archived: false } : a
        ),
      }));
      toast.success('Business account restored');
    },
    [updateActiveBusiness]
  );

  const addBusinessCategory = useCallback(
    (name: string, kind: 'income' | 'expense') => {
      const clean = name.trim();
      if (clean.length < 2) return;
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
    },
    [updateActiveBusiness]
  );

  const addBusinessTransaction = useCallback(
    (input: CreateBusinessTransactionInput) => {
      const cleanAmt = roundBizMoney(input.amount);
      updateActiveBusiness((company) => {
        const matchedAccount = company.accounts.find(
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
          accountId: matchedAccount?.id,
          accountName: matchedAccount?.name ?? input.accountName,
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
    },
    [activeBusiness.currency, updateActiveBusiness]
  );

  const addBusinessTransfer = useCallback(
    (input: {
      fromAccountId: string;
      toAccountId: string;
      amount: number;
      date: string;
      notes?: string;
    }) => {
      if (input.fromAccountId === input.toAccountId) {
        toast.error('Source and destination accounts must be different.');
        return;
      }
      const cleanAmt = roundBizMoney(input.amount);
      if (cleanAmt <= 0) {
        toast.error('Transfer amount must be greater than zero.');
        return;
      }
      let transferLabel = '';
      updateActiveBusiness((company) => {
        const fromAcc = company.accounts.find((a) => a.id === input.fromAccountId && !a.archived);
        const toAcc = company.accounts.find((a) => a.id === input.toAccountId && !a.archived);
        if (!fromAcc || !toAcc) return company;
        transferLabel = `${fromAcc.name} → ${toAcc.name}`;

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

      if (transferLabel) {
        toast.success(
          `Transferred ${formatBusinessCurrency(cleanAmt, activeBusiness.currency)} (${transferLabel}) — excluded from P&L`
        );
      }
    },
    [activeBusiness.currency, updateActiveBusiness]
  );

  const addBusinessTransactionAttachment = useCallback(
    (txId: string, attachment: Omit<BusinessAttachment, 'id' | 'uploadedAt'>) => {
      updateActiveBusiness((company) => ({
        ...company,
        transactions: company.transactions.map((tx) =>
          tx.id === txId
            ? {
                ...tx,
                attachments: [
                  ...(tx.attachments ?? []),
                  {
                    ...attachment,
                    id: `batt-${Date.now()}`,
                    uploadedAt: new Date().toISOString().slice(0, 10),
                  },
                ],
              }
            : tx
        ),
      }));
      toast.success(`Attached receipt "${attachment.fileName}"`);
    },
    [updateActiveBusiness]
  );

  const deleteBusinessTransaction = useCallback(
    (txId: string) => {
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
    },
    [updateActiveBusiness]
  );

  const addBusinessParty = useCallback(
    (input: {
      name: string;
      organization: string;
      email: string;
      phone?: string;
      address?: string;
      paymentTermsDays?: number;
      role: 'customer' | 'vendor';
      gstin: string;
    }) => {
      updateActiveBusiness((company) => ({
        ...company,
        parties: [
          {
            id: `bp-${Date.now()}`,
            companyId: company.id,
            name: input.name.trim(),
            organization: input.organization.trim() || input.name.trim(),
            email: input.email.trim(),
            phone: input.phone?.trim() || undefined,
            address: input.address?.trim() || undefined,
            paymentTermsDays: input.paymentTermsDays ?? (input.role === 'vendor' ? 30 : undefined),
            role: input.role,
            gstin: input.gstin.trim() || 'Unregistered',
            volume: 0,
            status: 'active',
          },
          ...company.parties,
        ],
      }));
      toast.success(`Added ${input.role === 'customer' ? 'customer' : 'vendor'} "${input.organization || input.name}"`);
    },
    [updateActiveBusiness]
  );

  const updateBusinessParty = useCallback(
    (partyId: string, patch: Partial<Omit<BusinessParty, 'id' | 'companyId'>>) => {
      updateActiveBusiness((company) => ({
        ...company,
        parties: company.parties.map((p) => (p.id === partyId ? { ...p, ...patch } : p)),
      }));
      toast.success('Contact details updated');
    },
    [updateActiveBusiness]
  );

  const addBusinessProduct = useCallback(
    (input: {
      sku: string;
      name: string;
      description?: string;
      type: BusinessProduct['type'];
      unitPrice: number;
      gstRate: number;
      active?: boolean;
    }) => {
      updateActiveBusiness((company) => ({
        ...company,
        products: [
          {
            id: `prod-${Date.now()}`,
            companyId: company.id,
            sku: input.sku.trim().toUpperCase(),
            name: input.name.trim(),
            description: input.description?.trim() || undefined,
            type: input.type,
            unitPrice: roundBizMoney(input.unitPrice),
            monthlyUnits: 0,
            gstRate: input.gstRate,
            active: input.active ?? true,
          },
          ...company.products,
        ],
      }));
      toast.success(`Added ${input.type.toLowerCase()} "${input.name.trim()}"`);
    },
    [updateActiveBusiness]
  );

  const updateBusinessProduct = useCallback(
    (productId: string, patch: Partial<Omit<BusinessProduct, 'id' | 'companyId'>>) => {
      updateActiveBusiness((company) => ({
        ...company,
        products: company.products.map((p) => (p.id === productId ? { ...p, ...patch } : p)),
      }));
      toast.success('Catalog item updated');
    },
    [updateActiveBusiness]
  );

  const toggleBusinessProductActive = useCallback(
    (productId: string) => {
      updateActiveBusiness((company) => ({
        ...company,
        products: company.products.map((p) =>
          p.id === productId ? { ...p, active: !p.active } : p
        ),
      }));
    },
    [updateActiveBusiness]
  );

  const addCompanyInvoice = useCallback(
    (input: CreateInvoiceInput) => {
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
      void systemApiClient
        .recordAuditEvent(
          {
            scope: 'business',
            workspaceKey: `business:${activeBusiness.id}`,
            workspaceName: activeBusiness.name,
            currency: activeBusiness.currency,
            actorRole: 'OWNER',
          },
          {
            action: 'INVOICE_CREATED',
            entityType: 'Invoice',
            entityId: input.invoiceNumber.trim(),
            summary: `Issued invoice ${input.invoiceNumber.trim()} to ${input.clientName.trim()} for ${formatBusinessCurrency(totals.totalAmount, activeBusiness.currency)}.`,
            metadata: {
              invoiceNumber: input.invoiceNumber.trim(),
              totalAmount: totals.totalAmount,
              dueDate: input.dueDate,
            },
          }
        )
        .catch(() => undefined);
    },
    [activeBusiness.currency, activeBusiness.id, activeBusiness.name, updateActiveBusiness]
  );

  const updateCompanyInvoice = useCallback(
    (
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
    ) => {
      let blockedReason = '';
      updateActiveBusiness((company) => {
        const existing = company.invoices.find((i) => i.id === invoiceId);
        if (!existing) return company;
        if (existing.status === 'paid') {
          blockedReason = 'Paid invoices are finalized and cannot be modified.';
          return company;
        }

        const rawItems = patch.items ?? existing.items;
        const discount = patch.discountTotal ?? existing.discountTotal;
        const totals = computeInvoiceLineTotals(rawItems, discount, existing.amountPaid);

        if (totals.totalAmount < existing.amountPaid) {
          blockedReason = 'Invoice total cannot be reduced below the amount already paid.';
          return company;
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

        return {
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
        };
      });

      if (blockedReason) {
        toast.error(blockedReason);
      } else {
        toast.success('Invoice updated');
      }
    },
    [updateActiveBusiness]
  );

  /**
   * Records a real partial or full payment against an invoice.
   * Invoices are NEVER marked 'paid' without a recorded payment covering the full balance.
   */
  const recordInvoicePayment = useCallback(
    (input: {
      invoiceId: string;
      amount: number;
      date: string;
      method: BusinessPaymentMethod;
      accountId: string;
      referenceNo?: string;
      notes?: string;
    }): boolean => {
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
      void systemApiClient
        .recordAuditEvent(
          {
            scope: 'business',
            workspaceKey: `business:${activeBusiness.id}`,
            workspaceName: activeBusiness.name,
            currency: activeBusiness.currency,
            actorRole: 'OWNER',
          },
          {
            action: 'INVOICE_PAYMENT_RECORDED',
            entityType: 'Payment',
            entityId: targetInv.invoiceNumber,
            summary: `Recorded ${nextStatus === 'paid' ? 'full' : 'partial'} payment of ${formatBusinessCurrency(cleanAmt, activeBusiness.currency)} on invoice ${targetInv.invoiceNumber}.`,
            metadata: {
              invoiceNumber: targetInv.invoiceNumber,
              amount: cleanAmt,
              method: input.method,
              remainingBalance: nextDue,
            },
          }
        )
        .catch(() => undefined);
      return true;
    },
    [
      activeBusiness.accounts,
      activeBusiness.currency,
      activeBusiness.id,
      activeBusiness.invoices,
      activeBusiness.name,
      updateActiveBusiness,
    ]
  );

  const addBusinessBill = useCallback(
    (input: {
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
    }) => {
      const meta = computeBillDueMeta(input.dueDate, 'upcoming');
      updateActiveBusiness((company) => {
        const matchedVendor = company.parties.find(
          (p) =>
            p.role === 'vendor' &&
            (p.id === input.vendorId ||
              p.name.toLowerCase() === input.vendorName.toLowerCase() ||
              p.organization.toLowerCase() === input.vendorName.toLowerCase())
        );

        const created: BusinessBill = {
          id: `bbill-${Date.now()}`,
          companyId: company.id,
          vendorId: matchedVendor?.id ?? input.vendorId,
          entryType: input.entryType,
          referenceNo: input.referenceNo?.trim() || undefined,
          title: input.title.trim(),
          vendorName: matchedVendor?.name ?? input.vendorName.trim(),
          category: input.category,
          dueDate: input.dueDate,
          dueLabel: meta.dueLabel,
          amount: roundBizMoney(input.amount),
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
    },
    [updateActiveBusiness]
  );

  const updateBusinessBill = useCallback(
    (billId: string, patch: Partial<Omit<BusinessBill, 'id' | 'companyId'>>) => {
      updateActiveBusiness((company) => ({
        ...company,
        bills: company.bills.map((b) => (b.id === billId ? { ...b, ...patch } : b)),
      }));
      toast.success('Vendor bill updated');
    },
    [updateActiveBusiness]
  );

  const deleteBusinessBill = useCallback(
    (billId: string) => {
      updateActiveBusiness((company) => ({
        ...company,
        bills: company.bills.filter((b) => b.id !== billId),
      }));
      toast.success('Removed vendor bill entry');
    },
    [updateActiveBusiness]
  );

  const payBusinessBill = useCallback(
    (
      billId: string,
      options?: {
        accountId?: string;
        method?: BusinessPaymentMethod;
        paymentDate?: string;
        referenceNo?: string;
      }
    ) => {
      let paidBillTitle = '';
      let paidBillAmount = 0;

      updateActiveBusiness((company) => {
        const target = company.bills.find((b) => b.id === billId);
        if (!target || target.status === 'paid') return company;
        paidBillTitle = target.title;
        paidBillAmount = target.amount;

        const payAcc =
          company.accounts.find((a) => a.id === options?.accountId && !a.archived) ??
          company.accounts.find((a) => !a.archived) ??
          company.accounts[0];
        const payDate = options?.paymentDate || new Date().toISOString().slice(0, 10);
        const payMethod: BusinessPaymentMethod = options?.method ?? 'Bank Transfer';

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

      if (paidBillTitle) {
        toast.success(
          `Recorded vendor payment for ${paidBillTitle} (${formatBusinessCurrency(paidBillAmount, activeBusiness.currency)})`
        );
      }
    },
    [activeBusiness.currency, updateActiveBusiness]
  );

  const toggleBusinessBillAutopay = useCallback(
    (billId: string) => {
      updateActiveBusiness((company) => ({
        ...company,
        bills: company.bills.map((b) =>
          b.id === billId ? { ...b, autopay: !b.autopay } : b
        ),
      }));
    },
    [updateActiveBusiness]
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
    (input: {
      name: string;
      scope: BusinessBudgetScope;
      scopeLabel: string;
      category: string;
      monthlyLimit: number;
    }) => {
      updateActiveBusiness((company) => ({
        ...company,
        budgets: [
          {
            id: `bbdg-${Date.now()}`,
            companyId: company.id,
            name: input.name.trim(),
            scope: input.scope,
            scopeLabel: input.scopeLabel.trim() || input.name.trim(),
            category: input.category,
            monthlyLimit: roundBizMoney(input.monthlyLimit),
            spent: 0,
          },
          ...company.budgets,
        ],
      }));
      toast.success(`Created ${input.scope.replace('_', ' ')} budget "${input.name.trim()}"`);
    },
    [updateActiveBusiness]
  );

  const updateBusinessBudget = useCallback(
    (budgetId: string, patch: Partial<Omit<BusinessBudget, 'id' | 'companyId'>>) => {
      updateActiveBusiness((company) => ({
        ...company,
        budgets: company.budgets.map((b) => (b.id === budgetId ? { ...b, ...patch } : b)),
      }));
      toast.success('Business budget updated');
    },
    [updateActiveBusiness]
  );

  const deleteBusinessBudget = useCallback(
    (budgetId: string) => {
      updateActiveBusiness((company) => ({
        ...company,
        budgets: company.budgets.filter((b) => b.id !== budgetId),
      }));
      toast.success('Business budget removed');
    },
    [updateActiveBusiness]
  );

  const updateBusinessBudgetLimit = useCallback(
    (category: string, newLimit: number) => {
      updateActiveBusiness((company) => ({
        ...company,
        budgets: company.budgets.map((b) =>
          b.category === category ? { ...b, monthlyLimit: newLimit } : b
        ),
      }));
      toast.success(`Updated ${category} budget cap to ${formatBusinessCurrency(newLimit, activeBusiness.currency)}`);
    },
    [activeBusiness.currency, updateActiveBusiness]
  );

  const sendBusinessAiPrompt = useCallback(
    (prompt: string) => {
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
    [activeBusiness, businessExpenseSlices, businessHealth, businessKpis, updateActiveBusiness]
  );

  const inviteBusinessMember = useCallback(
    (email: string, role: 'Admin' | 'Accountant' | 'Employee') => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        toast.error('Please enter a valid work email address.');
        return;
      }
      const alreadyMember = activeBusiness.team.some(
        (m) => m.email.toLowerCase() === cleanEmail
      );
      if (alreadyMember) {
        toast.error('This user is already an active member of this business workspace.');
        return;
      }
      const alreadyInvited = activeBusiness.invitations.some(
        (i) => i.email.toLowerCase() === cleanEmail && i.status === 'Pending'
      );
      if (alreadyInvited) {
        toast.error('A pending invitation already exists for this email.');
        return;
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
      void systemApiClient
        .recordAuditEvent(
          {
            scope: 'business',
            workspaceKey: `business:${activeBusiness.id}`,
            workspaceName: activeBusiness.name,
            currency: activeBusiness.currency,
            actorRole: 'OWNER',
          },
          {
            action: 'MEMBER_INVITED',
            entityType: 'WorkspaceInvitation',
            entityId: cleanEmail,
            summary: `Invited ${cleanEmail} to ${activeBusiness.name} with role ${role}.`,
            metadata: { invitedEmail: cleanEmail, assignedRole: role },
          }
        )
        .catch(() => undefined);
    },
    [
      activeBusiness.currency,
      activeBusiness.id,
      activeBusiness.invitations,
      activeBusiness.name,
      activeBusiness.team,
      updateActiveBusiness,
    ]
  );

  const acceptBusinessInvitation = useCallback(
    (invitationId: string) => {
      const inv = activeBusiness.invitations.find((i) => i.id === invitationId);
      if (!inv || inv.status !== 'Pending') return;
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
    },
    [activeBusiness.invitations, updateActiveBusiness]
  );

  const revokeBusinessInvitation = useCallback(
    (invitationId: string) => {
      updateActiveBusiness((company) => ({
        ...company,
        invitations: company.invitations.map((i) =>
          i.id === invitationId ? { ...i, status: 'Revoked' } : i
        ),
      }));
      toast.info('Invitation revoked');
    },
    [updateActiveBusiness]
  );

  const changeBusinessMemberRole = useCallback(
    (memberId: string, role: 'Admin' | 'Accountant' | 'Employee') => {
      updateActiveBusiness((company) => ({
        ...company,
        team: company.team.map((m) =>
          m.id === memberId && m.role !== 'Owner' ? { ...m, role } : m
        ),
      }));
      toast.success(`Updated member role to ${role}`);
      void systemApiClient
        .recordAuditEvent(
          {
            scope: 'business',
            workspaceKey: `business:${activeBusiness.id}`,
            workspaceName: activeBusiness.name,
            currency: activeBusiness.currency,
            actorRole: 'OWNER',
          },
          {
            action: 'MEMBER_ROLE_CHANGED',
            entityType: 'WorkspaceMember',
            entityId: memberId,
            summary: `Updated team member role to ${role} in ${activeBusiness.name}.`,
            metadata: { memberId, newRole: role },
          }
        )
        .catch(() => undefined);
    },
    [activeBusiness.currency, activeBusiness.id, activeBusiness.name, updateActiveBusiness]
  );

  const removeBusinessMember = useCallback(
    (memberId: string) => {
      const member = activeBusiness.team.find((m) => m.id === memberId);
      if (!member || member.role === 'Owner') {
        toast.error('Business Owner cannot be removed.');
        return;
      }
      updateActiveBusiness((company) => ({
        ...company,
        team: company.team.filter((m) => m.id !== memberId),
      }));
      toast.success(`Removed ${member.name} from ${activeBusiness.name}`);
      void systemApiClient
        .recordAuditEvent(
          {
            scope: 'business',
            workspaceKey: `business:${activeBusiness.id}`,
            workspaceName: activeBusiness.name,
            currency: activeBusiness.currency,
            actorRole: 'OWNER',
          },
          {
            action: 'MEMBER_REMOVED',
            severity: 'warning',
            entityType: 'WorkspaceMember',
            entityId: memberId,
            summary: `Removed ${member.name} (${member.email}) from ${activeBusiness.name}.`,
            metadata: { removedEmail: member.email, priorRole: member.role },
          }
        )
        .catch(() => undefined);
    },
    [
      activeBusiness.currency,
      activeBusiness.id,
      activeBusiness.name,
      activeBusiness.team,
      updateActiveBusiness,
    ]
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
    personalLoading,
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
