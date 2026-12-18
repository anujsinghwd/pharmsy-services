import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import {
  PaymentDirection,
  PaymentMode,
  ReturnDisposition,
  UserRole,
} from '@prisma/client';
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
import { inventoryService } from '../src/modules/inventory/inventory.service.js';
import { salesService } from '../src/modules/sales/sales.service.js';
import { cashService } from '../src/modules/cash/cash.service.js';
import { dashboardService } from '../src/modules/dashboard/dashboard.service.js';
import { auditService } from '../src/modules/audit/audit.service.js';

interface TenantBlueprint {
  slug: string;
  pharmacyName: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  email: string;
  gstin: string;
  dlNumber: string;
  invoicePrefix: string;
  ownerName: string;
  pharmacistName: string;
  billingName: string;
  stockManagerName: string;
  catalogFilter: (row: MedicineInput, idx: number) => boolean;
}

const TENANT_BLUEPRINTS: TenantBlueprint[] = [
  {
    slug: 'medcare',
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
    pharmacistName: 'Dr. Ananya Deshmukh',
    billingName: 'Karan Mehta',
    stockManagerName: 'Pooja Iyer',
    catalogFilter: () => true, // All 49 medicines across every dosage form & category
  },
  {
    slug: 'cityplus',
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
    pharmacistName: 'Neha Kapoor',
    billingName: 'Rohan Deshpande',
    stockManagerName: 'Snehal Pawar',
    catalogFilter: (_row, idx) => idx % 2 === 0, // 25 medicines across forms
  },
  {
    slug: 'arogyam',
    pharmacyName: 'Arogyam Care Pharmacy',
    address: '105 MI Road, Panch Batti',
    city: 'Jaipur',
    state: 'Rajasthan',
    pincode: '302001',
    phone: '9829012345',
    email: 'support@arogyamcare.in',
    gstin: '08AAACA4321D1Z7',
    dlNumber: 'RJ-JPR-2026-1722',
    invoicePrefix: 'ARG',
    ownerName: 'Mahendra Rathore',
    pharmacistName: 'Dr. Kavita Choudhary',
    billingName: 'Deepak Sharma',
    stockManagerName: 'Suman Verma',
    catalogFilter: (row) =>
      row.dosageForm === 'Tablet' ||
      row.dosageForm === 'Syrup' ||
      row.dosageForm === 'Injection' ||
      row.dosageForm === 'Drops' ||
      row.dosageForm === 'Inhaler',
  },
];

