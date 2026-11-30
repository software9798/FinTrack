import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Info,
  LifeBuoy,
  Search,
  Send,
  ShieldCheck,
  Ticket,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import {
  SystemApiError,
  systemApiClient,
  type ApplicationInfoPayload,
  type SystemSupportTicket,
  type SystemWorkspaceHeaders,
} from '../../services/systemApiClient';

const HELP_GUIDES = [
  {
    title: 'Personal vs Business Workspace Isolation',
    category: 'Workspaces',
    summary:
      'Your Personal Finance workspace and each Business company maintain completely separate accounts, transactions, invoices, documents, notifications, and audit histories.',
  },
  {
    title: 'Role-Based Access Control (RBAC)',
    category: 'Team & Security',
    summary:
      'Owners and Admins manage company settings, team invitations, and role assignments. Accountants record ledgers and invoices; Employees have scoped visibility.',
  },
  {
    title: 'AI Receipt Scanner & Document Review',
    category: 'Documents',
    summary:
      'Upload receipts or purchase invoices in PNG, JPG, WebP, or PDF. Review extracted totals, taxes, and line items before confirming to post to your workspace ledger.',
  },
  {
    title: 'Branded Reports & Reconciliation',
    category: 'Reports & GST',
    summary:
      'Export reconciled PDF, Excel (.xlsx), and CSV packs for Monthly P&L, Cash Flow, Receivables/Payables, and GST summaries. Internal transfers are automatically excluded from income/expense totals.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'Are Personal Finance records ever mixed with Business workspaces?',
    a: 'Never. Every API request, document vault entry, AI prompt context, notification feed, and audit log is strictly partitioned by workspace ID and scope. Switching companies isolates every ledger immediately.',
  },
  {
    q: 'How are uploaded receipts and invoices secured?',
    a: 'All files are validated by magic-byte inspection and stored outside the public webroot in private confined storage. Previews and downloads use short-lived HMAC-SHA256 signed links scoped to the active workspace.',
  },
  {
    q: 'What happens to my active sessions when I change my password?',
    a: 'FinTrack hashes your new password with Argon2id, writes a redacted security event to your Audit Log, and automatically revokes all other active device sessions when auto-revocation is enabled.',
  },
  {
    q: 'How do invoice settings affect new business invoices?',
    a: 'Company Settings lets Owners and Admins configure the invoice prefix, next sequence number, default payment terms, GST rate, GSTIN display toggle, and remittance footer per company workspace.',
  },
  {
    q: 'Do internal bank transfers inflate my income or expense reports?',
    a: 'No. Internal transfers between accounts inside the same workspace are tracked separately and excluded from Personal Income/Expense totals, Business Profit & Loss, and AI spending summaries.',
  },
  {
    q: 'Does FinTrack ever log passwords, API keys, or signed URLs in Audit Logs?',
    a: 'No. Every audit payload passes through a recursive server-side redaction pipeline that strips passwords, tokens, cookies, API keys, storage paths, and signed URLs before persisting or returning records.',
  },
];

type TicketCategory =
  | 'Account & Security'
  | 'Personal Finance'
  | 'Business & Invoicing'
  | 'AI & Receipt Scanner'
  | 'Reports & Exports'
  | 'Billing & Plans'
  | 'Bug Report'
  | 'Other';

const TICKET_CATEGORIES: TicketCategory[] = [
  'Account & Security',
  'Personal Finance',
  'Business & Invoicing',
  'AI & Receipt Scanner',
  'Reports & Exports',
  'Billing & Plans',
  'Bug Report',
  'Other',
];

