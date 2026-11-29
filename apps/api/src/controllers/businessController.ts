import type { Request, Response } from 'express';
import * as analyticsReportService from '../services/analyticsReportService';
import * as businessService from '../services/businessService';
import { sendCreated, sendSuccess } from '../utils/apiResponse';
import { parseBigIntId } from '../utils/security';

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

/* ---- /invoices ---- */

export async function listInvoices(req: Request, res: Response): Promise<void> {
  const items = await businessService.listInvoices(
    req.workspaceContext!.id,
    req.workspaceContext!.businessId!
  );
  sendSuccess(res, items);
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
  const data = await analyticsReportService.getProfitAndLossReport(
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
