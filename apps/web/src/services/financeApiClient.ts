import {
  DEMO_ACCOUNTS,
  DEMO_ASSETS_LIABILITIES,
  DEMO_BILLS,
  DEMO_BUDGETS,
  DEMO_CONTACTS,
  DEMO_DATA_METADATA,
  DEMO_GOALS,
  DEMO_INVOICES,
  DEMO_NOTIFICATIONS,
  DEMO_TRANSACTIONS,
} from '../data/demoFinanceData';
import type {
  AppNotification,
  AssetLiabilityItem,
  BillReminder,
  BudgetItem,
  BusinessContact,
  BusinessInvoice,
  FinancialAccount,
  SavingsGoal,
  Transaction,
} from '../types/finance';
import { resolveApiUrl } from './apiBaseUrl';

export interface FinanceBootstrapPayload {
  meta: typeof DEMO_DATA_METADATA;
  accounts: FinancialAccount[];
  assetsLiabilities: AssetLiabilityItem[];
  transactions: Transaction[];
  budgets: BudgetItem[];
  goals: SavingsGoal[];
  bills: BillReminder[];
  invoices: BusinessInvoice[];
  contacts: BusinessContact[];
  notifications: AppNotification[];
}

export interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta: {
    timestamp: string;
    requestId?: string;
    pagination?: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  };
}

function formatValidationErrorMessage(baseMessage: string, details: unknown): string {
  if (!details || typeof details !== 'object') return baseMessage;
  const record = details as {
    issues?: Array<{ field?: string; message?: string }>;
    fieldErrors?: Record<string, string[] | undefined>;
  };
  if (Array.isArray(record.issues) && record.issues.length > 0) {
    const first = record.issues[0];
    if (first?.field && first?.message) {
      return `${baseMessage} (${first.field}: ${first.message})`;
    }
  }
  if (record.fieldErrors && typeof record.fieldErrors === 'object') {
    for (const [field, messages] of Object.entries(record.fieldErrors)) {
      if (Array.isArray(messages) && messages.length > 0 && messages[0]) {
        return `${baseMessage} (${field}: ${messages[0]})`;
      }
    }
  }
  return baseMessage;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    options?: { details?: unknown; requestId?: string }
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = options?.details;
    this.requestId = options?.requestId;
  }
}

export interface ApiHealthPayload {
  service: string;
  version: string;
  status: string;
  database: {
    configured: boolean;
    connected: boolean;
    databaseName: string;
    provider: 'mysql';
    message: string;
  };
  modules: string[];
}

export interface AuthSessionSummary {
  id: string;
  ipAddress: string | null;
  userAgent: string | null;
  lastActiveAt: string;
  expiresAt: string;
  createdAt: string;
  isCurrent: boolean;
}

const API_BASE_URL = '/api/v1';

// In-memory workspace header (HTTP-only session cookie is managed automatically by the browser)
let activeWorkspaceIdHeader: string | null = null;

