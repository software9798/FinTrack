/**
 * Pure, unit-testable security, audit redaction, notification generation,
 * and settings validation utilities for FinTrack system modules.
 *
 * Security guarantees:
 * - Confidential values (passwords, secrets, tokens, cookies, hashes, signed URLs, API keys)
 *   are recursively redacted before entering audit logs or API responses.
 * - Notifications are strictly scoped to a single workspace (Personal vs specific Business).
 */

export type WorkspaceScope = 'personal' | 'business';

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

export type AuditSeverity = 'info' | 'warning' | 'critical';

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

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  inAppEnabled: true,
  emailDigestEnabled: true,
  billReminders: true,
  invoiceDueReminders: true,
  paymentReceivedAlerts: true,
  overduePaymentAlerts: true,
  budgetThresholdAlerts: true,
  savingsGoalAlerts: true,
  aiAnomalyAlerts: true,
  monthlyReportAlerts: true,
};

export interface PersonalSettingsRecord {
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

export interface InvoiceSettingsConfig {
  prefix: string;
  nextInvoiceNumber: number;
  paymentTermsDays: number;
  defaultGstRatePct: number;
  showGstinOnInvoice: boolean;
  autoRemindDueDays: number;
  footerNotes: string;
}

export const DEFAULT_INVOICE_SETTINGS: InvoiceSettingsConfig = {
  prefix: 'INV-',
  nextInvoiceNumber: 105,
  paymentTermsDays: 15,
  defaultGstRatePct: 18,
  showGstinOnInvoice: true,
  autoRemindDueDays: 3,
  footerNotes: 'Thank you for your business. Please remit payment before the due date referencing the invoice number.',
};

export interface BusinessSettingsRecord {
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
  invoiceSettings: InvoiceSettingsConfig;
  updatedAt: string;
}

export interface NotificationItemRecord {
  id: string;
  dedupeKey: string;
  workspaceScope: WorkspaceScope;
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

export interface WorkspaceNotificationSyncInput {
  scope: WorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
  currency: string;
  bills?: Array<{
    id: string;
    title: string;
    provider?: string;
    amount: number;
    dueDate: string;
    status: string;
  }>;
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
  budgets?: Array<{
    id: string;
    category: string;
    limitAmount: number;
    spentAmount: number;
  }>;
  goals?: Array<{
    id: string;
    title: string;
    targetAmount: number;
    currentAmount: number;
  }>;
  anomalies?: Array<{
    id: string;
    title: string;
    amount: number;
    severity?: string;
  }>;
  recentPayments?: Array<{
    id: string;
    label: string;
    amount: number;
    date: string;
  }>;
  referenceDateIso?: string;
}

const SENSITIVE_KEY_PATTERN =
  /password|passwd|pwd|secret|token|authorization|cookie|set-cookie|api[-_]?key|access[-_]?key|private[-_]?key|hash|salt|otp|cvv|card[-_]?number|ssn|pan[-_]?secret|signed[-_]?url|storage[-_]?path|storage[-_]?key|bearer/i;

const SENSITIVE_VALUE_PATTERNS = [
  /Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /\/documents\/signed\/[A-Za-z0-9._~-]+/g,
];

const MAX_DEPTH = 5;
const MAX_STRING_LENGTH = 300;
const MAX_ARRAY_LENGTH = 25;

function redactStringValue(raw: string): string {
  let clean = raw;
  for (const pattern of SENSITIVE_VALUE_PATTERNS) {
    clean = clean.replace(pattern, '[REDACTED]');
  }
  if (clean.length > MAX_STRING_LENGTH) {
    return `${clean.slice(0, MAX_STRING_LENGTH)}…`;
  }
  return clean;
}

/**
 * Recursively strips and redacts any confidential fields before persisting
 * or returning audit log metadata.
 */
export function sanitizeAuditMetadata(input: unknown, depth = 0): unknown {
  if (input === null || input === undefined) {
    return null;
  }

  if (depth > MAX_DEPTH) {
    return '[TRUNCATED]';
  }

  if (typeof input === 'string') {
    return redactStringValue(input);
  }

  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : null;
  }

  if (typeof input === 'boolean') {
    return input;
  }

  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input.toISOString();
  }

