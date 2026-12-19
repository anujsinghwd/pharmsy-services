import { z } from 'zod';

const AADHAAR_REGEX = /^[2-9]\d{11}$/;

const optionalCreateAadhaar = z.preprocess(
  (val) => {
    if (typeof val === 'string') {
      const cleaned = val.replace(/[\s-]+/g, '').trim();
      return cleaned === '' ? undefined : cleaned;
    }
    return val;
  },
  z
    .string()
    .regex(
      AADHAAR_REGEX,
      'Aadhaar number must be a valid 12-digit number (cannot start with 0 or 1)',
    )
    .optional(),
);

const optionalUpdateAadhaar = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === 'string') {
      const cleaned = val.replace(/[\s-]+/g, '').trim();
      return cleaned === '' ? null : cleaned;
    }
    return val;
  },
  z
    .string()
    .regex(
      AADHAAR_REGEX,
      'Aadhaar number must be a valid 12-digit number (cannot start with 0 or 1)',
    )
    .nullable()
    .optional(),
);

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

export const customerSchema = z
  .object({
    name: z.string().trim().min(2, 'Customer name must be at least 2 characters').max(200),
    phone: optionalCreateText(20),
    email: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z.string().trim().email('Enter a valid email address').optional(),
    ),
    address: optionalCreateText(300),
    aadhaarNumber: optionalCreateAadhaar,
    defaultDiscountPct: z.number().min(0).max(50).default(0),
    isCreditAllowed: z.boolean().default(false),
    creditLimit: z.number().nonnegative().default(0),
    openingBalance: z.number().default(0),
  })
  .refine(
    (data) => !data.isCreditAllowed || Boolean(data.phone && data.phone.length >= 8),
    {
      message: 'Credit-eligible customers must have an identifiable mobile number (min 8 digits)',
      path: ['phone'],
    },
  );

export const updateCustomerSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  phone: optionalUpdateText(20),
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
  address: optionalUpdateText(300),
  aadhaarNumber: optionalUpdateAadhaar,
  defaultDiscountPct: z.number().min(0).max(50).optional(),
  isCreditAllowed: z.boolean().optional(),
  creditLimit: z.number().nonnegative().optional(),
  openingBalance: z.number().optional(),
  isActive: z.boolean().optional(),
});

export type CustomerInput = z.infer<typeof customerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
