import { prisma } from '../../db/prisma.js';
import { runPaginatedQuery, type PaginationParams } from '../../lib/pagination.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { medicinesRepository } from './medicines.repository.js';
import {
  medicineSchema,
  type BulkImportInput,
  type MedicineInput,
  type UpdateMedicineInput,
} from './medicines.schema.js';

function normalizeOptionalNumber(val: unknown): unknown {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed === '') return undefined;
    const num = Number(trimmed);
    return Number.isNaN(num) ? trimmed : num;
  }
  return val;
}

function normalizeRequiredNumber(val: unknown): unknown {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed === '') return undefined;
    const num = Number(trimmed);
    return Number.isNaN(num) ? trimmed : num;
  }
  return val;
}

function normalizeOptionalText(val: unknown): string | undefined {
  if (val === undefined || val === null) return undefined;
  const trimmed = String(val).trim();
  return trimmed === '' ? undefined : trimmed;
}

function normalizeImportRow(raw: Record<string, unknown>): Record<string, unknown> {
  return {
    ...raw,
    code: normalizeOptionalText(raw.code) ?? '',
    name: normalizeOptionalText(raw.name) ?? '',
    brandName: normalizeOptionalText(raw.brandName),
    genericSalt: normalizeOptionalText(raw.genericSalt),
    strength: normalizeOptionalText(raw.strength),
    manufacturer: normalizeOptionalText(raw.manufacturer),
    category: normalizeOptionalText(raw.category),
    dosageForm: normalizeOptionalText(raw.dosageForm),
    packing: normalizeOptionalText(raw.packing),
    baseUnit: normalizeOptionalText(raw.baseUnit),
    sellingUnit: normalizeOptionalText(raw.sellingUnit),
    hsn: normalizeOptionalText(raw.hsn),
    barcode: normalizeOptionalText(raw.barcode),
    scheduleClass: normalizeOptionalText(raw.scheduleClass),
    conversionFactor: normalizeOptionalNumber(raw.conversionFactor),
    gstRate: normalizeOptionalNumber(raw.gstRate),
    minStockLevel: normalizeOptionalNumber(raw.minStockLevel),
    mrp: normalizeRequiredNumber(raw.mrp),
    defaultPurchasePrice: normalizeRequiredNumber(raw.defaultPurchasePrice),
    defaultSellingPrice: normalizeRequiredNumber(raw.defaultSellingPrice),
  };
}

function nameStrengthKey(name: string, strength?: string | null): string {
  return `${name.trim().toLowerCase()}|${(strength ?? '').trim().toLowerCase()}`;
}

