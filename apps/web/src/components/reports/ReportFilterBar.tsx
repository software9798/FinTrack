import React from 'react';
import { Calendar, Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import {
  REPORT_DATE_PRESETS,
  type ReportDatePreset,
} from '../../../../api/src/utils/reportDateRange';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';

interface ReportFilterBarProps {
  preset: ReportDatePreset;
  customFrom: string;
  customTo: string;
  onPresetChange: (preset: ReportDatePreset) => void;
  onCustomFromChange: (val: string) => void;
  onCustomToChange: (val: string) => void;
  onDownloadPdf: () => void;
  onDownloadExcel: () => void;
  onDownloadCsv: () => void;
  exportingFormat: 'pdf' | 'xlsx' | 'csv' | null;
  currency: string;
  periodLabel: string;
  showExportActions?: boolean;
}

export function ReportFilterBar({
  preset,
  customFrom,
  customTo,
  onPresetChange,
  onCustomFromChange,
  onCustomToChange,
  onDownloadPdf,
  onDownloadExcel,
  onDownloadCsv,
  exportingFormat,
  currency,
  periodLabel,
  showExportActions = true,
}: ReportFilterBarProps) {
  return (
    <Card className="p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* 7 Date Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Calendar className="h-3.5 w-3.5 text-violet-500 dark:text-cyan-400" />
            Period:
          </span>
          {REPORT_DATE_PRESETS.map((item) => {
            const active = preset === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onPresetChange(item.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                  active
                    ? 'bg-violet-600 text-white shadow-sm dark:bg-violet-500'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/[0.06] dark:text-slate-200 dark:hover:bg-white/[0.12]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Export Actions */}
        {showExportActions && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={onDownloadPdf}
              disabled={exportingFormat !== null}
            >
              {exportingFormat === 'pdf' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileText className="h-3.5 w-3.5" />
              )}
              Download PDF
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={onDownloadExcel}
              disabled={exportingFormat !== null}
            >
              {exportingFormat === 'xlsx' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5" />
              )}
              Export Excel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onDownloadCsv}
              disabled={exportingFormat !== null}
            >
              {exportingFormat === 'csv' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Export CSV
            </Button>
          </div>
        )}
      </div>

      {/* Custom Date Inputs & Active Range Metadata */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-3 text-xs dark:border-white/10">
        {preset === 'custom' ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="font-medium">From</span>
              <Input
                type="date"
                aria-label="Custom start date"
                value={customFrom}
                onChange={(e) => onCustomFromChange(e.target.value)}
                className="h-8 w-36 text-xs"
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="font-medium">To</span>
              <Input
                type="date"
                aria-label="Custom end date"
                value={customTo}
                onChange={(e) => onCustomToChange(e.target.value)}
                className="h-8 w-36 text-xs"
              />
            </label>
          </div>
        ) : (
          <p className="text-slate-500 dark:text-slate-400">
            Active Window:{' '}
            <span className="font-semibold text-slate-800 dark:text-slate-100">{periodLabel}</span>
          </p>
        )}
        <p className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          Currency: {currency}
        </p>
      </div>
    </Card>
  );
}
