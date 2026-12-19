import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';
import type { MedicineInput, UpdateMedicineInput } from './medicines.schema.js';

function buildSearchWhere(
  pharmacyId: string,
  options: { query?: string; includeInactive?: boolean },
): Prisma.MedicineWhereInput {
  const q = options.query?.trim() ?? '';
  return {
    pharmacyId,
    ...(options.includeInactive ? {} : { isActive: true }),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { brandName: { contains: q, mode: 'insensitive' } },
            { genericSalt: { contains: q, mode: 'insensitive' } },
            { manufacturer: { contains: q, mode: 'insensitive' } },
            { code: { contains: q, mode: 'insensitive' } },
            { barcode: { contains: q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}

export const medicinesRepository = {
  search(
    pharmacyId: string,
    options: { query?: string; includeInactive?: boolean; skip?: number; take?: number },
    db: DbClient = prisma,
  ) {
    return db.medicine.findMany({
      where: buildSearchWhere(pharmacyId, options),
      include: {
        batches: {
          where: { pharmacyId, availableQtyBaseUnits: { gt: 0 }, isActive: true },
          orderBy: { expiryDate: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      take: options.take ?? 200,
    });
  },

  countSearch(
    pharmacyId: string,
    options: { query?: string; includeInactive?: boolean },
    db: DbClient = prisma,
  ) {
    return db.medicine.count({ where: buildSearchWhere(pharmacyId, options) });
  },

  findByIdInPharmacy(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.medicine.findFirst({ where: { id, pharmacyId } });
  },

  findDetailInPharmacy(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.medicine.findFirst({
      where: { id, pharmacyId },
      include: {
        batches: {
          where: { pharmacyId },
          orderBy: { expiryDate: 'asc' },
        },
      },
    });
  },

  findByCodeInPharmacy(pharmacyId: string, code: string, db: DbClient = prisma) {
    return db.medicine.findFirst({
      where: {
        pharmacyId,
        code: { equals: code, mode: 'insensitive' },
      },
    });
  },

  findAllIdentifiers(pharmacyId: string, db: DbClient = prisma) {
    return db.medicine.findMany({
      where: { pharmacyId },
      select: { code: true, name: true, strength: true, barcode: true },
    });
  },

  async hasBatchesOrTransactions(
    medicineId: string,
    pharmacyId: string,
    db: DbClient = prisma,
  ) {
    const [batches, purchases, sales] = await Promise.all([
      db.medicineBatch.count({ where: { medicineId, pharmacyId } }),
      db.purchaseItem.count({
        where: { medicineId, purchaseInvoice: { pharmacyId } },
      }),
      db.saleItem.count({
        where: { medicineId, saleInvoice: { pharmacyId } },
      }),
    ]);
    return batches > 0 || purchases > 0 || sales > 0;
  },

  create(pharmacyId: string, data: MedicineInput, db: DbClient = prisma) {
    return db.medicine.create({
      data: { ...data, pharmacyId },
    });
  },

  update(id: string, pharmacyId: string, data: UpdateMedicineInput, db: DbClient = prisma) {
    return db.medicine.update({
      where: { id, pharmacyId },
      data,
    });
  },

  createMany(pharmacyId: string, rows: MedicineInput[], db: DbClient = prisma) {
    return db.medicine.createMany({
      data: rows.map((r) => ({ ...r, pharmacyId })),
      skipDuplicates: true,
    });
  },
};
