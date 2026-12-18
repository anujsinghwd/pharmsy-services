import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { PaymentDirection, PaymentMode, UserRole } from '@prisma/client';
import { prisma } from '../src/db/prisma.js';
import {
  medicineSchema,
  type MedicineInput,
} from '../src/modules/medicines/medicines.schema.js';
import { medicinesService } from '../src/modules/medicines/medicines.service.js';
import { customersService } from '../src/modules/parties/customers.service.js';
import { suppliersService } from '../src/modules/parties/suppliers.service.js';
import { paymentsService } from '../src/modules/payments/payments.service.js';
import { pharmacyService } from '../src/modules/pharmacy/pharmacy.service.js';
import { purchasesService } from '../src/modules/purchases/purchases.service.js';
import { salesService } from '../src/modules/sales/sales.service.js';
import { ensureDefaultSuperAdmin } from './seed-superadmin.js';

function daysFromNow(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

function loadCatalogMedicines(): MedicineInput[] {
  const filePath = path.resolve(
    process.cwd(),
    'prisma',
    'seeds',
    'medicines-catalog.json',
  );
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown[];
  return raw.map((row) => medicineSchema.parse(row));
}

export async function wipeDatabase() {
  await prisma.$transaction([
    prisma.superAdminAuditLog.deleteMany(),
    prisma.auditLog.deleteMany(),
    prisma.businessDocument.deleteMany(),
    prisma.pharmacyIntegration.deleteMany(),
    prisma.dailyCashRegister.deleteMany(),
    prisma.paymentAllocation.deleteMany(),
    prisma.payment.deleteMany(),
    prisma.salesReturnItem.deleteMany(),
    prisma.salesReturn.deleteMany(),
    prisma.saleItem.deleteMany(),
    prisma.saleInvoice.deleteMany(),
    prisma.purchaseReturnItem.deleteMany(),
    prisma.purchaseReturn.deleteMany(),
    prisma.purchaseItem.deleteMany(),
    prisma.purchaseInvoice.deleteMany(),
    prisma.stockMovement.deleteMany(),
    prisma.medicineBatch.deleteMany(),
    prisma.medicine.deleteMany(),
    prisma.customer.deleteMany(),
    prisma.supplier.deleteMany(),
    prisma.user.deleteMany(),
    prisma.pharmacy.deleteMany(),
  ]);
}

async function seedMultiTenantPharmacies() {
  const shouldReset = process.argv.includes('--reset');
  if (shouldReset) {
    console.log('Removing all existing data from database (--reset)...');
    await wipeDatabase();
  }

  await ensureDefaultSuperAdmin();
    await wipeDatabase();
  }

  const existingCount = await prisma.pharmacy.count();
  if (existingCount > 0) {
    throw new Error(
      'Database already has pharmacy data. Re-run with `-- --reset` to wipe existing data and create fresh multi-tenant pharmacies.',
    );
  }

  const catalog = loadCatalogMedicines();

  console.log('\n=== Creating Tenant 1: MedCare Wellness Pharmacy ===');
  const medcare = await pharmacyService.setup({
    pharmacyName: 'MedCare Wellness Pharmacy',
    address: '42 100 Feet Road, Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560038',
    phone: '9845012345',
    email: 'care@medcarewellness.in',
    gstin: '29AAACM1234F1Z5',
    dlNumber: 'KA-BNG-2026-4101',
    invoicePrefix: 'MED',
    ownerName: 'Rajesh Kulkarni',
    username: 'owner_medcare',
    password: 'Password@123',
  });

  const medcarePharm = await pharmacyService.createUser(
    medcare.pharmacy.id,
    medcare.owner.id,
    {
      fullName: 'Dr. Ananya Deshmukh',
      username: 'pharm_medcare',
      phone: '9845012346',
      password: 'Password@123',
      role: UserRole.PHARMACIST,
    },
  );

  const medcareBill = await pharmacyService.createUser(
    medcare.pharmacy.id,
    medcare.owner.id,
    {
      fullName: 'Karan Mehta',
      username: 'bill_medcare',
      phone: '9845012347',
      password: 'Password@123',
      role: UserRole.BILLING_OPERATOR,
    },
  );

  const medcareStock = await pharmacyService.createUser(
    medcare.pharmacy.id,
    medcare.owner.id,
    {
      fullName: 'Pooja Iyer',
      username: 'stock_medcare',
      phone: '9845012348',
      password: 'Password@123',
      role: UserRole.STOCK_MANAGER,
    },
  );

  const mcSupplier1 = await suppliersService.create(
    medcare.pharmacy.id,
    medcare.owner.id,
    {
      name: 'Apex Pharma Distributors',
      contactPerson: 'Suresh Menon',
      phone: '9845099001',
      gstin: '29AABCA9999K1Z2',
      address: 'Yeshwanthpur Industrial Estate, Bengaluru',
      openingBalance: 0,
    },
  );

  await suppliersService.create(medcare.pharmacy.id, medcare.owner.id, {
    name: 'Lifeline Healthcare Agency',
    contactPerson: 'Manoj Shetty',
    phone: '9845099002',
    gstin: '29AABCL4455M1Z4',
    address: 'Chamarajpet, Bengaluru',
    openingBalance: 3500,
  });

  const mcCustomer1 = await customersService.create(
    medcare.pharmacy.id,
    medcare.owner.id,
    {
      name: 'Ramesh Gowda',
      phone: '9880011223',
      address: 'HAL 2nd Stage, Bengaluru',
      defaultDiscountPct: 5,
      isCreditAllowed: true,
      creditLimit: 10000,
      openingBalance: 0,
    },
  );

  await customersService.create(medcare.pharmacy.id, medcare.owner.id, {
    name: 'Lakshmi Clinic & Diagnostics',
    phone: '9880011224',
    address: 'Domlur Layout, Bengaluru',
    defaultDiscountPct: 8,
    isCreditAllowed: true,
    creditLimit: 25000,
    openingBalance: 0,
  });

  const mcImport = await medicinesService.bulkImport(
    medcare.pharmacy.id,
    medcarePharm.id,
    {
      dryRun: false,
      rows: catalog,
    },
  );
  const mcImportedCount = 'importedCount' in mcImport ? mcImport.importedCount : 0;

  const mcMedicines = await medicinesService.list(medcare.pharmacy.id);
  const mcPurchase = await purchasesService.create(
    medcare.pharmacy.id,
    medcareStock.id,
    {
      supplierId: mcSupplier1.id,
      supplierInvoiceNumber: 'APX-2026-001',
      invoiceDate: new Date().toISOString(),
      notes: 'Opening all-category medicine stock for MedCare Wellness Pharmacy',
      allowDuplicateInvoice: false,
      items: mcMedicines.map((med, idx) => ({
        medicineId: med.id,
        batchNumber: `MC-${med.code.replace(/[^A-Z0-9]/gi, '')}-01`,
        expiryDate: daysFromNow(idx % 9 === 2 ? 45 : 365 + (idx % 6) * 30),
        qty: med.conversionFactor === 1 ? 12 : 6,
        freeQty: idx % 10 === 0 ? 1 : 0,
        isBaseUnit: false,
        purchasePrice: Number(med.defaultPurchasePrice),
        mrp: Number(med.mrp),
        sellingPrice: Number(med.defaultSellingPrice),
        discountPct: 0,
        gstRate: Number(med.gstRate),
      })),
    },
  );

  if (mcPurchase.status === 'created') {
    const first3 = mcPurchase.invoice.items.slice(0, 3);
    const medMap = new Map(mcMedicines.map((m) => [m.id, m]));
    const sampleSale = await salesService.create(medcare.pharmacy.id, medcareBill.id, {
      customerId: mcCustomer1.id,
      paymentMode: PaymentMode.UPI,
      paidAmount: 200,
      paymentReference: 'UPI-MC-1001',
      items: first3.map((line) => {
        const med = medMap.get(line.medicineId)!;
        return {
          medicineId: line.medicineId,
          batchId: line.batchId,
          soldUnitName: med.sellingUnit,
          soldQty: 1,
          isBaseUnit: false,
          discountPct: 0,
        };
      }),
    });

    await paymentsService.create(medcare.pharmacy.id, medcare.owner.id, {
      direction: PaymentDirection.CUSTOMER_RECEIPT,
      partyId: mcCustomer1.id,
      mode: PaymentMode.CASH,
      amount: 100,
      notes: 'Partial credit settlement',
      allocations: [{ invoiceId: sampleSale.id, amount: 100 }],
    });
  }

  console.log(
    `Created Tenant 1 "${medcare.pharmacy.name}" with ${mcImportedCount} medicines across all categories and opening stock.`,
  );

  console.log('\n=== Creating Tenant 2: CityPlus Chemists & Druggists ===');
  const cityplus = await pharmacyService.setup({
    pharmacyName: 'CityPlus Chemists & Druggists',
    address: '18 FC Road, Shivajinagar',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411004',
    phone: '9822012345',
    email: 'hello@citypluschemists.in',
    gstin: '27AABCC5678K1Z9',
    dlNumber: 'MH-PUN-2026-2904',
    invoicePrefix: 'CTY',
    ownerName: 'Vikram Joshi',
    username: 'owner_cityplus',
    password: 'Password@123',
  });

  const cityPharm = await pharmacyService.createUser(
    cityplus.pharmacy.id,
    cityplus.owner.id,
    {
      fullName: 'Neha Kapoor',
      username: 'pharm_cityplus',
      phone: '9822012346',
      password: 'Password@123',
      role: UserRole.PHARMACIST,
    },
  );

  const cpSupplier = await suppliersService.create(
    cityplus.pharmacy.id,
    cityplus.owner.id,
    {
      name: 'Sahyadri Pharma Depot',
      contactPerson: 'Prakash Kulkarni',
      phone: '9822088776',
      gstin: '27AADCS7788L1Z3',
      address: 'Bhosari MIDC, Pune',
      openingBalance: 0,
    },
  );

  const cpCustomer = await customersService.create(
    cityplus.pharmacy.id,
    cityplus.owner.id,
    {
      name: 'Suresh Patil',
      phone: '9822055443',
      address: 'Deccan Gymkhana, Pune',
      defaultDiscountPct: 0,
      isCreditAllowed: true,
      creditLimit: 5000,
      openingBalance: 0,
    },
  );

  // Tenant 2 gets a distinct subset including Tablets, Syrups, Injections & Drops with same codes to demonstrate full multi-tenant isolation
  const cpSubset = catalog.filter((_, idx) => idx % 3 === 0);
  const cpImport = await medicinesService.bulkImport(
    cityplus.pharmacy.id,
    cityPharm.id,
    {
      dryRun: false,
      rows: cpSubset,
    },
  );
  const cpImportedCount = 'importedCount' in cpImport ? cpImport.importedCount : 0;

  const cpMedicines = await medicinesService.list(cityplus.pharmacy.id);
  const cpPurchase = await purchasesService.create(
    cityplus.pharmacy.id,
    cityplus.owner.id,
    {
      supplierId: cpSupplier.id,
      supplierInvoiceNumber: 'SHY-2026-009',
      invoiceDate: new Date().toISOString(),
      notes: 'Opening stock for CityPlus Chemists (Tenant 2)',
      allowDuplicateInvoice: false,
      items: cpMedicines.map((med, idx) => ({
        medicineId: med.id,
        batchNumber: `CP-${med.code.replace(/[^A-Z0-9]/gi, '')}-01`,
        expiryDate: daysFromNow(idx % 5 === 1 ? 60 : 420),
        qty: med.conversionFactor === 1 ? 8 : 4,
        freeQty: 0,
        isBaseUnit: false,
        purchasePrice: Number(med.defaultPurchasePrice),
        mrp: Number(med.mrp),
        sellingPrice: Number(med.defaultSellingPrice),
        discountPct: 0,
        gstRate: Number(med.gstRate),
      })),
    },
  );

  if (cpPurchase.status === 'created' && cpPurchase.invoice.items[0]) {
    const firstItem = cpPurchase.invoice.items[0];
    const firstMed = cpMedicines.find((m) => m.id === firstItem.medicineId)!;
    await salesService.create(cityplus.pharmacy.id, cityplus.owner.id, {
      customerId: cpCustomer.id,
      paymentMode: PaymentMode.CASH,
      items: [
        {
          medicineId: firstItem.medicineId,
          batchId: firstItem.batchId,
          soldUnitName: firstMed.sellingUnit,
          soldQty: 1,
          isBaseUnit: false,
          discountPct: 0,
        },
      ],
    });
  }

  console.log(
    `Created Tenant 2 "${cityplus.pharmacy.name}" with ${cpImportedCount} medicines and isolated stock/billing.`,
  );

  console.log('\n=== Multi-Tenant Accounts Ready ===');
  console.log('Tenant 1 (MedCare Wellness Pharmacy):');
  console.log('  Owner: owner_medcare / Password@123');
  console.log('  Pharmacist: pharm_medcare / Password@123');
  console.log('  Billing: bill_medcare / Password@123');
  console.log('  Stock Manager: stock_medcare / Password@123');
  console.log('Tenant 2 (CityPlus Chemists & Druggists):');
  console.log('  Owner: owner_cityplus / Password@123');
  console.log('  Pharmacist: pharm_cityplus / Password@123');
}

seedMultiTenantPharmacies()
  .catch((err) => {
    console.error('Multi-tenant seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
