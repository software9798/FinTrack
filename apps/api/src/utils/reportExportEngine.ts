import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

export type ReportScope = 'personal' | 'business';

export type PersonalReportType =
  | 'monthly_income'
  | 'monthly_expense'
  | 'spending_category'
  | 'savings'
  | 'assets_liabilities'
  | 'net_worth'
  | 'personal_cash_flow'
  | 'yearly_summary';

export type BusinessReportType =
  | 'business_revenue'
  | 'business_expense'
  | 'profit_loss'
  | 'business_cash_flow'
  | 'accounts_receivable'
  | 'accounts_payable'
  | 'pending_invoices'
  | 'vendor_payments'
  | 'business_budget'
  | 'gst_summary';

export type AnyReportType = PersonalReportType | BusinessReportType;

export interface ReportKpiItem {
  label: string;
  value: number;
  formattedValue: string;
  tone?: 'neutral' | 'positive' | 'negative' | 'accent';
  helper?: string;
}

export interface ReportTableColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
  format?: 'text' | 'currency' | 'percent' | 'number' | 'date';
}

export interface ReportReconciliation {
  reconciled: boolean;
  sourceLabel: string;
  reportedTotal: number;
  ledgerTotal: number;
  variance: number;
  excludedInternalTransfersCount: number;
  excludedInternalTransfersVolume: number;
  notes: string;
}

export interface FinTrackReportDocument {
  scope: ReportScope;
  reportType: AnyReportType;
  title: string;
  subtitle: string;
  workspaceName: string;
  workspaceSubtitle?: string;
  gstin?: string;
  currency: string;
  periodLabel: string;
  fromDate: string;
  toDate: string;
  generatedAtIso: string;
  kpis: ReportKpiItem[];
  columns: ReportTableColumn[];
  rows: Record<string, string | number | null>[];
  definitions?: { label: string; description: string }[];
  reconciliation: ReportReconciliation;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: 'INR ',
  USD: '$',
  EUR: 'EUR ',
  GBP: 'GBP ',
};

/**
 * Neutralizes CSV / Excel formula injection (OWASP CSV injection defense)
 * for cells beginning with =, +, -, @, tab, or carriage return.
 */
export function sanitizeSpreadsheetCell(value: string | number | null | undefined): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Produces a strictly safe filename slug for HTTP Content-Disposition headers.
 */
export function sanitizeExportFilename(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 96)
    .replace(/[-_]+$/, '');
  return cleaned || 'fintrack-report';
}

