import { InvoiceStatus, PaymentDirection, PaymentMode } from '@prisma/client';
import {
  paginateArray,
  runPaginatedQuery,
  type PaginationParams,
} from '../../lib/pagination.js';
import { inventoryService } from '../inventory/inventory.service.js';
import { reportsRepository } from './reports.repository.js';

function parseRange(fromRaw?: string, toRaw?: string) {
  const from = fromRaw ? new Date(`${fromRaw.slice(0, 10)}T00:00:00.000Z`) : new Date(0);
  const to = toRaw
    ? new Date(`${toRaw.slice(0, 10)}T23:59:59.999Z`)
    : new Date();
  return { from, to };
}

export const reportsService = {
  async sales(
    pharmacyId: string,
    options: {
      from?: string;
      to?: string;
      customerId?: string;
      medicineId?: string;
      mode?: 'daily' | 'datewise';
      pagination?: PaginationParams;
    } = {},
  ) {
    const { from, to } = parseRange(options.from, options.to);
    const invoices = await reportsRepository.findSalesReport(pharmacyId, {
      from,
      to,
      customerId: options.customerId,
      medicineId: options.medicineId,
    });

    const byDate = new Map<
      string,
      {
        date: string;
        invoiceCount: number;
        subtotal: number;
        gstAmount: number;
        totalAmount: number;
        paidAmount: number;
        balanceDue: number;
      }
    >();

    for (const inv of invoices) {
      if (inv.status === InvoiceStatus.CANCELLED) continue;
      const dateKey = inv.invoiceDate.toISOString().slice(0, 10);
      const curr = byDate.get(dateKey) ?? {
        date: dateKey,
        invoiceCount: 0,
        subtotal: 0,
        gstAmount: 0,
        totalAmount: 0,
        paidAmount: 0,
        balanceDue: 0,
      };
      curr.invoiceCount += 1;
      curr.subtotal = Number((curr.subtotal + Number(inv.subtotal)).toFixed(2));
      curr.gstAmount = Number((curr.gstAmount + Number(inv.gstAmount)).toFixed(2));
      curr.totalAmount = Number((curr.totalAmount + Number(inv.totalAmount)).toFixed(2));
      curr.paidAmount = Number((curr.paidAmount + Number(inv.paidAmount)).toFixed(2));
      curr.balanceDue = Number((curr.balanceDue + Number(inv.balanceDue)).toFixed(2));
      byDate.set(dateKey, curr);
    }

    const dateSummary = Array.from(byDate.values()).sort((a, b) =>
      b.date.localeCompare(a.date),
    );

    if (options.pagination) {
      if (options.mode === 'datewise') {
        const paged = paginateArray(dateSummary, options.pagination);
        return {
          invoices: [],
          dateSummary: paged.items,
          pagination: {
            total: paged.total,
            page: paged.page,
            pageSize: paged.pageSize,
            totalPages: paged.totalPages,
          },
        };
      }
      const paged = paginateArray(invoices, options.pagination);
      return {
        invoices: paged.items,
        dateSummary: [],
        pagination: {
          total: paged.total,
          page: paged.page,
          pageSize: paged.pageSize,
          totalPages: paged.totalPages,
        },
      };
    }

    return { invoices, dateSummary };
  },

  purchases(
    pharmacyId: string,
    options: {
      from?: string;
      to?: string;
      supplierId?: string;
      medicineId?: string;
      pagination?: PaginationParams;
    } = {},
  ) {
    const { from, to } = parseRange(options.from, options.to);
    const repoOpts = {
      from,
      to,
      supplierId: options.supplierId,
      medicineId: options.medicineId,
    };
    if (options.pagination) {
      return runPaginatedQuery(
        () => reportsRepository.countPurchasesReport(pharmacyId, repoOpts),
        (skip, take) =>
          reportsRepository.findPurchasesReport(pharmacyId, {
            ...repoOpts,
            skip,
            take,
          }),
        options.pagination,
      );
    }
    return reportsRepository.findPurchasesReport(pharmacyId, repoOpts);
  },

  async currentStock(
    pharmacyId: string,
    medicineId?: string,
    pagination?: PaginationParams,
  ) {
    const rows = await inventoryService.listMedicineWiseStock(pharmacyId);
    const filtered = medicineId ? rows.filter((r) => r.id === medicineId) : rows;
    return pagination ? paginateArray(filtered, pagination) : filtered;
  },

  async batches(
    pharmacyId: string,
    filter: 'all' | 'near-expiry' | 'expired' = 'all',
    medicineId?: string,
    pagination?: PaginationParams,
  ) {
    const rows = await inventoryService.listBatches(pharmacyId, filter);
    const filtered = medicineId ? rows.filter((b) => b.medicineId === medicineId) : rows;
    return pagination ? paginateArray(filtered, pagination) : filtered;
  },

  movements(
    pharmacyId: string,
    options: {
      from?: string;
      to?: string;
      medicineId?: string;
      pagination?: PaginationParams;
    } = {},
  ) {
    const { from, to } = parseRange(options.from, options.to);
    const repoOpts = { from, to, medicineId: options.medicineId };
    if (options.pagination) {
      return runPaginatedQuery(
        () => reportsRepository.countMovementsReport(pharmacyId, repoOpts),
        (skip, take) =>
          reportsRepository.findMovementsReport(pharmacyId, {
            ...repoOpts,
            skip,
            take,
          }),
        options.pagination,
      );
    }
    return reportsRepository.findMovementsReport(pharmacyId, repoOpts);
  },

  async outstanding(
    pharmacyId: string,
    options: {
      customerId?: string;
      supplierId?: string;
      partyType?: 'customer' | 'supplier';
      pagination?: PaginationParams;
    } = {},
  ) {
    const result = await reportsRepository.findOutstandingBalances(pharmacyId, options);
    if (options.pagination) {
      if (options.partyType === 'supplier') {
        const paged = paginateArray(result.suppliers, options.pagination);
        return {
          customers: [],
          suppliers: paged.items,
          pagination: {
            total: paged.total,
            page: paged.page,
            pageSize: paged.pageSize,
            totalPages: paged.totalPages,
          },
        };
      }
      const paged = paginateArray(result.customers, options.pagination);
      return {
        customers: paged.items,
        suppliers: [],
        pagination: {
          total: paged.total,
          page: paged.page,
          pageSize: paged.pageSize,
          totalPages: paged.totalPages,
        },
      };
    }
    return result;
  },

  async cashSummary(
    pharmacyId: string,
    fromRaw?: string,
    toRaw?: string,
    pagination?: PaginationParams,
  ) {
    const today = new Date().toISOString().slice(0, 10);
    const { from, to } = parseRange(fromRaw ?? today, toRaw ?? today);
    const { payments, salesAgg, cashRefunds, registers } =
      await reportsRepository.findCashAndPaymentsReport(pharmacyId, from, to);

    let cashReceived = 0;
    let upiReceived = 0;
    let cardReceived = 0;
    let bankReceived = 0;
    let supplierCashPaid = 0;
    let supplierDigitalPaid = 0;

    for (const p of payments) {
      const amt = Number(p.amount);
      if (p.direction === PaymentDirection.CUSTOMER_RECEIPT) {
        if (p.mode === PaymentMode.CASH) cashReceived += amt;
        if (p.mode === PaymentMode.UPI) upiReceived += amt;
        if (p.mode === PaymentMode.CARD) cardReceived += amt;
        if (p.mode === PaymentMode.BANK) bankReceived += amt;
      } else if (p.direction === PaymentDirection.SUPPLIER_PAYMENT) {
        if (p.mode === PaymentMode.CASH) supplierCashPaid += amt;
        else supplierDigitalPaid += amt;
      }
    }

    const pagedPayments = pagination ? paginateArray(payments, pagination) : null;

    return {
      from: from.toISOString().slice(0, 10),
      to: to.toISOString().slice(0, 10),
      totals: {
        salesTotal: Number(salesAgg._sum.totalAmount ?? 0),
        salesCount: salesAgg._count,
        creditDue: Number(salesAgg._sum.balanceDue ?? 0),
        cashReceived: Number(cashReceived.toFixed(2)),
        upiReceived: Number(upiReceived.toFixed(2)),
        cardReceived: Number(cardReceived.toFixed(2)),
        bankReceived: Number(bankReceived.toFixed(2)),
        refundsTotal: Number(cashRefunds._sum.totalAmount ?? 0),
        supplierCashPaid: Number(supplierCashPaid.toFixed(2)),
        supplierDigitalPaid: Number(supplierDigitalPaid.toFixed(2)),
      },
      payments: pagedPayments ? pagedPayments.items : payments,
      registers,
      ...(pagedPayments
        ? {
            pagination: {
              total: pagedPayments.total,
              page: pagedPayments.page,
              pageSize: pagedPayments.pageSize,
              totalPages: pagedPayments.totalPages,
            },
          }
        : {}),
    };
  },
};
