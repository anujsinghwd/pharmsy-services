import { z } from 'zod';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const UPI_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;

const optionalCreateText = (max = 200) =>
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

const optionalUpdateText = (max = 200) =>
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

const optionalCreateCreditDays = z.preprocess(
  (val) => {
    if (val === undefined || val === null || val === '') return undefined;
    const num = Number(val);
    return Number.isNaN(num) ? val : num;
  },
  z
    .number()
    .int('Credit period must be whole days')
    .min(0, 'Credit period cannot be negative')
    .max(365, 'Credit period cannot exceed 365 days')
    .optional(),
);

const optionalUpdateCreditDays = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    const num = Number(val);
    return Number.isNaN(num) ? val : num;
  },
  z
    .number()
    .int('Credit period must be whole days')
    .min(0, 'Credit period cannot be negative')
    .max(365, 'Credit period cannot exceed 365 days')
    .nullable()
    .optional(),
);

export const supplierSchema = z.object({
  name: z.string().trim().min(2, 'Supplier name must be at least 2 characters').max(200),
  contactPerson: optionalCreateText(150),
  phone: z.string().trim().min(8, 'Phone number must be at least 8 digits').max(20),
  email: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().email('Enter a valid email address').optional(),
  ),
  gstin: z.preprocess(
    (val) => {
      if (typeof val === 'string') {
        const trimmed = val.trim().toUpperCase();
        return trimmed === '' ? undefined : trimmed;
      }
      return val;
    },
    z
      .string()
      .regex(GSTIN_REGEX, 'GSTIN must be a valid 15-character Indian GSTIN')
      .optional(),
  ),
  dlNumber: optionalCreateText(150),
  address: optionalCreateText(300),
  city: optionalCreateText(100),
  state: optionalCreateText(100),
  country: z.preprocess(
    (val) => {
      if (typeof val === 'string') {
        const trimmed = val.trim();
        return trimmed === '' ? 'India' : trimmed;
      }
      return val ?? 'India';
    },
    z.string().max(100).default('India'),
  ),
  creditPeriodDays: optionalCreateCreditDays,
  paymentTerms: optionalCreateText(150),
  bankName: optionalCreateText(150),
  bankAccountNumber: optionalCreateText(40),
  bankIfscCode: z.preprocess(
    (val) => {
      if (typeof val === 'string') {
        const trimmed = val.trim().toUpperCase();
        return trimmed === '' ? undefined : trimmed;
      }
      return val;
    },
    z
      .string()
      .regex(IFSC_REGEX, 'IFSC code must be a valid 11-character code (e.g. BARB0PATFAT)')
      .optional(),
  ),
  upiId: z.preprocess(
    (val) => {
      if (typeof val === 'string') {
        const trimmed = val.trim();
        return trimmed === '' ? undefined : trimmed;
      }
      return val;
    },
    z
      .string()
      .max(100)
      .regex(UPI_REGEX, 'Enter a valid UPI ID (e.g. supplier@upi)')
      .optional(),
  ),
  openingBalance: z.number().default(0),
});

export const updateSupplierSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  contactPerson: optionalUpdateText(150),
  phone: z.string().trim().min(8).max(20).optional(),
  email: z.preprocess(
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
  ),
  gstin: z.preprocess(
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
      .regex(GSTIN_REGEX, 'GSTIN must be a valid 15-character Indian GSTIN')
      .nullable()
      .optional(),
  ),
  dlNumber: optionalUpdateText(150),
  address: optionalUpdateText(300),
  city: optionalUpdateText(100),
  state: optionalUpdateText(100),
  country: optionalUpdateText(100),
  creditPeriodDays: optionalUpdateCreditDays,
  paymentTerms: optionalUpdateText(150),
  bankName: optionalUpdateText(150),
  bankAccountNumber: optionalUpdateText(40),
  bankIfscCode: z.preprocess(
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
      .regex(IFSC_REGEX, 'IFSC code must be a valid 11-character code (e.g. BARB0PATFAT)')
      .nullable()
      .optional(),
  ),
  upiId: z.preprocess(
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
      .max(100)
      .regex(UPI_REGEX, 'Enter a valid UPI ID (e.g. supplier@upi)')
      .nullable()
      .optional(),
  ),
  openingBalance: z.number().optional(),
  isActive: z.boolean().optional(),
});

export type SupplierInput = z.infer<typeof supplierSchema>;
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;
