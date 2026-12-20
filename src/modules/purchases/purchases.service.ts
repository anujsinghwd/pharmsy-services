import { MovementType, PaymentStatus } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';
import { generateReturnNumber } from '../../lib/documentNumber.js';
import { runPaginatedQuery, type PaginationParams } from '../../lib/pagination.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { inventoryRepository } from '../inventory/inventory.repository.js';
import { medicinesRepository } from '../medicines/medicines.repository.js';
import { toBaseUnitPrice, toBaseUnits } from '../medicines/unitConversion.js';
import { suppliersRepository } from '../parties/suppliers.repository.js';
import {
  purchasesRepository,
  type PreparedPurchaseItem,
} from './purchases.repository.js';
import type {
  CreatePurchaseInput,
  PurchaseReturnInput,
  UpdatePurchaseInput,
} from './purchases.schema.js';

async function applyPurchaseItems(
  tx: DbClient,
  pharmacyId: string,
  actorId: string,
  supplierInvoiceNumber: string,
  items: CreatePurchaseInput['items'],
  reason?: string,
) {
  let subtotal = 0;
  let discountAmount = 0;
  let gstAmount = 0;
  const preparedItems: PreparedPurchaseItem[] = [];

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
        `Medicine "${medicine.name}" is deactivated and cannot be added to purchases`,
      );
    }

    const qtyBaseUnits =
      item.qty !== undefined
        ? toBaseUnits(item.qty, medicine.conversionFactor, item.isBaseUnit)
        : item.qtyBaseUnits!;
    const freeQtyBaseUnits =
      item.freeQty !== undefined
        ? toBaseUnits(item.freeQty, medicine.conversionFactor, item.isBaseUnit)
        : (item.freeQtyBaseUnits ?? 0);

    const totalAddedQty = qtyBaseUnits + freeQtyBaseUnits;
    const existingBatch = await inventoryRepository.findBatchByUniqueKey(
      pharmacyId,
      item.medicineId,
      item.batchNumber,
      tx,
    );

    const batch = existingBatch
      ? await inventoryRepository.updateBatch(
          existingBatch.id,
          pharmacyId,
          {
            expiryDate: new Date(item.expiryDate),
            purchasePrice: item.purchasePrice,
            mrp: item.mrp,
            sellingPrice: item.sellingPrice ?? Number(existingBatch.sellingPrice),
            availableQtyBaseUnits: { increment: totalAddedQty },
          },
          tx,
        )
      : await inventoryRepository.createBatch(
          {
            pharmacyId,
            medicineId: item.medicineId,
            batchNumber: item.batchNumber,
            mfgDate: item.mfgDate ? new Date(item.mfgDate) : undefined,
            expiryDate: new Date(item.expiryDate),
            purchasePrice: item.purchasePrice,
            mrp: item.mrp,
            sellingPrice: item.sellingPrice ?? item.mrp,
            availableQtyBaseUnits: totalAddedQty,
          },
          tx,
        );

    const basePurchasePrice = toBaseUnitPrice(
      item.purchasePrice,
      medicine.conversionFactor,
    );
    const gross = qtyBaseUnits * basePurchasePrice;
    const disc = (gross * item.discountPct) / 100;
    const taxable = gross - disc;
    const gst = (taxable * item.gstRate) / 100;
    const lineTotal = taxable + gst;

    subtotal += gross;
    discountAmount += disc;
    gstAmount += gst;

    preparedItems.push({
      medicineId: item.medicineId,
      batchId: batch.id,
      qtyBaseUnits,
      freeQtyBaseUnits,
      purchasePrice: item.purchasePrice,
      mrp: item.mrp,
      discountPct: item.discountPct,
      gstRate: item.gstRate,
      gstAmount: Number(gst.toFixed(2)),
      lineTotal: Number(lineTotal.toFixed(2)),
    });

    const baseBalanceAfterPurchase = batch.availableQtyBaseUnits - freeQtyBaseUnits;
    await inventoryRepository.createMovement(
      {
        pharmacyId,
        medicineId: item.medicineId,
        batchId: batch.id,
        movementType: MovementType.PURCHASE,
        qtyChangeBaseUnits: qtyBaseUnits,
        balanceAfterBaseUnits: baseBalanceAfterPurchase,
        referenceType: 'PURCHASE_INVOICE',
        referenceId: supplierInvoiceNumber,
        reason,
        createdById: actorId,
      },
      tx,
    );

    if (freeQtyBaseUnits > 0) {
      await inventoryRepository.createMovement(
        {
          pharmacyId,
          medicineId: item.medicineId,
          batchId: batch.id,
          movementType: MovementType.PURCHASE_FREE,
          qtyChangeBaseUnits: freeQtyBaseUnits,
          balanceAfterBaseUnits: batch.availableQtyBaseUnits,
          referenceType: 'PURCHASE_INVOICE',
          referenceId: supplierInvoiceNumber,
          reason,
          createdById: actorId,
        },
        tx,
      );
    }
  }

  return {
    subtotal: Number(subtotal.toFixed(2)),
    discountAmount: Number(discountAmount.toFixed(2)),
    gstAmount: Number(gstAmount.toFixed(2)),
    totalAmount: Number((subtotal - discountAmount + gstAmount).toFixed(2)),
    preparedItems,
  };
}

