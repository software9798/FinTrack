import React, { useState } from 'react';
import {
  AlertTriangle,
  KeyRound,
  Lightbulb,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import { AiChatWorkspace } from '../components/ai/AiChatWorkspace';
import { AnomalyDetectionWorkspace } from '../components/ai/AnomalyDetectionWorkspace';
import { CashFlowForecastWorkspace } from '../components/ai/CashFlowForecastWorkspace';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { useFinanceStore } from '../hooks/useFinanceStore';
import { BusinessPageHeader } from './business/BusinessPageHeader';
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

/* Business AI Assistant (/business/ai-assistant) — Modules 2 & 6 */
export function BusinessAiChatPage() {
  const { activeBusiness } = useFinanceStore();

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Sparkles}
        title="AI Business Finance Assistant"
        subtitle={`Gemini CFO advisor & AI financial report generator scoped exclusively to ${activeBusiness.name}`}
      />
      <AiChatWorkspace scope="business" />
    </div>
  );
}

/* Business Cash Flow Forecast (/business/cash-flow-forecast) — Module 4 */
export function BusinessForecastPage() {
  const { activeBusiness } = useFinanceStore();

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={TrendingUp}
        title="Business Cash Flow Forecast"
        subtitle={`Statistical revenue, operating burn, and liquidity forecast with uncertainty bands for ${activeBusiness.name}`}
      />
      <CashFlowForecastWorkspace scope="business" />
    </div>
  );
}

/* Business Anomaly Detection (/business/anomaly-detection) — Modules 3 & 5 */
export function BusinessAnomalyPage() {
  const { activeBusiness } = useFinanceStore();

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={AlertTriangle}
        title="Business Anomaly Detection"
        subtitle={`Isolation Forest outlier detection, duplicate expense screening, and review alerts for ${activeBusiness.name}`}
      />
      <AnomalyDetectionWorkspace scope="business" />
    </div>
  );
}

/* Business Insights (/business/insights) — Module 3 Smart Insights + Health Scorecard */
export function BusinessInsightsPage() {
  const { activeBusiness, businessHealth, businessKpis, navigate } = useFinanceStore();

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Lightbulb}
        title="Business Smart Insights"
        subtitle={`Executive health scorecard, cash runway, and AI anomaly/trend insights for ${activeBusiness.name}`}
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

      <Card className="flex flex-wrap items-center justify-between gap-3 border-violet-300/60 bg-violet-500/[0.06] p-4 dark:border-violet-400/25">
        <div className="text-xs text-slate-700 dark:text-slate-200">
          <p className="font-semibold text-slate-900 dark:text-white">
            Need a Board-Ready AI Performance Narrative or P&amp;L Explanation?
          </p>
          <p className="mt-0.5 text-slate-600 dark:text-slate-300">
            Open the Business AI Assistant to ask CFO questions or generate verified AI financial
            reports for {activeBusiness.name}.
          </p>
        </div>
        <Button type="button" size="sm" onClick={() => navigate('/business/ai-assistant')}>
          <Sparkles className="h-3.5 w-3.5" />
          Open Business AI &amp; Reports
        </Button>
      </Card>

      <AnomalyDetectionWorkspace scope="business" />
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
  const [inviting, setInviting] = useState(false);
  const [pendingInviteId, setPendingInviteId] = useState<string | null>(null);
  const [pendingMemberId, setPendingMemberId] = useState<string | null>(null);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || inviting) return;
    setInviting(true);
    try {
      const ok = await inviteBusinessMember(inviteEmail, inviteRole);
      if (ok) {
        setInviteEmail('');
      }
    } finally {
      setInviting(false);
    }
  };

  const handleInvitationAction = async (
    inviteId: string,
    action: (id: string) => Promise<boolean> | boolean | void
  ) => {
    if (pendingInviteId) return;
    setPendingInviteId(inviteId);
    try {
      await action(inviteId);
    } finally {
      setPendingInviteId(null);
    }
  };

  const handleMemberRoleChange = async (
    memberId: string,
    nextRole: 'Admin' | 'Accountant' | 'Employee'
  ) => {
    if (pendingMemberId) return;
    setPendingMemberId(memberId);
    try {
      await changeBusinessMemberRole(memberId, nextRole);
    } finally {
      setPendingMemberId(null);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (pendingMemberId) return;
    setPendingMemberId(memberId);
    try {
      await removeBusinessMember(memberId);
    } finally {
      setPendingMemberId(null);
    }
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
          <Button type="submit" disabled={inviting}>
            <Plus className="h-4 w-4" />
            {inviting ? 'Sending...' : 'Send Invitation'}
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
                    disabled={pendingInviteId === inv.id}
                    onClick={() => void handleInvitationAction(inv.id, acceptBusinessInvitation)}
                  >
                    Accept Invite
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pendingInviteId === inv.id}
                    onClick={() => void handleInvitationAction(inv.id, revokeBusinessInvitation)}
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
                      disabled={pendingMemberId === member.id}
                      onChange={(e) =>
                        void handleMemberRoleChange(
                          member.id,
                          e.target.value as 'Admin' | 'Accountant' | 'Employee'
                        )
                      }
                      className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-violet-200 disabled:opacity-60"
                    >
                      <option value="Admin">Admin</option>
                      <option value="Accountant">Accountant</option>
                      <option value="Employee">Employee</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`Remove ${member.name}`}
                      disabled={pendingMemberId === member.id}
                      onClick={() => void handleRemoveMember(member.id)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 disabled:opacity-40 cursor-pointer"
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
