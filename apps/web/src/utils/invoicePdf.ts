import type { BusinessPayment, BusinessWorkspaceData, CompanyInvoice } from '../types/business';

/**
 * Escapes printable ASCII text for safe inclusion inside PDF literal strings `(...)`.
 * Pure byte assembly with zero HTML/DOM/innerHTML rendering (immune to XSS).
 */
function escapePdfText(raw: string): string {
  // Replace currency symbols with clean ASCII codes so standard Helvetica PDF font renders cleanly
  const ascii = raw
    .replace(/₹/g, 'INR ')
    .replace(/€/g, 'EUR ')
    .replace(/£/g, 'GBP ')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function fmtPdfMoney(amount: number, currency: string): string {
  const clean = Number.isFinite(amount) ? amount : 0;
  return `${currency} ${clean.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Generates a valid, standards-compliant single-page PDF 1.4 binary document (Uint8Array)
 * for a business invoice including company GSTIN, customer details, line items, taxes,
 * discounts, and payment history.
 */
export function buildInvoicePdfBytes(
  company: BusinessWorkspaceData,
  invoice: CompanyInvoice,
  payments: BusinessPayment[] = []
): Uint8Array {
  const cmds: string[] = [];
  const currency = company.currency || 'INR';

  const drawText = (x: number, y: number, text: string, size = 10, bold = false) => {
    const font = bold ? '/F2' : '/F1';
    cmds.push(`BT ${font} ${size} Tf ${x} ${y} Td (${escapePdfText(text)}) Tj ET`);
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, gray = 0.8) => {
    cmds.push(`${gray} G 0.7 w ${x1} ${y1} m ${x2} ${y2} l S 0 G`);
  };

  // Top Header Band
  cmds.push('0.11 0.13 0.24 rg 36 730 540 76 re f 0 0 0 rg');
  cmds.push('1 1 1 rg');
  drawText(52, 782, company.name.toUpperCase(), 18, true);
  drawText(52, 764, `${company.businessType} | ${company.industry}`, 9, false);
  drawText(52, 749, `GSTIN: ${company.gstin || 'N/A'} | ${company.contactEmail || ''}`, 8.5, false);

  drawText(420, 780, 'TAX INVOICE', 18, true);
  drawText(420, 762, `Invoice #: ${invoice.invoiceNumber}`, 10, false);
  drawText(420, 748, `Status: ${invoice.status.replace('_', ' ').toUpperCase()}`, 9, true);
  cmds.push('0 0 0 rg');

  // Seller & Buyer Info
  let y = 706;
  drawText(42, y, 'FROM', 8.5, true);
  drawText(330, y, 'BILL TO', 8.5, true);
  y -= 15;
  drawText(42, y, company.legalName || company.name, 10.5, true);
  drawText(330, y, invoice.clientName, 10.5, true);
  y -= 14;
  drawText(42, y, `${company.address || ''}${company.city ? `, ${company.city}` : ''}`, 9);
  drawText(330, y, invoice.clientAddress || invoice.clientEmail || 'Registered Client', 9);
  y -= 14;
  drawText(42, y, `Phone: ${company.contactPhone || 'N/A'}`, 9);
  drawText(330, y, invoice.clientGstin ? `GSTIN: ${invoice.clientGstin}` : '', 9);

  // Invoice Dates Bar
  y -= 26;
  drawLine(36, y + 14, 576, y + 14, 0.85);
  drawText(42, y, `Issue Date: ${invoice.issueDate}`, 9.5, true);
  drawText(220, y, `Due Date: ${invoice.dueDate}`, 9.5, true);
  drawText(410, y, `Currency: ${currency}`, 9.5, true);
  drawLine(36, y - 8, 576, y - 8, 0.85);

  // Table Header
  y -= 30;
  cmds.push(`0.94 0.95 0.98 rg 36 ${y - 6} 540 20 re f 0 0 0 rg`);
  drawText(42, y, 'DESCRIPTION', 8.5, true);
  drawText(300, y, 'QTY', 8.5, true);
  drawText(345, y, 'UNIT PRICE', 8.5, true);
  drawText(430, y, 'TAX %', 8.5, true);
  drawText(485, y, 'LINE TOTAL', 8.5, true);

  y -= 22;
  const items = invoice.items.length
    ? invoice.items
    : [
        {
          id: 'default',
          description: 'Professional Services',
          quantity: 1,
          unitPrice: invoice.amount,
          taxRatePct: 0,
          lineTotal: invoice.amount,
        },
      ];

  for (const item of items.slice(0, 14)) {
    const desc =
      item.description.length > 44 ? `${item.description.slice(0, 41)}...` : item.description;
    drawText(42, y, desc, 9.5);
    drawText(302, y, String(item.quantity), 9.5);
    drawText(345, y, fmtPdfMoney(item.unitPrice, currency), 9);
    drawText(432, y, `${item.taxRatePct}%`, 9);
    drawText(485, y, fmtPdfMoney(item.lineTotal, currency), 9, true);
    drawLine(36, y - 6, 576, y - 6, 0.92);
    y -= 20;
  }

  // Totals Summary Block
  y -= 10;
  drawText(365, y, 'Subtotal:', 9.5);
  drawText(475, y, fmtPdfMoney(invoice.subtotal, currency), 9.5);
  y -= 16;
  drawText(365, y, 'Tax / GST:', 9.5);
  drawText(475, y, fmtPdfMoney(invoice.taxTotal, currency), 9.5);
  y -= 16;
  if (invoice.discountTotal > 0) {
    drawText(365, y, 'Discount:', 9.5);
    drawText(475, y, `-${fmtPdfMoney(invoice.discountTotal, currency)}`, 9.5);
    y -= 16;
  }
  drawLine(360, y + 8, 576, y + 8, 0.7);
  drawText(365, y - 4, 'TOTAL AMOUNT:', 10.5, true);
  drawText(475, y - 4, fmtPdfMoney(invoice.amount, currency), 10.5, true);
  y -= 18;
  drawText(365, y - 4, 'Amount Paid:', 9.5);
  drawText(475, y - 4, fmtPdfMoney(invoice.amountPaid, currency), 9.5);
  y -= 16;
  drawText(365, y - 4, 'BALANCE DUE:', 10.5, true);
  drawText(475, y - 4, fmtPdfMoney(invoice.balanceDue, currency), 10.5, true);

  // Payment History Section
  const relatedPayments = payments.filter((p) => p.invoiceId === invoice.id);
  y -= 32;
  drawText(42, y, 'PAYMENT HISTORY', 9, true);
  y -= 15;
  if (relatedPayments.length === 0) {
    drawText(42, y, 'No payments recorded yet. Invoice remains unpaid until payment is settled.', 8.5);
    y -= 14;
  } else {
    for (const p of relatedPayments.slice(0, 6)) {
      drawText(
        42,
        y,
        `${p.date} | ${p.method} | ${p.accountName}${p.referenceNo ? ` | Ref: ${p.referenceNo}` : ''} | ${fmtPdfMoney(p.amount, currency)}`,
        8.5
      );
      y -= 14;
    }
  }

  if (invoice.notes) {
    y -= 10;
    drawText(42, y, `Notes: ${invoice.notes.slice(0, 95)}`, 8.5);
  }

  // Footer
  drawLine(36, 52, 576, 52, 0.85);
  drawText(
    42,
    38,
    `Generated by FinTrack Business Finance for ${company.name} | Strictly isolated company ledger`,
    8
  );

  const streamBody = cmds.join('\n');
  const objects: string[] = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
    `6 0 obj << /Length ${streamBody.length} >> stream\n${streamBody}\nendstream endobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += `${obj}\n`;
  }

  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function downloadInvoicePdf(
  company: BusinessWorkspaceData,
  invoice: CompanyInvoice,
  payments: BusinessPayment[] = []
): void {
  const bytes = buildInvoicePdfBytes(company, invoice, payments);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeNum = invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
  a.href = url;
  a.download = `${safeNum}_${company.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function shareInvoiceDetails(
  company: BusinessWorkspaceData,
  invoice: CompanyInvoice
): Promise<'shared' | 'copied'> {
  const summary = [
    `Invoice ${invoice.invoiceNumber} — ${company.name}`,
    `Client: ${invoice.clientName}`,
    `Total: ${company.currency} ${invoice.amount.toLocaleString('en-IN')}`,
    `Paid: ${company.currency} ${invoice.amountPaid.toLocaleString('en-IN')}`,
    `Balance Due: ${company.currency} ${invoice.balanceDue.toLocaleString('en-IN')}`,
    `Due Date: ${invoice.dueDate} | Status: ${invoice.status.replace('_', ' ').toUpperCase()}`,
    `GSTIN: ${company.gstin}`,
  ].join('\n');

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: `Invoice ${invoice.invoiceNumber} (${company.name})`,
        text: summary,
      });
      return 'shared';
    } catch {
      // Fallback to clipboard copy if user dismisses share sheet
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(summary);
  }
  return 'copied';
}
