import React, { useMemo, useState } from 'react';
import { BarChart3, FileBarChart2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { AnalyticsChartsGrid } from '../../components/reports/AnalyticsChartsGrid';
import { ReportFilterBar } from '../../components/reports/ReportFilterBar';
import { ReportPreviewPanel } from '../../components/reports/ReportPreviewPanel';
import { Card } from '../../components/ui/card';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import {
  buildPersonalAnalyticsData,
  buildPersonalReportDocument,
  downloadReportCsv,
  downloadReportExcel,
  downloadReportPdf,
  PERSONAL_REPORT_CATALOG,
  type PersonalReportType,
  type ReportDatePreset,
} from '../../utils/financialReportBuilder';

interface PersonalReportsSuitePageProps {
  defaultTab?: 'reports' | 'analytics';
}

function getDefaultCustomDates(): { from: string; to: string } {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` };
}

export function PersonalReportsSuitePage({
  defaultTab = 'reports',
}: PersonalReportsSuitePageProps) {
  const { accounts, transactions, goals, assetsLiabilities, user, theme } = useFinanceStore();

  const [activeTab, setActiveTab] = useState<'reports' | 'analytics'>(defaultTab);
  const [selectedReport, setSelectedReport] = useState<PersonalReportType>('monthly_income');
  const [preset, setPreset] = useState<ReportDatePreset>('this_year');
  const defaults = useMemo(() => getDefaultCustomDates(), []);
  const [customFrom, setCustomFrom] = useState(defaults.from);
  const [customTo, setCustomTo] = useState(defaults.to);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'xlsx' | 'csv' | null>(null);

  const personalSnapshot = useMemo(
    () => ({
      workspaceName: `${user.name} · Personal Finance`,
      currency: 'INR',
      accounts,
      transactions,
      goals,
      assetsLiabilities,
    }),
    [accounts, assetsLiabilities, goals, transactions, user.name]
  );

  const filterState = useMemo(
    () => ({
      preset,
      from: preset === 'custom' ? customFrom : undefined,
      to: preset === 'custom' ? customTo : undefined,
    }),
    [customFrom, customTo, preset]
  );

  const reportDocument = useMemo(
    () => buildPersonalReportDocument(personalSnapshot, selectedReport, filterState),
    [filterState, personalSnapshot, selectedReport]
  );

  const analyticsData = useMemo(
    () => buildPersonalAnalyticsData(personalSnapshot, filterState),
    [filterState, personalSnapshot]
  );

  const handleDownloadPdf = () => {
    setExportingFormat('pdf');
    try {
      const filename = downloadReportPdf(reportDocument);
      toast.success(`Downloaded FinTrack PDF: ${filename}`);
    } catch {
      toast.error('Unable to generate PDF report. Please try again.');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleDownloadExcel = async () => {
    setExportingFormat('xlsx');
    try {
      const filename = await downloadReportExcel(reportDocument);
      toast.success(`Exported FinTrack Excel workbook: ${filename}`);
    } catch {
      toast.error('Excel export failed. Downloading CSV fallback instead.');
      downloadReportCsv(reportDocument);
    } finally {
      setExportingFormat(null);
    }
  };

  const handleDownloadCsv = () => {
    setExportingFormat('csv');
    try {
      const filename = downloadReportCsv(reportDocument);
      toast.success(`Exported CSV report: ${filename}`);
    } catch {
      toast.error('Unable to export CSV report.');
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Environment Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            Personal Analytics &amp; Financial Reports
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
            8 reconciled personal statements and visual analytics — strictly isolated from business revenue
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200/80 bg-white p-1 dark:border-white/10 dark:bg-[#0E1330]">
          <button
            type="button"
            onClick={() => setActiveTab('reports')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              activeTab === 'reports'
                ? 'bg-violet-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]'
            }`}
          >
            <FileBarChart2 className="h-3.5 w-3.5" />
            Financial Reports (8)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('analytics')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              activeTab === 'analytics'
                ? 'bg-violet-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Analytics Dashboard
          </button>
        </div>
      </div>

      {/* Isolation Guarantee Banner */}
      <Card className="border-emerald-500/25 bg-emerald-500/[0.04] px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>
            <strong>Personal Workspace Reporting Boundary:</strong> Every figure below is computed
            exclusively from your authorized Personal Finance ledger. Business company revenue,
            client invoices, and internal transfers are strictly excluded.
          </span>
        </div>
      </Card>

      {/* Date Range Filters + Export Controls */}
      <ReportFilterBar
        preset={preset}
        customFrom={customFrom}
        customTo={customTo}
        onPresetChange={setPreset}
        onCustomFromChange={setCustomFrom}
        onCustomToChange={setCustomTo}
        onDownloadPdf={handleDownloadPdf}
        onDownloadExcel={handleDownloadExcel}
        onDownloadCsv={handleDownloadCsv}
        exportingFormat={exportingFormat}
        currency={reportDocument.currency}
        periodLabel={reportDocument.periodLabel}
        showExportActions={activeTab === 'reports'}
      />

      {activeTab === 'reports' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* 8 Personal Reports Selector */}
          <Card className="h-fit p-3 lg:col-span-3">
            <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Personal Reports (8)
            </p>
            <div className="space-y-1">
              {PERSONAL_REPORT_CATALOG.map((item) => {
                const active = selectedReport === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedReport(item.id)}
                    className={`w-full rounded-xl px-3 py-2.5 text-left transition cursor-pointer ${
                      active
                        ? 'bg-violet-600 text-white shadow-sm'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <p className="text-xs font-semibold">{item.shortLabel}</p>
                    <p
                      className={`mt-0.5 text-[11px] leading-snug ${
                        active ? 'text-violet-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Live Reconciled Personal Report Document */}
          <div className="lg:col-span-9">
            <ReportPreviewPanel document={reportDocument} />
          </div>
        </div>
      ) : (
        <AnalyticsChartsGrid data={analyticsData} theme={theme} />
      )}
    </div>
  );
}
