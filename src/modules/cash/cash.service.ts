import { PaymentDirection, PaymentMode } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';
import { runPaginatedQuery, type PaginationParams } from '../../lib/pagination.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { cashRepository } from './cash.repository.js';
import type { CloseCashInput } from './cash.schema.js';

function getDayBounds(dateInput?: string) {
  const date = dateInput ? new Date(dateInput) : new Date();
  const start = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const end = new Date(start.getTime() + 86_400_000);
  return { start, end };
}

async function computeDayTotals(
  pharmacyId: string,
  start: Date,
  end: Date,
  db?: DbClient,
) {
  const [salesAgg, payments, cashRefundsAgg] = await Promise.all([
    cashRepository.sumSalesInRange(pharmacyId, start, end, db),
    cashRepository.findPaymentsInRange(pharmacyId, start, end, db),
    cashRepository.sumCashRefundsInRange(pharmacyId, start, end, db),
  ]);

  let cashReceipts = 0;
  let upiReceipts = 0;
  let cardReceipts = 0;
  let bankReceipts = 0;
  let supplierCashPayments = 0;

  for (const p of payments) {
    const amt = Number(p.amount);
    if (p.direction === PaymentDirection.CUSTOMER_RECEIPT) {
      if (p.mode === PaymentMode.CASH) cashReceipts += amt;
      if (p.mode === PaymentMode.UPI) upiReceipts += amt;
      if (p.mode === PaymentMode.CARD) cardReceipts += amt;
      if (p.mode === PaymentMode.BANK) bankReceipts += amt;
    } else if (
      p.direction === PaymentDirection.SUPPLIER_PAYMENT &&
      p.mode === PaymentMode.CASH
    ) {
      supplierCashPayments += amt;
    }
  }

  return {
    dailySalesTotal: Number(salesAgg._sum.totalAmount ?? 0),
    dailySalesCount: salesAgg._count,
    dailyCreditPending: Number(salesAgg._sum.balanceDue ?? 0),
    cashReceipts: Number(cashReceipts.toFixed(2)),
    upiReceipts: Number(upiReceipts.toFixed(2)),
    cardReceipts: Number(cardReceipts.toFixed(2)),
    bankReceipts: Number(bankReceipts.toFixed(2)),
    supplierCashPayments: Number(supplierCashPayments.toFixed(2)),
    cashRefunds: Number(cashRefundsAgg._sum.totalAmount ?? 0),
  };
}

export const cashService = {
  async getDailySummary(pharmacyId: string, dateInput?: string) {
    const { start, end } = getDayBounds(dateInput);
    const [register, priorRegister, totals] = await Promise.all([
      cashRepository.findRegisterByDate(pharmacyId, start),
      cashRepository.findLatestPriorRegister(pharmacyId, start),
      computeDayTotals(pharmacyId, start, end),
    ]);

    const openingCash = register
      ? Number(register.openingCash)
      : Number(priorRegister?.physicalClosingCash ?? 0);

    const expectedClosingCash = Number(
      (
        openingCash +
        totals.cashReceipts -
        totals.cashRefunds -
        totals.supplierCashPayments
      ).toFixed(2),
    );

    return {
      businessDate: start.toISOString().slice(0, 10),
      openingCash,
      ...totals,
      expectedClosingCash,
      physicalClosingCash:
        register?.physicalClosingCash !== null &&
        register?.physicalClosingCash !== undefined
          ? Number(register.physicalClosingCash)
          : null,
      cashDifference:
        register?.cashDifference !== null && register?.cashDifference !== undefined
          ? Number(register.cashDifference)
          : null,
      discrepancyReason: register?.discrepancyReason ?? null,
      closedAt: register?.closedAt ?? null,
      closedBy: register?.closedBy ?? null,
    };
  },

  listHistory(pharmacyId: string) {
    return cashRepository.findHistory(pharmacyId);
  },

  listHistoryPaginated(pharmacyId: string, pagination: PaginationParams) {
    return runPaginatedQuery(
      () => cashRepository.countHistory(pharmacyId),
      (skip, take) => cashRepository.findHistory(pharmacyId, { skip, take }),
      pagination,
    );
  },

  async closeRegister(pharmacyId: string, actorId: string, input: CloseCashInput) {
    const { start, end } = getDayBounds(input.date);

    return prisma.$transaction(async (tx) => {
      const totals = await computeDayTotals(pharmacyId, start, end, tx);
      const expectedClosingCash = Number(
        (
          input.openingCash +
          totals.cashReceipts -
          totals.cashRefunds -
          totals.supplierCashPayments
        ).toFixed(2),
      );
      const cashDifference = Number(
        (input.physicalClosingCash - expectedClosingCash).toFixed(2),
      );

      // PRD 5.11: Differences should be recorded with an explanation
      if (
        cashDifference !== 0 &&
        (!input.discrepancyReason || input.discrepancyReason.trim().length < 3)
      ) {
        throw new AppError(
          400,
          'An explanation is required when physical closing cash differs from expected cash',
        );
      }

      const record = await cashRepository.upsertRegister(
        {
          pharmacyId,
          businessDate: start,
          openingCash: input.openingCash,
          cashSales: totals.cashReceipts,
          upiSales: totals.upiReceipts,
          cardSales: totals.cardReceipts,
          bankSales: totals.bankReceipts,
          cashRefunds: totals.cashRefunds,
          cashReceipts: totals.cashReceipts,
          supplierCashPayments: totals.supplierCashPayments,
          expectedClosingCash,
          physicalClosingCash: input.physicalClosingCash,
          cashDifference,
          discrepancyReason: input.discrepancyReason,
          closedById: actorId,
        },
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'DailyCashRegister',
          entityId: record.id,
          action: 'CLOSE_CASH_REGISTER',
          performedById: actorId,
          newValues: {
            expectedClosingCash,
            physicalClosingCash: input.physicalClosingCash,
            cashDifference,
          },
          reason: input.discrepancyReason,
        },
        tx,
      );

      return record;
    });
  },
};
