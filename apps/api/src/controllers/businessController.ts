import type { Request, Response } from 'express';
import * as analyticsReportService from '../services/analyticsReportService';
import * as businessService from '../services/businessService';
import * as financialReportsService from '../services/financialReportsService';
import { sendCreated, sendSuccess } from '../utils/apiResponse';
import { BadRequestError, ForbiddenError } from '../utils/appError';
import type { ReportDatePreset } from '../utils/reportDateRange';
import {
  buildFinTrackReportCsv,
  buildFinTrackReportExcelBuffer,
  buildFinTrackReportPdfBytes,
  sanitizeExportFilename,
  type BusinessReportType,
  type FinTrackReportDocument,
  type PersonalReportType,
} from '../utils/reportExportEngine';
import { parseBigIntId } from '../utils/security';
import {
  BUSINESS_REPORT_TYPE_VALUES,
  PERSONAL_REPORT_TYPE_VALUES,
} from '../validators/apiValidators';

/* ---- /customers ---- */

export async function listCustomers(req: Request, res: Response): Promise<void> {
  const items = await businessService.listCustomers(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!
  );
  sendSuccess(res, items);
}

export async function createCustomer(req: Request, res: Response): Promise<void> {
  const created = await businessService.createCustomer(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    {
      ...req.body,
      currencyCode: req.body.currencyCode ?? req.workspaceContext!.currencyCode,
    }
  );
  sendCreated(res, created);
}

export async function updateCustomer(req: Request, res: Response): Promise<void> {
  const customerId = parseBigIntId(req.params.id, 'customerId');
  const updated = await businessService.updateCustomer(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    customerId,
    req.body
  );
  sendSuccess(res, updated);
}

export async function getCustomerHistory(req: Request, res: Response): Promise<void> {
  const customerId = parseBigIntId(req.params.id, 'customerId');
  const history = await businessService.getCustomerHistory(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    customerId
  );
  sendSuccess(res, history);
}

/* ---- /vendors ---- */

export async function listVendors(req: Request, res: Response): Promise<void> {
  const items = await businessService.listVendors(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!
  );
  sendSuccess(res, items);
}

export async function createVendor(req: Request, res: Response): Promise<void> {
  const created = await businessService.createVendor(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    {
      ...req.body,
      currencyCode: req.body.currencyCode ?? req.workspaceContext!.currencyCode,
    }
  );
  sendCreated(res, created);
}

export async function updateVendor(req: Request, res: Response): Promise<void> {
  const vendorId = parseBigIntId(req.params.id, 'vendorId');
  const updated = await businessService.updateVendor(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    vendorId,
    req.body
  );
  sendSuccess(res, updated);
}

export async function getVendorHistory(req: Request, res: Response): Promise<void> {
  const vendorId = parseBigIntId(req.params.id, 'vendorId');
  const history = await businessService.getVendorHistory(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    vendorId
  );
  sendSuccess(res, history);
}

/* ---- /products ---- */

export async function listProducts(req: Request, res: Response): Promise<void> {
  const items = await businessService.listProducts(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!
  );
  sendSuccess(res, items);
}

export async function createProduct(req: Request, res: Response): Promise<void> {
  const created = await businessService.createProduct(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    {
      ...req.body,
      currencyCode: req.body.currencyCode ?? req.workspaceContext!.currencyCode,
    }
  );
  sendCreated(res, created);
}

export async function updateProduct(req: Request, res: Response): Promise<void> {
  const productId = parseBigIntId(req.params.id, 'productId');
  const updated = await businessService.updateProduct(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    productId,
    req.body
  );
  sendSuccess(res, updated);
}

/* ---- /invoices ---- */

export async function listInvoices(req: Request, res: Response): Promise<void> {
  const items = await businessService.listInvoices(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!
  );
  sendSuccess(res, items);
}

export async function getInvoiceById(req: Request, res: Response): Promise<void> {
  const invoiceId = parseBigIntId(req.params.id, 'invoiceId');
  const invoice = await businessService.getInvoiceById(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    invoiceId
  );
  sendSuccess(res, invoice);
}

export async function createInvoice(req: Request, res: Response): Promise<void> {
  const body = req.body;
  const created = await businessService.createInvoice(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    req.authUser!.id,
    {
      customerId: parseBigIntId(body.customerId, 'customerId'),
      invoiceNumber: body.invoiceNumber,
      issueDate: new Date(body.issueDate),
      dueDate: new Date(body.dueDate),
      currencyCode: body.currencyCode ?? req.workspaceContext!.currencyCode,
      discountTotal: body.discountTotal ?? 0,
      status: body.status,
      notes: body.notes,
      items: body.items.map(
        (item: {
          productId?: string;
          description: string;
          quantity: number;
          unitPrice: number;
          taxRatePct: number;
        }) => ({
          productId: item.productId ? parseBigIntId(item.productId, 'productId') : undefined,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          taxRatePct: item.taxRatePct,
        })
      ),
    }
  );
  sendCreated(res, created);
}

