import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';
import type { UpdateCustomerInput } from './customers.schema.js';

export const customerSafeSelect = {
  id: true,
  pharmacyId: true,
  name: true,
  phone: true,
  email: true,
  address: true,
  defaultDiscountPct: true,
  isCreditAllowed: true,
  creditLimit: true,
  openingBalance: true,
  currentBalance: true,
  isDefaultCash: true,
  aadhaarLast4: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CustomerSelect;

export const customerPosSelect = {
  id: true,
  name: true,
  phone: true,
  defaultDiscountPct: true,
  isCreditAllowed: true,
  creditLimit: true,
  currentBalance: true,
  isDefaultCash: true,
} satisfies Prisma.CustomerSelect;

function buildCustomerWhere(
  pharmacyId: string,
  options: { query?: string; includeInactive?: boolean },
): Prisma.CustomerWhereInput {
  const q = options.query?.trim() ?? '';
  return {
    pharmacyId,
    ...(options.includeInactive ? {} : { isActive: true }),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q } },
          ],
        }
      : {}),
  };
}

export const customersRepository = {
  search(
    pharmacyId: string,
    options: { query?: string; includeInactive?: boolean; skip?: number; take?: number },
    db: DbClient = prisma,
  ) {
    return db.customer.findMany({
      where: buildCustomerWhere(pharmacyId, options),
      select: customerSafeSelect,
      orderBy: [{ isDefaultCash: 'desc' }, { name: 'asc' }],
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      ...(options.take !== undefined ? { take: options.take } : {}),
    });
  },

  searchForPos(
    pharmacyId: string,
    options: { query?: string; limit?: number },
    db: DbClient = prisma,
  ) {
    const take = Math.max(1, Math.min(options.limit ?? 10, 25));
    return db.customer.findMany({
      where: buildCustomerWhere(pharmacyId, { query: options.query, includeInactive: false }),
      select: customerPosSelect,
      orderBy: [{ isDefaultCash: 'desc' }, { name: 'asc' }],
      take,
    });
  },

  countSearch(
    pharmacyId: string,
    options: { query?: string; includeInactive?: boolean },
    db: DbClient = prisma,
  ) {
    return db.customer.count({ where: buildCustomerWhere(pharmacyId, options) });
  },

  findByIdInPharmacy(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.customer.findFirst({
      where: { id, pharmacyId },
      select: customerSafeSelect,
    });
  },

  findDefaultCashCustomer(pharmacyId: string, db: DbClient = prisma) {
    return db.customer.findFirst({
      where: { pharmacyId, isDefaultCash: true },
      select: customerSafeSelect,
    });
  },

  create(
    data: {
      pharmacyId: string;
      name: string;
      phone?: string;
      email?: string;
      address?: string;
      defaultDiscountPct: number;
      isCreditAllowed: boolean;
      creditLimit: number;
      openingBalance: number;
      currentBalance: number;
      isDefaultCash?: boolean;
      aadhaarEncrypted?: string | null;
      aadhaarLast4?: string | null;
      aadhaarHash?: string | null;
    },
    db: DbClient = prisma,
  ) {
    return db.customer.create({ data, select: customerSafeSelect });
  },

  update(
    id: string,
    pharmacyId: string,
    data: Omit<UpdateCustomerInput, 'aadhaarNumber'> & {
      currentBalanceDelta?: number;
      aadhaarEncrypted?: string | null;
      aadhaarLast4?: string | null;
      aadhaarHash?: string | null;
    },
    db: DbClient = prisma,
  ) {
    const { currentBalanceDelta, ...fields } = data;
    return db.customer.update({
      where: { id, pharmacyId },
      data: {
        ...fields,
        ...(currentBalanceDelta && currentBalanceDelta !== 0
          ? { currentBalance: { increment: currentBalanceDelta } }
          : {}),
      },
      select: customerSafeSelect,
    });
  },

  adjustBalance(id: string, pharmacyId: string, delta: number, db: DbClient = prisma) {
    return db.customer.update({
      where: { id, pharmacyId },
      data: { currentBalance: { increment: delta } },
    });
  },

  async findLedgerTransactions(
    customerId: string,
    pharmacyId: string,
    db: DbClient = prisma,
  ) {
    const [sales, returns, receipts] = await Promise.all([
      db.saleInvoice.findMany({
        where: { customerId, pharmacyId },
        orderBy: { invoiceDate: 'desc' },
      }),
      db.salesReturn.findMany({
        where: { customerId, pharmacyId },
        orderBy: { returnDate: 'desc' },
      }),
      db.payment.findMany({
        where: { customerId, pharmacyId, direction: 'CUSTOMER_RECEIPT' },
        orderBy: { paymentDate: 'desc' },
      }),
    ]);

    return { sales, returns, receipts };
  },
};
