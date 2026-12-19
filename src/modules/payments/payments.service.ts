import {
  InvoiceStatus,
  PaymentDirection,
  PaymentStatus,
} from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';
import { runPaginatedQuery, type PaginationParams } from '../../lib/pagination.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { customersRepository } from '../parties/customers.repository.js';
import { suppliersRepository } from '../parties/suppliers.repository.js';
import { purchasesRepository } from '../purchases/purchases.repository.js';
import { salesRepository } from '../sales/sales.repository.js';
import { paymentsRepository } from './payments.repository.js';
import type {
  AllocatePaymentInput,
  PaymentInput,
  UpdatePaymentInput,
} from './payments.schema.js';

async function applySaleAllocations(
  tx: DbClient,
  pharmacyId: string,
  customerId: string,
  allocations: Array<{ invoiceId: string; amount: number }>,
) {
  for (const alloc of allocations) {
    const inv = await salesRepository.findByIdForCustomer(
      alloc.invoiceId,
      pharmacyId,
      customerId,
      tx,
    );
    if (!inv) throw new AppError(404, `Sale invoice ${alloc.invoiceId} not found`);
    if (inv.status === InvoiceStatus.CANCELLED) {
      throw new AppError(400, `Cannot allocate payment to cancelled invoice ${inv.invoiceNumber}`);
    }
    if (alloc.amount > Number(inv.balanceDue)) {
      throw new AppError(
        400,
        `Allocation exceeds balance due on ${inv.invoiceNumber}`,
      );
    }
    const nextPaid = Number(inv.paidAmount) + alloc.amount;
    const nextDue = Number(inv.balanceDue) - alloc.amount;
    await salesRepository.updateInvoicePayment(
      inv.id,
      pharmacyId,
      Number(nextPaid.toFixed(2)),
      Number(nextDue.toFixed(2)),
      nextDue === 0 ? PaymentStatus.PAID : PaymentStatus.PARTIAL,
      tx,
    );
  }
}

async function applyPurchaseAllocations(
  tx: DbClient,
  pharmacyId: string,
  supplierId: string,
  allocations: Array<{ invoiceId: string; amount: number }>,
) {
  for (const alloc of allocations) {
    const inv = await purchasesRepository.findByIdForSupplier(
      alloc.invoiceId,
      pharmacyId,
      supplierId,
      tx,
    );
    if (!inv) {
      throw new AppError(404, `Purchase invoice ${alloc.invoiceId} not found`);
    }
    const remainingBefore = Number(
      (Number(inv.totalAmount) - Number(inv.paidAmount)).toFixed(2),
    );
    if (alloc.amount > remainingBefore) {
      throw new AppError(
        400,
        `Allocation exceeds remaining balance on ${inv.supplierInvoiceNumber}`,
      );
    }
    const nextPaid = Number(inv.paidAmount) + alloc.amount;
    const remaining = Number(inv.totalAmount) - nextPaid;
    await purchasesRepository.updateInvoicePayment(
      inv.id,
      pharmacyId,
      Number(nextPaid.toFixed(2)),
      remaining <= 0 ? PaymentStatus.PAID : PaymentStatus.PARTIAL,
      tx,
    );
  }
}

