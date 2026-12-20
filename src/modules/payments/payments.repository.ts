import {
  InvoiceStatus,
  PaymentDirection,
  PaymentMode,
  PaymentStatus,
  type Prisma,
} from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';

const paymentListSelect = {
  id: true,
  direction: true,
  customerId: true,
  supplierId: true,
  mode: true,
  amount: true,
  unallocatedAmount: true,
  referenceNumber: true,
  notes: true,
  paymentDate: true,
  customer: { select: { name: true, currentBalance: true } },
  supplier: { select: { name: true, currentBalance: true } },
  allocations: {
    select: {
      id: true,
      allocatedAmount: true,
      saleInvoice: { select: { invoiceNumber: true } },
      purchaseInvoice: { select: { supplierInvoiceNumber: true } },
    },
  },
} satisfies Prisma.PaymentSelect;

const paymentActionSelect = {
  id: true,
  direction: true,
  customerId: true,
  supplierId: true,
  mode: true,
  amount: true,
  allocatedAmount: true,
  unallocatedAmount: true,
  referenceNumber: true,
  notes: true,
} satisfies Prisma.PaymentSelect;

function buildPaymentWhere(
  pharmacyId: string,
  options: {
    direction?: PaymentDirection;
    unallocatedOnly?: boolean;
    query?: string;
  },
): Prisma.PaymentWhereInput {
  const q = options.query?.trim() ?? '';
  return {
    pharmacyId,
    ...(options.direction ? { direction: options.direction } : {}),
    ...(options.unallocatedOnly ? { unallocatedAmount: { gt: 0 } } : {}),
    ...(q
      ? {
          OR: [
            { referenceNumber: { contains: q, mode: 'insensitive' } },
            { customer: { name: { contains: q, mode: 'insensitive' } } },
            { customer: { phone: { contains: q } } },
            { supplier: { name: { contains: q, mode: 'insensitive' } } },
            { supplier: { phone: { contains: q } } },
          ],
        }
      : {}),
  };
}

export const paymentsRepository = {
  findAll(
    pharmacyId: string,
    options: {
      direction?: PaymentDirection;
      unallocatedOnly?: boolean;
      query?: string;
      skip?: number;
      take?: number;
    } = {},
    db: DbClient = prisma,
  ) {
    return db.payment.findMany({
      where: buildPaymentWhere(pharmacyId, options),
      select: paymentListSelect,
      orderBy: { paymentDate: 'desc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      take: options.take ?? 200,
    });
  },

  countAll(
    pharmacyId: string,
    options: {
      direction?: PaymentDirection;
      unallocatedOnly?: boolean;
      query?: string;
    } = {},
    db: DbClient = prisma,
  ) {
    return db.payment.count({ where: buildPaymentWhere(pharmacyId, options) });
  },

  findByIdInPharmacy(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.payment.findFirst({
      where: { id, pharmacyId },
      select: paymentActionSelect,
    });
  },

  findOpenSaleInvoices(
    pharmacyId: string,
    customerId: string,
    db: DbClient = prisma,
  ) {
    return db.saleInvoice.findMany({
      where: {
        pharmacyId,
        customerId,
        status: InvoiceStatus.FINALIZED,
        balanceDue: { gt: 0 },
      },
      select: {
        id: true,
        invoiceNumber: true,
        invoiceDate: true,
        totalAmount: true,
        balanceDue: true,
      },
      orderBy: { invoiceDate: 'asc' },
    });
  },

  findOpenPurchaseInvoices(
    pharmacyId: string,
    supplierId: string,
    db: DbClient = prisma,
  ) {
    return db.purchaseInvoice.findMany({
      where: {
        pharmacyId,
        supplierId,
        paymentStatus: { in: [PaymentStatus.UNPAID, PaymentStatus.PARTIAL] },
      },
      select: {
        id: true,
        supplierInvoiceNumber: true,
        invoiceDate: true,
        totalAmount: true,
        paidAmount: true,
      },
      orderBy: { invoiceDate: 'asc' },
    });
  },

  createPayment(
    data: {
      pharmacyId: string;
      direction: PaymentDirection;
      customerId?: string;
      supplierId?: string;
      mode: PaymentMode;
      amount: number;
      allocatedAmount: number;
      unallocatedAmount: number;
      referenceNumber?: string;
      notes?: string;
      createdById: string;
      allocations: Array<{
        saleInvoiceId?: string;
        purchaseInvoiceId?: string;
        allocatedAmount: number;
      }>;
    },
    db: DbClient = prisma,
  ) {
    return db.payment.create({
      data: {
        pharmacyId: data.pharmacyId,
        direction: data.direction,
        customerId: data.customerId,
        supplierId: data.supplierId,
        mode: data.mode,
        amount: data.amount,
        allocatedAmount: data.allocatedAmount,
        unallocatedAmount: data.unallocatedAmount,
        referenceNumber: data.referenceNumber,
        notes: data.notes,
        createdById: data.createdById,
        allocations: { create: data.allocations },
      },
      select: paymentListSelect,
    });
  },

  addAllocations(
    paymentId: string,
    pharmacyId: string,
    allocatedAmount: number,
    unallocatedAmount: number,
    allocations: Array<{
      saleInvoiceId?: string;
      purchaseInvoiceId?: string;
      allocatedAmount: number;
    }>,
    db: DbClient = prisma,
  ) {
    return db.payment.update({
      where: { id: paymentId, pharmacyId },
      data: {
        allocatedAmount,
        unallocatedAmount,
        allocations: { create: allocations },
      },
      select: paymentListSelect,
    });
  },

  updateMetadata(
    paymentId: string,
    pharmacyId: string,
    data: {
      mode?: PaymentMode;
      referenceNumber?: string | null;
      notes?: string | null;
    },
    db: DbClient = prisma,
  ) {
    return db.payment.update({
      where: { id: paymentId, pharmacyId },
      data,
      select: paymentListSelect,
    });
  },
};
