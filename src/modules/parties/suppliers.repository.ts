import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../db/prisma.js';
import type { SupplierInput, UpdateSupplierInput } from './suppliers.schema.js';

export const supplierMinimalSelect = {
  id: true,
  name: true,
} satisfies Prisma.SupplierSelect;

export const supplierOptionSelect = {
  id: true,
  name: true,
  contactPerson: true,
  phone: true,
  gstin: true,
  currentBalance: true,
} satisfies Prisma.SupplierSelect;

export const supplierListSelect = {
  id: true,
  name: true,
  contactPerson: true,
  phone: true,
  email: true,
  gstin: true,
  dlNumber: true,
  address: true,
  city: true,
  state: true,
  country: true,
  creditPeriodDays: true,
  paymentTerms: true,
  bankName: true,
  bankAccountNumber: true,
  bankIfscCode: true,
  upiId: true,
  openingBalance: true,
  currentBalance: true,
  isActive: true,
} satisfies Prisma.SupplierSelect;

const supplierLedgerHeaderSelect = {
  id: true,
  name: true,
  phone: true,
  gstin: true,
  dlNumber: true,
  city: true,
  state: true,
  country: true,
  creditPeriodDays: true,
  paymentTerms: true,
  bankName: true,
  bankAccountNumber: true,
  bankIfscCode: true,
  upiId: true,
  isActive: true,
  openingBalance: true,
  currentBalance: true,
  createdAt: true,
} satisfies Prisma.SupplierSelect;

const supplierLedgerPurchaseSelect = {
  id: true,
  supplierInvoiceNumber: true,
  invoiceDate: true,
  totalAmount: true,
  paidAmount: true,
  paymentStatus: true,
  notes: true,
} satisfies Prisma.PurchaseInvoiceSelect;

const supplierLedgerReturnSelect = {
  id: true,
  returnNumber: true,
  returnDate: true,
  reason: true,
  totalAmount: true,
} satisfies Prisma.PurchaseReturnSelect;

const supplierLedgerPaymentSelect = {
  id: true,
  paymentDate: true,
  mode: true,
  amount: true,
  referenceNumber: true,
  notes: true,
} satisfies Prisma.PaymentSelect;

function buildSupplierWhere(
  pharmacyId: string,
  options: { query?: string; includeInactive?: boolean },
): Prisma.SupplierWhereInput {
  const q = options.query?.trim() ?? '';
  return {
    pharmacyId,
    ...(options.includeInactive ? {} : { isActive: true }),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { contactPerson: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q } },
            { gstin: { contains: q, mode: 'insensitive' } },
            { dlNumber: { contains: q, mode: 'insensitive' } },
            { city: { contains: q, mode: 'insensitive' } },
            { state: { contains: q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}

export const suppliersRepository = {
  search(
    pharmacyId: string,
    options: { query?: string; includeInactive?: boolean; skip?: number; take?: number },
    db: DbClient = prisma,
  ) {
    return db.supplier.findMany({
      where: buildSupplierWhere(pharmacyId, options),
      select: supplierListSelect,
      orderBy: { name: 'asc' },
      ...(options.skip !== undefined ? { skip: options.skip } : {}),
      ...(options.take !== undefined ? { take: options.take } : {}),
    });
  },

  findOptions(
    pharmacyId: string,
    options: { query?: string; minimal?: boolean; limit?: number } = {},
    db: DbClient = prisma,
  ) {
    const where = buildSupplierWhere(pharmacyId, {
      query: options.query,
      includeInactive: false,
    });
    const take = options.limit ? Math.max(1, Math.min(options.limit, 100)) : undefined;
    if (options.minimal) {
      return db.supplier.findMany({
        where,
        select: supplierMinimalSelect,
        orderBy: { name: 'asc' },
        ...(take ? { take } : {}),
      });
    }
    return db.supplier.findMany({
      where,
      select: supplierOptionSelect,
      orderBy: { name: 'asc' },
      ...(take ? { take } : {}),
    });
  },

  countSearch(
    pharmacyId: string,
    options: { query?: string; includeInactive?: boolean },
    db: DbClient = prisma,
  ) {
    return db.supplier.count({ where: buildSupplierWhere(pharmacyId, options) });
  },

  findByIdInPharmacy(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.supplier.findFirst({ where: { id, pharmacyId } });
  },

  findLedgerHeader(id: string, pharmacyId: string, db: DbClient = prisma) {
    return db.supplier.findFirst({
      where: { id, pharmacyId },
      select: supplierLedgerHeaderSelect,
    });
  },

  create(pharmacyId: string, data: SupplierInput, db: DbClient = prisma) {
    return db.supplier.create({
      data: {
        ...data,
        currentBalance: data.openingBalance,
        pharmacyId,
      },
    });
  },

  update(
    id: string,
    pharmacyId: string,
    data: UpdateSupplierInput & { currentBalanceDelta?: number },
    db: DbClient = prisma,
  ) {
    const { currentBalanceDelta, ...fields } = data;
    return db.supplier.update({
      where: { id, pharmacyId },
      data: {
        ...fields,
        ...(currentBalanceDelta && currentBalanceDelta !== 0
          ? { currentBalance: { increment: currentBalanceDelta } }
          : {}),
      },
    });
  },

  adjustBalance(id: string, pharmacyId: string, delta: number, db: DbClient = prisma) {
    return db.supplier.update({
      where: { id, pharmacyId },
      data: { currentBalance: { increment: delta } },
    });
  },

  async findLedgerTransactions(
    supplierId: string,
    pharmacyId: string,
    db: DbClient = prisma,
  ) {
    const [purchases, returns, payments] = await Promise.all([
      db.purchaseInvoice.findMany({
        where: { supplierId, pharmacyId },
        select: supplierLedgerPurchaseSelect,
        orderBy: { invoiceDate: 'desc' },
      }),
      db.purchaseReturn.findMany({
        where: { supplierId, pharmacyId },
        select: supplierLedgerReturnSelect,
        orderBy: { returnDate: 'desc' },
      }),
      db.payment.findMany({
        where: { supplierId, pharmacyId, direction: 'SUPPLIER_PAYMENT' },
        select: supplierLedgerPaymentSelect,
        orderBy: { paymentDate: 'desc' },
      }),
    ]);

    return { purchases, returns, payments };
  },
};
