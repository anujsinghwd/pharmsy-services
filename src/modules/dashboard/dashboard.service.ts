import { PaymentDirection, PaymentMode } from '@prisma/client';
import { pharmacyRepository } from '../pharmacy/pharmacy.repository.js';
import { toBaseUnitPrice } from '../medicines/unitConversion.js';
import { dashboardRepository } from './dashboard.repository.js';

export const dashboardService = {
  async getSummary(pharmacyId: string) {
    const pharmacy = await pharmacyRepository.findPharmacyById(pharmacyId);
    const nearExpiryDays = pharmacy?.nearExpiryDays ?? 90;

    const now = new Date();
    const todayStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const tomorrowStart = new Date(todayStart.getTime() + 86_400_000);
    const nearExpiryCutoff = new Date(now.getTime() + nearExpiryDays * 86_400_000);

    const {
      todaySalesAgg,
      todayPurchasesAgg,
      customerReceivableAgg,
      supplierPayableAgg,
      todayPayments,
      todayCashRefundsAgg,
      batches,
      medicines,
    } = await dashboardRepository.fetchMetricsInputs(
      pharmacyId,
      todayStart,
      tomorrowStart,
      now,
    );

    let currentStockValue = 0;
    const expiredBatches: Array<{
      id: string;
      medicineName: string;
      batchNumber: string;
      expiryDate: string;
      availableBaseUnits: number;
      baseUnit: string;
    }> = [];
    const nearExpiryBatches: Array<{
      id: string;
      medicineName: string;
      batchNumber: string;
      expiryDate: string;
      availableBaseUnits: number;
      baseUnit: string;
    }> = [];

    for (const b of batches) {
      const unitCost = toBaseUnitPrice(
        Number(b.purchasePrice),
        b.medicine.conversionFactor,
      );
      if (b.expiryDate <= now) {
        expiredBatches.push({
          id: b.id,
          medicineName: b.medicine.name,
          batchNumber: b.batchNumber,
          expiryDate: b.expiryDate.toISOString(),
          availableBaseUnits: b.availableQtyBaseUnits,
          baseUnit: b.medicine.baseUnit,
        });
      } else {
        currentStockValue += b.availableQtyBaseUnits * unitCost;
        if (b.expiryDate <= nearExpiryCutoff) {
          nearExpiryBatches.push({
            id: b.id,
            medicineName: b.medicine.name,
            batchNumber: b.batchNumber,
            expiryDate: b.expiryDate.toISOString(),
            availableBaseUnits: b.availableQtyBaseUnits,
            baseUnit: b.medicine.baseUnit,
          });
        }
      }
    }

    const lowStockMedicines = medicines
      .map((m) => {
        const totalAvailable = m.batches.reduce(
          (sum, b) => sum + b.availableQtyBaseUnits,
          0,
        );
        return {
          id: m.id,
          name: m.name,
          baseUnit: m.baseUnit,
          available: totalAvailable,
          minStockLevel: m.minStockLevel,
        };
      })
      .filter((m) => m.available <= m.minStockLevel);

    let cashReceived = 0;
    let upiReceived = 0;
    let cardReceived = 0;
    let bankReceived = 0;
    let supplierPaid = 0;

    for (const p of todayPayments) {
      const amt = Number(p.amount);
      if (p.direction === PaymentDirection.CUSTOMER_RECEIPT) {
        if (p.mode === PaymentMode.CASH) cashReceived += amt;
        if (p.mode === PaymentMode.UPI) upiReceived += amt;
        if (p.mode === PaymentMode.CARD) cardReceived += amt;
        if (p.mode === PaymentMode.BANK) bankReceived += amt;
      } else if (p.direction === PaymentDirection.SUPPLIER_PAYMENT) {
        supplierPaid += amt;
      }
    }

    return {
      todaySales: Number(todaySalesAgg._sum.totalAmount ?? 0),
      todaySalesCount: todaySalesAgg._count,
      todayPurchases: Number(todayPurchasesAgg._sum.totalAmount ?? 0),
      todayPurchasesCount: todayPurchasesAgg._count,
      customerReceivable: Number(customerReceivableAgg._sum.currentBalance ?? 0),
      supplierPayable: Number(supplierPayableAgg._sum.currentBalance ?? 0),
      currentStockValue: Number(currentStockValue.toFixed(2)),
      dailyPayments: {
        cashReceived: Number(cashReceived.toFixed(2)),
        upiReceived: Number(upiReceived.toFixed(2)),
        cardReceived: Number(cardReceived.toFixed(2)),
        bankReceived: Number(bankReceived.toFixed(2)),
        cashRefunds: Number(todayCashRefundsAgg._sum.totalAmount ?? 0),
        supplierPaid: Number(supplierPaid.toFixed(2)),
      },
      alerts: {
        lowStockCount: lowStockMedicines.length,
        nearExpiryCount: nearExpiryBatches.length,
        expiredCount: expiredBatches.length,
        lowStockMedicines: lowStockMedicines.slice(0, 8),
        nearExpiryBatches: nearExpiryBatches.slice(0, 8),
        expiredBatches: expiredBatches.slice(0, 8),
      },
    };
  },
};
