import { z } from 'zod';

const CLOUD_NAME_REGEX = /^[a-zA-Z0-9_-]{2,80}$/;
const FOLDER_REGEX = /^[a-zA-Z0-9_/-]{1,120}$/;

const optionalTrimmed = z.preprocess((val) => {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return val;
}, z.string().optional());

const optionalNullableText = (max = 120) =>
  z.preprocess((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      return trimmed === '' ? null : trimmed;
    }
    return val;
  }, z.string().max(max).nullable().optional());

export const upsertCloudinarySchema = z.object({
  cloudName: z
    .string()
    .trim()
    .regex(
      CLOUD_NAME_REGEX,
      'Cloud name must be 2–80 characters (letters, numbers, hyphens, or underscores)',
    ),
  apiKey: optionalTrimmed.refine(
    (v) => v === undefined || (v.length >= 6 && v.length <= 120),
    'API Key must be between 6 and 120 characters',
  ),
  apiSecret: optionalTrimmed.refine(
    (v) => v === undefined || (v.length >= 8 && v.length <= 160),
    'API Secret must be between 8 and 160 characters',
  ),
  folder: z.preprocess((val) => {
    if (val === undefined || val === null) return undefined;
    if (typeof val === 'string') {
      const normalized = val.trim().replace(/^\/+|\/+$/g, '');
      return normalized === '' ? undefined : normalized;
    }
    return val;
  }, z.string().regex(FOLDER_REGEX, 'Folder may only contain letters, numbers, "_", "-", and "/"').optional()),
  uploadPreset: optionalNullableText(100),
  isEnabled: z.boolean().default(true),
});

export const testCloudinarySchema = z.object({
  cloudName: optionalTrimmed.refine(
    (v) => v === undefined || CLOUD_NAME_REGEX.test(v),
    'Cloud name must be 2–80 characters (letters, numbers, hyphens, or underscores)',
  ),
  apiKey: optionalTrimmed,
  apiSecret: optionalTrimmed,
});

export type UpsertCloudinaryInput = z.infer<typeof upsertCloudinarySchema>;
export type TestCloudinaryInput = z.infer<typeof testCloudinarySchema>;
