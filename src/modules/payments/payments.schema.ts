import { z } from 'zod';
import { PaymentDirection, PaymentMode } from '@prisma/client';

const allocationItemSchema = z.object({
  invoiceId: z.string().uuid(),
  amount: z.number().positive(),
});

export const paymentSchema = z.object({
  direction: z.nativeEnum(PaymentDirection),
  partyId: z.string().uuid(),
  mode: z.nativeEnum(PaymentMode),
  amount: z.number().positive('Payment amount must be greater than 0'),
  referenceNumber: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().max(120).optional(),
  ),
  notes: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().max(300).optional(),
  ),
  allocations: z.array(allocationItemSchema).default([]),
});

export const allocatePaymentSchema = z.object({
  allocations: z.array(allocationItemSchema).min(1),
});

export const updatePaymentSchema = z.object({
  mode: z.nativeEnum(PaymentMode).optional(),
  referenceNumber: z.preprocess(
    (v) => {
      if (v === undefined) return undefined;
      if (v === null) return null;
      if (typeof v === 'string') {
        const trimmed = v.trim();
        return trimmed === '' ? null : trimmed;
      }
      return v;
    },
    z.string().max(120).nullable().optional(),
  ),
  notes: z.preprocess(
    (v) => {
      if (v === undefined) return undefined;
      if (v === null) return null;
      if (typeof v === 'string') {
        const trimmed = v.trim();
        return trimmed === '' ? null : trimmed;
      }
      return v;
    },
    z.string().max(300).nullable().optional(),
  ),
  reason: z.string().trim().min(3, 'Modification reason is required'),
});

export type PaymentInput = z.infer<typeof paymentSchema>;
export type AllocatePaymentInput = z.infer<typeof allocatePaymentSchema>;
export type UpdatePaymentInput = z.infer<typeof updatePaymentSchema>;
