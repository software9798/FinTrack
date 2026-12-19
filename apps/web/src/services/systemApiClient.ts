import { resolveApiUrl } from './apiBaseUrl';

export type SystemWorkspaceScope = 'personal' | 'business';

export interface SystemWorkspaceHeaders {
  scope: SystemWorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
  currency?: string;
  actorRole?: string;
}

export type NotificationEventType =
  | 'BILL_REMINDER'
  | 'INVOICE_DUE'
  | 'PAYMENT_RECEIVED'
  | 'OVERDUE_PAYMENT'
  | 'BUDGET_THRESHOLD'
  | 'SAVINGS_GOAL'
  | 'AI_ANOMALY'
  | 'MONTHLY_REPORT';

export interface NotificationPreferences {
  inAppEnabled: boolean;
  emailDigestEnabled: boolean;
  billReminders: boolean;
  invoiceDueReminders: boolean;
  paymentReceivedAlerts: boolean;
  overduePaymentAlerts: boolean;
  budgetThresholdAlerts: boolean;
  savingsGoalAlerts: boolean;
  aiAnomalyAlerts: boolean;
  monthlyReportAlerts: boolean;
}

export interface SystemNotificationItem {
  id: string;
  dedupeKey: string;
  workspaceScope: SystemWorkspaceScope;
  workspaceKey: string;
  type: NotificationEventType;
  severity: 'info' | 'success' | 'warning' | 'critical';
  title: string;
  message: string;
  isRead: boolean;
  readAt: string | null;
  actionUrl: string;
  createdAt: string;
}

export interface PersonalSettingsPayload {
  fullName: string;
  email: string;
  emailVerified: boolean;
  phone: string;
  defaultCurrency: 'INR' | 'USD' | 'EUR' | 'GBP';
  timezone: string;
  theme: 'dark' | 'light';
  security: {
    twoFactorEnabled: boolean;
    loginAlertsEnabled: boolean;
    sessionTimeoutMinutes: number;
    revokeOnPasswordChange: boolean;
  };
  notificationPreferences: NotificationPreferences;
  updatedAt: string;
}

export interface InvoiceSettingsPayload {
  prefix: string;
  nextInvoiceNumber: number;
  paymentTermsDays: number;
  defaultGstRatePct: number;
  showGstinOnInvoice: boolean;
  autoRemindDueDays: number;
  footerNotes: string;
}

export interface BusinessSettingsPayload {
  workspaceKey: string;
  companyName: string;
  legalName: string;
  businessType: string;
  industry: string;
  gstin: string;
  pan: string;
  contactEmail: string;
  contactPhone: string;
  website: string;
  address: string;
  city: string;
  state: string;
  country: string;
  defaultCurrency: 'INR' | 'USD' | 'EUR' | 'GBP';
  financialYear: string;
  invoiceSettings: InvoiceSettingsPayload;
  updatedAt: string;
}

export type AuditActionType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'AUTH_LOGIN_SUCCESS'
  | 'AUTH_LOGIN_FAILED'
  | 'AUTH_PASSWORD_CHANGED'
  | 'PASSWORD_CHANGED'
  | 'SESSION_REVOKED'
  | 'ALL_OTHER_SESSIONS_REVOKED'
  | 'DEVICE_RENAMED'
  | 'SESSION_EXPIRED'
  | 'WORKSPACE_CREATED'
  | 'MEMBER_INVITED'
  | 'MEMBER_ROLE_CHANGED'
  | 'MEMBER_REMOVED'
  | 'FINANCIAL_RECORD_MODIFIED'
  | 'INVOICE_CREATED'
  | 'INVOICE_PAYMENT_RECORDED'
  | 'DOCUMENT_UPLOADED'
  | 'DOCUMENT_CONFIRMED'
  | 'DOCUMENT_SIGNED_ACCESS'
  | 'DOCUMENT_ARCHIVED'
  | 'SETTINGS_UPDATED'
  | 'SUPPORT_TICKET_CREATED';

