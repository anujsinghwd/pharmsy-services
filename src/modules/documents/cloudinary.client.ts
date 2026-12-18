import crypto from 'node:crypto';
import { AppError } from '../../middleware/errorHandler.js';
import type { DecryptedCloudinaryCredentials } from '../integrations/integrations.service.js';

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedDocumentMimeType = (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number];

export interface ValidatedFileBuffer {
  buffer: Buffer;
  fileSizeBytes: number;
  mimeType: AllowedDocumentMimeType;
}

export interface CloudinaryUploadResult {
  publicId: string;
  secureUrl: string;
  resourceType: string;
  format: string | null;
  bytes: number;
}

function matchesMagicBytes(buf: Buffer, mimeType: AllowedDocumentMimeType): boolean {
  if (buf.length < 4) return false;
  switch (mimeType) {
    case 'application/pdf':
      return buf.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'image/jpeg':
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/png':
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    case 'image/webp':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
  }
}

export function decodeAndValidateDocumentFile(
  fileBase64: string,
  mimeType: AllowedDocumentMimeType,
): ValidatedFileBuffer {
  const cleaned = fileBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!cleaned) {
    throw new AppError(400, 'Document file payload is empty.');
  }

  const buffer = Buffer.from(cleaned, 'base64');
  if (buffer.byteLength === 0) {
    throw new AppError(400, 'Unable to decode uploaded document file.');
  }
  if (buffer.byteLength > MAX_DOCUMENT_BYTES) {
    const mb = (buffer.byteLength / (1024 * 1024)).toFixed(2);
    throw new AppError(
      400,
      `Document size (${mb} MB) exceeds the maximum allowed limit of 5 MB.`,
    );
  }
  if (!matchesMagicBytes(buffer, mimeType)) {
    throw new AppError(
      400,
      `Uploaded file contents do not match the declared file type (${mimeType}).`,
    );
  }

  return {
    buffer,
    fileSizeBytes: buffer.byteLength,
    mimeType,
  };
}

function signCloudinaryParams(
  params: Record<string, string | number>,
  apiSecret: string,
): string {
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${toSign}${apiSecret}`).digest('hex');
}

export async function uploadToCloudinary(
  credentials: DecryptedCloudinaryCredentials,
  pharmacyId: string,
  file: ValidatedFileBuffer,
  fileName: string,
): Promise<CloudinaryUploadResult> {
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `${credentials.folder}/${pharmacyId}`;
  const signParams: Record<string, string | number> = {
    folder,
    timestamp,
  };
  if (credentials.uploadPreset) {
    signParams.upload_preset = credentials.uploadPreset;
  }

  const signature = signCloudinaryParams(signParams, credentials.apiSecret);
  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }),
    fileName,
  );
  form.append('api_key', credentials.apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  if (credentials.uploadPreset) {
    form.append('upload_preset', credentials.uploadPreset);
  }
  form.append('signature', signature);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(credentials.cloudName)}/auto/upload`,
    {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(30_000),
    },
  );

  const payload = (await response.json().catch(() => null)) as {
    public_id?: string;
    secure_url?: string;
    resource_type?: string;
    format?: string;
    bytes?: number;
    error?: { message?: string };
  } | null;

  if (!response.ok || !payload?.public_id || !payload?.secure_url) {
    const reason =
      payload?.error?.message ?? `Cloudinary upload failed (HTTP ${response.status})`;
    throw new AppError(502, reason);
  }

  return {
    publicId: payload.public_id,
    secureUrl: payload.secure_url,
    resourceType: payload.resource_type ?? 'image',
    format: payload.format ?? null,
    bytes: payload.bytes ?? file.fileSizeBytes,
  };
}

export async function deleteFromCloudinary(
  credentials: DecryptedCloudinaryCredentials,
  publicId: string,
  resourceType: string,
): Promise<void> {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams(
    { public_id: publicId, timestamp },
    credentials.apiSecret,
  );

  const form = new FormData();
  form.append('public_id', publicId);
  form.append('api_key', credentials.apiKey);
  form.append('timestamp', String(timestamp));
  form.append('signature', signature);

  try {
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(credentials.cloudName)}/${encodeURIComponent(resourceType)}/destroy`,
      {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) {
      console.warn(
        `Cloudinary asset delete returned ${response.status} for ${publicId}`,
      );
    }
  } catch (err) {
    console.warn(`Cloudinary asset delete failed for ${publicId}:`, err);
  }
}
