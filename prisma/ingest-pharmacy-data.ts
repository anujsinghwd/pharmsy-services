import 'dotenv/config';
import {
  PaymentDirection,
  PaymentMode,
  ReturnDisposition,
  UserRole,
} from '@prisma/client';
import { prisma } from '../src/db/prisma.js';
import { getExtendedMedicineCatalog } from './seeds/extended-medicines.js';
import { medicinesService } from '../src/modules/medicines/medicines.service.js';
import { suppliersService } from '../src/modules/parties/suppliers.service.js';
import { customersService } from '../src/modules/parties/customers.service.js';
import { purchasesService } from '../src/modules/purchases/purchases.service.js';
import { salesService } from '../src/modules/sales/sales.service.js';
import { paymentsService } from '../src/modules/payments/payments.service.js';
import { inventoryService } from '../src/modules/inventory/inventory.service.js';
import { cashService } from '../src/modules/cash/cash.service.js';

// ---- CLI argument helpers ----
function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

function getIntArg(flag: string, fallback: number, min = 0, max = 500): number {
  const raw = getArg(flag);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid integer value for ${flag}: "${raw}"`);
  }
  return Math.max(min, Math.min(max, parsed));
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function daysFromNowIso(offsetDays: number): string {
  const d = new Date();
  d.setUTCHours(10, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString();
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---- Deterministic reference data ----
const SUPPLIER_TEMPLATES = [
  { name: 'Apollo Pharma Distributors', contactPerson: 'Suresh Nair', phone: '9845011101', email: 'orders@apollodist.in', gstin: '29AABCA1101K1Z2', address: '14 Peenya Industrial Area, Bengaluru', openingBalance: 0 },
  { name: 'Medline Wholesale Agency', contactPerson: 'Ramesh Agarwal', phone: '9820022202', email: 'dispatch@medlineagency.in', gstin: '27AABCM2202K1Z4', address: '208 Lower Parel West, Mumbai', openingBalance: 8500 },
  { name: 'Sri Venkateshwara Medicals', contactPerson: 'Venkatesh Rao', phone: '9849033303', email: 'billing@svmedicals.in', gstin: '36AABCS3303K1Z1', address: '42 Abids Road, Hyderabad', openingBalance: 0 },
  { name: 'Mahaveer Drug House', contactPerson: 'Prakash Jain', phone: '9811044404', email: 'sales@mahaveerdrugs.in', gstin: '07AABCM4404K1Z6', address: 'Bhagirath Palace, Chandni Chowk, Delhi', openingBalance: 4200 },
  { name: 'Deccan Healthcare Supply', contactPerson: 'Mahesh Kulkarni', phone: '9822055505', email: 'supply@deccanhealth.in', gstin: '27AABCD5505K1Z8', address: '89 Budhwar Peth, Pune', openingBalance: 0 },
  { name: 'Southern Pharma Logistics', contactPerson: 'Karthik Subramanian', phone: '9840066606', email: 'ops@southernpharma.in', gstin: '33AABCS6606K1Z3', address: '112 Anna Salai, Chennai', openingBalance: 0 },
  { name: 'Gujarat Medico Exports', contactPerson: 'Nikhil Patel', phone: '9825077707', email: 'info@gujaratmedico.in', gstin: '24AABCG7707K1Z9', address: 'Ashram Road, Ahmedabad', openingBalance: 6000 },
  { name: 'Rajputana Pharma Depot', contactPerson: 'Arvind Rathore', phone: '9829088808', email: 'depot@rajputanapharma.in', gstin: '08AABCR8808K1Z5', address: 'Filmi Colony, Chaura Rasta, Jaipur', openingBalance: 0 },
  { name: 'Eastern Care Distributors', contactPerson: 'Subhajit Sen', phone: '9830099909', email: 'care@easterndist.in', gstin: '19AABCE9909K1Z7', address: '22 Ezra Street, Kolkata', openingBalance: 0 },
  { name: 'Awadh Surgical & Pharma', contactPerson: 'Alok Tripathi', phone: '9415010110', email: 'sales@awadhpharma.in', gstin: '09AABCA1010K1Z2', address: 'Aminabad Market, Lucknow', openingBalance: 3500 },
  { name: 'Malabar Lifecare Agency', contactPerson: 'Joseph Thomas', phone: '9847011211', email: 'orders@malabarlifecare.in', gstin: '32AABCM1121K1Z4', address: 'MG Road, Ernakulam, Kochi', openingBalance: 0 },
  { name: 'Central India MedTech', contactPerson: 'Deepak Joshi', phone: '9826012312', email: 'billing@cimedtech.in', gstin: '23AABCC1231K1Z1', address: 'Dawa Bazar, RNT Marg, Indore', openingBalance: 0 },
];

const CUSTOMER_TEMPLATES = [
  { name: 'Anil Sharma', phone: '9810001001', email: 'anil.sharma@example.com', address: '12 Civil Lines', defaultDiscountPct: 5, isCreditAllowed: true, creditLimit: 35000, openingBalance: 0 },
  { name: 'Meera Krishnan', phone: '9845001002', email: 'meera.k@example.com', address: '8th Cross, Malleswaram', defaultDiscountPct: 3, isCreditAllowed: true, creditLimit: 25000, openingBalance: 1200 },
  { name: 'Dr. Vivek Deshmukh Clinic', phone: '9822001003', email: 'clinic.deshmukh@example.com', address: '45 Prabhat Road', defaultDiscountPct: 8, isCreditAllowed: true, creditLimit: 75000, openingBalance: 4500 },
  { name: 'Sandeep Verma', phone: '9811001004', address: 'Sector 18, Rohini', defaultDiscountPct: 2, isCreditAllowed: true, creditLimit: 20000, openingBalance: 0 },
  { name: 'Sunita Agarwal', phone: '9829001005', address: 'C-Scheme, Jaipur', defaultDiscountPct: 5, isCreditAllowed: true, creditLimit: 30000, openingBalance: 650 },
  { name: 'St. Mary Nursing Home', phone: '9840001006', email: 'accounts@stmarynh.in', address: '22 Cathedral Road', defaultDiscountPct: 10, isCreditAllowed: true, creditLimit: 100000, openingBalance: 0 },
  { name: 'Rajendra Prasad', phone: '9849001007', address: 'Banjara Hills Rd 3', defaultDiscountPct: 0, isCreditAllowed: true, creditLimit: 15000, openingBalance: 0 },
  { name: 'Kavitha Menon', phone: '9847001008', address: 'Panampilly Nagar', defaultDiscountPct: 4, isCreditAllowed: true, creditLimit: 20000, openingBalance: 0 },
  { name: 'Amitabh Chatterjee', phone: '9830001009', address: 'Salt Lake Sector II', defaultDiscountPct: 5, isCreditAllowed: true, creditLimit: 25000, openingBalance: 800 },
  { name: 'Harpreet Singh', phone: '9814001010', address: 'Model Town Phase 2', defaultDiscountPct: 3, isCreditAllowed: true, creditLimit: 20000, openingBalance: 0 },
  { name: 'Pooja Nair', phone: '9845001011', address: 'Koramangala 4th Block', defaultDiscountPct: 2, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Rahul Tiwari', phone: '9415001012', address: 'Gomti Nagar', defaultDiscountPct: 0, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Priya Gupta', phone: '9820001013', address: 'Andheri West', defaultDiscountPct: 5, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Nitin Joshi', phone: '9822001014', address: 'Kothrud Depot', defaultDiscountPct: 0, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Swati Iyer', phone: '9840001015', address: 'Adyar Main Road', defaultDiscountPct: 3, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Gaurav Malhotra', phone: '9811001016', address: 'Lajpat Nagar II', defaultDiscountPct: 0, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Rekha Yadav', phone: '9826001017', address: 'Vijay Nagar', defaultDiscountPct: 2, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Mohit Bansal', phone: '9825001018', address: 'Satellite Road', defaultDiscountPct: 0, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Deepika Reddy', phone: '9849001019', address: 'Madhapur', defaultDiscountPct: 5, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Ashok Kumar', phone: '9415001020', address: 'Hazratganj', defaultDiscountPct: 0, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Shalini Mishra', phone: '9829001021', address: 'Vaishali Nagar', defaultDiscountPct: 4, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Rohan Kulkarni', phone: '9845001022', address: 'Jayanagar 3rd Block', defaultDiscountPct: 0, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Ananya Bose', phone: '9830001023', address: 'Ballygunge', defaultDiscountPct: 2, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Manish Saxena', phone: '9811001024', address: 'Dwarka Sector 10', defaultDiscountPct: 0, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Geeta Devi', phone: '9415001025', address: 'Alambagh', defaultDiscountPct: 5, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Tarun Khanna', phone: '9820001026', address: 'Bandra East', defaultDiscountPct: 0, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Sneha Patil', phone: '9822001027', address: 'Baner Road', defaultDiscountPct: 3, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Vikas Choudhary', phone: '9829001028', address: 'Malviya Nagar', defaultDiscountPct: 0, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Nandini Pillai', phone: '9847001029', address: 'Kakkanad', defaultDiscountPct: 2, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
  { name: 'Imran Khan', phone: '9849001030', address: 'Gachibowli', defaultDiscountPct: 0, isCreditAllowed: false, creditLimit: 0, openingBalance: 0 },
];

async function listPharmacies() {
  const pharmacies = await prisma.pharmacy.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      city: true,
      isActive: true,
      subscriptionStatus: true,
      _count: {
        select: {
          medicines: true,
          suppliers: true,
          customers: true,
          purchases: true,
          sales: true,
        },
      },
    },
  });

  if (pharmacies.length === 0) {
    console.log('No pharmacies found in the database.');
    return;
  }

  console.log('\nAvailable pharmacies:');
  console.log('--------------------------------------------------------------------------------------------');
  for (const p of pharmacies) {
    console.log(
      `ID: ${p.id}\n  Name: ${p.name} | Phone: ${p.phone} | Email: ${p.email ?? '-'} | City: ${p.city ?? '-'}\n  Status: ${p.isActive ? 'ACTIVE' : 'INACTIVE'} (${p.subscriptionStatus}) | Meds: ${p._count.medicines}, Suppliers: ${p._count.suppliers}, Customers: ${p._count.customers}, Purchases: ${p._count.purchases}, Sales: ${p._count.sales}`,
    );
  }
  console.log('--------------------------------------------------------------------------------------------');
}

function printUsage() {
  console.log(`
Usage:
  npm run db:ingest:pharmacy -- --list
  npm run db:ingest:pharmacy -- --pharmacy-id <uuid> [options]
  npm run db:ingest:pharmacy -- --email <pharmacy-email> [options]
  npm run db:ingest:pharmacy -- --phone <pharmacy-phone> [options]
  npm run db:ingest:pharmacy -- --name "<exact pharmacy name>" [options]

Options:
  --dry-run            Preview what will be ingested without writing to DB
  --medicines <n>      Number of medicines to seed (default: 225, max available catalog)
  --suppliers <n>      Number of suppliers to seed (default: 12, max: 12)
  --customers <n>      Number of customers to seed (default: 30, max: 30)
  --purchases <n>      Number of purchase invoices (default: 28)
  --sales <n>          Number of sales invoices (default: 40)
  --no-transactions    Seed only medicines, suppliers, customers, and purchase stock
  --skip-cash-close    Skip closing today's cash register
  --tag <PREFIX>       Idempotency prefix for invoice/batch numbers (default: PSEED)
`);
}

async function resolveTargetPharmacy() {
  const idArg = getArg('--pharmacy-id')?.trim();
  const emailArg = getArg('--email')?.trim();
  const phoneArg = getArg('--phone')?.trim();
  const nameArg = getArg('--name')?.trim();

  if (!idArg && !emailArg && !phoneArg && !nameArg) {
    return null;
  }

  const matches = await prisma.pharmacy.findMany({
    where: {
      ...(idArg ? { id: idArg } : {}),
      ...(emailArg ? { email: { equals: emailArg, mode: 'insensitive' } } : {}),
      ...(phoneArg ? { phone: phoneArg } : {}),
      ...(nameArg ? { name: { equals: nameArg, mode: 'insensitive' } } : {}),
    },
  });

  if (matches.length === 0) {
    throw new Error('No pharmacy matched the provided target filter.');
  }
  if (matches.length > 1) {
    console.error('Multiple pharmacies matched. Please pass --pharmacy-id:');
    matches.forEach((m) => console.error(`  - ${m.id} (${m.name}, ${m.phone})`));
    throw new Error('Ambiguous pharmacy target.');
  }

  return matches[0]!;
}

async function main() {
  if (hasFlag('--help') || hasFlag('-h')) {
    printUsage();
    return;
  }

  if (hasFlag('--list')) {
    await listPharmacies();
    return;
  }

  const pharmacy = await resolveTargetPharmacy();
  if (!pharmacy) {
    printUsage();
    await listPharmacies();
    process.exitCode = 1;
    return;
  }

  const dryRun = hasFlag('--dry-run');
  const noTransactions = hasFlag('--no-transactions');
  const skipCashClose = hasFlag('--skip-cash-close');
  const tag = (getArg('--tag')?.trim() || 'PSEED').toUpperCase().replace(/[^A-Z0-9-]/g, '');

  const catalog = getExtendedMedicineCatalog();
  const targetMedCount = getIntArg('--medicines', Math.min(225, catalog.length), 1, catalog.length);
  const targetSupplierCount = getIntArg('--suppliers', SUPPLIER_TEMPLATES.length, 1, SUPPLIER_TEMPLATES.length);
  const targetCustomerCount = getIntArg('--customers', CUSTOMER_TEMPLATES.length, 1, CUSTOMER_TEMPLATES.length);
  const targetPurchaseCount = getIntArg('--purchases', 28, 1, 100);
  const targetSaleCount = getIntArg('--sales', 40, 0, 200);

  const selectedCatalog = catalog.slice(0, targetMedCount);
  const selectedSuppliers = SUPPLIER_TEMPLATES.slice(0, targetSupplierCount);
  const selectedCustomers = CUSTOMER_TEMPLATES.slice(0, targetCustomerCount);

  // Resolve actor user inside the target pharmacy
  const users = await prisma.user.findMany({
    where: { pharmacyId: pharmacy.id, isActive: true },
    orderBy: { createdAt: 'asc' },
  });
  const actor =
    users.find((u) => u.role === UserRole.OWNER) ??
    users.find((u) => u.role === UserRole.PHARMACIST) ??
    users[0];

  if (!actor) {
    throw new Error(
      `No active user found inside pharmacy "${pharmacy.name}" (${pharmacy.id}). Create an owner account first.`,
    );
  }

  console.log(`\nTarget Pharmacy: ${pharmacy.name} (${pharmacy.id})`);
  console.log(`Actor User:      ${actor.fullName} (@${actor.username}, ${actor.role})`);
  console.log(`Mode:            ${dryRun ? 'DRY RUN (no DB writes)' : 'LIVE INGEST (additive & idempotent)'}`);
  console.log(`Tag Prefix:      ${tag}`);
  console.log(`Plan:            ${selectedCatalog.length} medicines | ${selectedSuppliers.length} suppliers | ${selectedCustomers.length} customers | ${targetPurchaseCount} purchases | ${noTransactions ? '0 sales (skipped)' : `${targetSaleCount} sales + returns + payments + adjustments`}`);

  // Pre-check existing records inside this pharmacy only
  const [existingMeds, existingSuppliers, existingCustomers, existingPurchases] = await Promise.all([
    prisma.medicine.findMany({
      where: { pharmacyId: pharmacy.id },
      select: { id: true, code: true },
    }),
    prisma.supplier.findMany({
      where: { pharmacyId: pharmacy.id },
      select: { id: true, name: true },
    }),
    prisma.customer.findMany({
      where: { pharmacyId: pharmacy.id },
      select: { id: true, name: true, phone: true, isDefaultCash: true },
    }),
    prisma.purchaseInvoice.findMany({
      where: {
        pharmacyId: pharmacy.id,
        supplierInvoiceNumber: { startsWith: `${tag}-PO-` },
      },
      select: { id: true, supplierInvoiceNumber: true },
    }),
  ]);

  const existingMedCodes = new Set(existingMeds.map((m) => m.code.toUpperCase()));
  const existingSupplierNames = new Set(existingSuppliers.map((s) => s.name.toLowerCase()));
  const existingCustomerKeys = new Set(
    existingCustomers.map((c) => `${c.name.toLowerCase()}|${c.phone ?? ''}`),
  );
  const existingPurchaseNos = new Set(existingPurchases.map((p) => p.supplierInvoiceNumber));

  const newMedsCount = selectedCatalog.filter((m) => !existingMedCodes.has(m.code.toUpperCase())).length;
  const newSuppliersCount = selectedSuppliers.filter((s) => !existingSupplierNames.has(s.name.toLowerCase())).length;
  const newCustomersCount = selectedCustomers.filter(
    (c) => !existingCustomerKeys.has(`${c.name.toLowerCase()}|${c.phone ?? ''}`),
  ).length;
  const newPurchasesCount = Array.from({ length: targetPurchaseCount }, (_, i) =>
    `${tag}-PO-${String(i + 1).padStart(3, '0')}`,
  ).filter((invNo) => !existingPurchaseNos.has(invNo)).length;

  console.log(`\nPreview vs Existing Data:`);
  console.log(`  Medicines:  +${newMedsCount} new (${selectedCatalog.length - newMedsCount} already exist)`);
  console.log(`  Suppliers:  +${newSuppliersCount} new (${selectedSuppliers.length - newSuppliersCount} already exist)`);
  console.log(`  Customers:  +${newCustomersCount} new (${selectedCustomers.length - newCustomersCount} already exist)`);
  console.log(`  Purchases:  +${newPurchasesCount} new (${targetPurchaseCount - newPurchasesCount} already exist for tag ${tag})`);

  if (dryRun) {
    console.log('\nDry run complete. No database changes were made.');
    return;
  }

  // ---- 1. Medicines ----
  console.log(`\n1. Seeding medicines (${selectedCatalog.length} target)...`);
  let medsCreated = 0;
  let medsSkipped = 0;
  const medicineByCode = new Map<string, Awaited<ReturnType<typeof medicinesService.create>>>();

  // Pre-load full records for existing medicines we might reference
  const allPharmacyMeds = await prisma.medicine.findMany({
    where: { pharmacyId: pharmacy.id },
  });
  for (const m of allPharmacyMeds) {
    medicineByCode.set(m.code.toUpperCase(), m);
  }

  for (let i = 0; i < selectedCatalog.length; i += 1) {
    const item = selectedCatalog[i]!;
    const key = item.code.toUpperCase();
    if (medicineByCode.has(key)) {
      medsSkipped += 1;
      continue;
    }
    const created = await medicinesService.create(pharmacy.id, actor.id, item);
    medicineByCode.set(key, created);
    medsCreated += 1;
    if ((i + 1) % 50 === 0 || i === selectedCatalog.length - 1) {
      console.log(`   Medicines progress: ${i + 1}/${selectedCatalog.length} (created: ${medsCreated}, skipped: ${medsSkipped})`);
    }
  }

  const seededMedicines = selectedCatalog
    .map((m) => medicineByCode.get(m.code.toUpperCase()))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  // ---- 2. Suppliers ----
  console.log(`\n2. Seeding suppliers (${selectedSuppliers.length} target)...`);
  let suppliersCreated = 0;
  let suppliersSkipped = 0;
  const supplierByName = new Map<string, Awaited<ReturnType<typeof suppliersService.create>>>();
  const existingFullSuppliers = await prisma.supplier.findMany({
    where: { pharmacyId: pharmacy.id },
  });
  for (const s of existingFullSuppliers) {
    supplierByName.set(s.name.toLowerCase(), s);
  }

  for (const tpl of selectedSuppliers) {
    const key = tpl.name.toLowerCase();
    if (supplierByName.has(key)) {
      suppliersSkipped += 1;
      continue;
    }
    const created = await suppliersService.create(pharmacy.id, actor.id, tpl);
    supplierByName.set(key, created);
    suppliersCreated += 1;
  }
  const activeSuppliers = selectedSuppliers
    .map((s) => supplierByName.get(s.name.toLowerCase()))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));
  console.log(`   Suppliers: +${suppliersCreated} created, ${suppliersSkipped} skipped`);

  // ---- 3. Customers ----
  console.log(`\n3. Seeding customers (${selectedCustomers.length} target)...`);
  let customersCreated = 0;
  let customersSkipped = 0;
  const existingFullCustomers = await prisma.customer.findMany({
    where: { pharmacyId: pharmacy.id },
  });
  const customerByKey = new Map(
    existingFullCustomers.map((c) => [`${c.name.toLowerCase()}|${c.phone ?? ''}`, c]),
  );

  // Ensure default Walk-in Cash Customer exists
  let walkInCustomer = existingFullCustomers.find((c) => c.isDefaultCash);
  if (!walkInCustomer) {
    walkInCustomer = await prisma.customer.create({
      data: {
        pharmacyId: pharmacy.id,
        name: 'Walk-in Cash Customer',
        isDefaultCash: true,
        isCreditAllowed: false,
      },
    });
  }

  for (const tpl of selectedCustomers) {
    const key = `${tpl.name.toLowerCase()}|${tpl.phone ?? ''}`;
    if (customerByKey.has(key)) {
      customersSkipped += 1;
      continue;
    }
    const created = await customersService.create(pharmacy.id, actor.id, tpl);
    customerByKey.set(key, created);
    customersCreated += 1;
  }

  const seededCustomers = selectedCustomers
    .map((c) => customerByKey.get(`${c.name.toLowerCase()}|${c.phone ?? ''}`))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  const creditCustomers = seededCustomers.filter((c) => c.isCreditAllowed);
  const cashCustomers = seededCustomers.filter((c) => !c.isCreditAllowed);
  console.log(`   Customers: +${customersCreated} created, ${customersSkipped} skipped (${creditCustomers.length} credit-eligible)`);

  // ---- 4. Purchase Invoices (covering almost all medicines + multi-batch, low-stock, near-expiry & expired) ----
  console.log(`\n4. Creating purchase invoices (${targetPurchaseCount} target)...`);
  let purchasesCreated = 0;
  let purchasesSkipped = 0;
  const createdPurchases: Array<{ id: string; supplierId: string; totalAmount: number; invoiceNumber: string }> = [];

  // Leave last 5 medicines intentionally without stock so out-of-stock UX is testable
  const stockableMeds = seededMedicines.length > 10
    ? seededMedicines.slice(0, seededMedicines.length - 5)
    : seededMedicines;

  // Assign every stockable medicine to at least one purchase invoice bucket
  const buckets: Array<typeof stockableMeds> = Array.from(
    { length: targetPurchaseCount },
    () => [],
  );
  stockableMeds.forEach((med, idx) => {
    buckets[idx % targetPurchaseCount]!.push(med);
  });

  // Also add extra secondary batches for first 30 fast-moving medicines (for multi-batch FEFO testing!)
  const popularMeds = stockableMeds.slice(0, Math.min(30, stockableMeds.length));
  popularMeds.forEach((med, idx) => {
    const bucketIdx = (idx + 7) % targetPurchaseCount;
    if (!buckets[bucketIdx]!.some((m) => m.id === med.id)) {
      buckets[bucketIdx]!.push(med);
    }
  });

  for (let i = 0; i < targetPurchaseCount; i += 1) {
    const invNo = `${tag}-PO-${String(i + 1).padStart(3, '0')}`;
    if (existingPurchaseNos.has(invNo)) {
      purchasesSkipped += 1;
      continue;
    }

    const bucketMeds = buckets[i]!;
    if (bucketMeds.length === 0) continue;

    const supplier = activeSuppliers[i % activeSuppliers.length]!;
    const daysAgo = Math.max(1, 58 - i * 2);

    const items = bucketMeds.map((med, j) => {
      const globalIdx = i * 10 + j;
      const isExpiredSlot = i === targetPurchaseCount - 1 && j < 8;
      const isNearExpirySlot = i === targetPurchaseCount - 2 && j < 14;
      const isLowStockSlot = globalIdx % 13 === 0 && !isExpiredSlot;

      let expiryDaysOffset: number;
      let batchSuffix: string;
      if (isExpiredSlot) {
        expiryDaysOffset = -(15 + j * 10); // Expired 15..85 days ago
        batchSuffix = 'EXP';
      } else if (isNearExpirySlot) {
        expiryDaysOffset = 20 + j * 4; // Near expiry in 20..72 days
        batchSuffix = 'NRX';
      } else {
        expiryDaysOffset = 240 + ((globalIdx * 17) % 450); // 8..23 months out
        batchSuffix = `B${(i % 3) + 1}`;
      }

      const conv = Math.max(1, med.conversionFactor);
      const lowUnits = Math.max(1, Math.floor((med.minStockLevel * 0.5) / conv));
      const qty = isLowStockSlot
        ? lowUnits
        : isExpiredSlot
          ? 2
          : isNearExpirySlot
            ? 3
            : 8 + ((globalIdx * 3) % 18);

      const freeQty = !isExpiredSlot && !isLowStockSlot && globalIdx % 4 === 0 ? 1 + (j % 2) : 0;
      const discountPct = globalIdx % 5 === 0 ? 5 : globalIdx % 3 === 0 ? 2.5 : 0;
      const purchasePrice = round2(Number(med.defaultPurchasePrice));
      const mrp = round2(Number(med.mrp));
      const sellingPrice = round2(Number(med.defaultSellingPrice));

      return {
        medicineId: med.id,
        batchNumber: `${tag}-${med.code.replace(/[^A-Z0-9]/gi, '').slice(-6)}-${batchSuffix}-${String(i + 1).padStart(2, '0')}`,
        mfgDate: daysFromNowIso(isExpiredSlot ? -420 : -120 - (j % 60)),
        expiryDate: daysFromNowIso(expiryDaysOffset),
        qty,
        freeQty,
        isBaseUnit: false,
        purchasePrice,
        mrp,
        sellingPrice,
        discountPct,
        gstRate: Number(med.gstRate),
      };
    });

    const poResult = await purchasesService.create(pharmacy.id, actor.id, {
      supplierId: supplier.id,
      supplierInvoiceNumber: invNo,
      invoiceDate: daysFromNowIso(-daysAgo),
      notes: `Seeded purchase batch #${i + 1} (${tag})`,
      allowDuplicateInvoice: false,
      items,
    });

    if (poResult.status !== 'created') {
      console.warn(`   Skipping purchase ${invNo}: ${poResult.message}`);
      purchasesSkipped += 1;
      continue;
    }

    const po = poResult.invoice;
    createdPurchases.push({
      id: po.id,
      supplierId: supplier.id,
      totalAmount: Number(po.totalAmount),
      invoiceNumber: po.supplierInvoiceNumber,
    });
    purchasesCreated += 1;

    if ((i + 1) % 7 === 0 || i === targetPurchaseCount - 1) {
      console.log(`   Purchases progress: ${i + 1}/${targetPurchaseCount} (created: ${purchasesCreated})`);
    }
  }
  console.log(`   Purchases done: +${purchasesCreated} created, ${purchasesSkipped} skipped`);

  // Check totals for transaction phase
  let salesCreated = 0;
  let salesReturnsCreated = 0;
  let purchaseReturnsCreated = 0;
  let cancelledSales = 0;
  let adjustmentsCreated = 0;
  let supplierPaymentsCreated = 0;
  let customerReceiptsCreated = 0;
  let cashRegisterClosed = false;

  if (!noTransactions) {
    // Load medicines with live eligible batches
    const now = new Date();
    const medsWithBatches = await prisma.medicine.findMany({
      where: { pharmacyId: pharmacy.id, isActive: true },
      include: {
        batches: {
          where: {
            pharmacyId: pharmacy.id,
            isActive: true,
            availableQtyBaseUnits: { gt: 0 },
            expiryDate: { gt: now },
          },
          orderBy: { expiryDate: 'asc' },
        },
      },
    });
    const sellableMeds = medsWithBatches.filter((m) => m.batches.length > 0);

    // ---- 5. Sales Invoices ----
    console.log(`\n5. Creating sales invoices (${targetSaleCount} target)...`);
    const createdSales: Array<{
      id: string;
      invoiceNumber: string;
      customerId: string;
      totalAmount: number;
      balanceDue: number;
      isCreditSale: boolean;
      items: Array<{ batchId: string; baseUnitsSold: number; unitPrice: number }>;
    }> = [];

    const modes: PaymentMode[] = [
      PaymentMode.CASH,
      PaymentMode.UPI,
      PaymentMode.CARD,
      PaymentMode.BANK,
    ];

    for (let i = 0; i < targetSaleCount && sellableMeds.length >= 2; i += 1) {
      const isCreditSale = i % 4 === 0 && creditCustomers.length > 0;
      const useNamedCash = !isCreditSale && i % 3 === 0 && cashCustomers.length > 0;
      const customer = isCreditSale
        ? creditCustomers[i % creditCustomers.length]!
        : useNamedCash
          ? cashCustomers[i % cashCustomers.length]!
          : walkInCustomer;

      const lineCount = 1 + (i % 4);
      const lineItems: Array<{
        medicineId: string;
        batchId: string;
        soldUnitName: string;
        soldQty: number;
        isBaseUnit: boolean;
        discountPct: number;
      }> = [];
      const usedBatchIds = new Set<string>();
      let estSubtotal = 0;
      let estGst = 0;

      for (let j = 0; j < lineCount; j += 1) {
        const med = sellableMeds[(i * 3 + j * 5) % sellableMeds.length]!;
        const batch = med.batches.find(
          (b) => !usedBatchIds.has(b.id) && b.availableQtyBaseUnits >= 2,
        );
        if (!batch) continue;

        const canSellLoose = med.conversionFactor > 1 && batch.availableQtyBaseUnits >= 3;
        const isBaseUnit = canSellLoose && (i + j) % 5 === 0;
        const maxQty = isBaseUnit
          ? Math.min(4, batch.availableQtyBaseUnits - 1)
          : Math.min(2, Math.floor((batch.availableQtyBaseUnits - 1) / Math.max(1, med.conversionFactor)));

        if (maxQty < 1) continue;

        const soldQty = 1 + ((i + j) % Math.min(2, maxQty));
        const baseUnitsSold = isBaseUnit ? soldQty : soldQty * med.conversionFactor;
        const discountPct = (i + j) % 6 === 0 ? 5 : 0;

        const basePrice = Number(batch.sellingPrice) / Math.max(1, med.conversionFactor);
        const gross = baseUnitsSold * basePrice;
        const net = gross * (1 - discountPct / 100);
        estSubtotal += net;
        estGst += net * (Number(med.gstRate) / 100);

        batch.availableQtyBaseUnits -= baseUnitsSold;
        usedBatchIds.add(batch.id);
        lineItems.push({
          medicineId: med.id,
          batchId: batch.id,
          soldUnitName: isBaseUnit ? med.baseUnit : med.sellingUnit,
          soldQty,
          isBaseUnit,
          discountPct,
        });
      }

      if (lineItems.length === 0) continue;

      const custDisc = Number(customer.defaultDiscountPct);
      const estTotal = round2(estSubtotal * (1 - custDisc / 100) + estGst);

      const mode = isCreditSale
        ? i % 8 === 0
          ? PaymentMode.CREDIT_NOTE
          : PaymentMode.UPI
        : modes[i % modes.length]!;

      const paidAmount = isCreditSale
        ? mode === PaymentMode.CREDIT_NOTE
          ? 0
          : round2(estTotal * 0.4)
        : undefined;

      try {
        const sale = await salesService.create(pharmacy.id, actor.id, {
          customerId: customer.id,
          customerDiscountPct: custDisc,
          paymentMode: mode,
          ...(paidAmount !== undefined ? { paidAmount } : {}),
          paymentReference:
            mode === PaymentMode.UPI || mode === PaymentMode.CARD || mode === PaymentMode.BANK
              ? `${tag}-TXN-${String(i + 1).padStart(4, '0')}`
              : undefined,
          items: lineItems,
        });

        createdSales.push({
          id: sale.id,
          invoiceNumber: sale.invoiceNumber,
          customerId: sale.customerId,
          totalAmount: Number(sale.totalAmount),
          balanceDue: Number(sale.balanceDue),
          isCreditSale,
          items: sale.items.map((it) => ({
            batchId: it.batchId,
            baseUnitsSold: it.baseUnitsSold,
            unitPrice: Number(it.unitPrice),
          })),
        });
        salesCreated += 1;
      } catch (err) {
        // Skip gracefully if a credit limit or concurrent batch constraint triggers
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`   Skipping sale #${i + 1}: ${msg}`);
      }

      if ((i + 1) % 10 === 0 || i === targetSaleCount - 1) {
        console.log(`   Sales progress: ${i + 1}/${targetSaleCount} (created: ${salesCreated})`);
      }
    }

    // ---- 6. Sales Returns (3 diverse dispositions) ----
    console.log('\n6. Creating sales returns, purchase returns, cancellation & stock adjustments...');
    const dispositions: ReturnDisposition[] = [
      ReturnDisposition.RESELLABLE,
      ReturnDisposition.DAMAGED,
      ReturnDisposition.OPENED,
    ];
    for (let i = 0; i < Math.min(3, createdSales.length); i += 1) {
      const s = createdSales[i]!;
      const item = s.items[0];
      if (!item || item.baseUnitsSold < 1) continue;
      const returnQty = Math.min(1, item.baseUnitsSold);
      try {
        await salesService.createReturn(pharmacy.id, actor.id, {
          saleInvoiceId: s.id,
          reason: `Seeded return (${dispositions[i]}) - ${tag}`,
          refundMode: s.isCreditSale ? PaymentMode.CREDIT_NOTE : PaymentMode.CASH,
          items: [
            {
              batchId: item.batchId,
              qtyBaseUnits: returnQty,
              disposition: dispositions[i]!,
              unitPrice: item.unitPrice,
            },
          ],
        });
        salesReturnsCreated += 1;
      } catch (err) {
        console.warn(`   Skipping sales return #${i + 1}:`, err instanceof Error ? err.message : err);
      }
    }

    // Cancel 1 invoice (using the last sale if >= 6 created)
    if (createdSales.length >= 6) {
      const toCancel = createdSales[createdSales.length - 1]!;
      try {
        await salesService.cancel(pharmacy.id, actor.id, toCancel.id, {
          reason: `Customer cancelled order before pickup (${tag})`,
        });
        cancelledSales += 1;
      } catch (err) {
        console.warn('   Skipping sale cancellation:', err instanceof Error ? err.message : err);
      }
    }

    // ---- 7. Purchase Returns (2) ----
    for (let i = 0; i < Math.min(2, createdPurchases.length); i += 1) {
      const po = createdPurchases[i]!;
      const poItems = await prisma.purchaseItem.findMany({
        where: { purchaseInvoiceId: po.id },
        include: { batch: true },
        take: 1,
      });
      const item = poItems[0];
      if (!item || item.batch.availableQtyBaseUnits < 2) continue;
      try {
        await purchasesService.createReturn(pharmacy.id, actor.id, {
          supplierId: po.supplierId,
          purchaseInvoiceId: po.id,
          reason: `Damaged outer box on delivery (${tag})`,
          items: [
            {
              batchId: item.batchId,
              qtyBaseUnits: 1,
              unitPrice: Number(item.purchasePrice),
              isPricePerSellingUnit: true,
            },
          ],
        });
        purchaseReturnsCreated += 1;
      } catch (err) {
        console.warn(`   Skipping purchase return #${i + 1}:`, err instanceof Error ? err.message : err);
      }
    }

    // ---- 8. Stock Adjustments (4) ----
    const adjustCandidates = await prisma.medicineBatch.findMany({
      where: {
        pharmacyId: pharmacy.id,
        availableQtyBaseUnits: { gt: 10 },
        expiryDate: { gt: now },
      },
      take: 4,
    });
    for (let i = 0; i < adjustCandidates.length; i += 1) {
      const b = adjustCandidates[i]!;
      const isIncrease = i % 2 === 0;
      await inventoryService.adjustStock(pharmacy.id, actor.id, {
        batchId: b.id,
        direction: isIncrease ? 'INCREASE' : 'DECREASE',
        qtyBaseUnits: isIncrease ? 5 : 2,
        reason: isIncrease
          ? `Physical cycle count surplus (${tag})`
          : `Broken/misplaced loose units during audit (${tag})`,
      });
      adjustmentsCreated += 1;
    }

    // ---- 9. Supplier Payments & Customer Receipts ----
    console.log('\n7. Recording supplier payments & customer receipts...');
    const openPurchases = await prisma.purchaseInvoice.findMany({
      where: {
        pharmacyId: pharmacy.id,
        supplierInvoiceNumber: { startsWith: `${tag}-PO-` },
        paymentStatus: { in: ['UNPAID', 'PARTIAL'] },
      },
      orderBy: { invoiceDate: 'asc' },
      take: 14,
    });

    for (let i = 0; i < openPurchases.length; i += 1) {
      const po = openPurchases[i]!;
      const remaining = round2(Number(po.totalAmount) - Number(po.paidAmount));
      if (remaining <= 0) continue;
      const payFull = i % 2 === 0;
      const amount = payFull ? remaining : round2(remaining * 0.5);
      await paymentsService.create(pharmacy.id, actor.id, {
        direction: PaymentDirection.SUPPLIER_PAYMENT,
        partyId: po.supplierId,
        mode: i % 3 === 0 ? PaymentMode.BANK : PaymentMode.UPI,
        amount,
        referenceNumber: `${tag}-SPAY-${String(i + 1).padStart(3, '0')}`,
        notes: payFull ? `Full settlement for ${po.supplierInvoiceNumber}` : `Partial payment for ${po.supplierInvoiceNumber}`,
        allocations: [{ invoiceId: po.id, amount }],
      });
      supplierPaymentsCreated += 1;
    }

    // 1 unallocated supplier advance
    if (activeSuppliers[0]) {
      await paymentsService.create(pharmacy.id, actor.id, {
        direction: PaymentDirection.SUPPLIER_PAYMENT,
        partyId: activeSuppliers[0].id,
        mode: PaymentMode.BANK,
        amount: 5000,
        referenceNumber: `${tag}-SUP-ADV-01`,
        notes: `Advance deposit on account (${tag})`,
        allocations: [],
      });
      supplierPaymentsCreated += 1;
    }

    // Customer receipts against open credit sales
    const openCreditSales = await prisma.saleInvoice.findMany({
      where: {
        pharmacyId: pharmacy.id,
        status: 'FINALIZED',
        balanceDue: { gt: 0 },
      },
      orderBy: { invoiceDate: 'asc' },
      take: 5,
    });
    for (let i = 0; i < openCreditSales.length; i += 1) {
      const inv = openCreditSales[i]!;
      const due = round2(Number(inv.balanceDue));
      if (due <= 0) continue;
      const amount = i % 2 === 0 ? due : round2(due * 0.5);
      await paymentsService.create(pharmacy.id, actor.id, {
        direction: PaymentDirection.CUSTOMER_RECEIPT,
        partyId: inv.customerId,
        mode: i % 2 === 0 ? PaymentMode.UPI : PaymentMode.CASH,
        amount,
        referenceNumber: `${tag}-CRCP-${String(i + 1).padStart(3, '0')}`,
        notes: `Follow-up receipt for ${inv.invoiceNumber}`,
        allocations: [{ invoiceId: inv.id, amount }],
      });
      customerReceiptsCreated += 1;
    }

    // 1 unallocated customer advance
    if (creditCustomers[0]) {
      await paymentsService.create(pharmacy.id, actor.id, {
        direction: PaymentDirection.CUSTOMER_RECEIPT,
        partyId: creditCustomers[0].id,
        mode: PaymentMode.UPI,
        amount: 1000,
        referenceNumber: `${tag}-CUS-ADV-01`,
        notes: `Customer advance balance (${tag})`,
        allocations: [],
      });
      customerReceiptsCreated += 1;
    }

    // ---- 10. Daily Cash Register Closing ----
    if (!skipCashClose) {
      console.log('\n8. Closing today\'s daily cash register...');
      const todayIso = new Date().toISOString().slice(0, 10);
      const summary = await cashService.getDailySummary(pharmacy.id, todayIso);
      const openingCash = 2000;
      const expected = round2(
        openingCash +
          Number(summary.cashReceipts) -
          Number(summary.cashRefunds) -
          Number(summary.supplierCashPayments),
      );
      const physicalClosingCash = Math.max(0, round2(expected - 10));
      await cashService.closeRegister(pharmacy.id, actor.id, {
        date: todayIso,
        openingCash,
        physicalClosingCash,
        discrepancyReason: `₹10 coin rounding variance (${tag})`,
      });
      cashRegisterClosed = true;
    }
  }

  // ---- Final Totals ----
  const [totalMeds, totalBatches, totalSuppliers, totalCustomers, totalPurchases, totalSales, totalMovements] =
    await Promise.all([
      prisma.medicine.count({ where: { pharmacyId: pharmacy.id } }),
      prisma.medicineBatch.count({ where: { pharmacyId: pharmacy.id } }),
      prisma.supplier.count({ where: { pharmacyId: pharmacy.id } }),
      prisma.customer.count({ where: { pharmacyId: pharmacy.id } }),
      prisma.purchaseInvoice.count({ where: { pharmacyId: pharmacy.id } }),
      prisma.saleInvoice.count({ where: { pharmacyId: pharmacy.id } }),
      prisma.stockMovement.count({ where: { pharmacyId: pharmacy.id } }),
    ]);

  console.log('\n================================================================');
  console.log(`INGEST COMPLETE FOR: ${pharmacy.name}`);
  console.log('================================================================');
  console.log('Added in this run:');
  console.log(`  Medicines:         +${medsCreated} (skipped ${medsSkipped})`);
  console.log(`  Suppliers:         +${suppliersCreated} (skipped ${suppliersSkipped})`);
  console.log(`  Customers:         +${customersCreated} (skipped ${customersSkipped})`);
  console.log(`  Purchases:         +${purchasesCreated} (skipped ${purchasesSkipped})`);
  console.log(`  Sales Invoices:    +${salesCreated} (cancelled: ${cancelledSales})`);
  console.log(`  Sales Returns:     +${salesReturnsCreated}`);
  console.log(`  Purchase Returns:  +${purchaseReturnsCreated}`);
  console.log(`  Stock Adjustments: +${adjustmentsCreated}`);
  console.log(`  Supplier Payments: +${supplierPaymentsCreated}`);
  console.log(`  Customer Receipts: +${customerReceiptsCreated}`);
  console.log(`  Cash Closed:       ${cashRegisterClosed ? 'YES' : 'NO'}`);
  console.log('----------------------------------------------------------------');
  console.log('Current Pharmacy Totals:');
  console.log(`  Medicines: ${totalMeds} | Batches: ${totalBatches} | Stock Movements: ${totalMovements}`);
  console.log(`  Suppliers: ${totalSuppliers} | Customers: ${totalCustomers}`);
  console.log(`  Purchases: ${totalPurchases} | Sales: ${totalSales}`);
  console.log('================================================================\n');
}

main()
  .catch((err) => {
    console.error('\nPharmacy data ingestion failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
