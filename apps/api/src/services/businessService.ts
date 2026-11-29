import type { Prisma } from '@prisma/client';
import { getPrismaClient } from '../config/database';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/appError';
import {
  classifyInvoiceStatus,
  computeInvoicePaymentTransition,
  computeInvoiceTotals,
  roundMoney4,
  toMoneyNumber,
} from '../utils/ledgerMath';

/* ---- CUSTOMERS ---- */

export async function listCustomers(workspaceId: bigint, businessId: bigint) {
  const prisma = getPrismaClient();
  const [customers, invoices] = await Promise.all([
    prisma.customer.findMany({
      where: { workspaceId, businessId },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.invoice.findMany({
      where: { workspaceId, businessId, status: { not: 'VOID' } },
      select: { customerId: true, totalAmount: true, amountPaid: true, balanceDue: true, status: true },
    }),
  ]);

  return customers.map((customer) => {
    const related = invoices.filter((inv) => inv.customerId === customer.id);
    const totalBilled = roundMoney4(
      related.reduce((sum, inv) => sum + toMoneyNumber(inv.totalAmount), 0)
    );
    const outstandingInvoicesAmount = roundMoney4(
      related.reduce((sum, inv) => sum + toMoneyNumber(inv.balanceDue), 0)
    );
    const openInvoiceCount = related.filter((inv) => toMoneyNumber(inv.balanceDue) > 0).length;
    return {
      ...customer,
      invoiceCount: related.length,
      openInvoiceCount,
      totalBilled,
      outstandingAmount: roundMoney4(
        toMoneyNumber(customer.openingReceivable) + outstandingInvoicesAmount
      ),
    };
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

export async function updateCustomer(
  workspaceId: bigint,
  businessId: bigint,
  customerId: bigint,
  patch: Partial<{
    name: string;
    companyName: string;
    email: string;
    phone: string;
    taxId: string;
    billingAddress: string;
    currencyCode: string;
    openingReceivable: number;
    isActive: boolean;
  }>
) {
  const prisma = getPrismaClient();
  const existing = await prisma.customer.findFirst({
    where: { id: customerId, workspaceId, businessId },
  });
  if (!existing) throw new NotFoundError('Customer not found in this business workspace.');

  return prisma.customer.update({
    where: { id: existing.id },
    data: {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.companyName !== undefined ? { companyName: patch.companyName } : {}),
      ...(patch.email !== undefined ? { email: patch.email } : {}),
      ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
      ...(patch.taxId !== undefined ? { taxId: patch.taxId } : {}),
      ...(patch.billingAddress !== undefined ? { billingAddress: patch.billingAddress } : {}),
      ...(patch.currencyCode !== undefined ? { currencyCode: patch.currencyCode } : {}),
      ...(patch.openingReceivable !== undefined
        ? { openingReceivable: roundMoney4(patch.openingReceivable) }
        : {}),
      ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
    },
  });
}

export async function getCustomerHistory(
  workspaceId: bigint,
  businessId: bigint,
  customerId: bigint
) {
  const prisma = getPrismaClient();
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, workspaceId, businessId },
  });
  if (!customer) throw new NotFoundError('Customer not found in this business workspace.');

  const invoices = await prisma.invoice.findMany({
    where: { workspaceId, businessId, customerId: customer.id },
    include: { items: true, payments: true },
    orderBy: [{ issueDate: 'desc' }, { id: 'desc' }],
  });

  const now = new Date();
  const enrichedInvoices = invoices.map((inv) => ({
    ...inv,
    computedStatus: classifyInvoiceStatus(
      inv.status,
      toMoneyNumber(inv.totalAmount),
      toMoneyNumber(inv.amountPaid),
      inv.dueDate,
      now
    ),
  }));

  const outstandingInvoices = enrichedInvoices.filter(
    (inv) => inv.status !== 'VOID' && toMoneyNumber(inv.balanceDue) > 0
  );
  const outstandingTotal = roundMoney4(
    outstandingInvoices.reduce((s, inv) => s + toMoneyNumber(inv.balanceDue), 0)
  );
  const totalPaid = roundMoney4(
    enrichedInvoices.reduce((s, inv) => s + toMoneyNumber(inv.amountPaid), 0)
  );

  return {
    customer,
    invoices: enrichedInvoices,
    outstandingInvoices,
    summary: {
      invoiceCount: enrichedInvoices.length,
      outstandingCount: outstandingInvoices.length,
      outstandingTotal,
      totalPaid,
    },
  };
}

/* ---- VENDORS ---- */

export async function listVendors(workspaceId: bigint, businessId: bigint) {
  const prisma = getPrismaClient();
  const [vendors, bills] = await Promise.all([
    prisma.vendor.findMany({
      where: { workspaceId, businessId },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.bill.findMany({
      where: { workspaceId, status: { not: 'CANCELLED' }, vendorId: { not: null } },
      select: { vendorId: true, amount: true, status: true },
    }),
  ]);

  return vendors.map((vendor) => {
    const related = bills.filter((b) => b.vendorId === vendor.id);
    const totalPurchased = roundMoney4(
      related.reduce((sum, b) => sum + toMoneyNumber(b.amount), 0)
    );
    const outstandingPayables = roundMoney4(
      related
        .filter((b) => b.status !== 'PAID')
        .reduce((sum, b) => sum + toMoneyNumber(b.amount), 0)
    );
    const openBillCount = related.filter((b) => b.status !== 'PAID').length;
    return {
      ...vendor,
      purchaseCount: related.length,
      openBillCount,
      totalPurchased,
      outstandingAmount: roundMoney4(toMoneyNumber(vendor.openingPayable) + outstandingPayables),
    };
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

export async function updateVendor(
  workspaceId: bigint,
  businessId: bigint,
  vendorId: bigint,
  patch: Partial<{
    name: string;
    companyName: string;
    email: string;
    phone: string;
    taxId: string;
    paymentTermsDays: number;
    currencyCode: string;
    openingPayable: number;
    isActive: boolean;
  }>
) {
  const prisma = getPrismaClient();
  const existing = await prisma.vendor.findFirst({
    where: { id: vendorId, workspaceId, businessId },
  });
  if (!existing) throw new NotFoundError('Vendor not found in this business workspace.');

  return prisma.vendor.update({
    where: { id: existing.id },
    data: {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.companyName !== undefined ? { companyName: patch.companyName } : {}),
      ...(patch.email !== undefined ? { email: patch.email } : {}),
      ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
      ...(patch.taxId !== undefined ? { taxId: patch.taxId } : {}),
      ...(patch.paymentTermsDays !== undefined
        ? { paymentTermsDays: patch.paymentTermsDays }
        : {}),
      ...(patch.currencyCode !== undefined ? { currencyCode: patch.currencyCode } : {}),
      ...(patch.openingPayable !== undefined
        ? { openingPayable: roundMoney4(patch.openingPayable) }
        : {}),
      ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
    },
  });
}

export async function getVendorHistory(
  workspaceId: bigint,
  businessId: bigint,
  vendorId: bigint
) {
  const prisma = getPrismaClient();
  const vendor = await prisma.vendor.findFirst({
    where: { id: vendorId, workspaceId, businessId },
  });
  if (!vendor) throw new NotFoundError('Vendor not found in this business workspace.');

  const bills = await prisma.bill.findMany({
    where: { workspaceId, vendorId: vendor.id },
    include: { payments: true },
    orderBy: [{ dueDate: 'desc' }, { id: 'desc' }],
  });

  const outstandingBills = bills.filter((b) => b.status !== 'PAID' && b.status !== 'CANCELLED');
  const outstandingTotal = roundMoney4(
    outstandingBills.reduce((s, b) => s + toMoneyNumber(b.amount), 0)
  );
  const totalPaid = roundMoney4(
    bills.filter((b) => b.status === 'PAID').reduce((s, b) => s + toMoneyNumber(b.amount), 0)
  );

  return {
    vendor,
    purchases: bills,
    outstandingBills,
    summary: {
      purchaseCount: bills.length,
      outstandingCount: outstandingBills.length,
      outstandingTotal,
      totalPaid,
    },
  };
}

/* ---- PRODUCTS & SERVICES ---- */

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
    isActive?: boolean;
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
      isActive: input.isActive ?? true,
    },
  });
}

export async function updateProduct(
  workspaceId: bigint,
  businessId: bigint,
  productId: bigint,
  patch: Partial<{
    sku: string;
    name: string;
    description: string;
    itemType: 'PRODUCT' | 'SERVICE' | 'SUBSCRIPTION';
    unitPrice: number;
    costPrice: number;
    taxRatePct: number;
    currencyCode: string;
    isActive: boolean;
  }>
) {
  const prisma = getPrismaClient();
  const existing = await prisma.product.findFirst({
    where: { id: productId, workspaceId, businessId },
  });
  if (!existing) throw new NotFoundError('Product or service not found in this business workspace.');

  return prisma.product.update({
    where: { id: existing.id },
    data: {
      ...(patch.sku !== undefined ? { sku: patch.sku } : {}),
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.itemType !== undefined ? { itemType: patch.itemType } : {}),
      ...(patch.unitPrice !== undefined ? { unitPrice: roundMoney4(patch.unitPrice) } : {}),
      ...(patch.costPrice !== undefined ? { costPrice: roundMoney4(patch.costPrice) } : {}),
      ...(patch.taxRatePct !== undefined ? { taxRatePct: patch.taxRatePct } : {}),
      ...(patch.currencyCode !== undefined ? { currencyCode: patch.currencyCode } : {}),
      ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
    },
  });
}

