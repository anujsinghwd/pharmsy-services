import { InvoiceStatus, type Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';

function buildPurchasesReportWhere(
  pharmacyId: string,
  options: {
    from: Date;
    to: Date;
    supplierId?: string;
    medicineId?: string;
  },
): Prisma.PurchaseInvoiceWhereInput {
  return {
    pharmacyId,
    invoiceDate: { gte: options.from, lte: options.to },
    ...(options.supplierId ? { supplierId: options.supplierId } : {}),
    ...(options.medicineId
      ? { items: { some: { medicineId: options.medicineId } } }
      : {}),
  };
}

function buildMovementsReportWhere(
  pharmacyId: string,
  options: { from: Date; to: Date; medicineId?: string },
): Prisma.StockMovementWhereInput {
  return {
    pharmacyId,
    createdAt: { gte: options.from, lte: options.to },
    ...(options.medicineId ? { medicineId: options.medicineId } : {}),
  };
}

export const reportsRepository = {
  findSalesReport(
    pharmacyId: string,
    options: {
      from: Date;
      to: Date;
      customerId?: string;
      medicineId?: string;
    },
    db: DbClient = prisma,
  ) {
    return db.saleInvoice.findMany({
      where: {
        pharmacyId,
        invoiceDate: { gte: options.from, lte: options.to },
        ...(options.customerId ? { customerId: options.customerId } : {}),
        ...(options.medicineId
          ? { items: { some: { medicineId: options.medicineId } } }
          : {}),
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        items: {
          select: {
            id: true,
            medicineId: true,
            baseUnitsSold: true,
            lineTotal: true,
            medicine: { select: { name: true, code: true } },
          },
        },
      },
      orderBy: { invoiceDate: 'desc' },
      take: 500,
    });
  },

  findPurchasesReport(
    pharmacyId: string,
    options: {
      from: Date;
      to: Date;
      supplierId?: string;
      medicineId?: string;
      skip?: number;
      take?: number;
    },
    db: DbClient = prisma,
  ) {
    return db.purchaseInvoice.findMany({
      where: buildPurchasesReportWhere(pharmacyId, options),
      include: {
        supplier: { select: { id: true, name: true, phone: true } },
        items: {
          select: {
            id: true,
            medicineId: true,
            qtyBaseUnits: true,
            freeQtyBaseUnits: true,
            lineTotal: true,
          },
        },
      },
      orderBy: { invoiceDate: 'desc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      take: options.take ?? 500,
    });
  },

  countPurchasesReport(
    pharmacyId: string,
    options: {
      from: Date;
      to: Date;
      supplierId?: string;
      medicineId?: string;
    },
    db: DbClient = prisma,
  ) {
    return db.purchaseInvoice.count({
      where: buildPurchasesReportWhere(pharmacyId, options),
    });
  },

  findMovementsReport(
    pharmacyId: string,
    options: {
      from: Date;
      to: Date;
      medicineId?: string;
      skip?: number;
      take?: number;
    },
    db: DbClient = prisma,
  ) {
    return db.stockMovement.findMany({
      where: buildMovementsReportWhere(pharmacyId, options),
      include: {
        medicine: { select: { id: true, name: true, code: true, baseUnit: true } },
        batch: { select: { id: true, batchNumber: true, expiryDate: true } },
        createdBy: { select: { id: true, fullName: true, role: true } },
      },
      orderBy: { createdAt: 'desc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      take: options.take ?? 500,
    });
  },

  countMovementsReport(
    pharmacyId: string,
    options: { from: Date; to: Date; medicineId?: string },
    db: DbClient = prisma,
  ) {
    return db.stockMovement.count({
      where: buildMovementsReportWhere(pharmacyId, options),
    });
  },

  async findOutstandingBalances(
    pharmacyId: string,
    options: { customerId?: string; supplierId?: string } = {},
    db: DbClient = prisma,
  ) {
    const [customers, suppliers] = await Promise.all([
      db.customer.findMany({
        where: {
          pharmacyId,
          currentBalance: { gt: 0 },
          ...(options.customerId ? { id: options.customerId } : {}),
        },
        orderBy: { currentBalance: 'desc' },
      }),
      db.supplier.findMany({
        where: {
          pharmacyId,
          currentBalance: { gt: 0 },
          ...(options.supplierId ? { id: options.supplierId } : {}),
        },
        orderBy: { currentBalance: 'desc' },
      }),
    ]);

    return { customers, suppliers };
  },

  async findCashAndPaymentsReport(
    pharmacyId: string,
    from: Date,
    to: Date,
    db: DbClient = prisma,
  ) {
    const [payments, salesAgg, cashRefunds, registers] = await Promise.all([
      db.payment.findMany({
        where: {
          pharmacyId,
          paymentDate: { gte: from, lte: to },
        },
        include: {
          customer: { select: { name: true } },
          supplier: { select: { name: true } },
        },
        orderBy: { paymentDate: 'desc' },
      }),
      db.saleInvoice.aggregate({
        where: {
          pharmacyId,
          status: InvoiceStatus.FINALIZED,
          invoiceDate: { gte: from, lte: to },
        },
        _sum: { totalAmount: true, balanceDue: true },
        _count: true,
      }),
      db.salesReturn.aggregate({
        where: {
          pharmacyId,
          returnDate: { gte: from, lte: to },
        },
        _sum: { totalAmount: true },
      }),
      db.dailyCashRegister.findMany({
        where: {
          pharmacyId,
          businessDate: { gte: from, lte: to },
        },
        include: { closedBy: { select: { fullName: true } } },
        orderBy: { businessDate: 'desc' },
      }),
    ]);

    return { payments, salesAgg, cashRefunds, registers };
  },
};
