import type {
  InvoiceStatus,
  PaymentMode,
  PaymentStatus,
  Prisma,
  ReturnDisposition,
} from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';

const saleInclude = {
  customer: {
    select: {
      id: true,
      name: true,
      phone: true,
      address: true,
      isDefaultCash: true,
    },
  },
  createdBy: { select: { id: true, fullName: true } },
  items: {
    include: {
      medicine: {
        select: {
          id: true,
          name: true,
          code: true,
          hsn: true,
          baseUnit: true,
          sellingUnit: true,
          conversionFactor: true,
        },
      },
      batch: { select: { id: true, batchNumber: true, expiryDate: true } },
    },
  },
} as const;

function buildSaleWhere(
  pharmacyId: string,
  options: { query?: string; status?: InvoiceStatus },
): Prisma.SaleInvoiceWhereInput {
  const q = options.query?.trim() ?? '';
  return {
    pharmacyId,
    ...(options.status ? { status: options.status } : {}),
    ...(q
      ? {
          OR: [
            { invoiceNumber: { contains: q, mode: 'insensitive' } },
            { customer: { name: { contains: q, mode: 'insensitive' } } },
            { customer: { phone: { contains: q } } },
          ],
        }
      : {}),
  };
}

function buildSaleReturnWhere(
  pharmacyId: string,
  query?: string,
): Prisma.SalesReturnWhereInput {
  const q = query?.trim() ?? '';
  return {
    pharmacyId,
    ...(q
      ? {
          OR: [
            { returnNumber: { contains: q, mode: 'insensitive' } },
            { saleInvoice: { invoiceNumber: { contains: q, mode: 'insensitive' } } },
            { customer: { name: { contains: q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
}

export const salesRepository = {
  findAll(
    pharmacyId: string,
    options: { query?: string; status?: InvoiceStatus; skip?: number; take?: number } = {},
    db: DbClient = prisma,
  ) {
    return db.saleInvoice.findMany({
      where: buildSaleWhere(pharmacyId, options),
      include: saleInclude,
      orderBy: { invoiceDate: 'desc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      take: options.take ?? 100,
    });
  },

  countAll(
    pharmacyId: string,
    options: { query?: string; status?: InvoiceStatus } = {},
    db: DbClient = prisma,
  ) {
    return db.saleInvoice.count({ where: buildSaleWhere(pharmacyId, options) });
  },

  findByIdInPharmacy(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.saleInvoice.findFirst({
      where: { id, pharmacyId },
      include: saleInclude,
    });
  },

  findByIdForCustomer(
    id: string,
    pharmacyId: string,
    customerId: string,
    db: DbClient = prisma,
  ) {
    return db.saleInvoice.findFirst({
      where: { id, pharmacyId, customerId },
    });
  },

  createInvoice(
    data: {
      pharmacyId: string;
      customerId: string;
      invoiceNumber: string;
      subtotal: number;
      itemDiscountTotal: number;
      customerDiscountAmount: number;
      gstAmount: number;
      totalAmount: number;
      paidAmount: number;
      balanceDue: number;
      paymentStatus: PaymentStatus;
      createdById: string;
      items: Array<{
        medicineId: string;
        batchId: string;
        soldUnitName: string;
        soldQty: number;
        baseUnitsSold: number;
        unitPrice: number;
        discountPct: number;
        gstRate: number;
        gstAmount: number;
        lineTotal: number;
      }>;
    },
    db: DbClient = prisma,
  ) {
    return db.saleInvoice.create({
      data: {
        pharmacyId: data.pharmacyId,
        customerId: data.customerId,
        invoiceNumber: data.invoiceNumber,
        subtotal: data.subtotal,
        itemDiscountTotal: data.itemDiscountTotal,
        customerDiscountAmount: data.customerDiscountAmount,
        gstAmount: data.gstAmount,
        totalAmount: data.totalAmount,
        paidAmount: data.paidAmount,
        balanceDue: data.balanceDue,
        paymentStatus: data.paymentStatus,
        createdById: data.createdById,
        items: { create: data.items },
      },
      include: saleInclude,
    });
  },

  updateInvoicePayment(
    id: string,
    pharmacyId: string,
    paidAmount: number,
    balanceDue: number,
    paymentStatus: PaymentStatus,
    db: DbClient = prisma,
  ) {
    return db.saleInvoice.update({
      where: { id, pharmacyId },
      data: { paidAmount, balanceDue, paymentStatus },
    });
  },

  async replaceInvoiceWithItems(
    id: string,
    pharmacyId: string,
    data: {
      customerId: string;
      subtotal: number;
      itemDiscountTotal: number;
      customerDiscountAmount: number;
      gstAmount: number;
      totalAmount: number;
      balanceDue: number;
      paymentStatus: PaymentStatus;
      items: Array<{
        medicineId: string;
        batchId: string;
        soldUnitName: string;
        soldQty: number;
        baseUnitsSold: number;
        unitPrice: number;
        discountPct: number;
        gstRate: number;
        gstAmount: number;
        lineTotal: number;
      }>;
    },
    db: DbClient = prisma,
  ) {
    await db.saleItem.deleteMany({
      where: { saleInvoiceId: id, saleInvoice: { pharmacyId } },
    });
    return db.saleInvoice.update({
      where: { id, pharmacyId },
      data: {
        customerId: data.customerId,
        subtotal: data.subtotal,
        itemDiscountTotal: data.itemDiscountTotal,
        customerDiscountAmount: data.customerDiscountAmount,
        gstAmount: data.gstAmount,
        totalAmount: data.totalAmount,
        balanceDue: data.balanceDue,
        paymentStatus: data.paymentStatus,
        items: { create: data.items },
      },
      include: saleInclude,
    });
  },

  markCancelled(
    id: string,
    pharmacyId: string,
    status: InvoiceStatus,
    cancellationReason: string,
    db: DbClient = prisma,
  ) {
    return db.saleInvoice.update({
      where: { id, pharmacyId },
      data: { status, cancellationReason, cancelledAt: new Date() },
    });
  },

  findReturns(
    pharmacyId: string,
    query?: string,
    options: { skip?: number; take?: number } = {},
    db: DbClient = prisma,
  ) {
    return db.salesReturn.findMany({
      where: buildSaleReturnWhere(pharmacyId, query),
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        saleInvoice: { select: { id: true, invoiceNumber: true, invoiceDate: true } },
        items: {
          include: {
            batch: {
              select: {
                id: true,
                batchNumber: true,
                expiryDate: true,
                medicine: { select: { id: true, name: true, code: true, baseUnit: true } },
              },
            },
          },
        },
      },
      orderBy: { returnDate: 'desc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      take: options.take ?? 100,
    });
  },

  countReturns(pharmacyId: string, query?: string, db: DbClient = prisma) {
    return db.salesReturn.count({ where: buildSaleReturnWhere(pharmacyId, query) });
  },

  findReturnItemsForInvoice(
    saleInvoiceId: string,
    pharmacyId: string,
    db: DbClient = prisma,
  ) {
    return db.salesReturnItem.findMany({
      where: { salesReturn: { saleInvoiceId, pharmacyId } },
      select: { batchId: true, qtyBaseUnits: true },
    });
  },

  createSalesReturn(
    data: {
      pharmacyId: string;
      saleInvoiceId: string;
      customerId: string;
      returnNumber: string;
      reason: string;
      refundMode: PaymentMode;
      totalAmount: number;
      createdById: string;
      items: Array<{
        batchId: string;
        qtyBaseUnits: number;
        disposition: ReturnDisposition;
        unitPrice: number;
        lineTotal: number;
      }>;
    },
    db: DbClient = prisma,
  ) {
    return db.salesReturn.create({
      data: {
        pharmacyId: data.pharmacyId,
        saleInvoiceId: data.saleInvoiceId,
        customerId: data.customerId,
        returnNumber: data.returnNumber,
        reason: data.reason,
        refundMode: data.refundMode,
        totalAmount: data.totalAmount,
        createdById: data.createdById,
        items: { create: data.items },
      },
      include: { items: true },
    });
  },
};
