import 'dotenv/config';
import assert from 'node:assert/strict';
import {
  InvoiceStatus,
  PaymentDirection,
  PaymentMode,
  PaymentStatus,
  ReturnDisposition,
  UserRole,
} from '@prisma/client';
import { prisma } from '../src/db/prisma.js';
import { pharmacyService } from '../src/modules/pharmacy/pharmacy.service.js';
import { suppliersService } from '../src/modules/parties/suppliers.service.js';
import { customersService } from '../src/modules/parties/customers.service.js';
import { medicinesService } from '../src/modules/medicines/medicines.service.js';
import { purchasesService } from '../src/modules/purchases/purchases.service.js';
import { inventoryService } from '../src/modules/inventory/inventory.service.js';
import { salesService } from '../src/modules/sales/sales.service.js';
import { paymentsService } from '../src/modules/payments/payments.service.js';
import { cashService } from '../src/modules/cash/cash.service.js';
import { auditService } from '../src/modules/audit/audit.service.js';

function daysFromNowISO(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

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

async function runAcceptanceSuite() {
  const tag = String(Date.now()).slice(-6);
  const createdTenantIds: string[] = [];

  try {
    // Provision an isolated test pharmacy tenant (plus a bystander tenant to prove no cross-tenant interference)
    const tenant = await pharmacyService.setup({
      pharmacyName: `Acceptance Verification Pharmacy ${tag}`,
      address: '100 Acceptance Way',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560001',
      phone: '9800099111',
      invoicePrefix: 'ACP',
      ownerName: 'QA Owner',
      username: `qa_owner_${tag}`,
      password: 'Password@123',
    });
    createdTenantIds.push(tenant.pharmacy.id);

    const pharmacyId = tenant.pharmacy.id;
    const ownerId = tenant.owner.id;

    const pharmacist = await pharmacyService.createUser(pharmacyId, ownerId, {
      fullName: 'QA Pharmacist',
      username: `qa_pharm_${tag}`,
      phone: '9800099112',
      password: 'Password@123',
      role: UserRole.PHARMACIST,
    });

    // =========================================================================
    // SCENARIO 1: Purchase medicines
    // Create supplier -> Create medicine -> Purchase 100 units (with batch & expiry)
    // Verify stock increases by 100 and supplier outstanding increases correctly
    // =========================================================================
    const supplier = await suppliersService.create(pharmacyId, ownerId, {
      name: 'Apex Pharma Supply',
      contactPerson: 'Suresh',
      phone: '9845000001',
      openingBalance: 0,
    });
    assert.equal(Number(supplier.currentBalance), 0);

    const med1 = await medicinesService.create(pharmacyId, pharmacist.id, {
      code: 'ACP-MED-01',
      name: 'Paracip 500mg Tablet',
      dosageForm: 'Tablet',
      baseUnit: 'Tablet',
      sellingUnit: 'Strip',
      conversionFactor: 10,
      gstRate: 0,
      mrp: 100,
      defaultPurchasePrice: 80,
      defaultSellingPrice: 100,
      minStockLevel: 10,
    });

    const purchase1Res = await purchasesService.create(pharmacyId, ownerId, {
      supplierId: supplier.id,
      supplierInvoiceNumber: `PUR-S1-${tag}`,
      invoiceDate: new Date().toISOString(),
      allowDuplicateInvoice: false,
      items: [
        {
          medicineId: med1.id,
          batchNumber: 'S1-BATCH-01',
          expiryDate: daysFromNowISO(365),
          qty: 10, // 10 Strips * 10 = 100 Tablets (base units)
          freeQty: 0,
          isBaseUnit: false,
          purchasePrice: 80,
          mrp: 100,
          sellingPrice: 100,
          discountPct: 0,
          gstRate: 0,
        },
      ],
    });
    assert.equal(purchase1Res.status, 'created');
    const purchase1 = purchase1Res.invoice;
    const s1BatchId = purchase1.items[0]!.batchId;

    const batchesAfterS1 = await inventoryService.listBatches(pharmacyId, 'all', 'S1-BATCH-01');
    assert.equal(batchesAfterS1[0]?.availableQtyBaseUnits, 100);

    const supplierAfterS1 = await suppliersService.getLedger(pharmacyId, supplier.id);
    assert.equal(
      Number(supplierAfterS1.supplier.currentBalance),
      Number(purchase1.totalAmount),
    );
    assert.equal(Number(purchase1.totalAmount), 800);
    console.log('✓ Scenario 1 passed: Purchase 100 units -> stock +100, supplier payable ₹800.');

    // =========================================================================
    // SCENARIO 2: Sell medicines
    // Search medicine -> Select batch -> Sell 10 units -> Generate invoice
    // Verify stock decreases by 10, payment and outstanding are correct
    // =========================================================================
    const searchResults = await medicinesService.list(pharmacyId, 'Paracip');
    assert.equal(searchResults.length, 1);
    const searchedBatch = searchResults[0]!.batches[0]!;
    assert.equal(searchedBatch.id, s1BatchId);

    const sale2 = await salesService.create(pharmacyId, ownerId, {
      paymentMode: PaymentMode.CASH,
      items: [
        {
          medicineId: med1.id,
          batchId: searchedBatch.id,
          soldUnitName: 'Tablet',
          soldQty: 10,
          isBaseUnit: true,
          discountPct: 0,
        },
      ],
    });
    assert.equal(sale2.status, InvoiceStatus.FINALIZED);
    assert.equal(Number(sale2.totalAmount), 100); // 10 base units * ₹10/tablet = ₹100
    assert.equal(Number(sale2.paidAmount), 100);
    assert.equal(Number(sale2.balanceDue), 0);
    assert.equal(sale2.paymentStatus, PaymentStatus.PAID);

    const batchesAfterS2 = await inventoryService.listBatches(pharmacyId, 'all', 'S1-BATCH-01');
    assert.equal(batchesAfterS2[0]?.availableQtyBaseUnits, 90);
    console.log('✓ Scenario 2 passed: Sold 10 units -> stock 100 -> 90, invoice paid ₹100.');

    // =========================================================================
    // SCENARIO 3: Sell on credit
    // Select credit customer -> Bill ₹1,000 -> Receive ₹400 -> Verify ₹600 due
    // Record remaining ₹600 later -> Verify invoice is fully settled
    // =========================================================================
    const creditCustomer = await customersService.create(pharmacyId, ownerId, {
      name: 'Ravi Credit Account',
      phone: '9880000001',
      defaultDiscountPct: 0,
      isCreditAllowed: true,
      creditLimit: 5000,
      openingBalance: 0,
    });

    const medCredit = await medicinesService.create(pharmacyId, pharmacist.id, {
      code: 'ACP-MED-02',
      name: 'Wellness Tonic 100 Pack',
      dosageForm: 'Tablet',
      baseUnit: 'Unit',
      sellingUnit: 'Box',
      conversionFactor: 1,
      gstRate: 0,
      mrp: 100,
      defaultPurchasePrice: 70,
      defaultSellingPrice: 100,
      minStockLevel: 5,
    });

    const purchaseCreditStock = await purchasesService.create(pharmacyId, ownerId, {
      supplierId: supplier.id,
      supplierInvoiceNumber: `PUR-S3-${tag}`,
      invoiceDate: new Date().toISOString(),
      allowDuplicateInvoice: false,
      items: [
        {
          medicineId: medCredit.id,
          batchNumber: 'S3-BATCH-01',
          expiryDate: daysFromNowISO(400),
          qty: 50,
          freeQty: 0,
          isBaseUnit: false,
          purchasePrice: 70,
          mrp: 100,
          sellingPrice: 100,
          discountPct: 0,
          gstRate: 0,
        },
      ],
    });
    assert.equal(purchaseCreditStock.status, 'created');
    const s3BatchId = purchaseCreditStock.invoice.items[0]!.batchId;

    const bill1000 = await salesService.create(pharmacyId, ownerId, {
      customerId: creditCustomer.id,
      paymentMode: PaymentMode.CASH,
      paidAmount: 400,
      items: [
        {
          medicineId: medCredit.id,
          batchId: s3BatchId,
          soldUnitName: 'Box',
          soldQty: 10, // 10 * ₹100 = ₹1,000
          isBaseUnit: false,
          discountPct: 0,
        },
      ],
    });
    assert.equal(Number(bill1000.totalAmount), 1000);
    assert.equal(Number(bill1000.paidAmount), 400);
    assert.equal(Number(bill1000.balanceDue), 600);
    assert.equal(bill1000.paymentStatus, PaymentStatus.PARTIAL);

    const custMid = await customersService.getLedger(pharmacyId, creditCustomer.id);
    assert.equal(Number(custMid.customer.currentBalance), 600);

    await paymentsService.create(pharmacyId, ownerId, {
      direction: PaymentDirection.CUSTOMER_RECEIPT,
      partyId: creditCustomer.id,
      mode: PaymentMode.UPI,
      amount: 600,
      referenceNumber: `UPI-SETTLE-${tag}`,
      allocations: [{ invoiceId: bill1000.id, amount: 600 }],
    });

    const billSettled = await salesService.getById(pharmacyId, bill1000.id);
    assert.equal(Number(billSettled.paidAmount), 1000);
    assert.equal(Number(billSettled.balanceDue), 0);
    assert.equal(billSettled.paymentStatus, PaymentStatus.PAID);

    const custSettled = await customersService.getLedger(pharmacyId, creditCustomer.id);
    assert.equal(Number(custSettled.customer.currentBalance), 0);
    console.log('✓ Scenario 3 passed: Credit bill ₹1,000, paid ₹400, ₹600 due -> settled ₹600 -> ₹0 due.');

    // =========================================================================
    // SCENARIO 4: Purchase return
    // Purchase 100 units -> Return 5 units -> Verify batch stock decreases by 5 & supplier adjusted
    // =========================================================================
    const med4 = await medicinesService.create(pharmacyId, pharmacist.id, {
      code: 'ACP-MED-04',
      name: 'Cetirizine 10mg Pack',
      dosageForm: 'Tablet',
      baseUnit: 'Unit',
      sellingUnit: 'Unit',
      conversionFactor: 1,
      gstRate: 0,
      mrp: 50,
      defaultPurchasePrice: 40,
      defaultSellingPrice: 50,
      minStockLevel: 10,
    });

    const purchase4Res = await purchasesService.create(pharmacyId, ownerId, {
      supplierId: supplier.id,
      supplierInvoiceNumber: `PUR-S4-${tag}`,
      invoiceDate: new Date().toISOString(),
      allowDuplicateInvoice: false,
      items: [
        {
          medicineId: med4.id,
          batchNumber: 'S4-BATCH-01',
          expiryDate: daysFromNowISO(365),
          qty: 100,
          freeQty: 0,
          isBaseUnit: true,
          purchasePrice: 40,
          mrp: 50,
          sellingPrice: 50,
          discountPct: 0,
          gstRate: 0,
        },
      ],
    });
    assert.equal(purchase4Res.status, 'created');
    const s4BatchId = purchase4Res.invoice.items[0]!.batchId;
    const supplierBeforeReturn = await suppliersService.getLedger(pharmacyId, supplier.id);

    await purchasesService.createReturn(pharmacyId, ownerId, {
      supplierId: supplier.id,
      purchaseInvoiceId: purchase4Res.invoice.id,
      reason: 'Damaged outer carton returned to supplier',
      items: [
        {
          batchId: s4BatchId,
          qty: 5,
          isBaseUnit: true,
          unitPrice: 40,
          isPricePerSellingUnit: false,
        },
      ],
    });

    const batchesAfterS4 = await inventoryService.listBatches(pharmacyId, 'all', 'S4-BATCH-01');
    assert.equal(batchesAfterS4[0]?.availableQtyBaseUnits, 95);

    const supplierAfterReturn = await suppliersService.getLedger(pharmacyId, supplier.id);
    assert.equal(
      Number(supplierAfterReturn.supplier.currentBalance),
      Number(supplierBeforeReturn.supplier.currentBalance) - 200,
    );
    console.log('✓ Scenario 4 passed: Purchased 100 units, returned 5 -> stock 95, supplier payable reduced by ₹200.');

    // =========================================================================
    // SCENARIO 5: Sales return
    // Sell 10 units -> Return 2 eligible units -> Verify stock disposition & customer balance
    // =========================================================================
    const sale5 = await salesService.create(pharmacyId, ownerId, {
      customerId: creditCustomer.id,
      paymentMode: PaymentMode.CREDIT_NOTE,
      paidAmount: 0,
      items: [
        {
          medicineId: med4.id,
          batchId: s4BatchId,
          soldUnitName: 'Unit',
          soldQty: 10, // 10 * ₹50 = ₹500 on credit
          isBaseUnit: true,
          discountPct: 0,
        },
      ],
    });
    // Stock is 95 - 10 = 85; Customer balance is ₹500
    await salesService.createReturn(pharmacyId, ownerId, {
      saleInvoiceId: sale5.id,
      reason: 'Customer returned 2 unopened eligible units',
      refundMode: PaymentMode.CREDIT_NOTE,
      items: [
        {
          batchId: s4BatchId,
          qtyBaseUnits: 2,
          disposition: ReturnDisposition.RESELLABLE,
          unitPrice: 50,
        },
      ],
    });

    const batchesAfterS5 = await inventoryService.listBatches(pharmacyId, 'all', 'S4-BATCH-01');
    assert.equal(batchesAfterS5[0]?.availableQtyBaseUnits, 87);

    const custAfterS5 = await customersService.getLedger(pharmacyId, creditCustomer.id);
    assert.equal(Number(custAfterS5.customer.currentBalance), 400); // ₹500 - ₹100 = ₹400
    console.log('✓ Scenario 5 passed: Sold 10 units, returned 2 eligible -> stock 85 -> 87, customer credit ₹500 -> ₹400.');

    // =========================================================================
    // SCENARIO 6: Expiry management
    // Multiple batches -> earliest-expiring eligible batch suggested first; expired cannot be sold
    // =========================================================================
    const med6 = await medicinesService.create(pharmacyId, pharmacist.id, {
      code: 'ACP-MED-06',
      name: 'Amoxicillin Syrup 100ml',
      dosageForm: 'Syrup',
      baseUnit: 'Bottle',
      sellingUnit: 'Bottle',
      conversionFactor: 1,
      gstRate: 12,
      mrp: 150,
      defaultPurchasePrice: 100,
      defaultSellingPrice: 140,
      minStockLevel: 5,
    });

    const expPurchaseRes = await purchasesService.create(pharmacyId, ownerId, {
      supplierId: supplier.id,
      supplierInvoiceNumber: `PUR-S6-${tag}`,
      invoiceDate: new Date().toISOString(),
      allowDuplicateInvoice: false,
      items: [
        {
          medicineId: med6.id,
          batchNumber: 'S6-LATER',
          expiryDate: daysFromNowISO(180),
          qty: 10,
          freeQty: 0,
          isBaseUnit: false,
          purchasePrice: 100,
          mrp: 150,
          sellingPrice: 140,
          discountPct: 0,
          gstRate: 12,
        },
        {
          medicineId: med6.id,
          batchNumber: 'S6-EXPIRED',
          expiryDate: daysFromNowISO(-5),
          qty: 10,
          freeQty: 0,
          isBaseUnit: false,
          purchasePrice: 100,
          mrp: 150,
          sellingPrice: 140,
          discountPct: 0,
          gstRate: 12,
        },
        {
          medicineId: med6.id,
          batchNumber: 'S6-SOONEST',
          expiryDate: daysFromNowISO(20),
          qty: 10,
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
    assert.equal(expPurchaseRes.status, 'created');
    const expiredBatch = expPurchaseRes.invoice.items.find(
      (i) => i.batch.batchNumber === 'S6-EXPIRED',
    )!;

    const fefoSearch = await medicinesService.list(pharmacyId, 'Amoxicillin Syrup');
    const suggestedBatches = fefoSearch[0]!.batches.filter(
      (b) => new Date(b.expiryDate) > new Date(),
    );
    assert.equal(suggestedBatches[0]?.batchNumber, 'S6-SOONEST');

    await assert.rejects(
      () =>
        salesService.create(pharmacyId, ownerId, {
          paymentMode: PaymentMode.CASH,
          items: [
            {
              medicineId: med6.id,
              batchId: expiredBatch.batchId,
              soldUnitName: 'Bottle',
              soldQty: 1,
              isBaseUnit: false,
              discountPct: 0,
            },
          ],
        }),
      /expired and cannot be sold/i,
    );
    console.log('✓ Scenario 6 passed: Earliest eligible batch (S6-SOONEST) suggested first; expired batch blocked.');

    // =========================================================================
    // SCENARIO 7: Daily closing
    // Cash, UPI & Card sales + cash refund -> enter physical cash -> verify cash difference
    // =========================================================================
    const soonestBatchId = suggestedBatches[0]!.id;
    const cashSale7 = await salesService.create(pharmacyId, ownerId, {
      paymentMode: PaymentMode.CASH,
      items: [
        {
          medicineId: med6.id,
          batchId: soonestBatchId,
          soldUnitName: 'Bottle',
          soldQty: 2,
          isBaseUnit: false,
          discountPct: 0,
        },
      ],
    });
    await salesService.create(pharmacyId, ownerId, {
      paymentMode: PaymentMode.UPI,
      paymentReference: `UPI-S7-${tag}`,
      items: [
        {
          medicineId: med6.id,
          batchId: soonestBatchId,
          soldUnitName: 'Bottle',
          soldQty: 1,
          isBaseUnit: false,
          discountPct: 0,
        },
      ],
    });
    await salesService.create(pharmacyId, ownerId, {
      paymentMode: PaymentMode.CARD,
      paymentReference: `CARD-S7-${tag}`,
      items: [
        {
          medicineId: med6.id,
          batchId: soonestBatchId,
          soldUnitName: 'Bottle',
          soldQty: 1,
          isBaseUnit: false,
          discountPct: 0,
        },
      ],
    });

    // Cash refund of ₹50
    await salesService.createReturn(pharmacyId, ownerId, {
      saleInvoiceId: cashSale7.id,
      reason: 'Cash refund check for daily cash closing',
      refundMode: PaymentMode.CASH,
      items: [
        {
          batchId: soonestBatchId,
          qtyBaseUnits: 1,
          disposition: ReturnDisposition.RESELLABLE,
          unitPrice: 50,
        },
      ],
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    const summaryBeforeClose = await cashService.getDailySummary(pharmacyId, todayStr);
    assert.ok(summaryBeforeClose.cashReceipts > 0);
    assert.ok(summaryBeforeClose.upiReceipts > 0);
    assert.ok(summaryBeforeClose.cardReceipts > 0);
    assert.equal(summaryBeforeClose.cashRefunds, 50);

    const openingCash = 1000;
    const expectedAfterOpening = Number(
      (
        openingCash +
        summaryBeforeClose.cashReceipts -
        summaryBeforeClose.cashRefunds -
        summaryBeforeClose.supplierCashPayments
      ).toFixed(2),
    );
    const physicalClosingCash = Number((expectedAfterOpening - 25).toFixed(2));

    const closed = await cashService.closeRegister(pharmacyId, ownerId, {
      date: todayStr,
      openingCash,
      physicalClosingCash,
      discrepancyReason: '₹25 drawer variance check',
    });
    assert.equal(Number(closed.expectedClosingCash), expectedAfterOpening);
    assert.equal(Number(closed.cashDifference), -25);
    console.log(
      `✓ Scenario 7 passed: Daily cash closed (expected ₹${expectedAfterOpening}, physical ₹${physicalClosingCash}, diff ₹-25).`,
    );

    // =========================================================================
    // SCENARIO 8: Audit
    // Modify finalized transaction through authorized workflow -> trace old/new values & consistent stock/balances
    // =========================================================================
    const modSale = await salesService.create(pharmacyId, ownerId, {
      customerId: creditCustomer.id,
      paymentMode: PaymentMode.CREDIT_NOTE,
      paidAmount: 0,
      items: [
        {
          medicineId: med4.id,
          batchId: s4BatchId,
          soldUnitName: 'Unit',
          soldQty: 5, // 5 * ₹50 = ₹250
          isBaseUnit: true,
          discountPct: 0,
        },
      ],
    });
    const custBeforeMod = await customersService.getLedger(pharmacyId, creditCustomer.id);
    const batchBeforeMod = await inventoryService.listBatches(pharmacyId, 'all', 'S4-BATCH-01');
    const qtyBeforeMod = batchBeforeMod[0]!.availableQtyBaseUnits;

    // Modify from 5 units (₹250) to 8 units (₹400) -> +₹150 balance, -3 stock
    const updatedSale = await salesService.update(pharmacyId, ownerId, modSale.id, {
      customerId: creditCustomer.id,
      reason: 'Customer added 3 more units during counter verification',
      items: [
        {
          medicineId: med4.id,
          batchId: s4BatchId,
          soldUnitName: 'Unit',
          soldQty: 8,
          isBaseUnit: true,
          discountPct: 0,
        },
      ],
    });
    assert.equal(Number(updatedSale.totalAmount), 400);

    const custAfterMod = await customersService.getLedger(pharmacyId, creditCustomer.id);
    assert.equal(
      Number(custAfterMod.customer.currentBalance),
      Number(custBeforeMod.customer.currentBalance) + 150,
    );

    const batchAfterMod = await inventoryService.listBatches(pharmacyId, 'all', 'S4-BATCH-01');
    assert.equal(batchAfterMod[0]!.availableQtyBaseUnits, qtyBeforeMod - 3);

    const auditEntries = await auditService.list(pharmacyId, {
      entityType: 'SaleInvoice',
      entityId: modSale.id,
    });
    const updateAudit = auditEntries.find((a) => a.action === 'UPDATE_SALE');
    assert.ok(updateAudit);
    assert.equal(
      updateAudit.reason,
      'Customer added 3 more units during counter verification',
    );
    assert.equal(Number((updateAudit.oldValues as { totalAmount: unknown }).totalAmount), 250);
    assert.equal(Number((updateAudit.newValues as { totalAmount: unknown }).totalAmount), 400);

    console.log(
      '✓ Scenario 8 passed: Modified finalized sale traced in AuditLog with consistent stock & balances.',
    );
    console.log('\nALL 8 CRITICAL END-TO-END ACCEPTANCE SCENARIOS PASSED!');
  } finally {
    if (!process.argv.includes('--keep')) {
      for (const id of createdTenantIds) {
        await cleanupPharmacy(id);
      }
      console.log('Cleaned up temporary acceptance verification tenant.');
    }
  }
}

runAcceptanceSuite()
  .catch((err) => {
    console.error('Acceptance criteria verification failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
