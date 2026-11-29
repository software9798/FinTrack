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
  BusinessAiMessage,
  BusinessDateFilter,
  BusinessExpenseCategory,
  BusinessExpenseSlice,
  BusinessHealthMetrics,
  BusinessKpiSummary,
  BusinessTransaction,
  BusinessWorkspaceData,
  CompanyInvoice,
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
  computeBusinessExpenseBreakdown,
  computeBusinessHealth,
  computeBusinessKpis,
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

  // Personal Actions (Modules 1-7)
  addAccount: (input: CreatePersonalAccountInput) => void;
  editAccount: (
    accountId: string,
    patch: {
      name: string;
      institution: string;
      accountType: FinancialAccount['accountType'];
      maskedNumber?: string;
    }
  ) => void;
  archiveAccount: (accountId: string) => void;
  restoreAccount: (accountId: string) => void;

  addCategory: (input: CreatePersonalCategoryInput) => PersonalCategory | null;

  addTransaction: (input: CreateTransactionInput) => void;
  editTransaction: (id: string, patch: EditTransactionPatch) => void;
  archiveTransaction: (id: string) => void;
  deleteTransaction: (id: string) => void;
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

  // Business Actions (strictly scoped to activeBusiness)
  addBusinessTransaction: (input: CreateBusinessTransactionInput) => void;
  deleteBusinessTransaction: (txId: string) => void;
  addCompanyInvoice: (input: CreateInvoiceInput) => void;
  markCompanyInvoicePaid: (invoiceId: string) => void;
  payBusinessBill: (billId: string) => void;
  toggleBusinessBillAutopay: (billId: string) => void;
  contributeBusinessGoal: (goalId: string, amount: number) => void;
  updateBusinessBudgetLimit: (category: BusinessExpenseCategory, newLimit: number) => void;
  sendBusinessAiPrompt: (prompt: string) => void;
  updateCompanyProfile: (patch: { name: string; industry: string; gstin: string }) => void;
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
}

const FinanceStoreContext = createContext<FinanceStoreValue | null>(null);

