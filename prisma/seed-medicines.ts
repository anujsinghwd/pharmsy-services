import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { UserRole } from '@prisma/client';
import { prisma } from '../src/db/prisma.js';
import {
  medicineSchema,
  type MedicineInput,
} from '../src/modules/medicines/medicines.schema.js';
import { medicinesService } from '../src/modules/medicines/medicines.service.js';
import { suppliersService } from '../src/modules/parties/suppliers.service.js';
import { purchasesService } from '../src/modules/purchases/purchases.service.js';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out;
}

function loadRowsFromFile(filePath: string): MedicineInput[] {
  const absPath = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(process.cwd(), filePath);

  if (!fs.existsSync(absPath)) {
    throw new Error(`Seed file not found: ${absPath}`);
  }

  const rawText = fs.readFileSync(absPath, 'utf-8');
  let rawRows: Array<Record<string, unknown>>;

  if (absPath.toLowerCase().endsWith('.csv')) {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return [];
    const headers = parseCsvLine(lines[0]!).map((h) => h.trim());
    rawRows = lines.slice(1).map((line) => {
      const cols = parseCsvLine(line);
      const record: Record<string, unknown> = {};
      headers.forEach((header, idx) => {
        const val = cols[idx]?.trim() ?? '';
        if (val !== '') {
          record[header] = val;
        }
      });
      return record;
    });
  } else {
    const parsed = JSON.parse(rawText);
    if (!Array.isArray(parsed)) {
      throw new Error('JSON seed file must contain an array of medicines');
    }
    rawRows = parsed;
  }

  const numericKeys = new Set([
    'conversionFactor',
    'gstRate',
    'mrp',
    'defaultPurchasePrice',
    'defaultSellingPrice',
    'minStockLevel',
  ]);

  return rawRows.map((row, idx) => {
    const coerced: Record<string, unknown> = { ...row };
    for (const key of numericKeys) {
      if (coerced[key] !== undefined && coerced[key] !== '') {
        coerced[key] = Number(coerced[key]);
      }
    }
    const validated = medicineSchema.safeParse(coerced);
    if (!validated.success) {
      throw new Error(
        `Invalid medicine at row ${idx + 1}: ${validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
      );
    }
    return validated.data;
  });
}

async function resolveTargetPharmacies() {
  const pharmacyIdArg = getArg('--pharmacy-id');
  const usernameArg = getArg('--username');
  const allTenants = hasFlag('--all-tenants');

  if (pharmacyIdArg) {
    const pharmacy = await prisma.pharmacy.findUnique({
      where: { id: pharmacyIdArg },
      include: { users: { orderBy: { createdAt: 'asc' } } },
    });
    if (!pharmacy) throw new Error(`Pharmacy not found: ${pharmacyIdArg}`);
    return [pharmacy];
  }

  if (usernameArg) {
    const user = await prisma.user.findUnique({
      where: { username: usernameArg },
      include: {
        pharmacy: { include: { users: { orderBy: { createdAt: 'asc' } } } },
      },
    });
    if (!user) throw new Error(`User not found: ${usernameArg}`);
    return [user.pharmacy];
  }

  const pharmacies = await prisma.pharmacy.findMany({
    include: { users: { orderBy: { createdAt: 'asc' } } },
    orderBy: { createdAt: 'asc' },
  });

  if (pharmacies.length === 0) {
    throw new Error(
      'No pharmacies found in database. Register a pharmacy first (via /register or npm run db:seed:e2e).',
    );
  }

  if (allTenants || pharmacies.length === 1) {
    return pharmacies;
  }

  const summary = pharmacies
    .map((p) => `  - ${p.name} (id=${p.id}, owner=${p.users[0]?.username ?? 'n/a'})`)
    .join('\n');
  throw new Error(
    `Multiple pharmacy tenants exist. Pass --pharmacy-id <id>, --username <user>, or --all-tenants:\n${summary}`,
  );
}

async function seedOpeningStockForPharmacy(
  pharmacyId: string,
  actorId: string,
  importedCodes: string[],
) {
  if (importedCodes.length === 0) return 0;

  let supplier = await prisma.supplier.findFirst({
    where: { pharmacyId, name: 'All-Category Seed Distributors', isActive: true },
  });
  if (!supplier) {
    supplier = await suppliersService.create(pharmacyId, actorId, {
      name: 'All-Category Seed Distributors',
      contactPerson: 'Seed Wholesaler',
      phone: '9800012345',
      address: 'Wholesale Pharma Market',
      openingBalance: 0,
    });
  }

  const medicines = await prisma.medicine.findMany({
    where: { pharmacyId, code: { in: importedCodes }, isActive: true },
    orderBy: { code: 'asc' },
  });

  const existingBatchCounts = await prisma.medicineBatch.groupBy({
    by: ['medicineId'],
    where: { pharmacyId, medicineId: { in: medicines.map((m) => m.id) } },
    _count: true,
  });
  const hasBatch = new Set(existingBatchCounts.map((b) => b.medicineId));
  const needsStock = medicines.filter((m) => !hasBatch.has(m.id));
  if (needsStock.length === 0) return 0;

  const now = Date.now();
  const invoiceSuffix = String(now).slice(-6);
  await purchasesService.create(pharmacyId, actorId, {
    supplierId: supplier.id,
    supplierInvoiceNumber: `SEED-INV-${invoiceSuffix}`,
    invoiceDate: new Date().toISOString(),
    notes: 'Auto-generated opening stock across medicine categories (--with-stock)',
    allowDuplicateInvoice: true,
    items: needsStock.map((m, idx) => {
      // Mix normal expiry (365-540d) and near-expiry (45d) every 8th item for testing alerts & FEFO
      const daysUntilExpiry = idx % 8 === 3 ? 45 : 365 + (idx % 6) * 30;
      const qtySellingUnits = m.conversionFactor === 1 ? 10 : 5;
      return {
        medicineId: m.id,
        batchNumber: `${m.code.replace(/[^A-Z0-9]/gi, '')}-B1`,
        expiryDate: new Date(now + daysUntilExpiry * 86_400_000).toISOString(),
        qty: qtySellingUnits,
        freeQty: 0,
        isBaseUnit: false,
        purchasePrice: Number(m.defaultPurchasePrice),
        mrp: Number(m.mrp),
        sellingPrice: Number(m.defaultSellingPrice),
        discountPct: 0,
        gstRate: Number(m.gstRate),
      };
    }),
  });

  return needsStock.length;
}

async function main() {
  const defaultFile = path.resolve(process.cwd(), 'prisma', 'seeds', 'medicines-catalog.json');
  const filePath = getArg('--file') ?? defaultFile;
  const dosageFormFilter = getArg('--dosage-form')?.toLowerCase();
  const categoryFilter = getArg('--category')?.toLowerCase();
  const withStock = hasFlag('--with-stock');

  let rows = loadRowsFromFile(filePath);
  if (dosageFormFilter) {
    rows = rows.filter((r) => (r.dosageForm ?? '').toLowerCase().includes(dosageFormFilter));
  }
  if (categoryFilter) {
    rows = rows.filter((r) => (r.category ?? '').toLowerCase().includes(categoryFilter));
  }

  if (rows.length === 0) {
    console.log('No medicine rows matched the given file/filters.');
    return;
  }

  const pharmacies = await resolveTargetPharmacies();

  for (const pharmacy of pharmacies) {
    const actor =
      pharmacy.users.find((u) => u.role === UserRole.OWNER && u.isActive) ??
      pharmacy.users.find((u) => u.isActive);
    if (!actor) {
      console.warn(`Skipping "${pharmacy.name}" (${pharmacy.id}): no active user found.`);
      continue;
    }

    const result = await medicinesService.bulkImport(pharmacy.id, actor.id, {
      dryRun: false,
      rows,
    });

    const importedCount = 'importedCount' in result ? result.importedCount : 0;
    console.log(
      `[${pharmacy.name}] Ingested ${importedCount} new medicines (${result.errorCount} duplicate codes skipped).`,
    );

    if (withStock) {
      const stocked = await seedOpeningStockForPharmacy(
        pharmacy.id,
        actor.id,
        rows.map((r) => r.code),
      );
      console.log(
        `[${pharmacy.name}] Created opening stock batches for ${stocked} medicines.`,
      );
    }
  }
}

main()
  .catch((err) => {
    console.error('Medicine seed ingestion failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