/* ---- INVOICES & INVOICE ITEMS ---- */

export async function listInvoices(workspaceId: bigint, businessId: bigint) {
  const prisma = getPrismaClient();
  const rows = await prisma.invoice.findMany({
    where: { workspaceId, businessId },
    include: {
      customer: {
        select: { id: true, name: true, companyName: true, email: true, taxId: true, billingAddress: true },
      },
      items: { orderBy: { sortOrder: 'asc' } },
      payments: { orderBy: { paymentDate: 'desc' } },
    },
    orderBy: [{ issueDate: 'desc' }, { id: 'desc' }],
  });

  const now = new Date();
  return rows.map((inv) => ({
    ...inv,
    computedStatus: classifyInvoiceStatus(
      inv.status,
      toMoneyNumber(inv.totalAmount),
      toMoneyNumber(inv.amountPaid),
      inv.dueDate,
      now
    ),
  }));
}

export async function getInvoiceById(
  workspaceId: bigint,
  businessId: bigint,
  invoiceId: bigint
) {
  const prisma = getPrismaClient();
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, workspaceId, businessId },
    include: {
      customer: true,
      items: { orderBy: { sortOrder: 'asc' } },
      payments: {
        include: { account: { select: { id: true, name: true } } },
        orderBy: { paymentDate: 'desc' },
      },
    },
  });
  if (!invoice) throw new NotFoundError('Invoice not found in this business workspace.');

  return {
    ...invoice,
    computedStatus: classifyInvoiceStatus(
      invoice.status,
      toMoneyNumber(invoice.totalAmount),
      toMoneyNumber(invoice.amountPaid),
      invoice.dueDate
    ),
  };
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
    const initialStatus = classifyInvoiceStatus(
      input.status,
      totals.totalAmount,
      0,
      input.dueDate
    );

    const invoice = await tx.invoice.create({
      data: {
        workspaceId,
        businessId,
        customerId: customer.id,
        invoiceNumber: input.invoiceNumber,
        issueDate: input.issueDate,
        dueDate: input.dueDate,
        status: initialStatus === 'OVERDUE' ? 'OVERDUE' : input.status,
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
      include: { customer: true, items: true, payments: true },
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

/**
 * Edits an unpaid or partially paid invoice atomically.
 * Strictly blocks marking an invoice PAID without recording a payment via /payments.
 */
export async function updateInvoice(
  workspaceId: bigint,
  businessId: bigint,
  userId: bigint,
  invoiceId: bigint,
  patch: {
    customerId?: bigint;
    invoiceNumber?: string;
    issueDate?: Date;
    dueDate?: Date;
    discountTotal?: number;
    status?: 'DRAFT' | 'SENT' | 'VOID';
    notes?: string | null;
    items?: {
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
    const existing = await tx.invoice.findFirst({
      where: { id: invoiceId, workspaceId, businessId },
      include: { items: true },
    });
    if (!existing) throw new NotFoundError('Invoice not found in this business workspace.');

    if (existing.status === 'PAID') {
      throw new BadRequestError('Paid invoices are finalized and cannot be edited.');
    }

    const alreadyPaid = toMoneyNumber(existing.amountPaid);
    if (patch.status === 'VOID' && alreadyPaid > 0) {
      throw new BadRequestError('Cannot void an invoice that already has recorded payments.');
    }

    if (patch.customerId) {
      const customer = await tx.customer.findFirst({
        where: { id: patch.customerId, workspaceId, businessId },
      });
      if (!customer) throw new NotFoundError('Customer not found in this business workspace.');
    }

    const nextItems =
      patch.items ??
      existing.items.map((item) => ({
        productId: item.productId ?? undefined,
        description: item.description,
        quantity: toMoneyNumber(item.quantity),
        unitPrice: toMoneyNumber(item.unitPrice),
        taxRatePct: Number(item.taxRatePct),
      }));

    const nextDiscount =
      patch.discountTotal !== undefined ? patch.discountTotal : toMoneyNumber(existing.discountTotal);
    const totals = computeInvoiceTotals(nextItems, nextDiscount, alreadyPaid);

    if (totals.totalAmount < alreadyPaid) {
      throw new BadRequestError(
        'Updated invoice total cannot be lower than the amount already paid.'
      );
    }

    if (patch.items) {
      await tx.invoiceItem.deleteMany({
        where: { invoiceId: existing.id, workspaceId },
      });
      await tx.invoiceItem.createMany({
        data: patch.items.map((item, idx) => ({
          workspaceId,
          invoiceId: existing.id,
          productId: item.productId,
          description: item.description,
          quantity: roundMoney4(item.quantity),
          unitPrice: roundMoney4(item.unitPrice),
          taxRatePct: item.taxRatePct,
          lineTotal: totals.lineTotals[idx],
          sortOrder: idx,
        })),
      });
    }

    const nextDueDate = patch.dueDate ?? existing.dueDate;
    const requestedStatus = patch.status ?? existing.status;
    const computedStatus = classifyInvoiceStatus(
      requestedStatus,
      totals.totalAmount,
      alreadyPaid,
      nextDueDate
    );

    const updated = await tx.invoice.update({
      where: { id: existing.id },
      data: {
        ...(patch.customerId !== undefined ? { customerId: patch.customerId } : {}),
        ...(patch.invoiceNumber !== undefined ? { invoiceNumber: patch.invoiceNumber } : {}),
        ...(patch.issueDate !== undefined ? { issueDate: patch.issueDate } : {}),
        ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        subtotal: totals.subtotal,
        taxTotal: totals.taxTotal,
        discountTotal: totals.discountTotal,
        totalAmount: totals.totalAmount,
        balanceDue: totals.balanceDue,
        status: computedStatus,
      },
      include: { customer: true, items: { orderBy: { sortOrder: 'asc' } }, payments: true },
    });

    await tx.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: 'INVOICE_UPDATED',
        entityType: 'Invoice',
        entityId: existing.id.toString(),
        afterJson: {
          invoiceNumber: updated.invoiceNumber,
          totalAmount: totals.totalAmount,
          status: computedStatus,
        },
      },
    });

    return updated;
  });
}