export interface SystemAuditLogEntry {
  id: string;
  workspaceScope: SystemWorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  action: AuditActionType;
  severity: 'info' | 'warning' | 'critical';
  entityType: string;
  entityId: string | null;
  summary: string;
  ipAddress: string;
  userAgent: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface SystemSessionRecord {
  id: string;
  deviceName?: string | null;
  deviceLabel: string;
  deviceType?: 'desktop' | 'mobile' | 'tablet' | 'unknown';
  deviceVendor?: string | null;
  deviceModel?: string | null;
  osName?: string | null;
  osVersion?: string | null;
  browser: string;
  browserName?: string | null;
  browserVersion?: string | null;
  location: string;
  approxLocation?: string | null;
  ipAddress: string;
  isCurrent: boolean;
  lastActiveAt: string;
  lastActiveLabel?: string;
  expiresAt?: string;
  createdAt: string;
  revokedAt: string | null;
  revocationReason?: string | null;
}

export interface SystemSupportTicket {
  id: string;
  ticketNumber: string;
  workspaceScope: SystemWorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
  subject: string;
  category: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  message: string;
  contactEmail: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationInfoPayload {
  application: {
    name: string;
    edition: string;
    version: string;
    apiVersion: string;
    environment: string;
    serverTimeIso: string;
  };
  database: {
    engine: string;
    status: string;
    configured: boolean;
  };
  security: {
    passwordHashing: string;
    sessionTransport: string;
    rbacRoles: string[];
    workspaceIsolation: string;
    auditRedaction: string;
    documentStorage: string;
  };
  support: {
    email: string;
    securityEmail: string;
    slaHours: number;
  };
}

export class SystemApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'SystemApiError';
    this.status = status;
    this.code = code;
  }
}

function buildHeaders(ctx?: SystemWorkspaceHeaders): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'FinTrack-Web',
  };
  if (ctx) {
    headers['X-Workspace-Scope'] = ctx.scope;
    headers['X-Workspace-Key'] = ctx.workspaceKey;
    headers['X-Workspace-Name'] = ctx.workspaceName;
    if (ctx.currency) headers['X-Workspace-Currency'] = ctx.currency;
    if (ctx.actorRole) headers['X-Workspace-Role'] = ctx.actorRole;
  }
  return headers;
}

