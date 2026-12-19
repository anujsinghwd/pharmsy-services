import type { Prisma } from '@prisma/client';
import {
  InvoiceStatus,
  MovementType,
  PaymentDirection,
  PaymentMode,
  PaymentStatus,
  ReturnDisposition,
  UserRole,
} from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import {
  generateInvoiceNumber,
  generateReturnNumber,
} from '../../lib/documentNumber.js';
import { runPaginatedQuery, type PaginationParams } from '../../lib/pagination.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { inventoryRepository } from '../inventory/inventory.repository.js';
import { medicinesRepository } from '../medicines/medicines.repository.js';
import { toBaseUnitPrice, toBaseUnits } from '../medicines/unitConversion.js';
import { customersRepository } from '../parties/customers.repository.js';
import { paymentsRepository } from '../payments/payments.repository.js';
import { pharmacyRepository } from '../pharmacy/pharmacy.repository.js';
import { salesRepository } from './sales.repository.js';
import type {
  CancelSaleInput,
  CreateSaleInput,
  SalesReturnInput,
  UpdateSaleInput,
} from './sales.schema.js';

interface PreparedSaleItem {
  medicineId: string;
  batchId: string;
  soldUnitName: string;
  soldQty: number;
  baseUnitsSold: number;
  unitPrice: number;
  discountPct: number;
  gstRate: number;
  gstAmount: number;
  lineTotal: number;
}

async function assertDiscountOverrideAuthorized(
  tx: Prisma.TransactionClient,
  pharmacyId: string,
  actorId: string,
  effectiveDiscount: number,
  defaultDiscount: number,
) {
  if (effectiveDiscount === defaultDiscount) return;
  const actor = await pharmacyRepository.findUserByIdInPharmacy(
    actorId,
    pharmacyId,
    tx,
  );
  const perms = (actor?.permissions ?? {}) as Record<string, boolean>;
  const authorized =
    actor?.role === UserRole.OWNER ||
    actor?.role === UserRole.PHARMACIST ||
    perms.canOverrideDiscount === true;
  if (!authorized) {
    throw new AppError(
      403,
      'Only authorized users (Owner, Pharmacist, or discount-override permission) can override customer default discount',
    );
  }
}

async function applySaleItems(
  tx: Prisma.TransactionClient,
  pharmacyId: string,
  actorId: string,
  invoiceNumber: string,
  items: CreateSaleInput['items'],
  effectiveCustomerDiscount: number,
  now: Date,
  reason?: string,
) {
  let subtotal = 0;
  let itemDiscountTotal = 0;
  let gstAmount = 0;
  const preparedItems: PreparedSaleItem[] = [];

  for (const item of items) {
    const medicine = await medicinesRepository.findByIdInPharmacy(
      item.medicineId,
      pharmacyId,
      tx,
    );
    if (!medicine) throw new AppError(404, `Medicine ${item.medicineId} not found`);
    if (!medicine.isActive) {
      throw new AppError(
        400,
        `Medicine "${medicine.name}" is deactivated and cannot be sold`,
      );
    }

    // Row-level lock prevents concurrent sales from creating negative stock
    const batch = await inventoryRepository.lockBatchForUpdate(
      item.batchId,
      pharmacyId,
      tx,
    );
    if (!batch) throw new AppError(404, `Batch ${item.batchId} not found`);
    if (new Date(batch.expiryDate) <= now) {
      throw new AppError(
        400,
        `Batch ${batch.batchNumber} is expired and cannot be sold`,
      );
    }

    const baseUnitsSold = toBaseUnits(
      item.soldQty,
      medicine.conversionFactor,
      item.isBaseUnit,
    );

    if (batch.availableQtyBaseUnits < baseUnitsSold) {
      throw new AppError(
        400,
        `Insufficient stock for ${medicine.name} (Batch ${batch.batchNumber}): available ${batch.availableQtyBaseUnits} ${medicine.baseUnit}s`,
      );
    }

    const newBalance = batch.availableQtyBaseUnits - baseUnitsSold;
    await inventoryRepository.updateBatch(
      batch.id,
      pharmacyId,
      { availableQtyBaseUnits: newBalance },
      tx,
    );

    const baseUnitPrice = toBaseUnitPrice(
      Number(batch.sellingPrice),
      medicine.conversionFactor,
    );
    const gross = baseUnitsSold * baseUnitPrice;
    const itemDisc = (gross * item.discountPct) / 100;
    const afterItemDisc = gross - itemDisc;
    const gstRate = Number(medicine.gstRate);
    const lineGst = (afterItemDisc * gstRate) / 100;
    const lineTotal = afterItemDisc + lineGst;

    subtotal += gross;
    itemDiscountTotal += itemDisc;
    gstAmount += lineGst;

    preparedItems.push({
      medicineId: medicine.id,
      batchId: batch.id,
      soldUnitName: item.soldUnitName,
      soldQty: item.soldQty,
      baseUnitsSold,
      unitPrice: Number(baseUnitPrice.toFixed(2)),
      discountPct: item.discountPct,
      gstRate,
      gstAmount: Number(lineGst.toFixed(2)),
      lineTotal: Number(lineTotal.toFixed(2)),
    });

    await inventoryRepository.createMovement(
      {
        pharmacyId,
        medicineId: medicine.id,
        batchId: batch.id,
        movementType: MovementType.SALE,
        qtyChangeBaseUnits: -baseUnitsSold,
        balanceAfterBaseUnits: newBalance,
        referenceType: 'SALE_INVOICE',
        referenceId: invoiceNumber,
        reason,
        createdById: actorId,
      },
      tx,
    );
  }

  const afterItemDiscounts = subtotal - itemDiscountTotal;
  const customerDiscountAmount =
    (afterItemDiscounts * effectiveCustomerDiscount) / 100;
  const totalAmount = Number(
    (afterItemDiscounts - customerDiscountAmount + gstAmount).toFixed(2),
  );

  return {
    subtotal: Number(subtotal.toFixed(2)),
    itemDiscountTotal: Number(itemDiscountTotal.toFixed(2)),
    customerDiscountAmount: Number(customerDiscountAmount.toFixed(2)),
    gstAmount: Number(gstAmount.toFixed(2)),
    totalAmount,
    preparedItems,
  };
}

