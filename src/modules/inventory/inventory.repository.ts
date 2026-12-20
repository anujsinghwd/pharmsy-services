import type { MovementType, Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';

export interface LockedBatchRow {
  id: string;
  expiryDate: Date;
  availableQtyBaseUnits: number;
  sellingPrice: string;
  batchNumber: string;
}

const batchListSelect = {
  id: true,
  medicineId: true,
  batchNumber: true,
  mfgDate: true,
  expiryDate: true,
  purchasePrice: true,
  mrp: true,
  sellingPrice: true,
  availableQtyBaseUnits: true,
  nonSellableQtyBaseUnits: true,
  medicine: {
    select: {
      id: true,
      name: true,
      code: true,
      baseUnit: true,
      sellingUnit: true,
      conversionFactor: true,
      isActive: true,
    },
  },
} satisfies Prisma.MedicineBatchSelect;

const medicineStockSelect = {
  id: true,
  code: true,
  name: true,
  genericSalt: true,
  manufacturer: true,
  baseUnit: true,
  sellingUnit: true,
  conversionFactor: true,
  minStockLevel: true,
  batches: {
    select: {
      availableQtyBaseUnits: true,
      nonSellableQtyBaseUnits: true,
      expiryDate: true,
      purchasePrice: true,
    },
    orderBy: { expiryDate: 'asc' },
  },
} satisfies Prisma.MedicineSelect;

const movementListSelect = {
  id: true,
  movementType: true,
  qtyChangeBaseUnits: true,
  balanceAfterBaseUnits: true,
  referenceType: true,
  referenceId: true,
  reason: true,
  createdAt: true,
  medicine: {
    select: {
      name: true,
      baseUnit: true,
    },
  },
  batch: {
    select: {
      batchNumber: true,
    },
  },
  createdBy: {
    select: {
      fullName: true,
      role: true,
    },
  },
} satisfies Prisma.StockMovementSelect;

const openingStockMedicineSelect = {
  id: true,
  code: true,
  name: true,
  genericSalt: true,
  dosageForm: true,
  baseUnit: true,
  sellingUnit: true,
  conversionFactor: true,
  gstRate: true,
  mrp: true,
  defaultPurchasePrice: true,
  defaultSellingPrice: true,
} satisfies Prisma.MedicineSelect;

function buildBatchesWhere(
  pharmacyId: string,
  options: {
    filter?: string;
    query?: string;
    now: Date;
    nearExpiryCutoff: Date;
  },
): Prisma.MedicineBatchWhereInput {
  const q = options.query?.trim() ?? '';
  return {
    pharmacyId,
    isActive: true,
    ...(options.filter === 'expired'
      ? { expiryDate: { lte: options.now }, availableQtyBaseUnits: { gt: 0 } }
      : {}),
    ...(options.filter === 'near-expiry'
      ? {
          expiryDate: { gt: options.now, lte: options.nearExpiryCutoff },
          availableQtyBaseUnits: { gt: 0 },
        }
      : {}),
    ...(q
      ? {
          OR: [
            { batchNumber: { contains: q, mode: 'insensitive' } },
            { medicine: { name: { contains: q, mode: 'insensitive' } } },
            { medicine: { code: { contains: q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
}

function buildMovementsWhere(
  pharmacyId: string,
  options: { medicineId?: string; batchId?: string; types?: MovementType[] },
): Prisma.StockMovementWhereInput {
  return {
    pharmacyId,
    ...(options.medicineId ? { medicineId: options.medicineId } : {}),
    ...(options.batchId ? { batchId: options.batchId } : {}),
    ...(options.types && options.types.length > 0
      ? { movementType: { in: options.types } }
      : {}),
  };
}

export const inventoryRepository = {
  findBatches(
    pharmacyId: string,
    options: {
      filter?: string;
      query?: string;
      now: Date;
      nearExpiryCutoff: Date;
      skip?: number;
      take?: number;
    },
    db: DbClient = prisma,
  ) {
    return db.medicineBatch.findMany({
      where: buildBatchesWhere(pharmacyId, options),
      select: batchListSelect,
      orderBy: { expiryDate: 'asc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      ...(options.take !== undefined ? { take: options.take } : {}),
    });
  },

  countBatches(
    pharmacyId: string,
    options: {
      filter?: string;
      query?: string;
      now: Date;
      nearExpiryCutoff: Date;
    },
    db: DbClient = prisma,
  ) {
    return db.medicineBatch.count({ where: buildBatchesWhere(pharmacyId, options) });
  },

  findMedicineWiseStock(
    pharmacyId: string,
    query?: string,
    db: DbClient = prisma,
  ) {
    const q = query?.trim() ?? '';
    return db.medicine.findMany({
      where: {
        pharmacyId,
        isActive: true,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { code: { contains: q, mode: 'insensitive' } },
                { genericSalt: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        ...medicineStockSelect,
        batches: {
          where: { pharmacyId, isActive: true },
          select: medicineStockSelect.batches.select,
          orderBy: { expiryDate: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    });
  },

  findEligibleBatchesForMedicine(
    pharmacyId: string,
    medicineId: string,
    now: Date,
    db: DbClient = prisma,
  ) {
    return db.medicineBatch.findMany({
      where: {
        pharmacyId,
        medicineId,
        isActive: true,
        availableQtyBaseUnits: { gt: 0 },
        expiryDate: { gt: now },
      },
      orderBy: { expiryDate: 'asc' },
    });
  },

  findBatchByIdInPharmacy(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.medicineBatch.findFirst({ where: { id, pharmacyId } });
  },

  findBatchByUniqueKey(
    pharmacyId: string,
    medicineId: string,
    batchNumber: string,
    db: DbClient = prisma,
  ) {
    return db.medicineBatch.findUnique({
      where: {
        pharmacyId_medicineId_batchNumber: {
          pharmacyId,
          medicineId,
          batchNumber,
        },
      },
    });
  },

  async lockBatchForUpdate(
    batchId: string,
    pharmacyId: string,
    db: DbClient = prisma,
  ): Promise<LockedBatchRow | undefined> {
    const rows = await db.$queryRaw<LockedBatchRow[]>`
      SELECT id, "expiryDate", "availableQtyBaseUnits", "sellingPrice"::text, "batchNumber"
      FROM "MedicineBatch"
      WHERE id = ${batchId} AND "pharmacyId" = ${pharmacyId}
      FOR UPDATE
    `;
    return rows[0];
  },

  createBatch(
    data: {
      pharmacyId: string;
      medicineId: string;
      batchNumber: string;
      mfgDate?: Date;
      expiryDate: Date;
      purchasePrice: number;
      mrp: number;
      sellingPrice: number;
      availableQtyBaseUnits: number;
    },
    db: DbClient = prisma,
  ) {
    return db.medicineBatch.create({ data });
  },

  updateBatch(
    id: string,
    pharmacyId: string,
    data: {
      expiryDate?: Date;
      purchasePrice?: number;
      mrp?: number;
      sellingPrice?: number;
      availableQtyBaseUnits?: number | { increment: number } | { decrement: number };
      nonSellableQtyBaseUnits?: { increment: number };
    },
    db: DbClient = prisma,
  ) {
    return db.medicineBatch.update({ where: { id, pharmacyId }, data });
  },

  createMovement(
    data: {
      pharmacyId: string;
      medicineId: string;
      batchId: string;
      movementType: MovementType;
      qtyChangeBaseUnits: number;
      balanceAfterBaseUnits: number;
      referenceType: string;
      referenceId: string;
      reason?: string;
      createdById: string;
    },
    db: DbClient = prisma,
  ) {
    return db.stockMovement.create({ data });
  },

  findMovements(
    pharmacyId: string,
    options: {
      medicineId?: string;
      batchId?: string;
      types?: MovementType[];
      skip?: number;
      take?: number;
    } = {},
    db: DbClient = prisma,
  ) {
    return db.stockMovement.findMany({
      where: buildMovementsWhere(pharmacyId, options),
      select: movementListSelect,
      orderBy: { createdAt: 'desc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      take: options.take ?? 250,
    });
  },

  countMovements(
    pharmacyId: string,
    options: { medicineId?: string; batchId?: string; types?: MovementType[] } = {},
    db: DbClient = prisma,
  ) {
    return db.stockMovement.count({ where: buildMovementsWhere(pharmacyId, options) });
  },

  searchOpeningStockMedicines(
    pharmacyId: string,
    options: { query?: string; limit?: number } = {},
    db: DbClient = prisma,
  ) {
    const q = options.query?.trim() ?? '';
    const take = Math.max(1, Math.min(options.limit ?? 15, 25));
    return db.medicine.findMany({
      where: {
        pharmacyId,
        isActive: true,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { code: { contains: q, mode: 'insensitive' } },
                { genericSalt: { contains: q, mode: 'insensitive' } },
                { brandName: { contains: q, mode: 'insensitive' } },
                { barcode: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: openingStockMedicineSelect,
      orderBy: { name: 'asc' },
      take,
    });
  },
};