  if (Array.isArray(input)) {
    return input.slice(0, MAX_ARRAY_LENGTH).map((item) => sanitizeAuditMetadata(item, depth + 1));
  }

  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeAuditMetadata(value, depth + 1);
      }
    }
    return out;
  }

  return String(input).slice(0, MAX_STRING_LENGTH);
}

/**
 * Masks client IP strings safely for display/audit records while retaining
 * network-level troubleshooting signal.
 */
export function normalizeAuditIp(rawIp: string | undefined | null): string {
  const cleaned = String(rawIp ?? '').split(',')[0].trim();
  if (!cleaned) return 'IP unavailable';
  const stripped = cleaned.replace(/^::ffff:/i, '').slice(0, 45);
  if (
    process.env.NODE_ENV === 'production' &&
    (stripped === '::1' || stripped.startsWith('127.'))
  ) {
    return 'IP unavailable';
  }
  return stripped;
}

export function normalizeAuditUserAgent(rawUa: string | undefined | null): string {
  const cleaned = String(rawUa ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  if (!cleaned) return 'FinTrack Client';
  return cleaned.slice(0, 160);
}

/**
 * Validates Indian GSTIN format (15 chars: 2-digit state + 10-char PAN + 1 entity + Z + 1 checksum).
 * Empty string is allowed when a business is unregistered.
 */
export function validateGstinFormat(raw: string | undefined | null): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = String(raw ?? '').trim().toUpperCase();
  if (!normalized) {
    return { valid: true, normalized: '' };
  }
  const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
  if (!gstinRegex.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'GSTIN must be a valid 15-character Indian GST number (e.g. 29AABCA4512R1Z8).',
    };
  }
  return { valid: true, normalized };
}

export function shouldDeliverNotification(
  type: NotificationEventType,
  prefs: NotificationPreferences
): boolean {
  if (!prefs.inAppEnabled) return false;
  switch (type) {
    case 'BILL_REMINDER':
      return prefs.billReminders;
    case 'INVOICE_DUE':
      return prefs.invoiceDueReminders;
    case 'PAYMENT_RECEIVED':
      return prefs.paymentReceivedAlerts;
    case 'OVERDUE_PAYMENT':
      return prefs.overduePaymentAlerts;
    case 'BUDGET_THRESHOLD':
      return prefs.budgetThresholdAlerts;
    case 'SAVINGS_GOAL':
      return prefs.savingsGoalAlerts;
    case 'AI_ANOMALY':
      return prefs.aiAnomalyAlerts;
    case 'MONTHLY_REPORT':
      return prefs.monthlyReportAlerts;
    default:
      return true;
  }
}

function formatAmount(amount: number, currency: string): string {
  const symbol =
    currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '₹';
  return `${symbol}${Math.round(amount).toLocaleString('en-IN')}`;
}

function daysBetween(fromIso: string, toIso: string): number {
  const from = new Date(fromIso.slice(0, 10) + 'T00:00:00Z').getTime();
  const to = new Date(toIso.slice(0, 10) + 'T00:00:00Z').getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  return Math.round((to - from) / (24 * 60 * 60 * 1000));
}

/**
 * Generates deterministic, workspace-isolated notification candidates covering all 8 required
 * FinTrack event types:
 * 1. Upcoming bill reminders (BILL_REMINDER)
 * 2. Invoice due reminders (INVOICE_DUE) [Business only]
 * 3. Payment received notifications (PAYMENT_RECEIVED)
 * 4. Overdue payment notifications (OVERDUE_PAYMENT)
 * 5. Budget threshold alerts (BUDGET_THRESHOLD)
 * 6. Savings goal notifications (SAVINGS_GOAL) [Personal only]
 * 7. AI anomaly alerts (AI_ANOMALY)
 * 8. Monthly reports available notifications (MONTHLY_REPORT)
 */