export function FinanceStoreProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<AppRoute>(resolveInitialRoute);
  const [activeWorkspaceType, setActiveWorkspaceType] = useState<'personal' | 'business'>(() =>
    resolveInitialRoute().startsWith('/business') ? 'business' : 'personal'
  );
  const [businesses, setBusinesses] = useState<BusinessWorkspaceData[]>(DEMO_BUSINESS_WORKSPACES);
  const [activeBusinessId, setActiveBusinessId] = useState<string>(DEMO_BUSINESS_WORKSPACES[0].id);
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

  const [aiMessages, setAiMessages] = useState<AiChatMessage[]>([
    {
      id: 'ai-welcome',
      role: 'assistant',
      timestamp: 'Now',
      content:
        'Welcome to your Personal Finance Assistant! Add accounts, transactions, budgets, or savings goals and ask me to analyze your real cash flow and net worth.',
    },
  ]);

  // Persist user's personal finance ledger changes locally when in local-workspace mode
  useEffect(() => {
    if (personalDataSource !== 'local-workspace') return;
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
    user.email,
    accounts,
    personalCategories,
    transactions,
    rawBudgets,
    goals,
    assetsLiabilities,
    bills,
  ]);

  // Probe live backend health & hydrate authenticated Personal Finance workspace if MySQL is connected
  useEffect(() => {
    let cancelled = false;
    async function hydrateFromApiIfConnected() {
      setPersonalLoading(true);
      try {
        const health = await financeApiClient.checkHealth();
        if (cancelled || !health.data?.database?.connected) {
          setPersonalDataSource('local-workspace');
          return;
        }
        const meRes = await financeApiClient.request<{
          user: { id: string; email: string; emailVerifiedAt: string | null; profile?: { fullName: string } };
          workspaces: { id: string; name: string; type: 'PERSONAL' | 'BUSINESS' }[];
        }>('/auth/me');
        if (cancelled || !meRes.data) return;

        const personalWs = meRes.data.workspaces.find((w) => w.type === 'PERSONAL');
        if (!personalWs) return;

        setPersonalWorkspaceId(personalWs.id);
        financeApiClient.setActiveWorkspaceId(personalWs.id);
        setPersonalDataSource('mysql');

        const dash = await financeApiClient.getPersonalDashboard(personalWs.id);
        if (cancelled || !dash.data) return;
        const d = dash.data as Record<string, unknown>;

        if (Array.isArray(d.accounts)) {
          const mapType = (t: string): FinancialAccount['accountType'] => {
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
          };
          setAccounts(
            (d.accounts as Record<string, unknown>[]).map((a) => ({
              id: String(a.id),
              name: String(a.name),
              institution: String(a.institution),
              accountType: mapType(String(a.accountType)),
              maskedNumber: String(a.maskedNumber || '••••'),
              openingBalance: Number(a.openingBalance || 0),
              balance: Number(a.currentBalance || 0),
              changePercent: 0,
              workspace: 'personal',
              currency: 'INR',
              archived: a.isActive === false,
            }))
          );
        }
        if (Array.isArray(d.categories) && d.categories.length > 0) {
          setPersonalCategories(
            (d.categories as Record<string, unknown>[]).map((c) => ({
              id: String(c.id),
              name: String(c.name),
              kind: String(c.kind) === 'INCOME' ? 'income' : 'expense',
              colorHex: String(c.colorHex || '#8B5CF6'),
              isSystem: Boolean(c.isSystem),
            }))
          );
        }
        if (Array.isArray(d.recentTransactions)) {
          setTransactions(
            (d.recentTransactions as Record<string, unknown>[]).map((t) => ({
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
              attachments: Array.isArray(t.attachments)
                ? (t.attachments as Record<string, unknown>[]).map((att) => ({
                    id: String(att.id),
                    fileName: String(att.fileName),
                    mimeType: String(att.mimeType),
                    fileSizeBytes: Number(att.fileSizeBytes || 0),
                    storageUrl: String(att.storageUrl),
                    createdAt: String(att.createdAt || new Date().toISOString()),
                  }))
                : [],
            }))
          );
        }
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
              category: (String(g.category || 'travel') as SavingsGoal['category']),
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
              liquidity: (String(a.liquidity || 'Medium') as 'High' | 'Medium' | 'Low'),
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
      } catch {
        // Stay cleanly in local-workspace mode with zero hardcoded demo personal data
        setPersonalDataSource('local-workspace');
      } finally {
        if (!cancelled) setPersonalLoading(false);
      }
    }
    void hydrateFromApiIfConnected();
    return () => {
      cancelled = true;
    };
  }, []);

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

  const signInDemo = useCallback(
    (name?: string, email?: string) => {
      setIsAuthenticated(true);
      const nextEmail = email?.trim() || user.email;
      if (name || email) {
        const nextName = name?.trim() || user.name;
        const initials = nextName
          .split(' ')
          .map((p) => p[0])
          .join('')
          .slice(0, 2)
          .toUpperCase();
        setUser({
          ...user,
          name: nextName,
          email: nextEmail,
          initials,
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
    setIsAuthenticated(false);
    setActiveWorkspaceType('personal');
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

  // Business derived selectors (strictly from activeBusiness)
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
    (input: CreatePersonalAccountInput) => {
      const created: FinancialAccount = {
        id: `pacc-${Date.now()}`,
        name: input.name.trim(),
        institution: input.institution.trim(),
        accountType: input.accountType,
        maskedNumber: input.maskedNumber?.trim() || (input.accountType === 'cash' ? 'Cash Wallet' : '••••'),
        openingBalance: roundMoney(input.openingBalance),
        balance: roundMoney(input.openingBalance),
        changePercent: 0,
        workspace: 'personal',
        currency: 'INR',
        archived: false,
      };
      setAccounts((prev) => [...prev, created]);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        const apiTypeMap: Record<CreatePersonalAccountInput['accountType'], string> = {
          checking: 'CHECKING',
          savings: 'SAVINGS',
          cash: 'CASH',
          credit: 'CREDIT_CARD',
          investment: 'INVESTMENT',
        };
        void financeApiClient
          .createAccount(
            {
              name: created.name,
              institution: created.institution,
              accountType: apiTypeMap[input.accountType],
              maskedNumber: created.maskedNumber,
              openingBalance: created.balance,
              currencyCode: 'INR',
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to sync account'));
      }

      toast.success(`Added account "${created.name}" (${formatINR(created.balance)})`);
    },
    [personalDataSource, personalWorkspaceId]
  );

  const editAccount = useCallback(
    (
      accountId: string,
      patch: {
        name: string;
        institution: string;
        accountType: FinancialAccount['accountType'];
        maskedNumber?: string;
      }
    ) => {
      let oldName = '';
      setAccounts((prev) =>
        prev.map((acc) => {
          if (acc.id !== accountId) return acc;
          oldName = acc.name;
          return {
            ...acc,
            name: patch.name.trim(),
            institution: patch.institution.trim(),
            accountType: patch.accountType,
            maskedNumber: patch.maskedNumber?.trim() || acc.maskedNumber,
          };
        })
      );

      if (oldName && oldName !== patch.name.trim()) {
        setTransactions((prev) =>
          prev.map((tx) =>
            tx.accountId === accountId || tx.accountName === oldName
              ? { ...tx, accountName: patch.name.trim() }
              : tx
          )
        );
      }

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .updateAccount(
            accountId,
            {
              name: patch.name.trim(),
              institution: patch.institution.trim(),
              maskedNumber: patch.maskedNumber?.trim(),
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to sync account update'));
      }

      toast.success(`Updated account "${patch.name.trim()}"`);
    },
    [personalDataSource, personalWorkspaceId]
  );

  const archiveAccount = useCallback(
    (accountId: string) => {
      const target = accounts.find((a) => a.id === accountId);
      if (!target) return;
      setAccounts((prev) =>
        prev.map((a) => (a.id === accountId ? { ...a, archived: true } : a))
      );
      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .archiveAccount(accountId, personalWorkspaceId)
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to archive account'));
      }
      toast.success(`Archived account "${target.name}"`);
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
    (input: CreatePersonalCategoryInput): PersonalCategory | null => {
      const cleanName = input.name.trim();
      const duplicate = personalCategories.some(
        (c) => c.name.toLowerCase() === cleanName.toLowerCase() && c.kind === input.kind
      );
      if (duplicate) {
        toast.error(`Category "${cleanName}" already exists for ${input.kind}.`);
        return null;
      }
      const created: PersonalCategory = {
        id: `cat-${Date.now()}`,
        name: cleanName,
        kind: input.kind,
        colorHex: input.colorHex,
        isSystem: false,
      };
      setPersonalCategories((prev) => [...prev, created]);

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .createCategory(
            {
              name: created.name,
              kind: created.kind === 'income' ? 'INCOME' : 'EXPENSE',
              colorHex: created.colorHex,
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to sync category'));
      }

      toast.success(`Added ${input.kind} category "${cleanName}"`);
      return created;
    },
    [personalCategories, personalDataSource, personalWorkspaceId]
  );

  const addTransaction = useCallback(
    (input: CreateTransactionInput) => {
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

      if (personalDataSource === 'mysql' && personalWorkspaceId && targetAccount) {
        void financeApiClient
          .createTransaction(
            {
              accountId: targetAccount.id,
              type: input.type === 'income' ? 'INCOME' : 'EXPENSE',
              amount: cleanAmount,
              transactionDate: input.date,
              description: created.description,
              counterparty: created.merchant,
              notes: created.notes,
              attachments: attachments.map((a) => ({
                fileName: a.fileName,
                mimeType: a.mimeType,
                fileSizeBytes: a.fileSizeBytes,
                storageUrl: a.storageUrl,
              })),
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to sync transaction'));
      }

      toast.success(
        `${input.type === 'income' ? 'Income' : 'Expense'} recorded: ${created.description} (${formatINR(cleanAmount)})`
      );
    },
    [accounts, personalDataSource, personalWorkspaceId]
  );

  const editTransaction = useCallback(
    (id: string, patch: EditTransactionPatch) => {
      const existing = transactions.find((t) => t.id === id);
      if (!existing) return;
      if (existing.status === 'archived') {
        toast.error('Archived transactions cannot be edited.');
        return;
      }

      const nextType = patch.type ?? existing.type;
      const nextAmount =
        patch.amount !== undefined ? roundMoney(patch.amount) : existing.amount;
      const nextAccountName = patch.accountName ?? existing.accountName;
      const prevAccount =
        accounts.find((a) => a.id === existing.accountId) ??
        accounts.find((a) => a.name === existing.accountName);
      const nextAccount = accounts.find((a) => a.name === nextAccountName && !a.archived) ?? prevAccount;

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

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .updateTransaction(
            id,
            {
              accountId: nextAccount?.id,
              type: nextType === 'income' ? 'INCOME' : 'EXPENSE',
              amount: nextAmount,
              transactionDate: patch.date ?? existing.date,
              description: patch.description?.trim() ?? existing.description,
              counterparty: patch.merchant?.trim() ?? existing.merchant,
              notes: patch.notes !== undefined ? patch.notes.trim() || null : existing.notes ?? null,
            },
            personalWorkspaceId
          )
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to sync transaction edit'));
      }

      toast.success('Transaction updated and balances recalculated');
    },
    [accounts, personalDataSource, personalWorkspaceId, transactions]
  );

  const archiveTransaction = useCallback(
    (id: string) => {
      const existing = transactions.find((t) => t.id === id);
      if (!existing || existing.status === 'archived') return;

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

      if (personalDataSource === 'mysql' && personalWorkspaceId) {
        void financeApiClient
          .archiveTransaction(id, personalWorkspaceId)
          .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to sync archive'));
      }

      toast.success(`Archived "${existing.description}" and reversed account balance`);
    },
    [personalDataSource, personalWorkspaceId, transactions]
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
  // Business Actions (Strictly scoped to activeBusiness — never touches personal state)
  // =========================================================================

  const addBusinessTransaction = useCallback(
    (input: CreateBusinessTransactionInput) => {
      updateActiveBusiness((company) => {
        const created: BusinessTransaction = {
          id: `btx-${Date.now()}`,
          companyId: company.id,
          date: input.date,
          dateLabel: 'Today',
          description: input.description,
          counterparty: input.counterparty,
          category: input.category,
          amount: input.amount,
          type: input.type,
          accountName: input.accountName,
          status: 'cleared',
        };

        const delta = input.type === 'income' ? input.amount : -input.amount;
        const nextAccounts = company.accounts.map((acc) =>
          acc.name === input.accountName ? { ...acc, balance: acc.balance + delta } : acc
        );

        const nextBudgets =
          input.type === 'expense'
            ? company.budgets.map((b) =>
                b.category === input.category ? { ...b, spent: b.spent + input.amount } : b
              )
            : company.budgets;

        return {
          ...company,
          transactions: [created, ...company.transactions],
          accounts: nextAccounts,
          budgets: nextBudgets,
        };
      });

      toast.success(
        `Recorded ${input.type === 'income' ? 'revenue' : 'expense'}: ${input.description} (${formatINR(input.amount)})`
      );
    },
    [updateActiveBusiness]
  );

  const deleteBusinessTransaction = useCallback(
    (txId: string) => {
      updateActiveBusiness((company) => ({
        ...company,
        transactions: company.transactions.filter((t) => t.id !== txId),
      }));
      toast.success('Removed business ledger entry');
    },
    [updateActiveBusiness]
  );

  const addCompanyInvoice = useCallback(
    (input: CreateInvoiceInput) => {
      updateActiveBusiness((company) => {
        const created: CompanyInvoice = {
          id: `binv-${Date.now()}`,
          companyId: company.id,
          invoiceNumber: input.invoiceNumber,
          clientName: input.clientName,
          issueDate: '2025-05-28',
          dueDate: input.dueDate,
          dueLabel: `Due ${input.dueDate}`,
          amount: input.amount,
          status: 'pending',
        };
        return { ...company, invoices: [created, ...company.invoices] };
      });
      toast.success(`Issued invoice ${input.invoiceNumber} for ${formatINR(input.amount)}`);
    },
    [updateActiveBusiness]
  );

  const markCompanyInvoicePaid = useCallback(
    (invoiceId: string) => {
      let paidInv: CompanyInvoice | undefined;
      updateActiveBusiness((company) => {
        const target = company.invoices.find((i) => i.id === invoiceId);
        if (!target || target.status === 'paid') return company;
        paidInv = target;

        const nextInvoices = company.invoices.map((i) =>
          i.id === invoiceId ? { ...i, status: 'paid' as const, dueLabel: 'Settled' } : i
        );

        const primaryAcc = company.accounts[0];
        const nextAccounts = company.accounts.map((acc, idx) =>
          idx === 0 ? { ...acc, balance: acc.balance + target.amount } : acc
        );

        const settlementTx: BusinessTransaction = {
          id: `btx-inv-${Date.now()}`,
          companyId: company.id,
          date: '2025-05-28',
          dateLabel: 'Today',
          description: `Invoice Settlement ${target.invoiceNumber}`,
          counterparty: target.clientName,
          category: 'Client Revenue',
          amount: target.amount,
          type: 'income',
          accountName: primaryAcc?.name ?? 'Business Account',
          status: 'cleared',
        };

        return {
          ...company,
          invoices: nextInvoices,
          accounts: nextAccounts,
          transactions: [settlementTx, ...company.transactions],
        };
      });

      if (paidInv) {
        toast.success(
          `Collected ${paidInv.invoiceNumber} (${formatINR(paidInv.amount)}) into ${activeBusiness.name}`
        );
      }
    },
    [activeBusiness.name, updateActiveBusiness]
  );

  const payBusinessBill = useCallback(
    (billId: string) => {
      let paidBillTitle = '';
      let paidBillAmount = 0;

      updateActiveBusiness((company) => {
        const target = company.bills.find((b) => b.id === billId);
        if (!target || target.status === 'paid') return company;
        paidBillTitle = target.title;
        paidBillAmount = target.amount;

        const primaryAcc = company.accounts[0];
        const nextBills = company.bills.map((b) =>
          b.id === billId ? { ...b, status: 'paid' as const, dueLabel: 'Paid' } : b
        );
        const nextAccounts = company.accounts.map((acc, idx) =>
          idx === 0 ? { ...acc, balance: acc.balance - target.amount } : acc
        );
        const nextBudgets = company.budgets.map((bdg) =>
          bdg.category === target.category ? { ...bdg, spent: bdg.spent + target.amount } : bdg
        );
        const billTx: BusinessTransaction = {
          id: `btx-bill-${Date.now()}`,
          companyId: company.id,
          date: '2025-05-28',
          dateLabel: 'Today',
          description: target.title,
          counterparty: target.vendorName,
          category: target.category,
          amount: target.amount,
          type: 'expense',
          accountName: primaryAcc?.name ?? 'Business Account',
          status: 'cleared',
        };

        return {
          ...company,
          bills: nextBills,
          accounts: nextAccounts,
          budgets: nextBudgets,
          transactions: [billTx, ...company.transactions],
        };
      });

      if (paidBillTitle) {
        toast.success(`Paid ${paidBillTitle} (${formatINR(paidBillAmount)})`);
      }
    },
    [updateActiveBusiness]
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

  const updateBusinessBudgetLimit = useCallback(
    (category: BusinessExpenseCategory, newLimit: number) => {
      updateActiveBusiness((company) => ({
        ...company,
        budgets: company.budgets.map((b) =>
          b.category === category ? { ...b, monthlyLimit: newLimit } : b
        ),
      }));
      toast.success(`Updated ${category} budget cap to ${formatINR(newLimit)}`);
    },
    [updateActiveBusiness]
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

  const updateCompanyProfile = useCallback(
    (patch: { name: string; industry: string; gstin: string }) => {
      updateActiveBusiness((company) => ({
        ...company,
        name: patch.name.trim() || company.name,
        industry: patch.industry.trim() || company.industry,
        gstin: patch.gstin.trim() || company.gstin,
      }));
      toast.success('Company settings saved');
    },
    [updateActiveBusiness]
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
    },
    [activeBusiness.invitations, activeBusiness.team, updateActiveBusiness]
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
    },
    [updateActiveBusiness]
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
    },
    [activeBusiness.name, activeBusiness.team, updateActiveBusiness]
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
    addBusinessTransaction,
    deleteBusinessTransaction,
    addCompanyInvoice,
    markCompanyInvoicePaid,
    payBusinessBill,
    toggleBusinessBillAutopay,
    contributeBusinessGoal,
    updateBusinessBudgetLimit,
    sendBusinessAiPrompt,
    updateCompanyProfile,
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
