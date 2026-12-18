import { z } from 'zod';

const optionalCreateText = (max = 150) =>
  z.preprocess(
    (val) => {
      if (typeof val === 'string') {
        const trimmed = val.trim();
        return trimmed === '' ? undefined : trimmed;
      }
      return val;
    },
    z.string().max(max).optional(),
  );

const optionalUpdateText = (max = 150) =>
  z.preprocess(
    (val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      if (typeof val === 'string') {
        const trimmed = val.trim();
        return trimmed === '' ? null : trimmed;
      }
      return val;
    },
    z.string().max(max).nullable().optional(),
  );

export const medicineSchema = z.object({
  code: z.string().trim().min(1, 'Medicine code is required').max(60),
  name: z.string().trim().min(2, 'Medicine name must be at least 2 characters').max(200),
  brandName: optionalCreateText(150),
  genericSalt: optionalCreateText(200),
  strength: optionalCreateText(80),
  manufacturer: optionalCreateText(150),
  category: optionalCreateText(100),
  dosageForm: optionalCreateText(80),
  packing: optionalCreateText(100),
  baseUnit: z.string().trim().min(1).default('Tablet'),
  sellingUnit: z.string().trim().min(1).default('Strip'),
  conversionFactor: z.number().int().positive('Conversion factor must be at least 1').default(10),
  hsn: optionalCreateText(20),
  gstRate: z.number().min(0).max(28).default(12),
  mrp: z.number().nonnegative('MRP must be 0 or more'),
  defaultPurchasePrice: z.number().nonnegative('Purchase price must be 0 or more'),
  defaultSellingPrice: z.number().nonnegative('Selling price must be 0 or more'),
  barcode: optionalCreateText(100),
  scheduleClass: optionalCreateText(50),
  minStockLevel: z.number().int().nonnegative().default(20),
});

export const updateMedicineSchema = z.object({
  code: z.string().trim().min(1).max(60).optional(),
  name: z.string().trim().min(2).max(200).optional(),
  brandName: optionalUpdateText(150),
  genericSalt: optionalUpdateText(200),
  strength: optionalUpdateText(80),
  manufacturer: optionalUpdateText(150),
  category: optionalUpdateText(100),
  dosageForm: optionalUpdateText(80),
  packing: optionalUpdateText(100),
  baseUnit: z.string().trim().min(1).optional(),
  sellingUnit: z.string().trim().min(1).optional(),
  conversionFactor: z.number().int().positive().optional(),
  hsn: optionalUpdateText(20),
  gstRate: z.number().min(0).max(28).optional(),
  mrp: z.number().nonnegative().optional(),
  defaultPurchasePrice: z.number().nonnegative().optional(),
  defaultSellingPrice: z.number().nonnegative().optional(),
  barcode: optionalUpdateText(100),
  scheduleClass: optionalUpdateText(50),
  minStockLevel: z.number().int().nonnegative().optional(),
  isActive: z.boolean().optional(),
});

export const bulkImportSchema = z.object({
  dryRun: z.boolean().default(true),
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(2000),
});

export type MedicineInput = z.infer<typeof medicineSchema>;
export type UpdateMedicineInput = z.infer<typeof updateMedicineSchema>;
export type BulkImportInput = z.infer<typeof bulkImportSchema>;