function escapeCsvField(val: string | number | null | undefined): string {
  const safe = sanitizeSpreadsheetCell(val);
  const str = String(safe);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatPdfMoney(value: number, currency: string): string {
  const prefix = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  const abs = Math.abs(value);
  const formatted =
    currency === 'INR'
      ? abs.toLocaleString('en-IN', { maximumFractionDigits: 2 })
      : abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value < 0 ? '-' : ''}${prefix}${formatted}`;
}

function formatCellForText(
  raw: string | number | null | undefined,
  col: ReportTableColumn,
  currency: string
): string {
  if (raw === null || raw === undefined || raw === '') return '-';
  if (typeof raw === 'number') {
    if (col.format === 'currency') return formatPdfMoney(raw, currency);
    if (col.format === 'percent') return `${raw.toFixed(1)}%`;
    return raw.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return String(raw);
}

/**
 * Generates an RFC-4180 compliant, UTF-8 BOM CSV with FinTrack report metadata
 * and reconciliation audit footer.
 */
export function buildFinTrackReportCsv(doc: FinTrackReportDocument): string {
  const lines: string[] = [];

  lines.push(['FinTrack Financial Report', doc.title].map(escapeCsvField).join(','));
  lines.push(['Workspace', doc.workspaceName, 'Scope', doc.scope.toUpperCase()].map(escapeCsvField).join(','));
  lines.push(['Reporting Period', doc.periodLabel, 'Currency', doc.currency].map(escapeCsvField).join(','));
  if (doc.gstin) {
    lines.push(['GSTIN', doc.gstin].map(escapeCsvField).join(','));
  }
  lines.push(['Generated At', doc.generatedAtIso].map(escapeCsvField).join(','));
  lines.push('');

  lines.push(['Summary KPIs', 'Value', 'Notes'].map(escapeCsvField).join(','));
  for (const kpi of doc.kpis) {
    lines.push([kpi.label, kpi.value, kpi.helper ?? ''].map(escapeCsvField).join(','));
  }
  lines.push('');

  lines.push(doc.columns.map((c) => escapeCsvField(c.label)).join(','));
  for (const row of doc.rows) {
    lines.push(doc.columns.map((c) => escapeCsvField(row[c.key])).join(','));
  }
  lines.push('');

  lines.push(['Reconciliation Check', doc.reconciliation.reconciled ? 'RECONCILED' : 'VARIANCE DETECTED'].map(escapeCsvField).join(','));
  lines.push(['Source', doc.reconciliation.sourceLabel].map(escapeCsvField).join(','));
  lines.push(['Reported Total', doc.reconciliation.reportedTotal, 'Ledger Total', doc.reconciliation.ledgerTotal, 'Variance', doc.reconciliation.variance].map(escapeCsvField).join(','));
  lines.push(['Excluded Internal Transfers', doc.reconciliation.excludedInternalTransfersCount, 'Excluded Volume', doc.reconciliation.excludedInternalTransfersVolume].map(escapeCsvField).join(','));

  return `\uFEFF${lines.join('\r\n')}`;
}

/**
 * Generates a styled, multi-sheet ExcelJS (.xlsx) workbook with FinTrack branding,
 * KPI summary sheet, formatted detail table, and reconciliation audit trail.
 */
export async function buildFinTrackReportExcelBuffer(
  doc: FinTrackReportDocument
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FinTrack Financial Platform';
  workbook.created = new Date(doc.generatedAtIso);
  workbook.subject = doc.title;

  // Sheet 1: Executive Summary
  const summarySheet = workbook.addWorksheet('Executive Summary', {
    views: [{ showGridLines: true }],
  });

  summarySheet.mergeCells('A1:D1');
  const brandCell = summarySheet.getCell('A1');
  brandCell.value = `FINTRACK · ${doc.title.toUpperCase()}`;
  brandCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  brandCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E1B4B' } };
  brandCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  summarySheet.getRow(1).height = 32;

  summarySheet.mergeCells('A2:D2');
  const subCell = summarySheet.getCell('A2');
  subCell.value = `${doc.workspaceName} (${doc.scope === 'personal' ? 'Personal Workspace' : 'Business Workspace'}) · ${doc.periodLabel} · Currency: ${doc.currency}${doc.gstin ? ` · GSTIN: ${doc.gstin}` : ''}`;
  subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FFE2E8F0' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF312E81' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  summarySheet.getRow(2).height = 22;

  summarySheet.addRow([]);
  const kpiHeader = summarySheet.addRow(['Metric', 'Amount / Value', 'Formatted Display', 'Notes']);
  kpiHeader.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4C1D95' } };
  });

  for (const kpi of doc.kpis) {
    const r = summarySheet.addRow([
      sanitizeSpreadsheetCell(kpi.label),
      kpi.value,
      sanitizeSpreadsheetCell(kpi.formattedValue),
      sanitizeSpreadsheetCell(kpi.helper ?? ''),
    ]);
    r.getCell(2).numFmt = '#,##0.00';
  }

  summarySheet.addRow([]);
  const reconTitle = summarySheet.addRow([
    'Reconciliation Status',
    doc.reconciliation.reconciled ? 'RECONCILED' : 'VARIANCE DETECTED',
    'Variance',
    doc.reconciliation.variance,
  ]);
  reconTitle.getCell(1).font = { bold: true };
  reconTitle.getCell(2).font = {
    bold: true,
    color: { argb: doc.reconciliation.reconciled ? 'FF059669' : 'FFE11D48' },
  };
  summarySheet.addRow([
    'Audit Source',
    sanitizeSpreadsheetCell(doc.reconciliation.sourceLabel),
    'Reported vs Ledger',
    `${doc.reconciliation.reportedTotal} / ${doc.reconciliation.ledgerTotal}`,
  ]);
  summarySheet.addRow([
    'Internal Transfers Excluded',
    doc.reconciliation.excludedInternalTransfersCount,
    'Excluded Volume',
    doc.reconciliation.excludedInternalTransfersVolume,
  ]);
  summarySheet.addRow(['Audit Note', sanitizeSpreadsheetCell(doc.reconciliation.notes)]);

  summarySheet.columns = [
    { width: 32 },
    { width: 22 },
    { width: 24 },
    { width: 48 },
  ];

  // Sheet 2: Report Details
  const detailSheet = workbook.addWorksheet('Report Ledger', {
    views: [{ state: 'frozen', ySplit: 3 }],
  });

  const colCount = Math.max(2, doc.columns.length);
  detailSheet.mergeCells(1, 1, 1, colCount);
  const dTitle = detailSheet.getCell(1, 1);
  dTitle.value = `FinTrack — ${doc.title} (${doc.workspaceName} · ${doc.periodLabel})`;
  dTitle.font = { size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  dTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E1B4B' } };
  detailSheet.getRow(1).height = 28;

  detailSheet.addRow([]);
  const headerRow = detailSheet.addRow(doc.columns.map((c) => c.label));
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF5B21B6' } };
    cell.alignment = { vertical: 'middle' };
  });
  headerRow.height = 22;

  for (const row of doc.rows) {
    const added = detailSheet.addRow(
      doc.columns.map((col) => sanitizeSpreadsheetCell(row[col.key]))
    );
    doc.columns.forEach((col, idx) => {
      const cell = added.getCell(idx + 1);
      if (col.align === 'right') {
        cell.alignment = { horizontal: 'right' };
      }
      if (col.format === 'currency' && typeof row[col.key] === 'number') {
        cell.numFmt = '#,##0.00';
      } else if (col.format === 'percent' && typeof row[col.key] === 'number') {
        cell.numFmt = '0.0"%"';
      }
    });
  }

  doc.columns.forEach((col, idx) => {
    const maxLen = Math.max(
      col.label.length + 4,
      ...doc.rows.slice(0, 100).map((r) => String(r[col.key] ?? '').length + 2)
    );
    detailSheet.getColumn(idx + 1).width = Math.min(44, Math.max(14, maxLen));
  });

  // Sheet 3: Definitions (when present)
  if (doc.definitions && doc.definitions.length > 0) {
    const defSheet = workbook.addWorksheet('Reporting Definitions');
    const hdr = defSheet.addRow(['Term / Rule', 'Definition']);
    hdr.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF312E81' } };
    });
    for (const def of doc.definitions) {
      defSheet.addRow([
        sanitizeSpreadsheetCell(def.label),
        sanitizeSpreadsheetCell(def.description),
      ]);
    }
    defSheet.columns = [{ width: 28 }, { width: 72 }];
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Generates a professional FinTrack-branded PDF report using jsPDF + jspdf-autotable.
 * Works identically in Node.js (Express API) and Browser environments.
 */
export function buildFinTrackReportPdfBytes(doc: FinTrackReportDocument): Uint8Array {
  const pdf = new jsPDF({
    orientation: doc.columns.length > 6 ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 36;

  // FinTrack branded header banner
  pdf.setFillColor(18, 22, 54);
  pdf.rect(0, 0, pageWidth, 88, 'F');
  pdf.setFillColor(124, 58, 237);
  pdf.rect(0, 84, pageWidth, 4, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.text('FinTrack', margin, 32);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(196, 181, 253);
  pdf.text('Manage · Plan · Grow · Verified Financial Reporting', margin, 47);

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text(doc.title, pageWidth - margin, 32, { align: 'right' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(203, 213, 225);
  const scopeTag = doc.scope === 'personal' ? 'Personal Workspace' : 'Business Workspace';
  pdf.text(`${doc.workspaceName} (${scopeTag})`, pageWidth - margin, 48, { align: 'right' });
  pdf.text(
    `Period: ${doc.periodLabel} · Currency: ${doc.currency}${doc.gstin ? ` · GSTIN: ${doc.gstin}` : ''}`,
    pageWidth - margin,
    63,
    { align: 'right' }
  );

  // KPI Summary Cards Row
  let cursorY = 108;
  const kpisToShow = doc.kpis.slice(0, 4);
  if (kpisToShow.length > 0) {
    const gap = 10;
    const cardW = (pageWidth - margin * 2 - gap * (kpisToShow.length - 1)) / kpisToShow.length;
    kpisToShow.forEach((kpi, idx) => {
      const x = margin + idx * (cardW + gap);
      pdf.setFillColor(248, 250, 252);
      pdf.setDrawColor(226, 232, 240);
      pdf.roundedRect(x, cursorY, cardW, 52, 6, 6, 'FD');

      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(kpi.label.slice(0, 28), x + 10, cursorY + 18);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      if (kpi.tone === 'positive') pdf.setTextColor(5, 150, 105);
      else if (kpi.tone === 'negative') pdf.setTextColor(225, 29, 72);
      else if (kpi.tone === 'accent') pdf.setTextColor(109, 40, 217);
      else pdf.setTextColor(15, 23, 42);

      // Replace ₹ with INR for standard Helvetica PDF compatibility
      const pdfSafeDisplay = kpi.formattedValue.replace(/₹/g, 'INR ');
      pdf.text(pdfSafeDisplay.slice(0, 24), x + 10, cursorY + 38);
    });
    cursorY += 68;
  }

  // Main Report Data Table
  const head = [doc.columns.map((c) => c.label)];
  const body =
    doc.rows.length > 0
      ? doc.rows.map((row) =>
          doc.columns.map((col) =>
            formatCellForText(row[col.key], col, doc.currency).replace(/₹/g, 'INR ')
          )
        )
      : [[`No matching records found for ${doc.workspaceName} in ${doc.periodLabel}.`]];

  const columnStyles: Record<number, { halign?: 'left' | 'right' }> = {};
  doc.columns.forEach((col, i) => {
    columnStyles[i] = { halign: col.align === 'right' ? 'right' : 'left' };
  });

  autoTable(pdf, {
    startY: cursorY,
    head,
    body,
    margin: { left: margin, right: margin },
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 6,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.4,
    },
    headStyles: {
      fillColor: [76, 29, 149],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles,
  });

  const finalY =
    ((pdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ??
      cursorY + 60) + 18;

  // Reconciliation Box
  const reconY = finalY + 64 > pageHeight - 36 ? (pdf.addPage(), 48) : finalY;
  pdf.setFillColor(doc.reconciliation.reconciled ? 236 : 255, doc.reconciliation.reconciled ? 253 : 241, doc.reconciliation.reconciled ? 245 : 242);
  pdf.setDrawColor(doc.reconciliation.reconciled ? 16 : 244, doc.reconciliation.reconciled ? 185 : 63, doc.reconciliation.reconciled ? 129 : 94);
  pdf.roundedRect(margin, reconY, pageWidth - margin * 2, 50, 6, 6, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(
    doc.reconciliation.reconciled ? 6 : 190,
    doc.reconciliation.reconciled ? 95 : 18,
    doc.reconciliation.reconciled ? 70 : 60
  );
  pdf.text(
    `Ledger Reconciliation: ${doc.reconciliation.reconciled ? 'VERIFIED & RECONCILED' : 'CHECK VARIANCE'}`,
    margin + 12,
    reconY + 18
  );

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(51, 65, 85);
  pdf.text(
    `${doc.reconciliation.sourceLabel} · Reported: ${formatPdfMoney(doc.reconciliation.reportedTotal, doc.currency)} · Underlying Ledger: ${formatPdfMoney(doc.reconciliation.ledgerTotal, doc.currency)} · Excluded Transfers: ${doc.reconciliation.excludedInternalTransfersCount}`,
    margin + 12,
    reconY + 33
  );
  pdf.text(doc.reconciliation.notes.slice(0, 125), margin + 12, reconY + 44);

  // Page Footer across all pages
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(148, 163, 184);
    pdf.text(
      `Generated by FinTrack · ${doc.workspaceName} · ${doc.generatedAtIso.slice(0, 19).replace('T', ' ')} UTC`,
      margin,
      pageHeight - 18
    );
    pdf.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 18, { align: 'right' });
  }

  return new Uint8Array(pdf.output('arraybuffer'));
}
