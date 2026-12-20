import { InvoiceStatus, PaymentMode } from '@prisma/client';
import { prisma } from '../../db/prisma.js';
import {
  encryptAadhaar,
  hashAadhaarForTenant,
  maskAadhaarLast4,
  normalizeAadhaar,
} from '../../lib/crypto.js';
import {
  paginateArray,
  runPaginatedQuery,
  type PaginationParams,
} from '../../lib/pagination.js';
import { AppError } from '../../middleware/errorHandler.js';
import { auditRepository } from '../audit/audit.repository.js';
import { customersRepository } from './customers.repository.js';
import type { CustomerInput, UpdateCustomerInput } from './customers.schema.js';

export interface CustomerStatementEntry {
  id: string;
  date: string;
  type: 'OPENING' | 'SALE' | 'SALE_CANCELLATION' | 'SALES_RETURN' | 'RECEIPT';
  reference: string;
  debit: number;
  credit: number;
  runningBalance: number;
  notes?: string | null;
}

type SafeCustomerRow = Awaited<ReturnType<typeof customersRepository.findByIdInPharmacy>> & {};

function toPublicCustomer<T extends { aadhaarLast4: string | null }>(row: T) {
  return {
    ...row,
    hasAadhaar: Boolean(row.aadhaarLast4),
    aadhaarMasked: maskAadhaarLast4(row.aadhaarLast4),
  };
}

function toAuditCustomer(row: NonNullable<SafeCustomerRow>) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    address: row.address,
    defaultDiscountPct: row.defaultDiscountPct,
    isCreditAllowed: row.isCreditAllowed,
    creditLimit: row.creditLimit,
    openingBalance: row.openingBalance,
    currentBalance: row.currentBalance,
    isDefaultCash: row.isDefaultCash,
    isActive: row.isActive,
    aadhaarMasked: maskAadhaarLast4(row.aadhaarLast4),
  };
}

