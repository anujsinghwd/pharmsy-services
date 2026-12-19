import { InvoiceStatus, PaymentMode } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';

export const dashboardRepository = {
  async fetchMetricsInputs(
    pharmacyId: string,
    todayStart: Date,
    tomorrowStart: Date,
    now: Date,
    db: DbClient = prisma,
  ) {
    const [
      todaySalesAgg,
      todayPurchasesAgg,
      customerReceivableAgg,
      supplierPayableAgg,
      todayPayments,
      todayCashRefundsAgg,
      batches,
      medicines,
    ] = await Promise.all([
      db.saleInvoice.aggregate({
        where: {
          pharmacyId,
          status: InvoiceStatus.FINALIZED,
          invoiceDate: { gte: todayStart, lt: tomorrowStart },
        },
        _sum: { totalAmount: true },
        _count: true,
      }),
      db.purchaseInvoice.aggregate({
        where: {
          pharmacyId,
          invoiceDate: { gte: todayStart, lt: tomorrowStart },
        },
        _sum: { totalAmount: true },
        _count: true,
      }),
      db.customer.aggregate({
        where: { pharmacyId, currentBalance: { gt: 0 } },
        _sum: { currentBalance: true },
      }),
      db.supplier.aggregate({
        where: { pharmacyId, currentBalance: { gt: 0 } },
        _sum: { currentBalance: true },
      }),
      db.payment.findMany({
        where: {
          pharmacyId,
          paymentDate: { gte: todayStart, lt: tomorrowStart },
        },
      }),
      db.salesReturn.aggregate({
        where: {
          pharmacyId,
          refundMode: PaymentMode.CASH,
          returnDate: { gte: todayStart, lt: tomorrowStart },
        },
        _sum: { totalAmount: true },
      }),
      db.medicineBatch.findMany({
        where: { pharmacyId, availableQtyBaseUnits: { gt: 0 }, isActive: true },
        include: {
          medicine: {
            select: {
              id: true,
              name: true,
              code: true,
              baseUnit: true,
              conversionFactor: true,
            },
          },
        },
        orderBy: { expiryDate: 'asc' },
      }),
      db.medicine.findMany({
        where: { pharmacyId, isActive: true },
        include: {
          batches: {
            where: { pharmacyId, availableQtyBaseUnits: { gt: 0 }, expiryDate: { gt: now } },
            select: { availableQtyBaseUnits: true },
          },
        },
      }),
    ]);

    return {
      todaySalesAgg,
      todayPurchasesAgg,
      customerReceivableAgg,
      supplierPayableAgg,
      todayPayments,
      todayCashRefundsAgg,
      batches,
      medicines,
    };
  },
};