export async function updateInvoice(req: Request, res: Response): Promise<void> {
  const invoiceId = parseBigIntId(req.params.id, 'invoiceId');
  const body = req.body;
  const updated = await businessService.updateInvoice(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!,
    req.authUser!.id,
    invoiceId,
    {
      customerId: body.customerId ? parseBigIntId(body.customerId, 'customerId') : undefined,
      invoiceNumber: body.invoiceNumber,
      issueDate: body.issueDate ? new Date(body.issueDate) : undefined,
      dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
      discountTotal: body.discountTotal,
      status: body.status,
      notes: body.notes,
      items: body.items
        ? body.items.map(
            (item: {
              productId?: string;
              description: string;
              quantity: number;
              unitPrice: number;
              taxRatePct: number;
            }) => ({
              productId: item.productId ? parseBigIntId(item.productId, 'productId') : undefined,
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              taxRatePct: item.taxRatePct,
            })
          )
        : undefined,
    }
  );
  sendSuccess(res, updated);
}

/* ---- /payments ---- */

export async function listPayments(req: Request, res: Response): Promise<void> {
  const items = await businessService.listPayments(req.workspaceContext!.id);
  sendSuccess(res, items);
}

export async function createPayment(req: Request, res: Response): Promise<void> {
  const body = req.body;
  const result = await businessService.recordPayment(
    req.workspaceContext!.id,
    req.authUser!.id,
    {
      invoiceId: body.invoiceId ? parseBigIntId(body.invoiceId, 'invoiceId') : undefined,
      billId: body.billId ? parseBigIntId(body.billId, 'billId') : undefined,
      accountId: parseBigIntId(body.accountId, 'accountId'),
      direction: body.direction,
      paymentMethod: body.paymentMethod,
      amount: body.amount,
      paymentDate: new Date(body.paymentDate),
      referenceNo: body.referenceNo,
      notes: body.notes,
    }
  );
  sendCreated(res, result);
}

/* ---- /analytics & /reports ---- */

function parseRange(req: Request): { from?: Date; to?: Date } {
  return {
    from: typeof req.query.from === 'string' ? new Date(req.query.from) : undefined,
    to: typeof req.query.to === 'string' ? new Date(req.query.to) : undefined,
  };
}

export async function getAnalyticsOverview(req: Request, res: Response): Promise<void> {
  const data = await analyticsReportService.getWorkspaceAnalytics(
    req.workspaceContext!.id,
    parseRange(req)
  );
  sendSuccess(res, data);
}

export async function getProfitLossReport(req: Request, res: Response): Promise<void> {
  const q = req.query as Record<string, unknown>;
  const data = await analyticsReportService.getProfitAndLossReport(
    req.workspaceContext!.id,
    parseRange(req),
    {
      depreciation: typeof q.depreciation === 'number' ? q.depreciation : undefined,
      taxProvision: typeof q.taxProvision === 'number' ? q.taxProvision : undefined,
      otherIncome: typeof q.otherIncome === 'number' ? q.otherIncome : undefined,
      otherExpense: typeof q.otherExpense === 'number' ? q.otherExpense : undefined,
    }
  );
  sendSuccess(res, data);
}

export async function getCashFlowReport(req: Request, res: Response): Promise<void> {
  const data = await analyticsReportService.getBusinessCashFlowReport(
    req.workspaceContext!.id,
    parseRange(req)
  );
  sendSuccess(res, data);
}

export async function getTaxGstReport(req: Request, res: Response): Promise<void> {
  const data = await analyticsReportService.getTaxGstReport(
    req.workspaceContext!.id,
    parseRange(req)
  );
  sendSuccess(res, data);
}

/* ---- /reports/personal/*, /reports/business/*, /reports/export, /reports/render-export ---- */

function parseReportOptions(req: Request): financialReportsService.ReportQueryOptions {
  const q = req.query as Record<string, unknown>;
  return {
    preset: (typeof q.preset === 'string' ? q.preset : 'this_month') as ReportDatePreset,
    from: typeof q.from === 'string' ? q.from : undefined,
    to: typeof q.to === 'string' ? q.to : undefined,
    adjustments: {
      depreciation: typeof q.depreciation === 'number' ? q.depreciation : undefined,
      taxProvision: typeof q.taxProvision === 'number' ? q.taxProvision : undefined,
      otherIncome: typeof q.otherIncome === 'number' ? q.otherIncome : undefined,
      otherExpense: typeof q.otherExpense === 'number' ? q.otherExpense : undefined,
    },
  };
}

