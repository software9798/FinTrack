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

export type BusinessRoute =
  | '/business'
  | '/business/transactions'
  | '/business/accounts'
  | '/business/contacts'
  | '/business/products'
  | '/business/invoices'
  | '/business/bills'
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
  accountType: 'current' | 'reserve' | 'merchant' | 'corporate_card';
  maskedNumber: string;
  balance: number;
  changePercent: number;
}

export interface BusinessTransaction {
  id: string;
  companyId: string;
  date: string; // YYYY-MM-DD
  dateLabel: string;
  description: string;
  counterparty: string;
  category: BusinessExpenseCategory | 'Client Revenue' | 'Subscription Revenue' | 'Consulting';
  amount: number;
  type: 'income' | 'expense';
  accountName: string;
  status: 'cleared' | 'pending';
}

export interface CompanyInvoice {
  id: string;
  companyId: string;
  invoiceNumber: string;
  clientName: string;
  issueDate: string;
  dueDate: string;
  dueLabel: string;
  amount: number;
  status: 'paid' | 'pending' | 'overdue';
}

export interface BusinessBill {
  id: string;
  companyId: string;
  title: string;
  vendorName: string;
  category: BusinessExpenseCategory;
  dueDate: string;
  dueLabel: string;
  amount: number;
  status: 'overdue' | 'due_soon' | 'upcoming' | 'paid';
  autopay: boolean;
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
  role: 'customer' | 'vendor';
  gstin: string;
  volume: number;
  status: 'active' | 'pending';
}

export interface BusinessBudget {
  id: string;
  companyId: string;
  category: BusinessExpenseCategory;
  monthlyLimit: number;
  spent: number;
}

export interface BusinessAiMessage {
  id: string;
  role: 'assistant' | 'user';
  content: string;
  timestamp: string;
  highlights?: { label: string; value: string; tone?: 'positive' | 'negative' | 'neutral' }[];
}

export interface BusinessWorkspaceData {
  id: string;
  name: string;
  tagline: string;
  industry: string;
  gstin: string;
  currency: 'INR';
  createdAt: string;
  archived?: boolean;
  accounts: BusinessAccount[];
  transactions: BusinessTransaction[];
  invoices: CompanyInvoice[];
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
  category: BusinessExpenseCategory;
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
