import { SubscriptionPlan, SubscriptionStatus } from '@prisma/client';
import { z } from 'zod';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PINCODE_REGEX = /^[1-9][0-9]{5}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const optionalNullableText = (max = 200) =>
  z.preprocess((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      return trimmed === '' ? null : trimmed;
    }
    return val;
  }, z.string().max(max).nullable().optional());

const optionalNullableEmail = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? null : trimmed;
  }
  return val;
}, z.string().email('Enter a valid email address').nullable().optional());

const optionalNullableGstin = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim().toUpperCase();
    return trimmed === '' ? null : trimmed;
  }
  return val;
}, z.string().regex(GSTIN_REGEX, 'GSTIN must be a valid 15-character Indian GSTIN').nullable().optional());

const optionalNullablePincode = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? null : trimmed;
  }
  return val;
}, z.string().regex(PINCODE_REGEX, 'Pincode must be a valid 6-digit Indian PIN code').nullable().optional());

const optionalDate = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? null : trimmed;
  }
  return val;
}, z.string().regex(DATE_REGEX, 'Date must be YYYY-MM-DD').nullable().optional());

export const updatePharmacyBySuperAdminSchema = z.object({
  name: z.string().trim().min(2, 'Pharmacy name must be at least 2 characters').optional(),
  address: z.string().trim().min(3, 'Address must be at least 3 characters').optional(),
  city: optionalNullableText(100),
  state: optionalNullableText(100),
  pincode: optionalNullablePincode,
  phone: z.string().trim().min(8).max(20).optional(),
  email: optionalNullableEmail,
  gstin: optionalNullableGstin,
  dlNumber: optionalNullableText(80),
  invoicePrefix: z.string().trim().min(1).max(10).optional(),
  nearExpiryDays: z.coerce.number().int().min(1).max(365).optional(),
  defaultLowStockQty: z.coerce.number().int().min(0).max(10000).optional(),
  invoiceFooterNote: optionalNullableText(300),
  isActive: z.boolean().optional(),
  reason: z.string().trim().max(300).optional(),
});

export const updateSubscriptionSchema = z
  .object({
    subscriptionPlan: z.nativeEnum(SubscriptionPlan),
    subscriptionStatus: z.nativeEnum(SubscriptionStatus),
    subscriptionStartsAt: optionalDate,
    subscriptionEndsAt: optionalDate,
    subscriptionNotes: optionalNullableText(500),
    reason: z.string().trim().max(300).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.subscriptionStartsAt &&
      data.subscriptionEndsAt &&
      data.subscriptionEndsAt < data.subscriptionStartsAt
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subscriptionEndsAt'],
        message: 'Subscription end date cannot be earlier than start date',
      });
    }
  });

export const updateOwnerUserSchema = z
  .object({
    isActive: z.boolean().optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: optionalNullableText(20),
    reason: z.string().trim().max(300).optional(),
  })
  .refine(
    (d) =>
      d.isActive !== undefined || d.fullName !== undefined || d.phone !== undefined,
    { message: 'Provide at least one field to update' },
  );

export type UpdatePharmacyBySuperAdminInput = z.infer<
  typeof updatePharmacyBySuperAdminSchema
>;
export type UpdateSubscriptionInput = z.infer<typeof updateSubscriptionSchema>;
export type UpdateOwnerUserInput = z.infer<typeof updateOwnerUserSchema>;