function daysFromNowISO(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

function daysFromNowDateOnly(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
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

async function wipeDatabase() {
  await prisma.$transaction([
    prisma.auditLog.deleteMany(),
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

async function populateTenantE2EData(
  blueprint: TenantBlueprint,
  fullCatalog: MedicineInput[],
  tenantIndex: number,
  runTag: string,
) {
  const suffix = runTag ? `_${runTag}` : '';
  const { slug } = blueprint;

  // 1. Tenant & Multi-Role Staff Users (+ 1 deactivated user for user-status testing)
  const { pharmacy, owner } = await pharmacyService.setup({
    pharmacyName: runTag ? `${blueprint.pharmacyName} (${runTag})` : blueprint.pharmacyName,
    address: blueprint.address,
    city: blueprint.city,
    state: blueprint.state,
    pincode: blueprint.pincode,
    phone: blueprint.phone,
    email: blueprint.email,
    gstin: blueprint.gstin,
    dlNumber: blueprint.dlNumber,
    invoicePrefix: blueprint.invoicePrefix,
    ownerName: blueprint.ownerName,
    username: `owner_${slug}${suffix}`,
    password: 'Password@123',
  });

  const pharmacist = await pharmacyService.createUser(pharmacy.id, owner.id, {
    fullName: blueprint.pharmacistName,
    username: `pharm_${slug}${suffix}`,
    phone: `98${tenantIndex}1000001`,
    password: 'Password@123',
    role: UserRole.PHARMACIST,
    permissions: { canOverrideDiscount: true, canCancelInvoices: false },
  });

  const billingOp = await pharmacyService.createUser(pharmacy.id, owner.id, {
    fullName: blueprint.billingName,
    username: `bill_${slug}${suffix}`,
    phone: `98${tenantIndex}1000002`,
    password: 'Password@123',
    role: UserRole.BILLING_OPERATOR,
    permissions: { canOverrideDiscount: tenantIndex === 3 },
  });

  const stockMgr = await pharmacyService.createUser(pharmacy.id, owner.id, {
    fullName: blueprint.stockManagerName,
    username: `stock_${slug}${suffix}`,
    phone: `98${tenantIndex}1000003`,
    password: 'Password@123',
    role: UserRole.STOCK_MANAGER,
  });

  const formerStaff = await pharmacyService.createUser(pharmacy.id, owner.id, {
    fullName: `Ex-Staff (${blueprint.invoicePrefix})`,
    username: `inactive_${slug}${suffix}`,
    phone: `98${tenantIndex}1000009`,
    password: 'Password@123',
    role: UserRole.BILLING_OPERATOR,
  });
  await pharmacyService.updateUser(pharmacy.id, owner.id, formerStaff.id, {
    isActive: false,
    reason: 'Relieved from store duties (E2E inactive-account check)',
  });

  // 2. Suppliers (2 active + 1 with opening payable + 1 deactivated)
  const supplierMain = await suppliersService.create(pharmacy.id, owner.id, {
    name: `${blueprint.city} Pharma Distributors`,
    contactPerson: 'Suresh Menon',
    phone: `9845${tenantIndex}00001`,
    email: `orders@${slug}pharma.in`,
    gstin: blueprint.gstin,
    address: `Industrial Estate, ${blueprint.city}`,
    openingBalance: 0,
  });

  const supplierSecondary = await suppliersService.create(pharmacy.id, owner.id, {
    name: `Lifeline MedSupply (${blueprint.city})`,
    contactPerson: 'Manoj Shetty',
    phone: `9845${tenantIndex}00002`,
    address: `Wholesale Market, ${blueprint.city}`,
    openingBalance: 4500,
  });

  const supplierInactive = await suppliersService.create(pharmacy.id, owner.id, {
    name: `Legacy Wholesaler (${blueprint.city})`,
    phone: `9845${tenantIndex}00009`,
    openingBalance: 0,
  });
  await suppliersService.update(pharmacy.id, owner.id, supplierInactive.id, {
    isActive: false,
  });

  // 3. Customers (Credit retail, clinic bulk credit, cash-only named, inactive)
  const creditCustomer = await customersService.create(pharmacy.id, owner.id, {
    name: `Ramesh Verma (${blueprint.city})`,
    phone: `9880${tenantIndex}00001`,
    email: `ramesh.${slug}@example.com`,
    address: `Sector 4, ${blueprint.city}`,
    defaultDiscountPct: 5,
    isCreditAllowed: true,
    creditLimit: 15000,
    openingBalance: 1200,
  });

  const clinicCustomer = await customersService.create(pharmacy.id, owner.id, {
    name: `Seva Clinic & Nursing Home (${blueprint.city})`,
    phone: `9880${tenantIndex}00002`,
    address: `Main Road, ${blueprint.city}`,
    defaultDiscountPct: 10,
    isCreditAllowed: true,
    creditLimit: 50000,
    openingBalance: 0,
  });

  const cashNamedCustomer = await customersService.create(pharmacy.id, owner.id, {
    name: `Anil Kapoor (Cash Member)`,
    phone: `9880${tenantIndex}00003`,
    address: `${blueprint.city}`,
    defaultDiscountPct: 2,
    isCreditAllowed: false,
    creditLimit: 0,
    openingBalance: 0,
  });

  const inactiveCustomer = await customersService.create(pharmacy.id, owner.id, {
    name: `Closed Account (${blueprint.city})`,
    phone: `9880${tenantIndex}00009`,
    defaultDiscountPct: 0,
    isCreditAllowed: false,
    creditLimit: 0,
    openingBalance: 0,
  });
  await customersService.update(pharmacy.id, owner.id, inactiveCustomer.id, {
    isActive: false,
  });

  // 4. Medicine Master (all categories for Tenant 1, subsets for Tenant 2 & 3 + 1 historical deactivated item)
  const tenantMedicinesInput = fullCatalog.filter(blueprint.catalogFilter);
  await medicinesService.bulkImport(pharmacy.id, pharmacist.id, {
    dryRun: false,
    rows: tenantMedicinesInput,
  });

  const legacyMed = await medicinesService.create(pharmacy.id, pharmacist.id, {
    code: 'OLD-HIST-01',
    name: 'Crocin Advance Old Pack',
    brandName: 'Crocin',
    genericSalt: 'Paracetamol',
    strength: '500mg',
    manufacturer: 'Haleon',
    category: 'Analgesic / Antipyretic',
    dosageForm: 'Tablet',
    packing: '15 Tabs / Strip',
    baseUnit: 'Tablet',
    sellingUnit: 'Strip',
    conversionFactor: 15,
    hsn: '3004',
    gstRate: 12,
    mrp: 30,
    defaultPurchasePrice: 20,
    defaultSellingPrice: 28,
    scheduleClass: 'OTC',
    minStockLevel: 15,
  });

  const activeCatalog = (await medicinesService.list(pharmacy.id)).filter(
    (m) => m.code !== legacyMed.code,
  );
  const medByCode = new Map(activeCatalog.map((m) => [m.code, m]));

  // 5. Purchase #1: Opening Stock across all tenant categories (mix of normal, near-expiry, and expired batches)
  const mainPurchaseRes = await purchasesService.create(pharmacy.id, stockMgr.id, {
    supplierId: supplierMain.id,
    supplierInvoiceNumber: `${blueprint.invoicePrefix}-PUR-001`,
    invoiceDate: daysFromNowISO(-2),
    notes: 'Initial all-category stock ingestion',
    allowDuplicateInvoice: false,
    items: [
      ...activeCatalog.map((med, idx) => {
        // Keep one batch near-expiry (25-45d) every 7th item and plenty of healthy stock on others
        const expiryDays = idx % 7 === 1 ? 35 : 360 + (idx % 6) * 45;
        const qtyPacks =
          idx % 11 === 4 ? 1 : med.conversionFactor === 1 ? 15 : 8; // Some items intentionally low stock
        return {
          medicineId: med.id,
          batchNumber: `${blueprint.invoicePrefix}-${med.code.replace(/[^A-Z0-9]/gi, '')}-B1`,
          mfgDate: daysFromNowISO(-120),
          expiryDate: daysFromNowISO(expiryDays),
          qty: qtyPacks,
          freeQty: idx % 8 === 0 ? 1 : 0,
          isBaseUnit: false,
          purchasePrice: Number(med.defaultPurchasePrice),
          mrp: Number(med.mrp),
          sellingPrice: Number(med.defaultSellingPrice),
          discountPct: idx % 5 === 0 ? 2 : 0,
          gstRate: Number(med.gstRate),
        };
      }),
      // Historical deactivated medicine purchased before deactivation
      {
        medicineId: legacyMed.id,
        batchNumber: `${blueprint.invoicePrefix}-OLD-B1`,
        expiryDate: daysFromNowISO(240),
        qty: 3,
        freeQty: 0,
        isBaseUnit: false,
        purchasePrice: Number(legacyMed.defaultPurchasePrice),
        mrp: Number(legacyMed.mrp),
        sellingPrice: Number(legacyMed.defaultSellingPrice),
        discountPct: 0,
        gstRate: Number(legacyMed.gstRate),
      },
    ],
  });

  if (mainPurchaseRes.status !== 'created') {
    throw new Error('Unexpected duplicate warning during E2E seed purchase');
  }

  // Purchase #2: Multi-batch FEFO testing + 1 expired shelf batch on secondary supplier
  const fefoCandidates = activeCatalog.slice(0, 4);
  const fefoPurchaseRes = await purchasesService.create(pharmacy.id, stockMgr.id, {
    supplierId: supplierSecondary.id,
    supplierInvoiceNumber: `${blueprint.invoicePrefix}-PUR-002`,
    invoiceDate: daysFromNowISO(-1),
    notes: 'Second batch lot for FEFO & expiry alerts testing',
    allowDuplicateInvoice: false,
    items: fefoCandidates.map((med, idx) => ({
      medicineId: med.id,
      batchNumber: `${blueprint.invoicePrefix}-LOT2-${idx + 1}`,
      mfgDate: daysFromNowISO(-400),
      // idx 0 = EXPIRED (-15 days), idx 1 = NEAR EXPIRY (20 days), idx 2/3 = later batch (700 days)
      expiryDate: daysFromNowISO(idx === 0 ? -15 : idx === 1 ? 20 : 700),
      qty: med.conversionFactor === 1 ? 6 : 4,
      freeQty: 1,
      isBaseUnit: false,
      purchasePrice: Number((Number(med.defaultPurchasePrice) * 1.05).toFixed(2)),
      mrp: Number((Number(med.mrp) * 1.05).toFixed(2)),
      sellingPrice: Number((Number(med.defaultSellingPrice) * 1.05).toFixed(2)),
      discountPct: 0,
      gstRate: Number(med.gstRate),
    })),
  });

  // 6. Purchase Modification & Purchase Return (to test audit diff + return history)
  if (fefoPurchaseRes.status === 'created' && fefoCandidates.length >= 3) {
    const returnItem = fefoPurchaseRes.invoice.items[2]!;
    await purchasesService.createReturn(pharmacy.id, stockMgr.id, {
      supplierId: supplierSecondary.id,
      purchaseInvoiceId: fefoPurchaseRes.invoice.id,
      reason: 'Excess stock returned to distributor (E2E test)',
      items: [
        {
          batchId: returnItem.batchId,
          qty: 1,
          isBaseUnit: false,
          unitPrice: Number(returnItem.purchasePrice),
          isPricePerSellingUnit: true,
        },
      ],
    });
  }

  // Purchase #3 (small invoice that gets modified via audit workflow)
  const modMed = activeCatalog[0]!;
  const modifiablePurchase = await purchasesService.create(pharmacy.id, stockMgr.id, {
    supplierId: supplierMain.id,
    supplierInvoiceNumber: `${blueprint.invoicePrefix}-PUR-003`,
    invoiceDate: new Date().toISOString(),
    notes: 'Draft entry prior to quantity audit revision',
    allowDuplicateInvoice: false,
    items: [
      {
        medicineId: modMed.id,
        batchNumber: `${blueprint.invoicePrefix}-MOD-B1`,
        expiryDate: daysFromNowISO(500),
        qty: 5,
        freeQty: 0,
        isBaseUnit: false,
        purchasePrice: Number(modMed.defaultPurchasePrice),
        mrp: Number(modMed.mrp),
        sellingPrice: Number(modMed.defaultSellingPrice),
        discountPct: 0,
        gstRate: Number(modMed.gstRate),
      },
    ],
  });
  if (modifiablePurchase.status === 'created') {
    await purchasesService.update(
      pharmacy.id,
      owner.id,
      modifiablePurchase.invoice.id,
      {
        supplierId: supplierMain.id,
        supplierInvoiceNumber: `${blueprint.invoicePrefix}-PUR-003`,
        invoiceDate: new Date().toISOString(),
        notes: 'Revised quantity verified against physical box',
        reason: 'Physical verification count adjustment (E2E audit check)',
        items: [
          {
            medicineId: modMed.id,
            batchNumber: `${blueprint.invoicePrefix}-MOD-B1`,
            expiryDate: daysFromNowISO(500),
            qty: 6,
            freeQty: 1,
            isBaseUnit: false,
            purchasePrice: Number(modMed.defaultPurchasePrice),
            mrp: Number(modMed.mrp),
            sellingPrice: Number(modMed.defaultSellingPrice),
            discountPct: 0,
            gstRate: Number(modMed.gstRate),
          },
        ],
      },
    );
  }

  // 7. Stock Adjustments (1 increase, 1 decrease to create adjustment history & low-stock triggers)
  const freshBatches = await inventoryService.listBatches(pharmacy.id, 'all');
  const adjustableBatches = freshBatches.filter(
    (b) => !b.isExpired && b.availableQtyBaseUnits >= 5 && b.medicineId !== legacyMed.id,
  );
  if (adjustableBatches[0]) {
    await inventoryService.adjustStock(pharmacy.id, stockMgr.id, {
      batchId: adjustableBatches[0].id,
      direction: 'DECREASE',
      qtyBaseUnits: 2,
      reason: 'Cycle count breakage write-off',
    });
  }
  if (adjustableBatches[1]) {
    await inventoryService.adjustStock(pharmacy.id, stockMgr.id, {
      batchId: adjustableBatches[1].id,
      direction: 'INCREASE',
      qtyBaseUnits: 2,
      reason: 'Found extra shelf pack during rack audit',
    });
  }

  // 8. Sales across payment modes (Cash Walk-in, UPI, Card, Credit Partial, Loose Tablets) + Deactivate legacy med
  const sellableBatches = (await inventoryService.listBatches(pharmacy.id, 'all')).filter(
    (b) =>
      !b.isExpired &&
      b.medicine.isActive &&
      b.availableQtyBaseUnits >= 6 * b.medicine.conversionFactor,
  );

  // Deactivate legacy med after selling 1 unit so historical visibility is verifiable
  const legacyBatch = freshBatches.find((b) => b.medicineId === legacyMed.id);
  if (legacyBatch) {
    await salesService.create(pharmacy.id, billingOp.id, {
      paymentMode: PaymentMode.CASH,
      items: [
        {
          medicineId: legacyMed.id,
          batchId: legacyBatch.id,
          soldUnitName: legacyMed.sellingUnit,
          soldQty: 1,
          isBaseUnit: false,
          discountPct: 0,
        },
      ],
    });
    await medicinesService.update(pharmacy.id, pharmacist.id, legacyMed.id, {
      isActive: false,
    });
  }

  const pickByCode = (code: string, fallbackIndex: number) =>
    sellableBatches.find((b) => b.medicine.code === code) ??
    sellableBatches[fallbackIndex % sellableBatches.length]!;

  const tabletBatch = pickByCode('TAB-001', 0);
  const syrupBatch = pickByCode('SYR-001', 1);
  const injBatch = pickByCode('INJ-001', 2);
  const dropBatch = pickByCode('DRP-001', 3);

  // Sale A: Walk-in Cash sale (loose base-unit tablets + syrup bottle)
  const saleCash = await salesService.create(pharmacy.id, billingOp.id, {
    paymentMode: PaymentMode.CASH,
    items: [
      {
        medicineId: tabletBatch.medicineId,
        batchId: tabletBatch.id,
        soldUnitName: tabletBatch.medicine.baseUnit,
        soldQty: 4,
        isBaseUnit: true,
        discountPct: 0,
      },
      {
        medicineId: syrupBatch.medicineId,
        batchId: syrupBatch.id,
        soldUnitName: syrupBatch.medicine.sellingUnit,
        soldQty: 1,
        isBaseUnit: false,
        discountPct: 5,
      },
    ],
  });

  // Sale B: Named cash customer paying via UPI
  await salesService.create(pharmacy.id, billingOp.id, {
    customerId: cashNamedCustomer.id,
    paymentMode: PaymentMode.UPI,
    paymentReference: `UPI-${blueprint.invoicePrefix}-901`,
    items: [
      {
        medicineId: injBatch.medicineId,
        batchId: injBatch.id,
        soldUnitName: injBatch.medicine.sellingUnit,
        soldQty: 2,
        isBaseUnit: false,
        discountPct: 0,
      },
    ],
  });

  // Sale C: Clinic customer paying PARTIAL Card payment (leaves open credit balanceDue)
  const estimatedClinicGross =
    Number(tabletBatch.sellingPrice) * 2 +
    Number(syrupBatch.sellingPrice) * 2 +
    Number(dropBatch.sellingPrice);
  const clinicUpfrontPaid = Math.max(10, Math.round(estimatedClinicGross * 0.35));

  const clinicSale = await salesService.create(pharmacy.id, owner.id, {
    customerId: clinicCustomer.id,
    paymentMode: PaymentMode.CARD,
    paidAmount: clinicUpfrontPaid,
    paymentReference: `CARD-${blueprint.invoicePrefix}-330`,
    items: [
      {
        medicineId: tabletBatch.medicineId,
        batchId: tabletBatch.id,
        soldUnitName: tabletBatch.medicine.sellingUnit,
        soldQty: 2,
        isBaseUnit: false,
        discountPct: 0,
      },
      {
        medicineId: syrupBatch.medicineId,
        batchId: syrupBatch.id,
        soldUnitName: syrupBatch.medicine.sellingUnit,
        soldQty: 2,
        isBaseUnit: false,
        discountPct: 0,
      },
      {
        medicineId: dropBatch.medicineId,
        batchId: dropBatch.id,
        soldUnitName: dropBatch.medicine.sellingUnit,
        soldQty: 1,
        isBaseUnit: false,
        discountPct: 0,
      },
    ],
  });

  // Sale D: Retail Credit customer with 0 upfront payment (fully on credit)
  const creditSale = await salesService.create(pharmacy.id, billingOp.id, {
    customerId: creditCustomer.id,
    paymentMode: PaymentMode.BANK,
    paidAmount: 0,
    items: [
      {
        medicineId: syrupBatch.medicineId,
        batchId: syrupBatch.id,
        soldUnitName: syrupBatch.medicine.sellingUnit,
        soldQty: 2,
        isBaseUnit: false,
        discountPct: 0,
      },
    ],
  });

  // Sale E: Sale that gets modified via EditSale workflow (audit trail)
  await salesService.update(pharmacy.id, owner.id, creditSale.id, {
    customerId: creditCustomer.id,
    reason: 'Added 1 eye drops pack per customer request',
    items: [
      {
        medicineId: syrupBatch.medicineId,
        batchId: syrupBatch.id,
        soldUnitName: syrupBatch.medicine.sellingUnit,
        soldQty: 2,
        isBaseUnit: false,
        discountPct: 0,
      },
      {
        medicineId: dropBatch.medicineId,
        batchId: dropBatch.id,
        soldUnitName: dropBatch.medicine.sellingUnit,
        soldQty: 1,
        isBaseUnit: false,
        discountPct: 0,
      },
    ],
  });

  // Sale F: Sale that gets cancelled with reason (stock restored + audit log)
  const cancelCandidate = await salesService.create(pharmacy.id, billingOp.id, {
    paymentMode: PaymentMode.CASH,
    items: [
      {
        medicineId: dropBatch.medicineId,
        batchId: dropBatch.id,
        soldUnitName: dropBatch.medicine.sellingUnit,
        soldQty: 1,
        isBaseUnit: false,
        discountPct: 0,
      },
    ],
  });
  await salesService.cancel(pharmacy.id, owner.id, cancelCandidate.id, {
    reason: 'Customer switched prescription brand at counter',
  });

  // 9. Sales Returns: 1 Resellable return on Cash sale + 1 Damaged return on Clinic credit sale
  const cashSyrupLine = saleCash.items.find(
    (it) => it.medicineId === syrupBatch.medicineId,
  );
  if (cashSyrupLine) {
    await salesService.createReturn(pharmacy.id, pharmacist.id, {
      saleInvoiceId: saleCash.id,
      reason: 'Customer returned unopened bottle same day',
      refundMode: PaymentMode.CASH,
      items: [
        {
          batchId: cashSyrupLine.batchId,
          qtyBaseUnits: 1,
          disposition: ReturnDisposition.RESELLABLE,
          unitPrice: Number(cashSyrupLine.unitPrice),
        },
      ],
    });
  }

  const clinicTabletLine = clinicSale.items[0];
  if (clinicTabletLine) {
    await salesService.createReturn(pharmacy.id, pharmacist.id, {
      saleInvoiceId: clinicSale.id,
      reason: 'Crushed strip corner during delivery (quarantined non-sellable)',
      refundMode: PaymentMode.CREDIT_NOTE,
      items: [
        {
          batchId: clinicTabletLine.batchId,
          qtyBaseUnits: 2,
          disposition: ReturnDisposition.DAMAGED,
          unitPrice: Number(clinicTabletLine.unitPrice),
        },
      ],
    });
  }

  // 10. Customer Receipts & Supplier Payments (both invoice-allocated and unallocated advance)
  const clinicSaleAfterReturn = await salesService.getById(pharmacy.id, clinicSale.id);
  const clinicDueRemaining = Number(clinicSaleAfterReturn.balanceDue);
  const clinicAllocAmt =
    clinicDueRemaining > 1
      ? Number(Math.min(100, clinicDueRemaining * 0.5).toFixed(2))
      : 0;
  const clinicReceiptAmt = Number((clinicAllocAmt + 50).toFixed(2));

  await paymentsService.create(pharmacy.id, owner.id, {
    direction: PaymentDirection.CUSTOMER_RECEIPT,
    partyId: clinicCustomer.id,
    mode: PaymentMode.BANK,
    amount: clinicReceiptAmt,
    referenceNumber: `NEFT-${blueprint.invoicePrefix}-01`,
    notes: 'Partial invoice allocation + unallocated advance for UI allocation testing',
    allocations:
      clinicAllocAmt > 0 ? [{ invoiceId: clinicSale.id, amount: clinicAllocAmt }] : [],
  });

  const mainPurchaseDue = Number(
    (
      Number(mainPurchaseRes.invoice.totalAmount) -
      Number(mainPurchaseRes.invoice.paidAmount)
    ).toFixed(2),
  );
  const supplierAllocAmt = Number(Math.min(1000, mainPurchaseDue * 0.5).toFixed(2));

  await paymentsService.create(pharmacy.id, owner.id, {
    direction: PaymentDirection.SUPPLIER_PAYMENT,
    partyId: supplierMain.id,
    mode: PaymentMode.BANK,
    amount: Number((supplierAllocAmt + 500).toFixed(2)),
    referenceNumber: `UTR-${blueprint.invoicePrefix}-8801`,
    notes: 'Supplier partial settlement + ₹500 on-account advance',
    allocations:
      supplierAllocAmt > 0
        ? [{ invoiceId: mainPurchaseRes.invoice.id, amount: supplierAllocAmt }]
        : [],
  });

  // 11. Daily Cash Closing (yesterday closed cleanly; today left open for live POS & closing test unless --close-today passed)
  const yesterday = daysFromNowDateOnly(-1);
  await cashService.closeRegister(pharmacy.id, owner.id, {
    date: yesterday,
    openingCash: 2000,
    physicalClosingCash: 1980,
    discrepancyReason: '₹20 petty change variance at yesterday closing',
  });

  const [dashboard, auditLogs] = await Promise.all([
    dashboardService.getSummary(pharmacy.id),
    auditService.list(pharmacy.id, { limit: 200 }),
  ]);

  const categoriesPresent = new Set(
    activeCatalog.map((m) => m.dosageForm || 'Other'),
  );

  return {
    pharmacyId: pharmacy.id,
    pharmacyName: pharmacy.name,
    city: blueprint.city,
    slug,
    suffix,
    medicineCount: activeCatalog.length + 1,
    dosageFormsCount: categoriesPresent.size,
    batchCount: (await inventoryService.listBatches(pharmacy.id, 'all')).length,
    auditCount: auditLogs.length,
    todaySales: dashboard.todaySales,
    customerReceivable: dashboard.customerReceivable,
    supplierPayable: dashboard.supplierPayable,
    alerts: {
      lowStock: dashboard.alerts.lowStockCount,
      nearExpiry: dashboard.alerts.nearExpiryCount,
      expired: dashboard.alerts.expiredCount,
    },
    credentials: [
      `owner_${slug}${suffix}`,
      `pharm_${slug}${suffix}`,
      `bill_${slug}${suffix}`,
      `stock_${slug}${suffix}`,
    ],
    unusedMedByCodeSize: medByCode.size,
  };
}

async function main() {
  const shouldReset = process.argv.includes('--reset');
  const countArg = Number(getArgValue('--tenants') ?? TENANT_BLUEPRINTS.length);
  const tenantCount = Math.min(
    TENANT_BLUEPRINTS.length,
    Math.max(1, Number.isFinite(countArg) ? countArg : TENANT_BLUEPRINTS.length),
  );
  const appendTag = getArgValue('--tag') ?? '';

  if (shouldReset) {
    console.log('Wiping all existing database records (--reset)...');
    await wipeDatabase();
  } else {
    const existing = await prisma.pharmacy.count();
    if (existing > 0 && !appendTag) {
      throw new Error(
        'Database already contains pharmacy tenants. Pass `-- --reset` to wipe & regenerate cleanly, or `-- --tag dev2` to append isolated test tenants.',
      );
    }
  }

  const fullCatalog = loadCatalogMedicines();
  const summaries = [];

  for (let i = 0; i < tenantCount; i += 1) {
    const bp = TENANT_BLUEPRINTS[i]!;
    console.log(
      `\n[${i + 1}/${tenantCount}] Generating E2E dataset for "${bp.pharmacyName}" (${bp.city})...`,
    );
    const summary = await populateTenantE2EData(bp, fullCatalog, i + 1, appendTag);
    summaries.push(summary);
  }

  console.log('\n==============================================================');
  console.log('MULTI-TENANT END-TO-END TEST DATA GENERATION COMPLETE');
  console.log('Password for all active test accounts: Password@123');
  console.log('==============================================================');
  for (const s of summaries) {
    console.log(`\nTenant: ${s.pharmacyName} (${s.city}) [${s.pharmacyId}]`);
    console.log(
      `  Medicines: ${s.medicineCount} (${s.dosageFormsCount} dosage forms) | Batches: ${s.batchCount} | Audit events: ${s.auditCount}`,
    );
    console.log(
      `  Today Sales: ₹${s.todaySales.toFixed(2)} | Receivable: ₹${s.customerReceivable.toFixed(2)} | Payable: ₹${s.supplierPayable.toFixed(2)}`,
    );
    console.log(
      `  Alerts -> Low Stock: ${s.alerts.lowStock}, Near-Expiry: ${s.alerts.nearExpiry}, Expired: ${s.alerts.expired}`,
    );
    console.log(`  Users: ${s.credentials.join(', ')}`);
  }
}

main()
  .catch((err) => {
    console.error('E2E multi-tenant data generation failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
