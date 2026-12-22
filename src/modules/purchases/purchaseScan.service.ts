import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { ScanPurchaseBillInput } from './purchaseScan.schema.js';

const MAX_DECODED_BYTES = 25 * 1024 * 1024; // 25 MB

interface ScanServiceSupplier {
  name: string | null;
  gstin: string | null;
  phone: string | null;
  dlNumbers: string[];
}

interface ScanServiceBuyer {
  name: string | null;
  gstin: string | null;
  phone: string | null;
}

interface ScanServiceLineItem {
  srNo: number | null;
  itemName: string;
  pack: string | null;
  batchNumber: string | null;
  expiryRaw: string | null;
  expiryDate: string | null;
  hsn: string | null;
  qty: number | null;
  freeRaw: string | null;
  freeQty: number;
  schemeBase: number | null;
  schemeFree: number | null;
  mrp: number | null;
  rate: number | null;
  effectiveRate: number | null;
  discountPct: number | null;
  gstPct: number | null;
  lineAmount: number | null;
  expectedAmount: number | null;
  mathValid: boolean | null;
  confidence: number;
  warnings: string[];
  sourcePage: number | null;
}

interface ScanServiceTotals {
  subtotal: number | null;
  discountAmount: number | null;
  taxableAmount: number | null;
  cgstAmount: number | null;
  sgstAmount: number | null;
  igstAmount: number | null;
  totalTax: number | null;
  roundOff: number | null;
  netAmount: number | null;
  totalQty: number | null;
  totalProducts: number | null;
  mathValid: boolean | null;
}

interface ScanServiceBillDraft {
  billKey: string;
  pages: number[];
  printedPageNumbers: number[];
  isDuplicateInUpload: boolean;
  duplicateOfBillKey: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  invoiceTime: string | null;
  invoiceType: 'CREDIT' | 'CASH' | 'UNKNOWN';
  supplier: ScanServiceSupplier;
  buyer: ScanServiceBuyer;
  items: ScanServiceLineItem[];
  totals: ScanServiceTotals;
  avgConfidence: number;
  warnings: string[];
  status: 'READY' | 'NEEDS_REVIEW' | 'DUPLICATE';
}

interface ScanServiceBatchResponse {
  fileName: string;
  totalPages: number;
  uniqueBillsCount: number;
  duplicatePagesCount: number;
  processingMs: number;
  pages: Array<{
    pageNumber: number;
    sourceMode: 'DIGITAL_PDF' | 'OCR';
    rotationApplied: number;
    invoiceNumber: string | null;
    printedPageNo: number | null;
    lineCount: number;
    avgConfidence: number;
    durationMs: number;
    billKey: string;
    warnings: string[];
  }>;
  bills: ScanServiceBillDraft[];
}

interface SupplierMatchCandidate {
  id: string;
  name: string;
  gstin: string | null;
  phone: string;
  score: number;
  matchedBy: 'GSTIN' | 'EXACT_NAME' | 'FUZZY_NAME';
}

interface MedicineMatchCandidate {
  id: string;
  code: string;
  name: string;
  baseUnit: string;
  sellingUnit: string;
  conversionFactor: number;
  gstRate: number;
  mrp: number;
  defaultPurchasePrice: number;
  defaultSellingPrice: number;
  score: number;
  matchedBy: 'EXACT' | 'NORMALIZED' | 'FUZZY';
}