export function HelpSupportView() {
  const { activeWorkspaceType, activeBusiness, personalWorkspaceId, user } = useFinanceStore();

  const isBusiness = activeWorkspaceType === 'business';
  const workspaceKey = isBusiness
    ? `business:${activeBusiness.id}`
    : `personal:${personalWorkspaceId ?? 'default'}`;
  const workspaceName = isBusiness ? activeBusiness.name : 'Personal Finance';

  const ctx = useMemo<SystemWorkspaceHeaders>(
    () => ({
      scope: isBusiness ? 'business' : 'personal',
      workspaceKey,
      workspaceName,
      currency: isBusiness ? activeBusiness.currency ?? 'INR' : 'INR',
      actorRole: 'OWNER',
    }),
    [isBusiness, workspaceKey, workspaceName, activeBusiness.currency]
  );

  const [faqSearch, setFaqSearch] = useState('');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [appInfo, setAppInfo] = useState<ApplicationInfoPayload | null>(null);
  const [tickets, setTickets] = useState<SystemSupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);

  // Contact Support Form
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<TicketCategory>(
    isBusiness ? 'Business & Invoicing' : 'Personal Finance'
  );
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [contactEmail, setContactEmail] = useState(user.email);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadSupportData = useCallback(async () => {
    setLoadingTickets(true);
    try {
      const [infoRes, ticketRes] = await Promise.all([
        systemApiClient.getAppInfo(),
        systemApiClient.listSupportTickets(ctx),
      ]);
      setAppInfo(infoRes);
      setTickets(ticketRes.tickets);
    } catch {
      // Keep graceful UI if info call fails
    } finally {
      setLoadingTickets(false);
    }
  }, [ctx]);

  useEffect(() => {
    void loadSupportData();
  }, [loadSupportData]);

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    if (!q) return FAQ_ITEMS;
    return FAQ_ITEMS.filter(
      (item) => item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q)
    );
  }, [faqSearch]);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subject.trim().length < 4) {
      toast.error('Please enter a subject of at least 4 characters.');
      return;
    }
    if (message.trim().length < 10) {
      toast.error('Please describe your question or issue in at least 10 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const { ticket } = await systemApiClient.createSupportTicket(ctx, {
        subject: subject.trim(),
        category,
        priority,
        contactEmail: contactEmail.trim(),
        message: message.trim(),
      });
      setTickets((prev) => [ticket, ...prev]);
      setSubject('');
      setMessage('');
      toast.success(`Support ticket ${ticket.ticketNumber} submitted successfully.`);
    } catch (err) {
      toast.error(
        err instanceof SystemApiError ? err.message : 'Unable to submit support ticket.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            Help & Support Center
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            Product guides, frequently asked questions, direct support requests, and application system information
          </p>
        </div>
        <span className="rounded-lg bg-violet-500/15 px-3 py-1 font-mono text-xs font-semibold text-violet-600 dark:text-cyan-300">
          Workspace: {workspaceName}
        </span>
      </div>

      {/* Quick Start Guides */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {HELP_GUIDES.map((guide) => (
          <Card key={guide.title} className="p-4">
            <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-600 dark:text-cyan-300">
              <BookOpen className="h-3 w-3" />
              {guide.category}
            </span>
            <h2 className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-white">
              {guide.title}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {guide.summary}
            </p>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* FAQ Accordion */}
        <Card className="p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <HelpCircle className="h-4 w-4 text-violet-500" />
              Frequently Asked Questions
            </h2>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={faqSearch}
                onChange={(e) => setFaqSearch(e.target.value)}
                placeholder="Search FAQs..."
                className="h-8 w-44 pl-8 text-xs"
              />
            </div>
          </div>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-white/10">
            {filteredFaqs.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No FAQs match "{faqSearch}". Submit a support ticket and we will help right away.
              </p>
            ) : (
              filteredFaqs.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div key={item.q} className="py-3">
                    <button
                      type="button"
                      onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                      className="flex w-full items-center justify-between gap-3 text-left"
                    >
                      <span className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                        {item.q}
                      </span>
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                    </button>
                    {isOpen && (
                      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </Card>

        {/* Contact Support Form */}
        <Card className="p-5 lg:col-span-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <LifeBuoy className="h-4 w-4 text-cyan-500" />
            Contact Support
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Requests are logged directly to FinTrack Support with a tracking ticket ID scoped to{' '}
            <strong>{workspaceName}</strong>.
          </p>

          <form onSubmit={handleSubmitTicket} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="sup-category"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Topic Category
                </label>
                <select
                  id="sup-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TicketCategory)}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  {TICKET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="sup-priority"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Priority
                </label>
                <select
                  id="sup-priority"
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT')
                  }
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  <option value="LOW">Low — General Question</option>
                  <option value="MEDIUM">Medium — Standard Support</option>
                  <option value="HIGH">High — Workflow Blocked</option>
                  <option value="URGENT">Urgent — Security / Billing</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="sup-subject"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Subject *
                </label>
                <Input
                  id="sup-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Brief summary of how we can help"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="sup-email"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Reply Email *
                </label>
                <Input
                  id="sup-email"
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="you@company.com"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="sup-message"
                className="text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Message Details *
              </label>
              <textarea
                id="sup-message"
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe what you need assistance with (never include passwords or private API keys)..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500/40 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
              />
            </div>

            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={submitting}>
                <Send className="h-4 w-4" />
                {submitting ? 'Submitting Request...' : 'Submit Support Request'}
              </Button>
            </div>
          </form>
        </Card>
      </div>

      {/* Submitted Tickets History + Application Info */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Ticket className="h-4 w-4 text-violet-500" />
            Submitted Support Requests ({tickets.length})
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Recent support tickets submitted from {workspaceName}.
          </p>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-white/10">
            {loadingTickets ? (
              <p className="py-6 text-center text-xs text-slate-500">Loading support tickets...</p>
            ) : tickets.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No support requests submitted yet for this workspace.
              </p>
            ) : (
              tickets.map((t) => (
                <div key={t.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-violet-600 dark:text-cyan-300">
                        {t.ticketNumber}
                      </span>
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-500">
                        {t.status}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-white/5 dark:text-slate-300">
                        {t.category} · {t.priority}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">
                      {t.subject}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{t.message}</p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-slate-400">
                    {new Date(t.createdAt).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="p-5 lg:col-span-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Info className="h-4 w-4 text-emerald-500" />
            Application Information
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Platform version, architecture, and active security posture.
          </p>

          <dl className="mt-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/10">
              <dt className="text-slate-500 dark:text-slate-400">Application</dt>
              <dd className="font-semibold text-slate-900 dark:text-white">
                {appInfo?.application.name ?? 'FinTrack'} v{appInfo?.application.version ?? '2.4.0'}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/10">
              <dt className="text-slate-500 dark:text-slate-400">API Version</dt>
              <dd className="font-mono text-slate-900 dark:text-white">
                REST {appInfo?.application.apiVersion ?? 'v1'}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/10">
              <dt className="text-slate-500 dark:text-slate-400">Database Engine</dt>
              <dd className="text-slate-900 dark:text-white">
                {appInfo?.database.engine ?? 'MySQL + Prisma ORM'}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/10">
              <dt className="text-slate-500 dark:text-slate-400">Password Hashing</dt>
              <dd className="font-mono text-emerald-600 dark:text-emerald-300">
                {appInfo?.security.passwordHashing ?? 'Argon2id'}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/10">
              <dt className="text-slate-500 dark:text-slate-400">Session Security</dt>
              <dd className="text-right text-slate-900 dark:text-white">
                {appInfo?.security.sessionTransport ?? 'HTTP-only Cookies + Revocable Sessions'}
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/10">
              <dt className="text-slate-500 dark:text-slate-400">Audit Protection</dt>
              <dd className="flex items-center gap-1 text-emerald-600 dark:text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Sensitive-Field Redaction
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Support Desk</dt>
              <dd className="font-mono text-violet-600 dark:text-cyan-300">
                {appInfo?.support.email ?? 'support@fintrack.app'}
              </dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}
