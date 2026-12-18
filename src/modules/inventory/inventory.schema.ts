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

export type AdjustmentInput = z.infer<typeof adjustmentSchema>;
