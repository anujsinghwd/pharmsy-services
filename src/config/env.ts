import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters').default('dev-pharmacy-secret-change-in-prod'),
  JWT_EXPIRES_IN: z.string().default('12h'),
  CSRF_SECRET: z.string().min(16).optional(),
  INTEGRATION_ENCRYPTION_KEY: z.string().min(16).optional(),
  PII_ENCRYPTION_KEY: z.string().min(16).optional(),
  SCAN_SERVICE_URL: z.string().url().default('http://127.0.0.1:8100'),
  SCAN_SERVICE_API_KEY: z.string().optional(),
  SCAN_SERVICE_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
});

const parsed = envSchema.safeParse({
  ...process.env,
  DATABASE_URL:
    process.env.DATABASE_URL ??
    'postgresql://pharmacy:pharmacy_dev@localhost:5432/pharmacy_db?schema=public',
});

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
