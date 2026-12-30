import { z } from 'zod';
import { UserRole } from '@prisma/client';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PINCODE_REGEX = /^[1-9][0-9]{5}$/;

const optionalText = (max = 200) =>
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

const optionalEmail = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      return trimmed === '' ? null : trimmed;
    }
    return val;
  },
  z.string().email('Enter a valid email address').nullable().optional(),
);

const optionalGstin = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim().toUpperCase();
      return trimmed === '' ? null : trimmed;
    }
    return val;
  },
  z
    .string()
    .regex(GSTIN_REGEX, 'GSTIN must be a valid 15-character Indian GSTIN (e.g. 29ABCDE1234F1Z5)')
    .nullable()
    .optional(),
);

const optionalPincode = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      return trimmed === '' ? null : trimmed;
    }
    return val;
  },
  z
    .string()
    .regex(PINCODE_REGEX, 'Pincode must be a valid 6-digit Indian PIN code')
    .nullable()
    .optional(),
);

export const setupSchema = z.object({
  pharmacyName: z.string().trim().min(2, 'Pharmacy name must be at least 2 characters'),
  address: z.string().trim().min(3, 'Address must be at least 3 characters'),
  city: z.string().trim().optional(),
  state: z.string().trim().optional(),
  country: z.string().trim().max(100).optional(),
  pincode: z.string().trim().regex(PINCODE_REGEX, 'Invalid 6-digit pincode').optional(),
  phone: z.string().trim().min(8, 'Contact phone must be at least 8 digits').max(20),
  email: z.string().trim().email('Invalid email address').optional(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(GSTIN_REGEX, 'GSTIN must be a valid 15-character Indian GSTIN')
    .optional(),
  dlNumber: z.string().trim().optional(),
  invoicePrefix: z.string().trim().min(1).max(10).default('INV'),
  ownerName: z.string().trim().min(2),
  username: z.string().trim().min(3),
  password: z.string().min(6),
});

export const loginSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2, 'Pharmacy name must be at least 2 characters').optional(),
  address: z.string().trim().min(3, 'Address must be at least 3 characters').optional(),
  city: optionalText(100),
  state: optionalText(100),
  country: optionalText(100),
  pincode: optionalPincode,
  phone: z.string().trim().min(8, 'Contact phone must be at least 8 digits').max(20).optional(),
  email: optionalEmail,
  gstin: optionalGstin,
  dlNumber: optionalText(100),
  invoicePrefix: z.string().trim().min(1).max(10).optional(),
  nearExpiryDays: z.number().int().min(7).max(365).optional(),
  defaultLowStockQty: z.number().int().min(1).optional(),
  invoiceFooterNote: optionalText(500),
});

export const createUserSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters'),
  username: z.string().trim().toLowerCase().min(3, 'Username must be at least 3 characters'),
  phone: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().optional(),
  ),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  role: z.nativeEnum(UserRole),
  permissions: z.record(z.boolean()).optional(),
});

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).optional(),
  phone: optionalText(30),
  role: z.nativeEnum(UserRole).optional(),
  permissions: z.record(z.boolean()).optional(),
  isActive: z.boolean().optional(),
  reason: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().min(3, 'Reason must be at least 3 characters').max(300).optional(),
  ),
});

export type SetupInput = z.infer<typeof setupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
