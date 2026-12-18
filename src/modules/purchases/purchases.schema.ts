import { z } from 'zod';

export const purchaseItemSchema = z
  .object({
    medicineId: z.string().uuid(),
    batchNumber: z.string().trim().min(1),
    mfgDate: z.string().datetime().optional(),
    expiryDate: z.string().datetime(),
    // Accepts either `qty` (+ `isBaseUnit`) or legacy `qtyBaseUnits`
    qty: z.number().int().positive().optional(),
    freeQty: z.number().int().nonnegative().optional(),
    isBaseUnit: z.boolean().default(false),
    qtyBaseUnits: z.number().int().positive().optional(),
    freeQtyBaseUnits: z.number().int().nonnegative().optional(),
    // Purchase price, MRP, and selling price are per sellingUnit (e.g. per Strip)
    purchasePrice: z.number().nonnegative(),
    mrp: z.number().nonnegative(),
    sellingPrice: z.number().nonnegative().optional(),
    discountPct: z.number().min(0).max(100).default(0),
    gstRate: z.number().min(0).max(28),
  })
  .refine((item) => item.qty !== undefined || item.qtyBaseUnits !== undefined, {
    message: 'Either qty or qtyBaseUnits is required',
  });

export const createPurchaseSchema = z.object({
  supplierId: z.string().uuid(),
  supplierInvoiceNumber: z.string().trim().min(1),
  invoiceDate: z.string().datetime(),
  notes: z.string().optional(),
  allowDuplicateInvoice: z.boolean().default(false),
  items: z.array(purchaseItemSchema).min(1),
});

export const purchaseReturnSchema = z.object({
  supplierId: z.string().uuid(),
  purchaseInvoiceId: z.string().uuid().optional(),
  reason: z.string().trim().min(3, 'Return reason is required'),
  items: z
    .array(
      z
        .object({
          batchId: z.string().uuid(),
          qty: z.number().int().positive().optional(),
          qtyBaseUnits: z.number().int().positive().optional(),
          isBaseUnit: z.boolean().optional(),
          // Unit price per sellingUnit (converted consistently using medicine.conversionFactor) or per baseUnit
          unitPrice: z.number().nonnegative(),
          isPricePerSellingUnit: z.boolean().optional(),
        })
        .refine((item) => item.qty !== undefined || item.qtyBaseUnits !== undefined, {
          message: 'Either qty or qtyBaseUnits is required',
        }),
    )
    .min(1),
});

export const updatePurchaseSchema = z.object({
  supplierId: z.string().uuid(),
  supplierInvoiceNumber: z.string().trim().min(1),
  invoiceDate: z.string().datetime(),
  notes: z.string().optional(),
  reason: z.string().trim().min(3, 'Modification reason is required'),
  items: z.array(purchaseItemSchema).min(1),
});

export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;
export type UpdatePurchaseInput = z.infer<typeof updatePurchaseSchema>;
export type PurchaseReturnInput = z.infer<typeof purchaseReturnSchema>;