export const customersService = {
  listForPos(pharmacyId: string, query?: string, limit = 10) {
    return customersRepository.searchForPos(pharmacyId, { query, limit });
  },

  async list(pharmacyId: string, query?: string, includeInactive?: boolean) {
    const rows = await customersRepository.search(pharmacyId, { query, includeInactive });
    return rows.map(toPublicCustomer);
  },

  async listPaginated(
    pharmacyId: string,
    options: { query?: string; includeInactive?: boolean },
    pagination: PaginationParams,
  ) {
    const res = await runPaginatedQuery(
      () => customersRepository.countSearch(pharmacyId, options),
      (skip, take) => customersRepository.search(pharmacyId, { ...options, skip, take }),
      pagination,
    );
    return {
      ...res,
      items: res.items.map(toPublicCustomer),
    };
  },

  async create(pharmacyId: string, actorId: string, input: CustomerInput) {
    const { aadhaarNumber, ...fields } = input;
    const aadhaarFields = aadhaarNumber
      ? (() => {
          const digits = normalizeAadhaar(aadhaarNumber);
          return {
            aadhaarEncrypted: encryptAadhaar(digits),
            aadhaarLast4: digits.slice(-4),
            aadhaarHash: hashAadhaarForTenant(pharmacyId, digits),
          };
        })()
      : {};

    return prisma.$transaction(async (tx) => {
      const created = await customersRepository.create(
        {
          ...fields,
          ...aadhaarFields,
          currentBalance: input.openingBalance,
          pharmacyId,
        },
        tx,
      );
      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'Customer',
          entityId: created.id,
          action: 'CREATE_CUSTOMER',
          performedById: actorId,
          newValues: toAuditCustomer(created),
        },
        tx,
      );
      return toPublicCustomer(created);
    });
  },

  async update(
    pharmacyId: string,
    actorId: string,
    customerId: string,
    input: UpdateCustomerInput,
  ) {
    const before = await customersRepository.findByIdInPharmacy(customerId, pharmacyId);
    if (!before) throw new AppError(404, 'Customer not found');

    if (before.isDefaultCash) {
      if (input.isCreditAllowed === true) {
        throw new AppError(
          400,
          'Default cash account cannot be converted into a credit account',
        );
      }
      if (input.isActive === false) {
        throw new AppError(400, 'Default cash account cannot be deactivated');
      }
    }

    const effectiveCredit = input.isCreditAllowed ?? before.isCreditAllowed;
    const effectivePhone =
      input.phone !== undefined ? input.phone : before.phone;
    if (effectiveCredit && (!effectivePhone || effectivePhone.trim().length < 8)) {
      throw new AppError(
        400,
        'Credit-eligible customers must have an identifiable mobile number (min 8 digits)',
      );
    }

    const currentBalanceDelta =
      input.openingBalance !== undefined
        ? Number((input.openingBalance - Number(before.openingBalance)).toFixed(2))
        : 0;

    const { aadhaarNumber, ...fields } = input;
    let aadhaarPatch: {
      aadhaarEncrypted?: string | null;
      aadhaarLast4?: string | null;
      aadhaarHash?: string | null;
    } = {};

    if (aadhaarNumber === null) {
      aadhaarPatch = {
        aadhaarEncrypted: null,
        aadhaarLast4: null,
        aadhaarHash: null,
      };
    } else if (typeof aadhaarNumber === 'string') {
      const digits = normalizeAadhaar(aadhaarNumber);
      aadhaarPatch = {
        aadhaarEncrypted: encryptAadhaar(digits),
        aadhaarLast4: digits.slice(-4),
        aadhaarHash: hashAadhaarForTenant(pharmacyId, digits),
      };
    }

    return prisma.$transaction(async (tx) => {
      const updated = await customersRepository.update(
        customerId,
        pharmacyId,
        { ...fields, ...aadhaarPatch, currentBalanceDelta },
        tx,
      );
      await auditRepository.create(
        {
          pharmacyId,
          entityType: 'Customer',
          entityId: customerId,
          action: 'UPDATE_CUSTOMER',
          performedById: actorId,
          oldValues: toAuditCustomer(before),
          newValues: toAuditCustomer(updated),
        },
        tx,
      );
      return toPublicCustomer(updated);
    });
  },

  async getLedger(
    pharmacyId: string,
    customerId: string,
    options?: { tab?: 'statement' | 'sales' | 'receipts'; pagination?: PaginationParams },
  ) {
    const customer = await customersRepository.findByIdInPharmacy(customerId, pharmacyId);
    if (!customer) throw new AppError(404, 'Customer not found');

    const { sales, returns, receipts } =
      await customersRepository.findLedgerTransactions(customerId, pharmacyId);

    const events: Array<{
      id: string;
      date: Date;
      type: 'SALE' | 'SALE_CANCELLATION' | 'SALES_RETURN' | 'RECEIPT';
      reference: string;
      debit: number;
      credit: number;
      notes?: string | null;
    }> = [];

    for (const s of sales) {
      events.push({
        id: s.id,
        date: s.invoiceDate,
        type: 'SALE',
        reference: s.invoiceNumber,
        debit: Number(s.totalAmount),
        credit: 0,
        notes: s.status === InvoiceStatus.CANCELLED ? 'Cancelled later' : null,
      });
      if (s.status === InvoiceStatus.CANCELLED && s.cancelledAt) {
        events.push({
          id: `cancel-${s.id}`,
          date: s.cancelledAt,
          type: 'SALE_CANCELLATION',
          reference: s.invoiceNumber,
          debit: 0,
          credit: Number(s.totalAmount),
          notes: s.cancellationReason,
        });
      }
    }

    for (const pay of receipts) {
      events.push({
        id: pay.id,
        date: pay.paymentDate,
        type: 'RECEIPT',
        reference: pay.referenceNumber || pay.mode,
        debit: 0,
        credit: Number(pay.amount),
        notes: pay.notes,
      });
    }

    for (const r of returns) {
      const creditApplied =
        r.refundMode === PaymentMode.CREDIT_NOTE ? Number(r.totalAmount) : 0;
      events.push({
        id: r.id,
        date: r.returnDate,
        type: 'SALES_RETURN',
        reference: r.returnNumber,
        debit: 0,
        credit: creditApplied,
        notes:
          r.refundMode === PaymentMode.CREDIT_NOTE
            ? r.reason
            : `${r.reason} (${r.refundMode} refund: ₹${Number(r.totalAmount).toFixed(2)})`,
      });
    }

    events.sort((a, b) => a.date.getTime() - b.date.getTime());

    let running = Number(customer.openingBalance);
    const statement: CustomerStatementEntry[] = [
      {
        id: `opening-${customer.id}`,
        date: customer.createdAt.toISOString(),
        type: 'OPENING',
        reference: 'Opening Balance',
        debit: running,
        credit: 0,
        runningBalance: running,
      },
    ];

    for (const ev of events) {
      running = Number((running + ev.debit - ev.credit).toFixed(2));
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

    const totalSales = Number(
      sales
        .filter((s) => s.status === InvoiceStatus.FINALIZED)
        .reduce((sum, s) => sum + Number(s.totalAmount), 0)
        .toFixed(2),
    );
    const totalReturns = Number(
      returns.reduce((sum, r) => sum + Number(r.totalAmount), 0).toFixed(2),
    );
    const totalReceipts = Number(
      receipts.reduce((sum, p) => sum + Number(p.amount), 0).toFixed(2),
    );

    const tabCounts = {
      statement: statement.length,
      sales: sales.length,
      receipts: receipts.length,
    };

    if (options?.pagination) {
      const tab = options.tab ?? 'statement';
      const pagedStatement =
        tab === 'statement' ? paginateArray(statement, options.pagination) : null;
      const pagedSales =
        tab === 'sales' ? paginateArray(sales, options.pagination) : null;
      const pagedReceipts =
        tab === 'receipts' ? paginateArray(receipts, options.pagination) : null;
      const activePage = pagedStatement ?? pagedSales ?? pagedReceipts!;

      return {
        customer: toPublicCustomer(customer),
        summary: {
          openingBalance: Number(customer.openingBalance),
          totalSales,
          totalReturns,
          totalReceipts,
          outstandingBalance: Number(customer.currentBalance),
        },
        tabCounts,
        statement: pagedStatement ? pagedStatement.items : [],
        sales: pagedSales ? pagedSales.items : [],
        returns,
        receipts: pagedReceipts ? pagedReceipts.items : [],
        pagination: {
          total: activePage.total,
          page: activePage.page,
          pageSize: activePage.pageSize,
          totalPages: activePage.totalPages,
        },
      };
    }

    return {
      customer: toPublicCustomer(customer),
      summary: {
        openingBalance: Number(customer.openingBalance),
        totalSales,
        totalReturns,
        totalReceipts,
        outstandingBalance: Number(customer.currentBalance),
      },
      tabCounts,
      statement,
      sales,
      returns,
      receipts,
    };
  },
};
