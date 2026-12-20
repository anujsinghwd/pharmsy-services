import { MovementType } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import {
  generateOpeningBatchNumber,
  generateOpeningStockReference,
} from '../../lib/documentNumber.js';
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
import type {
  AdjustmentInput,
  OpeningStockImportInput,
  OpeningStockInput,
} from './inventory.schema.js';

function parseFlexibleDate(raw: unknown): Date | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    // Excel serial date (days since 1899-12-30)
    const ms = Math.round((raw - 25569) * 86_400_000);
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const str = String(raw).trim();
  if (!str) return null;

  // YYYY-MM-DD
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(str);
  if (ymd) {
    const d = new Date(Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(str);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
      return null;
    }
    return d;
  }

  // MM/YYYY or MM-YYYY -> last day of month (common on medicine strips!)
  const my = /^(\d{1,2})[/-](\d{4})$/.exec(str);
  if (my) {
    const month = Number(my[1]);
    const year = Number(my[2]);
    if (month < 1 || month > 12) return null;
    return new Date(Date.UTC(year, month, 0));
  }

  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toFiniteNumber(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw).replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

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
    if (typeFilter === 'OPENING_STOCK') {
      return [MovementType.OPENING_STOCK];
    }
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

  searchOpeningStockMedicines(pharmacyId: string, query?: string, limit = 15) {
    return inventoryRepository.searchOpeningStockMedicines(pharmacyId, {
      query,
      limit,
    });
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

  async addOpeningStock(
    pharmacyId: string,
    actorId: string,
    input: OpeningStockInput,
  ) {
    const now = new Date();
    const referenceNo = generateOpeningStockReference({ pharmacyId, date: now });
    const reason = input.notes?.trim() || 'Opening stock entry (no supplier payable)';

    return prisma.$transaction(async (tx) => {
      let createdBatches = 0;
      let updatedBatches = 0;
      let skippedBatches = 0;
      let totalUnitsAdded = 0;
      let totalValueAdded = 0;
      const results: Array<{
        medicineId: string;
        medicineName: string;
        batchId: string;
        batchNumber: string;
        qtyAddedBaseUnits: number;
        stockValue: number;
        action: 'created' | 'updated' | 'skipped';
      }> = [];

      for (let i = 0; i < input.items.length; i += 1) {
        const item = input.items[i]!;
        const medicine = await medicinesRepository.findByIdInPharmacy(
          item.medicineId,
          pharmacyId,
          tx,
        );
        if (!medicine) {
          throw new AppError(404, `Row #${i + 1}: Medicine not found in this pharmacy`);
        }

        const expiryDate = parseFlexibleDate(item.expiryDate);
        if (!expiryDate) {
          throw new AppError(400, `Row #${i + 1}: Invalid expiry date "${item.expiryDate}"`);
        }
        const mfgDate = item.mfgDate ? parseFlexibleDate(item.mfgDate) : null;
        if (item.mfgDate && !mfgDate) {
          throw new AppError(400, `Row #${i + 1}: Invalid manufacturing date "${item.mfgDate}"`);
        }

        const batchNumber = item.batchNumber?.trim() || generateOpeningBatchNumber(now);
        const qtyBaseUnits = toBaseUnits(
          item.qty,
          medicine.conversionFactor,
          item.isBaseUnit,
        );
        const sellingPrice = item.sellingPrice ?? item.mrp;
        const unitCost = toBaseUnitPrice(item.purchasePrice, medicine.conversionFactor);
        const rowValue = Number((qtyBaseUnits * unitCost).toFixed(2));

        const existingBatch = await inventoryRepository.findBatchByUniqueKey(
          pharmacyId,
          medicine.id,
          batchNumber,
          tx,
        );

        if (existingBatch && input.onExistingBatch === 'SKIP') {
          skippedBatches += 1;
          results.push({
            medicineId: medicine.id,
            medicineName: medicine.name,
            batchId: existingBatch.id,
            batchNumber: existingBatch.batchNumber,
            qtyAddedBaseUnits: 0,
            stockValue: 0,
            action: 'skipped',
          });
          continue;
        }

        const batch = existingBatch
          ? await inventoryRepository.updateBatch(
              existingBatch.id,
              pharmacyId,
              {
                expiryDate,
                purchasePrice: item.purchasePrice,
                mrp: item.mrp,
                sellingPrice,
                availableQtyBaseUnits: { increment: qtyBaseUnits },
              },
              tx,
            )
          : await inventoryRepository.createBatch(
              {
                pharmacyId,
                medicineId: medicine.id,
                batchNumber,
                ...(mfgDate ? { mfgDate } : {}),
                expiryDate,
                purchasePrice: item.purchasePrice,
                mrp: item.mrp,
                sellingPrice,
                availableQtyBaseUnits: qtyBaseUnits,
              },
              tx,
            );

        if (existingBatch) {
          updatedBatches += 1;
        } else {
          createdBatches += 1;
        }
        totalUnitsAdded += qtyBaseUnits;
        totalValueAdded = Number((totalValueAdded + rowValue).toFixed(2));

        await inventoryRepository.createMovement(
          {
            pharmacyId,
            medicineId: medicine.id,
            batchId: batch.id,
            movementType: MovementType.OPENING_STOCK,
            qtyChangeBaseUnits: qtyBaseUnits,
            balanceAfterBaseUnits: batch.availableQtyBaseUnits,
            referenceType: 'OPENING_STOCK',
            referenceId: referenceNo,
            reason,
            createdById: actorId,
          },
          tx,
        );

        await auditRepository.create(
          {
            pharmacyId,
            entityType: 'MedicineBatch',
            entityId: batch.id,
            action: 'ADD_OPENING_STOCK',
            performedById: actorId,
            oldValues: existingBatch
              ? {
                  batchNumber: existingBatch.batchNumber,
                  availableQtyBaseUnits: existingBatch.availableQtyBaseUnits,
                }
              : undefined,
            newValues: {
              referenceNo,
              medicineName: medicine.name,
              batchNumber: batch.batchNumber,
              qtyAddedBaseUnits: qtyBaseUnits,
              availableQtyBaseUnits: batch.availableQtyBaseUnits,
              purchasePrice: item.purchasePrice,
              mrp: item.mrp,
              sellingPrice,
            },
            reason,
          },
          tx,
        );

        results.push({
          medicineId: medicine.id,
          medicineName: medicine.name,
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          qtyAddedBaseUnits: qtyBaseUnits,
          stockValue: rowValue,
          action: existingBatch ? 'updated' : 'created',
        });
      }

      return {
        referenceNo,
        createdBatches,
        updatedBatches,
        skippedBatches,
        totalUnitsAdded,
        totalValueAdded,
        items: results,
      };
    });
  },

  async importOpeningStock(
    pharmacyId: string,
    actorId: string,
    input: OpeningStockImportInput,
  ) {
    const now = new Date();
    const allMeds = await prisma.medicine.findMany({
      where: { pharmacyId },
      select: {
        id: true,
        code: true,
        name: true,
        baseUnit: true,
        sellingUnit: true,
        conversionFactor: true,
        defaultPurchasePrice: true,
        defaultSellingPrice: true,
        mrp: true,
      },
    });

    const medByCode = new Map(allMeds.map((m) => [m.code.trim().toLowerCase(), m]));
    const medByName = new Map(allMeds.map((m) => [m.name.trim().toLowerCase(), m]));

    const existingBatches = await prisma.medicineBatch.findMany({
      where: { pharmacyId },
      select: { id: true, medicineId: true, batchNumber: true },
    });
    const existingBatchSet = new Set(
      existingBatches.map((b) => `${b.medicineId}|${b.batchNumber.trim().toLowerCase()}`),
    );
    const seenInFileSet = new Set<string>();

    interface ValidatedImportRow {
      rowNumber: number;
      status: 'valid' | 'duplicate' | 'error';
      errors: string[];
      medicineId?: string;
      medicineCode?: string;
      medicineName?: string;
      batchNumber: string;
      mfgDate?: string;
      expiryDate?: string;
      qty?: number;
      isBaseUnit: boolean;
      unitLabel?: string;
      qtyBaseUnits?: number;
      purchasePrice?: number;
      mrp?: number;
      sellingPrice?: number;
      stockValue: number;
    }

    const previewRows: ValidatedImportRow[] = [];
    let validCount = 0;
    let duplicateCount = 0;
    let errorCount = 0;
    let totalValueAdded = 0;

    for (let i = 0; i < input.rows.length; i += 1) {
      const raw = input.rows[i]!;
      const rowNumber = i + 2; // 1-indexed spreadsheet row assuming header on row 1
      const errors: string[] = [];

      const rawCode = String(raw.medicineCode ?? '').trim();
      const rawName = String(raw.medicineName ?? '').trim();
      const med =
        (rawCode ? medByCode.get(rawCode.toLowerCase()) : undefined) ??
        (rawName ? medByName.get(rawName.toLowerCase()) : undefined);

      if (!med) {
        errors.push(
          rawCode || rawName
            ? `Medicine "${rawCode || rawName}" not found in Medicine Master`
            : 'Medicine code or medicine name is required',
        );
      }

      const rawBatch = String(raw.batchNumber ?? '').trim();
      const batchNumber = rawBatch || '';

      const expiryParsed = parseFlexibleDate(raw.expiryDate);
      if (!expiryParsed) {
        errors.push('Valid expiry date is required (YYYY-MM-DD, DD/MM/YYYY, or MM/YYYY)');
      }
      const mfgParsed =
        raw.mfgDate !== undefined && String(raw.mfgDate).trim() !== ''
          ? parseFlexibleDate(raw.mfgDate)
          : null;
      if (raw.mfgDate !== undefined && String(raw.mfgDate).trim() !== '' && !mfgParsed) {
        errors.push('Invalid manufacturing date');
      }

      const rawQty = toFiniteNumber(raw.qty);
      if (rawQty === null || !Number.isInteger(rawQty) || rawQty <= 0) {
        errors.push('Quantity must be a positive whole number');
      }

      const rawUnit = String(raw.unit ?? '').trim().toLowerCase();
      let isBaseUnit = false;
      if (med && rawUnit) {
        if (
          rawUnit === 'base' ||
          rawUnit === 'loose' ||
          rawUnit === med.baseUnit.trim().toLowerCase()
        ) {
          isBaseUnit = true;
        } else if (
          rawUnit === 'sell' ||
          rawUnit === 'pack' ||
          rawUnit === med.sellingUnit.trim().toLowerCase()
        ) {
          isBaseUnit = false;
        } else {
          errors.push(
            `Unknown unit "${raw.unit}" (expected "${med.sellingUnit}" or "${med.baseUnit}")`,
          );
        }
      }

      const rawCost = toFiniteNumber(raw.purchasePrice);
      const purchasePrice =
        rawCost !== null ? rawCost : med ? Number(med.defaultPurchasePrice) : null;
      if (purchasePrice === null || purchasePrice < 0) {
        errors.push('Cost / purchase price must be 0 or more');
      }

      const rawMrp = toFiniteNumber(raw.mrp);
      const mrp = rawMrp !== null ? rawMrp : med ? Number(med.mrp) : null;
      if (mrp === null || mrp < 0) {
        errors.push('MRP must be 0 or more');
      }

      const rawSelling = toFiniteNumber(raw.sellingPrice);
      const sellingPrice =
        rawSelling !== null
          ? rawSelling
          : med
            ? Number(med.defaultSellingPrice)
            : mrp;
      if (sellingPrice !== null && sellingPrice < 0) {
        errors.push('Selling price must be 0 or more');
      }

      let isDuplicate = false;
      if (med && batchNumber) {
        const key = `${med.id}|${batchNumber.toLowerCase()}`;
        if (existingBatchSet.has(key) || seenInFileSet.has(key)) {
          isDuplicate = true;
        }
        seenInFileSet.add(key);
      }

      const qtyBaseUnits =
        med && rawQty !== null && rawQty > 0
          ? toBaseUnits(rawQty, med.conversionFactor, isBaseUnit)
          : undefined;
      const stockValue =
        med && qtyBaseUnits !== undefined && purchasePrice !== null && purchasePrice >= 0
          ? Number(
              (
                qtyBaseUnits *
                toBaseUnitPrice(purchasePrice, med.conversionFactor)
              ).toFixed(2),
            )
          : 0;

      if (errors.length > 0) {
        errorCount += 1;
        previewRows.push({
          rowNumber,
          status: 'error',
          errors,
          medicineCode: med?.code ?? rawCode,
          medicineName: med?.name ?? rawName,
          batchNumber: batchNumber || '(auto)',
          expiryDate: expiryParsed?.toISOString().slice(0, 10),
          qty: rawQty ?? undefined,
          isBaseUnit,
          stockValue: 0,
        });
        continue;
      }

      if (isDuplicate) {
        duplicateCount += 1;
        if (input.onExistingBatch === 'SKIP') {
          previewRows.push({
            rowNumber,
            status: 'duplicate',
            errors: ['Batch already exists (will be skipped)'],
            medicineId: med!.id,
            medicineCode: med!.code,
            medicineName: med!.name,
            batchNumber,
            mfgDate: mfgParsed?.toISOString().slice(0, 10),
            expiryDate: expiryParsed!.toISOString().slice(0, 10),
            qty: rawQty!,
            isBaseUnit,
            unitLabel: isBaseUnit ? med!.baseUnit : med!.sellingUnit,
            qtyBaseUnits,
            purchasePrice: purchasePrice!,
            mrp: mrp!,
            sellingPrice: sellingPrice ?? mrp!,
            stockValue: 0,
          });
          continue;
        }
      }

      validCount += 1;
      totalValueAdded = Number((totalValueAdded + stockValue).toFixed(2));
      previewRows.push({
        rowNumber,
        status: isDuplicate ? 'duplicate' : 'valid',
        errors: isDuplicate ? ['Batch exists (qty will be added)'] : [],
        medicineId: med!.id,
        medicineCode: med!.code,
        medicineName: med!.name,
        batchNumber: batchNumber || '(auto)',
        mfgDate: mfgParsed?.toISOString().slice(0, 10),
        expiryDate: expiryParsed!.toISOString().slice(0, 10),
        qty: rawQty!,
        isBaseUnit,
        unitLabel: isBaseUnit ? med!.baseUnit : med!.sellingUnit,
        qtyBaseUnits,
        purchasePrice: purchasePrice!,
        mrp: mrp!,
        sellingPrice: sellingPrice ?? mrp!,
        stockValue,
      });
    }

    if (input.dryRun) {
      return {
        dryRun: true,
        totalRows: input.rows.length,
        validCount,
        duplicateCount,
        errorCount,
        totalValueAdded,
        rows: previewRows,
      };
    }

    const toCommit = previewRows.filter(
      (r) =>
        r.status === 'valid' ||
        (r.status === 'duplicate' && input.onExistingBatch === 'ADD'),
    );

    if (toCommit.length === 0) {
      throw new AppError(400, 'No valid rows available to import');
    }

    const committed = await this.addOpeningStock(pharmacyId, actorId, {
      notes: input.notes?.trim() || 'Opening stock bulk import (Excel/CSV)',
      onExistingBatch: input.onExistingBatch,
      items: toCommit.map((r) => ({
        medicineId: r.medicineId!,
        batchNumber: r.batchNumber === '(auto)' ? undefined : r.batchNumber,
        mfgDate: r.mfgDate,
        expiryDate: r.expiryDate!,
        qty: r.qty!,
        isBaseUnit: r.isBaseUnit,
        purchasePrice: r.purchasePrice!,
        mrp: r.mrp!,
        sellingPrice: r.sellingPrice,
      })),
    });

    return {
      dryRun: false,
      totalRows: input.rows.length,
      validCount,
      duplicateCount,
      errorCount,
      importedCount: committed.createdBatches + committed.updatedBatches,
      skippedCount: errorCount + committed.skippedBatches,
      createdBatches: committed.createdBatches,
      updatedBatches: committed.updatedBatches,
      referenceNo: committed.referenceNo,
      totalUnitsAdded: committed.totalUnitsAdded,
      totalValueAdded: committed.totalValueAdded,
      rows: previewRows,
      _committedAt: now.toISOString(),
    };
  },
};
