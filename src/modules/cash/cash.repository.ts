import { InvoiceStatus, PaymentMode } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';

export const cashRepository = {
  findRegisterByDate(
    pharmacyId: string,
    businessDate: Date,
    db: DbClient = prisma,
  ) {
    return db.dailyCashRegister.findUnique({
      where: { pharmacyId_businessDate: { pharmacyId, businessDate } },
      include: { closedBy: { select: { id: true, fullName: true, username: true } } },
    });
  },

  findLatestPriorRegister(
    pharmacyId: string,
    beforeDate: Date,
    db: DbClient = prisma,
  ) {
    return db.dailyCashRegister.findFirst({
      where: {
        pharmacyId,
        businessDate: { lt: beforeDate },
        physicalClosingCash: { not: null },
      },
      orderBy: { businessDate: 'desc' },
    });
  },

  findHistory(
    pharmacyId: string,
    options: { skip?: number; take?: number } = {},
    db: DbClient = prisma,
  ) {
    return db.dailyCashRegister.findMany({
      where: { pharmacyId },
      include: { closedBy: { select: { id: true, fullName: true, username: true } } },
      orderBy: { businessDate: 'desc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      take: options.take ?? 30,
    });
  },

  countHistory(pharmacyId: string, db: DbClient = prisma) {
    return db.dailyCashRegister.count({ where: { pharmacyId } });
  },

  sumSalesInRange(
    pharmacyId: string,
    start: Date,
    end: Date,
    db: DbClient = prisma,
  ) {
    return db.saleInvoice.aggregate({
      where: {
        pharmacyId,
        status: InvoiceStatus.FINALIZED,
        invoiceDate: { gte: start, lt: end },
      },
      _sum: { totalAmount: true, balanceDue: true },
      _count: true,
    });
  },

  findPaymentsInRange(
    pharmacyId: string,
    start: Date,
    end: Date,
    db: DbClient = prisma,
  ) {
    return db.payment.findMany({
      where: { pharmacyId, paymentDate: { gte: start, lt: end } },
    });
  },

  sumCashRefundsInRange(
    pharmacyId: string,
    start: Date,
    end: Date,
    db: DbClient = prisma,
  ) {
    return db.salesReturn.aggregate({
      where: {
        pharmacyId,
        refundMode: PaymentMode.CASH,
        returnDate: { gte: start, lt: end },
      },
      _sum: { totalAmount: true },
    });
  },

  upsertRegister(
    data: {
      pharmacyId: string;
      businessDate: Date;
      openingCash: number;
      cashSales: number;
      upiSales: number;
      cardSales: number;
      bankSales: number;
      cashRefunds: number;
      cashReceipts: number;
      supplierCashPayments: number;
      expectedClosingCash: number;
      physicalClosingCash: number;
      cashDifference: number;
      discrepancyReason?: string;
      closedById: string;
    },
    db: DbClient = prisma,
  ) {
    const now = new Date();
    return db.dailyCashRegister.upsert({
      where: {
        pharmacyId_businessDate: {
          pharmacyId: data.pharmacyId,
          businessDate: data.businessDate,
        },
      },
      create: { ...data, closedAt: now },
      update: {
        openingCash: data.openingCash,
        cashSales: data.cashSales,
        upiSales: data.upiSales,
        cardSales: data.cardSales,
        bankSales: data.bankSales,
        cashRefunds: data.cashRefunds,
        cashReceipts: data.cashReceipts,
        supplierCashPayments: data.supplierCashPayments,
        expectedClosingCash: data.expectedClosingCash,
        physicalClosingCash: data.physicalClosingCash,
        cashDifference: data.cashDifference,
        discrepancyReason: data.discrepancyReason ?? null,
        closedById: data.closedById,
        closedAt: now,
      },
      include: { closedBy: { select: { id: true, fullName: true, username: true } } },
    });
  },
};
