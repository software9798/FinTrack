import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  FileBarChart2,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  HeartPulse,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  Moon,
  Package,
  PiggyBank,
  Plus,
  Receipt,
  Scale,
  ScanLine,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  TrendingUp,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { AppRoute } from '../../types/finance';
import { formatINR } from '../../utils/financeCalculations';
import { FinTrackLogo, UserAvatarBadge } from '../brand/FinTrackLogo';
import { AddGoalDialog } from '../modals/AddGoalDialog';
import { AddTransactionDialog } from '../modals/AddTransactionDialog';
import {
  AddBusinessDialog,
  AddBusinessTransactionDialog,
  AddInvoiceDialog,
  RecordInvoicePaymentDialog,
} from '../modals/BusinessModals';

interface NavItem {
  label: string;
  route: AppRoute;
  icon: React.ComponentType<{ className?: string }>;
}

const PERSONAL_GENERAL_NAV: NavItem[] = [
  { label: 'Dashboard', route: '/dashboard', icon: LayoutDashboard },
  { label: 'Transactions', route: '/transactions', icon: ArrowLeftRight },
  { label: 'Accounts', route: '/accounts', icon: Landmark },
  { label: 'Budget & Savings', route: '/budgets', icon: PiggyBank },
  { label: 'Savings Goals', route: '/goals', icon: Target },
  { label: 'Assets & Liabilities', route: '/assets-liabilities', icon: Scale },
  { label: 'Bills & Payments', route: '/bills', icon: Receipt },
  { label: 'Receipts & Documents', route: '/documents', icon: ScanLine },
];

const PERSONAL_AI_NAV: NavItem[] = [
  { label: 'AI Finance Assistant', route: '/ai-assistant', icon: Sparkles },
  { label: 'Cash Flow Forecast', route: '/cash-flow', icon: TrendingUp },
  { label: 'Anomaly Detection', route: '/anomaly-detection', icon: AlertTriangle },
  { label: 'Financial Health', route: '/financial-health', icon: HeartPulse },
  { label: 'Financial Reports', route: '/reports', icon: FileBarChart2 },
];

const PERSONAL_SETTINGS_NAV: NavItem[] = [
  { label: 'Notifications', route: '/notifications', icon: Bell },
  { label: 'Security & Audit Logs', route: '/security', icon: ShieldCheck },
  { label: 'Settings', route: '/settings', icon: Settings },
  { label: 'Help & Support', route: '/help', icon: HelpCircle },
];

// Dedicated Business Sidebar sections (exact prompt spec)
const BUSINESS_MGMT_NAV: NavItem[] = [
  { label: 'Dashboard', route: '/business', icon: LayoutDashboard },
  { label: 'Transactions', route: '/business/transactions', icon: ArrowLeftRight },
  { label: 'Accounts', route: '/business/accounts', icon: Landmark },
  { label: 'Customers & Vendors', route: '/business/contacts', icon: Users },
  { label: 'Products & Services', route: '/business/products', icon: Package },
  { label: 'Invoices & Payments', route: '/business/invoices', icon: FileText },
  { label: 'Bills & Purchases', route: '/business/bills', icon: Receipt },
  { label: 'Receipts & Documents', route: '/business/documents', icon: ScanLine },
  { label: 'Budgets & Expenses', route: '/business/budgets', icon: Wallet },
  { label: 'Profit & Loss', route: '/business/profit-loss', icon: FileSpreadsheet },
];

const BUSINESS_ANALYTICS_NAV: NavItem[] = [
  { label: 'Business Reports', route: '/business/reports', icon: FileBarChart2 },
  { label: 'Cash Flow', route: '/business/cash-flow', icon: Activity },
  { label: 'Revenue Analytics', route: '/business/revenue-analytics', icon: BarChart3 },
  { label: 'Tax & GST Reports', route: '/business/tax-gst', icon: Scale },
];

const BUSINESS_AI_NAV: NavItem[] = [
  { label: 'Business AI Assistant', route: '/business/ai-assistant', icon: Sparkles },
  { label: 'Cash Flow Forecast', route: '/business/cash-flow-forecast', icon: TrendingUp },
  { label: 'Anomaly Detection', route: '/business/anomaly-detection', icon: AlertTriangle },
  { label: 'Business Insights', route: '/business/insights', icon: Lightbulb },
];

