import { prisma } from '../../db/prisma.js';
import {
  paginateArray,
  runPaginatedQuery,
  type PaginationParams,
} from '../../lib/pagination.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { suppliersRepository } from './suppliers.repository.js';
import type { SupplierInput, UpdateSupplierInput } from './suppliers.schema.js';

export interface SupplierStatementEntry {
  id: string;
  date: string;
  type: 'OPENING' | 'PURCHASE' | 'PURCHASE_RETURN' | 'PAYMENT';
  reference: string;
  debit: number;
  credit: number;
  runningBalance: number;
  notes?: string | null;
}

export const suppliersService = {
  listOptions(
    pharmacyId: string,
    options: { query?: string; minimal?: boolean; limit?: number } = {},
  ) {
    return suppliersRepository.findOptions(pharmacyId, options);
  },

  list(pharmacyId: string, query?: string, includeInactive?: boolean) {
    return suppliersRepository.search(pharmacyId, { query, includeInactive });
  },

  listPaginated(
    pharmacyId: string,
    options: { query?: string; includeInactive?: boolean },
    pagination: PaginationParams,
  ) {
    return runPaginatedQuery(
      () => suppliersRepository.countSearch(pharmacyId, options),
      (skip, take) => suppliersRepository.search(pharmacyId, { ...options, skip, take }),
      pagination,
    );
  },

  create(pharmacyId: string, actorId: string, input: SupplierInput) {
    return prisma.$transaction(async (tx) => {
      const created = await suppliersRepository.create(pharmacyId, input, tx);
      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'Supplier',
          entityId: created.id,
          action: 'CREATE_SUPPLIER',
          performedById: actorId,
          newValues: created,
        },
        tx,
      );
      return created;
    });
  },

  async update(
    pharmacyId: string,
    actorId: string,
    supplierId: string,
    input: UpdateSupplierInput,
  ) {
    const before = await suppliersRepository.findByIdInPharmacy(supplierId, pharmacyId);
    if (!before) throw new AppError(404, 'Supplier not found');

    const currentBalanceDelta =
      input.openingBalance !== undefined
        ? Number((input.openingBalance - Number(before.openingBalance)).toFixed(2))
        : 0;

    return prisma.$transaction(async (tx) => {
      const updated = await suppliersRepository.update(
        supplierId,
        pharmacyId,
        { ...input, currentBalanceDelta },
        tx,
      );
      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'Supplier',
          entityId: supplierId,
          action: 'UPDATE_SUPPLIER',
          performedById: actorId,
          oldValues: before,
          newValues: updated,
        },
        tx,
      );
      return updated;
    });
  },

  async getLedger(
    pharmacyId: string,
    supplierId: string,
    options?: { tab?: 'statement' | 'purchases' | 'payments'; pagination?: PaginationParams },
  ) {
    const supplier = await suppliersRepository.findLedgerHeader(supplierId, pharmacyId);
    if (!supplier) throw new AppError(404, 'Supplier not found');

    const { purchases, returns, payments } =
      await suppliersRepository.findLedgerTransactions(supplierId, pharmacyId);

    const supplierSummary = {
      id: supplier.id,
      name: supplier.name,
      phone: supplier.phone,
      gstin: supplier.gstin,
      dlNumber: supplier.dlNumber,
      city: supplier.city,
      state: supplier.state,
      country: supplier.country,
      creditPeriodDays: supplier.creditPeriodDays,
      paymentTerms: supplier.paymentTerms,
      bankName: supplier.bankName,
      bankAccountNumber: supplier.bankAccountNumber,
      bankIfscCode: supplier.bankIfscCode,
      upiId: supplier.upiId,
      isActive: supplier.isActive,
    };

    const purchaseRows = purchases.map((p) => ({
      id: p.id,
      supplierInvoiceNumber: p.supplierInvoiceNumber,
      invoiceDate: p.invoiceDate,
      totalAmount: p.totalAmount,
      paidAmount: p.paidAmount,
      paymentStatus: p.paymentStatus,
    }));

    // Build chronological running-balance supplier ledger statement
    const events: Array<{
      id: string;
      date: Date;
      type: 'PURCHASE' | 'PURCHASE_RETURN' | 'PAYMENT';
      reference: string;
      debit: number;
      credit: number;
      notes?: string | null;
    }> = [
      ...purchases.map((p) => ({
        id: p.id,
        date: p.invoiceDate,
        type: 'PURCHASE' as const,
        reference: p.supplierInvoiceNumber,
        debit: 0,
        credit: Number(p.totalAmount),
        notes: p.notes,
      })),
      ...returns.map((r) => ({
        id: r.id,
        date: r.returnDate,
        type: 'PURCHASE_RETURN' as const,
        reference: r.returnNumber,
        debit: Number(r.totalAmount),
        credit: 0,
        notes: r.reason,
      })),
      ...payments.map((pay) => ({
        id: pay.id,
        date: pay.paymentDate,
        type: 'PAYMENT' as const,
        reference: pay.referenceNumber || pay.mode,
        debit: Number(pay.amount),
        credit: 0,
        notes: pay.notes,
      })),
    ].sort((a, b) => a.date.getTime() - b.date.getTime());

    let running = Number(supplier.openingBalance);
    const statement: SupplierStatementEntry[] = [
      {
        id: `opening-${supplier.id}`,
        date: supplier.createdAt.toISOString(),
        type: 'OPENING',
        reference: 'Opening Balance',
        debit: 0,
        credit: running,
        runningBalance: running,
      },
    ];

    for (const ev of events) {
      running = Number((running + ev.credit - ev.debit).toFixed(2));
      statement.push({
        id: ev.id,
        date: ev.date.toISOString(),
        type: ev.type,
        reference: ev.reference,
        debit: ev.debit,
        credit: ev.credit,
        runningBalance: running,
        notes: ev.notes,
      });
    }

    const totalPurchases = Number(
      purchases.reduce((sum, p) => sum + Number(p.totalAmount), 0).toFixed(2),
    );
    const totalReturns = Number(
      returns.reduce((sum, r) => sum + Number(r.totalAmount), 0).toFixed(2),
    );
    const totalPayments = Number(
      payments.reduce((sum, p) => sum + Number(p.amount), 0).toFixed(2),
    );

    const tabCounts = {
      statement: statement.length,
      purchases: purchases.length,
      payments: payments.length,
    };

    if (options?.pagination) {
      const tab = options.tab ?? 'statement';
      const pagedStatement =
        tab === 'statement' ? paginateArray(statement, options.pagination) : null;
      const pagedPurchases =
        tab === 'purchases' ? paginateArray(purchaseRows, options.pagination) : null;
      const pagedPayments =
        tab === 'payments' ? paginateArray(payments, options.pagination) : null;
      const activePage = pagedStatement ?? pagedPurchases ?? pagedPayments!;

      return {
        supplier: supplierSummary,
        summary: {
          openingBalance: Number(supplier.openingBalance),
          totalPurchases,
          totalReturns,
          totalPayments,
          outstandingBalance: Number(supplier.currentBalance),
        },
        tabCounts,
        statement: pagedStatement ? pagedStatement.items : [],
        purchases: pagedPurchases ? pagedPurchases.items : [],
        payments: pagedPayments ? pagedPayments.items : [],
        pagination: {
          total: activePage.total,
          page: activePage.page,
          pageSize: activePage.pageSize,
          totalPages: activePage.totalPages,
        },
      };
    }

    return {
      supplier: supplierSummary,
      summary: {
        openingBalance: Number(supplier.openingBalance),
        totalPurchases,
        totalReturns,
        totalPayments,
        outstandingBalance: Number(supplier.currentBalance),
      },
      tabCounts,
      statement,
      purchases: purchaseRows,
      payments,
    };
  },
};
