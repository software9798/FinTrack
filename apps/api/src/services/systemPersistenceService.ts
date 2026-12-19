import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_INVOICE_SETTINGS,
  DEFAULT_NOTIFICATION_PREFERENCES,
  generateWorkspaceNotifications,
  normalizeAuditIp,
  normalizeAuditUserAgent,
  sanitizeAuditMetadata,
  type AuditActionType,
  type AuditSeverity,
  type BusinessSettingsRecord,
  type InvoiceSettingsConfig,
  type NotificationItemRecord,
  type NotificationPreferences,
  type PersonalSettingsRecord,
  type WorkspaceNotificationSyncInput,
  type WorkspaceScope,
} from './systemSecurityService';

const PRIVATE_SYSTEM_ROOT = path.resolve(process.cwd(), 'private_storage', 'system');

export interface StoredAuditLogEntry {
  id: string;
  workspaceScope: WorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  action: AuditActionType;
  severity: AuditSeverity;
  entityType: string;
  entityId: string | null;
  summary: string;
  ipAddress: string;
  userAgent: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface StoredSessionRecord {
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

export interface StoredSupportTicket {
  id: string;
  ticketNumber: string;
  workspaceScope: WorkspaceScope;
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

interface WorkspaceSystemBundle {
  workspaceKey: string;
  workspaceScope: WorkspaceScope;
  notifications: NotificationItemRecord[];
  notificationPreferences: NotificationPreferences;
  auditLogs: StoredAuditLogEntry[];
  supportTickets: StoredSupportTicket[];
  businessSettings?: BusinessSettingsRecord;
}

interface GlobalAccountBundle {
  personalSettings: PersonalSettingsRecord;
  sessions: StoredSessionRecord[];
  passwordChangedAt: string;
}

function safeFileSegment(key: string): string {
  const cleaned = key.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!cleaned || cleaned.includes('..')) {
    throw new Error('Invalid workspace key for persistence.');
  }
  return cleaned.slice(0, 96);
}

function resolveConfinedPath(fileName: string): string {
  const resolved = path.resolve(PRIVATE_SYSTEM_ROOT, fileName);
  if (!resolved.startsWith(PRIVATE_SYSTEM_ROOT + path.sep)) {
    throw new Error('Path traversal attempt rejected.');
  }
  return resolved;
}

async function ensureDir(): Promise<void> {
  await fs.mkdir(PRIVATE_SYSTEM_ROOT, { recursive: true });
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  await ensureDir();
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return null;
    throw err;
  }
}

function defaultPersonalSettings(): PersonalSettingsRecord {
  return {
    fullName: '',
    email: '',
    emailVerified: false,
    phone: '',
    defaultCurrency: 'INR',
    timezone: 'Asia/Kolkata',
    theme: 'dark',
    security: {
      twoFactorEnabled: false,
      loginAlertsEnabled: true,
      sessionTimeoutMinutes: 60,
      revokeOnPasswordChange: true,
    },
    notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES },
    updatedAt: new Date().toISOString(),
  };
}

function defaultSessions(): StoredSessionRecord[] {
  // Never fabricate placeholder devices, locations, or IP addresses.
  return [];
}

function seedBaselineAuditLogs(
  _workspaceScope: WorkspaceScope,
  _workspaceKey: string,
  _workspaceName: string
): StoredAuditLogEntry[] {
  // Never seed simulated login or IP records.
  return [];
}

const LEGACY_FAKE_SESSION_IDS = new Set([
  'sess-current-web',
  'sess-mobile-ios',
  'sess-workstation',
]);

function isLegacyFakeAuditLog(entry: StoredAuditLogEntry): boolean {
  if (
    entry.entityId === 'sess-current-web' &&
    entry.summary.includes('Successful sign-in verified with Argon2id')
  ) {
    return true;
  }
  if (
    entry.entityId === 'profile' &&
    entry.summary === 'Initialized personal workspace preferences and notification channels.'
  ) {
    return true;
  }
  return false;
}

