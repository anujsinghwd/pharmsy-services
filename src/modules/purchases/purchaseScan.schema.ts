import { z } from 'zod';

const ALLOWED_SCAN_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/bmp',
  'image/tiff',
] as const;

export const scanPurchaseBillSchema = z.object({
  fileName: z.string().trim().min(1, 'File name is required').max(200),
  mimeType: z.enum(ALLOWED_SCAN_MIME_TYPES),
  // Supports raw base64 or a full data URI (e.g. data:application/pdf;base64,...)
  fileBase64: z.string().min(16, 'File content is required'),
});

export type ScanPurchaseBillInput = z.infer<typeof scanPurchaseBillSchema>;
