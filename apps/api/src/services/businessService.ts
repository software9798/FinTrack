import type { Prisma } from '@prisma/client';
import { getPrismaClient } from '../config/database';
import { BadRequestError, NotFoundError } from '../utils/appError';
import { computeInvoiceTotals, roundMoney4, toMoneyNumber } from '../utils/ledgerMath';

/* ---- CUSTOMERS ---- */

export async function listCustomers(workspaceId: bigint, businessId: bigint) {
  const prisma = getPrismaClient();
  return prisma.customer.findMany({
    where: { workspaceId, businessId },
    orderBy: { createdAt: 'desc' },
  });
}

export async function createCustomer(
  workspaceId: bigint,
  businessId: bigint,
  input: {
    name: string;
    companyName?: string;
    email?: string;
    phone?: string;
    taxId?: string;
    billingAddress?: string;
    currencyCode: string;
    openingReceivable: number;
  }
) {
  const prisma = getPrismaClient();
  return prisma.customer.create({
    data: {
      workspaceId,
      businessId,
      name: input.name,
      companyName: input.companyName,
      email: input.email,
      phone: input.phone,
      taxId: input.taxId,
      billingAddress: input.billingAddress,
      currencyCode: input.currencyCode,
      openingReceivable: roundMoney4(input.openingReceivable),
    },
  });
}

/* ---- VENDORS ---- */

export async function listVendors(workspaceId: bigint, businessId: bigint) {
  const prisma = getPrismaClient();
  return prisma.vendor.findMany({
    where: { workspaceId, businessId },
    orderBy: { createdAt: 'desc' },
  });
}

export async function createVendor(
  workspaceId: bigint,
  businessId: bigint,
  input: {
    name: string;
    companyName?: string;
    email?: string;
    phone?: string;
    taxId?: string;
    paymentTermsDays: number;
    currencyCode: string;
    openingPayable: number;
  }
) {
  const prisma = getPrismaClient();
  return prisma.vendor.create({
    data: {
      workspaceId,
      businessId,
      name: input.name,
      companyName: input.companyName,
      email: input.email,
      phone: input.phone,
      taxId: input.taxId,
      paymentTermsDays: input.paymentTermsDays,
      currencyCode: input.currencyCode,
      openingPayable: roundMoney4(input.openingPayable),
    },
  });
}

/* ---- PRODUCTS ---- */

export async function listProducts(workspaceId: bigint, businessId: bigint) {
  const prisma = getPrismaClient();
  return prisma.product.findMany({
    where: { workspaceId, businessId },
    orderBy: { createdAt: 'desc' },
  });
}

export async function createProduct(
  workspaceId: bigint,
  businessId: bigint,
  input: {
    sku: string;
    name: string;
    description?: string;
    itemType: 'PRODUCT' | 'SERVICE' | 'SUBSCRIPTION';
    unitPrice: number;
    costPrice?: number;
    taxRatePct: number;
    currencyCode: string;
  }
) {
  const prisma = getPrismaClient();
  return prisma.product.create({
    data: {
      workspaceId,
      businessId,
      sku: input.sku,
      name: input.name,
      description: input.description,
      itemType: input.itemType,
      unitPrice: roundMoney4(input.unitPrice),
      costPrice: input.costPrice !== undefined ? roundMoney4(input.costPrice) : undefined,
      taxRatePct: input.taxRatePct,
      currencyCode: input.currencyCode,
    },
  });
}

/* ---- INVOICES & INVOICE ITEMS ---- */

export async function listInvoices(workspaceId: bigint, businessId: bigint) {
  const prisma = getPrismaClient();
  return prisma.invoice.findMany({
    where: { workspaceId, businessId },
    include: {
      customer: { select: { id: true, name: true, companyName: true } },
      items: { orderBy: { sortOrder: 'asc' } },
      payments: true,
    },
    orderBy: [{ issueDate: 'desc' }, { id: 'desc' }],
  });
}

export async function createInvoice(
  workspaceId: bigint,
  businessId: bigint,
  userId: bigint,
  input: {
    customerId: bigint;
    invoiceNumber: string;
    issueDate: Date;
    dueDate: Date;
    currencyCode: string;
    discountTotal: number;
    status: 'DRAFT' | 'SENT';
    notes?: string;
    items: {
      productId?: bigint;
      description: string;
      quantity: number;
      unitPrice: number;
      taxRatePct: number;
    }[];
  }
) {
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const customer = await tx.customer.findFirst({
      where: { id: input.customerId, workspaceId, businessId },
    });
    if (!customer) {
      throw new NotFoundError('Customer not found in this business workspace.');
    }

    const totals = computeInvoiceTotals(input.items, input.discountTotal, 0);

    const invoice = await tx.invoice.create({
      data: {
        workspaceId,
        businessId,
        customerId: customer.id,
        invoiceNumber: input.invoiceNumber,
        issueDate: input.issueDate,
        dueDate: input.dueDate,
        status: input.status,
        currencyCode: input.currencyCode,
        subtotal: totals.subtotal,
        taxTotal: totals.taxTotal,
        discountTotal: totals.discountTotal,
        totalAmount: totals.totalAmount,
        amountPaid: 0,
        balanceDue: totals.balanceDue,
        notes: input.notes,
        items: {
          create: input.items.map((item, idx) => ({
            workspaceId,
            productId: item.productId,
            description: item.description,
            quantity: roundMoney4(item.quantity),
            unitPrice: roundMoney4(item.unitPrice),
            taxRatePct: item.taxRatePct,
            lineTotal: totals.lineTotals[idx],
            sortOrder: idx,
          })),
        },
      },
      include: { customer: true, items: true },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'INVOICE_CREATED',
        entityType: 'Invoice',
        entityId: invoice.id.toString(),
        afterJson: {
          invoiceNumber: invoice.invoiceNumber,
          totalAmount: totals.totalAmount,
        },
      },
    });

    return invoice;
  });
}

