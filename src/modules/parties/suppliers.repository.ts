import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';
import type { SupplierInput, UpdateSupplierInput } from './suppliers.schema.js';

function buildSupplierWhere(
  pharmacyId: string,
  options: { query?: string; includeInactive?: boolean },
): Prisma.SupplierWhereInput {
  const q = options.query?.trim() ?? '';
  return {
    pharmacyId,
    ...(options.includeInactive ? {} : { isActive: true }),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { contactPerson: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q } },
            { gstin: { contains: q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}

export const suppliersRepository = {
  search(
    pharmacyId: string,
    options: { query?: string; includeInactive?: boolean; skip?: number; take?: number },
    db: DbClient = prisma,
  ) {
    return db.supplier.findMany({
      where: buildSupplierWhere(pharmacyId, options),
      orderBy: { name: 'asc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      ...(options.take !== undefined ? { take: options.take } : {}),
    });
  },

  countSearch(
    pharmacyId: string,
    options: { query?: string; includeInactive?: boolean },
    db: DbClient = prisma,
  ) {
    return db.supplier.count({ where: buildSupplierWhere(pharmacyId, options) });
  },

  findByIdInPharmacy(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.supplier.findFirst({ where: { id, pharmacyId } });
  },

  create(pharmacyId: string, data: SupplierInput, db: DbClient = prisma) {
    return db.supplier.create({
      data: {
        ...data,
        currentBalance: data.openingBalance,
        pharmacyId,
      },
    });
  },

  update(
    id: string,
    pharmacyId: string,
    data: UpdateSupplierInput & { currentBalanceDelta?: number },
    db: DbClient = prisma,
  ) {
    const { currentBalanceDelta, ...fields } = data;
    return db.supplier.update({
      where: { id, pharmacyId },
      data: {
        ...fields,
        ...(currentBalanceDelta && currentBalanceDelta !== 0
          ? { currentBalance: { increment: currentBalanceDelta } }
          : {}),
      },
    });
  },

  adjustBalance(id: string, pharmacyId: string, delta: number, db: DbClient = prisma) {
    return db.supplier.update({
      where: { id, pharmacyId },
      data: { currentBalance: { increment: delta } },
    });
  },

  async findLedgerTransactions(
    supplierId: string,
    pharmacyId: string,
    db: DbClient = prisma,
  ) {
    const [purchases, returns, payments] = await Promise.all([
      db.purchaseInvoice.findMany({
        where: { supplierId, pharmacyId },
        orderBy: { invoiceDate: 'desc' },
      }),
      db.purchaseReturn.findMany({
        where: { supplierId, pharmacyId },
        orderBy: { returnDate: 'desc' },
      }),
      db.payment.findMany({
        where: { supplierId, pharmacyId, direction: 'SUPPLIER_PAYMENT' },
        orderBy: { paymentDate: 'desc' },
      }),
    ]);

    return { purchases, returns, payments };
  },
};
