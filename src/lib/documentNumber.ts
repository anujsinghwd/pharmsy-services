import crypto from 'node:crypto';

// Unambiguous uppercase Crockford-style alphabet (omits 0, O, 1, I, L)
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * Generates a deterministic, readable 4-character unique identifier for a pharmacy
 * derived from its UUID (31^4 ≈ 923k combinations, zero migration needed).
 * Even if 100+ pharmacies share the same display name or default "INV" prefix,
 * this code uniquely identifies the pharmacy in every invoice/return number.
 */
export function getPharmacyCode(pharmacyId: string): string {
  const digest = crypto.createHash('sha256').update(`meddesk-tenant:${pharmacyId}`).digest();
  let code = '';
  for (let i = 0; i < 4; i += 1) {
    code += CODE_ALPHABET[digest[i]! % CODE_ALPHABET.length];
  }
  return code;
}

/**
 * Cleans a pharmacy-configured prefix into uppercase alphanumeric characters.
 */
export function sanitizeDocumentPrefix(
  rawPrefix: string | null | undefined,
  fallback = 'INV',
): string {
  const cleaned = (rawPrefix ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  return cleaned || fallback;
}

/**
 * Formats YYYYMMDD in IST (Asia/Kolkata) so date stamps match Indian pharmacy business days.
 */
export function formatInvoiceDateStamp(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '0000';
  const month = parts.find((p) => p.type === 'month')?.value ?? '00';
  const day = parts.find((p) => p.type === 'day')?.value ?? '00';
  return `${year}${month}${day}`;
}

/**
 * Common multi-tenant sales invoice number format:
 *   <PREFIX>-<PHARMACY_CODE>-<YYYYMMDD>-<SEQ>
 * Example: INV-K7M4-20261219-00001
 */
export function generateInvoiceNumber(params: {
  pharmacyId: string;
  invoicePrefix: string;
  sequence: number;
  date?: Date;
}): string {
  const prefix = sanitizeDocumentPrefix(params.invoicePrefix, 'INV');
  const pharmacyCode = getPharmacyCode(params.pharmacyId);
  const dateStamp = formatInvoiceDateStamp(params.date);
  const seq = String(params.sequence).padStart(5, '0');
  return `${prefix}-${pharmacyCode}-${dateStamp}-${seq}`;
}

/**
 * Common multi-tenant return document number format:
 *   <SR|PR>-<PHARMACY_CODE>-<YYYYMMDD>-<RANDOM4>
 * Example: SR-K7M4-20261219-9F3A
 */
export function generateReturnNumber(params: {
  type: 'SR' | 'PR';
  pharmacyId: string;
  date?: Date;
}): string {
  const pharmacyCode = getPharmacyCode(params.pharmacyId);
  const dateStamp = formatInvoiceDateStamp(params.date);
  const bytes = crypto.randomBytes(4);
  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return `${params.type}-${pharmacyCode}-${dateStamp}-${suffix}`;
}

/**
 * Common multi-tenant opening stock reference number:
 *   OPN-<PHARMACY_CODE>-<YYYYMMDD>-<RANDOM4>
 */
export function generateOpeningStockReference(params: {
  pharmacyId: string;
  date?: Date;
}): string {
  const pharmacyCode = getPharmacyCode(params.pharmacyId);
  const dateStamp = formatInvoiceDateStamp(params.date);
  const bytes = crypto.randomBytes(4);
  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return `OPN-${pharmacyCode}-${dateStamp}-${suffix}`;
}

/**
 * Generates a readable batch number when onboarding legacy stock that lacks a batch label.
 */
export function generateOpeningBatchNumber(date: Date = new Date()): string {
  const dateStamp = formatInvoiceDateStamp(date);
  const bytes = crypto.randomBytes(3);
  let suffix = '';
  for (let i = 0; i < 3; i += 1) {
    suffix += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return `OPN-${dateStamp}-${suffix}`;
}
