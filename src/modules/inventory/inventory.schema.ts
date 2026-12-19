import { z } from 'zod';

export const adjustmentSchema = z
  .object({
    batchId: z.string().uuid(),
    direction: z.enum(['INCREASE', 'DECREASE']),
    qty: z.number().int().positive().optional(),
    qtyBaseUnits: z.number().int().positive().optional(),
    isBaseUnit: z.boolean().optional(),
    reason: z.string().trim().min(3, 'Adjustment reason is required'),
  })
  .refine((d) => d.qty !== undefined || d.qtyBaseUnits !== undefined, {
    message: 'Adjustment quantity is required',
  });

const optionalTrimmedString = (max = 200) =>
  z.preprocess(
    (v) => {
      if (typeof v === 'string') {
        const t = v.trim();
        return t === '' ? undefined : t;
      }
      return v;
    },
    z.string().max(max).optional(),
  );

export const openingStockItemSchema = z.object({
  medicineId: z.string().uuid('Please select a valid medicine'),
  batchNumber: optionalTrimmedString(80),
  mfgDate: optionalTrimmedString(40),
  expiryDate: z.string().trim().min(1, 'Expiry date is required'),
  qty: z.number().int().positive('Quantity must be at least 1'),
  isBaseUnit: z.boolean().default(false),
  // Cost/MRP/Selling price are per sellingUnit (e.g. per Strip) — consistent with purchases
  purchasePrice: z.number().nonnegative('Cost price must be 0 or more'),
  mrp: z.number().nonnegative('MRP must be 0 or more'),
  sellingPrice: z.number().nonnegative('Selling price must be 0 or more').optional(),
});

export const openingStockSchema = z.object({
  notes: optionalTrimmedString(300),
  onExistingBatch: z.enum(['SKIP', 'ADD']).default('ADD'),
  items: z
    .array(openingStockItemSchema)
    .min(1, 'Add at least one medicine row')
    .max(500, 'Maximum 500 items per opening stock entry'),
});

export const openingStockImportSchema = z.object({
  dryRun: z.boolean().default(true),
  onExistingBatch: z.enum(['SKIP', 'ADD']).default('SKIP'),
  notes: optionalTrimmedString(300),
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(2000),
});

export type AdjustmentInput = z.infer<typeof adjustmentSchema>;
export type OpeningStockInput = z.infer<typeof openingStockSchema>;
export type OpeningStockImportInput = z.infer<typeof openingStockImportSchema>;
