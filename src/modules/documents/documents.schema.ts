import { DocumentCategory } from '@prisma/client';
import { z } from 'zod';
import { ALLOWED_DOCUMENT_MIME_TYPES } from './cloudinary.client.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const optionalNullableText = (max = 150) =>
  z.preprocess((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      return trimmed === '' ? null : trimmed;
    }
    return val;
  }, z.string().max(max).nullable().optional());

const optionalNullableDate = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? null : trimmed;
  }
  return val;
}, z.string().regex(DATE_REGEX, 'Date must be YYYY-MM-DD').nullable().optional());

const baseMetadataFields = {
  title: z.string().trim().min(2, 'Document title must be at least 2 characters').max(150),
  category: z.nativeEnum(DocumentCategory),
  documentNumber: optionalNullableText(100),
  issuingAuthority: optionalNullableText(150),
  holderName: optionalNullableText(120),
  issueDate: optionalNullableDate,
  expiryDate: optionalNullableDate,
  reminderDays: z.coerce.number().int().min(1).max(365).default(30),
  notes: optionalNullableText(500),
};

function validateDateRange(
  issueDate: string | null | undefined,
  expiryDate: string | null | undefined,
  ctx: z.RefinementCtx,
) {
  if (issueDate && expiryDate && expiryDate < issueDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['expiryDate'],
      message: 'Expiry date cannot be earlier than issue date',
    });
  }
}

export const createDocumentSchema = z
  .object({
    ...baseMetadataFields,
    fileName: z.string().trim().min(1, 'File name is required').max(255),
    mimeType: z.enum(ALLOWED_DOCUMENT_MIME_TYPES),
    fileBase64: z.string().min(1, 'Document file is required'),
  })
  .superRefine((data, ctx) => validateDateRange(data.issueDate, data.expiryDate, ctx));

export const updateDocumentSchema = z
  .object({
    title: baseMetadataFields.title.optional(),
    category: baseMetadataFields.category.optional(),
    documentNumber: baseMetadataFields.documentNumber,
    issuingAuthority: baseMetadataFields.issuingAuthority,
    holderName: baseMetadataFields.holderName,
    issueDate: baseMetadataFields.issueDate,
    expiryDate: baseMetadataFields.expiryDate,
    reminderDays: z.coerce.number().int().min(1).max(365).optional(),
    notes: baseMetadataFields.notes,
    fileName: z.string().trim().min(1).max(255).optional(),
    mimeType: z.enum(ALLOWED_DOCUMENT_MIME_TYPES).optional(),
    fileBase64: z.string().min(1).optional(),
  })
  .superRefine((data, ctx) => {
    validateDateRange(data.issueDate, data.expiryDate, ctx);
    const hasFileAny = Boolean(data.fileBase64 || data.fileName || data.mimeType);
    if (hasFileAny && (!data.fileBase64 || !data.fileName || !data.mimeType)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fileBase64'],
        message: 'Replacement file requires fileName, mimeType, and fileBase64',
      });
    }
  });

export type CreateDocumentInput = z.infer<typeof createDocumentSchema>;
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>;
