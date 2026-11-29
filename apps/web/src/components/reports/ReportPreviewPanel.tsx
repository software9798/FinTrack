import React from 'react';
import { CheckCircle2, AlertTriangle, Info, ShieldCheck } from 'lucide-react';
import type {
  FinTrackReportDocument,
  ReportTableColumn,
} from '../../utils/financialReportBuilder';
import { formatBusinessCurrency } from '../../utils/businessCalculations';
import { formatINR } from '../../utils/financeCalculations';
import { Card } from '../ui/card';

interface ReportPreviewPanelProps {
  document: FinTrackReportDocument;
  extraControls?: React.ReactNode;
}

function formatMoney(value: number, currency: string): string {
  if (currency === 'INR') return formatINR(value);
  return formatBusinessCurrency(value, currency as 'INR' | 'USD' | 'EUR' | 'GBP');
}

function formatCellValue(
  raw: string | number | null | undefined,
  col: ReportTableColumn,
  currency: string
): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  if (typeof raw === 'number') {
    if (col.format === 'currency') return formatMoney(raw, currency);
    if (col.format === 'percent') return `${raw.toFixed(1)}%`;
    return raw.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return String(raw);
}

export function ReportPreviewPanel({ document: doc, extraControls }: ReportPreviewPanelProps) {
  return (
    <div className="space-y-4">
      {/* FinTrack Branded Document Header */}
      <Card className="overflow-hidden p-0">
        <div className="border-b border-violet-500/20 bg-gradient-to-r from-[#131842] via-[#1E1B4B] to-[#312E81] px-5 py-4 text-white">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-violet-200">
                <span>FinTrack Verified Report</span>
                <span>·</span>
                <span>
                  {doc.scope === 'personal' ? 'Personal Finance Only' : 'Business Workspace Only'}
                </span>
              </div>
              <h2 className="mt-1 text-lg font-bold tracking-tight text-white sm:text-xl">
                {doc.title}
              </h2>
              <p className="mt-0.5 text-xs text-slate-300">{doc.subtitle}</p>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-sm font-semibold text-white">{doc.workspaceName}</p>
              <p className="text-[11px] text-violet-200">{doc.periodLabel}</p>
              <p className="mt-0.5 font-mono text-[11px] text-slate-300">
                {doc.currency}
                {doc.gstin ? ` · GSTIN ${doc.gstin}` : ''}
              </p>
            </div>
          </div>
        </div>

        {/* Optional contextual controls (e.g. P&L adjustments) */}
        {extraControls && (
          <div className="border-b border-slate-200/80 bg-slate-50/80 px-5 py-3 dark:border-white/10 dark:bg-white/[0.02]">
            {extraControls}
          </div>
        )}

        {/* KPI Cards Row */}
        <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
          {doc.kpis.map((kpi) => {
            const valueColor =
              kpi.tone === 'positive'
                ? 'text-emerald-600 dark:text-emerald-400'
                : kpi.tone === 'negative'
                  ? 'text-rose-600 dark:text-rose-400'
                  : kpi.tone === 'accent'
                    ? 'text-violet-600 dark:text-cyan-400'
                    : 'text-slate-900 dark:text-white';
            return (
              <div
                key={kpi.label}
                className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-white/10 dark:bg-white/[0.03]"
              >
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {kpi.label}
                </p>
                <p
                  className={`mt-1 truncate font-mono text-lg font-bold tabular-nums sm:text-xl ${valueColor}`}
                  title={kpi.formattedValue}
                >
                  {kpi.formattedValue}
                </p>
                {kpi.helper && (
                  <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {kpi.helper}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Report Table */}
        <div className="overflow-x-auto border-t border-slate-200/80 dark:border-white/10">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-100/70 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
                {doc.columns.map((col) => (
                  <th
                    key={col.key}
                    className={`px-4 py-3 ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
              {doc.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={doc.columns.length}
                    className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    No records found in <strong>{doc.workspaceName}</strong> for{' '}
                    <strong>{doc.periodLabel}</strong>. Try switching to{' '}
                    <em>This Year</em> or selecting a custom date range.
                  </td>
                </tr>
              ) : (
                doc.rows.map((row, idx) => {
                  const isHighlightRow =
                    row.section === 'Subtotal' ||
                    row.section === 'Profitability' ||
                    row.section === 'Bottom Line';
                  return (
                    <tr
                      key={idx}
                      className={`transition-colors hover:bg-slate-50/90 dark:hover:bg-white/[0.03] ${
                        isHighlightRow
                          ? 'bg-violet-50/50 font-semibold dark:bg-violet-500/[0.08]'
                          : ''
                      }`}
                    >
                      {doc.columns.map((col) => {
                        const raw = row[col.key];
                        const formatted = formatCellValue(raw, col, doc.currency);
                        const isNeg = typeof raw === 'number' && raw < 0;
                        return (
                          <td
                            key={col.key}
                            className={`px-4 py-2.5 ${
                              col.align === 'right'
                                ? 'text-right font-mono tabular-nums'
                                : 'text-left'
                            } ${
                              isNeg
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {formatted}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Reconciliation Audit Verification Bar */}
        <div
          className={`border-t px-5 py-3.5 text-xs ${
            doc.reconciliation.reconciled
              ? 'border-emerald-500/20 bg-emerald-50/70 dark:bg-emerald-500/[0.07]'
              : 'border-rose-500/25 bg-rose-50/70 dark:bg-rose-500/[0.08]'
          }`}
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2">
              {doc.reconciliation.reconciled ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              )}
              <div>
                <p
                  className={`font-semibold ${
                    doc.reconciliation.reconciled
                      ? 'text-emerald-800 dark:text-emerald-300'
                      : 'text-rose-800 dark:text-rose-300'
                  }`}
                >
                  {doc.reconciliation.reconciled
                    ? 'Ledger Reconciliation Verified'
                    : 'Reconciliation Variance Detected'}{' '}
                  · {doc.reconciliation.sourceLabel}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                  {doc.reconciliation.notes}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
              <span>
                Reported:{' '}
                <strong>{formatMoney(doc.reconciliation.reportedTotal, doc.currency)}</strong>
              </span>
              <span>
                Ledger:{' '}
                <strong>{formatMoney(doc.reconciliation.ledgerTotal, doc.currency)}</strong>
              </span>
              <span>
                Variance:{' '}
                <strong>{formatMoney(doc.reconciliation.variance, doc.currency)}</strong>
              </span>
              {doc.reconciliation.excludedInternalTransfersCount > 0 && (
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {doc.reconciliation.excludedInternalTransfersCount} internal transfer(s) excluded
                </span>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Reporting Definitions */}
      {doc.definitions && doc.definitions.length > 0 && (
        <Card className="p-4">
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
            <Info className="h-3.5 w-3.5 text-violet-500 dark:text-cyan-400" />
            Accounting &amp; Reporting Definitions
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {doc.definitions.map((def) => (
              <div
                key={def.label}
                className="rounded-lg border border-slate-200/70 bg-slate-50/70 p-2.5 text-xs dark:border-white/10 dark:bg-white/[0.02]"
              >
                <p className="font-semibold text-slate-900 dark:text-white">{def.label}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {def.description}
                </p>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
