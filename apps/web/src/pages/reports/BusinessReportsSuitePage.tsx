import React, { useMemo, useState } from 'react';
import { BarChart3, FileBarChart2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { AnalyticsChartsGrid } from '../../components/reports/AnalyticsChartsGrid';
import { ReportFilterBar } from '../../components/reports/ReportFilterBar';
import { ReportPreviewPanel } from '../../components/reports/ReportPreviewPanel';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { BusinessProfitLossAdjustments } from '../../types/business';
import {
  buildBusinessAnalyticsData,
  buildBusinessReportDocument,
  BUSINESS_REPORT_CATALOG,
  downloadReportCsv,
  downloadReportExcel,
  downloadReportPdf,
  type BusinessReportType,
  type ReportDatePreset,
} from '../../utils/financialReportBuilder';
import { BusinessPageHeader } from '../business/BusinessPageHeader';

interface BusinessReportsSuitePageProps {
  defaultTab?: 'reports' | 'analytics';
  initialReport?: BusinessReportType;
}

function getDefaultCustomDates(): { from: string; to: string } {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` };
}

export function BusinessReportsSuitePage({
  defaultTab = 'reports',
  initialReport = 'profit_loss',
}: BusinessReportsSuitePageProps) {
  const { activeBusiness, theme } = useFinanceStore();

  const [activeTab, setActiveTab] = useState<'reports' | 'analytics'>(defaultTab);
  const [selectedReport, setSelectedReport] = useState<BusinessReportType>(initialReport);
  const [preset, setPreset] = useState<ReportDatePreset>('this_year');
  const defaults = useMemo(() => getDefaultCustomDates(), []);
  const [customFrom, setCustomFrom] = useState(defaults.from);
  const [customTo, setCustomTo] = useState(defaults.to);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'xlsx' | 'csv' | null>(null);

  const [pnlAdjustments, setPnlAdjustments] = useState<BusinessProfitLossAdjustments>({
    depreciation: 0,
    taxProvision: 0,
    otherIncome: 0,
    otherExpense: 0,
  });

  const filterState = useMemo(
    () => ({
      preset,
      from: preset === 'custom' ? customFrom : undefined,
      to: preset === 'custom' ? customTo : undefined,
    }),
    [customFrom, customTo, preset]
  );

  const reportDocument = useMemo(
    () =>
      buildBusinessReportDocument(activeBusiness, selectedReport, filterState, pnlAdjustments),
    [activeBusiness, filterState, pnlAdjustments, selectedReport]
  );

  const analyticsData = useMemo(
    () => buildBusinessAnalyticsData(activeBusiness, filterState),
    [activeBusiness, filterState]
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

  const pnlAdjustmentControls =
    selectedReport === 'profit_loss' ? (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          Other Income
          <Input
            type="number"
            min={0}
            value={pnlAdjustments.otherIncome || ''}
            placeholder="0"
            onChange={(e) =>
              setPnlAdjustments((prev) => ({
                ...prev,
                otherIncome: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="mt-1 h-8 text-xs font-mono"
          />
        </label>
        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          Depreciation
          <Input
            type="number"
            min={0}
            value={pnlAdjustments.depreciation || ''}
            placeholder="0"
            onChange={(e) =>
              setPnlAdjustments((prev) => ({
                ...prev,
                depreciation: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="mt-1 h-8 text-xs font-mono"
          />
        </label>
        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          Tax Provision
          <Input
            type="number"
            min={0}
            value={pnlAdjustments.taxProvision || ''}
            placeholder="0"
            onChange={(e) =>
              setPnlAdjustments((prev) => ({
                ...prev,
                taxProvision: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="mt-1 h-8 text-xs font-mono"
          />
        </label>
        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          Other Expense
          <Input
            type="number"
            min={0}
            value={pnlAdjustments.otherExpense || ''}
            placeholder="0"
            onChange={(e) =>
              setPnlAdjustments((prev) => ({
                ...prev,
                otherExpense: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="mt-1 h-8 text-xs font-mono"
          />
        </label>
      </div>
    ) : undefined;

  return (
    <div className="space-y-5">
      {/* Header & Mode Tabs */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <BusinessPageHeader
          icon={activeTab === 'analytics' ? BarChart3 : FileBarChart2}
          title={
            activeTab === 'analytics'
              ? 'Business Analytics Dashboard'
              : 'Business Financial Reports'
          }
          subtitle={`10 reconciled company reports & profit analytics scoped exclusively to ${activeBusiness.name}`}
        />

        <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-slate-200/80 bg-white p-1 dark:border-white/10 dark:bg-[#0E1330]">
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
            Business Reports (10)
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

      {/* Company Isolation Guarantee */}
      <Card className="border-violet-500/25 bg-violet-500/[0.04] px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
          <ShieldCheck className="h-4 w-4 shrink-0 text-violet-600 dark:text-cyan-400" />
          <span>
            <strong>Active Company Scope ({activeBusiness.name}):</strong> All figures reconcile
            directly to <strong>{activeBusiness.name}</strong>&apos;s authorized transactions,
            invoices, payments, and bills ({activeBusiness.currency}). Personal income and other
            companies are strictly excluded.
          </span>
        </div>
      </Card>

      {/* Date Filters & Branded Export Bar */}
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
          {/* 10 Business Reports Selector */}
          <Card className="h-fit p-3 lg:col-span-3">
            <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Business Reports (10)
            </p>
            <div className="space-y-1">
              {BUSINESS_REPORT_CATALOG.map((item) => {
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

          {/* Live Reconciled Business Report Document */}
          <div className="lg:col-span-9">
            <ReportPreviewPanel
              document={reportDocument}
              extraControls={pnlAdjustmentControls}
            />
          </div>
        </div>
      ) : (
        <AnalyticsChartsGrid data={analyticsData} theme={theme} />
      )}
    </div>
  );
}
