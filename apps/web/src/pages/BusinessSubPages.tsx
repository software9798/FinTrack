import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  KeyRound,
  Lightbulb,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BUSINESS_QUICK_PROMPTS } from '../../../../services/ai/businessAssistant';
import { AiAssistantBotArt } from '../components/brand/FinTrackLogo';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { useFinanceStore } from '../hooks/useFinanceStore';
import { formatINR } from '../utils/financeCalculations';
import { BusinessPageHeader, formatMoneyForCompany } from './business/BusinessPageHeader';
import { BusinessReportsSuitePage } from './reports/BusinessReportsSuitePage';

// Re-export modular Business Finance Management pages (Modules 1–11)
export { BusinessProfilePage as CompanySettingsPage } from './business/BusinessProfilePage';
export { BusinessAccountsPage } from './business/BusinessAccountsPage';
export { BusinessTransactionsPage } from './business/BusinessTransactionsPage';
export { BusinessContactsPage } from './business/BusinessContactsPage';
export { BusinessProductsPage } from './business/BusinessProductsPage';
export { BusinessInvoicesPage } from './business/BusinessInvoicesPage';
export { BusinessBillsPage } from './business/BusinessBillsPage';
export { BusinessBudgetsPage } from './business/BusinessBudgetsPage';
export {
  BusinessCashFlowPage,
  BusinessProfitLossPage,
} from './business/BusinessFinancialReportsPage';

/* Business Reports (/business/reports) — 10 Reconciled Business Reports + Analytics */
export function BusinessReportsPage() {
  return <BusinessReportsSuitePage defaultTab="reports" initialReport="profit_loss" />;
}

/* Revenue Analytics (/business/revenue-analytics) — Business Analytics Dashboard */
export function BusinessRevenueAnalyticsPage() {
  return <BusinessReportsSuitePage defaultTab="analytics" initialReport="business_revenue" />;
}

/* Tax & GST Reports (/business/tax-gst) — GST Summary Report with CGST/SGST & Export */
export function BusinessTaxGstPage() {
  return <BusinessReportsSuitePage defaultTab="reports" initialReport="gst_summary" />;
}

/* Business AI Assistant (/business/ai-assistant) */
export function BusinessAiChatPage() {
  const { activeBusiness, sendBusinessAiPrompt } = useFinanceStore();
  const [input, setInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    sendBusinessAiPrompt(input);
    setInput('');
  };

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Sparkles}
        title="Business AI Assistant"
        subtitle={`Conversational CFO advisor scoped exclusively to ${activeBusiness.name}`}
      />

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap gap-2">
          {BUSINESS_QUICK_PROMPTS.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => sendBusinessAiPrompt(q.label)}
              className="rounded-lg border border-violet-300/70 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-400/30 dark:bg-violet-500/15 dark:text-violet-100 dark:hover:bg-violet-500/25 cursor-pointer"
            >
              {q.label}
            </button>
          ))}
        </div>

        <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
          {activeBusiness.aiMessages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-2xl p-4 text-sm ${
                msg.role === 'user'
                  ? 'ml-auto max-w-xl bg-violet-600 text-white'
                  : 'max-w-2xl border border-slate-200 bg-slate-50 text-slate-800 dark:border-violet-400/20 dark:bg-[#111738] dark:text-slate-100'
              }`}
            >
              <div className="flex items-start gap-3">
                {msg.role === 'assistant' && <AiAssistantBotArt className="h-9 w-9 shrink-0" />}
                <div className="min-w-0 flex-1">
                  <p className="leading-relaxed">{msg.content}</p>
                  {msg.highlights && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {msg.highlights.map((h) => (
                        <div
                          key={h.label}
                          className="rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2 dark:border-violet-400/20 dark:bg-white/[0.04]"
                        >
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {h.label}
                          </p>
                          <p className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                            {h.value}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 flex items-center gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${activeBusiness.name} revenue, invoices, P&L, or cash flow...`}
          />
          <Button type="submit">
            <Send className="h-4 w-4" />
            Send
          </Button>
        </form>
      </Card>
    </div>
  );
}

