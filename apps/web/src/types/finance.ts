import type { BusinessRoute } from './business';

export type WorkspaceId = 'personal' | 'business' | 'all';

export type TransactionType = 'income' | 'expense';

export type SpendingCategory =
  | 'Food'
  | 'Shopping'
  | 'Transport'
  | 'Bills & Utilities'
  | 'Entertainment'
  | 'Others';

export type IncomeCategory = 'Salary' | 'Freelance' | 'Dividends' | 'Business' | 'Refund';

export type TransactionCategory = string;

export type TimeframeFilter = 'monthly' | 'quarterly' | 'yearly';

export interface PersonalCategory {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  colorHex: string;
  isSystem?: boolean;
}

export interface TransactionReceipt {
  id: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  storageUrl: string;
  createdAt: string;
}

export interface Transaction {
  id: string;
  date: string; // ISO YYYY-MM-DD
  description: string;
  merchant: string;
  category: TransactionCategory;
  amount: number; // positive number in INR
  type: TransactionType;
  accountId?: string;
  accountName: string;
  workspace: 'personal' | 'business';
  status: 'cleared' | 'pending' | 'archived';
  isInternalTransfer?: boolean;
  notes?: string;
  attachments?: TransactionReceipt[];
}

export interface FinancialAccount {
  id: string;
  name: string;
  institution: string;
  accountType: 'checking' | 'savings' | 'cash' | 'credit' | 'investment' | 'business';
  maskedNumber: string;
  openingBalance?: number;
  balance: number;
  changePercent: number;
  workspace: 'personal' | 'business';
  currency: 'INR';
  archived?: boolean;
}

export interface SavingsGoal {
  id: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  deadline: string;
  category: 'travel' | 'tech' | 'emergency' | 'home' | 'business';
  featured?: boolean;
  monthlyContribution: number;
  status?: 'active' | 'completed' | 'paused' | 'archived';
  linkedAccountId?: string;
}

export interface BillReminder {
  id: string;
  title: string;
  category:
    | 'Electricity'
    | 'Internet'
    | 'Rent'
    | 'Credit Card'
    | 'Insurance'
    | 'Subscription'
    | 'Other';
  provider: string;
  amount: number;
  dueDate: string; // ISO YYYY-MM-DD
  dueLabel: string;
  status: 'upcoming' | 'due_soon' | 'overdue' | 'paid';
  recurrence?: 'once' | 'monthly' | 'quarterly' | 'yearly';
  autopay: boolean;
  paidAt?: string;
  paidAccountName?: string;
  paymentMethod?: string;
  notes?: string;
}

export interface BudgetItem {
  id: string;
  category: string;
  month: string; // YYYY-MM
  monthlyLimit: number;
  spent: number;
  previousMonthSpent: number;
  alertThresholdPct?: number;
}

export interface AssetLiabilityItem {
  id: string;
  name: string;
  kind: 'asset' | 'liability';
  subCategory: string;
  value: number;
  principalAmount?: number;
  interestRate?: number;
  lenderName?: string;
  dueDate?: string;
  valuationDate?: string;
  notes?: string;
  changePercent: number;
  liquidity: 'High' | 'Medium' | 'Low';
}

export interface BusinessInvoice {
  id: string;
  invoiceNumber: string;
  clientName: string;
  issueDate: string;
  dueDate: string;
  amount: number;
  status: 'paid' | 'sent' | 'overdue';
}

export interface BusinessContact {
  id: string;
  name: string;
  company: string;
  email: string;
  role: 'customer' | 'vendor';
  totalVolume: number;
  status: 'active' | 'pending';
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  severity: 'info' | 'warning' | 'success';
}

export interface NetWorthSummary {
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  cashInBank: number;
  cashOnHand: number;
  savingsBalance: number;
  investmentBalance: number;
  businessBalance: number;
  assetsGrowthPct: number;
  liabilitiesChangePct: number;
  netWorthGrowthPct: number;
  cashGrowthPct: number;
  savingsGrowthPct: number;
}

export interface FinancialHealthIndicator {
  label: string;
  score: number;
  status: 'Strong' | 'Good' | 'Watch';
  detail: string;
}

export interface FinancialHealthReport {
  overallScore: number;
  deltaFromLastMonth: number;
  summaryText: string;
  indicators: FinancialHealthIndicator[];
  recommendations: string[];
}

export interface SpendingSlice {
  category: string;
  amount: number;
  percentage: number;
  color: string;
}

export interface IncomeExpensePoint {
  label: string;
  income: number;
  expenses: number;
  savings: number;
}

export interface SuggestedBudgetAction {
  id: string;
  title: string;
  impactLabel: string;
  category: string;
  newLimit: number;
  applied?: boolean;
}

export interface AiChatMessage {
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
  action?: SuggestedBudgetAction;
}

export type AppRoute =
  | '/login'
  | '/register'
  | '/forgot-password'
  | '/reset-password'
  | '/verify-email'
  | '/dashboard'
  | '/personal'
  | '/business'
  | '/transactions'
  | '/accounts'
  | '/budgets'
  | '/goals'
  | '/assets-liabilities'
  | '/bills'
  | '/documents'
  | '/invoices'
  | '/customers'
  | '/vendors'
  | '/analytics'
  | '/ai-assistant'
  | '/cash-flow'
  | '/anomaly-detection'
  | '/financial-health'
  | '/reports'
  | '/notifications'
  | '/security'
  | '/settings'
  | '/help'
  | BusinessRoute;