export const purchasesService = {
  list(pharmacyId: string, query?: string, supplierId?: string) {
    return purchasesRepository.findAll(pharmacyId, { query, supplierId });
  },

  listPaginated(
    pharmacyId: string,
    options: { query?: string; supplierId?: string },
    pagination: PaginationParams,
  ) {
    return runPaginatedQuery(
      () => purchasesRepository.countAll(pharmacyId, options),
      (skip, take) => purchasesRepository.findAll(pharmacyId, { ...options, skip, take }),
      pagination,
    );
  },

  async listSummaryPaginated(
    pharmacyId: string,
    options: { query?: string; supplierId?: string },
    pagination: PaginationParams,
  ) {
    const [paged, agg] = await Promise.all([
      runPaginatedQuery(
        () => purchasesRepository.countAll(pharmacyId, options),
        (skip, take) =>
          purchasesRepository.findSummaryList(pharmacyId, { ...options, skip, take }),
        pagination,
      ),
      purchasesRepository.aggregateSummary(pharmacyId, options),
    ]);

    const totalAmount = Number(agg._sum.totalAmount ?? 0);
    const totalPaid = Number(agg._sum.paidAmount ?? 0);
    const totalGst = Number(agg._sum.gstAmount ?? 0);

    return {
      items: paged.items.map((row) => ({
        id: row.id,
        invoiceDate: row.invoiceDate,
        supplierInvoiceNumber: row.supplierInvoiceNumber,
        supplier: row.supplier,
        itemCount: row._count.items,
        gstAmount: row.gstAmount,
        totalAmount: row.totalAmount,
        paymentStatus: row.paymentStatus,
      })),
      total: paged.total,
      page: paged.page,
      pageSize: paged.pageSize,
      totalPages: paged.totalPages,
      summary: {
        invoiceCount: agg._count._all,
        totalGst: Number(totalGst.toFixed(2)),
        totalAmount: Number(totalAmount.toFixed(2)),
        totalPaid: Number(totalPaid.toFixed(2)),
        totalPayable: Number(Math.max(0, totalAmount - totalPaid).toFixed(2)),
      },
    };
  },

  listReturns(pharmacyId: string, query?: string) {
    return purchasesRepository.findReturns(pharmacyId, query);
  },

  listReturnsPaginated(
    pharmacyId: string,
    query: string | undefined,
    pagination: PaginationParams,
  ) {
    return runPaginatedQuery(
      () => purchasesRepository.countReturns(pharmacyId, query),
      (skip, take) => purchasesRepository.findReturns(pharmacyId, query, { skip, take }),
      pagination,
    );
  },

  async getById(pharmacyId: string, id: string) {
    const purchase = await purchasesRepository.findByIdInPharmacy(id, pharmacyId);
    if (!purchase) throw new AppError(404, 'Purchase invoice not found');
    return purchase;
  },

  async create(pharmacyId: string, actorId: string, input: CreatePurchaseInput) {
    const supplier = await suppliersRepository.findByIdInPharmacy(
      input.supplierId,
      pharmacyId,
    );
    if (!supplier) throw new AppError(404, 'Supplier not found');
    if (!supplier.isActive) {
      throw new AppError(
        400,
        `Supplier "${supplier.name}" is inactive and cannot be used for new purchases`,
      );
    }

    // PRD 5.5: Duplicate supplier invoice numbers should generate a warning
    const duplicate = await purchasesRepository.findDuplicateInvoice(
      pharmacyId,
      input.supplierId,
      input.supplierInvoiceNumber,
    );
    if (duplicate && !input.allowDuplicateInvoice) {
      return {
        status: 'duplicate_warning' as const,
        warning: 'DUPLICATE_SUPPLIER_INVOICE',
        message: `Supplier invoice ${input.supplierInvoiceNumber} already exists for this supplier. Set allowDuplicateInvoice=true to proceed.`,
      };
    }

    const invoice = await prisma.$transaction(async (tx) => {
      const totals = await applyPurchaseItems(
        tx,
        pharmacyId,
        actorId,
        input.supplierInvoiceNumber,
        input.items,
      );

      const created = await purchasesRepository.createInvoice(
        {
          pharmacyId,
          supplierId: input.supplierId,
          supplierInvoiceNumber: input.supplierInvoiceNumber,
          invoiceDate: new Date(input.invoiceDate),
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          gstAmount: totals.gstAmount,
          totalAmount: totals.totalAmount,
          paymentStatus: PaymentStatus.UNPAID,
          notes: input.notes,
          createdById: actorId,
          items: totals.preparedItems,
        },
        tx,
      );

      await suppliersRepository.adjustBalance(
        input.supplierId,
        pharmacyId,
        totals.totalAmount,
        tx,
      );
      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'PurchaseInvoice',
          entityId: created.id,
          action: 'CREATE_PURCHASE',
          performedById: actorId,
          newValues: {
            supplierInvoiceNumber: created.supplierInvoiceNumber,
            totalAmount: totals.totalAmount,
          },
        },
        tx,
      );

      return created;
    });

    return { status: 'created' as const, invoice };
  },

  // PRD 5.5: Purchase modifications must update related inventory and supplier balances with an audit record
  async update(
    pharmacyId: string,
    actorId: string,
    purchaseId: string,
    input: UpdatePurchaseInput,
  ) {
    const supplier = await suppliersRepository.findByIdInPharmacy(
      input.supplierId,
      pharmacyId,
    );
    if (!supplier) throw new AppError(404, 'Supplier not found');
    if (!supplier.isActive) {
      throw new AppError(
        400,
        `Supplier "${supplier.name}" is inactive and cannot be used for purchases`,
      );
    }

    return prisma.$transaction(async (tx) => {
      const before = await purchasesRepository.findByIdInPharmacy(
        purchaseId,
        pharmacyId,
        tx,
      );
      if (!before) throw new AppError(404, 'Purchase invoice not found');

      // 1. Reverse prior batch quantities
      for (const oldItem of before.items) {
        const oldTotalAdded = oldItem.qtyBaseUnits + oldItem.freeQtyBaseUnits;
        const batch = await inventoryRepository.lockBatchForUpdate(
          oldItem.batchId,
          pharmacyId,
          tx,
        );
        if (!batch) throw new AppError(404, 'Batch linked to purchase not found');
        if (batch.availableQtyBaseUnits < oldTotalAdded) {
          throw new AppError(
            409,
            `Cannot modify purchase: ${oldTotalAdded} base units from batch ${batch.batchNumber} are required for reversal, but only ${batch.availableQtyBaseUnits} remain available`,
          );
        }

        const updatedBatch = await inventoryRepository.updateBatch(
          batch.id,
          pharmacyId,
          { availableQtyBaseUnits: { decrement: oldTotalAdded } },
          tx,
        );

        await inventoryRepository.createMovement(
          {
            pharmacyId,
            medicineId: oldItem.medicineId,
            batchId: batch.id,
            movementType: MovementType.ADJUSTMENT_OUT,
            qtyChangeBaseUnits: -oldTotalAdded,
            balanceAfterBaseUnits: updatedBatch.availableQtyBaseUnits,
            referenceType: 'PURCHASE_MODIFICATION_REVERSAL',
            referenceId: before.supplierInvoiceNumber,
            reason: input.reason,
            createdById: actorId,
          },
          tx,
        );
      }

      // 2. Reverse prior supplier balance impact
      await suppliersRepository.adjustBalance(
        before.supplierId,
        pharmacyId,
        -Number(before.totalAmount),
        tx,
      );

      // 3. Apply updated purchase items & adjust new supplier balance
      const totals = await applyPurchaseItems(
        tx,
        pharmacyId,
        actorId,
        input.supplierInvoiceNumber,
        input.items.map((item) => ({ ...item, allowDuplicateInvoice: true })) as CreatePurchaseInput['items'],
        `Modified: ${input.reason}`,
      );

      const paidAmount = Number(before.paidAmount);
      const paymentStatus =
        paidAmount >= totals.totalAmount
          ? PaymentStatus.PAID
          : paidAmount > 0
            ? PaymentStatus.PARTIAL
            : PaymentStatus.UNPAID;

      const updated = await purchasesRepository.replaceInvoiceWithItems(
        purchaseId,
        pharmacyId,
        {
          supplierId: input.supplierId,
          supplierInvoiceNumber: input.supplierInvoiceNumber,
          invoiceDate: new Date(input.invoiceDate),
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          gstAmount: totals.gstAmount,
          totalAmount: totals.totalAmount,
          paymentStatus,
          notes: input.notes,
          items: totals.preparedItems,
        },
        tx,
      );

      await suppliersRepository.adjustBalance(
        input.supplierId,
        pharmacyId,
        totals.totalAmount,
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'PurchaseInvoice',
          entityId: purchaseId,
          action: 'UPDATE_PURCHASE',
          performedById: actorId,
          oldValues: {
            supplierId: before.supplierId,
            supplierInvoiceNumber: before.supplierInvoiceNumber,
            totalAmount: before.totalAmount,
            itemCount: before.items.length,
          },
          newValues: {
            supplierId: updated.supplierId,
            supplierInvoiceNumber: updated.supplierInvoiceNumber,
            totalAmount: updated.totalAmount,
            itemCount: updated.items.length,
          },
          reason: input.reason,
        },
        tx,
      );

      return updated;
    });
  },

  async createReturn(
    pharmacyId: string,
    actorId: string,
    input: PurchaseReturnInput,
  ) {
    return prisma.$transaction(async (tx) => {
      const supplier = await suppliersRepository.findByIdInPharmacy(
        input.supplierId,
        pharmacyId,
        tx,
      );
      if (!supplier) throw new AppError(404, 'Supplier not found');

      const eligibleByBatch = new Map<string, number>();
      const returnedByBatch = new Map<string, number>();

      if (input.purchaseInvoiceId) {
        const originalPurchase = await purchasesRepository.findByIdInPharmacy(
          input.purchaseInvoiceId,
          pharmacyId,
          tx,
        );
        if (!originalPurchase) {
          throw new AppError(404, 'Original purchase invoice not found');
        }
        if (originalPurchase.supplierId !== input.supplierId) {
          throw new AppError(
            400,
            'Selected purchase invoice does not belong to this supplier',
          );
        }

        for (const pItem of originalPurchase.items) {
          eligibleByBatch.set(
            pItem.batchId,
            (eligibleByBatch.get(pItem.batchId) ?? 0) + pItem.qtyBaseUnits,
          );
        }

        const priorReturns = await purchasesRepository.findReturnItemsForPurchase(
          originalPurchase.id,
          pharmacyId,
          tx,
        );
        for (const prev of priorReturns) {
          returnedByBatch.set(
            prev.batchId,
            (returnedByBatch.get(prev.batchId) ?? 0) + prev.qtyBaseUnits,
          );
        }
      }

      let totalAmount = 0;
      const returnItems: Array<{
        batchId: string;
        qtyBaseUnits: number;
        unitPrice: number;
        lineTotal: number;
      }> = [];

      for (const item of input.items) {
        const lockedBatch = await inventoryRepository.lockBatchForUpdate(
          item.batchId,
          pharmacyId,
          tx,
        );
        if (!lockedBatch) throw new AppError(404, `Batch ${item.batchId} not found`);

        const fullBatch = await inventoryRepository.findBatchByIdInPharmacy(
          item.batchId,
          pharmacyId,
          tx,
        );
        if (!fullBatch) throw new AppError(404, `Batch ${item.batchId} not found`);

        const medicine = await medicinesRepository.findByIdInPharmacy(
          fullBatch.medicineId,
          pharmacyId,
          tx,
        );
        if (!medicine) throw new AppError(404, 'Medicine not found');

        const qtyBaseUnits =
          item.qty !== undefined
            ? toBaseUnits(item.qty, medicine.conversionFactor, item.isBaseUnit ?? true)
            : item.qtyBaseUnits!;

        if (input.purchaseInvoiceId) {
          const purchasedQty = eligibleByBatch.get(item.batchId) ?? 0;
          const alreadyReturned = returnedByBatch.get(item.batchId) ?? 0;
          const remainingEligible = purchasedQty - alreadyReturned;
          if (purchasedQty === 0) {
            throw new AppError(
              400,
              `Batch ${lockedBatch.batchNumber} was not part of the referenced purchase invoice`,
            );
          }
          if (qtyBaseUnits > remainingEligible) {
            throw new AppError(
              400,
              `Return quantity (${qtyBaseUnits}) exceeds eligible purchased quantity (${remainingEligible}) for batch ${lockedBatch.batchNumber}`,
            );
          }
          returnedByBatch.set(item.batchId, alreadyReturned + qtyBaseUnits);
        }

        if (lockedBatch.availableQtyBaseUnits < qtyBaseUnits) {
          throw new AppError(
            400,
            `Insufficient stock in batch ${lockedBatch.batchNumber} for return (available: ${lockedBatch.availableQtyBaseUnits})`,
          );
        }

        const updatedBatch = await inventoryRepository.updateBatch(
          fullBatch.id,
          pharmacyId,
          { availableQtyBaseUnits: { decrement: qtyBaseUnits } },
          tx,
        );

        const baseUnitPrice =
          (item.isPricePerSellingUnit ?? false)
            ? toBaseUnitPrice(item.unitPrice, medicine.conversionFactor)
            : item.unitPrice;

        const lineTotal = Number((qtyBaseUnits * baseUnitPrice).toFixed(2));
        totalAmount += lineTotal;

        returnItems.push({
          batchId: fullBatch.id,
          qtyBaseUnits,
          unitPrice: Number(baseUnitPrice.toFixed(2)),
          lineTotal,
        });

        await inventoryRepository.createMovement(
          {
            pharmacyId,
            medicineId: fullBatch.medicineId,
            batchId: fullBatch.id,
            movementType: MovementType.PURCHASE_RETURN,
            qtyChangeBaseUnits: -qtyBaseUnits,
            balanceAfterBaseUnits: updatedBatch.availableQtyBaseUnits,
            referenceType: 'PURCHASE_RETURN',
            referenceId: input.purchaseInvoiceId ?? fullBatch.id,
            reason: input.reason,
            createdById: actorId,
          },
          tx,
        );
      }

      const pr = await purchasesRepository.createPurchaseReturn(
        {
          pharmacyId,
          supplierId: input.supplierId,
          purchaseInvoiceId: input.purchaseInvoiceId,
          returnNumber: generateReturnNumber({
            type: 'PR',
            pharmacyId,
          }),
          reason: input.reason,
          totalAmount: Number(totalAmount.toFixed(2)),
          createdById: actorId,
          items: returnItems,
        },
        tx,
      );

      await suppliersRepository.adjustBalance(
        input.supplierId,
        pharmacyId,
        -Number(pr.totalAmount),
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'PurchaseReturn',
          entityId: pr.id,
          action: 'CREATE_PURCHASE_RETURN',
          performedById: actorId,
          newValues: { returnNumber: pr.returnNumber, totalAmount: pr.totalAmount },
          reason: input.reason,
        },
        tx,
      );

      return pr;
    });
  },
};