/* ---- PAYMENTS (ATOMIC INVOICE / BILL SETTLEMENT) ---- */

export async function listPayments(workspaceId: bigint) {
  const prisma = getPrismaClient();
  return prisma.payment.findMany({
    where: { workspaceId },
    include: {
      account: { select: { id: true, name: true } },
      invoice: { select: { id: true, invoiceNumber: true } },
      bill: { select: { id: true, title: true } },
    },
    orderBy: { paymentDate: 'desc' },
  });
}

export async function recordPayment(
  workspaceId: bigint,
  userId: bigint,
  input: {
    invoiceId?: bigint;
    billId?: bigint;
    accountId: bigint;
    direction: 'INBOUND' | 'OUTBOUND';
    paymentMethod: 'BANK_TRANSFER' | 'UPI' | 'CARD' | 'CASH' | 'CHEQUE' | 'GATEWAY';
    amount: number;
    paymentDate: Date;
    referenceNo?: string;
    notes?: string;
  }
) {
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const account = await tx.account.findFirst({
      where: { id: input.accountId, workspaceId, isActive: true },
    });
    if (!account) throw new NotFoundError('Settlement account not found in this workspace.');

    const cleanAmount = roundMoney4(input.amount);
    let description = 'Payment settlement';
    let counterparty: string | undefined;

    if (input.invoiceId) {
      const invoice = await tx.invoice.findFirst({
        where: { id: input.invoiceId, workspaceId },
        include: { customer: true },
      });
      if (!invoice) throw new NotFoundError('Invoice not found in this workspace.');
      if (invoice.status === 'VOID') throw new BadRequestError('Cannot record payment on a void invoice.');

      const nextPaid = roundMoney4(toMoneyNumber(invoice.amountPaid) + cleanAmount);
      const totalAmt = toMoneyNumber(invoice.totalAmount);
      const nextDue = roundMoney4(Math.max(0, totalAmt - nextPaid));
      const nextStatus = nextDue <= 0 ? 'PAID' : 'PARTIALLY_PAID';

      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          amountPaid: nextPaid,
          balanceDue: nextDue,
          status: nextStatus,
        },
      });

      description = `Invoice Payment ${invoice.invoiceNumber}`;
      counterparty = invoice.customer.companyName ?? invoice.customer.name;
    }

    if (input.billId) {
      const bill = await tx.bill.findFirst({ where: { id: input.billId, workspaceId } });
      if (!bill) throw new NotFoundError('Bill not found in this workspace.');

      await tx.bill.update({
        where: { id: bill.id },
        data: { status: 'PAID', paidAt: input.paymentDate },
      });

      description = `Bill Payment: ${bill.title}`;
      counterparty = bill.providerName;
    }

    const txType = input.direction === 'INBOUND' ? 'INCOME' : 'EXPENSE';
    const delta = input.direction === 'INBOUND' ? cleanAmount : -cleanAmount;
    const nextBalance = roundMoney4(toMoneyNumber(account.currentBalance) + delta);

    const ledgerTx = await tx.transaction.create({
      data: {
        workspaceId,
        accountId: account.id,
        createdById: userId,
        invoiceId: input.invoiceId,
        billId: input.billId,
        type: txType,
        amount: cleanAmount,
        currencyCode: account.currencyCode,
        transactionDate: input.paymentDate,
        description,
        counterparty,
        referenceNo: input.referenceNo,
        status: 'CLEARED',
        isInternalTransfer: false,
        notes: input.notes,
      },
    });

    const payment = await tx.payment.create({
      data: {
        workspaceId,
        invoiceId: input.invoiceId,
        billId: input.billId,
        accountId: account.id,
        transactionId: ledgerTx.id,
        direction: input.direction,
        paymentMethod: input.paymentMethod,
        amount: cleanAmount,
        currencyCode: account.currencyCode,
        paymentDate: input.paymentDate,
        referenceNo: input.referenceNo,
        status: 'COMPLETED',
        notes: input.notes,
      },
    });

    await tx.account.update({
      where: { id: account.id },
      data: { currentBalance: nextBalance },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'PAYMENT_RECORDED',
        entityType: 'Payment',
        entityId: payment.id.toString(),
        afterJson: { amount: cleanAmount, direction: input.direction },
      },
    });

    return { payment, transaction: ledgerTx };
  });
}