function normalizeBase(text: string | null | undefined): string {
  return (text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripPharmaNoise(text: string): string {
  return normalizeBase(text)
    .replace(/\b\d+\s*[x*]\s*\d+\b/g, ' ')
    .replace(/\b(tab|tabs|tablet|tablets|cap|caps|capsule|capsules|syr|syrup|inj|ing|injection|vial|vail|ml|mg|gm|mcg|strip|box)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenOverlapScore(query: string, candidate: string): number {
  const qNorm = normalizeBase(query);
  const cNorm = normalizeBase(candidate);
  if (!qNorm || !cNorm) return 0;
  if (qNorm === cNorm) return 1;
  if (cNorm.includes(qNorm) || qNorm.includes(cNorm)) {
    const shorter = Math.min(qNorm.length, cNorm.length);
    const longer = Math.max(qNorm.length, cNorm.length);
    return Number((0.72 + 0.25 * (shorter / longer)).toFixed(3));
  }

  const qTokens = new Set(qNorm.split(' ').filter((t) => t.length >= 2));
  const cTokens = new Set(cNorm.split(' ').filter((t) => t.length >= 2));
  if (qTokens.size === 0 || cTokens.size === 0) return 0;

  let hits = 0;
  for (const qt of qTokens) {
    if (cTokens.has(qt)) {
      hits += 1;
    } else {
      for (const ct of cTokens) {
        if (ct.startsWith(qt) || qt.startsWith(ct)) {
          hits += 0.65;
          break;
        }
      }
    }
  }
  const denom = Math.max(qTokens.size, cTokens.size);
  return Number(Math.min(0.95, hits / denom).toFixed(3));
}

function decodeBase64Payload(raw: string): Buffer {
  const stripped = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
  const cleaned = stripped.replace(/\s+/g, '');
  if (!cleaned) {
    throw new AppError(400, 'File payload is empty');
  }
  const buffer = Buffer.from(cleaned, 'base64');
  if (buffer.length === 0) {
    throw new AppError(400, 'Invalid base64 file content');
  }
  if (buffer.length > MAX_DECODED_BYTES) {
    throw new AppError(413, 'File exceeds maximum allowed size of 25 MB');
  }
  return buffer;
}

function buildScanHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (env.SCAN_SERVICE_API_KEY?.trim()) {
    headers['X-Internal-Api-Key'] = env.SCAN_SERVICE_API_KEY.trim();
  }
  return headers;
}

function matchSupplier(
  extracted: ScanServiceSupplier,
  suppliers: Array<{
    id: string;
    name: string;
    gstin: string | null;
    phone: string;
  }>,
): { matched: SupplierMatchCandidate | null; candidates: SupplierMatchCandidate[] } {
  const extractedGstin = extracted.gstin?.trim().toUpperCase() || null;
  const extractedName = normalizeBase(extracted.name);

  if (extractedGstin) {
    const exact = suppliers.find((s) => s.gstin?.trim().toUpperCase() === extractedGstin);
    if (exact) {
      const candidate: SupplierMatchCandidate = {
        id: exact.id,
        name: exact.name,
        gstin: exact.gstin,
        phone: exact.phone,
        score: 1,
        matchedBy: 'GSTIN',
      };
      return { matched: candidate, candidates: [candidate] };
    }
  }

  if (!extractedName) {
    return { matched: null, candidates: [] };
  }

  const scored: SupplierMatchCandidate[] = [];
  for (const s of suppliers) {
    const normName = normalizeBase(s.name);
    if (normName === extractedName) {
      scored.push({
        id: s.id,
        name: s.name,
        gstin: s.gstin,
        phone: s.phone,
        score: 0.99,
        matchedBy: 'EXACT_NAME',
      });
      continue;
    }
    const score = tokenOverlapScore(extractedName, s.name);
    if (score >= 0.45) {
      scored.push({
        id: s.id,
        name: s.name,
        gstin: s.gstin,
        phone: s.phone,
        score,
        matchedBy: 'FUZZY_NAME',
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 3);
  return {
    matched: top[0] && top[0].score >= 0.6 ? top[0] : null,
    candidates: top,
  };
}

function matchMedicine(
  itemName: string,
  medicines: Array<{
    id: string;
    code: string;
    name: string;
    brandName: string | null;
    genericSalt: string | null;
    gstRate: unknown;
    mrp: unknown;
    baseUnit: string;
    sellingUnit: string;
    conversionFactor: number;
    defaultPurchasePrice: unknown;
    defaultSellingPrice: unknown;
  }>,
): { matched: MedicineMatchCandidate | null; candidates: MedicineMatchCandidate[] } {
  const rawNorm = normalizeBase(itemName);
  const cleanQuery = stripPharmaNoise(itemName);
  if (!rawNorm) return { matched: null, candidates: [] };

  const scored: MedicineMatchCandidate[] = [];

  for (const med of medicines) {
    const medRaw = normalizeBase(med.name);
    const medClean = stripPharmaNoise(med.name);
    const brandNorm = normalizeBase(med.brandName);
    const codeNorm = normalizeBase(med.code);

    let score = 0;
    let matchedBy: MedicineMatchCandidate['matchedBy'] = 'FUZZY';

    if (rawNorm === medRaw || rawNorm === codeNorm) {
      score = 1;
      matchedBy = 'EXACT';
    } else if (cleanQuery && medClean && cleanQuery === medClean) {
      score = 0.96;
      matchedBy = 'NORMALIZED';
    } else {
      const nameScore = tokenOverlapScore(cleanQuery || rawNorm, medClean || medRaw);
      const brandScore = brandNorm ? tokenOverlapScore(cleanQuery || rawNorm, brandNorm) * 0.85 : 0;
      score = Math.max(nameScore, brandScore);
      matchedBy = 'FUZZY';
    }

    if (score >= 0.45) {
      scored.push({
        id: med.id,
        code: med.code,
        name: med.name,
        baseUnit: med.baseUnit,
        sellingUnit: med.sellingUnit,
        conversionFactor: med.conversionFactor,
        gstRate: Number(med.gstRate),
        mrp: Number(med.mrp),
        defaultPurchasePrice: Number(med.defaultPurchasePrice),
        defaultSellingPrice: Number(med.defaultSellingPrice),
        score: Number(score.toFixed(3)),
        matchedBy,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 3);
  return {
    matched: top[0] && top[0].score >= 0.6 ? top[0] : null,
    candidates: top,
  };
}

function toIsoDateTime(dateStr: string | null): string | null {
  if (!dateStr) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return `${dateStr}T00:00:00.000Z`;
  }
  return null;
}

export const purchaseScanService = {
  async getHealth() {
    const baseUrl = env.SCAN_SERVICE_URL.replace(/\/+$/, '');
    try {
      const res = await fetch(`${baseUrl}/health`, {
        method: 'GET',
        headers: buildScanHeaders(),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        return {
          reachable: false,
          url: baseUrl,
          statusCode: res.status,
          error: `Scan service returned HTTP ${res.status}`,
        };
      }
      const data = (await res.json()) as Record<string, unknown>;
      return {
        reachable: true,
        url: baseUrl,
        ...data,
      };
    } catch (err) {
      return {
        reachable: false,
        url: baseUrl,
        error: err instanceof Error ? err.message : 'Unable to reach scan service',
      };
    }
  },

  async scanAndMatch(pharmacyId: string, input: ScanPurchaseBillInput) {
    const fileBuffer = decodeBase64Payload(input.fileBase64);
    const baseUrl = env.SCAN_SERVICE_URL.replace(/\/+$/, '');

    const form = new FormData();
    const blob = new Blob([fileBuffer], { type: input.mimeType });
    form.append('file', blob, input.fileName);

    let scanResponse: ScanServiceBatchResponse;
    try {
      const res = await fetch(`${baseUrl}/v1/scan/purchase-bills`, {
        method: 'POST',
        headers: buildScanHeaders(),
        body: form,
        signal: AbortSignal.timeout(env.SCAN_SERVICE_TIMEOUT_MS),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        let detail = `Scan service failed (HTTP ${res.status})`;
        try {
          const parsed = JSON.parse(errText) as { detail?: string };
          if (parsed.detail) detail = parsed.detail;
        } catch {
          if (errText) detail = `${detail}: ${errText.slice(0, 200)}`;
        }
        throw new AppError(res.status >= 400 && res.status < 500 ? res.status : 502, detail);
      }

      scanResponse = (await res.json()) as ScanServiceBatchResponse;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        503,
        `Purchase scan service is unavailable at ${baseUrl}. Ensure the FastAPI scan daemon is running.`,
      );
    }

    const [pharmacy, suppliers, medicines] = await Promise.all([
      prisma.pharmacy.findUnique({
        where: { id: pharmacyId },
        select: { id: true, name: true, gstin: true, phone: true },
      }),
      prisma.supplier.findMany({
        where: { pharmacyId, isActive: true },
        select: { id: true, name: true, gstin: true, phone: true },
      }),
      prisma.medicine.findMany({
        where: { pharmacyId, isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          brandName: true,
          genericSalt: true,
          baseUnit: true,
          sellingUnit: true,
          conversionFactor: true,
          gstRate: true,
          mrp: true,
          defaultPurchasePrice: true,
          defaultSellingPrice: true,
        },
      }),
    ]);

    // Check which scanned invoice numbers already exist in this pharmacy
    const candidateInvoiceNumbers = Array.from(
      new Set(
        scanResponse.bills
          .map((b) => b.invoiceNumber?.trim())
          .filter((v): v is string => Boolean(v)),
      ),
    );
    const existingInvoices = candidateInvoiceNumbers.length
      ? await prisma.purchaseInvoice.findMany({
          where: {
            pharmacyId,
            supplierInvoiceNumber: { in: candidateInvoiceNumbers },
          },
          select: {
            id: true,
            supplierId: true,
            supplierInvoiceNumber: true,
          },
        })
      : [];

    const existingInvoiceMap = new Set(
      existingInvoices.map(
        (inv) => `${inv.supplierId}|${inv.supplierInvoiceNumber.trim().toUpperCase()}`,
      ),
    );

    const pharmacyGstin = pharmacy?.gstin?.trim().toUpperCase() || null;
    const pharmacyNameNorm = normalizeBase(pharmacy?.name);

    const enrichedBills = scanResponse.bills.map((bill) => {
      const supplierMatch = matchSupplier(bill.supplier, suppliers);
      const warnings = [...bill.warnings];

      // Soft buyer mismatch check (useful when one multi-bill PDF contains invoices for multiple stores)
      const buyerGstin = bill.buyer.gstin?.trim().toUpperCase() || null;
      const buyerNameNorm = normalizeBase(bill.buyer.name);
      if (pharmacyGstin && buyerGstin && buyerGstin !== pharmacyGstin) {
        warnings.push(
          `Buyer GSTIN (${buyerGstin}) does not match your pharmacy GSTIN (${pharmacyGstin}). Verify this bill belongs to your store.`,
        );
      } else if (
        !buyerGstin &&
        pharmacyNameNorm &&
        buyerNameNorm &&
        tokenOverlapScore(buyerNameNorm, pharmacyNameNorm) < 0.45
      ) {
        warnings.push(
          `Bill appears addressed to "${bill.buyer.name}", which differs from "${pharmacy?.name}".`,
        );
      }

      const duplicateInDb =
        Boolean(supplierMatch.matched && bill.invoiceNumber) &&
        existingInvoiceMap.has(
          `${supplierMatch.matched!.id}|${bill.invoiceNumber!.trim().toUpperCase()}`,
        );

      if (duplicateInDb) {
        warnings.push(
          `Invoice "${bill.invoiceNumber}" already exists for ${supplierMatch.matched!.name}.`,
        );
      }

      if (!supplierMatch.matched) {
        warnings.push(
          bill.supplier.name
            ? `Supplier "${bill.supplier.name}" not matched automatically — select or add supplier.`
            : 'Supplier could not be matched — select supplier.',
        );
      }

      const enrichedItems = bill.items.map((item) => {
        const medMatch = matchMedicine(item.itemName, medicines);
        const isScheme = Boolean(item.schemeBase && item.schemeFree !== null);
        const suggestedPurchasePrice = isScheme
          ? item.effectiveRate ?? item.rate ?? medMatch.matched?.defaultPurchasePrice ?? 0
          : item.rate ?? medMatch.matched?.defaultPurchasePrice ?? 0;

        return {
          ...item,
          matchedMedicine: medMatch.matched,
          medicineCandidates: medMatch.candidates,
          suggestedPurchaseItem: {
            medicineId: medMatch.matched?.id ?? null,
            batchNumber: item.batchNumber ?? '',
            expiryDate: toIsoDateTime(item.expiryDate),
            qty:
              item.qty !== null && item.qty > 0 ? Math.max(1, Math.round(item.qty)) : 1,
            // For X+Y scheme rows, keep freeQty = 0 by default because the scheme rate is already applied
            // to effectiveRate; user can adjust freeQty explicitly during review if physically received extra.
            freeQty: isScheme ? 0 : Math.max(0, Math.round(item.freeQty ?? 0)),
            isBaseUnit: false,
            purchasePrice: Number(suggestedPurchasePrice.toFixed(2)),
            mrp: Number((item.mrp ?? medMatch.matched?.mrp ?? 0).toFixed(2)),
            sellingPrice: Number(
              (item.mrp ?? medMatch.matched?.defaultSellingPrice ?? 0).toFixed(2),
            ),
            discountPct: Number((item.discountPct ?? 0).toFixed(2)),
            gstRate: Number((item.gstPct ?? medMatch.matched?.gstRate ?? 12).toFixed(2)),
          },
        };
      });

      const unmatchedItemCount = enrichedItems.filter((i) => !i.matchedMedicine).length;
      if (unmatchedItemCount > 0) {
        warnings.push(
          `${unmatchedItemCount} medicine ${unmatchedItemCount === 1 ? 'row needs' : 'rows need'} matching or creation.`,
        );
      }

      let status: 'READY' | 'NEEDS_REVIEW' | 'DUPLICATE' = bill.status;
      if (bill.isDuplicateInUpload || duplicateInDb) {
        status = 'DUPLICATE';
      } else if (
        supplierMatch.matched &&
        unmatchedItemCount === 0 &&
        bill.invoiceNumber &&
        bill.invoiceDate &&
        enrichedItems.length > 0 &&
        enrichedItems.every(
          (i) => i.mathValid !== false && Boolean(i.batchNumber) && Boolean(i.expiryDate),
        ) &&
        bill.totals.mathValid !== false
      ) {
        status = 'READY';
      } else {
        status = 'NEEDS_REVIEW';
      }

      return {
        ...bill,
        invoiceDateIso: toIsoDateTime(bill.invoiceDate),
        duplicateInDb,
        matchedSupplier: supplierMatch.matched,
        supplierCandidates: supplierMatch.candidates,
        items: enrichedItems,
        warnings,
        status,
      };
    });

    return {
      fileName: scanResponse.fileName,
      totalPages: scanResponse.totalPages,
      uniqueBillsCount: scanResponse.uniqueBillsCount,
      duplicatePagesCount: scanResponse.duplicatePagesCount,
      processingMs: scanResponse.processingMs,
      pages: scanResponse.pages,
      bills: enrichedBills,
    };
  },
};
