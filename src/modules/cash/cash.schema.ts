import { z } from 'zod';

export const closeCashSchema = z.object({
  date: z.string().optional(),
  openingCash: z.number().nonnegative(),
  physicalClosingCash: z.number().nonnegative(),
  discrepancyReason: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().max(300).optional(),
  ),
});

export type CloseCashInput = z.infer<typeof closeCashSchema>;