export function generateWorkspaceNotifications(
  input: WorkspaceNotificationSyncInput,
  prefs: NotificationPreferences = DEFAULT_NOTIFICATION_PREFERENCES
): Array<Omit<NotificationItemRecord, 'id' | 'isRead' | 'readAt'>> {
  const todayIso = (input.referenceDateIso ?? new Date().toISOString()).slice(0, 10);
  const monthKey = todayIso.slice(0, 7);
  const nowIso = input.referenceDateIso ?? new Date().toISOString();
  const candidates: Array<Omit<NotificationItemRecord, 'id' | 'isRead' | 'readAt'>> = [];

  const pushIfEnabled = (item: Omit<NotificationItemRecord, 'id' | 'isRead' | 'readAt'>) => {
    if (shouldDeliverNotification(item.type, prefs)) {
      candidates.push(item);
    }
  };

  // 1 & 4. Bills (Upcoming reminders & Overdue payments)
  for (const bill of input.bills ?? []) {
    const statusLower = bill.status.toLowerCase();
    if (statusLower === 'paid' || statusLower === 'cancelled') continue;
    const diff = daysBetween(todayIso, bill.dueDate);
    if (statusLower === 'overdue' || diff < 0) {
      pushIfEnabled({
        dedupeKey: `overdue_bill:${bill.id}`,
        workspaceScope: input.scope,
        workspaceKey: input.workspaceKey,
        type: 'OVERDUE_PAYMENT',
        severity: 'critical',
        title: `Overdue payment: ${bill.title}`,
        message: `${formatAmount(bill.amount, input.currency)} payable${bill.provider ? ` to ${bill.provider}` : ''} was due on ${bill.dueDate}.`,
        actionUrl: input.scope === 'personal' ? '/bills' : '/business/purchases',
        createdAt: nowIso,
      });
    } else if (diff <= 14 || statusLower === 'due_soon' || statusLower === 'due soon' || statusLower === 'upcoming') {
      pushIfEnabled({
        dedupeKey: `upcoming_bill:${bill.id}`,
        workspaceScope: input.scope,
        workspaceKey: input.workspaceKey,
        type: 'BILL_REMINDER',
        severity: diff <= 3 ? 'warning' : 'info',
        title: `Upcoming bill reminder: ${bill.title}`,
        message: `${formatAmount(bill.amount, input.currency)} due on ${bill.dueDate}${bill.provider ? ` (${bill.provider})` : ''}.`,
        actionUrl: input.scope === 'personal' ? '/bills' : '/business/purchases',
        createdAt: nowIso,
      });
    }
  }

  // 2, 3, 4. Business Invoices (Due soon, Overdue, Payment Received) — strictly Business scope ONLY
  if (input.scope === 'business') {
    for (const inv of input.invoices ?? []) {
      const statusLower = inv.status.toLowerCase();
      if (statusLower === 'paid' || inv.paidAmount > 0) {
        pushIfEnabled({
          dedupeKey: `payment_received:${inv.id}:${Math.round(inv.paidAmount)}`,
          workspaceScope: 'business',
          workspaceKey: input.workspaceKey,
          type: 'PAYMENT_RECEIVED',
          severity: 'success',
          title: `Payment received for ${inv.invoiceNumber}`,
          message: `${formatAmount(inv.paidAmount, input.currency)} settled by ${inv.customerName}${inv.balanceDue > 0 ? ` (${formatAmount(inv.balanceDue, input.currency)} remaining)` : ' — Paid in full'}.`,
          actionUrl: '/business/payments',
          createdAt: nowIso,
        });
      }

      if (inv.balanceDue > 0 && statusLower !== 'draft' && statusLower !== 'void') {
        const diff = daysBetween(todayIso, inv.dueDate);
        if (statusLower === 'overdue' || diff < 0) {
          pushIfEnabled({
            dedupeKey: `overdue_invoice:${inv.id}`,
            workspaceScope: 'business',
            workspaceKey: input.workspaceKey,
            type: 'OVERDUE_PAYMENT',
            severity: 'critical',
            title: `Overdue invoice: ${inv.invoiceNumber}`,
            message: `${inv.customerName} owes ${formatAmount(inv.balanceDue, input.currency)} (due ${inv.dueDate}).`,
            actionUrl: '/business/invoices',
            createdAt: nowIso,
          });
        } else if (diff <= 14) {
          pushIfEnabled({
            dedupeKey: `invoice_due:${inv.id}`,
            workspaceScope: 'business',
            workspaceKey: input.workspaceKey,
            type: 'INVOICE_DUE',
            severity: diff <= 3 ? 'warning' : 'info',
            title: `Invoice due reminder: ${inv.invoiceNumber}`,
            message: `${formatAmount(inv.balanceDue, input.currency)} from ${inv.customerName} is due on ${inv.dueDate}.`,
            actionUrl: '/business/invoices',
            createdAt: nowIso,
          });
        }
      }
    }
  }

  // 3. Explicit recent payments received (works for both Personal & Business)
  for (const pay of input.recentPayments ?? []) {
    pushIfEnabled({
      dedupeKey: `recent_payment:${pay.id}`,
      workspaceScope: input.scope,
      workspaceKey: input.workspaceKey,
      type: 'PAYMENT_RECEIVED',
      severity: 'success',
      title: `Payment received: ${pay.label}`,
      message: `${formatAmount(pay.amount, input.currency)} credited on ${pay.date}.`,
      actionUrl: input.scope === 'personal' ? '/transactions' : '/business/payments',
      createdAt: nowIso,
    });
  }

  // 5. Budget Threshold Alerts (>= 80% warning, >= 100% critical)
  for (const budget of input.budgets ?? []) {
    if (budget.limitAmount <= 0) continue;
    const pct = Math.round((budget.spentAmount / budget.limitAmount) * 100);
    if (pct >= 80) {
      pushIfEnabled({
        dedupeKey: `budget_threshold:${budget.id}:${pct >= 100 ? '100' : '80'}`,
        workspaceScope: input.scope,
        workspaceKey: input.workspaceKey,
        type: 'BUDGET_THRESHOLD',
        severity: pct >= 100 ? 'critical' : 'warning',
        title:
          pct >= 100
            ? `Budget exceeded: ${budget.category} (${pct}%)`
            : `Budget threshold alert: ${budget.category} (${pct}%)`,
        message: `Spent ${formatAmount(budget.spentAmount, input.currency)} of ${formatAmount(budget.limitAmount, input.currency)} allocated.`,
        actionUrl: input.scope === 'personal' ? '/budgets' : '/business/budgets',
        createdAt: nowIso,
      });
    }
  }

  // 6. Savings Goal Milestones — strictly Personal scope ONLY
  if (input.scope === 'personal') {
    for (const goal of input.goals ?? []) {
      if (goal.targetAmount <= 0) continue;
      const pct = Math.round((goal.currentAmount / goal.targetAmount) * 100);
      if (pct >= 50) {
        const milestone = pct >= 100 ? '100' : pct >= 75 ? '75' : '50';
        pushIfEnabled({
          dedupeKey: `savings_goal:${goal.id}:${milestone}`,
          workspaceScope: 'personal',
          workspaceKey: input.workspaceKey,
          type: 'SAVINGS_GOAL',
          severity: pct >= 100 ? 'success' : 'info',
          title:
            pct >= 100
              ? `Savings goal achieved: ${goal.title}`
              : `Savings goal milestone: ${goal.title} (${pct}%)`,
          message: `Saved ${formatAmount(goal.currentAmount, input.currency)} toward your ${formatAmount(goal.targetAmount, input.currency)} goal.`,
          actionUrl: '/goals',
          createdAt: nowIso,
        });
      }
    }
  }

  // 7. AI Anomaly Alerts
  for (const anomaly of input.anomalies ?? []) {
    pushIfEnabled({
      dedupeKey: `ai_anomaly:${anomaly.id}`,
      workspaceScope: input.scope,
      workspaceKey: input.workspaceKey,
      type: 'AI_ANOMALY',
      severity: anomaly.severity?.toLowerCase() === 'high' ? 'critical' : 'warning',
      title: `AI anomaly detected: ${anomaly.title}`,
      message: `Unusual amount of ${formatAmount(anomaly.amount, input.currency)} flagged for review in ${input.workspaceName}.`,
      actionUrl: input.scope === 'personal' ? '/ai-assistant' : '/business/ai-assistant',
      createdAt: nowIso,
    });
  }

  // 8. Monthly Reports Available Notification (workspace-specific)
  pushIfEnabled({
    dedupeKey: `monthly_report:${input.workspaceKey}:${monthKey}`,
    workspaceScope: input.scope,
    workspaceKey: input.workspaceKey,
    type: 'MONTHLY_REPORT',
    severity: 'info',
    title: `Monthly ${input.scope === 'personal' ? 'Personal Finance' : input.workspaceName} report ready`,
    message: `Your ${monthKey} reconciled statement and PDF/Excel export pack are ready in Reports.`,
    actionUrl: input.scope === 'personal' ? '/reports' : '/business/reports',
    createdAt: nowIso,
  });

  return candidates;
}
