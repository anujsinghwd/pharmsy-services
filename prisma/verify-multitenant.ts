import 'dotenv/config';
import assert from 'node:assert/strict';
import { PaymentMode } from '@prisma/client';
import { prisma } from '../src/db/prisma.js';
import { pharmacyService } from '../src/modules/pharmacy/pharmacy.service.js';
import { medicinesService } from '../src/modules/medicines/medicines.service.js';
import { suppliersService } from '../src/modules/parties/suppliers.service.js';
import { customersService } from '../src/modules/parties/customers.service.js';
import { purchasesService } from '../src/modules/purchases/purchases.service.js';
import { inventoryService } from '../src/modules/inventory/inventory.service.js';
import { salesService } from '../src/modules/sales/sales.service.js';
import { paymentsService } from '../src/modules/payments/payments.service.js';
import { cashService } from '../src/modules/cash/cash.service.js';
import { dashboardService } from '../src/modules/dashboard/dashboard.service.js';
import { reportsService } from '../src/modules/reports/reports.service.js';
import { auditService } from '../src/modules/audit/audit.service.js';

async function cleanupPharmacy(pharmacyId: string) {
  await prisma.$transaction([
    prisma.auditLog.deleteMany({ where: { pharmacyId } }),
    prisma.dailyCashRegister.deleteMany({ where: { pharmacyId } }),
    prisma.paymentAllocation.deleteMany({ where: { payment: { pharmacyId } } }),
    prisma.payment.deleteMany({ where: { pharmacyId } }),
    prisma.salesReturnItem.deleteMany({ where: { salesReturn: { pharmacyId } } }),
    prisma.salesReturn.deleteMany({ where: { pharmacyId } }),
    prisma.saleItem.deleteMany({ where: { saleInvoice: { pharmacyId } } }),
    prisma.saleInvoice.deleteMany({ where: { pharmacyId } }),
    prisma.purchaseReturnItem.deleteMany({ where: { purchaseReturn: { pharmacyId } } }),
    prisma.purchaseReturn.deleteMany({ where: { pharmacyId } }),
    prisma.purchaseItem.deleteMany({ where: { purchaseInvoice: { pharmacyId } } }),
    prisma.purchaseInvoice.deleteMany({ where: { pharmacyId } }),
    prisma.stockMovement.deleteMany({ where: { pharmacyId } }),
    prisma.medicineBatch.deleteMany({ where: { pharmacyId } }),
    prisma.medicine.deleteMany({ where: { pharmacyId } }),
    prisma.customer.deleteMany({ where: { pharmacyId } }),
    prisma.supplier.deleteMany({ where: { pharmacyId } }),
    prisma.user.deleteMany({ where: { pharmacyId } }),
    prisma.pharmacy.deleteMany({ where: { id: pharmacyId } }),
  ]);
}