export const salesService = {
  async suggestBatch(pharmacyId: string, medicineId: string) {
    const medicine = await medicinesRepository.findByIdInPharmacy(medicineId, pharmacyId);
    if (!medicine || !medicine.isActive) {
      return { suggestedBatch: null, eligibleBatches: [] };
    }
    const batches = await inventoryRepository.findEligibleBatchesForMedicine(
      pharmacyId,
      medicineId,
      new Date(),
    );
    return {
      suggestedBatch: batches[0] ?? null,
      eligibleBatches: batches,
    };
  },

  list(pharmacyId: string, query?: string, status?: InvoiceStatus) {
    return salesRepository.findAll(pharmacyId, { query, status });
  },

  listPaginated(
    pharmacyId: string,
    options: { query?: string; status?: InvoiceStatus },
    pagination: PaginationParams,
  ) {
    return runPaginatedQuery(
      () => salesRepository.countAll(pharmacyId, options),
      (skip, take) => salesRepository.findAll(pharmacyId, { ...options, skip, take }),
      pagination,
    );
  },

  listReturns(pharmacyId: string, query?: string) {
    return salesRepository.findReturns(pharmacyId, query);
  },

  listReturnsPaginated(
    pharmacyId: string,
    query: string | undefined,
    pagination: PaginationParams,
  ) {
    return runPaginatedQuery(
      () => salesRepository.countReturns(pharmacyId, query),
      (skip, take) => salesRepository.findReturns(pharmacyId, query, { skip, take }),
      pagination,
    );
  },

  async getById(pharmacyId: string, id: string) {
    const sale = await salesRepository.findByIdInPharmacy(id, pharmacyId);
    if (!sale) throw new AppError(404, 'Sale invoice not found');
    return sale;
  },

  async create(pharmacyId: string, actorId: string, input: CreateSaleInput) {
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      const pharmacy = await pharmacyRepository.findPharmacyById(pharmacyId, tx);
      if (!pharmacy) throw new AppError(404, 'Pharmacy not found');

      const customer = input.customerId
        ? await customersRepository.findByIdInPharmacy(input.customerId, pharmacyId, tx)
        : await customersRepository.findDefaultCashCustomer(pharmacyId, tx);

      if (!customer) throw new AppError(404, 'Customer account not found');
      if (!customer.isActive) {
        throw new AppError(
          400,
          `Customer "${customer.name}" is inactive and cannot be billed`,
        );
      }

      const defaultCustomerDiscount = Number(customer.defaultDiscountPct);
      const effectiveCustomerDiscount =
        input.customerDiscountPct ?? defaultCustomerDiscount;

      // PRD 5.4: Customer-specific discounts can be overridden only by authorized users
      await assertDiscountOverrideAuthorized(
        tx,
        pharmacyId,
        actorId,
        effectiveCustomerDiscount,
        defaultCustomerDiscount,
      );

      const invoiceNumber = generateInvoiceNumber({
        pharmacyId,
        invoicePrefix: pharmacy.invoicePrefix,
        sequence: pharmacy.nextInvoiceNumber,
        date: now,
      });
      await pharmacyRepository.incrementNextInvoiceNumber(pharmacyId, tx);

      const totals = await applySaleItems(
        tx,
        pharmacyId,
        actorId,
        invoiceNumber,
        input.items,
        effectiveCustomerDiscount,
        now,
      );
      const totalAmount = totals.totalAmount;
      const paidAmount = Number((input.paidAmount ?? totalAmount).toFixed(2));

      if (paidAmount > totalAmount) {
        throw new AppError(400, 'Paid amount cannot exceed invoice total');
      }

      const balanceDue = Number((totalAmount - paidAmount).toFixed(2));
      if (balanceDue > 0) {
        if (customer.isDefaultCash || !customer.isCreditAllowed) {
          throw new AppError(
            400,
            'Credit/partial payment is only allowed for credit-enabled customers',
          );
        }
        const projectedBalance = Number(customer.currentBalance) + balanceDue;
        if (
          Number(customer.creditLimit) > 0 &&
          projectedBalance > Number(customer.creditLimit)
        ) {
          throw new AppError(
            400,
            `Credit limit exceeded (limit ₹${customer.creditLimit})`,
          );
        }
      }

      const paymentStatus =
        balanceDue === 0
          ? PaymentStatus.PAID
          : paidAmount > 0
            ? PaymentStatus.PARTIAL
            : PaymentStatus.UNPAID;

      const sale = await salesRepository.createInvoice(
        {
          pharmacyId,
          customerId: customer.id,
          invoiceNumber,
          subtotal: totals.subtotal,
          itemDiscountTotal: totals.itemDiscountTotal,
          customerDiscountAmount: totals.customerDiscountAmount,
          gstAmount: totals.gstAmount,
          totalAmount,
          paidAmount,
          balanceDue,
          paymentStatus,
          createdById: actorId,
          items: totals.preparedItems,
        },
        tx,
      );

      if (paidAmount > 0) {
        await paymentsRepository.createPayment(
          {
            pharmacyId,
            direction: PaymentDirection.CUSTOMER_RECEIPT,
            customerId: customer.id,
            mode: input.paymentMode,
            amount: paidAmount,
            allocatedAmount: paidAmount,
            unallocatedAmount: 0,
            referenceNumber: input.paymentReference,
            createdById: actorId,
            allocations: [{ saleInvoiceId: sale.id, allocatedAmount: paidAmount }],
          },
          tx,
        );
      }

      if (balanceDue > 0) {
        await customersRepository.adjustBalance(customer.id, pharmacyId, balanceDue, tx);
      }

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'SaleInvoice',
          entityId: sale.id,
          action: 'CREATE_SALE',
          performedById: actorId,
          newValues: {
            invoiceNumber: sale.invoiceNumber,
            totalAmount,
            paidAmount,
            balanceDue,
          },
        },
        tx,
      );

      return sale;
    });
  },

  async createReturn(pharmacyId: string, actorId: string, input: SalesReturnInput) {
    return prisma.$transaction(async (tx) => {
      const originalSale = await salesRepository.findByIdInPharmacy(
        input.saleInvoiceId,
        pharmacyId,
        tx,
      );
      if (!originalSale) throw new AppError(404, 'Original sale invoice not found');
      if (originalSale.status === InvoiceStatus.CANCELLED) {
        throw new AppError(400, 'Cannot return items from a cancelled invoice');
      }
      if (
        originalSale.customer.isDefaultCash &&
        input.refundMode === PaymentMode.CREDIT_NOTE
      ) {
        throw new AppError(
          400,
          'Walk-in cash customers cannot receive store credit; choose Cash/UPI/Card/Bank refund',
        );
      }

      // Compute remaining returnable quantity per batch from the original sale
      const soldByBatch = new Map<string, number>();
      for (const line of originalSale.items) {
        soldByBatch.set(
          line.batchId,
          (soldByBatch.get(line.batchId) ?? 0) + line.baseUnitsSold,
        );
      }
      const priorReturns = await salesRepository.findReturnItemsForInvoice(
        originalSale.id,
        pharmacyId,
        tx,
      );
      const returnedByBatch = new Map<string, number>();
      for (const prev of priorReturns) {
        returnedByBatch.set(
          prev.batchId,
          (returnedByBatch.get(prev.batchId) ?? 0) + prev.qtyBaseUnits,
        );
      }

      const now = new Date();
      let totalAmount = 0;
      const returnItems: Array<{
        batchId: string;
        qtyBaseUnits: number;
        disposition: ReturnDisposition;
        unitPrice: number;
        lineTotal: number;
      }> = [];

      for (const item of input.items) {
        const soldQty = soldByBatch.get(item.batchId) ?? 0;
        const alreadyReturned = returnedByBatch.get(item.batchId) ?? 0;
        const remainingReturnable = soldQty - alreadyReturned;
        if (soldQty === 0) {
          throw new AppError(400, 'Returned batch was not part of the original invoice');
        }
        if (item.qtyBaseUnits > remainingReturnable) {
          throw new AppError(
            400,
            `Return quantity (${item.qtyBaseUnits}) exceeds remaining returnable quantity (${remainingReturnable})`,
          );
        }
        returnedByBatch.set(item.batchId, alreadyReturned + item.qtyBaseUnits);

        const batch = await inventoryRepository.findBatchByIdInPharmacy(
          item.batchId,
          pharmacyId,
          tx,
        );
        if (!batch) throw new AppError(404, `Batch ${item.batchId} not found`);

        // PRD 5.8: Returned stock must not automatically become sellable if damaged, opened, or expired
        const effectiveDisposition =
          batch.expiryDate <= now ? ReturnDisposition.EXPIRED : item.disposition;
        const isSellable = effectiveDisposition === ReturnDisposition.RESELLABLE;
        const updatedBatch = await inventoryRepository.updateBatch(
          batch.id,
          pharmacyId,
          isSellable
            ? { availableQtyBaseUnits: { increment: item.qtyBaseUnits } }
            : { nonSellableQtyBaseUnits: { increment: item.qtyBaseUnits } },
          tx,
        );

        const lineTotal = Number((item.qtyBaseUnits * item.unitPrice).toFixed(2));
        totalAmount += lineTotal;

        returnItems.push({
          batchId: batch.id,
          qtyBaseUnits: item.qtyBaseUnits,
          disposition: effectiveDisposition,
          unitPrice: item.unitPrice,
          lineTotal,
        });

        await inventoryRepository.createMovement(
          {
            pharmacyId,
            medicineId: batch.medicineId,
            batchId: batch.id,
            movementType: MovementType.SALES_RETURN,
            qtyChangeBaseUnits: isSellable ? item.qtyBaseUnits : 0,
            balanceAfterBaseUnits: updatedBatch.availableQtyBaseUnits,
            referenceType: 'SALES_RETURN',
            referenceId: originalSale.invoiceNumber,
            reason: `${effectiveDisposition}: ${input.reason}`,
            createdById: actorId,
          },
          tx,
        );
      }

      const sr = await salesRepository.createSalesReturn(
        {
          pharmacyId,
          saleInvoiceId: originalSale.id,
          customerId: originalSale.customerId,
          returnNumber: generateReturnNumber({
            type: 'SR',
            pharmacyId,
            date: now,
          }),
          reason: input.reason,
          refundMode: input.refundMode,
          totalAmount: Number(totalAmount.toFixed(2)),
          createdById: actorId,
          items: returnItems,
        },
        tx,
      );

      const returnAmount = sr.totalAmount.toNumber();
      if (Number(originalSale.balanceDue) > 0) {
        const creditAdjustment = Math.min(Number(originalSale.balanceDue), returnAmount);
        const nextBalanceDue = Number(
          (Number(originalSale.balanceDue) - creditAdjustment).toFixed(2),
        );
        await salesRepository.updateInvoicePayment(
          originalSale.id,
          pharmacyId,
          Number(originalSale.paidAmount),
          nextBalanceDue,
          nextBalanceDue === 0
            ? PaymentStatus.PAID
            : Number(originalSale.paidAmount) > 0
              ? PaymentStatus.PARTIAL
              : PaymentStatus.UNPAID,
          tx,
        );
        await customersRepository.adjustBalance(
          originalSale.customerId,
          pharmacyId,
          -creditAdjustment,
          tx,
        );
      } else if (input.refundMode === PaymentMode.CREDIT_NOTE) {
        await customersRepository.adjustBalance(
          originalSale.customerId,
          pharmacyId,
          -returnAmount,
          tx,
        );
      }

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'SalesReturn',
          entityId: sr.id,
          action: 'CREATE_SALES_RETURN',
          performedById: actorId,
          newValues: { returnNumber: sr.returnNumber, totalAmount: sr.totalAmount },
          reason: input.reason,
        },
        tx,
      );

      return sr;
    });
  },

  async cancel(
    pharmacyId: string,
    actorId: string,
    saleId: string,
    input: CancelSaleInput,
  ) {
    return prisma.$transaction(async (tx) => {
      const sale = await salesRepository.findByIdInPharmacy(saleId, pharmacyId, tx);
      if (!sale) throw new AppError(404, 'Sale invoice not found');
      if (sale.status === InvoiceStatus.CANCELLED) {
        throw new AppError(400, 'Invoice is already cancelled');
      }

      for (const item of sale.items) {
        const batch = await inventoryRepository.updateBatch(
          item.batchId,
          pharmacyId,
          { availableQtyBaseUnits: { increment: item.baseUnitsSold } },
          tx,
        );
        await inventoryRepository.createMovement(
          {
            pharmacyId,
            medicineId: item.medicineId,
            batchId: item.batchId,
            movementType: MovementType.SALE_CANCELLATION,
            qtyChangeBaseUnits: item.baseUnitsSold,
            balanceAfterBaseUnits: batch.availableQtyBaseUnits,
            referenceType: 'SALE_CANCELLATION',
            referenceId: sale.id,
            reason: input.reason,
            createdById: actorId,
          },
          tx,
        );
      }

      if (Number(sale.balanceDue) > 0) {
        await customersRepository.adjustBalance(
          sale.customerId,
          pharmacyId,
          -Number(sale.balanceDue),
          tx,
        );
      }

      const updated = await salesRepository.markCancelled(
        sale.id,
        pharmacyId,
        InvoiceStatus.CANCELLED,
        input.reason,
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'SaleInvoice',
          entityId: sale.id,
          action: 'CANCEL_SALE',
          performedById: actorId,
          oldValues: { status: sale.status, balanceDue: sale.balanceDue },
          newValues: { status: updated.status, balanceDue: updated.balanceDue },
          reason: input.reason,
        },
        tx,
      );

      return updated;
    });
  },

  // PRD 5.14 / Scenario 8: Modify finalized sale invoice through authorized workflow with audit record
  async update(
    pharmacyId: string,
    actorId: string,
    saleId: string,
    input: UpdateSaleInput,
  ) {
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      const before = await salesRepository.findByIdInPharmacy(saleId, pharmacyId, tx);
      if (!before) throw new AppError(404, 'Sale invoice not found');
      if (before.status === InvoiceStatus.CANCELLED) {
        throw new AppError(400, 'Cancelled invoices cannot be modified');
      }

      const priorReturns = await salesRepository.findReturnItemsForInvoice(
        saleId,
        pharmacyId,
        tx,
      );
      if (priorReturns.length > 0) {
        throw new AppError(
          409,
          'Cannot modify invoice after sales returns have been recorded against it',
        );
      }

      const targetCustomerId = input.customerId ?? before.customerId;
      const customer = await customersRepository.findByIdInPharmacy(
        targetCustomerId,
        pharmacyId,
        tx,
      );
      if (!customer) throw new AppError(404, 'Customer account not found');
      if (!customer.isActive) {
        throw new AppError(
          400,
          `Customer "${customer.name}" is inactive and cannot be billed`,
        );
      }

      const defaultCustomerDiscount = Number(customer.defaultDiscountPct);
      const effectiveCustomerDiscount =
        input.customerDiscountPct ?? defaultCustomerDiscount;

      await assertDiscountOverrideAuthorized(
        tx,
        pharmacyId,
        actorId,
        effectiveCustomerDiscount,
        defaultCustomerDiscount,
      );

      // 1. Reverse prior sold items back to batches
      for (const oldItem of before.items) {
        const batch = await inventoryRepository.updateBatch(
          oldItem.batchId,
          pharmacyId,
          { availableQtyBaseUnits: { increment: oldItem.baseUnitsSold } },
          tx,
        );
        await inventoryRepository.createMovement(
          {
            pharmacyId,
            medicineId: oldItem.medicineId,
            batchId: oldItem.batchId,
            movementType: MovementType.ADJUSTMENT_IN,
            qtyChangeBaseUnits: oldItem.baseUnitsSold,
            balanceAfterBaseUnits: batch.availableQtyBaseUnits,
            referenceType: 'SALE_MODIFICATION_REVERSAL',
            referenceId: before.invoiceNumber,
            reason: input.reason,
            createdById: actorId,
          },
          tx,
        );
      }

      // 2. Reverse prior customer outstanding balance impact
      if (Number(before.balanceDue) > 0) {
        await customersRepository.adjustBalance(
          before.customerId,
          pharmacyId,
          -Number(before.balanceDue),
          tx,
        );
      }

      // 3. Re-apply updated sale items with stock + expiry locks
      const totals = await applySaleItems(
        tx,
        pharmacyId,
        actorId,
        before.invoiceNumber,
        input.items,
        effectiveCustomerDiscount,
        now,
        `Modified: ${input.reason}`,
      );

      const paidAmount = Number(before.paidAmount);
      if (paidAmount > totals.totalAmount) {
        throw new AppError(
          400,
          `Modified invoice total (₹${totals.totalAmount}) cannot be less than already received payment (₹${paidAmount}). Use Sales Return to issue a refund.`,
        );
      }

      const balanceDue = Number((totals.totalAmount - paidAmount).toFixed(2));
      if (balanceDue > 0) {
        if (customer.isDefaultCash || !customer.isCreditAllowed) {
          throw new AppError(
            400,
            'Credit/partial balance is only allowed for credit-enabled customers',
          );
        }
        const refreshedCustomer = await customersRepository.findByIdInPharmacy(
          customer.id,
          pharmacyId,
          tx,
        );
        const projectedBalance =
          Number(refreshedCustomer?.currentBalance ?? 0) + balanceDue;
        if (
          Number(customer.creditLimit) > 0 &&
          projectedBalance > Number(customer.creditLimit)
        ) {
          throw new AppError(
            400,
            `Credit limit exceeded (limit ₹${customer.creditLimit})`,
          );
        }
        await customersRepository.adjustBalance(customer.id, pharmacyId, balanceDue, tx);
      }

      const paymentStatus =
        balanceDue === 0
          ? PaymentStatus.PAID
          : paidAmount > 0
            ? PaymentStatus.PARTIAL
            : PaymentStatus.UNPAID;

      const updated = await salesRepository.replaceInvoiceWithItems(
        saleId,
        pharmacyId,
        {
          customerId: customer.id,
          subtotal: totals.subtotal,
          itemDiscountTotal: totals.itemDiscountTotal,
          customerDiscountAmount: totals.customerDiscountAmount,
          gstAmount: totals.gstAmount,
          totalAmount: totals.totalAmount,
          balanceDue,
          paymentStatus,
          items: totals.preparedItems,
        },
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'SaleInvoice',
          entityId: saleId,
          action: 'UPDATE_SALE',
          performedById: actorId,
          oldValues: {
            invoiceNumber: before.invoiceNumber,
            customerName: before.customer.name,
            totalAmount: before.totalAmount,
            balanceDue: before.balanceDue,
            itemCount: before.items.length,
          },
          newValues: {
            invoiceNumber: updated.invoiceNumber,
            customerName: updated.customer.name,
            totalAmount: updated.totalAmount,
            balanceDue: updated.balanceDue,
            itemCount: updated.items.length,
          },
          reason: input.reason,
        },
        tx,
      );

      return updated;
    });
  },
};
