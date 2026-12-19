import { MovementType } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import {
  paginateArray,
  runPaginatedQuery,
  type PaginationParams,
} from '../../lib/pagination.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { medicinesRepository } from '../medicines/medicines.repository.js';
import { toBaseUnitPrice, toBaseUnits } from '../medicines/unitConversion.js';
import { pharmacyRepository } from '../pharmacy/pharmacy.repository.js';
import { inventoryRepository } from './inventory.repository.js';
import type { AdjustmentInput } from './inventory.schema.js';

export const inventoryService = {
  async listBatches(pharmacyId: string, filter = 'all', query?: string) {
    const pharmacy = await pharmacyRepository.findPharmacyById(pharmacyId);
    const nearExpiryDays = pharmacy?.nearExpiryDays ?? 90;
    const now = new Date();
    const nearExpiryCutoff = new Date(now.getTime() + nearExpiryDays * 86_400_000);

    const batches = await inventoryRepository.findBatches(pharmacyId, {
      filter,
      query,
      now,
      nearExpiryCutoff,
    });

    return batches.map((b) => ({
      ...b,
      isExpired: b.expiryDate <= now,
      isNearExpiry: b.expiryDate > now && b.expiryDate <= nearExpiryCutoff,
    }));
  },

  async listBatchesPaginated(
    pharmacyId: string,
    filter = 'all',
    query: string | undefined,
    pagination: PaginationParams,
  ) {
    const pharmacy = await pharmacyRepository.findPharmacyById(pharmacyId);
    const nearExpiryDays = pharmacy?.nearExpiryDays ?? 90;
    const now = new Date();
    const nearExpiryCutoff = new Date(now.getTime() + nearExpiryDays * 86_400_000);

    const opts = { filter, query, now, nearExpiryCutoff };
    return runPaginatedQuery(
      () => inventoryRepository.countBatches(pharmacyId, opts),
      async (skip, take) => {
        const rows = await inventoryRepository.findBatches(pharmacyId, {
          ...opts,
          skip,
          take,
        });
        return rows.map((b) => ({
          ...b,
          isExpired: b.expiryDate <= now,
          isNearExpiry: b.expiryDate > now && b.expiryDate <= nearExpiryCutoff,
        }));
      },
      pagination,
    );
  },

  async listMedicineWiseStock(
    pharmacyId: string,
    options: { query?: string; lowStockOnly?: boolean } = {},
  ) {
    const pharmacy = await pharmacyRepository.findPharmacyById(pharmacyId);
    const nearExpiryDays = pharmacy?.nearExpiryDays ?? 90;
    const now = new Date();
    const nearExpiryCutoff = new Date(now.getTime() + nearExpiryDays * 86_400_000);

    const medicines = await inventoryRepository.findMedicineWiseStock(
      pharmacyId,
      options.query,
    );

    const rows = medicines.map((m) => {
      let availableBaseUnits = 0;
      let nearExpiryBaseUnits = 0;
      let expiredBaseUnits = 0;
      let nonSellableBaseUnits = 0;
      let stockValue = 0;

      for (const b of m.batches) {
        nonSellableBaseUnits += b.nonSellableQtyBaseUnits;
        if (b.availableQtyBaseUnits <= 0) continue;

        if (b.expiryDate <= now) {
          expiredBaseUnits += b.availableQtyBaseUnits;
        } else {
          availableBaseUnits += b.availableQtyBaseUnits;
          if (b.expiryDate <= nearExpiryCutoff) {
            nearExpiryBaseUnits += b.availableQtyBaseUnits;
          }
          stockValue +=
            b.availableQtyBaseUnits *
            toBaseUnitPrice(Number(b.purchasePrice), m.conversionFactor);
        }
      }

      return {
        id: m.id,
        code: m.code,
        name: m.name,
        genericSalt: m.genericSalt,
        manufacturer: m.manufacturer,
        baseUnit: m.baseUnit,
        sellingUnit: m.sellingUnit,
        conversionFactor: m.conversionFactor,
        minStockLevel: m.minStockLevel,
        batchCount: m.batches.filter((b) => b.availableQtyBaseUnits > 0).length,
        availableBaseUnits,
        nearExpiryBaseUnits,
        expiredBaseUnits,
        nonSellableBaseUnits,
        stockValue: Number(stockValue.toFixed(2)),
        isLowStock: availableBaseUnits <= m.minStockLevel,
      };
    });

    return options.lowStockOnly ? rows.filter((r) => r.isLowStock) : rows;
  },

  async getStockAlerts(pharmacyId: string) {
    const pharmacy = await pharmacyRepository.findPharmacyById(pharmacyId);
    const nearExpiryDays = pharmacy?.nearExpiryDays ?? 90;
    const now = new Date();
    const nearExpiryCutoff = new Date(now.getTime() + nearExpiryDays * 86_400_000);

    const [expiredRaw, nearExpiryRaw, lowStockMedicines] = await Promise.all([
      inventoryRepository.findBatches(pharmacyId, {
        filter: 'expired',
        now,
        nearExpiryCutoff,
      }),
      inventoryRepository.findBatches(pharmacyId, {
        filter: 'near-expiry',
        now,
        nearExpiryCutoff,
      }),
      this.listMedicineWiseStock(pharmacyId, { lowStockOnly: true }),
    ]);

    const dayMs = 86_400_000;

    const expiredBatches = expiredRaw.map((b) => ({
      id: b.id,
      medicineId: b.medicineId,
      medicineName: b.medicine.name,
      medicineCode: b.medicine.code,
      batchNumber: b.batchNumber,
      expiryDate: b.expiryDate,
      daysExpired: Math.max(1, Math.ceil((now.getTime() - b.expiryDate.getTime()) / dayMs)),
      availableBaseUnits: b.availableQtyBaseUnits,
      baseUnit: b.medicine.baseUnit,
    }));

    const nearExpiryBatches = nearExpiryRaw.map((b) => ({
      id: b.id,
      medicineId: b.medicineId,
      medicineName: b.medicine.name,
      medicineCode: b.medicine.code,
      batchNumber: b.batchNumber,
      expiryDate: b.expiryDate,
      daysRemaining: Math.max(0, Math.ceil((b.expiryDate.getTime() - now.getTime()) / dayMs)),
      availableBaseUnits: b.availableQtyBaseUnits,
      baseUnit: b.medicine.baseUnit,
    }));

    const lowStock = lowStockMedicines.map((m) => ({
      id: m.id,
      code: m.code,
      name: m.name,
      baseUnit: m.baseUnit,
      sellingUnit: m.sellingUnit,
      conversionFactor: m.conversionFactor,
      available: m.availableBaseUnits,
      minStockLevel: m.minStockLevel,
    }));

    return {
      nearExpiryDays,
      counts: {
        lowStock: lowStock.length,
        nearExpiry: nearExpiryBatches.length,
        expired: expiredBatches.length,
        total: lowStock.length + nearExpiryBatches.length + expiredBatches.length,
      },
      lowStockMedicines: lowStock,
      nearExpiryBatches,
      expiredBatches,
    };
  },

  async listMedicineWiseStockPaginated(
    pharmacyId: string,
    options: { query?: string; lowStockOnly?: boolean },
    pagination: PaginationParams,
  ) {
    const rows = await this.listMedicineWiseStock(pharmacyId, options);
    return paginateArray(rows, pagination);
  },

  resolveMovementTypes(typeFilter?: string): MovementType[] | undefined {
    if (typeFilter === 'ADJUSTMENTS') {
      return [MovementType.ADJUSTMENT_IN, MovementType.ADJUSTMENT_OUT];
    }
    if (typeFilter === 'PURCHASES') {
      return [
        MovementType.PURCHASE,
        MovementType.PURCHASE_FREE,
        MovementType.PURCHASE_RETURN,
      ];
    }
    if (typeFilter === 'SALES') {
      return [
        MovementType.SALE,
        MovementType.SALES_RETURN,
        MovementType.SALE_CANCELLATION,
      ];
    }
    if (
      typeFilter &&
      Object.values(MovementType).includes(typeFilter as MovementType)
    ) {
      return [typeFilter as MovementType];
    }
    return undefined;
  },

  listMovements(
    pharmacyId: string,
    options: { medicineId?: string; batchId?: string; typeFilter?: string } = {},
  ) {
    const types = this.resolveMovementTypes(options.typeFilter);
    return inventoryRepository.findMovements(pharmacyId, {
      medicineId: options.medicineId,
      batchId: options.batchId,
      types,
    });
  },

  listMovementsPaginated(
    pharmacyId: string,
    options: { medicineId?: string; batchId?: string; typeFilter?: string },
    pagination: PaginationParams,
  ) {
    const types = this.resolveMovementTypes(options.typeFilter);
    const repoOpts = {
      medicineId: options.medicineId,
      batchId: options.batchId,
      types,
    };
    return runPaginatedQuery(
      () => inventoryRepository.countMovements(pharmacyId, repoOpts),
      (skip, take) =>
        inventoryRepository.findMovements(pharmacyId, { ...repoOpts, skip, take }),
      pagination,
    );
  },

  async adjustStock(pharmacyId: string, actorId: string, input: AdjustmentInput) {
    return prisma.$transaction(async (tx) => {
      const locked = await inventoryRepository.lockBatchForUpdate(
        input.batchId,
        pharmacyId,
        tx,
      );
      if (!locked) throw new AppError(404, 'Batch not found');

      const fullBatch = await inventoryRepository.findBatchByIdInPharmacy(
        input.batchId,
        pharmacyId,
        tx,
      );
      if (!fullBatch) throw new AppError(404, 'Batch not found');

      const medicine = await medicinesRepository.findByIdInPharmacy(
        fullBatch.medicineId,
        pharmacyId,
        tx,
      );
      if (!medicine) throw new AppError(404, 'Medicine not found');

      const qtyBaseUnits =
        input.qty !== undefined
          ? toBaseUnits(input.qty, medicine.conversionFactor, input.isBaseUnit ?? true)
          : input.qtyBaseUnits!;

      const delta = input.direction === 'INCREASE' ? qtyBaseUnits : -qtyBaseUnits;
      const newBalance = locked.availableQtyBaseUnits + delta;

      if (newBalance < 0) {
        throw new AppError(
          400,
          `Cannot reduce stock below 0 (available: ${locked.availableQtyBaseUnits} ${medicine.baseUnit}s)`,
        );
      }

      const nextBatch = await inventoryRepository.updateBatch(
        fullBatch.id,
        pharmacyId,
        { availableQtyBaseUnits: newBalance },
        tx,
      );

      await inventoryRepository.createMovement(
        {
          pharmacyId,
          medicineId: fullBatch.medicineId,
          batchId: fullBatch.id,
          movementType:
            input.direction === 'INCREASE'
              ? MovementType.ADJUSTMENT_IN
              : MovementType.ADJUSTMENT_OUT,
          qtyChangeBaseUnits: delta,
          balanceAfterBaseUnits: newBalance,
          referenceType: 'STOCK_ADJUSTMENT',
          referenceId: fullBatch.batchNumber,
          reason: input.reason,
          createdById: actorId,
        },
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'MedicineBatch',
          entityId: fullBatch.id,
          action: 'STOCK_ADJUSTMENT',
          performedById: actorId,
          oldValues: {
            batchNumber: fullBatch.batchNumber,
            availableQtyBaseUnits: locked.availableQtyBaseUnits,
          },
          newValues: {
            batchNumber: fullBatch.batchNumber,
            availableQtyBaseUnits: newBalance,
          },
          reason: input.reason,
        },
        tx,
      );

      return nextBatch;
    });
  },
};