async function main() {
  const suffix = String(Date.now()).slice(-6);
  const createdIds: string[] = [];

  try {
    console.log('1. Registering two separate pharmacy tenants concurrently/sequentially...');
    const tenantA = await pharmacyService.setup({
      pharmacyName: `Tenant Alpha Pharmacy ${suffix}`,
      address: '101 MG Road',
      phone: '9800011111',
      invoicePrefix: 'ALP',
      ownerName: 'Alpha Owner',
      username: `alpha_owner_${suffix}`,
      password: 'Password@123',
    });
    createdIds.push(tenantA.pharmacy.id);

    const tenantB = await pharmacyService.setup({
      pharmacyName: `Tenant Beta Pharmacy ${suffix}`,
      address: '202 Brigade Road',
      phone: '9800022222',
      invoicePrefix: 'BET',
      ownerName: 'Beta Owner',
      username: `beta_owner_${suffix}`,
      password: 'Password@123',
    });
    createdIds.push(tenantB.pharmacy.id);

    assert.notEqual(tenantA.pharmacy.id, tenantB.pharmacy.id);

    // Duplicate global username must still fail across tenants
    await assert.rejects(
      () =>
        pharmacyService.setup({
          pharmacyName: `Duplicate Username Store ${suffix}`,
          address: '303 Test Road',
          phone: '9800033333',
          invoicePrefix: 'DUP',
          ownerName: 'Dup Owner',
          username: `alpha_owner_${suffix}`,
          password: 'Password@123',
        }),
      /already taken/i,
    );

    console.log('2. Creating identical medicine code & supplier/customer records inside each tenant...');
    const medA = await medicinesService.create(tenantA.pharmacy.id, tenantA.owner.id, {
      code: 'SYR-MT-01',
      name: 'Alpha Cough Syrup 100ml',
      dosageForm: 'Syrup',
      category: 'Respiratory',
      baseUnit: 'Bottle',
      sellingUnit: 'Bottle',
      conversionFactor: 1,
      gstRate: 12,
      mrp: 150,
      defaultPurchasePrice: 100,
      defaultSellingPrice: 140,
      minStockLevel: 5,
    });

    const medB = await medicinesService.create(tenantB.pharmacy.id, tenantB.owner.id, {
      code: 'SYR-MT-01', // Same code allowed in different tenant!
      name: 'Beta Cough Syrup 100ml',
      dosageForm: 'Syrup',
      category: 'Respiratory',
      baseUnit: 'Bottle',
      sellingUnit: 'Bottle',
      conversionFactor: 1,
      gstRate: 12,
      mrp: 160,
      defaultPurchasePrice: 110,
      defaultSellingPrice: 150,
      minStockLevel: 5,
    });

    const supA = await suppliersService.create(tenantA.pharmacy.id, tenantA.owner.id, {
      name: 'Alpha Supplier Co',
      phone: '9811111111',
      openingBalance: 0,
    });
    const custA = await customersService.create(tenantA.pharmacy.id, tenantA.owner.id, {
      name: 'Alpha Credit Customer',
      phone: '9822222222',
      defaultDiscountPct: 0,
      isCreditAllowed: true,
      creditLimit: 5000,
      openingBalance: 0,
    });

    const purchaseRes = await purchasesService.create(tenantA.pharmacy.id, tenantA.owner.id, {
      supplierId: supA.id,
      supplierInvoiceNumber: `SUP-A-${suffix}`,
      invoiceDate: new Date().toISOString(),
      allowDuplicateInvoice: false,
      items: [
        {
          medicineId: medA.id,
          batchNumber: 'BATCH-A1',
          expiryDate: new Date(Date.now() + 365 * 86_400_000).toISOString(),
          qty: 20,
          freeQty: 0,
          isBaseUnit: false,
          purchasePrice: 100,
          mrp: 150,
          sellingPrice: 140,
          discountPct: 0,
          gstRate: 12,
        },
      ],
    });
    assert.equal(purchaseRes.status, 'created');
    const purchaseA = purchaseRes.invoice;

    const saleA = await salesService.create(tenantA.pharmacy.id, tenantA.owner.id, {
      customerId: custA.id,
      paymentMode: PaymentMode.CASH,
      paidAmount: 100,
      items: [
        {
          medicineId: medA.id,
          batchId: purchaseA.items[0]!.batchId,
          soldUnitName: 'Bottle',
          soldQty: 2,
          isBaseUnit: false,
          discountPct: 0,
        },
      ],
    });

    console.log('3. Verifying Tenant B has zero visibility and cannot mutate Tenant A records...');
    const [
      medsInB,
      batchesInB,
      supsInB,
      custsInB,
      purchasesInB,
      salesInB,
      paymentsInB,
      auditInB,
      dashA,
      dashB,
      cashB,
      salesReportB,
      alertsA,
      alertsB,
    ] = await Promise.all([
      medicinesService.list(tenantB.pharmacy.id),
      inventoryService.listBatches(tenantB.pharmacy.id),
      suppliersService.list(tenantB.pharmacy.id),
      customersService.list(tenantB.pharmacy.id),
      purchasesService.list(tenantB.pharmacy.id),
      salesService.list(tenantB.pharmacy.id),
      paymentsService.list(tenantB.pharmacy.id),
      auditService.list(tenantB.pharmacy.id),
      dashboardService.getSummary(tenantA.pharmacy.id),
      dashboardService.getSummary(tenantB.pharmacy.id),
      cashService.getDailySummary(tenantB.pharmacy.id),
      reportsService.sales(tenantB.pharmacy.id, {
        from: new Date(Date.now() - 86_400_000).toISOString(),
        to: new Date(Date.now() + 86_400_000).toISOString(),
      }),
      inventoryService.getStockAlerts(tenantA.pharmacy.id),
      inventoryService.getStockAlerts(tenantB.pharmacy.id),
    ]);

    assert.equal(medsInB.length, 1);
    assert.equal(medsInB[0]?.id, medB.id);
    assert.equal(batchesInB.length, 0);
    assert.equal(supsInB.length, 0);
    assert.equal(custsInB.length, 1); // Only Tenant B's own Walk-in Cash Customer
    assert.equal(custsInB[0]?.isDefaultCash, true);
    assert.equal(purchasesInB.length, 0);
    assert.equal(salesInB.length, 0);
    assert.equal(paymentsInB.length, 0);
    assert.equal(auditInB.length, 2); // Only INITIAL_SETUP + CREATE_MEDICINE for medB
    assert.ok(dashA.todaySales > 0);
    assert.equal(dashB.todaySales, 0);
    assert.equal(dashB.todayPurchases, 0);
    assert.equal(cashB.dailySalesTotal, 0);
    assert.equal(salesReportB.invoices.length, 0);
    assert.equal(alertsA.counts.lowStock, 0); // medA has 18 units > minStockLevel 5
    assert.equal(alertsB.counts.lowStock, 1); // medB has 0 units <= minStockLevel 5
    assert.equal(alertsB.lowStockMedicines[0]?.id, medB.id);

    // Cross-tenant ID reads & mutations must throw 404 Not Found
    await assert.rejects(() => medicinesService.getById(tenantB.pharmacy.id, medA.id), /not found/i);
    await assert.rejects(
      () => purchasesService.getById(tenantB.pharmacy.id, purchaseA.id),
      /not found/i,
    );
    await assert.rejects(() => salesService.getById(tenantB.pharmacy.id, saleA.id), /not found/i);
    await assert.rejects(
      () => suppliersService.getLedger(tenantB.pharmacy.id, supA.id),
      /not found/i,
    );
    await assert.rejects(
      () => customersService.getLedger(tenantB.pharmacy.id, custA.id),
      /not found/i,
    );
    await assert.rejects(
      () =>
        salesService.cancel(tenantB.pharmacy.id, tenantB.owner.id, saleA.id, {
          reason: 'Cross-tenant attack test',
        }),
      /not found/i,
    );

    // Tenant B login resolves ONLY Tenant B
    const loginB = await pharmacyService.login({
      username: `beta_owner_${suffix}`,
      password: 'Password@123',
    });
    assert.equal(loginB.user.pharmacyId, tenantB.pharmacy.id);
    assert.equal(loginB.user.pharmacyName, tenantB.pharmacy.name);

    console.log('Multi-tenant registration and strict tenant isolation verified successfully!');
  } finally {
    if (!process.argv.includes('--keep')) {
      for (const id of createdIds) {
        await cleanupPharmacy(id);
      }
      console.log('Cleaned up temporary verification tenants.');
    }
  }
}

main()
  .catch((err) => {
    console.error('Multi-tenant verification failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