export const paymentsService = {
  list(
    pharmacyId: string,
    options: {
      direction?: PaymentDirection;
      unallocatedOnly?: boolean;
      query?: string;
    } = {},
  ) {
    return paymentsRepository.findAll(pharmacyId, options);
  },

  listPaginated(
    pharmacyId: string,
    options: {
      direction?: PaymentDirection;
      unallocatedOnly?: boolean;
      query?: string;
    },
    pagination: PaginationParams,
  ) {
    return runPaginatedQuery(
      () => paymentsRepository.countAll(pharmacyId, options),
      (skip, take) => paymentsRepository.findAll(pharmacyId, { ...options, skip, take }),
      pagination,
    );
  },

  async listOpenInvoices(
    pharmacyId: string,
    direction: PaymentDirection,
    partyId: string,
  ) {
    if (direction === PaymentDirection.CUSTOMER_RECEIPT) {
      const invoices = await paymentsRepository.findOpenSaleInvoices(
        pharmacyId,
        partyId,
      );
      return invoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        totalAmount: Number(inv.totalAmount),
        paidAmount: Number(inv.paidAmount),
        balanceDue: Number(inv.balanceDue),
        paymentStatus: inv.paymentStatus,
      }));
    }

    const invoices = await paymentsRepository.findOpenPurchaseInvoices(
      pharmacyId,
      partyId,
    );
    return invoices.map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.supplierInvoiceNumber,
      invoiceDate: inv.invoiceDate,
      totalAmount: Number(inv.totalAmount),
      paidAmount: Number(inv.paidAmount),
      balanceDue: Number(
        Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount)).toFixed(2),
      ),
      paymentStatus: inv.paymentStatus,
    }));
  },

  async create(pharmacyId: string, actorId: string, input: PaymentInput) {
    const allocatedTotal = Number(
      input.allocations.reduce((sum, a) => sum + a.amount, 0).toFixed(2),
    );
    if (allocatedTotal > input.amount) {
      throw new AppError(400, 'Total allocated amount cannot exceed payment amount');
    }

    return prisma.$transaction(async (tx) => {
      const unallocatedAmount = Number((input.amount - allocatedTotal).toFixed(2));

      if (input.direction === PaymentDirection.CUSTOMER_RECEIPT) {
        const customer = await customersRepository.findByIdInPharmacy(
          input.partyId,
          pharmacyId,
          tx,
        );
        if (!customer) throw new AppError(404, 'Customer not found');

        await applySaleAllocations(tx, pharmacyId, customer.id, input.allocations);
        await customersRepository.adjustBalance(customer.id, pharmacyId, -input.amount, tx);

        const created = await paymentsRepository.createPayment(
          {
            pharmacyId,
            direction: PaymentDirection.CUSTOMER_RECEIPT,
            customerId: customer.id,
            mode: input.mode,
            amount: input.amount,
            allocatedAmount: allocatedTotal,
            unallocatedAmount,
            referenceNumber: input.referenceNumber,
            notes: input.notes,
            createdById: actorId,
            allocations: input.allocations.map((a) => ({
              saleInvoiceId: a.invoiceId,
              allocatedAmount: a.amount,
            })),
          },
          tx,
        );

        await auditRepository.create(
          {
            pharmacyId,
            entityType: 'Payment',
            entityId: created.id,
            action: 'CUSTOMER_RECEIPT',
            performedById: actorId,
            newValues: {
              amount: input.amount,
              mode: input.mode,
              referenceNumber: input.referenceNumber,
              allocatedTotal,
              unallocatedAmount,
            },
          },
          tx,
        );

        return created;
      }

      const supplier = await suppliersRepository.findByIdInPharmacy(
        input.partyId,
        pharmacyId,
        tx,
      );
      if (!supplier) throw new AppError(404, 'Supplier not found');

      await applyPurchaseAllocations(tx, pharmacyId, supplier.id, input.allocations);
      await suppliersRepository.adjustBalance(supplier.id, pharmacyId, -input.amount, tx);

      const created = await paymentsRepository.createPayment(
        {
          pharmacyId,
          direction: PaymentDirection.SUPPLIER_PAYMENT,
          supplierId: supplier.id,
          mode: input.mode,
          amount: input.amount,
          allocatedAmount: allocatedTotal,
          unallocatedAmount,
          referenceNumber: input.referenceNumber,
          notes: input.notes,
          createdById: actorId,
          allocations: input.allocations.map((a) => ({
            purchaseInvoiceId: a.invoiceId,
            allocatedAmount: a.amount,
          })),
        },
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'Payment',
          entityId: created.id,
          action: 'SUPPLIER_PAYMENT',
          performedById: actorId,
          newValues: {
            amount: input.amount,
            mode: input.mode,
            referenceNumber: input.referenceNumber,
            allocatedTotal,
            unallocatedAmount,
          },
        },
        tx,
      );

      return created;
    });
  },

  // PRD 5.10: Allocate remaining unallocated amount across one or more invoices
  async allocate(
    pharmacyId: string,
    actorId: string,
    paymentId: string,
    input: AllocatePaymentInput,
  ) {
    const newAllocTotal = Number(
      input.allocations.reduce((sum, a) => sum + a.amount, 0).toFixed(2),
    );

    return prisma.$transaction(async (tx) => {
      const payment = await paymentsRepository.findByIdInPharmacy(
        paymentId,
        pharmacyId,
        tx,
      );
      if (!payment) throw new AppError(404, 'Payment not found');

      const available = Number(payment.unallocatedAmount);
      if (newAllocTotal > available) {
        throw new AppError(
          400,
          `Allocation (₹${newAllocTotal}) exceeds remaining unallocated amount (₹${available})`,
        );
      }

      if (payment.direction === PaymentDirection.CUSTOMER_RECEIPT) {
        if (!payment.customerId) throw new AppError(400, 'Missing customer on payment');
        await applySaleAllocations(tx, pharmacyId, payment.customerId, input.allocations);
      } else {
        if (!payment.supplierId) throw new AppError(400, 'Missing supplier on payment');
        await applyPurchaseAllocations(
          tx,
          pharmacyId,
          payment.supplierId,
          input.allocations,
        );
      }

      const nextAllocated = Number(
        (Number(payment.allocatedAmount) + newAllocTotal).toFixed(2),
      );
      const nextUnallocated = Number(
        (Number(payment.amount) - nextAllocated).toFixed(2),
      );

      const updated = await paymentsRepository.addAllocations(
        payment.id,
        pharmacyId,
        nextAllocated,
        nextUnallocated,
        input.allocations.map((a) =>
          payment.direction === PaymentDirection.CUSTOMER_RECEIPT
            ? { saleInvoiceId: a.invoiceId, allocatedAmount: a.amount }
            : { purchaseInvoiceId: a.invoiceId, allocatedAmount: a.amount },
        ),
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'Payment',
          entityId: payment.id,
          action: 'ALLOCATE_PAYMENT',
          performedById: actorId,
          oldValues: {
            allocatedAmount: payment.allocatedAmount,
            unallocatedAmount: payment.unallocatedAmount,
          },
          newValues: {
            allocatedAmount: nextAllocated,
            unallocatedAmount: nextUnallocated,
            allocationsAdded: input.allocations,
          },
        },
        tx,
      );

      return updated;
    });
  },

  async update(
    pharmacyId: string,
    actorId: string,
    paymentId: string,
    input: UpdatePaymentInput,
  ) {
    return prisma.$transaction(async (tx) => {
      const before = await paymentsRepository.findByIdInPharmacy(
        paymentId,
        pharmacyId,
        tx,
      );
      if (!before) throw new AppError(404, 'Payment not found');

      const updated = await paymentsRepository.updateMetadata(
        paymentId,
        pharmacyId,
        {
          mode: input.mode,
          referenceNumber: input.referenceNumber,
          notes: input.notes,
        },
        tx,
      );

      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'Payment',
          entityId: paymentId,
          action: 'UPDATE_PAYMENT',
          performedById: actorId,
          oldValues: {
            mode: before.mode,
            referenceNumber: before.referenceNumber,
            notes: before.notes,
          },
          newValues: {
            mode: updated.mode,
            referenceNumber: updated.referenceNumber,
            notes: updated.notes,
          },
          reason: input.reason,
        },
        tx,
      );

      return updated;
    });
  },
};