async function streamReportBinary(
  res: Response,
  doc: FinTrackReportDocument,
  format: 'pdf' | 'xlsx' | 'csv'
): Promise<void> {
  const baseSlug = sanitizeExportFilename(
    `fintrack-${doc.scope}-${doc.reportType}-${doc.workspaceName}-${doc.toDate}`
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');

  if (format === 'csv') {
    const csv = buildFinTrackReportCsv(doc);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${baseSlug}.csv"`);
    res.status(200).send(csv);
    return;
  }

  if (format === 'xlsx') {
    const buffer = await buildFinTrackReportExcelBuffer(doc);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${baseSlug}.xlsx"`);
    res.status(200).send(buffer);
    return;
  }

  const pdfBytes = buildFinTrackReportPdfBytes(doc);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${baseSlug}.pdf"`);
  res.status(200).send(Buffer.from(pdfBytes));
}

export async function getPersonalAnalytics(req: Request, res: Response): Promise<void> {
  const data = await financialReportsService.getPersonalAnalyticsDashboard(
    req.workspaceContext!.id,
    parseReportOptions(req)
  );
  sendSuccess(res, data);
}

export async function getPersonalReport(req: Request, res: Response): Promise<void> {
  const reportType = String(req.params.reportType ?? '');
  if (!(PERSONAL_REPORT_TYPE_VALUES as readonly string[]).includes(reportType)) {
    throw new BadRequestError(`Unsupported personal report type "${reportType}".`);
  }
  const doc = await financialReportsService.generatePersonalReport(
    req.workspaceContext!.id,
    reportType as PersonalReportType,
    parseReportOptions(req)
  );
  sendSuccess(res, doc);
}

export async function getBusinessAnalytics(req: Request, res: Response): Promise<void> {
  const data = await financialReportsService.getBusinessAnalyticsDashboard(
    req.workspaceContext!.id,
    parseReportOptions(req)
  );
  sendSuccess(res, data);
}

export async function getBusinessReport(req: Request, res: Response): Promise<void> {
  const reportType = String(req.params.reportType ?? '');
  if (!(BUSINESS_REPORT_TYPE_VALUES as readonly string[]).includes(reportType)) {
    throw new BadRequestError(`Unsupported business report type "${reportType}".`);
  }
  const doc = await financialReportsService.generateBusinessReport(
    req.workspaceContext!.id,
    reportType as BusinessReportType,
    parseReportOptions(req)
  );
  sendSuccess(res, doc);
}

export async function exportWorkspaceReport(req: Request, res: Response): Promise<void> {
  const q = req.query as Record<string, unknown>;
  const scope = String(q.scope) as 'personal' | 'business';
  const reportType = String(q.reportType);
  const format = (String(q.format || 'pdf') as 'pdf' | 'xlsx' | 'csv');
  const ws = req.workspaceContext!;

  if (scope === 'personal') {
    if (ws.type !== 'PERSONAL') {
      throw new ForbiddenError(
        'Personal financial reports can only be exported from your Personal Finance workspace.'
      );
    }
    if (!(PERSONAL_REPORT_TYPE_VALUES as readonly string[]).includes(reportType)) {
      throw new BadRequestError(`Report "${reportType}" is not a Personal Finance report.`);
    }
    const doc = await financialReportsService.generatePersonalReport(
      ws.id,
      reportType as PersonalReportType,
      parseReportOptions(req)
    );
    await streamReportBinary(res, doc, format);
    return;
  }

  if (ws.type !== 'BUSINESS' || !ws.businessId) {
    throw new ForbiddenError(
      'Business financial reports can only be exported from an authorized Business workspace.'
    );
  }
  if (!(BUSINESS_REPORT_TYPE_VALUES as readonly string[]).includes(reportType)) {
    throw new BadRequestError(`Report "${reportType}" is not a Business Finance report.`);
  }
  const doc = await financialReportsService.generateBusinessReport(
    ws.id,
    reportType as BusinessReportType,
    parseReportOptions(req)
  );
  await streamReportBinary(res, doc, format);
}

export async function renderReportExport(req: Request, res: Response): Promise<void> {
  const { format, document } = req.body as {
    format: 'pdf' | 'xlsx' | 'csv';
    document: FinTrackReportDocument;
  };
  await streamReportBinary(res, document, format);
}