/* Business Cash Flow Forecast (/business/cash-flow-forecast) */
export function BusinessForecastPage() {
  const { businessKpis, theme } = useFinanceStore();

  const projection = useMemo(() => {
    const netMonthly = Math.max(25000, businessKpis.netProfit);
    return ['M+1', 'M+2', 'M+3', 'M+4', 'M+5', 'M+6'].map((month, idx) => ({
      month,
      projectedCash: businessKpis.cashBalance + netMonthly * (idx + 1),
      projectedRev: Math.round(businessKpis.totalRevenue * (1 + 0.05 * (idx + 1))),
    }));
  }, [businessKpis]);

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={TrendingUp}
        title="Business Cash Flow Forecast"
        subtitle="6-month treasury projection based on recurring inflows and operating burn"
      />

      <Card className="p-5">
        <div className="h-[290px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={projection}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={theme === 'dark' ? 'rgba(139,92,246,0.14)' : 'rgba(148,163,184,0.25)'}
              />
              <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} />
              <YAxis
                tickFormatter={(v) => formatINR(Number(v), { compact: true })}
                tick={{ fontSize: 11, fill: '#94A3B8' }}
                axisLine={false}
              />
              <Tooltip formatter={(value) => formatINR(Number(value))} />
              <Area
                type="monotone"
                dataKey="projectedCash"
                name="Projected Cash Balance"
                stroke="#22D3EE"
                fill="rgba(34,211,238,0.18)"
                strokeWidth={2.5}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}

/* Business Anomaly Detection (/business/anomaly-detection) */
export function BusinessAnomalyPage() {
  const { activeBusiness } = useFinanceStore();
  const overdueBills = activeBusiness.bills.filter((b) => b.status === 'overdue');
  const overdueInvoices = activeBusiness.invoices.filter((i) => i.status === 'overdue');

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={AlertTriangle}
        title="Business Anomaly Detection"
        subtitle="Automated spend spikes, overdue payables, and receivables aging alerts"
      />

      <div className="space-y-3">
        {overdueBills.map((b) => (
          <Card key={b.id} className="border-rose-500/30 p-4">
            <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
              Overdue Vendor Payable: {b.title} (
              {formatMoneyForCompany(b.amount, activeBusiness.currency)})
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Vendor: {b.vendorName} · Due {b.dueDate}. Record payment to avoid service interruption.
            </p>
          </Card>
        ))}

        {overdueInvoices.map((inv) => (
          <Card key={inv.id} className="border-amber-500/30 p-4">
            <p className="text-sm font-semibold text-amber-600 dark:text-amber-300">
              Overdue Client Receivable: {inv.invoiceNumber} — {inv.clientName} (
              {formatMoneyForCompany(inv.balanceDue, activeBusiness.currency)} due)
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Due {inv.dueDate}. Share invoice reminder or record received payment.
            </p>
          </Card>
        ))}

        {overdueBills.length === 0 && overdueInvoices.length === 0 && (
          <Card className="border-emerald-500/30 p-5">
            <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              No overdue invoices or bills detected for {activeBusiness.name}.
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}

/* Business Insights (/business/insights) */
export function BusinessInsightsPage() {
  const { activeBusiness, businessHealth, businessKpis } = useFinanceStore();

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Lightbulb}
        title="Business Insights"
        subtitle="Executive health scorecard, cash runway, and margin benchmarks"
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Financial Health Score</p>
          <p className="mt-1 font-mono text-3xl font-bold text-emerald-600 dark:text-emerald-400">
            {businessHealth.score}% ({businessHealth.label})
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {businessHealth.summary}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Operating Profit Margin</p>
          <p className="mt-1 font-mono text-3xl font-bold text-violet-600 dark:text-violet-300">
            {businessKpis.profitMarginPct}%
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Collection rate: {businessHealth.collectionRatePct}%
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Estimated Cash Runway</p>
          <p className="mt-1 font-mono text-3xl font-bold text-cyan-600 dark:text-cyan-300">
            {businessHealth.runwayMonths} mo
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Based on {activeBusiness.name}&apos;s active operating cash reserves.
          </p>
        </Card>
      </div>
    </div>
  );
}

