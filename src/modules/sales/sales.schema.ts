import { z } from 'zod';
import { PaymentMode, ReturnDisposition } from '@prisma/client';

export const saleItemSchema = z.object({
  medicineId: z.string().uuid(),
  batchId: z.string().uuid(),
  soldUnitName: z.string().min(1),
  soldQty: z.number().int().positive(),
  isBaseUnit: z.boolean().default(false),
  discountPct: z.number().min(0).max(100).default(0),
});

export const createSaleSchema = z.object({
  customerId: z.string().uuid().optional(),
  customerDiscountPct: z.number().min(0).max(50).optional(),
  paymentMode: z.nativeEnum(PaymentMode).default(PaymentMode.CASH),
  paidAmount: z.number().nonnegative().optional(),
  paymentReference: z.string().optional(),
  items: z.array(saleItemSchema).min(1),
});

export const salesReturnSchema = z.object({
  saleInvoiceId: z.string().uuid(),
  reason: z.string().min(3),
  refundMode: z.nativeEnum(PaymentMode).default(PaymentMode.CASH),
  items: z
    .array(
      z.object({
        batchId: z.string().uuid(),
        qtyBaseUnits: z.number().int().positive(),
        disposition: z.nativeEnum(ReturnDisposition).default(ReturnDisposition.RESELLABLE),
        unitPrice: z.number().nonnegative(),
      }),
    )
    .min(1),
});

export const updateSaleSchema = z.object({
  customerId: z.string().uuid().optional(),
  customerDiscountPct: z.number().min(0).max(50).optional(),
  items: z.array(saleItemSchema).min(1),
  reason: z.string().trim().min(3, 'Modification reason is required').max(300),
});

export const cancelSaleSchema = z.object({
  reason: z.string().min(5, 'Cancellation reason is required'),
});

export type CreateSaleInput = z.infer<typeof createSaleSchema>;
export type UpdateSaleInput = z.infer<typeof updateSaleSchema>;
export type SalesReturnInput = z.infer<typeof salesReturnSchema>;
export type CancelSaleInput = z.infer<typeof cancelSaleSchema>;