/* ---- PAYMENTS (ATOMIC INVOICE / BILL SETTLEMENT) ---- */

export async function listPayments(workspaceId: bigint) {
  const prisma = getPrismaClient();
  return prisma.payment.findMany({
    where: { workspaceId },
    include: {
      account: { select: { id: true, name: true } },
      invoice: { select: { id: true, invoiceNumber: true, totalAmount: true, balanceDue: true } },
      bill: { select: { id: true, title: true, providerName: true } },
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
      if (input.direction !== 'INBOUND') {
        throw new BadRequestError('Invoice payments must use INBOUND payment direction.');
      }
      const invoice = await tx.invoice.findFirst({
        where: { id: input.invoiceId, workspaceId },
        include: { customer: true },
      });
      if (!invoice) throw new NotFoundError('Invoice not found in this workspace.');
      if (invoice.status === 'PAID' || toMoneyNumber(invoice.balanceDue) <= 0) {
        throw new ConflictError('This invoice is already fully paid.', 'INVOICE_ALREADY_PAID');
      }

      const transition = computeInvoicePaymentTransition(
        {
          status: invoice.status,
          totalAmount: toMoneyNumber(invoice.totalAmount),
          amountPaid: toMoneyNumber(invoice.amountPaid),
          balanceDue: toMoneyNumber(invoice.balanceDue),
        },
        cleanAmount
      );

      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          amountPaid: transition.nextPaid,
          balanceDue: transition.nextDue,
          status: transition.nextStatus,
        },
      });

      description = `Invoice Payment ${invoice.invoiceNumber}`;
      counterparty = invoice.customer.companyName ?? invoice.customer.name;
    }

    if (input.billId) {
      if (input.direction !== 'OUTBOUND') {
        throw new BadRequestError('Vendor bill payments must use OUTBOUND payment direction.');
      }
      const bill = await tx.bill.findFirst({ where: { id: input.billId, workspaceId } });
      if (!bill) throw new NotFoundError('Bill not found in this workspace.');
      if (bill.status === 'PAID') {
        throw new ConflictError('This vendor bill has already been paid.', 'DUPLICATE_PAYMENT');
      }
      if (bill.status === 'CANCELLED') {
        throw new BadRequestError('Cancelled bills cannot be paid.');
      }

      await tx.bill.update({
        where: { id: bill.id },
        data: { status: 'PAID', paidAt: input.paymentDate, accountId: account.id },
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