export const financeApiClient = {
  baseUrl: API_BASE_URL,

  setActiveWorkspaceId(workspaceId: string | null): void {
    activeWorkspaceIdHeader = workspaceId;
  },

  async request<T>(
    path: string,
    init?: RequestInit & { workspaceId?: string }
  ): Promise<ApiEnvelope<T>> {
    const headers = new Headers(init?.headers);
    headers.set('X-Requested-With', 'FinTrack-API');
    if (!headers.has('Content-Type') && init?.body) {
      headers.set('Content-Type', 'application/json');
    }
    const wsId = init?.workspaceId ?? activeWorkspaceIdHeader;
    if (wsId) {
      headers.set('X-Workspace-Id', wsId);
    }

    const response = await fetch(resolveApiUrl(`${API_BASE_URL}${path}`), {
      ...init,
      credentials: 'include',
      headers,
    });

    const payload = (await response.json()) as ApiEnvelope<T>;
    if (!response.ok || !payload.success) {
      const code = payload.error?.code || 'API_ERROR';
      const rawMessage = payload.error?.message || `API request failed (${response.status})`;
      const message =
        code === 'VALIDATION_ERROR'
          ? formatValidationErrorMessage(rawMessage, payload.error?.details)
          : rawMessage;
      throw new ApiClientError(response.status, code, message, {
        details: payload.error?.details,
        requestId: payload.meta?.requestId ?? response.headers.get('X-Request-Id') ?? undefined,
      });
    }
    return payload;
  },

  async checkHealth(): Promise<ApiEnvelope<ApiHealthPayload>> {
    return this.request<ApiHealthPayload>('/health');
  },

  /* ---- Auth & Session Endpoints ---- */
  register(body: { fullName: string; email: string; password: string; preferredCurrency?: string }) {
    return this.request<{
      user: { id: string; email: string; emailVerifiedAt: string | null; profile?: { fullName: string } };
      defaultWorkspace: { id: string; name: string; type: 'PERSONAL' | 'BUSINESS' };
      emailVerification?: { sent: boolean; verificationToken?: string };
    }>('/auth/register', { method: 'POST', body: JSON.stringify(body) });
  },

  login(body: { email: string; password: string }) {
    return this.request<{
      user: { id: string; email: string; emailVerifiedAt: string | null; profile?: { fullName: string } };
      defaultWorkspace: { id: string; name: string; type: 'PERSONAL' | 'BUSINESS' } | null;
    }>('/auth/login', { method: 'POST', body: JSON.stringify(body) });
  },

  logout() {
    return this.request<{ loggedOut: boolean }>('/auth/logout', { method: 'POST' });
  },

  forgotPassword(email: string) {
    return this.request<{ accepted: boolean; message: string; resetToken?: string }>(
      '/auth/forgot-password',
      { method: 'POST', body: JSON.stringify({ email }) }
    );
  },

  resetPassword(body: { token: string; newPassword: string }) {
    return this.request<{ reset: boolean; sessionsRevoked: boolean }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  verifyEmail(token: string) {
    return this.request<{ verified: boolean; verifiedAt: string }>('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  },

  changePassword(body: { currentPassword: string; newPassword: string }) {
    return this.request<{ changed: boolean }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateProfile(body: {
    fullName?: string;
    phone?: string;
    timezone?: string;
    preferredCurrency?: string;
  }) {
    return this.request<Record<string, unknown>>('/users/me', {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  listSessions() {
    return this.request<AuthSessionSummary[]>('/auth/sessions');
  },

  revokeSession(sessionId: string) {
    return this.request<{ revoked: boolean; revokedCurrentSession: boolean }>(
      `/auth/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' }
    );
  },

  revokeOtherSessions() {
    return this.request<{ revokedCount: number }>('/auth/sessions/revoke-others', {
      method: 'POST',
    });
  },

  /* ---- Workspace & Business Management Endpoints ---- */
  switchWorkspace(workspaceId: string) {
    return this.request<{ workspace: { id: string; name: string; type: 'PERSONAL' | 'BUSINESS' } }>(
      '/workspaces/switch',
      { method: 'POST', body: JSON.stringify({ workspaceId }) }
    );
  },

  archiveBusiness(workspaceId: string) {
    return this.request<{ archived: boolean }>(`/businesses/${encodeURIComponent(workspaceId)}/archive`, {
      method: 'POST',
      workspaceId,
    });
  },

  listWorkspaceMembers(workspaceId: string) {
    return this.request<
      Array<{
        id: string;
        userId: string;
        role: 'OWNER' | 'ADMIN' | 'ACCOUNTANT' | 'EMPLOYEE';
        status: string;
        joinedAt?: string;
        user?: { id: string; email: string; profile?: { fullName?: string } | null };
      }>
    >(`/workspaces/${encodeURIComponent(workspaceId)}/members`, { workspaceId });
  },

  listWorkspaceInvitations(workspaceId: string) {
    return this.request<
      Array<{
        id: string;
        email: string;
        role: 'OWNER' | 'ADMIN' | 'ACCOUNTANT' | 'EMPLOYEE';
        status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
        token?: string;
        createdAt: string;
        expiresAt: string;
      }>
    >(`/workspaces/${encodeURIComponent(workspaceId)}/invitations`, { workspaceId });
  },

  inviteBusinessMember(workspaceId: string, body: { email: string; role: 'ADMIN' | 'ACCOUNTANT' | 'EMPLOYEE' }) {
    return this.request<{ id: string; email: string; role: string; status: string; inviteToken?: string }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/invitations`,
      { method: 'POST', body: JSON.stringify(body), workspaceId }
    );
  },

  acceptInvitation(token: string) {
    return this.request<{ accepted: boolean }>('/workspaces/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  },

  revokeInvitation(workspaceId: string, invitationId: string) {
    return this.request<{ id: string; status: string }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(invitationId)}/revoke`,
      { method: 'POST', workspaceId }
    );
  },

  changeMemberRole(
    workspaceId: string,
    memberId: string,
    role: 'ADMIN' | 'ACCOUNTANT' | 'EMPLOYEE'
  ) {
    return this.request<{ id: string; role: string }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}/role`,
      { method: 'PATCH', body: JSON.stringify({ role }), workspaceId }
    );
  },

  removeMember(workspaceId: string, memberId: string) {
    return this.request<{ removed: boolean }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}`,
      { method: 'DELETE', workspaceId }
    );
  },

  /* ---- Personal Finance Modules (Authenticated Personal Workspace Only) ---- */
  getPersonalDashboard(workspaceId?: string) {
    return this.request<Record<string, unknown>>('/personal/dashboard', { workspaceId });
  },

  listCategories(kind?: 'INCOME' | 'EXPENSE' | 'TRANSFER', workspaceId?: string) {
    const qs = kind ? `?kind=${encodeURIComponent(kind)}` : '';
    return this.request<unknown[]>(`/categories${qs}`, { workspaceId });
  },

  createCategory(
    body: { name: string; kind: 'INCOME' | 'EXPENSE' | 'TRANSFER'; colorHex?: string },
    workspaceId?: string
  ) {
    return this.request<unknown>('/categories', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  listAccounts(includeArchived = false, workspaceId?: string) {
    return this.request<unknown[]>(`/accounts?includeArchived=${includeArchived}`, { workspaceId });
  },

  createAccount(
    body: {
      name: string;
      institution: string;
      accountType: string;
      maskedNumber?: string;
      currencyCode?: string;
      openingBalance: number;
    },
    workspaceId?: string
  ) {
    return this.request<unknown>('/accounts', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  updateAccount(
    accountId: string,
    body: {
      name?: string;
      institution?: string;
      accountType?: string;
      maskedNumber?: string;
      isActive?: boolean;
    },
    workspaceId?: string
  ) {
    return this.request<unknown>(`/accounts/${encodeURIComponent(accountId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  archiveAccount(accountId: string, workspaceId?: string) {
    return this.request<unknown>(`/accounts/${encodeURIComponent(accountId)}/archive`, {
      method: 'POST',
      workspaceId,
    });
  },

  getAccountTransactions(accountId: string, workspaceId?: string) {
    return this.request<unknown>(`/accounts/${encodeURIComponent(accountId)}/transactions`, {
      workspaceId,
    });
  },

  listTransactions(params?: Record<string, string | number | boolean | undefined>, workspaceId?: string) {
    const query = new URLSearchParams();
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== '') query.set(k, String(v));
      }
    }
    const qs = query.toString() ? `?${query.toString()}` : '';
    return this.request<unknown[]>(`/transactions${qs}`, { workspaceId });
  },

  createTransaction(body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>('/transactions', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  updateTransaction(transactionId: string, body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>(`/transactions/${encodeURIComponent(transactionId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  archiveTransaction(transactionId: string, workspaceId?: string) {
    return this.request<unknown>(`/transactions/${encodeURIComponent(transactionId)}/archive`, {
      method: 'POST',
      workspaceId,
    });
  },

  addTransactionAttachment(
    transactionId: string,
    body: { fileName: string; mimeType: string; fileSizeBytes: number; storageUrl: string },
    workspaceId?: string
  ) {
    return this.request<unknown>(`/transactions/${encodeURIComponent(transactionId)}/attachments`, {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  listBudgets(workspaceId?: string) {
    return this.request<unknown[]>('/budgets', { workspaceId });
  },

  createBudget(body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>('/budgets', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  updateBudget(budgetId: string, body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>(`/budgets/${encodeURIComponent(budgetId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  deleteBudget(budgetId: string, workspaceId?: string) {
    return this.request<unknown>(`/budgets/${encodeURIComponent(budgetId)}`, {
      method: 'DELETE',
      workspaceId,
    });
  },

  listGoals(workspaceId?: string) {
    return this.request<unknown[]>('/goals', { workspaceId });
  },

  createGoal(body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>('/goals', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  updateGoal(goalId: string, body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>(`/goals/${encodeURIComponent(goalId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  contributeGoal(goalId: string, body: { amount: number; fromAccountId?: string }, workspaceId?: string) {
    return this.request<unknown>(`/goals/${encodeURIComponent(goalId)}/contribute`, {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  completeGoal(goalId: string, workspaceId?: string) {
    return this.request<unknown>(`/goals/${encodeURIComponent(goalId)}/complete`, {
      method: 'POST',
      workspaceId,
    });
  },

  archiveGoal(goalId: string, workspaceId?: string) {
    return this.request<unknown>(`/goals/${encodeURIComponent(goalId)}/archive`, {
      method: 'POST',
      workspaceId,
    });
  },

  listAssets(workspaceId?: string) {
    return this.request<unknown[]>('/assets', { workspaceId });
  },

  createAsset(body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>('/assets', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  updateAsset(assetId: string, body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>(`/assets/${encodeURIComponent(assetId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  deleteAsset(assetId: string, workspaceId?: string) {
    return this.request<unknown>(`/assets/${encodeURIComponent(assetId)}`, {
      method: 'DELETE',
      workspaceId,
    });
  },

  listLiabilities(workspaceId?: string) {
    return this.request<unknown[]>('/liabilities', { workspaceId });
  },

  createLiability(body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>('/liabilities', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  updateLiability(liabilityId: string, body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>(`/liabilities/${encodeURIComponent(liabilityId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  deleteLiability(liabilityId: string, workspaceId?: string) {
    return this.request<unknown>(`/liabilities/${encodeURIComponent(liabilityId)}`, {
      method: 'DELETE',
      workspaceId,
    });
  },

  listBills(workspaceId?: string) {
    return this.request<unknown[]>('/bills', { workspaceId });
  },

  createBill(body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>('/bills', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  updateBill(billId: string, body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>(`/bills/${encodeURIComponent(billId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  deleteBill(billId: string, workspaceId?: string) {
    return this.request<unknown>(`/bills/${encodeURIComponent(billId)}`, {
      method: 'DELETE',
      workspaceId,
    });
  },

  payBill(
    billId: string,
    body: { accountId: string; paymentMethod?: string; paymentDate?: string; referenceNo?: string },
    workspaceId?: string
  ) {
    return this.request<unknown>(`/bills/${encodeURIComponent(billId)}/pay`, {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  /* ---- Business Finance Management (Authorized Business Workspace Only) ---- */
  listBusinesses() {
    return this.request<unknown[]>('/businesses');
  },

  createBusiness(body: Record<string, unknown>) {
    return this.request<unknown>('/businesses', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateBusiness(workspaceId: string, body: Record<string, unknown>) {
    return this.request<unknown>(`/businesses/${encodeURIComponent(workspaceId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  createTransfer(
    body: {
      fromAccountId: string;
      toAccountId: string;
      amount: number;
      feeAmount?: number;
      transferDate: string;
      referenceNo?: string;
      notes?: string;
    },
    workspaceId?: string
  ) {
    return this.request<unknown>('/transactions/transfers', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  listCustomers(workspaceId?: string) {
    return this.request<unknown[]>('/customers', { workspaceId });
  },

  createCustomer(body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>('/customers', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  updateCustomer(customerId: string, body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>(`/customers/${encodeURIComponent(customerId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  getCustomerHistory(customerId: string, workspaceId?: string) {
    return this.request<unknown>(`/customers/${encodeURIComponent(customerId)}/history`, {
      workspaceId,
    });
  },

  listVendors(workspaceId?: string) {
    return this.request<unknown[]>('/vendors', { workspaceId });
  },

  createVendor(body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>('/vendors', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  updateVendor(vendorId: string, body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>(`/vendors/${encodeURIComponent(vendorId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  getVendorHistory(vendorId: string, workspaceId?: string) {
    return this.request<unknown>(`/vendors/${encodeURIComponent(vendorId)}/history`, {
      workspaceId,
    });
  },

  listProducts(workspaceId?: string) {
    return this.request<unknown[]>('/products', { workspaceId });
  },

  createProduct(body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>('/products', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  updateProduct(productId: string, body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>(`/products/${encodeURIComponent(productId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  listInvoices(workspaceId?: string) {
    return this.request<unknown[]>('/invoices', { workspaceId });
  },

  getInvoice(invoiceId: string, workspaceId?: string) {
    return this.request<unknown>(`/invoices/${encodeURIComponent(invoiceId)}`, { workspaceId });
  },

  createInvoice(body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>('/invoices', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  updateInvoice(invoiceId: string, body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>(`/invoices/${encodeURIComponent(invoiceId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  listPayments(workspaceId?: string) {
    return this.request<unknown[]>('/payments', { workspaceId });
  },

  createPayment(body: Record<string, unknown>, workspaceId?: string) {
    return this.request<unknown>('/payments', {
      method: 'POST',
      body: JSON.stringify(body),
      workspaceId,
    });
  },

  getProfitLossReport(
    params?: {
      from?: string;
      to?: string;
      depreciation?: number;
      taxProvision?: number;
      otherIncome?: number;
      otherExpense?: number;
    },
    workspaceId?: string
  ) {
    const query = new URLSearchParams();
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== '') query.set(k, String(v));
      }
    }
    const qs = query.toString() ? `?${query.toString()}` : '';
    return this.request<unknown>(`/reports/profit-loss${qs}`, { workspaceId });
  },

  getBusinessCashFlowReport(params?: { from?: string; to?: string }, workspaceId?: string) {
    const query = new URLSearchParams();
    if (params?.from) query.set('from', params.from);
    if (params?.to) query.set('to', params.to);
    const qs = query.toString() ? `?${query.toString()}` : '';
    return this.request<unknown>(`/reports/cash-flow${qs}`, { workspaceId });
  },

  getTaxGstReport(params?: { from?: string; to?: string }, workspaceId?: string) {
    const query = new URLSearchParams();
    if (params?.from) query.set('from', params.from);
    if (params?.to) query.set('to', params.to);
    const qs = query.toString() ? `?${query.toString()}` : '';
    return this.request<unknown>(`/reports/tax-gst${qs}`, { workspaceId });
  },

  getReconciliationAudit(workspaceId?: string) {
    return this.request<Record<string, unknown>>('/system/reconciliation', { workspaceId });
  },

  async fetchDashboardBootstrap(): Promise<FinanceBootstrapPayload> {
    return {
      meta: DEMO_DATA_METADATA,
      accounts: DEMO_ACCOUNTS,
      assetsLiabilities: DEMO_ASSETS_LIABILITIES,
      transactions: DEMO_TRANSACTIONS,
      budgets: DEMO_BUDGETS,
      goals: DEMO_GOALS,
      bills: DEMO_BILLS,
      invoices: DEMO_INVOICES,
      contacts: DEMO_CONTACTS,
      notifications: DEMO_NOTIFICATIONS,
    };
  },
};
