import React from 'react';
import { Toaster } from 'sonner';
import { AppShell } from './components/layout/AppShell';
import { FinanceStoreProvider, useFinanceStore } from './hooks/useFinanceStore';
import { AccountsPage } from './pages/AccountsPage';
import { AiAssistantPage } from './pages/AiAssistantPage';
import { AssetsLiabilitiesPage } from './pages/AssetsLiabilitiesPage';
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from './pages/AuthPages';
import { BillsPage } from './pages/BillsPage';
import { BudgetsPage } from './pages/BudgetsPage';
import {
  ContactsDirectoryPage,
  InvoicesPage,
} from './pages/BusinessPages';
import { PersonalReportsSuitePage } from './pages/reports/PersonalReportsSuitePage';
import { BusinessDashboardPage } from './pages/BusinessDashboardPage';
import {
  BusinessAccountsPage,
  BusinessAiChatPage,
  BusinessAnomalyPage,
  BusinessBillsPage,
  BusinessBudgetsPage,
  BusinessCashFlowPage,
  BusinessContactsPage,
  BusinessForecastPage,
  BusinessInsightsPage,
  BusinessInvoicesPage,
  BusinessProductsPage,
  BusinessProfitLossPage,
  BusinessReportsPage,
  BusinessRevenueAnalyticsPage,
  BusinessTaxGstPage,
  BusinessTransactionsPage,
  CompanySettingsPage,
  RolesPermissionsPage,
  TeamMembersPage,
} from './pages/BusinessSubPages';
import { BusinessDocumentsPage, PersonalDocumentsPage } from './pages/DocumentsPage';
import { GoalsPage } from './pages/GoalsPage';
import {
  AnomalyDetectionPage,
  CashFlowForecastPage,
  FinancialHealthPage,
  FinancialReportsPage,
} from './pages/InsightsPages';
import { PersonalDashboardPage } from './pages/PersonalDashboardPage';
import {
  HelpSupportPage,
  NotificationsPage,
  SecurityAuditPage,
  SettingsPage,
} from './pages/SystemPages';
import { TransactionsPage } from './pages/TransactionsPage';

function FinTrackRouter() {
  const { route, theme, isAuthenticated, authChecking } = useFinanceStore();

  const renderPage = () => {
    switch (route) {
      case '/dashboard':
      case '/personal':
        return <PersonalDashboardPage />;
      case '/business':
        return <BusinessDashboardPage />;
      case '/business/transactions':
        return <BusinessTransactionsPage />;
      case '/business/accounts':
        return <BusinessAccountsPage />;
      case '/business/contacts':
        return <BusinessContactsPage />;
      case '/business/products':
        return <BusinessProductsPage />;
      case '/business/invoices':
        return <BusinessInvoicesPage />;
      case '/business/bills':
        return <BusinessBillsPage />;
      case '/business/documents':
        return <BusinessDocumentsPage />;
      case '/business/budgets':
        return <BusinessBudgetsPage />;
      case '/business/profit-loss':
        return <BusinessProfitLossPage />;
      case '/business/reports':
        return <BusinessReportsPage />;
      case '/business/cash-flow':
        return <BusinessCashFlowPage />;
      case '/business/revenue-analytics':
        return <BusinessRevenueAnalyticsPage />;
      case '/business/tax-gst':
        return <BusinessTaxGstPage />;
      case '/business/ai-assistant':
        return <BusinessAiChatPage />;
      case '/business/cash-flow-forecast':
        return <BusinessForecastPage />;
      case '/business/anomaly-detection':
        return <BusinessAnomalyPage />;
      case '/business/insights':
        return <BusinessInsightsPage />;
      case '/business/company-settings':
        return <CompanySettingsPage />;
      case '/business/team':
        return <TeamMembersPage />;
      case '/business/roles':
        return <RolesPermissionsPage />;
      case '/transactions':
        return <TransactionsPage />;
      case '/accounts':
        return <AccountsPage />;
      case '/budgets':
        return <BudgetsPage />;
      case '/goals':
        return <GoalsPage />;
      case '/assets-liabilities':
        return <AssetsLiabilitiesPage />;
      case '/bills':
        return <BillsPage />;
      case '/documents':
        return <PersonalDocumentsPage />;
      case '/invoices':
        return <InvoicesPage />;
      case '/customers':
        return <ContactsDirectoryPage role="customer" />;
      case '/vendors':
        return <ContactsDirectoryPage role="vendor" />;
      case '/analytics':
        return <PersonalReportsSuitePage defaultTab="analytics" />;
      case '/ai-assistant':
        return <AiAssistantPage />;
      case '/cash-flow':
        return <CashFlowForecastPage />;
      case '/anomaly-detection':
        return <AnomalyDetectionPage />;
      case '/financial-health':
        return <FinancialHealthPage />;
      case '/reports':
        return <FinancialReportsPage />;
      case '/notifications':
        return <NotificationsPage />;
      case '/security':
        return <SecurityAuditPage />;
      case '/settings':
        return <SettingsPage />;
      case '/help':
        return <HelpSupportPage />;
      default:
        return <PersonalDashboardPage />;
    }
  };

  if (route === '/login') {
    return (
      <>
        <LoginPage />
        <Toaster position="bottom-right" theme={theme} richColors />
      </>
    );
  }

  if (route === '/register') {
    return (
      <>
        <RegisterPage />
        <Toaster position="bottom-right" theme={theme} richColors />
      </>
    );
  }

  if (route === '/forgot-password') {
    return (
      <>
        <ForgotPasswordPage />
        <Toaster position="bottom-right" theme={theme} richColors />
      </>
    );
  }

  if (route === '/reset-password') {
    return (
      <>
        <ResetPasswordPage />
        <Toaster position="bottom-right" theme={theme} richColors />
      </>
    );
  }

  if (route === '/verify-email') {
    return (
      <>
        <VerifyEmailPage />
        <Toaster position="bottom-right" theme={theme} richColors />
      </>
    );
  }

  if (authChecking) {
    return (
      <>
        <div className="fintrack-canvas flex min-h-screen items-center justify-center bg-slate-50 px-4 text-slate-800 dark:bg-[#070B1E] dark:text-slate-100">
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-8 py-7 shadow-xl dark:border-violet-400/20 dark:bg-[#0E1430]">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-violet-500 border-t-transparent" />
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              Verifying workspace session...
            </p>
          </div>
        </div>
        <Toaster position="bottom-right" theme={theme} richColors />
      </>
    );
  }

  // Protected route guard: require authentication before rendering Personal or Business workspaces
  if (!isAuthenticated) {
    return (
      <>
        <LoginPage />
        <Toaster position="bottom-right" theme={theme} richColors />
      </>
    );
  }

  return (
    <>
      <AppShell>{renderPage()}</AppShell>
      <Toaster position="bottom-right" theme={theme} richColors />
    </>
  );
}

export default function FinTrackApp() {
  return (
    <FinanceStoreProvider>
      <FinTrackRouter />
    </FinanceStoreProvider>
  );
}