async function requestJson<T>(
  url: string,
  options: { method?: string; ctx?: SystemWorkspaceHeaders; body?: unknown } = {}
): Promise<T> {
  const res = await fetch(resolveApiUrl(url), {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers: buildHeaders(options.ctx),
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const payload = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    data?: T;
    error?: { code?: string; message?: string };
  };

  if (!res.ok || !payload.success) {
    throw new SystemApiError(
      res.status,
      payload.error?.code ?? 'REQUEST_FAILED',
      payload.error?.message ?? `Request failed (${res.status}).`
    );
  }

  return payload.data as T;
}

export const systemApiClient = {
  getAppInfo(): Promise<ApplicationInfoPayload> {
    return requestJson<ApplicationInfoPayload>('/api/v1/system/app-info');
  },

  // Notifications
  listNotifications(ctx: SystemWorkspaceHeaders): Promise<{
    notifications: SystemNotificationItem[];
    unreadCount: number;
    preferences: NotificationPreferences;
  }> {
    return requestJson('/api/v1/system/workspace/notifications', { ctx });
  },

  syncNotifications(
    ctx: SystemWorkspaceHeaders,
    snapshot: {
      bills?: Array<{ id: string; title: string; provider?: string; amount: number; dueDate: string; status: string }>;
      invoices?: Array<{
        id: string;
        invoiceNumber: string;
        customerName: string;
        totalAmount: number;
        paidAmount: number;
        balanceDue: number;
        dueDate: string;
        status: string;
      }>;
      budgets?: Array<{ id: string; category: string; limitAmount: number; spentAmount: number }>;
      goals?: Array<{ id: string; title: string; targetAmount: number; currentAmount: number }>;
      anomalies?: Array<{ id: string; title: string; amount: number; severity?: string }>;
      recentPayments?: Array<{ id: string; label: string; amount: number; date: string }>;
    }
  ): Promise<{
    notifications: SystemNotificationItem[];
    unreadCount: number;
    preferences: NotificationPreferences;
  }> {
    return requestJson('/api/v1/system/workspace/notifications/sync', {
      method: 'POST',
      ctx,
      body: snapshot,
    });
  },

  markNotificationRead(
    ctx: SystemWorkspaceHeaders,
    notificationId: string
  ): Promise<{ notification: SystemNotificationItem; unreadCount: number }> {
    return requestJson(`/api/v1/system/workspace/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
      ctx,
    });
  },

  markAllNotificationsRead(
    ctx: SystemWorkspaceHeaders
  ): Promise<{ updatedCount: number; unreadCount: number }> {
    return requestJson('/api/v1/system/workspace/notifications/read-all', {
      method: 'POST',
      ctx,
    });
  },

  updateNotificationPreferences(
    ctx: SystemWorkspaceHeaders,
    preferences: Partial<NotificationPreferences>
  ): Promise<{ preferences: NotificationPreferences }> {
    return requestJson('/api/v1/system/workspace/notifications/preferences', {
      method: 'PUT',
      ctx,
      body: preferences,
    });
  },

  // Personal Settings
  getPersonalSettings(
    ctx: SystemWorkspaceHeaders
  ): Promise<{ settings: PersonalSettingsPayload; passwordChangedAt: string }> {
    return requestJson('/api/v1/system/workspace/personal-settings', { ctx });
  },

  updatePersonalSettings(
    ctx: SystemWorkspaceHeaders,
    patch: Partial<{
      fullName: string;
      phone: string;
      defaultCurrency: 'INR' | 'USD' | 'EUR' | 'GBP';
      timezone: string;
      theme: 'dark' | 'light';
      security: Partial<PersonalSettingsPayload['security']>;
      notificationPreferences: Partial<NotificationPreferences>;
    }>
  ): Promise<{ settings: PersonalSettingsPayload }> {
    return requestJson('/api/v1/system/workspace/personal-settings', {
      method: 'PUT',
      ctx,
      body: patch,
    });
  },

  changePassword(
    ctx: SystemWorkspaceHeaders,
    input: { currentPassword: string; newPassword: string }
  ): Promise<{ changed: boolean; passwordChangedAt: string; revokedSessionsCount: number }> {
    return requestJson('/api/v1/system/workspace/change-password', {
      method: 'POST',
      ctx,
      body: input,
    });
  },

  // Business Settings + Invoice Settings
  getBusinessSettings(ctx: SystemWorkspaceHeaders): Promise<{ settings: BusinessSettingsPayload }> {
    return requestJson('/api/v1/system/workspace/business-settings', { ctx });
  },

  updateBusinessSettings(
    ctx: SystemWorkspaceHeaders,
    patch: Partial<Omit<BusinessSettingsPayload, 'workspaceKey' | 'updatedAt' | 'invoiceSettings'>> & {
      invoiceSettings?: Partial<InvoiceSettingsPayload>;
    }
  ): Promise<{ settings: BusinessSettingsPayload }> {
    return requestJson('/api/v1/system/workspace/business-settings', {
      method: 'PUT',
      ctx,
      body: patch,
    });
  },

  // Sessions
  listSessions(
    ctx: SystemWorkspaceHeaders
  ): Promise<{ sessionSource?: 'database' | 'unavailable'; sessions: SystemSessionRecord[] }> {
    return requestJson('/api/v1/system/workspace/sessions', { ctx });
  },

  revokeSession(
    ctx: SystemWorkspaceHeaders,
    sessionId: string
  ): Promise<{ revoked: boolean; sessions: SystemSessionRecord[] }> {
    return requestJson(`/api/v1/system/workspace/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
      ctx,
    });
  },

  revokeOtherSessions(
    ctx: SystemWorkspaceHeaders
  ): Promise<{ revokedCount: number; sessions: SystemSessionRecord[] }> {
    return requestJson('/api/v1/system/workspace/sessions/revoke-others', {
      method: 'POST',
      ctx,
    });
  },

  // Audit Logs
  listAuditLogs(
    ctx: SystemWorkspaceHeaders,
    filters?: { action?: string; search?: string; limit?: number }
  ): Promise<{
    workspaceScope: SystemWorkspaceScope;
    workspaceKey: string;
    workspaceName: string;
    totalCount: number;
    logs: SystemAuditLogEntry[];
  }> {
    const params = new URLSearchParams();
    if (filters?.action && filters.action !== 'ALL') params.set('action', filters.action);
    if (filters?.search?.trim()) params.set('search', filters.search.trim());
    if (filters?.limit) params.set('limit', String(filters.limit));
    const qs = params.toString();
    return requestJson(`/api/v1/system/workspace/audit-logs${qs ? `?${qs}` : ''}`, { ctx });
  },

  recordAuditEvent(
    ctx: SystemWorkspaceHeaders,
    input: {
      action: AuditActionType;
      severity?: 'info' | 'warning' | 'critical';
      entityType: string;
      entityId?: string | null;
      summary: string;
      actorName?: string;
      actorEmail?: string;
      actorRole?: string;
      metadata?: Record<string, unknown>;
    }
  ): Promise<{ log: SystemAuditLogEntry }> {
    return requestJson('/api/v1/system/workspace/audit-logs', {
      method: 'POST',
      ctx,
      body: input,
    });
  },

  // Help & Support Tickets
  listSupportTickets(ctx: SystemWorkspaceHeaders): Promise<{ tickets: SystemSupportTicket[] }> {
    return requestJson('/api/v1/system/workspace/support-tickets', { ctx });
  },

  createSupportTicket(
    ctx: SystemWorkspaceHeaders,
    input: {
      subject: string;
      category:
        | 'Account & Security'
        | 'Personal Finance'
        | 'Business & Invoicing'
        | 'AI & Receipt Scanner'
        | 'Reports & Exports'
        | 'Billing & Plans'
        | 'Bug Report'
        | 'Other';
      priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
      message: string;
      contactEmail: string;
    }
  ): Promise<{ ticket: SystemSupportTicket }> {
    return requestJson('/api/v1/system/workspace/support-tickets', {
      method: 'POST',
      ctx,
      body: input,
    });
  },
};
