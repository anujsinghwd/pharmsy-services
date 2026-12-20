import type { PaymentStatus, Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';

const purchaseDetailSelect = {
  id: true,
  supplierId: true,
  supplierInvoiceNumber: true,
  invoiceDate: true,
  subtotal: true,
  discountAmount: true,
  gstAmount: true,
  totalAmount: true,
  paidAmount: true,
  paymentStatus: true,
  notes: true,
  supplier: {
    select: {
      id: true,
      name: true,
      phone: true,
      gstin: true,
      address: true,
    },
  },
  items: {
    select: {
      id: true,
      medicineId: true,
      batchId: true,
      qtyBaseUnits: true,
      freeQtyBaseUnits: true,
      purchasePrice: true,
      mrp: true,
      discountPct: true,
      gstRate: true,
      gstAmount: true,
      lineTotal: true,
      medicine: {
        select: {
          id: true,
          name: true,
          code: true,
          baseUnit: true,
          sellingUnit: true,
          conversionFactor: true,
        },
      },
      batch: {
        select: {
          batchNumber: true,
          expiryDate: true,
          sellingPrice: true,
          availableQtyBaseUnits: true,
        },
      },
    },
  },
} satisfies Prisma.PurchaseInvoiceSelect;

const purchaseSummarySelect = {
  id: true,
  invoiceDate: true,
  supplierInvoiceNumber: true,
  supplier: {
    select: {
      id: true,
      name: true,
    },
  },
  gstAmount: true,
  totalAmount: true,
  paidAmount: true,
  paymentStatus: true,
  _count: {
    select: {
      items: true,
    },
  },
} satisfies Prisma.PurchaseInvoiceSelect;

export interface PreparedPurchaseItem {
  medicineId: string;
  batchId: string;
  qtyBaseUnits: number;
  freeQtyBaseUnits: number;
  purchasePrice: number;
  mrp: number;
  discountPct: number;
  gstRate: number;
  gstAmount: number;
  lineTotal: number;
}

function buildPurchaseWhere(
  pharmacyId: string,
  options: { query?: string; supplierId?: string },
): Prisma.PurchaseInvoiceWhereInput {
  const q = options.query?.trim() ?? '';
  return {
    pharmacyId,
    ...(options.supplierId ? { supplierId: options.supplierId } : {}),
    ...(q
      ? {
          OR: [
            { supplierInvoiceNumber: { contains: q, mode: 'insensitive' } },
            { supplier: { name: { contains: q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
}

function buildPurchaseReturnWhere(
  pharmacyId: string,
  query?: string,
): Prisma.PurchaseReturnWhereInput {
  const q = query?.trim() ?? '';
  return {
    pharmacyId,
    ...(q
      ? {
          OR: [
            { returnNumber: { contains: q, mode: 'insensitive' } },
            { supplier: { name: { contains: q, mode: 'insensitive' } } },
            {
              purchaseInvoice: {
                supplierInvoiceNumber: { contains: q, mode: 'insensitive' },
              },
            },
          ],
        }
      : {}),
  };
}

export const purchasesRepository = {
  findAll(
    pharmacyId: string,
    options: { query?: string; supplierId?: string; skip?: number; take?: number } = {},
    db: DbClient = prisma,
  ) {
    return db.purchaseInvoice.findMany({
      where: buildPurchaseWhere(pharmacyId, options),
      select: purchaseDetailSelect,
      orderBy: { invoiceDate: 'desc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      take: options.take ?? 100,
    });
  },

  findSummaryList(
    pharmacyId: string,
    options: { query?: string; supplierId?: string; skip?: number; take?: number } = {},
    db: DbClient = prisma,
  ) {
    return db.purchaseInvoice.findMany({
      where: buildPurchaseWhere(pharmacyId, options),
      select: purchaseSummarySelect,
      orderBy: { invoiceDate: 'desc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      take: options.take ?? 15,
    });
  },

  aggregateSummary(
    pharmacyId: string,
    options: { query?: string; supplierId?: string } = {},
    db: DbClient = prisma,
  ) {
    return db.purchaseInvoice.aggregate({
      where: buildPurchaseWhere(pharmacyId, options),
      _count: { _all: true },
      _sum: {
        gstAmount: true,
        totalAmount: true,
        paidAmount: true,
      },
    });
  },

  countAll(
    pharmacyId: string,
    options: { query?: string; supplierId?: string } = {},
    db: DbClient = prisma,
  ) {
    return db.purchaseInvoice.count({ where: buildPurchaseWhere(pharmacyId, options) });
  },

  findByIdInPharmacy(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.purchaseInvoice.findFirst({
      where: { id, pharmacyId },
      select: purchaseDetailSelect,
    });
  },

  findDuplicateInvoice(
    pharmacyId: string,
    supplierId: string,
    supplierInvoiceNumber: string,
    db: DbClient = prisma,
  ) {
    return db.purchaseInvoice.findFirst({
      where: { pharmacyId, supplierId, supplierInvoiceNumber },
    });
  },

  findByIdForSupplier(
    id: string,
    pharmacyId: string,
    supplierId: string,
    db: DbClient = prisma,
  ) {
    return db.purchaseInvoice.findFirst({
      where: { id, pharmacyId, supplierId },
    });
  },

  createInvoice(
    data: {
      pharmacyId: string;
      supplierId: string;
      supplierInvoiceNumber: string;
      invoiceDate: Date;
      subtotal: number;
      discountAmount: number;
      gstAmount: number;
      totalAmount: number;
      paymentStatus: PaymentStatus;
      notes?: string;
      createdById: string;
      items: PreparedPurchaseItem[];
    },
    db: DbClient = prisma,
  ) {
    return db.purchaseInvoice.create({
      data: {
        pharmacyId: data.pharmacyId,
        supplierId: data.supplierId,
        supplierInvoiceNumber: data.supplierInvoiceNumber,
        invoiceDate: data.invoiceDate,
        subtotal: data.subtotal,
        discountAmount: data.discountAmount,
        gstAmount: data.gstAmount,
        totalAmount: data.totalAmount,
        paymentStatus: data.paymentStatus,
        notes: data.notes,
        createdById: data.createdById,
        items: { create: data.items },
      },
      select: purchaseDetailSelect,
    });
  },

  async replaceInvoiceWithItems(
    id: string,
    pharmacyId: string,
    data: {
      supplierId: string;
      supplierInvoiceNumber: string;
      invoiceDate: Date;
      subtotal: number;
      discountAmount: number;
      gstAmount: number;
      totalAmount: number;
      paymentStatus: PaymentStatus;
      notes?: string;
      items: PreparedPurchaseItem[];
    },
    db: DbClient = prisma,
  ) {
    await db.purchaseItem.deleteMany({
      where: { purchaseInvoiceId: id, purchaseInvoice: { pharmacyId } },
    });
    return db.purchaseInvoice.update({
      where: { id, pharmacyId },
      data: {
        supplierId: data.supplierId,
        supplierInvoiceNumber: data.supplierInvoiceNumber,
        invoiceDate: data.invoiceDate,
        subtotal: data.subtotal,
        discountAmount: data.discountAmount,
        gstAmount: data.gstAmount,
        totalAmount: data.totalAmount,
        paymentStatus: data.paymentStatus,
        notes: data.notes,
        items: { create: data.items },
      },
      select: purchaseDetailSelect,
    });
  },

  updateInvoicePayment(
    id: string,
    pharmacyId: string,
    paidAmount: number,
    paymentStatus: PaymentStatus,
    db: DbClient = prisma,
  ) {
    return db.purchaseInvoice.update({
      where: { id, pharmacyId },
      data: { paidAmount, paymentStatus },
    });
  },

  findReturns(
    pharmacyId: string,
    query?: string,
    options: { skip?: number; take?: number } = {},
    db: DbClient = prisma,
  ) {
    return db.purchaseReturn.findMany({
      where: buildPurchaseReturnWhere(pharmacyId, query),
      include: {
        supplier: { select: { id: true, name: true, phone: true } },
        purchaseInvoice: {
          select: { id: true, supplierInvoiceNumber: true, invoiceDate: true },
        },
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
    return db.purchaseReturn.count({
      where: buildPurchaseReturnWhere(pharmacyId, query),
    });
  },

  findReturnItemsForPurchase(
    purchaseInvoiceId: string,
    pharmacyId: string,
    db: DbClient = prisma,
  ) {
    return db.purchaseReturnItem.findMany({
      where: { purchaseReturn: { purchaseInvoiceId, pharmacyId } },
      select: { batchId: true, qtyBaseUnits: true },
    });
  },

  createPurchaseReturn(
    data: {
      pharmacyId: string;
      supplierId: string;
      purchaseInvoiceId?: string;
      returnNumber: string;
      reason: string;
      totalAmount: number;
      createdById: string;
      items: Array<{
        batchId: string;
        qtyBaseUnits: number;
        unitPrice: number;
        lineTotal: number;
      }>;
    },
    db: DbClient = prisma,
  ) {
    return db.purchaseReturn.create({
      data: {
        pharmacyId: data.pharmacyId,
        supplierId: data.supplierId,
        purchaseInvoiceId: data.purchaseInvoiceId,
        returnNumber: data.returnNumber,
        reason: data.reason,
        totalAmount: data.totalAmount,
        createdById: data.createdById,
        items: { create: data.items },
      },
      include: { items: true },
    });
  },
};