export const medicinesService = {
  list(pharmacyId: string, query?: string, includeInactive?: boolean) {
    return medicinesRepository.search(pharmacyId, { query, includeInactive });
  },

  listPaginated(
    pharmacyId: string,
    options: { query?: string; includeInactive?: boolean },
    pagination: PaginationParams,
  ) {
    return runPaginatedQuery(
      () => medicinesRepository.countSearch(pharmacyId, options),
      (skip, take) => medicinesRepository.search(pharmacyId, { ...options, skip, take }),
      pagination,
    );
  },

  async getById(pharmacyId: string, id: string) {
    const medicine = await medicinesRepository.findDetailInPharmacy(id, pharmacyId);
    if (!medicine) throw new AppError(404, 'Medicine not found');
    return medicine;
  },

  async create(pharmacyId: string, actorId: string, input: MedicineInput) {
    const duplicate = await medicinesRepository.findByCodeInPharmacy(pharmacyId, input.code);
    if (duplicate) {
      throw new AppError(409, `Medicine code "${input.code}" already exists`);
    }

    return prisma.$transaction(async (tx) => {
      const created = await medicinesRepository.create(pharmacyId, input, tx);
      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'Medicine',
          entityId: created.id,
          action: 'CREATE_MEDICINE',
          performedById: actorId,
          newValues: created,
        },
        tx,
      );
      return created;
    });
  },

  async update(
    pharmacyId: string,
    actorId: string,
    id: string,
    input: UpdateMedicineInput,
  ) {
    const before = await medicinesRepository.findByIdInPharmacy(id, pharmacyId);
    if (!before) throw new AppError(404, 'Medicine not found');

    if (input.code && input.code.toLowerCase() !== before.code.toLowerCase()) {
      const duplicate = await medicinesRepository.findByCodeInPharmacy(pharmacyId, input.code);
      if (duplicate) {
        throw new AppError(409, `Medicine code "${input.code}" already exists`);
      }
    }

    const conversionChanged =
      (input.conversionFactor !== undefined &&
        input.conversionFactor !== before.conversionFactor) ||
      (input.baseUnit !== undefined && input.baseUnit !== before.baseUnit) ||
      (input.sellingUnit !== undefined && input.sellingUnit !== before.sellingUnit);

    if (conversionChanged) {
      const inUse = await medicinesRepository.hasBatchesOrTransactions(id, pharmacyId);
      if (inUse) {
        throw new AppError(
          409,
          'Unit conversions cannot be changed after batches or transactions exist for this medicine',
        );
      }
    }

    const action =
      input.isActive !== undefined && input.isActive !== before.isActive
        ? input.isActive
          ? 'REACTIVATE_MEDICINE'
          : 'DEACTIVATE_MEDICINE'
        : 'UPDATE_MEDICINE';

    return prisma.$transaction(async (tx) => {
      const med = await medicinesRepository.update(id, pharmacyId, input, tx);
      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'Medicine',
          entityId: id,
          action,
          performedById: actorId,
          oldValues: before,
          newValues: med,
        },
        tx,
      );
      return med;
    });
  },

  async bulkImport(pharmacyId: string, actorId: string, input: BulkImportInput) {
    const existing = await medicinesRepository.findAllIdentifiers(pharmacyId);
    const existingCodes = new Set(existing.map((m) => m.code.trim().toLowerCase()));
    const existingNames = new Set(
      existing.map((m) => nameStrengthKey(m.name, m.strength)),
    );
    const existingBarcodes = new Set(
      existing
        .map((m) => m.barcode?.trim().toLowerCase())
        .filter((b): b is string => Boolean(b)),
    );

    const seenCodes = new Set<string>();
    const seenNames = new Set<string>();
    const seenBarcodes = new Set<string>();

    const validRows: MedicineInput[] = [];
    const errors: Array<{
      rowIndex: number;
      code: string;
      name: string;
      type: 'VALIDATION' | 'DUPLICATE';
      reason: string;
    }> = [];
    const previewRows: Array<{
      rowIndex: number;
      code: string;
      name: string;
      dosageForm?: string;
      category?: string;
      baseUnit: string;
      sellingUnit: string;
      conversionFactor: number;
      gstRate: number;
      mrp: number | null;
      defaultPurchasePrice: number | null;
      defaultSellingPrice: number | null;
      status: 'VALID' | 'DUPLICATE' | 'INVALID';
      error?: string;
    }> = [];

    let invalidCount = 0;
    let duplicateCount = 0;

    input.rows.forEach((rawRow, index) => {
      const rowIndex = index + 1;
      const normalizedInput = normalizeImportRow(rawRow);
      const rawCode =
        typeof normalizedInput.code === 'string' ? normalizedInput.code : '';
      const rawName =
        typeof normalizedInput.name === 'string' ? normalizedInput.name : '';

      const parsed = medicineSchema.safeParse(normalizedInput);
      if (!parsed.success) {
        invalidCount += 1;
        const reason = parsed.error.issues
          .map((issue) => `${issue.path.join('.') || 'row'}: ${issue.message}`)
          .join('; ');
        errors.push({
          rowIndex,
          code: rawCode,
          name: rawName,
          type: 'VALIDATION',
          reason,
        });
        previewRows.push({
          rowIndex,
          code: rawCode || '—',
          name: rawName || '—',
          dosageForm:
            typeof rawRow.dosageForm === 'string' ? rawRow.dosageForm : undefined,
          category: typeof rawRow.category === 'string' ? rawRow.category : undefined,
          baseUnit:
            typeof rawRow.baseUnit === 'string' && rawRow.baseUnit.trim()
              ? rawRow.baseUnit.trim()
              : 'Tablet',
          sellingUnit:
            typeof rawRow.sellingUnit === 'string' && rawRow.sellingUnit.trim()
              ? rawRow.sellingUnit.trim()
              : 'Strip',
          conversionFactor:
            typeof normalizedInput.conversionFactor === 'number'
              ? normalizedInput.conversionFactor
              : 10,
          gstRate:
            typeof normalizedInput.gstRate === 'number'
              ? normalizedInput.gstRate
              : 12,
          mrp: typeof normalizedInput.mrp === 'number' ? normalizedInput.mrp : null,
          defaultPurchasePrice:
            typeof normalizedInput.defaultPurchasePrice === 'number'
              ? normalizedInput.defaultPurchasePrice
              : null,
          defaultSellingPrice:
            typeof normalizedInput.defaultSellingPrice === 'number'
              ? normalizedInput.defaultSellingPrice
              : null,
          status: 'INVALID',
          error: reason,
        });
        return;
      }

      const row = parsed.data;
      const codeKey = row.code.trim().toLowerCase();
      const nameKey = nameStrengthKey(row.name, row.strength);
      const barcodeKey = row.barcode?.trim().toLowerCase();

      let duplicateReason: string | null = null;
      if (existingCodes.has(codeKey)) {
        duplicateReason = `Duplicate medicine code "${row.code}" already exists in catalogue`;
      } else if (seenCodes.has(codeKey)) {
        duplicateReason = `Duplicate medicine code "${row.code}" inside import file`;
      } else if (barcodeKey && existingBarcodes.has(barcodeKey)) {
        duplicateReason = `Duplicate barcode "${row.barcode}" already exists in catalogue`;
      } else if (barcodeKey && seenBarcodes.has(barcodeKey)) {
        duplicateReason = `Duplicate barcode "${row.barcode}" inside import file`;
      } else if (existingNames.has(nameKey)) {
        duplicateReason = `Duplicate medicine "${row.name}${row.strength ? ` (${row.strength})` : ''}" already exists in catalogue`;
      } else if (seenNames.has(nameKey)) {
        duplicateReason = `Duplicate medicine "${row.name}${row.strength ? ` (${row.strength})` : ''}" inside import file`;
      }

      if (duplicateReason) {
        duplicateCount += 1;
        errors.push({
          rowIndex,
          code: row.code,
          name: row.name,
          type: 'DUPLICATE',
          reason: duplicateReason,
        });
        previewRows.push({
          rowIndex,
          code: row.code,
          name: row.name,
          dosageForm: row.dosageForm,
          category: row.category,
          baseUnit: row.baseUnit,
          sellingUnit: row.sellingUnit,
          conversionFactor: row.conversionFactor,
          gstRate: row.gstRate,
          mrp: row.mrp,
          defaultPurchasePrice: row.defaultPurchasePrice,
          defaultSellingPrice: row.defaultSellingPrice,
          status: 'DUPLICATE',
          error: duplicateReason,
        });
        return;
      }

      seenCodes.add(codeKey);
      seenNames.add(nameKey);
      if (barcodeKey) seenBarcodes.add(barcodeKey);

      validRows.push(row);
      previewRows.push({
        rowIndex,
        code: row.code,
        name: row.name,
        dosageForm: row.dosageForm,
        category: row.category,
        baseUnit: row.baseUnit,
        sellingUnit: row.sellingUnit,
        conversionFactor: row.conversionFactor,
        gstRate: row.gstRate,
        mrp: row.mrp,
        defaultPurchasePrice: row.defaultPurchasePrice,
        defaultSellingPrice: row.defaultSellingPrice,
        status: 'VALID',
      });
    });

    if (input.dryRun) {
      return {
        dryRun: true as const,
        totalRows: input.rows.length,
        validCount: validRows.length,
        invalidCount,
        duplicateCount,
        errorCount: errors.length,
        errors,
        preview: validRows.slice(0, 20),
        previewRows: previewRows.slice(0, 200),
      };
    }

    const importedCount =
      validRows.length === 0
        ? 0
        : await prisma.$transaction(async (tx) => {
            const result = await medicinesRepository.createMany(
              pharmacyId,
              validRows,
              tx,
            );
            await auditRepository.create(
              {
                pharmacyId,
                entityType: 'Medicine',
                entityId: 'BULK_IMPORT',
                action: 'IMPORT_MEDICINES',
                performedById: actorId,
                newValues: {
                  totalRows: input.rows.length,
                  importedCount: result.count,
                  duplicateCount,
                  invalidCount,
                },
              },
              tx,
            );
            return result.count;
          });

    return {
      dryRun: false as const,
      totalRows: input.rows.length,
      importedCount,
      duplicateCount,
      invalidCount,
      errorCount: errors.length,
      errors,
    };
  },
};
