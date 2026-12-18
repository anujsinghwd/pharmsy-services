import { z } from 'zod';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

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
  address: optionalCreateText(300),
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
  address: optionalUpdateText(300),
  openingBalance: z.number().optional(),
  isActive: z.boolean().optional(),
});

export type SupplierInput = z.infer<typeof supplierSchema>;
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;
