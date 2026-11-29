import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {
  isIsoDateInRange,
  REPORT_DATE_PRESETS,
  resolveReportDateRange,
} from './reportDateRange';
import {
  buildFinTrackReportCsv,
  buildFinTrackReportExcelBuffer,
  buildFinTrackReportPdfBytes,
  sanitizeExportFilename,
  sanitizeSpreadsheetCell,
  type FinTrackReportDocument,
} from './reportExportEngine';

const SAMPLE_DOC: FinTrackReportDocument = {
  scope: 'business',
  reportType: 'profit_loss',
  title: 'Profit & Loss Statement (P&L)',
  subtitle: 'Operating profitability statement',
  workspaceName: 'ABC Technologies',
  gstin: '29AABCA4821K1Z5',
  currency: 'INR',
  periodLabel: 'Full Year 2026',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  generatedAtIso: '2026-06-15T10:30:00.000Z',
  kpis: [
    { label: 'Total Revenue', value: 500000, formattedValue: '₹5,00,000', tone: 'positive' },
    { label: 'Operating Expenses', value: 220000, formattedValue: '₹2,20,000', tone: 'negative' },
    { label: 'Net Profit', value: 280000, formattedValue: '₹2,80,000', tone: 'accent' },
  ],
  columns: [
    { key: 'section', label: 'Section', format: 'text' },
    { key: 'lineItem', label: 'Line Item', format: 'text' },
    { key: 'amount', label: 'Amount', align: 'right', format: 'currency' },
    { key: 'pct', label: '% of Rev', align: 'right', format: 'percent' },
  ],
  rows: [
    { section: 'Revenue', lineItem: 'Client Revenue', amount: 500000, pct: 100 },
    { section: 'Expense', lineItem: '=CMD("calc")', amount: -220000, pct: 44 },
    { section: 'Bottom Line', lineItem: 'Net Profit', amount: 280000, pct: 56 },
  ],
  definitions: [
    { label: 'Revenue', description: 'Cleared non-transfer operating revenue.' },
    { label: 'Net Profit', description: 'Operating Profit plus net adjustments.' },
  ],
  reconciliation: {
    reconciled: true,
    sourceLabel: 'ABC Technologies Ledger',
    reportedTotal: 280000,
    ledgerTotal: 280000,
    variance: 0,
    excludedInternalTransfersCount: 2,
    excludedInternalTransfersVolume: 75000,
    notes: 'Reconciled against cleared transactions.',
  },
};

test('resolveReportDateRange resolves all 7 presets accurately and swaps inverted custom ranges', () => {
  assert.equal(REPORT_DATE_PRESETS.length, 7);
  const ref = new Date(Date.UTC(2026, 4, 15, 12, 0, 0)); // 2026-05-15 (Friday)

  const today = resolveReportDateRange('today', { referenceDate: ref });
  assert.equal(today.fromIso, '2026-05-15');
  assert.equal(today.toIso, '2026-05-15');

  const week = resolveReportDateRange('this_week', { referenceDate: ref });
  assert.equal(week.fromIso, '2026-05-11'); // Monday
  assert.equal(week.toIso, '2026-05-15');

  const thisMonth = resolveReportDateRange('this_month', { referenceDate: ref });
  assert.equal(thisMonth.fromIso, '2026-05-01');
  assert.equal(thisMonth.toIso, '2026-05-31');

  const lastMonth = resolveReportDateRange('last_month', { referenceDate: ref });
  assert.equal(lastMonth.fromIso, '2026-04-01');
  assert.equal(lastMonth.toIso, '2026-04-30');

  const quarter = resolveReportDateRange('this_quarter', { referenceDate: ref });
  assert.equal(quarter.fromIso, '2026-04-01');
  assert.equal(quarter.toIso, '2026-06-30');

  const year = resolveReportDateRange('this_year', { referenceDate: ref });
  assert.equal(year.fromIso, '2026-01-01');
  assert.equal(year.toIso, '2026-12-31');

  // Inverted custom dates should normalize automatically
  const custom = resolveReportDateRange('custom', {
    from: '2026-05-20',
    to: '2026-05-05',
    referenceDate: ref,
  });
  assert.equal(custom.fromIso, '2026-05-05');
  assert.equal(custom.toIso, '2026-05-20');
  assert.equal(isIsoDateInRange('2026-05-10', custom.fromIso, custom.toIso), true);
  assert.equal(isIsoDateInRange('2026-05-25', custom.fromIso, custom.toIso), false);
});

test('sanitizeSpreadsheetCell neutralizes CSV/Excel formula injection and sanitizeExportFilename prevents traversal', () => {
  assert.equal(sanitizeSpreadsheetCell('=SUM(A1:A10)'), "'=SUM(A1:A10)");
  assert.equal(sanitizeSpreadsheetCell('+1+1'), "'+1+1");
  assert.equal(sanitizeSpreadsheetCell('-2+3'), "'-2+3");
  assert.equal(sanitizeSpreadsheetCell('@SUM(1,2)'), "'@SUM(1,2)");
  assert.equal(sanitizeSpreadsheetCell('Normal Text'), 'Normal Text');
  assert.equal(sanitizeSpreadsheetCell(42.5), 42.5);

  const safeSlug = sanitizeExportFilename('../../etc/passwd\r\n"evil" report');
  assert.ok(!safeSlug.includes('..'));
  assert.ok(!safeSlug.includes('/'));
  assert.ok(!safeSlug.includes('\r'));
  assert.ok(!safeSlug.includes('"'));
  assert.match(safeSlug, /^[a-z0-9_-]+$/);
});

test('buildFinTrackReportCsv generates UTF-8 BOM CSV with formula neutralization and reconciliation footer', () => {
  const csv = buildFinTrackReportCsv(SAMPLE_DOC);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV should start with UTF-8 BOM');
  assert.ok(csv.includes('FinTrack Financial Report'));
  assert.ok(csv.includes('ABC Technologies'));
  assert.ok(csv.includes('29AABCA4821K1Z5'));
  assert.ok(csv.includes("'=CMD(\"\"calc\"\")") || csv.includes("'=CMD"));
  assert.ok(csv.includes('RECONCILED'));
});

test('buildFinTrackReportExcelBuffer generates a valid multi-sheet ExcelJS .xlsx workbook with sanitized cells', async () => {
  const buf = await buildFinTrackReportExcelBuffer(SAMPLE_DOC);
  assert.ok(buf.length > 1000, 'Excel buffer should be non-trivial size');
  assert.equal(buf.subarray(0, 2).toString('utf8'), 'PK', 'XLSX must have ZIP PK signature');

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const sheetNames = wb.worksheets.map((ws) => ws.name);
  assert.deepEqual(sheetNames, ['Executive Summary', 'Report Ledger', 'Reporting Definitions']);

  const ledgerSheet = wb.getWorksheet('Report Ledger')!;
  const dangerousRow = ledgerSheet.getRow(5); // Row 1 title, Row 2 blank, Row 3 header, Row 4 Revenue, Row 5 Expense
  assert.equal(dangerousRow.getCell(2).value, '\'=CMD("calc")');
});

test('buildFinTrackReportPdfBytes generates valid FinTrack-branded PDF bytes', () => {
  const bytes = buildFinTrackReportPdfBytes(SAMPLE_DOC);
  assert.ok(bytes.length > 1500, 'PDF bytes should be non-trivial');
  const header = Buffer.from(bytes.subarray(0, 5)).toString('utf8');
  assert.equal(header, '%PDF-');
});