async function loadGlobalAccountBundle(): Promise<GlobalAccountBundle> {
  const filePath = resolveConfinedPath('account_global.json');
  const existing = await readJsonFile<GlobalAccountBundle>(filePath);
  if (existing) {
    const cleanedSessions = (existing.sessions ?? []).filter(
      (s) => !LEGACY_FAKE_SESSION_IDS.has(s.id)
    );
    const hasLegacyIdentity =
      existing.personalSettings?.email === 'saurabh.kumar@fintrack.demo' ||
      existing.personalSettings?.phone === '+91 98765 43210';
    if (cleanedSessions.length !== (existing.sessions ?? []).length || hasLegacyIdentity) {
      const cleaned: GlobalAccountBundle = {
        ...existing,
        personalSettings: hasLegacyIdentity
          ? {
              ...defaultPersonalSettings(),
              theme: existing.personalSettings?.theme ?? 'dark',
              notificationPreferences:
                existing.personalSettings?.notificationPreferences ?? {
                  ...DEFAULT_NOTIFICATION_PREFERENCES,
                },
            }
          : existing.personalSettings,
        sessions: cleanedSessions,
      };
      await atomicWriteJson(filePath, cleaned);
      return cleaned;
    }
    return existing;
  }
  const created: GlobalAccountBundle = {
    personalSettings: defaultPersonalSettings(),
    sessions: defaultSessions(),
    passwordChangedAt: new Date(Date.now() - 12 * 24 * 60 * 60 * 1000).toISOString(),
  };
  await atomicWriteJson(filePath, created);
  return created;
}

async function saveGlobalAccountBundle(bundle: GlobalAccountBundle): Promise<void> {
  const filePath = resolveConfinedPath('account_global.json');
  await atomicWriteJson(filePath, bundle);
}

async function loadWorkspaceBundle(
  workspaceScope: WorkspaceScope,
  workspaceKey: string,
  workspaceName: string
): Promise<WorkspaceSystemBundle> {
  const filePath = resolveConfinedPath(`ws_${safeFileSegment(workspaceKey)}.json`);
  const existing = await readJsonFile<WorkspaceSystemBundle>(filePath);
  if (existing) {
    const cleanedLogs = (existing.auditLogs ?? []).filter((entry) => !isLegacyFakeAuditLog(entry));
    if (cleanedLogs.length !== (existing.auditLogs ?? []).length) {
      const cleaned: WorkspaceSystemBundle = { ...existing, auditLogs: cleanedLogs };
      await atomicWriteJson(filePath, cleaned);
      return cleaned;
    }
    return existing;
  }

  const created: WorkspaceSystemBundle = {
    workspaceKey,
    workspaceScope,
    notifications: [],
    notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES },
    auditLogs: seedBaselineAuditLogs(workspaceScope, workspaceKey, workspaceName),
    supportTickets: [],
  };
  await atomicWriteJson(filePath, created);
  return created;
}

async function saveWorkspaceBundle(bundle: WorkspaceSystemBundle): Promise<void> {
  const filePath = resolveConfinedPath(`ws_${safeFileSegment(bundle.workspaceKey)}.json`);
  await atomicWriteJson(filePath, bundle);
}

/* ============================================================================
 * AUDIT LOGS (Strictly Partitioned per Workspace Key + Mandatory Redaction)
 * ========================================================================== */