/* Module 12: Business Team Access (/business/team) */
export function TeamMembersPage() {
  const {
    activeBusiness,
    inviteBusinessMember,
    acceptBusinessInvitation,
    revokeBusinessInvitation,
    changeBusinessMemberRole,
    removeBusinessMember,
  } = useFinanceStore();

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'Admin' | 'Accountant' | 'Employee'>('Employee');

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    inviteBusinessMember(inviteEmail, inviteRole);
    setInviteEmail('');
  };

  const pendingInvitations = activeBusiness.invitations.filter((i) => i.status === 'Pending');

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Users}
        title="Team Members & Access Control"
        subtitle="Invite employees and accountants, assign roles, and restrict access strictly to authorized company records"
      />

      <Card className="border-emerald-500/25 bg-emerald-500/[0.04] p-4">
        <div className="flex items-start gap-2.5 text-xs">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <p className="text-slate-700 dark:text-slate-200">
            <strong>Strict Multi-Company &amp; Personal Isolation:</strong> Members invited to{' '}
            <strong>{activeBusiness.name}</strong> can only access this company&apos;s authorized
            records according to their assigned role (Owner, Admin, Accountant, Employee). They can
            never view your Personal Finance workspace or other companies you own.
          </p>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          Invite Employee or Accountant to {activeBusiness.name}
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Assign the least-privileged role needed for their responsibilities.
        </p>

        <form onSubmit={handleInvite} className="mt-4 flex flex-wrap items-center gap-3">
          <Input
            type="email"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="accountant@company.com"
            className="min-w-[220px] flex-1"
          />
          <select
            aria-label="Select invitation role"
            value={inviteRole}
            onChange={(e) =>
              setInviteRole(e.target.value as 'Admin' | 'Accountant' | 'Employee')
            }
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
          >
            <option value="Employee">Employee (Scoped Read-Only)</option>
            <option value="Accountant">Accountant (Ledger, Invoices & Reports)</option>
            <option value="Admin">Admin (Full Ops & Team Invites)</option>
          </select>
          <Button type="submit">
            <Plus className="h-4 w-4" />
            Send Invitation
          </Button>
        </form>
      </Card>

      {pendingInvitations.length > 0 && (
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
            Pending Invitations ({pendingInvitations.length})
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-violet-400/15">
            {pendingInvitations.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {inv.email}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Role: {inv.role} · Sent {inv.sentAt} · Expires {inv.expiresAt}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => acceptBusinessInvitation(inv.id)}
                  >
                    Accept Invite
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => revokeBusinessInvitation(inv.id)}
                  >
                    Revoke
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
          Active Workspace Members ({activeBusiness.team.length})
        </h2>
        <div className="divide-y divide-slate-100 dark:divide-violet-400/15">
          {activeBusiness.team.map((member) => (
            <div
              key={member.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {member.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {member.email} · Last active {member.lastActive}
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                {member.role === 'Owner' ? (
                  <span className="rounded-md bg-violet-500/15 px-2.5 py-1 text-xs font-semibold text-violet-700 dark:text-violet-300">
                    Owner
                  </span>
                ) : (
                  <>
                    <select
                      aria-label={`Change role for ${member.name}`}
                      value={member.role}
                      onChange={(e) =>
                        changeBusinessMemberRole(
                          member.id,
                          e.target.value as 'Admin' | 'Accountant' | 'Employee'
                        )
                      }
                      className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-violet-200"
                    >
                      <option value="Admin">Admin</option>
                      <option value="Accountant">Accountant</option>
                      <option value="Employee">Employee</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`Remove ${member.name}`}
                      onClick={() => removeBusinessMember(member.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  {member.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

/* Roles & Permissions (/business/roles) */
export function RolesPermissionsPage() {
  const roles = [
    {
      role: 'Owner',
      permissions:
        'Full business workspace control, edit/archive company profile, manage Admins/Accountants/Employees, accounts, transfers, invoices, and financial reports.',
    },
    {
      role: 'Admin',
      permissions:
        'Manage company profile, invite Accountants & Employees, approve vendor bills, issue/edit invoices, adjust budgets, and manage accounts (cannot archive business or alter Owner).',
    },
    {
      role: 'Accountant',
      permissions:
        'Record transactions, transfers, create/edit invoices, record customer & vendor payments, manage customers/vendors/products, and inspect P&L, Cash Flow, and Tax/GST reports.',
    },
    {
      role: 'Employee',
      permissions:
        'Scoped read-only access to assigned Business Workspace dashboards and reports. Strictly blocked from modifying ledgers, managing team access, or viewing Personal Finance data.',
    },
  ];

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={KeyRound}
        title="Roles & Permissions"
        subtitle="Backend-enforced RBAC matrix guaranteeing strict multi-company and Personal Finance isolation"
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {roles.map((item) => (
          <Card key={item.role} className="p-5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-violet-600 dark:text-cyan-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {item.role}
              </h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {item.permissions}
            </p>
          </Card>
        ))}
      </div>
    </div>
  );
}