const BUSINESS_SETTINGS_NAV: NavItem[] = [
  { label: 'Notifications', route: '/notifications', icon: Bell },
  { label: 'Company Settings', route: '/business/company-settings', icon: Settings },
  { label: 'Team Members', route: '/business/team', icon: Users },
  { label: 'Roles & Permissions', route: '/business/roles', icon: KeyRound },
  { label: 'Security & Audit Logs', route: '/security', icon: ShieldCheck },
  { label: 'Help & Support', route: '/help', icon: HelpCircle },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    route,
    navigate,
    activeWorkspaceType,
    hasBusinessWorkspaces,
    businesses,
    activeBusiness,
    switchToPersonal,
    switchToBusiness,
    theme,
    toggleTheme,
    user,
    signOutDemo,
    notifications,
    unreadNotificationCount,
    markAllNotificationsRead,
    globalSearch,
    setGlobalSearch,
    transactions,
    bills,
    goals,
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
  } = useFinanceStore();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [companyPickerOpen, setCompanyPickerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsCompactViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const isBusiness = activeWorkspaceType === 'business';

  // Strictly isolated workspace search (never leaks personal items into business search or vice versa)
  const searchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return null;

    if (isBusiness) {
      const matchedBizTx = activeBusiness.transactions
        .filter(
          (t) =>
            t.description.toLowerCase().includes(q) ||
            t.counterparty.toLowerCase().includes(q) ||
            t.category.toLowerCase().includes(q)
        )
        .slice(0, 4);
      const matchedInvoices = activeBusiness.invoices
        .filter(
          (i) =>
            i.invoiceNumber.toLowerCase().includes(q) ||
            i.clientName.toLowerCase().includes(q)
        )
        .slice(0, 3);
      const matchedBizBills = activeBusiness.bills
        .filter(
          (b) =>
            b.title.toLowerCase().includes(q) ||
            b.vendorName.toLowerCase().includes(q)
        )
        .slice(0, 2);
      return {
        mode: 'business' as const,
        matchedBizTx,
        matchedInvoices,
        matchedBizBills,
      };
    }

    const matchedTx = transactions
      .filter((t) => t.workspace === 'personal')
      .filter(
        (t) =>
          t.description.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          t.merchant.toLowerCase().includes(q)
      )
      .slice(0, 4);
    const matchedBills = bills
      .filter((b) => b.title.toLowerCase().includes(q) || b.provider.toLowerCase().includes(q))
      .slice(0, 2);
    const matchedGoals = goals
      .filter((g) => g.title.toLowerCase().includes(q))
      .slice(0, 2);
    return {
      mode: 'personal' as const,
      matchedTx,
      matchedBills,
      matchedGoals,
    };
  }, [activeBusiness, bills, globalSearch, goals, isBusiness, transactions]);

  const handleNavClick = (target: AppRoute) => {
    navigate(target);
    setMobileMenuOpen(false);
  };

  const renderNavGroup = (title: string, items: NavItem[], showNotifCount = false) => (
    <div>
      <p className="mb-1 px-2.5 text-[10px] font-semibold tracking-wider text-slate-400 dark:text-slate-400/80">
        {title}
      </p>
      <ul className="space-y-0.5">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive =
            route === item.route ||
            (item.route === '/dashboard' && route === '/personal');
          const showCount =
            showNotifCount && item.route === '/notifications' && unreadNotificationCount > 0;
          return (
            <li key={item.route}>
              <button
                type="button"
                onClick={() => handleNavClick(item.route)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-[13px] font-medium transition-all cursor-pointer ${
                  isActive
                    ? 'bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 text-white shadow-[0_4px_18px_rgba(124,58,237,0.4)]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.06] dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {showCount && (
                  <span className="font-mono text-xs font-semibold text-rose-500 dark:text-rose-400 tabular-nums">
                    {unreadNotificationCount}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-white dark:bg-[#0A0E24] text-slate-800 dark:text-slate-200">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <button
          type="button"
          onClick={() => handleNavClick(isBusiness ? '/business' : '/dashboard')}
          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-xl cursor-pointer"
          aria-label="FinTrack Home"
        >
          <FinTrackLogo />
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden dark:text-slate-400 dark:hover:bg-white/10 cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Workspace Switcher: Personal Finance + Active/Multi Businesses + Add Business */}
      <div className="px-3 pb-3 space-y-1.5 border-b border-slate-200/70 dark:border-violet-500/15">
        <p className="px-1 text-[10px] font-semibold tracking-wider text-slate-400 dark:text-slate-400/80 uppercase">
          Workspace Switcher
        </p>

        {/* Personal Finance Tile */}
        <button
          type="button"
          onClick={() => {
            switchToPersonal();
            setCompanyPickerOpen(false);
            setMobileMenuOpen(false);
          }}
          aria-pressed={!isBusiness}
          className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-all cursor-pointer ${
            !isBusiness
              ? 'bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 text-white shadow-[0_6px_20px_rgba(124,58,237,0.4)]'
              : 'border border-slate-200/80 bg-slate-50 text-slate-800 hover:border-violet-400/50 dark:border-violet-400/20 dark:bg-[#111738] dark:text-slate-200 dark:hover:border-violet-400/45'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                !isBusiness
                  ? 'bg-white/20 text-white'
                  : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
              }`}
            >
              <User className="h-4 w-4" />
            </span>
            <span className="flex flex-col leading-tight min-w-0">
              <span className="truncate text-xs font-semibold">Personal Finance</span>
              <span
                className={`truncate text-[10px] ${
                  !isBusiness ? 'text-violet-100/85' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                My Personal Life
              </span>
            </span>
          </span>
          {!isBusiness && <Check className="h-3.5 w-3.5 shrink-0 text-white" />}
        </button>

        {/* Active Business Workspace Tile + Multi-Business Selector */}
        <div className="relative">
          <div className="flex items-stretch gap-1">
            <button
              type="button"
              onClick={() => {
                if (!hasBusinessWorkspaces) {
                  setAddBusinessOpen(true);
                  setMobileMenuOpen(false);
                } else if (!isBusiness) {
                  switchToBusiness(activeBusiness.id);
                  setMobileMenuOpen(false);
                } else {
                  setCompanyPickerOpen((v) => !v);
                }
              }}
              aria-pressed={isBusiness}
              className={`flex flex-1 min-w-0 items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-all cursor-pointer ${
                isBusiness
                  ? 'bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 text-white shadow-[0_6px_20px_rgba(124,58,237,0.4)]'
                  : 'border border-slate-200/80 bg-slate-50 text-slate-800 hover:border-violet-400/50 dark:border-violet-400/20 dark:bg-[#111738] dark:text-slate-200 dark:hover:border-violet-400/45'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    isBusiness
                      ? 'bg-white/20 text-white'
                      : 'bg-sky-500/15 text-sky-600 dark:text-cyan-400'
                  }`}
                >
                  <Building2 className="h-4 w-4" />
                </span>
                <span className="flex flex-col leading-tight min-w-0">
                  <span className="truncate text-xs font-semibold">
                    {hasBusinessWorkspaces ? activeBusiness.name : 'Create Business'}
                  </span>
                  <span
                    className={`truncate text-[10px] ${
                      isBusiness ? 'text-violet-100/85' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {hasBusinessWorkspaces ? 'Business Workspace' : 'No company yet'}
                  </span>
                </span>
              </span>
              <ChevronRight
                className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                  companyPickerOpen ? 'rotate-90' : ''
                } ${isBusiness ? 'text-white/90' : 'text-slate-400'}`}
              />
            </button>

            {businesses.length > 1 && (
              <button
                type="button"
                aria-label="Switch business company"
                aria-expanded={companyPickerOpen}
                onClick={() => setCompanyPickerOpen((v) => !v)}
                className="flex w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50 text-slate-500 hover:bg-slate-100 dark:border-violet-400/20 dark:bg-[#111738] dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
              >
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${
                    companyPickerOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            )}
          </div>

          {companyPickerOpen && (
            <div className="mt-1.5 space-y-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-violet-400/30 dark:bg-[#101533]">
              <p className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Your Companies ({businesses.length})
              </p>
              {businesses.map((biz) => {
                const selected = isBusiness && biz.id === activeBusiness.id;
                return (
                  <button
                    key={biz.id}
                    type="button"
                    onClick={() => {
                      switchToBusiness(biz.id);
                      setCompanyPickerOpen(false);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                      selected
                        ? 'bg-violet-600/15 text-violet-700 dark:bg-violet-500/25 dark:text-white'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className="truncate">{biz.name}</span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-violet-500 dark:text-cyan-400" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* + Add Business Trigger */}
        <button
          type="button"
          onClick={() => {
            setAddBusinessOpen(true);
            setMobileMenuOpen(false);
          }}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-violet-300/80 bg-violet-50/50 px-2.5 py-1.5 text-xs font-semibold text-violet-700 transition-colors hover:border-violet-500 hover:bg-violet-100/70 dark:border-violet-400/35 dark:bg-violet-500/[0.08] dark:text-violet-200 dark:hover:border-violet-400/60 dark:hover:bg-violet-500/20 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Business
        </button>
      </div>

      {/* Scrollable Navigation Groups */}
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-2.5 space-y-3.5">
        {isBusiness ? (
          <>
            {renderNavGroup('BUSINESS MANAGEMENT', BUSINESS_MGMT_NAV)}
            {renderNavGroup('ANALYTICS & REPORTS', BUSINESS_ANALYTICS_NAV)}
            {renderNavGroup('AI & INSIGHTS', BUSINESS_AI_NAV)}
            <div>
              {renderNavGroup('SETTINGS', BUSINESS_SETTINGS_NAV)}
              <button
                type="button"
                onClick={signOutDemo}
                className="mt-0.5 flex w-full items-center gap-2.5 rounded-xl px-3 py-1.5 text-[13px] font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10 cursor-pointer"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>Logout</span>
              </button>
            </div>
          </>
        ) : (
          <>
            {renderNavGroup('GENERAL', PERSONAL_GENERAL_NAV)}
            {renderNavGroup('AI & INSIGHTS', PERSONAL_AI_NAV)}
            <div>
              {renderNavGroup('SETTINGS', PERSONAL_SETTINGS_NAV, true)}
              <button
                type="button"
                onClick={signOutDemo}
                className="mt-0.5 flex w-full items-center gap-2.5 rounded-xl px-3 py-1.5 text-[13px] font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10 cursor-pointer"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>Logout</span>
              </button>
            </div>
          </>
        )}
      </nav>
    </div>
  );

  return (
    <div className="fintrack-canvas flex min-h-screen w-full text-slate-900 dark:text-slate-100">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col border-r border-slate-200 dark:border-violet-500/18">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close overlay"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs"
          />
          <aside className="relative z-10 flex w-72 max-w-[82vw] flex-col border-r border-slate-200 dark:border-violet-500/20 shadow-2xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        {/* Top Navigation Header */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-xl dark:border-violet-500/18 dark:bg-[#090D22]/85 sm:px-6">
          {/* Left: Mobile Menu + Active Workspace Label + Search */}
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100 lg:hidden dark:border-violet-400/25 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="hidden xl:flex items-center gap-2 shrink-0 text-sm">
              <span className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                {isBusiness ? activeBusiness.name : 'Personal Finance'}
              </span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span
                className={`text-xs font-medium whitespace-nowrap ${
                  isBusiness
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-violet-200/75'
                }`}
              >
                {isBusiness ? 'Business Workspace' : 'Personal Workspace'}
              </span>
            </div>

            {/* Scoped Search Bar */}
            <div className="relative w-full max-w-md">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                aria-label={
                  isBusiness
                    ? `Search ${activeBusiness.name} invoices, transactions, bills`
                    : 'Search transactions and financial information'
                }
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                placeholder={
                  isCompactViewport
                    ? 'Search...'
                    : isBusiness
                      ? 'Search invoices, transactions, bills, reports...'
                      : 'Search transactions, bills, goals...'
                }
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/30 dark:border-violet-400/22 dark:bg-[#111738] dark:text-slate-100 dark:placeholder:text-slate-400"
              />

              {searchFocused && searchResults && (
                <div className="absolute left-0 right-0 top-12 z-40 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl dark:border-violet-400/30 dark:bg-[#101533]">
                  {searchResults.mode === 'business' ? (
                    searchResults.matchedBizTx.length === 0 &&
                    searchResults.matchedInvoices.length === 0 &&
                    searchResults.matchedBizBills.length === 0 ? (
                      <p className="py-2 text-center text-xs text-slate-500 dark:text-slate-400">
                        No matching records in {activeBusiness.name}.
                      </p>
                    ) : (
                      <div className="space-y-2.5 text-xs">
                        {searchResults.matchedInvoices.length > 0 && (
                          <div>
                            <p className="mb-1 font-semibold text-slate-400">Invoices</p>
                            {searchResults.matchedInvoices.map((inv) => (
                              <button
                                key={inv.id}
                                type="button"
                                onMouseDown={() => navigate('/business/invoices')}
                                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
                              >
                                <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                                  {inv.invoiceNumber} · {inv.clientName}
                                </span>
                                <span className="font-mono font-semibold text-violet-600 dark:text-cyan-400 tabular-nums">
                                  {formatINR(inv.amount)}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchResults.matchedBizTx.length > 0 && (
                          <div>
                            <p className="mb-1 font-semibold text-slate-400">Business Transactions</p>
                            {searchResults.matchedBizTx.map((tx) => (
                              <button
                                key={tx.id}
                                type="button"
                                onMouseDown={() => navigate('/business/transactions')}
                                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
                              >
                                <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                                  {tx.description}
                                </span>
                                <span
                                  className={`font-mono font-semibold tabular-nums ${
                                    tx.type === 'transfer' || tx.isInternalTransfer
                                      ? 'text-cyan-600 dark:text-cyan-400'
                                      : tx.type === 'income'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  {tx.type === 'transfer' || tx.isInternalTransfer
                                    ? formatINR(tx.amount)
                                    : formatINR(tx.type === 'income' ? tx.amount : -tx.amount, {
                                        showSign: true,
                                      })}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchResults.matchedBizBills.length > 0 && (
                          <div>
                            <p className="mb-1 font-semibold text-slate-400">Business Bills</p>
                            {searchResults.matchedBizBills.map((b) => (
                              <button
                                key={b.id}
                                type="button"
                                onMouseDown={() => navigate('/business/bills')}
                                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
                              >
                                <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                                  {b.title}
                                </span>
                                <span className="font-mono text-slate-500 dark:text-slate-300 tabular-nums">
                                  {formatINR(b.amount)}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  ) : searchResults.matchedTx.length === 0 &&
                    searchResults.matchedBills.length === 0 &&
                    searchResults.matchedGoals.length === 0 ? (
                    <p className="py-2 text-center text-xs text-slate-500 dark:text-slate-400">
                      No matching transactions, bills, or goals found.
                    </p>
                  ) : (
                    <div className="space-y-2.5 text-xs">
                      {searchResults.matchedTx.length > 0 && (
                        <div>
                          <p className="mb-1 font-semibold text-slate-400">Transactions</p>
                          {searchResults.matchedTx.map((tx) => (
                            <button
                              key={tx.id}
                              type="button"
                              onMouseDown={() => navigate('/transactions')}
                              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
                            >
                              <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                                {tx.description} · <span className="text-slate-400">{tx.category}</span>
                              </span>
                              <span
                                className={`font-mono font-semibold tabular-nums ${
                                  tx.type === 'income'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {formatINR(tx.type === 'income' ? tx.amount : -tx.amount, {
                                  showSign: true,
                                })}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.matchedBills.length > 0 && (
                        <div>
                          <p className="mb-1 font-semibold text-slate-400">Bills</p>
                          {searchResults.matchedBills.map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              onMouseDown={() => navigate('/bills')}
                              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
                            >
                              <span className="font-medium text-slate-800 dark:text-slate-100">
                                {b.title}
                              </span>
                              <span className="font-mono text-slate-500 dark:text-slate-300 tabular-nums">
                                {formatINR(b.amount)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      {searchResults.matchedGoals.length > 0 && (
                        <div>
                          <p className="mb-1 font-semibold text-slate-400">Savings Goals</p>
                          {searchResults.matchedGoals.map((g) => (
                            <button
                              key={g.id}
                              type="button"
                              onMouseDown={() => navigate('/goals')}
                              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
                            >
                              <span className="font-medium text-slate-800 dark:text-slate-100">
                                {g.title}
                              </span>
                              <span className="font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                                {formatINR(g.currentAmount)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Controls: Notifications, Theme Toggle, Profile */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                aria-label="Open notifications"
                aria-expanded={notifOpen}
                className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:border-violet-400/22 dark:bg-[#111738] dark:text-slate-200 dark:hover:border-violet-400/45 cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[10px] font-bold text-white">
                    {unreadNotificationCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-12 z-40 w-80 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-violet-400/30 dark:bg-[#101533]">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      Notifications
                    </span>
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-xs font-medium text-violet-600 hover:underline dark:text-violet-300 cursor-pointer"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="space-y-2">
                    {notifications.map((item) => (
                      <div
                        key={item.id}
                        className={`rounded-xl border p-2.5 text-xs ${
                          item.read
                            ? 'border-slate-100 bg-slate-50/70 dark:border-white/5 dark:bg-white/[0.02]'
                            : 'border-violet-200 bg-violet-50/70 dark:border-violet-400/25 dark:bg-violet-500/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-white">
                          <span className="truncate">{item.title}</span>
                          <span className="shrink-0 font-normal text-slate-400">
                            {item.timestamp}
                          </span>
                        </div>
                        <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                          {item.message}
                        </p>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen(false);
                      navigate('/notifications');
                    }}
                    className="mt-3 w-full rounded-lg py-1.5 text-center text-xs font-medium text-violet-600 hover:bg-violet-50 dark:text-violet-300 dark:hover:bg-white/5 cursor-pointer"
                  >
                    View all notifications
                  </button>
                </div>
              )}
            </div>

            {/* Light / Dark Mode Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:border-violet-400/22 dark:bg-[#111738] dark:text-slate-200 dark:hover:border-violet-400/45 cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-300" />
              ) : (
                <Moon className="h-4 w-4 text-violet-600" />
              )}
            </button>

            {/* User Profile */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                aria-label="Open user profile menu"
                aria-expanded={profileOpen}
                className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left transition-colors hover:bg-slate-50 dark:border-violet-400/22 dark:bg-[#111738] dark:hover:border-violet-400/45 cursor-pointer"
              >
                <UserAvatarBadge initials={user.initials} avatarUrl={user.avatarUrl} className="h-8 w-8" />
                <div className="hidden sm:flex flex-col leading-tight">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                    {user.name}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-violet-200/75 whitespace-nowrap">
                    {isBusiness ? 'Business Owner' : user.plan}
                  </span>
                </div>
                <ChevronDown className="hidden sm:block h-3.5 w-3.5 text-slate-400" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 top-12 z-40 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-violet-400/30 dark:bg-[#101533]">
                  <div className="border-b border-slate-100 px-3 py-2 dark:border-white/10">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      {user.name}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {user.email}
                    </p>
                  </div>
                  <div className="mt-1 space-y-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        navigate(isBusiness ? '/business/company-settings' : '/settings');
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06] cursor-pointer"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      {isBusiness ? 'Company Settings' : 'Workspace Settings'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        if (isBusiness) {
                          switchToPersonal();
                        } else if (hasBusinessWorkspaces) {
                          switchToBusiness(activeBusiness.id);
                        } else {
                          setAddBusinessOpen(true);
                        }
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06] cursor-pointer"
                    >
                      <Building2 className="h-3.5 w-3.5" />
                      {isBusiness
                        ? 'Switch to Personal Finance'
                        : hasBusinessWorkspaces
                          ? `Switch to ${activeBusiness.name}`
                          : 'Create Business Workspace'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        signOutDemo();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Mobile Workspace Strip */}
        <div className="flex items-center justify-between border-b border-slate-200/70 bg-slate-50/70 px-4 py-2 text-xs xl:hidden dark:border-violet-500/15 dark:bg-[#0B1028]/70">
          <span className="font-semibold text-slate-800 dark:text-white truncate">
            {isBusiness
              ? `${hasBusinessWorkspaces ? activeBusiness.name : 'No Business Workspace'} · Business`
              : 'Personal Finance'}
          </span>
          <span className="shrink-0 text-slate-500 dark:text-violet-200/75">
            {isBusiness
              ? `Business · ${activeBusiness.currency || 'INR'}`
              : 'Personal · INR (₹)'}
          </span>
        </div>

        {/* Main Viewport */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>

      {/* Shared Modals (Personal + Business) */}
      <AddTransactionDialog open={isAddTxOpen} onOpenChange={setAddTxOpen} />
      <AddGoalDialog open={isAddGoalOpen} onOpenChange={setAddGoalOpen} />
      <AddBusinessDialog open={isAddBusinessOpen} onOpenChange={setAddBusinessOpen} />
      <AddBusinessTransactionDialog
        open={isAddBusinessTxOpen}
        onOpenChange={setAddBusinessTxOpen}
      />
      <AddInvoiceDialog open={isAddInvoiceOpen} onOpenChange={setAddInvoiceOpen} />
      <RecordInvoicePaymentDialog />
    </div>
  );
}