export async function recordWorkspaceAuditEvent(params: {
  workspaceScope: WorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
  actorName?: string;
  actorEmail?: string;
  actorRole?: string;
  action: AuditActionType;
  severity?: AuditSeverity;
  entityType: string;
  entityId?: string | null;
  summary: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<StoredAuditLogEntry> {
  const bundle = await loadWorkspaceBundle(
    params.workspaceScope,
    params.workspaceKey,
    params.workspaceName
  );

  const sanitizedMeta = (sanitizeAuditMetadata(params.metadata ?? {}) ?? {}) as Record<
    string,
    unknown
  >;

  const entry: StoredAuditLogEntry = {
    id: `aud-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    workspaceScope: params.workspaceScope,
    workspaceKey: params.workspaceKey,
    workspaceName: params.workspaceName,
    actorName: (params.actorName?.trim() || 'Authenticated User').slice(0, 120),
    actorEmail: (params.actorEmail?.trim() || '').slice(0, 191),
    actorRole: (params.actorRole ?? 'OWNER').slice(0, 32),
    action: params.action,
    severity: params.severity ?? (params.action === 'AUTH_LOGIN_FAILED' ? 'warning' : 'info'),
    entityType: params.entityType.slice(0, 64),
    entityId: params.entityId ? String(params.entityId).slice(0, 64) : null,
    summary: String(sanitizeAuditMetadata(params.summary) ?? params.summary).slice(0, 300),
    ipAddress: normalizeAuditIp(params.ipAddress),
    userAgent: normalizeAuditUserAgent(params.userAgent),
    metadata: sanitizedMeta,
    createdAt: new Date().toISOString(),
  };

  bundle.auditLogs = [entry, ...bundle.auditLogs].slice(0, 500);
  await saveWorkspaceBundle(bundle);
  return entry;
}

export async function listWorkspaceAuditEvents(params: {
  workspaceScope: WorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
  action?: string;
  search?: string;
  limit?: number;
}): Promise<StoredAuditLogEntry[]> {
  const bundle = await loadWorkspaceBundle(
    params.workspaceScope,
    params.workspaceKey,
    params.workspaceName
  );

  let logs = bundle.auditLogs;
  if (params.action && params.action !== 'ALL') {
    logs = logs.filter((entry) => entry.action === params.action);
  }
  if (params.search && params.search.trim()) {
    const q = params.search.trim().toLowerCase();
    logs = logs.filter(
      (entry) =>
        entry.summary.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.entityType.toLowerCase().includes(q) ||
        entry.actorName.toLowerCase().includes(q) ||
        entry.actorEmail.toLowerCase().includes(q)
    );
  }

  return logs.slice(0, Math.min(Math.max(params.limit ?? 100, 1), 250));
}

/* ============================================================================
 * NOTIFICATIONS & PREFERENCES (Strictly Partitioned per Workspace Key)
 * ========================================================================== */

export async function getWorkspaceNotificationsBundle(params: {
  workspaceScope: WorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
}): Promise<{
  notifications: NotificationItemRecord[];
  unreadCount: number;
  preferences: NotificationPreferences;
}> {
  const bundle = await loadWorkspaceBundle(
    params.workspaceScope,
    params.workspaceKey,
    params.workspaceName
  );
  const unreadCount = bundle.notifications.filter((n) => !n.isRead).length;
  return {
    notifications: bundle.notifications,
    unreadCount,
    preferences: bundle.notificationPreferences,
  };
}

export async function syncWorkspaceNotifications(
  input: WorkspaceNotificationSyncInput
): Promise<{
  notifications: NotificationItemRecord[];
  unreadCount: number;
  preferences: NotificationPreferences;
}> {
  const bundle = await loadWorkspaceBundle(input.scope, input.workspaceKey, input.workspaceName);
  const generated = generateWorkspaceNotifications(input, bundle.notificationPreferences);
  const existingByDedupe = new Map(bundle.notifications.map((item) => [item.dedupeKey, item]));

  const nextList: NotificationItemRecord[] = [];
  const seenKeys = new Set<string>();

  for (const candidate of generated) {
    seenKeys.add(candidate.dedupeKey);
    const existing = existingByDedupe.get(candidate.dedupeKey);
    if (existing) {
      nextList.push({
        ...existing,
        title: candidate.title,
        message: candidate.message,
        severity: candidate.severity,
        actionUrl: candidate.actionUrl,
      });
    } else {
      nextList.push({
        ...candidate,
        id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
        isRead: false,
        readAt: null,
      });
    }
  }

  // Retain historical read/manual notifications that weren't regenerated in this sync pass
  for (const oldItem of bundle.notifications) {
    if (!seenKeys.has(oldItem.dedupeKey)) {
      nextList.push(oldItem);
    }
  }

  nextList.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  bundle.notifications = nextList.slice(0, 150);
  await saveWorkspaceBundle(bundle);

  return {
    notifications: bundle.notifications,
    unreadCount: bundle.notifications.filter((n) => !n.isRead).length,
    preferences: bundle.notificationPreferences,
  };
}

export async function markWorkspaceNotificationRead(params: {
  workspaceScope: WorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
  notificationId: string;
}): Promise<{ notification: NotificationItemRecord | null; unreadCount: number }> {
  const bundle = await loadWorkspaceBundle(
    params.workspaceScope,
    params.workspaceKey,
    params.workspaceName
  );
  const found = bundle.notifications.find((n) => n.id === params.notificationId) ?? null;
  if (found && !found.isRead) {
    found.isRead = true;
    found.readAt = new Date().toISOString();
    await saveWorkspaceBundle(bundle);
  }
  return {
    notification: found,
    unreadCount: bundle.notifications.filter((n) => !n.isRead).length,
  };
}

export async function markAllWorkspaceNotificationsRead(params: {
  workspaceScope: WorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
}): Promise<{ updatedCount: number; unreadCount: number }> {
  const bundle = await loadWorkspaceBundle(
    params.workspaceScope,
    params.workspaceKey,
    params.workspaceName
  );
  const nowIso = new Date().toISOString();
  let updatedCount = 0;
  for (const item of bundle.notifications) {
    if (!item.isRead) {
      item.isRead = true;
      item.readAt = nowIso;
      updatedCount += 1;
    }
  }
  if (updatedCount > 0) {
    await saveWorkspaceBundle(bundle);
  }
  return { updatedCount, unreadCount: 0 };
}

export async function updateWorkspaceNotificationPreferences(params: {
  workspaceScope: WorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
  preferences: Partial<NotificationPreferences>;
}): Promise<NotificationPreferences> {
  const bundle = await loadWorkspaceBundle(
    params.workspaceScope,
    params.workspaceKey,
    params.workspaceName
  );
  bundle.notificationPreferences = {
    ...bundle.notificationPreferences,
    ...params.preferences,
  };
  await saveWorkspaceBundle(bundle);

  // Also sync into personal settings when in personal workspace
  if (params.workspaceScope === 'personal') {
    const account = await loadGlobalAccountBundle();
    account.personalSettings.notificationPreferences = { ...bundle.notificationPreferences };
    account.personalSettings.updatedAt = new Date().toISOString();
    await saveGlobalAccountBundle(account);
  }

  return bundle.notificationPreferences;
}

/* ============================================================================
 * PERSONAL SETTINGS & SESSIONS
 * ========================================================================== */

export async function getPersonalSettings(): Promise<{
  settings: PersonalSettingsRecord;
  passwordChangedAt: string;
}> {
  const account = await loadGlobalAccountBundle();
  return {
    settings: account.personalSettings,
    passwordChangedAt: account.passwordChangedAt,
  };
}

export async function updatePersonalSettings(
  patch: Partial<Omit<PersonalSettingsRecord, 'email' | 'emailVerified' | 'updatedAt'>>
): Promise<PersonalSettingsRecord> {
  const account = await loadGlobalAccountBundle();
  account.personalSettings = {
    ...account.personalSettings,
    ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
    ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
    ...(patch.defaultCurrency !== undefined ? { defaultCurrency: patch.defaultCurrency } : {}),
    ...(patch.timezone !== undefined ? { timezone: patch.timezone } : {}),
    ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
    security: {
      ...account.personalSettings.security,
      ...(patch.security ?? {}),
    },
    notificationPreferences: {
      ...account.personalSettings.notificationPreferences,
      ...(patch.notificationPreferences ?? {}),
    },
    updatedAt: new Date().toISOString(),
  };
  await saveGlobalAccountBundle(account);
  return account.personalSettings;
}

export async function listActiveSessions(): Promise<StoredSessionRecord[]> {
  const account = await loadGlobalAccountBundle();
  return account.sessions.filter((s) => s.revokedAt === null);
}

export async function revokeSessionById(sessionId: string): Promise<{
  revoked: boolean;
  remainingSessions: StoredSessionRecord[];
}> {
  const account = await loadGlobalAccountBundle();
  const target = account.sessions.find((s) => s.id === sessionId && s.revokedAt === null);
  if (!target || target.isCurrent) {
    return {
      revoked: false,
      remainingSessions: account.sessions.filter((s) => s.revokedAt === null),
    };
  }
  target.revokedAt = new Date().toISOString();
  await saveGlobalAccountBundle(account);
  return {
    revoked: true,
    remainingSessions: account.sessions.filter((s) => s.revokedAt === null),
  };
}

export async function revokeAllOtherSessions(): Promise<{
  revokedCount: number;
  remainingSessions: StoredSessionRecord[];
}> {
  const account = await loadGlobalAccountBundle();
  const nowIso = new Date().toISOString();
  let revokedCount = 0;
  for (const sess of account.sessions) {
    if (!sess.isCurrent && sess.revokedAt === null) {
      sess.revokedAt = nowIso;
      revokedCount += 1;
    }
  }
  if (revokedCount > 0) {
    await saveGlobalAccountBundle(account);
  }
  return {
    revokedCount,
    remainingSessions: account.sessions.filter((s) => s.revokedAt === null),
  };
}

export async function markPasswordChangedAndRevokeOthers(): Promise<{
  passwordChangedAt: string;
  revokedSessionsCount: number;
}> {
  const account = await loadGlobalAccountBundle();
  const nowIso = new Date().toISOString();
  account.passwordChangedAt = nowIso;
  let revokedSessionsCount = 0;
  if (account.personalSettings.security.revokeOnPasswordChange) {
    for (const sess of account.sessions) {
      if (!sess.isCurrent && sess.revokedAt === null) {
        sess.revokedAt = nowIso;
        revokedSessionsCount += 1;
      }
    }
  }
  await saveGlobalAccountBundle(account);
  return { passwordChangedAt: nowIso, revokedSessionsCount };
}

/* ============================================================================
 * BUSINESS SETTINGS & INVOICE CONFIGURATION (Strictly Per-Company)
 * ========================================================================== */

export async function getBusinessSettingsRecord(params: {
  workspaceKey: string;
  workspaceName: string;
}): Promise<BusinessSettingsRecord> {
  const bundle = await loadWorkspaceBundle('business', params.workspaceKey, params.workspaceName);
  if (bundle.businessSettings) {
    return bundle.businessSettings;
  }

  const defaults: BusinessSettingsRecord = {
    workspaceKey: params.workspaceKey,
    companyName: params.workspaceName,
    legalName: `${params.workspaceName} Pvt Ltd`,
    businessType: 'Private Limited',
    industry: 'Technology & Services',
    gstin: '',
    pan: '',
    contactEmail: 'finance@company.example',
    contactPhone: '',
    website: '',
    address: '',
    city: 'Bengaluru',
    state: 'Karnataka',
    country: 'India',
    defaultCurrency: 'INR',
    financialYear: 'Apr - Mar',
    invoiceSettings: { ...DEFAULT_INVOICE_SETTINGS },
    updatedAt: new Date().toISOString(),
  };
  bundle.businessSettings = defaults;
  await saveWorkspaceBundle(bundle);
  return defaults;
}

export async function updateBusinessSettingsRecord(params: {
  workspaceKey: string;
  workspaceName: string;
  patch: Partial<Omit<BusinessSettingsRecord, 'workspaceKey' | 'updatedAt' | 'invoiceSettings'>> & {
    invoiceSettings?: Partial<InvoiceSettingsConfig>;
  };
}): Promise<BusinessSettingsRecord> {
  const bundle = await loadWorkspaceBundle('business', params.workspaceKey, params.workspaceName);
  const current = await getBusinessSettingsRecord({
    workspaceKey: params.workspaceKey,
    workspaceName: params.workspaceName,
  });

  const updated: BusinessSettingsRecord = {
    ...current,
    ...params.patch,
    workspaceKey: params.workspaceKey,
    invoiceSettings: {
      ...current.invoiceSettings,
      ...(params.patch.invoiceSettings ?? {}),
    },
    updatedAt: new Date().toISOString(),
  };

  bundle.businessSettings = updated;
  await saveWorkspaceBundle(bundle);
  return updated;
}

/* ============================================================================
 * SUPPORT TICKETS (Help & Support Contact Form — Strictly Scoped)
 * ========================================================================== */

export async function listWorkspaceSupportTickets(params: {
  workspaceScope: WorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
}): Promise<StoredSupportTicket[]> {
  const bundle = await loadWorkspaceBundle(
    params.workspaceScope,
    params.workspaceKey,
    params.workspaceName
  );
  return bundle.supportTickets;
}

export async function createWorkspaceSupportTicket(params: {
  workspaceScope: WorkspaceScope;
  workspaceKey: string;
  workspaceName: string;
  subject: string;
  category: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  message: string;
  contactEmail: string;
}): Promise<StoredSupportTicket> {
  const bundle = await loadWorkspaceBundle(
    params.workspaceScope,
    params.workspaceKey,
    params.workspaceName
  );
  const nowIso = new Date().toISOString();
  const year = new Date().getUTCFullYear();
  const randCode = crypto.randomBytes(2).toString('hex').toUpperCase();
  const ticket: StoredSupportTicket = {
    id: `tkt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    ticketNumber: `FT-SUP-${year}-${randCode}`,
    workspaceScope: params.workspaceScope,
    workspaceKey: params.workspaceKey,
    workspaceName: params.workspaceName,
    subject: params.subject,
    category: params.category,
    priority: params.priority,
    message: params.message,
    contactEmail: params.contactEmail,
    status: 'OPEN',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  bundle.supportTickets = [ticket, ...bundle.supportTickets].slice(0, 100);
  await saveWorkspaceBundle(bundle);
  return ticket;
}
